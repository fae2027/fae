import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, qs } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useToast } from '../components/ui.jsx';

// Dinner seating: numbered tables with a seat count; pick people from the unseated list and seat them.
export default function Tables() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [data, setData] = useState({ tables: [], summary: null });
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [unseated, setUnseated] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [target, setTarget] = useState('');
  const [find, setFind] = useState('');
  const [form, setForm] = useState({ number: '', capacity: '10', count: '1', name: '' });
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { const id = setTimeout(() => setSearch(q), 300); return () => clearTimeout(id); }, [q]);
  const loadTables = useCallback(() => api.get('/tables').then(setData).catch((e) => toast(e.message, 'err')), [toast]);
  const loadUnseated = useCallback(() => api.get(`/tables/unseated${qs(search ? { q: search } : {})}`).then((r) => setUnseated(r.attendees)).catch((e) => toast(e.message, 'err')), [search, toast]);
  useEffect(() => { loadTables(); }, [loadTables]);
  useEffect(() => { loadUnseated(); }, [loadUnseated]);
  const reload = () => Promise.all([loadTables(), loadUnseated()]);

  const name = (a) => {
    const n = lang === 'ar' && a.full_name_ar ? a.full_name_ar : a.full_name;
    return a.academic_title ? `${a.academic_title} / ${n}` : n;
  };
  const free = (tb) => tb.capacity - tb.seated;
  const label = (tb) => `${t('Table')} ${tb.number}${tb.name ? ` – ${tb.name}` : ''}`;
  const nextNumber = data.tables.reduce((m, tb) => Math.max(m, tb.number), 0) + 1;

  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); if (ok) toast(ok, 'ok'); await reload(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  const addTables = (e) => {
    e.preventDefault();
    const start = Number(form.number || nextNumber);
    const count = Math.max(1, Math.min(200, Number(form.count) || 1));
    run(async () => {
      for (let i = 0; i < count; i++) await api.post('/tables', { number: start + i, capacity: Number(form.capacity), name: count === 1 ? form.name : '' });
      setForm((f) => ({ ...f, number: '', name: '', count: '1' }));
    }, t('Saved'));
  };

  const seatSelected = () => {
    if (!target) { toast(t('Choose a table'), 'err'); return; }
    run(async () => { await api.post(`/tables/${target}/seat`, { ids: [...selected] }); setSelected(new Set()); }, t('Seated'));
  };
  const move = (a, tableId) => run(() => api.post(`/tables/${tableId}/seat`, { ids: [a.id] }), t('Moved'));
  const unseat = (a) => run(() => api.post('/tables/unseat', { ids: [a.id] }), t('Unseated'));
  const removeTable = (tb) => {
    if (!window.confirm(`${t('Delete')} ${label(tb)}? ${tb.seated ? `${tb.seated} ${t('people will become unseated')}` : ''}`)) return;
    run(() => api.del(`/tables/${tb.id}`), t('Deleted'));
  };
  const saveEdit = (e) => {
    e.preventDefault();
    run(async () => { await api.put(`/tables/${editing.id}`, { number: Number(editing.number), capacity: Number(editing.capacity), name: editing.name || '' }); setEditing(null); }, t('Saved'));
  };

  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allShown = unseated.length > 0 && unseated.every((a) => selected.has(a.id));
  const toggleAll = () => setSelected((s) => { const n = new Set(s); unseated.forEach((a) => (allShown ? n.delete(a.id) : n.add(a.id))); return n; });

  const shownTables = useMemo(() => {
    const f = find.trim().toLowerCase();
    if (!f) return data.tables;
    return data.tables.filter((tb) => String(tb.number) === f || (tb.name || '').toLowerCase().includes(f)
      || tb.attendees.some((a) => [a.full_name, a.full_name_ar, a.code, a.organization].some((v) => (v || '').toLowerCase().includes(f))));
  }, [data.tables, find]);

  const s = data.summary;
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('Dinner tables')}</h1>
          {s && <div className="muted">{t('Tables')}: {s.tables} · {t('Seats')}: {s.seats} · {t('Seated')}: {s.seated} · {t('Not seated')}: {s.unseated}</div>}
        </div>
      </div>

      <form className="card row" style={{ marginBottom: 12 }} onSubmit={addTables}>
        <b>{t('Add tables')}</b>
        <label className="row small">{t('Table number')}<input type="number" min="1" style={{ width: 90 }} placeholder={String(nextNumber)} value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} /></label>
        <label className="row small">{t('Seats')}<input type="number" min="1" required style={{ width: 80 }} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} /></label>
        <label className="row small">{t('How many tables')}<input type="number" min="1" max="200" style={{ width: 80 }} value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} /></label>
        {Number(form.count) <= 1 && <label className="row small">{t('Name (optional)')}<input style={{ width: 150 }} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="VIP" /></label>}
        <button className="primary" disabled={busy}>{t('Add')}</button>
      </form>

      <div className="tables-layout">
        <div className="card tables-pick">
          <h2>{t('Not seated')} ({unseated.length})</h2>
          <input style={{ width: '100%' }} placeholder={t('Search name, code, organization, country…')} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="row" style={{ margin: '10px 0' }}>
            <label className="row small"><input type="checkbox" checked={allShown} onChange={toggleAll} />{t('Select all shown')}</label>
            <div className="spacer" />
            <span className="small muted">{t('Selected')}: {selected.size}</span>
          </div>
          <div className="pick-list">
            {unseated.map((a) => (
              <label key={a.id} className={`pick-item${selected.has(a.id) ? ' on' : ''}`}>
                <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
                <span>
                  <b>{name(a)}</b>
                  <span className="small muted"> · {lang === 'ar' ? a.country_ar : a.country}{a.organization ? ` · ${a.organization}` : ''}</span>
                </span>
              </label>
            ))}
            {!unseated.length && <div className="muted small" style={{ padding: 10 }}>{t('Everyone is seated')}</div>}
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <select value={target} onChange={(e) => setTarget(e.target.value)} style={{ flex: 1 }}>
              <option value="">{t('Choose a table')}</option>
              {data.tables.map((tb) => <option key={tb.id} value={tb.id} disabled={free(tb) <= 0}>{label(tb)} ({free(tb)} {t('free')})</option>)}
            </select>
            <button className="primary" disabled={busy || !selected.size || !target} onClick={seatSelected}>{t('Seat selected')} ({selected.size})</button>
          </div>
        </div>

        <div>
          <input style={{ width: '100%', marginBottom: 10 }} placeholder={t('Find a person or table…')} value={find} onChange={(e) => setFind(e.target.value)} />
          {!data.tables.length && <div className="card muted">{t('No tables yet. Add tables above.')}</div>}
          <div className="tables-grid">
            {shownTables.map((tb) => (
              <div key={tb.id} className={`card table-card${free(tb) <= 0 ? ' full' : ''}`}>
                {editing?.id === tb.id ? (
                  <form className="row" onSubmit={saveEdit}>
                    <input type="number" min="1" style={{ width: 70 }} value={editing.number} onChange={(e) => setEditing({ ...editing, number: e.target.value })} title={t('Table number')} />
                    <input type="number" min="1" style={{ width: 70 }} value={editing.capacity} onChange={(e) => setEditing({ ...editing, capacity: e.target.value })} title={t('Seats')} />
                    <input style={{ width: 100 }} value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder={t('Name (optional)')} />
                    <button className="sm primary" disabled={busy}>{t('Save')}</button>
                    <button type="button" className="sm" onClick={() => setEditing(null)}>{t('Cancel')}</button>
                  </form>
                ) : (
                  <div className="row">
                    <h3 style={{ margin: 0 }}>{label(tb)}</h3>
                    <div className="spacer" />
                    <span className={`badge ${free(tb) <= 0 ? 'warn' : 'ok'}`}>{tb.seated} / {tb.capacity}</span>
                    <button className="sm" onClick={() => setEditing({ id: tb.id, number: tb.number, capacity: tb.capacity, name: tb.name })}>{t('Edit')}</button>
                    <button className="sm danger" onClick={() => removeTable(tb)}>{t('Delete')}</button>
                  </div>
                )}
                <div className="progress" style={{ margin: '8px 0' }}><div style={{ width: `${Math.min(100, (tb.seated / tb.capacity) * 100)}%` }} /></div>
                <ol className="seat-list">
                  {tb.attendees.map((a) => (
                    <li key={a.id}><div className="seat-row">
                      <span className="seat-name">{name(a)}<span className="small muted"> · {lang === 'ar' ? a.country_ar : a.country}</span></span>
                      <select className="sm" value="" title={t('Re-seat')} onChange={(e) => e.target.value && move(a, e.target.value)}>
                        <option value="">{t('Re-seat')}…</option>
                        {data.tables.filter((o) => o.id !== tb.id).map((o) => <option key={o.id} value={o.id} disabled={free(o) <= 0}>{label(o)} ({free(o)} {t('free')})</option>)}
                      </select>
                      <button className="sm" title={t('Remove from table')} onClick={() => unseat(a)}>✕</button>
                    </div></li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
