import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { query } from '../db.js';
import { qrPng } from './qr.js';
import { qrPageBuffer } from './badge.js';
import { fillTemplate, logoImage } from './settings.js';

let transport;
let transportKey = '';
// SMTP settings saved from the dashboard (settings row "smtp") win over the SMTP_* environment variables.
let saved = null;

/** Reloads the SMTP settings saved from the dashboard. */
export async function loadMailSettings() {
  const { rows } = await query("SELECT value FROM settings WHERE key = 'smtp'");
  saved = rows[0]?.value?.host ? rows[0].value : null;
  return mailSettings();
}

/** Current SMTP settings, with the password. */
export function mailSettings() {
  if (saved) {
    return {
      source: 'dashboard',
      host: saved.host,
      port: Number(saved.port) || 465,
      secure: saved.secure ?? Number(saved.port) === 465,
      user: saved.user || '',
      pass: saved.pass || '',
      from: saved.from || saved.user || config.smtp.from,
    };
  }
  return { source: config.smtp.host ? 'server' : 'none', ...config.smtp };
}

export async function saveMailSettings(input) {
  const prev = (await query("SELECT value FROM settings WHERE key = 'smtp'")).rows[0]?.value || {};
  const value = {
    host: String(input.host || '').trim(),
    port: Number(input.port) || 465,
    secure: input.secure === undefined ? Number(input.port || 465) === 465 : Boolean(input.secure),
    user: String(input.user || '').trim(),
    // A blank password keeps the saved one, so the dashboard never needs to show it.
    pass: input.pass ? String(input.pass).replace(/\s+/g, '') : (prev.pass || ''),
    from: String(input.from || '').trim(),
  };
  await query("INSERT INTO settings (key, value) VALUES ('smtp', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(value)]);
  closeMailer();
  return loadMailSettings();
}

export function mailConfigured() {
  return Boolean(mailSettings().host);
}

function getTransport() {
  const m = mailSettings();
  const key = JSON.stringify([m.host, m.port, m.secure, m.user, m.pass]);
  if (!transport || key !== transportKey) {
    if (transport) transport.close();
    transportKey = key;
    transport = nodemailer.createTransport({
      host: m.host,
      port: m.port,
      secure: m.secure,
      auth: m.user ? { user: m.user, pass: m.pass } : undefined,
      pool: true,
      maxConnections: 3,
      connectionTimeout: 20_000,
    });
  }
  return transport;
}

/** Sends a short test message so the admin can check the email settings. */
export async function sendTestEmail(to, settings) {
  await getTransport().sendMail({
    from: mailSettings().from,
    to,
    subject: `Test email – ${settings.event_name_en} | رسالة تجريبية – ${settings.event_name_ar}`,
    text: 'Email sending works. / إرسال الإيميلات شغال.',
  });
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function buildInvitation(attendee, settings) {
  const vars = { ...settings, full_name: attendee.full_name, full_name_ar: attendee.full_name_ar || attendee.full_name, code: attendee.code };
  const subject = fillTemplate(settings.email_subject, vars);
  const introEn = esc(fillTemplate(settings.email_intro_en, vars));
  const introAr = esc(fillTemplate(settings.email_intro_ar, vars));
  const venue = [settings.event_venue, settings.event_city].filter(Boolean).join('، ');
  const details = [
    settings.event_dates && [`Date`, `التاريخ`, [settings.event_dates, settings.event_dates_hijri].filter(Boolean).join(' — ')],
    settings.event_time && [`Time`, `الموعد`, settings.event_time],
    venue && [`Venue`, `المكان`, venue],
  ].filter(Boolean);
  const title = String(attendee.academic_title || settings.qr_name_title || '').trim();
  const nameAr = attendee.full_name_ar || attendee.full_name;
  const gold = '#b8913a';
  const green = '#0b5a2e';

  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#f4f1e8;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1e8;padding:24px 0"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fffdf6;border:2px solid ${gold};border-radius:6px;overflow:hidden">
${logoImage(settings) && logoImage(settings, 'logo2')
    ? `<tr><td style="padding:20px 28px 8px"><table width="100%" cellpadding="0" cellspacing="0" dir="ltr"><tr><td align="left" width="50%"><img src="cid:logo2" alt="" style="max-height:100px;max-width:200px"/></td><td align="right" width="50%"><img src="cid:logo" alt="Federation of Arab Engineers" style="max-height:100px;max-width:200px"/></td></tr></table></td></tr>`
    : logoImage(settings) ? `<tr><td align="center" style="padding:20px 28px 8px"><img src="cid:logo" alt="Federation of Arab Engineers" style="max-height:90px;max-width:260px"/></td></tr>` : ''}
<tr><td align="center" style="background:${green};color:#fff;padding:22px 28px;border-top:3px solid ${gold};border-bottom:3px solid ${gold}">
  <div dir="rtl" style="font-size:24px;font-weight:bold">${esc(settings.event_name_ar)}</div>
  ${settings.event_tagline_ar ? `<div dir="rtl" style="font-size:15px;color:#f3dfa6;margin-top:6px">${esc(settings.event_tagline_ar)}</div>` : ''}
  <div style="font-size:14px;margin-top:8px;opacity:.9">${esc(settings.event_name_en)}</div>
</td></tr>
<tr><td style="padding:24px 28px">
  <div dir="rtl" style="text-align:center">
    ${settings.invite_greeting_ar ? `<p style="margin:0 0 8px;font-size:16px">${esc(settings.invite_greeting_ar)}</p>` : ''}
    <p style="margin:0 0 8px;font-size:22px;font-weight:bold;color:${green}">${esc(title ? `${title} / ${nameAr}` : nameAr)}</p>
    ${settings.invite_purpose_ar ? `<p style="margin:0 0 16px;font-size:16px">${esc(settings.invite_purpose_ar)}</p>` : ''}
    <p style="margin:0 0 16px;line-height:1.8;text-align:right">${introAr}</p>
  </div>
  <p style="margin:0 0 6px">Dear ${esc(attendee.full_name)},</p>
  <p style="margin:0 0 16px;line-height:1.6">${introEn}</p>
  <table width="100%" cellpadding="6" style="border-top:1px solid ${gold};border-bottom:1px solid ${gold};font-size:14px">
    ${details.map(([en, ar, v]) => `<tr><td style="color:#6b7280">${en}</td><td align="right" dir="rtl" style="color:#6b7280">${ar}</td></tr><tr><td colspan="2" align="center" dir="auto" style="font-weight:bold">${esc(v)}</td></tr>`).join('')}
  </table>
  <div style="text-align:center;margin:22px 0">
    <img src="cid:qrcode" width="220" height="220" alt="QR code" style="border:2px solid ${gold};border-radius:8px;padding:6px;background:#fff"/>
    <div style="font-family:monospace;font-size:15px;margin-top:8px;letter-spacing:1px">${esc(attendee.code)}</div>
    ${settings.maps_url ? `<div style="margin-top:14px"><a href="${esc(settings.maps_url)}" style="display:inline-block;background:${green};color:#fff;text-decoration:none;padding:9px 18px;border-radius:6px;font-size:14px">موقع الحفل على الخريطة · Location on map</a></div>` : ''}
  </div>
  ${settings.invite_note_ar ? `<p dir="rtl" style="text-align:center;font-weight:bold;color:#9a3412;margin:0 0 6px">${esc(settings.invite_note_ar)}</p>` : ''}
  <p style="text-align:center;font-size:12px;color:#6b7280;margin:0 0 16px">Please present this invitation at the entrance. It is personal and non-transferable.</p>
  ${settings.signatory_name ? `<div dir="rtl" style="text-align:left;margin-top:10px"><div style="font-size:14px">${esc(settings.signatory_title || '')}</div>${logoImage(settings, 'signature') ? '<img src="cid:signature" alt="" style="max-height:60px;max-width:200px;display:block"/>' : ''}<div style="font-size:16px;font-weight:bold;color:${green}">${esc(settings.signatory_name)}</div></div>` : ''}
  ${settings.contact_phone ? `<p dir="rtl" style="text-align:center;font-size:13px;color:#374151">للاستفسار وتأكيد الحضور: <span dir="ltr">${esc(settings.contact_phone)}</span></p>` : ''}
  ${settings.contact_email ? `<p style="text-align:center;font-size:12px;color:#6b7280">Contact / للتواصل: ${esc(settings.contact_email)}</p>` : ''}
</td></tr></table></td></tr></table></body></html>`;

  const text = `Dear ${attendee.full_name},\n\n${fillTemplate(settings.email_intro_en, vars)}\n\nYour attendee code: ${attendee.code}\n\n${fillTemplate(settings.email_intro_ar, vars)}`;
  return { subject, html, text };
}

export async function sendInvitation(attendee, settings) {
  if (!mailConfigured()) throw new Error('Email (SMTP) is not configured on the server');
  if (!attendee.email) throw new Error('Attendee has no email address');
  const { subject, html, text } = buildInvitation(attendee, settings);
  const png = await qrPng(attendee.code, 480);
  const page = await qrPageBuffer(attendee, settings);
  const logo = logoImage(settings);
  const logo2 = logo && logoImage(settings, 'logo2');
  const signature = settings.signatory_name && logoImage(settings, 'signature');
  await getTransport().sendMail({
    from: mailSettings().from,
    to: attendee.email,
    subject,
    html,
    text,
    attachments: [
      { filename: `${attendee.code}.png`, content: png, cid: 'qrcode' },
      // Printable page with the union logo, name, country and QR code.
      { filename: `${attendee.code}.pdf`, content: page, contentType: 'application/pdf' },
      ...(logo ? [{ filename: `logo.${logo.mime === 'image/png' ? 'png' : 'jpg'}`, content: logo.buffer, cid: 'logo' }] : []),
      ...(logo2 ? [{ filename: `logo2.${logo2.mime === 'image/png' ? 'png' : 'jpg'}`, content: logo2.buffer, cid: 'logo2' }] : []),
      ...(signature ? [{ filename: `signature.${signature.mime === 'image/png' ? 'png' : 'jpg'}`, content: signature.buffer, cid: 'signature' }] : []),
    ],
  });
}

export function closeMailer() {
  if (transport) transport.close();
  transport = undefined;
  transportKey = '';
}
