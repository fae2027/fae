import { Router } from 'express';
import { query, audit } from '../db.js';
import { requireAuth, HttpError } from '../auth.js';
import { countryAr } from '../lib/countries.js';

// Dinner seating: tables with a number and a seat count, and who sits at each.
const r = Router();
const staff = requireAuth('admin', 'staff');
const uuid = /^[0-9a-f-]{36}$/i;

const seatFields = 'id, code, full_name, full_name_ar, academic_title, country, organization, job_title, category, table_id';
const seat = (a) => ({ ...a, country_ar: countryAr(a.country) });

function tableInput(body) {
  const number = Number(body?.number);
  const capacity = Number(body?.capacity);
  if (!Number.isInteger(number) || number < 1 || number > 100000) throw new HttpError(400, 'اكتب رقم ترابيزة صحيح');
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) throw new HttpError(400, 'اكتب عدد الكراسي');
  const name = String(body?.name || '').trim().slice(0, 120) || null;
  return { number, capacity, name };
}

async function oneTable(id) {
  const { rows } = await query('SELECT t.*, (SELECT count(*)::int FROM attendees a WHERE a.table_id = t.id) AS seated FROM dinner_tables t WHERE t.id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'الترابيزة مش موجودة');
  return rows[0];
}

// All tables with the people seated at each.
r.get('/', staff, async (_req, res) => {
  const [tables, seated, counts] = await Promise.all([
    query('SELECT * FROM dinner_tables ORDER BY number'),
    query(`SELECT ${seatFields} FROM attendees WHERE table_id IS NOT NULL ORDER BY coalesce(full_name_ar, full_name)`),
    query('SELECT count(*)::int AS total, count(table_id)::int AS seated FROM attendees'),
  ]);
  const by = new Map(tables.rows.map((t) => [t.id, { ...t, attendees: [] }]));
  for (const a of seated.rows) by.get(a.table_id)?.attendees.push(seat(a));
  const list = [...by.values()].map((t) => ({ ...t, seated: t.attendees.length }));
  res.json({
    tables: list,
    summary: { ...counts.rows[0], unseated: counts.rows[0].total - counts.rows[0].seated, tables: list.length, seats: list.reduce((n, t) => n + t.capacity, 0) },
  });
});

// Attendees not seated yet, for the search list.
r.get('/unseated', staff, async (req, res) => {
  const q = String(req.query.q || '').trim();
  const params = [];
  let where = 'WHERE table_id IS NULL';
  if (q) {
    params.push(`%${q}%`);
    where += ' AND (full_name ILIKE $1 OR full_name_ar ILIKE $1 OR code ILIKE $1 OR organization ILIKE $1 OR country ILIKE $1 OR job_title ILIKE $1 OR membership_no ILIKE $1)';
  }
  if (req.query.country) { params.push(String(req.query.country)); where += ` AND country = $${params.length}`; }
  if (req.query.category) { params.push(String(req.query.category)); where += ` AND category = $${params.length}`; }
  const { rows } = await query(`SELECT ${seatFields} FROM attendees ${where} ORDER BY coalesce(full_name_ar, full_name) LIMIT 500`, params);
  res.json({ attendees: rows.map(seat) });
});

r.post('/', staff, async (req, res) => {
  const t = tableInput(req.body);
  const dup = await query('SELECT 1 FROM dinner_tables WHERE number = $1', [t.number]);
  if (dup.rows[0]) throw new HttpError(409, `ترابيزة رقم ${t.number} موجودة بالفعل`);
  const { rows } = await query('INSERT INTO dinner_tables (number, capacity, name) VALUES ($1,$2,$3) RETURNING *', [t.number, t.capacity, t.name]);
  await audit(req.user.id, 'table.create', 'table', rows[0].id, t);
  res.status(201).json({ table: rows[0] });
});

r.put('/:id', staff, async (req, res) => {
  if (!uuid.test(req.params.id)) throw new HttpError(404, 'الترابيزة مش موجودة');
  const t = tableInput(req.body);
  const cur = await oneTable(req.params.id);
  if (t.capacity < cur.seated) throw new HttpError(400, `فيه ${cur.seated} متسكّنين على الترابيزة دي. انقل بعضهم الأول.`);
  const dup = await query('SELECT 1 FROM dinner_tables WHERE number = $1 AND id <> $2', [t.number, req.params.id]);
  if (dup.rows[0]) throw new HttpError(409, `ترابيزة رقم ${t.number} موجودة بالفعل`);
  const { rows } = await query('UPDATE dinner_tables SET number = $1, capacity = $2, name = $3 WHERE id = $4 RETURNING *', [t.number, t.capacity, t.name, req.params.id]);
  await audit(req.user.id, 'table.update', 'table', req.params.id, t);
  res.json({ table: rows[0] });
});

// Deleting a table frees its seats; the people at it become unseated.
r.delete('/:id', staff, async (req, res) => {
  if (!uuid.test(req.params.id)) throw new HttpError(404, 'الترابيزة مش موجودة');
  const { rows } = await query('DELETE FROM dinner_tables WHERE id = $1 RETURNING number', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'الترابيزة مش موجودة');
  await audit(req.user.id, 'table.delete', 'table', req.params.id, { number: rows[0].number });
  res.json({ ok: true });
});

// Seat attendees at a table (also moves people who sit elsewhere). Body: { ids: [...] }
r.post('/:id/seat', staff, async (req, res) => {
  if (!uuid.test(req.params.id)) throw new HttpError(404, 'الترابيزة مش موجودة');
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).filter((x) => uuid.test(String(x))))];
  if (!ids.length) throw new HttpError(400, 'اختار شخص واحد على الأقل');
  const t = await oneTable(req.params.id);
  const { rows: moving } = await query('SELECT count(*)::int AS n FROM attendees WHERE id = ANY($1::uuid[]) AND table_id IS DISTINCT FROM $2', [ids, t.id]);
  const free = t.capacity - t.seated;
  if (moving[0].n > free) throw new HttpError(400, `ترابيزة ${t.number} فاضي فيها ${free} كرسي بس`);
  const { rowCount } = await query('UPDATE attendees SET table_id = $1, updated_at = now() WHERE id = ANY($2::uuid[]) AND table_id IS DISTINCT FROM $1', [t.id, ids]);
  await audit(req.user.id, 'table.seat', 'table', t.id, { number: t.number, ids });
  res.json({ seated: rowCount });
});

// Remove people from their tables. Body: { ids: [...] }
r.post('/unseat', staff, async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter((x) => uuid.test(String(x)));
  if (!ids.length) throw new HttpError(400, 'اختار شخص واحد على الأقل');
  const { rowCount } = await query('UPDATE attendees SET table_id = NULL, updated_at = now() WHERE id = ANY($1::uuid[]) AND table_id IS NOT NULL', [ids]);
  await audit(req.user.id, 'table.unseat', 'attendee', null, { ids });
  res.json({ unseated: rowCount });
});

export default r;
