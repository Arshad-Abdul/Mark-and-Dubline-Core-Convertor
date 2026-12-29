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
import { citationsToDublinCore } from '../lib/citationParser.js';
import { encodeCsvBuffer, getCsvContentType, normalizeCsvEncoding } from '../lib/csvEncoding.js';
import { getSessionBuffer } from '../lib/uploadCache.js';
import { createUpload, setDownloadHeaders } from '../lib/httpUtils.js';

const router = express.Router();
const upload = createUpload({ maxFiles: 1 });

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
      'DOAB (Open Access Books)',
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
    res.status(status).json({ error: err.message || 'Copy-cataloging search failed.' });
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
    res.status(500).json({ error: err.message || 'Authority lookup failed.' });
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
    res.status(500).json({ error: err.message || 'Faculty lookup failed.' });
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
    res.status(status).json({ error: err.message || 'Scholarly import failed.' });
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
  const wosIdField = String(req.body.wosIdField || 'dc.identifier.wos').trim();

  let baseGrid;
  if (sourceModule === 'scopus') {
    baseGrid = await scopusCsvToDublinCoreCsv(fileBuffer, {
      filename: originalname,
      maxAuthors,
      collectionHandle,
      deduplicate,
    });
  } else if (sourceModule === 'wos') {
    baseGrid = await wosToDublinCoreCsv(fileBuffer, {
      filename: originalname,
      maxAuthors,
      collectionHandle,
      wosIdField,
      deduplicate,
    });
  } else {
    baseGrid = citationsToDublinCore(fileBuffer, {
      filename: originalname,
      maxAuthors,
      collectionHandle,
      deduplicate,
    });
  }

  return { sourceModule, originalname, baseGrid };
}

/**
 * POST /api/open-apis/enrich-dc
 * Resumable chunked enrichment for Scopus, WoS, or BibTeX/RIS datasets
 * via OpenAlex + Unpaywall + CrossRef (Missing DOIs + Retractions) + DOAJ + DataCite + Europe PMC.
 * Accepts startRow (0-indexed) & maxRows (1..50) so large 3,000+ row files enrich smoothly without timeouts!
 */
router.post('/enrich-dc', upload.single('file'), async (req, res) => {
  try {
    const { sourceModule, originalname, baseGrid } = await loadBaseDublinCoreGrid(req);
    const startRow = Math.max(0, parseInt(req.body.startRow || '0', 10) || 0);
    const maxRows = Math.min(50, Math.max(1, parseInt(req.body.maxRows || '25', 10) || 25));

    const enriched = await enrichDublinCoreGrid(
      { header: baseGrid.header, rows: baseGrid.rows },
      {
        enrichAbstracts: req.body.enrichAbstracts !== 'false',
        enrichUnpaywall: req.body.enrichUnpaywall !== 'false',
        findMissingDois: req.body.findMissingDois !== 'false',
        checkRetractions: req.body.checkRetractions !== 'false',
        verifyDoaj: req.body.verifyDoaj !== 'false',
        startRow,
        maxRows,
      },
    );

    if (req.body.download === 'true') {
      const csvEncoding = normalizeCsvEncoding(req.body.csvEncoding, 'utf8');
      const baseName = originalname.replace(/\.[^.]+$/, '') || sourceModule;
      setDownloadHeaders(res, `${baseName}_enriched_dublin_core.csv`, getCsvContentType(csvEncoding));
      res.setHeader('X-Record-Count', String(enriched.rows.length));
      return res.send(encodeCsvBuffer(enriched.csv, csvEncoding));
    }

    res.json({
      header: enriched.header,
      rows: enriched.chunkRows,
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
    const payload = { error: err.message || 'Scholarly enrichment failed.' };
    if (err?.code) payload.code = err.code;
    res.status(status).json(payload);
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

/**
 * POST /api/open-apis/export-enriched-dc
 * Applies accumulated chunked enrichment patches (from #1-#25, #26-#50, ..., up to all 3,000+ rows)
 * onto the full base dataset and streams the complete DSpace CSV instantly with ZERO extra API calls!
 */
router.post('/export-enriched-dc', upload.single('file'), async (req, res) => {
  try {
    const { sourceModule, originalname, baseGrid } = await loadBaseDublinCoreGrid(req);
    let enrichedHeader = [...baseGrid.header];
    if (req.body.enrichedHeader) {
      try {
        const parsedHeader = JSON.parse(req.body.enrichedHeader);
        if (Array.isArray(parsedHeader) && parsedHeader.length >= baseGrid.header.length) {
          enrichedHeader = parsedHeader.map((h) => String(h));
        }
      } catch {
        // fallback to base header
      }
    }

    let patches = {};
    if (req.body.patches) {
      try {
        const parsed = JSON.parse(req.body.patches);
        if (parsed && typeof parsed === 'object') patches = parsed;
      } catch {
        patches = {};
      }
    }

    const colIndexMap = baseGrid.header.map((h) => enrichedHeader.indexOf(h));
    const collectionColIdx = enrichedHeader.indexOf('collection');
    const currentCollectionHandle = String(req.body.collectionHandle || '').trim();
    const finalRows = baseGrid.rows.map((baseRow, rowIdx) => {
      const patchRow = patches[String(rowIdx)];
      if (Array.isArray(patchRow)) {
        const out = patchRow.map((v) => String(v ?? ''));
        while (out.length < enrichedHeader.length) out.push('');
        const sized = out.slice(0, enrichedHeader.length);
        // Always reflect the user's latest Collection Handle even if edited after enriching
        if (collectionColIdx >= 0) {
          sized[collectionColIdx] = currentCollectionHandle;
        }
        return sized;
      }
      const out = new Array(enrichedHeader.length).fill('');
      for (let i = 0; i < baseRow.length; i += 1) {
        const targetIdx = colIndexMap[i];
        if (targetIdx >= 0) out[targetIdx] = baseRow[i];
      }
      return out;
    });

    const csv = stringifyCsv([enrichedHeader, ...finalRows], { record_delimiter: '\r\n' });
    const csvEncoding = normalizeCsvEncoding(req.body.csvEncoding, 'utf8');
    const baseName = originalname.replace(/\.[^.]+$/, '') || sourceModule;
    setDownloadHeaders(res, `${baseName}_enriched_dublin_core.csv`, getCsvContentType(csvEncoding));
    res.setHeader('X-Record-Count', String(finalRows.length));
    return res.send(encodeCsvBuffer(csv, csvEncoding));
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    const payload = { error: err.message || 'Exporting enriched CSV failed.' };
    if (err?.code) payload.code = err.code;
    res.status(status).json(payload);
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

export default router;
