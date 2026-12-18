import { useCallback, useEffect, useState } from 'react';
import { api, download, qs } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtTime, useToast } from '../components/ui.jsx';

const hhmm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const STATUS = { inside: ['ok', 'Inside'], left: ['info', 'Left'], absent: ['grey', 'Absent'] };

// Attendance report: when each attendee checked in and out, how many times, and how long they stayed.
export default function Reports() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState({ q: '', country: '', category: '', division: '', status: '' });
  const [facets, setFacets] = useState({ countries: [], categories: [] });
  const [data, setData] = useState({ summary: null, rows: [] });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(new Set());

  useEffect(() => { const id = setTimeout(() => setFilter((f) => ({ ...f, q })), 300); return () => clearTimeout(id); }, [q]);
  useEffect(() => { api.get('/attendees/facets').then(setFacets).catch(() => {}); }, []);
  const active = Object.fromEntries(Object.entries(filter).filter(([, v]) => v));
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get(`/reports/attendance${qs(Object.fromEntries(Object.entries(filter).filter(([, v]) => v)))}`)); } catch (e) { toast(e.message, 'err'); } finally { setLoading(false); }
  }, [filter, toast]);
  useEffect(() => { load(); }, [load]);

  const setF = (k) => (e) => setFilter((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (id) => setOpen((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const name = (a) => (lang === 'ar' && a.full_name_ar ? a.full_name_ar : a.full_name);
  const exportXlsx = () => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    download('GET', `/reports/attendance.xlsx${qs({ ...active, tz })}`, undefined, 'attendance-report.xlsx').catch((e) => toast(e.message, 'err'));
  };
  const s = data.summary;

  return (
    <div>
      <div className="page-head">
        <div><h1>{t('Attendance report')}</h1>{s && <div className="muted">{t('Total')}: {s.total} · {t('Inside')}: {s.inside} · {t('Left')}: {s.left} · {t('Absent')}: {s.absent}</div>}</div>
        <div className="spacer" />
        <button className="primary" onClick={exportXlsx}>{t('Export Excel')}</button>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div className="row">
          <input style={{ flex: '2 1 240px' }} placeholder={t('Search name, email, code, phone…')} value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={filter.country} onChange={setF('country')}><option value="">{t('All countries')}</option>{facets.countries.map((c) => <option key={c.value} value={c.value}>{c.value} ({c.n})</option>)}</select>
          <select value={filter.category} onChange={setF('category')}><option value="">{t('All categories')}</option>{facets.categories.map((c) => <option key={c.value} value={c.value}>{c.value} ({c.n})</option>)}</select>
          <select value={filter.division} onChange={setF('division')}><option value="">{t('All divisions')}</option>{(facets.divisions || []).map((c) => <option key={c.value} value={c.value}>{c.value} ({c.n})</option>)}</select>
          <select value={filter.status} onChange={setF('status')}>
            <option value="">{t('Any status')}</option>
            <option value="inside">{t('Inside')}</option>
            <option value="left">{t('Left')}</option>
            <option value="absent">{t('Absent')}</option>
          </select>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('Code')}</th>
              <th>{t('Full name')}</th>
              <th>{t('Country')}</th>
              <th>{t('First check-in')}</th>
              <th>{t('Last check-out')}</th>
              <th>{t('Entries')}</th>
              <th>{t('Time inside')}</th>
              <th>{t('Status')}</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((a) => (
              <FragmentRows key={a.id} a={a} open={open.has(a.id)} onToggle={() => toggle(a.id)} name={name(a)} t={t} lang={lang} />
            ))}
            {!loading && data.rows.length === 0 && <tr><td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 30 }}>{t('No attendees found')}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FragmentRows({ a, open, onToggle, name, t, lang }) {
  const [cls, label] = STATUS[a.status];
  return (
    <>
      <tr className={a.visits.length ? 'clickable' : ''} onClick={a.visits.length ? onToggle : undefined}>
        <td className="mono small">{a.visits.length ? (open ? '▾ ' : '▸ ') : ''}{a.code}</td>
        <td>{name}<div className="muted small">{[a.membership_no, a.division, a.organization].filter(Boolean).join(' · ')}</div></td>
        <td>{lang === 'ar' ? a.country_ar : a.country}</td>
        <td className="small">{fmtTime(a.first_in, lang) || '—'}</td>
        <td className="small">{fmtTime(a.last_out, lang) || '—'}</td>
        <td>{a.visits.length}</td>
        <td>{a.total_minutes ? hhmm(a.total_minutes) : '—'}</td>
        <td><span className={`badge ${cls}`}>{t(label)}</span></td>
      </tr>
      {open && a.visits.map((v, i) => (
        <tr key={i} style={{ background: 'var(--info-bg)' }}>
          <td />
          <td className="small" colSpan={2}>#{i + 1}</td>
          <td className="small">{t('Check-in')}: {fmtTime(v.in_at, lang)}{v.in_gate ? ` · ${v.in_gate}` : ''}</td>
          <td className="small">{t('Check-out')}: {v.out_at ? `${fmtTime(v.out_at, lang)}${v.out_gate ? ` · ${v.out_gate}` : ''}` : t('Still inside')}</td>
          <td />
          <td className="small">{v.out_at ? hhmm(v.minutes) : ''}</td>
          <td />
        </tr>
      ))}
    </>
  );
}
