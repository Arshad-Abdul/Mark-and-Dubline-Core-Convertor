import express from 'express';
import { promises as fs } from 'fs';
import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { getApiCacheStats } from '../lib/externalApiClient.js';
import {
  copyCatalogBooks,
  lookupBookCoverUrl,
  searchAuthoritiesUnified,
} from '../lib/openBookApis.js';
import {
  enrichDublinCoreGrid,
  importScholarlyWorks,
  searchOpenAlexAuthors,
} from '../lib/openScholarlyApis.js';
import { scopusCsvToDublinCoreCsv } from '../lib/scopusDublinCore.js';
import { wosToDublinCoreCsv } from '../lib/wosDublinCore.js';
import { citationsToDublinCore, citationsToMarcRecords } from '../lib/citationParser.js';
import {
  applyDublinCoreUserTransforms,
  buildDublinCoreXlsxBuffer,
} from '../lib/dublinCoreUtils.js';
import { mergeModuleFiles } from '../lib/multiFileMerge.js';
import {
  applyEnrichedPatchesToGrid,
  dublinCoreGridToMarcRecords,
  parseEnrichedOverlay,
} from '../lib/dublinCoreToMarc.js';
import { writeOutput } from '../lib/convert.js';
import {
  encodeCsvBuffer,
  getCsvContentType,
  normalizeCsvEncoding,
  sanitizeCsvMatrix,
} from '../lib/csvEncoding.js';
import { getSessionBuffer, storeSessionBuffer } from '../lib/uploadCache.js';
import {
  createUpload,
  getFileExtension,
  MAX_BATCH_FILES,
  MAX_BATCH_TOTAL_BYTES,
  MAX_BATCH_TOTAL_MB,
  safeErrorMessage,
  setDownloadHeaders,
} from '../lib/httpUtils.js';
import { EXTENSIONS, MIME_TYPES } from './convert.js';

const router = express.Router();
const upload = createUpload({ maxFiles: 1 });
const uploadMulti = createUpload({ maxFiles: MAX_BATCH_FILES });

router.get('/status', (_req, res) => {
  res.json({
    ok: true,
    cache: getApiCacheStats(),
    apis: [
      'Library of Congress SRU (MARCXML)',
      'Library of Congress Authorities (LCSH/LCNAF)',
      'Harvard LibraryCloud',
      'OpenLibrary Books & Covers',
      'Google Books',
      'VIAF Authority File',
      'OCLC FAST Subjects',
      'Unpaywall / DOAB (Open Access Books)',
      'OpenAlex (250M+ Works)',
      'Unpaywall (OA Licenses & PDFs)',
      'CrossRef (DOIs & Retractions)',
      'ORCID Public Works',
      'DOAJ (Open Access Journals)',
      'DataCite (Datasets/Theses)',
      'Europe PMC / PubMed & arXiv',
      'Wikidata Linked Data',
    ],
  });
});

/**
 * POST /api/open-apis/copy-catalog
 * Body: { mode: 'isbn' | 'title', input: string, maxRecords?: number }
 * Fetches full Koha/RDA-ready MARC21 records via LoC SRU -> Harvard -> OpenLibrary -> Google Books -> DOAB.
 */
router.post('/copy-catalog', express.json({ limit: '256kb' }), async (req, res) => {
  try {
    const mode = req.body?.mode === 'title' ? 'title' : 'isbn';
    const input = String(req.body?.input || '').trim();
    const maxRecords = parseInt(String(req.body?.maxRecords || '5'), 10) || 5;
    const result = await copyCatalogBooks({ mode, input, maxRecords });
    res.json(result);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Copy-cataloging search failed.') });
  }
});

/**
 * GET /api/open-apis/authority?q=...&kind=author|subject|wikidata
 * Searches LCNAF/LCSH (id.loc.gov), VIAF, OCLC FAST, and Wikidata.
 */
