import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import QRCode from 'qrcode';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';
import { pool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { createApp } from '../src/app.js';
import { qrPayload } from '../src/lib/qr.js';
import { closeMailer } from '../src/lib/mailer.js';

const app = createApp();
const tokens = {};
const mails = [];
let smtp;

async function login(email, password) {
  const r = await request(app).post('/api/auth/login').send({ email, password });
  expect(r.status).toBe(200);
  return r.body.token;
}
const as = (role) => ({ Authorization: `Bearer ${tokens[role]}` });

beforeAll(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate();
  // First run: the dashboard can create the first admin while no user exists.
  expect((await request(app).get('/api/auth/setup')).body.needsSetup).toBe(true);
  expect((await request(app).post('/api/auth/setup').send({ email: 'first@test.org', password: 'short' })).status).toBe(400);
  const first = await request(app).post('/api/auth/setup').send({ email: 'First@Test.org', name: 'First', password: 'Password123' });
  expect(first.status).toBe(201);
  expect(first.body.user).toMatchObject({ email: 'first@test.org', role: 'admin' });
  for (const role of ['admin', 'staff', 'scanner']) {
    await pool.query('INSERT INTO users (email, name, password_hash, role) VALUES ($1,$2,$3,$4)', [`${role}@test.org`, `${role} user`, await bcrypt.hash('Password123', 4), role]);
    tokens[role] = await login(`${role}@test.org`, 'Password123');
  }
  smtp = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    onData(stream, _session, cb) { simpleParser(stream).then((m) => { mails.push(m); cb(); }).catch(cb); },
  });
  await new Promise((ok) => smtp.listen(2526, '127.0.0.1', ok));
});

afterAll(async () => {
  closeMailer();
  await new Promise((ok) => smtp.close(ok));
  await pool.end();
});

describe('auth', () => {
  it('closes first-run setup once a user exists', async () => {
    expect((await request(app).get('/api/auth/setup')).body.needsSetup).toBe(false);
    expect((await request(app).post('/api/auth/setup').send({ email: 'evil@test.org', password: 'Password123' })).status).toBe(409);
  });
  it('rejects wrong passwords and missing tokens', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: 'admin@test.org', password: 'nope' })).status).toBe(401);
    expect((await request(app).get('/api/attendees')).status).toBe(401);
    expect((await request(app).get('/api/attendees').set({ Authorization: 'Bearer forged' })).status).toBe(401);
  });
  it('limits scanner accounts to check-in', async () => {
    const r = await request(app).post('/api/attendees').set(as('scanner')).send({ full_name: 'X Y', email: 'x@y.org', country: 'Egypt' });
    expect(r.status).toBe(403);
    expect((await request(app).get('/api/users').set(as('staff'))).status).toBe(403);
  });
});

