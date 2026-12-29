import { displayLabel } from './display-labels.js';

const ICONS = {
  FALL:'⚠️', PAIN:'🩺', MEAL:'🍲', RESPIRATORY:'🫁', SKIN:'🩹',
  BEHAVIOR:'💚', HOSPITAL:'🏥', FAMILY:'👨‍👩‍👧', OBSERVATION:'📝',
  HEALTH:'🩺', NUTRITION:'🍲', PSYCHOLOGY:'💚', INCIDENT:'⚠️',
  TOILETING:'🚻', HYGIENE:'🧼'
};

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
  const title = event ? displayLabel('event',event) : categories.length ? displayLabel('category',categories[0]) : displayLabel('event',events[0],'Ghi nhận chăm sóc');
  const alert = ['RED','YELLOW'].includes(row.attentionLevel) ? row.attentionLevel : null;
  const resolved = row.attentionStatus === 'RESOLVED';
  const tone = resolved ? 'done' : alert === 'RED' ? 'red' : alert === 'YELLOW' ? 'amber' : 'neutral';
  const status = resolved ? 'Đã xử lý cảnh báo' : alert ? (row.attentionStatus === 'OPEN' ? 'Cần xử lý' : 'Có cảnh báo') : row.requiresHandover ? (row.followUpStatus==='RESOLVED'?'Đã xử lý bàn giao':'Cần bàn giao') : 'Đã ghi nhận';
  return {
    title, icon: ICONS[event] || ICONS[categories[0]] || '📝', tone, status,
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
