import express from 'express';
import { promises as fs } from 'fs';
import { parseInput, detectFormatFromFilename, filterFields, listTags } from '../lib/convert.js';
import { recordsToGrid } from '../lib/tabular.js';
import { computeKohaReadiness, validateRecordsDetailed } from '../lib/validate.js';
import { writeMarcMnemonic } from '../lib/marcMnemonic.js';
import {
  applyMarcOperations,
  buildRecordSummaries,
  computeRecordDiffs,
  DELETED_RECORD_SENTINEL,
  detectMarcDuplicatesPreservingLifecycle,
} from '../lib/marcOperations.js';
import { getSessionBuffer, storeSessionBuffer } from '../lib/uploadCache.js';
import { safeErrorMessage } from '../lib/httpUtils.js';
import { upload, parseConvertOptions } from './convert.js';

const router = express.Router();

const TABLE_PREVIEW_LIMIT = 50;
const RECORD_WINDOW_RADIUS = 12;

router.post('/', upload.single('file'), async (req, res) => {
  try {
    let fileBuffer;
    let inputFormat;
    let sessionId = req.body.sessionId ? String(req.body.sessionId).trim() : '';

    if (req.file) {
      inputFormat = detectFormatFromFilename(req.file.originalname);
      if (!inputFormat) {
        return res.status(400).json({
          error: 'Could not detect input format from filename. Use .mrc, .mrk, .csv, .xlsx, .xls, or .xml.',
        });
      }
      fileBuffer = await fs.readFile(req.file.path);
      sessionId = await storeSessionBuffer(fileBuffer, {
        originalname: req.file.originalname,
        inputFormat,
      });
    } else if (sessionId) {
      const cached = await getSessionBuffer(sessionId);
      if (!cached) {
        return res.status(410).json({
          error: 'Upload session expired. Re-uploading file…',
          code: 'SESSION_EXPIRED',
        });
      }
      fileBuffer = cached.buffer;
      inputFormat = cached.inputFormat;
    } else {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const options = parseConvertOptions(req.body);
    const kohaMode = req.body.kohaMode === 'true';
    const skipSummaries = req.body.skipSummaries === 'true';
    const requestedIndex = Math.max(0, parseInt(req.body.recordIndex || '0', 10) || 0);

    const originalRecords = await parseInput(fileBuffer, inputFormat);

    const hasTransforms =
      (Array.isArray(options.operations) && options.operations.length > 0) ||
      (options.recordEdits && Object.keys(options.recordEdits).length > 0);

    const { records, origIndices, stats } = hasTransforms
      ? applyMarcOperations(originalRecords, options.operations || [], options.recordEdits || {})
      : {
          records: originalRecords,
          origIndices: originalRecords.map((_, idx) => idx),
          stats: {
            originalCount: originalRecords.length,
            finalCount: originalRecords.length,
            modifiedRecords: 0,
            fieldsAdded: 0,
            fieldsDeleted: 0,
            fieldsModified: 0,
            duplicatesRemoved: 0,
            recordsDeleted: 0,
            manualEditsApplied: 0,
          },
        };

    // Build summaries of manually deleted records so the user can inspect & restore them 1-by-1
    const deletedSummaries = [];
    if (options.recordEdits && typeof options.recordEdits === 'object') {
      const deletedPairs = [];
      for (const [k, val] of Object.entries(options.recordEdits)) {
        const isDeleted =
          val === DELETED_RECORD_SENTINEL ||
          (val && typeof val === 'object' && val.mrk === DELETED_RECORD_SENTINEL);
        if (!isDeleted) continue;
        const origIdx = parseInt(k, 10);
        if (!Number.isNaN(origIdx) && origIdx >= 0 && origIdx < originalRecords.length) {
          deletedPairs.push({ rec: originalRecords[origIdx], origIdx });
        }
      }
      deletedPairs.sort((a, b) => a.origIdx - b.origIdx);
      if (deletedPairs.length > 0) {
        const built = buildRecordSummaries(
          deletedPairs.map((p) => p.rec),
          [],
          deletedPairs.map((p) => p.origIdx),
        );
        deletedSummaries.push(...built);
      }
    }

    const detailedWarnings = validateRecordsDetailed(records, { kohaMode });
    const kohaReadiness = computeKohaReadiness(records);
    const dedupMatchBy = String(req.body.dedupMatchBy || 'smart').trim();
    const dupInfo = detectMarcDuplicatesPreservingLifecycle({
      originalRecords,
      currentRecords: records,
      currentOrigIndices: origIndices,
      options,
      matchBy: dedupMatchBy,
    });
    const warnings = detailedWarnings.map((w) => w.message);
    const tags = listTags(records);
    const tableSlice = filterFields(records.slice(0, TABLE_PREVIEW_LIMIT), options.includeTags);
    const { header, labelRow, rows } = recordsToGrid(tableSlice, {
      includeLabels: options.includeLabels !== false,
      includeIndicators: Boolean(options.includeIndicators),
      repeatColumns: Boolean(options.repeatColumns),
    });
    const summaries = skipSummaries ? null : buildRecordSummaries(records, detailedWarnings, origIndices);

    const safeIndex = records.length > 0 ? Math.min(requestedIndex, records.length - 1) : 0;
    const winStart = Math.max(0, safeIndex - RECORD_WINDOW_RADIUS);
    const winEnd = Math.min(records.length, safeIndex + RECORD_WINDOW_RADIUS + 1);
    const recordsWindow = {};
    for (let i = winStart; i < winEnd; i += 1) {
      recordsWindow[i] = writeMarcMnemonic([records[i]]).trimEnd();
    }

    const diffs = hasTransforms ? computeRecordDiffs(originalRecords, records, 25, origIndices) : [];

    res.json({
      sessionId,
      inputFormat,
      recordCount: records.length,
      originalRecordCount: originalRecords.length,
      previewCount: rows.length,
      tags,
      header,
      labelRow,
      rows,
      warnings: warnings.slice(0, 100),
      detailedWarnings: detailedWarnings.slice(0, 200),
      warningsCount: detailedWarnings.length,
      truncatedWarnings: detailedWarnings.length > 200,
      kohaReadiness,
      holdingsSummary: kohaReadiness.holdingsSummary,
      duplicateCount: dupInfo.duplicateCount,
      duplicateReasons: dupInfo.duplicateReasons,
      duplicateGroups: dupInfo.duplicateGroups,
      truncatedGroups: dupInfo.truncatedGroups,
      ...(summaries ? { summaries } : {}),
      deletedSummaries,
      activeRecordIndex: safeIndex,
      activeRecordOrigIndex: origIndices[safeIndex] ?? safeIndex,
      activeRecordMrk: recordsWindow[safeIndex] || '',
      recordsWindow,
      stats,
      diffs,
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

/**
 * POST /api/preview/records
 * Returns a paginated slice of formatted `.mrk` records (up to 500 per request)
 * for the "All Records (.mrk)" continuous screen, reusing the Upload-Once sessionId.
 */
router.post('/records', upload.single('file'), async (req, res) => {
  try {
    let fileBuffer;
    let inputFormat;
    let sessionId = req.body.sessionId ? String(req.body.sessionId).trim() : '';

    if (req.file) {
      inputFormat = detectFormatFromFilename(req.file.originalname);
      if (!inputFormat) {
        return res.status(400).json({
          error: 'Could not detect input format from filename. Use .mrc, .mrk, .csv, .xlsx, .xls, or .xml.',
        });
      }
      fileBuffer = await fs.readFile(req.file.path);
      sessionId = await storeSessionBuffer(fileBuffer, {
        originalname: req.file.originalname,
        inputFormat,
      });
    } else if (sessionId) {
      const cached = await getSessionBuffer(sessionId);
      if (!cached) {
        return res.status(410).json({
          error: 'Upload session expired. Re-uploading file…',
          code: 'SESSION_EXPIRED',
        });
      }
      fileBuffer = cached.buffer;
      inputFormat = cached.inputFormat;
    } else {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const options = parseConvertOptions(req.body);
    const offset = Math.max(0, parseInt(req.body.offset || '0', 10) || 0);
    const limit = Math.min(500, Math.max(1, parseInt(req.body.limit || '100', 10) || 100));
    const query = String(req.body.query || '').trim().toLowerCase();

    const originalRecords = await parseInput(fileBuffer, inputFormat);
    const hasTransforms =
      (Array.isArray(options.operations) && options.operations.length > 0) ||
      (options.recordEdits && Object.keys(options.recordEdits).length > 0);

    const applied = hasTransforms
      ? applyMarcOperations(originalRecords, options.operations || [], options.recordEdits || {})
      : { records: originalRecords, origIndices: originalRecords.map((_, idx) => idx) };
    const { records, origIndices } = applied;

    let matchingEntries;
    if (query) {
      matchingEntries = [];
      for (let idx = 0; idx < records.length; idx += 1) {
        const mrk = writeMarcMnemonic([records[idx]]).trimEnd();
        if (mrk.toLowerCase().includes(query) || String(idx + 1) === query) {
          matchingEntries.push({ rec: records[idx], index: idx, origIndex: origIndices[idx] ?? idx, mrk });
        }
      }
    } else {
      matchingEntries = null;
    }

    const matchedRecords = matchingEntries ? matchingEntries.length : records.length;
    const maxValidOffset =
      matchedRecords > 0 ? Math.floor((matchedRecords - 1) / limit) * limit : 0;
    const safeOffset = Math.max(0, Math.min(offset, maxValidOffset));

    let items;
    if (matchingEntries) {
      items = matchingEntries.slice(safeOffset, safeOffset + limit).map(({ rec, index, origIndex, mrk }) => {
        const f245 = (rec.fields || []).find((f) => f.tag === '245');
        const titleA = f245?.subfields?.find((s) => s.code === 'a')?.value || '';
        const title = titleA.replace(/\s*[:/=;,]\s*$/, '').trim() || '(Untitled record)';
        return { index, origIndex, title, mrk };
      });
    } else {
      items = records.slice(safeOffset, safeOffset + limit).map((rec, i) => {
        const f245 = (rec.fields || []).find((f) => f.tag === '245');
        const titleA = f245?.subfields?.find((s) => s.code === 'a')?.value || '';
        const title = titleA.replace(/\s*[:/=;,]\s*$/, '').trim() || '(Untitled record)';
        const visIdx = safeOffset + i;
        return {
          index: visIdx,
          origIndex: origIndices[visIdx] ?? visIdx,
          title,
          mrk: writeMarcMnemonic([rec]).trimEnd(),
        };
      });
    }

    res.json({
      sessionId,
      totalRecords: records.length,
      matchedRecords,
      offset: safeOffset,
      limit,
      items,
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Failed to load records.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

export default router;
