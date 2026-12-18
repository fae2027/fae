import { useCallback, useEffect, useState } from 'react';
import { api, download, qs } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtTime, useToast } from '../components/ui.jsx';

// Attendance report: who attended, when they checked in and at which gate.
export default function Reports() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState({ q: '', country: '', category: '', division: '', status: '' });
  const [facets, setFacets] = useState({ countries: [], categories: [], divisions: [] });
  const [data, setData] = useState({ summary: null, rows: [] });
  const [loading, setLoading] = useState(false);

  useEffect(() => { const id = setTimeout(() => setFilter((f) => ({ ...f, q })), 300); return () => clearTimeout(id); }, [q]);
  useEffect(() => { api.get('/attendees/facets').then(setFacets).catch(() => {}); }, []);
  const active = Object.fromEntries(Object.entries(filter).filter(([, v]) => v));
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get(`/reports/attendance${qs(Object.fromEntries(Object.entries(filter).filter(([, v]) => v)))}`)); } catch (e) { toast(e.message, 'err'); } finally { setLoading(false); }
  }, [filter, toast]);
  useEffect(() => { load(); }, [load]);

  const setF = (k) => (e) => setFilter((f) => ({ ...f, [k]: e.target.value }));
  const name = (a) => (lang === 'ar' && a.full_name_ar ? a.full_name_ar : a.full_name);
  const exportXlsx = () => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    download('GET', `/reports/attendance.xlsx${qs({ ...active, tz })}`, undefined, 'attendance-report.xlsx').catch((e) => toast(e.message, 'err'));
  };
  const s = data.summary;

  return (
    <div>
      <div className="page-head">
        <div><h1>{t('Attendance report')}</h1>{s && <div className="muted">{t('Total')}: {s.total} · {t('Attended')}: {s.present} · {t('Absent')}: {s.absent}</div>}</div>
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
            <option value="present">{t('Attended')}</option>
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
              <th>{t('Membership no.')}</th>
              <th>{t('Division')}</th>
              <th>{t('Organization')}</th>
              <th>{t('Country')}</th>
              <th>{t('Check-in time')}</th>
              <th>{t('Gate')}</th>
              <th>{t('Status')}</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((a) => (
              <tr key={a.id}>
                <td className="mono small">{a.code}</td>
                <td>{name(a)}</td>
                <td className="mono small">{a.membership_no || ''}</td>
                <td className="small">{a.division || ''}</td>
                <td className="small">{a.organization || ''}</td>
                <td>{lang === 'ar' ? a.country_ar : a.country}</td>
                <td className="small">{fmtTime(a.first_in, lang) || '—'}</td>
                <td className="small">{a.first_in_gate || ''}</td>
                <td>{a.status === 'present' ? <span className="badge ok">{t('Attended')}</span> : <span className="badge grey">{t('Absent')}</span>}</td>
              </tr>
            ))}
            {!loading && data.rows.length === 0 && <tr><td colSpan={9} className="muted" style={{ textAlign: 'center', padding: 30 }}>{t('No attendees found')}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
