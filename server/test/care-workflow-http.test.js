import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
// Never run fixture writes against a production DB or settings file.
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'shiftcare-r11-'));
Object.assign(process.env,{SHIFTCARE_DATA_DIR:dir,SHIFTCARE_OPERATIONS_DATA_DIR:dir,SHIFTCARE_SETTINGS_FILE:path.join(dir,'settings.json'),DATABASE_URL:'',JWT_SECRET:'r11-fixture-secret-not-production-1234567890',TELEGRAM_ALERTS_ENABLED:'false',TELEGRAM_BOT_TOKEN:'',ALLOW_BCARE_MOCK:'true',NODE_ENV:'test'});
const {default:core}=await import('../src/routes/core.routes.js');
const {default:history}=await import('../src/routes/shift-history.routes.js');
const {saveUsers,updateStore,getStore}=await import('../src/services/store.service.js');
const {signUser}=await import('../src/middleware/auth.js');
const admin={id:'r11-user',username:'fixture',role:'ADMIN',active:true,fullName:'Fixture'};
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
await saveUsers([admin]);
await updateStore(s=>{
  s.shifts=[{id:'open',branchId:'b',branchName:'Fixture',status:'OPEN',shiftDate:date,shiftType:'MORNING'}];
  s.shiftResidents=[{id:'roster',shiftId:'open',branchId:'b',residentId:'r',fullName:'Fixture'}];
  s.changeLogs=[];s.toiletingLogs=[];s.handovers=[];s.auditLogs=[];
});
const app=express();app.use(express.json());app.use('/api/shift-history',history);app.use('/api',core);
app.use((e,req,res,next)=>res.status(e.status||500).json({message:e.message}));
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const token=signUser(admin);
async function call(method,url,body){
 const response=await fetch('http://127.0.0.1:'+server.address().port+'/api'+url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 return {status:response.status,body:await response.json()};
}
const payload={shiftId:'open',residentId:'r',category:'HEALTH',categoryCodes:['HEALTH'],residentStatus:'IN_FACILITY',priority:'MEDIUM',content:'Fixture observation',occurredAt:new Date().toISOString()};
try {
 await test('HTTP: create pending, edit -> monitoring, clear -> pending, explicit resolution only',async()=>{
  let r=await call('POST','/change-logs',{...payload,intervention:'',attentionStatus:'RESOLVED',attentionProgress:'MONITORING'});
  assert.equal(r.status,201,JSON.stringify(r.body));const id=r.body.data.id;
  assert.equal(r.body.data.attentionStatus,'OPEN');assert.equal(r.body.data.attentionProgress,'PENDING');
  r=await call('PATCH','/change-logs/'+id,{intervention:'TD'});assert.equal(r.status,200,JSON.stringify(r.body));
  assert.equal(r.body.data.attentionStatus,'OPEN');assert.equal(r.body.data.attentionProgress,'MONITORING');
  for(const [url,get] of [
    ['/shifts/open',x=>x.changes],
    ['/shift-history/open',x=>x.changes],
    ['/dashboard?date='+date,x=>x.alerts],
    ['/reports?from='+date+'&to='+date,x=>x.details]
  ]){
    const data=await call('GET',url);assert.equal(data.status,200,JSON.stringify(data.body));
    const row=get(data.body.data).find(x=>x.id===id);assert.equal(row?.attentionProgress,'MONITORING',url);
    assert.equal(row.attentionStatus,'OPEN',url);
  }
  const saved=(await getStore()).changeLogs.find(x=>x.id===id);
  assert.equal(saved.attentionStatus,'OPEN');assert.equal(saved.intervention,'TD');assert(!Object.hasOwn(saved,'attentionProgress'));
  r=await call('PATCH','/change-logs/'+id,{intervention:'  '});assert.equal(r.body.data.attentionProgress,'PENDING');
  r=await call('POST','/change-logs/'+id+'/resolve',{note:'N/A'});assert.equal(r.status,422);
  r=await call('PATCH','/change-logs/'+id,{intervention:'TD'});assert.equal(r.body.data.attentionProgress,'MONITORING');
  r=await call('POST','/change-logs/'+id+'/resolve',{note:'Đã xác nhận kết quả theo dõi'});assert.equal(r.status,200,JSON.stringify(r.body));
  assert.equal(r.body.data.attentionProgress,'RESOLVED');assert.equal(r.body.data.attentionStatus,'RESOLVED');assert(r.body.data.resolvedAt);
 });
 await test('HTTP: reject missing action for red, incident, low, invalid content; no fake progress',async()=>{
  for(const data of [
    {...payload,priority:'HIGH',intervention:''},
    {...payload,category:'INCIDENT',categoryCodes:['INCIDENT'],intervention:'N/A'},
    {...payload,priority:'LOW',intervention:''},
    {...payload,content:' ',intervention:'TD'},
    {...payload,intervention:{}},
    {...payload,intervention:'',vitals:{temperature:40,alertLevel:'YELLOW'}},
  ])assert.equal((await call('POST','/change-logs',data)).status,422);
  const r=await call('POST','/change-logs',{...payload,intervention:'TD'});
  assert.equal(r.status,201);assert.equal(r.body.data.attentionProgress,'MONITORING');
  assert.equal((await call('PATCH','/change-logs/'+r.body.data.id,{priority:'HIGH',intervention:''})).status,422);
 });
 await test('R12 batch: atomic, explicit confirmation, prior shift only, retries idempotent',async()=>{
 const nextDate=new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 await updateStore(s=>{
   s.shifts.push({id:'next',branchId:'b',status:'OPEN',shiftDate:nextDate,shiftType:'MORNING'});
   s.shiftResidents.push({id:'next-roster',shiftId:'next',branchId:'b',residentId:'r'});
   for(const id of ['batch-1','batch-2'])s.changeLogs.push({id,shiftId:'open',branchId:'b',residentId:'r',priority:'MEDIUM',category:'HEALTH',attentionLevel:'YELLOW',attentionStatus:'OPEN',content:'Fixture',intervention:'TD'});
 });
 const body={ids:['batch-1','batch-2'],targetShiftId:'next',note:'Đã kiểm tra và hoàn tất',confirm:true};
 assert.equal((await call('POST','/change-logs/resolve-batch',{...body,confirm:false})).status,422);
 assert.equal((await call('POST','/change-logs/resolve-batch',{...body,ids:['batch-1','missing']})).status,404);
 assert.equal((await getStore()).changeLogs.find(x=>x.id==='batch-1').attentionStatus,'OPEN');
 assert.equal((await call('POST','/change-logs/resolve-batch',body)).status,200);
 const state=await getStore();
 for(const id of body.ids){assert.equal(state.changeLogs.find(x=>x.id===id).resolvedInShiftId,'next');assert.equal(state.auditLogs.filter(x=>x.action==='CHANGE_RESOLVE'&&x.objectId===id).length,1)}
 const repeat=await call('POST','/change-logs/resolve-batch',body);assert.equal(repeat.body.duplicate,true);
 assert.equal((await call('GET','/shift-history/next')).body.data.previousShift.shift.id,'open');
 });
} finally {await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true});}