describe('attendees', () => {
  let id;
  it('creates an attendee with normalized fields', async () => {
    const r = await request(app).post('/api/attendees').set(as('staff'))
      .send({ full_name: '  Huda   Saleh ', email: 'HUDA@Example.org', country: 'الإمارات', phone: '٠٠٩٧١ ٥٠ ١٢٣ ٤٥٦٧' });
    expect(r.status).toBe(201);
    expect(r.body.attendee).toMatchObject({ full_name: 'Huda Saleh', email: 'huda@example.org', country: 'United Arab Emirates', phone: '+971501234567', category: 'Delegate' });
    expect(r.body.attendee.code).toMatch(/^FAE-\d+$/);
    id = r.body.attendee.id;
  });
  it('rejects duplicates and invalid data with field errors', async () => {
    const r = await request(app).post('/api/attendees').set(as('staff')).send({ full_name: 'Other', email: 'huda@example.org', country: 'Egypt' });
    expect(r.status).toBe(422);
    expect(r.body.details.errors.email).toMatch(/already/);
    const r2 = await request(app).post('/api/attendees').set(as('staff')).send({ email: 'bad@', country: '' });
    expect(r2.body.details.errors).toMatchObject({ full_name: 'Required', email: 'Invalid email address', country: 'Required' });
  });
  it('updates, searches and filters', async () => {
    const r = await request(app).put(`/api/attendees/${id}`).set(as('staff')).send({ full_name: 'Huda Saleh', full_name_ar: 'هدى صالح', email: 'huda@example.org', country: 'UAE', category: 'Speaker' });
    expect(r.status).toBe(200);
    const s = await request(app).get('/api/attendees?q=هدى').set(as('staff'));
    expect(s.body.total).toBe(1);
    const f = await request(app).get('/api/attendees?country=United Arab Emirates&category=Speaker').set(as('staff'));
    expect(f.body.rows[0].id).toBe(id);
  });
  it('serves QR PNG, badge PDF and Excel export', async () => {
    const qr = await request(app).get(`/api/attendees/${id}/qr.png`).set(as('staff'));
    expect(qr.headers['content-type']).toBe('image/png');
    const pdf = await request(app).post('/api/attendees/badges.pdf').set(as('staff')).send({ ids: [id] }).buffer(true).parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
    const bin = (res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); };
    const page = await request(app).get(`/api/attendees/${id}/qr.pdf`).set(as('staff')).buffer(true).parse(bin);
    expect(page.headers['content-type']).toBe('application/pdf');
    expect(page.body.subarray(0, 4).toString()).toBe('%PDF');
    const pages = await request(app).post('/api/attendees/qr-pages.pdf').set(as('staff')).send({ ids: [id] }).buffer(true).parse(bin);
    expect(pages.body.subarray(0, 4).toString()).toBe('%PDF');
    const x = await request(app).get('/api/attendees/export.xlsx').set(as('staff')).buffer(true).parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body);
    expect(wb.worksheets[0].getRow(2).getCell(2).value).toBe('Huda Saleh');
  });
});

describe('import', () => {
  let parsed;
  it('parses xlsx with Arabic headers and suggests a mapping', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.addRow(['الاسم', 'البريد الإلكتروني', 'الدولة', 'الجهة', 'Extra']);
    ws.addRow(['Ali Hamdan', 'ali@example.org', 'Jordan', 'JEA', '1']);
    ws.addRow(['Sara Nasser', 'sara@example.org', 'KSA', 'SCE', '2']);
    ws.addRow(['Sara Copy', 'SARA@example.org', 'Egypt', '', '3']);
    ws.addRow(['', 'noname@example.org', 'Egypt', '', '4']);
    ws.addRow(['Huda Updated', 'huda@example.org', 'UAE', 'New Org', '5']);
    ws.addRow(['Ali Hamdan', 'ali2@example.org', 'Jordan', '', '6']);
    const buf = await wb.xlsx.writeBuffer();
    const r = await request(app).post('/api/import/parse').set(as('staff')).attach('file', Buffer.from(buf), 'list.xlsx');
    expect(r.status).toBe(200);
    expect(r.body.mapping).toMatchObject({ full_name: 'الاسم', email: 'البريد الإلكتروني', country: 'الدولة', organization: 'الجهة' });
    expect(r.body.rows).toHaveLength(6);
    parsed = r.body;
  });
  it('flags errors, in-file duplicates, existing records and similar names', async () => {
    const records = parsed.rows.map((row) => Object.fromEntries(Object.entries(parsed.mapping).map(([k, h]) => [k, row[h]])));
    const r = await request(app).post('/api/import/validate').set(as('staff')).send({ records });
    const res = r.body.results;
    expect(Object.keys(res[0].errors)).toHaveLength(0);
    expect(res[2].errors.email).toMatch(/Duplicate email in file/);
    expect(res[3].errors.full_name).toBe('Required');
    expect(res[4].duplicate.type).toBe('existing_email');
    expect(res[5].warnings.full_name).toMatch(/Same name and country/);
    expect(r.body.summary).toMatchObject({ total: 6, withErrors: 2, existing: 1 });
  });
  it('refuses to import rows that still have errors', async () => {
    const records = parsed.rows.map((row) => Object.fromEntries(Object.entries(parsed.mapping).map(([k, h]) => [k, row[h]])));
    const r = await request(app).post('/api/import/commit').set(as('staff')).send({ items: records.map((record) => ({ record, action: 'insert' })) });
    expect(r.status).toBe(422);
  });
  it('imports corrected rows, updates existing and skips the rest', async () => {
    const records = parsed.rows.map((row) => Object.fromEntries(Object.entries(parsed.mapping).map(([k, h]) => [k, row[h]])));
    records[3].full_name = 'Fixed Name';
    const actions = ['insert', 'insert', 'skip', 'insert', 'update', 'skip'];
    const r = await request(app).post('/api/import/commit').set(as('staff')).send({ filename: 'list.xlsx', items: records.map((record, i) => ({ record, action: actions[i] })) });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ inserted: 3, updated: 1, skipped: 2 });
    const h = await request(app).get('/api/attendees?q=huda').set(as('staff'));
    expect(h.body.rows[0]).toMatchObject({ full_name: 'Huda Updated', organization: 'New Org' });
  });
});

