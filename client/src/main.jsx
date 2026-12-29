import React from 'react';
import ReactDOM from 'react-dom/client';
import {BrowserRouter,Routes,Route,Navigate} from 'react-router-dom';
import {AuthProvider,useAuth} from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Residents from './pages/Residents';
import Shifts from './pages/Shifts';
import ShiftDetail from './pages/ShiftDetail';
import ShiftEntryPicker from './pages/ShiftEntryPicker';
import ShiftCurrent from './pages/ShiftCurrent';
import ShiftRecords from './pages/ShiftRecords';
import Reports from './pages/Reports';
import OperationsReports from './pages/OperationsReports';
import ShiftHistory from './pages/ShiftHistory';
import StaffReports from './pages/StaffReports';
import StaffReportDay from './pages/StaffReportDay';
import ResidentReportDetail from './pages/ResidentReportDetail';
import Audit from './pages/Audit';
import Users from './pages/Users';
import System from './pages/System';
import TechnicalReports from './pages/TechnicalReports';
import Forbidden from './pages/Forbidden';
import './styles/app.css';
import './styles/care-record-view.css';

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
