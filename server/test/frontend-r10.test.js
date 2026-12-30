import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createAlertSnapshotStore,isAlertMutation} from '../../client/src/utils/alert-snapshot.js';
import {createVoiceActivity} from '../../client/src/utils/voice-activity.js';
import {createVoiceConversation} from '../../client/src/utils/voice-conversation.js';
import {createVoiceSession} from '../../client/src/utils/voice-session.js';
import {createVoicePlayback} from '../../client/src/utils/voice-playback.js';

test('alert snapshot claims one initial request, shares dashboard counts and resets per account',()=>{
  const store=createAlertSnapshotStore(),a='A',b='B';
  assert.equal(store.claimInitial(a),true);assert.equal(store.claimInitial(a),false);
  const v=store.begin(a);store.publish(a,v,{openRed:2,openYellow:3});
  assert.equal(store.get(a).red,2);assert.equal(store.claimInitial(a),false);
  store.invalidate(a);assert.equal(store.get(a).stale,true);
  store.publish(a,v,{openRed:99,openYellow:99});assert.equal(store.get(a).red,2);
  assert.equal(store.claimInitial(a),false);
  const latest=store.begin(a);store.publish(a,latest,{openRed:0,openYellow:1});
  assert.equal(store.get(a).stale,false);
  assert.equal(store.get(b),null);assert.equal(store.claimInitial(b),true);
  store.publish(a,latest,{openRed:9,openYellow:9});assert.equal(store.get(b),null);
  store.reset();assert.equal(store.claimInitial(b),true);
});
test('dashboard starts the one initial count read; concurrent older data cannot replace latest counts',()=>{
  const store=createAlertSnapshotStore();
  const older=store.begin('A');assert.equal(store.claimInitial('A'),false);
  const newer=store.begin('A');store.publish('A',newer,{openRed:1,openYellow:0});
  store.publish('A',older,{openRed:0,openYellow:9});
  assert.equal(store.get('A').red,1);
  assert(isAlertMutation('/change-logs/1/resolve','POST'));
  assert(isAlertMutation('/shifts/1','DELETE'));
  assert(!isAlertMutation('/change-logs/1','GET'));
  assert(!isAlertMutation('/shifts/1/staff','PATCH'));
});
test('local speech activity ends only after sustained voice and 1.5 sec quiet; quiet room never submits',()=>{
  const d=createVoiceActivity();
  assert.equal(d.sample(.04,100),'listen');
  assert.equal(d.sample(0,160),'listen'); // transient noise
  assert.equal(d.hasSpeech(),false);
  for(let t=1000;t<=1300;t+=60)assert.equal(d.sample(.06,t),'listen');
  assert(d.hasSpeech());
  assert.equal(d.sample(0,2799),'listen');
  assert.equal(d.sample(0,2800),'finish');
  assert.equal(createVoiceActivity().sample(0,12000),'empty');
});
test('two hands-free turns: one question, one answer, microphone resumes only after playback ends',async()=>{
  const events=[],states=[],playbacks=[],pending=[];
  const c=createVoiceConversation({
    listen:mode=>events.push('listen:'+mode),cancelInput:()=>events.push('cancel'),
    send:(q)=>{events.push('send:'+q);return new Promise(r=>pending.push(r))},
    speak:(a,cb)=>{events.push('speak:'+a);playbacks.push(cb)},
    stopPlayback:()=>events.push('stop'),onState:s=>states.push(s),onError:e=>assert.fail(e),delayMs:0
  });
  try{
    assert(c.start('browser'));assert(!c.start('browser'));
    const turn=c.receive('báo cáo');await c.receive('duplicate');
    assert.deepEqual(events,['listen:browser','send:báo cáo']);
    pending[0]('Báo cáo xong');await turn;
    assert.equal(c.state,'speaking');assert.equal(events.filter(e=>e.startsWith('listen')).length,1);
    playbacks[0].onEnd();playbacks[0].onEnd();await new Promise(r=>setTimeout(r,5));
    assert.equal(c.state,'listening');
    const second=c.receive('cảnh báo');pending[1]('Hai cảnh báo');await second;
    assert.deepEqual(events.filter(e=>e.startsWith('send:')),['send:báo cáo','send:cảnh báo']);
    c.stop();playbacks[1].onEnd();await new Promise(r=>setTimeout(r,5));assert.equal(c.state,'idle');
    assert.equal(events.filter(e=>e.startsWith('listen')).length,2);
  }finally{c.stop()}
});
test('ending a call aborts current API turn, late response never speaks or restarts mic',async()=>{
  let resolve,signal,reads=0,spoken=0;
  const c=createVoiceConversation({listen:()=>reads++,cancelInput(){},send:(q,s)=>{signal=s;return new Promise(r=>resolve=r)},speak:()=>spoken++,stopPlayback(){},onState(){},onError:e=>assert.fail(e)});
  c.start('external');const turn=c.receive('câu hỏi');c.stop();assert(signal.aborted);
  resolve('late');await turn;assert.equal(spoken,0);assert.equal(reads,1);assert.equal(c.state,'idle');
});
test('browser automatic mode only sends final speech; user need not press stop',async()=>{
  const spoken=[],errors=[];let recognition;
  class Rec{constructor(){recognition=this}start(){}stop(){this.onend?.()}abort(){}}
  const input=createVoiceSession({env:{SpeechRecognition:Rec},onState(){},onText:t=>spoken.push(t),onError:e=>{if(e)errors.push(e)}});
  await input.start('browser',{autoStop:true});
  const final=[{transcript:'Tóm tắt ca'}];final.isFinal=true;
  const partial=[{transcript:'phần chưa rõ'}];partial.isFinal=false;
  recognition.onresult({results:[final,partial]});recognition.onend();
  assert.deepEqual(spoken,['Tóm tắt ca']);assert.equal(errors.length,0);
  await input.start('browser',{autoStop:true});recognition.onend();assert.equal(spoken.length,1);assert.equal(errors.length,1);
});
test('playback completion is emitted once after full spoken answer and can be canceled',()=>{
  const utterances=[],local={lang:'vi-VN',localService:true};let ended=0;
  const player=createVoicePlayback({env:{speechSynthesis:{getVoices:()=>[local],cancel(){},speak:u=>utterances.push(u)},SpeechSynthesisUtterance:class{constructor(t){this.text=t}}},onState(){},onError:e=>{if(e)assert.fail(e)}});
  player.speak('Câu trả lời dài. '.repeat(60),'call',{}, {onEnd:()=>ended++});
  assert(utterances.length===1);
  for(let i=0;i<utterances.length;i++){const u=utterances[i];u.onend();u.onend()}
  assert.equal(ended,1);
  player.speak('Báo cáo mới','call',{}, {onEnd:()=>ended++});const old=utterances.at(-1);player.stop();old.onend();assert.equal(ended,1);
});
test('frontend call wiring does not rely on manual send; BCare status polls only during active job',async()=>{
  const chat=await readFile(new URL('../../client/src/components/AIChat.jsx',import.meta.url),'utf8');
  assert.match(chat,/input\.current\.start\(mode,\{autoStop:true\}\)/);
  assert.match(chat,/conversation\.current\.receive\(value\)/);
  assert.match(chat,/api\.aiChat\(question,x\.scope,\+\+interactionCount\.current,signal\)/);
  const sync=await readFile(new URL('../../client/src/components/BCareRosterSync.jsx',import.meta.url),'utf8');
  assert.doesNotMatch(sync,/setInterval\(/);
  assert.match(sync,/lastStatus\.current\?\.running\)pollTimer\.current=setTimeout/);
});

