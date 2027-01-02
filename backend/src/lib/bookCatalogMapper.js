import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { loadTabularRecords } from './tabularLoader.js';
import { parseMarcBinary } from './marcBinary.js';
import { parseMarcMnemonic } from './marcMnemonic.js';
import { parseMarcXml } from './marcXml.js';
import { recordsToGrid } from './tabular.js';
import { getFieldLabel, getSubfieldLabel } from './marcDictionary.js';
import { assertRecordLimit, getFileExtension, MAX_RECORDS } from './httpUtils.js';
import { decodeTextBuffer, sanitizeCsvCell } from './csvEncoding.js';

export const BOOK_CATALOG_COLUMNS = [
  'title',
  'author',
  'isbn',
  'publisher',
  'year',
  'subject',
  'description',
  'coverUrl',
  'category',
  'pages',
  'url',
  'price',
];

export const COLUMN_DEFINITIONS = {
  title:       { label: 'Book Title',             description: 'Book title',                     required: true },
  author:      { label: 'Author(s)',              description: 'Author name(s)',                 required: false },
  isbn:        { label: 'ISBN',                   description: 'ISBN-10 or ISBN-13',             required: false },
  publisher:   { label: 'Publisher',              description: 'Publisher name',                 required: false },
  year:        { label: 'Publication Year',       description: 'Publication year (YYYY)',        required: false },
  subject:     { label: 'Subject 1 (Primary)',    description: 'Primary subject heading',        required: false },
  subject_2:   { label: 'Subject 2',              description: 'Secondary subject',              required: false },
  subject_3:   { label: 'Subject 3',              description: 'Tertiary subject',               required: false },
  subject_4:   { label: 'Subject 4',              description: 'Additional subject',             required: false },
  subject_5:   { label: 'Subject 5',              description: 'Additional subject',             required: false },
  description: { label: 'Description / Abstract', description: 'Book description or abstract',   required: false },
  coverUrl:    { label: 'Cover Image URL',        description: 'https:// URL to cover image',    required: false },
  category:    { label: 'Category / Genre',       description: 'Category or genre',              required: false },
  pages:       { label: 'Page Count',             description: 'Number of pages',                required: false },
  url:         { label: 'Resource / Book URL',    description: 'Link to book / e-book',          required: false },
  price:       { label: 'Price',                  description: 'Price in local currency',        required: false },
};

const EMPTY_PRICE_RE = /^(?:no price|unpriced|free|n\/?a)$/i;

