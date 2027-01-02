import express from 'express';
import { promises as fs } from 'fs';
import { citationsToDublinCore, citationsToMarcRecords } from '../lib/citationParser.js';
import { buildDublinCoreXlsxBuffer } from '../lib/dublinCoreUtils.js';
import {
  parseEnrichedOverlay,
  summarizeMarcRecordsForPreview,
} from '../lib/dublinCoreToMarc.js';
import { encodeCsvBuffer, getCsvContentType, normalizeCsvEncoding } from '../lib/csvEncoding.js';
import { writeMarcMnemonic } from '../lib/marcMnemonic.js';
import { writeOutput } from '../lib/convert.js';
import { getSessionBuffer, storeSessionBuffer } from '../lib/uploadCache.js';
import { createUpload, getFileExtension, safeErrorMessage, setDownloadHeaders } from '../lib/httpUtils.js';
import { EXTENSIONS, MIME_TYPES } from './convert.js';

const router = express.Router();
const upload = createUpload({ maxFiles: 1 });
const ALLOWED_EXTS = new Set(['bib', 'bibtex', 'ris', 'txt']);
const ALLOWED_TARGETS = new Set(['dspace-csv', 'dspace-xlsx', 'mrc', 'mrk', 'marcxml']);

async function resolveCitationInput(req, storeNewSession = false) {
  if (req.file) {
    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      const err = new Error('Please upload a BibTeX (.bib) or RIS (.ris, .txt) file.');
      err.status = 400;
      throw err;
    }
    const buffer = await fs.readFile(req.file.path);
    const sessionId = storeNewSession
      ? await storeSessionBuffer(buffer, {
          originalname: req.file.originalname,
          inputFormat: ext,
        })
      : '';
    return { buffer, originalname: req.file.originalname, sessionId };
  }
  if (req.body.sessionId) {
    const cached = await getSessionBuffer(req.body.sessionId);
    if (!cached) {
      const err = new Error('Upload session expired. Re-uploading file…');
      err.status = 410;
      throw err;
    }
    return {
      buffer: cached.buffer,
      originalname: cached.originalname,
      sessionId: String(req.body.sessionId).trim(),
    };
  }
  const err = new Error('No file uploaded.');
  err.status = 400;
  throw err;
}

