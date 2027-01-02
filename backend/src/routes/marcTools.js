import express from 'express';
import JSZip from 'jszip';
import { promises as fs } from 'fs';
import {
  detectFormatFromFilename,
  filterFields,
  parseInput,
  SUPPORTED_FORMATS,
  writeOutput,
} from '../lib/convert.js';
import {
  applyMarcOperations,
  detectMarcDuplicatesPreservingLifecycle,
} from '../lib/marcOperations.js';
import { writeMarcMnemonic } from '../lib/marcMnemonic.js';
import { buildHoldingsRegister, buildHoldingsRegisterExport } from '../lib/kohaHoldings.js';
import { validateRecords } from '../lib/validate.js';
import { buildMarcQaWorkbook, checkRecordLinks, enrichMarcRecords } from '../lib/marcAudit.js';
import { getCsvContentType } from '../lib/csvEncoding.js';
import { getSessionBuffer } from '../lib/uploadCache.js';
import {
  assertRecordLimit,
  encodeWarningsHeader,
  MAX_BATCH_FILES,
  MAX_BATCH_TOTAL_BYTES,
  MAX_BATCH_TOTAL_MB,
  MAX_RECORDS,
  safeErrorMessage,
  setDownloadHeaders,
} from '../lib/httpUtils.js';
import { EXTENSIONS, MIME_TYPES, parseConvertOptions, upload } from './convert.js';

const router = express.Router();

/**
 * POST /api/marc/split
 * Splits a single MARC file (applying active batch rules, manual edits, and tag filters)
 * into chunks of N records packaged in a ZIP (ideal for Koha bulk staging).
 */
