import CareIcon from './CareIcon';
import { displayLabel } from '../utils/display-labels';
import { Component, Suspense, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import PWAStatus from './PWAStatus';
import AlertBell from './AlertBell';
import AIChat from './AIChat';

const MENU_ITEMS=[
  {to:'/',label:'Tổng quan',permission:'DASHBOARD.VIEW',icon:'home',end:true},
  {to:'/shifts',label:'Ca chăm sóc',permission:'SHIFT.VIEW',icon:'health'},
  {to:'/shift-history',label:'Báo cáo từng ca',permission:'SHIFT.VIEW',icon:'clipboard'},
  // {to:'/residents',label:'Nhập nhanh NCT',permission:'CARE.VIEW',icon:'+'},
  {to:'/reports',label:'Báo cáo biến động',permission:'REPORT.VIEW',icon:'trend',end:true},
  {to:'/reports/staff',label:'Báo cáo ca nhân viên',permission:'REPORT.VIEW',icon:'people'},
  {to:'/cskh',label:'Chăm sóc khách hàng',permission:'CSKH.VIEW',icon:'heart'},
  {to:'/users',label:'Tài khoản & nhân sự',permission:'USER.VIEW',icon:'id'},
  {to:'/system',label:'Cài đặt hệ thống',permission:'SYSTEM.VIEW',icon:'settings',adminOnly:true},
  {to:'/technical-reports',label:'Báo cáo kỹ thuật',permission:'SYSTEM.VIEW',icon:'chart',adminOnly:true}
];

class RouteBoundary extends Component {
  constructor(props){super(props);this.state={failed:false}}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?<div className="panel error" role="alert">Không mở được chức năng. Nếu hệ thống vừa cập nhật, hãy tải lại trang.<button type="button" className="secondary" onClick={()=>window.location.reload()}>Tải lại trang</button></div>:this.props.children}
}

export default function Layout(){
  const location=useLocation();
  const {user,logout,can}=useAuth();
  const [collapsed,setCollapsed]=useState(()=>{try{return window.matchMedia?.('(max-width: 900px)')?.matches||localStorage.getItem('shiftcare_sidebar_collapsed')==='1'}catch{return false}});
  const visibleMenus=useMemo(()=>MENU_ITEMS.filter(item=>!(user?.role==='CSKH'&&item.to==='/cskh')&&(!item.adminOnly||user?.role==='ADMIN')&&can(item.permission)).map(item=>user?.role==='CSKH'&&item.to==='/users'?{...item,label:'Nhân sự cơ sở'}:item),[can,user?.role]);
  useEffect(()=>{try{localStorage.setItem('shiftcare_sidebar_collapsed',collapsed?'1':'0')}catch{}},[collapsed]);
  useEffect(()=>{
    const media=window.matchMedia?.('(max-width: 900px)');
    if(!media)return undefined;
    const onChange=event=>{if(event.matches)setCollapsed(true)};
    if(media.matches)setCollapsed(true);
    media.addEventListener?.('change',onChange);
    return()=>media.removeEventListener?.('change',onChange);
  },[]);
  const closeMobileMenu=()=>{if(window.matchMedia?.('(max-width: 900px)')?.matches)setCollapsed(true)};

  return <div className={`app-shell ${collapsed?'sidebar-collapsed':''}`}>
    <aside className="app-sidebar">
      <button type="button" className="sidebar-edge-toggle" onClick={()=>setCollapsed(v=>!v)} title={collapsed?'Mở rộng trình đơn':'Thu gọn trình đơn'} aria-label={collapsed?'Mở rộng trình đơn':'Thu gọn trình đơn'}><CareIcon name={collapsed?'arrow':'back'}/></button>
      <div className="sidebar-brand">
        <img src="/logo-binhmy.jpg" alt="Bình Mỹ Care" className="sidebar-logo"/>
        {!collapsed&&<div className="sidebar-brand-text"><strong>BÌNH MỸ CARE</strong><span>Chăm Sóc Thông Minh • v12</span></div>}
      </div>
      <nav className="sidebar-nav">
        {visibleMenus.map(item=><NavLink key={item.to} to={item.to} end={item.end} title={collapsed?item.label:undefined} onClick={closeMobileMenu} className={({isActive})=>isActive?'active':''}>
          <span className="sidebar-nav-icon" aria-hidden="true"><CareIcon name={item.icon} size={23}/></span>
          {!collapsed&&<span className="sidebar-nav-label">{item.label}</span>}
        </NavLink>)}
      </nav>
      <div className="sidebar-footer">
        {!collapsed?<>
          <div className="sidebar-user-info"><strong>{user?.fullName||user?.username||'Người dùng'}</strong><span>{displayLabel('role',user?.role,'')}</span><span>{user?.branchName||'Toàn hệ thống'}</span></div>
          <button type="button" className="sidebar-logout" onClick={logout}>Đăng xuất</button>
        </>:<>
          <div className="sidebar-user-avatar" title={user?.fullName||user?.username||'Người dùng'}>{String(user?.fullName||user?.username||'U').trim().charAt(0).toUpperCase()}</div>
          <button type="button" className="sidebar-logout-compact" onClick={logout} title="Đăng xuất" aria-label="Đăng xuất"><CareIcon name="logout"/></button>
        </>}
      </div>
    </aside>
    <main className="app-main">
      <header className="app-topbar"><button type="button" className="mobile-menu-toggle" onClick={()=>setCollapsed(v=>!v)} aria-label="Trình đơn"><CareIcon name="menu"/></button><div className="app-topbar-right"><PWAStatus/><AlertBell/></div></header>
      <div className="app-content-scroll"><RouteBoundary key={location.pathname}><Suspense fallback={<div className="page-loading" role="status"><div className="page-loading-card"><span className="loading-spinner"/><b>Đang mở chức năng…</b></div></div>}><Outlet/></Suspense></RouteBoundary></div>
    </main>
    <AIChat/>
  </div>;
}
