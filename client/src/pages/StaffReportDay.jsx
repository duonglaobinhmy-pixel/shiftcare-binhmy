import { attentionProgressLabel } from '../utils/attention-progress.js';
import { displayLabel } from '../utils/display-labels';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { request } from '../services/api';

const shiftLabel = t => displayLabel('shiftType', t, 'Ca');

function formatDate(v) {
  if (!v) return '—';
  const [y, m, d] = String(v).split('-');
  return `${d}/${m}/${y}`;
}

function timeVN(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value));
}

function levelText(level) {
  if (level === 'RED') return 'ĐỎ';
  if (level === 'YELLOW') return 'VÀNG';
  return displayLabel('alert', level);
}

function ResolutionJournal({event}){
  return <div className="activity-action"><b>Kết quả xác nhận xử lý:</b> {event.resolutionNote||'Không có nội dung kết quả'}
    <div><small>Ghi nhận gốc: {shiftLabel(event.sourceShiftType)} {formatDate(event.sourceShiftDate)} · {timeVN(event.sourceOccurredAt)}</small></div>
    {event.sourceContent&&<div><small>{event.sourceContent}</small></div>}
    <small>{event.resolvedByName||'—'} · {timeVN(event.resolvedAt)}{event.resolutionUpdatedAt?' · Cập nhật kết quả: '+timeVN(event.resolutionUpdatedAt):''}</small>
  </div>
}
function ResidentJournal({shifts}){
  const [q,setQ]=useState(''),[limit,setLimit]=useState(10);
  const groups=useMemo(()=>{
    const map=new Map();
    for(const shift of shifts){
      for(const [kind,rows] of [['record',shift.changes||[]],['resolution',shift.resolutionEvents||[]]]){
        for(const row of rows){
          if(!row.residentId)continue;
          const key=JSON.stringify([String(shift.branchId),String(row.residentId)]);
          if(!map.has(key))map.set(key,{key,name:row.residentName||'NCT',branchName:shift.branchName||row.branchName||'',entries:[]});
          map.get(key).entries.push({kind,row,shift,at:kind==='resolution'?row.resolvedAt:row.occurredAt||row.createdAt});
        }
      }
    }
    return [...map.values()].map(g=>({...g,entries:g.entries.sort((a,b)=>(Date.parse(a.at)||0)-(Date.parse(b.at)||0)||a.kind.localeCompare(b.kind)||String(a.row.id).localeCompare(String(b.row.id)))})).sort((a,b)=>a.name.localeCompare(b.name,'vi'));
  },[shifts]);
  const normalize=v=>String(v||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').toLowerCase();
  const filtered=groups.filter(g=>normalize(g.name+' '+g.branchName).includes(normalize(q.trim())));
  return <div className="panel"><div className="panel-title"><div><h2>Nhật ký biến động và xử lý theo NCT</h2><p>Các ghi nhận độc lập được giữ nguyên, sắp xếp theo thời gian thật. Chỉ kết quả được xác nhận mới tính là xử lý xong.</p></div><span>{filtered.length} NCT</span></div>
    <label>Tìm người cao tuổi<input type="search" value={q} placeholder="Tên NCT hoặc cơ sở" onChange={e=>{setQ(e.target.value);setLimit(10)}}/></label>
    <div className="day-shift-list" style={{marginTop:12}}>{filtered.slice(0,limit).map(g=><article className="day-detail-block" key={g.key}><div className="day-detail-block-title"><div><h3>{g.name}</h3><small>{g.branchName}</small></div><span>{g.entries.filter(e=>e.kind==='record').length} ghi nhận · {g.entries.filter(e=>e.kind==='resolution').length} kết quả xử lý</span></div>
      <div className="day-activity-list">{g.entries.map(({kind,row,shift,at})=><div className={'day-activity-item '+(kind==='record'?row.attentionLevel||'':'')} key={kind+':'+row.id}><div className="day-activity-time" style={{overflowWrap:'anywhere'}}>{timeVN(at)}</div><div className="day-activity-main"><div className="day-activity-title"><b>{shiftLabel(shift.shiftType)} · {formatDate(shift.shiftDate)}</b><span className="handover-badge">{kind==='resolution'?'Xác nhận xử lý':'Ghi nhận mới'}</span></div>
        {kind==='resolution'?<ResolutionJournal event={row}/>:<><small>{displayLabel('category',row.category)}{row.attentionLevel?' · Trạng thái hiện tại: '+attentionProgressLabel(row):''}</small><p>{row.content||'—'}</p>{row.intervention&&<div className="activity-action"><b>Xử lý ban đầu:</b> {row.intervention}</div>}{row.followUp&&<p><b>Theo dõi tiếp:</b> {row.followUp}</p>}{row.resolutionNote&&!row.resolvedInShiftId&&<p><b>Kết quả lưu trên ghi nhận (chưa xác định ca xử lý):</b> {row.resolutionNote}</p>}<small>{row.performerStaffName||row.createdByName||''}</small></>}
        <Link className="report-back-link" to={`/shifts/${shift.id}`}>Xem ca nguồn / xử lý →</Link></div></div>)}</div></article>)}</div>
    {!filtered.length&&<div className="empty compact">Không có ghi nhận hoặc kết quả xử lý phù hợp.</div>}
    {filtered.length>limit&&<button className="secondary" onClick={()=>setLimit(n=>n+10)}>Xem thêm 10 NCT</button>}
  </div>
}

export default function StaffReportDay() {
  const { date } = useParams();
  const [searchParams] = useSearchParams();
  const branchId = searchParams.get('branchId') || '';
  const staffId = searchParams.get('staffId') || '';
  const month = searchParams.get('month') || String(date || '').slice(0, 7);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [view,setView]=useState('journal');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setData(null);
    setErr('');
    request('/reports/staff/day?'+new URLSearchParams({date,branchId,staffId,basis:'shift'}))
      .then(r => { if (alive) setData(r.data || null); })
      .catch(e => { if (alive) setErr(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [date, branchId, staffId]);

  const backQs = useMemo(() => {
    const q = new URLSearchParams();
    q.set('month', month);
    if (branchId) q.set('branchId', branchId);
    if (staffId) q.set('staffId', staffId);
    return q.toString();
  }, [month, branchId, staffId]);

  const summary = data?.summary || {};

  return (
    <section>
      <header className="page-head report-page-head">
        <div>
          <Link className="report-back-link" to={`/reports/staff?${backQs}`}>← Quay lại lịch tháng</Link>
          <h1>Chi tiết ca bắt đầu ngày {formatDate(date)}</h1>
          <p>Theo ngày bắt đầu ca. Hiển thị toàn bộ ghi nhận thuộc từng ca, kể cả ghi nhận sau 0 giờ hoặc lưu muộn.</p>
        </div>
        <div className="actions report-top-actions">
          <button className="secondary" onClick={() => window.print()}>In / PDF</button>
        </div>
      </header>

      {err && <div className="error">{err}</div>}

      {loading ? (
        <div className="page-loading">
          <div className="page-loading-card">
            <span className="loading-spinner" />
            <b>Đang tải chi tiết ngày...</b>
          </div>
        </div>
      ) : data ? (
        <>
          <div className="stats report-kpis day-detail-kpis">
            <div className="stat"><b>{summary.shiftCount || 0}</b><span>Ca</span></div>
            <div className="stat"><b>{summary.staffCount || 0}</b><span>Nhân viên</span></div>
            <div className="stat"><b>{summary.changeCount || 0}</b><span>Biến động</span></div>
            <div className="stat"><b>{summary.toiletingCount || 0}</b><span>Tiêu / tiểu</span></div>
            <div className="stat danger"><b>{summary.redCount || 0}</b><span>Đỏ</span></div>
            <div className="stat warning"><b>{summary.yellowCount || 0}</b><span>Vàng</span></div>
            <div className="stat success-stat"><b>{summary.handoverDone || 0}</b><span>Đã bàn giao</span></div>
          </div>

          <div className="actions" style={{margin:'12px 0',flexWrap:'wrap'}}><button className={view==='journal'?'':'secondary'} onClick={()=>setView('journal')}>Nhật ký theo NCT</button><button className={view==='shift'?'':'secondary'} onClick={()=>setView('shift')}>Chi tiết từng ca</button><span>{summary.resolutionCount||0} kết quả xác nhận xử lý (không cộng vào biến động mới)</span></div>
          {view==='journal'?<ResidentJournal key={date+branchId+staffId} shifts={data.shifts||[]}/>:<div className="day-shift-list">
            {(data?.shifts || []).map(shift => (
              <article className="day-shift-card" key={shift.id}>
                <div className="day-shift-head">
                  <div>
                    <div className="day-shift-title-row">
                      <h2>{shiftLabel(shift.shiftType)}</h2>
                      <span className={`handover-badge ${shift.handover?.confirmedAt ? 'done' : 'pending'}`}>
                        {shift.handover?.confirmedAt ? '✅ Đã bàn giao' : '⏳ Chưa bàn giao'}
                      </span>
                    </div>
                    <p>{shift.branchName || '—'} · {shift.areaName || 'Toàn cơ sở'}</p>
                    {shift.shiftDate !== date && (
                      <small className="overnight-note">Ca nguồn ngày {formatDate(shift.shiftDate)} có phát sinh trong ngày đang xem.</small>
                    )}
                  </div>
                  <Link className="secondary button-link" to={`/shifts/${shift.id}`}>Mở ca →</Link>
                </div>

                <div className="day-shift-staff">
                  <b>Nhân sự trực</b>
                  <div className="staff-chip-list">
                    {(shift.staff || []).map(p => (
                      <span key={p.id}>
                        {p.fullName}{p.employeeCode ? ` #${p.employeeCode}` : ''}{p.isPrimary ? ' · Ghi chính' : ''}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="day-shift-mini-kpis">
                  <span>📝 <b>{shift.changeCount || 0}</b> biến động</span>
                  <span>🚽 <b>{shift.toiletingCount || 0}</b> tiêu/tiểu</span>
                  <span>🔴 <b>{shift.redCount || 0}</b> đỏ</span>
                  <span>🟡 <b>{shift.yellowCount || 0}</b> vàng</span>
                </div>

                {(shift.resolutionEvents||[]).length>0&&<div className="day-shift-staff"><b>Kết quả xử lý trong ca ({shift.resolutionEvents.length})</b><div className="day-activity-list">{shift.resolutionEvents.map(event=><div key={event.id} className="day-activity-item"><div className="day-activity-time" style={{overflowWrap:'anywhere'}}>{timeVN(event.resolvedAt)}</div><div className="day-activity-main"><b>{event.residentName}</b><ResolutionJournal event={event}/></div></div>)}</div></div>}
                <div className="day-detail-columns">
                  <div className="day-detail-block">
                    <div className="day-detail-block-title"><h3>Biến động trong ca</h3><span>{shift.changes?.length || 0}</span></div>
                    {(shift.changes || []).length ? (
                      <div className="day-activity-list">
                        {shift.changes.map(c => (
                          <div className={`day-activity-item ${c.attentionLevel || ''}`} key={c.id}>
                            <div className="day-activity-time" style={{overflowWrap:'anywhere'}}>{timeVN(c.occurredAt || c.createdAt)}</div>
                            <div className="day-activity-main">
                              <div className="day-activity-title">
                                <b>{c.residentName || 'NCT'}</b>
                                {c.attentionLevel && <span className={`activity-level ${c.attentionLevel}`}>{levelText(c.attentionLevel)} · {attentionProgressLabel(c)}</span>}
                              </div>
                              <small>{displayLabel('category', c.category)} · {displayLabel('event', c.eventType)}</small>
                              <p>{c.content || '—'}</p>
                              {c.intervention && <div className="activity-action"><b>Xử lý:</b> {c.intervention}</div>}
                              {c.vitals && (
                                <div className="activity-vitals">
                                  {c.vitals.pulse != null && <span>Mạch {c.vitals.pulse} lần/phút</span>}
                                  {c.vitals.temperature != null && <span>Nhiệt độ {c.vitals.temperature}°C</span>}
                                  {c.vitals.bpSys != null && c.vitals.bpDia != null && <span>Huyết áp {c.vitals.bpSys}/{c.vitals.bpDia} mmHg</span>}
                                  {c.vitals.spo2 != null && <span>SpO₂ {c.vitals.spo2}%</span>}
                                  {c.vitals.respiratoryRate != null && <span>Nhịp thở {c.vitals.respiratoryRate} lần/phút</span>}
                                  {c.vitals.bloodGlucose != null && <span>Đường huyết {c.vitals.bloodGlucose} mg/dL</span>}
                                </div>
                              )}
                              {!!c.imageCount && <small>📷 {c.imageCount} ảnh thêm</small>}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : <div className="empty compact">Chưa có biến động thuộc ca này.</div>}
                  </div>

                  <div className="day-detail-block">
                    <div className="day-detail-block-title"><h3>Tiêu / tiểu trong ca</h3><span>{shift.toilets?.length || 0}</span></div>
                    {(shift.toilets || []).length ? (
                      <div className="day-activity-list">
                        {shift.toilets.map(t => (
                          <div className="day-activity-item toilet" key={t.id}>
                            <div className="day-activity-time" style={{overflowWrap:'anywhere'}}>{timeVN(t.createdAt)}</div>
                            <div className="day-activity-main">
                              <b>{t.residentName || 'NCT'}</b>
                              <p>Tiêu: {displayLabel('bowel', t.bowelStatus)} · Tiểu: {displayLabel('urine', t.urineStatus)}</p>
                              {t.urineDetail && <small>{t.urineDetail}</small>}
                              {t.note && <small>Ghi chú: {t.note}</small>}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : <div className="empty compact">Chưa có ghi nhận tiêu/tiểu thuộc ca này.</div>}
                  </div>
                </div>
              </article>
            ))}

            {!data?.shifts?.length && (
              <div className="panel"><div className="empty">Không có ca bắt đầu vào ngày này theo bộ lọc.</div></div>
            )}
          </div>}
        </>
      ) : null}
    </section>
  );
}
