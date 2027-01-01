import { alertSnapshot, isAlertMutation } from '../utils/alert-snapshot';
import { createReadDeadline, singleFlight } from '../utils/read-deadline';
import { addOutbox } from '../utils/outbox';
import { requireCareText } from '../utils/care-text-validation';
const API='/api';
export function getToken(){return localStorage.getItem('shiftcare_token')||''}
export function setToken(v){if(getToken()!==(v||''))alertSnapshot.reset();if(v)localStorage.setItem('shiftcare_token',v);else localStorage.removeItem('shiftcare_token')}
const activeReads=new Map();
export function request(path,options={}){
  const method=String(options.method||'GET').toUpperCase();
  // Only share ordinary reads, never writes or caller-owned abort signals.
  if(method!=='GET'||options.signal||options.body||options.headers)return executeRequest(path,options);
  const key=JSON.stringify([getToken(),path,options]);
  if(activeReads.has(key))return activeReads.get(key);
  const pending=executeRequest(path,options).finally(()=>{if(activeReads.get(key)===pending)activeReads.delete(key)});
  activeReads.set(key,pending);
  return pending;
}
async function executeRequest(path,options={}){
  const {readTimeoutMs=30000,...fetchOptions}=options;
  const headers={...(fetchOptions.headers||{})};
  if(!(fetchOptions.body instanceof FormData))headers['Content-Type']='application/json';
  const token=getToken();
  if(token)headers.Authorization=`Bearer ${token}`;
  const method=String(fetchOptions.method||'GET').toUpperCase();
  const alertRead=method==='GET'&&/^\/dashboard(?:\?|$|\/alert-counts$)/.test(path);
  const alertVersion=alertRead?alertSnapshot.begin(token):null;
  const deadline=['GET','HEAD'].includes(method)?createReadDeadline(fetchOptions.signal,readTimeoutMs):null;
  try{
    const res=await fetch(`${API}${path}`,{
      ...fetchOptions,
      ...(deadline?{signal:deadline.signal}:{}),
      headers,
      body:fetchOptions.body&&!(fetchOptions.body instanceof FormData)&&typeof fetchOptions.body!=='string'
        ?JSON.stringify(fetchOptions.body):fetchOptions.body
    });
    const data=await res.json().catch(error=>{
      if(deadline?.signal.aborted||fetchOptions.signal?.aborted)throw error;
      return {message:`HTTP ${res.status}`};
    });
    if(!res.ok){
      const detail=typeof data?.error==='string'?data.error:data?.error?.message;
      const error=new Error(data?.message||detail||`HTTP ${res.status}`);
      error.status=res.status;
      error.payload=data;
      throw error;
    }
    if(token&&getToken()===token&&data?.success!==false){
      if(alertRead)alertSnapshot.publish(token,alertVersion,data?.data);
      else if(isAlertMutation(path,method)){activeReads.clear();alertSnapshot.invalidate(token);}
    }
    return data;
  }catch(error){
    if(deadline?.expired){
      const timeout=new Error('Mất quá nhiều thời gian tải dữ liệu. Kiểm tra kết nối mạng rồi thử tải lại.');
      timeout.code='READ_TIMEOUT';timeout.status=408;throw timeout;
    }
    throw error;
  }finally{deadline?.dispose()}
}
const readMe=singleFlight(()=>request('/auth/me'));
const readAIStatus=singleFlight(()=>request('/ai/status'));
const readAlerts=singleFlight(()=>request('/dashboard/alert-counts',{cache:'no-store'}));
async function writeWithQueue(kind,path,body,opts={}){try{return await request(path,{method:'POST',body})}catch(e){if(!opts.skipQueue&&!navigator.onLine){addOutbox({kind,payload:body});return{success:true,queued:true,data:{offline:true}}}throw e}}
const rangeQs=(from='',to='',extra={})=>{const q=new URLSearchParams();if(from)q.set('from',from);if(to)q.set('to',to);Object.entries(extra||{}).forEach(([k,v])=>{if(v)q.set(k,v)});return q.toString()?`?${q}`:''};
export const api={
 settings:()=>request('/settings'),saveAssistantAvatar:image=>request('/settings/assistant-avatar',{method:'PUT',body:{image}}),removeAssistantAvatar:()=>request('/settings/assistant-avatar',{method:'DELETE'}),saveSettings:values=>request('/settings',{method:'PUT',body:{values}}),testSettings:type=>request('/settings/test/'+type,{method:'POST',body:{}}),technicalReport:()=>request('/settings/report'),
 login:(body)=>request('/auth/login',{method:'POST',body}),me:()=>readMe(getToken()),
 repairUnconfirmedShift:(id)=>request(`/shifts/${encodeURIComponent(id)}/repair-unconfirmed`,{method:'POST',body:{}}),
 shiftHistory:(filters={})=>request(`/shift-history?${new URLSearchParams(filters)}`),shiftHistoryDetail:(id)=>request(`/shift-history/${encodeURIComponent(id)}`),residentShiftHistory:(shiftId,residentId)=>request(`/shift-history/${encodeURIComponent(shiftId)}/resident/${encodeURIComponent(residentId)}`),
 dashboard:(date='',options={},filters={})=>request(`/dashboard?${new URLSearchParams({date,...filters})}`,options),
 alertCounts:()=>readAlerts(getToken()),
 careProfile:(id,branchId,days=30)=>request(`/care-profile/${encodeURIComponent(id)}?${new URLSearchParams({branchId,days})}`),
 residents:(body)=>request('/bcare/residents',{method:'POST',body}),diagnostics:()=>request('/bcare/diagnostics'),branches:()=>request('/bcare/branches'),locations:(branchId)=>request(`/bcare/locations?branchId=${encodeURIComponent(branchId||'')}`),
 activeShiftForResident:(residentId)=>request(`/residents/${residentId}/open-shift`),ensureShiftForResident:(resident)=>request(`/residents/${resident.id}/ensure-open-shift`,{method:'POST',body:{resident}}),
 glucoseSchedule:(id)=>request(`/shifts/${id}/glucose-schedule`),setGlucoseSchedule:(id,residentId,enabled,intervalDays=7)=>request(`/shifts/${id}/glucose-schedule/${encodeURIComponent(residentId)}`,{method:'PUT',body:{enabled,intervalDays}}),shifts:(query={})=>request(`/shifts${Object.keys(query).length?`?${new URLSearchParams(query)}`:''}`),shiftStaffOptions:(branchId='')=>request(`/shifts/staff-options${branchId?`?branchId=${encodeURIComponent(branchId)}`:''}`),shift:(id)=>request(`/shifts/${id}`),createShift:(body)=>request('/shifts',{method:'POST',body}),rosterSyncOptions:()=>request('/shifts/roster-sync-options'),rosterSyncStatus:()=>request('/shifts/roster-sync-status',{cache:'no-store'}),syncAllRosters:()=>request('/shifts/roster-sync-all',{method:'POST',body:{}}),refreshShiftRoster:(id)=>request(`/shifts/${encodeURIComponent(id)}/refresh-roster`,{method:'POST',body:{}}),updateShiftStaff:(id,assignedStaffIds,primaryRecorderId)=>request(`/shifts/${id}/staff`,{method:'PATCH',body:{assignedStaffIds,primaryRecorderId}}),shiftDeletePreview:(id)=>request(`/shifts/${encodeURIComponent(id)}/delete-preview`),deleteShift:(id,body)=>request(`/shifts/${encodeURIComponent(id)}`,{method:'DELETE',body}),
 change:async(body,opts)=>writeWithQueue('change','/change-logs',requireCareText(body,{allowPending:true}),opts),updateChange:async(id,body)=>request(`/change-logs/${id}`,{method:'PATCH',body:requireCareText(body,{partial:true,allowPending:true})}),updateResolution:(id,note,reason,expectedNote)=>request(`/change-logs/${id}/resolution`,{method:'PATCH',body:{note,reason,expectedNote}}),resolveChanges:(ids,note,targetShiftId)=>request('/change-logs/resolve-batch',{method:'POST',body:{ids,note,targetShiftId,confirm:true}}),resolveChange:(id,note,targetShiftId)=>request(`/change-logs/${id}/resolve`,{method:'POST',body:{note,...(targetShiftId?{targetShiftId}:{})}}),deleteChange:(id,reason)=>request(`/change-logs/${id}`,{method:'DELETE',body:{reason}}),restoreChange:(id)=>request(`/change-logs/${id}/restore`,{method:'POST',body:{}}),
 toileting:(body,opts)=>writeWithQueue('toileting','/toileting-logs',body,opts),updateToileting:(id,body)=>request(`/toileting-logs/${id}`,{method:'PATCH',body}),deleteToileting:(id,reason)=>request(`/toileting-logs/${id}`,{method:'DELETE',body:{reason}}),handoverPreview:(id)=>request(`/shifts/${id}/handover-preview`),handoverConfirm:(id,body)=>request(`/shifts/${id}/handover/confirm`,{method:'POST',body}),handoverReceive:(id,body)=>request(`/shifts/${id}/handover/receive`,{method:'POST',body}),closeShift:(id)=>request(`/shifts/${id}/close`,{method:'POST',body:{}}),
 reports:(from='',to='',branchId='',filters={})=>request(`/reports${rangeQs(from,to,{branchId,...filters})}`),staffReports:(from='',to='',branchId='')=>request(`/reports/staff${rangeQs(from,to,{branchId})}`),staffCalendar:(from='',to='',branchId='',staffId='',includeStaff=false)=>request(`/reports/staff/calendar${rangeQs(from,to,{branchId,staffId,...(includeStaff?{includeStaff:'1'}:{})})}`),staffReportDay:(date='',branchId='',staffId='')=>request(`/reports/staff/day${rangeQs(date,date,{branchId,staffId,date})}`),residentCareHistory:(shiftId,residentId,offset=0)=>request(`/shifts/${encodeURIComponent(shiftId)}/residents/${encodeURIComponent(residentId)}/history?offset=${offset}`),residentMedicalReport:(residentId,from='',to='',branchId='',allHistory=false)=>request(`/reports/resident/${encodeURIComponent(residentId)}${rangeQs(from,to,{branchId,...(allHistory?{allHistory:'1'}:{})})}`),
 audit:()=>request('/audit-logs'),users:()=>request('/users'),staff:(branchId='')=>request(`/users/staff${branchId?`?branchId=${encodeURIComponent(branchId)}`:''}`),createStaff:(body)=>request('/users/staff',{method:'POST',body}),importStaff:(body)=>request('/users/staff/import',{method:'POST',body}),updateStaff:(id,body)=>request(`/users/staff/${id}`,{method:'PATCH',body}),deleteStaff:(id,reason)=>request(`/users/staff/${id}`,{method:'DELETE',body:{reason}}),createUser:(body)=>request('/users',{method:'POST',body}),updateUser:(id,body)=>request(`/users/${id}`,{method:'PATCH',body}),deactivateUser:(id)=>request(`/users/${id}`,{method:'DELETE'}),activateUser:(id)=>request(`/users/${id}/activate`,{method:'POST',body:{}}),deleteUserPermanent:(id,confirmUsername)=>request(`/users/${id}/permanent`,{method:'DELETE',body:{confirmUsername}}),
 medicationOrders:()=>request('/medication/orders'),createMedicationOrder:(body)=>request('/medication/orders',{method:'POST',body}),updateMedicationOrder:(id,body)=>request(`/medication/orders/${id}`,{method:'PATCH',body}),deleteMedicationOrder:(id,reason)=>request(`/medication/orders/${id}`,{method:'DELETE',body:{reason}}),stopMedicationOrder:(id,reason)=>request(`/medication/orders/${id}/stop`,{method:'POST',body:{reason}}),administerMedication:(id,body)=>request(`/medication/orders/${id}/administer`,{method:'POST',body}),medicationReport:(from='',to='')=>request(`/medication/report${rangeQs(from,to)}`),
 aiStatus:()=>readAIStatus(getToken()),aiAvatar:()=>request('/ai/avatar'),aiReport:(scope={},interactionCount=1)=>request(`/ai/report${rangeQs(scope.from||'',scope.to||'',{branchId:scope.branchId||'',page:scope.page||'',residentId:scope.residentId||'',interactionCount})}`,{readTimeoutMs:90000}),aiChat:(input,scope={},interactionCount=1,signal)=>{const message=typeof input==='string'?input:String(input?.message||'');return request('/ai/chat',{method:'POST',body:{message,scope,interactionCount},signal})},cleanTranscript:(text)=>request('/ai/clean-transcript',{method:'POST',body:{text}}),transcribeChatAudio:(audioBase64,mimeType,signal)=>request('/ai/chat/transcribe-audio',{method:'POST',body:{audioBase64,mimeType},signal}),transcribeAudio:(audioBase64,mimeType,signal)=>request('/ai/transcribe-audio',{method:'POST',body:{audioBase64,mimeType},signal})
};
