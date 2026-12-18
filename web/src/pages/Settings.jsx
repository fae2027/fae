import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Field, useToast } from '../components/ui.jsx';

const REQUIRABLE = [['full_name', 'Full name'], ['email', 'Email'], ['country', 'Country'], ['phone', 'Phone'], ['organization', 'Organization'], ['full_name_ar', 'Full name (Arabic)']];

export default function Settings({ user }) {
  const { t } = useI18n();
  const toast = useToast();
  const [s, setS] = useState(null);
  const [pw, setPw] = useState({ current: '', next: '' });
  const isAdmin = user.role === 'admin';

  useEffect(() => { api.get('/settings').then((r) => setS(r.settings)).catch((e) => toast(e.message, 'err')); }, [toast]);
  if (!s) return <div className="muted">{t('Loading…')}</div>;

  const set = (k) => (e) => setS((x) => ({ ...x, [k]: e.target.value }));
  const toggleReq = (k) => setS((x) => ({ ...x, required_fields: x.required_fields.includes(k) ? x.required_fields.filter((f) => f !== k) : [...x.required_fields, k] }));
  const save = async () => {
    try {
      const r = await api.put('/settings', { ...s, required_fields: [...new Set(['full_name', ...s.required_fields])] });
      setS(r.settings);
      toast(t('Saved'), 'ok');
    } catch (e) { toast(e.message, 'err'); }
  };
  const changePw = async () => {
    try { await api.post('/auth/password', pw); setPw({ current: '', next: '' }); toast(t('Saved'), 'ok'); } catch (e) { toast(e.message, 'err'); }
  };

  return (
    <div className="grid" style={{ gap: 16, maxWidth: 900 }}>
      <div className="page-head"><h1>{t('Settings')}</h1></div>
      {isAdmin && <LogoCard />}
      <fieldset disabled={!isAdmin} style={{ border: 0, padding: 0, margin: 0 }} className="grid">
        <div className="card">
          <h2>{t('Event')}</h2>
          <div className="form-grid">
            <Field label={t('Event name (English)')}><input value={s.event_name_en} onChange={set('event_name_en')} /></Field>
            <Field label={t('Event name (Arabic)')}><input dir="rtl" value={s.event_name_ar} onChange={set('event_name_ar')} /></Field>
            <Field label={t('Dates')}><input value={s.event_dates} onChange={set('event_dates')} placeholder="15–17 March 2027 · ١٥–١٧ مارس ٢٠٢٧" /></Field>
            <Field label={t('Venue')}><input value={s.event_venue} onChange={set('event_venue')} /></Field>
            <Field label={t('City')}><input value={s.event_city} onChange={set('event_city')} /></Field>
            <Field label={t('Contact email')}><input dir="ltr" value={s.contact_email} onChange={set('contact_email')} /></Field>
          </div>
        </div>
        <div className="card">
          <h2>{t('Required fields')}</h2>
          <div className="row">{REQUIRABLE.map(([k, l]) => (
            <label key={k} className="row" style={{ gap: 4, marginInlineEnd: 12 }}>
              <input type="checkbox" checked={k === 'full_name' || s.required_fields.includes(k)} disabled={k === 'full_name'} onChange={() => toggleReq(k)} /> {t(l)}
            </label>
          ))}</div>
        </div>
        <div className="card">
          <h2>{t('Invitation email')}</h2>
          <p className="muted small">Placeholders: {'{{full_name}} {{full_name_ar}} {{code}} {{event_name_en}} {{event_name_ar}} {{event_dates}} {{event_venue}} {{event_city}}'}</p>
          <div className="grid" style={{ gap: 12 }}>
            <Field label={t('Subject')}><input value={s.email_subject} onChange={set('email_subject')} /></Field>
            <Field label={t('Message (English)')}><textarea value={s.email_intro_en} onChange={set('email_intro_en')} /></Field>
            <Field label={t('Message (Arabic)')}><textarea dir="rtl" value={s.email_intro_ar} onChange={set('email_intro_ar')} /></Field>
          </div>
        </div>
        {isAdmin && <div><button className="primary" onClick={save}>{t('Save')}</button></div>}
      </fieldset>
      <div className="card">
        <h2>{t('Change password')}</h2>
        <div className="form-grid">
          <Field label={t('Current password')}><input type="password" dir="ltr" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label={t('New password')}><input type="password" dir="ltr" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} placeholder="≥ 10" /></Field>
        </div>
        <div style={{ marginTop: 12 }}><button onClick={changePw} disabled={!pw.current || pw.next.length < 10}>{t('Save')}</button></div>
      </div>
    </div>
  );
}

function LogoCard() {
  const { t } = useI18n();
  const toast = useToast();
  const [logo, setLogo] = useState(null);
  useEffect(() => { api.get('/branding').then((b) => setLogo(b.logo)).catch(() => {}); }, []);
  const save = async (value) => {
    try {
      await api.put('/settings/logo', { logo: value });
      setLogo(value || null);
      window.dispatchEvent(new Event('fae:branding'));
      toast(t('Saved'), 'ok');
    } catch (e) { toast(e.message, 'err'); }
  };
  const pick = (file) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) { toast('PNG / JPG', 'err'); return; }
    const reader = new FileReader();
    reader.onload = () => save(reader.result);
    reader.readAsDataURL(file);
  };
  return (
    <div className="card">
      <h2>{t('Logo')}</h2>
      <p className="muted small">{t('Shown on the sign-in page, the dashboard, badges, invitation emails and the mobile app. PNG or JPG, up to 1 MB.')}</p>
      <div className="row">
        {logo ? <img src={logo} alt="" style={{ maxHeight: 90, maxWidth: 220, border: '1px solid var(--border)', borderRadius: 8, padding: 6, background: '#fff' }} /> : <span className="badge warn">{t('No logo uploaded yet')}</span>}
        <label className="btn">{t('Upload logo')}<input type="file" accept="image/png,image/jpeg" style={{ display: 'none' }} onChange={(e) => pick(e.target.files[0])} /></label>
        {logo && <button className="danger" onClick={() => save('')}>{t('Delete')}</button>}
      </div>
    </div>
  );
}
