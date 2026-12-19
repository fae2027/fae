import PDFDocument from 'pdfkit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { qrPng } from './qr.js';
import { countryAr } from './countries.js';
import { logoImage } from './settings.js';

const assets = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets');
const AR = path.join(assets, 'Amiri-Regular.ttf');
const AR_BOLD = path.join(assets, 'Amiri-Bold.ttf');

const hasArabic = (s) => /[\u0600-\u06FF]/.test(s || '');
// Arabic text needs the right-to-left feature so pdfkit orders words correctly.
const opts = (s, o) => (hasArabic(s) ? { ...o, features: ['rtla'] } : o);

// Badge size: A6 portrait (105 x 148 mm), which fits standard badge holders.
const W = 297.64;
const H = 419.53;

function drawBadge(doc, a, png, settings, logo) {
  doc.rect(0, 0, W, 70).fill('#0b3a63');
  let textX = 14;
  if (logo) {
    // White rounded tile so any logo colours stay readable on the navy band.
    doc.roundedRect(10, 9, 52, 52, 6).fill('#ffffff');
    try { doc.image(logo.buffer, 13, 12, { fit: [46, 46], align: 'center', valign: 'center' }); } catch { /* unreadable logo: badge still prints */ }
    textX = 66;
  }
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(11).text(settings.event_name_en, textX, 14, { width: W - textX - 14, align: 'center' });
  doc.font(AR_BOLD).fontSize(13).text(settings.event_name_ar, textX, 34, { width: W - textX - 14, align: 'center', features: ['rtla'] });

  const nameY = 88;
  doc.fillColor('#111827');
  doc.font(hasArabic(a.full_name) ? AR_BOLD : 'Helvetica-Bold').fontSize(a.full_name.length > 28 ? 15 : 18)
    .text(a.full_name, 14, nameY, opts(a.full_name, { width: W - 28, align: 'center' }));
  let y = doc.y + 2;
  if (a.full_name_ar && a.full_name_ar !== a.full_name) {
    doc.font(AR_BOLD).fontSize(16).text(a.full_name_ar, 14, y, opts(a.full_name_ar, { width: W - 28, align: 'center' }));
    y = doc.y + 2;
  }
  doc.fillColor('#374151');
  if (a.organization) {
    doc.font(hasArabic(a.organization) ? AR : 'Helvetica').fontSize(10).text(a.organization, 14, y, opts(a.organization, { width: W - 28, align: 'center' }));
    y = doc.y + 2;
  }
  if (a.country) {
    doc.font('Helvetica').fontSize(10).text(a.country, 14, y, { width: W / 2 - 18, align: 'right' });
    doc.font(AR).fontSize(11).text(countryAr(a.country), W / 2 + 4, y - 2, opts(countryAr(a.country), { width: W / 2 - 18, align: 'left' }));
  }

  const qrSize = 150;
  doc.image(png, (W - qrSize) / 2, H - qrSize - 70, { width: qrSize });
  doc.fillColor('#111827').font('Courier-Bold').fontSize(12).text(a.code, 14, H - 66, { width: W - 28, align: 'center' });

  doc.rect(0, H - 40, W, 40).fill('#c8a24a');
  doc.fillColor('#0b3a63').font('Helvetica-Bold').fontSize(13).text((a.category || 'Delegate').toUpperCase(), 14, H - 28, { width: W - 28, align: 'center' });
}

/** Streams a PDF with one A6 badge per attendee to the writable stream. */
export async function writeBadges(attendees, settings, stream) {
  const doc = new PDFDocument({ size: [W, H], margin: 0, autoFirstPage: false, info: { Title: 'Conference badges' } });
  doc.pipe(stream);
  const logo = logoImage(settings);
  for (const a of attendees) {
    const png = await qrPng(a.code, 400);
    doc.addPage();
    drawBadge(doc, a, png, settings, logo);
  }
  if (attendees.length === 0) doc.addPage().font('Helvetica').text('No attendees', 20, 20);
  doc.end();
}

// QR page: A5 portrait (148 x 210 mm) with the union logo, the attendee's name and country,
// and a large QR code. Used for "Download QR", the QR ZIP and invitation attachments.
const PW = 419.53;
const PH = 595.28;

