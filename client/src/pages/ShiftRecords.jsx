import ResidentAvatar from '../components/ResidentAvatar';
import { CareRecordCard, CareRecordDrawer } from '../components/CareRecordView';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

const labels={roster:'NCT trong ca',residents:'NCT có biến động',entries:'Lượt ghi nhận',red:'Đỏ chưa xử lý',yellow:'Vàng chưa hoàn tất',handover:'Cần bàn giao'};
export default function ShiftRecords(){
  const {id,filter}=useParams();
  const {can}=useAuth();
  const [data,setData]=useState(null),[error,setError]=useState('');
  const [selected,setSelected]=useState(null);
  useEffect(()=>{setSelected(null)},[id,filter]);
  useEffect(()=>{let active=true;setData(null);setError('');api.shift(id).then(r=>active&&setData(r.data)).catch(e=>active&&setError(e.message));return()=>{active=false}},[id]);
  const rows=useMemo(()=>{
    const changes=data?.changes||[];
    const pending=[...changes,...(data?.carriedForward||[])];
    if(filter==='red'||filter==='yellow')return pending.filter(x=>x.attentionLevel===(filter==='red'?'RED':'YELLOW')&&x.attentionStatus==='OPEN');
    if(filter==='handover')return pending.filter(x=>x.requiresHandover);
    return changes;
  },[data,filter]);
  const residents=useMemo(()=>{
    const all=data?.residents||[];
    if(filter==='residents')return all.filter(r=>(data?.changes||[]).some(x=>String(x.residentId)===String(r.residentId)));
    return all;
  },[data,filter]);
  return <section className="shift-records-page">
    <header className="page-head"><div><Link className="report-back-link" to={`/shifts/${id}`}>← Quay về ca trực</Link><h1>{labels[filter]||'Ghi nhận trong ca'}</h1><p>{data?.shift?.branchName||''} · {data?.shift?.shiftDate||''}</p></div></header>
    {error&&<div className="error">{error}</div>}
    {!data&&!error&&<div className="page-loading">Đang tải ghi nhận…</div>}
    {data&&(['roster','residents'].includes(filter)?<div className="cards">{residents.map(r=>{
      const count=(data.changes||[]).filter(x=>String(x.residentId)===String(r.residentId)).length;
      return <div key={r.id||r.residentId} className="log-card sc-roster-card"><ResidentAvatar name={r.fullName} image={r.image} size="roster"/><div><b>{r.fullName}</b><p>{r.areaName} · {r.roomName} · {r.bedName}</p><small>{count} lượt ghi nhận</small></div><Link to={`/shifts/${id}/entry/${encodeURIComponent(r.residentId)}?mode=quick`}>Xem / ghi nhận →</Link></div>})}</div>:<div className="sc-care-list">{rows.map(x=><CareRecordCard key={x.id} row={x} roster={data.residents} carried={x.shiftId!==id} onOpen={setSelected}/>)}</div>)}
    {selected&&data&&<CareRecordDrawer row={selected} roster={data.residents} carried={selected.shiftId!==id} onClose={()=>setSelected(null)}>
      <Link className="button-link" to={`/shifts/${id}/entry/${encodeURIComponent(selected.residentId)}?mode=quick`}>Xem NCT</Link>
      {selected.shiftId===id&&can('CARE.UPDATE')&&data.shift?.status==='OPEN'&&<Link className="button-link secondary" to={`/shifts/${id}/entry/${encodeURIComponent(selected.residentId)}?mode=full&edit=${encodeURIComponent(selected.id)}&returnTo=${encodeURIComponent(filter)}`}>Sửa ghi nhận</Link>}
    </CareRecordDrawer>}
    {data&&(['roster','residents'].includes(filter)?!residents.length:!rows.length)&&<div className="empty compact">Không có ghi nhận phù hợp.</div>}
  </section>;
}
