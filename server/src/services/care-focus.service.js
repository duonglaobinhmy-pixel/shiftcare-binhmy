// Read-only projections shared by dashboard and CSKH. Never infer a care
// outcome from a note, an empty vital measurement, or a signed handover.
import {deriveAttentionLevel,withAttentionProgress} from '../utils/attention-progress.js';
export const CARE_GROUPS=['HEALTH','NUTRITION','INCIDENT','PSYCHOLOGY','SKIN','OTHER','ROUTINE','OBSERVATION','HYGIENE','TOILETING'];
export const residentKey=r=>JSON.stringify([String(r.branchId||''),String(r.residentId||'')]);
const timeOf=r=>r.occurredAt||r.createdAt||'';
const timeMs=r=>Date.parse(timeOf(r))||0;
const vnDateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'});
export const vnDay=value=>{
  const d=new Date(value);return value&&!Number.isNaN(d.getTime())?vnDateFormatter.format(d):'';
};
export function normalizeCare(row){
  const level=deriveAttentionLevel(row)||(['RED','YELLOW'].includes(row.attentionLevel)?row.attentionLevel:null);
  return withAttentionProgress({...row,attentionLevel:level,attentionStatus:level?(row.attentionStatus==='RESOLVED'?'RESOLVED':'OPEN'):null});
}
export function groupCodes(row){
  return [...new Set((row.categoryCodes?.length?row.categoryCodes:[row.category]).map(c=>CARE_GROUPS.includes(c)?c:'OTHER'))];
}
export function compareCare(a,b){
  const rank=r=>r.attentionLevel==='RED'?0:r.attentionLevel==='YELLOW'&&r.attentionProgress==='PENDING'?1:r.attentionLevel==='YELLOW'?2:3;
  return rank(a)-rank(b)||timeMs(b)-timeMs(a)||String(a.id).localeCompare(String(b.id));
}
function openRows(rows){return rows.filter(r=>!r.deleted&&r.residentId).map(normalizeCare).filter(r=>r.attentionStatus==='OPEN')}
export function uniqueAlerts(rows){
  const map=new Map();
  for(const row of rows){const k=residentKey(row),old=map.get(k);if(!old||compareCare(row,old)<0)map.set(k,row)}
  return [...map.values()].sort(compareCare);
}
function counts(rows){
  return {total:rows.length,red:rows.filter(r=>r.attentionLevel==='RED').length,
    yellowPending:rows.filter(r=>r.attentionLevel==='YELLOW'&&r.attentionProgress==='PENDING').length,
    monitoring:rows.filter(r=>r.attentionLevel==='YELLOW'&&r.attentionProgress==='MONITORING').length};
}
export function buildCareFocus({date,dayRows=[],openRecords=[],resolvedRecords=[]}){
  const day=dayRows.filter(r=>!r.deleted).map(normalizeCare);
  const open=openRows(openRecords),unique=uniqueAlerts(open);
  const byCategory=new Map(CARE_GROUPS.slice(0,6).map(code=>[code,{code,events:0,open:[]}]));
  const get=code=>{if(!byCategory.has(code))byCategory.set(code,{code,events:0,open:[]});return byCategory.get(code)};
  for(const r of day)for(const code of groupCodes(r))get(code).events++;
  for(const r of open)for(const code of groupCodes(r))get(code).open.push(r);
  const resolved=new Map();
  for(const r of resolvedRecords)if(!r.deleted&&(r.attentionStatus==='RESOLVED'||r.followUpStatus==='RESOLVED')&&vnDay(r.attentionResolvedAt||r.resolvedAt)===date)resolved.set(r.id,r);
  const summary=counts(unique);
  return {summary:{...summary,openRecords:open.length,fromPrior:unique.filter(r=>vnDay(timeOf(r))<date).length,
      fromSelectedDay:unique.filter(r=>vnDay(timeOf(r))===date).length,
      fromLater:unique.filter(r=>vnDay(timeOf(r))>date).length,
      resolvedInDay:resolved.size,dayChanges:day.length},
    categories:[...byCategory.values()].map(({code,events,open})=>({code,events,...counts(uniqueAlerts(open))})),alerts:unique};
}
export const areaKey=r=>JSON.stringify([String(r.branchId||''),String(r.areaId||r.zoneId||r.areaName||r.zoneName||'')]);
const safeArea=r=>r.areaName||r.zoneName||'Chưa xác định khu/tầng';
const normalizeSearch=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').toLowerCase().trim();
export function buildCustomerFocus({date,dayRows=[],openRecords=[],resolvedRecords=[],roster=[],branches=[],query={}}){
  const selectedBranch=String(query.branchId||''),selectedArea=String(query.area||''),priority=String(query.priority||'ALL'),text=normalizeSearch(String(query.q||'').slice(0,200));
  const branchMatch=r=>!selectedBranch||String(r.branchId)===selectedBranch;
  const areaMatch=r=>!selectedArea||areaKey(r)===selectedArea;
  const branchOpen=openRows(openRecords.filter(branchMatch));
  const sourceRows=[...roster,...dayRows,...branchOpen].filter(r=>!r.deleted&&branchMatch(r));
  const areaOptions=[...new Map(sourceRows.map(r=>[areaKey(r),{id:areaKey(r),name:safeArea(r),branchId:r.branchId,branchName:r.branchName||branches.find(b=>b.id===r.branchId)?.name||''}])).values()].sort((a,b)=>a.name.localeCompare(b.name,'vi'));
  const current=buildCareFocus({date,dayRows:dayRows.filter(branchMatch),openRecords:branchOpen,resolvedRecords:resolvedRecords.filter(branchMatch)});
  const scopedDay=dayRows.filter(r=>!r.deleted&&branchMatch(r)&&areaMatch(r));
  // Each resident has a current priority (all open alerts), or a most recent
  // actual observation on the selected day. A mere roster row is not an event.
  const sourceDay=dayRows.filter(r=>!r.deleted&&r.residentId&&branchMatch(r)).map(normalizeCare).sort((a,b)=>timeMs(b)-timeMs(a));
  const rows=new Map();
  const dayCounts=new Map();for(const row of sourceDay)dayCounts.set(residentKey(row),(dayCounts.get(residentKey(row))||0)+1);
  const openCounts=new Map();for(const r of branchOpen)openCounts.set(residentKey(r),(openCounts.get(residentKey(r))||0)+1);
  for(const row of current.alerts)rows.set(residentKey(row),{...row,currentOpen:true});
  for(const row of sourceDay)if(!rows.has(residentKey(row)))rows.set(residentKey(row),{...row,currentOpen:false});
  const priorityOf=r=>r.currentOpen?(r.attentionLevel==='RED'?'RED':r.attentionProgress==='PENDING'?'YELLOW_PENDING':'MONITORING'):'DAY_ONLY';
  const all=[...rows.values()].map(r=>({key:residentKey(r),id:r.id,shiftId:r.shiftId,residentId:r.residentId,residentName:r.residentName||'NCT',branchId:r.branchId,branchName:r.branchName||branches.find(b=>b.id===r.branchId)?.name||'',areaId:areaKey(r),areaName:safeArea(r),roomName:r.roomName||'',bedName:r.bedName||'',image:r.image||'',createdByName:r.createdByName||'',createdAt:r.createdAt||'',eventType:r.eventType||'',residentStatus:r.residentStatus||'',categoryCodes:groupCodes(r),priority:priorityOf(r),attentionStatus:r.attentionStatus,attentionLevel:r.attentionLevel,attentionProgress:r.attentionProgress,currentOpen:r.currentOpen,occurredAt:timeOf(r),content:r.content||'',intervention:r.intervention||'',resolutionNote:r.resolutionNote||'',followUp:r.followUp||'',requiresHandover:!!r.requiresHandover,dayCount:dayCounts.get(residentKey(r))||0,openCount:openCounts.get(residentKey(r))||0}))
    .sort((a,b)=>(['RED','YELLOW_PENDING','MONITORING','DAY_ONLY'].indexOf(a.priority)-['RED','YELLOW_PENDING','MONITORING','DAY_ONLY'].indexOf(b.priority))||timeMs(b)-timeMs(a)||a.key.localeCompare(b.key));
  const areas=new Map();for(const row of all){const k=row.areaId;let a=areas.get(k);if(!a){a={id:k,name:row.areaName,branchName:row.branchName,total:0,red:0,yellowPending:0,monitoring:0,dayOnly:0};areas.set(k,a)}a.total++;a[{RED:'red',YELLOW_PENDING:'yellowPending',MONITORING:'monitoring',DAY_ONLY:'dayOnly'}[row.priority]]++}
  const scoped=all.filter(r=>!selectedArea||r.areaId===selectedArea);
  const scopedOpen=scoped.filter(r=>r.currentOpen);
  const scopedSummary=counts(scopedOpen);
  const daySummary=buildCareFocus({date,dayRows:scopedDay,resolvedRecords:resolvedRecords.filter(r=>branchMatch(r)&&areaMatch(r))}).summary;
  const filtered=scoped.filter(r=>(priority==='ALL'||priority===r.priority)&&(!text||normalizeSearch([r.residentName,r.residentId,r.areaName,r.roomName,r.bedName].join(' ')).includes(text)));
  const pagination=pageItems(filtered,query.page,10);
  const pageKeys=new Set(pagination.items.map(r=>r.key)), recordsByKey=new Map();
  for(const r of [...branchOpen,...sourceDay]){
    const key=residentKey(r);if(!pageKeys.has(key)||!areaMatch(r))continue;
    if(!recordsByKey.has(key))recordsByKey.set(key,new Map());
    recordsByKey.get(key).set(r.id,r);
  }
  for(const row of pagination.items){
    row.records=[...(recordsByKey.get(row.key)?.values()||[])].sort(compareCare).map(r=>({
      id:r.id,occurredAt:timeOf(r),createdAt:r.createdAt||'',createdByName:r.createdByName||'',categoryCodes:groupCodes(r),eventType:r.eventType||'',residentStatus:r.residentStatus||'',attentionLevel:r.attentionLevel,attentionProgress:r.attentionProgress,currentOpen:r.attentionStatus==='OPEN',content:r.content||'',intervention:r.intervention||'',resolutionNote:r.resolutionNote||'',followUp:r.followUp||'',requiresHandover:!!r.requiresHandover
    }));
  }
  return {date,branches,areaOptions,areas:[...areas.values()].sort((a,b)=>b.red-a.red||b.yellowPending-a.yellowPending||b.monitoring-a.monitoring||a.name.localeCompare(b.name,'vi')),summary:{...daySummary,...scopedSummary,openRecords:scopedOpen.reduce((n,r)=>n+r.openCount,0),fromPrior:scopedOpen.filter(r=>vnDay(r.occurredAt)<date).length,fromSelectedDay:scopedOpen.filter(r=>vnDay(r.occurredAt)===date).length,fromLater:scopedOpen.filter(r=>vnDay(r.occurredAt)>date).length,dayResidents:new Set(scopedDay.filter(r=>r.residentId).map(residentKey)).size,dayOnly:scoped.filter(r=>r.priority==='DAY_ONLY').length,totalResidents:scoped.length,rosterResidents:new Set(roster.filter(r=>branchMatch(r)&&areaMatch(r)&&r.residentId).map(residentKey)).size},rows:pagination.items,pagination:{page:pagination.page,pages:pagination.pages,total:pagination.total,limit:pagination.limit}};
}
export function pageItems(items,input,limit=5){
  const pages=Math.max(1,Math.ceil(items.length/limit)),requested=Number(input);
  const page=Math.min(pages,Number.isSafeInteger(requested)&&requested>0?requested:1);
  return {items:items.slice((page-1)*limit,page*limit),page,pages,total:items.length,limit};
}
