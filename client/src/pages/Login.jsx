import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const { user, login, loading } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');

  if (user) {
    return <Navigate to={user.role === 'CSKH' ? '/cskh' : '/'} replace />;
  }

  async function submit(e) {
    e.preventDefault();
    if (loading) return;
    setErr('');
    try {
      await login(username.trim(), password);
    } catch (e) {
      setErr(e.message);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <img
          className="login-logo"
          src="/logo-binhmy.jpg"
          alt="Hệ thống dưỡng lão Bình Mỹ"
        />
        <div className="login-title">
          <h1>BÌNH MỸ CARE</h1>
          <p>ShiftCare • Sổ giao ca & Nhật ký biến động NCT</p>
        </div>
        <label>
          Tài khoản
          <input
            autoFocus
            required
            autoComplete="username"
            placeholder="Nhập tài khoản"
            value={username}
            onChange={e => setUsername(e.target.value)}
          />
        </label>
        <label>
          Mật khẩu
          <input
            type="password"
            required
            autoComplete="current-password"
            placeholder="Nhập mật khẩu"
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
        </label>
        {err && <div className="error">{err}</div>}
        <button type="submit" disabled={loading}>
          {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
        </button>
      </form>
    </div>
  );
}
