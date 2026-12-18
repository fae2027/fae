import { useEffect, useState } from 'react';
import { api, blobUrl, download } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Field, InviteBadge, Modal, StatusBadge, fmtTime, useToast } from './ui.jsx';
import CountryPicker from './CountryPicker.jsx';

export const FORM_FIELDS = [
  ['full_name', 'Full name'],
  ['full_name_ar', 'Full name (Arabic)'],
  ['email', 'Email'],
  ['phone', 'Phone'],
  ['country', 'Country'],
  ['organization', 'Organization'],
  ['job_title', 'Job title'],
  ['membership_no', 'Membership no.'],
  ['division', 'Division'],
  ['category', 'Category'],
];

export const CATEGORIES = ['Delegate', 'Speaker', 'VIP', 'Guest', 'Organizer', 'Media', 'Sponsor'];

function historyLabel(h) {
  const out = h.direction === 'out';
  return {
    ok: out ? 'Checked out' : 'Checked in',
    duplicate: out ? 'Already checked out' : 'Already checked in',
    undone: 'Undo check-in',
    not_checked_in: 'Not checked in yet',
  }[h.result] || 'Invalid QR code';
}

export function InvitationPreview({ id, onClose }) {
  const { t } = useI18n();
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.get(`/invitations/preview/${id}`).then(setP).catch((e) => setErr(e.message)); }, [id]);
  return (
    <Modal title={t('Preview invitation')} onClose={onClose} wide>
      {err && <div className="alert err">{err}</div>}
      {p && (
        <>
          <div className="small" style={{ marginBottom: 8 }}><b>To:</b> {p.to || '—'}<br /><b>{t('Subject')}:</b> {p.subject}</div>
          <iframe title="preview" sandbox="" srcDoc={p.html} style={{ width: '100%', height: '65vh', border: '1px solid var(--border)', borderRadius: 8 }} />
        </>
      )}
    </Modal>
  );
}