router.post('/preview', upload.single('file'), async (req, res) => {
  try {
    const { buffer, originalname, sessionId } = await resolveCitationInput(req, true);
    const maxAuthors = Math.max(0, parseInt(req.body.maxAuthors || '0', 10) || 0);
    const collectionHandle = String(req.body.collectionHandle || '').trim();
    const deduplicate = req.body.deduplicate === 'true';
    const dedupMatchBy = String(req.body.dedupMatchBy || 'smart').trim();
    const dedupStrategy = String(req.body.dedupStrategy || 'richest').trim();
    const offset = Math.max(0, parseInt(req.body.offset || '0', 10) || 0);
    const limit = Math.min(200, Math.max(10, parseInt(req.body.limit || '50', 10) || 50));
    const query = String(req.body.query || '').trim();
    const yearFrom = String(req.body.yearFrom || '').trim();
    const yearTo = String(req.body.yearTo || '').trim();

    const { enrichedHeader, patches } = parseEnrichedOverlay(
      req.body.enrichedHeader,
      req.body.patches,
    );

    const dc = citationsToDublinCore(buffer, {
      filename: originalname,
      collectionHandle,
      maxAuthors,
      deduplicate,
      dedupMatchBy,
      dedupStrategy,
      deletedIndices: req.body.deletedIndices,
      retractedIndices: req.body.retractedIndices,
      customColumns: req.body.customColumns,
      bulkFill: req.body.bulkFill,
      cellEdits: req.body.cellEdits,
      enrichedHeader,
      patches,
      previewLimit: limit,
      previewOffset: offset,
      searchQuery: query,
      yearFrom,
      yearTo,
    });
    const marc = citationsToMarcRecords(buffer, {
      filename: originalname,
      maxAuthors,
      deduplicate,
      dedupMatchBy,
      dedupStrategy,
      enrichedHeader,
      patches,
      bulkFill: req.body.bulkFill,
      cellEdits: req.body.cellEdits,
      previewLimit: limit,
      previewOffset: offset,
      searchQuery: query,
      yearFrom,
      yearTo,
    });

    res.json({
      sessionId,
      detectedFormat: dc.detectedFormat,
      recordCount: dc.recordCount,
      originalRecordCount: dc.originalRecordCount,
      filteredCount: dc.filteredCount,
      activeFilteredCount: dc.activeFilteredCount,
      offset: dc.offset,
      limit: dc.limit,
      rowIndices: dc.rowIndices,
      duplicateCount: dc.duplicateCount,
      duplicates: dc.duplicates,
      duplicateReasons: dc.duplicateReasons,
      duplicateGroups: dc.duplicateGroups,
      truncatedGroups: dc.truncatedGroups,
      qaSummary: dc.qaSummary,
      qaIssues: dc.qaIssues,
      qaFlaggedByKind: dc.qaFlaggedByKind,
      qaTruncated: dc.qaTruncated,
      header: dc.header,
      rows: dc.rows,
      previewCount: dc.rows.length,
      previewMrk: writeMarcMnemonic(marc.records).trimEnd(),
      marcRecords: summarizeMarcRecordsForPreview(marc.records, marc.rowIndices),
      marcPreviewCount: marc.records.length,
      marcFilteredCount: marc.filteredCount,
      marcOffset: marc.offset,
      marcLimit: marc.limit,
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Preview failed.') });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

router.post('/convert', upload.single('file'), async (req, res) => {
  try {
    const target = String(req.body.target || 'dspace-csv').toLowerCase();
    if (!ALLOWED_TARGETS.has(target)) {
      return res.status(400).json({ error: `Unsupported output target: ${target}` });
    }

    const { buffer, originalname } = await resolveCitationInput(req, false);
    const maxAuthors = Math.max(0, parseInt(req.body.maxAuthors || '0', 10) || 0);
    const collectionHandle = String(req.body.collectionHandle || '').trim();
    const deduplicate = req.body.deduplicate === 'true';
    const dedupMatchBy = String(req.body.dedupMatchBy || 'smart').trim();
    const dedupStrategy = String(req.body.dedupStrategy || 'richest').trim();
    const { enrichedHeader, patches } = parseEnrichedOverlay(
      req.body.enrichedHeader,
      req.body.patches,
    );
    const filterQuery = String(req.body.filterQuery || '').trim();
    const yearFrom = String(req.body.yearFrom || '').trim();
    const yearTo = String(req.body.yearTo || '').trim();
    const baseName = originalname.replace(/\.[^.]+$/, '') || 'citations';
    const filterSuffix = filterQuery || yearFrom || yearTo ? '_filtered' : '';

    if (target === 'dspace-csv' || target === 'dspace-xlsx') {
      const csvEncoding = normalizeCsvEncoding(req.body.csvEncoding, 'utf8');
      const dc = citationsToDublinCore(buffer, {
        filename: originalname,
        collectionHandle,
        maxAuthors,
        deduplicate,
        dedupMatchBy,
        dedupStrategy,
        deletedIndices: req.body.deletedIndices,
        customColumns: req.body.customColumns,
        bulkFill: req.body.bulkFill,
        cellEdits: req.body.cellEdits,
        enrichedHeader,
        patches,
        includeColumns: req.body.includeColumns,
        searchQuery: filterQuery,
        yearFrom,
        yearTo,
      });
      if (target === 'dspace-xlsx') {
        const xlsxBuf = await buildDublinCoreXlsxBuffer(dc.header, dc.rows, 'Citations Dublin Core');
        setDownloadHeaders(
          res,
          `${baseName}${filterSuffix}_dublin_core.xlsx`,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        res.setHeader('X-Record-Count', String(dc.recordCount));
        return res.send(xlsxBuf);
      }
      setDownloadHeaders(res, `${baseName}${filterSuffix}_dublin_core.csv`, getCsvContentType(csvEncoding));
      res.setHeader('X-Record-Count', String(dc.recordCount));
      return res.send(encodeCsvBuffer(dc.csv, csvEncoding));
    }

    const marc = citationsToMarcRecords(buffer, {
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
      searchQuery: filterQuery,
      yearFrom,
      yearTo,
    });
    const output = await writeOutput(marc.records, target, {});
    const enrichedSuffix = Object.keys(patches).length > 0 ? '_enriched' : '';
    setDownloadHeaders(
      res,
      `${baseName}${filterSuffix}${enrichedSuffix}.${EXTENSIONS[target]}`,
      MIME_TYPES[target],
    );
    res.setHeader('X-Record-Count', String(marc.records.length));
    return res.send(output);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Conversion failed.') });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

export default router;
