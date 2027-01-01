import '../config/env.js';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {validateAssistantAvatar} from '../utils/assistant-avatar.js';
import {effectivePersonality,personalityOptions,personalityIds,personalityLevels,personalityAudiences} from '../utils/ai-personality.js';

const path = process.env.SHIFTCARE_SETTINGS_FILE || fileURLToPath(new URL('../../.shiftcare-settings.json', import.meta.url));
const defaults = { BCARE_BASE_URL:'https://bcare.duonglaobinhmy.com', GEMINI_MODEL:'gemini-2.5-flash', AI_DISPLAY_NAME:'Trợ lý ShiftCare', AI_AVATAR:'🤖', AI_GREETING:'Xin chào! Tôi hỗ trợ tổng hợp chăm sóc theo phạm vi được cấp quyền.', AI_ENABLED:'true', AI_CLEAN_ENABLED:'true', AI_FAMILY_REWRITE_ENABLED:'false', AI_FAMILY_GUIDANCE:'Xưng hô kính trọng, ngắn gọn, dễ hiểu; dùng “cụ” và “gia đình”; không dùng từ chuyên môn khó hiểu nếu có thể diễn đạt đúng nghĩa.', AI_FAMILY_EXAMPLE:'', AI_TEMPERATURE:'0.1', AI_MAX_TOKENS:'900', AI_PERSONALITY:'polite', AI_PERSONALITY_INTENSITY:'2', AI_PERSONALITY_AUDIENCE:'admin', BCARE_DAILY_SYNC_ENABLED:'true', VOICE_ENABLED:'true', AI_VOICE_INPUT_ENABLED:'true', AI_TTS_ENABLED:'true', AI_TTS_AUTO_ENABLED:'false', AI_TTS_RATE:'0.95', AI_TTS_PITCH:'1', VOICE_STT_MODE:'browser', STT_MODEL:'whisper-1', TELEGRAM_ALERTS_ENABLED:'true' };
const secretFields = new Set(['BCARE_PASSWORD','GEMINI_API_KEY','STT_API_KEY','TELEGRAM_BOT_TOKEN']);
const fields = new Set([...Object.keys(defaults),'BCARE_USERNAME','BCARE_PASSWORD','GEMINI_API_KEY','STT_API_URL','STT_API_KEY','TELEGRAM_BOT_TOKEN','TELEGRAM_ALERT_CHAT_ID']);
const allowedStt = new Set(['https://api.openai.com/v1/audio/transcriptions',process.env.STT_API_URL].filter(Boolean));
const baseEnv = Object.fromEntries([...fields].map(k=>[k,process.env[k]]));
let saved = {};
let loadError = false;
let avatarState = null;
const avatarMeta=()=>avatarState?.meta||{configured:false,bytes:0,revision:''};
function encryptionKey(){
  const secret=process.env.SETTINGS_ENCRYPTION_KEY || process.env.JWT_SECRET || '';
  if(secret.length<32)throw new Error('Cần SETTINGS_ENCRYPTION_KEY hoặc JWT_SECRET tối thiểu 32 ký tự.');
  return createHash('sha256').update('shiftcare-settings-v1\0'+secret).digest();
}
function encrypt(value){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv);
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  return {version:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:encrypted.toString('base64')};
}
function decrypt(doc){
  if(doc.version!==1)throw new Error('Phiên bản Settings không hỗ trợ.');
  const cipher=createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(doc.iv,'base64'));
  cipher.setAuthTag(Buffer.from(doc.tag,'base64'));
  return JSON.parse(Buffer.concat([cipher.update(Buffer.from(doc.data,'base64')),cipher.final()]).toString('utf8'));
}
function apply(){
  for(const k of fields){
    const v=saved[k]??baseEnv[k]??defaults[k];
    if(v===undefined)delete process.env[k];else process.env[k]=v;
  }
}
export function loadSettings(){
  loadError=false;
  try{saved=decrypt(JSON.parse(readFileSync(path,'utf8')))}catch(e){saved={};if(e.code!=='ENOENT'){loadError=true;console.error('[SETTINGS] Encrypted settings unavailable; using server environment. Writes blocked.')}}
  avatarState=null;
  if(saved.assistantAvatar){try{avatarState=validateAssistantAvatar(saved.assistantAvatar)}catch{console.warn('[SETTINGS] Invalid saved assistant avatar; using default.')}}
  apply();
}
export function settingsView(){
  const values={};
  for(const k of fields)values[k]=secretFields.has(k)?{configured:!!process.env[k]}:String(process.env[k]??'');
  const keyAvailable=(process.env.SETTINGS_ENCRYPTION_KEY||process.env.JWT_SECRET||'').length>=32;
  return {values,personalityOptions:personalityOptions(),assistantAvatar:avatarMeta(),writable:!loadError&&keyAvailable,source:'BCARE_LEGACY',direction:'READ_ONLY',newIntegrationEnabled:false,allowedStt:[...allowedStt],warning:loadError?'Không đọc được Settings đã mã hóa; đang dùng cấu hình môi trường. Liên hệ quản trị kỹ thuật.':!keyAvailable?'Thiếu khóa mã hóa Settings hợp lệ trên máy chủ. Chưa thể lưu.':''};
}
export function updateSettings(input){
  if(loadError)throw new Error('Không thể lưu: cần khôi phục khóa mã hóa hoặc file Settings.');
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Dữ liệu cấu hình không hợp lệ.');
  const changes={};
  for(const [k,v] of Object.entries(input||{})){
    if(!fields.has(k)||k==='BCARE_BASE_URL'||typeof v!=='string')throw new Error('Trường cấu hình không hỗ trợ.');
    if(secretFields.has(k)&&!v.trim())continue;
    const value=v.trim();
    if(value.length>1000)throw new Error('Cấu hình quá dài.');
    if(k.endsWith('_ENABLED')&&!['true','false'].includes(value))throw new Error('Trạng thái không hợp lệ.');
    if(k==='AI_TEMPERATURE'&&(!value||!Number.isFinite(Number(value))||Number(value)<0||Number(value)>0.5))throw new Error('Độ biến thiên phải từ 0 đến 0.5.');
    if(k==='AI_MAX_TOKENS'&&(!Number.isInteger(Number(value))||Number(value)<256||Number(value)>3000))throw new Error('Token tối đa phải từ 256 đến 3000.');
    if(k==='AI_TTS_RATE'&&(!value||!Number.isFinite(Number(value))||Number(value)<0.6||Number(value)>1.4))throw new Error('Tốc độ đọc phải từ 0.6 đến 1.4.');
    if(k==='AI_TTS_PITCH'&&(!value||!Number.isFinite(Number(value))||Number(value)<0.7||Number(value)>1.3))throw new Error('Cao độ phải từ 0.7 đến 1.3.');
    if(k==='VOICE_STT_MODE'&&!['browser','external'].includes(value))throw new Error('Chế độ giọng nói không hợp lệ.');
    if(k==='STT_API_URL'&&value&&!allowedStt.has(value))throw new Error('STT URL chưa được cấp phép trên máy chủ.');
    if(k==='AI_AVATAR'&&!['🤖','🩺','💚','🌿','✨'].includes(value))throw new Error('Ảnh đại diện không hợp lệ.');
    if(k==='AI_PERSONALITY'&&!personalityIds.includes(value))throw new Error('Tính cách AI không hợp lệ.');
    if(k==='AI_PERSONALITY_INTENSITY'&&!personalityLevels.includes(value))throw new Error('Cường độ tính cách phải từ 1 đến 3.');
    if(k==='AI_PERSONALITY_AUDIENCE'&&!personalityAudiences.includes(value))throw new Error('Phạm vi áp dụng tính cách không hợp lệ.');
    if(k==='AI_DISPLAY_NAME'&&!value)throw new Error('Tên trợ lý không được trống.');
    changes[k]=value;
  }
  const next={...saved,...changes};
  if((next.VOICE_STT_MODE??process.env.VOICE_STT_MODE)==='external'&&!(next.STT_API_URL??process.env.STT_API_URL))throw new Error('Chọn địa chỉ STT trước khi bật ghi âm máy chủ.');
  persist(next);
  apply();
  return Object.keys(changes);
}
function persist(next){
  const tmp=path+'.'+randomBytes(6).toString('hex')+'.tmp';
  mkdirSync(dirname(path),{recursive:true,mode:0o700});
  try{writeFileSync(tmp,JSON.stringify(encrypt(next)),{mode:0o600,flag:'wx'});renameSync(tmp,path)}catch(e){try{unlinkSync(tmp)}catch{}throw e}
  saved=next;
}
export function getAssistantAvatar(){
  return {image:avatarState?.image||'',...avatarMeta()};
}
export function saveAssistantAvatar(image){
  if(loadError)throw new Error('Không thể lưu: cần khôi phục khóa mã hóa hoặc file Settings.');
  const nextState=image===null?null:validateAssistantAvatar(image);
  const next={...saved};
  if(nextState)next.assistantAvatar=nextState.image;else delete next.assistantAvatar;
  persist(next);
  avatarState=nextState;
  return avatarMeta();
}
export function publicAIProfile(user){
  return { enabled:process.env.AI_ENABLED!=='false', cleanEnabled:process.env.AI_CLEAN_ENABLED!=='false', voiceEnabled:process.env.VOICE_ENABLED!=='false', voiceMode:process.env.VOICE_STT_MODE||'browser', chatVoiceEnabled:process.env.VOICE_ENABLED!=='false'&&process.env.AI_VOICE_INPUT_ENABLED!=='false', ttsEnabled:process.env.AI_TTS_ENABLED!=='false', ttsAuto:process.env.AI_TTS_AUTO_ENABLED==='true', ttsRate:Math.min(1.4,Math.max(0.6,Number(process.env.AI_TTS_RATE)||0.95)), ttsPitch:Math.min(1.3,Math.max(0.7,Number(process.env.AI_TTS_PITCH)||1)), name:process.env.AI_DISPLAY_NAME||defaults.AI_DISPLAY_NAME, avatar:process.env.AI_AVATAR||defaults.AI_AVATAR, avatarImage:avatarMeta(), greeting:process.env.AI_GREETING||defaults.AI_GREETING, personality:effectivePersonality({mode:process.env.AI_PERSONALITY,intensity:process.env.AI_PERSONALITY_INTENSITY,audience:process.env.AI_PERSONALITY_AUDIENCE},user?.role) };
}