// Prioritized aliases for auto-detection across CSV, Excel, and MARC (.mrc, .mrk, .xml)
const FIELD_ALIASES = {
  title: [
    '245$a+$b', '245$a', '245', 'title', 'book title', 'book_title', 'item title',
    'item_title', 'publication title', 'article title', 'document title', 'work title',
    'name', 'book name', 'ti', 'work', '246$a', '130$a', '240$a',
  ],
  author: [
    'MARC_AUTHORS', '100$a+700$a', '100$a', '700$a', '110$a', '710$a', 'author', 'authors',
    'author(s)', 'creator', 'creators', 'writer', 'writers', 'written by', 'book author',
    'book authors', 'author full names', 'author_name', 'author name', 'au', 'contributor',
    'contributors', 'primary author', '245$c',
  ],
  isbn: [
    'MARC_ISBN', '020$a', '020', 'isbn', 'isbn-13', 'isbn13', 'isbn-10', 'isbn10',
    'isbn/issn', 'international standard book number', 'standard number', 'book isbn',
    'identifier', '776$z', 'e-isbn', 'eisbn', 'isbn number', '022$a',
  ],
  publisher: [
    'MARC_PUBLISHER', '264$b', '260$b', '264', '260', 'publisher', 'publisher name',
    'publishing house', 'press', 'imprint', 'publication house', 'pub', 'pu',
    'published by', 'distributor',
  ],
  year: [
    'MARC_YEAR', '264$c', '260$c', 'year', 'publication year', 'pub year', 'pub_year',
    'published year', 'date', 'publication date', 'pub date', 'issued', 'date issued',
    'py', 'copyright year', 'release year', 'pubdate', 'year published', '008_year',
  ],
  subject: [
    'MARC_SUBJECT_1', 'subject_1', 'subject 1', '650$a', '651$a', '653$a', '600$a', '610$a',
    'subject', 'subjects', 'topic', 'topics', 'keywords', 'keyword', 'tags', 'tag',
    'disciplines', 'discipline', 'subject heading', 'subject headings', 'mesh', 'fast', 'MARC_SUBJECTS',
  ],
  subject_2: [
    'MARC_SUBJECT_2', 'subject_2', 'subject 2', 'topic_2', 'keyword_2',
  ],
  subject_3: [
    'MARC_SUBJECT_3', 'subject_3', 'subject 3', 'topic_3', 'keyword_3',
  ],
  subject_4: [
    'MARC_SUBJECT_4', 'subject_4', 'subject 4', 'topic_4', 'keyword_4',
  ],
  subject_5: [
    'MARC_SUBJECT_5', 'subject_5', 'subject 5', 'topic_5', 'keyword_5',
  ],
  description: [
    'MARC_DESCRIPTION', '520$a', '520', 'description', 'book description', 'abstract',
    'summary', 'synopsis', '505$t', '505$a', '500$a', 'overview', 'about', 'notes',
    'annotation', 'blurb', 'ab', 'details', 'comment',
  ],
  coverUrl: [
    'coverurl', 'cover_url', 'cover url', 'cover', 'cover image', 'coverimage',
    'cover_image', 'cover image url', 'image url', 'image', 'image_url', 'thumbnail',
    'thumbnail url', 'book cover', 'poster', 'cover_image_url', 'img_url', 'img',
  ],
  category: [
    'MARC_CATEGORY', '490$a', '830$a', '655$a', '082$a', '050$a', '084$a', '080$a',
    'category', 'categories', 'genre', 'genres', 'classification', 'class', 'section',
    'collection', 'department', 'shelfmark', 'document type', 'type', 'format',
    'call number',
  ],
  pages: [
    'MARC_PAGES', '300$a', '300', 'pages', 'page count', 'pagecount', 'number of pages',
    'num pages', 'no of pages', 'pagination', 'extent', 'length', 'total pages',
    'pgs', 'page',
  ],
  url: [
    '856$u', '856', 'url', 'link', 'book url', 'book link', 'ebook url', 'e-book url',
    'web link', 'website', 'uri', 'permalink', 'view url', 'download url', 'doi link',
    'link to book', 'product url', 'source url', 'online link', 'doi',
  ],
  price: [
    'MARC_PRICE', '020$c', '365$b', 'price', 'cost', 'amount', 'list price',
    'retail price', 'mrp', 'rate', 'fee', 'charge', 'selling price', 'book price',
  ],
};

