import dns from 'dns/promises';
import net from 'net';
import ExcelJS from 'exceljs';
import { computeKohaReadiness, validateRecordsDetailed } from './validate.js';
import { listTags } from './convert.js';
import { writeMarcMnemonic } from './marcMnemonic.js';

/**
 * Generates a 4-sheet Excel (.xlsx) Cataloging & QA Audit Report suitable for
 * library heads and eBook vendors.
 */
export async function buildMarcQaWorkbook(records, { filename = 'catalog.mrk' } = {}) {
  const standardWarnings = validateRecordsDetailed(records, { kohaMode: false });
  const kohaWarnings = validateRecordsDetailed(records, { kohaMode: true });
  const kohaReadiness = computeKohaReadiness(records);
  const tags = listTags(records);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'MARC Workbench';
  wb.created = new Date();

  // Sheet 1: Executive Summary
  const summarySheet = wb.addWorksheet('Summary');
  summarySheet.addRow(['MARC21 Cataloging QA Report', filename]);
  summarySheet.addRow(['Generated', new Date().toISOString()]);
  summarySheet.addRow([]);
  summarySheet.addRow(['Metric', 'Count']);
  summarySheet.addRow(['Total Records', records.length]);
  summarySheet.addRow(['Distinct MARC Tags', tags.length]);
  summarySheet.addRow(['Standard Validation Warnings', standardWarnings.length]);
  summarySheet.addRow(['Koha Framework Warnings', kohaWarnings.length]);
  summarySheet.addRow(['Koha-Ready Records', `${kohaReadiness.ready} / ${kohaReadiness.total} (${kohaReadiness.percent}%)`]);
  summarySheet.addRow(['Missing 008 (Fixed Field)', kohaReadiness.missing008]);
  summarySheet.addRow(['Missing 942$c (Koha Biblio Type)', kohaReadiness.missing942c]);
  summarySheet.addRow(['Missing 952 (Koha Holdings)', kohaReadiness.missing952]);
  summarySheet.addRow(['Incomplete 952 ($a/$b/$y)', kohaReadiness.invalid952]);
  summarySheet.getRow(1).font = { bold: true, size: 13 };
  summarySheet.getRow(4).font = { bold: true };
  summarySheet.getColumn(1).width = 34;
  summarySheet.getColumn(2).width = 40;

  // Sheet 2: Validation Issues (Koha + Standard)
  const issuesSheet = wb.addWorksheet('Validation Issues');
  issuesSheet.addRow(['Record #', 'Tag', 'Issue', 'Auto-Fixable']);
  issuesSheet.getRow(1).font = { bold: true };
  const maxIssues = 15000;
  for (const w of kohaWarnings.slice(0, maxIssues)) {
    issuesSheet.addRow([w.recordIndex + 1, w.tag, w.message, w.fixable || 'Manual']);
  }
  if (kohaWarnings.length > maxIssues) {
    const noteRow = issuesSheet.addRow([
      '',
      'NOTE',
      `Truncated at ${maxIssues.toLocaleString()} of ${kohaWarnings.length.toLocaleString()} total warnings for workbook size safety.`,
      '',
    ]);
    noteRow.font = { italic: true, color: { argb: 'FF92400E' } };
  }
  issuesSheet.getColumn(1).width = 12;
  issuesSheet.getColumn(2).width = 10;
  issuesSheet.getColumn(3).width = 72;
  issuesSheet.getColumn(4).width = 18;
  issuesSheet.views = [{ state: 'frozen', ySplit: 1 }];

  // Sheet 3: Tag Inventory
  const tagsSheet = wb.addWorksheet('Tag Inventory');
  tagsSheet.addRow(['Tag', 'MARC21 Field Name', 'Total Occurrences']);
  tagsSheet.getRow(1).font = { bold: true };
  for (const t of tags) {
    tagsSheet.addRow([t.tag, t.label || 'Local / Custom Field', t.count]);
  }
  tagsSheet.getColumn(1).width = 10;
  tagsSheet.getColumn(2).width = 48;
  tagsSheet.getColumn(3).width = 20;
  tagsSheet.views = [{ state: 'frozen', ySplit: 1 }];

  // Sheet 4: Record Completeness Audit (capped at 15,000 rows for RAM safety)
  const auditSheet = wb.addWorksheet('Record Completeness');
  auditSheet.addRow([
    'Record #',
    'Control # (001)',
    'Title (245$a)',
    'ISBN (020)',
    'Has 008',
    'Has 100/700',
    'Has 650/651',
    'Has 856$u',
    'Has 942$c',
    'Has 952',
    'Field Count',
  ]);
  auditSheet.getRow(1).font = { bold: true };

  const maxAuditRows = 15000;
  for (let i = 0; i < Math.min(records.length, maxAuditRows); i += 1) {
    const rec = records[i];
    const f = rec.fields || [];
    const f001 = f.find((x) => x.tag === '001')?.value || '';
    const title = f.find((x) => x.tag === '245')?.subfields?.find((s) => s.code === 'a')?.value || '';
    const isbn = f.find((x) => x.tag === '020')?.subfields?.find((s) => s.code === 'a')?.value || '';
    const has008 = f.some((x) => x.tag === '008') ? 'Yes' : 'No';
    const hasAuthor = f.some((x) => x.tag === '100' || x.tag === '700' || x.tag === '110') ? 'Yes' : 'No';
    const hasSubj = f.some((x) => x.tag.startsWith('6')) ? 'Yes' : 'No';
    const has856 = f.some((x) => x.tag === '856' && x.subfields?.some((s) => s.code === 'u' && s.value)) ? 'Yes' : 'No';
    const has942c = f.some((x) => x.tag === '942' && x.subfields?.some((s) => s.code === 'c' && s.value)) ? 'Yes' : 'No';
    const has952 = f.some((x) => x.tag === '952') ? 'Yes' : 'No';
    auditSheet.addRow([i + 1, f001, title.slice(0, 120), isbn.slice(0, 32), has008, hasAuthor, hasSubj, has856, has942c, has952, f.length]);
  }
  if (records.length > maxAuditRows) {
    const noteRow = auditSheet.addRow([
      '',
      'NOTE',
      `Truncated at ${maxAuditRows.toLocaleString()} of ${records.length.toLocaleString()} total records for workbook size safety.`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
    noteRow.font = { italic: true, color: { argb: 'FF92400E' } };
  }
  auditSheet.columns.forEach((col, idx) => {
    col.width = idx === 2 ? 42 : idx === 3 ? 22 : 14;
    col.numFmt = '@';
  });
  auditSheet.views = [{ state: 'frozen', ySplit: 1 }];

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * SSRF guard: rejects localhost, link-local, RFC1918 private IPs, and metadata endpoints
 * so the 856$u link checker can never probe internal VPS services (e.g. co-hosted quiz app).
 */
export function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: 'Invalid URL syntax' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: `Unsupported protocol (${parsed.protocol})` };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { allowed: false, reason: 'Blocked private host' };
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) return { allowed: false, reason: 'Blocked private IP' };
    return { allowed: true, parsed };
  }
  try {
    const addrs = await dns.lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateOrReservedIp(a.address))) {
      return { allowed: false, reason: 'Resolves to private/reserved IP' };
    }
    return { allowed: true, parsed };
  } catch {
    return { allowed: false, reason: 'DNS lookup failed' };
  }
}

