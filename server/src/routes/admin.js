import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { ZipArchive } from 'archiver';
import PDFDocument from 'pdfkit';
import { query, audit, tx } from '../db.js';
import { requireAuth, signToken, HttpError } from '../auth.js';
import { getSettings, saveSettings } from '../lib/settings.js';
import { sendInvitation, buildInvitation, mailConfigured, loadMailSettings, saveMailSettings, sendTestEmail } from '../lib/mailer.js';
import { qrPng } from '../lib/qr.js';
import { qrPageBuffer } from '../lib/badge.js';
import { config } from '../config.js';
import { buildFilter } from './attendees.js';

const r = Router();
const admin = requireAuth('admin');
const staff = requireAuth('admin', 'staff');

// ---------- Auth ----------
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many sign-in attempts. Try again in a few minutes.' } });

r.post('/auth/login', loginLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw new HttpError(400, 'Email and password are required');
  const { rows } = await query('SELECT * FROM users WHERE lower(email) = lower($1)', [String(email).trim()]);
  const user = rows[0];
  const ok = user && user.active && (await bcrypt.compare(String(password), user.password_hash));
  if (!ok) throw new HttpError(401, 'Incorrect email or password');
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  await audit(user.id, 'auth.login', 'user', user.id, { ip: req.ip });
  res.json({ token: signToken(user), user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

// First run: when no user exists yet, the dashboard offers a form to create the first admin.
// Once any user exists this is closed for good.
r.get('/auth/setup', async (_req, res) => {
  const { rows } = await query('SELECT count(*)::int AS n FROM users');
  res.json({ needsSetup: rows[0].n === 0 });
});

r.post('/auth/setup', loginLimiter, async (req, res) => {
  const { email, name, password } = req.body || {};
  if (!email || !/^\S+@\S+\.\S+$/.test(String(email))) throw new HttpError(400, 'A valid email is required');
  if (!password || String(password).length < 10) throw new HttpError(400, 'Password must be at least 10 characters');
  const user = await tx(async (c) => {
    await c.query('LOCK TABLE users IN EXCLUSIVE MODE');
    const { rows } = await c.query('SELECT count(*)::int AS n FROM users');
    if (rows[0].n > 0) throw new HttpError(409, 'The first admin already exists. Sign in instead.');
    const ins = await c.query(
      'INSERT INTO users (email, name, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id, email, name, role',
      [String(email).trim().toLowerCase(), String(name || 'Administrator').trim() || 'Administrator', await bcrypt.hash(String(password), 12), 'admin'],
    );
    return ins.rows[0];
  });
  await audit(user.id, 'auth.setup', 'user', user.id, { ip: req.ip });
  res.status(201).json({ token: signToken(user), user });
});

r.get('/auth/me', requireAuth(), (req, res) => res.json({ user: req.user }));

r.post('/auth/password', requireAuth(), async (req, res) => {
  const { current, next } = req.body || {};
  if (!next || String(next).length < 10) throw new HttpError(400, 'New password must be at least 10 characters');
  const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(String(current || ''), rows[0].password_hash))) throw new HttpError(400, 'Current password is incorrect');
  await query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, await bcrypt.hash(String(next), 12)]);
  await audit(req.user.id, 'auth.password_change', 'user', req.user.id);
  res.json({ ok: true });
});

// ---------- Users ----------
r.get('/users', admin, async (_req, res) => {
  const { rows } = await query('SELECT id, email, name, role, active, created_at, last_login_at FROM users ORDER BY role, name');
  res.json({ rows });
});

r.post('/users', admin, async (req, res) => {
  const { email, name, password, role } = req.body || {};
  if (!email || !name || !password) throw new HttpError(400, 'Name, email and password are required');
  if (!['admin', 'staff', 'scanner'].includes(role)) throw new HttpError(400, 'Invalid role');
  if (String(password).length < 10) throw new HttpError(400, 'Password must be at least 10 characters');
  try {
    const { rows } = await query('INSERT INTO users (email, name, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id, email, name, role, active',
      [String(email).trim().toLowerCase(), name, await bcrypt.hash(String(password), 12), role]);
    await audit(req.user.id, 'user.create', 'user', rows[0].id, { email, role });
    res.status(201).json({ user: rows[0] });
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'A user with this email already exists');
    throw e;
  }
});

r.put('/users/:id', admin, async (req, res) => {
  const { name, role, active, password } = req.body || {};
  if (req.params.id === req.user.id && (active === false || (role && role !== 'admin'))) throw new HttpError(400, 'You cannot disable or demote your own account');
  if (role && !['admin', 'staff', 'scanner'].includes(role)) throw new HttpError(400, 'Invalid role');
  if (password && String(password).length < 10) throw new HttpError(400, 'Password must be at least 10 characters');
  const { rows } = await query(
    `UPDATE users SET name = coalesce($2, name), role = coalesce($3, role), active = coalesce($4, active),
       password_hash = coalesce($5, password_hash) WHERE id = $1 RETURNING id, email, name, role, active`,
    [req.params.id, name ?? null, role ?? null, typeof active === 'boolean' ? active : null, password ? await bcrypt.hash(String(password), 12) : null],
  );
  if (!rows[0]) throw new HttpError(404, 'User not found');
  await audit(req.user.id, 'user.update', 'user', req.params.id, { name, role, active, password_changed: Boolean(password) });
  res.json({ user: rows[0] });
});

