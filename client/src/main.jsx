import React, { lazy } from 'react';
import ReactDOM from 'react-dom/client';
import {BrowserRouter,Routes,Route,Navigate} from 'react-router-dom';
import {AuthProvider,useAuth} from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Forbidden from './pages/Forbidden';
import './styles/app.css';
import './styles/care-record-view.css';
import './styles/ai-responsive.css';

const Residents=lazy(()=>import('./pages/Residents'));
const Shifts=lazy(()=>import('./pages/Shifts'));
const ShiftDetail=lazy(()=>import('./pages/ShiftDetail'));
const ShiftEntryPicker=lazy(()=>import('./pages/ShiftEntryPicker'));
const ShiftCurrent=lazy(()=>import('./pages/ShiftCurrent'));
const ShiftRecords=lazy(()=>import('./pages/ShiftRecords'));
const Reports=lazy(()=>import('./pages/Reports'));
const OperationsReports=lazy(()=>import('./pages/OperationsReports'));
const ShiftHistory=lazy(()=>import('./pages/ShiftHistory'));
const StaffReports=lazy(()=>import('./pages/StaffReports'));
const StaffReportDay=lazy(()=>import('./pages/StaffReportDay'));
const ResidentReportDetail=lazy(()=>import('./pages/ResidentReportDetail'));
const Audit=lazy(()=>import('./pages/Audit'));
const Users=lazy(()=>import('./pages/Users'));
const System=lazy(()=>import('./pages/System'));
const TechnicalReports=lazy(()=>import('./pages/TechnicalReports'));

function ShiftLanding(){
  const {user}=useAuth();
  return user?.role==='CSKH'?<ShiftHistory/>:<ShiftDetail/>;
}
function CareEntry({children}){
  const {user}=useAuth();
  return user?.role==='CSKH'?<Navigate to="/403" replace/>:children;
}

function CustomerLanding(){
  const {user}=useAuth();
  return user?.role==='CSKH'?<Navigate to="/" replace/>:<OperationsReports customer/>;
}

function HomeLanding(){
  const {can}=useAuth();
  return can('DASHBOARD.VIEW') ? <Dashboard/> : <Navigate to="/shifts" replace/>;
}

if('serviceWorker'in navigator && import.meta.env.PROD){window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(console.warn))}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login/>}/>
          <Route path="/403" element={<Forbidden/>}/>
          <Route element={<ProtectedRoute><Layout/></ProtectedRoute>}>
            <Route index element={<HomeLanding/>}/>
            <Route path="residents" element={<Residents/>}/>
            <Route path="shifts" element={<Shifts/>}/>
            <Route path="shifts/current" element={<ShiftCurrent/>}/>
            <Route path="shifts/:id" element={<ShiftLanding/>}/>
            <Route path="shifts/:id/records/:filter" element={<ShiftRecords/>}/>
            <Route path="shifts/:id/entry" element={<CareEntry><ShiftEntryPicker/></CareEntry>}/>
            <Route path="shifts/:id/entry/:residentId" element={<CareEntry><ShiftDetail/></CareEntry>}/>
            <Route path="shift-history" element={<ProtectedRoute permission="SHIFT.VIEW"><ShiftHistory/></ProtectedRoute>}/>
            <Route path="shift-history/:id" element={<ProtectedRoute permission="SHIFT.VIEW"><ShiftHistory/></ProtectedRoute>}/>
            <Route path="cskh" element={<ProtectedRoute permission="CSKH.VIEW"><CustomerLanding/></ProtectedRoute>}/>
            <Route path="reports" element={<ProtectedRoute roles={['ADMIN','BRANCH_DIRECTOR','CSKH']} permission="REPORT.VIEW"><Reports/></ProtectedRoute>}/>
            <Route path="reports/staff" element={<ProtectedRoute roles={['ADMIN','BRANCH_DIRECTOR','CSKH']} permission="REPORT.VIEW"><StaffReports/></ProtectedRoute>}/>
            <Route path="reports/staff/day/:date" element={<ProtectedRoute roles={['ADMIN','BRANCH_DIRECTOR','CSKH']} permission="REPORT.VIEW"><StaffReportDay/></ProtectedRoute>}/>
            <Route path="reports/resident/:residentId" element={<ProtectedRoute roles={['ADMIN','BRANCH_DIRECTOR','CSKH']} permission="REPORT.VIEW"><ResidentReportDetail/></ProtectedRoute>}/>
            <Route path="audit" element={<ProtectedRoute roles={['ADMIN','BRANCH_DIRECTOR']}><Audit/></ProtectedRoute>}/>
            <Route path="users" element={<ProtectedRoute roles={['ADMIN','BRANCH_DIRECTOR','CSKH']} permission="USER.VIEW"><Users/></ProtectedRoute>}/>
            <Route path="system" element={<ProtectedRoute roles={['ADMIN']}><System/></ProtectedRoute>}/>
            <Route path="technical-reports" element={<ProtectedRoute roles={['ADMIN']}><TechnicalReports/></ProtectedRoute>}/>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
