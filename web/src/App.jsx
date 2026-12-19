import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api, session } from './api.js';
import { useI18n } from './i18n.jsx';
import { useBranding } from './branding.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Attendees from './pages/Attendees.jsx';
import ImportPage from './pages/Import.jsx';
import Invitations from './pages/Invitations.jsx';
import CheckIn from './pages/CheckIn.jsx';
import Users from './pages/Users.jsx';
import Settings from './pages/Settings.jsx';
import Activity from './pages/Activity.jsx';
import Reports from './pages/Reports.jsx';
import Tables from './pages/Tables.jsx';

export default function App() {
  const { t, lang, setLang } = useI18n();
  const [user, setUser] = useState(session.user);
  const branding = useBranding();

  useEffect(() => {
    const onLogout = () => setUser(null);
    window.addEventListener('fae:logout', onLogout);
    if (session.token) api.get('/auth/me').then((r) => setUser(r.user)).catch(() => {});
    return () => window.removeEventListener('fae:logout', onLogout);
  }, []);

  if (!user) return <Login onLogin={setUser} />;

  const logout = () => { session.clear(); setUser(null); };
  const isAdmin = user.role === 'admin';
  const isStaff = isAdmin || user.role === 'staff';
  const langBtn = <button onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'العربية'}</button>;

  const links = [
    isStaff && ['/', 'Dashboard'],
    isStaff && ['/attendees', 'Attendees'],
    isStaff && ['/import', 'Import'],
    isStaff && ['/invitations', 'Invitations'],
    ['/checkin', 'Check-in'],
    isStaff && ['/reports', 'Attendance report'],
    isStaff && ['/tables', 'Dinner tables'],
    isAdmin && ['/users', 'Users'],
    isStaff && ['/settings', 'Settings'],
    isAdmin && ['/activity', 'Activity log'],
  ].filter(Boolean);

  return (
    <div className="layout">
      <div className="topbar">{branding?.logo ? <img src={branding.logo} alt="" style={{ height: 30, background: '#fff', borderRadius: 4, padding: 2 }} /> : <b>FAE</b>}<div className="spacer" />{langBtn}<button onClick={logout}>{t('Sign out')}</button></div>
      <aside className="sidebar">
        <div className="brand">
          {branding?.logo && <img src={branding.logo} alt="" className="brand-logo" />}
          <b>{lang === 'ar' ? 'اتحاد المهندسين العرب' : 'Arab Engineers Union'}</b>
          <span>{t('Conference registration & check-in')}</span>
        </div>
        <nav className="nav">
          {links.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{t(label)}</NavLink>)}
        </nav>
        <div className="side-foot">
          <div style={{ marginBottom: 8 }}>{user.name}<br /><span style={{ opacity: .7 }}>{user.email}</span></div>
          <div className="row">{langBtn}<button onClick={logout}>{t('Sign out')}</button></div>
        </div>
      </aside>
      <main className="main">
        <Routes>
          {isStaff && <Route path="/" element={<Dashboard />} />}
          {isStaff && <Route path="/attendees" element={<Attendees user={user} />} />}
          {isStaff && <Route path="/import" element={<ImportPage />} />}
          {isStaff && <Route path="/invitations" element={<Invitations />} />}
          <Route path="/checkin" element={<CheckIn user={user} />} />
          {isStaff && <Route path="/reports" element={<Reports />} />}
          {isStaff && <Route path="/tables" element={<Tables />} />}
          {isAdmin && <Route path="/users" element={<Users me={user} />} />}
          {isStaff && <Route path="/settings" element={<Settings user={user} />} />}
          {isAdmin && <Route path="/activity" element={<Activity />} />}
          <Route path="*" element={<Navigate to={isStaff ? '/' : '/checkin'} replace />} />
        </Routes>
      </main>
    </div>
  );
}
