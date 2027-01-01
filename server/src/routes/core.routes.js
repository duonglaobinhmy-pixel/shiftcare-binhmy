import {buildCareFocus,pageItems,residentKey,normalizeCare} from '../services/care-focus.service.js';
import { deriveAttentionLevel, withAttentionProgress, hasInitialAction, normalizeCareText } from '../utils/attention-progress.js';
import { carryForward, isEarlierShift, isPending } from '../services/carry-forward.service.js';
import { shiftPageOptions, paginateShiftRows } from '../services/shift-pagination.service.js';
import { Router } from 'express';
import { validateCareText } from '../utils/care-text-validation.js';
import {careUnlocked,shiftWorkAccess} from '../services/shift-work-access.service.js';
import { staffCalendarReport, staffDayReport, staffRosterMonth } from '../services/staff-report.service.js';
import { v4 as uuid } from 'uuid';
import { authenticate, allowRoles, allowPermission } from '../middleware/auth.js';
import { getStore, updateStore, getUsers } from '../services/store.service.js';
import { getResidents } from '../services/bcare.service.js';
import { listRosterSyncOptions,refreshRoster,startRosterBatch,rosterBatchStatus } from '../services/roster-job.service.js';
import { collectShiftRoster, applyRosterSnapshot } from '../services/roster-sync.service.js';
import { branchInfo, CARE_BRANCHES } from '../config/branches.js';
import { getPool } from '../services/db.service.js';
import { audit } from '../services/audit.service.js';
import { notifyUrgentCreated,notifyUrgentResolved } from '../services/telegram.service.js';
import { sanitizeWoundImages } from '../services/media-retention.service.js';
import { getResidentCareHistoryFast,getStaffOptionsFast,getShiftsFast,getShiftsPageFast,getShiftDetailFast,getReportBundleFast,getDashboardBundleFast,getStaffReportBundleFast,getStaffCalendarFast,getStaffRosterMonthFast,getStaffDayDetailFast,getResidentVitalsReportFast,createShiftFast,updateShiftStaffFast,deleteShiftFast,getShiftDeletePreviewFast,shiftDeletePlan,validateShiftDeleteRequest,assertShiftDeleteAllowed,shiftDeleteAuditRow } from '../services/fast-query.service.js';

const router = Router();
// Express 4 does not forward rejected async route handlers to the JSON error middleware.
// Wrap handlers once so database errors return a response instead of leaving requests pending.
for(const method of ['get','post','put','patch','delete']){
  const register=router[method].bind(router);
  router[method]=(path,...handlers)=>register(path,...handlers.map(handler=>
    typeof handler==='function'?(req,res,next)=>Promise.resolve().then(()=>handler(req,res,next)).catch(next):handler
  ));
}
router.use(authenticate);

function visibleByScope(user,row){
  if(user.role==='ADMIN') return true;
  return Boolean(user.branchId) && String(row.branchId)===String(user.branchId);
}
function canAccessShift(user,shift){
  return visibleByScope(user,shift);
}
function todayVN(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date())}
function dateVN(value){if(!value)return'';if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;const d=value instanceof Date?value:new Date(value);if(Number.isNaN(d.getTime()))return'';return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(d)}
function inEventRange(value,range){const d=dateVN(value);return!!d&&range.inRange(d)}
function normalizeDateOnly(value){
  const raw=String(value||todayVN()).trim();
  const date=new Date(`${raw}T00:00:00Z`);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(raw)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==raw){
    const error=new Error('Ngày không hợp lệ; dùng định dạng YYYY-MM-DD.');error.status=422;throw error;
  }
  return raw;
}
function reportRange(query){
  const from=normalizeDateOnly(query.from||query.date),to=normalizeDateOnly(query.to||query.date||from);
  if(to<from){const error=new Error('Ngày kết thúc phải từ ngày bắt đầu trở đi.');error.status=422;throw error}
  return{from,to,inRange:date=>String(date||'')>=from&&String(date||'')<=to};
}
function currentShiftType(){
  const hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',hour12:false}).format(new Date()));
  return hour>=6&&hour<18?'MORNING':'NIGHT';
}
const attentionLevel=deriveAttentionLevel;
function attentionStatus(x){return attentionLevel(x)?(x.attentionStatus==='RESOLVED'?'RESOLVED':'OPEN'):null}
function withAttention(x){return withAttentionProgress({...x,attentionLevel:attentionLevel(x),attentionStatus:attentionStatus(x)})}
function isAttentionChange(x){return attentionLevel(x)!==null}
// One active alert per resident; red outranks yellow, then newest observation wins.
function prioritizeOutstanding(changes){
  const selected=new Map();
  for(const raw of changes){
    const x=normalizeCare(raw);
    if(!x.attentionLevel||x.attentionStatus!=='OPEN')continue;
    const key=`${x.branchId}:${x.residentId}`,previous=selected.get(key);
    if(!previous|| (x.attentionLevel==='RED'&&previous.attentionLevel!=='RED') || (x.attentionLevel===previous.attentionLevel&&String(x.occurredAt||x.createdAt)>String(previous.occurredAt||previous.createdAt)))selected.set(key,x);
  }
  return [...selected.values()].sort((a,b)=>a.attentionLevel===b.attentionLevel?String(b.occurredAt||b.createdAt).localeCompare(String(a.occurredAt||a.createdAt)):a.attentionLevel==='RED'?-1:1);
}
function shiftResidentCount(store,shiftId){return store.shiftResidents.filter(x=>x.shiftId===shiftId).length}
const bowelStatuses=new Set(['NORMAL','CONSTIPATION','DIARRHEA','OTHER']);
const urineStatuses=new Set(['NORMAL','SONDE','CATHETER','DIAPER','OTHER','LOW','NONE']);
const careCategories=new Set(['HEALTH','NUTRITION','INCIDENT','PSYCHOLOGY','SKIN','OTHER']);
const careEventTypes=new Set(['OBSERVATION','FALL','PAIN','MEAL','RESPIRATORY','SKIN','BEHAVIOR','HOSPITAL','FAMILY','OTHER']);
const carePriorities=new Set(['LOW','MEDIUM','HIGH']);
const vitalRules={
  pulse:[20,250,'Mạch'],
  temperature:[30,45,'Nhiệt độ'],
  bpSys:[40,300,'Huyết áp tâm thu'],
  bpDia:[20,200,'Huyết áp tâm trương'],
  spo2:[1,100,'SpOâ‚‚'],
  respiratoryRate:[1,50,'Nhịp thở'],
  bloodGlucose:[20,600,'Đường huyết']
};

function vitalAlerts(v){
  const rows=[],add=(field,level,message)=>rows.push({field,level,message});

  if(v.pulse!==null){
    if(v.pulse<50||v.pulse>=120)add('pulse','RED',`Mạch ${v.pulse} lần/phút`);
    else if(v.pulse<60||v.pulse>100)add('pulse','YELLOW',`Mạch ${v.pulse} lần/phút`);
  }
  if(v.temperature!==null){
    if(v.temperature<36||v.temperature>=39)add('temperature','RED',`Nhiệt độ ${v.temperature}°C`);
    else if(v.temperature<37||v.temperature>=38)add('temperature','YELLOW',`Nhiệt độ ${v.temperature}°C`);
  }
  if(v.bpSys!==null){
    if(v.bpSys<90||v.bpSys>=180)add('bpSys','RED',`Huyết áp tâm thu ${v.bpSys} mmHg`);
    else if(v.bpSys<100||v.bpSys>=140)add('bpSys','YELLOW',`Huyết áp tâm thu ${v.bpSys} mmHg`);
  }
  if(v.bpDia!==null){
    if(v.bpDia<50||v.bpDia>=110)add('bpDia','RED',`Huyết áp tâm trương ${v.bpDia} mmHg`);
    else if(v.bpDia<60||v.bpDia>=90)add('bpDia','YELLOW',`Huyết áp tâm trương ${v.bpDia} mmHg`);
  }
  if(v.spo2!==null){
    if(v.spo2<90)add('spo2','RED',`SpOâ‚‚ ${v.spo2}%`);
    else if(v.spo2<95)add('spo2','YELLOW',`SpOâ‚‚ ${v.spo2}%`);
  }
  if(v.respiratoryRate!==null){
    if(v.respiratoryRate<10||v.respiratoryRate>=25)add('respiratoryRate','RED',`Nhịp thở ${v.respiratoryRate} lần/phút`);
    else if(v.respiratoryRate<16||v.respiratoryRate>=21)add('respiratoryRate','YELLOW',`Nhịp thở ${v.respiratoryRate} lần/phút`);
  }
  if(v.bloodGlucose!==null){
    if(v.bloodGlucose<70||v.bloodGlucose>=200)add('bloodGlucose','RED',`Đường huyết ${v.bloodGlucose} mg/dL`);
    else if(v.bloodGlucose<80||v.bloodGlucose>=127)add('bloodGlucose','YELLOW',`Đường huyết ${v.bloodGlucose} mg/dL`);
  }

  return rows;
}

function normalizeVitals(vitals,insulin){
  if(!vitals&&!insulin?.given)return null;

  const normalized={concern:!!vitals?.concern};

  for(const [field,[min,max,label]] of Object.entries(vitalRules)){
    const raw=vitals?.[field];

    if(raw===''||raw===null||raw===undefined){
      normalized[field]=null;
      continue;
    }

    if(typeof raw==='boolean'||typeof raw==='object'){
      throw new Error(`${label} phải là giá trị số.`);
    }

    const text=String(raw).trim();

    // Không nhận chữ, e/E, dấu +/-, hoặc ký tự lạ.
    if(!/^\d+(?:\.\d+)?$/.test(text)){
      throw new Error(`${label} chỉ được nhập số.`);
    }

    const value=Number(text);

    if(!Number.isFinite(value)||value<min||value>max){
      throw new Error(`${label} phải từ ${min} đến ${max}.`);
    }

    normalized[field]=value;
  }

  if((normalized.bpSys===null)!==(normalized.bpDia===null)){
    throw new Error('Cần nhập đủ cả huyết áp tâm thu và tâm trương.');
  }

  if(normalized.bpSys!==null&&normalized.bpSys<=normalized.bpDia){
    throw new Error('Huyết áp tâm thu phải lớn hơn huyết áp tâm trương.');
  }

  normalized.insulinDoseUnits=null;

  if(insulin?.given){
    if(normalized.bloodGlucose===null)throw new Error('Đã chọn tiêm insulin thì phải nhập đường huyết trước tiêm.');
    const rawDose=insulin.dose;

    if(rawDose===''||rawDose===null||rawDose===undefined){
      throw new Error('Đã chọn tiêm insulin thì phải nhập liều insulin.');
    }

    const doseText=String(rawDose).trim();

    if(!/^\d+(?:\.\d+)?$/.test(doseText)){
      throw new Error('Liều insulin chỉ được nhập số.');
    }

    const dose=Number(doseText);

    if(!Number.isFinite(dose)||dose<=0){
      throw new Error('Liều insulin phải lớn hơn 0 IU.');
    }

    normalized.insulinDoseUnits=dose;
  }

  normalized.alerts=vitalAlerts(normalized);
  normalized.alertLevel=normalized.alerts.some(x=>x.level==='RED')
    ?'RED'
    :normalized.alerts.some(x=>x.level==='YELLOW')
      ?'YELLOW'
      :'NORMAL';

  normalized.concern=normalized.concern||normalized.alertLevel==='RED';

  if(normalized.alertLevel==='RED'){
    const urgent=vitals?.urgent||{};
    const confirmed=urgent.confirmed===true||urgent.remeasured===true;
    const action=String(urgent.action||'').trim();

    if(!action){
      throw new Error('Cảnh báo Đỏ: cần nhập xử lý / hành động đã thực hiện.');
    }

    normalized.urgent={
      confirmed,
      action,
      symptoms:String(urgent.symptoms||'').trim()
    };
  }else{
    normalized.urgent=null;
  }

  return normalized;
}