export default function AttendeeDrawer({ id, onClose, onChanged, user }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const isNew = !id;
  const [form, setForm] = useState({ category: 'Delegate' });
  const [record, setRecord] = useState(null);
  const [history, setHistory] = useState([]);
  const [errors, setErrors] = useState({});
  const [warnings, setWarnings] = useState({});
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(null);
  const [preview, setPreview] = useState(false);

  const load = async () => {
    const r = await api.get(`/attendees/${id}`);
    setRecord(r.attendee);
    setHistory(r.checkins);
    setForm(Object.fromEntries(FORM_FIELDS.map(([k]) => [k, r.attendee[k] ?? ''] ).concat([['notes', r.attendee.notes ?? '']])));
  };

  useEffect(() => {
    if (isNew) return undefined;
    let url;
    load().catch((e) => toast(e.message, 'err'));
    blobUrl(`/attendees/${id}/qr.png?size=400`).then((u) => { url = u; setQr(u); }).catch(() => {});
    return () => url && URL.revokeObjectURL(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const isOut = Boolean(record?.checked_out_at && new Date(record.checked_out_at) >= new Date(record.last_in_at || record.checked_in_at));

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const r = isNew ? await api.post('/attendees', form) : await api.put(`/attendees/${id}`, form);
      setWarnings(r.warnings || {});
      toast(t('Saved'), 'ok');
      onChanged?.();
      if (isNew) onClose(r.attendee.id); else setRecord(r.attendee);
    } catch (e) {
      setErrors(e.details?.errors || {});
      setWarnings(e.details?.warnings || {});
      toast(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn, okMsg) => {
    setBusy(true);
    try { await fn(); if (okMsg) toast(okMsg, 'ok'); await load(); onChanged?.(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  const remove = () => {
    if (!window.confirm(t('Are you sure?'))) return;
    act(async () => { await api.del(`/attendees/${id}`); onChanged?.(); onClose(); });
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer">
        <div className="row" style={{ marginBottom: 16 }}>
          <h2 style={{ margin: 0 }}>{isNew ? t('New attendee') : t('Edit attendee')}</h2>
          {record && <span className="badge info mono">{record.code}</span>}
          <div className="spacer" />
          <button onClick={() => onClose()}>{t('Close')}</button>
        </div>

        {record && (
          <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            {qr && <img src={qr} alt="QR" width={140} height={140} style={{ border: '1px solid var(--border)', borderRadius: 8 }} />}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 200 }}>
              <div className="row"><StatusBadge a={record} /><InviteBadge status={record.invitation_status} /></div>
              {record.checked_in_at && <div className="small">{t('First check-in')}: {fmtTime(record.checked_in_at, lang)} {record.checked_in_by_name ? `· ${record.checked_in_by_name}` : ''} {record.checkin_gate ? `· ${record.checkin_gate}` : ''}</div>}
              {record.checked_out_at && <div className="small">{t('Last check-out')}: {fmtTime(record.checked_out_at, lang)}</div>}
              {record.invitation_error && <div className="small field-error">{record.invitation_error}</div>}
              <div className="row">
                {(!record.checked_in_at || isOut)
                  && <button className="primary sm" disabled={busy} onClick={() => act(() => api.post('/checkin/manual', { attendee_id: id, gate: 'Dashboard' }), t('Checked in'))}>{t('Check in now')}</button>}
                {record.checked_in_at && !isOut
                  && <button className="primary sm" disabled={busy} onClick={() => act(() => api.post('/checkin/manual', { attendee_id: id, gate: 'Dashboard', direction: 'out' }), t('Checked out'))}>{t('Check out now')}</button>}
                {record.checked_in_at
                  && <button className="sm danger" disabled={busy} onClick={() => window.confirm(t('Are you sure?')) && act(() => api.post(`/checkin/${id}/undo`))}>{t('Undo check-in')}</button>}
                <button className="sm" onClick={() => download('GET', `/attendees/${id}/qr.pdf`, undefined, `${record.code}.pdf`)}>{t('Download QR')}</button>
                <button className="sm" onClick={() => download('POST', '/attendees/badges.pdf', { ids: [id] }, `${record.code}-badge.pdf`)}>{t('Badge')}</button>
                <button className="sm" onClick={() => setPreview(true)}>{t('Preview invitation')}</button>
                <button className="sm" disabled={busy || !record.email} onClick={() => act(() => api.post('/invitations/send', { ids: [id] }), t('Sending…'))}>{t('Send invitation')}</button>
              </div>
            </div>
          </div>
        )}

        <div className="form-grid">
          {FORM_FIELDS.map(([k, label]) => (
            <Field key={k} label={t(label)} error={errors[k]} warning={warnings[k]} required={['full_name', 'email', 'country'].includes(k)}>
              {k === 'country' ? (
                <CountryPicker value={form.country} onChange={(v) => setForm((f) => ({ ...f, country: v }))} className={errors[k] ? 'has-error' : warnings[k] ? 'has-warn' : ''} />
              ) : k === 'category' ? (
                <select value={form[k] || ''} onChange={set(k)}>
                  {[...new Set([...CATEGORIES, form[k]].filter(Boolean))].map((c) => <option key={c}>{c}</option>)}
                </select>
              ) : (
                <input
                  value={form[k] || ''}
                  onChange={set(k)}
                  className={errors[k] ? 'has-error' : warnings[k] ? 'has-warn' : ''}
                  dir={['email', 'phone'].includes(k) ? 'ltr' : k === 'full_name_ar' ? 'rtl' : undefined}
                />
              )}
            </Field>
          ))}
        </div>
        <div style={{ marginTop: 12 }}><Field label={t('Notes')}><textarea value={form.notes || ''} onChange={set('notes')} /></Field></div>
        <div className="row" style={{ marginTop: 16 }}>
          <button className="primary" disabled={busy} onClick={save}>{t('Save')}</button>
          <button onClick={() => onClose()}>{t('Cancel')}</button>
          <div className="spacer" />
          {!isNew && user?.role === 'admin' && <button className="danger" disabled={busy} onClick={remove}>{t('Delete')}</button>}
        </div>

        {history.length > 0 && (
          <div style={{ marginTop: 24 }}>
            <h3>{t('Check-ins and check-outs')}</h3>
            <div className="table-wrap"><table><tbody>
              {history.map((h) => (
                <tr key={h.id}><td>{fmtTime(h.scanned_at, lang)}</td><td><span className={`badge ${{ ok: h.direction === 'out' ? 'info' : 'ok', duplicate: 'warn', undone: 'grey', not_checked_in: 'warn' }[h.result] || 'err'}`}>{t(historyLabel(h))}</span></td><td className="small muted">{h.user_name} {h.gate ? `· ${h.gate}` : ''} · {h.method}</td></tr>
              ))}
            </tbody></table></div>
          </div>
        )}
      </div>
      {preview && <InvitationPreview id={id} onClose={() => setPreview(false)} />}
    </div>
  );
}