function normalizeHeader(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[_\-./\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips relator terms and cataloging punctuation from author names
 * e.g. "Falola, Toyin, editor." -> "Falola, Toyin"
 */
function cleanAuthorName(str) {
  if (!str) return '';
  return String(str)
    .replace(/,\s*(?:editor|author|ill|compiler|ed|tr|adapter|trans)\.?$/i, '')
    .replace(/\s*[,/]\s*$/, '')
    .trim();
}

/**
 * Loads catalog records from any file: MARC (.mrc, .mrk, .xml), CSV, TSV, TXT, Excel (.xlsx, .xls)
 */
export async function loadCatalogRecords(buffer, filename = '') {
  const ext = getFileExtension(filename);

  let marcRecords = null;

  // 1. Check if MRC (binary MARC21)
  const isMrcExt = ext === 'mrc';
  const isMrcSignature = buffer.length >= 25 && /^\d{5}/.test(buffer.subarray(0, 5).toString('ascii'));
  if (isMrcExt || isMrcSignature) {
    try {
      const parsed = parseMarcBinary(buffer);
      if (parsed && parsed.length > 0) marcRecords = parsed;
    } catch (e) {
      console.warn('parseMarcBinary failed, falling back:', e.message);
    }
  }

  // 2. Check if MRK (MarcEdit / Mnemonic text)
  if (!marcRecords) {
    const isMrkExt = ext === 'mrk';
    const textSample = decodeTextBuffer(buffer.subarray(0, 4000));
    const isMrkSignature = /^=(LDR|\d{3})\s/m.test(textSample);
    if (isMrkExt || isMrkSignature) {
      try {
        const parsed = parseMarcMnemonic(decodeTextBuffer(buffer));
        if (parsed && parsed.length > 0) marcRecords = parsed;
      } catch (e) {
        console.warn('parseMarcMnemonic failed, falling back:', e.message);
      }
    }
  }

  // 3. Check if XML / MARCXML
  if (!marcRecords) {
    const isXmlExt = ext === 'xml' || ext === 'marcxml';
    const textSample = decodeTextBuffer(buffer.subarray(0, 4000));
    const isXmlMarc = /<(?:\w+:)?(?:record|collection)\b/.test(textSample);
    if (isXmlExt && isXmlMarc) {
      try {
        const parsed = parseMarcXml(decodeTextBuffer(buffer));
        if (parsed && parsed.length > 0) marcRecords = parsed;
      } catch (e) {
        console.warn('parseMarcXml failed, falling back:', e.message);
      }
    }
  }

  let hasMultipleSubjects = false;

  // If MARC records detected:
  if (marcRecords && marcRecords.length > 0) {
    const grid = recordsToGrid(marcRecords, { includeLabels: false });
    const columnLabels = {};

    for (const key of grid.header) {
      const [tag, code] = key.split('$');
      const subLabel = code ? getSubfieldLabel(tag, code) : getFieldLabel(tag);
      columnLabels[key] = subLabel ? `${key} · ${subLabel}` : key;
    }

    let maxSubjectsInAnyRecord = 1;

    const rows = grid.rows.map((row, recordIdx) => {
      const obj = {};
      grid.header.forEach((key, i) => {
        obj[key] = row[i] || '';
      });

      // 1. Title
      const tA = (obj['245$a'] || '').replace(/\s*[:/=;,]\s*$/, '').trim();
      const tB = (obj['245$b'] || '').replace(/\s*[:/=;,]\s*$/, '').trim();
      obj['245$a+$b'] = tA && tB ? `${tA}: ${tB}` : (tA || tB || obj['246$a'] || obj['130$a'] || '');

      // 2. Authors (Combine 100$a, 700$a, 110$a, 710$a, or 245$c)
      const authorsList = [];
      if (obj['100$a']) {
        authorsList.push(...obj['100$a'].split(' | ').map(cleanAuthorName));
      }
      if (obj['700$a']) {
        authorsList.push(...obj['700$a'].split(' | ').map(cleanAuthorName));
      }
      if (authorsList.length === 0 && obj['110$a']) {
        authorsList.push(...obj['110$a'].split(' | ').map(cleanAuthorName));
      }
      if (authorsList.length === 0 && obj['710$a']) {
        authorsList.push(...obj['710$a'].split(' | ').map(cleanAuthorName));
      }
      if (authorsList.length === 0 && obj['245$c']) {
        const rawC = obj['245$c'].replace(/^(?:edited by|by|written by|compiled by)\s+/i, '').replace(/\.$/, '').trim();
        if (rawC) authorsList.push(rawC);
      }
      obj['MARC_AUTHORS'] = [...new Set(authorsList.filter(Boolean))].join('; ');

      // 3. ISBN
      obj['MARC_ISBN'] = obj['020$a'] || obj['776$z'] || obj['022$a'] || '';

      // 4. Publisher
      const pub = obj['264$b'] || obj['260$b'] || '';
      obj['MARC_PUBLISHER'] = pub.replace(/\s*[,/;:.]\s*$/, '').trim();

      // 5. Year
      let yr = obj['264$c'] || obj['260$c'] || '';
      if (!yr && obj['008'] && obj['008'].length >= 11) {
        const match008 = obj['008'].slice(7, 11).match(/\b(1[789]\d{2}|20\d{2})\b/);
        if (match008) yr = match008[1];
      }
      obj['MARC_YEAR'] = yr;

      // 6. Subjects (600-699) — each subject heading in its own field
      const subjectFields = (marcRecords[recordIdx]?.fields || []).filter(
        (f) => f.tag && /^6\d\d$/.test(f.tag),
      );

      const subjects = [];
      for (const f of subjectFields) {
        const subfields = f.subfields || [];
        const mainCodes = new Set(['a', 'b', 'c', 'd', 'q']);
        const subdivCodes = new Set(['v', 'x', 'y', 'z']);

        const mainParts = subfields
          .filter((s) => mainCodes.has(s.code))
          .map((s) => s.value.replace(/[,/;\.]\s*$/, '').trim())
          .filter(Boolean);
        const subdivParts = subfields
          .filter((s) => subdivCodes.has(s.code))
          .map((s) => s.value.replace(/[,/;\.]\s*$/, '').trim())
          .filter(Boolean);

        const mainStr = mainParts.join(' ');
        const allParts = [mainStr, ...subdivParts].filter(Boolean);
        if (allParts.length > 0) {
          subjects.push(allParts.join(' -- ').replace(/\s*--\s*$/, '').replace(/\.$/, '').trim());
        }
      }

      if (subjects.length === 0) {
        const fallbackSubjs = [
          ...(obj['650$a'] ? obj['650$a'].split(' | ') : []),
          ...(obj['651$a'] ? obj['651$a'].split(' | ') : []),
          ...(obj['653$a'] ? obj['653$a'].split(' | ') : []),
        ].map((s) => s.replace(/\.$/, '').trim()).filter(Boolean);
        subjects.push(...fallbackSubjs);
      }

      const uniqueSubjects = [...new Set(subjects.filter(Boolean))];
      if (uniqueSubjects.length > 1) hasMultipleSubjects = true;
      if (uniqueSubjects.length > maxSubjectsInAnyRecord) {
        maxSubjectsInAnyRecord = uniqueSubjects.length;
      }

      obj['MARC_SUBJECTS'] = uniqueSubjects.join('; ');
      for (let i = 0; i < Math.max(5, uniqueSubjects.length); i++) {
        obj[`MARC_SUBJECT_${i + 1}`] = uniqueSubjects[i] || '';
      }

      // 7. Description (520 Abstract preferred, fallback to 505 or 500)
      obj['MARC_DESCRIPTION'] = obj['520$a'] || obj['505$t'] || obj['505$a'] || obj['500$a'] || '';

      // 8. Category (490 series, 830, 655 genre, 082 Dewey, 050 LCC)
      obj['MARC_CATEGORY'] = obj['490$a'] || obj['830$a'] || obj['655$a'] || obj['082$a'] || obj['050$a'] || '';

      // 9. Pages
      obj['MARC_PAGES'] = obj['300$a'] || '';

      // 10. Price (Sanitize placeholder values so fallback/manual values apply)
      let priceVal = obj['020$c'] || obj['365$b'] || '';
      if (EMPTY_PRICE_RE.test(priceVal.trim())) {
        priceVal = '';
      }
      obj['MARC_PRICE'] = priceVal;

      return obj;
    });

    const synthesizedCols = [
      '245$a+$b',
      'MARC_AUTHORS',
      'MARC_ISBN',
      'MARC_PUBLISHER',
      'MARC_YEAR',
    ];
    for (let i = 1; i <= Math.max(2, maxSubjectsInAnyRecord); i++) {
      synthesizedCols.push(`MARC_SUBJECT_${i}`);
    }
    synthesizedCols.push(
      'MARC_SUBJECTS',
      'MARC_DESCRIPTION',
      'MARC_CATEGORY',
      'MARC_PAGES',
      'MARC_PRICE',
    );

    columnLabels['245$a+$b'] = '245$a+$b · Title (Title + Subtitle)';
    columnLabels['MARC_AUTHORS'] = 'MARC_AUTHORS · All Authors (100 + 700 + 245$c)';
    columnLabels['MARC_ISBN'] = 'MARC_ISBN · ISBN (020$a / 776$z)';
    columnLabels['MARC_PUBLISHER'] = 'MARC_PUBLISHER · Publisher (264$b / 260$b)';
    columnLabels['MARC_YEAR'] = 'MARC_YEAR · Publication Year (264$c / 260$c / 008)';
    columnLabels['MARC_SUBJECT_1'] = 'MARC_SUBJECT_1 · Primary Subject (Subject 1)';
    columnLabels['MARC_SUBJECT_2'] = 'MARC_SUBJECT_2 · Secondary Subject (Subject 2)';
    columnLabels['MARC_SUBJECT_3'] = 'MARC_SUBJECT_3 · Tertiary Subject (Subject 3)';
    for (let i = 4; i <= Math.max(2, maxSubjectsInAnyRecord); i++) {
      columnLabels[`MARC_SUBJECT_${i}`] = `MARC_SUBJECT_${i} · Subject ${i}`;
    }
    columnLabels['MARC_SUBJECTS'] = 'MARC_SUBJECTS · All Subjects Combined (semicolon)';
    columnLabels['MARC_DESCRIPTION'] = 'MARC_DESCRIPTION · Summary / Abstract (520$a / 505 / 500)';
    columnLabels['MARC_CATEGORY'] = 'MARC_CATEGORY · Category / Series (490 / 082 / 050)';
    columnLabels['MARC_PAGES'] = 'MARC_PAGES · Extent / Page Count (300$a)';
    columnLabels['MARC_PRICE'] = 'MARC_PRICE · Price (020$c / 365$b)';

    const allHeaders = [...synthesizedCols, ...grid.header];
    return { records: rows, detectedColumns: allHeaders, columnLabels, hasMultipleSubjects };
  }

  // 4. Tabular loader (CSV, TSV, TXT, Excel .xlsx, .xls)
  const rows = await loadTabularRecords(buffer, filename);
  const detectedColumns = Object.keys(rows[0] || {});
  const columnLabels = {};
  for (const c of detectedColumns) {
    columnLabels[c] = c;
  }

  // Check if CSV has a subject column with multiple values separated by semicolon or pipe.
  // IMPORTANT: populate subject_1 for EVERY row (including single-subject rows) so
  // single-subject rows are never wiped out when split-subject columns are generated.
  const subjectKey = detectedColumns.find((c) => /^(subject|subjects|keywords|topic)$/i.test(c));
  if (subjectKey) {
    let maxCsvSubjects = 1;
    const splitPerRow = rows.map((r) => {
      const val = String(r[subjectKey] ?? '').trim();
      if (!val) return [];
      const parts = val.split(/[;|]/).map((s) => s.trim()).filter(Boolean);
      const unique = [...new Set(parts)];
      if (unique.length > 1) hasMultipleSubjects = true;
      if (unique.length > maxCsvSubjects) maxCsvSubjects = unique.length;
      return unique;
    });

    if (hasMultipleSubjects) {
      const cappedMax = Math.min(15, maxCsvSubjects);
      rows.forEach((r, idx) => {
        const parts = splitPerRow[idx];
        for (let i = 0; i < cappedMax; i++) {
          r[`subject_${i + 1}`] = parts[i] || '';
        }
      });

      const syntheticSubjectCols = [];
      for (let i = 1; i <= cappedMax; i++) {
        const key = `subject_${i}`;
        if (!detectedColumns.includes(key)) {
          syntheticSubjectCols.push(key);
        }
        columnLabels[key] = `Subject ${i}`;
      }
      detectedColumns.unshift(...syntheticSubjectCols);
    }
  }

  return { records: rows, detectedColumns, columnLabels, hasMultipleSubjects };
}

/**
 * Automatically detects the best source column match for each of the target columns.
 */
export function autoDetectMapping(sourceHeaders = [], targetColumns = BOOK_CATALOG_COLUMNS, options = {}) {
  const mapping = {};
  const usedHeaders = new Set();

  for (const targetCol of targetColumns) {
    mapping[targetCol] = null;
  }

  // 1. Exact matches first (except 'subject' if 'subject_1' or 'MARC_SUBJECT_1' exists and splitting enabled)
  for (const targetCol of targetColumns) {
    if (targetCol === 'subject' && options.splitSubjects !== false) {
      if (sourceHeaders.includes('MARC_SUBJECT_1') || sourceHeaders.includes('subject_1')) {
        continue;
      }
    }
    const exact = sourceHeaders.find(
      (h) => !usedHeaders.has(h) && normalizeHeader(h) === normalizeHeader(targetCol),
    );
    if (exact) {
      mapping[targetCol] = exact;
      usedHeaders.add(exact);
    }
  }

  // 2. Alias matches in priority order
  for (const targetCol of targetColumns) {
    if (mapping[targetCol]) continue;

    let aliases = FIELD_ALIASES[targetCol] || [];
    if (targetCol.startsWith('subject_')) {
      const num = targetCol.replace('subject_', '');
      aliases = [
        `MARC_SUBJECT_${num}`,
        `subject_${num}`,
        `subject ${num}`,
        `topic_${num}`,
        `topic ${num}`,
        `keyword_${num}`,
        `keyword ${num}`,
      ];
    } else if (targetCol === 'subject' && options.splitSubjects === false) {
      aliases = ['MARC_SUBJECTS', ...aliases];
    }

    let matched = null;
    for (const alias of aliases) {
      const normAlias = normalizeHeader(alias);
      const found = sourceHeaders.find(
        (h) => !usedHeaders.has(h) && normalizeHeader(h) === normAlias,
      );
      if (found) {
        matched = found;
        break;
      }
    }

    if (!matched) {
      for (const alias of aliases) {
        const normA = normalizeHeader(alias);
        const found = sourceHeaders.find((h) => {
          if (usedHeaders.has(h)) return false;
          const norm = normalizeHeader(h);
          return norm === normA || norm.includes(` ${normA} `) || norm.startsWith(`${normA} `) || norm.endsWith(` ${normA}`);
        });
        if (found) {
          matched = found;
          break;
        }
      }
    }

    if (matched) {
      mapping[targetCol] = matched;
      usedHeaders.add(matched);
    }
  }

  return mapping;
}

/**
 * Expands scientific notation (e.g. from Excel imports: 9.780190050108E+12 -> 9780190050108)
 */
export function expandScientificNotation(str) {
  if (!str) return '';
  const trimmed = String(str).trim();
  const match = trimmed.match(/^([+-]?\d+)(?:\.(\d+))?[eE]\+?(\d+)$/i);
  if (!match) return trimmed;

  const [, intPart, fracPart = '', expStr] = match;
  const exp = parseInt(expStr, 10);
  if (exp >= 9 && exp <= 15) {
    const digits = intPart + fracPart;
    const neededZeros = exp - fracPart.length;
    if (neededZeros >= 0) {
      return digits + '0'.repeat(neededZeros);
    }
    return digits.slice(0, intPart.length + exp);
  }
  return trimmed;
}

/**
 * Validates an ISBN-13 check digit (EAN-13 modulo 10).
 */
export function isValidIsbn13(rawDigits) {
  const digits = String(rawDigits || '').replace(/[\s-]/g, '');
  if (!/^97[89]\d{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i += 1) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return sum % 10 === 0;
}

/**
 * Validates an ISBN-10 check digit (modulo 11).
 */
export function isValidIsbn10(rawDigits) {
  const clean = String(rawDigits || '').replace(/[\s-]/g, '').toUpperCase();
  if (!/^\d{9}[\dX]$/.test(clean)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const val = clean[i] === 'X' ? 10 : Number(clean[i]);
    sum += val * (10 - i);
  }
  return sum % 11 === 0;
}

/**
 * Normalizes an ISBN value: removes prefixes, expands scientific notation, preserves digits and hyphens.
 */
export function cleanIsbn(val) {
  if (!val) return '';
  let str = String(val).trim();

  if (/[eE]\+?\d+/i.test(str)) {
    str = expandScientificNotation(str);
  }

  const stripped = str.replace(/^(?:isbn(?:-?1[03])?[:\s]*)/i, '').trim();

  const match13 = stripped.match(/\b(97[89][-\s]?(?:\d[-\s]?){9}[\dXx])\b/);
  if (match13) {
    return match13[1].replace(/\s+/g, '-').trim();
  }

  const match10 = stripped.match(/\b(?:\d[-\s]?){9}[\dXx]\b/);
  if (match10) {
    return match10[0].replace(/\s+/g, '-').trim();
  }

  const matchGen = stripped.match(/[0-9]{1,5}[-\s]?[0-9]+[-\s]?[0-9]+[-\s]?[0-9]+[-\s]?[0-9Xx]/);
  if (matchGen) {
    return matchGen[0].replace(/\s+/g, '-').trim();
  }

  return stripped.replace(/\s+/g, ' ');
}

/**
 * Extracts a check-digit-validated 13-digit or 10-digit ISBN from any string (URL, DOI, note).
 * Discards float-truncated patterns (ending in 4+ zeros) and random 10-digit numbers/timestamps.
 */
export function extractValidIsbn(val) {
  if (!val) return '';
  const str = String(val);

  const matches13 = str.matchAll(/\b(97[89][-\s]?(?:\d[-\s]?){9}\d)\b/g);
  for (const m of matches13) {
    const rawDigits = m[1].replace(/[\s-]/g, '');
    if (rawDigits.length === 13 && !/0{4,}$/.test(rawDigits) && isValidIsbn13(rawDigits)) {
      return m[1].replace(/\s+/g, '-').trim();
    }
  }

  const matches10 = str.matchAll(/\b(?:\d[-\s]?){9}[\dXx]\b/g);
  for (const m of matches10) {
    const rawDigits = m[0].replace(/[\s-]/g, '');
    if (rawDigits.length === 10 && !/0{4,}$/.test(rawDigits) && isValidIsbn10(rawDigits)) {
      return m[0].replace(/\s+/g, '-').trim();
    }
  }

  return '';
}

/**
 * Tries to recover a valid check-digit-verified ISBN from other fields in the record
 * (URL, DOI, 776$z, 020$z, 024$a, etc.) when the primary ISBN column was truncated by Excel.
 */
export function recoverIsbnFromRecord(record) {
  if (!record || typeof record !== 'object') return '';

  const priorityKeys = [
    'url', 'doi', '856$u', '776$z', '020$z', '024$a', 'link', 'permalink', 'identifier', 'id',
  ];

  for (const k of priorityKeys) {
    if (record[k]) {
      const candidate = extractValidIsbn(record[k]);
      if (candidate) return candidate;
    }
  }

  const skipKeys = /^(?:LDR|00[1-9]|author|publisher|year|pages|MARC_YEAR|MARC_PAGES|MARC_AUTHORS|MARC_PUBLISHER)$/i;
  for (const [k, v] of Object.entries(record)) {
    if (priorityKeys.includes(k) || !v || skipKeys.test(k)) continue;
    const candidate = extractValidIsbn(v);
    if (candidate) return candidate;
  }

  return '';
}

/**
 * Formats a clean 13-digit ISBN with a prefix hyphen so Microsoft Excel
 * treats it as text instead of scientific notation (9.78E+12).
 */
export function formatExcelSafeIsbn(val) {
  if (!val) return '';
  const str = String(val).trim();
  const digits = str.replace(/\D/g, '');
  if (digits.length === 13 && (digits.startsWith('978') || digits.startsWith('979'))) {
    if (str.includes('-')) return str;
    return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  }
  return str;
}

/**
 * Extracts a 4-digit publication year from strings like "2023", "2023-08-14", "c2021", etc.
 */
export function extractYear(val) {
  if (!val) return '';
  const str = String(val).trim();
  const match = str.match(/(?:^|\D)(1[789]\d{2}|20\d{2}|2100)(?:\D|$)/);
  return match ? match[1] : str;
}

/**
 * Cleans page numbers:
 * - "450" -> "450"
 * - "ix, 342 p." -> "342"
 * - "1 online resource (xii, 779 pages)." -> "779"
 * - "1 online resource." -> ""
 * - "Volume 1" -> ""
 */
export function cleanPages(val) {
  if (!val) return '';
  const str = String(val).trim();
  if (/^\d+$/.test(str)) return str;

  const pageMatch = str.match(/\b(\d+)\s*(?:p(?:ages?|gs?|p)?\.?|leaves|leaf)\b/i);
  if (pageMatch) return pageMatch[1];

  // Non-paginated physical extent strings (e.g. "1 online resource.", "1 volume (unpaged)")
  if (/(?:online\s+resource|unpaged|volumes?|vols?\.?|audio|video|disc|cm\b)/i.test(str)) {
    return '';
  }

  return str;
}

/**
 * Cleans trailing cataloging punctuation like " /", " :", " =;,." from bibliographic fields
 */
export function cleanPunctuation(val) {
  if (val == null) return '';
  return String(val)
    .replace(/\s*[:/=;,]\s*$/, '')
    .trim();
}

/**
 * Sanitizes multi-line text into clean single-line representation.
 */
export function sanitizeText(val) {
  if (val == null) return '';
  return String(val)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolves the list of target columns for export.
 * If splitSubjects is enabled, splits into subject, subject_2, subject_3...
 */
export function resolveTargetColumns(options = {}, records = []) {
  if (Array.isArray(options.targetColumns) && options.targetColumns.length > 0) {
    return options.targetColumns;
  }

  const shouldSplit = options.splitSubjects !== false;

  let maxSubjectCount = 1;
  if (shouldSplit) {
    for (const r of records) {
      for (let i = 15; i >= 2; i--) {
        if (r[`MARC_SUBJECT_${i}`] || r[`subject_${i}`]) {
          if (i > maxSubjectCount) maxSubjectCount = i;
          break;
        }
      }
    }
  }

  const cols = [];
  for (const col of BOOK_CATALOG_COLUMNS) {
    cols.push(col);
    if (col === 'subject' && shouldSplit && maxSubjectCount > 1) {
      for (let i = 2; i <= maxSubjectCount; i++) {
        cols.push(`subject_${i}`);
      }
    }
  }

  return cols;
}

/**
 * Transforms records from ANY format (MARC .mrc/.mrk/.xml, CSV, Excel, TSV)
 * into standard Book Catalog CSV format.
 */
export async function convertToBookCatalogCsv(fileBuffer, options = {}) {
  const { records, detectedColumns, columnLabels, hasMultipleSubjects } = await loadCatalogRecords(
    fileBuffer,
    options.filename || '',
  );
  if (!records || records.length === 0) {
    const err = new Error('The uploaded file does not contain any valid records.');
    err.status = 400;
    throw err;
  }
  assertRecordLimit(records.length, { max: MAX_RECORDS });

  const targetColumns = resolveTargetColumns(options, records);
  const autoMapping = autoDetectMapping(detectedColumns, targetColumns, options);
  const effectiveMapping = { ...autoMapping, ...(options.mapping || {}) };
  const customDefaults = options.customDefaults || {};
  const customOverrides = options.customOverrides || {};
  const previewLimit = options.previewLimit > 0 ? options.previewLimit : 0;

  const slice = previewLimit > 0 ? records.slice(0, previewLimit) : records;
  const rows = [];
  const previewRows = [];

  for (const record of slice) {
    const row = {};
    const arrayRow = [];
    for (const col of targetColumns) {
      let val = '';

      if (customOverrides[col] !== undefined && customOverrides[col] !== '') {
        val = String(customOverrides[col]).trim();
      } else {
        const sourceCol = effectiveMapping[col];
        val = sourceCol && record[sourceCol] != null ? String(record[sourceCol]).trim() : '';

        if (col === 'price' && EMPTY_PRICE_RE.test(val)) {
          val = '';
        }

        if (!val && customDefaults[col]) {
          val = String(customDefaults[col]).trim();
        }
      }

      // Column-specific cleaning
      if (col === 'isbn') {
        val = cleanIsbn(val);
        const digitsOnly = val.replace(/\D/g, '');
        if (!val || (digitsOnly.length === 13 && /0{4,}$/.test(digitsOnly)) || digitsOnly.length < 10) {
          const recovered = recoverIsbnFromRecord(record);
          if (recovered) {
            val = recovered;
          }
        }
        if (options.excelSafeIsbn) {
          val = formatExcelSafeIsbn(val);
        }
      } else if (col === 'year') {
        val = extractYear(val);
      } else if (col === 'pages') {
        val = cleanPages(val);
      } else if (col === 'title' || col === 'author' || col === 'publisher') {
        val = cleanPunctuation(sanitizeText(val));
      } else {
        val = sanitizeText(val);
      }

      row[col] = val;
      if (previewLimit > 0) arrayRow.push(val);
    }

    if (previewLimit > 0) {
      previewRows.push(arrayRow);
    } else {
      rows.push(row);
    }
  }

  if (previewLimit > 0) {
    return {
      csv: '',
      header: targetColumns,
      rows: previewRows,
      recordCount: records.length,
      detectedColumns,
      columnLabels,
      autoMapping,
      effectiveMapping,
      targetColumns,
      hasMultipleSubjects,
    };
  }

  const safeRows = rows.map((row) => {
    const out = {};
    for (const col of targetColumns) {
      out[col] = sanitizeCsvCell(row[col] ?? '');
    }
    return out;
  });

  const csv = stringifyCsv(safeRows, {
    header: true,
    columns: targetColumns,
    quoted_string: true,
    quoted_empty: false,
  });

  return {
    csv,
    header: targetColumns,
    rows: [],
    recordCount: rows.length,
    detectedColumns,
    columnLabels,
    autoMapping,
    effectiveMapping,
    targetColumns,
    hasMultipleSubjects,
  };
}
