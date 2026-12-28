import express from 'express';
import JSZip from 'jszip';
import { promises as fs } from 'fs';
import { convert, detectFormatFromFilename, SUPPORTED_FORMATS } from '../lib/convert.js';
import { MAX_BATCH_FILES, setDownloadHeaders } from '../lib/httpUtils.js';
import { upload, parseConvertOptions, EXTENSIONS } from './convert.js';

const router = express.Router();

function makeUniqueFilename(usedNames, baseName, extension) {
  let candidate = `${baseName}.${extension}`;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${baseName} (${counter}).${extension}`;
    counter += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

router.post('/', upload.array('files', MAX_BATCH_FILES), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded.' });
    }

    const outputFormat = String(req.body.outputFormat || '').toLowerCase();
    if (!SUPPORTED_FORMATS.includes(outputFormat)) {
      return res.status(400).json({ error: `Unsupported output format: ${outputFormat}` });
    }

    const options = parseConvertOptions(req.body);
    const zip = new JSZip();
    const report = [];
    const usedNames = new Set(['conversion-report.json']);

    for (const file of req.files) {
      const inputFormat = detectFormatFromFilename(file.originalname);
      if (!inputFormat) {
        report.push({ file: file.originalname, status: 'skipped', reason: 'Unrecognized format.' });
        continue;
      }

      try {
        const fileBuffer = await fs.readFile(file.path);
        const { output, recordCount, warnings } = await convert(fileBuffer, inputFormat, outputFormat, options);
        const baseName = file.originalname.replace(/\.[^.]+$/, '') || 'converted';
        const outName = makeUniqueFilename(usedNames, baseName, EXTENSIONS[outputFormat]);
        zip.file(outName, output);
        report.push({ file: file.originalname, status: 'converted', outputFile: outName, recordCount, warnings });
      } catch (err) {
        report.push({ file: file.originalname, status: 'failed', reason: err.message });
      }
    }

    zip.file('conversion-report.json', JSON.stringify(report, null, 2));

    const totalRecords = report.reduce((sum, r) => sum + (r.recordCount || 0), 0);
    const totalWarnings = report.reduce((sum, r) => sum + (r.warnings?.length || 0), 0);
    const convertedCount = report.filter((r) => r.status === 'converted').length;

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
    setDownloadHeaders(res, 'converted-files.zip', 'application/zip');
    res.setHeader('X-File-Count', String(convertedCount));
    res.setHeader('X-Record-Count', String(totalRecords));
    res.setHeader('X-Warnings-Count', String(totalWarnings));
    res.send(zipBuffer);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Batch conversion failed.' });
  } finally {
    if (req.files) {
      for (const file of req.files) {
        await fs.unlink(file.path).catch(console.error);
      }
    }
  }
});

export default router;
