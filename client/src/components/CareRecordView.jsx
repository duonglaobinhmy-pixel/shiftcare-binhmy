import { hasInitialAction } from '../utils/attention-progress.js';
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { displayLabel } from '../utils/display-labels';
import CareIcon from './CareIcon';
import ResidentAvatar from './ResidentAvatar';
import { recordPresentation, recordPortrait, recordTime, recordedVitals, safeRecordImage, hasValue } from '../utils/care-record-view';

function Status({meta}) {
  return <span className={'sc-record-status sc-tone-'+meta.tone}><CareIcon name={meta.tone==='done'?'check':meta.alertLabel?'incident':'note'} size={15}/>{meta.alertLabel && meta.alertLabel+' · '}{meta.status}</span>;
}
function Priority({meta}){
  return meta.priority?<span className={'sc-record-priority sc-priority-'+meta.priority.tone}>{meta.priority.label}</span>:null;
}
const vitalIcons={pulse:'trend',temperature:'temperature',bpSys:'pressure',bpDia:'pressure',spo2:'oxygen',respiratoryRate:'lungs',bloodGlucose:'drop'};
function VitalSummary({row}){
  const values=recordedVitals(row);
  const bpSys=values.find(v=>v.key==='bpSys'),bpDia=values.find(v=>v.key==='bpDia');
  const combined=bpSys&&bpDia?values.filter(v=>!['bpSys','bpDia'].includes(v.key)).concat({key:'bpSys',label:'Huyết áp',value:bpSys.value+'/'+bpDia.value,unit:'mmHg'}):values;
  return combined.length>0?<span className="sc-card-vitals">{combined.map(v=><span key={v.key} className="sc-card-vital"><CareIcon name={vitalIcons[v.key]} size={18}/><span>{v.label} <b>{v.value} {v.unit}</b></span></span>)}</span>:null;
}
function Portrait({row,roster,meta,size='large'}){
  return <span className="sc-record-portrait">
    <ResidentAvatar name={row.residentName} image={recordPortrait(row,roster)} size={size}/>
    <span className={'sc-event-icon sc-event-'+meta.icon}><CareIcon name={meta.icon} size={21}/></span>
  </span>;
}
export function CareRecordCard({row,onOpen,carried=false,roster=[]}) {
  const meta=recordPresentation(row);
  const person=row.performerStaffName||row.performerName;
  return <article className={'sc-record-card sc-tone-'+meta.tone} data-record-id={row.id}>
    <button type="button" className="sc-record-hit" aria-haspopup="dialog" onClick={()=>onOpen(row)}>
      <Portrait row={row} roster={roster} meta={meta}/>
      <span className="sc-record-copy">
        <span className="sc-record-top"><strong>{row.residentName||'Người cao tuổi'}</strong><Priority meta={meta}/></span>
        <span className="sc-record-heading"><CareIcon name={meta.icon} size={19}/><b>{meta.title}</b><Status meta={meta}/></span>
        <span className="sc-record-location">{meta.location&&<span><CareIcon name="location" size={16}/>{meta.location}</span>}<span><CareIcon name="clock" size={16}/>{recordTime(row.occurredAt||row.createdAt)}</span></span>
        <span className="sc-record-summary">{row.content||'Chưa nhập nội dung'}</span>
        <VitalSummary row={row}/>
        {(row.intervention||row.attentionLevel)&&<span className="sc-record-intervention"><CareIcon name={hasInitialAction(row.intervention)?'check':'note'} size={17}/><span><b>Xử lý ban đầu:</b> {row.intervention||'Chưa ghi'}</span></span>}
        <span className="sc-record-foot">
          {person&&<span><CareIcon name="person" size={16}/>Thực hiện: {person}</span>}
          {row.createdByName&&<span><CareIcon name="note" size={16}/>Người ghi: {row.createdByName}</span>}
          {carried&&row.sourceShiftDate?<span><CareIcon name="handover" size={16}/>Tồn ca {row.sourceShiftDate}</span>:row.requiresHandover&&<span><CareIcon name="handover" size={16}/>Cần bàn giao</span>}
        </span>
      </span>
      <span className="sc-record-open"><span>Xem chi tiết</span><CareIcon name="arrow" size={20}/></span>
    </button>
  </article>;
}

