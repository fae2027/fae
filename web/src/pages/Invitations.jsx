import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useToast } from '../components/ui.jsx';

export default function Invitations() {
  const { t } = useI18n();
  const toast = useToast();
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState(null);

  const load = () => Promise.all([api.get('/stats'), api.get('/invitations/status')]).then(([s, st]) => { setStats(s); setStatus(st); }).catch((e) => toast(e.message, 'err'));
  useEffect(() => {
    load();
    const id = setInterval(load, 3000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = async (body) => {
    if (!window.confirm(t('Are you sure?'))) return;
    try { await api.post('/invitations/send', body); toast(t('Sending…'), 'ok'); load(); } catch (e) { toast(e.message, 'err'); }
  };

  if (!stats || !status) return <div className="muted">{t('Loading…')}</div>;
  const job = status.job;
  const running = job && !job.done;
  const notSent = stats.total - stats.invited - stats.no_email;

  return (
    <div>
      <div className="page-head"><h1>{t('Invitations')}</h1></div>
      {!status.mailConfigured && (
        <div className="alert warn">
          <b>{t('Email is not configured on the server')}</b><br />
          {t('An administrator can set up email sending (for example a Gmail account) in Settings → Email sending. Until then you can download QR codes and badges, or mark attendees as invited when you share their QR another way.')}
        </div>
      )}
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <div className="card stat"><span className="label">{t('Registered')}</span><span className="value">{stats.total}</span></div>
        <div className="card stat"><span className="label">{t('Invitations sent')}</span><span className="value" style={{ color: 'var(--ok)' }}>{stats.invited}</span></div>
        <div className="card stat"><span className="label">{t('Not sent')}</span><span className="value">{Math.max(0, notSent)}</span></div>
        <div className="card stat"><span className="label">{t('Failed')}</span><span className="value" style={{ color: 'var(--err)' }}>{stats.invite_failed}</span></div>
        <div className="card stat"><span className="label">{t('Without email')}</span><span className="value" style={{ color: 'var(--warn)' }}>{stats.no_email}</span></div>
      </div>
      {job && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="row" style={{ marginBottom: 8 }}><b>{running ? t('Sending…') : t('Done')}</b><div className="spacer" />{job.sent + job.failed} / {job.total} · ✓ {job.sent} · ✗ {job.failed}</div>
          <div className="progress"><div style={{ width: `${((job.sent + job.failed) / job.total) * 100}%` }} /></div>
        </div>
      )}
      <div className="card">
        <p className="muted">Each invitation is a bilingual email with the attendee’s personal QR code. Edit the wording under {t('Settings')}. To send to specific people, select them on the {t('Attendees')} page.<br />
          كل دعوة رسالة بالعربية والإنجليزية تتضمن رمز QR الشخصي للمشارك.</p>
        <div className="row">
          <button className="primary" disabled={!status.mailConfigured || running} onClick={() => send({ onlyUnsent: true })}>{t('Send to all not yet invited')}</button>
          <button disabled={!status.mailConfigured || running || !stats.invite_failed} onClick={() => send({ filter: { invitation: 'failed' }, onlyUnsent: true })}>{t('Retry failed')}</button>
        </div>
      </div>
    </div>
  );
}
