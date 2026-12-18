import { Router } from 'express';
import multer from 'multer';
import { query, tx, audit } from '../db.js';
import { requireAuth, HttpError } from '../auth.js';
import { parseSpreadsheet } from '../lib/spreadsheet.js';
import { FIELDS, FIELD_KEYS, suggestMapping, normalizeRecord, nameKey } from '../lib/fields.js';
import { getSettings } from '../lib/settings.js';
import { nextCode } from './attendees.js';
import { refreshCustomCountries } from '../lib/countries.js';

const r = Router();
const staff = requireAuth('admin', 'staff');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

// Step 1: upload a file, get its columns, rows and a suggested column mapping.
r.post('/parse', staff, upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'No file uploaded');
  let parsed;
  try {
    parsed = await parseSpreadsheet(req.file.buffer, req.file.originalname);
  } catch (e) {
    throw new HttpError(400, e.message || 'Could not read the file');
  }
  res.json({
    filename: req.file.originalname,
    headers: parsed.headers,
    rows: parsed.rows,
    mapping: suggestMapping(parsed.headers),
    fields: FIELDS.map(({ key, label }) => ({ key, label })),
    required: (await getSettings()).required_fields,
  });
});

/**
 * Validates mapped records against the rules and the database.
 * Each result: { index, record, errors, warnings, duplicateOf: {in_file?: index, existing?: {id, code, full_name}} }
 */
async function validateRecords(records) {
  const settings = await getSettings();
  await refreshCustomCountries(query);
  const results = records.map((input, index) => ({ index, ...normalizeRecord(input || {}, settings.required_fields) }));

  const emails = [...new Set(results.map((r) => r.record.email).filter(Boolean))];
  const existingByEmail = new Map();
  if (emails.length) {
    const { rows } = await query('SELECT id, code, full_name, email FROM attendees WHERE lower(email) = ANY($1::text[])', [emails]);
    for (const row of rows) existingByEmail.set(row.email.toLowerCase(), row);
  }
  const { rows: all } = await query('SELECT id, code, full_name, country, email FROM attendees');
  const existingByName = new Map(all.map((a) => [nameKey(a), a]));

  const firstEmail = new Map();
  const firstName = new Map();
  for (const r of results) {
    r.duplicate = null;
    const { email } = r.record;
    if (email) {
      if (firstEmail.has(email)) {
        r.errors.email = r.errors.email || `Duplicate email in file (same as row ${firstEmail.get(email) + 2})`;
        r.duplicate = { type: 'in_file', row: firstEmail.get(email) };
      } else firstEmail.set(email, r.index);
      const ex = existingByEmail.get(email);
      if (ex && !r.duplicate) r.duplicate = { type: 'existing_email', attendee: { id: ex.id, code: ex.code, full_name: ex.full_name } };
    }
    if (r.record.full_name) {
      const key = nameKey(r.record);
      if (firstName.has(key) && !r.duplicate) {
        r.warnings.full_name = `Same name and country as row ${firstName.get(key) + 2}`;
        r.duplicate = { type: 'in_file_name', row: firstName.get(key) };
      } else if (!firstName.has(key)) firstName.set(key, r.index);
      const ex = existingByName.get(key);
      if (ex && !r.duplicate && (ex.email || '') !== (email || '')) {
        r.warnings.full_name = `Possible duplicate of ${ex.code} (${ex.full_name}) with a different email`;
        r.duplicate = { type: 'existing_name', attendee: { id: ex.id, code: ex.code, full_name: ex.full_name } };
      }
    }
  }
  return results;
}

function summarize(results) {
  return {
    total: results.length,
    valid: results.filter((r) => !Object.keys(r.errors).length).length,
    withErrors: results.filter((r) => Object.keys(r.errors).length).length,
    withWarnings: results.filter((r) => Object.keys(r.warnings).length).length,
    existing: results.filter((r) => r.duplicate?.type === 'existing_email').length,
    possibleDuplicates: results.filter((r) => ['in_file_name', 'existing_name'].includes(r.duplicate?.type)).length,
  };
}

// Step 2: validate mapped (and possibly corrected) records.
r.post('/validate', staff, async (req, res) => {
  const records = req.body?.records;
  if (!Array.isArray(records)) throw new HttpError(400, 'records must be an array');
  const results = await validateRecords(records);
  res.json({ summary: summarize(results), results });
});

// Step 3: commit. Each item: { record, action: 'insert' | 'update' | 'skip' }.
// 'update' overwrites the existing attendee with the same email. Rows with errors must be skipped or corrected.
r.post('/commit', staff, async (req, res) => {
  const items = req.body?.items;
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Nothing to import');
  const results = await validateRecords(items.map((i) => i.record));
  const blocking = results.filter((r, i) => items[i].action !== 'skip' && Object.keys(r.errors).length);
  if (blocking.length) {
    throw new HttpError(422, `${blocking.length} row(s) still have errors. Correct or skip them before importing.`, { rows: blocking.map((b) => b.index) });
  }

  const outcome = await tx(async (c) => {
    const batch = (await c.query('INSERT INTO import_batches (filename, created_by) VALUES ($1,$2) RETURNING id', [req.body.filename || null, req.user.id])).rows[0];
    let inserted = 0, updated = 0, skipped = 0;
    for (let i = 0; i < results.length; i++) {
      const { record, duplicate } = results[i];
      const action = items[i].action;
      if (action === 'skip') { skipped++; continue; }
      if (duplicate?.type === 'existing_email') {
        if (action !== 'update') { skipped++; continue; }
        const sets = FIELD_KEYS.map((k, j) => `${k} = $${j + 2}`).join(', ');
        await c.query(`UPDATE attendees SET ${sets}, updated_at = now() WHERE id = $1`, [duplicate.attendee.id, ...FIELD_KEYS.map((k) => record[k])]);
        updated++;
        continue;
      }
      const code = await nextCode(c);
      const cols = ['code', 'import_batch_id', ...FIELD_KEYS];
      await c.query(
        `INSERT INTO attendees (${cols.join(',')}) VALUES (${cols.map((_, j) => `$${j + 1}`).join(',')})`,
        [code, batch.id, ...FIELD_KEYS.map((k) => record[k])],
      );
      inserted++;
    }
    await c.query('UPDATE import_batches SET inserted = $2, updated = $3, skipped = $4 WHERE id = $1', [batch.id, inserted, updated, skipped]);
    await audit(req.user.id, 'import.commit', 'import_batch', batch.id, { filename: req.body.filename, inserted, updated, skipped }, c);
    return { batchId: batch.id, inserted, updated, skipped };
  });
  res.json(outcome);
});

r.get('/batches', staff, async (_req, res) => {
  const { rows } = await query('SELECT b.*, u.name AS created_by_name FROM import_batches b LEFT JOIN users u ON u.id = b.created_by ORDER BY created_at DESC LIMIT 50');
  res.json({ rows });
});

export default r;
