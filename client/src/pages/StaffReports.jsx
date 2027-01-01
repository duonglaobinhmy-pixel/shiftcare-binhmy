import {useEffect,useState} from 'react';
import {useNavigate,useSearchParams} from 'react-router-dom';
import {useAuth} from '../context/AuthContext';
import {request} from '../services/api';
import '../styles/StaffReports.css';

const today=()=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const get=t=>parts.find(p=>p.type===t)?.value;return get('year')+'-'+get('month')+'-'+get('day')};
const currentMonth=()=>today().slice(0,7);
const validMonth=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m||'')&&Number(m.slice(0,4))>=1900&&Number(m.slice(0,4))<=2100;
const bounds=m=>{const [y,n]=m.split('-').map(Number);return {from:m+'-01',to:m+'-'+new Date(Date.UTC(y,n,0)).getUTCDate()}};
const nextMonth=(m,delta)=>{const [y,n]=m.split('-').map(Number);return new Date(Date.UTC(y,n-1+delta,1)).toISOString().slice(0,7)};
const cells=m=>{const {from,to}=bounds(m),a=Array((new Date(from+'T00:00:00Z').getUTCDay()+6)%7).fill(null);for(let i=1;i<=Number(to.slice(-2));i++)a.push(m+'-'+String(i).padStart(2,'0'));while(a.length%7)a.push(null);return a};
const fmt=d=>d.split('-').reverse().join('/');
const monthNames=Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0'));
export default function StaffReports(){
  const navigate=useNavigate(),[params,setParams]=useSearchParams(),{user}=useAuth();
  const month=validMonth(params.get('month'))?params.get('month'):currentMonth(),branchId=user.role==='ADMIN'?(params.get('branchId')||''):user.branchId||'',staffId=params.get('staffId')||'';
  const [year,mon]=month.split('-'),{from,to}=bounds(month),[view,setView]=useState('calendar'),[revision,setRevision]=useState(0),[loaded,setLoaded]=useState(null),[error,setError]=useState('');
  const query=new URLSearchParams({from,to,view:'roster',...(branchId?{branchId}:{}),...(staffId?{staffId}:{})}).toString();
  const identity=JSON.stringify([user.id||user.sub,user.role,user.branchId]),key=JSON.stringify([identity,query,revision]),data=loaded?.key===key?loaded.data:null;
  const options=loaded?.identity===identity?loaded.data:null;
  const loading=!data&&!error;
  useEffect(()=>{
    let alive=true;setError('');
    // Ordinary GET shares an in-flight request; obsolete responses never replace the chosen month.
    const timer=setTimeout(()=>request('/reports/staff/calendar?'+query).then(r=>{if(alive){if(!r.data)throw new Error('Thiếu dữ liệu lịch ca.');setLoaded({key,data:r.data,identity})}}).catch(e=>{if(alive)setError(e.message)}),180);
    return()=>{alive=false;clearTimeout(timer)};
  },[key]);
  function patch(changes){const next=new URLSearchParams(params);next.set('month',month);for(const [k,v] of Object.entries(changes)){if(v)next.set(k,v);else next.delete(k)}setParams(next,{replace:true})}
  function changeMonth(m){if(validMonth(m))patch({month:m})}
  function openDay(date){const q=new URLSearchParams({month,...(branchId?{branchId}:{}),...(staffId?{staffId}:{})});navigate('/reports/staff/day/'+date+'?'+q)}
  const summary=data?.summary||{},days=new Map((data?.days||[]).map(d=>[d.date,d])),years=Array.from({length:Math.max(Number(currentMonth().slice(0,4))+1,Number(year))-1899},(_,i)=>1900+i).reverse();
  const directory=(options?.staffDirectory||[]).filter(p=>!branchId||String(p.branchId)===branchId);
  return <section className="staff-roster-page">
    <header className="page-head report-page-head"><div><h1>Lịch ca nhân viên</h1><p>Phân công theo ngày bắt đầu ca; không đếm ca tối hai lần khi qua 0 giờ.</p></div><button className="secondary" disabled={!data} onClick={()=>window.print()}>In / PDF</button></header>
    <div className="panel roster-month-filters">
      <div className="roster-month-nav"><button className="secondary" disabled={month==='1900-01'} onClick={()=>changeMonth(nextMonth(month,-1))} aria-label="Tháng trước">‹</button><label>Tháng<select value={mon} onChange={e=>changeMonth(year+'-'+e.target.value)}>{monthNames.map(m=><option key={m} value={m}>{m}</option>)}</select></label><label>Năm<select value={year} onChange={e=>changeMonth(e.target.value+'-'+mon)}>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label><button className="secondary" disabled={month==='2100-12'} onClick={()=>changeMonth(nextMonth(month,1))} aria-label="Tháng sau">›</button><button className="secondary" onClick={()=>changeMonth(currentMonth())}>Tháng này</button></div>
      <div className="roster-filter-fields"><label>Cơ sở<select value={branchId} disabled={user.role!=='ADMIN'} onChange={e=>patch({branchId:e.target.value,staffId:''})}><option value="">Tất cả cơ sở</option>{(options?.branches||[]).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}{branchId&&!(options?.branches||[]).some(b=>b.id===branchId)&&<option value={branchId}>{user.branchName||'Cơ sở đã chọn'}</option>}</select></label><label>Nhân viên<select value={staffId} onChange={e=>patch({staffId:e.target.value})}><option value="">Tất cả nhân viên</option>{directory.map(p=><option key={p.id} value={p.id}>{p.employeeCode?p.employeeCode+' · ':''}{p.fullName}</option>)}{staffId&&!directory.some(p=>p.id===staffId)&&<option value={staffId}>Nhân viên đã chọn</option>}</select></label></div>
      <div className="roster-range"><strong>{fmt(from)} – {fmt(to)}</strong><button className="secondary" disabled={loading} onClick={()=>setRevision(x=>x+1)}>Tải lại</button></div>
    </div>
    {error&&<div className="error" role="alert">{error}</div>}
    {loading&&<div className="panel" role="status">Đang tải lịch tháng {mon}/{year}…</div>}
    {data&&<>
      <div className="roster-stats">{[['Ca trong tháng',summary.shiftCount],['Nhân viên có trực',summary.staffCount],['Lượt phân công sáng',summary.morning],['Lượt phân công tối',summary.night],['Chưa bàn giao',summary.handoverPending]].map(([label,n])=><div className="stat" key={label}><b>{n||0}</b><span>{label}</span></div>)}</div>
      <div className="roster-view-tabs"><button className={view==='calendar'?'':'secondary'} onClick={()=>setView('calendar')}>Lịch tháng</button><button className={view==='staff'?'':'secondary'} onClick={()=>setView('staff')}>Theo nhân viên ({summary.staffCount||0})</button></div>
      {view==='calendar'?<div className="panel roster-calendar"><div className="panel-title"><h2>Tháng {mon}/{year}</h2><span>{summary.shiftCount||0} ca · {summary.handoverDone||0} đã bàn giao</span></div>
        {!summary.shiftCount&&<p className="roster-empty">Không có ca bắt đầu trong tháng này theo bộ lọc. Dùng nút ‹ để xem tháng trước.</p>}
        <div className="roster-calendar-grid">{['T2','T3','T4','T5','T6','T7','CN'].map(d=><div className="roster-weekday" key={d}>{d}</div>)}{cells(month).map((date,i)=>{if(!date)return <div className="roster-blank" key={'blank'+i}/>;const d=days.get(date);return <button key={date} className={'roster-day '+(date===today()?'roster-today ':'')+(d?'has-roster':'')} onClick={()=>openDay(date)} aria-label={fmt(date)+' · '+(d?.shiftCount||0)+' ca'}><b>{Number(date.slice(-2))}</b>{d?<><span className="roster-morning">Sáng <strong>{d.morning}</strong></span><span className="roster-night">Tối <strong>{d.night}</strong></span>{!!d.other&&<span>Khác {d.other}</span>}{!!d.handoverPending&&<small>Chờ BG: {d.handoverPending}</small>}{!!d.unassigned&&<small>Thiếu NV: {d.unassigned}</small>}</>:<small>—</small>}</button>})}</div>
        <p className="roster-note">Sáng/Tối: số người riêng biệt theo ngày và loại ca. Chờ BG: số ca chưa bàn giao. Bấm ngày để xem chi tiết, kể cả phát sinh từ ca nguồn hôm trước.</p>
      </div>:<div className="panel"><div className="panel-title"><h2>Phân công từng nhân viên</h2><small>{data.staffDetails.length} nhân viên</small></div><div className="roster-table-wrap"><table className="roster-table"><thead><tr><th>Nhân viên / Mã NV</th><th>Cơ sở</th><th>Tổng ca</th><th>Sáng</th><th>Tối</th></tr></thead><tbody>{data.staffDetails.map(p=><tr key={p.id}><td><button className="roster-person-link" onClick={()=>{patch({staffId:p.id});setView('calendar')}}>{p.fullName}</button><small>{p.employeeCode}</small></td><td>{p.branchName||'—'}</td><td><b>{p.shiftCount}</b><div className="roster-track"><i style={{width:100*p.shiftCount/Math.max(1,...data.staffDetails.map(x=>x.shiftCount))+'%'}}/></div></td><td>{p.morning}</td><td>{p.night}</td></tr>)}{!data.staffDetails.length&&<tr><td colSpan={5}>Không có nhân viên được phân công.</td></tr>}</tbody></table></div></div>}
    </>}
  </section>
}
