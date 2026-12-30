import {randomUUID} from 'node:crypto';
import {getPool,tryRosterSyncLock} from './db.service.js';
import {getStore,updateStore} from './store.service.js';
import {getResidents} from './bcare.service.js';
import {getRosterSyncOptionsFast,replaceShiftRosterFast} from './fast-query.service.js';
import {careUnlocked} from './shift-work-access.service.js';
import {collectShiftRoster,applyRosterSnapshot} from './roster-sync.service.js';
import {audit} from './audit.service.js';
import {executeRosterBatch,scheduledDate,SYNC_TIME,SYNC_ZONE} from './roster-batch.js';

const START='ROSTER_BATCH_STARTED', END='ROSTER_BATCH_FINISHED';
let busy=false, run=null, last=null, lastScheduledDate=null, timer=null;
export async function listRosterSyncOptions(){
  const fast=await getRosterSyncOptionsFast();
  if(fast!==null)return fast;
  const store=await getStore();
  return store.shifts.filter(s=>careUnlocked(store,s)&&!s.lockedAt&&!s.lockedBy).sort((a,b)=>String(b.shiftDate).localeCompare(String(a.shiftDate)))
    .map(({id,shiftDate,shiftType,branchId,branchName,areaId,areaName,roomId})=>({id,shiftDate,shiftType,branchId,branchName,areaId,areaName,roomId}));
}
async function acquire(){
  if(busy)throw Object.assign(new Error('Đang có phiên đồng bộ BCare. Vui lòng đợi.'),{status:409});
  busy=true;
  try{
    const lock=await tryRosterSyncLock();
    if(!lock)throw Object.assign(new Error('Đang có phiên đồng bộ BCare. Vui lòng đợi.'),{status:409});
    return {...lock,release:async()=>{try{await lock.release()}finally{busy=false}}};
  }catch(e){busy=false;throw e}
}
export async function withRosterSettingsLock(work){
  const lock=await acquire();try{return await work()}finally{await lock.release()}
}
export async function rosterSyncBusy(){
  if(busy)return true;
  const db=getPool();
  if(!db)return false;
  const r=await db.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND classid=0 AND objid=7342105 AND objsubid=1 AND granted) AS locked");
  return r.rows[0].locked;
}
async function applyShift(user,shift,items){
  let count=await replaceShiftRosterFast(shift,items);
  if(count===null)count=await updateStore(store=>{
    const current=store.shifts.find(row=>row.id===shift.id);
    if(!current||!careUnlocked(store,current)||current.lockedAt||current.lockedBy||
      ['branchId','areaId','roomId'].some(k=>String(current[k]||'')!==String(shift[k]||'')))throw Object.assign(new Error('Ca đã khóa hoặc đã đổi phạm vi.'),{status:409});
    const n=applyRosterSnapshot(store,current,items,randomUUID);
    current.bcareRosterSyncedAt=new Date().toISOString();
    return n;
  });
  const result={residentCount:count,receivedCount:items.length,retainedCount:Math.max(0,count-items.length),syncedAt:new Date().toISOString(),source:'BCARE_LEGACY'};
  try{await audit(user,'SHIFT_ROSTER_REFRESH','shift',shift.id,result)}catch{result.auditWarning=true;console.warn('[ROSTER] Audit unavailable')}
  return result;
}
export async function refreshRoster(user,shift){
  const lock=await acquire();
  try{
    const items=await collectShiftRoster(shift,getResidents);
    await lock.assertHeld();
    return await applyShift(user,shift,items);
  }finally{await lock.release()}
}
async function log(operation,job){
  const db=getPool();
  if(!db)return;
  await db.query("INSERT INTO integration_sync_logs(provider,operation,success,item_count,duration_ms,request_meta) VALUES('BCARE',$1,$2,$3,$4,$5::jsonb)",[operation,operation===START||(!job.failed&&!job.skipped&&!job.error),job.succeeded||0,Math.max(0,Date.now()-Date.parse(job.startedAt)),JSON.stringify(job)]);
}
async function claimed(date){
  const db=getPool();
  if(!db)return lastScheduledDate===date;
  const r=await db.query("SELECT 1 FROM integration_sync_logs WHERE provider='BCARE' AND operation=$1 AND request_meta->>'scheduledDate'=$2 LIMIT 1",[START,date]);
  return r.rowCount>0;
}
export async function startRosterBatch(user,{date=null}={}){
  const lock=await acquire();
  let job;
  try{
    if(date&&(process.env.BCARE_DAILY_SYNC_ENABLED==='false'||await claimed(date))){
      lastScheduledDate=date;
      await lock.release();return null;
    }
    const shifts=await listRosterSyncOptions();
    job={id:randomUUID(),trigger:date?'scheduled':'manual',scheduledDate:date,startedAt:new Date().toISOString(),total:shifts.length,branches:new Set(shifts.map(s=>s.branchId)).size,done:0,succeeded:0,failed:0,skipped:0,results:[]};
    await log(START,job);
    if(date)lastScheduledDate=date;
    run=job;
    // Acknowledged before the potentially lengthy provider calls. Lock held until finish.
    void (async()=>{
      try{
        await executeRosterBatch(shifts,{
          fetchBranch:shift=>collectShiftRoster({...shift,areaId:null,roomId:null},getResidents),
          assertHeld:lock.assertHeld,
          applyShift:(shift,items)=>applyShift(user,shift,items),
          onResult:r=>{job.results.push(r);job.done++;job[r.state==='success'?'succeeded':r.state]++}
        });
      }catch{job.error='Phiên đồng bộ bị gián đoạn.'}
      finally{
        job.finishedAt=new Date().toISOString();
        try{await log(END,job)}catch{job.logWarning=true;console.warn('[ROSTER] Cannot save batch result')}
        last=job;run=null;await lock.release();
      }
    })();
    return {id:job.id,total:job.total,branches:job.branches};
  }catch(e){await lock.release();throw e}
}
export async function rosterBatchStatus(){
  const running=await rosterSyncBusy();
  let previous=last, remote=null;
  const db=getPool();
  if(db&&!run){
    const r=await db.query("SELECT operation,request_meta FROM integration_sync_logs WHERE provider='BCARE' AND operation IN ($1,$2) ORDER BY id DESC LIMIT 1",[START,END]);
    const row=r.rows[0];
    if(row?.operation===END)previous=row.request_meta;
    else if(row?.operation===START){
      if(running&&!busy)remote=row.request_meta;
      else if(!running)previous={...row.request_meta,interrupted:true};
    }
  }
  return {running,run:run||remote,last:previous,schedule:{enabled:process.env.BCARE_DAILY_SYNC_ENABLED!=='false',active:!!timer,time:SYNC_TIME,timezone:SYNC_ZONE}};
}
export function startRosterScheduler(){
  if(timer||process.env.NODE_ENV!=='production'||!getPool())return;
  let checking=false;
  const tick=async()=>{
    const date=scheduledDate();
    if(checking||!date||lastScheduledDate===date||process.env.BCARE_DAILY_SYNC_ENABLED==='false')return;
    checking=true;
    try{await startRosterBatch(null,{date})}
    catch(e){if(e.status!==409)console.warn('[ROSTER] Scheduled sync could not start')}
    finally{checking=false}
  };
  // Catch up on the same local day if backend came online after 18:00.
  timer=setInterval(tick,60_000);timer.unref?.();void tick();
}
