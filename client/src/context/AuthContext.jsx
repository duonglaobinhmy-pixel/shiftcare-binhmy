import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {alertSnapshot,alertUserScope} from '../utils/alert-snapshot';
import { api, getToken, setToken } from '../services/api';

const AuthContext = createContext(null);

const FALLBACK_PERMISSIONS = {
  ADMIN: ['*'],
  BRANCH_DIRECTOR: [
    'DASHBOARD.VIEW',
    'SHIFT.VIEW', 'SHIFT.CREATE', 'SHIFT.UPDATE',
    'CARE.VIEW', 'CARE.CREATE', 'CARE.UPDATE',
    'HANDOVER.VIEW', 'HANDOVER.SIGN', 'HANDOVER.RECEIVE',
    'MEDICAL.VIEW', 'MEDICAL.CREATE', 'MEDICAL.UPDATE', 'MEDICAL.STOP', 'MEDICAL.ADMINISTER',
    'REPORT.VIEW', 'REPORT.EXPORT',
    'CSKH.VIEW', 'CSKH.CREATE', 'CSKH.UPDATE',
    'FOLLOWUP.VIEW', 'FOLLOWUP.UPDATE',
    'AUDIT.VIEW',
    'USER.VIEW', 'USER.CREATE', 'USER.UPDATE', 'USER.DELETE',
    'SYSTEM.VIEW',
  ],
  CSKH: [
    'DASHBOARD.VIEW', 'SHIFT.VIEW', 'CARE.VIEW', 'HANDOVER.VIEW',
    'REPORT.VIEW', 'REPORT.EXPORT',
    'CSKH.VIEW', 'USER.VIEW',
  ],
  CARE_SHARED: [
    'FOLLOWUP.VIEW', 'FOLLOWUP.UPDATE',
    'SHIFT.VIEW', 'SHIFT.CREATE',
    'CARE.VIEW', 'CARE.CREATE', 'CARE.UPDATE',
    'HANDOVER.VIEW', 'HANDOVER.SIGN', 'HANDOVER.RECEIVE',
    'MEDICAL.VIEW', 'MEDICAL.ADMINISTER',
  ],
};

export function userCan(user, permission) {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (user.role === 'CSKH') {
    const allowed=FALLBACK_PERMISSIONS.CSKH;
    return allowed.includes(permission)&&(permission.endsWith('.VIEW')||(Array.isArray(user.permissions)?user.permissions:allowed).includes(permission));
  }
  if (user.role === 'CARE_SHARED' && ['SHIFT.CREATE', 'CARE.UPDATE'].includes(permission)) return true;
  const permissions = Array.isArray(user.permissions)
    ? user.permissions
    : (FALLBACK_PERMISSIONS[user.role] || []);
  return permissions.includes('*') || permissions.includes(permission);
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('shiftcare_user') || 'null'); }
    catch { return null; }
  });
  const [loading, setLoading] = useState(false);

  const saveUser = useCallback(next => {
    const serialized=next?JSON.stringify(next):null;
    let previous=null;
    try{previous=JSON.parse(localStorage.getItem('shiftcare_user')||'null')}catch{}
    if(alertUserScope(previous)!==alertUserScope(next))alertSnapshot.reset();
    setUser(current=>JSON.stringify(current)===JSON.stringify(next)?current:next);
    if (serialized && localStorage.getItem('shiftcare_user')!==serialized) localStorage.setItem('shiftcare_user',serialized);
    else if(!serialized) localStorage.removeItem('shiftcare_user');
  }, []);

  async function login(username, password) {
    setLoading(true);
    try {
      const r = await api.login({ username, password });
      setToken(r.token);
      saveUser(r.user);
      return r.user;
    } finally {
      setLoading(false);
    }
  }

  const logout = useCallback(() => {
    setToken('');
    saveUser(null);
  }, [saveUser]);

  const refreshUser = useCallback(async () => {
    const token=getToken();
    if(!token)return null;
    const r = await api.me();
    if(getToken()!==token)return null;
    const next = r.user || r.data || null;
    if (!next) throw new Error('Không đọc được thông tin tài khoản.');
    saveUser(next);
    return next;
  }, [saveUser]);

  useEffect(() => {
    if (user) { const token=getToken(); refreshUser().catch(e=>{if(getToken()===token && [401,403].includes(e.status))logout()}); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Permissions can change while a shared iPad session remains signed in.
  useEffect(()=>{
    const refresh=()=>{const token=getToken();if(token)refreshUser().catch(e=>{if(getToken()===token&&[401,403].includes(e.status))logout()})};
    const visible=()=>{if(document.visibilityState==='visible')refresh()};
    window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',visible);
    return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visible)};
  },[refreshUser,logout]);

  const can = useCallback(permission => userCan(user, permission), [user]);
  const value = useMemo(() => ({ user, loading, login, logout, refreshUser, can }), [user, loading, logout, refreshUser, can]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