router.get('/authority', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const kind = ['author', 'subject', 'wikidata'].includes(String(req.query.kind))
      ? String(req.query.kind)
      : 'subject';
    if (q.length < 2) {
      return res.json({ query: q, kind, results: [] });
    }
    const results = await searchAuthoritiesUnified(q, kind);
    res.json({ query: q, kind, results });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: safeErrorMessage(err, 'Authority lookup failed.') });
  }
});

/**
 * GET /api/open-apis/cover?isbn=...
 * Multi-source Koha-style book cover lookup (OpenLibrary Covers -> Google Books Jackets), cached in LRU.
 */
router.get('/cover', async (req, res) => {
  try {
    const isbn = String(req.query.isbn || '').trim();
    if (!isbn) return res.json({ found: false, url: '', source: '' });
    const hit = await lookupBookCoverUrl(isbn);
    if (!hit) return res.json({ found: false, url: '', source: '' });
    res.json({ found: true, url: hit.url, source: hit.source });
  } catch (err) {
    console.error(err);
    res.json({ found: false, url: '', source: '' });
  }
});

/**
 * GET /api/open-apis/search-authors?q=...&institution=...
 * 2-step Faculty Disambiguation Search via OpenAlex (Name + optional Institution filter).
 */
router.get('/search-authors', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const institution = String(req.query.institution || '').trim();
    const limit = Math.min(12, Math.max(1, parseInt(String(req.query.limit || '8'), 10) || 8));
    if (q.length < 2) {
      return res.json({ query: q, institutionMatched: '', institutionFilterApplied: false, authors: [] });
    }
    const result = await searchOpenAlexAuthors(q, institution, limit);
    res.json({ query: q, ...result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: safeErrorMessage(err, 'Faculty lookup failed.') });
  }
});

/**
 * POST /api/open-apis/scholarly-import
 * Body: { mode: 'ids' | 'orcid' | 'author' | 'institution', input: string, authorLabel?: string, limit?: number, yearFrom?: string, yearTo?: string, cursor?: string }
 * Fetches works from ORCID / OpenAlex / CrossRef / DataCite / Europe PMC / arXiv / Unpaywall
 * and returns a ready RIS document for BibTeX/RIS -> DSpace CSV or MARC21.
 */
router.post('/scholarly-import', express.json({ limit: '256kb' }), async (req, res) => {
  try {
    const mode = ['ids', 'orcid', 'author', 'institution'].includes(String(req.body?.mode))
      ? String(req.body.mode)
      : 'ids';
    const input = String(req.body?.input || '').trim();
    const authorLabel = String(req.body?.authorLabel || '').trim();
    const limit = parseInt(String(req.body?.limit || '25'), 10) || 25;
    const yearFrom = String(req.body?.yearFrom || '').trim();
    const yearTo = String(req.body?.yearTo || '').trim();
    const cursor = String(req.body?.cursor || '*').trim();
    const result = await importScholarlyWorks({
      mode,
      input,
      authorLabel,
      limit,
      yearFrom,
      yearTo,
      cursor,
    });
    res.json(result);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Scholarly import failed.') });
  }
});

