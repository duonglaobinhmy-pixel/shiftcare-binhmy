import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceSession} from '../../client/src/utils/voice-session.js';
import {createVoicePlayback,findVietnameseVoice} from '../../client/src/utils/voice-playback.js';
class Recognition{
  static instances=[];
  constructor(){Recognition.instances.push(this)}
  start(){}
  stop(){this.onend?.()}
  abort(){this.onend?.()}
  result(text){this.onresult?.({results:[[{transcript:text,confidence:.9}]]})}
}
test('recognize, stop, cancel, restart on same resident: stale events cannot change new draft',async()=>{
  const states=[],texts=[],errors=[];
  const v=createVoiceSession({env:{SpeechRecognition:Recognition},onState:s=>states.push(s),onText:s=>texts.push(s),onError:e=>errors.push(e)});
  await v.start();const first=Recognition.instances.at(-1);const stale=first.onend;
  first.result('lần một');v.stop();
  await v.start();const second=Recognition.instances.at(-1);
  second.result('lần hai');stale();v.cancel();
  await v.start();const third=Recognition.instances.at(-1);
  third.result('lần ba');v.stop();
  assert.deepEqual(texts,['lần một','lần ba']);
  assert.equal(states.at(-1),'idle');assert.notEqual(first,third);
});
test('mic permission rejection releases session and allows immediate retry',async()=>{
  let retry=false;const errors=[],states=[];
  class Denied extends Recognition{start(){if(!retry)throw Error('permission denied')}}
  const v=createVoiceSession({env:{SpeechRecognition:Denied},onState:s=>states.push(s),onText:()=>{},onError:e=>errors.push(e)});
  await v.start();assert.match(errors.at(-1),/permission denied/);assert.equal(states.at(-1),'idle');
  retry=true;await v.start();assert.equal(states.at(-1),'recording');v.cancel();
});
test('cancelling while microphone permission is pending stops late tracks',async()=>{
  let resolve,stopped=0;const states=[];
  const v=createVoiceSession({env:{navigator:{mediaDevices:{getUserMedia:()=>new Promise(r=>{resolve=r})}},MediaRecorder:class{}},onState:s=>states.push(s),onText:()=>assert.fail(),onError:()=>{}});
  const start=v.start('external');v.cancel();resolve({getTracks:()=>[{stop(){stopped++}}]});await start;
  assert.equal(stopped,1);assert.equal(states.at(-1),'idle');
});
test('only Vietnamese local voice is chosen; stopped utterance cannot resume a new playback',()=>{
  const local={lang:'vi-VN',localService:true},remote={lang:'vi-VN',localService:false};
  assert.equal(findVietnameseVoice([remote,{lang:'en-US',localService:true},local]),local);
  assert.equal(findVietnameseVoice([remote]),null);
  const utterances=[],states=[];
  const env={speechSynthesis:{getVoices:()=>[local],cancel(){},speak:u=>utterances.push(u)},SpeechSynthesisUtterance:class{constructor(t){this.text=t}}};
  const p=createVoicePlayback({env,onState:s=>states.push(s),onError:()=>{}});
  p.speak('Một báo cáo.',1);const old=utterances[0];p.stop();p.speak('Báo cáo khác.',2);old.onend();
  assert.equal(states.at(-1),2);utterances.at(-1).onend();assert.equal(states.at(-1),null);
});

test('external recorder stop and re-record, late STT result after cancel is ignored',async()=>{
  const previous=globalThis.FileReader;
  globalThis.FileReader=class{readAsDataURL(){this.result='data:audio/mp4;base64,Zml4dHVyZQ==';queueMicrotask(()=>this.onload())}};
  let stopped=0,recorders=[],resolveFirst;
  class Recorder{
    static isTypeSupported(t){return t==='audio/mp4'}
    constructor(_stream,opts){this.mimeType=opts.mimeType;this.state='inactive';recorders.push(this)}
    start(){this.state='recording'}
    stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['a'.repeat(200)])});this.onstop?.()}
  }
  const texts=[],errors=[],states=[];
  const env={navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stopped++}}]})}},MediaRecorder:Recorder};
  let calls=0;
  const v=createVoiceSession({env,onState:s=>states.push(s),onText:t=>texts.push(t),onError:e=>errors.push(e),transcribe:()=>++calls===1?new Promise(r=>{resolveFirst=r}):Promise.resolve({data:{transcript:'bản mới'}})});
  try{
    await v.start('external');v.stop();await new Promise(r=>setTimeout(r,0));
    assert.equal(states.at(-1),'processing');v.cancel();
    await v.start('external');v.stop();await new Promise(r=>setTimeout(r,0));
    resolveFirst({data:{transcript:'bản cũ'}});await new Promise(r=>setTimeout(r,0));
    assert.equal(recorders.length,2);assert.deepEqual(texts,['bản mới']);assert.equal(states.at(-1),'idle');assert(stopped>=2);assert(!errors.some(Boolean));
  }finally{v.cancel();if(previous)globalThis.FileReader=previous;else delete globalThis.FileReader}
});
