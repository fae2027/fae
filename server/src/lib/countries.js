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

const lookup = new Map();
for (const [en, ar, aliases] of COUNTRIES) {
  for (const k of [en, ar, ...aliases]) lookup.set(normKey(k), en);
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
  const row = COUNTRIES.find((c) => c[0] === en);
  return row ? row[1] : en;
}
