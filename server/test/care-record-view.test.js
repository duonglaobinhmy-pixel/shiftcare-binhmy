import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordPresentation, recordedVitals, recordTime, safeRecordImage } from '../../client/src/utils/care-record-view.js';

test('care card describes recorded alert and event without inventing a diagnosis',()=>{
  const meta=recordPresentation({category:'INCIDENT',eventType:'FALL',attentionLevel:'RED',attentionStatus:'OPEN'});
  assert.equal(meta.title,'Ngã / trượt');
  assert.equal(meta.tone,'red');
  assert.equal(meta.status,'Cần xử lý');
  assert.equal(recordPresentation({attentionLevel:'RED',attentionStatus:'RESOLVED'}).tone,'done');
  assert.equal(recordPresentation({requiresHandover:true,followUpStatus:'RESOLVED'}).status,'Đã xử lý bàn giao');
});
test('vital values are shown as stored, images reject unsupported schemes',()=>{
  assert.deepEqual(recordedVitals({vitals:{pulse:0,temperature:38.2,spo2:null}}).map(v=>v.value),[0,38.2]);
  assert.equal(recordTime('invalid'),'—');
  assert.equal(safeRecordImage('javascript:alert(1)'),'');
  assert.equal(safeRecordImage('/api/media/image'),' /api/media/image'.trim());
});
