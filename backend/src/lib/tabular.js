import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { parse as parseCsv } from 'csv-parse/sync';
import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { isControlTag } from './fieldFormat.js';
import { getFieldLabel, getSubfieldLabel } from './marcDictionary.js';

const VALUE_SEPARATOR = ' | ';

// Marks the optional label row so it can be reliably skipped when reading a
// grid back in, instead of being mistaken for a data row.
const LABEL_ROW_MARKER = '↳ field name (for reference only)';

function tagSortKey(tag) {
  if (tag === 'LDR') return -1;
  const n = parseInt(tag, 10);
  return Number.isNaN(n) ? 999 : n;
}

function columnKey(tag, code) {
  return code ? `${tag}$${code}` : tag;
}

function columnLabel(tag, code) {
  return (code ? getSubfieldLabel(tag, code) : getFieldLabel(tag)) || '';
}

const HEADER_PREFIX_RE = /^(LDR|[0-9A-Za-z]{3})(?:\$([0-9A-Za-z]))?/;

function parseColumnHeader(header) {
  const match = String(header).match(HEADER_PREFIX_RE);
  if (!match) return { tag: header, code: null };
  const [, tag, code] = match;
  return { tag, code: code || null };
}

function stringifyExcelCell(value) {
  if (value == null) return '';
  if (typeof value === 'number') {
    if (Number.isInteger(value) && Math.abs(value) >= 1e9) {
      return BigInt(value).toString();
    }
    return String(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => part?.text ?? '').join('');
    }
    if (value.text != null) {
      return String(value.text);
    }
    if (value.result !== undefined) {
      return value.result == null ? '' : stringifyExcelCell(value.result);
    }
    if (value.hyperlink != null) {
      return String(value.hyperlink);
    }
  }
  return String(value);
}

// Converts canonical records into a { header, labelRow, rows } grid, one row
// per record. Columns are one per control tag (LDR, 001-009), and one per
// (tag, subfield code) for data fields, sorted in MARC tag order.
export function recordsToGrid(records, { includeLabels = true } = {}) {
  const columns = new Map(); // key -> { tag, code }

  for (const record of records) {
    if (!columns.has('LDR')) columns.set('LDR', { tag: 'LDR', code: null });
    for (const field of record.fields) {
      if (isControlTag(field.tag)) {
        const key = columnKey(field.tag, null);
        if (!columns.has(key)) columns.set(key, { tag: field.tag, code: null });
      } else {
        for (const sf of field.subfields || []) {
          const key = columnKey(field.tag, sf.code);
          if (!columns.has(key)) columns.set(key, { tag: field.tag, code: sf.code });
        }
      }
    }
  }

  const orderedKeys = [...columns.keys()].sort((a, b) => {
    const colA = columns.get(a);
    const colB = columns.get(b);
    const tagDiff = tagSortKey(colA.tag) - tagSortKey(colB.tag);
    if (tagDiff !== 0) return tagDiff;
    return (colA.code || '').localeCompare(colB.code || '');
  });

  const rows = records.map((record) => {
    const values = new Map(); // key -> string[]

    const push = (key, value) => {
      if (!values.has(key)) values.set(key, []);
      values.get(key).push(value);
    };

    push('LDR', record.leader || '');
    for (const field of record.fields) {
      if (isControlTag(field.tag)) {
        push(columnKey(field.tag, null), field.value ?? '');
      } else {
        for (const sf of field.subfields || []) {
          push(columnKey(field.tag, sf.code), sf.value);
        }
      }
    }

    return orderedKeys.map((key) => (values.get(key) || []).join(VALUE_SEPARATOR));
  });

  const header = [...orderedKeys];
  const labelRow = includeLabels
    ? orderedKeys.map((key, i) => {
        if (i === 0) return LABEL_ROW_MARKER;
        const { tag, code } = columns.get(key);
        return columnLabel(tag, code);
      })
    : null;

  return { header, labelRow, rows };
}

