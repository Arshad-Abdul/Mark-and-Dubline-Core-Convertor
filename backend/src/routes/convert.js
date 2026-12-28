import express from 'express';
import { promises as fs } from 'fs';
import { convert, detectFormatFromFilename, SUPPORTED_FORMATS } from '../lib/convert.js';
import {
  createUpload,
  encodeWarningsHeader,
  fileFilter,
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

function parseConvertOptions(body) {
  const options = {};
  if (body.includeLabels !== undefined) options.includeLabels = body.includeLabels !== 'false';
  if (body.includeTags) {
    const tags = String(body.includeTags).split(',').map((t) => t.trim()).filter(Boolean);
    if (tags.length > 0) options.includeTags = tags;
  }
  return options;
}

router.post('/', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const outputFormat = String(req.body.outputFormat || '').toLowerCase();
    if (!SUPPORTED_FORMATS.includes(outputFormat)) {
      return res.status(400).json({ error: `Unsupported output format: ${outputFormat}` });
    }

    const inputFormat = detectFormatFromFilename(req.file.originalname);
    if (!inputFormat) {
      return res.status(400).json({
        error: 'Could not detect input format from filename. Use .mrc, .mrk, .csv, .xlsx, .xls, or .xml.',
      });
    }

    const options = parseConvertOptions(req.body);
    const fileBuffer = await fs.readFile(req.file.path);
    const { output, recordCount, warnings } = await convert(fileBuffer, inputFormat, outputFormat, options);

    const baseName = req.file.originalname.replace(/\.[^.]+$/, '') || 'converted';
    const outName = `${baseName}.${EXTENSIONS[outputFormat]}`;

    setDownloadHeaders(res, outName, MIME_TYPES[outputFormat]);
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
    res.status(status).json({ error: err.message || 'Conversion failed.' });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

export { upload, parseConvertOptions, MIME_TYPES, EXTENSIONS, storage, fileFilter };
export default router;