async function fetchRosterForShift(shift,{refresh=false}={}){
  return collectShiftRoster(shift,getResidents,{
    liveOnly:refresh||process.env.NODE_ENV==='production',
    allowEmpty:!refresh&&process.env.NODE_ENV!=='production'
  });
}
function applyRoster(store,shift,items){
  return applyRosterSnapshot(store,shift,items,uuid);
}
async function createShift(user,body,{auto=false}={}){
  const branchId=user.role==='ADMIN'?String(body.branchId||''):String(user.branchId||'');
  if(!branchId)throw new Error('Bắt buộc xác định cơ sở.');
  const branchName=body.branchName||branchInfo(branchId)?.name||user.branchName||'';
  const requestedIds=[...new Set((Array.isArray(body.assignedStaffIds)?body.assignedStaffIds:[]).map(String).filter(Boolean))];
  const users=await getUsers();
  const shiftType=String(body.shiftType||currentShiftType());
  if(!['MORNING','NIGHT'].includes(shiftType))throw new Error('Chỉ được chọn Ca sáng hoặc Ca tối.');
  const fastStaff=await getStaffOptionsFast(branchId);
  const store=fastStaff===null?await getStore():null;
  const sourceStaff=fastStaff===null?(store.staffMembers||[]).filter(x=>x.active!==false&&!x.deleted&&String(x.branchId)===branchId):fastStaff;
  const assignedStaff=sourceStaff.filter(x=>requestedIds.includes(String(x.id))).map(x=>{const linked=users.find(u=>u.active!==false&&String(u.branchId||'')===branchId&&String(u.employeeCode||'').toLowerCase()===String(x.employeeCode||'').toLowerCase());return{id:String(x.id),userId:linked?.id||x.userId||null,username:linked?.username||x.username||'',employeeCode:x.employeeCode||'',fullName:x.fullName||'',role:linked?.role||x.role||'STAFF',areaId:linked?.areaId||x.areaId||null,areaName:linked?.areaName||x.areaName||''}});
  if(assignedStaff.length<2||assignedStaff.length!==requestedIds.length)throw new Error('Mỗi ca phải chọn tối thiểu 2 nhân sự đang hoạt động thuộc đúng cơ sở.');
  const primaryRecorder=assignedStaff.find(x=>x.id===String(body.primaryRecorderId||''));
  if(!primaryRecorder)throw new Error('Phải chọn một người ghi chính trong danh sách nhân sự trực ca.');
  const base={shiftDate:normalizeDateOnly(body.shiftDate||todayVN()),shiftType,branchId,branchName,areaId:null,areaName:'',roomId:null,autoCreated:auto};
  const items=await fetchRosterForShift(base);
  let residentCount=items.length;
  let shift=await createShiftFast(user,base,{branchName,assignedStaff,primaryRecorder,rosterItems:items});
  if(!shift){shift={id:uuid(),...base,status:'OPEN',assignedStaffIds:assignedStaff.map(x=>x.id),assignedStaff,assignedStaffNames:assignedStaff.map(x=>x.fullName),assignedStaffId:primaryRecorder.id,assignedStaffName:primaryRecorder.fullName,primaryRecorderId:primaryRecorder.id,primaryRecorderName:primaryRecorder.fullName,primaryRecorderCode:primaryRecorder.employeeCode,createdBy:user.sub,createdAt:new Date().toISOString()};await updateStore(store=>{store.shifts.push(shift);residentCount=applyRoster(store,shift,items);});}
  await audit(user,auto?'SHIFT_AUTO_CREATE':'SHIFT_CREATE','shift',shift.id,{residentCount,areaId:shift.areaId,branchId:shift.branchId});
  return {...shift,residentCount};
}
// Existing roster is authoritative: never create a resident from client payload.
router.get('/residents/:residentId/open-shift',allowPermission('CARE.VIEW','CARE.CREATE'),async(req,res)=>{
  const s=await getStore();const ids=new Set(s.shiftResidents.filter(x=>x.residentId===req.params.residentId&&x.bcareRosterState!=='RETAINED'&&visibleByScope(req.user,x)).map(x=>x.shiftId));
  const shifts=s.shifts.filter(x=>ids.has(x.id)&&careUnlocked(s,x)&&visibleByScope(req.user,x)).sort((a,b)=>String(b.shiftDate).localeCompare(String(a.shiftDate))||String(b.createdAt).localeCompare(String(a.createdAt)));
  res.json({success:true,data:shifts[0]||null});
});
router.post('/residents/:residentId/ensure-open-shift',allowPermission('CARE.CREATE'),async(req,res)=>{
  const s=await getStore();const branchId=req.user.role==='ADMIN'?String(req.body?.resident?.branchId||''):String(req.user.branchId||'');
  const ids=new Set(s.shiftResidents.filter(x=>x.residentId===req.params.residentId&&x.bcareRosterState!=='RETAINED'&&String(x.branchId)===branchId).map(x=>x.shiftId));
  const shifts=s.shifts.filter(x=>ids.has(x.id)&&String(x.branchId)===branchId&&careUnlocked(s,x)&&x.shiftType===currentShiftType()&&x.shiftDate===(currentShiftType()==='NIGHT'&&Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',hourCycle:'h23'}).format(new Date()))<6?dateVN(new Date(Date.now()-86400000)):todayVN()));
  if(shifts.length!==1)return res.status(422).json({success:false,message:shifts.length?'Có nhiều ca phù hợp; mở ca cụ thể để ghi nhận.':'Chưa có NCT trong ca hiện tại. Tạo ca hoặc cập nhật danh sách ca trước.'});
  res.json({success:true,data:shifts[0]});
});

// Lightweight alert counter: no dashboard bundle, media signing or daily reports.
// Cached only per server process and authorization scope, max 5 seconds.
const alertCountsCache=new Map();
router.get('/dashboard/alert-counts',allowPermission('DASHBOARD.VIEW'),async(req,res)=>{
  const scope=req.user.role==='ADMIN'?'ADMIN':`BRANCH:${String(req.user.branchId||'')}`;
  if(scope==='BRANCH:')return res.status(403).json({success:false,message:'Tài khoản chưa có phạm vi cơ sở.'});
  const now=Date.now(), cached=alertCountsCache.get(scope);
  if(cached && cached.expiresAt>now)return res.json({success:true,data:cached.data});
  if(cached?.promise)return res.json({success:true,data:await cached.promise});
  const promise=(async()=>{
    const db=getPool();
    if(db){
      const params=req.user.role==='ADMIN'?[]:[String(req.user.branchId)];
      const where=`c.deleted=FALSE AND c.attention_level IN ('RED','YELLOW') AND COALESCE(c.attention_status,'OPEN')<>'RESOLVED' ${params.length?'AND c.branch_id=$1':''}`;
      // Match the dashboard rule: one active alert per resident, RED outranks YELLOW.
      const result=await db.query(`SELECT COUNT(*) FILTER (WHERE level='RED')::int AS red, COUNT(*) FILTER (WHERE level='YELLOW')::int AS yellow FROM (SELECT DISTINCT ON (c.branch_id,c.bcare_resident_id) c.attention_level AS level FROM care_records c WHERE ${where} ORDER BY c.branch_id,c.bcare_resident_id, CASE c.attention_level WHEN 'RED' THEN 0 ELSE 1 END,c.occurred_at DESC) active`,params);
      return {openRed:Number(result.rows[0]?.red||0),openYellow:Number(result.rows[0]?.yellow||0)};
    }
    const store=await getStore();
    const selected=prioritizeOutstanding(store.changeLogs.filter(x=>!x.deleted&&visibleByScope(req.user,x)));
    return {openRed:selected.filter(x=>x.attentionLevel==='RED').length,openYellow:selected.filter(x=>x.attentionLevel==='YELLOW').length};
  })();
  alertCountsCache.set(scope,{promise,expiresAt:0});
  try{
    const data=await promise;
    alertCountsCache.set(scope,{data,expiresAt:Date.now()+5000});
    if(alertCountsCache.size>100)for(const [key,value] of alertCountsCache)if(value.expiresAt<Date.now())alertCountsCache.delete(key);
    res.set('Cache-Control','private, no-store');
    return res.json({success:true,data});
  }catch(error){alertCountsCache.delete(scope);throw error}
});

router.get('/dashboard',allowPermission('DASHBOARD.VIEW'),async(req,res)=>{
  const date=normalizeDateOnly(req.query.date||todayVN());
  const fast=await getDashboardBundleFast(req.user,date);
  const s=fast?{shifts:fast.shifts,shiftResidents:fast.residents,changeLogs:fast.changes,handovers:fast.handovers||[],toiletingLogs:fast.toilets}:await getStore();
  const shifts=s.shifts.filter(x=>String(x.shiftDate)===date&&visibleByScope(req.user,x));
  const ids=new Set(shifts.map(x=>x.id));
  const residents=s.shiftResidents.filter(x=>ids.has(x.shiftId)&&visibleByScope(req.user,x));
  const changes=(fast?s.changeLogs:s.changeLogs.filter(x=>!x.deleted&&visibleByScope(req.user,x)&&dateVN(x.occurredAt||x.createdAt)===date)).map(normalizeCare);
  const handovers=(s.handovers||[]).filter(x=>ids.has(x.shiftId));
  const allVisibleChanges=fast?fast.outstanding:s.changeLogs.filter(x=>!x.deleted&&visibleByScope(req.user,x));
  const focus=buildCareFocus({date,dayRows:changes,openRecords:allVisibleChanges,resolvedRecords:fast?fast.resolved:allVisibleChanges});
  const outstanding=focus.alerts;
  const alertPage=pageItems(outstanding,req.query.alertPage,5);
  const byCategory=changes.reduce((a,x)=>{for(const code of new Set(x.categoryCodes?.length?x.categoryCodes:[x.category]))a[code]=(a[code]||0)+1;return a},{});
  const shiftStatus=Object.entries(shifts.reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{})).map(([status,count])=>({status,count}));
  const alerts=alertPage.items.map(x=>({id:x.id,residentId:x.residentId,residentName:x.residentName,shiftId:x.shiftId,areaName:x.areaName||'',roomName:x.roomName||'',bedName:x.bedName||'',image:x.image||x.woundImages?.[0]?.dataUrl||'',level:x.attentionLevel,attentionLevel:x.attentionLevel,attentionStatus:x.attentionStatus,attentionProgress:x.attentionProgress,intervention:x.intervention,latestContent:x.content,latestAt:x.occurredAt||x.createdAt,vitals:x.vitals||null,branchName:x.branchName||'',requiresHandover:x.requiresHandover}));
  // Only actual values count as measurements; empty vital objects are excluded.
  const vitalFields=['pulse','temperature','bpSys','bpDia','spo2','respiratoryRate','bloodGlucose','insulinDoseUnits'];
  const vitalReadings=changes.filter(x=>vitalFields.some(field=>x.vitals?.[field]!=null&&x.vitals[field]!==''))
    .sort((a,b)=>String(b.occurredAt||b.createdAt).localeCompare(String(a.occurredAt||a.createdAt))||String(b.createdAt||'').localeCompare(String(a.createdAt||''))||String(b.id).localeCompare(String(a.id)))
    .map(x=>({id:x.id,shiftId:x.shiftId,residentId:x.residentId,residentName:x.residentName,
      branchId:x.branchId,branchName:x.branchName||'',areaName:x.areaName||'',roomName:x.roomName||'',bedName:x.bedName||'',
      occurredAt:x.occurredAt||x.createdAt,createdByName:x.createdByName||'',vitals:x.vitals,
      attentionLevel:x.attentionLevel,attentionStatus:x.attentionStatus,attentionProgress:x.attentionProgress,content:x.content||'',intervention:x.intervention||'',
      requiresHandover:!!x.requiresHandover,followUp:x.followUp||''}));
  const latestByResident=new Map();
  for(const row of vitalReadings){const key=JSON.stringify([String(row.branchId||''),String(row.residentId)]);if(!latestByResident.has(key))latestByResident.set(key,row)}
  const vitalSummary={measurements:vitalReadings.length,residents:latestByResident.size,
    red:vitalReadings.filter(x=>x.vitals.alertLevel==='RED').length,
    yellow:vitalReadings.filter(x=>x.vitals.alertLevel==='YELLOW').length,
    normal:vitalReadings.filter(x=>!x.vitals.alertLevel||x.vitals.alertLevel==='NORMAL').length};
  const readingBranches=[...new Map(vitalReadings.map(x=>[String(x.branchId||''),x.branchName||String(x.branchId||'Chưa có cơ sở')])).entries()];
  const q=String(req.query.q||'').trim().toLocaleLowerCase('vi').slice(0,200),readingBranch=String(req.query.readingBranch||''),level=String(req.query.level||'');
  const readingRows=(req.query.view==='latest'?[...latestByResident.values()]:vitalReadings).filter(x=>(!readingBranch||String(x.branchId)===readingBranch)&&(!level||(x.vitals?.alertLevel||'NORMAL')===level)&&(!q||[x.residentName,x.residentId,x.branchName,x.areaName,x.roomName,x.bedName,x.createdByName].join(' ').toLocaleLowerCase('vi').includes(q)));
  res.json({success:true,data:{date,todayShifts:shifts.length,uniqueResidents:new Set([...residents,...changes].filter(x=>x.residentId).map(residentKey)).size,changeLogs:changes.length,openRed:outstanding.filter(x=>x.attentionLevel==='RED').length,openYellow:outstanding.filter(x=>x.attentionLevel==='YELLOW').length,resolvedToday:focus.summary.resolvedInDay,careFocus:focus.summary,categorySummary:focus.categories,alertPagination:{page:alertPage.page,pages:alertPage.pages,total:alertPage.total,limit:alertPage.limit},requiresHandover:changes.filter(x=>x.requiresHandover).length,pendingReceive:handovers.filter(x=>x.confirmedAt&&!x.receivedAt).length,byCategory,shiftStatus,alerts,vitalSummary,readingBranches,vitalReadings:readingRows}});
});
router.get('/shifts/:id/glucose-schedule',allowPermission('SHIFT.VIEW'),async(req,res)=>{
  const store=await getStore(),shift=store.shifts.find(x=>x.id===req.params.id);
  if(!shift||!canAccessShift(req.user,shift))return res.status(404).json({success:false,message:'Không tìm thấy ca'});
  const residents=store.shiftResidents.filter(x=>x.shiftId===shift.id),ids=residents.map(x=>String(x.residentId));
  if(!ids.length)return res.json({success:true,data:[]});
  const db=getPool();if(!db)return res.status(503).json({success:false,message:'Lịch đo đường huyết cần PostgreSQL.'});
  const result=await db.query(`SELECT resident_id,enabled,interval_days,next_due_date FROM care_glucose_schedules WHERE branch_id=$1 AND resident_id=ANY($2::text[])`,[shift.branchId,ids]);
  const schedule=new Map(result.rows.map(x=>[String(x.resident_id),x]));
  res.json({success:true,data:residents.map(r=>{const x=schedule.get(String(r.residentId));return {residentId:r.residentId,fullName:r.fullName,enabled:!!x?.enabled,intervalDays:x?.interval_days||7,nextDueDate:x?.next_due_date?dateVN(x.next_due_date):null,overdue:!!x?.enabled&&dateVN(x.next_due_date)<=todayVN()}})});
});
router.put('/shifts/:id/glucose-schedule/:residentId',allowPermission('CARE.UPDATE'),async(req,res)=>{
  const store=await getStore(),shift=store.shifts.find(x=>x.id===req.params.id),resident=store.shiftResidents.find(x=>x.shiftId===req.params.id&&String(x.residentId)===req.params.residentId);
  if(!shift||!canAccessShift(req.user,shift)||!resident)return res.status(404).json({success:false,message:'Không tìm thấy NCT trong ca'});
  if(shift.status!=='OPEN')return res.status(423).json({success:false,message:'Ca đã bàn giao, không thể sửa lịch.'});
  if(typeof req.body?.enabled!=='boolean')return res.status(422).json({success:false,message:'Thiếu trạng thái lịch theo dõi.'});
  const intervalDays=Number(req.body.intervalDays||7);
  if(!Number.isInteger(intervalDays)||intervalDays<1||intervalDays>365)return res.status(422).json({success:false,message:'Chu kỳ phải từ 1 đến 365 ngày.'});
  const db=getPool();if(!db)return res.status(503).json({success:false,message:'Lịch đo đường huyết cần PostgreSQL.'});
  await db.query(`INSERT INTO care_glucose_schedules(resident_id,branch_id,enabled,interval_days,next_due_date,updated_by) VALUES($1,$2,$3,$4,COALESCE((SELECT MAX(c.occurred_at::date)+$4 FROM care_records c JOIN care_record_vitals v ON v.care_record_id=c.id WHERE c.bcare_resident_id=$1 AND c.branch_id=$2 AND c.deleted=FALSE AND v.blood_glucose IS NOT NULL),CURRENT_DATE),$5) ON CONFLICT(resident_id) DO UPDATE SET enabled=$3,interval_days=$4,branch_id=$2,updated_by=$5,updated_at=NOW()`,[resident.residentId,shift.branchId,req.body.enabled,intervalDays,req.user.sub]);
  await audit(req.user,'GLUCOSE_SCHEDULE_UPDATE','resident',resident.residentId,{enabled:req.body.enabled,intervalDays});
  res.json({success:true});
});
router.get('/shifts',allowPermission('SHIFT.VIEW'),async(req,res)=>{
  if(req.query.page!==undefined||req.query.pageSize!==undefined){
    const options=shiftPageOptions(req.query),fast=await getShiftsPageFast(req.user,options);
    if(fast)return res.json({success:true,...fast});
    const store=await getStore();
    const rows=store.shifts.filter(x=>canAccessShift(req.user,x));
    const result=paginateShiftRows(rows,options);
    result.data=result.data.map(x=>({...x,residentCount:shiftResidentCount(store,x.id)}));
    return res.json({success:true,...result});
  }
  const fast=await getShiftsFast(req.user);if(fast)return res.json({success:true,data:fast});
  const store=await getStore();
  const rows=store.shifts.filter(x=>canAccessShift(req.user,x)).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).map(x=>({...x,residentCount:shiftResidentCount(store,x.id)}));
  res.json({success:true,data:rows});
});
router.get('/shifts/roster-sync-options',allowRoles('ADMIN'),allowPermission('SHIFT.UPDATE'),async(req,res)=>{
  res.json({success:true,data:await listRosterSyncOptions()});
});
router.get('/shifts/roster-sync-status',allowRoles('ADMIN'),allowPermission('SHIFT.UPDATE'),async(req,res)=>{
  res.set('Cache-Control','no-store');res.json({success:true,data:await rosterBatchStatus()});
});
router.post('/shifts/roster-sync-all',allowRoles('ADMIN'),allowPermission('SHIFT.UPDATE'),async(req,res)=>{
  res.status(202).json({success:true,data:await startRosterBatch(req.user)});
});
router.get('/shifts/staff-options',allowPermission('SHIFT.CREATE','SHIFT.UPDATE'),async(req,res)=>{const requestedBranchId=String(req.query.branchId||''),branchId=req.user.role==='ADMIN'?requestedBranchId:String(req.user.branchId||'');if(!branchId)return res.status(400).json({success:false,message:'Thiếu cơ sở.'});const fast=await getStaffOptionsFast(branchId);if(fast!==null)return res.json({success:true,data:fast});const store=await getStore();const staff=(store.staffMembers||[]).filter(x=>x.active!==false&&!x.deleted&&String(x.branchId)===String(branchId)).map(x=>({id:x.id,userId:x.userId||null,username:x.username||'',employeeCode:x.employeeCode,fullName:x.fullName,role:x.role||'STAFF',areaId:x.areaId||null,areaName:x.areaName||''}));res.json({success:true,data:staff})});
router.post('/shifts',allowPermission('SHIFT.CREATE'),async(req,res)=>{try{res.status(201).json({success:true,data:await createShift(req.user,req.body||{})})}catch(e){res.status(400).json({success:false,message:e.message})}});
router.patch('/shifts/:id/staff',allowPermission('SHIFT.UPDATE'),async(req,res)=>{const s=await getStore(),shift=s.shifts.find(x=>x.id===req.params.id);if(!shift||!visibleByScope(req.user,shift))return res.status(404).json({success:false,message:'Không tìm thấy ca'});if(shift.status!=='OPEN')return res.status(422).json({success:false,message:'Ca đã ký bàn giao; không được đổi danh sách người trực đã dùng để đối chất.'});const requestedIds=[...new Set((Array.isArray(req.body?.assignedStaffIds)?req.body.assignedStaffIds:[]).map(String).filter(Boolean))];const users=await getUsers();const assignedStaff=(s.staffMembers||[]).filter(x=>requestedIds.includes(x.id)&&x.active!==false&&!x.deleted&&String(x.branchId)===String(shift.branchId)).map(x=>{const linked=users.find(u=>u.active&&u.branchId===shift.branchId&&String(u.employeeCode||'').toLowerCase()===String(x.employeeCode).toLowerCase());return{id:x.id,userId:linked?.id||x.userId||null,username:linked?.username||x.username||'',employeeCode:x.employeeCode,fullName:x.fullName,role:linked?.role||x.role||'STAFF',areaId:linked?.areaId||x.areaId||null,areaName:linked?.areaName||x.areaName||''}});if(assignedStaff.length<2||assignedStaff.length!==requestedIds.length)return res.status(422).json({success:false,message:'Mỗi ca phải chọn tối thiểu 2 nhân viên đang hoạt động trong danh sách cơ sở.'});const primaryRecorder=assignedStaff.find(x=>x.id===String(req.body?.primaryRecorderId||''));if(!primaryRecorder)return res.status(422).json({success:false,message:'Phải chọn một người ghi chính trong danh sách nhân sự trực ca.'});let updated={...shift,assignedStaffIds:assignedStaff.map(x=>x.id),assignedStaff,assignedStaffNames:assignedStaff.map(x=>x.fullName),assignedStaffId:primaryRecorder.id,assignedStaffName:primaryRecorder.fullName,primaryRecorderId:primaryRecorder.id,primaryRecorderName:primaryRecorder.fullName,primaryRecorderCode:primaryRecorder.employeeCode,staffUpdatedAt:new Date().toISOString(),staffUpdatedBy:req.user.sub};const fastUpdated=await updateShiftStaffFast(shift.id,req.user,{assignedStaff,primaryRecorder});if(!fastUpdated)await updateStore(store=>{const row=store.shifts.find(x=>x.id===shift.id);Object.assign(row,updated)});await audit(req.user,'SHIFT_STAFF_UPDATE','shift',shift.id,{assignedStaffIds:updated.assignedStaffIds,assignedStaffNames:updated.assignedStaffNames,primaryRecorderId:updated.primaryRecorderId});res.json({success:true,data:updated})});
router.post('/shifts/:id/refresh-roster',allowPermission('SHIFT.UPDATE'),async(req,res)=>{
  const id=req.params.id;
  const fastRows=await getShiftsFast(req.user);let shift=fastRows?.find(x=>x.id===id);
  if(!fastRows){const s=await getStore();shift=s.shifts.find(x=>x.id===id&&visibleByScope(req.user,x));if(shift&&!careUnlocked(s,shift))return res.status(422).json({success:false,message:'Ca đã khóa hoặc bàn giao.'});}
  if(!shift)return res.status(404).json({success:false,message:'Không tìm thấy ca'});
  if(shift.status!=='OPEN'||shift.lockedAt||shift.lockedBy)return res.status(422).json({success:false,message:'Ca đã khóa/bàn giao nên không thể đồng bộ lại NCT.'});
  try{
    const result=await refreshRoster(req.user,shift);
    res.json({success:true,data:{id,...result}});
  }catch(e){res.status(e.status||502).json({success:false,message:e.status===409?e.message:'Không đồng bộ được NCT từ BCare; kiểm tra kết nối và thử lại.'})}
});
function inspectDemoShiftForDelete(store,id) {
  const shift = store.shifts.find(x=>String(x.id)===id);
  if (!shift) return {notFound:true};
  const changes = store.changeLogs.filter(x=>String(x.shiftId)===id);
  const toilets = store.toiletingLogs.filter(x=>String(x.shiftId)===id);
  const counts = {
    changes:changes.filter(x=>x.deleted!==true).length,
    toileting:toilets.filter(x=>x.deleted!==true).length,
    deletedChanges:changes.filter(x=>x.deleted===true).length,
    deletedToileting:toilets.filter(x=>x.deleted===true).length,
    handovers:store.handovers.filter(x=>String(x.shiftId)===id).length,
    images:changes.reduce((sum,x)=>sum+(Array.isArray(x.woundImages)?x.woundImages.length:0),0)
  };
  return {...shiftDeletePlan(shift,counts),shift:{id,shiftDate:shift.shiftDate,shiftType:shift.shiftType,branchId:shift.branchId}};
}

