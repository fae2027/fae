import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '../db.js';

// Official Arab Engineers Union logo, used until an admin uploads a different one.
const DEFAULT_LOGO_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'default-logo.png');
export const DEFAULT_LOGO = fs.existsSync(DEFAULT_LOGO_FILE) ? `data:image/png;base64,${fs.readFileSync(DEFAULT_LOGO_FILE).toString('base64')}` : '';
// Second logo (80th anniversary), shown on the left of invitations and QR pages; the union logo goes on the right.
const DEFAULT_LOGO2_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'second-logo.png');
export const DEFAULT_LOGO2 = fs.existsSync(DEFAULT_LOGO2_FILE) ? `data:image/png;base64,${fs.readFileSync(DEFAULT_LOGO2_FILE).toString('base64')}` : '';
import { DEFAULT_REQUIRED } from './fields.js';

export const DEFAULT_SETTINGS = {
  event_name_en: 'Arab Engineers Union Conference',
  event_name_ar: 'مؤتمر اتحاد المهندسين العرب',
  event_dates: '',
  event_venue: '',
  event_city: '',
  contact_email: '',
  // Organisation logo as a PNG or JPEG data URL (set through PUT /api/settings/logo).
  logo: '',
  logo2: '',
  required_fields: DEFAULT_REQUIRED,
  // Printed above the attendee's name on the QR page (leave empty for none).
  qr_name_title: 'مهندس',
  email_subject: 'Your invitation – {{event_name_en}} | دعوتك – {{event_name_ar}}',
  email_intro_en: 'We are pleased to invite you to attend {{event_name_en}}. Please present the QR code below at the registration desk on arrival.',
  email_intro_ar: 'يسعدنا دعوتكم لحضور {{event_name_ar}}. يرجى إبراز رمز الاستجابة السريعة (QR) أدناه عند مكتب التسجيل عند الوصول.',
};

export async function getSettings() {
  const { rows } = await query('SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) s[r.key] = r.value; // other rows (e.g. smtp) stay private
  if (!s.logo) s.logo = DEFAULT_LOGO;
  if (!s.logo2) s.logo2 = DEFAULT_LOGO2;
  return s;
}

export async function saveSettings(patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULT_SETTINGS)) continue;
    await query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, JSON.stringify(v)]);
  }
  return getSettings();
}

/** Decodes the stored logo into { buffer, mime } or null. */
export function logoImage(settings, key = 'logo') {
  const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(settings[key] || '');
  return m ? { mime: m[1], buffer: Buffer.from(m[2], 'base64') } : null;
}

export function fillTemplate(tpl, vars) {
  return String(tpl || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] ?? ''));
}
