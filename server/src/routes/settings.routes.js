import {withRosterSettingsLock} from '../services/roster-job.service.js';
import { Router } from 'express';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { settingsView, updateSettings, saveAssistantAvatar } from '../services/settings.service.js';
import { getPool } from '../services/db.service.js';
import { audit } from '../services/audit.service.js';
import { diagnostics, clearBcareTokenCache } from '../services/bcare.service.js';
import { resetGeminiBlock, getAIStatus, testGeminiConnection } from '../services/ai.service.js';

const router=Router();
// Mark responses from this specific router, including auth failures, for deploy checks.
router.use((_req,res,next)=>{res.set('Cache-Control','no-store');res.set('X-ShiftCare-Settings','v12-r8');next()});
router.use(authenticate,allowRoles('ADMIN'));
router.get('/', (_req,res)=>res.json({success:true,data:settingsView()}));
router.put('/', async(req,res)=>{
  try {
    const write=()=>{const changed=updateSettings(req.body?.values);if(changed.some(k=>['BCARE_USERNAME','BCARE_PASSWORD'].includes(k)))clearBcareTokenCache();return changed};
    const changed=Object.keys(req.body?.values||{}).some(k=>['BCARE_USERNAME','BCARE_PASSWORD'].includes(k))?await withRosterSettingsLock(write):write();
    if(changed.some(k=>k.startsWith('GEMINI_')))resetGeminiBlock();
    try{await audit(req.user,'SETTINGS_UPDATE','settings',null,{fields:changed})}catch{console.warn('[SETTINGS] audit unavailable')}
    res.json({success:true,data:settingsView()});
  }catch(e){res.status(e.status===409?409:400).json({success:false,message:e.message})}
});
// Avatar has an independent write action; normal settings changes are preserved.
router.put('/assistant-avatar',async(req,res)=>{
  try{
    if(typeof req.body?.image!=='string')return res.status(400).json({success:false,message:'Thiếu ảnh đại diện.'});
    const meta=saveAssistantAvatar(req.body.image);
    try{await audit(req.user,'SETTINGS_UPDATE','settings',null,{fields:['assistantAvatar'],bytes:meta.bytes})}catch{console.warn('[SETTINGS] audit unavailable')}
    return res.json({success:true,data:settingsView()});
  }catch(e){return res.status(400).json({success:false,message:e.message})}
});
router.delete('/assistant-avatar',async(req,res)=>{
  try{
    saveAssistantAvatar(null);
    try{await audit(req.user,'SETTINGS_UPDATE','settings',null,{fields:['assistantAvatar'],removed:true})}catch{console.warn('[SETTINGS] audit unavailable')}
    return res.json({success:true,data:settingsView()});
  }catch(e){return res.status(400).json({success:false,message:e.message})}
});
router.post('/test/bcare',async(_req,res)=>{
  const r=await diagnostics();
  res.json({success:true,data:{ok:r.ok&&!r.steps?.some(x=>x.mock),steps:r.steps?.map(x=>({step:x.step,ok:x.ok&&!x.mock,totalItem:x.totalItem}))}});
});
router.post('/test/ai',async(_req,res)=>{
  const result=await testGeminiConnection();
  res.json({success:true,data:result});
});
router.get('/report',async(req,res,next)=>{
  try{
    const pool=getPool();
    if(!pool)return res.json({success:true,data:{available:false,ai:[],integration:[],status:getAIStatus(req.user)}});
    const [ai,integration]=await Promise.all([
      pool.query("SELECT action, COALESCE(detail->>'mode','unknown') AS mode, COUNT(*)::int AS count FROM audit_logs WHERE action IN ('AI_CHAT','AI_REPORT','AI_TRANSCRIPT_CLEAN','AI_AUDIO_TRANSCRIBE') AND occurred_at >= NOW()-INTERVAL '30 days' GROUP BY action,mode ORDER BY action,mode"),
      pool.query("SELECT operation,COUNT(*)::int AS total,COUNT(*) FILTER (WHERE success)::int AS successful,COUNT(*) FILTER (WHERE NOT success)::int AS failed,ROUND(AVG(duration_ms))::int AS avg_ms,MAX(occurred_at) AS last_at FROM integration_sync_logs WHERE provider='BCARE' AND occurred_at>=NOW()-INTERVAL '30 days' GROUP BY operation ORDER BY operation")
    ]);
    res.json({success:true,data:{available:true,ai:ai.rows,integration:integration.rows,status:getAIStatus(req.user)}});
  }catch(e){next(e)}
});
export default router;
