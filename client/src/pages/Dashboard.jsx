import { attentionProgressLabel } from '../utils/attention-progress.js';
import { displayLabel } from '../utils/display-labels';
import { useEffect,useMemo,useRef,useState } from 'react';
import {useQueryFilter} from '../utils/use-query-filter';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import {alertUserScope} from '../utils/alert-snapshot';
import { useAuth } from '../context/AuthContext';

const vitalColumns=[['pulse','Mạch','lần/phút'],['temperature','Nhiệt độ','°C'],['bp','Huyết áp','mmHg'],['spo2','SpO₂','%'],['respiratoryRate','Nhịp thở','lần/phút'],['bloodGlucose','Đường huyết','mg/dL'],['insulinDoseUnits','Insulin','IU']];
function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date())}
function elapsed(value){const ms=new Date(value).getTime();if(!Number.isFinite(ms))return'—';const minutes=Math.max(0,Math.floor((Date.now()-ms)/60000));if(minutes<60)return`${minutes} phút`;const hours=Math.floor(minutes/60);return hours<24?`${hours} giờ`:`${Math.floor(hours/24)} ngày`}

function measuredAt(value){const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'})}
function vitalValue(v,key){if(key==='bp')return v?.bpSys!=null||v?.bpDia!=null?`${v.bpSys??'—'}/${v.bpDia??'—'}`:'—';return v?.[key]??'—'}
function vitalText(v){return vitalColumns.filter(([key])=>vitalValue(v,key)!=='—').map(([key,label,unit])=>`${label}: ${vitalValue(v,key)} ${unit}`).join(' • ')}
function VitalCells({row}){return vitalColumns.map(([key])=>{const alerts=(row.vitals?.alerts||[]).filter(a=>key==='bp'?['bpSys','bpDia'].includes(a.field):a.field===key);const level=alerts.some(a=>a.level==='RED')?'RED':alerts.length?'YELLOW':'';return <td key={key} className={level?`vital-value-${level}`:''} title={alerts.map(a=>a.message).join(' • ')}>{vitalValue(row.vitals,key)}</td>})}
function csvCell(value){let text=String(value??'');if(/^[\s]*[=+@-]/.test(text))text=`'${text}`;return `"${text.replace(/"/g,'""')}"`}
function exportReadings(rows,date){
  const headers=['NCT','Cơ sở','Khu / tầng','Phòng','Giường','Thời điểm đo','Người ghi',...vitalColumns.map(([,label,unit])=>`${label} (${unit})`),'Cảnh báo sinh hiệu','Trạng thái xử lý','Nội dung','Xử lý / hành động','Triệu chứng','Cần bàn giao','Ca sau'];
  const lines=[headers,...rows.map(x=>[x.residentName,x.branchName,x.areaName,x.roomName,x.bedName,measuredAt(x.occurredAt),x.createdByName,...vitalColumns.map(([key])=>vitalValue(x.vitals,key)),displayLabel('alert',x.vitals?.alertLevel),attentionProgressLabel(x),x.content,x.intervention,x.vitals?.urgent?.symptoms||'',x.requiresHandover?'Có':'Không',x.followUp])];
  const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'}));
  const a=document.createElement('a');a.href=url;a.download=`Sinh-hieu-${date}.csv`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function Dashboard(){
  const {user,can}=useAuth();
  const [draft,setDraft,applied]=useQueryFilter({date:today(),q:'',readingBranch:'',level:'',view:'latest',alertPage:'1'});
  const {date,q:search,readingBranch:branch,level,view}=draft;
  const set=(key,value)=>setDraft(v=>({...v,[key]:value}));
  const setDate=v=>setDraft(old=>({...old,date:v,alertPage:'1'})),setSearch=v=>set('q',v),setBranch=v=>set('readingBranch',v),setLevel=v=>set('level',v),setView=v=>set('view',v);
  const [loaded,setD]=useState(null),[err,setErr]=useState(''),[loading,setLoading]=useState(true),[imagePreview,setImagePreview]=useState(null);
  const [refresh,setRefresh]=useState(0),[updatedAt,setUpdatedAt]=useState(null);
  const userScope=alertUserScope(user);
  const d=loaded?.scope===userScope&&loaded?.data?.date===applied.date?loaded.data:null;
  const requestSeq=useRef(0);
  useEffect(()=>{
    const seq=++requestSeq.current;let active=true;const controller=new AbortController();setLoading(true);setErr('');
    api.dashboard(applied.date,{signal:controller.signal},{q:applied.q,readingBranch:applied.readingBranch,level:applied.level,view:applied.view,alertPage:applied.alertPage}).then(r=>{if(active&&seq===requestSeq.current){setD({scope:userScope,data:r.data});setUpdatedAt(new Date().toISOString())}})
      .catch(e=>{if(active&&seq===requestSeq.current)setErr(e.message)})
      .finally(()=>{if(active&&seq===requestSeq.current)setLoading(false)});
    return()=>{active=false;controller.abort()};
  },[applied,refresh,userScope]);
  useEffect(()=>{
    const refreshNow=()=>{if(!loading)setRefresh(value=>value+1)};
    window.addEventListener('shiftcare:refresh-dashboard',refreshNow);
    return()=>window.removeEventListener('shiftcare:refresh-dashboard',refreshNow);
  },[loading]);
  useEffect(()=>{
    let opened=[];
    const beforePrint=()=>{opened=[...document.querySelectorAll('.dashboard-vital-table details')].filter(x=>!x.open);opened.forEach(x=>{x.open=true})};
    const afterPrint=()=>{opened.forEach(x=>{x.open=false});opened=[]};
    window.addEventListener('beforeprint',beforePrint);window.addEventListener('afterprint',afterPrint);
    return()=>{window.removeEventListener('beforeprint',beforePrint);window.removeEventListener('afterprint',afterPrint);afterPrint()};
  },[]);
  const branches=useMemo(()=>(d?.readingBranches||[]).slice().sort((a,b)=>a[1].localeCompare(b[1],'vi')),[d]);
  const displayRows=d?.vitalReadings||[];
  const focus=d?.careFocus||{},paging=d?.alertPagination||{page:1,pages:1,total:0};

  return <section className="care-dashboard">
    <header className="page-head"><div><h1>Điều hành chăm sóc</h1><p>{user.role==='ADMIN'?'Toàn hệ thống':user.branchName} · Phát sinh theo ngày chọn; tồn đọng tính đến hiện tại.</p></div><label className="date-filter">Ngày tổng hợp<input type="date" value={date} onChange={e=>setDate(e.target.value||today())}/></label></header>
    {err&&<div className="error" role="alert">{err} {d&&"Đang hiển thị dữ liệu lần tải thành công gần nhất."} <button className="secondary" disabled={loading} onClick={()=>setRefresh(x=>x+1)}>Thử lại</button></div>}
    {!d?(loading?<div className="page-loading"><div className="page-loading-card"><span className="loading-spinner"/><b>Đang tải dashboard...</b><small>Đang tổng hợp ca, biến động và cảnh báo tồn đọng.</small></div></div>:<div className="panel empty">Chưa tải được dữ liệu của ngày này.</div>):<>
      <h2 className="focus-section-label">Hoạt động ngày {applied.date}</h2><div className="stats stats-6 focus-stats">
        <div className="stat"><b>{d?.todayShifts??0}</b><span>Ca theo lịch ngày</span></div>
        <div className="stat"><b>{d?.uniqueResidents??0}</b><span>NCT có dữ liệu</span></div>
        <div className="stat"><b>{d?.changeLogs??0}</b><span>Biến động phát sinh ngày</span></div>
        <div className="stat"><b>{d?.resolvedToday??0}</b><span>Lượt xác nhận xử lý trong ngày</span></div>
        <div className="stat"><b>{d?.requiresHandover??0}</b><span>Lượt phát sinh cần bàn giao</span></div>
        <div className="stat"><b>{d?.pendingReceive??0}</b><span>Đã giao chưa nhận</span></div>
      </div>
      <h2 className="focus-section-label">Cảnh báo còn mở · hiện tại</h2>
      <div className="focus-kpis"><div className="stat danger-stat"><b>{focus.red??0}</b><span>NCT Đỏ cần xử lý</span></div><div className="stat warning-stat"><b>{focus.yellowPending??0}</b><span>NCT Vàng cần xử lý</span></div><div className="stat monitoring-stat"><b>{focus.monitoring??0}</b><span>NCT đang theo dõi</span></div><div className="stat"><b>{focus.total??0}</b><span>Tổng NCT chưa hoàn tất</span></div></div>
      <p className="focus-note">Tồn trước ngày chọn: <b>{focus.fromPrior??0}</b> · Phát sinh ngày chọn còn mở: <b>{focus.fromSelectedDay??0}</b>{focus.fromLater>0&&<> · Sau ngày chọn: <b>{focus.fromLater}</b></>}. Một NCT tính một lần theo cảnh báo ưu tiên; {focus.openRecords??0} lượt ghi nhận còn mở.</p>
      <div className="dashboard-grid">
        <div className="panel"><div className="panel-title"><div><h2>Việc cần xử lý / theo dõi</h2><p>Cảnh báo chưa xử lý được giữ lại qua ngày/ca cho đến khi hoàn tất.</p></div>{can('REPORT.VIEW')&&<Link to="/reports">Báo cáo quản trị →</Link>}</div>
          <div className="alert-list">{(d?.alerts||[]).map(x=><div className={`alert-row clinical-${x.level}`} key={x.id}><Link className="alert-row-link" to={`/shifts/${x.shiftId}?focusAlert=${encodeURIComponent(x.id)}&residentId=${encodeURIComponent(x.residentId)}`}><div className={`attention-dot ${x.level}`}>{x.level==='RED'?'ĐỎ':'VÀNG'}</div><div><b>{x.residentName}</b><small>{x.areaName||'—'} • {x.roomName||'—'} • {x.bedName||'—'}</small><p>{x.latestContent}</p>{x.vitals&&<small className="dashboard-alert-vitals">{vitalText(x.vitals)}</small>}</div><div className="alert-meta"><span className={`attention-status ${x.level}`}>{attentionProgressLabel(x)}</span><small>{elapsed(x.latestAt)}</small></div></Link>{x.image&&<button type="button" className="alert-thumb-button" onClick={()=>setImagePreview({src:x.image,title:`Ảnh tổn thương da — ${x.residentName}`})}><img src={x.image} alt="Ảnh tổn thương" loading="lazy" decoding="async"/><small>Xem ảnh</small></button>}</div>)}{!d?.alerts?.length&&<div className="empty compact success-empty">✓ Không còn cảnh báo Đỏ/Vàng chưa hoàn tất.</div>}</div><div className="focus-pagination"><span>{paging.total?((paging.page-1)*paging.limit+1):0}–{Math.min(paging.page*paging.limit,paging.total)} / {paging.total} NCT</span><button className="secondary" disabled={loading||paging.page<=1} onClick={()=>set('alertPage',String(paging.page-1))}>‹ Trước</button><button className="secondary" disabled={loading||paging.page>=paging.pages} onClick={()=>set('alertPage',String(paging.page+1))}>Sau ›</button></div>
        </div>
        <div className="panel"><h2>Biến động theo nhóm</h2><p className="focus-note">Phát sinh: số lượt ngày chọn. Còn mở: NCT chưa hoàn tất hiện tại, không phụ thuộc ngày.</p>
          <div className="focus-table-wrap"><table className="focus-table"><thead><tr><th>Nhóm</th><th title="Lượt phát sinh trong ngày chọn">Ngày</th><th>Đỏ</th><th>Vàng cần xử lý</th><th>Theo dõi</th><th>Còn mở</th></tr></thead><tbody>{(d.categorySummary||[]).map(r=><tr key={r.code}><td>{displayLabel('category',r.code)}</td><td>{r.events}</td><td className="focus-red">{r.red}</td><td className="focus-yellow">{r.yellowPending}</td><td>{r.monitoring}</td><td><b>{r.total}</b><div className="focus-mini-track"><i style={{width:`${100*r.total/Math.max(1,...(d.categorySummary||[]).map(a=>a.total))}%`}}/></div></td></tr>)}</tbody></table></div>
          <small>Một NCT có thể thuộc nhiều nhóm; không cộng các hàng để tính tổng NCT.</small>
          <h3 className="mt">Tình trạng ca theo lịch</h3>{(d.shiftStatus||[]).length?d.shiftStatus.map(x=><div className="bar-row" key={x.status}><span>{displayLabel('shiftStatus',x.status)}</span><b>{x.count}</b></div>):<p className="focus-note">Không có ca theo lịch ngày đã chọn.</p>}
        </div>
      </div>
      <div className="panel dashboard-vitals">
        <div className="panel-title"><div><h2>Sinh hiệu trong ngày</h2><p>Mỗi dòng là một lần ghi. Chế độ gần nhất lấy lần có sinh hiệu cuối cùng của từng NCT trong ngày; ô trống hiển thị —.</p><small>Cập nhật: {measuredAt(updatedAt)} • Ngày báo cáo: {date}</small></div><div className="actions dashboard-vital-actions"><button type="button" className="secondary" disabled={loading} onClick={()=>setRefresh(x=>x+1)}>{loading?"Đang làm mới…":"Làm mới"}</button>{can('REPORT.EXPORT')&&<><button type="button" className="secondary" disabled={loading||!displayRows.length} onClick={()=>exportReadings(displayRows,applied.date)}>Xuất CSV ({displayRows.length})</button><button type="button" className="secondary" onClick={()=>window.print()}>In báo cáo</button></>}</div></div>
        <div className="dashboard-vital-summary"><div><b>{d?.vitalSummary?.residents??0}</b><span>NCT có sinh hiệu</span></div><div><b>{d?.vitalSummary?.measurements??0}</b><span>Lần ghi sinh hiệu</span></div><div className="vital-value-RED"><b>{d?.vitalSummary?.red??0}</b><span>Lần ghi có chỉ số Đỏ</span></div><div className="vital-value-YELLOW"><b>{d?.vitalSummary?.yellow??0}</b><span>Lần ghi có chỉ số Vàng</span></div></div>
        <div className="dashboard-vital-filters"><label>Tìm NCT / vị trí / người ghi<input type="search" placeholder="Nhập tên, mã NCT, phòng…" value={search} onChange={e=>setSearch(e.target.value)}/></label>{user.role==='ADMIN'&&<label>Cơ sở<select value={branch} onChange={e=>setBranch(e.target.value)}><option value="">Tất cả cơ sở</option>{branches.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>}<label>Hiển thị<select value={view} onChange={e=>setView(e.target.value)}><option value="latest">Gần nhất theo NCT</option><option value="all">Tất cả lần ghi trong ngày</option></select></label><label>Cảnh báo sinh hiệu<select value={level} onChange={e=>setLevel(e.target.value)}><option value="">Tất cả</option><option value="RED">Đỏ</option><option value="YELLOW">Vàng</option><option value="NORMAL">Xanh</option></select></label></div>
        <p className="dashboard-vital-count">Đang hiển thị {displayRows.length} dòng • Các số tổng hợp phía trên tính toàn bộ ngày trong phạm vi tài khoản. Cảnh báo sinh hiệu và trạng thái xử lý được hiển thị riêng.</p>
        <div className="dashboard-vital-table-wrap"><table className="dashboard-vital-table"><thead><tr><th>NCT / vị trí</th><th>Thời điểm / người ghi</th>{vitalColumns.map(([key,label,unit])=><th key={key}>{label}<small>{unit}</small></th>)}<th>Cảnh báo / xử lý</th><th>Chi tiết</th></tr></thead><tbody>{displayRows.map(x=><tr key={x.id}><td><b>{x.residentName||'NCT'}</b><small>{x.branchName}</small><small>{[x.areaName,x.roomName,x.bedName].filter(Boolean).join(' • ')||'—'}</small></td><td>{measuredAt(x.occurredAt)}<small>{x.createdByName||'—'}</small></td><VitalCells row={x}/><td><span className={`dashboard-vital-level ${x.vitals?.alertLevel||'NORMAL'}`}>{displayLabel('alert',x.vitals?.alertLevel)}</span><small>{attentionProgressLabel(x)}</small></td><td><details><summary>Nội dung</summary>{(x.vitals?.alerts||[]).length>0&&<p><b>Cảnh báo:</b> {x.vitals.alerts.map(a=>a.message).join(' • ')}</p>}<p><b>Ghi nhận:</b> {x.content||'—'}</p><p><b>Xử lý:</b> {x.intervention||'—'}</p>{x.vitals?.urgent?.symptoms&&<p><b>Triệu chứng:</b> {x.vitals.urgent.symptoms}</p>}{x.requiresHandover&&<p><b>Ca sau:</b> {x.followUp||'Có yêu cầu bàn giao'}</p>}</details><Link to={`/shifts/${encodeURIComponent(x.shiftId)}?residentId=${encodeURIComponent(x.residentId)}`}>Xem ca</Link>{can('REPORT.VIEW')&&['ADMIN','BRANCH_DIRECTOR','CSKH'].includes(user.role)&&<Link to={`/reports/resident/${encodeURIComponent(x.residentId)}?from=${date}&to=${date}&branchId=${encodeURIComponent(x.branchId||'')}`}>Lịch sử NCT</Link>}</td></tr>)}{!displayRows.length&&<tr><td colSpan={11}><div className="empty compact">{d?.vitalSummary?.measurements?'Không có sinh hiệu phù hợp với bộ lọc.':'Chưa có sinh hiệu được ghi nhận trong ngày đã chọn.'}</div></td></tr>}</tbody></table></div>
      </div>

    </>}
    {imagePreview&&<div className="modal" onClick={()=>setImagePreview(null)}><div className="modal-card image-preview-modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>{imagePreview.title}</h2><button className="secondary" onClick={()=>setImagePreview(null)}>Đóng</button></div><img src={imagePreview.src} alt={imagePreview.title}/></div></div>}
  </section>;
}