router.get('/shifts/:id/delete-preview',allowRoles('ADMIN'),allowPermission('SHIFT.DELETE'),async(req,res)=>{
  const plan = await getShiftDeletePreviewFast(req.user,req.params.id) || inspectDemoShiftForDelete(await getStore(),req.params.id);
  if (plan.notFound) return res.status(404).json({success:false,message:'Không tìm thấy ca'});
  res.set('Cache-Control','no-store');
  res.json({success:true,data:plan});
});

router.delete('/shifts/:id',allowRoles('ADMIN'),allowPermission('SHIFT.DELETE'),async(req,res)=>{
  const id = req.params.id;
  const request = validateShiftDeleteRequest(id,req.body);
  try {
    const fast = await deleteShiftFast(req.user,id,req.body);
    if (fast) {
      if (fast.notFound) return res.status(404).json({success:false,message:'Không tìm thấy ca'});
      return res.json({success:true,deletedRecords:fast.counts});
    }
    // JSON demo only. Re-check inside the serialized mutation and save the
    // audit in the same operation; never delete a live care record.
    const result = await updateStore(store=>{
      const plan = inspectDemoShiftForDelete(store,id);
      if (plan.notFound) throw Object.assign(new Error('Không tìm thấy ca'),{status:404});
      assertShiftDeleteAllowed(plan,request);
      if (plan.requiresPurge) {
        store.changeLogs = store.changeLogs.filter(x=>String(x.shiftId)!==id || x.deleted!==true);
        store.toiletingLogs = store.toiletingLogs.filter(x=>String(x.shiftId)!==id || x.deleted!==true);
      }
      store.shifts = store.shifts.filter(x=>String(x.id)!==id);
      store.shiftResidents = store.shiftResidents.filter(x=>String(x.shiftId)!==id);
      store.auditLogs.unshift(shiftDeleteAuditRow(req.user,plan.shift,request,plan.counts));
      return plan.counts;
    });
    return res.json({success:true,deletedRecords:result});
  } catch(error) {
    if (error.code==='23503') return res.status(409).json({success:false,message:'Ca có dữ liệu liên kết cần bảo toàn. Không xóa; mọi thay đổi đã được hoàn tác.'});
    if (error.code==='55P03'||error.code==='40P01'||error.code==='40001') return res.status(409).json({success:false,message:'Ca đang được cập nhật. Vui lòng thử lại sau.'});
    throw error;
  }
});
router.post('/shifts/:id/repair-unconfirmed',allowRoles('ADMIN'),async(req,res)=>{
 let repaired;
 await updateStore(store=>{
  const shift=store.shifts.find(x=>String(x.id)===req.params.id);
  if(!shift)throw Object.assign(new Error('Không tìm thấy ca.'),{status:404});
  const access=shiftWorkAccess(req.user,store,shift);
  if(!access.canRepair)throw Object.assign(new Error(access.hasSignature?'Ca đã ký/nhận bàn giao, không được khôi phục bằng chức năng này.':'Ca không có lỗi trạng thái khóa chưa ký cần khôi phục.'),{status:409});
  const before=shift.status;shift.status='OPEN';shift.lockedAt=null;shift.lockedBy=null;repaired={...shift,previousStatus:before};
 });
 await audit(req.user,'SHIFT_REPAIR_UNCONFIRMED','shift',repaired.id,{previousStatus:repaired.previousStatus,newStatus:'OPEN',reason:'Khôi phục trạng thái khóa khi không có dấu vết ký hoặc nhận bàn giao'});
 res.json({success:true,data:repaired});
});
router.get('/shifts/:id',allowPermission('SHIFT.VIEW'),async(req,res)=>{
  const fast=await getShiftDetailFast(req.user,req.params.id);if(fast){if(fast.notFound)return res.status(404).json({success:false,message:'Không tìm thấy ca hoặc bạn không thuộc ca trực này'});const hr=await getPool().query('SELECT id,shift_id,confirmed_at,confirmed_by_name_cache,received_at FROM handovers WHERE shift_id=$1',[fast.shift.id]);const accessStore={handovers:hr.rows.map(h=>({id:h.id,shiftId:h.shift_id,confirmedAt:h.confirmed_at,confirmedByName:h.confirmed_by_name_cache,receivedAt:h.received_at}))};return res.json({success:true,data:{...fast,workAccess:shiftWorkAccess(req.user,accessStore,fast.shift)}});}
  const s=await getStore(),shift=s.shifts.find(x=>x.id===req.params.id);if(!shift||!canAccessShift(req.user,shift))return res.status(404).json({success:false,message:'Không tìm thấy ca hoặc bạn không thuộc ca trực này'});const residents=s.shiftResidents.filter(x=>x.shiftId===shift.id&&visibleByScope(req.user,x));const changes=s.changeLogs.filter(x=>x.shiftId===shift.id&&!x.deleted).map(withAttention);const toileting=s.toiletingLogs.filter(x=>x.shiftId===shift.id&&!x.deleted);const alertIds=new Set(changes.filter(x=>x.attentionLevel&&x.attentionStatus==='OPEN').map(x=>x.residentId));const alerts=residents.filter(x=>alertIds.has(x.residentId));res.json({success:true,data:{shift,residents,changes,toileting,alerts,carriedForward:carryForward({...s,changeLogs:s.changeLogs.map(withAttention)},shift,residents),workAccess:shiftWorkAccess(req.user,s,shift)}});
});
router.get('/shifts/:id/residents/:residentId/history',allowPermission('CARE.VIEW'),async(req,res)=>{
  const offset=Number(req.query.offset||0),limit=20;
  if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return res.status(422).json({success:false,message:'Vị trí lịch sử không hợp lệ.'});
  const fast=await getResidentCareHistoryFast(req.user,req.params.id,req.params.residentId,{offset,limit});
  if(fast){if(fast.notFound)return res.status(404).json({success:false,message:'Không tìm thấy NCT trong ca được phép xem.'});return res.json({success:true,data:fast});}
  const s=await getStore(),shift=s.shifts.find(x=>x.id===req.params.id);
  const roster=shift&&s.shiftResidents.some(x=>x.shiftId===shift.id&&String(x.residentId)===req.params.residentId&&visibleByScope(req.user,x));
  if(!shift||!canAccessShift(req.user,shift)||!roster)return res.status(404).json({success:false,message:'Không tìm thấy NCT trong ca được phép xem.'});
  const shifts=new Map(s.shifts.map(x=>[String(x.id),x]));
  const rows=s.changeLogs.filter(x=>!x.deleted&&String(x.residentId)===req.params.residentId&&String(x.branchId)===String(shift.branchId)&&
    (String(x.shiftId)===String(shift.id)||isEarlierShift(shifts.get(String(x.shiftId)),shift)))
    .sort((a,b)=>(Date.parse(b.occurredAt||b.createdAt)||0)-(Date.parse(a.occurredAt||a.createdAt)||0)||String(a.id).localeCompare(String(b.id),'en'));
  const items=rows.slice(offset,offset+limit).map(x=>({...withAttention(x),woundImages:undefined,image:undefined,
    sourceShiftDate:shifts.get(String(x.shiftId))?.shiftDate,sourceShiftType:shifts.get(String(x.shiftId))?.shiftType}));
  res.json({success:true,data:{items,nextOffset:offset+limit<rows.length?offset+limit:null}});
});
router.post('/change-logs',allowPermission('CARE.CREATE'),async(req,res)=>{
  const validation=validateCareText(req.body||{},{allowPending:true});
  if(!validation.valid)return res.status(422).json({success:false,message:Object.values(validation.errors).join(' '),fields:validation.errors});
  const b=validation.data,s=await getStore(),shift=s.shifts.find(x=>x.id===b.shiftId);if(!shift||!canAccessShift(req.user,shift))return res.status(404).json({success:false,message:'Ca không hợp lệ hoặc bạn không thuộc ca trực'});const duplicate=b.clientRequestId&&s.changeLogs.find(x=>x.clientRequestId===b.clientRequestId&&x.createdBy===req.user.sub);if(duplicate)return res.json({success:true,data:withAttention(duplicate),duplicate:true});if(!careUnlocked(s,shift))return res.status(422).json({success:false,message:'Ca đã ký bàn giao nên bị khóa. Chỉ quản trị viên mới được sửa hoặc xóa bản ghi đã có; không được thêm mới.'});
  const allowedEvents=new Set(['OBSERVATION','FALL','PAIN','MEAL','RESPIRATORY','SKIN','BEHAVIOR','FAMILY','OTHER']);
  const eventCodes=Array.isArray(b.eventCodes)?[...new Set(b.eventCodes)]:[b.eventType==='HOSPITAL'?'OBSERVATION':(b.eventType||'OBSERVATION')];
  if(eventCodes.includes('FALL'))eventCodes.splice(eventCodes.indexOf('FALL'),1),eventCodes.unshift('FALL');
  const residentStatus=b.residentStatus||(b.eventType==='HOSPITAL'?'HOSPITAL':'IN_FACILITY');
  const categoryCodes=Array.isArray(b.categoryCodes)?[...new Set(b.categoryCodes)]:[b.category];
  if(!categoryCodes.length||categoryCodes.some(code=>typeof code!=='string'||!careCategories.has(code)))return res.status(422).json({success:false,message:'Phải chọn ít nhất một nhóm ghi nhận hợp lệ.'});
  if(!eventCodes.length||eventCodes.some(code=>typeof code!=='string'||!allowedEvents.has(code))||!['IN_FACILITY','HOME_LEAVE','HOSPITAL'].includes(residentStatus))return res.status(422).json({success:false,message:'Trạng thái NCT hoặc nội dung ghi nhận không hợp lệ.'});
  const inRoster=s.shiftResidents.find(x=>x.shiftId===shift.id&&x.residentId===b.residentId&&visibleByScope(req.user,x));if(!inRoster||inRoster.bcareRosterState==='RETAINED')return res.status(422).json({success:false,message:'NCT không còn trong danh sách BCare của ca. Chỉ giữ lịch sử đã ghi.'});
  if(!b.residentId||!b.category)return res.status(400).json({success:false,message:'Thiếu NCT hoặc nhóm ghi nhận'});
  const occurredAt=b.occurredAt?new Date(b.occurredAt):new Date();if(Number.isNaN(occurredAt.getTime())||occurredAt.getTime()>Date.now()+5*60*1000)return res.status(422).json({success:false,message:'Thời điểm ghi nhận không hợp lệ hoặc đang ở tương lai.'});
  let vitals,woundImages;try{vitals=normalizeVitals(b.vitals,b.insulin);woundImages=sanitizeWoundImages(b.woundImages)}catch(e){return res.status(422).json({success:false,message:e.message})}
  const performer=b.performerStaffId?(shift.assignedStaff||[]).find(x=>String(x.id)===String(b.performerStaffId)):null;
  if(b.performerStaffId&&!performer)return res.status(422).json({success:false,message:'Người thực hiện phải thuộc phân công của ca.'});
  const row={id:uuid(),performerStaffId:performer?.id||null,performerStaffName:performer?.fullName||'',clientRequestId:String(b.clientRequestId||''),shiftId:b.shiftId,residentId:b.residentId,residentName:inRoster.fullName||'',category:categoryCodes[0],categoryCodes,eventType:eventCodes[0],eventCodes,residentStatus,priority:['LOW','MEDIUM','HIGH'].includes(b.priority)?b.priority:'LOW',occurredAt:occurredAt.toISOString(),content:String(b.content).trim(),intervention:b.intervention||'',notifiedTo:b.notifiedTo||'',vitals,woundImages,requiresHandover:!!b.requiresHandover,followUp:b.followUp||'',branchId:shift.branchId,branchName:shift.branchName||'',areaId:inRoster.areaId||null,areaName:inRoster.areaName||'',roomName:inRoster.roomName||'',bedName:inRoster.bedName||'',image:inRoster.image||'',createdBy:req.user.sub,createdByName:req.user.fullName,createdAt:new Date().toISOString(),deleted:false};row.attentionLevel=attentionLevel(row);row.attentionStatus=row.attentionLevel?'OPEN':null;
  const finalValidation=validateCareText(row,{allowPending:row.attentionLevel==='YELLOW'});
  if(!finalValidation.valid)return res.status(422).json({success:false,message:Object.values(finalValidation.errors).join(' '),fields:finalValidation.errors});
  await updateStore(store=>{const currentShift=store.shifts.find(x=>x.id===row.shiftId);if(!currentShift||!canAccessShift(req.user,currentShift)||!careUnlocked(store,currentShift)){const error=new Error('Ca đã khóa hoặc không còn quyền ghi.');error.status=409;throw error}if(row.performerStaffId&&!(currentShift.assignedStaff||[]).some(x=>String(x.id)===String(row.performerStaffId))){const error=new Error('Phân công người thực hiện đã thay đổi.');error.status=409;throw error}const existing=row.clientRequestId&&store.changeLogs.find(x=>x.clientRequestId===row.clientRequestId&&x.createdBy===row.createdBy);if(existing){Object.assign(row,existing);return}const sr=store.shiftResidents.find(x=>x.shiftId===row.shiftId&&x.residentId===row.residentId);if(!sr||sr.bcareRosterState==='RETAINED')throw Object.assign(new Error('Danh sách NCT đã thay đổi. Vui lòng tải lại ca.'),{status:409});
  // Snapshot current location at commit time, not from an older client or cached read.
  Object.assign(row,{residentName:sr.fullName||'',areaId:sr.areaId||null,areaName:sr.areaName||'',roomName:sr.roomName||'',bedName:sr.bedName||'',image:sr.image||''});store.changeLogs.unshift(row);sr.derivedStatus=row.requiresHandover?'REQUIRES_HANDOVER':'RECORDED_CHANGE'});if(vitals?.bloodGlucose!=null&&getPool())await getPool().query(`UPDATE care_glucose_schedules SET next_due_date=($2::date+interval_days),updated_at=NOW() WHERE resident_id=$1 AND enabled`,[row.residentId,dateVN(row.occurredAt)]);await audit(req.user,'CHANGE_CREATE','change_log',row.id,{residentId:row.residentId,category:row.category,priority:row.priority});if(row.attentionLevel==='RED')void notifyUrgentCreated(row).then(result=>result.sent&&audit(req.user,'TELEGRAM_URGENT_SENT','change_log',row.id,{messageId:result.messageId})).catch(error=>console.error('Telegram urgent alert failed:',error.message));res.status(201).json({success:true,data:withAttention(row)});
});
router.patch('/change-logs/:id',allowPermission('CARE.UPDATE'),async(req,res)=>{
  const b=req.body||{},s=await getStore(),old=s.changeLogs.find(x=>x.id===req.params.id&&!x.deleted);
  if(!old)return res.status(404).json({success:false,message:'Không tìm thấy bản ghi'});
  const shift=s.shifts.find(x=>x.id===old.shiftId);
  if(!shift||!canAccessShift(req.user,shift)||!visibleByScope(req.user,old))return res.status(403).json({success:false,message:'Không có quyền sửa bản ghi này'});
  if(!careUnlocked(s,shift))return res.status(423).json({success:false,message:'Ca đã bàn giao, không thể sửa ghi nhận.'});
  if(req.user.role==='CAREGIVER'&&old.createdBy!==req.user.sub)return res.status(403).json({success:false,message:'Không có quyền sửa bản ghi này'});
  const categoryCodes=b.categoryCodes===undefined?old.categoryCodes:(Array.isArray(b.categoryCodes)?[...new Set(b.categoryCodes)]:[]);
  if(!categoryCodes.length||categoryCodes.some(code=>!careCategories.has(code)))return res.status(422).json({success:false,message:'Chọn ít nhất một nhóm ghi nhận hợp lệ.'});
  const residentStatus=b.residentStatus??old.residentStatus,priority=b.priority??old.priority;
  if(!['IN_FACILITY','HOME_LEAVE','HOSPITAL'].includes(residentStatus)||!['LOW','MEDIUM','HIGH'].includes(priority))return res.status(422).json({success:false,message:'Trạng thái hoặc mức ưu tiên không hợp lệ.'});
  const occurredAt=b.occurredAt?new Date(b.occurredAt):new Date(old.occurredAt);
  if(Number.isNaN(occurredAt.getTime())||occurredAt.getTime()>Date.now()+5*60*1000)return res.status(422).json({success:false,message:'Thời điểm không hợp lệ.'});
  const validation=validateCareText({content:Object.prototype.hasOwnProperty.call(b,'content')?b.content:old.content,intervention:Object.prototype.hasOwnProperty.call(b,'intervention')?b.intervention:old.intervention},{allowPending:true});
  if(!validation.valid)return res.status(422).json({success:false,message:Object.values(validation.errors).join(' '),fields:validation.errors});
  let vitals=old.vitals,woundImages=old.woundImages;
  try{if(b.vitals!==undefined||b.insulin!==undefined)vitals=normalizeVitals(b.vitals,b.insulin);if(b.woundImages!==undefined)woundImages=sanitizeWoundImages(b.woundImages)}catch(e){return res.status(422).json({success:false,message:e.message})}
  const performerId=b.performerStaffId===undefined?old.performerStaffId:b.performerStaffId;
  const performer=performerId?(shift.assignedStaff||[]).find(x=>String(x.id)===String(performerId)):null;
  if(b.performerStaffId&& !performer)return res.status(422).json({success:false,message:'Người thực hiện không thuộc ca.'});
  const next={...old,performerStaffId:performerId||null,performerStaffName:performer?.fullName||old.performerStaffName||'',category:categoryCodes[0],categoryCodes,residentStatus,priority,occurredAt:occurredAt.toISOString(),content:validation.data.content,intervention:validation.data.intervention,requiresHandover:typeof b.requiresHandover==='boolean'?b.requiresHandover:old.requiresHandover,followUp:String(b.followUp??old.followUp).trim(),vitals,woundImages,updatedBy:req.user.sub,updatedByName:req.user.fullName,updatedAt:new Date().toISOString()};
  if(b.insulin!==undefined)next.insulin=b.insulin;
  next.attentionLevel=attentionLevel(next);
  const finalValidation=validateCareText(next,{allowPending:next.attentionLevel==='YELLOW'});
  if(!finalValidation.valid)return res.status(422).json({success:false,message:Object.values(finalValidation.errors).join(' '),fields:finalValidation.errors});
  next.attentionStatus=next.attentionLevel?(old.attentionStatus==='RESOLVED'&&old.attentionLevel===next.attentionLevel?'RESOLVED':'OPEN'):null;
  await updateStore(store=>{const row=store.changeLogs.find(x=>x.id===old.id);if(!row)throw new Error('Bản ghi không còn tồn tại.');const currentShift=store.shifts.find(x=>x.id===row.shiftId);if(!currentShift||!careUnlocked(store,currentShift)){const error=new Error('Ca đã khóa; tải lại dữ liệu.');error.status=409;throw error}if((row.updatedAt||row.createdAt)!==(old.updatedAt||old.createdAt)||row.deleted){const error=new Error('Bản ghi đã được sửa trên thiết bị khác; tải lại trước khi lưu.');error.status=409;throw error}Object.assign(row,next)});
  await audit(req.user,'CHANGE_UPDATE','change_log',old.id,{residentId:old.residentId,priority:next.priority});
  res.json({success:true,data:withAttention(next)});
});
// Resolve all selected records atomically; validate every target before committing.
function resolveRecord(store,user,recordId,targetId,note,carryOnly=false){
    const found=store.changeLogs.find(x=>String(x.id)===recordId&&!x.deleted);
    if(!found||!visibleByScope(user,found))throw Object.assign(new Error('Không tìm thấy biến động.'),{status:404});
    const source=store.shifts.find(x=>x.id===found.shiftId);
    const target=targetId?store.shifts.find(x=>x.id===targetId):source;
    if(!source||!target||!canAccessShift(user,target)||!visibleByScope(user,source)||!careUnlocked(store,target))
      throw Object.assign(new Error('Cần ca xử lý đang mở trong đúng cơ sở.'),{status:403});
    if(carryOnly&&target.id===source.id)throw Object.assign(new Error('Chỉ chọn ghi nhận tồn từ ca trước.'),{status:422});
    if(target.id!==source.id){
      const inRoster=store.shiftResidents.some(x=>x.shiftId===target.id&&String(x.residentId)===String(found.residentId)&&String(x.branchId)===String(target.branchId));
      if(!isEarlierShift(source,target)||!inRoster)throw Object.assign(new Error('NCT không thuộc ca sau được chọn.'),{status:403});
    }
    const normalized=withAttention(found);
    if(!normalized.attentionLevel&&!found.requiresHandover)throw Object.assign(new Error('Ghi nhận này không thuộc danh sách cần xử lý.'),{status:422});
    if(!isPending(normalized)){return {found,duplicate:true};}
    found.attentionLevel=normalized.attentionLevel;
    if(normalized.attentionLevel)found.attentionStatus='RESOLVED';
    if(found.requiresHandover)found.followUpStatus='RESOLVED';
    found.resolutionNote=note;found.resolvedBy=user.sub;found.resolvedByName=user.fullName;
    found.resolvedAt=new Date().toISOString();found.resolvedInShiftId=target.id;
    // Populate both relational columns and existing extra metadata.
    found.attentionResolvedAt=found.resolvedAt;found.attentionResolvedBy=user.sub;
    return {found,duplicate:false};

}
async function resolveRecords(req,res,bulk=false){
  const note=normalizeCareText(req.body?.note);
  if(!hasInitialAction(note)||note.length>2000)return res.status(422).json({success:false,message:'Nhập kết quả xử lý thực tế (tối đa 2000 ký tự).'});
  const targetId=String(req.body?.targetShiftId||'');
  const ids=bulk?(Array.isArray(req.body?.ids)?[...new Set(req.body.ids.map(String))]:[]):[req.params.id];
  if(!ids.length||ids.length>500||(bulk&&(!targetId||req.body.confirm!==true)))return res.status(422).json({success:false,message:'Chọn 1–500 ghi nhận và xác nhận đã kiểm tra kết quả.'});
  let results;
  await updateStore(store=>{
    results=ids.map(recordId=>resolveRecord(store,req.user,recordId,targetId,note,bulk));
    for(const {found,duplicate} of results)if(!duplicate)store.auditLogs.unshift({id:uuid(),actorId:req.user.sub,actorName:req.user.fullName||req.user.username,role:req.user.role,branchId:found.branchId,action:'CHANGE_RESOLVE',objectType:'change_log',objectId:found.id,detail:{residentId:found.residentId,note,sourceShiftId:found.shiftId,resolvedInShiftId:found.resolvedInShiftId},occurredAt:found.resolvedAt});
  });
  for(const {found,duplicate} of results){
    if(duplicate)continue;
    if(found.attentionLevel==='RED')void notifyUrgentResolved(found).then(result=>result.sent&&audit(req.user,'TELEGRAM_URGENT_RESOLVED','change_log',found.id,{messageId:result.messageId})).catch(error=>console.error('Telegram resolved alert failed:',error.message));
  }
  alertCountsCache.clear();
  return res.json({success:true,data:bulk?results.map(({found,duplicate})=>({id:found.id,duplicate})):withAttention(results[0].found),duplicate:results.every(r=>r.duplicate)});
}
router.post('/change-logs/resolve-batch',allowPermission('CARE.UPDATE'),(req,res)=>resolveRecords(req,res,true));
router.post('/change-logs/:id/resolve',allowPermission('CARE.UPDATE'),(req,res)=>resolveRecords(req,res));
router.patch('/change-logs/:id/resolution',allowPermission('CARE.UPDATE'),async(req,res)=>{
  const note=normalizeCareText(req.body?.note),reason=String(req.body?.reason||'').trim();
  if(!hasInitialAction(note)||!reason||reason.length>1000||typeof req.body?.expectedNote!=='string')
    return res.status(422).json({success:false,message:'Cần kết quả xử lý (tối đa 2000 ký tự), lý do sửa và phiên bản kết quả đã đọc.'});
  let result,previousNote;
  await updateStore(store=>{
    const row=store.changeLogs.find(x=>x.id===req.params.id&&!x.deleted);
    if(!row||!visibleByScope(req.user,row))throw Object.assign(new Error('Không tìm thấy ghi nhận.'),{status:404});
    if(row.attentionStatus!=='RESOLVED'&&row.followUpStatus!=='RESOLVED')throw Object.assign(new Error('Ghi nhận chưa hoàn tất xử lý.'),{status:422});
    const processing=store.shifts.find(x=>x.id===(row.resolvedInShiftId||row.shiftId));
    if(!processing||!canAccessShift(req.user,processing)||!careUnlocked(store,processing))throw Object.assign(new Error('Ca đã lưu kết quả xử lý đã khóa; không được sửa kết quả.'),{status:403});
    if((row.resolutionNote||'')!==req.body.expectedNote)throw Object.assign(new Error('Kết quả đã được sửa trên thiết bị khác. Tải lại trước khi sửa.'),{status:409});
    previousNote=row.resolutionNote||'';
    const at=new Date().toISOString();
    row.resolutionRevisions=[...(row.resolutionRevisions||[]),{note:previousNote,replacedAt:at,replacedBy:req.user.sub,replacedByName:req.user.fullName,reason}];
    row.resolutionNote=note;row.resolutionUpdatedAt=at;row.resolutionUpdatedBy=req.user.sub;row.resolutionUpdatedByName=req.user.fullName;
    result=withAttention(row);
  });
  await audit(req.user,'CHANGE_RESOLUTION_UPDATE','change_log',result.id,{previousNote,note,reason,resolvedInShiftId:result.resolvedInShiftId||result.shiftId});
  res.json({success:true,data:result});
});
router.post('/change-logs/:id/restore',allowPermission('CARE.DELETE'),async(req,res)=>{if(req.user.role!=='ADMIN')return res.status(403).json({success:false,message:'Chỉ quản trị viên được khôi phục bản ghi.'});let found=null;await updateStore(store=>{found=store.changeLogs.find(x=>x.id===req.params.id);if(found){found.deleted=false;found.restoredBy=req.user.sub;found.restoredAt=new Date().toISOString()}});if(!found)return res.status(404).json({success:false,message:'Không tìm thấy bản ghi'});await audit(req.user,'CHANGE_RESTORE','change_log',found.id);res.json({success:true,data:withAttention(found)})});
router.delete('/change-logs/:id',allowPermission('CARE.DELETE'),async(req,res)=>{if(req.user.role!=='ADMIN')return res.status(403).json({success:false,message:'Chỉ quản trị viên được xóa bản ghi chăm sóc.'});const reason=String(req.body?.reason||'').trim();if(!reason)return res.status(422).json({success:false,message:'Quản trị viên phải nhập lý do xóa để lưu nhật ký hệ thống.'});let found=null;await updateStore(store=>{found=store.changeLogs.find(x=>x.id===req.params.id);if(found){found.deleted=true;found.deletedAt=new Date().toISOString();found.deletedBy=req.user.sub;found.deleteReason=reason}});if(!found)return res.status(404).json({success:false,message:'Không tìm thấy bản ghi'});await audit(req.user,'CHANGE_SOFT_DELETE','change_log',found.id,{reason});res.json({success:true})});

