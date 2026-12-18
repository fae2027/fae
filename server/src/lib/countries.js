// Canonical country names (English) with Arabic labels and common aliases used in spreadsheets.
export const COUNTRIES = [
  ['Algeria', 'الجزائر', ['dz', 'algerie']],
  ['Bahrain', 'البحرين', ['bh']],
  ['Comoros', 'جزر القمر', ['km', 'القمر']],
  ['Djibouti', 'جيبوتي', ['dj']],
  ['Egypt', 'مصر', ['eg', 'arab republic of egypt', 'جمهورية مصر العربية']],
  ['Iraq', 'العراق', ['iq']],
  ['Jordan', 'الأردن', ['jo', 'الاردن', 'hashemite kingdom of jordan', 'المملكة الأردنية الهاشمية']],
  ['Kuwait', 'الكويت', ['kw']],
  ['Lebanon', 'لبنان', ['lb']],
  ['Libya', 'ليبيا', ['ly']],
  ['Mauritania', 'موريتانيا', ['mr']],
  ['Morocco', 'المغرب', ['ma', 'maroc']],
  ['Oman', 'عُمان', ['om', 'عمان', 'sultanate of oman', 'سلطنة عمان']],
  ['Palestine', 'فلسطين', ['ps', 'state of palestine', 'دولة فلسطين']],
  ['Qatar', 'قطر', ['qa']],
  ['Saudi Arabia', 'السعودية', ['sa', 'ksa', 'saudi', 'kingdom of saudi arabia', 'المملكة العربية السعودية', 'السعوديه']],
  ['Somalia', 'الصومال', ['so']],
  ['Sudan', 'السودان', ['sd']],
  ['Syria', 'سوريا', ['sy', 'syrian arab republic', 'سورية']],
  ['Tunisia', 'تونس', ['tn', 'tunisie']],
  ['United Arab Emirates', 'الإمارات', ['ae', 'uae', 'emirates', 'الامارات', 'الإمارات العربية المتحدة', 'الامارات العربية المتحدة']],
  ['Yemen', 'اليمن', ['ye']],
];

const builtinLookup = new Map();
for (const [en, ar, aliases] of COUNTRIES) {
  for (const k of [en, ar, ...aliases]) builtinLookup.set(normKey(k), en);
}

// Countries that staff added from the dashboard (the countries table), kept in memory.
let custom = [];
let lookup = builtinLookup;

/** Replaces the in-memory list of added countries with rows of { name_en, name_ar }. */
export function setCustomCountries(rows) {
  custom = rows.map((r) => [r.name_en, r.name_ar || r.name_en]);
  lookup = new Map(builtinLookup);
  for (const [en, ar] of custom) for (const k of [en, ar]) if (!lookup.has(normKey(k))) lookup.set(normKey(k), en);
}

/** Reloads the added countries from the database. */
export async function refreshCustomCountries(query) {
  const { rows } = await query('SELECT name_en, name_ar FROM countries ORDER BY name_en');
  setCustomCountries(rows);
}

/** Every known country as { en, ar, custom }. */
export function allCountries() {
  const builtin = COUNTRIES.map(([en, ar]) => ({ en, ar, custom: false }));
  const known = new Set(builtin.map((c) => c.en));
  return [...builtin, ...custom.filter(([en]) => !known.has(en)).map(([en, ar]) => ({ en, ar, custom: true }))];
}

/** Finds a known country (built-in or added) matching an English/Arabic name or alias. */
export function findCountry(input) {
  return lookup.get(normKey(input)) || null;
}

function normKey(s) {
  return String(s).trim().toLowerCase().replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ');
}

/** Returns { value, recognized } — recognized=false means keep the original text but flag it. */
export function normalizeCountry(input) {
  if (input === null || input === undefined || String(input).trim() === '') return { value: null, recognized: false };
  const hit = lookup.get(normKey(input));
  if (hit) return { value: hit, recognized: true };
  return { value: String(input).trim(), recognized: false };
}

export function countryAr(en) {
  const row = COUNTRIES.find((c) => c[0] === en) || custom.find((c) => c[0] === en);
  return row ? row[1] : en;
}