async function loadBaseDublinCoreGrid(req) {
  const sourceModule = ['scopus', 'wos', 'citations'].includes(String(req.body.module))
    ? String(req.body.module)
    : 'scopus';

  let fileBuffer;
  let originalname = `${sourceModule}.csv`;

  if (req.file) {
    fileBuffer = await fs.readFile(req.file.path);
    originalname = req.file.originalname;
  } else if (req.body.sessionId) {
    const cached = await getSessionBuffer(req.body.sessionId);
    if (!cached) {
      const err = new Error('Upload session expired. Re-uploading file…');
      err.status = 410;
      err.code = 'SESSION_EXPIRED';
      throw err;
    }
    fileBuffer = cached.buffer;
    originalname = cached.originalname;
  } else {
    const err = new Error('No file or upload session provided.');
    err.status = 400;
    throw err;
  }

  const maxAuthors = Math.max(0, parseInt(req.body.maxAuthors || '0', 10) || 0);
  const collectionHandle = String(req.body.collectionHandle || '').trim();
  const deduplicate = req.body.deduplicate === 'true';
  const dedupMatchBy = String(req.body.dedupMatchBy || 'smart').trim();
  const dedupStrategy = String(req.body.dedupStrategy || 'richest').trim();
  const wosIdField = String(req.body.wosIdField || 'dc.identifier.wos').trim();

  let baseGrid;
  if (sourceModule === 'scopus') {
    baseGrid = await scopusCsvToDublinCoreCsv(fileBuffer, {
      filename: originalname,
      maxAuthors,
      collectionHandle,
      deduplicate,
      dedupMatchBy,
      dedupStrategy,
      skipCsv: true,
    });
  } else if (sourceModule === 'wos') {
    baseGrid = await wosToDublinCoreCsv(fileBuffer, {
      filename: originalname,
      maxAuthors,
      collectionHandle,
      wosIdField,
      deduplicate,
      dedupMatchBy,
      dedupStrategy,
      skipCsv: true,
    });
  } else {
    baseGrid = citationsToDublinCore(fileBuffer, {
      filename: originalname,
      maxAuthors,
      collectionHandle,
      deduplicate,
      dedupMatchBy,
      dedupStrategy,
      skipCsv: true,
    });
  }

  return { sourceModule, originalname, baseGrid, fileBuffer, maxAuthors, deduplicate, dedupMatchBy, dedupStrategy };
}

/**
 * POST /api/open-apis/enrich-dc
 * Resumable chunked enrichment for Scopus, WoS, or BibTeX/RIS datasets
 * via OpenAlex + Unpaywall + CrossRef (Missing DOIs + Retractions) + DOAJ + DataCite + Europe PMC.
 * Uses user edits/bulk fills as lookup hints while keeping the returned enrichment overlay pure
 * (never baking customColumns, bulkFill, or cellEdits into patches so undo/delete stays 100% clean!).
 */
