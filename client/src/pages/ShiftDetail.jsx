import CareIcon, { categoryIcon } from '../components/CareIcon';
import {rosterSyncMessage} from '../utils/roster-sync';
import {ResidentRecordIcons,ResidentRecordCount,ResidentRecordStatus} from '../components/ResidentRecordIndicators';
import {searchResidents,filterResidentRecords,buildResidentRecordSummary} from '../utils/resident-record-summary';
import ResidentAvatar from '../components/ResidentAvatar';
import { CareRecordCard, CareRecordDrawer } from '../components/CareRecordView';
import { displayLabel, displayCode, DISPLAY_LABELS } from '../utils/display-labels';
import { useEffect,useMemo,useRef,useState } from 'react';
import { useNavigate,useParams,useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { validateCareText } from '../utils/care-text-validation';
import { makeRecorder, stopMicrophone, asAudioPayload } from '../utils/voice-recording';
import '../styles/shift-pagination.css';
import { useAuth } from '../context/AuthContext';

const categories=[['HEALTH','Sức khỏe'],['NUTRITION','Dinh dưỡng / ăn uống'],['INCIDENT','Ngã / sự cố'],['PSYCHOLOGY','Tâm lý / hành vi'],['SKIN','Ngoài da'],['OTHER','Khác']];
const eventTypes=[['OBSERVATION','Theo dõi / quan sát'],['FALL','Ngã / trượt'],['PAIN','Đau / khó chịu'],['MEAL','Ăn uống'],['RESPIRATORY','Hô hấp / đờm'],['SKIN','Da / vết thương'],['BEHAVIOR','Hành vi / tâm lý'],['FAMILY','Người nhà'],['OTHER','Khác']];
const residentStatuses=[['IN_FACILITY','Tại cơ sở'],['HOME_LEAVE','Về nhà'],['HOSPITAL','Đi viện']];
const levels=Object.entries(DISPLAY_LABELS.priority);
const urineStatuses=[['NORMAL','Bình thường'],['SONDE','Tiểu qua sonde'],['CATHETER','Tiểu qua ống tiểu'],['DIAPER','Tiểu qua tã'],['OTHER','Khác']];
const bowelLabels=DISPLAY_LABELS.bowel;
const urineLabels=DISPLAY_LABELS.urine;
const vitalRanges={pulse:[20,250,'Mạch'],temperature:[30,45,'Nhiệt độ'],bpSys:[40,300,'Huyết áp tâm thu'],bpDia:[20,200,'Huyết áp tâm trương'],spo2:[1,100,'SpO₂'],respiratoryRate:[1,50,'Nhịp thở']};
const shiftLabel=t=>displayLabel('shiftType',t);
const requestId=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(16).slice(2)}`;
const inputTimeVN=value=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)).replace(' ','T');
const nowLocal=()=>inputTimeVN(new Date());
const entryDate=value=>new Date(`${String(value).length===16?`${value}:00`:value}+07:00`);

function sanitizeNumericInput(raw,{decimal=false,maxDecimals=1}={}){
  let value=String(raw??'').replace(',','.').replace(/[^0-9.]/g,'');
  if(!decimal)return value.replace(/\./g,'');
  const firstDot=value.indexOf('.');
  if(firstDot===-1)return value;
  const integer=value.slice(0,firstDot);
  const fraction=value.slice(firstDot+1).replace(/\./g,'').slice(0,maxDecimals);
  return `${integer}.${fraction}`;
}

function numericChange(setForm,field,options){
  return event=>{
    const value=sanitizeNumericInput(event.target.value,options);
    setForm(current=>({...current,[field]:value}));
  };
}
const freshForm=()=>({clientRequestId:requestId(),entryMode:'QUICK',category:'HEALTH',categoryCodes:['HEALTH'],eventType:'OBSERVATION',eventCodes:['OBSERVATION'],residentStatus:'IN_FACILITY',priority:'HIGH',performerStaffId:'',occurredAt:nowLocal(),content:'',intervention:'',requiresHandover:false,followUp:'',bpSys:'',bpDia:'',pulse:'',spo2:'',temperature:'',respiratoryRate:'',bloodGlucose:'',insulinGiven:false,insulinOrderId:'',insulinDose:'',urgentSymptoms:'',bowelStatus:'NORMAL',urineStatus:'NORMAL',urineDetail:'',note:'',woundImages:[]});

function readBlobAsDataUrl(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(reader.error||new Error('Không đọc được ảnh.'));reader.readAsDataURL(blob)})}
async function compressWoundImage(file){
  if(!/^image\/(jpeg|png|webp)$/i.test(file.type))throw new Error(`${file.name}: chỉ nhận JPG, PNG hoặc WebP.`);
  if(file.size>5*1024*1024)throw new Error(`${file.name}: ảnh gốc vượt quá 5 MB.`);
  const objectUrl=URL.createObjectURL(file);
  try{
    const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error(`${file.name}: không đọc được nội dung ảnh.`));img.src=objectUrl});
    const scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));
    const width=Math.max(1,Math.round(image.naturalWidth*scale)),height=Math.max(1,Math.round(image.naturalHeight*scale));
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.getContext('2d').drawImage(image,0,0,width,height);
    let quality=.82,blob=null;
    do{blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));quality-=.08}while(blob&&blob.size>600*1024&&quality>=.5);
    if(!blob||blob.size>800*1024)throw new Error(`${file.name}: không thể nén xuống dưới 800 KB. Hãy chọn ảnh khác.`);
    return{dataUrl:await readBlobAsDataUrl(blob),mimeType:'image/jpeg',sizeBytes:blob.size,width,height,name:file.name};
  }finally{URL.revokeObjectURL(objectUrl)}
}

function getVitalErrors(form){
  const errors={};
  for(const [field,[min,max,label]] of Object.entries(vitalRanges)){
    const raw=form[field];
    if(raw==='')continue;
    const value=Number(raw);
    if(!Number.isFinite(value)||value<min||value>max)errors[field]=`${label} phải từ ${min} đến ${max}.`;
  }
  if((form.bpSys==='')!==(form.bpDia==='')){errors.bpSys='Cần nhập đủ cả tâm thu và tâm trương.';errors.bpDia='Cần nhập đủ cả tâm thu và tâm trương.'}
  if(form.bpSys!==''&&form.bpDia!==''&&Number(form.bpSys)<=Number(form.bpDia)){errors.bpSys='Tâm thu phải lớn hơn tâm trương.';errors.bpDia='Tâm trương phải nhỏ hơn tâm thu.'}
  if(form.bloodGlucose!==''){const value=Number(form.bloodGlucose);if(!Number.isFinite(value)||value<20||value>600)errors.bloodGlucose='Đường huyết phải từ 20 đến 600 mg/dL.'}
  return errors;
}
function getVitalAlerts(form){
  const rows=[];
  const add=(field,level,message)=>rows.push({field,level,message});
  const n=field=>form[field]===''?null:Number(form[field]);
  const pulse=n('pulse'),temp=n('temperature'),sys=n('bpSys'),dia=n('bpDia'),spo2=n('spo2'),resp=n('respiratoryRate'),glucose=n('bloodGlucose');

  // Ngưỡng cảnh báo nghiệp vụ Bình Mỹ — 21/09/2026.
  // RED = cần xử lý ngay; YELLOW = cần theo dõi; không tạo alert = trong khoảng bình thường.
  if(pulse!==null){
    if(pulse<50||pulse>=120)add('pulse','RED',`Mạch ${pulse} lần/phút`);
    else if(pulse<60||pulse>100)add('pulse','YELLOW',`Mạch ${pulse} lần/phút`);
  }
  if(temp!==null){
    if(temp<36||temp>=39)add('temperature','RED',`Nhiệt độ ${temp}°C`);
    else if(temp<37||temp>=38)add('temperature','YELLOW',`Nhiệt độ ${temp}°C`);
  }
  if(sys!==null){
    if(sys<90||sys>=180)add('bpSys','RED',`Huyết áp tâm thu ${sys} mmHg`);
    else if(sys<100||sys>=140)add('bpSys','YELLOW',`Huyết áp tâm thu ${sys} mmHg`);
  }
  if(dia!==null){
    if(dia<50||dia>=110)add('bpDia','RED',`Huyết áp tâm trương ${dia} mmHg`);
    else if(dia<60||dia>=90)add('bpDia','YELLOW',`Huyết áp tâm trương ${dia} mmHg`);
  }
  if(spo2!==null){
    if(spo2<90)add('spo2','RED',`SpO₂ ${spo2}%`);
    else if(spo2<95)add('spo2','YELLOW',`SpO₂ ${spo2}%`);
  }
  if(resp!==null){
    if(resp<10||resp>=25)add('respiratoryRate','RED',`Nhịp thở ${resp} lần/phút`);
    else if(resp<16||resp>=21)add('respiratoryRate','YELLOW',`Nhịp thở ${resp} lần/phút`);
  }
  if(glucose!==null){
    if(glucose<70||glucose>=200)add('bloodGlucose','RED',`Đường huyết ${glucose} mg/dL`);
    else if(glucose<80||glucose>=127)add('bloodGlucose','YELLOW',`Đường huyết ${glucose} mg/dL`);
  }
  return rows;
}
function parseVoiceVitals(transcript){
  const text=transcript.toLowerCase().replace(/,/g,'.');
  const pick=regex=>text.match(regex)?.[1]?.replace(',','.')||'';
  const bp=text.match(/huyết\s*áp\s*(\d{2,3})\s*(?:trên|\/|và)\s*(\d{2,3})/i);
  return {pulse:pick(/mạch\s*(\d{2,3})/i),temperature:pick(/nhiệt(?:\s*độ)?\s*(\d{2}(?:\.\d)?)/i),bpSys:bp?.[1]||'',bpDia:bp?.[2]||'',spo2:pick(/(?:spo2|sp[oô])\s*(\d{1,3})/i),respiratoryRate:pick(/nhịp\s*thở\s*(\d{1,2})/i)};
}

export default function ShiftDetail(){
  const {id,residentId:routeResidentId}=useParams(),navigate=useNavigate(),[searchParams]=useSearchParams(),{user,can,refreshUser}=useAuth();
  const [recordPreview,setRecordPreview]=useState(null);
  useEffect(()=>{setRecordPreview(null)},[id,routeResidentId]);
  const [careTextAttempted,setCareTextAttempted]=useState(false);
  const [textReview,setTextReview]=useState(null);
  const [resolveError,setResolveError]=useState('');
  const [history,setHistory]=useState({items:[],nextOffset:null,loading:false,error:''});
  const historyRequestRef=useRef(0);
  const historyPanelRef=useRef(null);
  const [historyTab,setHistoryTab]=useState('ALL');

  const [deletingChangeId,setDeletingChangeId]=useState(null);
  const skipEntryResetRef=useRef(false);
  const contentRef=useRef(null),interventionRef=useRef(null);
  const [glucoseSchedule,setGlucoseSchedule]=useState([]),[editingId,setEditingId]=useState(null),[d,setD]=useState(null),[sel,setSel]=useState(null),[form,setForm]=useState(freshForm()),[preview,setPreview]=useState(null),[review,setReview]=useState(null),[voiceReview,setVoiceReview]=useState(null),[resolveTarget,setResolveTarget]=useState(null),[resolveNote,setResolveNote]=useState(''),[resolveBusy,setResolveBusy]=useState(false),[listening,setListening]=useState(false),[voiceProcessing,setVoiceProcessing]=useState(false),[voiceLiveStatus,setVoiceLiveStatus]=useState(''),[imageBusy,setImageBusy]=useState(false),[err,setErr]=useState(''),[q,setQ]=useState(''),[saveBusy,setSaveBusy]=useState(false),[signature,setSignature]=useState({note:'',confirm:false,participantIds:[]}),[receiveSig,setReceiveSig]=useState({confirm:false});

  const [rosterSyncBusy,setRosterSyncBusy]=useState(false),[rosterSyncNotice,setRosterSyncNotice]=useState('');
  const rosterSyncRef=useRef(false);
  const currentShiftIdRef=useRef(id);currentShiftIdRef.current=id;
  useEffect(()=>setRosterSyncNotice(''),[id]);
  async function syncRoster(){
    if(rosterSyncRef.current||sel||saveBusy||!can('SHIFT.UPDATE'))return;
    rosterSyncRef.current=true;setRosterSyncBusy(true);setRosterSyncNotice('');setErr('');
    try{const result=await api.refreshShiftRoster(id);const notice=rosterSyncMessage(result);if(currentShiftIdRef.current!==id)return;const loaded=await load();if(currentShiftIdRef.current===id)setRosterSyncNotice(loaded?notice:notice+' Chưa tải lại được màn hình; hãy tải lại ca.')}
    catch(e){if(currentShiftIdRef.current===id)setErr(e.message)}
    finally{rosterSyncRef.current=false;setRosterSyncBusy(false)}
  }
  const canWrite=d?.workAccess?d.workAccess.canCreate:can('CARE.CREATE'),canUpdate=d?.workAccess?d.workAccess.canUpdate:can('CARE.UPDATE'),canDelete=can('CARE.DELETE'),canSign=can('HANDOVER.SIGN'),canReceive=can('HANDOVER.RECEIVE'),isAdmin=user.role==='ADMIN';
  const recognitionRef=useRef(null),speechTimerRef=useRef(null),speechRestartRef=useRef(null),speechShouldRunRef=useRef(false),voiceBufferRef=useRef(''),voiceFinalRef=useRef(''),voiceInterimRef=useRef(''),voiceBaseRef=useRef(''),voiceConfidenceRef=useRef(0),voiceFailedRef=useRef(false),voiceCompletedRef=useRef(true),mediaRecorderRef=useRef(null),mediaStreamRef=useRef(null),audioChunksRef=useRef([]),mediaActiveRef=useRef(false),voiceSessionRef=useRef(0),voiceModeRef=useRef(''),speechNetworkErrorsRef=useRef(0);
  async function load({preserveEntry=false}={}){try{setErr('');await refreshUser();const next=(await api.shift(id)).data;if(currentShiftIdRef.current!==id)return false;skipEntryResetRef.current=preserveEntry;setD(next);api.glucoseSchedule(id).then(r=>{if(currentShiftIdRef.current===id)setGlucoseSchedule(r.data||[])}).catch(()=>{if(currentShiftIdRef.current===id)setGlucoseSchedule([])});return true}catch(e){if(currentShiftIdRef.current===id)setErr(e.message);return false}}
  useEffect(()=>{load()},[id]);
  useEffect(()=>()=>{voiceSessionRef.current+=1;if(speechTimerRef.current)clearTimeout(speechTimerRef.current);if(speechRestartRef.current)clearTimeout(speechRestartRef.current);speechShouldRunRef.current=false;recognitionRef.current?.abort?.();mediaRecorderRef.current&&(mediaRecorderRef.current.onstop=null);try{if(mediaRecorderRef.current?.state!=='inactive')mediaRecorderRef.current?.stop()}catch{}mediaStreamRef.current?.getTracks?.().forEach(track=>track.stop())},[]);
  useEffect(()=>{if(!d)return;if(skipEntryResetRef.current){skipEntryResetRef.current=false;return}const rid=routeResidentId||searchParams.get('residentId'),openForm=!!routeResidentId||searchParams.get('quick')==='1'||searchParams.has('mode');if(rid&&openForm){const r=d.residents.find(x=>String(x.residentId)===String(rid));if(r){setCareTextAttempted(false);const editId=searchParams.get('edit');const record=editId&&d.changes.find(x=>String(x.id)===editId&&String(x.residentId)===String(rid));if(record){if(canUpdate&&d.shift.status==='OPEN')editChange(record);else setErr('Ca đã bàn giao hoặc tài khoản không có quyền sửa ghi nhận.')}else if(r.bcareRosterState==='RETAINED'){setSel(null);setErr('NCT đã ra khỏi danh sách BCare của ca; chỉ xem lịch sử.')}else{setSel(r);setForm({...freshForm(),entryMode:searchParams.get('mode')==='full'?'FULL':'QUICK'})}}}},[d,routeResidentId,searchParams]);
  useEffect(()=>{if(!d)return;const rid=searchParams.get('residentId'),alertId=searchParams.get('focusAlert')||d.changes.find(x=>x.residentId===rid&&x.attentionStatus==='OPEN')?.id,index=d.changes.findIndex(x=>x.id===alertId);if(index<0)return;const timer=setTimeout(()=>{const el=[...document.querySelectorAll('.shift-observation-scroll [data-record-id]')].find(node=>node.dataset.recordId===String(alertId));el?.scrollIntoView({behavior:'smooth',block:'center'});el?.classList.add('focus-pulse');setTimeout(()=>el?.classList.remove('focus-pulse'),2400)},120);return()=>clearTimeout(timer)},[d,searchParams]);
  async function loadResidentHistory(offset=0){
    if(!sel)return;
    const request=++historyRequestRef.current;
    setHistory(current=>({...current,loading:true,error:''}));
    try{
      const result=await api.residentCareHistory(id,sel.residentId,offset);
      if(request!==historyRequestRef.current)return;
      setHistory(current=>({items:offset?[...current.items,...result.data.items.filter(x=>!current.items.some(y=>y.id===x.id))]:result.data.items,nextOffset:result.data.nextOffset,loading:false,error:''}));
    }catch(error){if(request===historyRequestRef.current)setHistory(current=>({...current,loading:false,error:error.message}));}
  }
  useEffect(()=>{
    ++historyRequestRef.current;
    setHistory({items:[],nextOffset:null,loading:false,error:''});
    setHistoryTab('ALL');
    if(sel){loadResidentHistory();if(historyPanelRef.current)historyPanelRef.current.scrollTop=0;}
    return()=>{++historyRequestRef.current;};
  },[id,sel?.residentId,d]);
  const residentPending=useMemo(()=>(d?.carriedForward||[]).filter(x=>String(x.residentId)===String(sel?.residentId)),[d,sel?.residentId]);
  const residentChanges=useMemo(()=>sel&&d?d.changes.filter(x=>x.residentId===sel.residentId):[],[d,sel]);
  const residentToilets=useMemo(()=>sel&&d?d.toileting.filter(x=>x.residentId===sel.residentId):[],[d,sel]);
  const filteredResidents=useMemo(()=>searchResidents(d?.residents,q),[d?.residents,q]);
  const visibleCarry=useMemo(()=>filterResidentRecords(d?.carriedForward,filteredResidents,q),[d?.carriedForward,filteredResidents,q]);
  const visibleChanges=useMemo(()=>filterResidentRecords(d?.changes,filteredResidents,q),[d?.changes,filteredResidents,q]);
  const [residentPage,setResidentPage]=useState(1);
  const [residentPageSize,setResidentPageSize]=useState(15);
  const residentPageCount=Math.max(1,Math.ceil(filteredResidents.length/residentPageSize));
  const currentResidentPage=Math.min(residentPage,residentPageCount);
  const residentOffset=(currentResidentPage-1)*residentPageSize;
  const visibleResidents=filteredResidents.slice(residentOffset,residentOffset+residentPageSize);
  const recordSummary=useMemo(()=>buildResidentRecordSummary(d?.changes,d?.carriedForward),[d?.changes,d?.carriedForward]);
  useEffect(()=>setResidentPage(1),[id,q,residentPageSize]);
  useEffect(()=>setResidentPage(p=>Math.min(p,residentPageCount)),[residentPageCount]);
  const pageNumbers=Array.from({length:residentPageCount},(_,i)=>i+1).filter(n=>n===1||n===residentPageCount||Math.abs(n-currentResidentPage)<=1);
  const vitalErrors=getVitalErrors(form),vitalAlerts=getVitalAlerts(form),redAlerts=vitalAlerts.filter(x=>x.level==='RED'),yellowAlerts=vitalAlerts.filter(x=>x.level==='YELLOW');
  const recordedIds=new Set([...(d?.changes||[]).map(x=>x.residentId),...(d?.toileting||[]).map(x=>x.residentId)]),coverage=d?.residents?.length?Math.round(recordedIds.size*100/d.residents.length):0,activeByResident=new Map();
  for(const x of [...(d?.changes||[]),...(d?.carriedForward||[])]){if(x.attentionStatus!=='OPEN'||!x.attentionLevel)continue;const prior=activeByResident.get(x.residentId);if(!prior||(x.attentionLevel==='RED'&&prior.attentionLevel!=='RED')||(x.attentionLevel===prior.attentionLevel&&String(x.occurredAt)>String(prior.occurredAt)))activeByResident.set(x.residentId,x)}
  const openRedCount=[...activeByResident.values()].filter(x=>x.attentionLevel==='RED').length,openYellowCount=[...activeByResident.values()].filter(x=>x.attentionLevel==='YELLOW').length;
  function clearVoiceTimer(){
    if(speechTimerRef.current){clearTimeout(speechTimerRef.current);speechTimerRef.current=null}
    if(speechRestartRef.current){clearTimeout(speechRestartRef.current);speechRestartRef.current=null}
  }
  function renderVoiceTranscript(finalText=voiceFinalRef.current,interimText=voiceInterimRef.current){
    const transcript=[String(finalText||'').trim(),String(interimText||'').trim()].filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
    voiceBufferRef.current=transcript;
    if(transcript){
      voiceFailedRef.current=false;
      setForm(current=>({...current,content:[voiceBaseRef.current,transcript].filter(Boolean).join('\n')}));
    }
    return transcript;
  }
  function resetVoiceState(){
    voiceFailedRef.current=false;
    voiceCompletedRef.current=false;
    voiceBufferRef.current='';
    voiceFinalRef.current='';
    voiceInterimRef.current='';
    voiceConfidenceRef.current=0;
    voiceBaseRef.current=form.content.trim();
    speechNetworkErrorsRef.current=0;
  }
  function cancelVoice(){
    clearVoiceTimer();
    voiceSessionRef.current+=1;
    speechShouldRunRef.current=false;
    voiceFailedRef.current=true;
    voiceCompletedRef.current=true;
    mediaActiveRef.current=false;
    voiceModeRef.current='';
    setTextReview(null);
    if(mediaRecorderRef.current){mediaRecorderRef.current.onstop=null;try{if(mediaRecorderRef.current.state!=='inactive')mediaRecorderRef.current.stop()}catch{}}
    stopMicrophone(mediaStreamRef.current);mediaStreamRef.current=null;mediaRecorderRef.current=null;
    try{recognitionRef.current?.abort?.()}catch{}
    recognitionRef.current=null;
    setListening(false);
    setVoiceProcessing(false);
    setVoiceLiveStatus('');
  }
  function openVoiceReview(transcript,source='browser-speech',confidence=0){
    const value=String(transcript||'').trim();
    if(!value){setErr('Không thu được nội dung giọng nói. Kiểm tra quyền micro rồi thử lại.');return}
    voiceBufferRef.current=value;
    voiceFailedRef.current=false;
    voiceCompletedRef.current=true;
    setForm(current=>({...current,content:[voiceBaseRef.current,value].filter(Boolean).join('\n')}));
    setVoiceReview({transcript:value,chosenText:value,cleanedText:'',cleaning:true,confidence,source,baseContent:voiceBaseRef.current,parsed:parseVoiceVitals(value)});
    api.cleanTranscript(value)
      .then(result=>setVoiceReview(current=>current?.transcript===value?{...current,cleanedText:result?.data?.cleaned||value,cleaning:false,cleanMode:result?.data?.mode||'local',cleanWarning:result?.data?.warning||''}:current))
      .catch(error=>setVoiceReview(current=>current?.transcript===value?{...current,cleanedText:value,cleaning:false,cleanWarning:`Không làm sạch thêm: ${error.message}`}:current));
  }
  function finishVoiceReview(source='browser-speech'){
    if(voiceCompletedRef.current)return;
    speechShouldRunRef.current=false;
    mediaActiveRef.current=false;
    clearVoiceTimer();
    recognitionRef.current=null;
    setListening(false);
    setVoiceProcessing(false);
    const transcript=renderVoiceTranscript().trim();
    if(transcript&&!voiceFailedRef.current)openVoiceReview(transcript,source,voiceConfidenceRef.current);
    else if(!voiceFailedRef.current)setErr('Không thu được nội dung. Hãy nói gần micro hơn rồi thử lại.');
    setVoiceLiveStatus('');
  }
  function stopVoice(){
    if(voiceModeRef.current==='external'){
      const recorder=mediaRecorderRef.current;clearVoiceTimer();setListening(false);setVoiceProcessing(true);setVoiceLiveStatus('Đang chép lời…');
      if(recorder?.state==='recording')recorder.stop();return;
    }
    if(!listening&&!speechShouldRunRef.current)return;
    clearVoiceTimer();
    speechShouldRunRef.current=false;
    mediaActiveRef.current=false;
    setListening(false);
    setVoiceLiveStatus('Đang hoàn tất bản chép lời…');
    try{recognitionRef.current?.stop?.()}catch{}
    const session=voiceSessionRef.current;setTimeout(()=>{if(session===voiceSessionRef.current)finishVoiceReview('browser-speech')},350);
  }
  function beginBrowserRecognition(sessionId){
    const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!SpeechRecognition){
      speechShouldRunRef.current=false;
      mediaActiveRef.current=false;
      setListening(false);
      setErr('Trình duyệt này chưa hỗ trợ nhận dạng giọng nói trực tiếp. Hãy dùng Chrome/Edge mới hoặc Safari/iPadOS hỗ trợ Speech Recognition.');
      return;
    }
    if(!speechShouldRunRef.current||sessionId!==voiceSessionRef.current)return;

    const recognition=new SpeechRecognition();
    recognition.lang='vi-VN';
    recognition.interimResults=true;
    recognition.continuous=true;
    recognition.maxAlternatives=1;
    recognitionRef.current=recognition;
    voiceModeRef.current='browser';

    recognition.onstart=()=>setVoiceLiveStatus('Đang nghe trực tiếp từ micro…');
    recognition.onresult=event=>{
      if(sessionId!==voiceSessionRef.current)return;
      let finalAdded='',interim='';
      for(let i=event.resultIndex;i<event.results.length;i++){
        const alt=event.results[i]?.[0];
        const part=String(alt?.transcript||'').trim();
        if(!part)continue;
        if(event.results[i].isFinal)finalAdded+=`${part} `;
        else interim+=`${part} `;
        if(Number.isFinite(alt?.confidence)&&alt.confidence>0)voiceConfidenceRef.current=Math.max(voiceConfidenceRef.current,alt.confidence);
      }
      if(finalAdded)voiceFinalRef.current=`${voiceFinalRef.current} ${finalAdded}`.replace(/\s+/g,' ').trim();
      voiceInterimRef.current=interim.replace(/\s+/g,' ').trim();
      const transcript=renderVoiceTranscript();
      if(transcript)setVoiceLiveStatus('Đã nhận giọng nói. Tiếp tục nói hoặc bấm Dừng & kiểm tra.');
    };
    recognition.onerror=event=>{
      if(sessionId!==voiceSessionRef.current)return;
      const code=String(event?.error||'unknown');
      console.warn('[VOICE]',code);
      if(code==='aborted')return;
      if(code==='not-allowed'||code==='service-not-allowed'){
        voiceFailedRef.current=true;speechShouldRunRef.current=false;mediaActiveRef.current=false;setListening(false);
        setErr('Microphone hoặc Speech Recognition chưa được cấp quyền. Bấm biểu tượng cạnh địa chỉ → Microphone: Allow rồi tải lại trang.');
        return;
      }
      if(code==='audio-capture'){
        voiceFailedRef.current=true;speechShouldRunRef.current=false;mediaActiveRef.current=false;setListening(false);
        setErr('Không lấy được âm thanh từ micro. Kiểm tra micro đang chọn trong trình duyệt và macOS/iPadOS.');
        return;
      }
      if(code==='network'){
        speechNetworkErrorsRef.current+=1;
        voiceFailedRef.current=true;speechShouldRunRef.current=false;mediaActiveRef.current=false;setListening(false);
        setErr('Dịch vụ nhận dạng trình duyệt đang lỗi mạng. Thử lại hoặc nhờ Admin bật ghi âm STT.');
        return;
      }
      if(code==='no-speech')setVoiceLiveStatus('Chưa nghe thấy lời nói. Hãy nói gần micro hơn…');
      else setVoiceLiveStatus(`Nhận dạng tạm gián đoạn (${code}).`);
    };
    recognition.onend=()=>{
      if(recognitionRef.current===recognition)recognitionRef.current=null;
      if(speechShouldRunRef.current&&mediaActiveRef.current&&sessionId===voiceSessionRef.current){
        speechRestartRef.current=setTimeout(()=>beginBrowserRecognition(sessionId),250);
      }
    };
    try{recognition.start()}catch(error){
      voiceFailedRef.current=true;speechShouldRunRef.current=false;mediaActiveRef.current=false;setListening(false);
      setErr(`Không khởi động được nhận dạng giọng nói: ${error?.message||error}`);
    }
  }
  function closeEntry(){
    setCareTextAttempted(false);
    cancelVoice();
    setVoiceReview(null);
    setReview(null);
    setSel(null);
    setEditingId(null);
    setErr('');
    if(routeResidentId){const returnTo=searchParams.get('returnTo');navigate(returnTo&&['red','yellow','handover','entries'].includes(returnTo)?`/shifts/${id}/records/${returnTo}`:`/shifts/${id}`,{replace:true})}
  }

  function openEntry(r,entryMode='QUICK'){
    if(!canWrite||!r||rosterSyncRef.current||r.bcareRosterState==='RETAINED')return;
    navigate(`/shifts/${id}/entry/${encodeURIComponent(r.residentId)}?mode=${entryMode==='FULL'?'full':'quick'}`);
  }

  function openEntryInline(r,entryMode='QUICK'){
    setCareTextAttempted(false);
    if(!canWrite||!r||rosterSyncRef.current||r.bcareRosterState==='RETAINED')return;
    cancelVoice();
    setSel(r);
    setForm({...freshForm(),entryMode});
    setReview(null);
    setVoiceReview(null);
    setErr('');
  }

  async function startServerRecording(sessionId){
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error('Thiết bị không hỗ trợ ghi âm.');
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    if(sessionId!==voiceSessionRef.current){stopMicrophone(stream);return}
    mediaStreamRef.current=stream;
    let recorder;
    try{recorder=makeRecorder(stream)}catch(e){stopMicrophone(stream);throw e}
    mediaRecorderRef.current=recorder;audioChunksRef.current=[];voiceModeRef.current='external';mediaActiveRef.current=true;
    recorder.ondataavailable=e=>{if(e.data?.size)audioChunksRef.current.push(e.data)};
    recorder.onerror=()=>{if(sessionId===voiceSessionRef.current){cancelVoice();setErr('Ghi âm gặp lỗi. Hãy thử lại.')}};
    recorder.onstop=async()=>{
      stopMicrophone(stream);clearVoiceTimer();
      if(sessionId!==voiceSessionRef.current)return;
      mediaStreamRef.current=null;mediaRecorderRef.current=null;mediaActiveRef.current=false;setListening(false);setVoiceProcessing(true);
      try{
        const chunks=audioChunksRef.current;audioChunksRef.current=[];
        const payload=await asAudioPayload(chunks,recorder.mimeType);
        const result=await api.transcribeAudio(payload.base64,payload.mimeType);
        if(sessionId===voiceSessionRef.current)openVoiceReview(result?.data?.transcript,'external-stt',0);
      }catch(e){if(sessionId===voiceSessionRef.current)setErr(e.message)}
      finally{if(sessionId===voiceSessionRef.current){setVoiceProcessing(false);setVoiceLiveStatus('');voiceModeRef.current=''}}
    };
    try{recorder.start();setListening(true);setVoiceLiveStatus('Đang ghi âm…');speechTimerRef.current=setTimeout(stopVoice,30000)}
    catch(e){stopMicrophone(stream);mediaRecorderRef.current=null;throw e}
  }
  async function startVoice(){
    if(listening){stopVoice();return}
    if(voiceProcessing)return;
    setErr('');setVoiceProcessing(true);resetVoiceState();
    const sessionId=++voiceSessionRef.current;
    try{
      if(!window.isSecureContext)throw new Error('Nhập giọng nói cần HTTPS hoặc localhost.');
      const status=(await api.aiStatus()).data;
      if(sessionId!==voiceSessionRef.current)return;
      if(status?.profile?.voiceEnabled===false)throw new Error('Admin đã tắt nhập bằng giọng nói.');
      if(status?.profile?.voiceMode==='external'){
        if(!status.sttFallbackConfigured)throw new Error('Admin chưa cấu hình dịch vụ STT.');
        if(!window.confirm('Đoạn ghi âm sẽ được gửi đến dịch vụ chép lời đã được Admin cấu hình. Tiếp tục?'))return;
        await startServerRecording(sessionId);return;
      }
      const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
      if(!SpeechRecognition)throw new Error('Trình duyệt không hỗ trợ nhận dạng. Nhờ Admin bật chế độ ghi âm STT trong Settings.');
      if(navigator.mediaDevices?.getUserMedia){
        const probe=await navigator.mediaDevices.getUserMedia({audio:true});
        probe.getTracks().forEach(t=>t.stop());
      }
      if(sessionId!==voiceSessionRef.current)return;
      mediaActiveRef.current=true;speechShouldRunRef.current=true;voiceModeRef.current='browser';setListening(true);
      setVoiceLiveStatus('Đang mở nhận dạng giọng nói…');beginBrowserRecognition(sessionId);clearVoiceTimer();speechTimerRef.current=setTimeout(stopVoice,30000);
    }catch(e){if(sessionId===voiceSessionRef.current){setErr(e?.name==='NotAllowedError'?'Chưa cấp quyền micro. Kiểm tra quyền microphone trong trình duyệt.':e.message);setVoiceLiveStatus('');setListening(false)}}
    finally{if(sessionId===voiceSessionRef.current)setVoiceProcessing(false)}
  }
  async function polishField(field){
    const original=String(form[field]||'').trim();
    if(!original||voiceProcessing||listening)return;
    setErr('');setVoiceProcessing(true);const session=voiceSessionRef.current;
    try{
      const r=await api.cleanTranscript(original);
      if(session===voiceSessionRef.current)setTextReview({field,original,cleaned:r.data?.cleaned||original,mode:r.data?.mode,warning:r.data?.warning});
    }catch(e){if(session===voiceSessionRef.current)setErr(e.message)}
    finally{if(session===voiceSessionRef.current)setVoiceProcessing(false)}
  }
  function chooseVoiceText(text){
    if(!voiceReview)return;
    setVoiceReview({...voiceReview,chosenText:text,parsed:parseVoiceVitals(text)});
    setForm(current=>({...current,content:[voiceReview.baseContent,text].filter(Boolean).join('\n')}));
  }
  function applyVoice(){
    if(!voiceReview)return;
    const parsed=voiceReview.parsed;
    setForm(current=>({...current,...Object.fromEntries(Object.entries(parsed).filter(([,v])=>v!=='')),content:[voiceReview.baseContent,voiceReview.chosenText||voiceReview.transcript].filter(Boolean).join('\n')}));
    setVoiceReview(null);
  }
  function discardVoice(){
    if(!voiceReview)return;
    setForm(current=>({...current,content:voiceReview.baseContent||''}));
    setVoiceReview(null);
  }
  async function addWoundImages(event){
    const files=[...(event.target.files||[])];event.target.value='';if(!files.length)return;
    if(form.woundImages.length+files.length>3){setErr('Mỗi lần ghi chỉ được tối đa 3 ảnh vết loét.');return}
    setImageBusy(true);setErr('');
    try{const compressed=[];for(const file of files)compressed.push(await compressWoundImage(file));setForm(current=>({...current,woundImages:[...current.woundImages,...compressed]}))}
    catch(error){setErr(error.message)}finally{setImageBusy(false)}
  }
  function removeWoundImage(index){setForm(current=>({...current,woundImages:current.woundImages.filter((_,i)=>i!==index)}))}
  function checkRequiredCareText(){
    setCareTextAttempted(true);
    const result=validateCareText(form);
    if(!result.valid){
      setErr(Object.values(result.errors).join(' '));
      (result.errors.content?contentRef:interventionRef).current?.focus();
      return null;
    }
    return result.data;
  }
  function prepareSave(closeAfter=false){
    if(!sel)return;setErr('');
    if(!checkRequiredCareText())return;
    if(d?.shift?.status!=='OPEN'){setErr('Ca đã bàn giao, không thể lưu sửa.');return}
    if(!form.categoryCodes.length){setErr('Chọn ít nhất một nhóm ghi nhận.');return}
    if(form.content.trim().length>2000){setErr('Nội dung tối đa 2000 ký tự.');return}
    if(form.intervention.trim().length>2000){setErr('Xử lý / hành động đã thực hiện tối đa 2000 ký tự.');return}
    if(Object.keys(vitalErrors).length){setErr('Có chỉ số sinh tồn chưa hợp lệ. Vui lòng kiểm tra các ô màu đỏ.');return}
    if(!form.occurredAt||Number.isNaN(entryDate(form.occurredAt).getTime())){setErr('Thời điểm ghi nhận không hợp lệ.');return}
    if(form.occurredAt&&entryDate(form.occurredAt).getTime()>Date.now()+5*60*1000){setErr('Thời điểm ghi nhận không được ở tương lai.');return}
    if(redAlerts.length&&!form.intervention.trim()){setErr('Cảnh báo Đỏ: cần nhập xử lý / hành động đã thực hiện trước khi lưu.');return}
    if(form.insulinGiven){
      if(!form.bloodGlucose){setErr('Đã chọn tiêm insulin thì bắt buộc nhập đường huyết trước tiêm.');return}
      if(!/^\d+(?:\.\d+)?$/.test(String(form.insulinDose||''))){setErr('Liều insulin chỉ được nhập số.');return}
      const dose=Number(form.insulinDose);
      if(!Number.isFinite(dose)||dose<=0){setErr('Liều insulin phải là số lớn hơn 0.');return}
    }
    if(form.entryMode==='FULL'&&form.urineStatus==='OTHER'&&!form.urineDetail.trim()){setErr('Vui lòng mô tả tình trạng tiểu khi chọn Khác.');return}
    setReview({closeAfter,alerts:vitalAlerts});
  }
  async function save(){if(!sel||!review||saveBusy)return;const requiredText=checkRequiredCareText();if(!requiredText){setReview(null);return}const closeAfter=review.closeAfter;setSaveBusy(true);setErr('');try{
    const hasVitals=['bpSys','bpDia','pulse','spo2','temperature','respiratoryRate','bloodGlucose'].some(field=>form[field]!=='');
    const payload={performerStaffId:form.performerStaffId||null,clientRequestId:form.clientRequestId,shiftId:id,residentId:sel.residentId,residentName:sel.fullName,areaId:sel.areaId,areaName:sel.areaName,roomName:sel.roomName,bedName:sel.bedName,image:sel.image,category:form.categoryCodes[0],categoryCodes:form.categoryCodes,eventType:'OBSERVATION',eventCodes:['OBSERVATION'],residentStatus:form.residentStatus,priority:form.priority,occurredAt:form.occurredAt?entryDate(form.occurredAt).toISOString():new Date().toISOString(),content:requiredText.content,intervention:requiredText.intervention,notifiedTo:'',requiresHandover:form.requiresHandover,followUp:form.followUp.trim(),vitals:hasVitals?{bpSys:form.bpSys,bpDia:form.bpDia,pulse:form.pulse,spo2:form.spo2,temperature:form.temperature,respiratoryRate:form.respiratoryRate,bloodGlucose:form.bloodGlucose,concern:redAlerts.length>0,alertLevel:redAlerts.length?'RED':yellowAlerts.length?'YELLOW':'NORMAL',alerts:vitalAlerts,urgent:redAlerts.length?{action:form.intervention.trim(),symptoms:form.urgentSymptoms.trim()}:null}:null,insulin:form.insulinGiven?{given:true,dose:form.insulinDose,unit:'IU'}:null,woundImages:form.entryMode==='FULL'?form.woundImages.map(image=>image.id?image:({dataUrl:image.dataUrl,sizeBytes:image.sizeBytes,width:image.width,height:image.height})):[]};
    if(d?.shift?.status!=='OPEN')throw new Error('Ca đã bàn giao, không thể lưu sửa.');
    const r=editingId?await api.updateChange(editingId,payload):await api.change(payload,form.woundImages.length?{skipQueue:true}:undefined);
    if(!editingId&&form.entryMode==='FULL')await api.toileting({clientRequestId:`${form.clientRequestId}-toileting`,shiftId:id,residentId:sel.residentId,residentName:sel.fullName,areaId:sel.areaId,areaName:sel.areaName,roomName:sel.roomName,bedName:sel.bedName,image:sel.image,bowelStatus:form.bowelStatus,urineStatus:form.urineStatus,urineDetail:form.urineDetail.trim(),note:form.note.trim()});
    if(r?.queued)alert('Đã lưu tạm trên thiết bị. Khi có mạng hệ thống sẽ tự đồng bộ.');
    const wasEditing=!!editingId;setCareTextAttempted(false);setReview(null);setEditingId(null);await load();
    if(closeAfter||wasEditing){closeEntry()}else{const keep={...freshForm(),entryMode:form.entryMode,category:form.category};setForm(keep)}
  }catch(e){setErr(e.message)}finally{setSaveBusy(false)}}
  async function toggleGlucoseSchedule(residentId,enabled){
    try{await api.setGlucoseSchedule(id,residentId,enabled);setGlucoseSchedule((await api.glucoseSchedule(id)).data||[])}catch(e){setErr(e.message)}
  }
  async function handover(){
    try{
      setErr('');
      const nextPreview=(await api.handoverPreview(id)).data;
      const assigned=nextPreview.assignedStaff||nextPreview.shift?.assignedStaff||[];
      setSignature({note:'',confirm:false,participantIds:assigned.map(person=>person.id)});
      setReceiveSig({confirm:false});
      setPreview(nextPreview);
    }catch(e){setErr(e.message)}
  }
  function toggleParticipant(userId){setSignature(current=>({...current,participantIds:current.participantIds.includes(userId)?current.participantIds.filter(id=>id!==userId):[...current.participantIds,userId]}))}
  async function confirm(){try{if(!signature.confirm)throw new Error('Bạn phải chọn xác nhận đã rà soát ca.');const assigned=preview?.assignedStaff||preview?.shift?.assignedStaff||[];if(assigned.length<2)throw new Error('Ca chưa đủ tối thiểu 2 nhân sự.');if(signature.participantIds.length!==assigned.length)throw new Error('Phải xác nhận đủ tất cả nhân sự trực ca trước khi bàn giao.');await api.handoverConfirm(id,signature);await handover();await load()}catch(e){setErr(e.message)}}
  async function receive(){try{if(!receiveSig.confirm)throw new Error('Bạn phải chọn xác nhận đã nhận bàn giao.');await api.handoverReceive(id,receiveSig);await handover();await load()}catch(e){setErr(e.message)}}
  function editChange(x){
    setCareTextAttempted(false);
    if(d.shift.status!=='OPEN')return setErr('Ca đã bàn giao, không thể sửa ghi nhận.');
    const resident=d.residents.find(r=>String(r.residentId)===String(x.residentId));
    if(!resident)return setErr('Không tìm thấy NCT trong danh sách ca này.');
    cancelVoice();setErr('');setReview(null);setEditingId(x.id);setSel(resident);
    setForm({...freshForm(),entryMode:'FULL',category:x.category,categoryCodes:x.categoryCodes||[x.category],priority:x.priority||'LOW',residentStatus:x.residentStatus||'IN_FACILITY',performerStaffId:x.performerStaffId||'',occurredAt:x.occurredAt?inputTimeVN(x.occurredAt):nowLocal(),content:x.content||'',intervention:x.intervention||'',requiresHandover:!!x.requiresHandover,followUp:x.followUp||'',pulse:String(x.vitals?.pulse??''),temperature:String(x.vitals?.temperature??''),bpSys:String(x.vitals?.bpSys??''),bpDia:String(x.vitals?.bpDia??''),spo2:String(x.vitals?.spo2??''),respiratoryRate:String(x.vitals?.respiratoryRate??''),bloodGlucose:String(x.vitals?.bloodGlucose??''),insulinGiven:!!x.insulin?.given,insulinDose:String(x.insulin?.dose??''),urgentSymptoms:x.vitals?.urgent?.symptoms||'',woundImages:x.woundImages||[]});
  }
  async function deleteWoundImage(change,image){if(!isAdmin)return setErr('Chỉ quản trị viên được xóa ảnh đã lưu.');const reason=prompt('Lý do xóa ảnh tổn thương da?');if(!reason?.trim())return;let overrideReason='';if(d.shift.status!=='OPEN')return setErr('Ca đã bàn giao, không thể sửa ảnh ghi nhận.');try{await api.updateChange(change.id,{content:change.content,requiresHandover:change.requiresHandover,followUp:change.followUp,woundImages:(change.woundImages||[]).filter(x=>x.id!==image.id),overrideReason});await load()}catch(e){setErr(e.message)}}
  function openResolution(row){setResolveTarget(row);setResolveNote('');setResolveError('');}
  async function resolveChange(){
    if(!resolveTarget||!resolveNote.trim()||resolveBusy)return;
    setResolveBusy(true);setResolveError('');
    try{
      await api.resolveChange(resolveTarget.id,resolveNote.trim(),id);
      setResolveTarget(null);setResolveNote('');await load({preserveEntry:!!sel});
    }catch(error){setResolveError(error.message);}finally{setResolveBusy(false);}
  }
  async function del(changeId){
    if(!isAdmin||!canDelete)return setErr('Chỉ quản trị viên được xóa ghi nhận.');
    if(deletingChangeId)return;
    const record=d.changes.find(x=>x.id===changeId);
    if(!record)return setErr('Không tìm thấy ghi nhận; tải lại ca để kiểm tra.');
    const reason=prompt(`Xóa ghi nhận của ${record.residentName||'NCT'} lúc ${new Date(record.occurredAt||record.createdAt).toLocaleString('vi-VN')}?\nMã bản ghi: ${changeId}\nNhập lý do xóa mềm (giữ dấu vết trong DB):`);
    if(reason===null)return;
    if(!reason.trim())return setErr('Phải nhập lý do xóa, không được chỉ có dấu cách.');
    setDeletingChangeId(changeId);setErr('');
    try{await api.deleteChange(changeId,reason.trim());await load({preserveEntry:!!sel});if(editingId===changeId){setEditingId(null);setReview(null);setForm(freshForm());setCareTextAttempted(false)}}
    catch(e){setErr(e.message);alert(`Không xóa được ghi nhận: ${e.message}`)}
    finally{setDeletingChangeId(null)}
  }
  async function editToileting(x){
    const bowelInput=prompt('Tình trạng tiêu: Bình thường; Táo bón; Tiêu chảy; Khác',displayLabel('bowel',x.bowelStatus,''));if(bowelInput===null)return;
    const bowel=displayCode('bowel',bowelInput);if(!bowel)return setErr('Vui lòng nhập một tình trạng tiêu trong danh sách.');
    const urineInput=prompt('Tình trạng tiểu: Bình thường; Tiểu qua sonde; Tiểu qua ống tiểu; Tiểu qua tã; Tiểu ít; Không tiểu; Khác',displayLabel('urine',x.urineStatus,''));if(urineInput===null)return;
    const urine=displayCode('urine',urineInput);if(!urine)return setErr('Vui lòng nhập một tình trạng tiểu trong danh sách.');
    const detail=urine==='OTHER'?prompt('Mô tả tình trạng tiểu *',x.urineDetail||''):'';if(urine==='OTHER'&&detail===null)return;
    const note=prompt('Ghi chú tiêu / tiểu',x.note||'');if(note===null)return;let overrideReason='';
    if(d.shift.status!=='OPEN'){if(!isAdmin)return setErr('Ca đã ký bàn giao. Chỉ quản trị viên mới được sửa lịch sử tiêu/tiểu.');overrideReason=prompt('Lý do quản trị viên sửa dữ liệu sau bàn giao:')||'';if(!overrideReason.trim())return}
    try{await api.updateToileting(x.id,{bowelStatus:bowel,urineStatus:urine,urineDetail:detail||'',note,overrideReason});await load()}catch(e){setErr(e.message)}
  }
  async function delToileting(x){if(!isAdmin)return setErr('Chỉ quản trị viên được xóa lịch sử tiêu/tiểu.');const reason=prompt('Lý do quản trị viên xóa lịch sử tiêu/tiểu?');if(!reason)return;try{await api.deleteToileting(x.id,reason);await load()}catch(e){setErr(e.message)}}
  if(!d)return <section><p>Đang tải...</p>{err&&<div className="error">{err}</div>}</section>;
  const groupedHandover=(preview?.handoverItems||[]).reduce((acc,x)=>{(acc[x.residentId]??=[]).push(x);return acc},{})||{};
  return <section className={routeResidentId?'entry-route-page':''}>
    <header className="page-head"><div><h1>{shiftLabel(d.shift.shiftType)} • {d.shift.shiftDate}</h1><p>{d.shift.branchName} • {d.shift.areaName||'Toàn cơ sở'} • <b>{displayLabel('shiftStatus',d.shift.status)}</b></p><small className="shift-staff-summary"><b>Nhân sự trực:</b> {(d.shift.assignedStaff||[]).length?d.shift.assignedStaff.map(x=>`${x.fullName} (${x.employeeCode||x.username})`).join(', '):(d.shift.assignedStaffNames||[d.shift.assignedStaffName]).filter(Boolean).join(', ')||'Ca cũ chưa phân công'}</small><small className="shift-staff-summary"><b>Người ghi chính:</b> {d.shift.primaryRecorderName||d.shift.assignedStaffName||'Chưa chọn'}{d.shift.primaryRecorderCode?` (${d.shift.primaryRecorderCode})`:''}</small></div><div className="actions">{can('SHIFT.UPDATE')&&d.shift.status==='OPEN'&&!d.shift.lockedAt&&!d.shift.lockedBy&&!d.workAccess?.hasSignature&&!routeResidentId&&<button type="button" className="secondary" disabled={rosterSyncBusy||!!sel||saveBusy||listening||voiceProcessing} onClick={syncRoster}><CareIcon name="sync" size={19}/> {rosterSyncBusy?'Đang đồng bộ…':'Đồng bộ lại từ BCare'}</button>}<button className="secondary" onClick={()=>navigate('/shift-history')}>Xem báo cáo ca sáng / tối</button><button className="secondary" onClick={handover}>Bàn giao & ký</button>{canWrite&&d.shift.status==='OPEN'&&<button disabled={rosterSyncBusy} onClick={()=>navigate(`/shifts/${id}/entry`)}>+ Nhập nhanh</button>}</div></header>
    {d.workAccess&&<div className={d.workAccess.writable?'panel':'warn'} role="status"><b>{d.workAccess.message}</b>{d.workAccess.confirmedAt&&<p>Ký bàn giao: {d.workAccess.confirmedByName||'Nhân sự đã xác nhận'} · {new Date(d.workAccess.confirmedAt).toLocaleString('vi-VN')}</p>}{d.workAccess.canRepair&&<button type="button" onClick={async()=>{if(!confirm('Khôi phục ca này về OPEN? Hệ thống sẽ kiểm tra lại rằng chưa có dấu vết ký/nhận bàn giao.'))return;try{await api.repairUnconfirmedShift(id);await load()}catch(e){setErr(e.message)}}}>Quản trị viên: khôi phục ca chưa ký</button>}</div>}
    {err&&<div className="error">{err}</div>}
    {rosterSyncNotice?<div className="panel" role="status">{rosterSyncNotice}</div>:d.shift.bcareRosterSyncedAt&&<small className="sc-roster-sync-time">BCare: cập nhật lần cuối {new Date(d.shift.bcareRosterSyncedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</small>}
    <div className="stats stats-6">{[['roster',d.residents.length,'NCT trong ca',''],['residents',new Set(d.changes.map(x=>x.residentId)).size,'NCT có biến động',''],['entries',d.changes.length,'Lượt ghi nhận',''],['red',openRedCount,'Đỏ chưa xử lý','danger-stat'],['yellow',openYellowCount,'Vàng chưa xử lý','warning-stat'],['handover',d.changes.filter(x=>x.requiresHandover).length+(d.carriedForward||[]).filter(x=>x.requiresHandover).length,'Cần bàn giao','']].map(([filter,count,label,style])=><button type="button" key={filter} className={`stat stat-link ${style}`} onClick={()=>navigate(`/shifts/${id}/records/${filter}`)} aria-label={`Xem ${label}`}><b>{count}</b><span>{label}</span></button>)}</div>
    <div className="shift-toolbar"><input id="shift-search" autoFocus placeholder="Tìm tên NCT trong ca để nhập nhanh..." value={q} onChange={e=>setQ(e.target.value)}/><div className="shift-progress"><span><b>{recordedIds.size}/{d.residents.length}</b> NCT có ghi nhận trong ca ({coverage}%) · toàn ca</span><div><i style={{width:`${coverage}%`}}/></div></div><span>Bấm vào tên NCT → có thể bổ sung nhiều lần đo trong cùng ca.</span>{q.trim()&&<div className="sc-roster-search-summary" role="status">{filteredResidents.length} NCT · {visibleChanges.length} lượt mới <span className="sc-roster-search-pending"><CareIcon name="handover" size={16}/> {visibleCarry.length} tồn ca trước</span></div>}</div>
    <section className="panel sc-shift-journal" aria-labelledby="shift-journal-title">
      <div className="sc-shift-journal-heading"><div><h2 id="shift-journal-title"><CareIcon name="clipboard" size={25}/> Nhật ký biến động</h2><small>{q.trim()?visibleChanges.length+'/'+d.changes.length:d.changes.length} ghi nhận trong ca · Mới nhất trước</small></div>
        {visibleChanges.length>2&&<span className="sc-journal-scroll-hint">Cuộn dọc để xem thêm</span>}
      </div>
      <div className="sc-care-list shift-observation-scroll" tabIndex={0} role="region" aria-label="Nhật ký ghi nhận trong ca">
        {[...visibleChanges].sort((a,b)=>Date.parse(b.occurredAt||b.createdAt)-Date.parse(a.occurredAt||a.createdAt)).map(x=><CareRecordCard key={x.id} row={x} roster={d.residents} onOpen={row=>setRecordPreview({row,carried:false})}/>)}
        {!visibleChanges.length&&<div className="empty compact">{d.changes.length?'Không có biến động trong ca phù hợp tìm kiếm.':'Chưa có biến động được ghi trong ca.'}</div>}
      </div>
    </section>
    <div className="panel"><h3>Lịch đo đường huyết theo kế hoạch chăm sóc</h3><p>Chỉ bật cho NCT có kế hoạch theo dõi do nhân viên phụ trách xác nhận. Mặc định nhắc lại sau 7 ngày từ lần đo; trường hợp cần đo thường xuyên hơn phải theo kế hoạch riêng.</p><div className="cards">{glucoseSchedule.filter(x=>x.enabled).map(x=><div className="log-card" key={x.residentId}><b>{x.fullName}</b><span>{x.overdue?'Đến hạn đo':'Lần đo tiếp theo'}: {x.nextDueDate||'—'}</span><button className="secondary" type="button" disabled={d.shift.status!=='OPEN'||!canUpdate} onClick={()=>toggleGlucoseSchedule(x.residentId,false)}>Ngừng nhắc</button></div>)}{!glucoseSchedule.some(x=>x.enabled)&&<div className="empty compact">Chưa có lịch theo dõi đường huyết định kỳ.</div>}</div></div>
    {!!d.carriedForward?.length&&<div className="panel shift-carry-panel"><h2>Tồn từ ca trước ({q.trim()?visibleCarry.length+'/'+d.carriedForward.length:d.carriedForward.length} ghi nhận)</h2><p>Chưa hoàn tất, thuộc NCT trong ca này. Không cộng vào lượt ghi nhận mới; Đỏ/Vàng đếm mỗi NCT một lần, ưu tiên Đỏ.</p><div className="sc-care-list shift-carry-scroll" tabIndex={0} role="region" aria-label="Tồn từ ca trước">{visibleCarry.map(x=><CareRecordCard key={x.id} row={x} roster={d.residents} carried onOpen={row=>setRecordPreview({row,carried:true})}/>)}{!visibleCarry.length&&<div className="empty compact">Không có ghi nhận tồn phù hợp tìm kiếm.</div>}</div></div>}
    <div className="shift-roster-pagination-card"><div className="shift-roster-heading"><div><h3>Danh sách người cao tuổi</h3><small>Toàn bộ NCT trong ca · {filteredResidents.length} kết quả</small></div><label>Số NCT / trang <select value={residentPageSize} onChange={e=>setResidentPageSize(Number(e.target.value))}>{[10,15,25,50].map(n=><option key={n} value={n}>{n}</option>)}</select></label></div><div className="table-wrap shift-resident-table-wrap"><table className="shift-resident-table"><thead><tr><th>NCT</th><th>Vị trí</th><th>Ghi nhận</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{visibleResidents.map(r=>{const summary=recordSummary.get(String(r.residentId));return <tr key={r.id} className={canWrite&&r.bcareRosterState!=='RETAINED'?'clickable-row':''}><td onClick={()=>openEntry(r,'QUICK')} data-label="NCT"><div className="resident"><ResidentAvatar name={r.fullName} image={r.image} size="roster"/><div><b className="resident-link">{r.fullName}</b><small>{r.code}</small><ResidentRecordIcons summary={summary} onOpen={(row,carried)=>setRecordPreview({row,carried})}/></div></div></td><td data-label="Vị trí">{r.areaName} • {r.roomName} • {r.bedName}{r.bcareRosterState==='RETAINED'&&<small className="sc-roster-retained">Vị trí lịch sử · ngoài danh sách BCare</small>}</td><td data-label="Ghi nhận"><ResidentRecordCount summary={summary}/></td><td data-label="Trạng thái"><ResidentRecordStatus summary={summary} derivedStatus={r.derivedStatus}/></td><td data-label="Thao tác">{r.bcareRosterState==='RETAINED'?<span className="read-only-note">Giữ lịch sử</span>:canWrite&&d.shift.status==='OPEN'?<button className="resident-record-button" disabled={rosterSyncBusy} onClick={()=>openEntry(r,'QUICK')}>+ Ghi nhận</button>:<span className="read-only-note" title={d.workAccess?.message||'Kiểm tra quyền và trạng thái ca'}>{d.workAccess?.hasSignature?'Đã ký · chỉ xem':d.shift.status!=='OPEN'?'Ca đang khóa':'Chưa có quyền nhập'}</span>}</td></tr>})}</tbody></table></div>
    {!visibleResidents.length&&<div className="empty compact">Không tìm thấy NCT phù hợp.</div>}
    <nav className="shift-roster-pagination" aria-label="Phân trang danh sách NCT"><span role="status">Hiển thị <b>{filteredResidents.length?residentOffset+1:0}–{Math.min(residentOffset+residentPageSize,filteredResidents.length)}</b> / {filteredResidents.length} NCT</span><div className="shift-roster-page-buttons"><button type="button" aria-label="Trang trước" disabled={currentResidentPage===1} onClick={()=>setResidentPage(currentResidentPage-1)}>‹</button>{pageNumbers.map((n,i)=><span key={n} className="shift-roster-page-item">{i>0&&n-pageNumbers[i-1]>1&&<span className="shift-roster-ellipsis">…</span>}<button type="button" aria-label={`Trang ${n}`} aria-current={n===currentResidentPage?'page':undefined} onClick={()=>setResidentPage(n)}>{n}</button></span>)}<button type="button" aria-label="Trang sau" disabled={currentResidentPage===residentPageCount} onClick={()=>setResidentPage(currentResidentPage+1)}>›</button></div><small>Trang {currentResidentPage}/{residentPageCount}</small></nav></div>
    {recordPreview&&<CareRecordDrawer row={recordPreview.row} roster={d.residents} carried={recordPreview.carried} onClose={()=>setRecordPreview(null)}>
      {recordPreview.carried?<>
        <button type="button" className="secondary" disabled={!canWrite} onClick={()=>{const resident=d.residents.find(r=>String(r.residentId)===String(recordPreview.row.residentId));if(resident){setRecordPreview(null);openEntry(resident)}}}>Ghi nhận &amp; xem lịch sử NCT</button>
        {canUpdate&&d.workAccess?.canUpdate&&<button onClick={()=>{setRecordPreview(null);openResolution(recordPreview.row)}}>Chưa xử lý</button>}
      </>:<>
        {(recordPreview.row.attentionLevel||recordPreview.row.requiresHandover)&&recordPreview.row.attentionStatus!=='RESOLVED'&&recordPreview.row.followUpStatus!=='RESOLVED'&&canUpdate&&d.shift.status==='OPEN'&&<button onClick={()=>{setRecordPreview(null);openResolution(recordPreview.row)}}>Chưa xử lý</button>}
        {canUpdate&&d.shift.status==='OPEN'&&<button className="secondary" onClick={()=>{setRecordPreview(null);editChange(recordPreview.row)}}>Sửa ghi nhận</button>}
        {canDelete&&isAdmin&&<button className="danger" disabled={!!deletingChangeId} onClick={()=>{setRecordPreview(null);del(recordPreview.row.id)}}>Xóa ghi nhận</button>}
      </>}
    </CareRecordDrawer>}

    {d.changes.some(x=>x.woundImages?.length)&&<div className="panel wound-history"><h3>Ảnh vết loét / tổn thương da trong ca</h3>{d.changes.filter(x=>x.woundImages?.length).map(x=><div key={x.id}><b>{x.residentName}</b><small>{new Date(x.createdAt).toLocaleString('vi-VN')}</small><div className="wound-image-grid saved">{x.woundImages.map(image=><div className="saved-wound-image" key={image.id}><a href={image.dataUrl} target="_blank" rel="noreferrer"><img src={image.dataUrl} alt={`Ảnh vết loét ${x.residentName}`}/></a><small>Lưu đến {new Date(image.expiresAt).toLocaleDateString('vi-VN')}</small>{isAdmin&&<button type="button" className="danger compact-button" onClick={()=>deleteWoundImage(x,image)}>Xóa ảnh</button>}</div>)}</div></div>)}</div>}

    {sel&&<div className="modal"><div className="modal-card wide entry-modal">
      <div className="modal-head"><div className="sc-entry-person"><ResidentAvatar name={sel.fullName} image={sel.image} size="hero"/><div><h2>{editingId?'Sửa toàn bộ ghi nhận':'Ghi nhận chăm sóc'} — {sel.fullName}</h2><p>{sel.areaName} • {sel.roomName} • {sel.bedName}</p></div></div><button type="button" className="secondary" onClick={closeEntry}>{routeResidentId?'← Quay về ca trực':'Đóng'}</button></div>
      <div className="modal-body entry-modal-body">
        <div className="entry-tabs"><button disabled={!!editingId} className={form.entryMode==='QUICK'?'active':''} onClick={()=>{cancelVoice();setForm({...form,entryMode:'QUICK'})}}>Nhập nhanh</button><button className={form.entryMode==='FULL'?'active':''} onClick={()=>{cancelVoice();setForm({...form,entryMode:'FULL'})}}>Đầy đủ</button></div>
        <div className="entry-layout"><div className="entry-form">
          <div className="form-grid entry-grid"><label>Mức ưu tiên<select value={form.priority} onChange={e=>setForm({...form,priority:e.target.value})}>{levels.map(x=><option value={x[0]} key={x[0]}>{x[1]}</option>)}</select></label><label>Trạng thái NCT<select value={form.residentStatus} onChange={e=>setForm({...form,residentStatus:e.target.value})}>{residentStatuses.map(x=><option value={x[0]} key={x[0]}>{x[1]}</option>)}</select></label><label>Ngày giờ ghi nhận (giờ Việt Nam)<input type="datetime-local" required step="60" value={form.occurredAt} onChange={e=>setForm({...form,occurredAt:e.target.value})}/><small>Thời điểm thực hiện; thời gian lưu được hệ thống ghi riêng.</small></label></div>
          <fieldset className="vitals-fieldset"><legend>Nhóm ghi nhận (chọn nhiều, lưu một lần)</legend><div className="form-grid entry-grid sc-entry-categories">{categories.map(([code,label])=><label className={"check sc-category-choice "+(form.categoryCodes.includes(code)?"is-selected":"")} key={code}><input type="checkbox" checked={form.categoryCodes.includes(code)} onChange={e=>setForm(current=>{const categoryCodes=e.target.checked?[...current.categoryCodes,code]:current.categoryCodes.filter(x=>x!==code);return {...current,categoryCodes,category:categoryCodes[0]||''}})}/><span className={'sc-category-icon sc-event-'+categoryIcon[code]}><CareIcon name={categoryIcon[code]}/></span><span>{label}</span></label>)}</div></fieldset>
          <label>01 · Ghi nhận *<span className="voice-row"><textarea ref={contentRef} required maxLength={2000} aria-required="true" aria-invalid={careTextAttempted&&!!validateCareText(form).errors.content} className={careTextAttempted&&validateCareText(form).errors.content?'invalid':''} autoFocus placeholder="Ví dụ: hai bàn chân phù, ăn kém; hoặc trượt ngã đau vai phải..." value={form.content} onChange={e=>setForm({...form,content:e.target.value})}/><button type="button" aria-pressed={listening} disabled={voiceProcessing} className={`voice-button ${listening?'listening':''} ${voiceProcessing?'processing':''}`} onClick={startVoice}><CareIcon name="mic" size={23}/>{listening?'Dừng & kiểm tra':'Nhập bằng giọng nói'}</button></span><button type="button" className="secondary" disabled={!form.content.trim()||voiceProcessing||listening} onClick={()=>polishField('content')}><CareIcon name="spark" size={20}/> AI chỉnh câu từ ghi nhận</button>{careTextAttempted&&validateCareText(form).errors.content&&<small className="field-error" role="alert">{validateCareText(form).errors.content}</small>}{listening&&<small className="listening-hint">● {voiceLiveStatus||'Đang nghe…'} Tự dừng sau 30 giây.</small>}</label>
          <label>02 · Xử lý / hành động đã thực hiện *<textarea ref={interventionRef} required maxLength={2000} aria-required="true" aria-invalid={careTextAttempted&&!!validateCareText(form).errors.intervention} className={careTextAttempted&&validateCareText(form).errors.intervention?'invalid':''} placeholder="Ghi rõ việc đã thực hiện hoặc cách theo dõi đã thực hiện." value={form.intervention} onChange={e=>setForm({...form,intervention:e.target.value})}/><button type="button" className="secondary" disabled={!form.intervention.trim()||voiceProcessing||listening} onClick={()=>polishField('intervention')}><CareIcon name="spark" size={20}/> AI chỉnh câu từ xử lý</button>{careTextAttempted&&validateCareText(form).errors.intervention&&<small className="field-error" role="alert">{validateCareText(form).errors.intervention}</small>}</label>
          <fieldset className="vitals-fieldset"><legend><CareIcon name="health" size={20}/> Dấu hiệu sinh tồn — nhập số trực tiếp</legend><div className="vitals-grid"><label><span className="sc-vital-label"><CareIcon name="trend" size={20}/>Mạch (lần/phút)</span><input className={vitalErrors.pulse?'invalid':''} type="text" inputMode="numeric" pattern="[0-9]*" placeholder="20–250" value={form.pulse} onChange={numericChange(setForm,'pulse')}/>{vitalErrors.pulse&&<small className="field-error">{vitalErrors.pulse}</small>}</label><label><span className="sc-vital-label"><CareIcon name="temperature" size={20}/>Nhiệt độ (°C)</span><input className={vitalErrors.temperature?'invalid':''} type="text" inputMode="decimal" placeholder="30–45" value={form.temperature} onChange={numericChange(setForm,'temperature',{decimal:true,maxDecimals:1})}/>{vitalErrors.temperature&&<small className="field-error">{vitalErrors.temperature}</small>}</label><label><span className="sc-vital-label"><CareIcon name="pressure" size={20}/>Huyết áp (mmHg)</span><span className="bp-inputs"><input className={vitalErrors.bpSys?'invalid':''} type="text" inputMode="numeric" pattern="[0-9]*" placeholder="Tâm thu" value={form.bpSys} onChange={numericChange(setForm,'bpSys')}/><b>/</b><input className={vitalErrors.bpDia?'invalid':''} type="text" inputMode="numeric" pattern="[0-9]*" placeholder="Tâm trương" value={form.bpDia} onChange={numericChange(setForm,'bpDia')}/></span>{(vitalErrors.bpSys||vitalErrors.bpDia)&&<small className="field-error">{vitalErrors.bpSys||vitalErrors.bpDia}</small>}</label><label><span className="sc-vital-label"><CareIcon name="oxygen" size={20}/>SpO₂ (%)</span><input className={vitalErrors.spo2?'invalid':''} type="text" inputMode="numeric" pattern="[0-9]*" placeholder="1–100" value={form.spo2} onChange={numericChange(setForm,'spo2')}/>{vitalErrors.spo2&&<small className="field-error">{vitalErrors.spo2}</small>}</label><label><span className="sc-vital-label"><CareIcon name="lungs" size={20}/>Nhịp thở (lần/phút)</span><input className={vitalErrors.respiratoryRate?'invalid':''} type="text" inputMode="numeric" pattern="[0-9]*" placeholder="1–50" value={form.respiratoryRate} onChange={numericChange(setForm,'respiratoryRate')}/>{vitalErrors.respiratoryRate&&<small className="field-error">{vitalErrors.respiratoryRate}</small>}</label>{!editingId&&glucoseSchedule.some(x=>String(x.residentId)===String(sel?.residentId)&&!x.enabled)&&canUpdate&&<button type="button" className="secondary" onClick={()=>toggleGlucoseSchedule(sel.residentId,true)}>+ Theo dõi đường huyết hằng tuần</button>}<label><span className="sc-vital-label"><CareIcon name="drop" size={20}/>Đường huyết (mg/dL)</span><input className={vitalErrors.bloodGlucose?'invalid':''} type="text" inputMode="decimal" placeholder="VD: 168" value={form.bloodGlucose} onChange={numericChange(setForm,'bloodGlucose',{decimal:true,maxDecimals:1})}/>{vitalErrors.bloodGlucose&&<small className="field-error">{vitalErrors.bloodGlucose}</small>}</label></div><div className={`insulin-vitals-box ${form.insulinGiven?'active':''}`}><label className="check insulin-check"><input type="checkbox" checked={form.insulinGiven} onChange={e=>{const checked=e.target.checked;setErr('');setForm({...form,insulinGiven:checked,insulinOrderId:'',insulinDose:checked?form.insulinDose:''})}}/> Tiêm insulin</label>{form.insulinGiven&&<div className="insulin-inline-grid"><label>Liều insulin đã tiêm (IU) *<input autoFocus type="text" inputMode="decimal" placeholder="VD: 8" value={form.insulinDose} onChange={numericChange(setForm,'insulinDose',{decimal:true,maxDecimals:2})}/><small className="field-help">Insulin được ghi độc lập tại đây, không liên kết với phần Y khoa/y lệnh.</small></label></div>}</div><small className="field-help">Không đo thì để trống. Có thể ghi đường huyết và tiêm insulin ngay trong Nhập nhanh.</small></fieldset>
          {vitalAlerts.length>0&&<div className={`clinical-alert ${redAlerts.length?'RED':'YELLOW'}`}><div><b>{redAlerts.length?'CẢNH BÁO ĐỎ – CẦN XỬ LÝ NGAY':'CẢNH BÁO VÀNG – CẦN THEO DÕI'}</b><span>{vitalAlerts.map(x=>x.message).join(' • ')}</span></div>{redAlerts.length>0&&<div className="urgent-fields simplified"><label>Triệu chứng kèm theo (nếu có)<textarea placeholder="Ví dụ: khó thở, chóng mặt, lơ mơ..." value={form.urgentSymptoms} onChange={e=>setForm({...form,urgentSymptoms:e.target.value})}/></label><small className="urgent-help">Hành động xử trí chỉ nhập một lần ở ô “Xử lý / hành động đã thực hiện” phía trên.</small></div>}</div>}
          {form.entryMode==='FULL'&&<fieldset className="vitals-fieldset"><legend>Tiêu / tiểu</legend><div className="form-grid entry-grid"><label>Tiêu<select value={form.bowelStatus} onChange={e=>setForm({...form,bowelStatus:e.target.value})}><option value="NORMAL">Bình thường</option><option value="CONSTIPATION">Táo bón</option><option value="DIARRHEA">Tiêu chảy</option><option value="OTHER">Khác</option></select></label><label>Tiểu<select value={form.urineStatus} onChange={e=>setForm({...form,urineStatus:e.target.value,urineDetail:e.target.value==='OTHER'?form.urineDetail:''})}>{urineStatuses.map(x=><option value={x[0]} key={x[0]}>{x[1]}</option>)}</select></label></div>{form.urineStatus==='OTHER'&&<label>Mô tả tình trạng tiểu *<textarea value={form.urineDetail} onChange={e=>setForm({...form,urineDetail:e.target.value})}/></label>}<label>Ghi chú tiêu / tiểu<textarea value={form.note} onChange={e=>setForm({...form,note:e.target.value})}/></label><div className="resident-timeline"><h3>Lịch sử tiêu/tiểu trong ca ({residentToilets.length})</h3>{residentToilets.slice(0,6).map(x=><div className="timeline-item" key={x.id}><div className="timeline-item-head"><small>{new Date(x.createdAt).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'})}</small><span className="timeline-actions"><button type="button" className="secondary compact-button" disabled={!canUpdate} onClick={()=>editToileting(x)}>Sửa</button>{isAdmin&&<button type="button" className="danger compact-button" onClick={()=>delToileting(x)}>Xóa</button>}</span></div><p>Tiêu: {displayLabel('bowel',x.bowelStatus)} • Tiểu: {displayLabel('urine',x.urineStatus)}</p>{x.urineDetail&&<small>Mô tả tiểu: {x.urineDetail}</small>}{x.note&&<small>{x.note}</small>}</div>)}</div></fieldset>}
          {form.entryMode==='FULL'&&<fieldset className="vitals-fieldset wound-image-fieldset"><legend>Ảnh vết loét / tổn thương da</legend><label className="wound-upload-button">{imageBusy?'Đang nén ảnh…':'Chọn hoặc chụp ảnh'}<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple disabled={imageBusy||form.woundImages.length>=3} onChange={addWoundImages}/></label><small className="field-help">Tối đa 3 ảnh. Ảnh gốc tối đa 5 MB/ảnh; hệ thống tự thu nhỏ, nén dưới 800 KB và xóa dữ liệu ảnh sau 90 ngày.</small>{form.woundImages.length>0&&<div className="wound-image-grid">{form.woundImages.map((image,index)=><div className="wound-image-preview" key={`${image.name}-${index}`}><img src={image.dataUrl} alt={`Vết loét ${index+1}`}/><small>{Math.ceil(image.sizeBytes/1024)} KB</small><button type="button" className="danger compact-button" onClick={()=>removeWoundImage(index)}>Xóa ảnh</button></div>)}</div>}</fieldset>}
          <label className="check"><input type="checkbox" checked={form.requiresHandover} onChange={e=>setForm({...form,requiresHandover:e.target.checked})}/> Cần bàn giao ca sau</label>{form.requiresHandover&&<label>Ca sau cần biết/làm (không bắt buộc)<textarea value={form.followUp} onChange={e=>setForm({...form,followUp:e.target.value})}/></label>}
        </div><div role="complementary" className="resident-timeline entry-resident-history" aria-label="Lịch sử NCT liên ca">
          <header className="entry-history-head"><h3>Lịch sử của {sel.fullName}</h3><small>Đối chiếu khi ghi nhận · giờ Việt Nam</small><div className="entry-history-tabs"><button type="button" className={historyTab==='ALL'?'':'secondary'} onClick={()=>setHistoryTab('ALL')}>Liên ca</button><button type="button" className={historyTab==='CURRENT'?'':'secondary'} onClick={()=>setHistoryTab('CURRENT')}>Trong ca ({residentChanges.length})</button></div></header>
          <div className="entry-history-scroll" ref={historyPanelRef} tabIndex={0} role="region" aria-label="Các ghi nhận của NCT">
            {!!residentPending.length&&<section className="entry-history-pending"><h4>Chưa xong từ ca trước ({residentPending.length})</h4>{residentPending.map(x=><article className="timeline-item" key={x.id}><b>{x.attentionLevel==='RED'?'Đỏ':x.attentionLevel==='YELLOW'?'Vàng':'Việc bàn giao'} · {x.sourceShiftDate} · {shiftLabel(x.sourceShiftType)}</b><p>{x.content||'Chưa có nội dung'}</p>{x.followUp&&<small>Theo dõi tiếp: {x.followUp}</small>}{canUpdate&&<button type="button" className="secondary compact-button" onClick={()=>{openResolution(x)}}>Chưa xử lý</button>}</article>)}</section>}
            <h4>{historyTab==='CURRENT'?'Ghi nhận trong ca':'Diễn tiến các ca'}</h4>
            {(historyTab==='CURRENT'?residentChanges:history.items).map(x=><article className="timeline-item" key={x.id}>
              <div className="entry-history-meta"><span className={`priority ${x.priority||'LOW'}`}>{x.attentionLevel==='RED'?'Đỏ':x.attentionLevel==='YELLOW'?'Vàng':'Xanh'}</span><small>{new Date(x.occurredAt||x.createdAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</small></div>
              <small>{x.shiftId===id?'Ca đang ghi nhận':`Ca ${x.sourceShiftDate||''} · ${shiftLabel(x.sourceShiftType)}`}</small><p>{x.content||'Bản ghi cũ chưa có nội dung.'}</p>
              {x.intervention&&<small><b>Đã thực hiện:</b> {x.intervention}</small>}
              {x.vitals&&<small>{[['pulse','Mạch','lần/phút'],['temperature','Nhiệt độ','°C'],['bpSys','Huyết áp tâm thu','mmHg'],['bpDia','Huyết áp tâm trương','mmHg'],['spo2','SpO₂','%'],['respiratoryRate','Nhịp thở','lần/phút'],['bloodGlucose','Đường huyết','mg/dL'],['insulinDoseUnits','Insulin','IU']].filter(([key])=>x.vitals[key]!=null).map(([key,label,unit])=>`${label}: ${x.vitals[key]} ${unit}`).join(' · ')}</small>}
              {x.followUp&&<small><b>Theo dõi tiếp:</b> {x.followUp}</small>}
              {(x.attentionLevel||x.requiresHandover)&&(x.attentionStatus==='RESOLVED'||x.followUpStatus==='RESOLVED'?<small className="entry-history-status">✓ Đã xử lý</small>:canUpdate?<button type="button" className="secondary compact-button" onClick={()=>openResolution(x)}>Chưa xử lý</button>:<small className="entry-history-status">Chưa xử lý</small>)}
              {x.resolutionNote&&<small><b>Kết quả:</b> {x.resolutionNote} · {x.resolvedByName||'—'}{x.resolvedAt?` · ${new Date(x.resolvedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}`:''}</small>}
              <small>Người ghi: {x.createdByName||'—'}</small>
              {x.shiftId===id&&canDelete&&isAdmin&&<button type="button" className="danger compact-button" disabled={!!deletingChangeId} onClick={()=>del(x.id)}>Xóa ghi nhận</button>}
            </article>)}
            {historyTab==='ALL'&&history.loading&&<p role="status">Đang tải lịch sử…</p>}
            {historyTab==='ALL'&&history.error&&<div className="error" role="alert">{history.error}<button type="button" className="secondary compact-button" onClick={()=>loadResidentHistory(history.items.length?history.nextOffset||0:0)}>Thử lại</button></div>}
            {historyTab==='ALL'&&history.nextOffset!=null&&!history.error&&<button type="button" className="secondary" disabled={history.loading} onClick={()=>loadResidentHistory(history.nextOffset)}>Xem thêm 20 ghi nhận</button>}
            {historyTab==='ALL'&&!history.loading&&!history.error&&!history.items.length&&<div className="empty compact">Chưa có lịch sử ghi nhận.</div>}
            {historyTab==='CURRENT'&&!residentChanges.length&&<div className="empty compact">Chưa có ghi nhận mới trong ca. Việc tồn từ ca trước vẫn hiện phía trên.</div>}
          </div>
        </div></div>
      </div>
      <div className="modal-footer entry-modal-footer"><button type="button" disabled={saveBusy} onClick={()=>prepareSave(false)}>{editingId?'Kiểm tra & lưu sửa':'Kiểm tra & nhập tiếp'}</button><button type="button" className="secondary" disabled={saveBusy} onClick={()=>prepareSave(true)}>Kiểm tra & đóng</button></div>
    </div></div>}

    {resolveTarget&&<div className="modal review-modal"><div className="modal-card resolve-card"><div className="modal-head"><div><h2>Cập nhật xử lý — {resolveTarget.residentName}</h2><p>Nhập nội dung đã xử lý. Hệ thống tự lưu người và thời gian xác nhận.</p></div><button className="secondary" disabled={resolveBusy} onClick={()=>setResolveTarget(null)}>Đóng</button></div><div className={`clinical-alert ${resolveTarget.attentionLevel}`}><b>{resolveTarget.attentionLevel==='RED'?'CẢNH BÁO ĐỎ':resolveTarget.attentionLevel==='YELLOW'?'CẢNH BÁO VÀNG':'VIỆC BÀN GIAO'}</b><span>{resolveTarget.content}</span></div>{resolveError&&<div className="error" role="alert">{resolveError}</div>}<label>Đã xử lý gì? *<textarea maxLength={2000} autoFocus placeholder="Ví dụ: Đã đo lại, chỉ số ổn định; tiếp tục theo dõi." value={resolveNote} onChange={e=>setResolveNote(e.target.value)}/></label><div className="actions"><button disabled={resolveBusy||!resolveNote.trim()} onClick={resolveChange}>{resolveBusy?'Đang lưu…':'Xác nhận đã xử lý'}</button><button className="secondary" disabled={resolveBusy} onClick={()=>setResolveTarget(null)}>Quay lại</button></div></div></div>}


    {textReview&&<div className="modal review-modal"><div className="modal-card wide voice-review-modal"><div className="modal-head"><h2>✨ Kiểm tra câu từ đề xuất</h2><button type="button" className="secondary" onClick={()=>setTextReview(null)}>Đóng</button></div><div className="modal-body"><p><b>Bản gốc:</b> {textReview.original}</p><label>Bản đề xuất<textarea maxLength={2000} value={textReview.cleaned} onChange={e=>setTextReview({...textReview,cleaned:e.target.value})}/></label><small>{textReview.warning||('Chế độ: '+textReview.mode)} • Kiểm tra nội dung trước khi áp dụng.</small></div><div className="modal-footer"><button type="button" onClick={()=>{setForm(current=>({...current,[textReview.field]:textReview.cleaned}));setTextReview(null)}}>Áp dụng vào form</button><button type="button" className="secondary" onClick={()=>setTextReview(null)}>Giữ bản gốc</button></div></div></div>}
    {voiceReview&&<div className="modal review-modal"><div className="modal-card wide voice-review-modal"><div className="modal-head"><div><h2>Kiểm tra nội dung giọng nói</h2><p>AI chỉ làm sạch câu chữ; số liệu luôn cần người dùng kiểm tra trước khi áp dụng.</p></div><button type="button" className="secondary" onClick={discardVoice}>Đóng</button></div>
      <div className="modal-body voice-review-body">
        <div className="voice-compare"><div className="voice-transcript"><b>Bản nhận dạng gốc</b><p>“{voiceReview.transcript}”</p><small>{voiceReview.source==='external-stt'?'Bản chép lời STT • cần kiểm tra':'Độ tin cậy ước tính: '+Math.round((voiceReview.confidence||0)*100)+'%'}</small><button type="button" className="secondary" onClick={()=>chooseVoiceText(voiceReview.transcript)}>Dùng bản gốc</button></div><div className="voice-transcript cleaned"><b>Bản làm sạch đề xuất</b>{voiceReview.cleaning?<p>Đang kiểm tra câu chữ…</p>:<p>“{voiceReview.cleanedText||voiceReview.transcript}”</p>}{voiceReview.cleanWarning&&<small>{voiceReview.cleanWarning}</small>}<button type="button" disabled={voiceReview.cleaning} onClick={()=>chooseVoiceText(voiceReview.cleanedText||voiceReview.transcript)}>Dùng bản làm sạch</button></div></div>
        <label>Nội dung sẽ đưa vào form<textarea className="chosen-transcript" value={voiceReview.chosenText||voiceReview.transcript} onChange={e=>chooseVoiceText(e.target.value)}/><small className="field-help">Có thể sửa trực tiếp tại đây. Sau khi áp dụng, bạn vẫn còn bước “Kiểm tra trước khi lưu”.</small></label>
        <div className="form-grid voice-review-grid"><label>Mạch<input type="text" inputMode="numeric" pattern="[0-9]*" value={voiceReview.parsed.pulse} onChange={e=>setVoiceReview({...voiceReview,parsed:{...voiceReview.parsed,pulse:sanitizeNumericInput(e.target.value)}})}/></label><label>Nhiệt độ<input type="text" inputMode="decimal" value={voiceReview.parsed.temperature} onChange={e=>setVoiceReview({...voiceReview,parsed:{...voiceReview.parsed,temperature:sanitizeNumericInput(e.target.value,{decimal:true,maxDecimals:1})}})}/></label><label>HA tâm thu<input type="text" inputMode="numeric" pattern="[0-9]*" value={voiceReview.parsed.bpSys} onChange={e=>setVoiceReview({...voiceReview,parsed:{...voiceReview.parsed,bpSys:sanitizeNumericInput(e.target.value)}})}/></label><label>HA tâm trương<input type="text" inputMode="numeric" pattern="[0-9]*" value={voiceReview.parsed.bpDia} onChange={e=>setVoiceReview({...voiceReview,parsed:{...voiceReview.parsed,bpDia:sanitizeNumericInput(e.target.value)}})}/></label><label>SpO₂<input type="text" inputMode="numeric" pattern="[0-9]*" value={voiceReview.parsed.spo2} onChange={e=>setVoiceReview({...voiceReview,parsed:{...voiceReview.parsed,spo2:sanitizeNumericInput(e.target.value)}})}/></label><label>Nhịp thở<input type="text" inputMode="numeric" pattern="[0-9]*" value={voiceReview.parsed.respiratoryRate} onChange={e=>setVoiceReview({...voiceReview,parsed:{...voiceReview.parsed,respiratoryRate:sanitizeNumericInput(e.target.value)}})}/></label></div>
      </div>
      <div className="modal-footer voice-review-footer"><button type="button" onClick={applyVoice}>Áp dụng vào form</button><button type="button" className="secondary" onClick={discardVoice}>Hủy phần vừa nghe</button></div>
    </div></div>}

    {review&&<div className="modal review-modal"><div className="modal-card wide review-save-card"><div className="modal-head"><div><h2>Kiểm tra trước khi lưu</h2><p>Chưa gửi dữ liệu. Đọc lại thông tin của {sel?.fullName} trước khi xác nhận.</p></div><button type="button" className="secondary" onClick={()=>setReview(null)}>Quay lại sửa</button></div>
      <div className="modal-body review-save-body">{err&&<div className="error" role="alert">{err}</div>}<div className="review-grid"><div><small>Người cao tuổi</small><b>{sel?.fullName}</b><span>{sel?.areaName} • {sel?.roomName} • {sel?.bedName}</span></div><div><small>Thời điểm</small><b>{entryDate(form.occurredAt).toLocaleString('vi-VN')}</b><span>{form.categoryCodes.map(code=>displayLabel('category',code)).join(', ')} • {levels.find(x=>x[0]===form.priority)?.[1]}</span></div><div className="review-wide"><small>01 · Ghi nhận</small><p>{form.content}</p></div><div className="review-wide"><small>02 · Xử lý / hành động đã thực hiện</small><p>{form.intervention}</p></div><div className="review-wide"><small>Dấu hiệu sinh tồn</small><p>{[form.pulse&&`Mạch ${form.pulse} lần/phút`,form.temperature&&`Nhiệt độ ${form.temperature}°C`,form.bpSys&&form.bpDia&&`Huyết áp ${form.bpSys}/${form.bpDia} mmHg`,form.spo2&&`SpO₂ ${form.spo2}%`,form.respiratoryRate&&`Nhịp thở ${form.respiratoryRate} lần/phút`,form.bloodGlucose&&`Đường huyết ${form.bloodGlucose} mg/dL`].filter(Boolean).join(' • ')||'Không nhập chỉ số'}</p>{form.insulinGiven&&<p><b>Insulin:</b> {form.insulinDose} IU</p>}</div>{form.entryMode==='FULL'&&<><div><small>Tiêu</small><b>{bowelLabels[form.bowelStatus]}</b></div><div><small>Tiểu</small><b>{urineLabels[form.urineStatus]}</b><span>{form.urineDetail}</span></div><div className="review-wide"><small>Ghi chú tiêu/tiểu</small><p>{form.note||'Không có'}</p></div><div className="review-wide"><small>Ảnh vết loét</small><p>{form.woundImages.length} ảnh, tự xóa sau 90 ngày.</p></div></>}</div>
      {review.alerts?.length>0&&<div className={`clinical-alert ${review.alerts.some(x=>x.level==='RED')?'RED':'YELLOW'}`}><b>{review.alerts.some(x=>x.level==='RED')?'CẢNH BÁO ĐỎ':'CẢNH BÁO VÀNG'}</b><span>{review.alerts.map(x=>x.message).join(' • ')}</span>{review.alerts.some(x=>x.level==='RED')&&<small>Ghi nhận cảnh báo Đỏ{form.intervention?` • Xử lý: ${form.intervention}`:''}{form.urgentSymptoms?` • Triệu chứng: ${form.urgentSymptoms}`:''}</small>}</div>}
      <div className="confirm-note">Bấm “Xác nhận lưu” mới ghi dữ liệu vào hệ thống.</div></div><div className="modal-footer review-save-footer"><button type="button" disabled={saveBusy} onClick={save}>{saveBusy?'Đang lưu...':'Xác nhận lưu'}</button><button type="button" className="secondary" disabled={saveBusy} onClick={()=>setReview(null)}>Quay lại chỉnh sửa</button></div>
    </div></div>}

    {preview&&<div className="modal handover-overlay"><div className="modal-card wide handover-modal"><div className="modal-head"><div><h2>Sổ bàn giao ca</h2><p>{shiftLabel(preview.shift.shiftType)} • {preview.shift.shiftDate} • {preview.shift.branchName}</p></div><button className="secondary" onClick={()=>setPreview(null)}>Đóng</button></div>
      <div className="stats"><div className="stat"><b>{preview.summary.totalResidents}</b><span>Tổng NCT</span></div><div className="stat danger-stat"><b>{preview.summary.openRed||0}</b><span>Đỏ chưa xử lý</span></div><div className="stat warning-stat"><b>{preview.summary.openYellow||0}</b><span>Vàng chưa xử lý</span></div><div className="stat"><b>{preview.summary.requiresHandover}</b><span>Cần bàn giao</span></div><div className="stat"><b>{preview.summary.toiletingAbnormal}</b><span>Tiêu/tiểu cần lưu ý</span></div></div>
      {!!preview.carriedForward?.length&&<div className="panel"><h3>Tồn từ ca trước: {preview.carriedForward.length} ghi nhận</h3><p>Các số tổng phía trên chỉ tính phát sinh trong ca. Việc tồn dưới đây vẫn được theo dõi riêng đến khi hoàn tất.</p>{preview.carriedForward.map(x=><div key={x.id}><b>{x.residentName} · {x.sourceShiftDate}</b><p>{x.content}{x.followUp?` — ${x.followUp}`:''}</p></div>)}</div>}
      <div className="handover-groups">{Object.entries(groupedHandover).map(([rid,rows])=><div className="handover-group" key={rid}><h3>{rows[0].residentName}</h3>{rows.map(x=><div key={x.id}><b>{x.content}</b><span>{x.followUp?`Việc ca sau: ${x.followUp}`:`Cảnh báo ${displayLabel('alert',x.attentionLevel)} chưa xử lý — ca sau tiếp tục theo dõi và cập nhật kết quả.`}</span></div>)}</div>)}{!Object.keys(groupedHandover).length&&<div className="empty compact">Không có mục bắt buộc chuyển ca.</div>}</div>
      {(preview.toileting||[]).length>0&&<div className="panel inner"><h3>Tiêu / tiểu cần lưu ý</h3>{preview.toileting.map(x=><div className="bar-row" key={x.id}><span>{x.residentName}: {displayLabel('bowel',x.bowelStatus)} / {displayLabel('urine',x.urineStatus)}</span><small>{[x.urineDetail,x.note].filter(Boolean).join(' • ')}</small></div>)}</div>}
      <div className="signature-box"><h3>Xác nhận tập thể nhân sự trực ca</h3><p>Danh sách nhân sự được chọn sẵn theo phân công ca. Kiểm tra lại trước khi xác nhận bàn giao. Hệ thống lưu cụ thể họ tên, mã nhân viên và tài khoản xác nhận để truy vết; không yêu cầu từng người ký chi tiết riêng hoặc nhập mật khẩu.</p>{preview.handover?.confirmedAt?<><div className="success-sign">✓ Đã giao bởi <b>{preview.handover.confirmedByName}</b> lúc {new Date(preview.handover.confirmedAt).toLocaleString('vi-VN')}</div><div className="handover-participant-result">{(preview.handover.participants||[]).map(person=><span key={person.userId}>✓ {person.fullName} ({person.employeeCode||person.username})</span>)}</div></>:canSign?<><div className="handover-participants">{(preview.assignedStaff||preview.shift.assignedStaff||[]).map(person=><label className={`staff-option ${signature.participantIds.includes(person.id)?'selected':''}`} key={person.id}><input type="checkbox" checked={signature.participantIds.includes(person.id)} onChange={()=>toggleParticipant(person.id)}/><span><b>{person.fullName}</b><small>Mã NV: {person.employeeCode||person.username}</small></span></label>)}</div><small className="field-help">Đã xác nhận {signature.participantIds.length}/{(preview.assignedStaff||preview.shift.assignedStaff||[]).length} nhân sự.</small><label>Ghi chú bàn giao<textarea value={signature.note} onChange={e=>setSignature({...signature,note:e.target.value})}/></label><label className="check"><input type="checkbox" checked={signature.confirm} onChange={e=>setSignature({...signature,confirm:e.target.checked})}/> Tôi xác nhận danh sách trên là những người trực ca và nội dung bàn giao đã được rà soát.</label><button disabled={signature.participantIds.length!==(preview.assignedStaff||preview.shift.assignedStaff||[]).length} onClick={confirm}>Xác nhận bàn giao & khóa ca</button></>:<div className="read-only-note">Tài khoản này chỉ xem, không được ký bàn giao.</div>}</div>
      {preview.handover?.confirmedAt&&<div className="signature-box"><h3>Xác nhận nhận bàn giao</h3>{preview.handover?.receivedAt?<div className="success-sign">✓ Đã nhận bởi <b>{preview.handover.receivedByName}</b> lúc {new Date(preview.handover.receivedAt).toLocaleString('vi-VN')}</div>:canReceive?<><label className="check"><input type="checkbox" checked={receiveSig.confirm} onChange={e=>setReceiveSig({...receiveSig,confirm:e.target.checked})}/> Tôi đã xem và nhận nội dung bàn giao của ca trước.</label><button onClick={receive}>Xác nhận đã nhận ca</button></>:<div className="read-only-note">Chưa có người xác nhận nhận ca.</div>}</div>}
    </div></div>}
  </section>
}
