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
