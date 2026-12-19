import { Router } from 'express';
import ExcelJS from 'exceljs';
import { query, audit, tx } from '../db.js';
import { requireAuth, HttpError } from '../auth.js';
import { normalizeRecord, FIELD_KEYS } from '../lib/fields.js';
import { getSettings } from '../lib/settings.js';
import { qrPng } from '../lib/qr.js';
import { writeBadges, writeQrPages } from '../lib/badge.js';
import { countryAr, findCountry, refreshCustomCountries } from '../lib/countries.js';

const r = Router();
const staff = requireAuth('admin', 'staff');

export async function nextCode(client) {
  const { rows } = await client.query("SELECT 'FAE-' || nextval('attendee_code_seq') AS code");
  return rows[0].code;
}

/** Builds a WHERE clause from list filters. Columns are prefixed with "a." so it works in joins. */
export function buildFilter(q) {
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (q.q) {
    params.push(`%${String(q.q).trim().toLowerCase()}%`);
    const p = `$${params.length}`;
    where.push(`(lower(a.full_name) LIKE ${p} OR lower(coalesce(a.full_name_ar,'')) LIKE ${p} OR lower(coalesce(a.email,'')) LIKE ${p} OR lower(a.code) LIKE ${p} OR coalesce(a.phone,'') LIKE ${p} OR lower(coalesce(a.organization,'')) LIKE ${p} OR lower(coalesce(a.membership_no,'')) LIKE ${p} OR lower(coalesce(a.division,'')) LIKE ${p})`);
  }
  if (q.country) add('a.country = ?', q.country);
  if (q.category) add('a.category = ?', q.category);
  if (q.division) add('a.division = ?', q.division);
  if (q.organization) add('a.organization = ?', q.organization);
  if (q.invitation) add('a.invitation_status = ?', q.invitation);
  if (q.checked_in === 'yes') where.push('a.checked_in_at IS NOT NULL');
  if (q.checked_in === 'no') where.push('a.checked_in_at IS NULL');
  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

const SORTS = { division: 'a.division', membership: 'a.membership_no', name: 'a.full_name', country: 'a.country', code: 'a.code', created: 'a.created_at', checked_in: 'a.checked_in_at', organization: 'a.organization' };

r.get('/', requireAuth('admin', 'staff', 'scanner'), async (req, res) => {
  const { where, params } = buildFilter(req.query);
  const limit = Math.min(Number(req.query.limit) || 50, 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const sort = SORTS[req.query.sort] || 'a.full_name';
  const dir = req.query.dir === 'desc' ? 'DESC' : 'ASC';
  const total = (await query(`SELECT count(*)::int AS n FROM attendees a ${where}`, params)).rows[0].n;
  const { rows } = await query(
    `SELECT a.* FROM attendees a ${where} ORDER BY ${sort} ${dir} NULLS LAST, a.full_name ASC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  res.json({ total, rows });
});

r.get('/facets', staff, async (_req, res) => {
  const [countries, categories, orgs, divisions] = await Promise.all([
    query('SELECT country AS value, count(*)::int AS n FROM attendees WHERE country IS NOT NULL GROUP BY country ORDER BY country'),
    query('SELECT category AS value, count(*)::int AS n FROM attendees GROUP BY category ORDER BY category'),
    query('SELECT organization AS value, count(*)::int AS n FROM attendees WHERE organization IS NOT NULL GROUP BY organization ORDER BY n DESC, organization LIMIT 300'),
    query('SELECT division AS value, count(*)::int AS n FROM attendees WHERE division IS NOT NULL GROUP BY division ORDER BY division'),
  ]);
  res.json({ countries: countries.rows, categories: categories.rows, organizations: orgs.rows, divisions: divisions.rows });
});

async function emailTaken(email, exceptId) {
  if (!email) return false;
  const { rows } = await query('SELECT id FROM attendees WHERE lower(email) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid)', [email, exceptId || null]);
  return rows.length > 0;
}

async function validated(body, exceptId) {
  const settings = await getSettings();
  await refreshCustomCountries(query);
  const { record, errors, warnings } = normalizeRecord(body || {}, settings.required_fields);
  if (record.email && !errors.email && (await emailTaken(record.email, exceptId))) errors.email = 'Another attendee already uses this email';
  if (Object.keys(errors).length) throw new HttpError(422, 'Please correct the highlighted fields', { errors, warnings });
  return { record, warnings };
}

r.post('/', staff, async (req, res) => {
  const { record, warnings } = await validated(req.body);
  const row = await tx(async (c) => {
    const code = await nextCode(c);
    const cols = ['code', ...FIELD_KEYS];
    const vals = [code, ...FIELD_KEYS.map((k) => record[k])];
    const { rows } = await c.query(`INSERT INTO attendees (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals);
    await audit(req.user.id, 'attendee.create', 'attendee', rows[0].id, { code }, c);
    return rows[0];
  });
  res.status(201).json({ attendee: row, warnings });
});

// Bulk change of one field (category, division, country or organization) for selected or filtered attendees.
const BULK_FIELDS = ['category', 'division', 'country', 'organization'];
r.post('/bulk-update', staff, async (req, res) => {
  const { ids, filter, field, value } = req.body || {};
  if (!BULK_FIELDS.includes(field)) throw new HttpError(400, 'This field cannot be changed in bulk');
  let v = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (field === 'category' && !v) throw new HttpError(400, 'Choose a category');
  if (field === 'country' && v) {
    await refreshCustomCountries(query);
    const c = findCountry(v);
    if (!c) throw new HttpError(400, 'Unknown country. Add it as a new country first.');
    v = c;
  }
  let result;
  if (Array.isArray(ids) && ids.length) {
    result = await query(`UPDATE attendees SET ${field} = $1, updated_at = now() WHERE id = ANY($2::uuid[])`, [v || null, ids]);
  } else if (filter && typeof filter === 'object') {
    const f = buildFilter(filter);
    result = await query(`UPDATE attendees a SET ${field} = $${f.params.length + 1}, updated_at = now() ${f.where}`, [...f.params, v || null]);
  } else throw new HttpError(400, 'Select attendees first');
  await audit(req.user.id, 'attendee.bulk_update', 'attendee', null, { field, value: v, count: result.rowCount });
  res.json({ updated: result.rowCount });
});

// Deletes selected attendees, or every attendee matching a filter (an empty filter means everyone).
// Admin only; deleting by filter needs confirm = the number of attendees that will be deleted.
r.post('/bulk-delete', requireAuth('admin'), async (req, res) => {
  const { ids, filter, confirm } = req.body || {};
  let result;
  if (Array.isArray(ids) && ids.length) {
    result = await query('DELETE FROM attendees WHERE id = ANY($1::uuid[]) RETURNING code', [ids]);
  } else if (filter && typeof filter === 'object') {
    const f = buildFilter(filter);
    const n = (await query(`SELECT count(*)::int AS n FROM attendees a ${f.where}`, f.params)).rows[0].n;
    if (Number(confirm) !== n) throw new HttpError(400, `Type ${n} to confirm deleting ${n} attendee(s)`);
    result = await query(`DELETE FROM attendees a ${f.where} RETURNING code`, f.params);
  } else throw new HttpError(400, 'Select attendees first');
  await audit(req.user.id, 'attendee.bulk_delete', 'attendee', null, { count: result.rowCount, filter: filter || null, codes: result.rows.map((r) => r.code).slice(0, 500) });
  res.json({ deleted: result.rowCount });
});

r.get('/export.xlsx', staff, async (req, res) => {
  const { where, params } = buildFilter(req.query);
  const { rows } = await query(`SELECT a.*, u.name AS checked_in_by_name FROM attendees a LEFT JOIN users u ON u.id = a.checked_in_by ${where} ORDER BY a.full_name`, params);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Attendees', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'Code', key: 'code', width: 12 },
    { header: 'Full name', key: 'full_name', width: 30 },
    { header: 'Arabic name', key: 'full_name_ar', width: 30 },
    { header: 'Academic title', key: 'academic_title', width: 16 },
    { header: 'Email', key: 'email', width: 32 },
    { header: 'Phone', key: 'phone', width: 18 },
    { header: 'Country', key: 'country', width: 20 },
    { header: 'Organization', key: 'organization', width: 30 },
    { header: 'Job title', key: 'job_title', width: 22 },
    { header: 'Membership no.', key: 'membership_no', width: 16 },
    { header: 'Division', key: 'division', width: 20 },
    { header: 'Category', key: 'category', width: 14 },
    { header: 'Invitation', key: 'invitation_status', width: 12 },
    { header: 'Invitation sent at', key: 'invitation_sent_at', width: 20 },
    { header: 'Checked in', key: 'checked', width: 11 },
    { header: 'Checked in at', key: 'checked_in_at', width: 20 },
    { header: 'Checked in by', key: 'checked_in_by_name', width: 20 },
    { header: 'Gate', key: 'checkin_gate', width: 12 },
    { header: 'Notes', key: 'notes', width: 30 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B3A63' } };
  for (const a of rows) ws.addRow({ ...a, checked: a.checked_in_at ? 'Yes' : 'No' });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
  await audit(req.user.id, 'attendee.export', 'attendee', null, { count: rows.length });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="attendees-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

r.post('/badges.pdf', staff, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : null;
  let rows;
  if (ids && ids.length) rows = (await query('SELECT * FROM attendees WHERE id = ANY($1::uuid[]) ORDER BY full_name', [ids])).rows;
  else {
    const { where, params } = buildFilter(req.body?.filter || {});
    rows = (await query(`SELECT a.* FROM attendees a ${where} ORDER BY a.full_name`, params)).rows;
  }
  if (rows.length > 3000) throw new HttpError(400, 'Too many badges in one file. Filter to 3000 or fewer.');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="badges.pdf"');
  await writeBadges(rows, await getSettings(), res);
});

r.post('/qr-pages.pdf', staff, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : null;
  let rows;
  if (ids && ids.length) rows = (await query('SELECT * FROM attendees WHERE id = ANY($1::uuid[]) ORDER BY full_name', [ids])).rows;
  else {
    const { where, params } = buildFilter(req.body?.filter || {});
    rows = (await query(`SELECT a.* FROM attendees a ${where} ORDER BY a.full_name`, params)).rows;
  }
  if (rows.length > 3000) throw new HttpError(400, 'Too many pages in one file. Filter to 3000 or fewer.');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="qr-codes.pdf"');
  await writeQrPages(rows, await getSettings(), res);
});

r.get('/:id', staff, async (req, res) => {
  const { rows } = await query('SELECT a.*, u.name AS checked_in_by_name FROM attendees a LEFT JOIN users u ON u.id = a.checked_in_by WHERE a.id = $1', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Attendee not found');
  const history = await query('SELECT c.*, u.name AS user_name FROM checkins c LEFT JOIN users u ON u.id = c.user_id WHERE attendee_id = $1 ORDER BY scanned_at DESC LIMIT 50', [req.params.id]);
  res.json({ attendee: { ...rows[0], country_ar: countryAr(rows[0].country) }, checkins: history.rows });
});

r.put('/:id', staff, async (req, res) => {
  const existing = (await query('SELECT * FROM attendees WHERE id = $1', [req.params.id])).rows[0];
  if (!existing) throw new HttpError(404, 'Attendee not found');
  const { record, warnings } = await validated(req.body, req.params.id);
  const emailChanged = (existing.email || '') !== (record.email || '');
  const sets = FIELD_KEYS.map((k, i) => `${k} = $${i + 2}`).join(', ');
  const { rows } = await query(
    `UPDATE attendees SET ${sets}, updated_at = now()${emailChanged ? ", invitation_status = 'not_sent', invitation_sent_at = NULL, invitation_error = NULL" : ''} WHERE id = $1 RETURNING *`,
    [req.params.id, ...FIELD_KEYS.map((k) => record[k])],
  );
  const changes = Object.fromEntries(FIELD_KEYS.filter((k) => (existing[k] ?? null) !== (record[k] ?? null)).map((k) => [k, { from: existing[k], to: record[k] }]));
  await audit(req.user.id, 'attendee.update', 'attendee', req.params.id, changes);
  res.json({ attendee: rows[0], warnings });
});

r.delete('/:id', requireAuth('admin'), async (req, res) => {
  const { rows } = await query('DELETE FROM attendees WHERE id = $1 RETURNING code, full_name, email', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Attendee not found');
  await audit(req.user.id, 'attendee.delete', 'attendee', req.params.id, rows[0]);
  res.json({ ok: true });
});

r.get('/:id/qr.png', staff, async (req, res) => {
  const { rows } = await query('SELECT code FROM attendees WHERE id = $1', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Attendee not found');
  const size = Number(req.query.size) > 0 ? Math.min(Number(req.query.size), 1200) : 600;
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Content-Disposition', `inline; filename="${rows[0].code}.png"`);
  res.send(await qrPng(rows[0].code, size));
});

r.get('/:id/qr.pdf', staff, async (req, res) => {
  const { rows } = await query('SELECT * FROM attendees WHERE id = $1', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Attendee not found');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${rows[0].code}.pdf"`);
  await writeQrPages(rows, await getSettings(), res);
});

export default r;
