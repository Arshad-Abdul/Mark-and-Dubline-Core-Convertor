import ExcelJS from 'exceljs';
import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { clipExcelCell, encodeCsvBuffer, getCsvContentType, sanitizeCsvMatrix } from './csvEncoding.js';
import { MAX_XLSX_RECORDS } from './httpUtils.js';

export const KOHA_952_SUBFIELD_ORDER = [
  'a', 'b', 'c', 'd', 'e', 'g', 'h', 'o', 'p', 't', 'u', 'v', 'x', 'y', 'z', '2', '7', '8',
];

const ORDER_RANK = new Map(KOHA_952_SUBFIELD_ORDER.map((c, idx) => [c, idx]));

export function sortKoha952Subfields(subfields) {
  return [...subfields].sort((a, b) => {
    const ra = ORDER_RANK.has(a.code) ? ORDER_RANK.get(a.code) : 100;
    const rb = ORDER_RANK.has(b.code) ? ORDER_RANK.get(b.code) : 100;
    if (ra !== rb) return ra - rb;
    return String(a.code).localeCompare(String(b.code));
  });
}

export function extractPriceFrom020c(record) {
  const fields = record?.fields || [];
  for (const f of fields) {
    if (f.tag === '020' && Array.isArray(f.subfields)) {
      const raw = f.subfields.find((s) => s.code === 'c')?.value || '';
      if (!raw || /no\s*price|free/i.test(raw)) continue;
      // Match Western (1,250.00) or Indian (1,25,000.00) comma-grouped numbers FIRST (requiring ≥1 comma),
      // then full ungrouped numbers (1250.00 / 25000) so prices >= 1000 are NEVER truncated to 3 digits!
      const m = raw.match(/(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/);
      if (m) return m[1].replace(/,/g, '');
    }
  }
  for (const f of fields) {
    if (f.tag === '365' && Array.isArray(f.subfields)) {
      const raw = f.subfields.find((s) => s.code === 'b')?.value || '';
      const m = raw.match(/(\d+(?:\.\d{1,2})?)/);
      if (m) return m[1];
    }
  }
  return '';
}

export function extractUrlFrom856u(record) {
  const fields = record?.fields || [];
  for (const f of fields) {
    if (f.tag === '856' && Array.isArray(f.subfields)) {
      const raw = f.subfields.find((s) => s.code === 'u')?.value?.trim() || '';
      if (raw) return raw;
    }
  }
  return '';
}

export function extractBarcodeSourceField(record, sourceField = '001') {
  const fields = record?.fields || [];
  if (sourceField === '001') {
    return String(fields.find((f) => f.tag === '001')?.value || '').trim();
  }
  if (sourceField === '020a') {
    for (const f of fields) {
      if (f.tag !== '020' || !Array.isArray(f.subfields)) continue;
      const raw = f.subfields.find((s) => s.code === 'a')?.value || '';
      const m = raw.match(/(97[89][\d-]{10,14}|\d[\d-]{8,12}[\dXx])/);
      if (m) return m[1].replace(/[^0-9Xx]/g, '').toUpperCase();
    }
    return '';
  }
  if (sourceField === '024a') {
    const f = fields.find((x) => x.tag === '024' && Array.isArray(x.subfields));
    return String(f?.subfields?.find((s) => s.code === 'a')?.value || '').trim();
  }
  return '';
}

/**
 * Parses a barcode string like "IITH-0412", "ACC00042", or "10050" into its prefix,
 * numeric counter, zero-padding width, and suffix so the UI can offer 1-click
 * "Continue after highest barcode".
 */
export function parseBarcodePattern(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return null;
  // Ignore explicit trailing copy suffix like "-C1" or "_C2" (never strip letters inside "ACC123")
  const withoutCopy = clean.replace(/[-_][Cc]\d{1,3}$/, '');
  const target = /\d/.test(withoutCopy) ? withoutCopy : clean;
  const m = target.match(/^(.*?)(\d+)([^0-9]*)$/);
  if (!m) return null;
  const [, prefix, digitsStr, suffix] = m;
  const num = parseInt(digitsStr, 10);
  if (!Number.isSafeInteger(num) || num < 0) return null;
  const padDigits = digitsStr.length > 1 && digitsStr.startsWith('0') ? digitsStr.length : 0;
  return {
    raw: clean,
    prefix,
    number: num,
    padDigits,
    nextNumber: num + 1,
    suffix,
  };
}

export function formatSequentialBarcode(
  counter,
  { prefix = '', suffix = '', padDigits = 0 } = {},
) {
  const pad = Math.max(0, Math.min(12, parseInt(String(padDigits || 0), 10) || 0));
  const numStr = pad > 0 ? String(counter).padStart(pad, '0') : String(counter);
  return `${prefix}${numStr}${suffix}`;
}

/**
 * Computes comprehensive Koha 952 holdings analytics across all bibliographic records:
 * total bibs vs total items, bibs with/missing 952, multi-item bibs, missing barcodes,
 * duplicate barcode collisions, and highest existing barcode pattern.
 */
export function analyzeKohaHoldings(records) {
  const totalBibs = records.length;
  let totalItems = 0;
  let bibsWith952 = 0;
  let bibsMissing952 = 0;
  let multiItemBibs = 0;
  let itemsWithBarcode = 0;
  let itemsMissingBarcode = 0;
  let bibsMissingBarcode = 0;

  const barcodeOccurrences = new Map(); // normalizedLower -> { display, recordIndices: number[] }
  let highestBarcode = null;

  records.forEach((rec, bibIdx) => {
    const f952s = (rec.fields || []).filter((f) => f.tag === '952' && Array.isArray(f.subfields));
    if (f952s.length === 0) {
      bibsMissing952 += 1;
      return;
    }
    bibsWith952 += 1;
    totalItems += f952s.length;
    if (f952s.length > 1) multiItemBibs += 1;

    let bibHasMissingP = false;
    for (const f of f952s) {
      const pVal = String(f.subfields.find((s) => s.code === 'p')?.value || '').trim();
      if (!pVal) {
        itemsMissingBarcode += 1;
        bibHasMissingP = true;
      } else {
        itemsWithBarcode += 1;
        const key = pVal.toLowerCase();
        if (!barcodeOccurrences.has(key)) {
          barcodeOccurrences.set(key, { barcode: pVal, recordIndices: [] });
        }
        barcodeOccurrences.get(key).recordIndices.push(bibIdx);

        const parsed = parseBarcodePattern(pVal);
        if (parsed && (!highestBarcode || parsed.number > highestBarcode.number)) {
          highestBarcode = parsed;
        }
      }
    }
    if (bibHasMissingP) bibsMissingBarcode += 1;
  });

  const duplicateBarcodes = [];
  const duplicateBarcodeKeys = new Set();
  let duplicateBarcodesCount = 0;
  let duplicateBarcodeRowsCount = 0;

  for (const [key, entry] of barcodeOccurrences.entries()) {
    if (entry.recordIndices.length > 1) {
      duplicateBarcodeKeys.add(key);
      duplicateBarcodesCount += entry.recordIndices.length - 1;
      duplicateBarcodeRowsCount += entry.recordIndices.length;
      if (duplicateBarcodes.length < 50) {
        duplicateBarcodes.push({
          barcode: entry.barcode,
          count: entry.recordIndices.length,
          recordIndices: Array.from(new Set(entry.recordIndices)).slice(0, 20),
        });
      }
    }
  }

  return {
    summary: {
      totalBibs,
      totalItems,
      bibsWith952,
      bibsMissing952,
      multiItemBibs,
      itemsWithBarcode,
      itemsMissingBarcode,
      bibsMissingBarcode,
      duplicateBarcodesCount,
      duplicateBarcodeRowsCount,
      duplicateBarcodes,
      highestBarcode,
    },
    duplicateBarcodeKeys,
  };
}

function getRecordTitleAndIsbn(rec) {
  const fields = rec.fields || [];
  const f245 = fields.find((f) => f.tag === '245' && Array.isArray(f.subfields));
  const titleA = f245?.subfields?.find((s) => s.code === 'a')?.value || '';
  const titleB = f245?.subfields?.find((s) => s.code === 'b')?.value || '';
  const title = [titleA, titleB]
    .map((s) => s.replace(/\s*[:/=;,]\s*$/, '').trim())
    .filter(Boolean)
    .join(': ')
    .slice(0, 160);
  const f020 = fields.find((f) => f.tag === '020' && Array.isArray(f.subfields));
  const isbnRaw = f020?.subfields?.find((s) => s.code === 'a')?.value || '';
  const isbnMatch = isbnRaw.match(/(97[89][\d-]{10,14}|\d[\d-]{8,12}[\dXx])/);
  return {
    title: title || '(Untitled record)',
    isbn: isbnMatch ? isbnMatch[1] : '',
  };
}

const KNOWN_REGISTER_CODES = new Set(['a', 'b', 'c', 'd', 'e', 'g', 'o', 'p', 't', 'u', 'v', 'x', 'y', 'z', '2', '7', '8']);

/**
 * Extracts flat item-level Holdings Register rows (1 row per =952 item, or 1 row per
 * bib missing 952 when filter === 'missing952') with search & pagination.
 */
export function buildHoldingsRegister(
  records,
  origIndices = null,
  { filter = 'all', query = '', offset = 0, limit = 100 } = {},
) {
  const { summary, duplicateBarcodeKeys } = analyzeKohaHoldings(records);
  const q = String(query || '').trim().toLowerCase();
  const rows = [];

  records.forEach((rec, bibIdx) => {
    const origIdx = origIndices ? origIndices[bibIdx] : bibIdx;
    const f952s = (rec.fields || []).filter((f) => f.tag === '952' && Array.isArray(f.subfields));
    const { title, isbn } = getRecordTitleAndIsbn(rec);

    if (filter === 'missing952') {
      if (f952s.length > 0) return;
      const row = {
        bibIndex: bibIdx,
        origIndex: origIdx,
        itemOccurrence: 0,
        itemsInBib: 0,
        title,
        isbn,
        homeBranch: '',
        holdingBranch: '',
        location: '',
        callNumber: '',
        barcode: '',
        itemType: '',
        collectionCode: '',
        dateAcquired: '',
        source: '',
        price: '',
        copyNumber: '',
        publicNote: '',
        url: '',
        extraSubfields: '',
        isDuplicateBarcode: false,
        isMissingRequired: true,
      };
      if (!q || matchesHoldingsQuery(row, q)) rows.push(row);
      return;
    }

    if (f952s.length === 0) return;
    if (filter === 'multiItem' && f952s.length < 2) return;

    f952s.forEach((f, occ) => {
      const getVal = (code) =>
        f.subfields
          .filter((s) => s.code === code && String(s.value || '').trim())
          .map((s) => String(s.value).trim())
          .join('; ');

      const homeBranch = getVal('a');
      const holdingBranch = getVal('b');
      const location = getVal('c');
      const dateAcquired = getVal('d');
      const source = getVal('e');
      const price = getVal('g');
      const callNumber = getVal('o');
      const barcode = getVal('p');
      const copyNumber = getVal('t');
      const url = getVal('u');
      const itemType = getVal('y');
      const publicNote = getVal('z');
      const collectionCode = getVal('8');

      const extraParts = f.subfields
        .filter((s) => !KNOWN_REGISTER_CODES.has(s.code) && String(s.value || '').trim())
        .map((s) => `$${s.code}${String(s.value).trim()}`);
      // Also surface $v / $x / $2 / $7 in extra summary so no subfield is hidden
      for (const optCode of ['v', 'x', '2', '7']) {
        const v = getVal(optCode);
        if (v) extraParts.push(`$${optCode}${v}`);
      }

      const isDuplicateBarcode = Boolean(barcode && duplicateBarcodeKeys.has(barcode.toLowerCase()));
      const isMissingRequired = !homeBranch || !holdingBranch || !itemType;

      if (filter === 'missingBarcode' && barcode) return;
      if (filter === 'duplicateBarcode' && !isDuplicateBarcode) return;

      const row = {
        bibIndex: bibIdx,
        origIndex: origIdx,
        itemOccurrence: occ + 1,
        itemsInBib: f952s.length,
        title,
        isbn,
        homeBranch,
        holdingBranch,
        location,
        callNumber,
        barcode,
        itemType,
        collectionCode,
        dateAcquired,
        source,
        price,
        copyNumber,
        publicNote,
        url,
        extraSubfields: extraParts.join(' '),
        isDuplicateBarcode,
        isMissingRequired,
      };
      if (!q || matchesHoldingsQuery(row, q)) rows.push(row);
    });
  });

  const safeLimit = limit > 0 ? Math.min(500, Math.max(10, limit)) : rows.length;
  const maxValidOffset =
    limit > 0 && rows.length > 0 ? Math.floor((rows.length - 1) / safeLimit) * safeLimit : 0;
  const safeOffset = limit > 0 ? Math.max(0, Math.min(maxValidOffset, offset || 0)) : 0;
  const pageRows = limit > 0 ? rows.slice(safeOffset, safeOffset + safeLimit) : rows;

  return {
    holdingsSummary: summary,
    filter,
    totalRows: rows.length,
    offset: safeOffset,
    limit: safeLimit,
    rows: pageRows,
  };
}

function matchesHoldingsQuery(row, q) {
  return (
    String(row.bibIndex + 1) === q ||
    row.title.toLowerCase().includes(q) ||
    row.isbn.toLowerCase().includes(q) ||
    row.barcode.toLowerCase().includes(q) ||
    row.callNumber.toLowerCase().includes(q) ||
    row.homeBranch.toLowerCase().includes(q) ||
    row.location.toLowerCase().includes(q) ||
    row.itemType.toLowerCase().includes(q) ||
    row.collectionCode.toLowerCase().includes(q) ||
    row.publicNote.toLowerCase().includes(q) ||
    row.source.toLowerCase().includes(q)
  );
}

const EXPORT_HEADERS = [
  'Bib #',
  'Item #',
  'Items in Bib',
  'Title (245)',
  'ISBN (020$a)',
  'Home Branch (952$a)',
  'Holding Branch (952$b)',
  'Shelving Location (952$c)',
  'Item Type (952$y)',
  'Call Number (952$o)',
  'Barcode / Accession (952$p)',
  'Copy # (952$t)',
  'Collection (952$8)',
  'Date Acquired (952$d)',
  'Source / Vendor (952$e)',
  'Price (952$g)',
  'Public Note (952$z)',
  'Item URL (952$u)',
  'Other Subfields',
  'Flags',
];

function rowToExportCells(r) {
  const flags = [];
  if (r.itemsInBib === 0) flags.push('Missing 952');
  else {
    if (!r.barcode) flags.push('Missing $p');
    if (r.isDuplicateBarcode) flags.push('Duplicate $p');
    if (r.isMissingRequired) flags.push('Missing $a/$b/$y');
  }
  return [
    String(r.bibIndex + 1),
    r.itemOccurrence > 0 ? String(r.itemOccurrence) : '',
    String(r.itemsInBib),
    r.title,
    r.isbn,
    r.homeBranch,
    r.holdingBranch,
    r.location,
    r.itemType,
    r.callNumber,
    r.barcode,
    r.copyNumber,
    r.collectionCode,
    r.dateAcquired,
    r.source,
    r.price,
    r.publicNote,
    r.url,
    r.extraSubfields,
    flags.join('; '),
  ];
}

export async function buildHoldingsRegisterExport(
  rows,
  { format = 'csv', csvEncoding = 'utf8-bom' } = {},
) {
  if (format === 'xlsx') {
    if (rows.length > MAX_XLSX_RECORDS) {
      const err = new Error(
        `Excel (.xlsx) export is limited to ${MAX_XLSX_RECORDS.toLocaleString()} item rows on this server (file has ${rows.length.toLocaleString()}). Export as CSV instead.`,
      );
      err.status = 413;
      throw err;
    }
    const wb = new ExcelJS.Workbook();
    wb.creator = 'MARC Workbench';
    wb.created = new Date();
    const ws = wb.addWorksheet('Koha Holdings (952)', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    const headerRow = ws.addRow(EXPORT_HEADERS);
    headerRow.font = { bold: true, color: { argb: 'FF0F4C81' }, size: 10 };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFEEF4FA' },
    };
    const widths = EXPORT_HEADERS.map((h) => Math.max(12, Math.min(36, h.length + 3)));
    for (const r of rows) {
      const cells = rowToExportCells(r).map(clipExcelCell);
      cells.forEach((v, i) => {
        const len = String(v).length;
        if (len + 2 > widths[i]) widths[i] = Math.min(48, len + 2);
      });
      const xlRow = ws.addRow(cells);
      xlRow.eachCell({ includeEmpty: false }, (cell) => {
        cell.numFmt = '@';
      });
    }
    ws.columns = widths.map((w) => ({ width: w }));
    const buf = await wb.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(buf),
      ext: 'xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  const matrix = sanitizeCsvMatrix([EXPORT_HEADERS, ...rows.map(rowToExportCells)]);
  const csv = stringifyCsv(matrix, { record_delimiter: '\r\n' });
  return {
    buffer: encodeCsvBuffer(csv, csvEncoding),
    ext: 'csv',
    mimeType: getCsvContentType(csvEncoding),
  };
}