function Detail({label,value}) {
  return hasValue(value)?<div><dt>{label}</dt><dd>{value}</dd></div>:null;
}
function Note({title,icon='note',children}) {
  return <section className="sc-record-note"><h3><CareIcon name={icon} size={20}/>{title}</h3><p>{children}</p></section>;
}

export function CareRecordDrawer({row,onClose,children,carried=false,roster=[]}) {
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
  return createPortal(<dialog className="sc-record-drawer"
    ref={ref} aria-labelledby={titleId}
    onCancel={e=>{e.preventDefault();onClose()}}
    onClick={e=>{
      if(e.target !== e.currentTarget) return;
  
      const rect = e.currentTarget.getBoundingClientRect();
  
      if(
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) onClose();
    }}>
    <header className="sc-record-drawer-head">
      <span className={"sc-record-icon sc-event-"+meta.icon}><CareIcon name={meta.icon} size={25}/></span>
      <div><span className="sc-record-meta">Chi tiết ghi nhận</span><h2 id={titleId}>{meta.title}</h2></div>
      <button type="button" className="sc-record-close" ref={closeRef} onClick={onClose} aria-label="Đóng chi tiết"><CareIcon name="close"/></button>
    </header>
    <div className="sc-record-drawer-body">
      <div className="sc-record-person">
        <Portrait row={row} roster={roster} meta={meta} size="hero"/>
        <div className="sc-record-person-info"><strong>{row.residentName||'Người cao tuổi'}</strong>
          {meta.location&&<span>{meta.location}</span>}
          <Priority meta={meta}/><Status meta={meta}/>
        </div>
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
      <Note title="Nội dung ghi nhận" icon="note">{row.content||'Chưa nhập nội dung'}</Note>
      {vitals.length>0&&<section className="sc-record-note"><h3><CareIcon name="health"/>Dấu hiệu sinh tồn</h3><div className="sc-record-vitals">{vitals.map(v=><div key={v.key}><small><CareIcon name={vitalIcons[v.key]} size={18}/>{v.label}</small><strong>{v.value} <span>{v.unit}</span></strong></div>)}</div></section>}
      {row.insulin?.given&&<Note title="Insulin" icon="syringe">{row.insulin.medicationName||'Insulin'} · {row.insulin.dose} {row.insulin.unit||'IU'}</Note>}
      {urgent&&<Note title="Ghi nhận cảnh báo đỏ" icon="incident">{[urgent.confirmed?'Đã xác nhận chỉ số và tình trạng NCT':'Ghi nhận cảnh báo Đỏ',urgent.action,urgent.symptoms&&'Triệu chứng: '+urgent.symptoms].filter(Boolean).join(' · ')}</Note>}
      {(row.intervention||row.attentionLevel)&&<Note title="Xử lý ban đầu" icon={hasInitialAction(row.intervention)?'check':'note'}>{row.intervention||'Chưa ghi'}</Note>}
      {row.notifiedTo&&<Note title="Đã thông báo" icon="bell">{row.notifiedTo}</Note>}
      {row.resolutionNote&&<section className="sc-record-note"><h3><CareIcon name="check"/>Kết quả xử lý</h3><p>{row.resolutionNote}</p><small>{[row.resolvedByName,row.resolvedAt&&recordTime(row.resolvedAt)].filter(Boolean).join(' · ')}</small></section>}
      {(row.requiresHandover||row.followUp)&&<Note title="Theo dõi / bàn giao" icon="handover">{row.followUp||'Chưa ghi nội dung theo dõi'}</Note>}
      {row.woundImages?.some(i=>safeRecordImage(i.dataUrl||i.url))&&<section className="sc-record-note"><h3><CareIcon name="camera"/>Ảnh đã lưu</h3><div className="sc-record-images">{row.woundImages.map((i,index)=>{const src=safeRecordImage(i.dataUrl||i.url);return src?<img key={i.id||index} src={src} loading="lazy" alt={'Ảnh ghi nhận '+(index+1)}/>:null})}</div></section>}
      <dl className="sc-record-detail-grid"><Detail label="Ngày tạo" value={row.createdAt&&recordTime(row.createdAt)}/><Detail label="Cập nhật" value={[row.updatedByName,row.updatedAt&&recordTime(row.updatedAt)].filter(Boolean).join(' · ')}/></dl>
    </div>
    <footer className="sc-record-drawer-actions">{children}<button type="button" className="secondary" onClick={onClose}>Đóng</button></footer>
  </dialog>,document.body);
}
