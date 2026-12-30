import {makeRecorder,stopMicrophone,asAudioPayload} from './voice-recording.js';

// Each session owns its recognizer/recorder, stream, timers and abort signal.
// Cancel invalidates the session before releasing devices; late events cannot touch a new draft.
export function createVoiceSession({onState,onText,onError,transcribe,env=globalThis}){
  let current=null;
  const set=(s,state)=>{if(current===s){s.state=state;onState(state)}};
  function dispose(s){
    clearTimeout(s.timer);s.abort.abort();
    if(s.recognition){s.recognition.onresult=s.recognition.onerror=s.recognition.onend=null;try{s.recognition.abort()}catch{}}
    if(s.recorder){s.recorder.ondataavailable=s.recorder.onerror=s.recorder.onstop=null;try{if(s.recorder.state!=='inactive')s.recorder.stop()}catch{}}
    stopMicrophone(s.stream);
  }
  function finish(s,text,error){
    if(current!==s)return;
    current=null;dispose(s);onState('idle');
    if(error)onError(error);
    else if(String(text||'').trim())onText(String(text).trim(),{source:s.mode==='external'?'external-stt':'browser-speech',confidence:s.confidence||0});
    else onError('Chưa nhận được lời nói. Hãy thử lại.');
  }
  function cancel(){if(!current)return;const s=current;current=null;dispose(s);onState('idle')}
  function stop(){
    const s=current;if(!s||s.state!=='recording')return;
    clearTimeout(s.timer);set(s,'processing');
    s.timer=setTimeout(()=>finish(s,s.text,s.text?'':'Không hoàn tất được mic. Hãy thử lại.'),4000);
    try{s.recognition?s.recognition.stop():s.recorder.stop()}catch{finish(s,'','Không dừng được mic. Hãy thử lại.')}
  }
  async function start(mode='browser'){
    if(current)return;
    const s={state:'starting',mode,abort:new AbortController(),text:'',chunks:[]};current=s;onError('');onState('starting');
    try{
      if(mode==='external'){
        if(!env.navigator?.mediaDevices?.getUserMedia||!env.MediaRecorder)throw new Error('Thiết bị không hỗ trợ micro ghi âm. Dùng HTTPS và cho phép micro.');
        const stream=await env.navigator.mediaDevices.getUserMedia({audio:true});
        if(current!==s){stopMicrophone(stream);return}
        s.stream=stream;s.recorder=makeRecorder(stream,env.MediaRecorder);
        s.recorder.ondataavailable=e=>{if(current===s&&e.data?.size)s.chunks.push(e.data)};
        s.recorder.onerror=()=>finish(s,'','Không ghi âm được. Hãy thử lại.');
        s.recorder.onstop=async()=>{
          if(current!==s)return;
          clearTimeout(s.timer);stopMicrophone(s.stream);set(s,'processing');
          s.timer=setTimeout(()=>finish(s,'','Dịch vụ chép lời quá thời gian.'),60000);
          try{
            const p=await asAudioPayload(s.chunks,s.recorder.mimeType);
            if(current!==s)return;
            const r=await transcribe(p.base64,p.mimeType,s.abort.signal);
            finish(s,r?.data?.transcript);
          }catch(e){finish(s,'',e.message||'Không chép lời được.')}
        };
        s.recorder.start();set(s,'recording');
      }else{
        const Recognition=env.SpeechRecognition||env.webkitSpeechRecognition;
        if(!Recognition)throw new Error('Trình duyệt chưa hỗ trợ nhận dạng. Admin có thể cấu hình STT máy chủ.');
        const rec=s.recognition=new Recognition();rec.lang='vi-VN';rec.continuous=false;rec.interimResults=true;
        rec.onresult=e=>{if(current===s){s.text=Array.from(e.results).map(r=>r[0]?.transcript||'').join(' ').trim();s.confidence=Math.max(0,...Array.from(e.results).map(r=>Number(r[0]?.confidence)||0))}};
        rec.onend=()=>finish(s,s.text);
        rec.onerror=e=>finish(s,'',e.error==='not-allowed'?'Micro chưa được cấp quyền. Kiểm tra cài đặt Safari/iPad.':e.error==='no-speech'?'Chưa nghe thấy giọng nói. Hãy thử lại.':'Nhận dạng giọng nói chưa sẵn sàng. Thử lại hoặc chọn STT máy chủ.');
        rec.start();set(s,'recording');
      }
      s.timer=setTimeout(stop,30000);
    }catch(e){finish(s,'',e.name==='NotAllowedError'?'Micro chưa được cấp quyền.':e.message)}
  }
  return {start,stop,cancel};
}
