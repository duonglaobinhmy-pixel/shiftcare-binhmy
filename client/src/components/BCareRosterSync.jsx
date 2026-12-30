import {useEffect,useRef,useState} from 'react';
import {api} from '../services/api';
import CareIcon from './CareIcon';
import {rosterSyncMessage} from '../utils/roster-sync';

export default function BCareRosterSync({disabled,setParentBusy}) {
  const [options,setOptions]=useState([]),[shiftId,setShiftId]=useState('');
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[running,setRunning]=useState(false);
  const active=useRef(false), mounted=useRef(false);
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
  useEffect(()=>{mounted.current=true;load();return()=>{mounted.current=false}},[]);
  async function sync(){
    if(disabled||active.current||!shiftId)return;
    active.current=true;setRunning(true);setParentBusy(true);setMessage('');setError('');
    try{
      const result=await api.refreshShiftRoster(shiftId);
      if(mounted.current)setMessage(rosterSyncMessage(result));
    }catch(e){if(mounted.current)setError(e.message)}
    finally{active.current=false;setParentBusy(false);if(mounted.current)setRunning(false)}
  }
  return <div className="sc-setting-note" style={{display:'grid',gap:12}}>
    <h3><CareIcon name="sync" size={22}/> Đồng bộ hồ sơ NCT</h3>
    <p><b>BCare cũ → ShiftCare.</b> Cập nhật ảnh, họ tên, khu, phòng và giường của ca đang mở từ BCare. Không ghi ngược và không đổi ghi nhận cũ.</p>
    <label>Ca cần đồng bộ
      <select value={shiftId} disabled={disabled||loading||running} onChange={e=>{setShiftId(e.target.value);setMessage('');setError('')}}>
        <option value="">{loading?'Đang tải ca…':options.length?'Chọn ca đang mở':'Không có ca đang mở'}</option>
        {options.map(s=><option key={s.id} value={s.id}>{s.shiftDate} · {s.shiftType==='MORNING'?'Ca sáng':'Ca tối'} · {s.branchName||'Cơ sở'}{s.areaName?' · '+s.areaName:''}</option>)}
      </select>
    </label>
    <div className="sc-setting-actions">
      <button type="button" disabled={disabled||loading||running||!shiftId} onClick={sync}><CareIcon name="sync" size={20}/>{running?'Đang lấy dữ liệu BCare…':'Đồng bộ lại từ BCare'}</button>
      <button type="button" className="secondary" disabled={disabled||loading||running} onClick={load}>Tải danh sách ca</button>
    </div>
    {error&&<div className="error" role="alert">{error}</div>}
    {message&&<div className="sc-success" role="status">{message}</div>}
  </div>;
}
