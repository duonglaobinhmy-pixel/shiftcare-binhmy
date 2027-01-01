import { withAttentionProgress } from '../utils/attention-progress.js';
// JSON-mode implementation of the existing PostgreSQL report contracts.
// Calendar days use Vietnamese event dates; source shifts may start the night before.
const dateVN = value => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(date);
};
const level = row => row.vitals?.alertLevel === 'RED' || row.eventType === 'FALL' || row.categoryCodes?.includes('INCIDENT') || row.priority === 'HIGH'
  ? 'RED' : row.vitals?.alertLevel === 'YELLOW' || row.priority === 'MEDIUM' ? 'YELLOW' : null;
const blank = () => ({ shiftCount: 0, staffCount: 0, changeCount: 0, toiletingCount: 0, redCount: 0, yellowCount: 0, openCount: 0, handoverDone: 0, handoverPending: 0 });

// A resolution is a separate journal event, not a second original observation.
export function attachStaffResolutionEvents(shifts,records,sourceShifts=[]){
  const targetMap=new Map(shifts.map(s=>[String(s.id),s]));
  const sourceMap=new Map(sourceShifts.map(s=>[String(s.id),s]));
  const events=new Map(shifts.map(s=>[String(s.id),[]]));
  const seen=new Set();
  for(const r of records){
    if(r.deleted||!r.id||seen.has(String(r.id))||!r.resolvedInShiftId)continue;
    const target=targetMap.get(String(r.resolvedInShiftId));
    const at=r.resolvedAt||r.attentionResolvedAt;
    if(!target||String(target.branchId)!==String(r.branchId)||!at||!Number.isFinite(Date.parse(at))||
      (r.attentionStatus!=='RESOLVED'&&r.followUpStatus!=='RESOLVED'))continue;
    const source=sourceMap.get(String(r.shiftId));
    if(source&&String(source.branchId)!==String(target.branchId))continue;
    seen.add(String(r.id));
    events.get(String(target.id)).push({id:String(r.id),residentId:r.residentId,residentName:r.residentName||'NCT',
      branchId:r.branchId,branchName:r.branchName||target.branchName||'',sourceShiftId:r.shiftId,
      sourceShiftDate:source?.shiftDate||r.sourceShiftDate||'',sourceShiftType:source?.shiftType||r.sourceShiftType||'',
      sourceOccurredAt:r.occurredAt||r.createdAt||null,sourceContent:r.content||'',
      resolvedInShiftId:target.id,resolvedAt:at,resolvedByName:r.resolvedByName||'',resolutionNote:r.resolutionNote||'',
      resolutionUpdatedAt:r.resolutionUpdatedAt||null,resolutionUpdatedByName:r.resolutionUpdatedByName||''});
  }
  return shifts.map(s=>({...s,resolutionEvents:events.get(String(s.id)).sort((a,b)=>Date.parse(a.resolvedAt)-Date.parse(b.resolvedAt)||a.id.localeCompare(b.id))}));
}

