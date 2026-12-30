import { useEffect,useRef,useSyncExternalStore } from 'react';
import { useLocation,useNavigate } from 'react-router-dom';
import { api,getToken } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { alertSnapshot,alertUserScope } from '../utils/alert-snapshot';

function beep(){try{const AudioContext=window.AudioContext||window.webkitAudioContext,ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain();osc.frequency.value=880;gain.gain.setValueAtTime(.08,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.35);osc.connect(gain);gain.connect(ctx.destination);osc.onended=()=>ctx.close().catch(()=>{});osc.start();osc.stop(ctx.currentTime+.35)}catch{}}
export default function AlertBell(){
  const navigate=useNavigate(),{pathname}=useLocation(),{user,can}=useAuth(),token=getToken();
  const userScope=alertUserScope(user);
  const canViewDashboard=can('DASHBOARD.VIEW');
  const snapshot=useSyncExternalStore(alertSnapshot.subscribe,()=>alertSnapshot.get(token),()=>null);
  const last=useRef({token:'',userScope:'',red:null});
  useEffect(()=>{
    // The dashboard already returns the same global outstanding counts.
    // Only if landing outside dashboard, attempt the lightweight endpoint once.
    if(!canViewDashboard||pathname==='/'||!alertSnapshot.claimInitial(token))return;
    api.alertCounts().catch(()=>{});
  },[canViewDashboard,pathname,token,userScope]);
  useEffect(()=>{
    if(last.current.token!==token||last.current.userScope!==userScope)last.current={token,userScope,red:null};
    if(!canViewDashboard||!snapshot||snapshot.stale)return;
    const next=snapshot.red;
    if(last.current.red!==null&&next>last.current.red){
      beep();
      try{if('Notification'in window&&Notification.permission==='granted')new Notification('BCARE có cảnh báo Đỏ mới',{body:'Mở hệ thống để xử lý ngay.'})}catch{}
    }
    last.current.red=next;
  },[snapshot,token,canViewDashboard,userScope]);
  function open(){
    // Opening dashboard reuses its real report request. On dashboard, use its refresh button.
    if(pathname!=='/')navigate('/');
    else window.dispatchEvent(new Event('shiftcare:refresh-dashboard'));
  }
  if(!canViewDashboard)return null;
  const red=snapshot?.red||0,yellow=snapshot?.yellow||0,total=red+yellow,available=snapshot&&!snapshot.stale;
  const label=available?`${red} Đỏ, ${yellow} Vàng · dữ liệu lúc ${new Date(snapshot.updatedAt).toLocaleTimeString('vi-VN')} · bấm xem/cập nhật`:'Cảnh báo chưa cập nhật · bấm để xem dữ liệu mới';
  return <button type="button" className={`alert-bell ${red&&available?'urgent':''}`} onClick={open} title={label} aria-label={label}><span>🔔</span>{!available?<b>?</b>:total>0&&<b>{total>99?'99+':total}</b>}</button>
}