describe('check-in', () => {
  let ali;
  beforeAll(async () => {
    ali = (await request(app).get('/api/attendees?q=ali@example.org').set(as('staff'))).body.rows[0];
  });
  it('checks in a valid QR once and flags the second scan as duplicate', async () => {
    const qr = qrPayload(ali.code);
    const r1 = await request(app).post('/api/checkin').set(as('scanner')).send({ qr, gate: 'Gate A', device_id: 't1' });
    expect(r1.body.status).toBe('ok');
    expect(r1.body.attendee.full_name).toBe('Ali Hamdan');
    expect(r1.body.attendee.email).toBeUndefined();
    const r2 = await request(app).post('/api/checkin').set(as('scanner')).send({ qr, gate: 'Gate B' });
    expect(r2.body.status).toBe('duplicate');
    expect(r2.body.previous.gate).toBe('Gate A');
  });
  it('rejects forged and malformed codes', async () => {
    const forged = `FAE1.${ali.code}.AAAAAAAAAAAAAAAAAAAAAA`;
    expect((await request(app).post('/api/checkin').set(as('scanner')).send({ qr: forged })).body.status).toBe('invalid');
    expect((await request(app).post('/api/checkin').set(as('scanner')).send({ qr: 'https://example.org' })).body.status).toBe('invalid');
    expect((await request(app).post('/api/checkin').set(as('scanner')).send({ qr: qrPayload('FAE-999999') })).body.status).toBe('not_found');
  });
  it('handles parallel scans of the same code from two devices', async () => {
    const sara = (await request(app).get('/api/attendees?q=sara@example.org').set(as('staff'))).body.rows[0];
    const qr = qrPayload(sara.code);
    const results = await Promise.all([1, 2, 3, 4].map((d) => request(app).post('/api/checkin').set(as('scanner')).send({ qr, device_id: `d${d}` })));
    expect(results.map((r) => r.body.status).filter((s) => s === 'ok')).toHaveLength(1);
  });
  it('accepts offline scans with their original time', async () => {
    const huda = (await request(app).get('/api/attendees?q=huda').set(as('staff'))).body.rows[0];
    const at = new Date(Date.now() - 3600_000).toISOString();
    const r = await request(app).post('/api/checkin').set(as('scanner')).send({ qr: qrPayload(huda.code), scanned_at: at });
    expect(r.body.status).toBe('ok');
    expect(new Date(r.body.attendee.checked_in_at).toISOString()).toBe(at);
  });
  it('supports manual check-in and undo', async () => {
    const f = (await request(app).get('/api/attendees?q=Fixed').set(as('staff'))).body.rows[0];
    expect((await request(app).post('/api/checkin/manual').set(as('scanner')).send({ attendee_id: f.id })).body.status).toBe('ok');
    expect((await request(app).post(`/api/checkin/${f.id}/undo`).set(as('scanner'))).status).toBe(403);
    expect((await request(app).post(`/api/checkin/${f.id}/undo`).set(as('staff'))).status).toBe(200);
  });
  it('reports stats and serves the offline roster', async () => {
    const s = await request(app).get('/api/stats').set(as('scanner'));
    expect(s.body).toMatchObject({ total: 4, checked_in: 3 });
    expect(s.body.duplicates).toBeGreaterThanOrEqual(4);
    const roster = await request(app).get('/api/checkin/roster').set(as('scanner'));
    expect(roster.body.rows).toHaveLength(4);
    expect(roster.body.rows[0].email).toBeUndefined();
  });
});

