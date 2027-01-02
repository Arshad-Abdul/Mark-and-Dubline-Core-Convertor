import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { parse as parseCsv } from 'csv-parse/sync';
import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { isControlTag } from './fieldFormat.js';
import { getFieldLabel, getSubfieldLabel } from './marcDictionary.js';
import { clipExcelCell, sanitizeCsvMatrix } from './csvEncoding.js';

const VALUE_SEPARATOR = ' | ';
const MAX_REPEAT_COLUMNS = 50;

function escapePipeSeparator(val) {
  return String(val ?? '').replace(/ \| /g, ' \\| ');
}

function splitPipeSeparator(cell) {
  const str = String(cell ?? '');
  if (!str.includes(' | ')) return [str.replace(/ \\\| /g, ' | ')];
  const SENTINEL = '\u0000ESC_PIPE\u0000';
  return str
    .replace(/ \\\| /g, SENTINEL)
    .split(VALUE_SEPARATOR)
    .map((part) => part.replaceAll(SENTINEL, ' | '));
}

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
  if (code === 'ind') return `${getFieldLabel(tag) || tag} — Indicators`;
  return (code ? getSubfieldLabel(tag, code) : getFieldLabel(tag)) || '';
}

// Supports ONLY true MARC column headers (anchored so "Author a" / "Box 1" never match):
//   LDR
//   001, 008, 001_2, 001 (2)
//   952$a, 952$ind, 952$a_2, 952$a (2)
//   952#2$a, 952#2$ind
//   952 a, 952 p, 952 p_2 (space instead of $)
const HEADER_PREFIX_RE =
  /^(LDR|\d{3})(?:#(\d+))?(?:(?:\$(ind|[0-9A-Za-z]))|(?:\s+([0-9A-Za-z])))?(?:\s*(?:_\d+|\(\d+\)|(?:copy|item)\s*#?\d+))?$/;

function parseColumnHeader(header) {
  const clean = String(header || '').trim();
  const match = clean.match(HEADER_PREFIX_RE);
  if (!match) return { tag: clean, code: null, explicitGroup: null };
  const [, tag, groupNum, dollarCode, spaceCode] = match;
  return {
    tag,
    code: dollarCode || spaceCode || null,
    explicitGroup: groupNum ? Math.max(1, parseInt(groupNum, 10)) : null,
  };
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
// per record.
// - Default (`repeatColumns: false`): one column per (tag, subfield code), joining
//   repeatable occurrences with ` | ` (with empty-slot padding for lossless alignment).
// - Repeated-column mode (`repeatColumns: true`): expands each repeatable tag into
//   repeated occurrence blocks across columns (e.g. `952$a..$z` for item #1, then
//   `952$a..$z` for item #2, etc.) matching Koha / librarian spreadsheet conventions.
export function recordsToGrid(
  records,
  { includeLabels = true, includeIndicators = false, repeatColumns = false } = {},
) {
  if (repeatColumns) {
    return recordsToRepeatedColumnGrid(records, { includeLabels, includeIndicators });
  }

  const columns = new Map(); // key -> { tag, code }

  for (const record of records) {
    if (!columns.has('LDR')) columns.set('LDR', { tag: 'LDR', code: null });
    for (const field of record.fields) {
      if (isControlTag(field.tag)) {
        const key = columnKey(field.tag, null);
        if (!columns.has(key)) columns.set(key, { tag: field.tag, code: null });
      } else {
        if (includeIndicators) {
          const indKey = columnKey(field.tag, 'ind');
          if (!columns.has(indKey)) columns.set(indKey, { tag: field.tag, code: 'ind' });
        }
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
    if (colA.code === 'ind' && colB.code !== 'ind') return -1;
    if (colB.code === 'ind' && colA.code !== 'ind') return 1;
    return (colA.code || '').localeCompare(colB.code || '');
  });

  const rows = records.map((record) => {
    const values = new Map(); // key -> string[]

    const push = (key, value) => {
      if (!values.has(key)) values.set(key, []);
      values.get(key).push(value);
    };

    push('LDR', record.leader || '');

    // Group datafields by tag to preserve exact occurrence slot alignment across repeatable fields
    const dataFieldsByTag = new Map();
    for (const field of record.fields) {
      if (isControlTag(field.tag)) {
        push(columnKey(field.tag, null), escapePipeSeparator(field.value ?? ''));
      } else {
        if (!dataFieldsByTag.has(field.tag)) dataFieldsByTag.set(field.tag, []);
        dataFieldsByTag.get(field.tag).push(field);
      }
    }

    for (const [tag, occs] of dataFieldsByTag.entries()) {
      if (includeIndicators) {
        const indKey = columnKey(tag, 'ind');
        for (const field of occs) {
          const i1 = !field.ind1 || field.ind1 === ' ' ? '\\' : field.ind1;
          const i2 = !field.ind2 || field.ind2 === ' ' ? '\\' : field.ind2;
          push(indKey, `${i1}${i2}`);
        }
      }

      // Collect all subfield codes present in any occurrence of this tag on this record
      const tagSubCodes = new Set();
      for (const field of occs) {
        for (const sf of field.subfields || []) tagSubCodes.add(sf.code);
      }

      if (occs.length === 1) {
        for (const code of tagSubCodes) {
          const matched = (occs[0].subfields || []).filter((sf) => sf.code === code);
          if (matched.length > 0) {
            push(
              columnKey(tag, code),
              matched.map((sf) => escapePipeSeparator(sf.value ?? '')).join(' ; '),
            );
          }
        }
      } else {
        // Pad missing subfield occurrences with '' so occurrence index i aligns across all columns of this tag
        for (const code of tagSubCodes) {
          const key = columnKey(tag, code);
          const slots = occs.map((field) => {
            const matched = (field.subfields || []).filter((sf) => sf.code === code);
            return matched.length > 0
              ? matched.map((sf) => escapePipeSeparator(sf.value ?? '')).join(' ; ')
              : '';
          });
          // Trim trailing empty slots so `650$x` on occurrence 0 only doesn't add unnecessary trailing separators
          while (slots.length > 0 && slots[slots.length - 1] === '') {
            slots.pop();
          }
          if (slots.length > 0) {
            values.set(key, slots);
          }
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

function recordsToRepeatedColumnGrid(records, { includeLabels = true, includeIndicators = false } = {}) {
  // Pass 1: discover all tags, their subfield code sets, and max occurrence count across records
  const tagMeta = new Map(); // tag -> { isControl, maxOcc, subCodes: Set<string> }

  for (const record of records) {
    const occCounts = new Map();
    for (const field of record.fields || []) {
      const tag = field.tag;
      const control = isControlTag(tag);
      if (!tagMeta.has(tag)) {
        tagMeta.set(tag, { isControl: control, maxOcc: 0, subCodes: new Set() });
      }
      const meta = tagMeta.get(tag);
      const nextCount = (occCounts.get(tag) || 0) + 1;
      occCounts.set(tag, nextCount);
      if (nextCount > meta.maxOcc) {
        meta.maxOcc = Math.min(nextCount, MAX_REPEAT_COLUMNS);
      }
      if (!control) {
        for (const sf of field.subfields || []) {
          meta.subCodes.add(sf.code);
        }
      }
    }
  }

  const orderedTags = [...tagMeta.keys()].sort((a, b) => tagSortKey(a) - tagSortKey(b));

  // Build column specifications grouped cleanly by occurrence block:
  // e.g. 952$a, 952$b, ..., 952$z (Item #1), then 952$a, 952$b, ..., 952$z (Item #2)
  const colSpecs = [{ tag: 'LDR', code: null, occIdx: 0, isRepeatable: false }];
  for (const tag of orderedTags) {
    const meta = tagMeta.get(tag);
    const maxOcc = Math.max(1, meta.maxOcc);
    const isRepeatable = maxOcc > 1;

    if (meta.isControl) {
      for (let occIdx = 0; occIdx < maxOcc; occIdx += 1) {
        colSpecs.push({ tag, code: null, occIdx, isRepeatable });
      }
    } else {
      const sortedCodes = [...meta.subCodes].sort((a, b) => a.localeCompare(b));
      for (let occIdx = 0; occIdx < maxOcc; occIdx += 1) {
        if (includeIndicators) {
          colSpecs.push({ tag, code: 'ind', occIdx, isRepeatable });
        }
        for (const code of sortedCodes) {
          colSpecs.push({ tag, code, occIdx, isRepeatable });
        }
      }
    }
  }

  const header = colSpecs.map((spec) => columnKey(spec.tag, spec.code));
  const labelRow = includeLabels
    ? colSpecs.map((spec, idx) => {
        if (idx === 0) return LABEL_ROW_MARKER;
        const base = columnLabel(spec.tag, spec.code);
        if (!spec.isRepeatable) return base;
        return base ? `${base} (#${spec.occIdx + 1})` : `${spec.tag} (#${spec.occIdx + 1})`;
      })
    : null;

  const rows = records.map((record) => {
    const byTag = new Map();
    for (const field of record.fields || []) {
      if (!byTag.has(field.tag)) byTag.set(field.tag, []);
      byTag.get(field.tag).push(field);
    }

    return colSpecs.map((spec) => {
      if (spec.tag === 'LDR') return record.leader || '';
      const occs = byTag.get(spec.tag) || [];
      if (spec.occIdx >= occs.length) return '';

      const isOverflowSlot =
        spec.occIdx === MAX_REPEAT_COLUMNS - 1 && occs.length > MAX_REPEAT_COLUMNS;

      if (isControlTag(spec.tag)) {
        if (isOverflowSlot) {
          return occs
            .slice(spec.occIdx)
            .map((f) => escapePipeSeparator(f.value ?? ''))
            .join(VALUE_SEPARATOR);
        }
        return escapePipeSeparator(occs[spec.occIdx]?.value ?? '');
      }

      const formatOne = (field) => {
        if (spec.code === 'ind') {
          const i1 = !field.ind1 || field.ind1 === ' ' ? '\\' : field.ind1;
          const i2 = !field.ind2 || field.ind2 === ' ' ? '\\' : field.ind2;
          return `${i1}${i2}`;
        }
        const matched = (field.subfields || []).filter((sf) => sf.code === spec.code);
        return matched.length > 0
          ? escapePipeSeparator(matched.map((sf) => sf.value ?? '').join(' ; '))
          : '';
      };

      if (isOverflowSlot) {
        return occs.slice(spec.occIdx).map(formatOne).join(VALUE_SEPARATOR);
      }
      return formatOne(occs[spec.occIdx]);
    });
  });

  return { header, labelRow, rows };
}

// Converts a { header, rows } grid back into canonical records.
// Supports BOTH:
//   1. Single-column joined format (`952$a` = `MAIN | MAIN`, `952$p` = `ACC001 | ACC002`)
//   2. Repeated-column item/field blocks (`952$a..$z`, `952$a..$z` or `952#2$a`, `952$a_2`, `952 a`)
// Grouping is resolved at the header level so blank cells in Item #2 never merge into Item #1.
export function gridToRecords({ header, rows }) {
  const columns = header.map((key) => parseColumnHeader(key));

  let ldrColIndex = -1;
  const controlColsByTag = new Map(); // tag -> number[] (column indices)
  const dataGroupsByTag = new Map(); // tag -> Array<{ seenCodes: Set<string>, cols: Array<{ colIndex, code }> }>

  columns.forEach((col, colIndex) => {
    if (!col.tag) return;
    if (col.tag === 'LDR') {
      if (ldrColIndex === -1) ldrColIndex = colIndex;
      return;
    }
    if (isControlTag(col.tag)) {
      if (!controlColsByTag.has(col.tag)) controlColsByTag.set(col.tag, []);
      controlColsByTag.get(col.tag).push(colIndex);
      return;
    }
    if (!col.code) return;

    if (!dataGroupsByTag.has(col.tag)) dataGroupsByTag.set(col.tag, []);
    const groups = dataGroupsByTag.get(col.tag);

    let targetGroup;
    if (col.explicitGroup !== null) {
      const idx = col.explicitGroup - 1;
      while (groups.length <= idx) {
        groups.push({ seenCodes: new Set(), cols: [] });
      }
      targetGroup = groups[idx];
    } else {
      const lastGroup = groups[groups.length - 1];
      if (!lastGroup || lastGroup.seenCodes.has(col.code)) {
        targetGroup = { seenCodes: new Set(), cols: [] };
        groups.push(targetGroup);
      } else {
        targetGroup = lastGroup;
      }
    }

    targetGroup.seenCodes.add(col.code);
    targetGroup.cols.push({ colIndex, code: col.code });
  });

  const orderedTags = [
    ...new Set([...controlColsByTag.keys(), ...dataGroupsByTag.keys()]),
  ].sort((a, b) => tagSortKey(a) - tagSortKey(b));

  return rows.map((row) => {
    const record = { leader: '', fields: [] };

    if (ldrColIndex !== -1) {
      const rawLdr = row[ldrColIndex];
      if (rawLdr !== undefined && rawLdr !== null && rawLdr !== '') {
        record.leader = String(rawLdr).split(VALUE_SEPARATOR)[0] || '';
      }
    }

    for (const tag of orderedTags) {
      if (isControlTag(tag)) {
        const colIndices = controlColsByTag.get(tag) || [];
        for (const colIndex of colIndices) {
          const cell = row[colIndex];
          if (cell === undefined || cell === null || cell === '') continue;
          for (const value of splitPipeSeparator(cell)) {
            if (value !== '') record.fields.push({ tag, value });
          }
        }
        continue;
      }

      const groups = dataGroupsByTag.get(tag) || [];
      for (const group of groups) {
        const codeValues = new Map(); // code -> string[]
        for (const { colIndex, code } of group.cols) {
          const cell = row[colIndex];
          if (cell === undefined || cell === null || cell === '') continue;
          codeValues.set(code, splitPipeSeparator(cell));
        }
        if (codeValues.size === 0) continue;

        const indSlots = codeValues.get('ind') || [];
        const subfieldEntries = [...codeValues.entries()].filter(([code]) => code !== 'ind');
        const occurrenceCount = Math.max(0, ...subfieldEntries.map(([, v]) => v.length));

        for (let i = 0; i < occurrenceCount; i += 1) {
          const subfields = [];
          for (const [code, values] of subfieldEntries) {
            if (values[i] !== undefined && values[i] !== '') {
              subfields.push({ code, value: values[i] });
            }
          }
          if (subfields.length > 0) {
            const rawInd = indSlots[i] || '  ';
            const ind1 = !rawInd[0] || rawInd[0] === '\\' ? ' ' : rawInd[0];
            const ind2 = !rawInd[1] || rawInd[1] === '\\' ? ' ' : rawInd[1];
            record.fields.push({ tag, ind1, ind2, subfields });
          }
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
  const allRows = sanitizeCsvMatrix([header, ...(labelRow ? [labelRow] : []), ...rows]);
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
      quote: '"',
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
  sheet.addRow(header.map(clipExcelCell));
  if (labelRow) sheet.addRow(labelRow.map(clipExcelCell));
  for (const row of rows) sheet.addRow(row.map(clipExcelCell));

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
