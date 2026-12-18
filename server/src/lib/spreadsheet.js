import ExcelJS from 'exceljs';
import Papa from 'papaparse';

const MAX_ROWS = 20000;

function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.text !== undefined) return typeof v.text === 'object' ? cellText(v.text) : String(v.text);
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if (v.result !== undefined) return cellText(v.result);
    if (v.hyperlink) return String(v.hyperlink).replace(/^mailto:/i, '');
    return '';
  }
  return String(v);
}

/** Parses an uploaded .xlsx or .csv buffer into { headers, rows } where rows are objects keyed by header. */
export async function parseSpreadsheet(buffer, filename) {
  const lower = (filename || '').toLowerCase();
  let matrix;
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const parsed = Papa.parse(text, { skipEmptyLines: 'greedy' });
    matrix = parsed.data.map((r) => r.map((c) => String(c ?? '')));
  } else if (lower.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets.find((s) => s.actualRowCount > 0) || wb.worksheets[0];
    if (!ws) throw new Error('The workbook has no sheets');
    matrix = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = [];
      for (let c = 1; c <= ws.actualColumnCount || c <= row.cellCount; c++) values.push(cellText(row.getCell(c).value));
      matrix.push(values);
    });
  } else {
    throw new Error('Unsupported file type. Upload an .xlsx or .csv file.');
  }

  matrix = matrix.filter((r) => r.some((c) => String(c).trim() !== ''));
  if (matrix.length === 0) throw new Error('The file is empty');
  if (matrix.length - 1 > MAX_ROWS) throw new Error(`The file has more than ${MAX_ROWS} rows`);

  const rawHeaders = matrix[0].map((h, i) => String(h).trim() || `Column ${i + 1}`);
  const seen = {};
  const headers = rawHeaders.map((h) => {
    seen[h] = (seen[h] || 0) + 1;
    return seen[h] > 1 ? `${h} (${seen[h]})` : h;
  });
  const rows = matrix.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, String(r[i] ?? '').trim()])));
  return { headers, rows };
}