describe('invitations', () => {
  it('sends bilingual emails with an embedded QR code', async () => {
    const r = await request(app).post('/api/invitations/send').set(as('staff')).send({ onlyUnsent: true });
    expect(r.status).toBe(202);
    for (let i = 0; i < 50; i++) {
      const st = await request(app).get('/api/invitations/status').set(as('staff'));
      if (st.body.job.done) break;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    expect(mails).toHaveLength(4);
    const m = mails.find((x) => x.to.text === 'ali@example.org');
    expect(m.subject).toMatch(/invitation/i);
    expect(m.html).toContain('data:image/png;base64'); // mailparser inlines the cid: image
    expect(m.html).toContain('يسعدنا');
    expect(m.attachments[0].contentType).toBe('image/png');
    expect(m.attachments.some((a) => a.contentType === 'application/pdf' && a.filename.endsWith('.pdf'))).toBe(true);
    const stats = (await request(app).get('/api/stats').set(as('staff'))).body;
    expect(stats.invited).toBe(4);
    // Sending again to "not yet invited" finds nobody.
    expect((await request(app).post('/api/invitations/send').set(as('staff')).send({ onlyUnsent: true })).status).toBe(400);
  });
});

describe('logo', () => {
  it('lets admins upload a PNG and exposes it publicly', async () => {
    const png = await QRCode.toDataURL('logo');
    const corrupt = `data:image/png;base64,${Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('garbage')]).toString('base64')}`;
    expect((await request(app).put('/api/settings/logo').set(as('admin')).send({ logo: corrupt })).status).toBe(400);
    expect((await request(app).put('/api/settings/logo').set(as('staff')).send({ logo: png })).status).toBe(403);
    expect((await request(app).put('/api/settings/logo').set(as('admin')).send({ logo: 'data:image/png;base64,AAAA' })).status).toBe(400);
    expect((await request(app).put('/api/settings/logo').set(as('admin')).send({ logo: png })).status).toBe(200);
    const b = await request(app).get('/api/branding');
    expect(b.body.logo).toBe(png);
    const a = (await request(app).get('/api/attendees?limit=1').set(as('staff'))).body.rows[0];
    const pdf = await request(app).post('/api/attendees/badges.pdf').set(as('staff')).send({ ids: [a.id] });
    expect(pdf.status).toBe(200);
  });
});

describe('check-out and attendance report', () => {
  let ali;
  beforeAll(async () => {
    ali = (await request(app).get('/api/attendees?q=ali@example.org').set(as('staff'))).body.rows[0];
  });
  it('checks out, refuses a second check-out and allows re-entry', async () => {
    const qr = qrPayload(ali.code);
    const out1 = await request(app).post('/api/checkin').set(as('scanner')).send({ qr, direction: 'out', gate: 'Exit 1' });
    expect(out1.body).toMatchObject({ status: 'ok', direction: 'out' });
    expect(out1.body.attendee.checked_out_at).toBeTruthy();
    expect((await request(app).post('/api/checkin').set(as('scanner')).send({ qr, direction: 'out' })).body.status).toBe('duplicate');
    const back = await request(app).post('/api/checkin').set(as('scanner')).send({ qr, gate: 'Gate A' });
    expect(back.body).toMatchObject({ status: 'ok', reentry: true });
    expect((await request(app).post('/api/checkin').set(as('scanner')).send({ qr })).body.status).toBe('duplicate');
  });
  it('will not check out someone who never checked in', async () => {
    const f = (await request(app).get('/api/attendees?q=Fixed').set(as('staff'))).body.rows[0];
    const r = await request(app).post('/api/checkin/manual').set(as('scanner')).send({ attendee_id: f.id, direction: 'out' });
    expect(r.body.status).toBe('not_checked_in');
  });
  it('builds the per-attendee report and Excel file', async () => {
    const r = await request(app).get('/api/reports/attendance').set(as('staff'));
    expect(r.status).toBe(200);
    const a = r.body.rows.find((x) => x.code === ali.code);
    expect(a.visits).toHaveLength(2);
    expect(a.visits[0].out_at).toBeTruthy();
    expect(a.visits[0].out_gate).toBe('Exit 1');
    expect(a.visits[1].out_at).toBeNull();
    expect(a.status).toBe('present');
    expect(r.body.rows.find((x) => x.full_name.startsWith('Fixed')).status).toBe('absent');
    expect(r.body.summary.total).toBe(r.body.rows.length);
    expect((await request(app).get('/api/reports/attendance').set(as('scanner'))).status).toBe(403);
    const onlyAbsent = await request(app).get('/api/reports/attendance?status=absent').set(as('staff'));
    expect(onlyAbsent.body.rows.every((x) => x.status === 'absent')).toBe(true);

    const x = await request(app).get('/api/reports/attendance.xlsx?tz=Africa/Cairo').set(as('staff')).buffer(true).parse((res, cb) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(x.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body);
    expect(wb.worksheets).toHaveLength(1);
    expect(wb.worksheets[0].rowCount).toBe(r.body.rows.length + 1);
  });
});

describe('countries', () => {
  it('lets staff add a new country and use it for attendees', async () => {
    const list = await request(app).get('/api/countries').set(as('scanner'));
    expect(list.body.countries.find((c) => c.en === 'Egypt').ar).toBe('مصر');
    expect((await request(app).post('/api/countries').set(as('scanner')).send({ name_en: 'Turkey' })).status).toBe(403);
    const add = await request(app).post('/api/countries').set(as('staff')).send({ name_en: 'Turkey', name_ar: 'تركيا' });
    expect(add.status).toBe(201);
    expect(add.body.country).toMatchObject({ en: 'Turkey', ar: 'تركيا', custom: true });
    const again = await request(app).post('/api/countries').set(as('staff')).send({ name_ar: 'تركيا' });
    expect(again.body).toMatchObject({ existed: true, country: { en: 'Turkey' } });
    expect((await request(app).post('/api/countries').set(as('staff')).send({ name_en: 'egypt' })).body.existed).toBe(true);

    const r = await request(app).post('/api/attendees').set(as('staff')).send({ full_name: 'Mehmet Kaya', email: 'mehmet@example.org', country: 'تركيا' });
    expect(r.status).toBe(201);
    expect(r.body.attendee.country).toBe('Turkey');
    expect(r.body.warnings.country).toBeUndefined();
    const one = await request(app).get(`/api/attendees/${r.body.attendee.id}`).set(as('staff'));
    expect(one.body.attendee.country_ar).toBe('تركيا');

    expect((await request(app).delete('/api/countries/Egypt').set(as('admin'))).status).toBe(404);
    expect((await request(app).delete('/api/countries/Turkey').set(as('admin'))).status).toBe(200);
  });
});

describe('email settings', () => {
  it('lets admins save SMTP settings without ever returning the password, and send a test', async () => {
    expect((await request(app).get('/api/settings/email').set(as('staff'))).status).toBe(403);
    const before = await request(app).get('/api/settings/email').set(as('admin'));
    expect(before.body.source).toBe('server');
    const put = await request(app).put('/api/settings/email').set(as('admin'))
      .send({ host: '127.0.0.1', port: 2526, secure: false, user: '', pass: 'abcd efgh ijkl mnop', from: 'FAE <fae@test.org>' });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ source: 'dashboard', host: '127.0.0.1', port: 2526, has_password: true });
    expect(JSON.stringify(put.body)).not.toContain('abcd');
    const all = await request(app).get('/api/settings').set(as('scanner'));
    expect(JSON.stringify(all.body)).not.toContain('abcd');
    // A blank password keeps the saved one.
    const again = await request(app).put('/api/settings/email').set(as('admin')).send({ host: '127.0.0.1', port: 2526, secure: false, from: 'FAE <fae@test.org>' });
    expect(again.body.has_password).toBe(true);
    const n = mails.length;
    const test = await request(app).post('/api/settings/email/test').set(as('admin')).send({ to: 'me@test.org' });
    expect(test.status).toBe(200);
    expect(mails.length).toBe(n + 1);
    expect(mails[n].from.text).toContain('fae@test.org');
    const bad = await request(app).put('/api/settings/email').set(as('admin')).send({ host: '127.0.0.1', port: 1, secure: false });
    expect(bad.status).toBe(200);
    const fail = await request(app).post('/api/settings/email/test').set(as('admin')).send({ to: 'me@test.org' });
    expect(fail.status).toBe(400);
    expect(fail.body.error).toMatch(/Sending failed/);
  });
});