router.post('/split', upload.single('file'), async (req, res) => {
  try {
    const outputFormat = String(req.body.outputFormat || 'mrc').toLowerCase();
    if (!SUPPORTED_FORMATS.includes(outputFormat)) {
      return res.status(400).json({ error: `Unsupported output format: ${outputFormat}` });
    }

    const chunkSize = Math.max(1, parseInt(req.body.chunkSize || '1000', 10) || 1000);
    if (chunkSize > MAX_RECORDS) {
      return res.status(400).json({ error: `Chunk size cannot exceed ${MAX_RECORDS.toLocaleString()}.` });
    }

    let fileBuffer;
    let inputFormat;
    let originalName;

    if (req.file) {
      inputFormat = detectFormatFromFilename(req.file.originalname);
      if (!inputFormat) {
        return res.status(400).json({
          error: 'Could not detect input format from filename. Use .mrc, .mrk, .csv, .xlsx, .xls, or .xml.',
        });
      }
      fileBuffer = await fs.readFile(req.file.path);
      originalName = req.file.originalname;
    } else if (req.body.sessionId) {
      const cached = await getSessionBuffer(req.body.sessionId);
      if (!cached) {
        return res.status(410).json({
          error: 'Upload session expired. Re-uploading file…',
          code: 'SESSION_EXPIRED',
        });
      }
      fileBuffer = cached.buffer;
      inputFormat = cached.inputFormat;
      originalName = cached.originalname;
    } else {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const options = parseConvertOptions(req.body);
    let records = await parseInput(fileBuffer, inputFormat);

    if (
      (Array.isArray(options.operations) && options.operations.length > 0) ||
      (options.recordEdits && Object.keys(options.recordEdits).length > 0)
    ) {
      records = applyMarcOperations(records, options.operations || [], options.recordEdits || {}).records;
    }

    if (options.filterQuery && String(options.filterQuery).trim()) {
      const q = String(options.filterQuery).trim().toLowerCase();
      records = records.filter((rec, idx) => {
        if (String(idx + 1) === q) return true;
        return writeMarcMnemonic([rec]).toLowerCase().includes(q);
      });
    }

    const warnings = validateRecords(records);
    records = filterFields(records, options.includeTags);

    if (records.length === 0) {
      return res.status(400).json({ error: 'No records available to split.' });
    }

    const totalParts = Math.ceil(records.length / chunkSize);
    const padWidth = Math.max(3, String(totalParts).length);
    const baseName = originalName.replace(/\.[^.]+$/, '') || 'records';
    const ext = EXTENSIONS[outputFormat];

    const zip = new JSZip();
    const manifest = [];

    for (let p = 0; p < totalParts; p += 1) {
      const start = p * chunkSize;
      const slice = records.slice(start, start + chunkSize);
      const partName = `${baseName}_part${String(p + 1).padStart(padWidth, '0')}.${ext}`;
      const chunkOutput = await writeOutput(slice, outputFormat, options);
      zip.file(partName, chunkOutput);
      manifest.push({
        part: p + 1,
        file: partName,
        startRecord: start + 1,
        endRecord: start + slice.length,
        recordCount: slice.length,
      });
    }

    zip.file(
      'split-report.json',
      JSON.stringify(
        {
          sourceFile: originalName,
          outputFormat,
          chunkSize,
          totalRecords: records.length,
          totalParts,
          parts: manifest,
        },
        null,
        2,
      ),
    );

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
    setDownloadHeaders(res, `${baseName}_split_${totalParts}parts.zip`, 'application/zip');
    res.setHeader('X-File-Count', String(totalParts));
    res.setHeader('X-Record-Count', String(records.length));
    res.setHeader('X-Warnings-Count', String(warnings.length));
    res.send(zipBuffer);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Split failed.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

/**
 * POST /api/marc/join
 * Merges 2+ MARC/spreadsheet files into one unified output file, optionally deduplicating
 * across files and applying queued batch operations.
 */
router.post('/join', upload.array('files', MAX_BATCH_FILES), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded.' });
    }

    const totalBatchBytes = req.files.reduce((sum, f) => sum + (f.size || 0), 0);
    if (totalBatchBytes > MAX_BATCH_TOTAL_BYTES) {
      const totalMb = (totalBatchBytes / (1024 * 1024)).toFixed(1);
      return res.status(413).json({
        error: `Combined batch size (${totalMb} MB) exceeds the ${MAX_BATCH_TOTAL_MB} MB limit.`,
      });
    }

    const outputFormat = String(req.body.outputFormat || 'mrc').toLowerCase();
    if (!SUPPORTED_FORMATS.includes(outputFormat)) {
      return res.status(400).json({ error: `Unsupported output format: ${outputFormat}` });
    }

    const options = parseConvertOptions(req.body);
    const dedupBy = String(req.body.deduplicateBy || 'none').trim();
    const dedupStrategy = String(req.body.dedupStrategy || 'richest').trim();
    let perFileEdits = {};
    if (req.body.perFileEdits) {
      try {
        perFileEdits = JSON.parse(req.body.perFileEdits) || {};
      } catch {
        perFileEdits = {};
      }
    }

    const activeFileName = String(req.body.activeFileName || '').trim();
    const combined = [];
    const combinedEdits = {};
    const fileRanges = new Map(); // filename -> { offset, count }
    let parsedFiles = 0;

    for (const file of req.files) {
      const inputFormat = detectFormatFromFilename(file.originalname);
      if (!inputFormat) continue;
      const buf = await fs.readFile(file.path);
      const recs = await parseInput(buf, inputFormat);
      const fileOffset = combined.length;
      if (!fileRanges.has(file.originalname)) {
        fileRanges.set(file.originalname, { offset: fileOffset, count: recs.length });
      }
      const fileEdits = perFileEdits[file.originalname] || {};
      // Re-key per-file manual edits onto combined record indices so ALL ops run ONCE in exact pipeline order
      for (const [idxStr, val] of Object.entries(fileEdits)) {
        const localIdx = parseInt(idxStr, 10);
        if (!Number.isNaN(localIdx) && localIdx >= 0 && localIdx < recs.length) {
          combinedEdits[fileOffset + localIdx] = val;
        }
      }
      combined.push(...recs);
      parsedFiles += 1;
      assertRecordLimit(combined.length, { max: MAX_RECORDS });
    }

    if (parsedFiles === 0 || combined.length === 0) {
      return res.status(400).json({ error: 'No valid MARC records found in the uploaded files.' });
    }

    // Preserve exact user-defined pipeline order across the unified combined dataset!
    // Remap record-specific scopes ('current'/'selected'/'range') across koha952, setLeader, and set008
    // safely to their owning file's offset so multi-file joins never mutate the wrong file.
    const unifiedOps = (options.operations || []).map((op) => {
      if (!op || !['koha952', 'setLeader', 'set008'].includes(op.type)) return op;
      const ownerName = op.targetFileName || activeFileName;
      const ownerRange = ownerName ? fileRanges.get(ownerName) : null;
      if (op.targetScope === 'current' || op.targetScope === 'selected') {
        if (ownerRange) {
          const remap = (arr) =>
            Array.isArray(arr) ? arr.map((i) => ownerRange.offset + parseInt(String(i), 10)) : undefined;
          return {
            ...op,
            targetOrigIndices: remap(op.targetOrigIndices),
            targetIndices: remap(op.targetIndices),
          };
        }
        // Without a known owner file in multi-file join, skip single-file-only selection scopes safely
        if (parsedFiles > 1) return { ...op, enabled: false };
      }
      if (op.targetScope === 'range' && ownerRange && ownerRange.count > 0 && parsedFiles > 1) {
        const s = Math.max(1, parseInt(String(op.rangeStart || '1'), 10) || 1);
        const e = Math.min(
          ownerRange.count,
          Math.max(s, parseInt(String(op.rangeEnd || String(ownerRange.count)), 10) || ownerRange.count),
        );
        return { ...op, rangeStart: ownerRange.offset + s, rangeEnd: ownerRange.offset + e };
      }
      return op;
    });

    // Honor Join's explicit deduplicateBy + dedupStrategy dropdown (even if a queued op uses the same `by` with a different strategy)
    if (['001', '020', '024', '245', '952p', 'smart'].includes(dedupBy)) {
      const existingDedupIdx = unifiedOps.findIndex(
        (o) => o && o.enabled !== false && o.type === 'deduplicate' && o.by === dedupBy,
      );
      if (existingDedupIdx !== -1) {
        unifiedOps[existingDedupIdx] = { ...unifiedOps[existingDedupIdx], strategy: dedupStrategy };
      } else {
        // Run Join's cross-file deduplication BEFORE sequential ops (like Koha 952 barcodes) so no barcode gaps occur
        unifiedOps.unshift({ type: 'deduplicate', by: dedupBy, strategy: dedupStrategy });
      }
    }

    let finalRecords =
      unifiedOps.length > 0 || Object.keys(combinedEdits).length > 0
        ? applyMarcOperations(combined, unifiedOps, combinedEdits).records
        : combined;
    if (options.filterQuery && String(options.filterQuery).trim()) {
      const q = String(options.filterQuery).trim().toLowerCase();
      finalRecords = finalRecords.filter((rec, idx) => {
        if (String(idx + 1) === q) return true;
        return writeMarcMnemonic([rec]).toLowerCase().includes(q);
      });
    }
    if (finalRecords.length === 0) {
      return res.status(400).json({ error: 'No records remain after filtering.' });
    }
    const warnings = validateRecords(finalRecords);
    finalRecords = filterFields(finalRecords, options.includeTags);

    const output = await writeOutput(finalRecords, outputFormat, options);
    const outName = `merged_${parsedFiles}files.${EXTENSIONS[outputFormat]}`;
    const contentType =
      outputFormat === 'csv'
        ? getCsvContentType(options.csvEncoding || 'utf8-bom')
        : MIME_TYPES[outputFormat];

    setDownloadHeaders(res, outName, contentType);
    res.setHeader('X-File-Count', String(parsedFiles));
    res.setHeader('X-Record-Count', String(finalRecords.length));
    res.setHeader('X-Warnings-Count', String(warnings.length));
    const encodedWarnings = encodeWarningsHeader(warnings);
    if (encodedWarnings) res.setHeader('X-Warnings', encodedWarnings);
    res.send(output);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Merge failed.') });
  } finally {
    if (req.files) {
      for (const file of req.files) {
        await fs.unlink(file.path).catch(console.error);
      }
    }
  }
});

async function loadProcessedRecordsFromRequest(req) {
  let fileBuffer;
  let inputFormat;
  let originalName;

  if (req.file) {
    inputFormat = detectFormatFromFilename(req.file.originalname);
    if (!inputFormat) {
      const err = new Error(
        'Could not detect input format from filename. Use .mrc, .mrk, .csv, .xlsx, .xls, or .xml.',
      );
      err.status = 400;
      throw err;
    }
    fileBuffer = await fs.readFile(req.file.path);
    originalName = req.file.originalname;
  } else if (req.body.sessionId) {
    const cached = await getSessionBuffer(req.body.sessionId);
    if (!cached) {
      const err = new Error('Upload session expired. Re-uploading file…');
      err.status = 410;
      err.code = 'SESSION_EXPIRED';
      throw err;
    }
    fileBuffer = cached.buffer;
    inputFormat = cached.inputFormat;
    originalName = cached.originalname;
  } else {
    const err = new Error('No file uploaded.');
    err.status = 400;
    throw err;
  }

  const options = parseConvertOptions(req.body);
  const originalRecords = await parseInput(fileBuffer, inputFormat);
  let records = originalRecords;
  let origIndices = originalRecords.map((_, i) => i);
  if (
    (Array.isArray(options.operations) && options.operations.length > 0) ||
    (options.recordEdits && Object.keys(options.recordEdits).length > 0)
  ) {
    const applied = applyMarcOperations(originalRecords, options.operations || [], options.recordEdits || {});
    records = applied.records;
    origIndices = applied.origIndices;
  }
  return { originalRecords, records, origIndices, originalName, options };
}

/**
 * POST /api/marc/qa-report
 * Exports a 4-sheet Excel (.xlsx) Cataloging QA & Koha Readiness Report.
 */
router.post('/qa-report', upload.single('file'), async (req, res) => {
  try {
    const { records: processed, originalName, options } = await loadProcessedRecordsFromRequest(req);
    let filtered = processed;
    if (options.filterQuery && String(options.filterQuery).trim()) {
      const q = String(options.filterQuery).trim().toLowerCase();
      filtered = processed.filter((rec, idx) => {
        if (String(idx + 1) === q) return true;
        return writeMarcMnemonic([rec]).toLowerCase().includes(q);
      });
    }
    const records = filterFields(filtered, options.includeTags);
    const xlsxBuffer = await buildMarcQaWorkbook(records, { filename: originalName });
    const baseName = originalName.replace(/\.[^.]+$/, '') || 'catalog';
    setDownloadHeaders(
      res,
      `${baseName}_qa_report.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('X-Record-Count', String(records.length));
    res.send(xlsxBuffer);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'QA report generation failed.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

/**
 * POST /api/marc/check-links
 * Probes unique `856$u` eBook links in resumable batches (offset + maxUrls up to 200) with SSRF protection.
 */
router.post('/check-links', upload.single('file'), async (req, res) => {
  try {
    const { records } = await loadProcessedRecordsFromRequest(req);
    const maxUrls = Math.min(200, Math.max(1, parseInt(req.body.maxUrls || '50', 10) || 50));
    const offset = Math.max(0, parseInt(req.body.offset || '0', 10) || 0);
    const audit = await checkRecordLinks(records, { maxUrls, offset });
    res.json(audit);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Link check failed.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

/**
 * POST /api/marc/enrich
 * Enriches selected MARC records (missing publisher/pages/abstract/subjects/authors)
 * via OpenLibrary ISBN API & CrossRef DOI API.
 */
router.post('/enrich', upload.single('file'), async (req, res) => {
  try {
    const { records, origIndices } = await loadProcessedRecordsFromRequest(req);
    let targetIndices = [0];
    if (req.body.recordIndices) {
      try {
        const parsed = JSON.parse(req.body.recordIndices);
        if (Array.isArray(parsed)) targetIndices = parsed.map((n) => parseInt(n, 10));
      } catch {
        targetIndices = [0];
      }
    } else if (req.body.recordIndex !== undefined) {
      targetIndices = [Math.max(0, parseInt(req.body.recordIndex, 10) || 0)];
    }

    const result = await enrichMarcRecords(records, targetIndices, origIndices, {
      includeCoverLink: req.body.includeCoverLink === 'true',
      doabOnly: req.body.doabOnly === 'true',
      standardizeAuthors: req.body.standardizeAuthors === 'true',
    });
    res.json(result);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Metadata enrichment failed.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

/**
 * POST /api/marc/duplicates
 * Scans active MARC records using the selected matchBy criterion ('smart' | '020' | '001' | '024' | '245' | '952p')
 * and returns grouped duplicate clusters with richness badges & recommended keep index.
 */
router.post('/duplicates', upload.single('file'), async (req, res) => {
  try {
    const { originalRecords, records, origIndices, options } =
      await loadProcessedRecordsFromRequest(req);
    const matchBy = String(req.body.matchBy || 'smart').trim();
    const dupInfo = detectMarcDuplicatesPreservingLifecycle({
      originalRecords,
      currentRecords: records,
      currentOrigIndices: origIndices,
      options,
      matchBy,
    });
    res.json({
      matchBy,
      recordCount: records.length,
      ...dupInfo,
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Duplicate scan failed.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

/**
 * POST /api/marc/holdings
 * Returns item-level Koha 952 Holdings Register rows (paginated, filterable, searchable)
 * plus complete bib/item holdings summary, duplicate barcode detection, and highest barcode.
 */
router.post('/holdings', upload.single('file'), async (req, res) => {
  try {
    const { records, origIndices } = await loadProcessedRecordsFromRequest(req);
    const filter = ['all', 'missingBarcode', 'duplicateBarcode', 'multiItem', 'missing952'].includes(
      String(req.body.filter || 'all'),
    )
      ? String(req.body.filter)
      : 'all';
    const query = String(req.body.query || '').trim();
    const offset = Math.max(0, parseInt(req.body.offset || '0', 10) || 0);
    const limit = Math.min(500, Math.max(10, parseInt(req.body.limit || '100', 10) || 100));

    const data = buildHoldingsRegister(records, origIndices, { filter, query, offset, limit });
    res.json(data);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Could not load holdings register.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

/**
 * POST /api/marc/holdings/export
 * Exports the Koha 952 Holdings / Accession Register as CSV (UTF-8 BOM) or text-safe Excel (.xlsx).
 */
router.post('/holdings/export', upload.single('file'), async (req, res) => {
  try {
    const { records, origIndices, originalName } = await loadProcessedRecordsFromRequest(req);
    const filter = ['all', 'missingBarcode', 'duplicateBarcode', 'multiItem', 'missing952'].includes(
      String(req.body.filter || 'all'),
    )
      ? String(req.body.filter)
      : 'all';
    const query = String(req.body.query || '').trim();
    const format = String(req.body.format || 'csv').toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
    const csvEncoding = String(req.body.csvEncoding || 'utf8-bom').trim();

    const data = buildHoldingsRegister(records, origIndices, { filter, query, offset: 0, limit: 0 });
    const { buffer, ext, mimeType } = await buildHoldingsRegisterExport(data.rows, {
      format,
      csvEncoding,
    });
    const baseName = originalName.replace(/\.[^.]+$/, '') || 'catalog';
    const suffix = filter !== 'all' ? `_${filter}` : '';
    setDownloadHeaders(res, `${baseName}_holdings_952${suffix}.${ext}`, mimeType);
    res.setHeader('X-Record-Count', String(data.rows.length));
    res.send(buffer);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Holdings register export failed.') });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

export default router;
