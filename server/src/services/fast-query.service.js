import {staffRosterMonth,attachStaffResolutionEvents} from './staff-report.service.js';
import { withAttentionProgress } from '../utils/attention-progress.js';
import { carryForward } from './carry-forward.service.js';
import { shiftPageMeta } from './shift-pagination.service.js';
import { v4 as uuid } from 'uuid';
import { getPool, middlewareSchemaReady, withTransaction } from './db.service.js';
import { invalidateStoreCache } from './store.service.js';
import { getSignedWoundImageUrl } from './media-storage.service.js';

const iso = value => value ? new Date(value).toISOString() : null;
const dateOnly = value => {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
};

async function ready(){
  return middlewareSchemaReady();
}

function mapStaffJson(raw){
  const list=Array.isArray(raw)?raw:[];
  return list.filter(Boolean).map(x=>({
    id:String(x.id||''),userId:x.userId||null,username:x.username||'',employeeCode:x.employeeCode||'',fullName:x.fullName||'',role:x.role||'STAFF',areaId:x.areaId||null,areaName:x.areaName||'',isPrimary:!!x.isPrimary
  }));
}

function mapShiftRow(x){
  const assignedStaff=mapStaffJson(x.assigned_staff);
  const primary=assignedStaff.find(p=>p.isPrimary)||null;
  return {
    id:x.id,shiftDate:dateOnly(x.shift_date),shiftType:x.shift_type,status:x.status,
    branchId:x.branch_id,branchName:x.branch_name_cache||'',areaId:x.area_id_cache,areaName:x.area_name_cache||'',roomId:x.room_id_cache,
    assignedStaffIds:assignedStaff.map(p=>p.id),assignedStaff,assignedStaffNames:assignedStaff.map(p=>p.fullName),
    assignedStaffId:primary?.id||'',assignedStaffName:primary?.fullName||'',primaryRecorderId:primary?.id||'',primaryRecorderName:primary?.fullName||'',primaryRecorderCode:primary?.employeeCode||'',
    residentCount:Number(x.resident_count||0),autoCreated:!!x.auto_created,createdBy:x.created_by,createdAt:iso(x.created_at),staffUpdatedBy:x.staff_updated_by,staffUpdatedAt:iso(x.staff_updated_at),lockedBy:x.locked_by,lockedAt:iso(x.locked_at),bcareRosterSyncedAt:x.legacy_extra?.bcareRosterSyncedAt||null
  };
}

function scopeShift(user,shift){
  if(user.role==='ADMIN') return true;
  return Boolean(user.branchId) && String(shift.branchId)===String(user.branchId);
}

export async function getStaffOptionsFast(branchId){
  if(!await ready())return null;
  const r=await getPool().query(`
    SELECT sm.id,sm.user_id,u.username,sm.employee_code,sm.full_name,COALESCE(u.role,sm.role_cache,'STAFF') role,
           sm.area_id_cache,sm.area_name_cache
    FROM staff_members sm
    LEFT JOIN users u ON u.id=sm.user_id
    WHERE sm.branch_id=$1 AND sm.deleted=FALSE AND sm.active IS DISTINCT FROM FALSE
    ORDER BY sm.full_name,sm.employee_code
  `,[String(branchId)]);
  return r.rows.map(x=>({id:x.id,userId:x.user_id||null,username:x.username||'',employeeCode:x.employee_code||'',fullName:x.full_name||'',role:x.role||'STAFF',areaId:x.area_id_cache||null,areaName:x.area_name_cache||''}));
}

export async function getShiftsFast(user){
  if(!await ready())return null;
  const params=[];let where='1=1';
  if(user.role!=='ADMIN'){params.push(String(user.branchId||''));where+=` AND s.branch_id=$${params.length}`}
  const r=await getPool().query(`
    SELECT s.*,
      COUNT(DISTINCT sr.id) AS resident_count,
      COALESCE(json_agg(DISTINCT jsonb_build_object(
        'id',sm.id,'userId',sm.user_id,'username',u.username,'employeeCode',sm.employee_code,'fullName',sm.full_name,'role',COALESCE(u.role,sm.role_cache,'STAFF'),'areaId',sm.area_id_cache,'areaName',sm.area_name_cache,'isPrimary',ss.is_primary_recorder
      )) FILTER (WHERE sm.id IS NOT NULL),'[]'::json) AS assigned_staff
    FROM shifts s
    LEFT JOIN shift_staff ss ON ss.shift_id=s.id
    LEFT JOIN staff_members sm ON sm.id=ss.staff_id
    LEFT JOIN users u ON u.id=sm.user_id
    LEFT JOIN shift_residents sr ON sr.shift_id=s.id
    WHERE ${where}
    GROUP BY s.id
    ORDER BY s.created_at DESC
  `,params);
  return r.rows.map(mapShiftRow).filter(x=>scopeShift(user,x));
}

export async function getRosterSyncOptionsFast(){
  if(!await ready())return null;
  const result=await getPool().query(`SELECT s.id,s.shift_date,s.shift_type,s.branch_id,s.branch_name_cache,s.area_id_cache,s.area_name_cache,s.room_id_cache
    FROM shifts s WHERE s.status='OPEN' AND s.locked_at IS NULL AND s.locked_by IS NULL
      AND NOT EXISTS(SELECT 1 FROM handovers h WHERE h.shift_id=s.id AND (h.confirmed_at IS NOT NULL OR h.received_at IS NOT NULL))
    ORDER BY s.shift_date DESC,s.created_at DESC`);
  return result.rows.map(s=>({id:s.id,shiftDate:dateOnly(s.shift_date),shiftType:s.shift_type,branchId:s.branch_id,branchName:s.branch_name_cache,areaId:s.area_id_cache,areaName:s.area_name_cache,roomId:s.room_id_cache}));
}

export async function getShiftsPageFast(user,options){
  if(!await ready())return null;
  const db=getPool(),params=[];
  let where='TRUE';
  if(user.role!=='ADMIN'){params.push(String(user.branchId||''));where='s.branch_id=$1'}
  const count=await db.query(`SELECT COUNT(*) AS total FROM shifts s WHERE ${where}`,params);
  const pagination=shiftPageMeta(Number(count.rows[0].total),options);
  const values=[...params,pagination.pageSize,(pagination.page-1)*pagination.pageSize];
  const limitIndex=params.length+1,offsetIndex=params.length+2;
  const result=await db.query(`
    SELECT s.*,roster.resident_count,staff.assigned_staff
    FROM (
      SELECT s.* FROM shifts s WHERE ${where}
      ORDER BY s.shift_date DESC,s.created_at DESC NULLS LAST,s.id DESC
      LIMIT $${limitIndex} OFFSET $${offsetIndex}
    ) s
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS resident_count FROM shift_residents sr WHERE sr.shift_id=s.id
    ) roster ON TRUE
    LEFT JOIN LATERAL (
      SELECT COALESCE(json_agg(jsonb_build_object(
        'id',sm.id,'userId',sm.user_id,'username',u.username,
        'employeeCode',sm.employee_code,'fullName',sm.full_name,
        'role',COALESCE(u.role,sm.role_cache,'STAFF'),
        'areaId',sm.area_id_cache,'areaName',sm.area_name_cache,
        'isPrimary',ss.is_primary_recorder
      ) ORDER BY sm.full_name,sm.id),'[]'::json) AS assigned_staff
      FROM shift_staff ss
      JOIN staff_members sm ON sm.id=ss.staff_id
      LEFT JOIN users u ON u.id=sm.user_id
      WHERE ss.shift_id=s.id
    ) staff ON TRUE
    ORDER BY s.shift_date DESC,s.created_at DESC NULLS LAST,s.id DESC
  `,values);
  return {data:result.rows.map(mapShiftRow).filter(x=>scopeShift(user,x)),pagination};
}

