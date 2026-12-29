import * as XLSX from 'xlsx';
import { parse as parseCsv } from 'csv-parse/sync';
import { getFileExtension } from './httpUtils.js';
import { decodeTextBuffer } from './csvEncoding.js';

function disambiguateHeaders(headers) {
  const counts = new Map();
  return headers.map((raw, idx) => {
    const base = String(raw ?? '').trim() || `column_${idx + 1}`;
    const key = base.toLowerCase();
    const seen = counts.get(key) || 0;
    counts.set(key, seen + 1);
    return seen === 0 ? base : `${base}_${seen + 1}`;
  });
}

/**
 * Loads tabular data from a Buffer (CSV, TSV, TXT, XLSX, XLS)
 * into an array of plain JavaScript objects: [ { [columnHeader]: value } ]
 *
 * @param {Buffer} buffer - File buffer
 * @param {string} [filename=''] - Original filename to help detect extension
 * @returns {Promise<Array<Record<string, string>>>}
 */
export async function loadTabularRecords(buffer, filename = '') {
  const ext = getFileExtension(filename);

  // 1. Try Excel parsing if extension is .xlsx, .xls, .xlsb, or .xlsm
  // Check magic bytes:
  // - OpenXML (.xlsx): 50 4B 03 04 (PK..)
  // - Compound Document / BIFF8 (.xls): D0 CF 11 E0 (magic ole header)
  const isExcelExt = ['xlsx', 'xls', 'xlsb', 'xlsm'].includes(ext);
  const isExcelMagic = buffer.length >= 4 && (
    (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) ||
    (buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0)
  );

  if (isExcelExt || isExcelMagic) {
    try {
      const wb = XLSX.read(buffer, { type: 'buffer' });
      const firstSheetName = wb.SheetNames[0];
      if (firstSheetName) {
        const sheet = wb.Sheets[firstSheetName];
        // Prevent scientific notation for large integers (e.g. ISBNs, barcodes, IDs >= 1e9)
        for (const cellAddress in sheet) {
          if (cellAddress[0] === '!') continue;
          const cell = sheet[cellAddress];
          if (cell && cell.t === 'n' && typeof cell.v === 'number') {
            if (Number.isInteger(cell.v) && Math.abs(cell.v) >= 1e9) {
              cell.w = BigInt(cell.v).toString();
            }
          }
        }
        // Read as 2D array and disambiguate duplicate headers consistently with CSV (_2, _3, ...)
        const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
        if (matrix && matrix.length > 1) {
          const rawHeader = Array.isArray(matrix[0]) ? matrix[0] : [];
          const headers = disambiguateHeaders(rawHeader);
          const rows = [];
          for (let r = 1; r < matrix.length; r += 1) {
            const cells = Array.isArray(matrix[r]) ? matrix[r] : [];
            const obj = {};
            let hasAnyValue = false;
            for (let c = 0; c < headers.length; c += 1) {
              const val = cells[c] == null ? '' : String(cells[c]);
              if (val.trim() !== '') hasAnyValue = true;
              obj[headers[c]] = val;
            }
            if (hasAnyValue) rows.push(obj);
          }
          if (rows.length > 0) {
            return rows;
          }
        }
      }
    } catch (excelErr) {
      // If loading as binary/xml Excel failed, fall through to text parsing below
      console.warn(`Excel load attempt failed (${excelErr.message}), falling back to text parsing.`);
    }
  }

  // 2. Text parsing (CSV, TSV, TXT, or text-fallback)
  // Auto-detects UTF-16LE BOM, UTF-8 (with/without BOM), and falls back to Windows-1252
  const text = decodeTextBuffer(buffer);

  // Detect delimiter from the first non-empty line
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return [];
  }

  const firstLine = lines[0];
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semicolonCount = (firstLine.match(/;/g) || []).length;

  let delimiter = ',';
  if (ext === 'tsv' || ext === 'tab' || (tabCount > commaCount && tabCount > semicolonCount)) {
    delimiter = '\t';
  } else if (semicolonCount > commaCount && semicolonCount > tabCount) {
    delimiter = ';';
  }

  const isTabDelimited = delimiter === '\t';

  try {
    return parseCsv(text, {
      delimiter,
      columns: disambiguateHeaders,
      skip_empty_lines: true,
      relax_column_count: true,
      relax_quotes: true,
      trim: false, // trim: true causes CSV_INVALID_CLOSING_QUOTE on unescaped quotes
      quote: isTabDelimited ? null : '"',
    });
  } catch (parseErr) {
    // If quote parsing failed, fallback to literal parsing with quote: null
    console.warn(`Initial CSV parse failed (${parseErr.message}), retrying with quote: null fallback.`);
    return parseCsv(text, {
      delimiter,
      columns: disambiguateHeaders,
      skip_empty_lines: true,
      relax_column_count: true,
      quote: null,
    });
  }
}
