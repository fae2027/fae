import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useToast } from './ui.jsx';

const ADD = '__add__';

// Country dropdown with the Arab countries plus any added ones, and an option to add a new country on the spot.
export default function CountryPicker({ value, onChange, className }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [countries, setCountries] = useState([]);
  const [adding, setAdding] = useState(false);
  const [en, setEn] = useState('');
  const [ar, setAr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get('/countries').then((r) => setCountries(r.countries)).catch(() => {}); }, []);

  const label = (c) => (lang === 'ar' ? (c.ar && c.ar !== c.en ? `${c.ar} — ${c.en}` : c.en) : (c.ar && c.ar !== c.en ? `${c.en} — ${c.ar}` : c.en));
  const sorted = [...countries].sort((a, b) => (lang === 'ar' ? (a.ar || a.en).localeCompare(b.ar || b.en, 'ar') : a.en.localeCompare(b.en)));
  // Keep an older free-text value visible even if it is not in the list.
  const known = !value || countries.some((c) => c.en === value);

  const add = async () => {
    if (!en.trim() && !ar.trim()) return;
    setBusy(true);
    try {
      const r = await api.post('/countries', { name_en: en, name_ar: ar });
      setCountries((cs) => (cs.some((c) => c.en === r.country.en) ? cs : [...cs, r.country]));
      onChange(r.country.en);
      toast(t('Country added'), 'ok');
      setAdding(false); setEn(''); setAr('');
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <>
      <select
        className={className}
        value={value || ''}
        onChange={(e) => (e.target.value === ADD ? setAdding(true) : onChange(e.target.value))}
      >
        <option value="">{t('Choose a country')}</option>
        {!known && <option value={value}>{value}</option>}
        {sorted.map((c) => <option key={c.en} value={c.en}>{label(c)}</option>)}
        <option value={ADD}>{t('Add new country…')}</option>
      </select>
      {adding && (
        <div className="card" style={{ marginTop: 6, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <b className="small">{t('New country')}</b>
          <input placeholder={t('Country name (Arabic)')} dir="rtl" value={ar} onChange={(e) => setAr(e.target.value)} autoFocus />
          <input placeholder={t('Country name (English)')} dir="ltr" value={en} onChange={(e) => setEn(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <div className="row">
            <button type="button" className="primary sm" disabled={busy || (!en.trim() && !ar.trim())} onClick={add}>{t('Add')}</button>
            <button type="button" className="sm" onClick={() => setAdding(false)}>{t('Cancel')}</button>
          </div>
        </div>
      )}
    </>
  );
}
