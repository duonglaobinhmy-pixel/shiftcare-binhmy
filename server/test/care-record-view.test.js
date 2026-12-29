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

test('portrait uses recorded resident image or exact resident roster match; priority remains separate',async()=>{
  const {recordPortrait,recordPriority}=await import('../../client/src/utils/care-record-view.js');
  const roster=[{residentId:'1',image:'/photo-1.jpg'},{residentId:'2',image:'/photo-2.jpg'}];
  assert.equal(recordPortrait({residentId:'2'},roster),'/photo-2.jpg');
  assert.equal(recordPortrait({residentId:'3'},roster),'');
  assert.equal(recordPortrait({residentId:'2',image:'/snapshot.jpg'},roster),'/snapshot.jpg');
  assert.equal(recordPortrait({},[{image:'/unknown.jpg'}]),'');
  assert.equal(recordPriority({priority:'HIGH'}).label,'Ưu tiên cao');
  assert.equal(recordPresentation({priority:'HIGH',category:'HEALTH'}).tone,'neutral');
  assert.equal(recordPriority({}),null);
});

test('only recorded alert changes title and icon; ordinary vital values do not infer an alert',()=>{
  const alert=recordPresentation({category:'HEALTH',vitals:{temperature:38.2,alerts:[{field:'temperature',level:'YELLOW'}]}});
  assert.equal(alert.title,'Cảnh báo nhiệt độ');
  assert.equal(alert.icon,'temperature');
  assert.equal(recordPresentation({category:'HEALTH',vitals:{temperature:38.2}}).title,'Sức khỏe');
});
