import express from 'express';
import { promises as fs } from 'fs';
import { citationsToDublinCore, citationsToMarcRecords } from '../lib/citationParser.js';
import { encodeCsvBuffer, getCsvContentType, normalizeCsvEncoding } from '../lib/csvEncoding.js';
import { writeMarcMnemonic } from '../lib/marcMnemonic.js';
import { writeOutput } from '../lib/convert.js';
import { createUpload, getFileExtension, setDownloadHeaders } from '../lib/httpUtils.js';
import { EXTENSIONS, MIME_TYPES } from './convert.js';

const router = express.Router();
const upload = createUpload({ maxFiles: 1 });
const ALLOWED_EXTS = new Set(['bib', 'bibtex', 'ris', 'txt']);
const ALLOWED_TARGETS = new Set(['dspace-csv', 'mrc', 'mrk', 'marcxml']);

router.post('/preview', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      return res.status(400).json({ error: 'Please upload a BibTeX (.bib) or RIS (.ris, .txt) file.' });
    }

    const maxAuthors = Math.max(0, parseInt(req.body.maxAuthors || '0', 10) || 0);
    const collectionHandle = String(req.body.collectionHandle || '').trim();
    const deduplicate = req.body.deduplicate === 'true';

    const buffer = await fs.readFile(req.file.path);
    const dc = citationsToDublinCore(buffer, {
      filename: req.file.originalname,
      collectionHandle,
      maxAuthors,
      deduplicate,
      previewLimit: 10,
    });
    const marc = citationsToMarcRecords(buffer, {
      filename: req.file.originalname,
      deduplicate,
      previewLimit: 5,
    });

    res.json({
      detectedFormat: dc.detectedFormat,
      recordCount: dc.recordCount,
      originalRecordCount: dc.originalRecordCount,
      duplicateCount: dc.duplicateCount,
      duplicates: dc.duplicates,
      header: dc.header,
      rows: dc.rows,
      previewCount: dc.rows.length,
      previewMrk: writeMarcMnemonic(marc.records).trimEnd(),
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
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const ext = getFileExtension(req.file.originalname);
    if (!ALLOWED_EXTS.has(ext)) {
      return res.status(400).json({ error: 'Please upload a BibTeX (.bib) or RIS (.ris, .txt) file.' });
    }

    const target = String(req.body.target || 'dspace-csv').toLowerCase();
    if (!ALLOWED_TARGETS.has(target)) {
      return res.status(400).json({ error: `Unsupported output target: ${target}` });
    }

    const maxAuthors = Math.max(0, parseInt(req.body.maxAuthors || '0', 10) || 0);
    const collectionHandle = String(req.body.collectionHandle || '').trim();
    const deduplicate = req.body.deduplicate === 'true';
    const baseName = req.file.originalname.replace(/\.[^.]+$/, '') || 'citations';
    const buffer = await fs.readFile(req.file.path);

    if (target === 'dspace-csv') {
      const csvEncoding = normalizeCsvEncoding(req.body.csvEncoding, 'utf8');
      const dc = citationsToDublinCore(buffer, {
        filename: req.file.originalname,
        collectionHandle,
        maxAuthors,
        deduplicate,
      });
      setDownloadHeaders(res, `${baseName}_dublin_core.csv`, getCsvContentType(csvEncoding));
      res.setHeader('X-Record-Count', String(dc.recordCount));
      return res.send(encodeCsvBuffer(dc.csv, csvEncoding));
    }

    const marc = citationsToMarcRecords(buffer, {
      filename: req.file.originalname,
      deduplicate,
    });
    const output = await writeOutput(marc.records, target, {});
    setDownloadHeaders(res, `${baseName}.${EXTENSIONS[target]}`, MIME_TYPES[target]);
    res.setHeader('X-Record-Count', String(marc.records.length));
    return res.send(output);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: err.message || 'Conversion failed.' });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(console.error);
  }
});

export default router;
