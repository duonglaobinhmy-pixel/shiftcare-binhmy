import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import AIAvatar,{useAssistantAvatar,AI_PROFILE_UPDATED} from './AIAvatar';
import { api } from '../services/api';
import '../styles/ai-personality.css';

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
  const [text,setText]=useState('');
  const [rows,setRows]=useState([{role:'assistant',content:'Chào bạn. Tôi đọc cơ sở dữ liệu theo đúng phạm vi trang báo cáo hiện tại và quyền tài khoản; tôi không tự sửa hồ sơ.'}]);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState(null);
  const interactionCount=useRef(0);
  const pending=useRef(false);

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

  function addAssistant(data){
    setRows(current=>[...current,{
      role:'assistant',
      content:String(data?.answer||'Không có phản hồi.'),
      sources:Array.isArray(data?.sources)?data.sources:[],
      mode:data?.mode||'',
      warning:data?.warning||'',
      scope:data?.scope||null,
      aside:typeof data?.aside==='string'?data.aside:'',
      personality:data?.personality||null,
      personalityProtected:data?.personalityProtected===true
    }]);
  }

  async function ask(input=text){
    const q=String(input||'').trim();
    if(!q||pending.current)return;
    pending.current=true;
    setRows(current=>[...current,{role:'user',content:q}]);
    setText('');
    setBusy(true);
    try{
      const res=await api.aiChat(q,scope,++interactionCount.current);
      addAssistant(res?.data||{});
    }catch(error){
      console.error('[AI CHAT] request failed',error);
      setRows(current=>[...current,{role:'assistant',content:`Không đọc được dữ liệu báo cáo: ${error.message}`}]);
    }finally{pending.current=false;setBusy(false)}
  }

  async function report(){
    if(pending.current)return;
    pending.current=true;
    setRows(current=>[...current,{role:'user',content:`Tạo báo cáo ${scopeLabel(scope)}`}]);
    setBusy(true);
    try{
      const res=await api.aiReport(scope,++interactionCount.current);
      addAssistant(res?.data||{});
    }catch(error){
      console.error('[AI REPORT] request failed',error);
      setRows(current=>[...current,{role:'assistant',content:`Không tạo được báo cáo: ${error.message}`}]);
    }finally{pending.current=false;setBusy(false)}
  }

  function newChat(){
    if(pending.current)return;
    interactionCount.current=0;
    setRows([{role:'assistant',content:status?.profile?.greeting||'Xin chào! Tôi hỗ trợ theo phạm vi được cấp quyền.'}]);
    setText('');
  }
  const mood=status?.profile?.personality;
  const aiLabel=status?.geminiAvailable?'Gemini + cơ sở dữ liệu':'Báo cáo nội bộ từ cơ sở dữ liệu';

  if(status?.profile?.enabled===false)return null;
  return <>
    <button type="button" className="ai-fab sc-ai-launcher" aria-label={open?'Đóng trợ lý AI':'Mở trợ lý AI'} aria-expanded={open} onClick={()=>setOpen(value=>!value)}><AIAvatar image={avatar.image} emoji={status?.profile?.avatar}/><span className="sc-ai-tag">AI</span></button>
    {open&&<div className="ai-panel sc-ai-panel">
      <div className="ai-head">
        <div className="sc-ai-heading">
          <span className="sc-ai-avatar-mood"><AIAvatar image={avatar.image} emoji={status?.profile?.avatar}/>{mood&&<span className="sc-ai-avatar-mood-badge" title={mood.label} aria-hidden="true">{mood.emoji}</span>}</span><div className="sc-ai-heading-text">
          <b>{status?.profile?.name||'Trợ lý ShiftCare'}</b>
          <small>Chỉ đọc • theo quyền tài khoản</small>
          {mood&&<small className="sc-ai-mood-pill">{mood.emoji} {mood.label}</small>}
          <small>Phạm vi: {scopeLabel(scope)}</small>
          <small>{aiLabel}</small>
          {status?.geminiWarning&&<small>{status.geminiWarning}</small>}
        </div></div>
        <button type="button" aria-label="Đóng trợ lý AI" className="secondary" onClick={()=>setOpen(false)}>×</button>
      </div>

      <div className="ai-quick">
        <button type="button" className="secondary" disabled={busy} onClick={newChat}>＋ Trò chuyện mới</button>
        <button disabled={busy} onClick={report}>📋 Báo cáo phạm vi đang xem</button>
        {QUICK.map(q=><button className="secondary" key={q} disabled={busy} onClick={()=>ask(q)}>{q}</button>)}
      </div>

      <div className="ai-messages">
        {rows.map((m,i)=><div key={i} className={`ai-msg ${m.role}`}>
          {m.aside&&<div className="sc-ai-personality-aside" data-mood={m.personality?.id}><span aria-hidden="true">{m.personality?.emoji}</span><span>{m.aside}</span></div>}
          <div>{m.content}</div>
          {m.personalityProtected&&<small className="sc-ai-protected-mood">Đã dùng giọng trung lập cho nội dung cần chú ý.</small>}
          {m.mode&&<small>{m.mode==='gemini'?'Gemini trên cơ sở dữ liệu':'Báo cáo nội bộ từ cơ sở dữ liệu'}</small>}
          {m.warning&&<small>{m.warning}</small>}
        </div>)}
        {busy&&<div className="ai-msg assistant">Đang đọc cơ sở dữ liệu trong phạm vi đang xem…</div>}
      </div>

      <div className="ai-compose">
        <textarea value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();ask()}}} placeholder="Hỏi về cảnh báo, bàn giao, sinh hiệu, biến động…"/>
        <button onClick={()=>ask()} disabled={busy||!text.trim()}>Gửi</button>
      </div>
    </div>}
  </>;
}
