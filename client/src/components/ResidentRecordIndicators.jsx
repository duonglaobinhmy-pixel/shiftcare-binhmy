import CareIcon from './CareIcon';
import {recordIcons} from '../utils/resident-record-summary';
import {displayLabel} from '../utils/display-labels';
import '../styles/resident-record-indicators.css';

export function ResidentRecordIcons({summary,onOpen}){
  const groups=[['current','Trong ca',false],['carried','Tồn ca trước',true]];
  return <>{groups.map(([key,label,carried])=>{
    const icons=recordIcons(summary?.[key]||[]);
    if(!icons.length)return null;
    return <span className="sc-roster-icon-group" key={key}>
      <span className="sc-roster-icon-label">{label}</span>
      {icons.map(({row,meta})=><button type="button" key={meta.icon} className={'sc-roster-event sc-event-'+meta.icon+' sc-roster-'+meta.tone}
        aria-label={label+' · '+meta.title+' · '+meta.status+' · Xem chi tiết'} title={label+' · '+meta.title+' · '+meta.status}
        onClick={event=>{event.stopPropagation();onOpen(row,carried)}}><CareIcon name={meta.icon} size={20}/></button>)}
    </span>
  })}</>;
}
export function ResidentRecordCount({summary}){
  const current=summary?.current.length||0,carried=summary?.carried.length||0;
  return <div className="sc-roster-count"><span><b>{current}</b> lượt mới</span>{carried>0&&<span className="sc-roster-pending"><CareIcon name="handover" size={17}/> {carried} tồn ca trước</span>}</div>;
}
export function ResidentRecordStatus({summary,derivedStatus}){
  const current=summary?.current.length||0,carried=summary?.carried||[];
  const alert=carried.some(row=>row.attentionLevel==='RED'&&row.attentionStatus==='OPEN')?'red':carried.some(row=>row.attentionLevel==='YELLOW'&&row.attentionStatus==='OPEN')?'amber':'pending';
  const status=current===0?'Chưa ghi mới trong ca':displayLabel('recording',derivedStatus==='NO_RECORDED_CHANGE'||!derivedStatus?'RECORDED_CHANGE':derivedStatus);
  return <div className="sc-roster-state">
    {!!carried.length&&<span className={'sc-roster-status sc-roster-'+alert}><CareIcon name={alert==='pending'?'handover':'incident'} size={18}/>{alert==='red'?'Cảnh báo đỏ tồn ca trước':alert==='amber'?'Cảnh báo vàng tồn ca trước':carried.some(row=>row.requiresHandover&&row.followUpStatus!=='RESOLVED')?'Cần bàn giao · tồn ca trước':'Có việc tồn cần theo dõi'}</span>}
    <span className={'badge resident-status-badge '+(current===0?'NO_RECORDED_CHANGE':derivedStatus||'RECORDED_CHANGE')}><CareIcon name={current?'check':'clock'} size={15}/> {status}</span>
  </div>;
}
