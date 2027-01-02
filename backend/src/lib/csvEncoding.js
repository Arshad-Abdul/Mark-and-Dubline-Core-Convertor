export const ALLOWED_CSV_ENCODINGS = ['utf8-bom', 'utf8', 'win1252', 'ascii'];

// Exact Unicode code point -> Windows-1252 (CP-1252) byte mapping for 0x80..0x9F
const WIN1252_EXTRA = new Map([
  [0x20ac, 0x80], // €
  [0x201a, 0x82], // ‚
  [0x0192, 0x83], // ƒ
  [0x201e, 0x84], // „
  [0x2026, 0x85], // …
  [0x2020, 0x86], // †
  [0x2021, 0x87], // ‡
  [0x02c6, 0x88], // ˆ
  [0x2030, 0x89], // ‰
  [0x0160, 0x8a], // Š
  [0x2039, 0x8b], // ‹
  [0x0152, 0x8c], // Œ
  [0x017d, 0x8e], // Ž
  [0x2018, 0x91], // ‘
  [0x2019, 0x92], // ’
  [0x201c, 0x93], // “
  [0x201d, 0x94], // ”
  [0x2022, 0x95], // •
  [0x2013, 0x96], // –
  [0x2014, 0x97], // —
  [0x02dc, 0x98], // ˜
  [0x2122, 0x99], // ™
  [0x0161, 0x9a], // š
  [0x203a, 0x9b], // ›
  [0x0153, 0x9c], // œ
  [0x017e, 0x9e], // ž
  [0x0178, 0x9f], // Ÿ
]);

const ASCII_REPLACEMENTS = new Map([
  ['\u2018', "'"],
  ['\u2019', "'"],
  ['\u201a', "'"],
  ['\u201c', '"'],
  ['\u201d', '"'],
  ['\u201e', '"'],
  ['\u2013', '-'],
  ['\u2014', '-'],
  ['\u2212', '-'],
  ['\u2026', '...'],
  ['\u2022', '*'],
  ['\u00a0', ' '],
  ['\u20ac', 'EUR'],
  ['\u00a3', 'GBP'],
  ['\u00a5', 'JPY'],
  ['\u00a9', '(c)'],
  ['\u00ae', '(R)'],
  ['\u2122', '(TM)'],
  ['\u00e6', 'ae'],
  ['\u00c6', 'AE'],
  ['\u0153', 'oe'],
  ['\u0152', 'OE'],
  ['\u00df', 'ss'],
  ['\u00f8', 'o'],
  ['\u00d8', 'O'],
  ['\u0142', 'l'],
  ['\u0141', 'L'],
  ['\u0111', 'd'],
  ['\u0110', 'D'],
  ['\u00fe', 'th'],
  ['\u00de', 'TH'],
]);

export function normalizeCsvEncoding(raw, fallback = 'utf8-bom') {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  const clean = String(raw).trim().toLowerCase();
  if (!ALLOWED_CSV_ENCODINGS.includes(clean)) {
    const err = new Error(
      `Unsupported CSV encoding "${raw}". Use one of: ${ALLOWED_CSV_ENCODINGS.join(', ')}.`,
    );
    err.status = 400;
    throw err;
  }
  return clean;
}

export function getCsvContentType(encoding = 'utf8-bom') {
  if (encoding === 'win1252') return 'text/csv; charset=windows-1252';
  if (encoding === 'ascii') return 'text/csv; charset=us-ascii';
  return 'text/csv; charset=utf-8';
}

function encodeWin1252(text) {
  const bytes = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp <= 0x7f || (cp >= 0xa0 && cp <= 0xff)) {
      bytes.push(cp);
      continue;
    }
    const extra = WIN1252_EXTRA.get(cp);
    if (extra !== undefined) {
      bytes.push(extra);
      continue;
    }
    // Try stripping diacritics for extended Latin (e.g. ā -> a, ł -> l) before '?' fallback
    const mapped = ASCII_REPLACEMENTS.get(ch);
    if (mapped) {
      for (let i = 0; i < mapped.length; i += 1) bytes.push(mapped.charCodeAt(i));
      continue;
    }
    const stripped = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    if (stripped.length > 0 && /^[\x20-\x7e]+$/.test(stripped)) {
      for (let i = 0; i < stripped.length; i += 1) bytes.push(stripped.charCodeAt(i));
    } else {
      bytes.push(0x3f); // '?'
    }
  }
  return Buffer.from(bytes);
}

