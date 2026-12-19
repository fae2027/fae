import { normalizeCountry } from './countries.js';

// System fields an Excel column can be mapped to, with header aliases (English and Arabic).
export const FIELDS = [
  { key: 'full_name', label: 'Full name', aliases: ['name', 'full name', 'fullname', 'attendee', 'attendee name', 'participant', 'participant name', 'english name', 'name (english)', 'الاسم', 'الاسم الكامل', 'اسم المشارك', 'الاسم بالانجليزية', 'الاسم بالإنجليزية'] },
  { key: 'academic_title', label: 'Academic title', aliases: ['academic title', 'academic degree', 'degree', 'honorific', 'الدرجة العلمية', 'الدرجه العلميه', 'الدرجة', 'اللقب', 'اللقب العلمي'] },
  { key: 'full_name_ar', label: 'Full name (Arabic)', aliases: ['arabic name', 'name (arabic)', 'name ar', 'الاسم بالعربية', 'الاسم بالعربي', 'الاسم العربي'] },
  { key: 'email', label: 'Email', aliases: ['email', 'e-mail', 'email address', 'mail', 'البريد الالكتروني', 'البريد الإلكتروني', 'الايميل', 'الإيميل', 'البريد'] },
  { key: 'phone', label: 'Phone', aliases: ['phone', 'mobile', 'phone number', 'mobile number', 'tel', 'telephone', 'whatsapp', 'الهاتف', 'الجوال', 'رقم الهاتف', 'رقم الجوال', 'الموبايل', 'واتساب'] },
  { key: 'country', label: 'Country', aliases: ['country', 'nationality', 'country of residence', 'الدولة', 'البلد', 'الجنسية'] },
  { key: 'organization', label: 'Organization', aliases: ['organization', 'organisation', 'company', 'institution', 'syndicate', 'association', 'employer', 'الجهة', 'المؤسسة', 'الشركة', 'النقابة', 'جهة العمل', 'الهيئة'] },
  { key: 'job_title', label: 'Job title', aliases: ['job title', 'title', 'position', 'role', 'designation', 'المسمى الوظيفي', 'الوظيفة', 'المنصب'] },
  { key: 'membership_no', label: 'Membership no.', aliases: ['membership', 'membership no', 'membership number', 'member id', 'member no', 'رقم العضوية', 'العضوية'] },
  { key: 'division', label: 'Division', aliases: ['division', 'section', 'discipline', 'specialty', 'specialization', 'engineering division', 'الشعبة', 'شعبة', 'الشعبه', 'التخصص', 'التخصص الهندسي'] },
  { key: 'category', label: 'Category', aliases: ['category', 'type', 'attendee type', 'delegation', 'الفئة', 'النوع', 'الصفة'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'remarks', 'comments', 'ملاحظات'] },
];
export const FIELD_KEYS = FIELDS.map((f) => f.key);
export const DEFAULT_REQUIRED = ['full_name', 'email', 'country'];

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[_\-:]+/g, ' ').replace(/\s+/g, ' ');

export function suggestMapping(headers) {
  const mapping = {};
  const used = new Set();
  for (const field of FIELDS) {
    const aliases = [field.key.replace(/_/g, ' '), field.label, ...field.aliases].map(norm);
    let hit = headers.find((h) => !used.has(h) && aliases.includes(norm(h)));
    if (!hit) hit = headers.find((h) => !used.has(h) && aliases.some((a) => a.length > 3 && norm(h).includes(a)));
    if (hit) { mapping[field.key] = hit; used.add(hit); }
  }
  return mapping;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function cleanString(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s === '' ? null : s;
}

export function normalizePhone(v) {
  const s = cleanString(v);
  if (!s) return null;
  // Convert Arabic-Indic digits, keep a leading +, strip separators.
  const ascii = s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  const plus = ascii.startsWith('+') || ascii.startsWith('00');
  const digits = ascii.replace(/\D/g, '').replace(/^00/, '');
  return (plus ? '+' : '') + digits;
}

/** Normalizes one attendee record and returns { record, errors, warnings }. */
export function normalizeRecord(input, required = DEFAULT_REQUIRED) {
  const record = {};
  for (const k of FIELD_KEYS) record[k] = cleanString(input[k]);
  if (record.email) record.email = record.email.toLowerCase();
  if (record.phone) record.phone = normalizePhone(record.phone);
  const errors = {};
  const warnings = {};

  if (record.country) {
    const c = normalizeCountry(record.country);
    record.country = c.value;
    if (!c.recognized) warnings.country = 'Country not recognized; check spelling or add it as a new country';
  }
  for (const k of required) if (!record[k]) errors[k] = 'Required';
  if (record.email && !EMAIL_RE.test(record.email)) errors.email = 'Invalid email address';
  if (record.phone) {
    const len = record.phone.replace('+', '').length;
    if (len < 7 || len > 15) warnings.phone = 'Phone number looks invalid';
  }
  if (record.full_name && record.full_name.length < 3) warnings.full_name = 'Name looks too short';
  if (!record.category) record.category = 'Delegate';
  return { record, errors, warnings };
}

export const nameKey = (r) => `${norm(r.full_name)}|${norm(r.country)}`;