describe('membership number and division', () => {
  it('saves, searches, filters and exports the division', async () => {
    const r = await request(app).post('/api/attendees').set(as('staff')).send({ full_name: 'Nour Adel', email: 'nour@example.org', country: 'Egypt', membership_no: 'M-7781', division: 'Civil' });
    expect(r.status).toBe(201);
    expect(r.body.attendee).toMatchObject({ membership_no: 'M-7781', division: 'Civil' });
    expect((await request(app).get('/api/attendees?q=m-7781').set(as('staff'))).body.total).toBe(1);
    expect((await request(app).get('/api/attendees?division=Civil').set(as('staff'))).body.rows[0].email).toBe('nour@example.org');
    const f = await request(app).get('/api/attendees/facets').set(as('staff'));
    expect(f.body.divisions).toEqual([{ value: 'Civil', n: 1 }]);
    const rep = await request(app).get('/api/reports/attendance?division=Civil').set(as('staff'));
    expect(rep.body.rows).toHaveLength(1);
    expect(rep.body.rows[0]).toMatchObject({ membership_no: 'M-7781', division: 'Civil' });
  });
  it('maps an Arabic "الشعبة" column on import', async () => {
    const { suggestMapping } = await import('../src/lib/fields.js');
    expect(suggestMapping(['الاسم', 'رقم العضوية', 'الشعبة'])).toMatchObject({ membership_no: 'رقم العضوية', division: 'الشعبة' });
  });
});