export async function getShiftDetailFast(user,id){
  if(!await ready())return null;
  const shifts=await getShiftsFast(user);const shift=shifts.find(x=>x.id===String(id));
  if(!shift)return {notFound:true};
  const db=getPool();
  const [rr,cr,tr]=await Promise.all([
    db.query(`SELECT * FROM shift_residents WHERE shift_id=$1 ORDER BY full_name_snapshot`,[id]),
    db.query(`SELECT c.*,(SELECT array_agg(category_code ORDER BY category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,v.pulse,v.temperature,v.bp_sys,v.bp_dia,v.spo2,v.respiratory_rate,v.concern,v.alert_level,v.alerts,v.urgent,v.blood_glucose,v.insulin_dose_units FROM care_records c LEFT JOIN care_record_vitals v ON v.care_record_id=c.id WHERE c.shift_id=$1 AND c.deleted=FALSE ORDER BY c.occurred_at DESC`,[id]),
    db.query(`SELECT * FROM toileting_logs WHERE shift_id=$1 AND deleted=FALSE ORDER BY created_at DESC`,[id])
  ]);
  const images=cr.rows.length?await db.query(`SELECT * FROM care_record_images WHERE care_record_id=ANY($1::text[]) ORDER BY created_at`,[cr.rows.map(x=>x.id)]):{rows:[]};
  const events=cr.rows.length?await db.query(`SELECT care_record_id,event_code FROM care_record_events WHERE care_record_id=ANY($1::text[]) ORDER BY id`,[cr.rows.map(x=>x.id)]):{rows:[]};
  const eventMap=new Map();for(const event of events.rows){const codes=eventMap.get(event.care_record_id)||[];codes.push(event.event_code);eventMap.set(event.care_record_id,codes)}
  const categories=cr.rows.length?await db.query(`SELECT care_record_id,category_code FROM care_record_categories WHERE care_record_id=ANY($1::text[]) ORDER BY category_code`,[cr.rows.map(x=>x.id)]):{rows:[]};
  const categoryMap=new Map();for(const category of categories.rows){const codes=categoryMap.get(category.care_record_id)||[];codes.push(category.category_code);categoryMap.set(category.care_record_id,codes)}
  const imgMap=new Map();for(const i of images.rows){const a=imgMap.get(i.care_record_id)||[];let url=null;if(i.object_key){try{url=await getSignedWoundImageUrl(i.object_key,900)}catch{}}a.push({id:i.id,objectKey:i.object_key||null,dataUrl:url,url,mimeType:i.mime_type||'',sizeBytes:i.size_bytes??null,width:i.width??null,height:i.height??null,createdAt:iso(i.created_at),expiresAt:iso(i.expires_at)});imgMap.set(i.care_record_id,a)}
  const residents=rr.rows.map(x=>({id:x.id,shiftId:x.shift_id,residentId:x.bcare_resident_id,code:x.code_snapshot,fullName:x.full_name_snapshot,branchId:x.branch_id,branchName:x.branch_name_snapshot,areaId:x.area_id_snapshot,areaName:x.area_name_snapshot,roomId:x.room_id_snapshot,roomName:x.room_name_snapshot,bedName:x.bed_name_snapshot,image:x.image_snapshot,derivedStatus:x.derived_status,bcareRosterState:x.legacy_extra?.bcareRosterState||null}));
  const changes=cr.rows.map(mapCareRow).map(x=>({...x,eventCodes:eventMap.get(x.id)||[x.eventType],categoryCodes:categoryMap.get(x.id)||[x.category],woundImages:imgMap.get(x.id)||[]}));
  const toileting=tr.rows.map(mapToiletRow);
  const openIds=new Set(changes.filter(x=>x.attentionLevel&&x.attentionStatus==='OPEN').map(x=>x.residentId));
  // Fetch pending source records only; no full-store load on the PostgreSQL fast path.
  const pending=await db.query(`SELECT c.*,
    (SELECT array_agg(category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,
    s.shift_date::text AS source_date,s.shift_type AS source_type
    FROM care_records c JOIN shifts s ON s.id=c.shift_id
    WHERE c.branch_id=$1 AND c.shift_id<>$2 AND c.deleted=FALSE
      AND s.shift_date<=$3::date AND c.bcare_resident_id=ANY($4::text[])
      AND (c.attention_level IN ('RED','YELLOW') OR c.requires_handover=TRUE)
      AND COALESCE(c.attention_status,'OPEN')<>'RESOLVED'
      AND COALESCE(c.legacy_extra->>'followUpStatus','OPEN')<>'RESOLVED'`,
    [shift.branchId,shift.id,shift.shiftDate,residents.map(row=>String(row.residentId))]);
  const carriedForward=carryForward({shifts:pending.rows.map(row=>({id:row.shift_id,branchId:row.branch_id,shiftDate:row.source_date,shiftType:row.source_type})),changeLogs:pending.rows.map(mapCareRow)},shift,residents);
  return {shift,residents,changes,toileting,alerts:residents.filter(x=>openIds.has(x.residentId)),carriedForward};
}

function mapCareRow(x){
  const vitals=(x.pulse!=null||x.temperature!=null||x.bp_sys!=null||x.bp_dia!=null||x.spo2!=null||x.respiratory_rate!=null||x.blood_glucose!=null||x.insulin_dose_units!=null||x.alert_level)?{
    pulse:x.pulse==null?null:Number(x.pulse),temperature:x.temperature==null?null:Number(x.temperature),bpSys:x.bp_sys==null?null:Number(x.bp_sys),bpDia:x.bp_dia==null?null:Number(x.bp_dia),spo2:x.spo2==null?null:Number(x.spo2),respiratoryRate:x.respiratory_rate==null?null:Number(x.respiratory_rate),bloodGlucose:x.blood_glucose==null?null:Number(x.blood_glucose),insulinDoseUnits:x.insulin_dose_units==null?null:Number(x.insulin_dose_units),concern:!!x.concern,alertLevel:x.alert_level||'NORMAL',alerts:x.alerts||[],urgent:x.urgent||null
  }:null;
  return withAttentionProgress({resolutionUpdatedAt:x.legacy_extra?.resolutionUpdatedAt||null,resolutionUpdatedByName:x.legacy_extra?.resolutionUpdatedByName||'',resolutionNote:x.legacy_extra?.resolutionNote||'',resolvedByName:x.legacy_extra?.resolvedByName||'',resolvedAt:x.legacy_extra?.resolvedAt||iso(x.attention_resolved_at),resolvedInShiftId:x.legacy_extra?.resolvedInShiftId||null,followUpStatus:x.legacy_extra?.followUpStatus||null,id:x.id,performerStaffId:x.legacy_extra?.performerStaffId||null,performerStaffName:x.legacy_extra?.performerStaffName||'',clientRequestId:x.client_request_id||'',shiftId:x.shift_id,residentId:x.bcare_resident_id,residentName:x.resident_name_snapshot||'',category:x.category,categoryCodes:x.category_codes?.length?x.category_codes:Array.isArray(x.legacy_extra?.categoryCodes)&&x.legacy_extra.categoryCodes.length?x.legacy_extra.categoryCodes:[x.category],eventType:x.event_type,residentStatus:x.resident_status||'IN_FACILITY',eventCodes:x.legacy_extra?.eventCodes?.length?x.legacy_extra.eventCodes:[x.event_type],priority:x.priority,occurredAt:iso(x.occurred_at),content:x.content||'',intervention:x.intervention||'',notifiedTo:x.notified_to||'',requiresHandover:!!x.requires_handover,followUp:x.follow_up||'',branchId:x.branch_id,branchName:x.branch_name_snapshot||'',areaId:x.area_id_snapshot,areaName:x.area_name_snapshot||'',roomName:x.room_name_snapshot||'',bedName:x.bed_name_snapshot||'',image:x.image_snapshot||'',createdBy:x.created_by,createdByName:x.created_by_name_cache||'',createdAt:iso(x.created_at),updatedBy:x.updated_by,updatedByName:x.updated_by_name_cache||'',updatedAt:iso(x.updated_at),insulin:x.legacy_extra?.insulin|| (x.insulin_dose_units!=null?{given:true,dose:Number(x.insulin_dose_units),unit:'IU'}:null),attentionLevel:x.attention_level||null,attentionStatus:x.attention_level?(x.attention_status==='RESOLVED'?'RESOLVED':'OPEN'):null,attentionResolvedAt:iso(x.attention_resolved_at),attentionResolvedBy:x.attention_resolved_by,vitals,woundImages:[]});
}
function mapToiletRow(x){return{id:x.id,clientRequestId:x.client_request_id||'',shiftId:x.shift_id,residentId:x.bcare_resident_id,residentName:x.resident_name_snapshot||'',bowelStatus:x.bowel_status,urineStatus:x.urine_status,urineDetail:x.urine_detail||'',note:x.note||'',branchId:x.branch_id,areaId:x.area_id_snapshot,areaName:x.area_name_snapshot||'',roomName:x.room_name_snapshot||'',bedName:x.bed_name_snapshot||'',image:x.image_snapshot||'',createdBy:x.created_by,createdByName:x.created_by_name_cache||'',createdAt:iso(x.created_at),updatedBy:x.updated_by,updatedAt:iso(x.updated_at)}}

