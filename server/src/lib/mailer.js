import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { qrPng } from './qr.js';
import { qrPageBuffer } from './badge.js';
import { fillTemplate, logoImage } from './settings.js';
import { countryAr } from './countries.js';

let transport;
export function mailConfigured() {
  return Boolean(config.smtp.host);
}

function getTransport() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
      pool: true,
      maxConnections: 3,
    });
  }
  return transport;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function buildInvitation(attendee, settings) {
  const vars = { ...settings, full_name: attendee.full_name, full_name_ar: attendee.full_name_ar || attendee.full_name, code: attendee.code };
  const subject = fillTemplate(settings.email_subject, vars);
  const introEn = esc(fillTemplate(settings.email_intro_en, vars));
  const introAr = esc(fillTemplate(settings.email_intro_ar, vars));
  const details = [
    settings.event_dates && [`Date`, `التاريخ`, settings.event_dates],
    settings.event_venue && [`Venue`, `المكان`, settings.event_venue + (settings.event_city ? `, ${settings.event_city}` : '')],
  ].filter(Boolean);

  const html = `<!doctype html><html><body style="margin:0;background:#f3f5f8;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f8;padding:24px 0"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
${logoImage(settings) ? `<tr><td align="center" style="padding:20px 28px 8px"><img src="cid:logo" alt="Arab Engineers Union" style="max-height:90px;max-width:260px"/></td></tr>` : ''}
<tr><td style="background:#0b3a63;color:#fff;padding:24px 28px">
  <div style="font-size:20px;font-weight:bold">${esc(settings.event_name_en)}</div>
  <div dir="rtl" style="font-size:20px;font-weight:bold;margin-top:6px;text-align:right">${esc(settings.event_name_ar)}</div>
</td></tr>
<tr><td style="padding:24px 28px">
  <p style="margin:0 0 12px">Dear ${esc(attendee.full_name)},</p>
  <p style="margin:0 0 20px;line-height:1.6">${introEn}</p>
  <div dir="rtl" style="text-align:right">
    <p style="margin:0 0 12px">السيد/ة ${esc(attendee.full_name_ar || attendee.full_name)} المحترم/ة،</p>
    <p style="margin:0 0 20px;line-height:1.8">${introAr}</p>
  </div>
  <div style="text-align:center;margin:24px 0">
    <img src="cid:qrcode" width="240" height="240" alt="QR code" style="border:1px solid #e5e7eb;border-radius:8px"/>
    <div style="font-family:monospace;font-size:16px;margin-top:8px;letter-spacing:1px">${esc(attendee.code)}</div>
  </div>
  <table width="100%" cellpadding="6" style="border-top:1px solid #e5e7eb;font-size:14px">
    <tr><td>Name</td><td align="right" dir="rtl">الاسم</td></tr>
    <tr><td colspan="2" style="font-weight:bold">${esc(attendee.full_name)}${attendee.country ? ` · ${esc(attendee.country)} / ${esc(countryAr(attendee.country))}` : ''}</td></tr>
    ${details.map(([en, ar, v]) => `<tr><td>${en}</td><td align="right" dir="rtl">${ar}</td></tr><tr><td colspan="2" style="font-weight:bold">${esc(v)}</td></tr>`).join('')}
  </table>
  <p style="font-size:12px;color:#6b7280;margin-top:20px">This QR code is personal. Please do not share it. · هذا الرمز شخصي، يرجى عدم مشاركته.</p>
  ${settings.contact_email ? `<p style="font-size:12px;color:#6b7280">Contact / للتواصل: ${esc(settings.contact_email)}</p>` : ''}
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
  await getTransport().sendMail({
    from: config.smtp.from,
    to: attendee.email,
    subject,
    html,
    text,
    attachments: [
      { filename: `${attendee.code}.png`, content: png, cid: 'qrcode' },
      // Printable page with the union logo, name, country and QR code.
      { filename: `${attendee.code}.pdf`, content: page, contentType: 'application/pdf' },
      ...(logo ? [{ filename: `logo.${logo.mime === 'image/png' ? 'png' : 'jpg'}`, content: logo.buffer, cid: 'logo' }] : []),
    ],
  });
}

export function closeMailer() {
  if (transport) transport.close();
  transport = undefined;
}