router.post('/toileting-logs',allowPermission('CARE.CREATE'),async(req,res)=>{
  const b=req.body||{};
  if(!b.residentId)return res.status(400).json({success:false,message:'Thiếu NCT'});
  if(!bowelStatuses.has(b.bowelStatus||'NORMAL'))return res.status(422).json({success:false,message:'Trạng thái tiêu không hợp lệ.'});
  if(!urineStatuses.has(b.urineStatus||'NORMAL'))return res.status(422).json({success:false,message:'Trạng thái tiểu không hợp lệ.'});
  if(b.urineStatus==='OTHER'&&!String(b.urineDetail||'').trim())return res.status(422).json({success:false,message:'Vui lòng mô tả tình trạng tiểu khi chọn Khác.'});
  let row,duplicate=false;
  await updateStore(store=>{
    const shift=store.shifts.find(x=>x.id===b.shiftId);
    if(!shift||!canAccessShift(req.user,shift))throw Object.assign(new Error('Ca không hợp lệ hoặc bạn không thuộc ca trực'),{status:404});
    const existing=b.clientRequestId&&store.toiletingLogs.find(x=>x.clientRequestId===b.clientRequestId&&x.createdBy===req.user.sub);
    if(existing){
      if(String(existing.shiftId)!==String(shift.id)||String(existing.residentId)!==String(b.residentId))throw Object.assign(new Error('Mã gửi lại đã thuộc ghi nhận khác. Vui lòng tải lại trước khi lưu.'),{status:409});
      row=existing;duplicate=true;return;
    }
    if(!careUnlocked(store,shift))throw Object.assign(new Error('Ca đã ký bàn giao nên bị khóa, không thể thêm ghi nhận.'),{status:422});
    const resident=store.shiftResidents.find(x=>String(x.shiftId)===String(shift.id)&&String(x.residentId)===String(b.residentId)&&visibleByScope(req.user,x)&&String(x.branchId)===String(shift.branchId));
    if(!resident||resident.bcareRosterState==='RETAINED')throw Object.assign(new Error('NCT không còn trong danh sách BCare của ca. Chỉ giữ lịch sử đã ghi.'),{status:422});
    row={id:uuid(),clientRequestId:String(b.clientRequestId||''),shiftId:shift.id,residentId:resident.residentId,
      residentName:resident.fullName||resident.residentName||'',bowelStatus:b.bowelStatus||'NORMAL',urineStatus:b.urineStatus||'NORMAL',
      urineDetail:b.urineStatus==='OTHER'?String(b.urineDetail||'').trim():'',note:String(b.note||'').trim(),
      branchId:shift.branchId,areaId:resident.areaId||shift.areaId||null,areaName:resident.areaName||'',roomName:resident.roomName||'',bedName:resident.bedName||'',image:resident.image||'',
      createdBy:req.user.sub,createdByName:req.user.fullName,createdAt:new Date().toISOString(),deleted:false};
    store.toiletingLogs.unshift(row);
  });
  if(!duplicate)await audit(req.user,'TOILETING_CREATE','toileting_log',row.id,{residentId:row.residentId,urineStatus:row.urineStatus});
  res.status(duplicate?200:201).json({success:true,data:row,...(duplicate?{duplicate:true}:{})});
});