router.post('/enrich-dc', upload.single('file'), async (req, res) => {
  try {
    const { sourceModule, originalname, baseGrid } = await loadBaseDublinCoreGrid(req);
    const startRow = Math.max(0, parseInt(req.body.startRow || '0', 10) || 0);
    const maxRows = Math.min(50, Math.max(1, parseInt(req.body.maxRows || '25', 10) || 25));

    // Compute user edits / bulk fills ONLY as lookup hints (so manually fixed DOIs/titles work)
    // while enriching purely onto baseGrid so customColumns/cellEdits/bulkFill are NEVER frozen into patches!
    const preEdited = applyDublinCoreUserTransforms(baseGrid.header, baseGrid.rows, {
      collectionHandle: req.body.collectionHandle,
      customColumns: req.body.customColumns,
      bulkFill: req.body.bulkFill,
      cellEdits: req.body.cellEdits,
      filterRows: false,
      applyColumnFilter: false,
    });

    const isDownload = req.body.download === 'true';
    const enriched = await enrichDublinCoreGrid(
      { header: baseGrid.header, rows: baseGrid.rows },
      {
        lookupHeader: preEdited.allHeader,
        lookupRows: preEdited.allRows,
        enrichAbstracts: req.body.enrichAbstracts !== 'false',
        enrichUnpaywall: req.body.enrichUnpaywall !== 'false',
        findMissingDois: req.body.findMissingDois !== 'false',
        checkRetractions: req.body.checkRetractions !== 'false',
        verifyDoaj: req.body.verifyDoaj !== 'false',
        startRow,
        maxRows,
        deletedIndices: req.body.deletedIndices,
        includeCsv: isDownload,
      },
    );

    if (isDownload) {
      const transformed = applyDublinCoreUserTransforms(enriched.header, enriched.rows, {
        collectionHandle: req.body.collectionHandle,
        customColumns: req.body.customColumns,
        bulkFill: req.body.bulkFill,
        cellEdits: req.body.cellEdits,
        includeColumns: req.body.includeColumns,
        filterRows: false,
        applyColumnFilter: true,
      });
      const csv = stringifyCsv(
        sanitizeCsvMatrix([transformed.header, ...transformed.rows], { exemptCols: [0] }),
        { record_delimiter: '\r\n' },
      );
      const csvEncoding = normalizeCsvEncoding(req.body.csvEncoding, 'utf8');
      const baseName = originalname.replace(/\.[^.]+$/, '') || sourceModule;
      setDownloadHeaders(res, `${baseName}_enriched_dublin_core.csv`, getCsvContentType(csvEncoding));
      res.setHeader('X-Record-Count', String(transformed.rows.length));
      return res.send(encodeCsvBuffer(csv, csvEncoding));
    }

    res.json({
      header: enriched.header,
      rows: enriched.chunkRows,
      modifiedIndices: enriched.modifiedIndices,
      startRow: enriched.startRow,
      endRow: enriched.endRow,
      hasMore: enriched.hasMore,
      totalRows: enriched.rows.length,
      stats: enriched.stats,
      retractions: enriched.retractions,
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    const payload = { error: safeErrorMessage(err, 'Scholarly enrichment failed.') };
    if (err?.code) payload.code = err.code;
    res.status(status).json(payload);
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

/**
 * POST /api/open-apis/export-enriched-dc
 * Applies accumulated chunked enrichment patches (from #1-#25, #26-#50, ..., up to all 3,000+ rows)
 * plus optional deletedIndices onto the full base dataset and streams the complete DSpace CSV instantly.
 */
router.post('/export-enriched-dc', upload.single('file'), async (req, res) => {
  try {
    const { sourceModule, originalname, baseGrid } = await loadBaseDublinCoreGrid(req);
    const { enrichedHeader, patches } = parseEnrichedOverlay(
      req.body.enrichedHeader,
      req.body.patches,
    );
    const merged = applyEnrichedPatchesToGrid(baseGrid.header, baseGrid.rows, {
      enrichedHeader,
      patches,
      collectionHandle: req.body.collectionHandle,
    });
    const filterQuery = String(req.body.filterQuery || '').trim();
    const yearFrom = String(req.body.yearFrom || '').trim();
    const yearTo = String(req.body.yearTo || '').trim();
    const transformed = applyDublinCoreUserTransforms(merged.header, merged.rows, {
      collectionHandle: req.body.collectionHandle,
      customColumns: req.body.customColumns,
      bulkFill: req.body.bulkFill,
      cellEdits: req.body.cellEdits,
      includeColumns: req.body.includeColumns,
      deletedIndices: req.body.deletedIndices,
      searchQuery: filterQuery,
      yearFrom,
      yearTo,
      filterRows: true,
      applyColumnFilter: true,
    });
    if (transformed.rows.length === 0) {
      return res.status(400).json({
        error: 'No records remain to export (all records were deleted or filtered out).',
      });
    }

    const outputFormat = String(req.body.outputFormat || 'csv').toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
    const baseName = originalname.replace(/\.[^.]+$/, '') || sourceModule;
    const filterSuffix = filterQuery || yearFrom || yearTo ? '_filtered' : '';

    if (outputFormat === 'xlsx') {
      const xlsxBuf = await buildDublinCoreXlsxBuffer(
        transformed.header,
        transformed.rows,
        'Enriched Dublin Core',
      );
      setDownloadHeaders(
        res,
        `${baseName}${filterSuffix}_enriched_dublin_core.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('X-Record-Count', String(transformed.rows.length));
      return res.send(xlsxBuf);
    }

    const csv = stringifyCsv(
      sanitizeCsvMatrix([transformed.header, ...transformed.rows], { exemptCols: [0] }),
      { record_delimiter: '\r\n' },
    );
    const csvEncoding = normalizeCsvEncoding(req.body.csvEncoding, 'utf8');
    setDownloadHeaders(
      res,
      `${baseName}${filterSuffix}_enriched_dublin_core.csv`,
      getCsvContentType(csvEncoding),
    );
    res.setHeader('X-Record-Count', String(transformed.rows.length));
    return res.send(encodeCsvBuffer(csv, csvEncoding));
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    const payload = { error: safeErrorMessage(err, 'Exporting enriched CSV failed.') };
    if (err?.code) payload.code = err.code;
    res.status(status).json(payload);
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

/**
 * POST /api/open-apis/export-dc-as-marc
 * Converts a Scopus, WoS, or BibTeX/RIS dataset (including enriched patches, inline edits,
 * bulk fills, custom columns, search/year filters & deletedIndices) into Koha/RDA-ready MARC21.
 */
router.post('/export-dc-as-marc', upload.single('file'), async (req, res) => {
  try {
    const outputFormat = ['mrk', 'mrc', 'marcxml'].includes(String(req.body.outputFormat || 'mrk').toLowerCase())
      ? String(req.body.outputFormat || 'mrk').toLowerCase()
      : 'mrk';
    const {
      sourceModule,
      originalname,
      baseGrid,
      fileBuffer,
      maxAuthors,
      deduplicate,
      dedupMatchBy,
      dedupStrategy,
    } = await loadBaseDublinCoreGrid(req);
    const { enrichedHeader, patches } = parseEnrichedOverlay(
      req.body.enrichedHeader,
      req.body.patches,
    );

    let records;
    if (sourceModule === 'citations') {
      // Preserve native BibTeX/RIS fields (001 citationKey, 264$a place, 300$a pages, structured 773$g)
      const built = citationsToMarcRecords(fileBuffer, {
        filename: originalname,
        maxAuthors,
        deduplicate,
        dedupMatchBy,
        dedupStrategy,
        enrichedHeader,
        patches,
        bulkFill: req.body.bulkFill,
        cellEdits: req.body.cellEdits,
        deletedIndices: req.body.deletedIndices,
        searchQuery: String(req.body.filterQuery || '').trim(),
        yearFrom: String(req.body.yearFrom || '').trim(),
        yearTo: String(req.body.yearTo || '').trim(),
      });
      records = built.records;
    } else {
      const merged = applyEnrichedPatchesToGrid(baseGrid.header, baseGrid.rows, {
        enrichedHeader,
        patches,
        collectionHandle: req.body.collectionHandle,
      });
      const transformed = applyDublinCoreUserTransforms(merged.header, merged.rows, {
        collectionHandle: req.body.collectionHandle,
        customColumns: req.body.customColumns,
        bulkFill: req.body.bulkFill,
        cellEdits: req.body.cellEdits,
        deletedIndices: req.body.deletedIndices,
        searchQuery: String(req.body.filterQuery || '').trim(),
        yearFrom: String(req.body.yearFrom || '').trim(),
        yearTo: String(req.body.yearTo || '').trim(),
        filterRows: true,
        applyColumnFilter: false,
      });
      if (transformed.rows.length === 0) {
        return res.status(400).json({
          error: 'No records remain to export (all records were deleted or filtered out).',
        });
      }
      records = dublinCoreGridToMarcRecords(transformed.header, transformed.rows);
    }
    const output = await writeOutput(records, outputFormat, {});
    const baseName = originalname.replace(/\.[^.]+$/, '') || sourceModule;
    setDownloadHeaders(
      res,
      `${baseName}_marc.${EXTENSIONS[outputFormat]}`,
      MIME_TYPES[outputFormat],
    );
    res.setHeader('X-Record-Count', String(records.length));
    return res.send(output);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    const payload = { error: safeErrorMessage(err, 'Converting Dublin Core dataset to MARC21 failed.') };
    if (err?.code) payload.code = err.code;
    res.status(status).json(payload);
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

/**
 * POST /api/open-apis/merge-files
 * Merges 2+ uploaded files for Scopus, WoS, Excel/CSV -> MARC, or BibTeX/RIS
 * into one unified UTF-8 CSV or RIS file so cross-file dedup, enrichment, QA & export run seamlessly.
 */
router.post('/merge-files', uploadMulti.array('files', MAX_BATCH_FILES), async (req, res) => {
  try {
    const moduleName = String(req.body.module || '').trim().toLowerCase();
    if (!['scopus', 'wos', 'delimited', 'citations'].includes(moduleName)) {
      return res.status(400).json({ error: 'Invalid module. Expected scopus, wos, delimited, or citations.' });
    }
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded to merge.' });
    }
    const totalBytes = req.files.reduce((sum, f) => sum + (f.size || 0), 0);
    if (totalBytes > MAX_BATCH_TOTAL_BYTES) {
      return res.status(413).json({
        error: `Combined batch size exceeds the ${MAX_BATCH_TOTAL_MB} MB server limit.`,
      });
    }

    const allowedExtsByModule = {
      scopus: new Set(['csv', 'tsv', 'txt', 'xlsx', 'xls']),
      wos: new Set(['csv', 'tsv', 'txt', 'xlsx', 'xls']),
      delimited: new Set(['csv', 'tsv', 'txt', 'xlsx', 'xls']),
      citations: new Set(['bib', 'bibtex', 'ris', 'txt']),
    };
    const allowedExts = allowedExtsByModule[moduleName];

    const loaded = [];
    for (const f of req.files) {
      const ext = String(f.originalname || '').split('.').pop()?.toLowerCase() || '';
      if (!allowedExts.has(ext)) {
        return res.status(400).json({
          error: `Unsupported file type ".${ext || '?'}" for ${moduleName} merge (${f.originalname}).`,
        });
      }
      // Pass disk path so mergeModuleFiles reads one file at a time (keeps peak RAM bounded on 4 GB VPS)
      loaded.push({
        path: f.path,
        originalname: f.originalname,
      });
    }

    const merged = await mergeModuleFiles(moduleName, loaded);
    // Cache merged output in Upload-Once session cache so follow-up /preview or /inspect
    // works seamlessly even when combined merged output exceeds 50 MB (up to 150 MB)!
    const mergedSessionId = await storeSessionBuffer(merged.buffer, {
      originalname: merged.filename,
      inputFormat: getFileExtension(merged.filename) || 'csv',
    });
    setDownloadHeaders(res, merged.filename, merged.mimeType);
    res.setHeader('X-File-Count', String(merged.fileCount));
    res.setHeader('X-Record-Count', String(merged.totalRecords));
    res.setHeader('X-Session-Id', mergedSessionId);
    // Cap X-Merged-Breakdown header to <= 2048 encoded bytes so Nginx never triggers 502 Bad Gateway
    let breakdownList = merged.perFile.map((p) => ({
      filename: String(p.filename || '').slice(0, 60),
      records: p.records,
    }));
    let encodedBreakdown = encodeURIComponent(JSON.stringify(breakdownList));
    while (encodedBreakdown.length > 2048 && breakdownList.length > 1) {
      breakdownList = breakdownList.slice(0, breakdownList.length - 1);
      const omitted = merged.perFile.length - breakdownList.length;
      encodedBreakdown = encodeURIComponent(
        JSON.stringify([...breakdownList, { filename: `+${omitted} more file(s)`, records: 0 }]),
      );
    }
    res.setHeader('X-Merged-Breakdown', encodedBreakdown.slice(0, 2048));
    return res.send(merged.buffer);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Could not merge uploaded files.') });
  } finally {
    if (Array.isArray(req.files)) {
      await Promise.all(req.files.map((f) => fs.unlink(f.path).catch(console.error)));
    }
  }
});

export default router;
