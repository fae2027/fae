import { Router } from 'express';
import ExcelJS from 'exceljs';
import { query, audit } from '../db.js';
import { requireAuth } from '../auth.js';
import { buildFilter } from './attendees.js';
import { countryAr, refreshCustomCountries } from '../lib/countries.js';

const r = Router();
const staff = requireAuth('admin', 'staff');

/**
 * Turns an attendee's successful scans into visits: each check-in opens a visit and the next check-out closes it.
 * Scans before an "undo check-in" are dropped, as the undo wiped the attendee's attendance.
 */
export function visitsFrom(events) {
  let visits = [];
  let open = null;
  for (const e of events) {
    if (e.result === 'undone') { visits = []; open = null; continue; }
    if (e.result !== 'ok') continue;
    if (e.direction === 'out') {
      if (open) { open.out = e; visits.push(open); open = null; }
    } else if (!open) open = { in: e, out: null };
  }
  if (open) visits.push(open);
  return visits;
}

const minutes = (v) => (v.out ? Math.max(0, Math.round((new Date(v.out.scanned_at) - new Date(v.in.scanned_at)) / 60000)) : 0);

async function attendance(q) {
  const { where, params } = buildFilter(q);
  const [people, events] = await Promise.all([
    query(`SELECT a.id, a.code, a.full_name, a.full_name_ar, a.country, a.organization, a.category, a.membership_no, a.division FROM attendees a ${where} ORDER BY a.full_name`, params),
    query(`SELECT c.attendee_id, c.result, c.direction, c.method, c.gate, c.scanned_at, u.name AS user_name
           FROM checkins c JOIN attendees a ON a.id = c.attendee_id LEFT JOIN users u ON u.id = c.user_id
           ${where} ${where ? 'AND' : 'WHERE'} c.result IN ('ok', 'undone') ORDER BY c.scanned_at, c.id`, params),
  ]);
  const byAttendee = new Map();
  for (const e of events.rows) {
    if (!byAttendee.has(e.attendee_id)) byAttendee.set(e.attendee_id, []);
    byAttendee.get(e.attendee_id).push(e);
  }
  await refreshCustomCountries(query);
  return people.rows.map((a) => {
    const visits = visitsFrom(byAttendee.get(a.id) || []);
    const last = visits[visits.length - 1];
    return {
      ...a,
      country_ar: countryAr(a.country),
      visits: visits.map((v) => ({
        in_at: v.in.scanned_at, in_gate: v.in.gate, in_by: v.in.user_name,
        out_at: v.out?.scanned_at || null, out_gate: v.out?.gate || null, out_by: v.out?.user_name || null,
        minutes: minutes(v),
      })),
      first_in: visits[0]?.in.scanned_at || null,
      last_out: [...visits].reverse().find((v) => v.out)?.out.scanned_at || null,
      total_minutes: visits.reduce((n, v) => n + minutes(v), 0),
      status: !last ? 'absent' : last.out ? 'left' : 'inside',
    };
  });
}

const STATUSES = new Set(['absent', 'left', 'inside']);

r.get('/attendance', staff, async (req, res) => {
  let rows = await attendance(req.query);
  if (STATUSES.has(req.query.status)) rows = rows.filter((x) => x.status === req.query.status);
  const count = (s) => rows.filter((x) => x.status === s).length;
  res.json({ summary: { total: rows.length, inside: count('inside'), left: count('left'), absent: count('absent') }, rows });
});

function formatter(tz) {
  let zone = 'UTC';
  try { if (tz) { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); zone = tz; } } catch { /* unknown zone: keep UTC */ }
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return (d) => (d ? f.format(new Date(d)).replace(',', '') : '');
}
const hhmm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const STATUS_TEXT = { inside: 'Inside / داخل القاعة', left: 'Left / انصرف', absent: 'Absent / لم يحضر' };

function header(ws, count) {
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B3A63' } };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: count } };
}

// Excel workbook: one summary row per attendee, plus every check-in/check-out with its time.
r.get('/attendance.xlsx', staff, async (req, res) => {
  let rows = await attendance(req.query);
  if (STATUSES.has(req.query.status)) rows = rows.filter((x) => x.status === req.query.status);
  const fmt = formatter(req.query.tz);
  const wb = new ExcelJS.Workbook();

  const sum = wb.addWorksheet('Summary - الملخص', { views: [{ state: 'frozen', ySplit: 1 }] });
  sum.columns = [
    { header: 'Code / الكود', key: 'code', width: 12 },
    { header: 'Name', key: 'full_name', width: 30 },
    { header: 'الاسم', key: 'full_name_ar', width: 30 },
    { header: 'Country / الدولة', key: 'country', width: 22 },
    { header: 'Membership no. / رقم العضوية', key: 'membership_no', width: 16 },
    { header: 'Division / الشعبة', key: 'division', width: 18 },
    { header: 'Organization / الجهة', key: 'organization', width: 28 },
    { header: 'Category / الفئة', key: 'category', width: 14 },
    { header: 'First check-in / أول حضور', key: 'first_in', width: 20 },
    { header: 'Last check-out / آخر انصراف', key: 'last_out', width: 20 },
    { header: 'Entries / مرات الدخول', key: 'entries', width: 12 },
    { header: 'Time inside (h:mm) / مدة التواجد', key: 'time', width: 16 },
    { header: 'Status / الحالة', key: 'status', width: 20 },
  ];
  for (const a of rows) {
    sum.addRow({
      ...a,
      country: a.country ? (a.country_ar && a.country_ar !== a.country ? `${a.country} / ${a.country_ar}` : a.country) : '',
      first_in: fmt(a.first_in), last_out: fmt(a.last_out), entries: a.visits.length,
      time: a.total_minutes ? hhmm(a.total_minutes) : '', status: STATUS_TEXT[a.status],
    });
  }
  header(sum, sum.columns.length);

  const log = wb.addWorksheet('Check-ins & outs - الحضور والانصراف', { views: [{ state: 'frozen', ySplit: 1 }] });
  log.columns = [
    { header: 'Code / الكود', key: 'code', width: 12 },
    { header: 'Name', key: 'full_name', width: 30 },
    { header: 'الاسم', key: 'full_name_ar', width: 30 },
    { header: 'Country / الدولة', key: 'country', width: 20 },
    { header: 'Division / الشعبة', key: 'division', width: 18 },
    { header: 'Check-in / الحضور', key: 'in_at', width: 20 },
    { header: 'Check-in gate / بوابة الحضور', key: 'in_gate', width: 16 },
    { header: 'Check-out / الانصراف', key: 'out_at', width: 20 },
    { header: 'Check-out gate / بوابة الانصراف', key: 'out_gate', width: 16 },
    { header: 'Duration (h:mm) / المدة', key: 'time', width: 14 },
  ];
  for (const a of rows) {
    for (const v of a.visits) {
      log.addRow({ ...a, in_at: fmt(v.in_at), in_gate: v.in_gate || '', out_at: v.out_at ? fmt(v.out_at) : '—', out_gate: v.out_gate || '', time: v.out_at ? hhmm(v.minutes) : '' });
    }
  }
  header(log, log.columns.length);

  await audit(req.user.id, 'report.attendance', 'attendee', null, { count: rows.length });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-report-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

export default r;
