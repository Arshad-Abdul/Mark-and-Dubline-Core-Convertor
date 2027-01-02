import express from 'express';
import { rateLimit } from 'express-rate-limit';
import JSZip from 'jszip';
import { promises as fs } from 'fs';
import { buildMarcFromDelimitedMapping, inspectDelimitedForMarc } from '../lib/delimitedToMarc.js';
import { parseDeletedIndices, summarizeMarcRecordsForPreview } from '../lib/dublinCoreToMarc.js';
import { parseMarcMnemonic, writeMarcMnemonic } from '../lib/marcMnemonic.js';
import { enrichMarcRecords } from '../lib/marcAudit.js';
import { writeOutput } from '../lib/convert.js';
import { validateRecords } from '../lib/validate.js';
import { getSessionBuffer, storeSessionBuffer } from '../lib/uploadCache.js';
import {
  createUpload,
  encodeWarningsHeader,
  getFileExtension,
  MAX_RECORDS,
  safeErrorMessage,
  setDownloadHeaders,
} from '../lib/httpUtils.js';
import { EXTENSIONS, MIME_TYPES } from './convert.js';

const router = express.Router();
const upload = createUpload({ maxFiles: 1 });
const ALLOWED_EXTS = new Set(['csv', 'tsv', 'txt', 'xlsx', 'xls']);
const ALLOWED_OUTPUTS = ['mrc', 'mrk', 'marcxml'];

const delimitedEnrichLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Math.max(20, parseInt(process.env.OUTBOUND_RATE_LIMIT_PER_MIN || '120', 10) || 120),
  standardHeaders: true,
  legacyHeaders: false,
  handler: async (req, res) => {
    if (req.file?.path) {
      await fs.unlink(req.file.path).catch(() => {});
    }
    res.status(429).json({
      error: 'Too many outbound ISBN enrichment requests. Please wait a minute and try again.',
    });
  },
});

function rateLimitIfEnriching(req, res, next) {
  if (
    req.body?.skipEnrich !== 'true' &&
    (req.body?.enrichByIsbn === 'true' || req.body?.includeCoverLink === 'true')
  ) {
    return delimitedEnrichLimiter(req, res, next);
  }
  return next();
}

function parseJsonSafe(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function resolveSpreadsheet(req, storeNewSession = false) {
  if (req.file) {
    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      const err = new Error('Please upload an Excel or CSV/TSV file (.xlsx, .xls, .csv, .tsv, .txt).');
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
      err.code = 'SESSION_EXPIRED';
      throw err;
    }
    return { buffer: cached.buffer, originalname: cached.originalname, sessionId: req.body.sessionId };
  }
  const err = new Error('No spreadsheet uploaded.');
  err.status = 400;
  throw err;
}

