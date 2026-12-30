import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as backend from '../src/utils/attention-progress.js';
import * as frontend from '../../client/src/utils/attention-progress.js';
import {validateCareText} from '../src/utils/care-text-validation.js';
import {validateCareText as frontendValidation} from '../../client/src/utils/care-text-validation.js';
import {recordPresentation} from '../../client/src/utils/care-record-view.js';
import {shiftHistorySummary} from '../src/services/shift-history.service.js';
import {detailCsvRows} from '../../client/src/utils/report-export.js';
const base={attentionLevel:'YELLOW',attentionStatus:'OPEN',priority:'MEDIUM',content:'Ghi nhận kiểm thử'};
test('same rule on FE and BE, including existing TD abbreviation and placeholders',async()=>{
  for(const file of ['attention-progress.js','care-text-validation.js'])assert.equal(await readFile(new URL('../src/utils/'+file,import.meta.url),'utf8'),await readFile(new URL('../../client/src/utils/'+file,import.meta.url),'utf8'));
  for(const intervention of ['', '  \n ', '\u200b', '...', 'N/A','Chưa xử lý','KHÔNG CÓ','Chờ xử lý',null,{},'TD','Theo dõi giấc ngủ','Đã ghi nhận nội dung']){
    const expected=['TD','Theo dõi giấc ngủ','Đã ghi nhận nội dung'].includes(intervention)?'MONITORING':'PENDING';
    const r={...base,intervention};
    assert.equal(backend.attentionProgress(r),expected);
    assert.equal(frontend.attentionProgress(r),expected);
    assert.equal(recordPresentation(r).status,expected==='MONITORING'?'Đang theo dõi':'Cần xử lý');
    assert.equal(backend.attentionProgress({...r,attentionLevel:'RED'}),'PENDING');
    assert.equal(backend.attentionProgress({...r,attentionStatus:'RESOLVED'}),'RESOLVED');
    assert.equal(r.attentionStatus,'OPEN');
  }
  assert.equal(backend.attentionProgress({priority:'MEDIUM',intervention:'TD'}),null);
});
test('only yellow can save without meaningful intervention; server-calculated red cannot downgrade',()=>{
  for(const validate of [validateCareText,frontendValidation]){
    assert.equal(validate({...base,intervention:''},{allowPending:true}).valid,true);
    assert.equal(validate({...base,intervention:'N/A'},{allowPending:true}).valid,true);
    assert.equal(validate({...base,intervention:''}).valid,false);
    assert.equal(validate({...base,intervention:'N/A'}).valid,false);
    assert.equal(validate({...base,intervention:'TD'}).valid,true);
    assert.equal(validate({...base,intervention:{}},{allowPending:true}).valid,false);
    assert.equal(validate({...base,intervention:'a'.repeat(2001)},{allowPending:true}).valid,false);
    assert.equal(validate({...base,content:'\u200b',intervention:'TD'},{allowPending:true}).valid,false);
  }
  for(const record of [{priority:'HIGH'},{priority:'MEDIUM',eventType:'FALL'},{priority:'MEDIUM',categoryCodes:['INCIDENT']},{priority:'MEDIUM',vitals:{alertLevel:'RED'}}])assert.equal(backend.deriveAttentionLevel(record),'RED');
});
test('history & CSV keep monitoring OPEN without mutating records',()=>{
  const shift={id:'s',shiftDate:'2026-12-30'},changes=[{...base,id:'1',shiftId:'s',intervention:'TD'},{...base,id:'2',shiftId:'s',intervention:''},{...base,id:'3',shiftId:'s',intervention:'TD',attentionStatus:'RESOLVED'}];
  const before=JSON.stringify(changes);
  const report=shiftHistorySummary({changeLogs:changes},shift);
  assert.equal(report.summary.openYellow,2);assert.equal(report.summary.resolvedAlerts,1);
  assert.equal(report.changes.find(x=>x.id==='1').attentionProgress,'MONITORING');
  const csv=detailCsvRows(changes,[],[shift]),col=csv[0].indexOf('Trạng thái cảnh báo');
  assert.equal(csv.find(x=>x[0]==='1')[col],'Đang theo dõi');
  assert.equal(csv.find(x=>x[0]==='2')[col],'Cần xử lý');
  assert.equal(JSON.stringify(changes),before);
});
test('PostgreSQL schema and persistence retain original fields; fast projection present',async()=>{
  const schema=await readFile(new URL('../db/migrations/001_middleware_schema.sql',import.meta.url),'utf8');
  const persistence=await readFile(new URL('../src/services/store.service.js',import.meta.url),'utf8');
  const fast=await readFile(new URL('../src/services/fast-query.service.js',import.meta.url),'utf8');
  assert.match(schema,/intervention TEXT NOT NULL DEFAULT ''/);
  assert.match(schema,/attention_status TEXT NULL/);
  assert.match(persistence,/intervention=EXCLUDED.intervention/);
  assert.match(persistence,/attention_status=EXCLUDED.attention_status/);
  assert.match(fast,/return withAttentionProgress\(\{resolutionUpdatedAt:/);
});
