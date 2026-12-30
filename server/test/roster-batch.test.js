import test from 'node:test';
import assert from 'node:assert/strict';
import {executeRosterBatch,scheduledDate,scopeRoster} from '../src/services/roster-batch.js';

test('cron date is local Vietnam, only due from 18:00 until midnight',()=>{
  assert.equal(scheduledDate(new Date('2026-12-30T10:59:59Z')),null);
  assert.equal(scheduledDate(new Date('2026-12-30T11:00:00Z')),'2026-12-30');
  assert.equal(scheduledDate(new Date('2026-12-30T16:59:59Z')),'2026-12-30');
  assert.equal(scheduledDate(new Date('2026-12-30T17:00:00Z')),null);
});
test('one branch snapshot for multiple shifts; branch, area, room are enforced',async()=>{
  const shifts=[{id:'morning',branchId:'A'},{id:'night',branchId:'A',areaId:'1',roomId:'2'},{id:'other',branchId:'B'},{id:'missing',branchId:'A',roomId:'missing'}];
  const all=[{id:'1',branchId:'A',areaId:'1',roomId:'2'},{id:'2',branchId:'A',areaId:'1',roomId:'3'},{id:'3',branchId:'B'}];
  const fetched=[],writes=[],results=[];
  await executeRosterBatch(shifts,{fetchBranch:async s=>{fetched.push(s.branchId);return all},assertHeld:async()=>{},applyShift:async(s,rows)=>{writes.push([s.id,rows.map(r=>r.id)]);return {receivedCount:rows.length}},onResult:r=>results.push(r)});
  assert.deepEqual(fetched,['A','B']);
  assert.deepEqual(writes,[['morning',['1','2']],['night',['1']],['other',['3']]]);
  assert.equal(results.find(r=>r.id==='missing').state,'failed');
  assert.deepEqual(scopeRoster(all,{branchId:'A',areaId:'2'}),[]);
});
test('bad branch does not affect other branch; locked shift skipped; lost lock blocks mutations',async()=>{
  const shifts=[{id:'a',branchId:'A'},{id:'b',branchId:'B'},{id:'c',branchId:'B'},{id:'d',branchId:'B'}];
  let held=true;const results=[],writes=[];
  await executeRosterBatch(shifts,{assertHeld:async()=>{if(!held)throw Error('lost')},fetchBranch:async s=>{if(s.branchId==='A')throw Error('upstream secret');return [{id:'1',branchId:'B'}]},applyShift:async s=>{writes.push(s.id);if(s.id==='b')throw Object.assign(Error('locked'),{status:409});held=false;return{}},onResult:r=>results.push(r)});
  assert.deepEqual(results.map(r=>r.state),['failed','skipped','success','failed']);
  assert.deepEqual(writes,['b','c']);
  assert(!JSON.stringify(results).includes('upstream secret'));
});
