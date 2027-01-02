import multer from 'multer';
import os from 'os';
import path from 'path';

// Calibrated defaults for a shared 4 GB RAM / 50 GB SSD VPS (all env-configurable)
export const MAX_FILE_SIZE_MB = Math.max(1, parseInt(process.env.MAX_FILE_SIZE_MB || '50', 10) || 50);
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
export const MAX_RECORDS = Math.max(100, parseInt(process.env.MAX_RECORDS || '50000', 10) || 50000);
export const MAX_XLSX_RECORDS = Math.max(
  100,
  parseInt(process.env.MAX_XLSX_RECORDS || '20000', 10) || 20000,
);
export const MAX_BATCH_FILES = Math.max(1, parseInt(process.env.MAX_BATCH_FILES || '25', 10) || 25);
export const MAX_BATCH_TOTAL_MB = Math.max(
  MAX_FILE_SIZE_MB,
  parseInt(process.env.MAX_BATCH_TOTAL_MB || '150', 10) || 150,
);
export const MAX_BATCH_TOTAL_BYTES = MAX_BATCH_TOTAL_MB * 1024 * 1024;

export function getServerLimits() {
  return {
    maxFileSizeMb: MAX_FILE_SIZE_MB,
    maxRecords: MAX_RECORDS,
    maxXlsxRecords: MAX_XLSX_RECORDS,
    maxBatchFiles: MAX_BATCH_FILES,
    maxBatchTotalMb: MAX_BATCH_TOTAL_MB,
  };
}

export function assertRecordLimit(recordCount, { max = MAX_RECORDS, formatLabel = '' } = {}) {
  if (recordCount > max) {
    const suffix = formatLabel
      ? ` Export as CSV for datasets over ${max.toLocaleString()} records.`
      : ' Please split the file into smaller chunks before uploading.';
    const err = new Error(
      `${formatLabel ? `${formatLabel} export` : 'This file'} contains ${recordCount.toLocaleString()} records, exceeding the ${max.toLocaleString()}-record server limit.${suffix}`,
    );
    err.status = 413;
    throw err;
  }
}

const FORBIDDEN_MIMES = new Set([
  'application/x-msdownload',
  'application/x-sh',
  'application/x-bat',
  'application/x-dosexec',
]);

const FORBIDDEN_EXTS = new Set(['.exe', '.bat', '.sh', '.cmd', '.msi', '.com', '.ps1', '.vbs']);

export const storage = multer.diskStorage({
  destination: os.tmpdir(),
  filename: (_req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const safeExt = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 16);
    cb(null, `marc-wb-tmp-${file.fieldname}-${uniqueSuffix}${safeExt}`);
  },
});

export const fileFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (FORBIDDEN_MIMES.has(file.mimetype) || FORBIDDEN_EXTS.has(ext)) {
    const err = new Error('Executable file types are not permitted.');
    err.status = 400;
    return cb(err);
  }
  return cb(null, true);
};

export function createUpload({
  maxFiles = MAX_BATCH_FILES,
  maxFileSize = MAX_FILE_SIZE_BYTES,
  fieldSize = 25 * 1024 * 1024,
  fields = 50,
} = {}) {
  return multer({
    storage,
    limits: { fileSize: maxFileSize, files: maxFiles, fieldSize, fields },
    fileFilter,
  });
}

/**
 * Masks unexpected 5xx error internals in production so OS paths / stack details never leak.
 */
export function safeErrorMessage(err, fallback = 'Internal server error.') {
  const status = err?.status || err?.statusCode || 500;
  if (status >= 500 && process.env.NODE_ENV === 'production') {
    return fallback;
  }
  return err?.message || fallback;
}

/**
 * Safely extracts lowercase extension without leading dot.
 * Returns empty string if filename has no extension (e.g. "csv" -> "").
 */
export function getFileExtension(filename) {
  if (!filename) return '';
  const ext = path.extname(String(filename).trim()).toLowerCase();
  return ext.startsWith('.') ? ext.slice(1) : '';
}

/**
 * Sets Content-Type and RFC 5987 Content-Disposition headers safely so Unicode,
 * spaces, quotes, or special characters in filenames never trigger ERR_INVALID_CHAR.
 */
export function setDownloadHeaders(res, filename, contentType) {
  const cleanName = String(filename || 'export').replace(/[\r\n]/g, '').trim() || 'export';
  const asciiFallback = cleanName
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/["\\;]/g, '_')
    .replace(/\s+/g, ' ');
  const encodedUtf8 = encodeURIComponent(cleanName);

  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`,
  );
}

/**
 * Encodes a subset of warning strings into a URI-encoded JSON string that stays
 * strictly under maxBytes so reverse proxies (Nginx, Cloudflare, ALB) never 502.
 */
export function encodeWarningsHeader(warnings = [], maxBytes = 1500) {
  if (!Array.isArray(warnings) || warnings.length === 0) return '';
  const kept = [];
  for (const w of warnings.slice(0, 50)) {
    const candidate = [...kept, String(w).slice(0, 180)];
    const encoded = encodeURIComponent(JSON.stringify(candidate));
    if (encoded.length > maxBytes) break;
    kept.push(String(w).slice(0, 180));
  }
  return kept.length > 0 ? encodeURIComponent(JSON.stringify(kept)) : '';
}
