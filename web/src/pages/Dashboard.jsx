import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtTime } from '../components/ui.jsx';

export function ScanRow({ r }) {
  const { t, lang } = useI18n();
  const out = r.direction === 'out';
  const cls = { ok: out ? 'info' : 'ok', duplicate: 'warn', invalid: 'err', undone: 'grey', not_checked_in: 'warn' }[r.result];
  const label = {
    ok: out ? 'Checked out' : 'Checked in',
    duplicate: out ? 'Already checked out' : 'Already checked in',
    invalid: 'Invalid QR code',
    undone: 'Undo check-in',
    not_checked_in: 'Not checked in yet',
  }[r.result];
  return (
    <tr>
      <td>{new Date(r.scanned_at).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}</td>
      <td>{r.full_name ? <>{lang === 'ar' && r.full_name_ar ? r.full_name_ar : r.full_name} <span className="muted small mono">{r.code}</span></> : <span className="muted">—</span>}</td>
      <td>{r.country}</td>
      <td><span className={`badge ${cls}`}>{t(label)}</span></td>
      <td className="muted small">{r.user_name}{r.gate ? ` · ${r.gate}` : ''}{r.method === 'manual' ? ' · manual' : ''}</td>
    </tr>
  );
}

export default function Dashboard() {
  const { t, lang } = useI18n();
  const [s, setS] = useState(null);
  const [recent, setRecent] = useState([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    const load = () => Promise.all([api.get('/stats'), api.get('/checkin/recent?limit=15')])
      .then(([stats, rec]) => { if (alive) { setS(stats); setRecent(rec.rows); setErr(''); } })
      .catch((e) => alive && setErr(e.message));
    load();
    const id = setInterval(load, 5000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (!s) return <div className="muted">{err || t('Loading…')}</div>;
  const pct = s.total ? Math.round((s.checked_in / s.total) * 100) : 0;
  const maxCountry = Math.max(1, ...s.byCountry.map((c) => c.total));
  const maxHour = Math.max(1, ...s.timeline.map((h) => h.n));

  return (
    <div>
      <div className="page-head"><div><h1>{t('Dashboard')}</h1><div className="muted small">{fmtTime(new Date(), lang)}</div></div></div>
      {err && <div className="alert err">{err}</div>}
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <div className="card stat"><span className="label">{t('Registered')}</span><span className="value">{s.total}</span><span className="sub">{t('Without email')}: {s.no_email}</span></div>
        <div className="card stat"><span className="label">{t('Checked in')}</span><span className="value">{s.checked_in}</span><span className="sub">{pct}% · {t('Last 15 minutes')}: {s.last_15m}</span></div>
        <div className="card stat"><span className="label">{t('Not checked in')}</span><span className="value">{s.total - s.checked_in}</span><span className="sub">{t('Duplicate scans')}: {s.duplicates} · {t('Invalid scans')}: {s.invalid}</span></div>
        <div className="card stat"><span className="label">{t('Invitations sent')}</span><span className="value">{s.invited}</span><span className="sub">{t('Failed invitations')}: {s.invite_failed}</span></div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ marginBottom: 8 }}><h3 style={{ margin: 0 }}>{t('Check-in progress')}</h3><div className="spacer" /><b>{s.checked_in} / {s.total} ({pct}%)</b></div>
        <div className="progress"><div style={{ width: `${pct}%` }} /></div>
      </div>
      <div className="grid grid-2">
        <div className="card">
          <h2>{t('By country')}</h2>
          {s.byCountry.length === 0 && <div className="muted">—</div>}
          {s.byCountry.map((c) => (
            <div className="bar-row" key={c.country}>
              <span>{c.country}</span>
              <div className="bar"><div className="t" style={{ width: `${(c.total / maxCountry) * 100}%` }} /><div className="c" style={{ width: `${(c.checked_in / maxCountry) * 100}%` }} /></div>
              <span className="small">{c.checked_in} / {c.total}</span>
            </div>
          ))}
        </div>
        <div className="card">
          <h2>{t('Recent scans')}</h2>
          <div className="table-wrap" style={{ maxHeight: 360 }}>
            <table><tbody>{recent.map((r) => <ScanRow key={r.id} r={r} />)}</tbody></table>
          </div>
          {s.timeline.length > 0 && (
            <>
              <h3 style={{ marginTop: 16 }}>{t('Hourly arrivals')}</h3>
              <div className="hbars">{s.timeline.map((h) => <div key={h.hour} title={`${new Date(h.hour).toLocaleString()} · ${h.n}`} style={{ height: `${(h.n / maxHour) * 100}%` }} />)}</div>
            </>
          )}
        </div>
        <div className="card">
          <h2>{t('By category')}</h2>
          <table><thead><tr><th>{t('Category')}</th><th>{t('Total')}</th><th>{t('Checked in')}</th></tr></thead>
            <tbody>{s.byCategory.map((c) => <tr key={c.category}><td>{c.category}</td><td>{c.total}</td><td>{c.checked_in}</td></tr>)}</tbody></table>
        </div>
      </div>
    </div>
  );
}
