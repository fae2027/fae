import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useToast } from '../components/ui.jsx';

const PAGE = 100;

export default function ImportPage() {
  const { t } = useI18n();
  const toast = useToast();
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null); // parse response
  const [mapping, setMapping] = useState({});
  const [records, setRecords] = useState([]);
  const [validation, setValidation] = useState(null);
  const [actions, setActions] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState('problems');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);

  const upload = async (f) => {
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const r = await api.post('/import/parse', fd);
      setFile(r);
      setMapping(r.mapping);
      setStep(2);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  const mappedFields = useMemo(() => (file ? file.fields.filter((f) => mapping[f.key] || file.required.includes(f.key)) : []), [file, mapping]);

  const validate = async (recs) => {
    setBusy(true);
    try {
      const v = await api.post('/import/validate', { records: recs });
      setValidation(v);
      setDirty(false);
      return v;
    } catch (e) { toast(e.message, 'err'); return null; } finally { setBusy(false); }
  };

  const toReview = async () => {
    const recs = file.rows.map((row) => Object.fromEntries(file.fields.map((f) => [f.key, mapping[f.key] ? row[mapping[f.key]] : ''])));
    setRecords(recs);
    const v = await validate(recs);
    if (!v) return;
    setActions(v.results.map((r) => (Object.keys(r.errors).length ? 'skip' : r.duplicate?.type === 'existing_email' ? 'skip' : 'insert')));
    setView(v.summary.withErrors || v.summary.withWarnings || v.summary.existing ? 'problems' : 'all');
    setPage(0);
    setStep(3);
  };

  const recheck = async () => {
    const v = await validate(records);
    if (!v) return;
    // Rows that were fixed move from skip to insert automatically; rows that now have errors are skipped.
    setActions((acts) => v.results.map((r, i) => {
      const hasErr = Object.keys(r.errors).length > 0;
      if (hasErr) return 'skip';
      if (r.duplicate?.type === 'existing_email') return acts[i] === 'update' ? 'update' : 'skip';
      const wasError = Object.keys(validation.results[i].errors).length > 0;
      if (wasError) return 'insert';
      return acts[i] === 'update' ? 'insert' : acts[i];
    }));
  };

  const editCell = (i, key, value) => {
    setRecords((rs) => { const n = rs.slice(); n[i] = { ...n[i], [key]: value }; return n; });
    setDirty(true);
  };

  const commit = async () => {
    if (dirty) { toast(t('Re-check'), 'err'); return; }
    setBusy(true);
    try {
      const r = await api.post('/import/commit', { filename: file.filename, items: records.map((record, i) => ({ record, action: actions[i] })) });
      setResult(r);
      setStep(4);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  const reset = () => { setStep(1); setFile(null); setValidation(null); setRecords([]); setResult(null); };

  const rowsToShow = useMemo(() => {
    if (!validation) return [];
    const all = validation.results.map((r, i) => i);
    if (view === 'all') return all;
    return all.filter((i) => { const r = validation.results[i]; return Object.keys(r.errors).length || Object.keys(r.warnings).length || r.duplicate; });
  }, [validation, view]);

  const counts = useMemo(() => actions.reduce((acc, a) => ({ ...acc, [a]: (acc[a] || 0) + 1 }), {}), [actions]);
  const steps = ['Upload file', 'Map columns', 'Review & correct', 'Done'];

  return (
    <div>
      <div className="page-head"><h1>{t('Import')}</h1></div>
      <div className="steps">{steps.map((s, i) => <div key={s} className={step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}>{i + 1}. {t(s)}</div>)}</div>

      {step === 1 && (
        <div className="card">
          <h2>{t('Choose an Excel (.xlsx) or CSV file')}</h2>
          <p className="muted small">The first row must contain the column headers. Arabic and English headers are recognized automatically. · يجب أن يحتوي الصف الأول على عناوين الأعمدة.</p>
          <input type="file" accept=".xlsx,.csv" disabled={busy} onChange={(e) => upload(e.target.files[0])} />
          {busy && <div className="muted" style={{ marginTop: 8 }}>{t('Loading…')}</div>}
        </div>
      )}

      {step === 2 && file && (
        <div className="grid" style={{ gap: 16 }}>
          <div className="card">
            <div className="row"><h2 style={{ margin: 0 }}>{t('Map columns')}</h2><span className="muted">{file.filename} · {file.rows.length} {t('Rows').toLowerCase()}</span></div>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table>
                <thead><tr><th>{t('System field')}</th><th>{t('Column in your file')}</th><th>{t('Preview')}</th></tr></thead>
                <tbody>
                  {file.fields.map((f) => (
                    <tr key={f.key}>
                      <td>{t(f.label)}{file.required.includes(f.key) && <b style={{ color: 'var(--err)' }}> *</b>}</td>
                      <td>
                        <select value={mapping[f.key] || ''} onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value || undefined }))}
                          className={file.required.includes(f.key) && !mapping[f.key] ? 'has-error' : ''}>
                          <option value="">— {t('Not mapped')} —</option>
                          {file.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                        </select>
                      </td>
                      <td className="small muted">{mapping[f.key] ? file.rows.slice(0, 3).map((r) => r[mapping[f.key]]).filter(Boolean).join(' · ') : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card">
            <h2>{t('Preview')}</h2>
            <div className="table-wrap" style={{ maxHeight: 320 }}>
              <table>
                <thead><tr><th>#</th>{file.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>{file.rows.slice(0, 20).map((r, i) => <tr key={i}><td className="muted">{i + 2}</td>{file.headers.map((h) => <td key={h} className="small">{r[h]}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </div>
          <div className="row">
            <button onClick={reset}>{t('Back')}</button>
            <button className="primary" disabled={busy || !mapping.full_name} onClick={toReview}>{busy ? t('Loading…') : t('Continue')}</button>
            {!mapping.full_name && <span className="field-error">{t('Full name')}: {t('Required')}</span>}
          </div>
        </div>
      )}

      {step === 3 && validation && (
        <div>
          <div className="grid grid-4" style={{ marginBottom: 12 }}>
            <div className="card stat"><span className="label">{t('Rows')}</span><span className="value">{validation.summary.total}</span></div>
            <div className="card stat"><span className="label">{t('Valid')}</span><span className="value" style={{ color: 'var(--ok)' }}>{validation.summary.valid}</span></div>
            <div className="card stat"><span className="label">{t('With errors')}</span><span className="value" style={{ color: 'var(--err)' }}>{validation.summary.withErrors}</span></div>
            <div className="card stat"><span className="label">{t('With warnings')}</span><span className="value" style={{ color: 'var(--warn)' }}>{validation.summary.withWarnings}</span></div>
            <div className="card stat"><span className="label">{t('Already in system')}</span><span className="value">{validation.summary.existing}</span></div>
            <div className="card stat"><span className="label">{t('Possible duplicates')}</span><span className="value">{validation.summary.possibleDuplicates}</span></div>
          </div>
          <div className="alert info small">
            Edit cells directly to correct data, then press “{t('Re-check')}”. Rows with errors are skipped until corrected. Existing attendees (same email) are skipped unless you choose “{t('Update existing')}”.
            <br />صحّح البيانات مباشرة في الجدول ثم اضغط «{t('Re-check')}». الصفوف التي بها أخطاء تُتخطى حتى تصحيحها.
          </div>
          <div className="row" style={{ marginBottom: 10 }}>
            <span>{t('Show')}:</span>
            <select value={view} onChange={(e) => { setView(e.target.value); setPage(0); }}>
              <option value="problems">{t('Problems only')} ({validation.results.filter((r) => Object.keys(r.errors).length || Object.keys(r.warnings).length || r.duplicate).length})</option>
              <option value="all">{t('All rows')} ({validation.results.length})</option>
            </select>
            <div className="spacer" />
            <span className="small muted">{t('Add')}: {counts.insert || 0} · {t('Update existing')}: {counts.update || 0} · {t('Skip')}: {counts.skip || 0}</span>
            {validation.summary.existing > 0 && (
              <select value="" onChange={(e) => { const v = e.target.value; if (v) setActions((acts) => acts.map((a, i) => (validation.results[i].duplicate?.type === 'existing_email' && !Object.keys(validation.results[i].errors).length ? v : a))); }}>
                <option value="">{t('Already in system')}…</option>
                <option value="update">{t('Update existing')} ({validation.summary.existing})</option>
                <option value="skip">{t('Skip')} ({validation.summary.existing})</option>
              </select>
            )}
            <button disabled={busy} className={dirty ? 'gold' : ''} onClick={recheck}>{t('Re-check')}</button>
          </div>
          <div className="table-wrap" style={{ maxHeight: '60vh' }}>
            <table>
              <thead>
                <tr><th>#</th><th>{t('Action')}</th>{mappedFields.map((f) => <th key={f.key}>{t(f.label)}{file.required.includes(f.key) ? ' *' : ''}</th>)}<th>{t('Details')}</th></tr>
              </thead>
              <tbody>
                {rowsToShow.slice(page * PAGE, (page + 1) * PAGE).map((i) => {
                  const r = validation.results[i];
                  const hasErr = Object.keys(r.errors).length > 0;
                  const hasWarn = Object.keys(r.warnings).length > 0 || r.duplicate;
                  const cls = actions[i] === 'skip' && !hasErr ? 'row-skip' : hasErr ? 'row-error' : hasWarn ? 'row-warn' : '';
                  return (
                    <tr key={i} className={cls}>
                      <td className="muted small">{i + 2}</td>
                      <td>
                        <select value={actions[i]} onChange={(e) => setActions((a) => { const n = a.slice(); n[i] = e.target.value; return n; })} disabled={hasErr}>
                          {r.duplicate?.type !== 'existing_email' && <option value="insert">{t('Add')}</option>}
                          {r.duplicate?.type === 'existing_email' && <option value="update">{t('Update existing')}</option>}
                          <option value="skip">{t('Skip')}</option>
                        </select>
                      </td>
                      {mappedFields.map((f) => (
                        <td key={f.key} className="cell-edit">
                          <input
                            value={records[i][f.key] ?? ''}
                            onChange={(e) => editCell(i, f.key, e.target.value)}
                            className={r.errors[f.key] ? 'has-error' : r.warnings[f.key] ? 'has-warn' : ''}
                            title={r.errors[f.key] || r.warnings[f.key] || ''}
                            dir={['email', 'phone'].includes(f.key) ? 'ltr' : undefined}
                          />
                        </td>
                      ))}
                      <td className="small" style={{ minWidth: 220 }}>
                        {Object.entries(r.errors).map(([k, v]) => <div key={k} className="field-error">{t(file.fields.find((f) => f.key === k)?.label || k)}: {v}</div>)}
                        {Object.entries(r.warnings).map(([k, v]) => <div key={k} className="field-warn">{t(file.fields.find((f) => f.key === k)?.label || k)}: {v}</div>)}
                        {r.duplicate?.type === 'existing_email' && <div className="badge info">{t('Already in system')}: {r.duplicate.attendee.code}</div>}
                      </td>
                    </tr>
                  );
                })}
                {rowsToShow.length === 0 && <tr><td colSpan={mappedFields.length + 3} className="muted" style={{ textAlign: 'center', padding: 24 }}>✓</td></tr>}
              </tbody>
            </table>
          </div>
          {rowsToShow.length > PAGE && (
            <div className="row" style={{ marginTop: 8 }}>
              <span className="muted small">{page * PAGE + 1}–{Math.min((page + 1) * PAGE, rowsToShow.length)} / {rowsToShow.length}</span>
              <div className="spacer" />
              <button disabled={page === 0} onClick={() => setPage(page - 1)}>{t('Previous')}</button>
              <button disabled={(page + 1) * PAGE >= rowsToShow.length} onClick={() => setPage(page + 1)}>{t('Next')}</button>
            </div>
          )}
          <div className="row" style={{ marginTop: 16 }}>
            <button onClick={() => setStep(2)}>{t('Back')}</button>
            <button className="primary" disabled={busy || dirty || !((counts.insert || 0) + (counts.update || 0))} onClick={commit}>
              {t('Import now')} ({(counts.insert || 0) + (counts.update || 0)})
            </button>
            {dirty && <span className="field-warn">{t('Re-check')} ↑</span>}
          </div>
        </div>
      )}

      {step === 4 && result && (
        <div className="card">
          <div className="alert ok"><b>✓ {t('Done')}</b></div>
          <p>{t('Add')}: <b>{result.inserted}</b> · {t('Update existing')}: <b>{result.updated}</b> · {t('Skip')}: <b>{result.skipped}</b></p>
          <div className="row"><Link className="btn" to="/attendees">{t('Attendees')}</Link><button onClick={reset}>{t('Import another file')}</button></div>
        </div>
      )}
    </div>
  );
}
