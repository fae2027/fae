import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Field, useToast } from '../components/ui.jsx';

const REQUIRABLE = [['full_name', 'Full name'], ['email', 'Email'], ['country', 'Country'], ['phone', 'Phone'], ['organization', 'Organization'], ['full_name_ar', 'Full name (Arabic)'], ['membership_no', 'Membership no.'], ['division', 'Division']];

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
      {isAdmin && <LogoCard which="logo2" />}
      {isAdmin && <LogoCard which="signature" />}
      {isAdmin && <EmailCard me={user} />}
      <fieldset disabled={!isAdmin} style={{ border: 0, padding: 0, margin: 0 }} className="grid">
        <div className="card">
          <h2>{t('Event')}</h2>
          <div className="form-grid">
            <Field label={t('Event name (English)')}><input value={s.event_name_en} onChange={set('event_name_en')} /></Field>
            <Field label={t('Event name (Arabic)')}><input dir="rtl" value={s.event_name_ar} onChange={set('event_name_ar')} /></Field>
            <Field label={t('Tagline (Arabic)')}><input dir="rtl" value={s.event_tagline_ar ?? ''} onChange={set('event_tagline_ar')} /></Field>
            <Field label={t('Dates')}><input value={s.event_dates} onChange={set('event_dates')} placeholder="31 يناير – 3 فبراير 2027" /></Field>
            <Field label={t('Hijri dates')}><input dir="rtl" value={s.event_dates_hijri ?? ''} onChange={set('event_dates_hijri')} /></Field>
            <Field label={t('Time')}><input dir="rtl" value={s.event_time ?? ''} onChange={set('event_time')} /></Field>
            <Field label={t('Venue')}><input value={s.event_venue} onChange={set('event_venue')} /></Field>
            <Field label={t('City')}><input value={s.event_city} onChange={set('event_city')} /></Field>
            <Field label={t('Default title above the name on the QR page (when the attendee has no academic title)')}><input value={s.qr_name_title ?? ''} onChange={set('qr_name_title')} placeholder="مهندس" /></Field>
            <Field label={t('Location link (Google Maps)')}><input dir="ltr" value={s.maps_url ?? ''} onChange={set('maps_url')} placeholder="https://maps.app.goo.gl/…" /></Field>
            <Field label={t('Phone for enquiries / RSVP')}><input dir="ltr" value={s.contact_phone ?? ''} onChange={set('contact_phone')} /></Field>
            <Field label={t('Contact email')}><input dir="ltr" value={s.contact_email} onChange={set('contact_email')} /></Field>
          </div>
        </div>
        <div className="card">
          <h2>{t('Invitation card')}</h2>
          <div className="form-grid">
            <Field label={t('Greeting line')}><input dir="rtl" value={s.invite_greeting_ar ?? ''} onChange={set('invite_greeting_ar')} /></Field>
            <Field label={t('Line after the name')}><input dir="rtl" value={s.invite_purpose_ar ?? ''} onChange={set('invite_purpose_ar')} /></Field>
            <Field label={t('Instructions line')}><input dir="rtl" value={s.invite_note_ar ?? ''} onChange={set('invite_note_ar')} /></Field>
            <Field label={t('Signatory name')}><input dir="rtl" value={s.signatory_name ?? ''} onChange={set('signatory_name')} /></Field>
            <Field label={t('Signatory title')}><input dir="rtl" value={s.signatory_title ?? ''} onChange={set('signatory_title')} /></Field>
          </div>
          <p className="muted small">{t('Leave a field empty to hide it on the invitation.')}</p>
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