test('external STT automatically stops on quiet tail, releases tracks and allows next recording',async()=>{
  const previous=globalThis.FileReader;
  globalThis.FileReader=class{readAsDataURL(){this.result='data:audio/mp4;base64,Zml4dHVyZQ==';queueMicrotask(()=>this.onload())}};
  let level=.07,contexts=0,closed=0,tracksStopped=0,calls=0,recorders=0;
  const received=[];let resumeText;
  class AudioContext{
    constructor(){contexts++;this.state='running'}
    createMediaStreamSource(){return {connect(){},disconnect(){}}}
    createAnalyser(){return {getFloatTimeDomainData(buffer){buffer.fill(level)},disconnect(){}}}
    close(){closed++;this.state='closed';return Promise.resolve()}
  }
  class Recorder{
    static isTypeSupported(t){return t==='audio/mp4'}
    constructor(stream,opts){recorders++;this.mimeType=opts.mimeType;this.state='inactive'}
    start(){this.state='recording'}
    stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['a'.repeat(200)])});this.onstop?.()}
  }
  const input=createVoiceSession({
    env:{AudioContext,MediaRecorder:Recorder,navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){tracksStopped++}}]})}}},
    onState(){},onText:t=>{received.push(t);resumeText?.(t)},onError:e=>{if(e)resumeText?.('ERROR:'+e)},
    transcribe:async()=>({data:{transcript:'lượt '+(++calls)}})
  });
  let quiet,timeout;
  try{
    for(let i=1;i<=2;i++){
      level=.07;
      const text=new Promise(r=>{resumeText=r});
      await input.start('external',{autoStop:true});
      quiet=setTimeout(()=>{level=0},450);
      const observed=await Promise.race([text,new Promise(r=>{timeout=setTimeout(()=>r('timeout'),4500)})]);
      clearTimeout(quiet);clearTimeout(timeout);
      assert.equal(observed,'lượt '+i);
    }
    assert.equal(calls,2);assert.equal(recorders,2);assert.equal(contexts,1);assert(tracksStopped>=2);
  }finally{clearTimeout(quiet);clearTimeout(timeout);input.cancel();if(previous)globalThis.FileReader=previous;else delete globalThis.FileReader}
  assert.equal(closed,1);
});
