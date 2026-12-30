import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { loadTabularRecords } from './tabularLoader.js';
import { parseCitationBuffer } from './citationParser.js';
import { assertRecordLimit, MAX_RECORDS } from './httpUtils.js';

function mapEntryTypeToRis(type) {
  const t = String(type || '').toLowerCase();
  if (t.includes('book') && t.includes('chapter')) return 'CHAP';
  if (t.includes('book')) return 'BOOK';
  if (t.includes('conference') || t.includes('proceeding')) return 'CONF';
  if (t.includes('thesis') || t.includes('dissertation')) return 'THES';
  if (t.includes('report')) return 'RPRT';
  return 'JOUR';
}

function entriesToRisText(entries) {
  const blocks = entries.map((e) => {
    const lines = [`TY  - ${mapEntryTypeToRis(e.type)}`];
    if (e.id) lines.push(`ID  - ${e.id}`);
    if (e.title) lines.push(`TI  - ${String(e.title).replace(/\r?\n/g, ' ').trim()}`);
    for (const au of e.authors || []) {
      const clean = String(au || '').replace(/\r?\n/g, ' ').trim();
      if (clean) lines.push(`AU  - ${clean}`);
    }
    if (e.year) lines.push(`PY  - ${e.year}`);
    if (e.journal) lines.push(`JO  - ${String(e.journal).replace(/\r?\n/g, ' ').trim()}`);
    if (e.volume) lines.push(`VL  - ${e.volume}`);
    if (e.issue) lines.push(`IS  - ${e.issue}`);
    if (e.pages) {
      const parts = String(e.pages).split(/[-–—]+/);
      if (parts[0]?.trim()) lines.push(`SP  - ${parts[0].trim()}`);
      if (parts[1]?.trim()) lines.push(`EP  - ${parts[1].trim()}`);
    }
    if (e.publisher) lines.push(`PB  - ${String(e.publisher).replace(/\r?\n/g, ' ').trim()}`);
    if (e.place) lines.push(`CY  - ${String(e.place).replace(/\r?\n/g, ' ').trim()}`);
    if (e.doi) lines.push(`DO  - ${e.doi}`);
    if (e.isbn) lines.push(`SN  - ${e.isbn}`);
    if (e.issn) {
      for (const sn of String(e.issn).split(/\|\||[;,]/).map((s) => s.trim()).filter(Boolean)) {
        lines.push(`SN  - ${sn}`);
      }
    }
    if (e.url) lines.push(`UR  - ${e.url}`);
    if (e.abstract) lines.push(`AB  - ${String(e.abstract).replace(/\r?\n/g, ' ').trim()}`);
    for (const kw of e.keywords || []) {
      const clean = String(kw || '').replace(/\r?\n/g, ' ').trim();
      if (clean) lines.push(`KW  - ${clean}`);
    }
    if (e.language) lines.push(`LA  - ${e.language}`);
    lines.push('ER  -');
    return lines.join('\r\n');
  });
  return blocks.join('\r\n\r\n') + '\r\n';
}

/**
 * Merges 2+ uploaded files for Scopus, WoS, Excel/CSV -> MARC, or BibTeX/RIS
 * into one unified buffer so downstream preview, cross-file deduplication,
 * enrichment, inline editing, QA, and export work seamlessly across all files.
 *
 * @param {'scopus'|'wos'|'delimited'|'citations'} moduleName
 * @param {Array<{ buffer: Buffer, originalname: string }>} files
 */
export async function mergeModuleFiles(moduleName, files) {
  if (!Array.isArray(files) || files.length === 0) {
    const err = new Error('No files provided to merge.');
    err.status = 400;
    throw err;
  }

  if (moduleName === 'citations') {
    const allEntries = [];
    const perFile = [];
    for (const f of files) {
      const { entries } = parseCitationBuffer(f.buffer, f.originalname);
      perFile.push({ filename: f.originalname, records: entries.length });
      allEntries.push(...entries);
      assertRecordLimit(allEntries.length, { max: MAX_RECORDS });
    }
    const risText = entriesToRisText(allEntries);
    return {
      buffer: Buffer.from(risText, 'utf8'),
      filename: `merged_${files.length}_citation_files.ris`,
      mimeType: 'application/x-research-info-systems; charset=utf-8',
      fileCount: files.length,
      totalRecords: allEntries.length,
      perFile,
    };
  }

  // Tabular merge (Scopus, WoS, Excel/CSV -> MARC): union columns in order & append all rows
  const allHeaders = [];
  const headerSet = new Set();
  const allRows = [];
  const perFile = [];

  for (const f of files) {
    const rows = await loadTabularRecords(f.buffer, f.originalname);
    perFile.push({ filename: f.originalname, records: rows.length });
    if (rows.length === 0) continue;
    for (const key of Object.keys(rows[0] || {})) {
      if (!headerSet.has(key)) {
        headerSet.add(key);
        allHeaders.push(key);
      }
    }
    allRows.push(...rows);
    assertRecordLimit(allRows.length, { max: MAX_RECORDS });
  }

  if (allRows.length === 0) {
    const err = new Error('None of the uploaded files contained data rows.');
    err.status = 400;
    throw err;
  }

  const matrix = [
    allHeaders,
    ...allRows.map((row) => allHeaders.map((h) => (row[h] === undefined || row[h] === null ? '' : String(row[h])))),
  ];
  const csv = stringifyCsv(matrix, { record_delimiter: '\r\n' });

  return {
    buffer: Buffer.from(csv, 'utf8'),
    filename: `merged_${files.length}_${moduleName}_files.csv`,
    mimeType: 'text/csv; charset=utf-8',
    fileCount: files.length,
    totalRecords: allRows.length,
    perFile,
  };
}
