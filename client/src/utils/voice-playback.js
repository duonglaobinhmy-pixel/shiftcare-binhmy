// Keep medical text on the device: never select a remote or unknown-service voice.
export function findVietnameseVoice(voices=[]){
  return voices.find(v=>v.localService===true&&/^vi(?:-|_|$)/i.test(v.lang||''))||null;
}
export function createVoicePlayback({onState,onError,env=globalThis}){
  let generation=0;
  const synth=env.speechSynthesis;
  function stop(){generation++;synth?.cancel();onState(null)}
  function speak(text,id,profile={},callbacks={}){
    stop();onError('');
    const failed=message=>{onError(message);callbacks.onError?.(message)};
    const voice=findVietnameseVoice(synth?.getVoices?.()||[]);
    if(!voice||!env.SpeechSynthesisUtterance){failed('Chưa có giọng tiếng Việt trên thiết bị. Hãy tải giọng Tiếng Việt trong cài đặt đọc văn bản của iPad hoặc hệ điều hành.');return}
    const input=String(text||'').trim();
    if(!input){failed('Không có câu trả lời để đọc.');return}
    const token=generation;
    // Short utterances avoid long-report stalls on tablet browsers.
    const chunks=input.match(/.{1,260}(?:\s|$)|\S{1,260}/gs)||[input];
    onState(id);
    function next(index){
      if(token!==generation)return;
      if(index>=chunks.length){onState(null);callbacks.onEnd?.();return}
      const u=new env.SpeechSynthesisUtterance(chunks[index]);u.voice=voice;u.lang=voice.lang;u.rate=Number(profile.ttsRate)||.95;u.pitch=Number(profile.ttsPitch)||1;
      let settled=false;
      u.onend=()=>{if(settled)return;settled=true;next(index+1)};
      u.onerror=()=>{if(!settled&&token===generation){settled=true;stop();failed('Thiết bị không phát được giọng đọc. Hãy bấm Nghe lại.')}};
      try{synth.speak(u)}catch{stop();failed('Thiết bị không phát được giọng đọc.')}
    }
    next(0);
  }
  return {speak,stop};
}
