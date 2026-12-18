import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtTime, useToast } from '../components/ui.jsx';

export default function Activity() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [rows, setRows] = useState([]);
  useEffect(() => { api.get('/audit?limit=500').then((r) => setRows(r.rows)).catch((e) => toast(e.message, 'err')); }, [toast]);
  return (
    <div>
      <div className="page-head"><h1>{t('Activity log')}</h1></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('When')}</th><th>{t('User')}</th><th>{t('Action')}</th><th>{t('Details')}</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="small" style={{ whiteSpace: 'nowrap' }}>{fmtTime(r.at, lang)}</td>
              <td>{r.user_name}</td>
              <td><span className="badge grey mono">{r.action}</span></td>
              <td className="small mono" dir="ltr" style={{ textAlign: 'start', maxWidth: 520, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.details ? JSON.stringify(r.details) : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
