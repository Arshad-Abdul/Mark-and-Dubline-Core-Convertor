import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { loadTabularRecords } from './tabularLoader.js';
import { sanitizeCsvMatrix } from './csvEncoding.js';
import { assertRecordLimit } from './httpUtils.js';
import { applyEnrichedPatchesToGrid, parseDeletedIndices } from './dublinCoreToMarc.js';
import {
  applyDublinCoreDeduplication,
  applyDublinCoreUserTransforms,
  buildLookup,
  detectDublinCoreDuplicates,
  formatIssn,
  multiJoin,
  normalizeDoi,
  stripLineBreaks,
  toIso,
  validateDublinCoreGrid,
} from './dublinCoreUtils.js';

export const ALLOWED_WOS_ID_FIELDS = ['dc.identifier.wos', 'dc.identifier.other'];

// Order matches the required DSpace CSV column layout.
export const DEFAULT_DC_ELEMENTS = [
  'dc.title',
  'dc.contributor.author',
  'dc.subject',
  'dc.description.abstract',
  'dc.publisher',
  'dc.date.issued',
  'dc.type',
  'dc.identifier.doi',
  'dc.identifier.wos',
  'dc.identifier.issn',
  'dc.source',
  'dc.language.iso',
  'dc.rights',
  'dc.description.provenance',
];

function buildAuthors(get, maxAuthors) {
  // WoS headers: "Author Full Names", "Authors", "AF", "AU"
  const raw = get('Author Full Names', 'Authors', 'AF', 'AU');
  // Editors: "Book Editors", "Editors", "ED"
  const editorRaw = get('Book Editors', 'Editors', 'ED');

  if (!raw && !editorRaw) return { value: '', truncated: false };

  if (!raw && editorRaw) {
    return {
      value: editorRaw
        .split(';')
        .map((e) => e.trim())
        .filter(Boolean)
        .map((e) => `${e} (Ed.)`)
        .join('||'),
      truncated: false,
    };
  }

  const all = raw
    .split(';')
    .map((name) => name.trim().replace(/\s*\(\d+\)\s*$/, '').trim())
    .filter(Boolean);

  const truncated = maxAuthors > 0 && all.length > maxAuthors;
  const list = truncated ? all.slice(0, maxAuthors) : all;
  return { value: list.join('||'), truncated };
}

function buildSubject(get) {
  // WoS Author Keywords (DE) + Keywords Plus (ID)
  const authorKw = get('Author Keywords', 'DE');
  const plusKw = get('Keywords Plus', 'ID', 'Keywords');
  return multiJoin([authorKw, plusKw]);
}

function buildSource(get) {
  const journal = get('Source Title', 'Source', 'SO');
  if (!journal) return '';

  const volume = get('Volume', 'VL');
  const issue = get('Issue', 'IS');
  const start = get('Beginning Page', 'Page start', 'BP', 'Start Page');
  const end = get('Ending Page', 'Page end', 'EP', 'End Page');
  const artNo = get('Article Number', 'Art. No.', 'AR');

  let src = journal;
  if (volume) src += `, vol. ${volume}`;
  if (issue) src += `, no. ${issue}`;
  if (start && end) src += `, pp. ${start}-${end}`;
  else if (start) src += `, p. ${start}`;
  else if (artNo) src += `, art. ${artNo}`;

  return src;
}

function buildDescription(get) {
  const abstract = get('Abstract', 'AB');
  const conference = [
    get('Conference Title', 'Conference name', 'CT'),
    get('Conference Date', 'CD'),
    get('Conference Location', 'CL'),
    get('Conference Sponsor', 'HO'),
  ].filter(Boolean).join('; ');

  const funding = [
    get('Funding Orgs', 'FU'),
    get('Funding Text', 'FX'),
  ].filter(Boolean).join(' ');

  const parts = [];
  if (abstract) parts.push(abstract);
  if (conference) parts.push(`Conference: ${conference}`);
  if (funding) parts.push(`Funding: ${funding}`);

  // DSpace Java CSV parser does not support multiline cells — join with pipe
  return parts.join(' | ');
}

