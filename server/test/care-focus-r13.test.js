import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCareFocus,buildCustomerFocus,pageItems,areaKey} from '../src/services/care-focus.service.js';
const date='2027-01-01',old='2026-12-31T08:00:00Z',same='2027-01-01T02:00:00Z';
const sample=(i,overrides={})=>({id:'log-'+i,residentId:'r-'+i,residentName:'NCT '+i,branchId:'b1',branchName:'Cơ sở 1',areaId:'a',areaName:'Tầng 1',category:'HEALTH',priority:'MEDIUM',attentionLevel:'YELLOW',attentionStatus:'OPEN',intervention:'Theo dõi tiếp',occurredAt:old,content:'Ghi nhận kiểm thử',...overrides});

test('11 monitoring cases from prior days: zero events today, nonzero queue, category data and 5/5/1 pages',()=>{
 const rows=Array.from({length:11},(_,i)=>sample(i,{category:i<7?'HEALTH':'NUTRITION'}));
 const report=buildCareFocus({date,openRecords:rows});
 assert.deepEqual(report.summary,{total:11,red:0,yellowPending:0,monitoring:11,openRecords:11,fromPrior:11,fromSelectedDay:0,fromLater:0,resolvedInDay:0,dayChanges:0});
 assert.equal(report.categories.find(x=>x.code==='HEALTH').monitoring,7);
 assert.equal(report.categories.find(x=>x.code==='NUTRITION').monitoring,4);
 assert.equal(report.categories.every(x=>x.events===0),true);
 assert.deepEqual([1,2,3].map(p=>pageItems(report.alerts,p).items.length),[5,5,1]);
 assert.equal(pageItems(report.alerts,99).page,3);
 assert.equal(pageItems(report.alerts,'NaN').page,1);
});
test('one NCT in two categories, red outranks yellow, unresolved yellow pending outranks monitoring',()=>{
 const rows=[sample(1,{id:'old-red',priority:'HIGH',categoryCodes:['HEALTH','INCIDENT','INCIDENT']}),sample(1,{id:'new-yellow',occurredAt:same}),sample(2,{id:'pending',intervention:'',occurredAt:old}),sample(2,{id:'monitor',occurredAt:same}),sample(3,{deleted:true}),sample(4,{attentionStatus:'RESOLVED'})];
 const report=buildCareFocus({date,openRecords:rows,dayRows:[rows[1],rows[3]]});
 assert.equal(report.summary.total,2);assert.equal(report.summary.red,1);assert.equal(report.summary.yellowPending,1);assert.equal(report.summary.monitoring,0);assert.equal(report.summary.openRecords,4);
 assert.deepEqual(report.alerts.map(x=>x.id),['old-red','pending']);
 assert.equal(report.categories.find(x=>x.code==='INCIDENT').red,1);
 assert.equal(report.categories.find(x=>x.code==='HEALTH').events,2);
});
test('resolution count follows actual resolution day (VN timezone), not the observation date',()=>{
 const oldResolved=sample(1,{attentionStatus:'RESOLVED',attentionResolvedAt:'2026-12-31T18:00:00Z'});
 const dayOpen=sample(2,{occurredAt:same});
 const historicalResolvedWithoutTime=sample(3,{attentionStatus:'RESOLVED'});
 const report=buildCareFocus({date,dayRows:[dayOpen],openRecords:[oldResolved,dayOpen],resolvedRecords:[oldResolved,historicalResolvedWithoutTime]});
 assert.equal(report.summary.resolvedInDay,1);assert.equal(report.summary.dayChanges,1);assert.equal(report.summary.fromSelectedDay,1);
});
test('CSKH remains useful with no selected-day data, branch + area summaries and pagination',()=>{
 const records=Array.from({length:11},(_,i)=>sample(i,{areaId:i<6?'a':'b',areaName:i<6?'Tầng 1':'Tầng 2'}));
 const result=buildCustomerFocus({date,openRecords:records,query:{page:1}});
 assert.equal(result.summary.rosterResidents,0);assert.equal(result.summary.dayChanges,0);assert.equal(result.summary.monitoring,11);assert.equal(result.rows.length,10);assert.equal(result.pagination.pages,2);
 assert.equal(result.areas.find(x=>x.name==='Tầng 1').monitoring,6);
 const filtered=buildCustomerFocus({date,openRecords:records,query:{area:areaKey(records[0]),priority:'MONITORING'}});
 assert.equal(filtered.summary.total,6);assert.equal(filtered.rows.length,6);
 const next=buildCustomerFocus({date,openRecords:records,query:{page:'2'}});
 assert.equal(next.rows.length,1);assert.equal(new Set([...result.rows,...next.rows].map(r=>r.key)).size,11);
});
test('CSKH same ID across branches stays distinct; group filter cannot downgrade a red resident',()=>{
 const red=sample(1,{id:'red',priority:'HIGH',areaId:'a',areaName:'Tầng 1'});
 const yellow=sample(1,{id:'yellow',areaId:'b',areaName:'Tầng 2',occurredAt:same});
 const foreign=sample(1,{id:'foreign',branchId:'b2',branchName:'Cơ sở 2'});
 const all=buildCustomerFocus({date,openRecords:[red,yellow,foreign]});
 assert.equal(all.summary.total,2);assert.equal(all.rows[0].priority,'RED');assert.equal(all.areas.length,2);
 const filtered=buildCustomerFocus({date,openRecords:[red,yellow,foreign],query:{branchId:'b1',area:areaKey(yellow)}});
 assert.equal(filtered.rows.length,0);
 assert.equal(filtered.summary.total,0);
});
test('CSKH distinguishes a day-only normal event from outstanding, supports accent-insensitive name search',()=>{
 const pending=sample(1,{residentName:'Nguyễn Văn A',intervention:'Chưa xử lý'});
 const normal=sample(2,{priority:'LOW',attentionLevel:null,attentionStatus:null,residentName:'Trần B',occurredAt:same});
 const result=buildCustomerFocus({date,dayRows:[normal],openRecords:[pending]});
 assert.deepEqual(result.rows.map(x=>x.priority),['YELLOW_PENDING','DAY_ONLY']);
 assert.equal(result.summary.dayResidents,1);assert.equal(result.summary.totalResidents,2);
 assert.equal(buildCustomerFocus({date,openRecords:[pending],query:{q:'nguyen van'}}).rows.length,1);
});
test('empty changes never become zero-valued fabricated observations or fake priority',()=>{
 const result=buildCustomerFocus({date,roster:[sample(1)]});
 assert.equal(result.summary.rosterResidents,1);assert.equal(result.summary.total,0);assert.equal(result.rows.length,0);assert.equal(result.pagination.pages,1);
});

test('CSKH detail includes image and every relevant record once, with selected area enforced',()=>{
 const a=sample(1,{id:'one',image:'https://example.test/a.jpg',createdByName:'Nhân viên A',occurredAt:same});
 const b=sample(1,{id:'two',content:'Ghi nhận khác',occurredAt:same});
 const other=sample(1,{id:'foreign-branch',branchId:'other'});
 const result=buildCustomerFocus({date,dayRows:[a,b],openRecords:[a,b,other],query:{branchId:'b1'}});
 assert.equal(result.rows.length,1);
 assert.equal(result.rows[0].records.length,2);
 assert.equal(result.rows[0].records.find(r=>r.id==='one').createdByName,'Nhân viên A');
 assert.ok(result.rows[0].records.every(r=>r.id!=='foreign-branch'));
});
