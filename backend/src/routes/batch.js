import express from 'express';
import JSZip from 'jszip';
import { promises as fs } from 'fs';
import { convert, detectFormatFromFilename, SUPPORTED_FORMATS } from '../lib/convert.js';
import {
  MAX_BATCH_FILES,
  MAX_BATCH_TOTAL_BYTES,
  MAX_BATCH_TOTAL_MB,
  safeErrorMessage,
  setDownloadHeaders,
} from '../lib/httpUtils.js';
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

    const totalBatchBytes = req.files.reduce((sum, f) => sum + (f.size || 0), 0);
    if (totalBatchBytes > MAX_BATCH_TOTAL_BYTES) {
      const totalMb = (totalBatchBytes / (1024 * 1024)).toFixed(1);
      return res.status(413).json({
        error: `Batch total size (${totalMb} MB) exceeds the ${MAX_BATCH_TOTAL_MB} MB combined batch limit.`,
      });
    }

    const outputFormat = String(req.body.outputFormat || '').toLowerCase();
    if (!SUPPORTED_FORMATS.includes(outputFormat)) {
      return res.status(400).json({ error: `Unsupported output format: ${outputFormat}` });
    }

    const options = parseConvertOptions(req.body);
    let perFileEdits = {};
    if (req.body.perFileEdits) {
      try {
        perFileEdits = JSON.parse(req.body.perFileEdits) || {};
      } catch {
        perFileEdits = {};
      }
    }
    const activeFileName = String(req.body.activeFileName || '').trim();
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
        const fileEdits = perFileEdits[file.originalname] || options.recordEdits;
        // Guard single-file-targeted scopes ('current'/'selected'/'range') across koha952, setLeader, and set008
        // so single-file selections never silently mutate records in other files during bulk ZIP conversion.
        const fileOps = Array.isArray(options.operations)
          ? options.operations.filter((op) => {
              if (!op || !['koha952', 'setLeader', 'set008'].includes(op.type)) return true;
              if (['current', 'selected', 'range'].includes(op.targetScope)) {
                const ownerFile = op.targetFileName || activeFileName;
                return Boolean(ownerFile && file.originalname === ownerFile);
              }
              return true;
            })
          : options.operations;
        const { output, recordCount, warnings } = await convert(fileBuffer, inputFormat, outputFormat, {
          ...options,
          operations: fileOps,
          recordEdits: fileEdits,
        });
        const baseName = file.originalname.replace(/\.[^.]+$/, '') || 'converted';
        const outName = makeUniqueFilename(usedNames, baseName, EXTENSIONS[outputFormat]);
        zip.file(outName, output);
        report.push({ file: file.originalname, status: 'converted', outputFile: outName, recordCount, warnings });
      } catch (err) {
        report.push({ file: file.originalname, status: 'failed', reason: err.message });
      }
    }

    const totalRecords = report.reduce((sum, r) => sum + (r.recordCount || 0), 0);
    const totalWarnings = report.reduce((sum, r) => sum + (r.warnings?.length || 0), 0);
    const convertedCount = report.filter((r) => r.status === 'converted').length;

    if (convertedCount === 0) {
      const reasons = report
        .map((r) => `${r.file}: ${r.reason || r.status}`)
        .slice(0, 3)
        .join('; ');
      return res.status(400).json({
        error: `None of the uploaded files could be converted (${reasons || 'check file formats'}).`,
      });
    }

    zip.file('conversion-report.json', JSON.stringify(report, null, 2));

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
    setDownloadHeaders(res, 'converted-files.zip', 'application/zip');
    res.setHeader('X-File-Count', String(convertedCount));
    res.setHeader('X-Record-Count', String(totalRecords));
    res.setHeader('X-Warnings-Count', String(totalWarnings));
    res.send(zipBuffer);
  } catch (err) {
    console.error(err);
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({ error: safeErrorMessage(err, 'Batch conversion failed.') });
  } finally {
    if (req.files) {
      for (const file of req.files) {
        await fs.unlink(file.path).catch(console.error);
      }
    }
  }
});

export default router;
