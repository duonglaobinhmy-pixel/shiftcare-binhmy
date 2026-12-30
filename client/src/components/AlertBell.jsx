import { useEffect,useRef,useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

function beep(){try{const AudioContext=window.AudioContext||window.webkitAudioContext,ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain();osc.frequency.value=880;gain.gain.setValueAtTime(.08,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.35);osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.35)}catch{}}
export default function AlertBell(){
  const navigate=useNavigate(),{can,user}=useAuth(),[red,setRed]=useState(0),[yellow,setYellow]=useState(0),[available,setAvailable]=useState(false),lastRed=useRef(null);
  const canViewDashboard=can('DASHBOARD.VIEW');
  useEffect(()=>{
    if(!canViewDashboard)return;
    let active=true,timer;
    lastRed.current=null;setRed(0);setYellow(0);setAvailable(false);
    async function load(){
      try{
        const d=(await api.alertCounts()).data;
        if(!active)return;
        const next=Number(d.openRed||0);
        if(lastRed.current!==null&&next>lastRed.current){
          beep();
          if('Notification'in window&&Notification.permission==='granted')new Notification('BCARE có cảnh báo Đỏ mới',{body:'Mở hệ thống để xử lý ngay.'});
        }
        lastRed.current=next;setRed(next);setYellow(Number(d.openYellow||0));setAvailable(true);
      }catch{if(active)setAvailable(false)}finally{if(active)timer=setTimeout(load,20000)}
    }
    load();
    return()=>{active=false;clearTimeout(timer)};
  },[canViewDashboard,user?.id,user?.sub,user?.branchId,user?.role]);
  async function open(){if('Notification'in window&&Notification.permission==='default')try{await Notification.requestPermission()}catch{}navigate('/')}
  if(!canViewDashboard)return null;
  const total=red+yellow;return <button type="button" className={`alert-bell ${red?'urgent':''}`} onClick={open} title={available?`${red} cảnh báo Đỏ, ${yellow} cảnh báo Vàng chưa xử lý`:"Chưa cập nhật được số cảnh báo"} aria-label={available?`Cảnh báo chưa xử lý: ${total}`:"Chưa cập nhật được số cảnh báo"}><span>🔔</span>{!available?<b>?</b>:total>0&&<b>{total>99?'99+':total}</b>}</button>
}
