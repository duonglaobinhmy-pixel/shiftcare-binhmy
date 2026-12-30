import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { assistantViewport } from '../utils/assistant-viewport';
import { useLocation } from 'react-router-dom';
import AIAvatar,{useAssistantAvatar,AI_PROFILE_UPDATED} from './AIAvatar';
import { api } from '../services/api';
import '../styles/ai-personality.css';
import '../styles/ai-voice.css';
import CareIcon from './CareIcon';
import {createVoiceSession} from '../utils/voice-session';
import {createVoicePlayback} from '../utils/voice-playback';

const QUICK=[
  'Tóm tắt phạm vi báo cáo đang xem',
  'NCT nào đang có cảnh báo đỏ hoặc vàng?',
  'Có việc bàn giao nào chưa xong?',
  'Tóm tắt chỉ số sinh tồn đáng chú ý'
];

function todayVN(){
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
}

function scopeFromLocation(location){
  const params=new URLSearchParams(location.search||'');
  const today=todayVN();
  const from=params.get('from')||params.get('date')||today;
  const to=params.get('to')||params.get('date')||from;
  const branchId=params.get('branchId')||'';
  const residentMatch=location.pathname.match(/^\/reports\/resident\/([^/?#]+)/);
  return {
    from,
    to,
    branchId,
    page:location.pathname,
    residentId:residentMatch?decodeURIComponent(residentMatch[1]):''
  };
}

function scopeLabel(scope){
  if(scope.from===scope.to)return scope.from;
  return `${scope.from} → ${scope.to}`;
}

export default function AIChat(){
  const location=useLocation();
  const scope=useMemo(()=>scopeFromLocation(location),[location.pathname,location.search]);
  const [open,setOpen]=useState(false);
  const [viewport,setViewport]=useState(()=>assistantViewport(window));
  useEffect(()=>{
    let frame=0;
    function update(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setViewport(assistantViewport(window)))}
    const vv=window.visualViewport;
    window.addEventListener('resize',update);
    vv?.addEventListener('resize',update);vv?.addEventListener('scroll',update);
    update();
    return()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',update);vv?.removeEventListener('resize',update);vv?.removeEventListener('scroll',update)};
  },[]);
  const messagesRef=useRef(null);
  const [text,setText]=useState('');
  const [rows,setRows]=useState([{role:'assistant',content:'Chào bạn. Tôi đọc cơ sở dữ liệu theo đúng phạm vi trang báo cáo hiện tại và quyền tài khoản; tôi không tự sửa hồ sơ.'}]);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState(null);
  const interactionCount=useRef(0);
  const pending=useRef(false);
  const [voicePhase,setVoicePhase]=useState('idle'),[voiceError,setVoiceError]=useState('');
  const [reading,setReading]=useState(null),[autoRead,setAutoRead]=useState(false);
  const profile=status?.profile;
  const live=useRef({}), consent=useRef('');
  live.current={open,scopeKey:location.pathname+location.search,profile,autoRead,voicePhase};
  const input=useRef(null),player=useRef(null);
  if(!input.current)input.current=createVoiceSession({
    onState:setVoicePhase,onError:setVoiceError,
    onText:value=>setText(previous=>[previous.trim(),value].filter(Boolean).join(' ')),
    transcribe:api.transcribeChatAudio
  });
  if(!player.current)player.current=createVoicePlayback({onState:setReading,onError:setVoiceError});
  function closeChat(){input.current.cancel();player.current.stop();setOpen(false)}
  useEffect(()=>{setAutoRead(!!profile?.ttsAuto)},[profile?.ttsAuto]);
  useEffect(()=>{if(!open||profile?.enabled===false||!profile?.chatVoiceEnabled)input.current.cancel();if(!open||profile?.enabled===false||!profile?.ttsEnabled)player.current.stop()},[open,profile?.enabled,profile?.chatVoiceEnabled,profile?.ttsEnabled]);
  useEffect(()=>{input.current.cancel();player.current.stop()},[location.pathname,location.search]);
  useEffect(()=>{
    const stop=()=>{if(document.hidden){input.current.cancel();player.current.stop()}};
    document.addEventListener('visibilitychange',stop);
    return()=>{document.removeEventListener('visibilitychange',stop);input.current.cancel();player.current.stop()}
  },[]);
  function toggleMic(){
    if(voicePhase==='recording'){input.current.stop();return}
    if(voicePhase!=='idle'||pending.current||!profile?.chatVoiceEnabled)return;
    const mode=profile.voiceMode;
    if(consent.current!==mode){
      if(!window.confirm(mode==='external'?'Âm thanh sẽ được gửi tới dịch vụ STT do Admin cấu hình. Chỉ tiếp tục với nội dung được phép xử lý.':'Nhận dạng của trình duyệt có thể sử dụng dịch vụ của thiết bị. Chỉ nói nội dung được phép xử lý. Tiếp tục?'))return;
      consent.current=mode;
    }
    player.current.stop();void input.current.start(mode);
  }

  const avatar=useAssistantAvatar(status?.profile?.avatarImage);
  useEffect(()=>{
    let active=true,request=0;
    function refresh(){
      const sequence=++request;
      api.aiStatus().then(r=>{
        if(!active||sequence!==request)return;
        const next=r?.data||null;setStatus(next);
        if(next?.profile?.greeting)setRows(current=>current.length===1?[{role:'assistant',content:next.profile.greeting}]:current);
      }).catch(()=>{if(active&&sequence===request)setStatus(null)});
    }
    refresh();window.addEventListener(AI_PROFILE_UPDATED,refresh);
    return()=>{active=false;window.removeEventListener(AI_PROFILE_UPDATED,refresh)};
  },[open]);

  function addAssistant(data,requestScope){
    const answer=String(data?.answer||'Không có phản hồi.');
    setRows(current=>[...current,{
      role:'assistant',
      content:answer,
      sources:Array.isArray(data?.sources)?data.sources:[],
      mode:data?.mode||'',
      warning:data?.warning||'',
      scope:data?.scope||null,
      aside:typeof data?.aside==='string'?data.aside:'',
      personality:data?.personality||null,
      personalityProtected:data?.personalityProtected===true
    }]);
    const latest=live.current;
    if(latest.open&&latest.autoRead&&latest.profile?.enabled!==false&&latest.profile?.ttsEnabled&&latest.voicePhase==='idle'&&latest.scopeKey===requestScope&&!document.hidden){
      player.current.speak([data?.aside,answer].filter(Boolean).join('. '),'auto',latest.profile);
    }
  }

  async function ask(input=text){
    const q=String(input||'').trim();
    if(!q||pending.current||voicePhase!=='idle')return;
    const requestScope=live.current.scopeKey;player.current.stop();
    pending.current=true;
    setRows(current=>[...current,{role:'user',content:q}]);
    setText('');
    setBusy(true);
    try{
      const res=await api.aiChat(q,scope,++interactionCount.current);
      addAssistant(res?.data||{},requestScope);
    }catch(error){
      console.error('[AI CHAT] request failed',error);
      setRows(current=>[...current,{role:'assistant',content:`Không đọc được dữ liệu báo cáo: ${error.message}`}]);
    }finally{pending.current=false;setBusy(false)}
  }

  async function report(){
    if(pending.current||voicePhase!=='idle')return;
    const requestScope=live.current.scopeKey;player.current.stop();
    pending.current=true;
    setRows(current=>[...current,{role:'user',content:`Tạo báo cáo ${scopeLabel(scope)}`}]);
    setBusy(true);
    try{
      const res=await api.aiReport(scope,++interactionCount.current);
      addAssistant(res?.data||{},requestScope);
    }catch(error){
      console.error('[AI REPORT] request failed',error);
      setRows(current=>[...current,{role:'assistant',content:`Không tạo được báo cáo: ${error.message}`}]);
    }finally{pending.current=false;setBusy(false)}
  }

  function newChat(){
    if(pending.current)return;
    input.current.cancel();player.current.stop();setVoiceError('');
    interactionCount.current=0;
    setRows([{role:'assistant',content:status?.profile?.greeting||'Xin chào! Tôi hỗ trợ theo phạm vi được cấp quyền.'}]);
    setText('');
  }
  useEffect(()=>{if(open&&messagesRef.current)messagesRef.current.scrollTop=messagesRef.current.scrollHeight},[open,rows,busy]);
  const mood=status?.profile?.personality;
  const aiLabel=status?.geminiAvailable?'Gemini + cơ sở dữ liệu':'Báo cáo nội bộ từ cơ sở dữ liệu';

  if(status?.profile?.enabled===false)return null;
  return createPortal(<div className="sc-ai-viewport" data-open={open} data-short={viewport.short} style={viewport.style}>
    <button type="button" className="ai-fab sc-ai-launcher" aria-label={open?'Đóng trợ lý AI':'Mở trợ lý AI'} aria-expanded={open} onClick={()=>open?closeChat():setOpen(true)}><AIAvatar image={avatar.image} emoji={status?.profile?.avatar}/><span className="sc-ai-tag">AI</span></button>
    {open&&<div className="ai-panel sc-ai-panel" role="dialog" aria-label="Trợ lý ShiftCare">
      <div className="ai-head">
        <div className="sc-ai-heading">
          <span className="sc-ai-avatar-mood"><AIAvatar image={avatar.image} emoji={status?.profile?.avatar}/>{mood&&<span className="sc-ai-avatar-mood-badge" title={mood.label} aria-hidden="true">{mood.emoji}</span>}</span><div className="sc-ai-heading-text">
          <b>{status?.profile?.name||'Trợ lý ShiftCare'}</b>
          <small>Chỉ đọc • theo quyền tài khoản</small>
          {mood&&<small className="sc-ai-mood-pill">{mood.emoji} {mood.label}</small>}
          <small>Phạm vi: {scopeLabel(scope)}</small>
          <small className="sc-ai-secondary-meta">{aiLabel}</small>
          {status?.geminiWarning&&<small className="sc-ai-secondary-meta">{status.geminiWarning}</small>}
        </div></div>
        <button type="button" aria-label="Đóng trợ lý AI" className="secondary sc-ai-close" onClick={closeChat}>×</button>
      </div>

      <div className="ai-quick">
        <button type="button" className="secondary" disabled={busy} onClick={newChat}>＋ Trò chuyện mới</button>
        <button disabled={busy||voicePhase!=='idle'} onClick={report}>📋 Báo cáo phạm vi đang xem</button>
        {QUICK.map(q=><button className="secondary" key={q} disabled={busy||voicePhase!=='idle'} onClick={()=>ask(q)}>{q}</button>)}
      </div>

      <div className="ai-messages" ref={messagesRef}>
        {rows.map((m,i)=><div key={i} className={`ai-msg ${m.role}`}>
          {m.aside&&<div className="sc-ai-personality-aside" data-mood={m.personality?.id}><span aria-hidden="true">{m.personality?.emoji}</span><span>{m.aside}</span></div>}
          <div>{m.content}</div>
          {m.personalityProtected&&<small className="sc-ai-protected-mood">Đã dùng giọng trung lập cho nội dung cần chú ý.</small>}
          {m.mode&&<small>{m.mode==='gemini'?'Gemini trên cơ sở dữ liệu':'Báo cáo nội bộ từ cơ sở dữ liệu'}</small>}
          {m.warning&&<small>{m.warning}</small>}
          {m.role==='assistant'&&profile?.ttsEnabled&&<button type="button" className="secondary sc-read-reply" disabled={voicePhase!=='idle'} onClick={()=>reading===i||reading==='auto'?player.current.stop():player.current.speak([m.aside,m.content].filter(Boolean).join('. '),i,profile)}><CareIcon name={reading===i||reading==='auto'?'stop':'volume'} size={17}/>{reading===i||reading==='auto'?'Dừng đọc':'Nghe trả lời'}</button>}
        </div>)}
        {busy&&<div className="ai-msg assistant">Đang đọc cơ sở dữ liệu trong phạm vi đang xem…</div>}
      </div>

      <div className="sc-ai-voice-compose">
        {profile?.ttsEnabled&&<div className="sc-ai-voice-bar"><label><input type="checkbox" checked={autoRead} onChange={e=>{setAutoRead(e.target.checked);if(!e.target.checked)player.current.stop()}}/> Tự đọc trả lời</label>{reading!==null&&<button type="button" className="secondary" onClick={()=>player.current.stop()}><CareIcon name="stop" size={16}/> Dừng đọc</button>}</div>}
        {voiceError&&<div className="sc-ai-voice-feedback" role="alert">{voiceError}</div>}
        {voicePhase!=='idle'&&<div className="sc-ai-voice-feedback" role="status">{voicePhase==='recording'?'Đang nghe… Bấm dừng khi nói xong.':voicePhase==='starting'?'Đang mở micro…':'Đang chép lời…'} <button type="button" className="secondary" onClick={()=>input.current.cancel()}>Hủy</button></div>}
        <div className="ai-compose">
        {profile?.chatVoiceEnabled&&<button className={'sc-mic-button '+(voicePhase==='recording'?'recording':'secondary')} type="button" disabled={busy||['starting','processing'].includes(voicePhase)} onClick={toggleMic} title={voicePhase==='recording'?'Dừng micro':'Nói câu hỏi'} aria-label={voicePhase==='recording'?'Dừng micro':'Nói câu hỏi'}><CareIcon name={voicePhase==='recording'?'stop':'mic'} size={23}/></button>}
        <textarea value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();ask()}}} placeholder="Hỏi về cảnh báo, bàn giao, sinh hiệu, biến động…"/>
        <button onClick={()=>ask()} disabled={busy||voicePhase!=='idle'||!text.trim()}>Gửi</button>
        </div>
      </div>
    </div>}
  </div>,document.body);
}