export async function getReportBundleFast(user,{from,to,branchId='',residentId=''}){
  if(!await ready())return null;
  const effectiveBranch=user.role==='ADMIN'?String(branchId||''):String(user.branchId||'');
  const db=getPool();

  // 1) Lấy phát sinh trước theo ngày Việt Nam.
  const careParams=[from,to];
  let careWhere=`c.deleted=FALSE AND c.occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND c.occurred_at < ((($2::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
  if(effectiveBranch){careParams.push(effectiveBranch);careWhere+=` AND c.branch_id=$${careParams.length}`}

  const toiletParams=[from,to];
  let toiletWhere=`t.deleted=FALSE AND t.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND t.created_at < ((($2::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
  if(effectiveBranch){toiletParams.push(effectiveBranch);toiletWhere+=` AND t.branch_id=$${toiletParams.length}`}

  if(residentId){careParams.push(String(residentId));careWhere+=` AND c.bcare_resident_id=$${careParams.length}`;toiletParams.push(String(residentId));toiletWhere+=` AND t.bcare_resident_id=$${toiletParams.length}`}
  const [cr,tr]=await Promise.all([
    db.query(`SELECT c.*,(SELECT array_agg(category_code ORDER BY category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,v.pulse,v.temperature,v.bp_sys,v.bp_dia,v.spo2,v.respiratory_rate,v.concern,v.alert_level,v.alerts,v.urgent,v.blood_glucose,v.insulin_dose_units FROM care_records c LEFT JOIN care_record_vitals v ON v.care_record_id=c.id WHERE ${careWhere} ORDER BY c.occurred_at DESC`,careParams),
    db.query(`SELECT t.* FROM toileting_logs t WHERE ${toiletWhere} ORDER BY t.created_at DESC`,toiletParams)
  ]);

  const changes=cr.rows.map(mapCareRow);
  const toilets=tr.rows.map(mapToiletRow);
  const activityShiftIds=[...new Set([...changes.map(x=>String(x.shiftId||'')),...toilets.map(x=>String(x.shiftId||''))].filter(Boolean))];

  // 2) Ca trong kỳ HOẶC ca đêm hôm trước nhưng có phát sinh trong kỳ.
  const shiftParams=[from,to];
  let shiftWhere=`(s.shift_date BETWEEN $1::date AND $2::date`;
  if(activityShiftIds.length){shiftParams.push(activityShiftIds);shiftWhere+=` OR s.id=ANY($${shiftParams.length}::text[])`}
  shiftWhere+=`)`;
  if(effectiveBranch){shiftParams.push(effectiveBranch);shiftWhere+=` AND s.branch_id=$${shiftParams.length}`}

  const sr=await db.query(`
    SELECT s.*,COUNT(DISTINCT r.id) resident_count,
      COALESCE(json_agg(DISTINCT jsonb_build_object(
        'id',sm.id,'userId',sm.user_id,'username',u.username,
        'employeeCode',sm.employee_code,'fullName',sm.full_name,
        'role',COALESCE(u.role,sm.role_cache,'STAFF'),
        'areaId',sm.area_id_cache,'areaName',sm.area_name_cache,'isPrimary',ss.is_primary_recorder
      )) FILTER (WHERE sm.id IS NOT NULL),'[]'::json) assigned_staff
    FROM shifts s
    LEFT JOIN shift_staff ss ON ss.shift_id=s.id
    LEFT JOIN staff_members sm ON sm.id=ss.staff_id
    LEFT JOIN users u ON u.id=sm.user_id
    LEFT JOIN shift_residents r ON r.shift_id=s.id
    WHERE ${shiftWhere}
    GROUP BY s.id
    ORDER BY s.shift_date DESC,s.created_at DESC
  `,shiftParams);

  const shifts=sr.rows.map(mapShiftRow).filter(x=>scopeShift(user,x));
  const shiftIds=shifts.map(x=>x.id);
  let residentRows=[];
  let handoverRows=[];
  if(shiftIds.length){
    const [rr,hr]=await Promise.all([
      db.query(`SELECT * FROM shift_residents WHERE shift_id=ANY($1::text[]) ${residentId?'AND bcare_resident_id=$2':''}`,residentId?[shiftIds,String(residentId)]:[shiftIds]),
      db.query(`SELECT * FROM handovers WHERE shift_id=ANY($1::text[])`,[shiftIds])
    ]);
    residentRows=rr.rows;
    handoverRows=hr.rows;
  }

  // 3) Ảnh thêm của các biến động trong kỳ.
  const careIds=cr.rows.map(x=>x.id);
  if(careIds.length){
    const ir=await db.query(`SELECT * FROM care_record_images WHERE care_record_id=ANY($1::text[]) ORDER BY created_at`,[careIds]);
    const im=new Map();
    for(const i of ir.rows){
      const a=im.get(i.care_record_id)||[];
      let url=null;
      if(i.object_key){try{url=await getSignedWoundImageUrl(i.object_key,900)}catch{}}
      a.push({id:i.id,objectKey:i.object_key||null,dataUrl:url,url,mimeType:i.mime_type||'',sizeBytes:i.size_bytes??null,width:i.width??null,height:i.height??null,createdAt:iso(i.created_at),expiresAt:iso(i.expires_at)});
      im.set(i.care_record_id,a);
    }
    for(const c of changes)c.woundImages=im.get(c.id)||[];
  }

  const residents=residentRows.map(x=>({id:x.id,shiftId:x.shift_id,residentId:x.bcare_resident_id,code:x.code_snapshot,fullName:x.full_name_snapshot,branchId:x.branch_id,branchName:x.branch_name_snapshot,areaId:x.area_id_snapshot,areaName:x.area_name_snapshot,roomId:x.room_id_snapshot,roomName:x.room_name_snapshot,bedName:x.bed_name_snapshot,image:x.image_snapshot,derivedStatus:x.derived_status,bcareRosterState:x.legacy_extra?.bcareRosterState||null}));

  // 4) Cảnh báo còn tồn: cố ý không giới hạn theo ngày để quản lý thấy việc chưa xử lý.
  const outstandingParams=[];
  let outstandingWhere=`c.deleted=FALSE AND c.attention_level IN ('RED','YELLOW') AND COALESCE(c.attention_status,'OPEN')<>'RESOLVED'`;
  if(effectiveBranch){outstandingParams.push(effectiveBranch);outstandingWhere+=` AND c.branch_id=$${outstandingParams.length}`}
  if(residentId){outstandingParams.push(String(residentId));outstandingWhere+=` AND c.bcare_resident_id=$${outstandingParams.length}`}
  const or=await db.query(`SELECT DISTINCT ON (c.branch_id,c.bcare_resident_id) c.*,v.pulse,v.temperature,v.bp_sys,v.bp_dia,v.spo2,v.respiratory_rate,v.concern,v.alert_level,v.alerts,v.urgent,v.blood_glucose,v.insulin_dose_units FROM care_records c LEFT JOIN care_record_vitals v ON v.care_record_id=c.id WHERE ${outstandingWhere} ORDER BY c.branch_id,c.bcare_resident_id,CASE c.attention_level WHEN 'RED' THEN 0 ELSE 1 END,c.occurred_at DESC`,outstandingParams);

  return {
    shifts,
    residents,
    changes,
    toilets,
    handovers:handoverRows.map(x=>({id:x.id,shiftId:x.shift_id,confirmedAt:iso(x.confirmed_at),receivedAt:iso(x.received_at)})),
    outstanding:or.rows.map(mapCareRow)
  };
}

export async function getDashboardBundleFast(user,date,requestedBranch=''){
  if(!await ready())return null;
  const branch=user.role==='ADMIN'?String(requestedBranch||''):String(user.branchId||'');
  // Admission is enforced by authenticate; fail closed even when called internally.
  if(user.role!=='ADMIN'&&!branch)throw Object.assign(new Error('Tài khoản chưa có phạm vi cơ sở.'),{status:403});
  const db=getPool(),params=branch?[date,branch]:[date],alertParams=branch?[branch]:[];
  const shiftScope=branch?' AND s.branch_id=$2':'';
  const careScope=branch?' AND c.branch_id=$2':'';
  const outstandingScope=branch?' AND c.branch_id=$1':'';
  // Dashboard does not use staff details, toileting rows or wound-image signatures.
  // Keep actual VN calendar day and the existing unresolved alert rule.
  const vitals='v.pulse,v.temperature,v.bp_sys,v.bp_dia,v.spo2,v.respiratory_rate,v.concern,v.alert_level,v.alerts,v.urgent,v.blood_glucose,v.insulin_dose_units';
  const dayWhere=`c.deleted=FALSE AND c.occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
    AND c.occurred_at < ((($1::date+1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')${careScope}`;
  const [sr,rr,hr,cr,or,resolved]=await Promise.all([
    db.query(`SELECT s.id,s.shift_date,s.status,s.branch_id FROM shifts s WHERE s.shift_date=$1::date${shiftScope}`,params),
    db.query(`SELECT r.shift_id,r.bcare_resident_id,r.branch_id,r.branch_name_snapshot,r.area_id_snapshot,r.area_name_snapshot,r.room_name_snapshot,r.bed_name_snapshot FROM shift_residents r JOIN shifts s ON s.id=r.shift_id WHERE s.shift_date=$1::date${shiftScope}`,params),
    db.query(`SELECT h.id,h.shift_id,h.confirmed_at,h.received_at FROM handovers h JOIN shifts s ON s.id=h.shift_id WHERE s.shift_date=$1::date${shiftScope}`,params),
    db.query(`SELECT c.*,(SELECT array_agg(category_code ORDER BY category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,${vitals} FROM care_records c LEFT JOIN care_record_vitals v ON v.care_record_id=c.id WHERE ${dayWhere} ORDER BY c.occurred_at DESC`,params),
    db.query(`SELECT c.*,(SELECT array_agg(category_code ORDER BY category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,${vitals} FROM care_records c LEFT JOIN care_record_vitals v ON v.care_record_id=c.id WHERE c.deleted=FALSE AND c.attention_level IN ('RED','YELLOW') AND COALESCE(c.attention_status,'OPEN')<>'RESOLVED'${outstandingScope} ORDER BY c.branch_id,c.bcare_resident_id,CASE c.attention_level WHEN 'RED' THEN 0 ELSE 1 END,c.occurred_at DESC`,alertParams),
    db.query(`SELECT c.* FROM care_records c WHERE c.deleted=FALSE AND c.attention_resolved_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND c.attention_resolved_at < ((($1::date+1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')${careScope}`,params)
  ]);
  return {
    shifts:sr.rows.map(x=>({id:x.id,shiftDate:dateOnly(x.shift_date),status:x.status,branchId:x.branch_id})),
    residents:rr.rows.map(x=>({shiftId:x.shift_id,residentId:x.bcare_resident_id,branchId:x.branch_id,branchName:x.branch_name_snapshot,areaId:x.area_id_snapshot,areaName:x.area_name_snapshot,roomName:x.room_name_snapshot,bedName:x.bed_name_snapshot})),
    handovers:hr.rows.map(x=>({id:x.id,shiftId:x.shift_id,confirmedAt:iso(x.confirmed_at),receivedAt:iso(x.received_at)})),
    changes:cr.rows.map(mapCareRow),toilets:[],outstanding:or.rows.map(mapCareRow),resolved:resolved.rows.map(mapCareRow)
  };
}

export async function getStaffReportBundleFast(user,{from,to,branchId=''}){
  if(!await ready())return null;
  const effectiveBranch=user.role==='ADMIN'?String(branchId||''):String(user.branchId||'');
  const db=getPool();

  // 1) Lấy mọi phát sinh theo NGÀY GIỜ VIỆT NAM.
  // Tránh lỗi record 00:00–06:59 giờ VN bị rơi sang ngày UTC hôm trước.
  const careParams=[from,to];
  let careWhere=`c.deleted=FALSE AND c.occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND c.occurred_at < ((($2::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
  if(effectiveBranch){careParams.push(effectiveBranch);careWhere+=` AND c.branch_id=$${careParams.length}`}

  const toiletParams=[from,to];
  let toiletWhere=`t.deleted=FALSE AND t.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND t.created_at < ((($2::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
  if(effectiveBranch){toiletParams.push(effectiveBranch);toiletWhere+=` AND t.branch_id=$${toiletParams.length}`}

  const [cr,tr,dir]=await Promise.all([
    db.query(`SELECT c.*,(SELECT array_agg(category_code ORDER BY category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,v.pulse,v.temperature,v.bp_sys,v.bp_dia,v.spo2,v.respiratory_rate,v.concern,v.alert_level,v.alerts,v.urgent,v.blood_glucose,v.insulin_dose_units FROM care_records c LEFT JOIN care_record_vitals v ON v.care_record_id=c.id WHERE ${careWhere} ORDER BY c.occurred_at DESC`,careParams),
    db.query(`SELECT t.* FROM toileting_logs t WHERE ${toiletWhere} ORDER BY t.created_at DESC`,toiletParams),
    db.query(`SELECT sm.id,sm.user_id,u.username,sm.employee_code,sm.full_name,sm.branch_id,br.name_cache branch_name,COALESCE(u.role,sm.role_cache,'STAFF') role FROM staff_members sm LEFT JOIN users u ON u.id=sm.user_id LEFT JOIN bcare_branches_ref br ON br.bcare_branch_id=sm.branch_id WHERE sm.deleted=FALSE AND sm.active IS DISTINCT FROM FALSE ${effectiveBranch?'AND sm.branch_id=$1':''} ORDER BY sm.full_name`,effectiveBranch?[effectiveBranch]:[])
  ]);

  const changes=cr.rows.map(mapCareRow);
  const toilets=tr.rows.map(mapToiletRow);
  const activityShiftIds=[...new Set([...changes.map(x=>String(x.shiftId||'')),...toilets.map(x=>String(x.shiftId||''))].filter(Boolean))];

  // 2) Báo cáo nhân viên phải thấy cả:
  // - ca có shift_date nằm trong kỳ; HOẶC
  // - ca đêm hôm trước nhưng có phát sinh trong kỳ đang xem.
  const shiftParams=[from,to];
  let shiftWhere=`(s.shift_date BETWEEN $1::date AND $2::date`;
  if(activityShiftIds.length){shiftParams.push(activityShiftIds);shiftWhere+=` OR s.id=ANY($${shiftParams.length}::text[])`}
  shiftWhere += `)`;
  if(effectiveBranch){shiftParams.push(effectiveBranch);shiftWhere+=` AND s.branch_id=$${shiftParams.length}`}

  const sr=await db.query(`
    SELECT s.*,COUNT(DISTINCT r.id) resident_count,
      COALESCE(json_agg(DISTINCT jsonb_build_object(
        'id',sm.id,'userId',sm.user_id,'username',u.username,
        'employeeCode',sm.employee_code,'fullName',sm.full_name,
        'role',COALESCE(u.role,sm.role_cache,'STAFF'),
        'areaId',sm.area_id_cache,'areaName',sm.area_name_cache,
        'isPrimary',ss.is_primary_recorder
      )) FILTER (WHERE sm.id IS NOT NULL),'[]'::json) assigned_staff
    FROM shifts s
    LEFT JOIN shift_staff ss ON ss.shift_id=s.id
    LEFT JOIN staff_members sm ON sm.id=ss.staff_id
    LEFT JOIN users u ON u.id=sm.user_id
    LEFT JOIN shift_residents r ON r.shift_id=s.id
    WHERE ${shiftWhere}
    GROUP BY s.id
    ORDER BY s.shift_date DESC,s.created_at DESC
  `,shiftParams);

  const shifts=sr.rows.map(mapShiftRow).filter(x=>scopeShift(user,x));
  const shiftIds=shifts.map(x=>x.id);
  const hr=shiftIds.length?await db.query(`SELECT * FROM handovers WHERE shift_id=ANY($1::text[])`,[shiftIds]):{rows:[]};

  return {
    shifts,
    changes,
    toilets,
    handovers:hr.rows.map(x=>({id:x.id,shiftId:x.shift_id,confirmedAt:iso(x.confirmed_at),receivedAt:iso(x.received_at)})),
    staffDirectory:dir.rows.map(x=>({id:String(x.id),userId:x.user_id||null,username:x.username||'',employeeCode:x.employee_code||'',fullName:x.full_name||'',branchId:x.branch_id||'',branchName:x.branch_name||'',role:x.role||'STAFF'}))
  };
}



// Compact monthly roster; two scoped reads, never fetch care records.
export async function getStaffRosterMonthFast(user,options){
  if(!await ready())return null;
  const {from,to}=options;
  const branch=user.role==='ADMIN'?String(options.branchId||''):String(user.branchId||'');
  if(user.role!=='ADMIN'&&!branch)throw Object.assign(new Error('Tài khoản chưa có cơ sở.'),{status:403});
  const params=branch?[from,to,branch]:[from,to];
  const db=getPool();
  const [sr,dr]=await Promise.all([
    db.query(`SELECT s.id,s.shift_date::text AS shift_date,s.shift_type,s.branch_id,s.branch_name_cache,
      EXISTS(SELECT 1 FROM handovers h WHERE h.shift_id=s.id AND h.confirmed_at IS NOT NULL) AS handover,
      COALESCE(json_agg(json_build_object('id',sm.id,'employeeCode',sm.employee_code,'fullName',sm.full_name,'branchId',sm.branch_id)) FILTER (WHERE sm.id IS NOT NULL),'[]'::json) AS assigned_staff
      FROM shifts s LEFT JOIN shift_staff ss ON ss.shift_id=s.id LEFT JOIN staff_members sm ON sm.id=ss.staff_id
      WHERE s.shift_date BETWEEN $1::date AND $2::date${branch?' AND s.branch_id=$3':''}
      GROUP BY s.id ORDER BY s.shift_date,s.id`,params),
    db.query(`SELECT sm.id,sm.employee_code,sm.full_name,sm.branch_id,COALESCE(br.name_cache,'') AS branch_name
      FROM staff_members sm LEFT JOIN bcare_branches_ref br ON br.bcare_branch_id=sm.branch_id
      WHERE sm.deleted=FALSE AND sm.active IS DISTINCT FROM FALSE${branch?' AND sm.branch_id=$1':''}`,branch?[branch]:[])
  ]);
  return staffRosterMonth({shifts:sr.rows.map(s=>({id:s.id,shiftDate:s.shift_date,shiftType:s.shift_type,branchId:s.branch_id,branchName:s.branch_name_cache,handover:s.handover,assignedStaff:s.assigned_staff})),
    staffMembers:dr.rows.map(p=>({id:p.id,employeeCode:p.employee_code,fullName:p.full_name,branchId:p.branch_id,branchName:p.branch_name}))},user,options);
}

export async function getStaffCalendarFast(user,{from,to,branchId='',staffId=''}){
  if(!await ready())return null;
  const effectiveBranch=user.role==='ADMIN'?String(branchId||''):String(user.branchId||'');
  const db=getPool();
  const staffFilter=String(staffId||'');

  const shiftParams=[from,to];
  let shiftWhere=`sd.date BETWEEN $1::date AND $2::date`;
  if(effectiveBranch){shiftParams.push(effectiveBranch);shiftWhere+=` AND s.branch_id=$${shiftParams.length}`}
  if(staffFilter){shiftParams.push(staffFilter);shiftWhere+=` AND EXISTS(SELECT 1 FROM shift_staff sx WHERE sx.shift_id=s.id AND sx.staff_id=$${shiftParams.length})`}

  const careParams=[from,to];
  let careWhere=`c.deleted=FALSE AND c.occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND c.occurred_at < ((($2::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
  if(effectiveBranch){careParams.push(effectiveBranch);careWhere+=` AND c.branch_id=$${careParams.length}`}
  if(staffFilter){careParams.push(staffFilter);careWhere+=` AND EXISTS(SELECT 1 FROM shift_staff sx WHERE sx.shift_id=c.shift_id AND sx.staff_id=$${careParams.length})`}

  const toiletParams=[from,to];
  let toiletWhere=`t.deleted=FALSE AND t.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND t.created_at < ((($2::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
  if(effectiveBranch){toiletParams.push(effectiveBranch);toiletWhere+=` AND t.branch_id=$${toiletParams.length}`}
  if(staffFilter){toiletParams.push(staffFilter);toiletWhere+=` AND EXISTS(SELECT 1 FROM shift_staff sx WHERE sx.shift_id=t.shift_id AND sx.staff_id=$${toiletParams.length})`}

  const dirParams=[];
  let dirWhere=`sm.deleted=FALSE AND sm.active IS DISTINCT FROM FALSE`;
  if(effectiveBranch){dirParams.push(effectiveBranch);dirWhere+=` AND sm.branch_id=$${dirParams.length}`}

  const [sr,cr,tr,dr]=await Promise.all([
    db.query(`
      WITH source_days AS (
        SELECT id AS shift_id, shift_date AS date FROM shifts
        WHERE shift_date BETWEEN $1::date AND $2::date
        UNION
        SELECT shift_id, (occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date FROM care_records
        WHERE deleted=FALSE AND occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
          AND occurred_at < ((($2::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')
        UNION
        SELECT shift_id, (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date FROM toileting_logs
        WHERE deleted=FALSE AND created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
          AND created_at < ((($2::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')
      )
      SELECT sd.date::text AS date,
             COUNT(DISTINCT s.id)::int AS shift_count,
             COUNT(DISTINCT ss.staff_id)::int AS staff_count,
             COUNT(DISTINCT s.id) FILTER (WHERE h.confirmed_at IS NOT NULL)::int AS handover_done,
             COUNT(DISTINCT s.id) FILTER (WHERE h.confirmed_at IS NULL)::int AS handover_pending
      FROM source_days sd JOIN shifts s ON s.id=sd.shift_id
      LEFT JOIN shift_staff ss ON ss.shift_id=s.id
      LEFT JOIN handovers h ON h.shift_id=s.id
      WHERE ${shiftWhere}
      GROUP BY sd.date
      ORDER BY sd.date
    `,shiftParams),
    db.query(`
      SELECT ((c.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::text AS date,
             COUNT(*)::int AS change_count,
             COUNT(*) FILTER (WHERE c.attention_level='RED')::int AS red_count,
             COUNT(*) FILTER (WHERE c.attention_level='YELLOW')::int AS yellow_count,
             COUNT(*) FILTER (WHERE c.attention_level IN ('RED','YELLOW') AND COALESCE(c.attention_status,'OPEN')<>'RESOLVED')::int AS open_count
      FROM care_records c
      WHERE ${careWhere}
      GROUP BY ((c.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
      ORDER BY 1
    `,careParams),
    db.query(`
      SELECT ((t.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::text AS date,
             COUNT(*)::int AS toileting_count
      FROM toileting_logs t
      WHERE ${toiletWhere}
      GROUP BY ((t.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
      ORDER BY 1
    `,toiletParams),
    db.query(`
      SELECT sm.id,sm.employee_code,sm.full_name,sm.branch_id,COALESCE(br.name_cache,'') branch_name
      FROM staff_members sm
      LEFT JOIN bcare_branches_ref br ON br.bcare_branch_id=sm.branch_id
      WHERE ${dirWhere}
      ORDER BY sm.full_name,sm.employee_code
    `,dirParams)
  ]);

  const days=new Map();
  const ensure=date=>{if(!days.has(date))days.set(date,{date,shiftCount:0,staffCount:0,changeCount:0,toiletingCount:0,redCount:0,yellowCount:0,openCount:0,handoverDone:0,handoverPending:0});return days.get(date)};
  for(const x of sr.rows){const d=ensure(x.date);d.shiftCount=Number(x.shift_count||0);d.staffCount=Number(x.staff_count||0);d.handoverDone=Number(x.handover_done||0);d.handoverPending=Number(x.handover_pending||0)}
  for(const x of cr.rows){const d=ensure(x.date);d.changeCount=Number(x.change_count||0);d.redCount=Number(x.red_count||0);d.yellowCount=Number(x.yellow_count||0);d.openCount=Number(x.open_count||0)}
  for(const x of tr.rows){const d=ensure(x.date);d.toiletingCount=Number(x.toileting_count||0)}
  const rows=[...days.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const summary=rows.reduce((a,x)=>({
    shiftCount:a.shiftCount+x.shiftCount,
    changeCount:a.changeCount+x.changeCount,
    toiletingCount:a.toiletingCount+x.toiletingCount,
    redCount:a.redCount+x.redCount,
    yellowCount:a.yellowCount+x.yellowCount,
    openCount:a.openCount+x.openCount,
    handoverDone:a.handoverDone+x.handoverDone,
    handoverPending:a.handoverPending+x.handoverPending,
    staffCount:0
  }),{shiftCount:0,changeCount:0,toiletingCount:0,redCount:0,yellowCount:0,openCount:0,handoverDone:0,handoverPending:0,staffCount:0});

  const uniqueStaffParams=[from,to];
  let uniqueStaffWhere=`(s.shift_date BETWEEN $1::date AND $2::date
    OR EXISTS(SELECT 1 FROM care_records c WHERE c.shift_id=s.id AND c.deleted=FALSE AND c.occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND c.occurred_at < ((($2::date+1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh'))
    OR EXISTS(SELECT 1 FROM toileting_logs t WHERE t.shift_id=s.id AND t.deleted=FALSE AND t.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND t.created_at < ((($2::date+1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')))`;
  if(effectiveBranch){uniqueStaffParams.push(effectiveBranch);uniqueStaffWhere+=` AND s.branch_id=$${uniqueStaffParams.length}`}
  if(staffFilter){uniqueStaffParams.push(staffFilter);uniqueStaffWhere+=` AND EXISTS(SELECT 1 FROM shift_staff sx WHERE sx.shift_id=s.id AND sx.staff_id=$${uniqueStaffParams.length})`}
  const ur=await db.query(`SELECT COUNT(DISTINCT ss.staff_id)::int n FROM shifts s JOIN shift_staff ss ON ss.shift_id=s.id WHERE ${uniqueStaffWhere}`,uniqueStaffParams);
  summary.staffCount=Number(ur.rows[0]?.n||0);

  return {
    from,to,branchId:effectiveBranch,staffId:staffFilter,
    days:rows,
    summary,
    staffDirectory:dr.rows.map(x=>({id:String(x.id),employeeCode:x.employee_code||'',fullName:x.full_name||'',branchId:x.branch_id||'',branchName:x.branch_name||''}))
  };
}

export async function getStaffDayDetailFast(user,{date,branchId='',staffId='',basis='shift'}){
  if(!await ready())return null;
  const effectiveBranch=user.role==='ADMIN'?String(branchId||''):String(user.branchId||'');
  const staffFilter=String(staffId||'');
  const db=getPool();

  const byShift=basis==='shift';
  const params=byShift?[date]:[date,date,date,date,date];
  let where=byShift?`s.shift_date=$1::date`:`(
    s.shift_date=$1::date
    OR EXISTS(
      SELECT 1 FROM care_records cx
      WHERE cx.shift_id=s.id AND cx.deleted=FALSE
        AND cx.occurred_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
        AND cx.occurred_at < ((($3::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')
    )
    OR EXISTS(
      SELECT 1 FROM toileting_logs tx
      WHERE tx.shift_id=s.id AND tx.deleted=FALSE
        AND tx.created_at >= ($4::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
        AND tx.created_at < ((($5::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')
    )
  )`;
  if(effectiveBranch){params.push(effectiveBranch);where+=` AND s.branch_id=$${params.length}`}
  if(staffFilter){params.push(staffFilter);where+=` AND EXISTS(SELECT 1 FROM shift_staff sx WHERE sx.shift_id=s.id AND sx.staff_id=$${params.length})`}

  const sr=await db.query(`
    SELECT s.*,
      COUNT(DISTINCT rr.id) resident_count,
      MAX(h.confirmed_at) handover_confirmed_at,
      MAX(h.received_at) handover_received_at,
      COALESCE(json_agg(DISTINCT jsonb_build_object(
        'id',sm.id,'userId',sm.user_id,'username',u.username,
        'employeeCode',sm.employee_code,'fullName',sm.full_name,
        'role',COALESCE(u.role,sm.role_cache,'STAFF'),
        'areaId',sm.area_id_cache,'areaName',sm.area_name_cache,
        'isPrimary',ss.is_primary_recorder
      )) FILTER (WHERE sm.id IS NOT NULL),'[]'::json) assigned_staff
    FROM shifts s
    LEFT JOIN shift_staff ss ON ss.shift_id=s.id
    LEFT JOIN staff_members sm ON sm.id=ss.staff_id
    LEFT JOIN users u ON u.id=sm.user_id
    LEFT JOIN shift_residents rr ON rr.shift_id=s.id
    LEFT JOIN handovers h ON h.shift_id=s.id
    WHERE ${where}
    GROUP BY s.id
    ORDER BY s.shift_date,s.shift_type,s.created_at
  `,params);

  const shifts=sr.rows.map(mapShiftRow).filter(x=>scopeShift(user,x));
  const shiftIds=shifts.map(x=>x.id);
  if(!shiftIds.length)return {date,basis,branchId:effectiveBranch,staffId:staffFilter,summary:{shiftCount:0,staffCount:0,changeCount:0,toiletingCount:0,redCount:0,yellowCount:0,openCount:0,handoverDone:0,handoverPending:0},shifts:[]};

  // Shift-based detail deliberately has no event-date restriction: the shift ID
  // is the source of truth, including late entries and observations after midnight.
  const recordParams=byShift?[shiftIds]:[shiftIds,date,date];
  const careDate=byShift?'':` AND c.occurred_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND c.occurred_at < ((($3::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
  const toiletDate=byShift?'':` AND t.created_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND t.created_at < ((($3::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
  const selectedCare=byShift?`(c.shift_id=ANY($1::text[]) OR (c.legacy_extra->>'resolvedInShiftId'=ANY($1::text[]) AND EXISTS(SELECT 1 FROM shifts target WHERE target.id=c.legacy_extra->>'resolvedInShiftId' AND target.branch_id=c.branch_id)))`:`c.shift_id=ANY($1::text[])`;
  const [cr,tr]=await Promise.all([
    db.query(`
      SELECT c.*,src.shift_date::text source_shift_date,src.shift_type source_shift_type,(SELECT array_agg(category_code ORDER BY category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,v.pulse,v.temperature,v.bp_sys,v.bp_dia,v.spo2,v.respiratory_rate,v.concern,v.alert_level,v.alerts,v.urgent,v.blood_glucose,v.insulin_dose_units,
             (SELECT COUNT(*)::int FROM care_record_images i WHERE i.care_record_id=c.id) image_count
      FROM care_records c
      JOIN shifts src ON src.id=c.shift_id AND src.branch_id=c.branch_id
      LEFT JOIN care_record_vitals v ON v.care_record_id=c.id
      WHERE ${selectedCare} AND c.deleted=FALSE${careDate}
      ORDER BY c.occurred_at DESC
    `,recordParams),
    db.query(`
      SELECT t.* FROM toileting_logs t
      WHERE t.shift_id=ANY($1::text[]) AND t.deleted=FALSE${toiletDate}
      ORDER BY t.created_at DESC
    `,recordParams)
  ]);

  const careRows=cr.rows.map(x=>({...mapCareRow(x),imageCount:Number(x.image_count||0),sourceShiftDate:x.source_shift_date,sourceShiftType:x.source_shift_type}));
  const selectedIds=new Set(shiftIds.map(String));
  const changes=careRows.filter(x=>selectedIds.has(String(x.shiftId)));
  const toilets=tr.rows.map(mapToiletRow);
  const sourceById=new Map(sr.rows.map(x=>[String(x.id),x]));
  const originalShifts=shifts.map(shift=>{
    const source=sourceById.get(String(shift.id))||{};
    const sc=changes.filter(x=>String(x.shiftId)===String(shift.id));
    const st=toilets.filter(x=>String(x.shiftId)===String(shift.id));
    return {
      ...shift,
      staff:shift.assignedStaff||[],
      handover:{confirmedAt:iso(source.handover_confirmed_at),receivedAt:iso(source.handover_received_at)},
      changes:sc,
      toilets:st,
      changeCount:sc.length,
      toiletingCount:st.length,
      redCount:sc.filter(x=>x.attentionLevel==='RED').length,
      yellowCount:sc.filter(x=>x.attentionLevel==='YELLOW').length
    };
  });
  const resultShifts=byShift?attachStaffResolutionEvents(originalShifts,careRows):originalShifts;
  const staffSet=new Set(resultShifts.flatMap(x=>(x.staff||[]).map(p=>String(p.id))));
  return {
    date,basis,branchId:effectiveBranch,staffId:staffFilter,
    summary:{
      shiftCount:resultShifts.length,
      staffCount:staffSet.size,
      changeCount:changes.length,
      ...(byShift?{resolutionCount:resultShifts.reduce((n,s)=>n+s.resolutionEvents.length,0)}:{}),
      toiletingCount:toilets.length,
      redCount:changes.filter(x=>x.attentionLevel==='RED').length,
      yellowCount:changes.filter(x=>x.attentionLevel==='YELLOW').length,
      openCount:changes.filter(x=>x.attentionLevel&&x.attentionStatus==='OPEN').length,
      handoverDone:resultShifts.filter(x=>x.handover?.confirmedAt).length,
      handoverPending:resultShifts.filter(x=>!x.handover?.confirmedAt).length
    },
    shifts:resultShifts
  };
}


export async function getResidentVitalsReportFast(user,{residentId,from,to,branchId=''}){
  if(!await ready())return null;
  const effectiveBranch=user.role==='ADMIN'?String(branchId||''):String(user.branchId||'');
  const db=getPool();

  const params=[String(residentId),from,to];
  let scope=`c.bcare_resident_id=$1 AND c.deleted=FALSE`;
  if(effectiveBranch){params.push(effectiveBranch);scope+=` AND c.branch_id=$${params.length}`}

  const vitalPresent=`(
    v.pulse IS NOT NULL OR v.temperature IS NOT NULL OR v.bp_sys IS NOT NULL OR
    v.bp_dia IS NOT NULL OR v.spo2 IS NOT NULL OR v.respiratory_rate IS NOT NULL OR
    v.blood_glucose IS NOT NULL OR v.insulin_dose_units IS NOT NULL
  )`;

  const rangeSql=`
    SELECT c.*,(SELECT array_agg(category_code ORDER BY category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,v.pulse,v.temperature,v.bp_sys,v.bp_dia,v.spo2,v.respiratory_rate,
           v.concern,v.alert_level,v.alerts,v.urgent,v.blood_glucose,v.insulin_dose_units
    FROM care_records c
    JOIN care_record_vitals v ON v.care_record_id=c.id
    WHERE ${scope}
      AND ${vitalPresent}
      AND c.occurred_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
      AND c.occurred_at < ((($3::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')
    ORDER BY c.occurred_at DESC
  `;

  const latestParams=[String(residentId),to];
  let latestScope=`c.bcare_resident_id=$1 AND c.deleted=FALSE`;
  if(effectiveBranch){latestParams.push(effectiveBranch);latestScope+=` AND c.branch_id=$${latestParams.length}`}

  const latestSql=`
    SELECT c.*,(SELECT array_agg(category_code ORDER BY category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,v.pulse,v.temperature,v.bp_sys,v.bp_dia,v.spo2,v.respiratory_rate,
           v.concern,v.alert_level,v.alerts,v.urgent,v.blood_glucose,v.insulin_dose_units
    FROM care_records c
    JOIN care_record_vitals v ON v.care_record_id=c.id
    WHERE ${latestScope}
      AND ${vitalPresent}
      AND c.occurred_at < ((($2::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')
    ORDER BY c.occurred_at DESC
    LIMIT 1
  `;

  const [rr,lr]=await Promise.all([db.query(rangeSql,params),db.query(latestSql,latestParams)]);
  const readings=rr.rows.map(mapCareRow);
  const latest=lr.rows[0]?mapCareRow(lr.rows[0]):null;
  return {readings,latest};
}

export async function createShiftFast(user,body,{branchName='',assignedStaff=[],primaryRecorder,rosterItems=[]}={}){
  if(!await ready())return null;
  const id=uuid();const shiftDate=dateOnly(body.shiftDate)||dateOnly(new Date());
  invalidateStoreCache();
  await withTransaction(async db=>{
    await db.query(`INSERT INTO bcare_branches_ref(bcare_branch_id,name_cache,last_synced_at) VALUES($1,$2,NOW()) ON CONFLICT(bcare_branch_id) DO UPDATE SET name_cache=COALESCE(NULLIF(EXCLUDED.name_cache,''),bcare_branches_ref.name_cache),last_synced_at=NOW()`,[String(body.branchId),String(branchName||'')]);
    await db.query(`INSERT INTO shifts(id,shift_date,shift_type,status,branch_id,branch_name_cache,area_id_cache,area_name_cache,room_id_cache,auto_created,created_by,created_at) VALUES($1,$2,$3,'OPEN',$4,$5,$6,$7,$8,$9,$10,NOW())`,[id,shiftDate,body.shiftType,body.branchId,branchName,body.areaId||null,body.areaName||'',body.roomId||null,!!body.autoCreated,user.sub]);
    for(const p of assignedStaff)await db.query(`INSERT INTO shift_staff(shift_id,staff_id,is_primary_recorder) VALUES($1,$2,$3)`,[id,p.id,p.id===primaryRecorder.id]);
    await writeRosterRows(db,{id,...body,branchName},rosterItems);
  });
  invalidateStoreCache();
  return {id,shiftDate,shiftType:body.shiftType,status:'OPEN',branchId:body.branchId,branchName,areaId:body.areaId||null,areaName:body.areaName||'',roomId:body.roomId||null,assignedStaffIds:assignedStaff.map(x=>x.id),assignedStaff,assignedStaffNames:assignedStaff.map(x=>x.fullName),assignedStaffId:primaryRecorder.id,assignedStaffName:primaryRecorder.fullName,primaryRecorderId:primaryRecorder.id,primaryRecorderName:primaryRecorder.fullName,primaryRecorderCode:primaryRecorder.employeeCode,autoCreated:!!body.autoCreated,createdBy:user.sub,createdAt:new Date().toISOString()};
}

export async function updateShiftStaffFast(id,user,{assignedStaff,primaryRecorder}){
  if(!await ready())return null;
  invalidateStoreCache();
  await withTransaction(async db=>{await db.query(`DELETE FROM shift_staff WHERE shift_id=$1`,[id]);for(const p of assignedStaff)await db.query(`INSERT INTO shift_staff(shift_id,staff_id,is_primary_recorder) VALUES($1,$2,$3)`,[id,p.id,p.id===primaryRecorder.id]);await db.query(`UPDATE shifts SET staff_updated_by=$2,staff_updated_at=NOW() WHERE id=$1`,[id,user.sub])});
  invalidateStoreCache();
  return true;
}

async function writeRosterRows(db,shift,items){
  await db.query(`DELETE FROM shift_residents r WHERE r.shift_id=$1 AND NOT(r.bcare_resident_id=ANY($2::text[]))
    AND NOT EXISTS(SELECT 1 FROM care_records c WHERE c.shift_id=r.shift_id AND c.bcare_resident_id=r.bcare_resident_id)
    AND NOT EXISTS(SELECT 1 FROM toileting_logs t WHERE t.shift_id=r.shift_id AND t.bcare_resident_id=r.bcare_resident_id)`,[shift.id,items.map(r=>String(r.id))]);
  // Keep historical roster references, but mark them explicitly as no longer on the live roster.
  await db.query(`UPDATE shift_residents SET legacy_extra=jsonb_set(legacy_extra,'{bcareRosterState}','"RETAINED"'::jsonb,TRUE)
    WHERE shift_id=$1 AND NOT(bcare_resident_id=ANY($2::text[]))`,[shift.id,items.map(r=>String(r.id))]);
  // One branch upsert, then two set-based statements per bounded chunk.
  // The transaction still protects the shift and preserves historical row IDs.
  const branches=new Map();
  const rows=items.map(r=>{
    const branchId=String(r.branchId||shift.branchId),branchName=String(r.branchName||shift.branchName||'');
    if(!branches.has(branchId)||branchName)branches.set(branchId,branchName);
    return {id:uuid(),resident_id:String(r.id),code:String(r.code||''),full_name:String(r.fullName||''),
      branch_id:branchId,branch_name:branchName,area_id:r.areaId?String(r.areaId):null,area_name:String(r.areaName||''),
      room_id:r.roomId?String(r.roomId):null,room_name:String(r.roomName||''),bed_name:String(r.bedName||''),
      image:String(r.image||''),raw:r};
  });
  if(branches.size)await db.query(`INSERT INTO bcare_branches_ref(bcare_branch_id,name_cache,last_synced_at)
    SELECT x.id,x.name,NOW() FROM jsonb_to_recordset($1::jsonb) AS x(id text,name text)
    ON CONFLICT(bcare_branch_id) DO UPDATE SET name_cache=COALESCE(NULLIF(EXCLUDED.name_cache,''),bcare_branches_ref.name_cache),last_synced_at=NOW()`,
    [JSON.stringify([...branches].map(([id,name])=>({id,name})))]);
  const columns='id text,resident_id text,code text,full_name text,branch_id text,branch_name text,area_id text,area_name text,room_id text,room_name text,bed_name text,image text,raw jsonb';
  for(let offset=0;offset<rows.length;offset+=100){
    const batch=JSON.stringify(rows.slice(offset,offset+100));
    await db.query(`INSERT INTO bcare_residents_ref(bcare_resident_id,code_cache,full_name_cache,branch_id,area_id_cache,area_name_cache,room_id_cache,room_name_cache,bed_name_cache,image_cache,active_cache,raw_cache,last_synced_at)
      SELECT x.resident_id,x.code,x.full_name,x.branch_id,x.area_id,x.area_name,x.room_id,x.room_name,x.bed_name,x.image,TRUE,x.raw,NOW()
      FROM jsonb_to_recordset($1::jsonb) AS x(${columns})
      ON CONFLICT(bcare_resident_id) DO UPDATE SET code_cache=EXCLUDED.code_cache,full_name_cache=EXCLUDED.full_name_cache,branch_id=EXCLUDED.branch_id,area_id_cache=EXCLUDED.area_id_cache,area_name_cache=EXCLUDED.area_name_cache,room_id_cache=EXCLUDED.room_id_cache,room_name_cache=EXCLUDED.room_name_cache,bed_name_cache=EXCLUDED.bed_name_cache,image_cache=EXCLUDED.image_cache,active_cache=TRUE,raw_cache=EXCLUDED.raw_cache,last_synced_at=NOW()`,[batch]);
    await db.query(`INSERT INTO shift_residents(id,shift_id,bcare_resident_id,code_snapshot,full_name_snapshot,branch_id,branch_name_snapshot,area_id_snapshot,area_name_snapshot,room_id_snapshot,room_name_snapshot,bed_name_snapshot,image_snapshot,derived_status)
      SELECT x.id,$2,x.resident_id,x.code,x.full_name,x.branch_id,x.branch_name,x.area_id,x.area_name,x.room_id,x.room_name,x.bed_name,x.image,'NO_RECORDED_CHANGE'
      FROM jsonb_to_recordset($1::jsonb) AS x(${columns})
      ON CONFLICT(shift_id,bcare_resident_id) DO UPDATE SET
      code_snapshot=EXCLUDED.code_snapshot,full_name_snapshot=EXCLUDED.full_name_snapshot,
      branch_id=EXCLUDED.branch_id,branch_name_snapshot=EXCLUDED.branch_name_snapshot,
      area_id_snapshot=EXCLUDED.area_id_snapshot,area_name_snapshot=EXCLUDED.area_name_snapshot,
      room_id_snapshot=EXCLUDED.room_id_snapshot,room_name_snapshot=EXCLUDED.room_name_snapshot,
      bed_name_snapshot=EXCLUDED.bed_name_snapshot,image_snapshot=EXCLUDED.image_snapshot,
      legacy_extra=shift_residents.legacy_extra-'bcareRosterState'`,[batch,shift.id]);
  }
  const count=await db.query('SELECT COUNT(*)::int AS count FROM shift_residents WHERE shift_id=$1',[shift.id]);
  return Number(count.rows[0].count);
}
export async function replaceShiftRosterFast(shift,items){
  if(!await ready())return null;
  invalidateStoreCache();
  const count=await withTransaction(async db=>{
    const locked=await db.query(`SELECT s.id FROM shifts s WHERE s.id=$1 AND s.status='OPEN' AND s.locked_at IS NULL AND s.locked_by IS NULL
      AND s.branch_id=$2 AND s.area_id_cache IS NOT DISTINCT FROM $3::text AND s.room_id_cache IS NOT DISTINCT FROM $4::text
      AND NOT EXISTS(SELECT 1 FROM handovers h WHERE h.shift_id=s.id AND (h.confirmed_at IS NOT NULL OR h.received_at IS NOT NULL)) FOR UPDATE`,[shift.id,String(shift.branchId),shift.areaId||null,shift.roomId||null]);
    if(!locked.rowCount)throw Object.assign(new Error('Ca đã khóa hoặc đã ký trong lúc tải danh sách NCT.'),{status:409});
    const count=await writeRosterRows(db,shift,items);
    await db.query(`UPDATE shifts SET legacy_extra=jsonb_set(legacy_extra,'{bcareRosterSyncedAt}',to_jsonb(NOW()),TRUE) WHERE id=$1`,[shift.id]);
    return count;
  });
  invalidateStoreCache();
  return count;
}

// The same policy is used by PostgreSQL and the JSON demo fallback.
const DELETE_COUNT_KEYS = ['changes','toileting','deletedChanges','deletedToileting','handovers','images'];

export function shiftDeletePlan(shift, counts) {
  const locked = shift.status !== 'OPEN' || !!(shift.lockedAt || shift.locked_at || shift.lockedBy || shift.locked_by);
  const hasActive = counts.changes > 0 || counts.toileting > 0;
  const hasHandover = counts.handovers > 0;
  const requiresPurge = counts.deletedChanges > 0 || counts.deletedToileting > 0;
  let message = '';
  if (locked || hasHandover) message = 'Ca đã khóa, đã đóng hoặc có bàn giao; không được xóa.';
  else if (hasActive) message = 'Ca còn ghi nhận chăm sóc hoặc tiêu/tiểu hiệu lực; không được xóa.';
  else if (counts.images > 0) message = 'Ca có ảnh đính kèm cần bảo toàn và xử lý riêng; không được xóa.';
  return { counts, allowed: !message, requiresPurge, message };
}

export function validateShiftDeleteRequest(id, body) {
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  const mode = body?.mode;
  const fail = message => { throw Object.assign(new Error(message), {status:422}); };
  if (!reason || reason.length > 500) fail('Nhập lý do xóa (1–500 ký tự).');
  if (body?.confirmShiftId !== id) fail('Phải xác nhận đúng mã ca cần xóa.');
  if (!['empty','purge-test'].includes(mode)) fail('Chọn loại xóa hợp lệ.');
  if (mode === 'purge-test' && body.confirmTestData !== true) fail('Phải xác nhận đây là ca thử nghiệm được phép xóa vĩnh viễn.');
  const expectedCounts = body?.expectedCounts;
  if (!expectedCounts || !DELETE_COUNT_KEYS.every(key => Number.isSafeInteger(expectedCounts[key]) && expectedCounts[key] >= 0)) {
    fail('Cần tải lại thông tin kiểm tra ca trước khi xóa.');
  }
  return {reason, mode, confirmTestData: body.confirmTestData === true, expectedCounts};
}

export function assertShiftDeleteAllowed(plan, request) {
  if (!plan.allowed) throw Object.assign(new Error(plan.message), {status:422});
  if (!DELETE_COUNT_KEYS.every(key => plan.counts[key] === request.expectedCounts[key])) {
    throw Object.assign(new Error('Dữ liệu ca đã thay đổi. Vui lòng mở lại xác nhận xóa.'), {status:409});
  }
  if (plan.requiresPurge && (request.mode !== 'purge-test' || !request.confirmTestData)) {
    throw Object.assign(new Error('Ca có lịch sử đã xóa mềm. Chỉ xóa vĩnh viễn khi đã xác nhận ca thử nghiệm.'), {status:422});
  }
  if (!plan.requiresPurge && request.mode !== 'empty') {
    throw Object.assign(new Error('Thông tin ca đã thay đổi; vui lòng kiểm tra lại.'), {status:409});
  }
}

export function shiftDeleteAuditRow(user, shift, request, counts) {
  return {
    id:uuid(), actorId:user.sub||null, actorName:user.fullName||user.username||'ADMIN',
    role:'ADMIN', branchId:shift.branchId||null, action:'SHIFT_DELETE',
    objectType:'shift', objectId:shift.id,
    detail:{shiftDate:shift.shiftDate,shiftType:shift.shiftType,deletedByAdmin:true,
      reason:request.reason,mode:request.mode,confirmedTestData:request.confirmTestData,
      deletedRecords:counts},
    occurredAt:new Date().toISOString()
  };
}

function requireShiftDeleteAdmin(user) {
  if (user?.role !== 'ADMIN') throw Object.assign(new Error('Chỉ quản trị viên được xóa ca.'), {status:403});
}

async function inspectShiftForDelete(db,id,lock=false) {
  // Lock the parent before inspecting children; its FK prevents a concurrent
  // insert from attaching new care records. All app writers share the DB
  // transaction advisory lock. Child locks also protect changes to deleted.
  const sr = await db.query(`SELECT id,shift_date,shift_type,status,branch_id,locked_at,locked_by FROM shifts WHERE id=$1${lock?' FOR UPDATE':''}`,[id]);
  if (!sr.rowCount) return {notFound:true};
  const shift = sr.rows[0];
  const changes = await db.query(`SELECT deleted FROM care_records WHERE shift_id=$1${lock?' FOR UPDATE':''}`,[id]);
  const toilets = await db.query(`SELECT deleted FROM toileting_logs WHERE shift_id=$1${lock?' FOR UPDATE':''}`,[id]);
  const handovers = await db.query('SELECT COUNT(*)::int AS count FROM handovers WHERE shift_id=$1',[id]);
  const images = await db.query('SELECT COUNT(*)::int AS count FROM care_record_images i JOIN care_records c ON c.id=i.care_record_id WHERE c.shift_id=$1',[id]);
  const counts = {
    changes:changes.rows.filter(x=>x.deleted!==true).length,
    toileting:toilets.rows.filter(x=>x.deleted!==true).length,
    deletedChanges:changes.rows.filter(x=>x.deleted===true).length,
    deletedToileting:toilets.rows.filter(x=>x.deleted===true).length,
    handovers:Number(handovers.rows[0].count),
    images:Number(images.rows[0].count)
  };
  return {...shiftDeletePlan(shift,counts),shift:{id,shiftDate:dateOnly(shift.shift_date),shiftType:shift.shift_type,branchId:shift.branch_id}};
}

export async function getShiftDeletePreviewFast(user,id) {
  requireShiftDeleteAdmin(user);
  if (!await ready()) return null;
  // Consistent with app mutations; no writes or permanent locks.
  return withTransaction(db=>inspectShiftForDelete(db,id));
}

export async function deleteShiftFast(user,id,body) {
  requireShiftDeleteAdmin(user);
  const request = validateShiftDeleteRequest(id,body);
  if (!await ready()) return null;
  invalidateStoreCache();
  const result = await withTransaction(async db=>{
    const plan = await inspectShiftForDelete(db,id,true);
    if (plan.notFound) return plan;
    assertShiftDeleteAllowed(plan,request);
    const counts = plan.counts;
    if (plan.requiresPurge) {
      // FK RESTRICT on shifts is intentionally kept. Only explicitly soft-deleted
      // child records of this exact shift can be removed; descendant FK rules
      // (vitals/categories/images etc.) are enforced by PostgreSQL.
      const changes = await db.query('DELETE FROM care_records WHERE shift_id=$1 AND deleted IS TRUE',[id]);
      const toilets = await db.query('DELETE FROM toileting_logs WHERE shift_id=$1 AND deleted IS TRUE',[id]);
      if (changes.rowCount!==counts.deletedChanges || toilets.rowCount!==counts.deletedToileting) {
        throw Object.assign(new Error('Dữ liệu ca vừa thay đổi; không thể xóa.'),{status:409});
      }
    }
    const removed = await db.query("DELETE FROM shifts WHERE id=$1 AND status='OPEN' AND locked_at IS NULL AND locked_by IS NULL",[id]);
    if (removed.rowCount!==1) throw Object.assign(new Error('Ca vừa thay đổi; không thể xóa.'),{status:409});
    // Audit and deletion commit together: a failed audit also rolls back deletion.
    const row = shiftDeleteAuditRow(user,plan.shift,request,counts);
    await db.query(`INSERT INTO audit_logs(id,actor_id,actor_name,role,branch_id,action,object_type,object_id,detail,occurred_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
      [row.id,row.actorId,row.actorName,row.role,row.branchId,row.action,row.objectType,row.objectId,JSON.stringify(row.detail),row.occurredAt]);
    return {deleted:true,counts,shift:plan.shift};
  });
  invalidateStoreCache();
  return result;
}

// History stays separate from new shift observations and is fetched 20 rows at a time.
export async function getResidentCareHistoryFast(user,shiftId,residentId,{offset,limit}) {
  if(!await ready())return null;
  const db=getPool();
  const sr=await db.query(`SELECT s.* FROM shifts s WHERE s.id=$1 AND EXISTS(
    SELECT 1 FROM shift_residents r WHERE r.shift_id=s.id AND r.bcare_resident_id=$2 AND r.branch_id=s.branch_id)`,[shiftId,residentId]);
  const shift=sr.rows[0]&&mapShiftRow(sr.rows[0]);
  if(!shift||!scopeShift(user,shift))return {notFound:true};
  const cr=await db.query(`SELECT c.*,s.shift_date::text AS source_date,s.shift_type AS source_type,
    (SELECT array_agg(category_code) FROM care_record_categories WHERE care_record_id=c.id) AS category_codes,
    v.pulse,v.temperature,v.bp_sys,v.bp_dia,v.spo2,v.respiratory_rate,v.concern,v.alert_level,v.alerts,v.urgent,v.blood_glucose,v.insulin_dose_units
    FROM care_records c JOIN shifts s ON s.id=c.shift_id LEFT JOIN care_record_vitals v ON v.care_record_id=c.id
    WHERE c.deleted=FALSE AND c.branch_id=$1 AND s.branch_id=$1 AND c.bcare_resident_id=$2 AND
      (s.id=$3 OR s.shift_date<$4::date OR (s.shift_date=$4::date AND
        CASE s.shift_type WHEN 'MORNING' THEN 0 WHEN 'AFTERNOON' THEN 1 WHEN 'NIGHT' THEN 2 ELSE 99 END <
        CASE $5::text WHEN 'MORNING' THEN 0 WHEN 'AFTERNOON' THEN 1 WHEN 'NIGHT' THEN 2 ELSE -1 END))
    ORDER BY c.occurred_at DESC,c.id COLLATE "C" ASC LIMIT $6 OFFSET $7`,
    [shift.branchId,residentId,shift.id,shift.shiftDate,shift.shiftType,limit+1,offset]);
  return {items:cr.rows.slice(0,limit).map(x=>({...mapCareRow(x),image:undefined,sourceShiftDate:x.source_date,sourceShiftType:x.source_type})),
    nextOffset:cr.rows.length>limit?offset+limit:null};
}
