import { Router } from 'express';
import { query, audit, tx } from '../db.js';
import { requireAuth, HttpError } from '../auth.js';
import { parseQrPayload } from '../lib/qr.js';
import { countryAr } from '../lib/countries.js';

const r = Router();
const anyRole = requireAuth('admin', 'staff', 'scanner');

const publicAttendee = (a) => a && ({
  id: a.id,
  code: a.code,
  full_name: a.full_name,
  full_name_ar: a.full_name_ar,
  country: a.country,
  country_ar: countryAr(a.country),
  organization: a.organization,
  job_title: a.job_title,
  category: a.category,
  checked_in_at: a.checked_in_at,
  last_in_at: a.last_in_at,
  checked_out_at: a.checked_out_at,
});

function clientTime(value) {
  if (!value) return null;
  const t = new Date(value);
  if (Number.isNaN(t.getTime())) return null;
  const now = Date.now();
  // Accept offline scan times from the last 7 days, never in the future.
  if (t.getTime() > now + 60_000 || t.getTime() < now - 7 * 86400_000) return null;
  return t;
}

const insertScan = (client, v) => client.query(
  'INSERT INTO checkins (attendee_id, result, method, user_id, device_id, gate, raw, scanned_at, direction) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
  [v.attendeeId, v.result, v.method, v.user.id, v.deviceId, v.gate, v.raw, v.when, v.direction],
);

const isInside = (a) => Boolean(a.checked_in_at) && (!a.checked_out_at || new Date(a.checked_out_at) < new Date(a.last_in_at || a.checked_in_at));

// Records an arrival (direction 'in') or a departure (direction 'out').
// An attendee who checked out can check in again (re-entry); checked_in_at always keeps the first arrival.
async function scan(client, attendeeId, { user, method, deviceId, gate, raw, at, direction = 'in' }) {
  const when = at || new Date();
  const a = (await client.query('SELECT a.*, u.name AS by_name FROM attendees a LEFT JOIN users u ON u.id = a.checked_in_by WHERE a.id = $1 FOR UPDATE OF a', [attendeeId])).rows[0];
  const base = { attendeeId, method, user, deviceId, gate, raw, when, direction };
  if (direction === 'out') {
    if (!a.checked_in_at) {
      await insertScan(client, { ...base, result: 'not_checked_in' });
      return { status: 'not_checked_in', direction, attendee: publicAttendee(a), message: 'This attendee has not checked in yet' };
    }
    if (!isInside(a)) {
      await insertScan(client, { ...base, result: 'duplicate' });
      return { status: 'duplicate', direction, attendee: publicAttendee(a), previous: { at: a.checked_out_at } };
    }
    const { rows } = await client.query('UPDATE attendees SET checked_out_at = $2, updated_at = now() WHERE id = $1 RETURNING *', [attendeeId, when]);
    await insertScan(client, { ...base, result: 'ok' });
    return { status: 'ok', direction, attendee: publicAttendee(rows[0]) };
  }
  if (!a.checked_in_at || !isInside(a)) {
    const first = !a.checked_in_at;
    const { rows } = await client.query(
      first
        ? 'UPDATE attendees SET checked_in_at = $2, last_in_at = $2, checked_in_by = $3, checkin_gate = $4, updated_at = now() WHERE id = $1 RETURNING *'
        : 'UPDATE attendees SET last_in_at = $2, updated_at = now() WHERE id = $1 RETURNING *',
      first ? [attendeeId, when, user.id, gate || null] : [attendeeId, when],
    );
    await insertScan(client, { ...base, result: 'ok' });
    return { status: 'ok', direction, reentry: !first, attendee: publicAttendee(rows[0]) };
  }
  await insertScan(client, { ...base, result: 'duplicate' });
  return {
    status: 'duplicate',
    direction,
    attendee: publicAttendee(a),
    previous: { at: a.last_in_at || a.checked_in_at, by: a.by_name, gate: a.checkin_gate },
  };
}

const dirOf = (v) => (v === 'out' ? 'out' : 'in');

