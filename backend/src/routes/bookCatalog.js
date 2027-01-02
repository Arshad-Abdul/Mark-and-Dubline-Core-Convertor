import express from 'express';
import { promises as fs } from 'fs';
import { convertToBookCatalogCsv, BOOK_CATALOG_COLUMNS } from '../lib/bookCatalogMapper.js';
import { createUpload, getFileExtension, safeErrorMessage, setDownloadHeaders } from '../lib/httpUtils.js';

const router = express.Router();
const upload = createUpload({ maxFiles: 1 });

const ALLOWED_EXTS = new Set(['csv', 'tsv', 'txt', 'xlsx', 'xls', 'mrc', 'mrk', 'xml', 'marcxml']);

function parseJsonField(val, fallback = {}) {
  if (!val) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

router.post('/preview', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      return res.status(400).json({
        error: 'Please upload a file in CSV, TSV, TXT, Excel (.xlsx, .xls), MARC21 (.mrc), MarcEdit (.mrk), or MARCXML (.xml) format.',
      });
    }

    const mapping = parseJsonField(req.body.mapping);
    const customDefaults = parseJsonField(req.body.customDefaults);
    const customOverrides = parseJsonField(req.body.customOverrides);
    const splitSubjects = req.body.splitSubjects !== 'false' && req.body.splitSubjects !== false;
    const excelSafeIsbn = req.body.excelSafeIsbn === 'true' || req.body.excelSafeIsbn === true;

    const fileBuffer = await fs.readFile(req.file.path);
    const {
      header,
      rows,
      recordCount,
      detectedColumns,
      columnLabels,
      effectiveMapping,
      autoMapping,
      targetColumns,
      hasMultipleSubjects,
    } = await convertToBookCatalogCsv(fileBuffer, {
      filename: req.file.originalname,
      mapping,
      customDefaults,
      customOverrides,
      splitSubjects,
      excelSafeIsbn,
      previewLimit: 10,
    });

    res.json({
      recordCount,
      detectedColumns,
      columnLabels,
      effectiveMapping,
      autoMapping,
      targetColumns: targetColumns || header || BOOK_CATALOG_COLUMNS,
      hasMultipleSubjects,
      header: header || targetColumns || BOOK_CATALOG_COLUMNS,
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

router.post('/convert', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      return res.status(400).json({
        error: 'Please upload a file in CSV, TSV, TXT, Excel (.xlsx, .xls), MARC21 (.mrc), MarcEdit (.mrk), or MARCXML (.xml) format.',
      });
    }

    const mapping = parseJsonField(req.body.mapping);
    const customDefaults = parseJsonField(req.body.customDefaults);
    const customOverrides = parseJsonField(req.body.customOverrides);
    const splitSubjects = req.body.splitSubjects !== 'false' && req.body.splitSubjects !== false;
    const excelSafeIsbn = req.body.excelSafeIsbn === 'true' || req.body.excelSafeIsbn === true;

    const fileBuffer = await fs.readFile(req.file.path);
    const { csv, recordCount } = await convertToBookCatalogCsv(fileBuffer, {
      filename: req.file.originalname,
      mapping,
      customDefaults,
      customOverrides,
      splitSubjects,
      excelSafeIsbn,
    });
    const baseName = req.file.originalname.replace(/\.[^.]+$/, '') || 'books';

    setDownloadHeaders(res, `${baseName}_standard_books.csv`, 'text/csv; charset=utf-8');
    res.setHeader('X-Record-Count', String(recordCount));
    res.send(Buffer.from('\uFEFF' + csv, 'utf-8'));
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