// Converts a { header, rows } grid back into canonical records.
export function gridToRecords({ header, rows }) {
  const columns = header.map((key) => parseColumnHeader(key));

  return rows.map((row) => {
    const record = { leader: '', fields: [] };
    const byTag = new Map(); // tag -> { code -> string[] }

    columns.forEach((col, colIndex) => {
      const cell = row[colIndex];
      if (cell === undefined || cell === null || cell === '') return;
      const values = String(cell).split(VALUE_SEPARATOR);

      if (col.tag === 'LDR') {
        record.leader = values[0] || '';
        return;
      }
      if (!byTag.has(col.tag)) byTag.set(col.tag, new Map());
      byTag.get(col.tag).set(col.code, values);
    });

    const tags = [...byTag.keys()].sort((a, b) => tagSortKey(a) - tagSortKey(b));
    for (const tag of tags) {
      const codeMap = byTag.get(tag);
      if (isControlTag(tag)) {
        for (const value of codeMap.get(null) || []) {
          record.fields.push({ tag, value });
        }
        continue;
      }

      const occurrenceCount = Math.max(...[...codeMap.values()].map((v) => v.length));
      for (let i = 0; i < occurrenceCount; i++) {
        const subfields = [];
        for (const [code, values] of codeMap.entries()) {
          if (values[i] !== undefined) subfields.push({ code, value: values[i] });
        }
        if (subfields.length > 0) {
          record.fields.push({ tag, ind1: ' ', ind2: ' ', subfields });
        }
      }
    }

    return record;
  });
}

function stripLabelRow(rows) {
  if (rows.length > 0 && rows[0][0] === LABEL_ROW_MARKER) {
    return rows.slice(1);
  }
  return rows;
}

export function gridToCsv({ header, labelRow, rows }) {
  const allRows = [header, ...(labelRow ? [labelRow] : []), ...rows];
  return stringifyCsv(allRows, { record_delimiter: '\r\n' });
}

export function csvToGrid(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter =
    tabCount > commaCount && tabCount > semiCount
      ? '\t'
      : semiCount > commaCount && semiCount > tabCount
        ? ';'
        : ',';

  let rows;
  try {
    rows = parseCsv(clean, {
      delimiter,
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: true,
      quote: delimiter === '\t' ? null : '"',
    });
  } catch {
    rows = parseCsv(clean, {
      delimiter,
      relax_column_count: true,
      skip_empty_lines: true,
      quote: null,
    });
  }
  const [header, ...rest] = rows;
  return { header: header || [], rows: stripLabelRow(rest) };
}

export async function gridToXlsx({ header, labelRow, rows }) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('MARC Records');
  sheet.addRow(header);
  if (labelRow) sheet.addRow(labelRow);
  for (const row of rows) sheet.addRow(row);

  sheet.getRow(1).font = { bold: true };
  if (labelRow) {
    sheet.getRow(2).font = { italic: true, color: { argb: 'FF6B7280' } };
  }
  sheet.views = [{ state: 'frozen', ySplit: labelRow ? 2 : 1 }];

  sheet.columns.forEach((col) => {
    col.width = 24;
    col.alignment = { wrapText: true, vertical: 'top' };
    // Force text format so tag-like values (e.g. "001", "020") keep
    // leading zeros instead of being reinterpreted as numbers by Excel.
    col.numFmt = '@';
  });
  return workbook.xlsx.writeBuffer();
}

function readLegacyXlsToGrid(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return { header: [], rows: [] };
  const sheet = wb.Sheets[firstSheetName];
  for (const cellAddress in sheet) {
    if (cellAddress[0] === '!') continue;
    const cell = sheet[cellAddress];
    if (cell && cell.t === 'n' && typeof cell.v === 'number') {
      if (Number.isInteger(cell.v) && Math.abs(cell.v) >= 1e9) {
        cell.w = BigInt(cell.v).toString();
      }
    }
  }
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
  const normalized = rows.map((row) => (Array.isArray(row) ? row.map((v) => (v == null ? '' : String(v))) : []));
  const [header, ...rest] = normalized;
  return { header: header || [], rows: stripLabelRow(rest) };
}

export async function xlsxToGrid(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);

  // BIFF8 legacy binary .xls magic header (D0 CF 11 E0) is not supported by ExcelJS
  const isLegacyBiff8 =
    buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;

  if (isLegacyBiff8) {
    return readLegacyXlsToGrid(buf);
  }

  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buf);
    const sheet = workbook.worksheets[0];
    if (!sheet) return { header: [], rows: [] };

    const rows = [];
    const maxCols = Math.max(sheet.columnCount || 0, 1);
    sheet.eachRow((row) => {
      const colLimit = Math.max(maxCols, row.cellCount || 0);
      const dense = [];
      for (let c = 1; c <= colLimit; c += 1) {
        dense.push(stringifyExcelCell(row.getCell(c).value));
      }
      // Trim trailing empty cells beyond header width when reading first row
      while (rows.length === 0 && dense.length > 0 && dense[dense.length - 1] === '') {
        dense.pop();
      }
      rows.push(dense);
    });
    const [header, ...rest] = rows;
    return { header: header || [], rows: stripLabelRow(rest) };
  } catch (err) {
    // Fallback to SheetJS for legacy/non-standard Excel files saved with .xlsx extension
    try {
      return readLegacyXlsToGrid(buf);
    } catch {
      throw err;
    }
  }
}
