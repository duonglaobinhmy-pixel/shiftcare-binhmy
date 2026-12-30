// Alert lifecycle stays OPEN/RESOLVED. Progress is a projection of saved data.
// Keep this pure module identical in client and server (parity test).
const invisible=/[\p{Cf}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu;
export function normalizeCareText(value){
  return typeof value==='string'?value.replace(invisible,'').replace(/\r\n?/g,'\n').trim():'';
}
const placeholders=new Set(['na','n a','none','null','chua','chua co','chua xu ly','chua thuc hien','khong','khong co','khong ap dung','cho xu ly','dang cho xu ly']);
export function hasInitialAction(value){
  const text=normalizeCareText(value);
  const key=text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  return text.length<=2000&&/\p{L}/u.test(text)&&!placeholders.has(key);
}
// Use validated event categories and server-normalized vitals on writes.
export function deriveAttentionLevel(row={}){
  if(row.vitals?.alertLevel==='RED'||row.eventType==='FALL'||row.categoryCodes?.includes('INCIDENT')||row.priority==='HIGH')return 'RED';
  if(row.vitals?.alertLevel==='YELLOW'||row.priority==='MEDIUM')return 'YELLOW';
  return null;
}
export function attentionProgress(row={}){
  const level=row.attentionLevel??row.level;
  if(!['RED','YELLOW'].includes(level))return null;
  if(row.attentionStatus==='RESOLVED')return 'RESOLVED';
  return level==='YELLOW'&&hasInitialAction(row.intervention)?'MONITORING':'PENDING';
}
export function withAttentionProgress(row){return {...row,attentionProgress:attentionProgress(row)};}
export function attentionProgressLabel(row,fallback='—'){
  return {PENDING:'Cần xử lý',MONITORING:'Đang theo dõi',RESOLVED:'Đã xử lý'}[attentionProgress(row)]||fallback;
}