router.patch('/toileting-logs/:id',allowPermission('CARE.UPDATE'),async(req,res)=>{
  const b=req.body||{};let found=null,shift=null,forbidden=false,locked=false,missingOverride=false;
  await updateStore(store=>{
    found=store.toiletingLogs.find(x=>x.id===req.params.id&&!x.deleted);if(!found)return;
    shift=store.shifts.find(x=>x.id===found.shiftId);if(!shift||!canAccessShift(req.user,shift)||!visibleByScope(req.user,found)){forbidden=true;return}
    locked=!careUnlocked(store,shift);
    if(locked&&req.user.role!=='ADMIN'){forbidden=true;return}
    if(locked&&!String(b.overrideReason||'').trim()){missingOverride=true;return}
    if(req.user.role==='CAREGIVER'&&found.createdBy!==req.user.sub){forbidden=true;return}
    const bowelStatus=b.bowelStatus||found.bowelStatus||'NORMAL';
    const urineStatus=b.urineStatus||found.urineStatus||'NORMAL';
    if(!bowelStatuses.has(bowelStatus)||!urineStatuses.has(urineStatus))return;
    if(urineStatus==='OTHER'&&!String(b.urineDetail||'').trim())return;
    found.bowelStatus=bowelStatus;found.urineStatus=urineStatus;found.urineDetail=urineStatus==='OTHER'?String(b.urineDetail||'').trim():'';
    if(typeof b.note==='string')found.note=b.note.trim();found.updatedBy=req.user.sub;found.updatedByName=req.user.fullName;found.updatedAt=new Date().toISOString();
    if(locked){found.adminOverrideReason=String(b.overrideReason).trim();found.adminOverriddenAt=found.updatedAt;found.adminOverriddenBy=req.user.sub}
  });
  if(!found)return res.status(404).json({success:false,message:'Không tìm thấy lịch sử tiêu/tiểu'});
  if(forbidden)return res.status(403).json({success:false,message:locked?'Ca đã ký bàn giao; chỉ quản trị viên được sửa lịch sử tiêu/tiểu.':'Bạn không có quyền sửa bản ghi này.'});
  if(missingOverride)return res.status(422).json({success:false,message:'Quản trị viên phải nhập lý do khi sửa dữ liệu sau bàn giao.'});
  const bowelStatus=b.bowelStatus||found.bowelStatus,urineStatus=b.urineStatus||found.urineStatus;
  if(!bowelStatuses.has(bowelStatus)||!urineStatuses.has(urineStatus))return res.status(422).json({success:false,message:'Trạng thái tiêu/tiểu không hợp lệ.'});
  if(urineStatus==='OTHER'&&!String(b.urineDetail||'').trim())return res.status(422).json({success:false,message:'Vui lòng mô tả tình trạng tiểu khi chọn Khác.'});
  await audit(req.user,locked?'TOILETING_ADMIN_OVERRIDE_UPDATE':'TOILETING_UPDATE','toileting_log',found.id,{residentId:found.residentId,overrideReason:locked?String(b.overrideReason).trim():undefined});res.json({success:true,data:found});
});

