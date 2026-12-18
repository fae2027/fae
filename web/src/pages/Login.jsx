import { useEffect, useState } from 'react';
import { api, session } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useBranding } from '../branding.js';

export default function Login({ onLogin }) {
  const { t, lang, setLang } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const branding = useBranding();
  const [setup, setSetup] = useState(false);
  const [name, setName] = useState('');

  // A fresh install has no users: offer to create the first admin instead of signing in.
  useEffect(() => {
    api.get('/auth/setup').then((r) => setSetup(!!r.needsSetup)).catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = setup
        ? await api.post('/auth/setup', { email, name, password })
        : await api.post('/auth/login', { email, password });
      session.set(r.token, r.user);
      onLogin(r.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="row">
          <img src={branding?.logo || `${import.meta.env.BASE_URL}favicon.png`} className="logo" alt="" style={branding?.logo ? { width: 'auto', maxWidth: 200, height: 72, objectFit: 'contain' } : undefined} />
          <div className="spacer" />
          <button type="button" className="sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'العربية'}</button>
        </div>
        <div>
          <h1>{lang === 'ar' ? 'اتحاد المهندسين العرب' : 'Arab Engineers Union'}</h1>
          <div className="muted">{t('Conference registration & check-in')}</div>
        </div>
        {setup && <div className="alert ok">{t('First run: create the administrator account.')}</div>}
        {error && <div className="alert err">{error}</div>}
        {setup && <label className="field"><span>{t('Name')}</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>}
        <label className="field"><span>{t('Email')}</span><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" /></label>
        <label className="field"><span>{t('Password')}</span><input type="password" autoComplete={setup ? 'new-password' : 'current-password'} minLength={setup ? 10 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} required dir="ltr" /></label>
        <button className="primary" disabled={busy} style={{ justifyContent: 'center' }}>{busy ? t('Loading…') : setup ? t('Create admin account') : t('Sign in')}</button>
      </form>
    </div>
  );
}
