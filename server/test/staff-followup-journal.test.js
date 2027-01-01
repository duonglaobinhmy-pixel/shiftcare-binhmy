import test from 'node:test';
import assert from 'node:assert/strict';
import {staffDayReport,attachStaffResolutionEvents} from '../src/services/staff-report.service.js';
const date='2026-12-31',admin={role:'ADMIN'};
const s=(id,shiftDate,shiftType,branchId='b',staff='p')=>({id,shiftDate,shiftType,branchId,assignedStaff:[{id:staff}]});
const morning=s('am',date,'MORNING','b','a'),night=s('pm',date,'NIGHT','b','n'),old=s('old','2026-12-30','NIGHT'),foreign=s('foreign',date,'NIGHT','other');
const rec=(id,shiftId,extra={})=>({id,shiftId,branchId:'b',residentId:'r1',residentName:'NCT 1',priority:'MEDIUM',attentionStatus:'OPEN',occurredAt:'2026-12-31T02:00:00Z',content:'Theo dõi',...extra});
const morningOpen=rec('am-open','am');
const nightNew=rec('pm-new','pm',{occurredAt:'2026-12-31T15:00:00Z',content:'Theo dõi tiếp'});
const morningDone=rec('am-done','am',{attentionStatus:'RESOLVED',resolvedInShiftId:'pm',resolvedAt:'2026-12-31T16:00:00Z',resolutionNote:'Kết quả thực tế'});
const priorDone=rec('old-done','old',{attentionStatus:'RESOLVED',resolvedInShiftId:'pm',resolvedAt:'2026-12-31T17:00:00Z',resolutionNote:'Xác nhận'});
const store={shifts:[morning,night,old,foreign],changeLogs:[morningOpen,nightNew,morningDone,priorDone]};
test('same resident morning and night independent observations; night resolution shown in processing shift, never another new observation',()=>{
 const r=staffDayReport(store,admin,{date,branchId:'b',basis:'shift'});
 const a=r.shifts.find(x=>x.id==='am'),n=r.shifts.find(x=>x.id==='pm');
 assert.equal(r.summary.changeCount,3);assert.equal(r.summary.resolutionCount,2);
 assert.equal(a.changeCount,2);assert.equal(a.resolutionEvents.length,0);assert.equal(n.changeCount,1);
 assert.deepEqual(n.resolutionEvents.map(e=>e.id),['am-done','old-done']);
 assert.equal(n.resolutionEvents[0].sourceShiftType,'MORNING');
 assert.equal(n.resolutionEvents[1].sourceShiftDate,'2026-12-30');
 assert.equal(a.changes.find(x=>x.id==='am-open').attentionStatus,'OPEN');
 assert.equal(n.changes[0].attentionStatus,'OPEN');
});
test('filtering night staff includes their target resolution even when source morning staff differs',()=>{
 const r=staffDayReport(store,{role:'CSKH',branchId:'b'},{date,branchId:'other',staffId:'n',basis:'shift'});
 assert.deepEqual(r.shifts.map(x=>x.id),['pm']);assert.equal(r.summary.changeCount,1);assert.equal(r.summary.resolutionCount,2);
});
test('cannot infer completion from note alone, missing target, cross-branch, deleted records or duplicate',()=>{
 const rows=[morningDone,morningDone,rec('not-finished','am',{resolvedInShiftId:'pm',resolvedAt:'2026-12-31T16:00:00Z',resolutionNote:'note'}),rec('legacy','am',{attentionStatus:'RESOLVED',resolvedAt:'2026-12-31T16:00:00Z'}),rec('bad','foreign',{branchId:'other',attentionStatus:'RESOLVED',resolvedInShiftId:'pm',resolvedAt:'2026-12-31T16:00:00Z'}),{...priorDone,id:'deleted',deleted:true}];
 const result=attachStaffResolutionEvents([night],rows,[morning,old,foreign]);
 assert.deepEqual(result[0].resolutionEvents.map(e=>e.id),['am-done']);
});