describe('bulk update', () => {
  it('changes the category of selected or filtered attendees', async () => {
    const civil = (await request(app).get('/api/attendees?division=Civil').set(as('staff'))).body.rows;
    const r = await request(app).post('/api/attendees/bulk-update').set(as('staff')).send({ ids: civil.map((a) => a.id), field: 'category', value: 'Guest' });
    expect(r.body.updated).toBe(1);
    const f = await request(app).post('/api/attendees/bulk-update').set(as('staff')).send({ filter: { country: 'Egypt' }, field: 'category', value: 'Guest' });
    expect(f.body.updated).toBeGreaterThan(1);
    const eg = (await request(app).get('/api/attendees?country=Egypt&limit=500').set(as('staff'))).body.rows;
    expect(eg.every((a) => a.category === 'Guest')).toBe(true);
    expect((await request(app).post('/api/attendees/bulk-update').set(as('staff')).send({ ids: [civil[0].id], field: 'email', value: 'x' })).status).toBe(400);
    expect((await request(app).post('/api/attendees/bulk-update').set(as('scanner')).send({ ids: [civil[0].id], field: 'category', value: 'VIP' })).status).toBe(403);
  });
});

describe('bulk delete', () => {
  it('needs admin and the exact count to delete everyone', async () => {
    const total = (await request(app).get('/api/attendees').set(as('staff'))).body.total;
    expect((await request(app).post('/api/attendees/bulk-delete').set(as('staff')).send({ filter: {}, confirm: total })).status).toBe(403);
    expect((await request(app).post('/api/attendees/bulk-delete').set(as('admin')).send({ filter: {}, confirm: total - 1 })).status).toBe(400);
    const one = (await request(app).get('/api/attendees?q=nour').set(as('staff'))).body.rows[0];
    expect((await request(app).post('/api/attendees/bulk-delete').set(as('admin')).send({ ids: [one.id] })).body.deleted).toBe(1);
    const r = await request(app).post('/api/attendees/bulk-delete').set(as('admin')).send({ filter: {}, confirm: total - 1 });
    expect(r.body.deleted).toBe(total - 1);
    expect((await request(app).get('/api/attendees').set(as('staff'))).body.total).toBe(0);
  });
});

