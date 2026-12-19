import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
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
// pdfkit lays Arabic lines out right-to-left glyph by glyph, which would also flip numbers
// ("2027" -> "7202"); pre-reverse digit runs so they print the right way round.
const rtlText = (s) => (hasArabic(s) ? String(s).replace(/[0-9\u0660-\u0669]+(?:[:.,/][0-9\u0660-\u0669]+)*/g, (m) => [...m].reverse().join('')) : s);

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
    .text(rtlText(text), 30, y, opts(text, { width: PW - 60, align: 'center' }));
  return doc.y;
}

const GREEN = '#0b5a2e';
const GOLD = '#b8913a';
const INK = '#1f2937';

// Faint 8-point-star lattice used as a watermark behind the invitation.
function drawPattern(doc) {
  doc.save();
  doc.lineWidth(0.6).strokeColor(GOLD).strokeOpacity(0.13);
  const step = 46;
  for (let cy = 30; cy < PH; cy += step) {
    for (let cx = 30 + ((Math.round(cy / step) % 2) * step) / 2; cx < PW; cx += step) {
      const r = 12;
      doc.rect(cx - r, cy - r, 2 * r, 2 * r).stroke();
      doc.polygon([cx, cy - r * 1.41], [cx + r * 1.41, cy], [cx, cy + r * 1.41], [cx - r * 1.41, cy]).stroke();
    }
  }
  doc.restore();
}

function ornamentCorner(doc, x, y, sx, sy) {
  doc.save().fillColor(GOLD);
  const d = 7;
  doc.polygon([x, y - d], [x + d, y], [x, y + d], [x - d, y]).fill();
  doc.lineWidth(1).strokeColor(GOLD).moveTo(x + sx * 10, y).lineTo(x + sx * 34, y).stroke().moveTo(x, y + sy * 10).lineTo(x, y + sy * 34).stroke();
  doc.restore();
}

function drawFrame(doc) {
  doc.save();
  doc.lineWidth(2.2).strokeColor(GOLD).rect(12, 12, PW - 24, PH - 24).stroke();
  doc.lineWidth(0.8).strokeColor(GREEN).rect(18, 18, PW - 36, PH - 36).stroke();
  doc.lineWidth(0.5).strokeColor(GOLD).rect(21, 21, PW - 42, PH - 42).stroke();
  doc.restore();
  ornamentCorner(doc, 18, 18, 1, 1);
  ornamentCorner(doc, PW - 18, 18, -1, 1);
  ornamentCorner(doc, 18, PH - 18, 1, -1);
  ornamentCorner(doc, PW - 18, PH - 18, -1, -1);
}

function divider(doc, y, width = 170) {
  const x1 = (PW - width) / 2;
  const x2 = x1 + width;
  const cx = PW / 2;
  doc.save().lineWidth(0.8).strokeColor(GOLD).moveTo(x1, y).lineTo(cx - 8, y).stroke().moveTo(cx + 8, y).lineTo(x2, y).stroke();
  doc.fillColor(GOLD).polygon([cx, y - 4], [cx + 4, y], [cx, y + 4], [cx - 4, y]).fill().restore();
  return y + 6;
}

// Small vector icons for the event details.
function icon(doc, kind, x, y) {
  doc.save().lineWidth(0.9).strokeColor(GREEN).fillColor(GREEN);
  if (kind === 'date') {
    doc.roundedRect(x, y + 1, 10, 9, 1.5).stroke();
    doc.moveTo(x, y + 4).lineTo(x + 10, y + 4).stroke();
    doc.rect(x + 2, y, 1.2, 2.4).fill().rect(x + 6.8, y, 1.2, 2.4).fill();
  } else if (kind === 'time') {
    doc.circle(x + 5, y + 5.5, 4.6).stroke();
    doc.moveTo(x + 5, y + 5.5).lineTo(x + 5, y + 2.6).stroke().moveTo(x + 5, y + 5.5).lineTo(x + 7.2, y + 6.6).stroke();
  } else if (kind === 'place') {
    doc.circle(x + 5, y + 4, 3.6).stroke();
    doc.moveTo(x + 2, y + 6).lineTo(x + 5, y + 10.5).lineTo(x + 8, y + 6).stroke();
    doc.circle(x + 5, y + 4, 1.1).fill();
  } else if (kind === 'phone') {
    doc.roundedRect(x + 2, y, 6.5, 11, 1.4).stroke();
    doc.circle(x + 5.25, y + 9, 0.7).fill();
  }
  doc.restore();
}

