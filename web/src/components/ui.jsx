import { createContext, useCallback, useContext, useState } from 'react';
import { useI18n } from '../i18n.jsx';

const ToastCtx = createContext(() => {});

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, kind = '') => {
    const id = Math.random();
    setItems((xs) => [...xs, { id, text, kind }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === 'err' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">{items.map((x) => <div key={x.id} className={`toast ${x.kind}`}>{x.text}</div>)}</div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function Field({ label, error, warning, required, children }) {
  return (
    <label className="field">
      <span>{label}{required && <b style={{ color: 'var(--err)' }}> *</b>}</span>
      {children}
      {error && <span className="field-error">{error}</span>}
      {!error && warning && <span className="field-warn">{warning}</span>}
    </label>
  );
}

export function Modal({ title, onClose, children, wide }) {
  const { t } = useI18n();
  return (
    <div className="modal-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={wide ? { width: 'min(980px, 100%)' } : undefined}>
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <div className="spacer" />
          <button className="sm" onClick={onClose}>{t('Close')}</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function StatusBadge({ a }) {
  const { t } = useI18n();
  if (a.checked_in_at && a.checked_out_at && new Date(a.checked_out_at) >= new Date(a.last_in_at || a.checked_in_at)) return <span className="badge info">{t('Checked out')}</span>;
  if (a.checked_in_at) return <span className="badge ok">{t('Checked in')}</span>;
  return <span className="badge grey">{t('Not checked in')}</span>;
}

export function InviteBadge({ status }) {
  const { t } = useI18n();
  const map = { sent: ['ok', 'Sent'], failed: ['err', 'Failed'], not_sent: ['grey', 'Not sent'] };
  const [cls, label] = map[status] || map.not_sent;
  return <span className={`badge ${cls}`}>{t(label)}</span>;
}

export const fmtTime = (v, lang) => (v ? new Date(v).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '');
