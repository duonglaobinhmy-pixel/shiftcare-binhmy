import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {collectShiftRoster,applyRosterSnapshot} from '../src/services/roster-sync.service.js';
import {rosterSyncMessage} from '../../client/src/utils/roster-sync.js';

const shift={id:'s',branchId:'b',branchName:'Cơ sở B'};
const resident=(id,extra={})=>({id,fullName:'NCT '+id,branchId:'b',areaId:'A',roomId:'R',...extra});
const source=pages=>async ({pageIndex,liveOnly})=>{
  assert.equal(liveOnly,true);
  return {items:pages[pageIndex-1],totalPage:pages.length,pageIndex,totalItem:pages.flat().length};
};

test('fetches every page, scopes branches and deduplicates by stable ID',async()=>{
  const rows=await collectShiftRoster(shift,source([[resident('1'),resident('2',{branchId:'other'})],[resident('1'),resident('3')]]));
  assert.deepEqual(rows.map(r=>r.id),['1','3']);
});
test('provider error, mock, wrong page, missing branch, duplicate page, and empty response all fail closed',async()=>{
  const cases=[
    async()=>{throw Error('HTTP 503')},
    async()=>({items:[resident('1')],totalPage:1,mock:true}),
    async()=>({items:[resident('1')],totalPage:1,pageIndex:2}),
    async()=>({items:[resident('1',{branchId:''})],totalPage:1}),
    async()=>({items:[resident('1')],totalPage:2}),
    async()=>({items:[],totalPage:0,totalItem:0}),
    async({pageIndex})=>({items:[resident(String(pageIndex))],totalPage:pageIndex===1?2:3}),
    async()=>({items:[resident('1')],totalPage:1,totalItem:2}),
    async()=>({items:[resident('1',{branchId:'other'})],totalPage:1}),
    async({pageIndex})=>({items:pageIndex===1?[resident('1')]:[],totalPage:2}),
  ];
  for(const fetcher of cases)await assert.rejects(collectShiftRoster(shift,fetcher));
});
test('refresh updates profile/location, retains historical NCT and does not modify clinical records',()=>{
  const first={id:'stable-row',shiftId:'s',residentId:'1',fullName:'Old',roomName:'Cũ',derivedStatus:'RECORDED_CHANGE'};
  const history={id:'history',shiftId:'s',residentId:'2',residentName:'Old Name',roomName:'Old room',deleted:true};
  const store={shiftResidents:[first,{id:'r2',shiftId:'s',residentId:'2'},{id:'r3',shiftId:'s',residentId:'3'},{id:'closed',shiftId:'closed',residentId:'1',fullName:'Historical'}],changeLogs:[history],toiletingLogs:[]};
  const oldHistory=structuredClone(history);
  const rows=[resident('1',{fullName:'New',roomName:'Phòng 2',bedName:'Giường 6',image:'new.webp'}),resident('4')];
  assert.equal(applyRosterSnapshot(store,shift,rows,()=> 'new-id'),3);
  assert.equal(first.id,'stable-row');assert.equal(first.fullName,'New');assert.equal(first.roomName,'Phòng 2');assert.equal(first.bedName,'Giường 6');assert.equal(first.image,'new.webp');assert.equal(first.derivedStatus,'RECORDED_CHANGE');
  assert.equal(store.shiftResidents.find(r=>r.residentId==='2').bcareRosterState,'RETAINED');
  assert.equal(store.shiftResidents.find(r=>r.residentId==='3'),undefined);
  assert.equal(store.shiftResidents.find(r=>r.id==='closed').fullName,'Historical');
  assert.deepEqual(store.changeLogs,[oldHistory]);
  applyRosterSnapshot(store,shift,[...rows,resident('2',{roomName:'New room'})],()=> 'other-id');
  assert.equal(store.shiftResidents.find(r=>r.id==='r2').bcareRosterState,undefined);
  assert.equal(store.shiftResidents.find(r=>r.id==='r2').roomName,'New room');
});
test('frontend detects old API response and reports fetched versus retained separately',()=>{
  assert.throws(()=>rosterSyncMessage({success:true,data:{residentCount:75}}));
  const result=rosterSyncMessage({success:true,data:{source:'BCARE_LEGACY',residentCount:3,receivedCount:2,retainedCount:1,syncedAt:'2026-12-30T08:00:00Z'}});
  assert.match(result,/2 NCT từ BCare/);assert.match(result,/Giữ 1 NCT/);
});
test('PostgreSQL uses an open-shift lock and preserves IDs/status during upsert',()=>{
  const sql=readFileSync(new URL('../src/services/fast-query.service.js',import.meta.url),'utf8');
  const roster=sql.slice(sql.indexOf('async function writeRosterRows'),sql.indexOf('// The same policy'));
  assert.match(roster,/ON CONFLICT\(shift_id,bcare_resident_id\) DO UPDATE SET/);
  for(const key of ['full_name_snapshot','area_id_snapshot','room_name_snapshot','bed_name_snapshot','image_snapshot'])assert.ok(roster.includes(key+'=EXCLUDED.'+key));
  assert.match(roster,/s\.status='OPEN' AND s\.locked_at IS NULL AND s\.locked_by IS NULL/);
  assert.match(roster,/NOT EXISTS\(SELECT 1 FROM handovers/);
  assert.doesNotMatch(roster,/derived_status=EXCLUDED/);
  assert.match(roster,/NOT EXISTS\(SELECT 1 FROM care_records/);
  assert.match(roster,/NOT EXISTS\(SELECT 1 FROM toileting_logs/);
  const store=readFileSync(new URL('../src/services/store.service.js',import.meta.url),'utf8');
  assert.match(store.slice(store.indexOf('async function ensureResident'),store.indexOf('export async function getUsers')),/ON CONFLICT\(bcare_resident_id\) DO NOTHING/);
});
test('journal is above the roster with bounded touch scrolling and retained drawer',()=>{
  const jsx=readFileSync(new URL('../../client/src/pages/ShiftDetail.jsx',import.meta.url),'utf8');
  assert.ok(jsx.indexOf('className="panel sc-shift-journal"')<jsx.indexOf('className="shift-roster-pagination-card"'));
  assert.match(jsx,/shift-observation-scroll" tabIndex=\{0\} role="region"/);
  assert.match(jsx,/onOpen=\{row=>setRecordPreview\(\{row,carried:false\}\)\}/);
  const css=readFileSync(new URL('../../client/src/styles/shift-pagination.css',import.meta.url),'utf8');
  assert.match(css,/\.sc-shift-journal \.shift-observation-scroll\{max-height:[^}]+overflow-y:auto/);
});
