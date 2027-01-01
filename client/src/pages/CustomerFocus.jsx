import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import ResidentAvatar from '../components/ResidentAvatar';
import {Link} from 'react-router-dom';
import {useAuth} from '../context/AuthContext';
import {useQueryFilter} from '../utils/use-query-filter';
import {operations,todayVN,timeVN} from '../services/operations';
import {displayLabel} from '../utils/display-labels';
import '../styles/customer-focus.css';

const labels={RED:'Đỏ · ưu tiên xử lý',YELLOW_PENDING:'Vàng · cần xử lý',MONITORING:'Đang theo dõi',DAY_ONLY:'Có ghi nhận trong ngày'};
function messageText(row){
  const text=[`Kính gửi gia đình, Bình Mỹ xin cập nhật ghi nhận chăm sóc của cụ lúc ${timeVN(row.occurredAt)}.`,
    row.content?`Ghi nhận: ${row.content}`:'',
    row.intervention?`Xử lý / chăm sóc đã ghi: ${row.intervention}`:'',
    row.resolutionNote?`Kết quả đã ghi: ${row.resolutionNote}`:'',
    row.currentOpen?'Trạng thái: vẫn còn theo dõi hoặc chưa xác nhận hoàn tất.':'',
    row.followUp?`Nội dung theo dõi tiếp đã ghi: ${row.followUp}`:''];
  return text.filter(Boolean).join('\n');
}
async function copyText(text,field){
  try{await navigator.clipboard.writeText(text);return 'Đã sao chép. Hãy kiểm tra đúng người nhận trước khi gửi.'}
  catch{field?.focus();field?.select();return field?'Đã chọn nội dung; dùng chức năng Sao chép của thiết bị.':'Không sao chép được; mở chi tiết và sao chép từ ô tin nhắn.'}
}
function MessageDraft({row,onClose,canHistory,aiEnabled}){
  const [recordId,setRecordId]=useState(row.id);
  const record=row.records?.find(r=>r.id===recordId)||row;
  const [text,setText]=useState(()=>messageText(row)),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[authorized,setAuthorized]=useState(false);
  const field=useRef(null),closeButton=useRef(null),drawer=useRef(null),pending=useRef(null),original=useRef(null);
  useEffect(()=>{
    const previous=document.activeElement,oldOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';closeButton.current?.focus();
    function key(e){
      if(e.key==='Escape'){e.preventDefault();onClose()}
      if(e.key==='Tab'){
        const nodes=[...drawer.current.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')];
        if(!nodes.length)return;
        if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1).focus()}
        else if(!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0].focus()}
      }
    }
    document.addEventListener('keydown',key);
    return()=>{pending.current?.abort();document.removeEventListener('keydown',key);document.body.style.overflow=oldOverflow;previous?.focus()};
  },[]);
  function selectRecord(id){
    const next=row.records?.find(r=>r.id===id)||row;
    setRecordId(id);setText(messageText(next));setNotice('');setAuthorized(false);original.current=null;
  }
  async function rewrite(){
    if(pending.current||!authorized||!text.trim())return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setNotice('');
    const before=text;const timer=setTimeout(()=>ctrl.abort(),35000);
    try{
      const result=await operations('/ai/family-rewrite',{method:'POST',body:{text:before,authorized:true},signal:ctrl.signal});
      if(ctrl.signal.aborted||!result?.text)return;
      original.current=before;setText(result.text);setNotice('AI đã gợi ý câu văn. Đối chiếu từng dữ kiện với ghi nhận trước khi gửi.');setAuthorized(false);
    }catch(e){if(pending.current===ctrl)setNotice(ctrl.signal.aborted?'AI quá thời gian chờ; bản nháp vẫn nguyên vẹn.':e.message)}
    finally{clearTimeout(timer);if(pending.current===ctrl){pending.current=null;setBusy(false)}}
  }
  const categories=record.categoryCodes?.map(c=>displayLabel('category',c)).join(' · ');
  return createPortal(<div className="focus-drawer-overlay" onClick={onClose}><aside ref={drawer} className="focus-drawer" role="dialog" aria-modal="true" aria-labelledby="family-draft-title" onClick={e=>e.stopPropagation()}>
    <header className="focus-drawer-head"><div><small>Chi tiết ghi nhận</small><h2 id="family-draft-title">{categories||'Chăm sóc khách hàng'}</h2></div><button ref={closeButton} className="secondary" aria-label="Đóng chi tiết" onClick={onClose}>✕</button></header>
    <div className="focus-drawer-body"><div className="focus-person"><ResidentAvatar name={row.residentName} image={row.image} size="hero"/><div><h2>{row.residentName}</h2><p>{[row.branchName,row.areaName,row.roomName,row.bedName].filter(Boolean).join(' · ')}</p><span className={`focus-priority priority-${row.priority}`}>{labels[row.priority]}</span></div></div>
      {row.records?.length>1&&<label className="focus-record-select">Ghi nhận ({row.records.length})<select disabled={busy} value={recordId} onChange={e=>selectRecord(e.target.value)}>{row.records.map(r=><option key={r.id} value={r.id}>{timeVN(r.occurredAt)} · {r.categoryCodes.map(c=>displayLabel('category',c)).join(' / ')}</option>)}</select></label>}
      <dl className="focus-record-meta"><div><dt>Thời điểm</dt><dd>{timeVN(record.occurredAt)}</dd></div><div><dt>Người ghi</dt><dd>{record.createdByName||'—'}</dd></div><div><dt>Sự kiện</dt><dd>{displayLabel('event',record.eventType)||'—'}</dd></div><div><dt>Tình trạng NCT</dt><dd>{displayLabel('resident',record.residentStatus)||'—'}</dd></div></dl>
      { [['Nội dung ghi nhận',record.content],['Xử lý ban đầu',record.intervention],['Kết quả đã ghi',record.resolutionNote],['Theo dõi / bàn giao',record.followUp]].map(([label,value])=><section className="focus-record-block" key={label}><b>{label}</b><p>{value||'Chưa có ghi nhận'}</p></section>)}
      <section className="focus-draft"><h3>Tin nhắn cho gia đình</h3><p className="focus-note">Bản nháp không thay đổi hồ sơ. Kiểm tra nội dung, quyền chia sẻ và người nhận trước khi gửi.</p>
      <textarea ref={field} rows={8} maxLength={4000} disabled={busy} value={text} onChange={e=>{setText(e.target.value);setNotice('');setAuthorized(false)}}/>
      {!aiEnabled&&<p className="focus-note">AI chỉnh câu CSKH chưa được bật hoặc chưa có khóa Gemini. Liên hệ Admin để cấu hình.</p>}<label className="focus-ai-consent"><input type="checkbox" checked={authorized} disabled={busy||!aiEnabled} onChange={e=>setAuthorized(e.target.checked)}/> Nội dung được phép gửi đến Gemini. Đã loại bỏ tên, mã và thông tin định danh không cần thiết.</label>
      <div className="actions"><button disabled={busy||!aiEnabled||!authorized||!text.trim()} onClick={rewrite}>{busy?'AI đang chỉnh…':'✦ AI chỉnh câu văn'}</button><button className="secondary" disabled={busy||!original.current} onClick={()=>{setText(original.current);original.current=null;setNotice('Đã khôi phục bản trước khi AI chỉnh.');setAuthorized(false)}}>Hoàn tác AI</button><button className="secondary" disabled={busy||!text.trim()} onClick={async()=>setNotice(await copyText(text,field.current))}>Sao chép tin nhắn</button></div><p role="status">{notice}</p></section>
    </div>
    <footer className="focus-drawer-footer">{canHistory&&<Link className="button secondary" to={`/reports/resident/${encodeURIComponent(row.residentId)}?allHistory=1&branchId=${encodeURIComponent(row.branchId)}`}>Toàn bộ lịch sử NCT</Link>}<button disabled={busy||!text.trim()} onClick={async()=>setNotice(await copyText(text,field.current))}>Sao chép</button><button className="secondary" onClick={onClose}>Đóng</button></footer>
  </aside></div>,document.body)
}
export default function CustomerFocus(){
  const {user,can}=useAuth();
  const [draft,setDraft,applied]=useQueryFilter({date:todayVN(),branchId:user.role==='ADMIN'?'':user.branchId||'',area:'',priority:'ALL',q:'',page:'1'});
  const [loaded,setLoaded]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,setRevision]=useState(0),[message,setMessage]=useState(null),[copyNotice,setCopyNotice]=useState('');
  const identity=JSON.stringify([user.id||user.sub,user.role,user.branchId,user.areaId,user.userScopes]);
  const queryKey=JSON.stringify(applied);
  const current=loaded?.identity===identity?loaded:null;
  const data=current?.data;
  const settled=current?.key===queryKey&&!loading&&!error&&JSON.stringify(draft)===queryKey;
  useEffect(()=>{
    const ctrl=new AbortController();let live=true;setLoading(true);setError('');
    operations('/cskh/focus',{query:applied,signal:ctrl.signal}).then(result=>{if(live)setLoaded({data:result,identity,key:queryKey})}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)});
    return()=>{live=false;ctrl.abort()};
  },[queryKey,revision,identity]);
  useEffect(()=>setMessage(null),[identity,queryKey]);
  const patch=changes=>setDraft(x=>({...x,...changes,page:'1'}));
  const previousDay=()=>{const t=new Date(`${draft.date}T00:00:00Z`);if(Number.isNaN(t.getTime()))return;t.setUTCDate(t.getUTCDate()-1);patch({date:t.toISOString().slice(0,10)})};
  const summary=data?.summary,paging=data?.pagination;
  return <section className="op-page customer-focus">
    <header className="page-head"><div><h1>CSKH · Theo dõi người cao tuổi</h1><p>Ưu tiên các cảnh báo chưa hoàn tất để chuẩn bị thông tin trao đổi với gia đình theo cơ sở và khu/tầng lúc ghi nhận.</p></div><button className="secondary" disabled={loading} onClick={()=>setRevision(x=>x+1)}>{loading?'Đang tải…':'Tải lại'}</button></header>
    <div className="panel focus-filters"><label>Cơ sở<select value={draft.branchId} disabled={user.role!=='ADMIN'} onChange={e=>patch({branchId:e.target.value,area:''})}><option value="">Tất cả cơ sở được cấp</option>{(data?.branches||[]).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Khu / tầng<select value={draft.area} onChange={e=>patch({area:e.target.value})}><option value="">Tất cả khu / tầng</option>{(data?.areaOptions||[]).filter(a=>!draft.branchId||a.branchId===draft.branchId).map(a=><option key={a.id} value={a.id}>{!draft.branchId&&a.branchName?`${a.branchName} · `:''}{a.name}</option>)}</select></label><label>Ngày phát sinh<input type="date" value={draft.date} onChange={e=>patch({date:e.target.value||todayVN()})}/></label><label>Tìm NCT / phòng<input type="search" value={draft.q} placeholder="Tên, mã NCT, vị trí" onChange={e=>patch({q:e.target.value})}/></label><label>Ưu tiên<select value={draft.priority} onChange={e=>patch({priority:e.target.value})}><option value="ALL">Tất cả</option>{Object.entries(labels).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label><div className="actions"><button className="secondary" onClick={()=>patch({date:todayVN()})}>Hôm nay</button><button className="secondary" onClick={previousDay}>Ngày trước</button></div></div>
    {error&&<p className="error" role="alert">{error} <button disabled={loading} onClick={()=>setRevision(x=>x+1)}>Thử lại</button></p>}
    {!data?<div className="panel">{loading?'Đang tải dữ liệu chăm sóc…':'Chưa tải được dữ liệu.'}</div>:<>
      {!settled&&<p className="focus-note" role="status">Đang hiển thị kết quả lần tải gần nhất; chờ cập nhật bộ lọc.</p>}
      <h2 className="focus-section-label">Cảnh báo còn mở hiện tại</h2><div className="focus-kpis">
        <button className="stat danger-stat" onClick={()=>patch({priority:'RED'})}><b>{summary.red}</b><span>Đỏ cần xử lý</span></button>
        <button className="stat warning-stat" onClick={()=>patch({priority:'YELLOW_PENDING'})}><b>{summary.yellowPending}</b><span>Vàng cần xử lý</span></button>
        <button className="stat monitoring-stat" onClick={()=>patch({priority:'MONITORING'})}><b>{summary.monitoring}</b><span>Đang theo dõi</span></button>
        <button className="stat" onClick={()=>patch({priority:'ALL'})}><b>{summary.total}</b><span>Tổng NCT còn mở</span></button>
      </div><div className="panel focus-day-summary"><b>Phát sinh ngày {data.date}</b><span>{summary.rosterResidents} NCT trong danh sách ca</span><span>{summary.dayResidents} NCT có biến động</span><span>{summary.dayChanges} lượt ghi nhận</span><span>{summary.resolvedInDay} lượt xác nhận xử lý</span></div>
      <div className="panel"><h2>Theo khu / tầng</h2><p className="focus-note">Mỗi NCT được xếp một mức ưu tiên theo khu/tầng của ghi nhận ưu tiên nhất. Cảnh báo cũ vẫn hiển thị đến khi được xác nhận hoàn tất.</p><div className="focus-table-wrap"><table className="focus-table"><thead><tr><th>Khu / tầng</th><th>Đỏ</th><th>Vàng cần xử lý</th><th>Theo dõi</th><th>Chỉ phát sinh ngày</th></tr></thead><tbody>{data.areas.map(a=><tr key={a.id}><td><button type="button" className="focus-area-link" onClick={()=>patch({area:a.id})}>{a.name}</button><small>{a.branchName}</small></td><td className="focus-red">{a.red}</td><td className="focus-yellow">{a.yellowPending}</td><td>{a.monitoring}</td><td>{a.dayOnly}</td></tr>)}</tbody></table></div>{!data.areas.length&&<div className="empty compact">Chưa có biến động hoặc cảnh báo còn mở trong phạm vi.</div>}</div>
      <div className="panel"><div className="panel-title"><div><h2>Danh sách ưu tiên trao đổi với gia đình</h2><p className="focus-note">Đỏ → Vàng cần xử lý → Đang theo dõi → ghi nhận ngày chọn. {settled?'': 'Đang cập nhật bộ lọc…'}</p></div><span>{paging.total} NCT</span></div>
        <p className="focus-note" role="status">{copyNotice}</p><div className="focus-resident-list">{data.rows.map(row=><article className={`focus-resident-card priority-${row.priority}`} key={row.key}>
          <button className="focus-card-open" disabled={!settled} onClick={()=>setMessage(row)}><ResidentAvatar name={row.residentName} image={row.image} size="hero"/><div className="focus-card-main"><div className="focus-card-heading"><h3>{row.residentName}</h3><span className={`focus-priority priority-${row.priority}`}>{labels[row.priority]}</span></div><small>{[row.branchName,row.areaName,row.roomName,row.bedName].filter(Boolean).join(' · ')}</small>
          <div className="focus-card-meta"><span>{timeVN(row.occurredAt)}</span><span>{row.categoryCodes.map(c=>displayLabel('category',c)).join(' · ')}</span>{row.openCount>0&&<span>{row.openCount} ghi nhận còn mở</span>}{row.dayCount>0&&<span>{row.dayCount} ghi nhận ngày chọn</span>}</div>
          <p>{row.content||'Chưa có nội dung'}</p>{row.intervention&&<p><b>Xử lý ban đầu:</b> {row.intervention}</p>}</div></button>
          <div className="focus-card-actions"><button className="secondary" disabled={!settled} onClick={async()=>setCopyNotice(await copyText(messageText(row)))}>Sao chép nhanh</button><button disabled={!settled} onClick={()=>setMessage(row)}>Xem chi tiết ›</button></div></article>)}</div>
        {!data.rows.length&&<div className="empty compact">Không có NCT phù hợp với bộ lọc.</div>}<div className="focus-pagination"><span>Trang {paging.page}/{paging.pages} · {paging.total} NCT</span><button className="secondary" disabled={!settled||paging.page<=1} onClick={()=>setDraft(v=>({...v,page:String(paging.page-1)}))}>‹ Trước</button><button className="secondary" disabled={!settled||paging.page>=paging.pages} onClick={()=>setDraft(v=>({...v,page:String(paging.page+1)}))}>Sau ›</button></div>
      </div>
    </>}
    {message&&<MessageDraft key={message.key} row={message} aiEnabled={data?.aiRewriteEnabled} canHistory={can('REPORT.VIEW')} onClose={()=>setMessage(null)}/>}
  </section>
}