export function staffDayReport(store, user, { date, branchId = '', staffId = '', basis = 'event' }) {
  const branch = user.role === 'ADMIN' ? String(branchId) : String(user.branchId || '');
  const scoped = row => (!branch || String(row.branchId) === branch) && (user.role === 'ADMIN' || String(row.branchId) === String(user.branchId || ''));
  const sourceShifts = (store.shifts || []).filter(s => !s.deleted && scoped(s) && (!staffId || (s.assignedStaff || []).some(p => String(p.id) === String(staffId))));
  const startIds = new Set(sourceShifts.filter(s => s.shiftDate === date).map(s => String(s.id)));
  const belongs = (row, eventDate) => basis === 'shift' ? startIds.has(String(row.shiftId)) : dateVN(eventDate) === date;
  const changes = (store.changeLogs || []).filter(row => !row.deleted && scoped(row) && belongs(row,row.occurredAt || row.createdAt)).map(row => withAttentionProgress({
    ...row, attentionLevel: level(row), attentionStatus: level(row) ? row.attentionStatus === 'RESOLVED' ? 'RESOLVED' : 'OPEN' : null,
    imageCount: (row.woundImages || []).length
  }));
  const toilets = (store.toiletingLogs || []).filter(row => !row.deleted && scoped(row) && belongs(row,row.createdAt));
  const activityIds = new Set([...changes, ...toilets].map(row => String(row.shiftId)));
  const shifts = sourceShifts.filter(shift => shift.shiftDate === date || (basis !== 'shift' && activityIds.has(String(shift.id)))).map(shift => {
    const sc = changes.filter(row => String(row.shiftId) === String(shift.id)).sort((a, b) => String(b.occurredAt || b.createdAt).localeCompare(String(a.occurredAt || a.createdAt)));
    const st = toilets.filter(row => String(row.shiftId) === String(shift.id)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return {
      ...shift, staff: shift.assignedStaff || [],
      handover: (store.handovers || []).find(row => String(row.shiftId) === String(shift.id)) || {},
      changes: sc, toilets: st, changeCount: sc.length, toiletingCount: st.length,
      redCount: sc.filter(row => row.attentionLevel === 'RED').length,
      yellowCount: sc.filter(row => row.attentionLevel === 'YELLOW').length,
      openCount: sc.filter(row => row.attentionLevel && row.attentionStatus === 'OPEN').length
    };
  }).sort((a, b) => String(a.shiftDate).localeCompare(String(b.shiftDate)) || String(a.shiftType).localeCompare(String(b.shiftType)));
  const summary = blank();
  summary.shiftCount = shifts.length;
  summary.staffCount = new Set(shifts.flatMap(shift => shift.staff.map(person => String(person.id)))).size;
  for (const shift of shifts) {
    for (const key of ['changeCount', 'toiletingCount', 'redCount', 'yellowCount', 'openCount']) summary[key] += shift[key];
    summary[shift.handover.confirmedAt ? 'handoverDone' : 'handoverPending']++;
  }
  const detailed=basis==='shift'?attachStaffResolutionEvents(shifts,(store.changeLogs||[]).filter(scoped),store.shifts||[]):shifts;
  if(basis==='shift')summary.resolutionCount=detailed.reduce((n,s)=>n+s.resolutionEvents.length,0);
  return { date, basis, branchId: branch, staffId: String(staffId), summary, shifts:detailed };
}

export function staffCalendarReport(store, user, { from, to, branchId = '', staffId = '' }) {
  const dates = new Set((store.shifts || []).map(shift => shift.shiftDate));
  for (const row of store.changeLogs || []) if (!row.deleted) dates.add(dateVN(row.occurredAt || row.createdAt));
  for (const row of store.toiletingLogs || []) if (!row.deleted) dates.add(dateVN(row.createdAt));
  const reports = [...dates].filter(date => date && date >= from && date <= to).sort().map(date => staffDayReport(store, user, { date, branchId, staffId }));
  const days = reports.filter(report => report.summary.shiftCount).map(report => ({ date: report.date, ...report.summary }));
  const summary = blank();
  for (const day of days) for (const key of Object.keys(summary)) if (key !== 'staffCount') summary[key] += day[key];
  summary.staffCount = new Set(reports.flatMap(report => report.shifts.flatMap(shift => shift.staff.map(person => String(person.id))))).size;
  const branch = user.role === 'ADMIN' ? String(branchId) : String(user.branchId || '');
  const staffDirectory = (store.staffMembers || []).filter(person => person.active !== false && !person.deleted && (!branch || String(person.branchId) === branch) && (user.role === 'ADMIN' || String(person.branchId) === String(user.branchId || ''))).map(person => ({ id: String(person.id), employeeCode: person.employeeCode || '', fullName: person.fullName || '', branchId: person.branchId || '', branchName: person.branchName || '' }));
  return { from, to, branchId: branch, staffId: String(staffId), summary, days, staffDirectory };
}

// Monthly roster: only shifts whose business start date belongs to the period.
// Care activity after midnight belongs in day-detail, never another roster shift.
export function staffRosterMonth(store,user,{from,to,branchId='',staffId=''}) {
  const branch=user.role==='ADMIN'?String(branchId):String(user.branchId||'');
  const scope=r=>user.role==='ADMIN'?(!branch||String(r.branchId)===branch):Boolean(branch)&&String(r.branchId)===branch;
  const directory=new Map(),byDay=new Map(),people=new Map(),seen=new Set();
  const handoverIds=new Set((store.handovers||[]).filter(h=>h.confirmedAt).map(h=>String(h.shiftId)));
  const personInfo=(p,s={})=>({id:String(p.id),employeeCode:p.employeeCode||'',fullName:p.fullName||'Nhân viên',branchId:s.branchId||p.branchId||'',branchName:s.branchName||p.branchName||''});
  for(const p of store.staffMembers||[])if(p.id&&scope(p)&&!p.deleted&&p.active!==false)directory.set(String(p.id),personInfo(p));
  const summary={shiftCount:0,staffCount:0,morning:0,night:0,other:0,handoverDone:0,handoverPending:0,unassigned:0};
  for(const s of store.shifts||[]){
    if(!s.id||seen.has(String(s.id))||s.deleted||!scope(s)||!/^\d{4}-\d{2}-\d{2}$/.test(s.shiftDate||'')||s.shiftDate<from||s.shiftDate>to)continue;
    seen.add(String(s.id));
    const all=[...new Map((s.assignedStaff||[]).filter(p=>p.id).map(p=>[String(p.id),personInfo(p,s)])).values()];
    for(const p of all){if(!directory.has(p.id))directory.set(p.id,p)}
    const staff=staffId?all.filter(p=>p.id===String(staffId)):all;
    if(staffId&&!staff.length)continue;
    const type=s.shiftType==='MORNING'?'morning':s.shiftType==='NIGHT'?'night':'other';
    const done=s.handover===true||handoverIds.has(String(s.id));
    if(!byDay.has(s.shiftDate))byDay.set(s.shiftDate,{date:s.shiftDate,shiftCount:0,morning:new Set(),night:new Set(),other:new Set(),handoverPending:0,unassigned:0});
    const day=byDay.get(s.shiftDate);
    day.shiftCount++;summary.shiftCount++;summary[done?'handoverDone':'handoverPending']++;
    if(!done)day.handoverPending++;
    if(!all.length){day.unassigned++;summary.unassigned++}
    for(const p of staff){
      day[type].add(p.id);summary[type]++;
      if(!people.has(p.id))people.set(p.id,{...p,shiftCount:0,morning:0,night:0,other:0});
      const row=people.get(p.id);row.shiftCount++;row[type]++;
    }
  }
  summary.staffCount=people.size;
  const sort=(a,b)=>a.fullName.localeCompare(b.fullName,'vi')||a.id.localeCompare(b.id);
  return {from,to,branchId:branch,staffId:String(staffId),summary,
    days:[...byDay.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(d=>({...d,morning:d.morning.size,night:d.night.size,other:d.other.size})),
    staffDirectory:[...directory.values()].sort(sort),staffDetails:[...people.values()].sort((a,b)=>b.shiftCount-a.shiftCount||sort(a,b))};
}
