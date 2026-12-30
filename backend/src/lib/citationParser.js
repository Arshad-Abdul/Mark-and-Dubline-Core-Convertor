import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { decodeTextBuffer } from './csvEncoding.js';
import {
  applyDublinCoreDeduplication,
  applyDublinCoreUserTransforms,
  detectDublinCoreDuplicates,
  formatIssn,
  matchesYearRange,
  multiJoin,
  normalizeDoi,
  parseJsonSafe,
  stripLineBreaks,
  toIso,
  validateDublinCoreGrid,
} from './dublinCoreUtils.js';
import { applyMarcOperations } from './marcOperations.js';
import { parseDeletedIndices } from './dublinCoreToMarc.js';
import { assertRecordLimit, MAX_RECORDS } from './httpUtils.js';

export const CITATION_DC_ELEMENTS = [
  'dc.title',
  'dc.contributor.author',
  'dc.subject',
  'dc.description.abstract',
  'dc.publisher',
  'dc.date.issued',
  'dc.type',
  'dc.identifier.doi',
  'dc.identifier.isbn',
  'dc.identifier.issn',
  'dc.identifier.uri',
  'dc.source',
  'dc.language.iso',
  'dc.description.provenance',
];

const LATEX_ACCENTS = [
  [/\\['´]\{?\\i\}?/g, 'í'], [/\\`\{?\\i\}?/g, 'ì'], [/\\"\{?\\i\}?/g, 'ï'], [/\\\^\{?\\i\}?/g, 'î'],
  [/\\['´]\{?a\}?/g, 'á'], [/\\['´]\{?e\}?/g, 'é'], [/\\['´]\{?i\}?/g, 'í'], [/\\['´]\{?o\}?/g, 'ó'], [/\\['´]\{?u\}?/g, 'ú'], [/\\['´]\{?y\}?/g, 'ý'],
  [/\\['´]\{?A\}?/g, 'Á'], [/\\['´]\{?E\}?/g, 'É'], [/\\['´]\{?I\}?/g, 'Í'], [/\\['´]\{?O\}?/g, 'Ó'], [/\\['´]\{?U\}?/g, 'Ú'],
  [/\\`\{?a\}?/g, 'à'], [/\\`\{?e\}?/g, 'è'], [/\\`\{?i\}?/g, 'ì'], [/\\`\{?o\}?/g, 'ò'], [/\\`\{?u\}?/g, 'ù'],
  [/\\`\{?A\}?/g, 'À'], [/\\`\{?E\}?/g, 'È'], [/\\`\{?O\}?/g, 'Ò'], [/\\`\{?U\}?/g, 'Ù'],
  [/\\"\{?a\}?/g, 'ä'], [/\\"\{?o\}?/g, 'ö'], [/\\"\{?u\}?/g, 'ü'], [/\\"\{?e\}?/g, 'ë'], [/\\"\{?i\}?/g, 'ï'],
  [/\\"\{?A\}?/g, 'Ä'], [/\\"\{?O\}?/g, 'Ö'], [/\\"\{?U\}?/g, 'Ü'], [/\\"\{?E\}?/g, 'Ë'],
  [/\\\^\{?a\}?/g, 'â'], [/\\\^\{?e\}?/g, 'ê'], [/\\\^\{?i\}?/g, 'î'], [/\\\^\{?o\}?/g, 'ô'], [/\\\^\{?u\}?/g, 'û'],
  [/\\~\{?n\}?/g, 'ñ'], [/\\~\{?N\}?/g, 'Ñ'], [/\\~\{?a\}?/g, 'ã'], [/\\~\{?o\}?/g, 'õ'],
  [/\\c\{c\}/g, 'ç'], [/\\c\{C\}/g, 'Ç'], [/\\c\{s\}/g, 'ş'], [/\\v\{c\}/g, 'č'], [/\\v\{s\}/g, 'š'], [/\\v\{z\}/g, 'ž'],
  [/\\ss\b/g, 'ß'], [/\\o\b/g, 'ø'], [/\\O\b/g, 'Ø'], [/\\l\b/g, 'ł'], [/\\L\b/g, 'Ł'],
  [/\\&/g, '&'], [/---/g, '—'], [/--/g, '–'],
];

function cleanLatex(raw) {
  let s = String(raw || '').trim();
  for (const [re, rep] of LATEX_ACCENTS) {
    s = s.replace(re, rep);
  }
  return s.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

const BIBTEX_TYPE_LABELS = {
  article: 'Article',
  book: 'Book',
  inproceedings: 'Conference Paper',
  conference: 'Conference Paper',
  incollection: 'Book Chapter',
  inbook: 'Book Chapter',
  phdthesis: 'Doctoral Thesis',
  mastersthesis: 'Master Thesis',
  techreport: 'Technical Report',
  misc: 'Other',
};

const RIS_TYPE_LABELS = {
  JOUR: 'Article',
  EJOUR: 'Article',
  BOOK: 'Book',
  EBOOK: 'Book',
  CHAP: 'Book Chapter',
  CONF: 'Conference Paper',
  CPAPER: 'Conference Paper',
  THES: 'Thesis',
  RPRT: 'Technical Report',
  GEN: 'Other',
};

/**
 * Parses BibTeX (.bib) text into normalized citation objects.
 */
export function parseBibtex(text) {
  const entries = [];
  const src = String(text || '');
  const len = src.length;
  let i = 0;

  while (i < len) {
    const at = src.indexOf('@', i);
    if (at === -1) break;
    i = at + 1;

    const typeMatch = src.slice(i).match(/^([a-zA-Z]+)\s*([{(])/);
    if (!typeMatch) continue;
    const entryType = typeMatch[1].toLowerCase();
    const openChar = typeMatch[2];
    const closeChar = openChar === '{' ? '}' : ')';
    i += typeMatch[0].length;

    if (entryType === 'comment' || entryType === 'preamble' || entryType === 'string') {
      let depth = 1;
      while (i < len && depth > 0) {
        if (src[i] === openChar) depth += 1;
        else if (src[i] === closeChar) depth -= 1;
        i += 1;
      }
      continue;
    }

    // Read balanced entry body
    const bodyStart = i;
    let depth = 1;
    while (i < len && depth > 0) {
      if (src[i] === '{') depth += 1;
      else if (src[i] === '}') depth -= 1;
      else if (openChar === '(' && src[i] === ')') depth -= 1;
      i += 1;
    }
    const body = src.slice(bodyStart, Math.max(bodyStart, i - 1));
    const commaIdx = body.indexOf(',');
    if (commaIdx === -1) continue;

    const citationKey = body.slice(0, commaIdx).trim();
    const fieldsStr = body.slice(commaIdx + 1);
    const fields = {};

    // Parse key = {value} | "value" | bareword
    let p = 0;
    while (p < fieldsStr.length) {
      while (p < fieldsStr.length && /[\s,]/.test(fieldsStr[p])) p += 1;
      const keyMatch = fieldsStr.slice(p).match(/^([a-zA-Z0-9_-]+)\s*=\s*/);
      if (!keyMatch) {
        const nextComma = fieldsStr.indexOf(',', p);
        if (nextComma === -1) break;
        p = nextComma + 1;
        continue;
      }
      const key = keyMatch[1].toLowerCase();
      p += keyMatch[0].length;

      let value = '';
      if (fieldsStr[p] === '{') {
        p += 1;
        let vDepth = 1;
        const start = p;
        while (p < fieldsStr.length && vDepth > 0) {
          if (fieldsStr[p] === '{') vDepth += 1;
          else if (fieldsStr[p] === '}') vDepth -= 1;
          p += 1;
        }
        value = fieldsStr.slice(start, Math.max(start, p - 1));
      } else if (fieldsStr[p] === '"') {
        p += 1;
        const start = p;
        while (p < fieldsStr.length) {
          if (fieldsStr[p] === '"' && fieldsStr[p - 1] !== '\\') break;
          p += 1;
        }
        value = fieldsStr.slice(start, p);
        if (fieldsStr[p] === '"') p += 1;
      } else {
        const start = p;
        while (p < fieldsStr.length && fieldsStr[p] !== ',' && fieldsStr[p] !== '\n') p += 1;
        value = fieldsStr.slice(start, p).trim();
      }
      fields[key] = cleanLatex(value);
    }

    const authorsRaw = fields.author || fields.editor || '';
    const authors = authorsRaw
      .split(/\s+and\s+/i)
      .map((a) => a.trim())
      .filter(Boolean);

    const keywords = (fields.keywords || '')
      .split(/[;,]/)
      .map((k) => k.trim())
      .filter(Boolean);

    entries.push({
      format: 'bibtex',
      id: citationKey,
      type: BIBTEX_TYPE_LABELS[entryType] || entryType,
      title: fields.title || '',
      authors,
      journal: fields.journal || fields.booktitle || '',
      volume: fields.volume || '',
      issue: fields.number || '',
      pages: fields.pages || '',
      year: (fields.year || '').match(/\b(1[789]\d{2}|20\d{2})\b/)?.[1] || fields.year || '',
      publisher: fields.publisher || '',
      place: fields.address || '',
      doi: normalizeDoi(fields.doi || ''),
      isbn: fields.isbn || '',
      issn: formatIssn(fields.issn || ''),
      url: fields.url || '',
      abstract: fields.abstract || '',
      keywords,
      language: toIso(fields.language || 'en'),
    });
  }

  return entries;
}

/**
 * Parses RIS (.ris) text (Zotero, Mendeley, EndNote, IEEE, PubMed) into normalized citation objects.
 */
export function parseRis(text) {
  const entries = [];
  const lines = String(text || '').split(/\r?\n/);
  let current = null;

  const pushCurrent = () => {
    if (!current) return;
    if (!current.title && current.authors.length === 0) {
      current = null;
      return;
    }
    const pages =
      current.sp && current.ep
        ? `${current.sp}-${current.ep}`
        : current.sp || '';
    entries.push({
      format: 'ris',
      id: current.id || '',
      type: RIS_TYPE_LABELS[current.ty] || current.ty || 'Article',
      title: current.title,
      authors: current.authors,
      journal: current.journal,
      volume: current.volume,
      issue: current.issue,
      pages,
      year: current.year,
      publisher: current.publisher,
      place: current.place,
      doi: normalizeDoi(current.doi),
      isbn: current.isbn,
      issn: formatIssn(current.issns.join(';')),
      url: current.url,
      abstract: current.abstract,
      keywords: current.keywords,
      language: toIso(current.language || 'en'),
    });
    current = null;
  };

  let lastTag = '';
  for (const rawLine of lines) {
    const match = rawLine.match(/^([A-Z0-9]{2})\s{1,2}-\s?(.*)$/);
    if (!match) {
      // Continuation lines in RIS abstracts / titles
      if (current && rawLine.trim() && (lastTag === 'AB' || lastTag === 'N2' || lastTag === 'N1')) {
        current.abstract = `${current.abstract} ${rawLine.trim()}`.trim();
      } else if (current && rawLine.trim() && (lastTag === 'TI' || lastTag === 'T1')) {
        current.title = `${current.title} ${rawLine.trim()}`.trim();
      }
      continue;
    }
    const [, tag, rawVal] = match;
    const val = rawVal.trim();
    lastTag = tag;

    if (tag === 'TY') {
      pushCurrent();
      current = {
        ty: val.toUpperCase(),
        id: '',
        title: '',
        authors: [],
        journal: '',
        volume: '',
        issue: '',
        sp: '',
        ep: '',
        year: '',
        publisher: '',
        place: '',
        doi: '',
        isbn: '',
        issns: [],
        url: '',
        abstract: '',
        keywords: [],
        language: '',
      };
      continue;
    }

    if (tag === 'ER') {
      pushCurrent();
      lastTag = '';
      continue;
    }

    if (!current) continue;

    if ((tag === 'TI' || tag === 'T1') && !current.title) current.title = val;
    else if (tag === 'AU' || tag === 'A1' || tag === 'A2') {
      if (val) current.authors.push(val);
    } else if ((tag === 'JO' || tag === 'JF' || tag === 'T2') && !current.journal) current.journal = val;
    else if (tag === 'VL' && !current.volume) current.volume = val;
    else if (tag === 'IS' && !current.issue) current.issue = val;
    else if (tag === 'SP' && !current.sp) current.sp = val;
    else if (tag === 'EP' && !current.ep) current.ep = val;
    else if ((tag === 'PY' || tag === 'Y1' || tag === 'DA') && !current.year) {
      current.year = val.match(/\b(1[789]\d{2}|20\d{2})\b/)?.[1] || val.slice(0, 4);
    } else if (tag === 'PB' && !current.publisher) current.publisher = val;
    else if (tag === 'CY' && !current.place) current.place = val;
    else if ((tag === 'DO' || tag === 'DI') && !current.doi) current.doi = val;
    else if (tag === 'SN') {
      const digits = val.replace(/[^0-9Xx]/g, '');
      if (digits.length === 10 || digits.length === 13) {
        if (!current.isbn) current.isbn = val;
      } else {
        current.issns.push(val);
      }
    } else if ((tag === 'UR' || tag === 'L2') && !current.url) current.url = val;
    else if ((tag === 'AB' || tag === 'N2' || tag === 'N1') && !current.abstract) current.abstract = val;
    else if (tag === 'KW' && val) current.keywords.push(val);
    else if (tag === 'LA' && !current.language) current.language = val;
    else if (tag === 'ID' && !current.id) current.id = val;
  }

  pushCurrent();
  return entries;
}

export function parseCitationBuffer(buffer, filename = '') {
  const text = decodeTextBuffer(buffer);
  const ext = String(filename || '').split('.').pop()?.toLowerCase();

  let detectedFormat = 'bibtex';
  if (ext === 'ris' || /^TY\s{1,2}-/m.test(text)) {
    detectedFormat = 'ris';
  }

  const entries = detectedFormat === 'ris' ? parseRis(text) : parseBibtex(text);
  if (entries.length === 0) {
    const err = new Error('No BibTeX (@article/@book) or RIS (TY  - ... ER  -) records found in this file.');
    err.status = 400;
    throw err;
  }
  assertRecordLimit(entries.length, { max: MAX_RECORDS });
  return { detectedFormat, entries };
}

function buildSourceString(entry) {
  if (!entry.journal) return '';
  let src = entry.journal;
  if (entry.volume) src += `, vol. ${entry.volume}`;
  if (entry.issue) src += `, no. ${entry.issue}`;
  if (entry.pages) src += `, pp. ${entry.pages}`;
  return src;
}

function citationToDcMap(entry, maxAuthors = 0) {
  const authors =
    maxAuthors > 0 && entry.authors.length > maxAuthors
      ? entry.authors.slice(0, maxAuthors)
      : entry.authors;

  return {
    'dc.title': entry.title,
    'dc.contributor.author': authors.join('||'),
    'dc.subject': multiJoin(entry.keywords),
    'dc.description.abstract': entry.abstract,
    'dc.publisher': entry.publisher,
    'dc.date.issued': entry.year,
    'dc.type': entry.type,
    'dc.identifier.doi': entry.doi,
    'dc.identifier.isbn': entry.isbn,
    'dc.identifier.issn': entry.issn,
    'dc.identifier.uri': entry.url,
    'dc.source': buildSourceString(entry),
    'dc.language.iso': entry.language,
    'dc.description.provenance': entry.format === 'ris' ? 'RIS' : 'BibTeX',
  };
}

export function citationsToDublinCore(
  buffer,
  {
    filename = '',
    collectionHandle = '',
    maxAuthors = 0,
    deduplicate = false,
    dedupMatchBy = 'smart',
    dedupStrategy = 'richest',
    deletedIndices = null,
    retractedIndices = null,
    previewLimit = 0,
    previewOffset = 0,
    searchQuery = '',
    yearFrom = '',
    yearTo = '',
    customColumns = null,
    bulkFill = null,
    cellEdits = null,
    includeColumns = null,
  } = {},
) {
  const { detectedFormat, entries } = parseCitationBuffer(buffer, filename);
  const HEADER = ['id', 'collection', ...CITATION_DC_ELEMENTS];
  const allMapped = entries.map((e) => citationToDcMap(e, maxAuthors));
  const dupInfo = detectDublinCoreDuplicates(allMapped, { matchBy: dedupMatchBy });

  const activeMapped = deduplicate
    ? applyDublinCoreDeduplication(allMapped, {
        matchBy: dedupMatchBy,
        strategy: dedupStrategy,
      }).rows
    : allMapped;

  const baseRows = activeMapped.map((mapped) => [
    '+',
    collectionHandle,
    ...CITATION_DC_ELEMENTS.map((el) => stripLineBreaks(mapped[el])),
  ]);

  if (previewLimit > 0) {
    const transformed = applyDublinCoreUserTransforms(HEADER, baseRows, {
      collectionHandle,
      customColumns,
      bulkFill,
      cellEdits,
      searchQuery,
      yearFrom,
      yearTo,
      filterRows: true,
      applyColumnFilter: false,
    });
    const qa = validateDublinCoreGrid(transformed.allHeader, transformed.allRows, {
      deletedIndices,
      retractedIndices,
    });
    const safeOffset = Math.max(0, Math.min(transformed.rows.length, previewOffset || 0));
    const sliceRows = transformed.rows.slice(safeOffset, safeOffset + previewLimit);
    const sliceIndices = transformed.rowIndices.slice(safeOffset, safeOffset + previewLimit);
    return {
      detectedFormat,
      csv: '',
      header: transformed.allHeader,
      rows: sliceRows,
      rowIndices: sliceIndices,
      offset: safeOffset,
      limit: previewLimit,
      filteredCount: transformed.rows.length,
      recordCount: activeMapped.length,
      originalRecordCount: entries.length,
      duplicateCount: dupInfo.duplicateCount,
      duplicates: dupInfo.duplicates.slice(0, 100),
      duplicateReasons: dupInfo.duplicateReasons,
      duplicateGroups: dupInfo.duplicateGroups,
      truncatedGroups: dupInfo.truncatedGroups,
      qaSummary: qa.summary,
      qaIssues: qa.issues,
      qaTruncated: qa.truncated,
    };
  }

  const transformed = applyDublinCoreUserTransforms(HEADER, baseRows, {
    collectionHandle,
    customColumns,
    bulkFill,
    cellEdits,
    includeColumns,
    deletedIndices,
    searchQuery,
    yearFrom,
    yearTo,
    filterRows: true,
    applyColumnFilter: true,
  });

  if (transformed.rows.length === 0) {
    const err = new Error(
      'No records remain to export (all records were deleted or filtered out). Restore records or clear filters before exporting.',
    );
    err.status = 400;
    throw err;
  }

  const csv = stringifyCsv([transformed.header, ...transformed.rows], { record_delimiter: '\r\n' });

  return {
    detectedFormat,
    csv,
    header: transformed.header,
    rows: transformed.rows,
    recordCount: transformed.rows.length,
    originalRecordCount: entries.length,
    duplicateCount: dupInfo.duplicateCount,
    duplicates: dupInfo.duplicates.slice(0, 100),
    duplicateReasons: dupInfo.duplicateReasons,
    duplicateGroups: dupInfo.duplicateGroups,
  };
}

/**
 * Merges enriched Dublin Core patches (abstracts, subjects, DOIs, ISSNs, publishers,
 * Open Access PDF URLs, OA rights & CC license URIs) onto native parsed BibTeX/RIS entries
 * so MARC21 preview and MARC exports reflect 100% of scholarly enrichment!
 */
export function applyDcPatchesToCitations(entries, enrichedHeader = [], patches = {}) {
  if (!Array.isArray(enrichedHeader) || enrichedHeader.length === 0) return entries;
  if (!patches || typeof patches !== 'object' || Object.keys(patches).length === 0) return entries;

  const colIdx = (name) => enrichedHeader.indexOf(name);
  const idxAbstract = colIdx('dc.description.abstract');
  const idxSubject = colIdx('dc.subject');
  const idxDoi = colIdx('dc.identifier.doi');
  const idxIssn = colIdx('dc.identifier.issn');
  const idxPublisher = colIdx('dc.publisher');
  const idxRights = colIdx('dc.rights');
  const idxRightsUri = colIdx('dc.rights.uri');
  const idxOaPdf = colIdx('oa_pdf_url');

  return entries.map((entry, idx) => {
    const patch = patches[String(idx)];
    if (!Array.isArray(patch)) return entry;
    const pick = (i) => (i >= 0 ? String(patch[i] ?? '').trim() : '');

    const next = { ...entry, keywords: [...(entry.keywords || [])] };
    const patchedAbstract = pick(idxAbstract);
    if (!next.abstract && patchedAbstract) next.abstract = patchedAbstract;

    const patchedSubjects = pick(idxSubject);
    if (next.keywords.length === 0 && patchedSubjects) {
      next.keywords = patchedSubjects
        .split('||')
        .map((s) => s.trim())
        .filter(Boolean);
    }

    const patchedDoi = pick(idxDoi);
    if (!next.doi && patchedDoi) next.doi = normalizeDoi(patchedDoi);

    const patchedIssn = pick(idxIssn);
    if (!next.issn && patchedIssn) next.issn = patchedIssn;

    const patchedPublisher = pick(idxPublisher);
    if (!next.publisher && patchedPublisher) next.publisher = patchedPublisher;

    const patchedRights = pick(idxRights);
    if (patchedRights) next.rights = patchedRights;

    const patchedRightsUri = pick(idxRightsUri);
    if (patchedRightsUri) next.rightsUri = patchedRightsUri;

    const patchedOaPdf = pick(idxOaPdf);
    if (patchedOaPdf) next.oaPdfUrl = patchedOaPdf;

    return next;
  });
}

function deduplicateCitationEntries(entries, mappedForDedup, { matchBy = 'smart', strategy = 'richest' } = {}) {
  const dedup = applyDublinCoreDeduplication(mappedForDedup, { matchBy, strategy });
  const dupInfo = detectDublinCoreDuplicates(mappedForDedup, { matchBy, maxGroups: 50000 });
  const kept = dedup.keptIndices.map((idx) => ({ ...entries[idx], keywords: [...(entries[idx].keywords || [])] }));
  if (strategy !== 'merge' || dupInfo.duplicateGroups.length === 0) {
    return kept;
  }
  const byOrig = new Map();
  dedup.keptIndices.forEach((origIdx, pos) => byOrig.set(origIdx, kept[pos]));
  for (const grp of dupInfo.duplicateGroups) {
    const winner = byOrig.get(grp.recommendedKeepIndex);
    if (!winner) continue;
    const seenKw = new Set((winner.keywords || []).map((k) => k.toLowerCase()));
    for (const item of grp.items) {
      if (item.rowIndex === grp.recommendedKeepIndex) continue;
      const other = entries[item.rowIndex];
      if (!other) continue;
      if (!winner.abstract && other.abstract) winner.abstract = other.abstract;
      if (other.abstract && winner.abstract && other.abstract.length > winner.abstract.length + 40) {
        winner.abstract = other.abstract;
      }
      if (!winner.doi && other.doi) winner.doi = other.doi;
      if (!winner.issn && other.issn) winner.issn = other.issn;
      if (!winner.isbn && other.isbn) winner.isbn = other.isbn;
      if (!winner.publisher && other.publisher) winner.publisher = other.publisher;
      if (!winner.place && other.place) winner.place = other.place;
      if (!winner.pages && other.pages) winner.pages = other.pages;
      if (!winner.url && other.url) winner.url = other.url;
      if (winner.authors.length === 0 && other.authors.length > 0) winner.authors = [...other.authors];
      for (const kw of other.keywords || []) {
        if (kw && !seenKw.has(kw.toLowerCase())) {
          seenKw.add(kw.toLowerCase());
          winner.keywords.push(kw);
        }
      }
    }
  }
  return kept;
}

function applyUserEditsToCitations(entries, { bulkFill = null, cellEdits = null } = {}) {
  const parsedBulk = parseJsonSafe(bulkFill, {});
  const parsedEdits = parseJsonSafe(cellEdits, {});
  const hasBulk = parsedBulk && typeof parsedBulk === 'object' && Object.keys(parsedBulk).length > 0;
  const hasEdits = parsedEdits && typeof parsedEdits === 'object' && Object.keys(parsedEdits).length > 0;
  if (!hasBulk && !hasEdits) return entries;

  const applyField = (entry, colName, rawVal, onlyIfEmpty = false) => {
    const val = String(rawVal ?? '').trim();
    const setStr = (prop) => {
      if (!onlyIfEmpty || !entry[prop]) entry[prop] = val;
    };
    if (colName === 'dc.title') setStr('title');
    else if (colName === 'dc.date.issued') setStr('year');
    else if (colName === 'dc.publisher') setStr('publisher');
    else if (colName === 'dc.description.abstract') setStr('abstract');
    else if (colName === 'dc.identifier.doi') {
      if (!onlyIfEmpty || !entry.doi) entry.doi = normalizeDoi(val);
    } else if (colName === 'dc.identifier.isbn') setStr('isbn');
    else if (colName === 'dc.identifier.issn') setStr('issn');
    else if (colName === 'dc.identifier.uri') setStr('url');
    else if (colName === 'dc.rights') setStr('rights');
    else if (colName === 'dc.rights.uri') setStr('rightsUri');
    else if (colName === 'dc.contributor.author') {
      if (!onlyIfEmpty || entry.authors.length === 0) {
        entry.authors = val.split('||').map((s) => s.trim()).filter(Boolean);
      }
    } else if (colName === 'dc.subject') {
      if (!onlyIfEmpty || entry.keywords.length === 0) {
        entry.keywords = val.split('||').map((s) => s.trim()).filter(Boolean);
      }
    }
  };

  return entries.map((orig, idx) => {
    const next = { ...orig, authors: [...(orig.authors || [])], keywords: [...(orig.keywords || [])] };
    if (hasBulk) {
      for (const [colName, spec] of Object.entries(parsedBulk)) {
        const val = typeof spec === 'string' ? spec : spec?.value ?? '';
        const onlyEmpty = typeof spec === 'object' && spec !== null ? Boolean(spec.onlyIfEmpty) : false;
        applyField(next, colName, val, onlyEmpty);
      }
    }
    const rowEdit = hasEdits ? parsedEdits[String(idx)] : null;
    if (rowEdit && typeof rowEdit === 'object') {
      for (const [colName, val] of Object.entries(rowEdit)) {
        applyField(next, colName, val, false);
      }
    }
    return next;
  });
}

export function citationsToMarcRecords(
  buffer,
  {
    filename = '',
    deduplicate = false,
    dedupMatchBy = 'smart',
    dedupStrategy = 'richest',
    enrichedHeader = [],
    patches = {},
    bulkFill = null,
    cellEdits = null,
    deletedIndices = null,
    previewLimit = 0,
    previewOffset = 0,
    searchQuery = '',
    yearFrom = '',
    yearTo = '',
  } = {},
) {
  const { detectedFormat, entries } = parseCitationBuffer(buffer, filename);
  const mappedForDedup = entries.map((e) => citationToDcMap(e));
  const baseActive = deduplicate
    ? deduplicateCitationEntries(entries, mappedForDedup, {
        matchBy: dedupMatchBy,
        strategy: dedupStrategy,
      })
    : entries;
  const patchedAll = applyDcPatchesToCitations(baseActive, enrichedHeader, patches);
  const activeAll = applyUserEditsToCitations(patchedAll, { bulkFill, cellEdits });

  const q = String(searchQuery || '').trim().toLowerCase();
  const hasYearFilter =
    Boolean(String(yearFrom || '').trim()) || Boolean(String(yearTo || '').trim());
  const matchesFilter = (e) => {
    if (hasYearFilter && !matchesYearRange(e.year, yearFrom, yearTo)) return false;
    if (!q) return true;
    return [
      e.title,
      ...(e.authors || []),
      e.journal,
      e.year,
      e.doi,
      e.isbn,
      e.issn,
      e.abstract,
      e.publisher,
      ...(e.keywords || []),
    ]
      .join(' ')
      .toLowerCase()
      .includes(q);
  };

  let activeSlice;
  let rowIndices;
  if (previewLimit > 0) {
    const indexed = activeAll.map((entry, idx) => ({ entry, idx }));
    const filtered = q || hasYearFilter ? indexed.filter(({ entry }) => matchesFilter(entry)) : indexed;
    const safeOffset = Math.max(0, Math.min(filtered.length, previewOffset || 0));
    const sliced = filtered.slice(safeOffset, safeOffset + previewLimit);
    activeSlice = sliced.map((s) => s.entry);
    rowIndices = sliced.map((s) => s.idx);
  } else {
    const deletedSet = parseDeletedIndices(deletedIndices);
    const kept = [];
    const keptIdx = [];
    for (let i = 0; i < activeAll.length; i += 1) {
      if (deletedSet.has(i)) continue;
      if ((q || hasYearFilter) && !matchesFilter(activeAll[i])) continue;
      kept.push(activeAll[i]);
      keptIdx.push(i);
    }
    if (kept.length === 0) {
      const err = new Error(
        'No records remain to export (all records were deleted or filtered out). Restore records or clear filters before exporting.',
      );
      err.status = 400;
      throw err;
    }
    activeSlice = kept;
    rowIndices = keptIdx;
  }

  const rawRecords = activeSlice.map((entry) => {
    const fields = [];
    if (entry.id) fields.push({ tag: '001', value: entry.id });
    if (entry.isbn) fields.push({ tag: '020', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: entry.isbn }] });
    if (entry.issn) fields.push({ tag: '022', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: entry.issn.split('||')[0] }] });
    if (entry.doi) {
      fields.push({
        tag: '024',
        ind1: '7',
        ind2: ' ',
        subfields: [
          { code: 'a', value: entry.doi },
          { code: '2', value: 'doi' },
        ],
      });
    }
    if (entry.authors.length > 0) {
      fields.push({
        tag: '100',
        ind1: '1',
        ind2: ' ',
        subfields: [
          { code: 'a', value: entry.authors[0] },
          { code: 'e', value: 'author.' },
        ],
      });
      for (const extra of entry.authors.slice(1)) {
        fields.push({
          tag: '700',
          ind1: '1',
          ind2: ' ',
          subfields: [
            { code: 'a', value: extra },
            { code: 'e', value: 'author.' },
          ],
        });
      }
    }
    if (entry.title) {
      fields.push({ tag: '245', ind1: entry.authors.length > 0 ? '1' : '0', ind2: '0', subfields: [{ code: 'a', value: entry.title }] });
    }
    if (entry.place || entry.publisher || entry.year) {
      const sfs = [];
      if (entry.place) sfs.push({ code: 'a', value: `${entry.place} :` });
      if (entry.publisher) sfs.push({ code: 'b', value: entry.year ? `${entry.publisher},` : entry.publisher });
      if (entry.year) sfs.push({ code: 'c', value: `${entry.year}.` });
      fields.push({ tag: '264', ind1: ' ', ind2: '1', subfields: sfs });
    }
    if (entry.pages) {
      const cleanPages = String(entry.pages).trim();
      const pageLabel = /[-–]/.test(cleanPages)
        ? `pp. ${cleanPages}.`
        : /pages?/i.test(cleanPages)
          ? cleanPages
          : `${cleanPages} pages.`;
      fields.push({ tag: '300', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: pageLabel }] });
    }
    if (entry.rights) {
      fields.push({ tag: '506', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: entry.rights }] });
    }
    if (entry.abstract) {
      fields.push({ tag: '520', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: entry.abstract }] });
    }
    if (entry.rightsUri) {
      fields.push({ tag: '540', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: entry.rightsUri }] });
    }
    for (const kw of entry.keywords) {
      fields.push({ tag: '650', ind1: ' ', ind2: '0', subfields: [{ code: 'a', value: kw }] });
    }
    if (entry.journal) {
      const sfs = [{ code: 't', value: entry.journal }];
      const g = [
        entry.volume ? `Vol. ${entry.volume}` : '',
        entry.issue ? `no. ${entry.issue}` : '',
        entry.year ? `(${entry.year})` : '',
        entry.pages ? `pp. ${entry.pages}` : '',
      ]
        .filter(Boolean)
        .join(', ');
      if (g) sfs.push({ code: 'g', value: g });
      fields.push({ tag: '773', ind1: '0', ind2: ' ', subfields: sfs });
    }
    const seenUrls = new Set();
    const pushUrl = (url, note = '') => {
      const clean = String(url || '').trim();
      if (!clean || seenUrls.has(clean)) return;
      seenUrls.add(clean);
      const sfs = [{ code: 'u', value: clean }];
      if (note) sfs.push({ code: 'z', value: note });
      fields.push({ tag: '856', ind1: '4', ind2: '0', subfields: sfs });
    };
    if (entry.oaPdfUrl) pushUrl(entry.oaPdfUrl, 'Open Access PDF');
    const targetUrl = entry.url || (entry.doi ? `https://doi.org/${entry.doi}` : '');
    if (targetUrl) pushUrl(targetUrl);

    fields.sort((a, b) => {
      const na = parseInt(a.tag, 10);
      const nb = parseInt(b.tag, 10);
      return (Number.isNaN(na) ? 999 : na) - (Number.isNaN(nb) ? 999 : nb);
    });
    return { leader: '00000nam a2200000 i 4500', fields };
  });

  const { records } = applyMarcOperations(rawRecords, [
    { type: 'normalizeLeader' },
    { type: 'generate008' },
    { type: 'fixIndicators' },
    { type: 'generateRda' },
  ]);

  return { detectedFormat, records, rowIndices };
}
