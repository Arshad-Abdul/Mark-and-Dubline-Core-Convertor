import express from 'express';
import { promises as fs } from 'fs';
import { buildMarcFromDelimitedMapping, inspectDelimitedForMarc } from '../lib/delimitedToMarc.js';
import { writeMarcMnemonic } from '../lib/marcMnemonic.js';
import { writeOutput } from '../lib/convert.js';
import { validateRecords } from '../lib/validate.js';
import { getSessionBuffer, storeSessionBuffer } from '../lib/uploadCache.js';
import {
  createUpload,
  encodeWarningsHeader,
  getFileExtension,
  setDownloadHeaders,
} from '../lib/httpUtils.js';
import { EXTENSIONS, MIME_TYPES } from './convert.js';

const router = express.Router();
const upload = createUpload({ maxFiles: 1 });
const ALLOWED_EXTS = new Set(['csv', 'tsv', 'txt', 'xlsx', 'xls']);
const ALLOWED_OUTPUTS = ['mrc', 'mrk', 'marcxml'];

function parseJsonSafe(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function resolveSpreadsheet(req) {
  if (req.file) {
    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      const err = new Error('Please upload an Excel or CSV/TSV file (.xlsx, .xls, .csv, .tsv, .txt).');
      err.status = 400;
      throw err;
    }
    const buffer = await fs.readFile(req.file.path);
    const sessionId = await storeSessionBuffer(buffer, {
      originalname: req.file.originalname,
      inputFormat: ext,
    });
    return { buffer, originalname: req.file.originalname, sessionId };
  }
  if (req.body.sessionId) {
    const cached = await getSessionBuffer(req.body.sessionId);
    if (!cached) {
      const err = new Error('Upload session expired. Re-uploading file…');
      err.status = 410;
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
    const { buffer, originalname, sessionId } = await resolveSpreadsheet(req);
    const info = await inspectDelimitedForMarc(buffer, originalname);
    const { records } = await buildMarcFromDelimitedMapping(buffer, originalname, {
      mappings: info.mappings,
      kohaItemType942c: String(req.body.kohaItemType942c || '').trim(),
      previewLimit: 5,
    });

    res.json({
      sessionId,
      ...info,
      previewMrk: writeMarcMnemonic(records).trimEnd(),
      warnings: validateRecords(records),
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: err.message || 'Could not inspect spreadsheet.' });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

router.post('/preview', upload.single('file'), async (req, res) => {
  try {
    const { buffer, originalname, sessionId } = await resolveSpreadsheet(req);
    const mappings = parseJsonSafe(req.body.mappings, []);
    const { records, totalRecords } = await buildMarcFromDelimitedMapping(buffer, originalname, {
      mappings,
      generateLeader: req.body.generateLeader !== 'false',
      generate008: req.body.generate008 !== 'false',
      generateRda: req.body.generateRda !== 'false',
      fix245Indicators: req.body.fix245Indicators !== 'false',
      kohaItemType942c: String(req.body.kohaItemType942c || '').trim(),
      previewLimit: 5,
    });

    res.json({
      sessionId,
      totalRecords,
      previewCount: records.length,
      previewMrk: writeMarcMnemonic(records).trimEnd(),
      warnings: validateRecords(records),
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: err.message || 'Preview failed.' });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

router.post('/convert', upload.single('file'), async (req, res) => {
  try {
    const outputFormat = String(req.body.outputFormat || 'mrc').toLowerCase();
    if (!ALLOWED_OUTPUTS.includes(outputFormat)) {
      return res.status(400).json({ error: `Unsupported MARC output format: ${outputFormat}` });
    }

    const { buffer, originalname } = await resolveSpreadsheet(req);
    const mappings = parseJsonSafe(req.body.mappings, []);
    const { records } = await buildMarcFromDelimitedMapping(buffer, originalname, {
      mappings,
      generateLeader: req.body.generateLeader !== 'false',
      generate008: req.body.generate008 !== 'false',
      generateRda: req.body.generateRda !== 'false',
      fix245Indicators: req.body.fix245Indicators !== 'false',
      kohaItemType942c: String(req.body.kohaItemType942c || '').trim(),
    });

    const warnings = validateRecords(records);
    const output = await writeOutput(records, outputFormat, {});
    const baseName = originalname.replace(/\.[^.]+$/, '') || 'mapped_records';
    const outName = `${baseName}.${EXTENSIONS[outputFormat]}`;

    setDownloadHeaders(res, outName, MIME_TYPES[outputFormat]);
    res.setHeader('X-Record-Count', String(records.length));
    res.setHeader('X-Warnings-Count', String(warnings.length));
    const encodedWarnings = encodeWarningsHeader(warnings);
    if (encodedWarnings) res.setHeader('X-Warnings', encodedWarnings);
    res.send(output);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: err.message || 'Conversion failed.' });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

export default router;