router.delete('/toileting-logs/:id',allowPermission('CARE.DELETE'),async(req,res)=>{
  if(req.user.role!=='ADMIN')return res.status(403).json({success:false,message:'Chỉ quản trị viên được xóa lịch sử tiêu/tiểu để giữ nhật ký hệ thống.'});
  const reason=String(req.body?.reason||'').trim();if(!reason)return res.status(422).json({success:false,message:'Quản trị viên phải nhập lý do xóa để lưu nhật ký hệ thống.'});
  let found=null;await updateStore(store=>{found=store.toiletingLogs.find(x=>x.id===req.params.id&&!x.deleted);if(found){found.deleted=true;found.deletedAt=new Date().toISOString();found.deletedBy=req.user.sub;found.deleteReason=reason}});
  if(!found)return res.status(404).json({success:false,message:'Không tìm thấy lịch sử tiêu/tiểu'});await audit(req.user,'TOILETING_SOFT_DELETE','toileting_log',found.id,{reason,residentId:found.residentId});res.json({success:true});
});

router.get('/shifts/:id/handover-preview',allowPermission('HANDOVER.VIEW','HANDOVER.SIGN','HANDOVER.RECEIVE'),async(req,res)=>{
  const s=await getStore(),shift=s.shifts.find(x=>x.id===req.params.id);if(!shift||!canAccessShift(req.user,shift))return res.status(404).json({success:false,message:'Không tìm thấy ca hoặc bạn không thuộc ca trực'});const residents=s.shiftResidents.filter(x=>x.shiftId===shift.id),changes=s.changeLogs.filter(x=>x.shiftId===shift.id&&!x.deleted).map(withAttention),toilets=s.toiletingLogs.filter(x=>x.shiftId===shift.id&&!x.deleted),changed=new Set(changes.map(x=>x.residentId)),handover=s.handovers.find(x=>x.shiftId===shift.id)||null,openAttention=prioritizeOutstanding(changes);res.json({success:true,data:{shift,handover,assignedStaff:shift.assignedStaff||[],summary:{totalResidents:residents.length,noRecordedChange:residents.length-changed.size,changed:changed.size,requiresHandover:changes.filter(x=>x.requiresHandover).length,openRed:openAttention.filter(x=>x.attentionLevel==='RED').length,openYellow:openAttention.filter(x=>x.attentionLevel==='YELLOW').length,toiletingAbnormal:toilets.filter(x=>x.bowelStatus!=='NORMAL'||x.urineStatus!=='NORMAL').length},changes,carriedForward:carryForward({...s,changeLogs:s.changeLogs.map(withAttention)},shift,residents),handoverItems:changes.filter(isPending),toileting:toilets.filter(x=>x.bowelStatus!=='NORMAL'||x.urineStatus!=='NORMAL')}});
});
router.post('/shifts/:id/handover/confirm',allowPermission('HANDOVER.SIGN'),async(req,res)=>{
  const s=await getStore(),shift=s.shifts.find(x=>x.id===req.params.id);if(!shift||!canAccessShift(req.user,shift))return res.status(404).json({success:false,message:'Không tìm thấy ca hoặc bạn không thuộc ca trực'});if(shift.status!=='OPEN')return res.status(422).json({success:false,message:'Ca chưa ở trạng thái mở để ký bàn giao.'});if(!req.body?.confirm)return res.status(422).json({success:false,message:'Chưa xác nhận đã rà soát ca.'});const assigned=Array.isArray(shift.assignedStaff)?shift.assignedStaff:[];if(assigned.length<2)return res.status(422).json({success:false,message:'Ca chưa đủ tối thiểu 2 nhân sự nên không được ký bàn giao.'});const selectedIds=[...new Set((Array.isArray(req.body?.participantIds)?req.body.participantIds:[]).map(String))];const assignedIds=assigned.map(x=>x.id);if(selectedIds.length!==assignedIds.length||assignedIds.some(id=>!selectedIds.includes(id)))return res.status(422).json({success:false,message:'Phải chọn xác nhận đầy đủ tất cả nhân sự đã được phân công trong ca.'});let handover;const confirmedAt=new Date().toISOString();await updateStore(store=>{const storedShift=store.shifts.find(x=>x.id===shift.id);if(!storedShift)throw new Error('Ca không còn tồn tại.');if(storedShift.status!=='OPEN'){const error=new Error('Ca đã khóa hoặc đã bàn giao.');error.status=409;throw error}if((storedShift.assignedStaff||[]).length!==selectedIds.length||(storedShift.assignedStaff||[]).some(x=>!selectedIds.includes(x.id))){const error=new Error('Phân công đã thay đổi; tải lại ca trước khi ký.');error.status=409;throw error}handover=store.handovers.find(x=>x.shiftId===shift.id);if(!handover){handover={id:uuid(),shiftId:shift.id,branchId:shift.branchId,version:1};store.handovers.push(handover)}handover.summaryNote=req.body?.note||'';handover.confirmedBy=req.user.sub;handover.confirmedByName=req.user.fullName;handover.confirmedAt=confirmedAt;handover.participants=assigned.map(x=>({userId:x.id,username:x.username,employeeCode:x.employeeCode||x.username,fullName:x.fullName,acknowledged:true,acknowledgedAt:confirmedAt,recordedBy:req.user.sub}));storedShift.status='HANDOVER_CONFIRMED';storedShift.lockedAt=confirmedAt;storedShift.lockedBy=req.user.sub});await audit(req.user,'HANDOVER_CONFIRM','handover',handover.id,{participantIds:selectedIds,participantNames:assigned.map(x=>x.fullName)});res.json({success:true,data:handover});
});
router.post('/shifts/:id/handover/receive',allowPermission('HANDOVER.RECEIVE'),async(req,res)=>{
  if(req.body?.confirm!==true)return res.status(422).json({success:false,message:'Chưa xác nhận đã nhận bàn giao.'});
  const s=await getStore(),shift=s.shifts.find(x=>x.id===req.params.id);
  if(!shift||!canAccessShift(req.user,shift))return res.status(404).json({success:false,message:'Không tìm thấy ca hoặc bạn không thuộc ca trực'});
  const existing=s.handovers.find(x=>x.shiftId===shift.id);
  if(!existing?.confirmedAt)return res.status(422).json({success:false,message:'Ca chưa được ký bàn giao'});
  let handover,duplicate=false;
  await updateStore(store=>{
    const storedShift=store.shifts.find(x=>x.id===shift.id);
    if(!storedShift||!canAccessShift(req.user,storedShift))throw Object.assign(new Error('Không tìm thấy ca trong cơ sở được giao.'),{status:404});
    handover=store.handovers.find(x=>x.shiftId===storedShift.id);
    if(!handover?.confirmedAt)throw Object.assign(new Error('Ca chưa được ký bàn giao.'),{status:422});
    if(handover.receivedAt){
      if(String(handover.receivedBy)!==String(req.user.sub))throw Object.assign(new Error('Ca đã có người nhận bàn giao. Không được ghi đè người nhận.'),{status:409});
      duplicate=true;return;
    }
    if(storedShift.status!=='HANDOVER_CONFIRMED')throw Object.assign(new Error('Trạng thái ca đã thay đổi; tải lại trước khi nhận bàn giao.'),{status:409});
    handover.receivedBy=req.user.sub;handover.receivedByName=req.user.fullName;handover.receivedAt=new Date().toISOString();
    storedShift.status='RECEIVED';
  });
  if(!duplicate)await audit(req.user,'HANDOVER_RECEIVE','handover',handover.id);
  res.json({success:true,data:handover,...(duplicate?{duplicate:true}:{})});
});
router.post('/shifts/:id/close',allowPermission('SHIFT.UPDATE'),async(req,res)=>{
  let shift;
  await updateStore(store=>{
    shift=store.shifts.find(x=>x.id===req.params.id&&visibleByScope(req.user,x));
    if(!shift)return;
    shift.status='CLOSED';
  });
  if(!shift)return res.status(404).json({success:false,message:'Không tìm thấy ca'});
  await audit(req.user,'SHIFT_CLOSE','shift',shift.id);
  res.json({success:true,data:shift});
});