function buildYear(get) {
  const year = get('Publication Year', 'Year', 'PY');
  if (year) return year;
  const dateStr = get('Publication Date', 'PD', 'Early Access Date', 'EA');
  if (dateStr) {
    const m = dateStr.match(/\b(1[789]\d{2}|20\d{2}|2100)\b/);
    if (m) return m[1];
  }
  return '';
}

function buildIssns(get) {
  const printIssn = get('ISSN', 'SN');
  const eIssn = get('eISSN', 'EI');
  return formatIssn([printIssn, eIssn].filter(Boolean).join(';'));
}

function mapRowToDC(row, { maxAuthors = 0, wosIdField = 'dc.identifier.wos' } = {}) {
  const get = buildLookup(row);
  const wosId = get('UT (Unique WOS ID)', 'Accession Number', 'UT');
  const authors = buildAuthors(get, maxAuthors);

  const mapped = {
    'dc.title': get('Article Title', 'Title', 'TI', 'Document Title'),
    'dc.contributor.author': authors.value,
    'dc.subject': buildSubject(get),
    'dc.description.abstract': buildDescription(get),
    'dc.publisher': get('Publisher', 'PU'),
    'dc.date.issued': buildYear(get),
    'dc.type': get('Document Type', 'DT'),
    'dc.identifier.doi': normalizeDoi(get('DOI', 'DI', 'DOI Link')),
    'dc.identifier.issn': buildIssns(get),
    'dc.source': buildSource(get),
    'dc.language.iso': toIso(get('Language', 'LA')),
    'dc.rights': get('Open Access Designations', 'Open Access', 'OA'),
    'dc.description.provenance': 'Web of Science',
  };

  mapped[wosIdField] = wosId;
  return { mapped, truncatedAuthor: authors.truncated };
}

/**
 * Converts Web of Science tabular data (Buffer from CSV, TSV, TXT, XLSX, XLS)
 * into a DSpace metadata-import Dublin Core CSV string.
 */