// ---------- Settings ----------
r.get('/settings', requireAuth(), async (_req, res) => { await loadMailSettings(); res.json({ settings: await getSettings(), mailConfigured: mailConfigured() }); });

// Email (SMTP) settings. The password is never sent back to the browser.
const publicMail = (m) => ({ source: m.source, host: m.host || '', port: m.port || 465, secure: Boolean(m.secure), user: m.user || '', from: m.from || '', has_password: Boolean(m.pass) });
r.get('/settings/email', admin, async (_req, res) => res.json(publicMail(await loadMailSettings())));
r.put('/settings/email', admin, async (req, res) => {
  const b = req.body || {};
  if (!String(b.host || '').trim()) throw new HttpError(400, 'SMTP server is required');
  if (b.from && !/@/.test(String(b.from))) throw new HttpError(400, 'Sender must contain an email address');
  const m = await saveMailSettings(b);
  await audit(req.user.id, 'settings.email', 'settings', null, { host: m.host, user: m.user });
  res.json(publicMail(m));
});
r.post('/settings/email/test', admin, async (req, res) => {
  const to = String(req.body?.to || req.user.email || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(to)) throw new HttpError(400, 'Enter the email address to send the test to');
  await loadMailSettings();
  if (!mailConfigured()) throw new HttpError(400, 'Email is not configured yet');
  try {
    await sendTestEmail(to, await getSettings());
  } catch (e) {
    throw new HttpError(400, `Sending failed: ${e.message}`);
  }
  res.json({ ok: true, to });
});
r.put('/settings', admin, async (req, res) => {
  const { logo: _ignored, logo2: _ignored2, signature: _ignored3, ...patch } = req.body || {};
  const settings = await saveSettings(patch);
  await audit(req.user.id, 'settings.update', 'settings', null, Object.keys(req.body || {}));
  res.json({ settings });
});

// Logo upload: PNG or JPEG up to 1 MB, sent as a data URL. An empty value removes it.
r.put('/settings/logo', admin, async (req, res) => {
  const key = ['logo2', 'signature'].includes(req.body?.which) ? req.body.which : 'logo';
  const logo = String(req.body?.logo || '');
  if (logo) {
    const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(logo);
    if (!m) throw new HttpError(400, 'The logo must be a PNG or JPG image');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 1024 * 1024) throw new HttpError(400, 'The logo must be smaller than 1 MB');
    const png = m[1] === 'png' && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const jpg = m[1] === 'jpeg' && buf[0] === 0xff && buf[1] === 0xd8;
    if (!png && !jpg) throw new HttpError(400, 'The file is not a valid PNG or JPG image');
    // Make sure the PDF badge generator can actually read it.
    try { new PDFDocument({ autoFirstPage: false }).openImage(buf); } catch { throw new HttpError(400, 'The image file is damaged or uses an unsupported format. Save it again as PNG or JPG.'); }
  }
  await saveSettings({ [key]: logo });
  await audit(req.user.id, logo ? 'settings.logo_upload' : 'settings.logo_remove', 'settings', key);
  res.json({ ok: true });
});

// Public branding for the sign-in page and the mobile app (no personal data).
r.get('/branding', async (_req, res) => {
  const s = await getSettings();
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ event_name_en: s.event_name_en, event_name_ar: s.event_name_ar, logo: s.logo || null });
});

// ---------- Stats ----------
r.get('/stats', requireAuth(), async (_req, res) => {
  const [totals, byCountry, byCategory, timeline, scans] = await Promise.all([
    query(`SELECT count(*)::int AS total,
             count(checked_in_at)::int AS checked_in,
             count(*) FILTER (WHERE invitation_status = 'sent')::int AS invited,
             count(*) FILTER (WHERE invitation_status = 'failed')::int AS invite_failed,
             count(*) FILTER (WHERE email IS NULL)::int AS no_email
           FROM attendees`),
    query('SELECT coalesce(country, \'Unknown\') AS country, count(*)::int AS total, count(checked_in_at)::int AS checked_in FROM attendees GROUP BY 1 ORDER BY total DESC'),
    query('SELECT category, count(*)::int AS total, count(checked_in_at)::int AS checked_in FROM attendees GROUP BY 1 ORDER BY total DESC'),
    query(`SELECT date_trunc('hour', checked_in_at) AS hour, count(*)::int AS n FROM attendees WHERE checked_in_at IS NOT NULL GROUP BY 1 ORDER BY 1`),
    query(`SELECT count(*) FILTER (WHERE result = 'duplicate')::int AS duplicates, count(*) FILTER (WHERE result = 'invalid')::int AS invalid,
             count(*) FILTER (WHERE scanned_at > now() - interval '15 minutes' AND result = 'ok')::int AS last_15m FROM checkins`),
  ]);
  res.json({ ...totals.rows[0], ...scans.rows[0], byCountry: byCountry.rows, byCategory: byCategory.rows, timeline: timeline.rows });
});