function LogoCard({ which = 'logo' }) {
  const { t } = useI18n();
  const toast = useToast();
  const [logo, setLogo] = useState(null);
  useEffect(() => {
    if (which !== 'logo') api.get('/settings').then((r) => setLogo(r.settings[which] || null)).catch(() => {});
    else api.get('/branding').then((b) => setLogo(b.logo)).catch(() => {});
  }, [which]);
  const save = async (value) => {
    try {
      await api.put('/settings/logo', { logo: value, which });
      if (which !== 'logo') { const r = await api.get('/settings'); setLogo(r.settings[which] || null); } else setLogo(value || null);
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
      <h2>{which === 'signature' ? t('Signature') : which === 'logo2' ? t('Second logo (left of invitations)') : t('Logo')}</h2>
      <p className="muted small">{which === 'signature' ? t('Printed above the signatory name on invitation emails and QR pages. Use a PNG with a transparent background, up to 1 MB.') : which === 'logo2' ? t('Shown on the left of invitation emails and QR pages, with the main logo on the right. PNG or JPG, up to 1 MB.') : t('Shown on the sign-in page, the dashboard, badges, invitation emails and the mobile app. PNG or JPG, up to 1 MB.')}</p>
      <div className="row">
        {logo ? <img src={logo} alt="" style={{ maxHeight: 90, maxWidth: 220, border: '1px solid var(--border)', borderRadius: 8, padding: 6, background: '#fff' }} /> : <span className="badge warn">{t('No logo uploaded yet')}</span>}
        <label className="btn">{t('Upload logo')}<input type="file" accept="image/png,image/jpeg" style={{ display: 'none' }} onChange={(e) => pick(e.target.files[0])} /></label>
        {logo && <button className="danger" onClick={() => save('')}>{t('Delete')}</button>}
      </div>
    </div>
  );
}

const PROVIDERS = {
  gmail: { host: 'smtp.gmail.com', port: 465, secure: true },
  outlook: { host: 'smtp.office365.com', port: 587, secure: false },
};
const providerOf = (host) => Object.keys(PROVIDERS).find((k) => PROVIDERS[k].host === host) || (host ? 'other' : 'gmail');

// Email sending: a Gmail (or other) account the invitations are sent from.
function EmailCard({ me }) {
  const { t } = useI18n();
  const toast = useToast();
  const [m, setM] = useState(null);
  const [pass, setPass] = useState('');
  const [name, setName] = useState('');
  const [testTo, setTestTo] = useState(me.email || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/settings/email').then((r) => {
      setM({ ...r, provider: providerOf(r.host) });
      setName(/^(.*?)\s*<[^>]+>$/.exec(r.from || '')?.[1]?.replace(/^"|"$/g, '') || '');
    }).catch((e) => toast(e.message, 'err'));
  }, [toast]);
  if (!m) return null;

  const set = (k) => (e) => setM((x) => ({ ...x, [k]: e.target.value }));
  const pick = (provider) => setM((x) => ({ ...x, provider, ...(PROVIDERS[provider] || {}) }));
  const save = async () => {
    setBusy(true);
    try {
      const preset = PROVIDERS[m.provider] || {};
      const from = m.user ? (name.trim() ? `"${name.trim().replace(/"/g, '')}" <${m.user}>` : m.user) : m.from;
      const r = await api.put('/settings/email', { host: preset.host || m.host, port: Number(preset.port || m.port), secure: preset.secure ?? Number(m.port) === 465, user: m.user, pass, from });
      setM({ ...r, provider: providerOf(r.host) });
      setPass('');
      toast(t('Saved'), 'ok');
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true);
    try { await api.post('/settings/email/test', { to: testTo }); toast(`${t('Test email sent to')} ${testTo}`, 'ok'); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <div className="card">
      <h2>{t('Email sending')}</h2>
      <p className="muted small">{t('The account the invitations are sent from.')} {m.source === 'none' ? <span className="badge warn">{t('Not set up yet')}</span> : <span className="badge ok">{t('Set up')}</span>}</p>
      <div className="row" style={{ marginBottom: 12 }}>
        {[['gmail', 'Gmail'], ['outlook', 'Outlook / Hotmail'], ['other', t('Other')]].map(([k, l]) => (
          <button key={k} type="button" className={m.provider === k ? 'primary sm' : 'sm'} onClick={() => pick(k)}>{l}</button>
        ))}
      </div>
      {m.provider === 'gmail' && (
        <div className="alert info small" style={{ marginBottom: 12 }}>
          {t('Gmail needs an app password, not your normal password: turn on 2-Step Verification, then create one at')}{' '}
          <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" dir="ltr">myaccount.google.com/apppasswords</a>.
          {' '}{t('Gmail sends up to about 500 emails a day.')}
        </div>
      )}
      <div className="form-grid">
        <Field label={t('Email address')}><input dir="ltr" value={m.user} onChange={set('user')} placeholder="name@gmail.com" /></Field>
        <Field label={m.provider === 'gmail' ? t('App password') : t('Password')}>
          <input type="password" dir="ltr" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={m.has_password ? t('Saved — leave blank to keep it') : 'xxxx xxxx xxxx xxxx'} autoComplete="new-password" />
        </Field>
        <Field label={t('Sender name')}><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Arab Engineers Union')} /></Field>
        {m.provider === 'other' && (
          <>
            <Field label={t('SMTP server')}><input dir="ltr" value={m.host} onChange={set('host')} placeholder="smtp.example.org" /></Field>
            <Field label={t('Port')}><input dir="ltr" value={m.port} onChange={set('port')} placeholder="465" /></Field>
          </>
        )}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={busy || !m.user || (!pass && !m.has_password)} onClick={save}>{t('Save')}</button>
        <div className="spacer" />
        <input dir="ltr" value={testTo} onChange={(e) => setTestTo(e.target.value)} style={{ width: 230 }} />
        <button disabled={busy || m.source === 'none'} onClick={test}>{t('Send test email')}</button>
      </div>
    </div>
  );
}
