import express from 'express';
import { promises as fs } from 'fs';
import { convert, detectFormatFromFilename, SUPPORTED_FORMATS } from '../lib/convert.js';
import { getCsvContentType, normalizeCsvEncoding } from '../lib/csvEncoding.js';
import { getSessionBuffer } from '../lib/uploadCache.js';
import {
  createUpload,
  encodeWarningsHeader,
  fileFilter,
  safeErrorMessage,
  setDownloadHeaders,
  storage,
} from '../lib/httpUtils.js';

const router = express.Router();
const upload = createUpload();

const MIME_TYPES = {
  mrc: 'application/marc',
  mrk: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  marcxml: 'application/xml; charset=utf-8',
};

const EXTENSIONS = { mrc: 'mrc', mrk: 'mrk', csv: 'csv', xlsx: 'xlsx', marcxml: 'xml' };

function parseJsonSafe(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function parseConvertOptions(body) {
  const options = {};
  if (body.includeLabels !== undefined) options.includeLabels = body.includeLabels !== 'false';
  if (body.includeIndicators !== undefined) options.includeIndicators = body.includeIndicators === 'true';
  if (body.repeatColumns !== undefined) options.repeatColumns = body.repeatColumns === 'true';
  if (body.filterQuery !== undefined && String(body.filterQuery).trim()) {
    options.filterQuery = String(body.filterQuery).trim();
  }
  if (body.csvEncoding !== undefined) {
    options.csvEncoding = normalizeCsvEncoding(body.csvEncoding, 'utf8-bom');
  }
  if (body.includeTags) {
    const tags = String(body.includeTags).split(',').map((t) => t.trim()).filter(Boolean);
    if (tags.length > 0) options.includeTags = tags;
  }
  const operations = parseJsonSafe(body.operations, []);
  if (Array.isArray(operations) && operations.length > 0) {
    options.operations = operations;
  }
  const recordEdits = parseJsonSafe(body.recordEdits, {});
  if (recordEdits && typeof recordEdits === 'object' && Object.keys(recordEdits).length > 0) {
    options.recordEdits = recordEdits;
  }
  return options;
}

router.post('/', upload.single('file'), async (req, res) => {
  try {
    const outputFormat = String(req.body.outputFormat || '').toLowerCase();
    if (!SUPPORTED_FORMATS.includes(outputFormat)) {
      return res.status(400).json({ error: `Unsupported output format: ${outputFormat}` });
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
    const { output, recordCount, warnings } = await convert(fileBuffer, inputFormat, outputFormat, options);

    const baseName = originalName.replace(/\.[^.]+$/, '') || 'converted';
    const outName = `${baseName}.${EXTENSIONS[outputFormat]}`;

    const contentType =
      outputFormat === 'csv'
        ? getCsvContentType(options.csvEncoding || 'utf8-bom')
        : MIME_TYPES[outputFormat];
    setDownloadHeaders(res, outName, contentType);
    res.setHeader('X-Record-Count', String(recordCount));
    res.setHeader('X-Warnings-Count', String(warnings.length));
    const encodedWarnings = encodeWarningsHeader(warnings);
    if (encodedWarnings) {
      res.setHeader('X-Warnings', encodedWarnings);
    }
    res.send(output);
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

export { upload, parseConvertOptions, MIME_TYPES, EXTENSIONS, storage, fileFilter };
export default router;