function encodeAscii(text) {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp <= 0x7f) {
      out += ch;
      continue;
    }
    const replacement = ASCII_REPLACEMENTS.get(ch);
    if (replacement !== undefined) {
      out += replacement;
      continue;
    }
    const stripped = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    if (stripped.length > 0 && /^[\x00-\x7f]+$/.test(stripped)) {
      out += stripped;
    } else {
      out += '?';
    }
  }
  return Buffer.from(out, 'ascii');
}

/**
 * Encodes a CSV string into a Buffer using the requested encoding:
 * - 'utf8-bom': UTF-8 with BOM (Excel on Windows)
 * - 'utf8':     UTF-8 without BOM (DSpace, Koha, MarcEdit, scripts)
 * - 'win1252':  Single-byte Windows-1252 / ANSI (legacy Windows & older ILS)
 * - 'ascii':    Plain 7-bit ASCII with diacritics stripped (strict legacy portals)
 */
export function encodeCsvBuffer(csvText, encoding = 'utf8-bom') {
  const mode = normalizeCsvEncoding(encoding, 'utf8-bom');
  const clean = String(csvText || '').replace(/^\uFEFF/, '');

  if (mode === 'utf8-bom') return Buffer.from('\uFEFF' + clean, 'utf-8');
  if (mode === 'utf8') return Buffer.from(clean, 'utf-8');
  if (mode === 'win1252') return encodeWin1252(clean);
  return encodeAscii(clean);
}

const WIN1252_BYTE_TO_CHAR = new Map(
  [...WIN1252_EXTRA.entries()].map(([cp, byte]) => [byte, String.fromCodePoint(cp)]),
);

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });

function decodeWin1252(buf) {
  let out = '';
  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i];
    if (b >= 0x80 && b <= 0x9f) {
      out += WIN1252_BYTE_TO_CHAR.get(b) ?? String.fromCharCode(b);
    } else {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

/**
 * Neutralizes spreadsheet CSV formula injection (=, +, -, @, or tab/CR-prefixed formula)
 * while preserving exact numeric values (e.g. -12.5) and optional standalone '+' (DSpace `id` column).
 */
export function sanitizeCsvCell(value, { allowStandalonePlus = false } = {}) {
  const str = String(value ?? '');
  if (!str) return str;
  if (allowStandalonePlus && str === '+') return str;
  if (/^-?\d+(?:\.\d+)?$/.test(str)) return str;
  if (/^[\t\r]*[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Sanitizes a 2D CSV matrix before csv-stringify.
 * `exemptCols` skips neutralization on specific columns (e.g. col 0 for DSpace `id` = `+`).
 */
export function sanitizeCsvMatrix(matrix, { exemptCols = [] } = {}) {
  const exempt = new Set(exemptCols);
  return matrix.map((row, rowIdx) =>
    row.map((cell, colIdx) => {
      if (rowIdx === 0) return String(cell ?? '');
      if (exempt.has(colIdx)) return sanitizeCsvCell(cell, { allowStandalonePlus: true });
      return sanitizeCsvCell(cell);
    }),
  );
}

/**
 * Clips string values to Excel's hard 32,767-character cell limit (using 32,760 + ellipsis)
 * so ExcelJS never produces corrupt .xlsx workbooks on huge TOCs/abstracts.
 */
export function clipExcelCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const s = String(value);
  return s.length > 32760 ? `${s.slice(0, 32757)}...` : s;
}

/**
 * Decodes an uploaded text/CSV buffer, supporting UTF-16LE/BE BOM, UTF-8 (with or
 * without BOM), and falling back cleanly to exact Windows-1252 for legacy ANSI files.
 */
export function decodeTextBuffer(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.toString('utf16le').replace(/^\uFEFF/, '');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    // Decode UTF-16BE by swapping byte pairs into UTF-16LE
    const evenLen = buf.length - (buf.length % 2);
    const swapped = Buffer.allocUnsafe(evenLen);
    for (let i = 0; i < evenLen; i += 2) {
      swapped[i] = buf[i + 1];
      swapped[i + 1] = buf[i];
    }
    return swapped.toString('utf16le').replace(/^\uFEFF/, '');
  }
  try {
    return utf8FatalDecoder.decode(buf).replace(/^\uFEFF/, '');
  } catch {
    return decodeWin1252(buf).replace(/^\uFEFF/, '');
  }
}
