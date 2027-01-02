import express from 'express';
import { promises as fs } from 'fs';
import { ALLOWED_WOS_ID_FIELDS, wosToDublinCoreCsv } from '../lib/wosDublinCore.js';
import { buildDublinCoreXlsxBuffer } from '../lib/dublinCoreUtils.js';
import { parseEnrichedOverlay } from '../lib/dublinCoreToMarc.js';
import { encodeCsvBuffer, getCsvContentType, normalizeCsvEncoding } from '../lib/csvEncoding.js';
import { getSessionBuffer, storeSessionBuffer } from '../lib/uploadCache.js';
import {
  assertRecordLimit,
  createUpload,
  getFileExtension,
  safeErrorMessage,
  setDownloadHeaders,
} from '../lib/httpUtils.js';

const router = express.Router();
const upload = createUpload({ maxFiles: 1 });

const ALLOWED_EXTS = new Set(['csv', 'tsv', 'txt', 'xlsx', 'xls']);

function resolveWosIdField(raw) {
  const val = String(raw || 'dc.identifier.wos').trim();
  if (!ALLOWED_WOS_ID_FIELDS.includes(val)) {
    const err = new Error(`Invalid Web of Science identifier field: "${val}".`);
    err.status = 400;
    throw err;
  }
  return val;
}

async function resolveWosInput(req, storeNewSession = false) {
  if (req.file) {
    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      const err = new Error('Please upload a Web of Science export file (.csv, .tsv, .txt, .xlsx, or .xls).');
      err.status = 400;
      throw err;
    }
    const fileBuffer = await fs.readFile(req.file.path);
    const sessionId = storeNewSession
      ? await storeSessionBuffer(fileBuffer, {
          originalname: req.file.originalname,
          inputFormat: ext,
        })
      : '';
    return { fileBuffer, originalname: req.file.originalname, sessionId };
  }
  if (req.body.sessionId) {
    const cached = await getSessionBuffer(req.body.sessionId);
    if (!cached) {
      const err = new Error('Upload session expired. Re-uploading file…');
      err.status = 410;
      throw err;
    }
    return {
      fileBuffer: cached.buffer,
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
    const { fileBuffer, originalname, sessionId } = await resolveWosInput(req, true);
    const maxAuthors = Math.max(0, parseInt(req.body.maxAuthors || '0', 10) || 0);
    const collectionHandle = String(req.body.collectionHandle || '').trim();
    const wosIdField = resolveWosIdField(req.body.wosIdField);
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

    const {
      header,
      rows,
      rowIndices,
      offset: safeOffset,
      limit: safeLimit,
      filteredCount,
      activeFilteredCount,
      recordCount,
      originalRecordCount,
      duplicateCount,
      duplicates,
      duplicateReasons,
      duplicateGroups,
      truncatedGroups,
      truncatedAuthorCount,
      detectedColumns,
      qaSummary,
      qaIssues,
      qaFlaggedByKind,
      qaTruncated,
    } = await wosToDublinCoreCsv(fileBuffer, {
      filename: originalname,
      maxAuthors,
      collectionHandle,
      wosIdField,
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
    assertRecordLimit(originalRecordCount);

    res.json({
      sessionId,
      recordCount,
      originalRecordCount,
      filteredCount,
      activeFilteredCount,
      offset: safeOffset,
      limit: safeLimit,
      rowIndices,
      duplicateCount,
      duplicates,
      duplicateReasons,
      duplicateGroups,
      truncatedGroups,
      truncatedAuthorCount,
      detectedColumns,
      qaSummary,
      qaIssues,
      qaFlaggedByKind,
      qaTruncated,
      header,
      rows,
      previewCount: rows.length,
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Preview failed.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

router.post('/', upload.single('file'), async (req, res) => {
  try {
    const { fileBuffer, originalname } = await resolveWosInput(req, false);
    const maxAuthors = Math.max(0, parseInt(req.body.maxAuthors || '0', 10) || 0);
    const collectionHandle = String(req.body.collectionHandle || '').trim();
    const wosIdField = resolveWosIdField(req.body.wosIdField);
    const csvEncoding = normalizeCsvEncoding(req.body.csvEncoding, 'utf8');
    const deduplicate = req.body.deduplicate === 'true';
    const dedupMatchBy = String(req.body.dedupMatchBy || 'smart').trim();
    const dedupStrategy = String(req.body.dedupStrategy || 'richest').trim();
    const outputFormat = String(req.body.outputFormat || 'csv').toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
    const filterQuery = String(req.body.filterQuery || '').trim();
    const yearFrom = String(req.body.yearFrom || '').trim();
    const yearTo = String(req.body.yearTo || '').trim();

    const { csv, header, rows, recordCount, originalRecordCount } = await wosToDublinCoreCsv(
      fileBuffer,
      {
        filename: originalname,
        maxAuthors,
        collectionHandle,
        wosIdField,
        deduplicate,
        dedupMatchBy,
        dedupStrategy,
        deletedIndices: req.body.deletedIndices,
        customColumns: req.body.customColumns,
        bulkFill: req.body.bulkFill,
        cellEdits: req.body.cellEdits,
        includeColumns: req.body.includeColumns,
        searchQuery: filterQuery,
        yearFrom,
        yearTo,
      },
    );
    assertRecordLimit(originalRecordCount);
    const baseName = originalname.replace(/\.[^.]+$/, '') || 'wos';
    const filterSuffix = filterQuery || yearFrom || yearTo ? '_filtered' : '';

    if (outputFormat === 'xlsx') {
      const xlsxBuf = await buildDublinCoreXlsxBuffer(header, rows, 'WoS Dublin Core');
      setDownloadHeaders(
        res,
        `${baseName}${filterSuffix}_dublin_core.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('X-Record-Count', String(recordCount));
      return res.send(xlsxBuf);
    }

    setDownloadHeaders(res, `${baseName}${filterSuffix}_dublin_core.csv`, getCsvContentType(csvEncoding));
    res.setHeader('X-Record-Count', String(recordCount));
    res.send(encodeCsvBuffer(csv, csvEncoding));
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Conversion failed.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

export default router;