router.post('/inspect', upload.single('file'), async (req, res) => {
  try {
    const { buffer, originalname, sessionId } = await resolveSpreadsheet(req, true);
    const info = await inspectDelimitedForMarc(buffer, originalname);
    const built = await buildMarcFromDelimitedMapping(buffer, originalname, {
      mappings: info.mappings,
      generateLeader: req.body.generateLeader !== 'false',
      leaderMaterial: String(req.body.leaderMaterial || 'am').trim(),
      generate008: req.body.generate008 !== 'false',
      defaultLanguage: String(req.body.defaultLanguage || 'eng').trim(),
      defaultCountry: String(req.body.defaultCountry || 'auto'),
      generateRda: req.body.generateRda !== 'false',
      fix245Indicators: req.body.fix245Indicators !== 'false',
      kohaItemType942c: String(req.body.kohaItemType942c || '').trim(),
      defaultKoha952: req.body.defaultKoha952,
      dedupMatchBy: String(req.body.dedupMatchBy || 'smart').trim(),
      dedupStrategy: String(req.body.dedupStrategy || 'merge952').trim(),
      previewLimit: 50,
      previewOffset: 0,
    });

    res.json({
      sessionId,
      ...info,
      totalRecords: built.totalRecords,
      originalRecords: built.originalRecords,
      filteredRecords: built.filteredRecords,
      offset: built.offset,
      limit: built.limit,
      previewCount: built.records.length,
      previewMrk: writeMarcMnemonic(built.records).trimEnd(),
      previewRecords: summarizeMarcRecordsForPreview(built.records, built.rowIndices),
      previewRowData: built.previewRowData,
      duplicateCount: built.duplicateCount,
      duplicateReasons: built.duplicateReasons,
      duplicateGroups: built.duplicateGroups,
      truncatedGroups: built.truncatedGroups,
      warnings: validateRecords(built.records),
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Could not inspect spreadsheet.') });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

async function applyOptionalIsbnEnrichment(
  records,
  { enrichByIsbn = false, includeCoverLink = false, enrichLimit = 25, rowIndices = null, deletedIndices = null } = {},
) {
  if (!enrichByIsbn && !includeCoverLink) return records;
  const maxToEnrich = Math.min(200, Math.max(1, parseInt(String(enrichLimit || 25), 10) || 25));
  const coverOnly = !enrichByIsbn && includeCoverLink;
  const deletedSet = parseDeletedIndices(deletedIndices);

  // When previewing a paginated slice, only enrich non-deleted rows inside the export window (rowIndex < maxToEnrich)
  const eligibleLocalIndices = [];
  for (let i = 0; i < records.length; i += 1) {
    const globalIdx = Array.isArray(rowIndices) && rowIndices[i] !== undefined ? rowIndices[i] : i;
    if (deletedSet.has(globalIdx)) continue;
    if (globalIdx < maxToEnrich) eligibleLocalIndices.push(i);
  }
  if (eligibleLocalIndices.length === 0) return records;

  const out = [...records];
  for (let start = 0; start < eligibleLocalIndices.length; start += 25) {
    const indices = eligibleLocalIndices.slice(start, start + 25);
    const res = await enrichMarcRecords(out, indices, null, { includeCoverLink, coverOnly });
    if (res.enrichedCount > 0) {
      for (const idx of indices) {
        const editedMrk = res.edits[idx];
        if (!editedMrk) continue;
        const parsed = parseMarcMnemonic(editedMrk, { singleRecord: true });
        if (parsed[0]) out[idx] = parsed[0];
      }
    }
  }
  return out;
}

router.post('/preview', upload.single('file'), rateLimitIfEnriching, async (req, res) => {
  try {
    const { buffer, originalname, sessionId } = await resolveSpreadsheet(req, true);
    const mappings = parseJsonSafe(req.body.mappings, []);
    const offset = Math.max(0, parseInt(req.body.offset || '0', 10) || 0);
    const limit = Math.min(200, Math.max(10, parseInt(req.body.limit || '50', 10) || 50));
    const query = String(req.body.query || '').trim();
    const yearFrom = String(req.body.yearFrom || '').trim();
    const yearTo = String(req.body.yearTo || '').trim();
    const built = await buildMarcFromDelimitedMapping(buffer, originalname, {
      mappings,
      generateLeader: req.body.generateLeader !== 'false',
      leaderMaterial: String(req.body.leaderMaterial || 'am').trim(),
      generate008: req.body.generate008 !== 'false',
      defaultLanguage: String(req.body.defaultLanguage || 'eng').trim(),
      defaultCountry: String(req.body.defaultCountry || 'auto'),
      generateRda: req.body.generateRda !== 'false',
      fix245Indicators: req.body.fix245Indicators !== 'false',
      kohaItemType942c: String(req.body.kohaItemType942c || '').trim(),
      defaultKoha952: req.body.defaultKoha952,
      cellEdits: req.body.cellEdits,
      deduplicate: req.body.deduplicate === 'true',
      dedupMatchBy: String(req.body.dedupMatchBy || 'smart').trim(),
      dedupStrategy: String(req.body.dedupStrategy || 'merge952').trim(),
      deletedIndices: req.body.deletedIndices,
      previewLimit: limit,
      previewOffset: offset,
      searchQuery: query,
      yearFrom,
      yearTo,
    });
    const skipEnrich = req.body.skipEnrich === 'true';
    const previewEnrichLimit = Math.min(
      200,
      Math.max(1, parseInt(req.body.enrichLimit || '50', 10) || 50),
    );
    const records = skipEnrich
      ? built.records
      : await applyOptionalIsbnEnrichment(built.records, {
          enrichByIsbn: req.body.enrichByIsbn === 'true',
          includeCoverLink: req.body.includeCoverLink === 'true',
          enrichLimit: Math.min(25, previewEnrichLimit),
          rowIndices: built.rowIndices,
          deletedIndices: req.body.deletedIndices,
        });

    res.json({
      sessionId,
      totalRecords: built.totalRecords,
      originalRecords: built.originalRecords,
      filteredRecords: built.filteredRecords,
      activeFilteredRecords: built.activeFilteredRecords,
      offset: built.offset,
      limit: built.limit,
      previewCount: records.length,
      previewMrk: writeMarcMnemonic(records).trimEnd(),
      previewRecords: summarizeMarcRecordsForPreview(records, built.rowIndices),
      previewRowData: built.previewRowData,
      duplicateCount: built.duplicateCount,
      duplicateReasons: built.duplicateReasons,
      duplicateGroups: built.duplicateGroups,
      truncatedGroups: built.truncatedGroups,
      warnings: validateRecords(records),
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Preview failed.') });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

router.post('/convert', upload.single('file'), rateLimitIfEnriching, async (req, res) => {
  try {
    const outputFormat = String(req.body.outputFormat || 'mrc').toLowerCase();
    if (!ALLOWED_OUTPUTS.includes(outputFormat)) {
      return res.status(400).json({ error: `Unsupported MARC output format: ${outputFormat}` });
    }

    const { buffer, originalname } = await resolveSpreadsheet(req);
    const mappings = parseJsonSafe(req.body.mappings, []);
    const filterQuery = String(req.body.filterQuery || '').trim();
    const yearFrom = String(req.body.yearFrom || '').trim();
    const yearTo = String(req.body.yearTo || '').trim();
    const built = await buildMarcFromDelimitedMapping(buffer, originalname, {
      mappings,
      generateLeader: req.body.generateLeader !== 'false',
      leaderMaterial: String(req.body.leaderMaterial || 'am').trim(),
      generate008: req.body.generate008 !== 'false',
      defaultLanguage: String(req.body.defaultLanguage || 'eng').trim(),
      defaultCountry: String(req.body.defaultCountry || 'auto'),
      generateRda: req.body.generateRda !== 'false',
      fix245Indicators: req.body.fix245Indicators !== 'false',
      kohaItemType942c: String(req.body.kohaItemType942c || '').trim(),
      defaultKoha952: req.body.defaultKoha952,
      cellEdits: req.body.cellEdits,
      deduplicate: req.body.deduplicate === 'true',
      dedupMatchBy: String(req.body.dedupMatchBy || 'smart').trim(),
      dedupStrategy: String(req.body.dedupStrategy || 'merge952').trim(),
      deletedIndices: req.body.deletedIndices,
      searchQuery: filterQuery,
      yearFrom,
      yearTo,
    });
    const enrichLimit = parseInt(req.body.enrichLimit || '50', 10) || 50;
    const records = await applyOptionalIsbnEnrichment(built.records, {
      enrichByIsbn: req.body.enrichByIsbn === 'true',
      includeCoverLink: req.body.includeCoverLink === 'true',
      enrichLimit,
    });

    const warnings = validateRecords(records);
    const output = await writeOutput(records, outputFormat, {});
    const baseName = originalname.replace(/\.[^.]+$/, '') || 'mapped_records';
    const filterSuffix = filterQuery || yearFrom || yearTo ? '_filtered' : '';
    const outName = `${baseName}${filterSuffix}.${EXTENSIONS[outputFormat]}`;

    setDownloadHeaders(res, outName, MIME_TYPES[outputFormat]);
    res.setHeader('X-Record-Count', String(records.length));
    res.setHeader('X-Warnings-Count', String(warnings.length));
    const encodedWarnings = encodeWarningsHeader(warnings);
    if (encodedWarnings) res.setHeader('X-Warnings', encodedWarnings);
    res.send(output);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Conversion failed.') });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

/**
 * POST /api/delimited-to-marc/split
 * Converts mapped spreadsheet rows into Koha/RDA MARC21 and splits into chunked files (.zip).
 */
router.post('/split', upload.single('file'), rateLimitIfEnriching, async (req, res) => {
  try {
    const outputFormat = String(req.body.outputFormat || 'mrc').toLowerCase();
    if (!ALLOWED_OUTPUTS.includes(outputFormat)) {
      return res.status(400).json({ error: `Unsupported MARC output format: ${outputFormat}` });
    }
    const chunkSize = Math.max(1, parseInt(req.body.chunkSize || '1000', 10) || 1000);
    if (chunkSize > MAX_RECORDS) {
      return res.status(400).json({ error: `Chunk size cannot exceed ${MAX_RECORDS.toLocaleString()}.` });
    }

    const { buffer, originalname } = await resolveSpreadsheet(req);
    const mappings = parseJsonSafe(req.body.mappings, []);
    const built = await buildMarcFromDelimitedMapping(buffer, originalname, {
      mappings,
      generateLeader: req.body.generateLeader !== 'false',
      leaderMaterial: String(req.body.leaderMaterial || 'am').trim(),
      generate008: req.body.generate008 !== 'false',
      defaultLanguage: String(req.body.defaultLanguage || 'eng').trim(),
      defaultCountry: String(req.body.defaultCountry || 'auto'),
      generateRda: req.body.generateRda !== 'false',
      fix245Indicators: req.body.fix245Indicators !== 'false',
      kohaItemType942c: String(req.body.kohaItemType942c || '').trim(),
      defaultKoha952: req.body.defaultKoha952,
      cellEdits: req.body.cellEdits,
      deduplicate: req.body.deduplicate === 'true',
      dedupMatchBy: String(req.body.dedupMatchBy || 'smart').trim(),
      dedupStrategy: String(req.body.dedupStrategy || 'merge952').trim(),
      deletedIndices: req.body.deletedIndices,
      searchQuery: String(req.body.filterQuery || '').trim(),
      yearFrom: String(req.body.yearFrom || '').trim(),
      yearTo: String(req.body.yearTo || '').trim(),
    });
    const enrichLimit = parseInt(req.body.enrichLimit || '50', 10) || 50;
    const records = await applyOptionalIsbnEnrichment(built.records, {
      enrichByIsbn: req.body.enrichByIsbn === 'true',
      includeCoverLink: req.body.includeCoverLink === 'true',
      enrichLimit,
    });
    const warnings = validateRecords(records);

    const totalParts = Math.ceil(records.length / chunkSize);
    const padWidth = Math.max(3, String(totalParts).length);
    const baseName = originalname.replace(/\.[^.]+$/, '') || 'mapped_records';
    const ext = EXTENSIONS[outputFormat];
    const zip = new JSZip();
    const manifest = [];

    for (let p = 0; p < totalParts; p += 1) {
      const start = p * chunkSize;
      const slice = records.slice(start, start + chunkSize);
      const partName = `${baseName}_part${String(p + 1).padStart(padWidth, '0')}.${ext}`;
      const chunkOutput = await writeOutput(slice, outputFormat, {});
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
          sourceFile: originalname,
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
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

export default router;