// One right-aligned Arabic detail line with its icon on the right.
function detail(doc, kind, text, y) {
  if (!text) return y;
  const right = PW - 62;
  const w = 250;
  icon(doc, kind, right + 6, y + 2);
  doc.fillColor(INK).font(hasArabic(text) ? AR : 'Helvetica').fontSize(10.5)
    .text(rtlText(text), right - w, y, opts(text, { width: w, align: 'right' }));
  return Math.max(doc.y, y + 14);
}

function drawQrPage(doc, a, png, settings, logo, mapPng) {
  doc.rect(0, 0, PW, PH).fill('#fffdf6');
  drawPattern(doc);
  const logo2 = logoImage(settings, 'logo2');
  if (logo2) {
    // Faint 80th-anniversary watermark across the middle of the page.
    const wm = PW * 0.72;
    try { doc.save().opacity(0.07).image(logo2.buffer, (PW - wm) / 2, (PH - wm) / 2 + 20, { fit: [wm, wm], align: 'center', valign: 'center' }).restore(); } catch { /* unreadable logo */ }
  }
  drawFrame(doc);

  let y = 32;
  if (logo && logo2) {
    // Second logo on the left, union logo on the right.
    try { doc.image(logo2.buffer, 36, y, { fit: [118, 78], align: 'center', valign: 'center' }); } catch { /* unreadable logo */ }
    try { doc.image(logo.buffer, PW - 36 - 118, y, { fit: [118, 78], align: 'center', valign: 'center' }); } catch { /* unreadable logo */ }
    y += 84;
  } else if (logo || logo2) {
    try { doc.image((logo || logo2).buffer, (PW - 180) / 2, y, { fit: [180, 80], align: 'center', valign: 'center' }); y += 86; } catch { /* unreadable logo: page still prints */ }
  }

  y = centered(doc, settings.event_name_ar, y, { font: 'Helvetica-Bold', arFont: AR_BOLD, size: 17, color: GREEN });
  if (settings.event_tagline_ar) y = centered(doc, settings.event_tagline_ar, y - 2, { font: 'Helvetica', arFont: AR, size: 11, color: GOLD });
  y = divider(doc, y + 5);

  if (settings.invite_greeting_ar) y = centered(doc, settings.invite_greeting_ar, y + 2, { font: 'Helvetica', arFont: AR, size: 11, color: INK });
  // Title printed above the name: the attendee's academic title, else the default from Settings ("مهندس").
  const title = String(a.academic_title || settings.qr_name_title || '').trim();
  const name = a.full_name_ar || a.full_name;
  const line = title ? `${title} / ${name}` : name;
  y = centered(doc, line, y + 2, { font: 'Helvetica-Bold', arFont: AR_BOLD, size: line.length > 34 ? 15 : 18, color: GREEN });
  if (a.full_name_ar && a.full_name && a.full_name !== a.full_name_ar && !hasArabic(a.full_name)) {
    y = centered(doc, a.full_name, y - 1, { font: 'Helvetica', arFont: AR, size: 9.5, color: '#4b5563' });
  }
  if (settings.invite_purpose_ar) y = centered(doc, settings.invite_purpose_ar, y + 2, { font: 'Helvetica', arFont: AR, size: 10.5, color: INK });

  y += 6;
  const dates = [settings.event_dates, settings.event_dates_hijri].filter(Boolean).join('  —  ');
  y = detail(doc, 'date', dates, y);
  y = detail(doc, 'time', settings.event_time, y);
  y = detail(doc, 'place', [settings.event_venue, settings.event_city].filter(Boolean).join('، '), y);

  // Entry QR in the middle; a smaller map QR on the left when a location link is set.
  const qrSize = 128;
  const qrY = y + 8;
  const qrX = mapPng ? PW / 2 + 4 : (PW - qrSize) / 2;
  doc.save().lineWidth(1).strokeColor(GOLD).roundedRect(qrX - 5, qrY - 5, qrSize + 10, qrSize + 10, 6).stroke().restore();
  doc.image(png, qrX, qrY, { width: qrSize });
  const cap = (text, cx, cy) => doc.fillColor('#4b5563').font(AR).fontSize(8.5).text(text, cx - 80, cy, opts(text, { width: 160, align: 'center' }));
  cap('رمز الدخول', qrX + qrSize / 2, qrY + qrSize + 6);
  if (mapPng) {
    const ms = 90;
    const mx = PW / 2 - 30 - ms;
    const my = qrY + (qrSize - ms) / 2;
    doc.save().lineWidth(0.8).strokeColor(GOLD).roundedRect(mx - 4, my - 4, ms + 8, ms + 8, 5).stroke().restore();
    doc.image(mapPng, mx, my, { width: ms });
    cap('موقع الحفل على الخريطة', mx + ms / 2, my + ms + 6);
  }
  y = qrY + qrSize + 22;

  if (settings.invite_note_ar) {
    y = centered(doc, settings.invite_note_ar, y, { font: 'Helvetica-Bold', arFont: AR_BOLD, size: 9.5, color: '#9a3412' });
  }

  // Signature (bottom left) and contact line (bottom right).
  const footY = PH - 74;
  if (settings.signatory_name) {
    const sx = 40;
    const sw = 160;
    const sig = logoImage(settings, 'signature');
    let sy = sig ? footY - 26 : footY;
    if (settings.signatory_title) { doc.fillColor(INK).font(AR_BOLD).fontSize(10).text(settings.signatory_title, sx, sy, opts(settings.signatory_title, { width: sw, align: 'center' })); sy += 17; }
    if (sig) {
      try { doc.image(sig.buffer, sx + 15, sy, { fit: [sw - 30, 36], align: 'center', valign: 'center' }); } catch { /* unreadable signature */ }
      sy += 37;
    }
    doc.fillColor(GREEN).font(AR_BOLD).fontSize(11).text(settings.signatory_name, sx, sy, opts(settings.signatory_name, { width: sw, align: 'center' }));
  }
  if (settings.contact_phone) {
    const label = 'للاستفسار وتأكيد الحضور';
    doc.fillColor(INK).font(AR).fontSize(9).text(label, PW / 2 - 10, footY, opts(label, { width: PW / 2 - 40, align: 'right' }));
    // The number is printed on its own line, left to right, so its digit groups stay in order.
    doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(10).text(settings.contact_phone, PW / 2 - 10, footY + 16, { width: PW / 2 - 40, align: 'right' });
  }
  doc.fillColor('#9ca3af').font('Courier-Bold').fontSize(9).text(a.code, 30, PH - 38, { width: PW - 60, align: 'center' });
}

/** Streams a PDF with one QR page per attendee to the writable stream. */
export async function writeQrPages(attendees, settings, stream) {
  const doc = new PDFDocument({ size: [PW, PH], margin: 0, autoFirstPage: false, info: { Title: 'QR codes' } });
  doc.pipe(stream);
  const logo = logoImage(settings);
  const mapPng = settings.maps_url ? await QRCode.toBuffer(settings.maps_url, { errorCorrectionLevel: 'M', margin: 1, width: 400, type: 'png' }) : null;
  for (const a of attendees) {
    const png = await qrPng(a.code, 600);
    doc.addPage();
    drawQrPage(doc, a, png, settings, logo, mapPng);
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