async function probeSingleUrl(url, timeoutMs = 6000) {
  const start = Date.now();
  const MAX_REDIRECTS = 5;

  const doFetchHop = async (targetUrl, method) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(targetUrl, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'MARC-Workbench-LinkChecker/1.0 (+library-catalog-audit)',
          ...(method === 'GET' ? { Range: 'bytes=0-1023' } : {}),
        },
      });
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  };

  const fetchWithSafeRedirects = async (initialUrl, method) => {
    let currentUrl = initialUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const check = await assertPublicHttpUrl(currentUrl);
      if (!check.allowed) {
        return { blocked: true, reason: check.reason, finalUrl: currentUrl };
      }
      const res = await doFetchHop(currentUrl, method);
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return { res, finalUrl: currentUrl };
        try {
          currentUrl = new URL(loc, currentUrl).toString();
        } catch {
          return { res, finalUrl: currentUrl };
        }
        if (hop === MAX_REDIRECTS) {
          return { res, finalUrl: currentUrl, note: 'Too many redirects' };
        }
        continue;
      }
      return { res, finalUrl: currentUrl };
    }
    return { blocked: true, reason: 'Too many redirects', finalUrl: initialUrl };
  };

  try {
    let outcome = await fetchWithSafeRedirects(url, 'HEAD');
    if (outcome.blocked) {
      return {
        status: 0,
        state: 'blocked',
        finalUrl: outcome.finalUrl,
        latencyMs: Date.now() - start,
        note: outcome.reason,
      };
    }
    // Many academic publishers return 405/403/501 to HEAD but 200 to GET
    if (outcome.res.status === 405 || outcome.res.status === 403 || outcome.res.status === 501) {
      outcome = await fetchWithSafeRedirects(url, 'GET');
      if (outcome.blocked) {
        return {
          status: 0,
          state: 'blocked',
          finalUrl: outcome.finalUrl,
          latencyMs: Date.now() - start,
          note: outcome.reason,
        };
      }
    }
    const { res, finalUrl } = outcome;
    const latencyMs = Date.now() - start;
    const state =
      res.status >= 200 && res.status < 300
        ? 'ok'
        : res.status >= 300 && res.status < 400
          ? 'redirect'
          : res.status === 401 || res.status === 403
            ? 'restricted'
            : 'broken';

    return {
      status: res.status,
      state,
      finalUrl,
      latencyMs,
      note: outcome.note || res.statusText || '',
    };
  } catch (err) {
    return {
      status: 0,
      state: err?.name === 'AbortError' ? 'timeout' : 'broken',
      finalUrl: url,
      latencyMs: Date.now() - start,
      note: err?.name === 'AbortError' ? 'Timed out' : err?.message || 'Connection failed',
    };
  }
}

