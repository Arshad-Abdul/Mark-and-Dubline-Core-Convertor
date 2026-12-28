import express from 'express';
import { promises as fs } from 'fs';
import { ALLOWED_WOS_ID_FIELDS, wosToDublinCoreCsv } from '../lib/wosDublinCore.js';
import { createUpload, getFileExtension, setDownloadHeaders } from '../lib/httpUtils.js';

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

router.post('/preview', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      return res.status(400).json({
        error: 'Please upload a Web of Science export file (.csv, .tsv, .txt, .xlsx, or .xls).',
      });
    }

    const maxAuthors = Math.max(0, parseInt(req.body.maxAuthors || '0', 10) || 0);
    const collectionHandle = String(req.body.collectionHandle || '').trim();
    const wosIdField = resolveWosIdField(req.body.wosIdField);

    const fileBuffer = await fs.readFile(req.file.path);
    const { header, rows, recordCount, detectedColumns } = await wosToDublinCoreCsv(fileBuffer, {
      filename: req.file.originalname,
      maxAuthors,
      collectionHandle,
      wosIdField,
      previewLimit: 10,
    });

    res.json({
      recordCount,
      detectedColumns,
      header,
      rows,
      previewCount: rows.length,
    });
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: err.message || 'Preview failed.' });
  } finally {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(console.error);
    }
  }
});

router.post('/', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      return res.status(400).json({
        error: 'Please upload a Web of Science export file (.csv, .tsv, .txt, .xlsx, or .xls).',
      });
    }

    const maxAuthors = Math.max(0, parseInt(req.body.maxAuthors || '0', 10) || 0);
    const collectionHandle = String(req.body.collectionHandle || '').trim();
    const wosIdField = resolveWosIdField(req.body.wosIdField);

    const fileBuffer = await fs.readFile(req.file.path);
    const { csv, recordCount } = await wosToDublinCoreCsv(fileBuffer, {
      filename: req.file.originalname,
      maxAuthors,
      collectionHandle,
      wosIdField,
    });
    const baseName = req.file.originalname.replace(/\.[^.]+$/, '') || 'wos';

    setDownloadHeaders(res, `${baseName}_dublin_core.csv`, 'text/csv; charset=utf-8');
    res.setHeader('X-Record-Count', String(recordCount));
    res.send(Buffer.from('\uFEFF' + csv, 'utf-8'));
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

export default router;
