import {monitorMicrophone} from './voice-activity.js';
import {makeRecorder,stopMicrophone,asAudioPayload} from './voice-recording.js';

// Each session owns its recognizer/recorder, stream, timers and abort signal.
// Cancel invalidates the session before releasing devices; late events cannot touch a new draft.
export function createVoiceSession({onState,onText,onError,transcribe,env=globalThis}){
  let current=null,callContext=null;
  const set=(s,state)=>{if(current===s){s.state=state;onState(state)}};
  function dispose(s){
    clearTimeout(s.timer);clearTimeout(s.silenceTimer);clearTimeout(s.waitTimer);s.monitor?.close();s.abort.abort();
    if(s.recognition){s.recognition.onresult=s.recognition.onerror=s.recognition.onend=s.recognition.onspeechstart=s.recognition.onspeechend=null;try{s.recognition.abort()}catch{}}
    if(s.recorder){s.recorder.ondataavailable=s.recorder.onerror=s.recorder.onstop=null;try{if(s.recorder.state!=='inactive')s.recorder.stop()}catch{}}
    stopMicrophone(s.stream);
  }
  function finish(s,text,error){
    if(current!==s)return;
    current=null;dispose(s);onState('idle');
    if(error){if(s.autoStop)cancel();onError(error);}
    else if(String(text||'').trim())onText(String(text).trim(),{source:s.mode==='external'?'external-stt':'browser-speech',confidence:s.confidence||0});
    else onError('Chưa nhận được lời nói. Hãy thử lại.');
  }
  function cancel(){
    if(current){const s=current;current=null;dispose(s);onState('idle')}
    if(callContext){try{callContext.close()?.catch(()=>{})}catch{}callContext=null}
  }
  function stop(){
    const s=current;if(!s||s.state!=='recording')return;
    clearTimeout(s.timer);clearTimeout(s.silenceTimer);clearTimeout(s.waitTimer);s.monitor?.close();set(s,'processing');
    s.timer=setTimeout(()=>{const text=s.autoStop?s.finalText:s.text;finish(s,text,text?'':'Không hoàn tất được mic. Hãy thử lại.')},4000);
    try{s.recognition?s.recognition.stop():s.recorder.stop()}catch{finish(s,'','Không dừng được mic. Hãy thử lại.')}
  }
  async function start(mode='browser',{autoStop=false}={}){
    if(current)return;
    const s={state:'starting',mode,autoStop,abort:new AbortController(),text:'',finalText:'',chunks:[]};current=s;onError('');onState('starting');
    try{
      if(mode==='external'){
        if(!env.navigator?.mediaDevices?.getUserMedia||!env.MediaRecorder)throw new Error('Thiết bị không hỗ trợ micro ghi âm. Dùng HTTPS và cho phép micro.');
        // Unlock Web Audio inside the initial call gesture, keep it for later turns.
        // No stream is attached between turns; stop/cancel closes the context.
        if(autoStop&&!callContext){
          const Context=env.AudioContext||env.webkitAudioContext;
          if(!Context)throw Error('Thiết bị không hỗ trợ tự nhận biết anh/chị đã nói xong.');
          callContext=new Context();
          if(callContext.state==='suspended')callContext.resume()?.catch(()=>{});
        }
        const stream=await env.navigator.mediaDevices.getUserMedia({audio:autoStop?{echoCancellation:true,noiseSuppression:true,autoGainControl:true}:true});
        if(current!==s){stopMicrophone(stream);return}
        s.stream=stream;s.recorder=makeRecorder(stream,env.MediaRecorder);
        s.recorder.ondataavailable=e=>{if(current===s&&e.data?.size)s.chunks.push(e.data)};
        s.recorder.onerror=()=>finish(s,'','Không ghi âm được. Hãy thử lại.');
        s.recorder.onstop=async()=>{
          if(current!==s)return;
          if(autoStop&&s.state!=='processing'){finish(s,'','Micro đã bị gián đoạn. Bấm gọi lại để tiếp tục.');return}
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
        if(autoStop){
          const monitor=await monitorMicrophone(stream,{env,context:callContext,signal:s.abort.signal,onFinish:()=>{if(current===s)stop()},onEmpty:()=>finish(s,'','Không nghe thấy câu hỏi. Cuộc trò chuyện đã dừng; bấm Gọi trợ lý để tiếp tục.')});
          if(current!==s||s.state!=='recording'){monitor.close();return}
          s.monitor=monitor;
        }
      }else{
        const Recognition=env.SpeechRecognition||env.webkitSpeechRecognition;
        if(!Recognition)throw new Error('Trình duyệt chưa hỗ trợ nhận dạng. Admin có thể cấu hình STT máy chủ.');
        const rec=s.recognition=new Recognition();rec.lang='vi-VN';rec.continuous=false;rec.interimResults=true;
        rec.onresult=e=>{if(current===s){const results=Array.from(e.results);s.text=results.map(r=>r[0]?.transcript||'').join(' ').trim();s.finalText=results.filter(r=>r.isFinal).map(r=>r[0]?.transcript||'').join(' ').trim();s.confidence=Math.max(0,...Array.from(e.results).map(r=>Number(r[0]?.confidence)||0))}};
        if(autoStop){
          rec.onspeechstart=()=>{if(current===s){clearTimeout(s.waitTimer);clearTimeout(s.silenceTimer)}};
          rec.onspeechend=()=>{if(current===s){clearTimeout(s.silenceTimer);s.silenceTimer=setTimeout(()=>{if(current===s)stop()},1500)}};
          s.waitTimer=setTimeout(()=>finish(s,'','Không nghe thấy câu hỏi. Bấm Gọi trợ lý để tiếp tục.'),12000);
        }
        rec.onend=()=>finish(s,autoStop?s.finalText:s.text);
        rec.onerror=e=>finish(s,'',e.error==='not-allowed'?'Micro chưa được cấp quyền. Kiểm tra cài đặt Safari/iPad.':e.error==='no-speech'?'Chưa nghe thấy giọng nói. Hãy thử lại.':'Nhận dạng giọng nói chưa sẵn sàng. Thử lại hoặc chọn STT máy chủ.');
        rec.start();set(s,'recording');
      }
      if(current!==s)return;
      s.timer=setTimeout(()=>{if(current!==s)return;if(autoStop&&mode==='external'&&!s.monitor?.hasSpeech())finish(s,'','Không nhận được câu hỏi rõ. Hãy thử lại.');else stop()},30000);
    }catch(e){finish(s,'',e.name==='NotAllowedError'?'Micro chưa được cấp quyền.':e.message)}
  }
  return {start,stop,cancel};
}
