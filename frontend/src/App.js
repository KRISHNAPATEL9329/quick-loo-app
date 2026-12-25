import React, { useEffect, useState } from 'react';
import './App.css';
import Home from './pages/Home';
import HotelManagerDashboard from './pages/HotelManagerDashboard';
import Login from './components/Login';
import { getUserTokenHistory } from './services/api';

const STORAGE_KEY = 'quickloo_current_user';
const THEME_STORAGE_KEY = 'quickloo_theme';

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch (_err) {
      return 'light';
    }
  });
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch (_err) {
      return null;
    }
  });
  const [showLogin, setShowLogin] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [tokenHistory, setTokenHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (_err) {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  useEffect(() => {
    try {
      if (user) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch (_err) {
      // ignore storage errors
    }
  }, [user]);

  const handleOpenProfile = async () => {
    if (!user) {
      setShowLogin(true);
      return;
    }
    setShowProfile(true);
    setLoadingHistory(true);
    try {
      const res = await getUserTokenHistory(user.name || user.username || '');
      setTokenHistory(Array.isArray(res?.tokens) ? res.tokens : []);
    } catch (_err) {
      setTokenHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleLogout = () => {
    setUser(null);
    setShowProfile(false);
    setTokenHistory([]);
  };

  if (showLogin && !user) {
    return (
      <Login
        onBackHome={() => setShowLogin(false)}
        onLoginSuccess={(userData) => {
          setUser(userData);
          setShowLogin(false);
        }}
      />
    );
  }

  if (user?.role === 'manager') {
    return (
      <HotelManagerDashboard
        currentUser={user}
        onLogout={handleLogout}
        onSwitchToUserView={() => setUser({ ...user, role: 'user' })}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <>
      <Home
        currentUser={user}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenLogin={() => setShowLogin(true)}
        onOpenProfile={handleOpenProfile}
        onLogout={handleLogout}
      />

      {showProfile && user && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-modal-title"
          onClick={() => setShowProfile(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.56)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 80,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '18px',
              maxWidth: '480px',
              width: '100%',
              padding: '22px',
              border: '1px solid #e2e8f0',
              boxShadow: '0 20px 44px rgba(15, 23, 42, 0.22)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '12px',
                    background: '#0f766e',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '18px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {(user.name || user.username || 'U').trim().charAt(0).toUpperCase()}
                </div>
                <div>
                  <h3 id="profile-modal-title" style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>
                    {user.name || user.username}
                  </h3>
                  <div style={{ fontSize: '13.5px', color: '#64748b' }}>
                    {user.email || 'No email'} {user.phone ? `• ${user.phone}` : ''}
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close profile dialog"
                onClick={() => setShowProfile(false)}
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '999px',
                  border: 'none',
                  background: '#f1f5f9',
                  fontWeight: 800,
                }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
              <span
                style={{
                  background: '#f0fdfa',
                  color: '#0f766e',
                  border: '1px solid #99f6e4',
                  padding: '4px 12px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                }}
              >
                Role: {user.role || 'user'}
              </span>
              {user.auth_provider && (
                <span
                  style={{
                    background: '#fffbeb',
                    color: '#b45309',
                    border: '1px solid #fde68a',
                    padding: '4px 12px',
                    borderRadius: '999px',
                    fontSize: '12px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                  }}
                >
                  Signed in via {user.auth_provider.replace('_', ' ')}
                </span>
              )}
            </div>

            <div style={{ marginBottom: '18px' }}>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a', marginBottom: '10px' }}>
                Recent Tokens ({tokenHistory.length})
              </div>

              {loadingHistory ? (
                <div style={{ fontSize: '14px', color: '#64748b' }}>Loading your tokens...</div>
              ) : tokenHistory.length === 0 ? (
                <div
                  style={{
                    fontSize: '14px',
                    color: '#475569',
                    background: '#f8fafc',
                    border: '1px dashed #cbd5e1',
                    padding: '14px',
                    borderRadius: '16px',
                  }}
                >
                  No washroom tokens yet. Select any verified washroom to book an instant pass.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '230px', overflowY: 'auto' }}>
                  {tokenHistory.map((t) => {
                    const st = String(t.status || 'PENDING').toUpperCase();
                    const pill =
                      st === 'APPROVED'
                        ? { bg: '#dcfce7', color: '#166534' }
                        : st === 'REJECTED'
                        ? { bg: '#fee2e2', color: '#991b1b' }
                        : st === 'EXPIRED'
                        ? { bg: '#f1f5f9', color: '#475569' }
                        : { bg: '#fef3c7', color: '#92400e' };
                    return (
                      <div
                        key={t.token_id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '12px 14px',
                          borderRadius: '14px',
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          fontSize: '13.5px',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 800, color: '#0f172a' }}>{t.token_code}</div>
                          <div style={{ color: '#64748b', fontSize: '12.5px' }}>{t.restroom_name}</div>
                        </div>
                        <span
                          style={{
                            padding: '4px 11px',
                            borderRadius: '999px',
                            fontWeight: 800,
                            fontSize: '11.5px',
                            background: pill.bg,
                            color: pill.color,
                          }}
                        >
                          {st}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setShowProfile(false)}
                className="ql-btn-secondary"
                style={{ flex: 1, padding: '11px', fontSize: '14px' }}
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleLogout}
                style={{
                  flex: 1,
                  padding: '11px',
                  borderRadius: '999px',
                  border: 'none',
                  background: '#ef4444',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '14px',
                }}
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}