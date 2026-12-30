import { attentionProgressLabel } from './attention-progress.js';
import { displayLabel } from './display-labels.js';

const ICONS = {
  FALL:'fall', PAIN:'health', MEAL:'food', RESPIRATORY:'lungs', SKIN:'bandage',
  BEHAVIOR:'heart', HOSPITAL:'hospital', FAMILY:'people', OBSERVATION:'note',
  HEALTH:'health', NUTRITION:'food', PSYCHOLOGY:'heart', INCIDENT:'incident',
  TOILETING:'drop', HYGIENE:'drop'
};
const ALERT_PRESENTATION={
  temperature:['Cảnh báo nhiệt độ','temperature'],pulse:['Cảnh báo mạch','trend'],bpSys:['Cảnh báo huyết áp','pressure'],bpDia:['Cảnh báo huyết áp','pressure'],
  spo2:['Cảnh báo SpO₂','oxygen'],respiratoryRate:['Cảnh báo nhịp thở','lungs'],bloodGlucose:['Cảnh báo đường huyết','drop']
};
const PRIORITIES = {HIGH:{label:'Ưu tiên cao',tone:'red'},MEDIUM:{label:'Ưu tiên trung bình',tone:'amber'},LOW:{label:'Ưu tiên thấp',tone:'blue'}};
export function recordPriority(row){return PRIORITIES[row.priority]||null;}
export function recordPortrait(row,roster=[]){
  return safeRecordImage(row.image)||safeRecordImage((row.residentId!=null?roster.find(r=>r.residentId!=null&&String(r.residentId)===String(row.residentId))?.image:''));
}
export const hasValue = value => value !== null && value !== undefined && value !== '';
export function recordTime(value) {
  return value && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}).format(new Date(value))
    : '—';
}
export function recordPresentation(row) {
  const categories = (row.categoryCodes?.length ? row.categoryCodes : [row.category]).filter(Boolean);
  const events = (row.eventCodes?.length ? row.eventCodes : [row.eventType]).filter(Boolean);
  const event = events.find(code => !['OBSERVATION','OTHER'].includes(code));
  // Only represent an alert already saved by the clinical workflow, not a new diagnosis.
  const savedAlerts=Array.isArray(row.vitals?.alerts)?row.vitals.alerts.filter(a=>a&&['RED','YELLOW'].includes(a.level)&&Object.hasOwn(ALERT_PRESENTATION,a.field)):[];
  const vitalAlert=ALERT_PRESENTATION[(savedAlerts.find(a=>a.level==='RED')||savedAlerts[0])?.field];
  const title = event ? displayLabel('event',event) : vitalAlert ? vitalAlert[0] : categories.length ? displayLabel('category',categories[0]) : displayLabel('event',events[0],'Ghi nhận chăm sóc');
  const alert = ['RED','YELLOW'].includes(row.attentionLevel) ? row.attentionLevel : null;
  const resolved = row.attentionStatus === 'RESOLVED';
  const tone = resolved ? 'done' : alert === 'RED' ? 'red' : alert === 'YELLOW' ? 'amber' : 'neutral';
  const status = resolved ? 'Đã xử lý cảnh báo' : alert ? attentionProgressLabel(row) : row.requiresHandover ? (row.followUpStatus==='RESOLVED'?'Đã xử lý bàn giao':'Cần bàn giao') : 'Đã ghi nhận';
  return {
    title, priority:recordPriority(row), icon: ICONS[event] || vitalAlert?.[1] || ICONS[categories[0]] || 'note', tone, status,
    alertLabel: alert ? displayLabel('alert',alert) : null,
    categories: categories.map(code=>displayLabel('category',code)).join(' · '),
    events: events.map(code=>displayLabel('event',code)).join(' · '),
    location: [row.areaName,row.roomName,row.bedName].filter(Boolean).join(' · '),
  };
}

const VITAL_FIELDS = [
  ['pulse','Mạch','lần/phút'], ['temperature','Nhiệt độ','°C'],
  ['bpSys','Huyết áp tâm thu','mmHg'], ['bpDia','Huyết áp tâm trương','mmHg'],
  ['spo2','SpO₂','%'], ['respiratoryRate','Nhịp thở','lần/phút'],
  ['bloodGlucose','Đường huyết','mg/dL']
];
export function recordedVitals(row) {
  const vitals=row.vitals||{};
  return VITAL_FIELDS.filter(([key])=>hasValue(vitals[key])).map(([key,label,unit])=>({key,label,value:vitals[key],unit}));
}

export function safeRecordImage(value) {
  if(typeof value!=='string')return '';
  return /^(https?:\/\/|\/(?!\/)|data:image\/(?:jpeg|png|webp);base64,)/i.test(value) ? value : '';
}