// Scan a QR code. Always answers 200 with a status so scanners can show a clear result.
r.post('/', anyRole, async (req, res) => {
  const { qr, device_id: deviceId = null, gate = null, scanned_at: scannedAt } = req.body || {};
  const direction = dirOf(req.body?.direction);
  const raw = typeof qr === 'string' ? qr.slice(0, 200) : '';
  const at = clientTime(scannedAt);
  const method = at ? 'offline_sync' : 'scan';
  const code = parseQrPayload(raw);
  if (!code) {
    await query('INSERT INTO checkins (result, method, user_id, device_id, gate, raw, direction) VALUES ($1,$2,$3,$4,$5,$6,$7)', ['invalid', method, req.user.id, deviceId, gate, raw, direction]);
    return res.json({ status: 'invalid', direction, message: 'This QR code is not a valid conference pass' });
  }
  const { rows } = await query('SELECT id FROM attendees WHERE code = $1', [code]);
  if (!rows[0]) {
    await query('INSERT INTO checkins (result, method, user_id, device_id, gate, raw, direction) VALUES ($1,$2,$3,$4,$5,$6,$7)', ['invalid', method, req.user.id, deviceId, gate, raw, direction]);
    return res.json({ status: 'not_found', direction, message: 'This pass is genuine but the attendee was removed from the list' });
  }
  const result = await tx((c) => scan(c, rows[0].id, { user: req.user, method, deviceId, gate, raw, at, direction }));
  res.json(result);
});

// Manual check-in or check-out from a name search (lost phone, no QR).
r.post('/manual', anyRole, async (req, res) => {
  const { attendee_id: id, device_id: deviceId = null, gate = null } = req.body || {};
  const direction = dirOf(req.body?.direction);
  if (!id) throw new HttpError(400, 'attendee_id is required');
  const exists = await query('SELECT id FROM attendees WHERE id = $1', [id]);
  if (!exists.rows[0]) throw new HttpError(404, 'Attendee not found');
  const result = await tx((c) => scan(c, id, { user: req.user, method: 'manual', deviceId, gate, raw: null, direction }));
  if (result.status === 'ok') await audit(req.user.id, direction === 'out' ? 'checkout.manual' : 'checkin.manual', 'attendee', id);
  res.json(result);
});

r.post('/:id/undo', requireAuth('admin', 'staff'), async (req, res) => {
  const { rows } = await query('UPDATE attendees SET checked_in_at = NULL, last_in_at = NULL, checked_out_at = NULL, checked_in_by = NULL, checkin_gate = NULL, updated_at = now() WHERE id = $1 AND checked_in_at IS NOT NULL RETURNING id', [req.params.id]);
  if (!rows[0]) throw new HttpError(400, 'This attendee is not checked in');
  await query('INSERT INTO checkins (attendee_id, result, method, user_id) VALUES ($1, $2, $3, $4)', [req.params.id, 'undone', 'manual', req.user.id]);
  await audit(req.user.id, 'checkin.undo', 'attendee', req.params.id);
  res.json({ ok: true });
});

// Compact attendee list the mobile scanner caches so it can still show names when the venue Wi-Fi drops.
r.get('/roster', anyRole, async (_req, res) => {
  const { rows } = await query('SELECT code, full_name, full_name_ar, country, category, (checked_in_at IS NOT NULL) AS checked_in FROM attendees ORDER BY code');
  res.json({ at: new Date().toISOString(), rows: rows.map((a) => ({ ...a, country_ar: countryAr(a.country) })) });
});

r.get('/recent', anyRole, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 30, 200);
  const mine = req.query.mine === '1';
  const { rows } = await query(
    `SELECT c.id, c.result, c.direction, c.method, c.gate, c.device_id, c.scanned_at, u.name AS user_name,
            a.id AS attendee_id, a.code, a.full_name, a.full_name_ar, a.country, a.category
     FROM checkins c LEFT JOIN attendees a ON a.id = c.attendee_id LEFT JOIN users u ON u.id = c.user_id
     ${mine ? 'WHERE c.user_id = $2' : ''}
     ORDER BY c.scanned_at DESC LIMIT $1`,
    mine ? [limit, req.user.id] : [limit],
  );
  res.json({ rows });
});

export default r;
