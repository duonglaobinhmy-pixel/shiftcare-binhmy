import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildResidentRecordSummary,searchResidents,filterResidentRecords,recordIcons} from '../../client/src/utils/resident-record-summary.js';
const residents=[{residentId:'1',fullName:'Nguyễn Văn A',code:'1001'},{residentId:'2',fullName:'Trần Thị B',code:'1002'}];
const carried=[{id:'carry1',residentId:1,category:'HEALTH',requiresHandover:true},{id:'carry2',residentId:'2',category:'NUTRITION',requiresHandover:true}];
const current=[{id:'new1',residentId:'2',category:'HEALTH'},{id:'new2',residentId:'2',category:'INCIDENT',attentionLevel:'RED',attentionStatus:'OPEN'}];
test('carry and new entries counted separately; resident ID matches strings and numbers',()=>{
  const summary=buildResidentRecordSummary(current,carried);
  assert.equal(summary.get('1').current.length,0);
  assert.equal(summary.get('1').carried.length,1);
  assert.equal(summary.get('2').current.length,2);
  assert.equal(summary.get('2').carried.length,1);
  assert.equal(recordIcons(summary.get('1').carried)[0].meta.icon,'health');
  assert.equal(recordIcons(summary.get('2').current)[0].meta.tone,'red');
});
test('search narrows carry and current logs by exact matching resident IDs, without changing totals',()=>{
  const matches=searchResidents(residents,'  nguyen van a ');
  assert.deepEqual(matches,[residents[0]]);
  assert.deepEqual(filterResidentRecords(carried,matches,'nguyen van a'),[carried[0]]);
  assert.deepEqual(filterResidentRecords(current,matches,'nguyen van a'),[]);
  assert.deepEqual(filterResidentRecords(carried,residents,''),carried);
  assert.equal(searchResidents(residents,'1002').length,1);
  assert.deepEqual(filterResidentRecords(carried,[],'unknown'),[]);
  assert.equal(carried.length,2);assert.equal(current.length,2);
});
test('representative category icon prefers pending alert to resolved entries',()=>{
  const rows=[{...current[0],attentionLevel:'RED',attentionStatus:'RESOLVED'},{...current[0],id:'red',attentionLevel:'RED',attentionStatus:'OPEN'}];
  assert.equal(recordIcons(rows).length,1);assert.equal(recordIcons(rows)[0].row.id,'red');
});