/**
 * Extracts and probes unique `856$u` links across MARC records with bounded concurrency
 * and SSRF protection (max 50 unique URLs per run).
 */
export async function checkRecordLinks(records, { maxUrls = 50, concurrency = 6 } = {}) {
  const urlMap = new Map(); // url -> { url, recordIndices: number[], title: string }

  records.forEach((rec, idx) => {
    const title =
      (rec.fields || []).find((f) => f.tag === '245')?.subfields?.find((s) => s.code === 'a')?.value?.slice(0, 80) ||
      `Record #${idx + 1}`;
    for (const field of rec.fields || []) {
      if (field.tag !== '856' || !Array.isArray(field.subfields)) continue;
      for (const sf of field.subfields) {
        if (sf.code !== 'u' || !sf.value) continue;
        const cleanUrl = String(sf.value).trim();
        if (!/^https?:\/\//i.test(cleanUrl)) continue;
        if (!urlMap.has(cleanUrl)) {
          urlMap.set(cleanUrl, { url: cleanUrl, recordIndices: [idx], title, ind2: field.ind2 || ' ' });
        } else {
          const entry = urlMap.get(cleanUrl);
          if (entry.recordIndices.length < 10) entry.recordIndices.push(idx);
        }
      }
    }
  });

  const allUrls = [...urlMap.values()];
  const toCheck = allUrls.slice(0, Math.min(50, Math.max(1, maxUrls)));
  const results = new Array(toCheck.length);
  let cursor = 0;

  async function worker() {
    while (cursor < toCheck.length) {
      const i = cursor;
      cursor += 1;
      const item = toCheck[i];
      const probe = await probeSingleUrl(item.url);
      results[i] = { ...item, ...probe };
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, toCheck.length)) }, () => worker()));

  const summary = {
    totalUniqueUrls: allUrls.length,
    checked: results.length,
    ok: results.filter((r) => r.state === 'ok' || r.state === 'redirect').length,
    restricted: results.filter((r) => r.state === 'restricted').length,
    broken: results.filter((r) => r.state === 'broken' || r.state === 'timeout' || r.state === 'blocked').length,
  };

  return { summary, results };
}

function extractIsbnFromRecord(rec) {
  for (const f of rec.fields || []) {
    if (f.tag !== '020' || !Array.isArray(f.subfields)) continue;
    const raw = f.subfields.find((s) => s.code === 'a')?.value || '';
    const match = raw.match(/(97[89][\d-]{10,14}|\d[\d-]{8,12}[\dXx])/);
    if (match) return match[1].replace(/[^0-9Xx]/g, '').toUpperCase();
  }
  return '';
}