describe('academic title', () => {
  it('saves the academic title and maps "الدرجة العلمية" on import', async () => {
    const r = await request(app).post('/api/attendees').set(as('staff')).send({ full_name: 'Samir Fawzy', email: 'samir@example.org', country: 'Egypt', academic_title: 'دكتور مهندس' });
    expect(r.status).toBe(201);
    expect(r.body.attendee.academic_title).toBe('دكتور مهندس');
    const pdf = await request(app).get(`/api/attendees/${r.body.attendee.id}/qr.pdf`).set(as('staff'));
    expect(pdf.status).toBe(200);
    const { suggestMapping } = await import('../src/lib/fields.js');
    expect(suggestMapping(['الاسم', 'الدرجة العلمية'])).toMatchObject({ academic_title: 'الدرجة العلمية' });
  });
});

describe('dinner tables', () => {
  it('creates tables, seats people up to the seat count, moves and unseats them', async () => {
    const mk = async (n) => (await request(app).post('/api/attendees').set(as('staff')).send({ full_name: `Diner ${n}`, email: `diner${n}@example.org`, country: 'Egypt' })).body.attendee.id;
    const ids = [await mk(1), await mk(2), await mk(3)];
    const t1 = await request(app).post('/api/tables').set(as('staff')).send({ number: 1, capacity: 2 });
    expect(t1.status).toBe(201);
    const t2 = (await request(app).post('/api/tables').set(as('staff')).send({ number: 2, capacity: 10, name: 'VIP' })).body.table;
    expect((await request(app).post('/api/tables').set(as('staff')).send({ number: 1, capacity: 5 })).status).toBe(409);
    expect((await request(app).post('/api/tables').set(as('scanner')).send({ number: 3, capacity: 5 })).status).toBe(403);

    // Only 2 seats at table 1.
    expect((await request(app).post(`/api/tables/${t1.body.table.id}/seat`).set(as('staff')).send({ ids })).status).toBe(400);
    expect((await request(app).post(`/api/tables/${t1.body.table.id}/seat`).set(as('staff')).send({ ids: ids.slice(0, 2) })).body.seated).toBe(2);
    let un = (await request(app).get('/api/tables/unseated?q=diner').set(as('staff'))).body.attendees;
    expect(un.map((a) => a.id)).toEqual([ids[2]]);
    // Capacity can't go below the people already seated.
    expect((await request(app).put(`/api/tables/${t1.body.table.id}`).set(as('staff')).send({ number: 1, capacity: 1 })).status).toBe(400);

    // Move one person to table 2.
    expect((await request(app).post(`/api/tables/${t2.id}/seat`).set(as('staff')).send({ ids: [ids[0]] })).body.seated).toBe(1);
    const list = (await request(app).get('/api/tables').set(as('staff'))).body;
    expect(list.tables.map((t) => [t.number, t.seated])).toEqual([[1, 1], [2, 1]]);
    expect(list.summary).toMatchObject({ tables: 2, seats: 12, seated: 2 });

    expect((await request(app).post('/api/tables/unseat').set(as('staff')).send({ ids: [ids[1]] })).body.unseated).toBe(1);
    // Deleting a table frees the people at it.
    expect((await request(app).delete(`/api/tables/${t2.id}`).set(as('staff'))).status).toBe(200);
    un = (await request(app).get('/api/tables/unseated?q=diner').set(as('staff'))).body.attendees;
    expect(un).toHaveLength(3);
  });
});