export async function wosToDublinCoreCsv(
  buffer,
  {
    filename = '',
    maxAuthors = 0,
    collectionHandle = '',
    wosIdField = 'dc.identifier.wos',
    previewLimit = 0,
    previewOffset = 0,
    searchQuery = '',
    deduplicate = false,
    dedupMatchBy = 'smart',
    dedupStrategy = 'richest',
    deletedIndices = null,
    retractedIndices = null,
    yearFrom = '',
    yearTo = '',
    customColumns = null,
    bulkFill = null,
    cellEdits = null,
    includeColumns = null,
    enrichedHeader = [],
    patches = {},
    skipCsv = false,
  } = {},
) {
  const safeIdField = ALLOWED_WOS_ID_FIELDS.includes(wosIdField) ? wosIdField : 'dc.identifier.wos';
  const records = await loadTabularRecords(buffer, filename);

  if (!records || records.length === 0) {
    const err = new Error('No records found in the uploaded Web of Science file.');
    err.status = 400;
    throw err;
  }
  assertRecordLimit(records.length);

  const dcElements = DEFAULT_DC_ELEMENTS.map((el) => (el === 'dc.identifier.wos' ? safeIdField : el));
  const HEADER = ['id', 'collection', ...dcElements];
  const detectedColumns = Object.keys(records[0] || {});
  let truncatedAuthorCount = 0;
  const allMapped = records.map((row) => {
    const res = mapRowToDC(row, { maxAuthors, wosIdField: safeIdField });
    if (res.truncatedAuthor) truncatedAuthorCount += 1;
    return res.mapped;
  });
  const dupInfo = detectDublinCoreDuplicates(allMapped, {
    idKey: safeIdField,
    idLabel: 'WoS UT',
    matchBy: dedupMatchBy,
  });

  const deduped = deduplicate
    ? applyDublinCoreDeduplication(allMapped, {
        idKey: safeIdField,
        idLabel: 'WoS UT',
        matchBy: dedupMatchBy,
        strategy: dedupStrategy,
      })
    : null;
  const activeMapped = deduped ? deduped.rows : allMapped;

  // Remap duplicate group item indices to surviving deduplicated indices while preserving unique origIndex
  if (deduped && Array.isArray(dupInfo.duplicateGroups)) {
    const workingByOrig = new Map(deduped.keptIndices.map((orig, wIdx) => [orig, wIdx]));
    for (const grp of dupInfo.duplicateGroups) {
      const survivor = grp.items.find((it) => workingByOrig.has(it.origIndex ?? it.rowIndex));
      const survivorWIdx = survivor ? workingByOrig.get(survivor.origIndex ?? survivor.rowIndex) : 0;
      for (const it of grp.items) {
        const orig = it.origIndex ?? it.rowIndex;
        it.origIndex = orig;
        const mapped = workingByOrig.get(orig);
        it.droppedByDedup = mapped === undefined;
        it.rowIndex = mapped !== undefined ? mapped : survivorWIdx;
      }
      grp.recommendedKeepIndex = survivorWIdx;
    }
  }

  const baseRows = activeMapped.map((mapped) => [
    '+',
    collectionHandle,
    ...dcElements.map((el) => stripLineBreaks(mapped[el])),
  ]);

  const hasEnrichedPatches =
    Array.isArray(enrichedHeader) &&
    enrichedHeader.length > 0 &&
    patches &&
    Object.keys(patches).length > 0;
  const effectiveGrid = hasEnrichedPatches
    ? applyEnrichedPatchesToGrid(HEADER, baseRows, {
        enrichedHeader,
        patches,
        collectionHandle,
      })
    : { header: HEADER, rows: baseRows };

  if (previewLimit > 0) {
    const transformed = applyDublinCoreUserTransforms(effectiveGrid.header, effectiveGrid.rows, {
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
    const delSet = parseDeletedIndices(deletedIndices);
    const activeFilteredCount = transformed.rowIndices.filter((idx) => !delSet.has(idx)).length;
    const qa = validateDublinCoreGrid(transformed.allHeader, transformed.allRows, {
      deletedIndices,
      retractedIndices,
    });
    const safeOffset = Math.max(0, Math.min(transformed.rows.length, previewOffset || 0));
    const sliceRows = transformed.rows.slice(safeOffset, safeOffset + previewLimit);
    const sliceIndices = transformed.rowIndices.slice(safeOffset, safeOffset + previewLimit);
    return {
      csv: '',
      header: transformed.allHeader,
      rows: sliceRows,
      rowIndices: sliceIndices,
      offset: safeOffset,
      limit: previewLimit,
      filteredCount: transformed.rows.length,
      activeFilteredCount,
      recordCount: activeMapped.length,
      originalRecordCount: records.length,
      duplicateCount: dupInfo.duplicateCount,
      duplicates: dupInfo.duplicates.slice(0, 100),
      duplicateReasons: dupInfo.duplicateReasons,
      duplicateGroups: dupInfo.duplicateGroups,
      truncatedGroups: dupInfo.truncatedGroups,
      truncatedAuthorCount,
      detectedColumns,
      qaSummary: qa.summary,
      qaIssues: qa.issues,
      qaFlaggedByKind: qa.flaggedByKind,
      qaTruncated: qa.truncated,
    };
  }

  const transformed = applyDublinCoreUserTransforms(effectiveGrid.header, effectiveGrid.rows, {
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

  const csv = skipCsv
    ? ''
    : stringifyCsv(sanitizeCsvMatrix([transformed.header, ...transformed.rows], { exemptCols: [0] }), {
        record_delimiter: '\r\n',
      });

  return {
    csv,
    header: transformed.header,
    rows: transformed.rows,
    recordCount: transformed.rows.length,
    originalRecordCount: records.length,
    duplicateCount: dupInfo.duplicateCount,
    duplicates: dupInfo.duplicates.slice(0, 100),
    duplicateReasons: dupInfo.duplicateReasons,
    duplicateGroups: dupInfo.duplicateGroups,
    truncatedAuthorCount,
    detectedColumns,
  };
}
