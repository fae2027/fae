import { Router } from 'express';
import { query, audit } from '../db.js';
import { requireAuth, HttpError } from '../auth.js';
import { allCountries, findCountry, refreshCustomCountries } from '../lib/countries.js';

const r = Router();

// Countries offered when adding an attendee: the built-in Arab countries plus any added by staff.
r.get('/', requireAuth(), async (_req, res) => {
  await refreshCustomCountries(query);
  res.json({ countries: allCountries() });
});

r.post('/', requireAuth('admin', 'staff'), async (req, res) => {
  const en = String(req.body?.name_en || '').trim().replace(/\s+/g, ' ');
  const ar = String(req.body?.name_ar || '').trim().replace(/\s+/g, ' ');
  if (!en && !ar) throw new HttpError(400, 'Enter the country name');
  if (en.length > 80 || ar.length > 80) throw new HttpError(400, 'Country name is too long');
  await refreshCustomCountries(query);
  const existing = (en && findCountry(en)) || (ar && findCountry(ar));
  if (existing) {
    const c = allCountries().find((x) => x.en === existing);
    return res.json({ country: c, existed: true });
  }
  const nameEn = en || ar; // stored values use the English name when given
  await query('INSERT INTO countries (name_en, name_ar, created_by) VALUES ($1, $2, $3)', [nameEn, ar || null, req.user.id]);
  await audit(req.user.id, 'country.create', 'country', nameEn, { name_ar: ar || null });
  await refreshCustomCountries(query);
  res.status(201).json({ country: allCountries().find((x) => x.en === nameEn), existed: false });
});

r.delete('/:name', requireAuth('admin'), async (req, res) => {
  const { rows } = await query('DELETE FROM countries WHERE name_en = $1 RETURNING name_en', [req.params.name]);
  if (!rows[0]) throw new HttpError(404, 'Only added countries can be removed');
  await audit(req.user.id, 'country.delete', 'country', req.params.name);
  await refreshCustomCountries(query);
  res.json({ ok: true });
});

export default r;