// ---------- Invitations ----------
let sending = null; // one bulk job at a time: { total, sent, failed, startedAt, done }

r.get('/invitations/status', staff, async (_req, res) => { await loadMailSettings(); res.json({ job: sending, mailConfigured: mailConfigured() }); });

r.get('/invitations/preview/:id', staff, async (req, res) => {
  const { rows } = await query('SELECT * FROM attendees WHERE id = $1', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Attendee not found');
  const { subject, html } = buildInvitation(rows[0], await getSettings());
  const dataUrl = `data:image/png;base64,${(await qrPng(rows[0].code, 480)).toString('base64')}`;
  const settings = await getSettings();
  res.json({ to: rows[0].email, subject, html: html.replace('cid:qrcode', dataUrl).replace('cid:logo2', settings.logo2 || '').replace('cid:signature', settings.signature || '').replace('cid:logo', settings.logo || '') });
});

// Body: { ids: [...] } or { filter: {...}, onlyUnsent: true }
r.post('/invitations/send', staff, async (req, res) => {
  await loadMailSettings();
  if (!mailConfigured()) throw new HttpError(400, 'Email is not configured. Set the SMTP settings on the server first.');
  if (sending && !sending.done) throw new HttpError(409, 'Invitations are already being sent. Wait for the current batch to finish.');
  const { ids, filter = {}, onlyUnsent = true } = req.body || {};
  let rows;
  if (Array.isArray(ids) && ids.length) {
    rows = (await query('SELECT * FROM attendees WHERE id = ANY($1::uuid[]) AND email IS NOT NULL', [ids])).rows;
  } else {
    const f = buildFilter(filter);
    const extra = ['a.email IS NOT NULL', ...(onlyUnsent ? ["a.invitation_status <> 'sent'"] : [])].join(' AND ');
    const where = f.where ? `${f.where} AND ${extra}` : `WHERE ${extra}`;
    rows = (await query(`SELECT a.* FROM attendees a ${where} ORDER BY a.full_name`, f.params)).rows;
  }
  if (!rows.length) throw new HttpError(400, 'No attendees with an email address match this selection');
  const settings = await getSettings();
  sending = { total: rows.length, sent: 0, failed: 0, startedAt: new Date(), done: false };
  await audit(req.user.id, 'invitations.send', 'attendee', null, { count: rows.length });
  res.status(202).json({ job: sending });

  const delay = Math.max(0, Math.floor(60_000 / config.mailRatePerMinute));
  (async () => {
    for (const a of rows) {
      try {
        await sendInvitation(a, settings);
        await query("UPDATE attendees SET invitation_status = 'sent', invitation_sent_at = now(), invitation_error = NULL WHERE id = $1", [a.id]);
        sending.sent++;
      } catch (e) {
        await query("UPDATE attendees SET invitation_status = 'failed', invitation_error = $2 WHERE id = $1", [a.id, String(e.message).slice(0, 500)]);
        sending.failed++;
      }
      if (delay) await new Promise((ok) => setTimeout(ok, delay));
    }
    sending.done = true;
    sending.finishedAt = new Date();
  })().catch((e) => { console.error('Invitation job crashed', e); if (sending) sending.done = true; });
});

// Mark attendees as invited when invitations were delivered outside the system (e.g. WhatsApp).
r.post('/invitations/mark-sent', staff, async (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || !ids.length) throw new HttpError(400, 'ids are required');
  const { rowCount } = await query("UPDATE attendees SET invitation_status = 'sent', invitation_sent_at = now(), invitation_error = NULL WHERE id = ANY($1::uuid[])", [ids]);
  await audit(req.user.id, 'invitations.mark_sent', 'attendee', null, { count: rowCount });
  res.json({ updated: rowCount });
});

// ZIP with one QR page (PDF: logo, name, country, QR) per attendee, named by code and name.
r.post('/qr-codes.zip', staff, async (req, res) => {
  const f = buildFilter(req.body?.filter || {});
  const { rows } = await query(`SELECT a.* FROM attendees a ${f.where} ORDER BY a.code`, f.params);
  const settings = await getSettings();
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="qr-codes.zip"');
  const zip = new ZipArchive({ zlib: { level: 6 } });
  zip.pipe(res);
  for (const a of rows) {
    const safe = a.full_name.replace(/[\\/:*?"<>|]+/g, '').slice(0, 60);
    zip.append(await qrPageBuffer(a, settings), { name: `${a.code} - ${safe}.pdf` });
  }
  await zip.finalize();
  await audit(req.user.id, 'qr.export', 'attendee', null, { count: rows.length });
});

// ---------- Audit ----------
r.get('/audit', admin, async (req, res) => {
  const { rows } = await query('SELECT l.*, u.name AS user_name FROM audit_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY at DESC LIMIT $1', [Math.min(Number(req.query.limit) || 200, 1000)]);
  res.json({ rows });
});

export default r;
