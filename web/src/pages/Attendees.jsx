import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, download, qs } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { InviteBadge, StatusBadge, useToast } from '../components/ui.jsx';
import AttendeeDrawer, { CATEGORIES } from '../components/AttendeeDrawer.jsx';

const PAGE = 50;

export default function Attendees({ user }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [filter, setFilter] = useState({ q: '', country: '', category: '', division: '', organization: '', checked_in: '', invitation: '' });
  const [sort, setSort] = useState({ sort: 'name', dir: 'asc' });
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState({ total: 0, rows: [] });
  const [facets, setFacets] = useState({ countries: [], categories: [], organizations: [], divisions: [] });
  const [selected, setSelected] = useState(new Set());
  const [open, setOpen] = useState(null); // attendee id, 'new', or null
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');

  // Debounce the search box.
  useEffect(() => { const id = setTimeout(() => { setFilter((f) => ({ ...f, q })); setOffset(0); }, 300); return () => clearTimeout(id); }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, f] = await Promise.all([api.get(`/attendees${qs({ ...filter, ...sort, limit: PAGE, offset })}`), api.get('/attendees/facets')]);
      setData(list);
      setFacets(f);
    } catch (e) { toast(e.message, 'err'); } finally { setLoading(false); }
  }, [filter, sort, offset, toast]);
  useEffect(() => { load(); }, [load]);

  const setF = (k) => (e) => { setFilter((f) => ({ ...f, [k]: e.target.value })); setOffset(0); setSelected(new Set()); };
  const toggleSort = (k) => setSort((s) => ({ sort: k, dir: s.sort === k && s.dir === 'asc' ? 'desc' : 'asc' }));
  const ids = [...selected];
  const allOnPage = data.rows.length > 0 && data.rows.every((r) => selected.has(r.id));
  const togglePage = () => setSelected((s) => { const n = new Set(s); data.rows.forEach((r) => (allOnPage ? n.delete(r.id) : n.add(r.id))); return n; });
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const activeFilter = useMemo(() => Object.fromEntries(Object.entries(filter).filter(([, v]) => v)), [filter]);

  const bulk = async (fn, okMsg) => { try { await fn(); toast(okMsg, 'ok'); setSelected(new Set()); load(); } catch (e) { toast(e.message, 'err'); } };
  const deleteAll = () => {
    const n = data.total;
    const typed = window.prompt(`${t('This deletes')} ${n} ${t('attendees and their check-ins. It cannot be undone. Export Excel first if you need a copy. Type the number to confirm:')} ${n}`);
    if (typed === null) return;
    if (Number(typed) !== n) { toast(t('Number did not match. Nothing was deleted.'), 'err'); return; }
    bulk(() => api.post('/attendees/bulk-delete', { filter: activeFilter, confirm: n }), `${t('Deleted')} ${n}`);
  };
  const arrow = (k) => (sort.sort === k ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '');

  return (
    <div>
      <div className="page-head">
        <div><h1>{t('Attendees')}</h1><div className="muted">{data.total} {t('Registered').toLowerCase()}</div></div>
        <div className="spacer" />
        <button className="primary" onClick={() => setOpen('new')}>+ {t('Add attendee')}</button>
        {user?.role === 'admin' && data.total > 0 && <button className="danger" onClick={deleteAll}>{Object.keys(activeFilter).length ? t('Delete filtered') : t('Delete all')}</button>}
        <button onClick={() => download('GET', `/attendees/export.xlsx${qs(activeFilter)}`, undefined, 'attendees.xlsx').catch((e) => toast(e.message, 'err'))}>{t('Export Excel')}</button>
        <button onClick={() => download('POST', '/attendees/badges.pdf', ids.length ? { ids } : { filter: activeFilter }, 'badges.pdf').catch((e) => toast(e.message, 'err'))}>{t('Badges PDF')}</button>
        <button onClick={() => download('POST', '/attendees/qr-pages.pdf', ids.length ? { ids } : { filter: activeFilter }, 'qr-codes.pdf').catch((e) => toast(e.message, 'err'))}>{t('QR pages PDF')}</button>
        <button onClick={() => download('POST', '/qr-codes.zip', { filter: activeFilter }, 'qr-codes.zip').catch((e) => toast(e.message, 'err'))}>{t('QR codes ZIP')}</button>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div className="row">
          <input style={{ flex: '2 1 240px' }} placeholder={t('Search name, email, code, phone…')} value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={filter.country} onChange={setF('country')}><option value="">{t('All countries')}</option>{facets.countries.map((c) => <option key={c.value} value={c.value}>{c.value} ({c.n})</option>)}</select>
          <select value={filter.category} onChange={setF('category')}><option value="">{t('All categories')}</option>{facets.categories.map((c) => <option key={c.value} value={c.value}>{c.value} ({c.n})</option>)}</select>
          <select value={filter.division} onChange={setF('division')}><option value="">{t('All divisions')}</option>{(facets.divisions || []).map((c) => <option key={c.value} value={c.value}>{c.value} ({c.n})</option>)}</select>
          <select value={filter.organization} onChange={setF('organization')} style={{ maxWidth: 220 }}><option value="">{t('All organizations')}</option>{facets.organizations.map((c) => <option key={c.value} value={c.value}>{c.value} ({c.n})</option>)}</select>
          <select value={filter.checked_in} onChange={setF('checked_in')}><option value="">{t('Any status')}</option><option value="yes">{t('Checked in')}</option><option value="no">{t('Not checked in')}</option></select>
          <select value={filter.invitation} onChange={setF('invitation')}><option value="">{t('Any invitation status')}</option><option value="not_sent">{t('Not sent')}</option><option value="sent">{t('Sent')}</option><option value="failed">{t('Failed')}</option></select>
        </div>
      </div>

      {selected.size === 0 && data.total > 0 && Object.keys(activeFilter).length > 0 && (
        <div className="row small muted" style={{ marginBottom: 8 }}>
          <span>{t('Change category of all')} {data.total} {t('filtered attendees')}:</span>
          <select className="sm" value="" onChange={(e) => e.target.value && window.confirm(`${t('Are you sure?')} (${data.total})`) && bulk(() => api.post('/attendees/bulk-update', { filter: activeFilter, field: 'category', value: e.target.value }), t('Saved'))}>
            <option value="">{t('Change category…')}</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}
          </select>
        </div>
      )}

      {selected.size > 0 && (
        <div className="alert info row">
          <b>{selected.size} {t('selected')}</b>
          <button className="sm primary" onClick={() => bulk(() => api.post('/invitations/send', { ids }), t('Sending…'))}>{t('Send invitations')}</button>
          <button className="sm" onClick={() => bulk(() => api.post('/invitations/mark-sent', { ids }), t('Saved'))}>{t('Mark as invited')}</button>
          <button className="sm" onClick={() => download('POST', '/attendees/badges.pdf', { ids }, 'badges.pdf')}>{t('Badges PDF')}</button>
          <button className="sm" onClick={() => download('POST', '/attendees/qr-pages.pdf', { ids }, 'qr-codes.pdf')}>{t('QR pages PDF')}</button>
          <select className="sm" value="" onChange={(e) => e.target.value && bulk(() => api.post('/attendees/bulk-update', { ids, field: 'category', value: e.target.value }), t('Saved'))}>
            <option value="">{t('Change category…')}</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}
          </select>
          {user?.role === 'admin' && <button className="sm danger" onClick={() => window.confirm(`${t('Delete')} ${selected.size}? ${t('This cannot be undone.')}`) && bulk(() => api.post('/attendees/bulk-delete', { ids }), t('Deleted'))}>{t('Delete')}</button>}
          <button className="sm" onClick={() => setSelected(new Set())}>{t('Cancel')}</button>
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 32 }}><input type="checkbox" checked={allOnPage} onChange={togglePage} /></th>
              <th onClick={() => toggleSort('code')} style={{ cursor: 'pointer' }}>{t('Code')}{arrow('code')}</th>
              <th onClick={() => toggleSort('name')} style={{ cursor: 'pointer' }}>{t('Full name')}{arrow('name')}</th>
              <th>{t('Email')}</th>
              <th onClick={() => toggleSort('country')} style={{ cursor: 'pointer' }}>{t('Country')}{arrow('country')}</th>
              <th onClick={() => toggleSort('membership')} style={{ cursor: 'pointer' }}>{t('Membership no.')}{arrow('membership')}</th>
              <th onClick={() => toggleSort('division')} style={{ cursor: 'pointer' }}>{t('Division')}{arrow('division')}</th>
              <th onClick={() => toggleSort('organization')} style={{ cursor: 'pointer' }}>{t('Organization')}{arrow('organization')}</th>
              <th>{t('Category')}</th>
              <th>{t('Invitation')}</th>
              <th onClick={() => toggleSort('checked_in')} style={{ cursor: 'pointer' }}>{t('Status')}{arrow('checked_in')}</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((a) => (
              <tr key={a.id} className="clickable" onClick={() => setOpen(a.id)}>
                <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} /></td>
                <td className="mono small">{a.code}</td>
                <td><div>{lang === 'ar' && a.full_name_ar ? a.full_name_ar : a.full_name}</div>{a.full_name_ar && <div className="muted small">{lang === 'ar' ? a.full_name : a.full_name_ar}</div>}</td>
                <td dir="ltr" className="small" style={{ textAlign: 'start' }}>{a.email || <span className="badge err">—</span>}</td>
                <td>{a.country}</td>
                <td className="small mono">{a.membership_no}</td>
                <td className="small">{a.division}</td>
                <td className="small">{a.organization}</td>
                <td>{a.category}</td>
                <td><InviteBadge status={a.invitation_status} /></td>
                <td><StatusBadge a={a} /></td>
              </tr>
            ))}
            {!loading && data.rows.length === 0 && <tr><td colSpan={11} className="muted" style={{ textAlign: 'center', padding: 30 }}>{t('No attendees found')}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <span className="muted small">{data.total ? `${offset + 1}–${Math.min(offset + PAGE, data.total)} / ${data.total}` : ''}</span>
        <div className="spacer" />
        <button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t('Previous')}</button>
        <button disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>{t('Next')}</button>
      </div>

      {open && (
        <AttendeeDrawer
          key={open}
          id={open === 'new' ? null : open}
          user={user}
          onChanged={load}
          onClose={(newId) => setOpen(typeof newId === 'string' ? newId : null)}
        />
      )}
    </div>
  );
}