function centered(doc, text, y, { font, arFont, size, color = '#111827' }) {
  if (!text) return y;
  doc.fillColor(color).font(hasArabic(text) ? arFont : font).fontSize(size)
    .text(text, 30, y, opts(text, { width: PW - 60, align: 'center' }));
  return doc.y;
}

function drawQrPage(doc, a, png, settings, logo) {
  doc.rect(0, 0, PW, PH).fill('#ffffff');
  doc.rect(0, 0, PW, 8).fill('#0b3a63');
  doc.rect(0, PH - 8, PW, 8).fill('#c8a24a');

  let y = 30;
  const logo2 = logoImage(settings, 'logo2');
  if (logo && logo2) {
    // Second logo on the left, union logo on the right.
    try { doc.image(logo2.buffer, 26, y, { fit: [150, 120], align: 'center', valign: 'center' }); } catch { /* unreadable logo */ }
    try { doc.image(logo.buffer, PW - 26 - 150, y, { fit: [150, 120], align: 'center', valign: 'center' }); } catch { /* unreadable logo */ }
    y += 128;
  } else if (logo || logo2) {
    try { doc.image((logo || logo2).buffer, (PW - 230) / 2, y, { fit: [230, 130], align: 'center', valign: 'center' }); y += 136; } catch { /* unreadable logo: page still prints */ }
  }
  y = centered(doc, settings.event_name_ar, y, { font: 'Helvetica-Bold', arFont: AR_BOLD, size: 15, color: '#0b3a63' });
  y = centered(doc, settings.event_name_en, y + 2, { font: 'Helvetica-Bold', arFont: AR_BOLD, size: 11, color: '#0b3a63' });

  const qrSize = 200;
  const qrY = Math.max(y + 10, 200);
  doc.image(png, (PW - qrSize) / 2, qrY, { width: qrSize });
  y = qrY + qrSize + 10;

  // Title printed above the name: the attendee's academic title, else the default from Settings ("مهندس").
  const title = String(a.academic_title || settings.qr_name_title || '').trim();
  if (title) y = centered(doc, title, y, { font: 'Helvetica-Bold', arFont: AR_BOLD, size: 16, color: '#0b3a63' }) + 2;

  y = centered(doc, a.full_name, y, { font: 'Helvetica-Bold', arFont: AR_BOLD, size: a.full_name.length > 30 ? 17 : 21 });
  if (a.full_name_ar && a.full_name_ar !== a.full_name) y = centered(doc, a.full_name_ar, y + 2, { font: 'Helvetica-Bold', arFont: AR_BOLD, size: 19 });
  if (a.country) {
    const ar = countryAr(a.country);
    y = centered(doc, ar && ar !== a.country ? ar : a.country, y + 6, { font: 'Helvetica', arFont: AR, size: 15, color: '#374151' });
    if (ar && ar !== a.country) y = centered(doc, a.country, y, { font: 'Helvetica', arFont: AR, size: 12, color: '#374151' });
  }
  doc.fillColor('#6b7280').font('Courier-Bold').fontSize(12).text(a.code, 30, PH - 36, { width: PW - 60, align: 'center' });
}

/** Streams a PDF with one QR page per attendee to the writable stream. */
export async function writeQrPages(attendees, settings, stream) {
  const doc = new PDFDocument({ size: [PW, PH], margin: 0, autoFirstPage: false, info: { Title: 'QR codes' } });
  doc.pipe(stream);
  const logo = logoImage(settings);
  for (const a of attendees) {
    const png = await qrPng(a.code, 600);
    doc.addPage();
    drawQrPage(doc, a, png, settings, logo);
  }
  if (attendees.length === 0) doc.addPage().font('Helvetica').text('No attendees', 20, 20);
  doc.end();
}

/** One attendee's QR page as a PDF buffer (for ZIP files and email attachments). */
export async function qrPageBuffer(attendee, settings) {
  const chunks = [];
  const { PassThrough } = await import('node:stream');
  const sink = new PassThrough();
  sink.on('data', (c) => chunks.push(c));
  const done = new Promise((ok, fail) => { sink.on('end', ok); sink.on('error', fail); });
  await writeQrPages([attendee], settings, sink);
  await done;
  return Buffer.concat(chunks);
}
