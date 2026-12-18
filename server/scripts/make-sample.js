// Generates a sample attendee workbook with a few deliberate problems, for testing the import screen.
import ExcelJS from 'exceljs';

const out = process.argv[2] || 'sample-attendees.xlsx';
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('المشاركون');
ws.addRow(['الاسم', 'الاسم بالعربية', 'البريد الإلكتروني', 'رقم الجوال', 'الدولة', 'الجهة', 'المسمى الوظيفي', 'رقم العضوية', 'الفئة']);
const first = ['Ahmed', 'Mohammed', 'Fatima', 'Omar', 'Layla', 'Youssef', 'Mariam', 'Khaled', 'Noor', 'Hassan', 'Sara', 'Ali', 'Huda', 'Tariq', 'Rana'];
const firstAr = ['أحمد', 'محمد', 'فاطمة', 'عمر', 'ليلى', 'يوسف', 'مريم', 'خالد', 'نور', 'حسن', 'سارة', 'علي', 'هدى', 'طارق', 'رنا'];
const last = ['Al-Masri', 'Haddad', 'Khalil', 'Nasser', 'Saleh', 'Mansour', 'Darwish', 'Hamdan', 'Qasim', 'Barakat'];
const lastAr = ['المصري', 'حداد', 'خليل', 'ناصر', 'صالح', 'منصور', 'درويش', 'حمدان', 'قاسم', 'بركات'];
const countries = ['مصر', 'Jordan', 'KSA', 'الإمارات', 'Lebanon', 'Morocco', 'Iraq', 'Tunisia', 'Kuwait', 'Oman', 'Palestine', 'Sudan'];
const orgs = ['نقابة المهندسين', 'Engineers Association', 'Ministry of Public Works', 'Consulting Engineers Co.'];
for (let i = 0; i < 120; i++) {
  const f = i % first.length, l = Math.floor(i / first.length) % last.length;
  ws.addRow([
    `${first[f]} ${last[l]}`, `${firstAr[f]} ${lastAr[l]}`,
    `${first[f].toLowerCase()}.${last[l].toLowerCase().replace(/[^a-z]/g, '')}${i}@example.org`,
    `+9665${String(10000000 + i * 7919).slice(0, 8)}`, countries[i % countries.length], orgs[i % orgs.length],
    'Civil Engineer', `M-${2000 + i}`, i % 15 === 0 ? 'Speaker' : 'Delegate',
  ]);
}
// Problems: missing name, bad email, duplicate email, missing country, same name as row 2, unknown country, short phone.
ws.addRow(['', 'بدون اسم', 'noname@example.org', '', 'Egypt', '', '', '', '']);
ws.addRow(['Bad Email Person', '', 'bad-email@', '+201001234567', 'Egypt', '', '', '', '']);
ws.addRow(['Duplicate Email', '', 'ahmed.almasri0@example.org', '', 'Jordan', '', '', '', '']);
ws.addRow(['No Country Person', '', 'nocountry@example.org', '', '', '', '', '', '']);
ws.addRow(['Ahmed Al-Masri', '', 'a.masri.other@example.org', '', 'Egypt', '', '', '', '']);
ws.addRow(['Atlantis Visitor', '', 'atlantis@example.org', '123', 'Atlantis', '', '', '', '']);
await wb.xlsx.writeFile(out);
console.log(`Wrote ${out}`);
