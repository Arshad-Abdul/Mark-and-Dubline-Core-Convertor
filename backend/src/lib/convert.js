import { parseMarcBinary, writeMarcBinary } from './marcBinary.js';
import { parseMarcMnemonic, writeMarcMnemonic } from './marcMnemonic.js';
import { parseMarcXml, writeMarcXml } from './marcXml.js';
import { recordsToGrid, gridToRecords, gridToCsv, csvToGrid, gridToXlsx, xlsxToGrid } from './tabular.js';
import { validateRecords } from './validate.js';
import { assertRecordLimit, getFileExtension, MAX_RECORDS, MAX_XLSX_RECORDS } from './httpUtils.js';
import { decodeTextBuffer, encodeCsvBuffer } from './csvEncoding.js';
import { getFieldLabel } from './marcDictionary.js';
import { applyMarcOperations } from './marcOperations.js';

export const SUPPORTED_FORMATS = ['mrc', 'mrk', 'csv', 'xlsx', 'marcxml'];

export async function parseInput(buffer, format) {
  let records;
  switch (format) {
    case 'mrc':
      records = parseMarcBinary(buffer);
      break;
    case 'mrk':
      records = parseMarcMnemonic(decodeTextBuffer(buffer));
      break;
    case 'marcxml':
      records = parseMarcXml(decodeTextBuffer(buffer));
      break;
    case 'csv':
      records = gridToRecords(csvToGrid(decodeTextBuffer(buffer)));
      break;
    case 'xlsx':
      records = gridToRecords(await xlsxToGrid(buffer));
      break;
    default:
      throw new Error(`Unsupported input format: ${format}`);
  }
  if (!records || records.length === 0) {
    const err = new Error(
      `No valid MARC21 records found in this .${format === 'marcxml' ? 'xml' : format} file. Check that the file is not empty and matches its format.`,
    );
    err.status = 400;
    throw err;
  }
  assertRecordLimit(records.length, { max: MAX_RECORDS });
  return records;
}

export async function writeOutput(records, format, options = {}) {
  switch (format) {
    case 'mrc':
      return writeMarcBinary(records);
    case 'mrk':
      return Buffer.from(writeMarcMnemonic(records), 'utf-8');
    case 'marcxml':
      return Buffer.from(writeMarcXml(records), 'utf-8');
    case 'csv':
      return encodeCsvBuffer(
        gridToCsv(recordsToGrid(records, options)),
        options.csvEncoding || 'utf8-bom',
      );
    case 'xlsx':
      assertRecordLimit(records.length, { max: MAX_XLSX_RECORDS, formatLabel: 'Excel (.xlsx)' });
      return Buffer.from(await gridToXlsx(recordsToGrid(records, options)));
    default:
      throw new Error(`Unsupported output format: ${format}`);
  }
}

const EXTENSION_TO_FORMAT = { xls: 'xlsx', xml: 'marcxml' };

export function detectFormatFromFilename(filename) {
  const ext = getFileExtension(filename);
  if (!ext) return null;
  if (EXTENSION_TO_FORMAT[ext]) return EXTENSION_TO_FORMAT[ext];
  if (SUPPORTED_FORMATS.includes(ext)) return ext;
  return null;
}

export function listTags(records) {
  const tags = new Map(); // tag -> count

  for (const record of records) {
    for (const field of record.fields) {
      tags.set(field.tag, (tags.get(field.tag) || 0) + 1);
    }
  }

  return [...tags.entries()]
    .sort((a, b) => {
      const na = parseInt(a[0], 10);
      const nb = parseInt(b[0], 10);
      return (Number.isNaN(na) ? 999 : na) - (Number.isNaN(nb) ? 999 : nb);
    })
    .map(([tag, count]) => ({ tag, count, label: getFieldLabel(tag) || '' }));
}

// Keeps only the given tags on every record (LDR/leader is always kept).
// `includeTags` of null/undefined means "keep everything".
export function filterFields(records, includeTags) {
  if (!includeTags || includeTags.length === 0) return records;
  const allowed = new Set(includeTags);
  return records.map((record) => ({
    ...record,
    fields: record.fields.filter((field) => allowed.has(field.tag)),
  }));
}

export async function convert(buffer, inputFormat, outputFormat, options = {}) {
  let records = await parseInput(buffer, inputFormat);
  if ((Array.isArray(options.operations) && options.operations.length > 0) || (options.recordEdits && Object.keys(options.recordEdits).length > 0)) {
    const applied = applyMarcOperations(records, options.operations || [], options.recordEdits || {});
    records = applied.records;
  }
  if (records.length === 0) {
    const err = new Error('No records remain to export (all records were deleted or filtered out). Restore at least one record before exporting.');
    err.status = 400;
    throw err;
  }
  if (options.filterQuery && String(options.filterQuery).trim()) {
    const q = String(options.filterQuery).trim().toLowerCase();
    records = records.filter((rec, idx) => {
      if (String(idx + 1) === q) return true;
      return writeMarcMnemonic([rec]).toLowerCase().includes(q);
    });
    if (records.length === 0) {
      const err = new Error(`No records match filter "${options.filterQuery}".`);
      err.status = 400;
      throw err;
    }
  }
  const warnings = validateRecords(records);
  records = filterFields(records, options.includeTags);
  const output = await writeOutput(records, outputFormat, options);
  return { output, recordCount: records.length, warnings };
}
