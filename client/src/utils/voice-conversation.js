export function createVoiceConversation({listen,cancelInput,send,speak,stopPlayback,onState,onError,canContinue=()=>true,delayMs=350}){
  let state='idle',generation=0,pending=null,timer,requestTimer,playbackTimer,mode;
  const set=next=>{state=next;onState(next)};
  function stop(){
    if(state==='idle')return;
    generation++;clearTimeout(timer);clearTimeout(requestTimer);clearTimeout(playbackTimer);pending?.abort();pending=null;
    set('idle');cancelInput();stopPlayback();
  }
  function fail(error){if(state==='idle')return;stop();onError(String(error?.message||error||'Cuộc trò chuyện đã dừng.'))}
  function startListening(token){
    if(token!==generation||state==='idle')return;
    if(!canContinue()){stop();return}
    set('listening');
    try{Promise.resolve(listen(mode)).catch(e=>{if(token===generation)fail(e)})}catch(e){fail(e)}
  }
  function start(nextMode){
    if(state!=='idle'||!canContinue())return false;
    mode=nextMode;const token=++generation;
    set('starting');startListening(token);return true;
  }
  async function receive(text){
    if(state!=='listening')return;
    const question=String(text||'').trim();
    if(!question)return fail('Không nghe rõ câu hỏi.');
    if(!canContinue()){stop();return}
    const token=generation,controller=new AbortController();pending=controller;
    set('thinking');
    const timeout=requestTimer=setTimeout(()=>{if(token===generation&&state==='thinking')fail('Trợ lý phản hồi quá lâu. Bấm gọi lại khi sẵn sàng.')},90000);
    try{
      const answer=await send(question,controller.signal);
      if(token!==generation||controller.signal.aborted)return;
      clearTimeout(timeout);pending=null;
      if(!canContinue()){stop();return}
      if(!String(answer||'').trim())return fail('Trợ lý chưa có câu trả lời.');
      set('speaking');
      playbackTimer=setTimeout(()=>{if(token===generation&&state==='speaking')fail('Giọng đọc phản hồi quá lâu. Bấm gọi lại khi sẵn sàng.')},300000);
      speak(answer,{
        onEnd:()=>{
          if(token!==generation||state!=='speaking')return;
          clearTimeout(playbackTimer);set('waiting');timer=setTimeout(()=>startListening(token),delayMs);
        },
        onError:e=>{if(token===generation)fail(e)}
      });
    }catch(error){if(token===generation&&!controller.signal.aborted)fail(error)}
    finally{clearTimeout(timeout)}
  }
  return {start,receive,stop,fail,get state(){return state},get active(){return state!=='idle'}};
}