router.get('/reports',allowPermission('REPORT.VIEW'),async(req,res)=>{
  const range=reportRange(req.query),branchId=req.user.role==='ADMIN'?String(req.query.branchId||''):String(req.user.branchId||'');
  const fast=await getReportBundleFast(req.user,{from:range.from,to:range.to,branchId});
  const base=fast?{shifts:fast.shifts,shiftResidents:fast.residents,changeLogs:fast.changes,toiletingLogs:fast.toilets,outstanding:fast.outstanding}:await getStore();
  const activityIds=new Set([...base.changeLogs.filter(x=>!x.deleted&&inEventRange(x.occurredAt||x.createdAt,range)),...base.toiletingLogs.filter(x=>!x.deleted&&inEventRange(x.createdAt,range))].map(x=>String(x.shiftId)));
  const shifts=fast?base.shifts:base.shifts.filter(x=>(range.inRange(x.shiftDate)||activityIds.has(String(x.id)))&&(!branchId||String(x.branchId)===branchId)&&visibleByScope(req.user,x));
  const ids=new Set(shifts.map(x=>x.id));
  const residents=base.shiftResidents.filter(x=>ids.has(x.shiftId)&&visibleByScope(req.user,x));
  const changes=(fast?base.changeLogs:base.changeLogs.filter(x=>!x.deleted&&inEventRange(x.occurredAt||x.createdAt,range)&&(!branchId||String(x.branchId)===branchId)&&visibleByScope(req.user,x))).map(withAttention);
  const toilets=fast?base.toiletingLogs:base.toiletingLogs.filter(x=>!x.deleted&&inEventRange(x.createdAt,range)&&(!branchId||String(x.branchId)===branchId)&&visibleByScope(req.user,x));
  const outstanding=prioritizeOutstanding(fast?base.outstanding:base.changeLogs.filter(x=>!x.deleted&&(!branchId||String(x.branchId)===branchId)&&visibleByScope(req.user,x)));
  const byCategory=changes.reduce((a,x)=>{for(const code of new Set(x.categoryCodes?.length?x.categoryCodes:[x.category]))a[code]=(a[code]||0)+1;return a},{}),byArea=changes.reduce((a,x)=>(a[x.areaName||'Chưa xác định']=(a[x.areaName||'Chưa xác định']||0)+1,a),{});
  const attentionInRange=changes.filter(isAttentionChange),resolvedInRange=attentionInRange.filter(x=>x.attentionStatus==='RESOLVED');
  const shiftDetails=shifts.map(x=>({id:x.id,shiftDate:x.shiftDate,shiftType:x.shiftType,status:x.status,branchId:x.branchId,branchName:x.branchName,areaName:x.areaName,residentCount:residents.filter(r=>r.shiftId===x.id).length,changeCount:changes.filter(c=>c.shiftId===x.id).length,handoverCount:changes.filter(c=>c.shiftId===x.id&&c.requiresHandover).length,assignedStaff:(x.assignedStaff||[]).map(p=>({id:p.id,employeeCode:p.employeeCode,fullName:p.fullName})),primaryRecorderName:x.primaryRecorderName||x.assignedStaffName||''}));
  const residentMap=new Map();
  // Báo cáo biến động chỉ tạo NCT có phát sinh trong kỳ, giữ định nghĩa của giao diện gốc.
  for(const c of changes){const key=`${c.branchId}:${c.residentId}`;const row=residentMap.get(key)||{residentId:String(c.residentId),residentName:c.residentName||'NCT',branchId:c.branchId||'',branchName:c.branchName||'',areaName:c.areaName||'',roomName:c.roomName||'',bedName:c.bedName||'',changeCount:0,redOpen:0,yellowOpen:0,resolvedCount:0,handoverCount:0,toiletingAbnormal:0,lastEventAt:null,lastContent:'',latestVitals:null,images:[]};row.changeCount++;if(c.attentionLevel==='RED'&&c.attentionStatus==='OPEN')row.redOpen++;if(c.attentionLevel==='YELLOW'&&c.attentionStatus==='OPEN')row.yellowOpen++;if(c.attentionStatus==='RESOLVED')row.resolvedCount++;if(c.requiresHandover)row.handoverCount++;const at=c.occurredAt||c.createdAt;if(!row.lastEventAt||(Date.parse(at)||0)>(Date.parse(row.lastEventAt)||0)){row.lastEventAt=at;row.lastContent=c.content||'';row.latestVitals=c.vitals||null}const imgs=(c.woundImages||[]).map(x=>x?.dataUrl||x?.image||x).filter(Boolean);row.images.push(...imgs.slice(0,2));residentMap.set(key,row)}
  for(const t of toilets){const key=`${t.branchId}:${t.residentId}`;const row=residentMap.get(key)||{residentId:String(t.residentId),residentName:t.residentName||'NCT',branchId:t.branchId||'',branchName:t.branchName||'',areaName:t.areaName||'',roomName:t.roomName||'',bedName:t.bedName||'',changeCount:0,redOpen:0,yellowOpen:0,resolvedCount:0,handoverCount:0,toiletingAbnormal:0,lastEventAt:null,lastContent:'',latestVitals:null,images:[]};if(t.bowelStatus!=='NORMAL'||t.urineStatus!=='NORMAL')row.toiletingAbnormal++;if(!row.lastEventAt||(Date.parse(t.createdAt)||0)>(Date.parse(row.lastEventAt)||0)){row.lastEventAt=t.createdAt;row.lastContent=t.note||t.urineDetail||'Ghi nhận tiêu / tiểu'}residentMap.set(key,row)}
  const branchMap=new Map();
  const ensureBranch=(id,name)=>{const key=String(id||'UNKNOWN');if(!branchMap.has(key))branchMap.set(key,{branchId:key,branchName:name||'Chưa xác định',shifts:0,residentIds:new Set(),changes:0,redOpen:0,yellowOpen:0});return branchMap.get(key)};
  for(const sh of shifts){const row=ensureBranch(sh.branchId,sh.branchName);row.shifts++}
  for(const c of changes){const row=ensureBranch(c.branchId,c.branchName);row.changes++;row.residentIds.add(String(c.residentId));if(c.attentionLevel==='RED'&&c.attentionStatus==='OPEN')row.redOpen++;if(c.attentionLevel==='YELLOW'&&c.attentionStatus==='OPEN')row.yellowOpen++}
  for(const t of toilets){const row=ensureBranch(t.branchId,t.branchName);row.residentIds.add(String(t.residentId))}
  for(const item of outstanding)ensureBranch(item.branchId,item.branchName);
  const branchSummaries=[...branchMap.values()].map(x=>({branchId:x.branchId,branchName:x.branchName,shifts:x.shifts,residents:x.residentIds.size,changes:x.changes,redOpen:x.redOpen,yellowOpen:x.yellowOpen})).sort((a,b)=>String(a.branchName).localeCompare(String(b.branchName),'vi'));
  const activePriority=new Map(outstanding.map(x=>[`${x.branchId}:${x.residentId}`,x.attentionLevel]));
  for(const row of residentMap.values()){row.redOpen=activePriority.get(`${row.branchId}:${row.residentId}`)==='RED'?1:0;row.yellowOpen=activePriority.get(`${row.branchId}:${row.residentId}`)==='YELLOW'?1:0}
  for(const row of branchSummaries){const items=outstanding.filter(x=>String(x.branchId)===String(row.branchId));row.redOpen=items.filter(x=>x.attentionLevel==='RED').length;row.yellowOpen=items.filter(x=>x.attentionLevel==='YELLOW').length}
  const residentSummaries=[...residentMap.values()].sort((a,b)=>(b.redOpen-a.redOpen)||(b.yellowOpen-a.yellowOpen)||(b.changeCount-a.changeCount)||String(a.residentName).localeCompare(String(b.residentName),'vi'));
  const query=String(req.query.q||'').trim().toLocaleLowerCase('vi').slice(0,200),risk=String(req.query.risk||'ALL');
  const filteredResidentSummaries=residentSummaries.filter(x=>{
    if(risk==='RED'&&!x.redOpen||risk==='YELLOW'&&!x.yellowOpen||risk==='HANDOVER'&&!x.handoverCount||risk==='TOILETING'&&!x.toiletingAbnormal)return false;
    return !query||[x.residentName,x.areaName,x.roomName,x.bedName].filter(Boolean).join(' ').toLocaleLowerCase('vi').includes(query);
  });
  res.json({success:true,data:{from:range.from,to:range.to,branchId,shifts:shifts.length,uniqueResidents:new Set(residentSummaries.map(x=>String(x.residentId))).size,changes:changes.length,openRed:outstanding.filter(x=>x.attentionLevel==='RED').length,openYellow:outstanding.filter(x=>x.attentionLevel==='YELLOW').length,resolvedToday:resolvedInRange.length,resolutionRate:attentionInRange.length?Math.round(resolvedInRange.length*100/attentionInRange.length):null,requiresHandover:changes.filter(x=>x.requiresHandover).length,toiletingLogs:toilets.length,toiletingAbnormal:toilets.filter(x=>x.bowelStatus!=='NORMAL'||x.urineStatus!=='NORMAL').length,byCategory,byArea,branchSummaries,shiftDetails,residentSummaries:filteredResidentSummaries,outstanding,details:[...changes].sort((a,b)=>String(b.occurredAt||b.createdAt).localeCompare(String(a.occurredAt||a.createdAt))),toiletingDetails:[...toilets].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))}});
});

