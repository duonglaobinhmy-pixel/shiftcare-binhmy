// Lightweight local level-based endpoint detection, not a cloud microphone stream.
// Sustained voice triggers a turn; a quiet tail ends it. Never submit a silent turn.
export function createVoiceActivity({silenceMs=1500,initialWaitMs=12000,minVoiceMs=240,threshold=.018,startedAt=0}={}){
  let voicedAt=null,lastVoice=null,speech=false;
  return {
    sample(level,now){
      if(level>=threshold){
        if(voicedAt===null)voicedAt=now;
        lastVoice=now;
        if(now-voicedAt>=minVoiceMs)speech=true;
      }else if(!speech)voicedAt=null;
      if(speech&&lastVoice!==null&&now-lastVoice>=silenceMs)return 'finish';
      if(!speech&&now-startedAt>=initialWaitMs)return 'empty';
      return 'listen';
    },
    hasSpeech(){return speech}
  }
}
export async function monitorMicrophone(stream,{onFinish,onEmpty,signal,context,env=globalThis}){
  const Context=env.AudioContext||env.webkitAudioContext;
  if(!context&&!Context)throw Error('Thiết bị không hỗ trợ tự nhận biết anh/chị đã nói xong. Hãy sử dụng nhận dạng trình duyệt hoặc nhập chữ.');
  const ctx=context||new Context();let source,analyser,timer,closed=false,resumeTimer;
  const abort=()=>close();
  const close=()=>{if(closed)return;closed=true;clearInterval(timer);signal?.removeEventListener('abort',abort);try{source?.disconnect();analyser?.disconnect()}catch{}if(!context){try{ctx.close()?.catch(()=>{})}catch{}}};
  try{
    if(signal?.aborted)throw Error('Đã dừng micro.');
    signal?.addEventListener('abort',abort,{once:true});
    if(ctx.state==='suspended'){
      try{await Promise.race([ctx.resume(),new Promise((_,reject)=>{resumeTimer=setTimeout(()=>reject(Error('Không kích hoạt được mic tự động trên thiết bị.')),3000)})])}finally{clearTimeout(resumeTimer)}
    }
    if(closed)throw Error('Đã dừng micro.');
    if(ctx.state!=='running')throw Error('Không mở được bộ nhận biết giọng nói. Hãy kiểm tra quyền micro.');
    source=ctx.createMediaStreamSource(stream);analyser=ctx.createAnalyser();analyser.fftSize=1024;
    source.connect(analyser);
    const buffer=new Float32Array(analyser.fftSize),fallback=new Uint8Array(analyser.fftSize);
    const detector=createVoiceActivity({startedAt:Date.now()});
    timer=setInterval(()=>{
      if(closed)return;
      if(analyser.getFloatTimeDomainData)analyser.getFloatTimeDomainData(buffer);
      else {analyser.getByteTimeDomainData(fallback);for(let i=0;i<fallback.length;i++)buffer[i]=(fallback[i]-128)/128;}
      let sum=0;for(const v of buffer)sum+=v*v;
      const state=detector.sample(Math.sqrt(sum/buffer.length),Date.now());
      if(state==='finish'){close();onFinish()}
      else if(state==='empty'){close();onEmpty()}
    },60);
    return {close,hasSpeech:detector.hasSpeech};
  }catch(error){close();throw error}
}
