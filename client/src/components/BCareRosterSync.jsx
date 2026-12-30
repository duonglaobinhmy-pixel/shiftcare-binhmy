import {useEffect,useRef,useState} from 'react';
import {api} from '../services/api';
import CareIcon from './CareIcon';
import {rosterSyncMessage} from '../utils/roster-sync';

const formatTime=value=>value?new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):'';
const shiftLabel=s=>[s.shiftDate,s.shiftType==='MORNING'?'Ca sáng':'Ca tối',s.areaName].filter(Boolean).join(' · ');
export default function BCareRosterSync({disabled,setParentBusy}){
  const [options,setOptions]=useState([]),[shiftId,setShiftId]=useState('');
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[starting,setStarting]=useState(false),[status,setStatus]=useState(null);
  const active=useRef(false),mounted=useRef(false),polling=useRef(false),lastStatus=useRef(null),pollTimer=useRef(null);
  const groups=new Map();
  for(const s of options){const key=s.branchId||s.branchName||'Khác';if(!groups.has(key))groups.set(key,{name:s.branchName||key,shifts:[]});groups.get(key).shifts.push(s)}
  const running=!!status?.running;
  async function load(){
    if(active.current)return;
    active.current=true;setLoading(true);setError('');
    try{
      const r=await api.rosterSyncOptions();
      if(r.success!==true||!Array.isArray(r.data))throw new Error('Không tải được danh sách ca đang mở.');
      if(!mounted.current)return;
      setOptions(r.data);setShiftId(old=>r.data.some(s=>s.id===old)?old:'');
    }catch(e){if(mounted.current)setError(e.message)}
    finally{active.current=false;if(mounted.current)setLoading(false)}
  }
  async function refreshStatus(){
    if(polling.current)return lastStatus.current;
    polling.current=true;
    try{const r=await api.rosterSyncStatus();if(mounted.current){lastStatus.current=r.data;setStatus(r.data)}}
    catch(e){if(mounted.current){lastStatus.current=null;setStatus(null);setError(e.message)}}
    finally{polling.current=false}
    clearTimeout(pollTimer.current);
    if(mounted.current&&lastStatus.current?.running)pollTimer.current=setTimeout(refreshStatus,3000);
    return lastStatus.current;
  }
  useEffect(()=>{
    mounted.current=true;load();refreshStatus();
    return()=>{mounted.current=false;clearTimeout(pollTimer.current)};
  },[]);
  async function sync(all){
    if(disabled||active.current||running||!status||(!all&&!shiftId))return;
    active.current=true;setStarting(true);setParentBusy(true);setMessage('');setError('');
    try{
      if(all){
        const result=await api.syncAllRosters();
        if(!result.data?.id)throw new Error('Máy chủ chưa xác nhận phiên đồng bộ.');
        if(mounted.current){setStatus(old=>({...old,running:true,run:{...result.data,done:0}}));setMessage('Đã bắt đầu phiên đồng bộ tất cả cơ sở. Có thể rời trang trong lúc hệ thống chạy.')}
      }else{
        const result=await api.refreshShiftRoster(shiftId);
        if(mounted.current)setMessage(rosterSyncMessage(result));
      }
    }catch(e){if(mounted.current)setError(e.message)}
    finally{active.current=false;setParentBusy(false);if(mounted.current){setStarting(false);void refreshStatus()}}
  }
  const job=running?status?.run:status?.last;
  const blocked=disabled||loading||starting||running||!status;
  return <div className="sc-setting-note sc-roster-sync">
    <h3><CareIcon name="sync" size={22}/> Đồng bộ hồ sơ NCT</h3>
    <p><b>BCare cũ → ShiftCare.</b> Cập nhật hồ sơ của tất cả ca đang mở, theo đúng cơ sở/khu/phòng. Không ghi ngược, không sửa báo cáo đã khóa. Mỗi cơ sở chỉ tải một bộ hồ sơ cho một phiên đồng bộ tất cả.</p>
    <div className="sc-roster-overview">
      <div><CareIcon name="hospital"/><strong>{groups.size}</strong><small>Cơ sở có ca mở</small></div>
      <div><CareIcon name="clipboard"/><strong>{options.length}</strong><small>Ca đủ điều kiện</small></div>
      <div><CareIcon name="clock"/><strong>18:00</strong><small>{!status?'Đang kiểm tra lịch':status.schedule?.enabled&&status.schedule?.active?'Tự động mỗi ngày · giờ VN':status.schedule?.enabled?'Scheduler chưa chạy':'Đã tắt tự động'}</small></div>
    </div>
    <button type="button" disabled={blocked||!options.length} onClick={()=>sync(true)}><CareIcon name="sync" size={20}/> {starting||running?'Đang đồng bộ…':'Đồng bộ tất cả ca mở'}</button>
    <details>
      <summary>Đồng bộ riêng một ca</summary>
      <label>Ca cần đồng bộ
        <select value={shiftId} disabled={blocked} onChange={e=>{setShiftId(e.target.value);setMessage('');setError('')}}>
          <option value="">{loading?'Đang tải ca…':options.length?'Chọn ca đang mở':'Không có ca đang mở'}</option>
          {[...groups].map(([key,g])=><optgroup key={key} label={g.name}>{g.shifts.map(s=><option key={s.id} value={s.id}>{shiftLabel(s)}</option>)}</optgroup>)}
        </select>
      </label>
      <button type="button" className="secondary" disabled={blocked||!shiftId} onClick={()=>sync(false)}>Đồng bộ ca đã chọn</button>
    </details>
    <button type="button" className="secondary" disabled={loading||starting} onClick={()=>{load();refreshStatus()}}>Tải lại danh sách và trạng thái</button>
    {running&&<div className="sc-success" role="status"><b>Đang đồng bộ trên máy chủ</b>{job&&<><progress max={job.total||1} value={job.done||0}/><div>{job.done||0}/{job.total} ca · {job.succeeded||0} thành công · {job.failed||0} lỗi · {job.skipped||0} bỏ qua</div></>}</div>}
    {job&&!running&&<div className={job.failed||job.interrupted?'error':'sc-success'} role="status">
      <b>{job.interrupted?'Phiên trước bị gián đoạn; có thể chạy lại thủ công.':'Kết quả phiên gần nhất'}</b>
      <div>{job.trigger==='scheduled'?'Tự động 18:00':'Thủ công'} · {formatTime(job.finishedAt||job.startedAt)}</div>
      <div>{job.done||0}/{job.total} ca đã xử lý · {job.succeeded||0} thành công · {job.failed||0} lỗi · {job.skipped||0} bỏ qua</div>
      {job.logWarning&&<small>Không lưu được nhật ký tổng hợp.</small>}{job.error&&<small>{job.error}</small>}
    </div>}
    {!!job?.results?.length&&<div className="sc-roster-results" tabIndex={0} aria-label="Kết quả từng ca">{job.results.map(r=><div key={r.id}><CareIcon name={r.state==='success'?'check':r.state==='skipped'?'lock':'incident'}/><div><b>{r.branchName||r.branchId} · {shiftLabel(r)}</b><small>{r.state==='success'?`Thành công · ${r.receivedCount} NCT từ BCare · ${r.retainedCount} hồ sơ giữ lịch sử`:r.message}{r.auditWarning?' · Chưa ghi được audit':''}</small></div></div>)}</div>}
    {error&&<div className="error" role="alert">{error}</div>}
    {message&&<div className="sc-success" role="status">{message}</div>}
  </div>;
}
