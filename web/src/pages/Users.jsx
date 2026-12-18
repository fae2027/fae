import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Field, Modal, fmtTime, useToast } from '../components/ui.jsx';

const ROLE_HELP = {
  admin: 'Full access, including users and settings · صلاحيات كاملة',
  staff: 'Attendees, import, invitations and check-in · إدارة المشاركين والدعوات والحضور',
  scanner: 'Check-in only (mobile scanner) · تسجيل الحضور فقط',
};

export default function Users({ me }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [edit, setEdit] = useState(null);

  const load = () => api.get('/users').then((r) => setRows(r.rows)).catch((e) => toast(e.message, 'err'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const save = async () => {
    try {
      if (edit.id) await api.put(`/users/${edit.id}`, { name: edit.name, role: edit.role, active: edit.active, password: edit.password || undefined });
      else await api.post('/users', edit);
      toast(t('Saved'), 'ok');
      setEdit(null);
      load();
    } catch (e) { toast(e.message, 'err'); }
  };
  const set = (k) => (e) => setEdit((u) => ({ ...u, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  return (
    <div>
      <div className="page-head"><h1>{t('Users')}</h1><div className="spacer" /><button className="primary" onClick={() => setEdit({ role: 'scanner', active: true })}>+ {t('Add user')}</button></div>
      <div className="alert info small">{Object.entries(ROLE_HELP).map(([k, v]) => <div key={k}><b>{k}</b>: {v}</div>)}</div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('Name')}</th><th>{t('Email')}</th><th>{t('Role')}</th><th>{t('Active')}</th><th>{t('Last sign-in')}</th><th /></tr></thead>
          <tbody>{rows.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td><td dir="ltr" style={{ textAlign: 'start' }}>{u.email}</td><td><span className="badge info">{u.role}</span></td>
              <td>{u.active ? '✓' : <span className="badge err">✗</span>}</td><td className="small">{fmtTime(u.last_login_at, lang)}</td>
              <td><button className="sm" onClick={() => setEdit({ ...u, password: '' })}>{t('Edit')}</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {edit && (
        <Modal title={edit.id ? edit.email : t('Add user')} onClose={() => setEdit(null)}>
          <div className="form-grid">
            <Field label={t('Name')} required><input value={edit.name || ''} onChange={set('name')} /></Field>
            {!edit.id && <Field label={t('Email')} required><input type="email" dir="ltr" value={edit.email || ''} onChange={set('email')} /></Field>}
            <Field label={t('Role')}>
              <select value={edit.role} onChange={set('role')} disabled={edit.id === me.id}><option value="admin">admin</option><option value="staff">staff</option><option value="scanner">scanner</option></select>
            </Field>
            <Field label={edit.id ? t('New password') : t('Password')} required={!edit.id}><input type="password" dir="ltr" value={edit.password || ''} onChange={set('password')} placeholder="≥ 10" /></Field>
            {edit.id && edit.id !== me.id && <label className="row"><input type="checkbox" checked={!!edit.active} onChange={set('active')} /> {t('Active')}</label>}
          </div>
          <div className="row" style={{ marginTop: 16 }}><button className="primary" onClick={save}>{t('Save')}</button><button onClick={() => setEdit(null)}>{t('Cancel')}</button></div>
        </Modal>
      )}
    </div>
  );
}