router.get('/reports/staff/calendar',allowPermission('REPORT.VIEW'),async(req,res)=>{
  const range=reportRange(req.query);
  const branchId=req.user.role==='ADMIN'?String(req.query.branchId||''):String(req.user.branchId||'');
  const staffId=String(req.query.staffId||'');
  const options={from:range.from,to:range.to,branchId,staffId};
  if(req.query.view==='roster'){
    if((Date.parse(range.to)-Date.parse(range.from))/86400000>30)return res.status(422).json({success:false,message:'Chọn tối đa 31 ngày.'});
    const data=await getStaffRosterMonthFast(req.user,options)||staffRosterMonth(await getStore(),req.user,options);
    const branches=CARE_BRANCHES.filter(b=>req.user.role==='ADMIN'||String(b.id)===branchId);
    return res.json({success:true,data:{...data,branches}});
  }
  const data=await getStaffCalendarFast(req.user,options) || staffCalendarReport(await getStore(),req.user,options);
  if(req.query.includeStaff==='1')return res.json({success:true,data,staff:await staffReportData(req)});
  res.json({success:true,data});
});

router.get('/reports/staff/day',allowPermission('REPORT.VIEW'),async(req,res)=>{
  const date=normalizeDateOnly(req.query.date||req.query.from||todayVN());
  const branchId=req.user.role==='ADMIN'?String(req.query.branchId||''):String(req.user.branchId||'');
  const staffId=String(req.query.staffId||'');
  const options={date,branchId,staffId};
  const data=await getStaffDayDetailFast(req.user,options) || staffDayReport(await getStore(),req.user,options);
  res.json({success:true,data});
});

async function staffReportData(req){
  const range=reportRange(req.query),branchId=req.user.role==='ADMIN'?String(req.query.branchId||''):String(req.user.branchId||'');
  const fast=await getStaffReportBundleFast(req.user,{from:range.from,to:range.to,branchId});
  const store=fast?null:await getStore();
  const shifts=(fast?fast.shifts:store.shifts.filter(x=>(range.inRange(x.shiftDate)||store.changeLogs.some(c=>!c.deleted&&c.shiftId===x.id&&inEventRange(c.occurredAt||c.createdAt,range))||store.toiletingLogs.some(t=>!t.deleted&&t.shiftId===x.id&&inEventRange(t.createdAt,range)))&&(!branchId||String(x.branchId)===branchId)&&visibleByScope(req.user,x)));
  const changes=(fast?fast.changes:store.changeLogs.filter(x=>!x.deleted&&inEventRange(x.occurredAt||x.createdAt,range)&&(!branchId||String(x.branchId)===branchId)&&visibleByScope(req.user,x))).map(withAttention);
  const handovers=fast?fast.handovers:store.handovers.filter(x=>shifts.some(s=>s.id===x.shiftId));
  const directory=fast?fast.staffDirectory:(store.staffMembers||[]).filter(x=>x.active!==false&&!x.deleted&&(!branchId||String(x.branchId)===branchId));
  const byId=new Map();
  const ensurePerson=(person,branchName='')=>{const key=String(person.id||person.userId||person.employeeCode||person.fullName);if(!byId.has(key))byId.set(key,{id:key,userId:person.userId||null,employeeCode:person.employeeCode||'',fullName:person.fullName||person.username||'Nhân viên',branchName:branchName||person.branchName||'',shiftCount:0,primaryCount:0,changeCount:0,redCount:0,openCount:0,shiftIds:[],shifts:[]});return byId.get(key)};
  const calendar=shifts.map(shift=>({id:shift.id,shiftDate:shift.shiftDate,shiftType:shift.shiftType,status:shift.status,branchId:shift.branchId,branchName:shift.branchName||'',areaName:shift.areaName||'Toàn cơ sở',handover:!!handovers.find(h=>h.shiftId===shift.id&&h.confirmedAt),primaryRecorderId:shift.primaryRecorderId||shift.assignedStaffId||'',primaryRecorderName:shift.primaryRecorderName||shift.assignedStaffName||'',staff:(shift.assignedStaff||[]).map(p=>({id:p.id,userId:p.userId||null,employeeCode:p.employeeCode||'',fullName:p.fullName||'',isPrimary:String(p.id)===String(shift.primaryRecorderId||shift.assignedStaffId||'')}))}));
  for(const shift of shifts){for(const person of (shift.assignedStaff||[])){const row=ensurePerson(person,shift.branchName||'');row.shiftCount++;if(String(person.id)===String(shift.primaryRecorderId))row.primaryCount++;row.shiftIds.push(shift.id);row.shifts.push({id:shift.id,shiftDate:shift.shiftDate,shiftType:shift.shiftType,status:shift.status,areaName:shift.areaName||'Toàn cơ sở',branchName:shift.branchName||'',handover:!!handovers.find(h=>h.shiftId===shift.id&&h.confirmedAt),staff:(shift.assignedStaff||[]).map(p=>({id:p.id,employeeCode:p.employeeCode||'',fullName:p.fullName||''}))})}}
  for(const c of changes){const shift=shifts.find(s=>String(s.id)===String(c.shiftId));for(const person of (shift?.assignedStaff||[]).filter(person=>String(person.id)===String(c.performerStaffId||''))){const row=ensurePerson(person,shift?.branchName||'');row.changeCount++;if(attentionLevel(c)==='RED')row.redCount++;if(attentionStatus(c)==='OPEN')row.openCount++}}
  const staffDetails=[...byId.values()].filter(x=>x.shiftCount||x.changeCount).sort((a,b)=>String(a.fullName).localeCompare(String(b.fullName),'vi'));
  return {from:range.from,to:range.to,branchId,calendar,staffDetails,activityChanges:changes.length,attribution:'performer',unattributedChanges:changes.filter(x=>!x.performerStaffId).length};
}
router.get('/reports/staff',allowPermission('REPORT.VIEW'),async(req,res)=>res.json({success:true,data:await staffReportData(req)}));
router.get('/reports/resident/:residentId',allowPermission('REPORT.VIEW'),async(req,res)=>{
  const allHistory=req.query.allHistory==='1';
  const range=allHistory?{from:'0001-01-01',to:'9999-12-30',inRange:()=>true}:reportRange(req.query),residentId=String(req.params.residentId),branchId=req.user.role==='ADMIN'?String(req.query.branchId||''):String(req.user.branchId||'');
  const [fast,vitalReport]=await Promise.all([
    getReportBundleFast(req.user,{from:range.from,to:range.to,branchId,residentId}),
    getResidentVitalsReportFast(req.user,{residentId,from:range.from,to:range.to,branchId})
  ]);
  const s=fast?{shifts:fast.shifts,shiftResidents:fast.residents,changeLogs:fast.changes,toiletingLogs:fast.toilets}:await getStore();
  const changes=(fast?s.changeLogs:s.changeLogs.filter(x=>!x.deleted&&inEventRange(x.occurredAt||x.createdAt,range)&&(!branchId||String(x.branchId)===branchId)&&visibleByScope(req.user,x))).filter(x=>String(x.residentId)===residentId).map(withAttention).sort((a,b)=>String(b.occurredAt||b.createdAt).localeCompare(String(a.occurredAt||a.createdAt)));
  const toileting=(fast?s.toiletingLogs:s.toiletingLogs.filter(x=>!x.deleted&&inEventRange(x.createdAt,range)&&(!branchId||String(x.branchId)===branchId)&&visibleByScope(req.user,x))).filter(x=>String(x.residentId)===residentId).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  const roster=(s.shiftResidents||[]).filter(x=>String(x.residentId)===residentId&&(!branchId||String(x.branchId)===branchId)&&visibleByScope(req.user,x));
  const base=changes[0]||toileting[0]||roster[0];
  if(!base)return res.status(404).json({success:false,message:'Không có dữ liệu NCT trong khoảng đã chọn'});
  // Sinh hiệu dùng cùng nguồn với timeline; ưu tiên vitals có trong changes.
  // Không để truy vấn phụ làm trống khối chỉ số sinh tồn.
  const hasVitalValue=(row)=>{
    const v=row?.vitals;
    if(!v)return false;
    return [v.pulse,v.temperature,v.bpSys,v.bpDia,v.spo2,v.respiratoryRate,v.bloodGlucose,v.insulinDoseUnits]
      .some(value=>value!==null&&value!==undefined&&value!=='');
  };
  const fallbackVitals=changes
    .filter(hasVitalValue)
    .sort((a,b)=>String(b.occurredAt||b.createdAt).localeCompare(String(a.occurredAt||a.createdAt)));

  // Ưu tiên dữ liệu đang dùng để hiển thị timeline.
  // Truy vấn riêng chỉ bổ sung lần đo gần nhất trước hoặc cuối kỳ nếu trong kỳ không có lần đo.
  const vitalHistory=fallbackVitals.length?fallbackVitals:(vitalReport?.readings||[]);
  const latestVitalRecord=vitalHistory[0]||vitalReport?.latest||null;
  res.json({success:true,data:{scope:allHistory?'ALL_HISTORY':'PERIOD',from:range.from,to:range.to,shiftDetails:(s.shifts||[]).filter(sh=>[...changes,...toileting].some(r=>String(r.shiftId)===String(sh.id))).map(sh=>({id:sh.id,shiftDate:sh.shiftDate,shiftType:sh.shiftType,branchName:sh.branchName})),resident:{id:residentId,name:base.residentName||base.fullName||'NCT',areaName:base.areaName||'',roomName:base.roomName||'',bedName:base.bedName||''},summary:{changes:changes.length,openRed:changes.filter(x=>x.attentionLevel==='RED'&&x.attentionStatus==='OPEN').length,openYellow:changes.filter(x=>x.attentionLevel==='YELLOW'&&x.attentionStatus==='OPEN').length,resolved:changes.filter(x=>x.attentionStatus==='RESOLVED').length,handover:changes.filter(x=>x.requiresHandover).length,toiletingAbnormal:toileting.filter(x=>x.bowelStatus!=='NORMAL'||x.urineStatus!=='NORMAL').length,vitalMeasurements:vitalHistory.length},latestVitalRecord,vitalHistory,changes,toileting}});
});
router.get('/audit-logs',allowPermission('AUDIT.VIEW'),async(req,res)=>{const s=await getStore();let rows=s.auditLogs;if(req.user.role!=='ADMIN')rows=rows.filter(x=>!x.branchId||x.branchId===req.user.branchId);res.json({success:true,data:rows.slice(0,300)})});

export default router;