function extractDoiFromRecord(rec) {
  for (const f of rec.fields || []) {
    if (f.tag === '024' && Array.isArray(f.subfields)) {
      const raw = (f.subfields.find((s) => s.code === 'a')?.value || '').trim();
      const cleaned = raw.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').replace(/[.),;]+$/, '');
      if (/^10\.\d{4,}\/\S+/.test(cleaned)) return cleaned;
    }
    if (f.tag === '856' && Array.isArray(f.subfields)) {
      const u = f.subfields.find((s) => s.code === 'u')?.value || '';
      const m = u.match(/doi\.org\/(10\.\d{4,}\/[^\s?#]+)/i);
      if (m) return m[1].replace(/[.),;]+$/, '');
    }
  }
  return '';
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'MARC-Workbench/1.0 (mailto:catalog@library.local)' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseCrossRefMessage(msg) {
  if (!msg) return null;
  const year = String(
    msg.published?.['date-parts']?.[0]?.[0] ||
      msg['published-print']?.['date-parts']?.[0]?.[0] ||
      msg['published-online']?.['date-parts']?.[0]?.[0] ||
      msg.issued?.['date-parts']?.[0]?.[0] ||
      '',
  );
  const rawAbs = String(msg.abstract || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    source: 'CrossRef',
    publisher: msg.publisher || '',
    place: msg['publisher-location'] || '',
    year,
    pages: msg.page ? `${msg.page} pages.` : '',
    abstract: rawAbs,
    subjects: (msg.subject || []).slice(0, 5),
    authors: (msg.author || [])
      .map((a) => [a.family, a.given].filter(Boolean).join(', '))
      .filter(Boolean),
  };
}

async function lookupMetadata(isbn, doi) {
  let olMeta = null;

  // 1. Try OpenLibrary Books API for ISBN
  if (isbn) {
    const olUrl = `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(isbn)}&format=json&jscmd=data`;
    const data = await fetchJsonWithTimeout(olUrl);
    const book = data?.[`ISBN:${isbn}`];
    if (book) {
      const noteText =
        typeof book.notes === 'string'
          ? book.notes
          : book.notes?.value || book.excerpts?.[0]?.text || '';
      olMeta = {
        source: 'OpenLibrary',
        publisher: book.publishers?.[0]?.name || '',
        place: book.publish_places?.[0]?.name || '',
        year: (book.publish_date || '').match(/\b(1[789]\d{2}|20\d{2})\b/)?.[1] || '',
        pages: book.number_of_pages ? `${book.number_of_pages} pages.` : '',
        abstract: noteText,
        subjects: (book.subjects || []).slice(0, 5).map((s) => s.name).filter(Boolean),
        authors: (book.authors || []).map((a) => a.name).filter(Boolean),
      };
    }
  }

  // 2. Query CrossRef (by DOI, or by ISBN filter if OpenLibrary missed or lacks abstract/subjects)
  let crMeta = null;
  const needsCrossRef =
    !olMeta ||
    !olMeta.abstract ||
    olMeta.subjects.length === 0 ||
    !olMeta.publisher;

  if (needsCrossRef) {
    if (doi) {
      const cr = await fetchJsonWithTimeout(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
      crMeta = parseCrossRefMessage(cr?.message);
    }
    if (!crMeta && isbn) {
      const crSearch = await fetchJsonWithTimeout(
        `https://api.crossref.org/works?filter=isbn:${encodeURIComponent(isbn)}&rows=1`,
      );
      crMeta = parseCrossRefMessage(crSearch?.message?.items?.[0]);
    }
  }

  if (!olMeta && !crMeta) return null;
  if (!olMeta) return crMeta;
  if (!crMeta) return olMeta;

  // Merge richest fields from both sources
  return {
    source: 'OpenLibrary + CrossRef',
    publisher: olMeta.publisher || crMeta.publisher,
    place: olMeta.place || crMeta.place,
    year: olMeta.year || crMeta.year,
    pages: olMeta.pages || crMeta.pages,
    abstract: olMeta.abstract || crMeta.abstract,
    subjects: olMeta.subjects.length > 0 ? olMeta.subjects : crMeta.subjects,
    authors: olMeta.authors.length > 0 ? olMeta.authors : crMeta.authors,
  };
}

/**
 * Enriches selected MARC records (missing publisher/year, pages, abstract, subjects, authors)
 * via OpenLibrary ISBN API & CrossRef DOI/ISBN API with bounded concurrency (4).
 * Never overwrites existing fields. Keys edits by `origIndices[idx]` when provided.
 */
export async function enrichMarcRecords(records, targetIndices = [0], origIndices = null) {
  const safeIndices = [...new Set(targetIndices)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < records.length)
    .slice(0, 20);

  const edits = {};
  const details = new Array(safeIndices.length);
  let cursor = 0;

  async function processOne(slotIdx) {
    const idx = safeIndices[slotIdx];
    const editKey = origIndices && origIndices[idx] !== undefined ? origIndices[idx] : idx;
    const rec = records[idx];
    const isbn = extractIsbnFromRecord(rec);
    const doi = extractDoiFromRecord(rec);
    if (!isbn && !doi) {
      details[slotIdx] = { recordIndex: idx, status: 'skipped', reason: 'No ISBN (020) or DOI (024/856) found' };
      return;
    }

    const meta = await lookupMetadata(isbn, doi);
    if (!meta) {
      details[slotIdx] = { recordIndex: idx, status: 'not_found', identifier: isbn || doi, reason: 'No match in OpenLibrary/CrossRef' };
      return;
    }

    const fields = (rec.fields || []).map((f) =>
      f.value !== undefined ? { ...f } : { ...f, subfields: (f.subfields || []).map((s) => ({ ...s })) },
    );
    const added = [];

    if ((meta.publisher || meta.year) && !fields.some((f) => f.tag === '264' || f.tag === '260')) {
      const sfs = [];
      if (meta.place) sfs.push({ code: 'a', value: `${meta.place} :` });
      if (meta.publisher) sfs.push({ code: 'b', value: meta.year ? `${meta.publisher},` : meta.publisher });
      if (meta.year) sfs.push({ code: 'c', value: `${meta.year}.` });
      if (sfs.length > 0) {
        fields.push({ tag: '264', ind1: ' ', ind2: '1', subfields: sfs });
        added.push('264');
      }
    }

    if (meta.pages && !fields.some((f) => f.tag === '300')) {
      fields.push({ tag: '300', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.pages }] });
      added.push('300');
    }

    if (meta.abstract && !fields.some((f) => f.tag === '520')) {
      fields.push({ tag: '520', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.abstract.slice(0, 1200) }] });
      added.push('520');
    }

    if (meta.subjects.length > 0 && !fields.some((f) => f.tag === '650' || f.tag === '651')) {
      for (const subj of meta.subjects) {
        fields.push({ tag: '650', ind1: ' ', ind2: '0', subfields: [{ code: 'a', value: subj }] });
      }
      added.push(`650 (×${meta.subjects.length})`);
    }

    if (meta.authors.length > 0 && !fields.some((f) => f.tag === '100' || f.tag === '700')) {
      fields.push({ tag: '100', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: meta.authors[0] }] });
      for (const co of meta.authors.slice(1, 5)) {
        fields.push({ tag: '700', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: co }] });
      }
      added.push('100/700');
    }

    if (added.length > 0) {
      fields.sort((a, b) => {
        const na = parseInt(a.tag, 10);
        const nb = parseInt(b.tag, 10);
        return (Number.isNaN(na) ? 999 : na) - (Number.isNaN(nb) ? 999 : nb);
      });
      edits[editKey] = writeMarcMnemonic([{ leader: rec.leader || '', fields }]).trimEnd();
      details[slotIdx] = { recordIndex: idx, status: 'enriched', source: meta.source, identifier: isbn || doi, added };
    } else {
      details[slotIdx] = { recordIndex: idx, status: 'complete', source: meta.source, identifier: isbn || doi, reason: 'Record already has publisher/pages/abstract/subjects' };
    }
  }

  async function worker() {
    while (cursor < safeIndices.length) {
      const slot = cursor;
      cursor += 1;
      await processOne(slot);
    }
  }

  const concurrency = Math.min(4, Math.max(1, safeIndices.length));
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  return {
    checked: safeIndices.length,
    enrichedCount: Object.keys(edits).length,
    edits,
    details,
  };
}
