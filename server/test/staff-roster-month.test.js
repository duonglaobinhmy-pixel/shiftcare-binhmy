import test from 'node:test';
import assert from 'node:assert/strict';
import {staffRosterMonth} from '../src/services/staff-report.service.js';
const a={id:'a',fullName:'An',employeeCode:'NV01',branchId:'b1'};
const b={id:'b',fullName:'Bình',employeeCode:'NV02',branchId:'b1',active:false};
const c={id:'c',fullName:'Chi',branchId:'b2'};
const s=(id,date,shiftType,assignedStaff,branchId='b1')=>({id,shiftDate:date,shiftType,assignedStaff,branchId,branchName:branchId});
const prior=s('old','2026-11-30','NIGHT',[a]);
const overnight=s('night','2026-12-31','NIGHT',[a,b]);
const store={staffMembers:[a,b,c],shifts:[prior,s('one','2026-12-01','MORNING',[a,a,b]),s('two','2026-12-01','MORNING',[a]),overnight,s('next','2027-01-01','MORNING',[a]),s('foreign','2026-12-01','MORNING',[c],'b2'),s('empty','2026-12-02','NIGHT',[])],handovers:[{shiftId:'night',confirmedAt:'2027-01-01T00:00:00Z'}],changeLogs:[{shiftId:'old',occurredAt:'2026-12-01T00:00:00Z'},{shiftId:'night',occurredAt:'2027-01-01T00:00:00Z'}]};
const admin={role:'ADMIN'},month={from:'2026-12-01',to:'2026-12-31',branchId:'b1'};
test('historical December and January are independent; overnight events do not duplicate shift',()=>{
 const dec=staffRosterMonth(store,admin,month);
 assert.equal(dec.summary.shiftCount,4);assert.equal(dec.summary.staffCount,2);
 assert.equal(dec.summary.morning,3);assert.equal(dec.summary.night,2);
 assert.equal(dec.summary.handoverDone,1);assert.equal(dec.summary.handoverPending,3);assert.equal(dec.summary.unassigned,1);
 assert.equal(dec.days.find(d=>d.date==='2026-12-01').morning,2);
 assert.equal(dec.staffDetails.find(p=>p.id==='a').shiftCount,3);
 const jan=staffRosterMonth(store,admin,{...month,from:'2027-01-01',to:'2027-01-31'});
 assert.equal(jan.summary.shiftCount,1);assert.equal(jan.summary.night,0);
});
test('employee filter counts selected employee, not all coworkers; inactive historical employee remains selectable',()=>{
 const r=staffRosterMonth(store,admin,{...month,staffId:'b'});
 assert.equal(r.summary.shiftCount,2);assert.equal(r.summary.staffCount,1);
 assert.deepEqual(r.staffDetails.map(p=>p.id),['b']);
 assert.equal(r.summary.morning,1);assert.equal(r.summary.night,1);
 assert.ok(r.staffDirectory.some(p=>p.id==='b'));
});
test('non-admin branch overrides URL; no branch means no results; no leakage to directory',()=>{
 const r=staffRosterMonth(store,{role:'CSKH',branchId:'b1'},{...month,branchId:'b2'});
 assert.equal(r.summary.shiftCount,4);assert.ok(!r.staffDirectory.some(p=>p.id==='c'));
 assert.equal(staffRosterMonth(store,{role:'CSKH'},month).summary.shiftCount,0);
});
test('empty month valid, duplicate or deleted shifts never inflate totals',()=>{
 const r=staffRosterMonth(store,admin,{from:'2025-02-01',to:'2025-02-28'});
 assert.equal(r.summary.shiftCount,0);assert.deepEqual(r.days,[]);
 const expanded={...store,shifts:[...store.shifts,overnight,{...overnight,id:'deleted',deleted:true},{id:'bad',branchId:'b1'}]};
 assert.equal(staffRosterMonth(expanded,admin,month).summary.shiftCount,4);
});
