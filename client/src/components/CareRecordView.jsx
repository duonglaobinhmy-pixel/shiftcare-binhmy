import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { displayLabel } from '../utils/display-labels';
import { recordPresentation, recordTime, recordedVitals, safeRecordImage, hasValue } from '../utils/care-record-view';

function Status({meta}) {
  return <span className={'sc-record-status sc-tone-'+meta.tone}>{meta.alertLabel && meta.alertLabel+' · '}{meta.status}</span>;
}
export function CareRecordCard({row,onOpen,carried=false}) {
  const meta=recordPresentation(row);
  return <article className={'sc-record-card sc-tone-'+meta.tone} data-record-id={row.id}>
    <button type="button" className="sc-record-hit" aria-haspopup="dialog" onClick={()=>onOpen(row)}>
      <span className="sc-record-icon" aria-hidden="true">{meta.icon}</span>
      <span className="sc-record-copy">
        <span className="sc-record-top"><strong>{row.residentName||'Người cao tuổi'}</strong><Status meta={meta}/></span>
        <span className="sc-record-meta">{meta.title} · {recordTime(row.occurredAt||row.createdAt)}</span>
        {meta.location&&<span className="sc-record-meta">{meta.location}</span>}
        <span className="sc-record-summary">{row.content||'Chưa nhập nội dung'}</span>
        <span className="sc-record-foot">{carried&&row.sourceShiftDate?'↪ Tồn ca '+row.sourceShiftDate:row.requiresHandover?'↪ Cần bàn giao':row.createdByName?'Người ghi: '+row.createdByName:''}</span>
      </span>
      <span className="sc-record-arrow" aria-hidden="true">›</span>
    </button>
  </article>;
}

function Detail({label,value}) {
  return hasValue(value)?<div><dt>{label}</dt><dd>{value}</dd></div>:null;
}
function Note({title,children}) {
  return <section className="sc-record-note"><h3>{title}</h3><p>{children}</p></section>;
}

export function CareRecordDrawer({row,onClose,children,carried=false}) {
  const ref=useRef(null),closeRef=useRef(null),titleId=useId();
  const meta=recordPresentation(row),vitals=recordedVitals(row);
  useEffect(()=>{
    const dialog=ref.current, previous=document.activeElement;
    const surfaces=[document.documentElement,document.body,...document.querySelectorAll('.app-content-scroll')];
    const saved=surfaces.map(el=>[el,el.style.getPropertyValue('overflow-y'),el.style.getPropertyPriority('overflow-y')]);
    surfaces.forEach(el=>el.style.setProperty('overflow-y','hidden','important'));
    if(!dialog.open)dialog.showModal();
    closeRef.current?.focus({preventScroll:true});
    return()=>{
      if(dialog.open)dialog.close();
      saved.forEach(([el,v,p])=>v?el.style.setProperty('overflow-y',v,p):el.style.removeProperty('overflow-y'));
      if(previous?.isConnected)previous.focus({preventScroll:true});
    };
  },[]);
  const urgent=row.vitals?.urgent;
  return createPortal(<dialog className="sc-record-drawer" ref={ref} aria-labelledby={titleId}
    onCancel={e=>{e.preventDefault();onClose()}}>
    <header className="sc-record-drawer-head">
      <span className="sc-record-icon" aria-hidden="true">{meta.icon}</span>
      <div><span className="sc-record-meta">Chi tiết ghi nhận</span><h2 id={titleId}>{meta.title}</h2></div>
      <button type="button" className="sc-record-close" ref={closeRef} onClick={onClose} aria-label="Đóng chi tiết">×</button>
    </header>
    <div className="sc-record-drawer-body">
      <div className="sc-record-person">
        <strong>{row.residentName||'Người cao tuổi'}</strong>
        {meta.location&&<span>{meta.location}</span>}
        <Status meta={meta}/>
      </div>
      <dl className="sc-record-detail-grid">
        <Detail label="Thời điểm" value={recordTime(row.occurredAt||row.createdAt)}/>
        <Detail label="Người ghi" value={row.createdByName}/>
        <Detail label="Người thực hiện" value={row.performerStaffName||row.performerName}/>
        <Detail label="Tình trạng NCT" value={row.residentStatus&&displayLabel('resident',row.residentStatus)}/>
        <Detail label="Phân loại" value={meta.categories}/>
        <Detail label="Sự kiện" value={meta.events}/>
        <Detail label="Ưu tiên" value={row.priority&&displayLabel('priority',row.priority)}/>
        <Detail label="Ca gốc" value={carried||row.sourceShiftDate?[row.sourceShiftDate,row.sourceShiftType&&displayLabel('shiftType',row.sourceShiftType)].filter(Boolean).join(' · '):''}/>
      </dl>
      <Note title="📝 Nội dung ghi nhận">{row.content||'Chưa nhập nội dung'}</Note>
      {vitals.length>0&&<section className="sc-record-note"><h3>🩺 Dấu hiệu sinh tồn</h3><div className="sc-record-vitals">{vitals.map(v=><div key={v.key}><small>{v.label}</small><strong>{v.value} <span>{v.unit}</span></strong></div>)}</div></section>}
      {row.insulin?.given&&<Note title="💉 Insulin">{row.insulin.medicationName||'Insulin'} · {row.insulin.dose} {row.insulin.unit||'IU'}</Note>}
      {urgent&&<Note title="⚠️ Ghi nhận cảnh báo đỏ">{[urgent.confirmed?'Đã xác nhận chỉ số và tình trạng NCT':'Ghi nhận cảnh báo Đỏ',urgent.action,urgent.symptoms&&'Triệu chứng: '+urgent.symptoms].filter(Boolean).join(' · ')}</Note>}
      {row.intervention&&<Note title="🤲 Xử lý ban đầu">{row.intervention}</Note>}
      {row.notifiedTo&&<Note title="🔔 Đã thông báo">{row.notifiedTo}</Note>}
      {row.resolutionNote&&<section className="sc-record-note"><h3>✓ Kết quả xử lý</h3><p>{row.resolutionNote}</p><small>{[row.resolvedByName,row.resolvedAt&&recordTime(row.resolvedAt)].filter(Boolean).join(' · ')}</small></section>}
      {(row.requiresHandover||row.followUp)&&<Note title="↪ Theo dõi / bàn giao">{row.followUp||'Chưa ghi nội dung theo dõi'}</Note>}
      {row.woundImages?.some(i=>safeRecordImage(i.dataUrl||i.url))&&<section className="sc-record-note"><h3>📷 Ảnh đã lưu</h3><div className="sc-record-images">{row.woundImages.map((i,index)=>{const src=safeRecordImage(i.dataUrl||i.url);return src?<img key={i.id||index} src={src} loading="lazy" alt={'Ảnh ghi nhận '+(index+1)}/>:null})}</div></section>}
      <dl className="sc-record-detail-grid"><Detail label="Ngày tạo" value={row.createdAt&&recordTime(row.createdAt)}/><Detail label="Cập nhật" value={[row.updatedByName,row.updatedAt&&recordTime(row.updatedAt)].filter(Boolean).join(' · ')}/></dl>
    </div>
    <footer className="sc-record-drawer-actions">{children}<button type="button" className="secondary" onClick={onClose}>Đóng</button></footer>
  </dialog>,document.body);
}
