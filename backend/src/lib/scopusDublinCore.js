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

// Exact DC fields registered in DSpace — order matches the required DSpace CSV layout.
export const DC_ELEMENTS = [
  'dc.title',
  'dc.contributor.author',
  'dc.subject',
  'dc.description.abstract',
  'dc.publisher',
  'dc.date.issued',
  'dc.type',
  'dc.identifier.doi',
  'dc.identifier.scopus',
  'dc.identifier.issn',
  'dc.source',
  'dc.language.iso',
  'dc.rights',
  'dc.description.provenance',
];

function buildAuthors(get, maxAuthors) {
  const raw = get('Author full names', 'Authors');
  const editorRaw = get('Editors', 'Editor(s)', 'Editor');

  if (!raw && !editorRaw) return { value: '', truncated: false };

  // No authors — fall back to editors marked with (Ed.)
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
  const authorKw = get('Author Keywords', 'Author keywords');
  const indexKw = get('Index Keywords', 'Indexed keywords');
  return multiJoin([authorKw, indexKw]);
}

function buildSource(get) {
  const journal = get('Source title');
  if (!journal) return '';
  const volume = get('Volume');
  const issue = get('Issue');
  const start = get('Page start', 'Start Page');
  const end = get('Page end', 'End Page');
  const artNo = get('Art. No.', 'Article Number');
  let src = journal;
  if (volume) src += `, vol. ${volume}`;
  if (issue) src += `, no. ${issue}`;
  if (start && end) src += `, pp. ${start}-${end}`;
  else if (start) src += `, p. ${start}`;
  else if (artNo) src += `, art. ${artNo}`;
  return src;
}

function buildDescription(get) {
  const abstract = get('Abstract');
  const conference = [
    get('Conference name', 'Conference Name'),
    get('Conference date', 'Conference Date'),
    get('Conference location', 'Conference Location'),
  ].filter(Boolean).join('; ');
  const funding = [
    get('Funding Details', 'Funding details'),
    get('Funding Texts', 'Funding texts', 'Funding text'),
  ].filter(Boolean).join(' ');
  const parts = [];
  if (abstract) parts.push(abstract);
  if (conference) parts.push(`Conference: ${conference}`);
  if (funding) parts.push(`Funding: ${funding}`);
  // DSpace's Java CSV parser does not handle multi-line quoted cells — join
  // sections with a pipe separator instead of literal newlines.
  return parts.join(' | ');
}

function mapRowToDC(row, { maxAuthors = 0 } = {}) {
  const get = buildLookup(row);
  const authors = buildAuthors(get, maxAuthors);
  return {
    mapped: {
      'dc.title': get('Title', 'Document title', 'Document Title'),
      'dc.contributor.author': authors.value,
      'dc.subject': buildSubject(get),
      'dc.description.abstract': buildDescription(get),
      'dc.publisher': get('Publisher'),
      'dc.date.issued': get('Year', 'Publication Year'),
      'dc.type': get('Document Type', 'Document type'),
      'dc.identifier.doi': normalizeDoi(get('DOI')),
      'dc.identifier.scopus': get('EID'),
      'dc.identifier.issn': formatIssn(get('ISSN')),
      'dc.source': buildSource(get),
      'dc.language.iso': toIso(get('Language of Original Document', 'Language')),
      'dc.rights': get('Open Access', 'Open access'),
      'dc.description.provenance': 'Scopus',
    },
    truncatedAuthor: authors.truncated,
  };
}

export async function scopusCsvToDublinCoreCsv(
  buffer,
  {
    filename = '',
    maxAuthors = 0,
    collectionHandle = '',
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
  const records = await loadTabularRecords(buffer, filename);

  if (!records || records.length === 0) {
    const err = new Error('No records found in the Scopus file.');
    err.status = 400;
    throw err;
  }
  assertRecordLimit(records.length);

  // DSpace CSV: id and collection must be the first two columns.
  const HEADER = ['id', 'collection', ...DC_ELEMENTS];
  const detectedColumns = Object.keys(records[0] || {});
  let truncatedAuthorCount = 0;
  const allMapped = records.map((row) => {
    const res = mapRowToDC(row, { maxAuthors });
    if (res.truncatedAuthor) truncatedAuthorCount += 1;
    return res.mapped;
  });
  const dupInfo = detectDublinCoreDuplicates(allMapped, {
    idKey: 'dc.identifier.scopus',
    idLabel: 'Scopus EID',
    matchBy: dedupMatchBy,
  });

  const deduped = deduplicate
    ? applyDublinCoreDeduplication(allMapped, {
        idKey: 'dc.identifier.scopus',
        idLabel: 'Scopus EID',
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
    ...DC_ELEMENTS.map((el) => stripLineBreaks(mapped[el])),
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

  // Windows CRLF for Excel compatibility (preserve DSpace col 0 `id = '+'`, neutralize formulas elsewhere).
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
