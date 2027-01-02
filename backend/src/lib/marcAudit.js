import dns from 'dns/promises';
import http from 'http';
import https from 'https';
import net from 'net';
import ExcelJS from 'exceljs';
import { clipExcelCell } from './csvEncoding.js';
import { computeKohaReadiness, validateRecordsDetailed } from './validate.js';
import { listTags } from './convert.js';
import { writeMarcMnemonic } from './marcMnemonic.js';
import {
  fetchDoabByIdentifier,
  isMeaningfulAbstract,
  lookupBookCoverUrl,
  lookupBookMetadataWaterfall,
  lookupViafAuthorities,
} from './openBookApis.js';
import {
  fetchCrossRefByDoi,
  fetchCrossRefByIsbn,
  fetchDataCiteByDoi,
  fetchEuropePmc,
} from './openScholarlyApis.js';
import { runBoundedPool } from './externalApiClient.js';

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
  if (kohaReadiness.holdingsSummary) {
    const hs = kohaReadiness.holdingsSummary;
    summarySheet.addRow(['Total Koha 952 Items', hs.totalItems]);
    summarySheet.addRow(['Bibs with 952 Holdings', hs.bibsWith952]);
    summarySheet.addRow(['Multi-Item Bibs (2+ copies)', hs.multiItemBibs]);
    summarySheet.addRow(['Items Missing $p Barcode', hs.itemsMissingBarcode]);
    summarySheet.addRow(['Duplicate $p Barcode Collisions', hs.duplicateBarcodesCount]);
  }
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
    issuesSheet.addRow([w.recordIndex + 1, w.tag, clipExcelCell(w.message), w.fixable || 'Manual']);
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
    auditSheet.addRow(
      [i + 1, f001, title.slice(0, 120), isbn.slice(0, 32), has008, hasAuthor, hasSubj, has856, has942c, has952, f.length].map(
        clipExcelCell,
      ),
    );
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
 * SSRF guard: rejects localhost, link-local, RFC1918 private IPs, documentation/benchmark ranges,
 * IPv6 ULA/link-local/multicast/6to4/Teredo/NAT64/mapped ranges, and metadata endpoints
 * so the 856$u link checker can never probe internal VPS services (e.g. co-hosted quiz app).
 */
export function isPrivateOrReservedIp(rawIp) {
  if (!rawIp) return true;
  const ip = String(rawIp).trim().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 192 && parts[1] === 0 && (parts[2] === 0 || parts[2] === 2)) return true; // IETF / TEST-NET-1
    if (parts[0] === 198 && (parts[1] === 18 || parts[1] === 19)) return true; // Benchmark
    if (parts[0] === 198 && parts[1] === 51 && parts[2] === 100) return true; // TEST-NET-2
    if (parts[0] === 203 && parts[1] === 0 && parts[2] === 113) return true; // TEST-NET-3
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true; // CGNAT
    if (parts[0] >= 224) return true; // Multicast & reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    // Loopback, unspecified, IPv4-compatible (::a.b.c.d)
    if (lower === '::1' || lower === '::') return true;
    if (/^::\d+\.\d+\.\d+\.\d+$/.test(lower)) return true;
    // IPv4-mapped IPv6 (::ffff:127.0.0.1 OR ::ffff:7f00:1)
    if (lower.startsWith('::ffff:')) {
      const rest = lower.slice(7);
      if (net.isIPv4(rest)) return isPrivateOrReservedIp(rest);
      const hexParts = rest.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrReservedIp(v4);
        }
      }
      return true;
    }
    // ULA (fc00::/7), Link-local (fe80::/10 = fe80..febf), Multicast (ff00::/8)
    if (/^(fc|fd|ff)[0-9a-f]{2}:/.test(lower) || /^fe[89ab][0-9a-f]:/.test(lower)) return true;
    // 6to4 (2002::/16), Teredo (2001:0::/32), Documentation (2001:db8::/32), NAT64 (64:ff9b::/96)
    if (
      lower.startsWith('2002:') ||
      lower.startsWith('2001:0:') ||
      lower.startsWith('2001::') ||
      lower.startsWith('2001:db8:') ||
      lower.startsWith('64:ff9b:') ||
      lower.startsWith('0064:ff9b:') ||
      lower.startsWith('100::')
    ) {
      return true;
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
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { allowed: false, reason: 'Blocked private host' };
  }
  const ipVersion = net.isIP(host);
  if (ipVersion) {
    if (isPrivateOrReservedIp(host)) return { allowed: false, reason: 'Blocked private IP' };
    return { allowed: true, parsed, pinnedIp: host, family: ipVersion };
  }
  try {
    const addrs = await dns.lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateOrReservedIp(a.address))) {
      return { allowed: false, reason: 'Resolves to private/reserved IP' };
    }
    return {
      allowed: true,
      parsed,
      pinnedIp: addrs[0].address,
      family: addrs[0].family || net.isIP(addrs[0].address) || 4,
    };
  } catch {
    return { allowed: false, reason: 'DNS lookup failed' };
  }
}

function sanitizeNetworkError(err) {
  const code = err?.code || '';
  if (err?.name === 'AbortError' || code === 'ETIMEDOUT' || err?.message === 'TIMEOUT') {
    return 'Timed out';
  }
  if (code === 'ECONNREFUSED') return 'Connection refused';
  if (code === 'ENOTFOUND') return 'Host not found';
  if (code === 'ECONNRESET') return 'Connection reset';
  if (code.startsWith('ERR_TLS') || code.includes('CERT')) return 'TLS certificate error';
  return 'Connection failed';
}

async function probeSingleUrl(url, timeoutMs = 6000) {
  const start = Date.now();
  const MAX_REDIRECTS = 5;

  // Uses DNS-pinned http/https request so TOCTOU DNS rebinding cannot redirect a validated hostname to localhost.
  const doFetchHop = (parsedUrl, method, pinnedIp, family) =>
    new Promise((resolve, reject) => {
      const isHttps = parsedUrl.protocol === 'https:';
      const transport = isHttps ? https : http;
      const bareHost = parsedUrl.hostname.replace(/^\[|\]$/g, '');
      const port = parsedUrl.port ? parseInt(parsedUrl.port, 10) : isHttps ? 443 : 80;
      const reqPath = `${parsedUrl.pathname || '/'}${parsedUrl.search || ''}`;

      let settled = false;
      const done = (fn, arg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(arg);
      };

      const req = transport.request(
        {
          host: bareHost,
          port,
          path: reqPath,
          method,
          servername: isHttps && !net.isIP(bareHost) ? bareHost : undefined,
          lookup: (_h, opts, cb) => {
            if (typeof opts === 'function') return opts(null, pinnedIp, family);
            if (opts && opts.all) return cb(null, [{ address: pinnedIp, family }]);
            return cb(null, pinnedIp, family);
          },
          headers: {
            Host: parsedUrl.host,
            'User-Agent': 'MARC-Workbench-LinkChecker/1.0 (+library-catalog-audit)',
            Accept: '*/*',
            ...(method === 'GET' ? { Range: 'bytes=0-1023' } : {}),
          },
        },
        (res) => {
          const status = res.statusCode || 0;
          const statusText = res.statusMessage || '';
          const location = res.headers.location || '';
          res.resume();
          res.destroy();
          done(resolve, { status, statusText, location });
        },
      );

      const timer = setTimeout(() => {
        req.destroy(Object.assign(new Error('TIMEOUT'), { name: 'AbortError' }));
      }, timeoutMs);

      req.on('error', (err) => done(reject, err));
      req.end();
    });

  const fetchWithSafeRedirects = async (initialUrl, method) => {
    let currentUrl = initialUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const check = await assertPublicHttpUrl(currentUrl);
      if (!check.allowed) {
        return { blocked: true, reason: check.reason, finalUrl: currentUrl };
      }
      const res = await doFetchHop(check.parsed, method, check.pinnedIp, check.family);
      if (res.status >= 300 && res.status < 400) {
        const loc = res.location;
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
    const isTimeout = err?.name === 'AbortError' || err?.message === 'TIMEOUT';
    return {
      status: 0,
      state: isTimeout ? 'timeout' : 'broken',
      finalUrl: url,
      latencyMs: Date.now() - start,
      note: sanitizeNetworkError(err),
    };
  }
}

/**
 * Extracts and probes unique `856$u` links across MARC records with bounded concurrency,
 * SSRF protection, and resumable batch pagination (`offset` + `maxUrls` up to 200 per batch).
 */
export async function checkRecordLinks(records, { maxUrls = 50, offset = 0, concurrency = 6 } = {}) {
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
          if (entry.recordIndices.length < 50 && !entry.recordIndices.includes(idx)) {
            entry.recordIndices.push(idx);
          }
        }
      }
    }
  });

  const allUrls = [...urlMap.values()];
  const safeOffset = Math.max(0, Math.min(allUrls.length, parseInt(String(offset || 0), 10) || 0));
  const safeMax = Math.min(200, Math.max(1, parseInt(String(maxUrls || 50), 10) || 50));
  const toCheck = allUrls.slice(safeOffset, safeOffset + safeMax);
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

  const nextOffset = safeOffset + results.length;
  const summary = {
    totalUniqueUrls: allUrls.length,
    offset: safeOffset,
    checked: results.length,
    nextOffset,
    hasMore: nextOffset < allUrls.length,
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
    if ((f.tag === '856' || f.tag === '952') && Array.isArray(f.subfields)) {
      for (const sf of f.subfields) {
        if (sf.code !== 'u' || !sf.value) continue;
        const m = String(sf.value).match(/doi\.org\/(10\.\d{4,}\/[^\s?#]+)/i);
        if (m) return m[1].replace(/[.),;]+$/, '');
      }
    }
  }
  return '';
}

async function lookupMetadata(isbn, doi, { checkDoab = true } = {}) {
  // 1. Multi-source Book Waterfall (LoC SRU -> Harvard LibraryCloud -> OpenLibrary -> Google Books -> DOAB)
  const bookMeta = await lookupBookMetadataWaterfall(isbn, doi, { checkDoab });

  // 2. Scholarly DOI/ISBN Fallback (CrossRef -> DataCite -> Europe PMC) when DOI present or book waterfall missed fields
  let scholarlyMeta = null;
  const needsScholarly =
    Boolean(doi) ||
    !bookMeta ||
    !bookMeta.abstract ||
    (bookMeta.subjects?.length || 0) === 0 ||
    !bookMeta.publisher;

  if (needsScholarly) {
    if (doi) {
      scholarlyMeta =
        (await fetchCrossRefByDoi(doi)) ||
        (await fetchDataCiteByDoi(doi)) ||
        (await fetchEuropePmc({ doi }));
    }
    if (!scholarlyMeta && isbn) {
      scholarlyMeta = await fetchCrossRefByIsbn(isbn);
    }
  }

  if (!bookMeta && !scholarlyMeta) return null;
  if (!bookMeta) {
    return {
      source: scholarlyMeta.source || 'CrossRef',
      publisher: scholarlyMeta.publisher || '',
      place: scholarlyMeta.place || '',
      year: scholarlyMeta.year || '',
      pages: scholarlyMeta.pages ? `${scholarlyMeta.pages} pages.` : '',
      edition: '',
      lcCall: '',
      dewey: '',
      lccn: '',
      oclc: '',
      toc: '',
      abstract: isMeaningfulAbstract(scholarlyMeta.abstract) ? scholarlyMeta.abstract : '',
      subjects: scholarlyMeta.keywords || [],
      authors: scholarlyMeta.authors || [],
      isOpenAccess: Boolean(scholarlyMeta.isOa),
      openAccessUrl: scholarlyMeta.oaPdfUrl || '',
      license: scholarlyMeta.licenseUri || scholarlyMeta.license || '',
      coverUrl: '',
    };
  }
  if (!scholarlyMeta) return bookMeta;

  const combinedSources = [...new Set([...(bookMeta.sources || [bookMeta.source]), scholarlyMeta.source])];
  const mergedAbstract = isMeaningfulAbstract(bookMeta.abstract)
    ? bookMeta.abstract
    : isMeaningfulAbstract(scholarlyMeta.abstract)
      ? scholarlyMeta.abstract
      : '';
  return {
    ...bookMeta,
    source: combinedSources.join(' + '),
    publisher: bookMeta.publisher || scholarlyMeta.publisher || '',
    place: bookMeta.place || scholarlyMeta.place || '',
    year: bookMeta.year || scholarlyMeta.year || '',
    pages: bookMeta.pages || (scholarlyMeta.pages ? `${scholarlyMeta.pages} pages.` : ''),
    abstract: mergedAbstract,
    subjects: bookMeta.subjects?.length > 0 ? bookMeta.subjects : scholarlyMeta.keywords || [],
    authors: bookMeta.authors?.length > 0 ? bookMeta.authors : scholarlyMeta.authors || [],
    isOpenAccess: bookMeta.isOpenAccess || Boolean(scholarlyMeta.isOa),
    openAccessUrl: bookMeta.openAccessUrl || scholarlyMeta.oaPdfUrl || '',
    license: bookMeta.license || scholarlyMeta.licenseUri || scholarlyMeta.license || '',
  };
}

function sortFields(fields) {
  return fields.sort((a, b) => {
    const na = parseInt(a.tag, 10);
    const nb = parseInt(b.tag, 10);
    return (Number.isNaN(na) ? 999 : na) - (Number.isNaN(nb) ? 999 : nb);
  });
}

function normalizeNameToken(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Guards batch VIAF standardization against overwriting multi-author strings
 * (e.g. "Cetto, Ana María; de la Peña, Luis") or replacing with unrelated headings.
 */
export function isSafeViafPersonalMatch(rawName, hit) {
  const src = String(rawName || '').trim();
  if (!src || !hit?.label || !hit?.uri) return false;
  // Never overwrite multi-author combined strings
  if (/[;|]|\s+and\s+|\s*&\s*/i.test(src)) return false;
  if (hit.nametype && String(hit.nametype).toLowerCase() !== 'personal') return false;

  const surnameRaw = src.includes(',')
    ? src.split(',')[0].trim()
    : src.split(/\s+/).filter(Boolean).pop() || '';
  const surname = normalizeNameToken(surnameRaw).split(/\s+/).pop() || '';
  if (surname.length < 2) return false;

  const hitWords = new Set(normalizeNameToken(hit.label).split(/\s+/).filter(Boolean));
  return hitWords.has(surname);
}

/**
 * Enriches selected MARC records via our full 7+ Open API waterfall:
 *   Library of Congress SRU -> Harvard LibraryCloud -> OpenLibrary (+ Covers) ->
 *   Google Books -> DOAB (OA 506/540) -> CrossRef -> DataCite -> Europe PMC.
 * Never overwrites existing fields. Keys edits by `origIndices[idx]` when provided.
 */
export async function enrichMarcRecords(
  records,
  targetIndices = [0],
  origIndices = null,
  { includeCoverLink = false, coverOnly = false, doabOnly = false, standardizeAuthors = false } = {},
) {
  const safeIndices = [...new Set(targetIndices)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < records.length)
    .slice(0, 50);

  const edits = {};
  const details = new Array(safeIndices.length);

  await runBoundedPool(safeIndices, 4, async (idx, slotIdx) => {
    const editKey = origIndices && origIndices[idx] !== undefined ? origIndices[idx] : idx;
    const rec = records[idx];
    const fields = (rec.fields || []).map((f) =>
      f.value !== undefined ? { ...f } : { ...f, subfields: (f.subfields || []).map((s) => ({ ...s })) },
    );

    // Mode A: Standardize 100/700 authors via VIAF (adds authorized form & $0 VIAF URI)
    if (standardizeAuthors) {
      const added = [];
      for (const f of fields) {
        if ((f.tag !== '100' && f.tag !== '700') || !Array.isArray(f.subfields)) continue;
        if (f.subfields.some((s) => s.code === '0' && /viaf\.org/i.test(s.value))) continue;
        const sfA = f.subfields.find((s) => s.code === 'a');
        if (!sfA?.value) continue;
        // Skip multi-author combined strings safely
        if (/[;|]|\s+and\s+|\s*&\s*/i.test(sfA.value)) continue;
        const hits = await lookupViafAuthorities(sfA.value, 5);
        const safeHit = hits.find((h) => isSafeViafPersonalMatch(sfA.value, h));
        if (safeHit) {
          const hasSubD = f.subfields.some((s) => s.code === 'd' && String(s.value || '').trim());
          // Avoid duplicating birth/death dates when $d already exists
          const cleanLabel = hasSubD
            ? safeHit.label.replace(/,?\s*\d{4}-(?:\d{4})?\.?$/, '').trim()
            : safeHit.label;
          sfA.value = cleanLabel || safeHit.label;
          f.subfields.push({ code: '0', value: safeHit.uri });
          added.push(`${f.tag}$0`);
        }
      }
      if (added.length > 0) {
        edits[editKey] = writeMarcMnemonic([{ leader: rec.leader || '', fields }]).trimEnd();
        details[slotIdx] = { recordIndex: idx, status: 'enriched', source: 'VIAF', added };
      } else {
        details[slotIdx] = { recordIndex: idx, status: 'complete', source: 'VIAF', reason: 'No VIAF author updates needed' };
      }
      return;
    }

    const isbn = extractIsbnFromRecord(rec);
    const doi = extractDoiFromRecord(rec);
    if (!isbn && !doi) {
      details[slotIdx] = { recordIndex: idx, status: 'skipped', reason: 'No ISBN (020) or DOI (024/856) found' };
      return;
    }

    // Mode A2: Cover-link-only lookup (never invokes 7-API metadata waterfall)
    if (coverOnly) {
      if (!isbn) {
        details[slotIdx] = { recordIndex: idx, status: 'skipped', reason: 'No ISBN (020) found for cover lookup' };
        return;
      }
      if (fields.some((f) => f.tag === '856' && f.ind2 === '2')) {
        details[slotIdx] = { recordIndex: idx, status: 'complete', identifier: isbn, reason: 'Cover link (856 42) already exists' };
        return;
      }
      const verifiedCover = await lookupBookCoverUrl(isbn);
      if (verifiedCover?.url) {
        fields.push({
          tag: '856',
          ind1: '4',
          ind2: '2',
          subfields: [
            { code: '3', value: 'Cover image' },
            { code: 'u', value: verifiedCover.url },
          ],
        });
        sortFields(fields);
        edits[editKey] = writeMarcMnemonic([{ leader: rec.leader || '', fields }]).trimEnd();
        details[slotIdx] = { recordIndex: idx, status: 'enriched', source: verifiedCover.source || 'Cover API', identifier: isbn, added: ['856 (cover)'] };
      } else {
        details[slotIdx] = { recordIndex: idx, status: 'not_found', identifier: isbn, reason: 'No cover image found' };
      }
      return;
    }

    // Mode B: Open Access eBook Tagger (DOAB / OAPEN via Unpaywall + CrossRef ISBN->DOI)
    if (doabOnly) {
      const doab = await fetchDoabByIdentifier(isbn, doi);
      if (!doab) {
        details[slotIdx] = { recordIndex: idx, status: 'not_found', identifier: isbn || doi, reason: 'Not verified as Open Access in DOAB / Unpaywall' };
        return;
      }
      const added = [];
      if (!fields.some((f) => f.tag === '506')) {
        fields.push({ tag: '506', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: `Open access (${doab.source || 'DOAB / Unpaywall'})` }] });
        added.push('506');
      }
      if (doab.license && !fields.some((f) => f.tag === '540')) {
        fields.push({ tag: '540', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: doab.license }] });
        added.push('540');
      }
      if (doab.openAccessUrl && !fields.some((f) => f.tag === '856' && f.ind2 !== '2')) {
        fields.push({
          tag: '856',
          ind1: '4',
          ind2: '0',
          subfields: [
            { code: 'u', value: doab.openAccessUrl },
            { code: 'z', value: `Open Access eBook (${doab.source || 'DOAB'})` },
          ],
        });
        added.push('856');
      }
      if (added.length > 0) {
        sortFields(fields);
        edits[editKey] = writeMarcMnemonic([{ leader: rec.leader || '', fields }]).trimEnd();
        details[slotIdx] = { recordIndex: idx, status: 'enriched', source: doab.source || 'DOAB / Unpaywall', identifier: isbn || doi, added };
      } else {
        details[slotIdx] = { recordIndex: idx, status: 'complete', source: doab.source || 'DOAB / Unpaywall', identifier: isbn || doi, reason: 'Already tagged with 506/540/856' };
      }
      return;
    }

    // Mode C: Full 7-API Waterfall Metadata Enrichment (LoC SRU -> Harvard -> OpenLibrary -> Google Books -> DOAB -> CrossRef -> DataCite)
    const meta = await lookupMetadata(isbn, doi, { checkDoab: true });
    if (!meta) {
      // Even when bibliographic metadata isn't found, still honor includeCoverLink if a cover exists
      if (includeCoverLink && isbn && !fields.some((f) => f.tag === '856' && f.ind2 === '2')) {
        const verifiedCover = await lookupBookCoverUrl(isbn);
        if (verifiedCover?.url) {
          fields.push({
            tag: '856',
            ind1: '4',
            ind2: '2',
            subfields: [
              { code: '3', value: 'Cover image' },
              { code: 'u', value: verifiedCover.url },
            ],
          });
          sortFields(fields);
          edits[editKey] = writeMarcMnemonic([{ leader: rec.leader || '', fields }]).trimEnd();
          details[slotIdx] = { recordIndex: idx, status: 'enriched', source: verifiedCover.source || 'Cover API', identifier: isbn, added: ['856 (cover)'] };
          return;
        }
      }
      details[slotIdx] = {
        recordIndex: idx,
        status: 'not_found',
        identifier: isbn || doi,
        reason: 'No match in LoC / Harvard / OpenLibrary / Google Books / CrossRef',
      };
      return;
    }

    const added = [];

    if (meta.lccn && !fields.some((f) => f.tag === '010')) {
      fields.push({ tag: '010', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.lccn }] });
      added.push('010');
    }
    if (meta.oclc && !fields.some((f) => f.tag === '035')) {
      fields.push({ tag: '035', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: `(OCoLC)${meta.oclc}` }] });
      added.push('035');
    }
    if (meta.lcCall && !fields.some((f) => f.tag === '050')) {
      fields.push({ tag: '050', ind1: ' ', ind2: '4', subfields: [{ code: 'a', value: meta.lcCall }] });
      added.push('050');
    }
    if (meta.dewey && !fields.some((f) => f.tag === '082')) {
      fields.push({ tag: '082', ind1: '0', ind2: '4', subfields: [{ code: 'a', value: meta.dewey }] });
      added.push('082');
    }
    if (meta.edition && !fields.some((f) => f.tag === '250')) {
      fields.push({ tag: '250', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.edition }] });
      added.push('250');
    }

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

    if (meta.toc && !fields.some((f) => f.tag === '505')) {
      fields.push({ tag: '505', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: meta.toc.slice(0, 1500) }] });
      added.push('505');
    }

    if (meta.isOpenAccess && !fields.some((f) => f.tag === '506')) {
      const oaLabel = meta.oaSource || (meta.source && /doab|oapen/i.test(meta.source) ? meta.source : 'Open Access verified');
      fields.push({ tag: '506', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: `Open access (${oaLabel})` }] });
      added.push('506');
    }

    if (isMeaningfulAbstract(meta.abstract) && !fields.some((f) => f.tag === '520')) {
      fields.push({ tag: '520', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.abstract.slice(0, 1200) }] });
      added.push('520');
    }

    if (meta.license && !fields.some((f) => f.tag === '540')) {
      fields.push({ tag: '540', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.license }] });
      added.push('540');
    }

    if (meta.subjects?.length > 0 && !fields.some((f) => f.tag === '650' || f.tag === '651')) {
      for (const subj of meta.subjects.slice(0, 6)) {
        fields.push({ tag: '650', ind1: ' ', ind2: '0', subfields: [{ code: 'a', value: subj }] });
      }
      added.push(`650 (×${Math.min(6, meta.subjects.length)})`);
    }

    if (meta.authors?.length > 0 && !fields.some((f) => f.tag === '100' || f.tag === '700')) {
      const hasMain1xx = fields.some((f) => f.tag === '100' || f.tag === '110' || f.tag === '111');
      if (hasMain1xx) {
        for (const co of meta.authors.slice(0, 5)) {
          fields.push({ tag: '700', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: co }] });
        }
        added.push('700');
      } else {
        fields.push({ tag: '100', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: meta.authors[0] }] });
        for (const co of meta.authors.slice(1, 5)) {
          fields.push({ tag: '700', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: co }] });
        }
        added.push('100/700');
      }
    }

    if (meta.openAccessUrl && !fields.some((f) => f.tag === '856' && f.ind2 !== '2')) {
      fields.push({
        tag: '856',
        ind1: '4',
        ind2: '0',
        subfields: [
          { code: 'u', value: meta.openAccessUrl },
          { code: 'z', value: meta.isOpenAccess ? 'Open Access eBook' : 'Electronic resource' },
        ],
      });
      added.push('856');
    }

    if (includeCoverLink && isbn && !fields.some((f) => f.tag === '856' && f.ind2 === '2')) {
      const verifiedCover = await lookupBookCoverUrl(isbn);
      const coverHref = verifiedCover?.url || '';
      if (coverHref) {
        fields.push({
          tag: '856',
          ind1: '4',
          ind2: '2',
          subfields: [
            { code: '3', value: 'Cover image' },
            { code: 'u', value: coverHref },
          ],
        });
        added.push('856 (cover)');
      }
    }

    if (added.length > 0) {
      sortFields(fields);
      edits[editKey] = writeMarcMnemonic([{ leader: rec.leader || '', fields }]).trimEnd();
      details[slotIdx] = { recordIndex: idx, status: 'enriched', source: meta.source, identifier: isbn || doi, added };
    } else {
      details[slotIdx] = {
        recordIndex: idx,
        status: 'complete',
        source: meta.source,
        identifier: isbn || doi,
        reason: 'Record already has all discovered metadata fields',
      };
    }
  });

  return {
    checked: safeIndices.length,
    enrichedCount: Object.keys(edits).length,
    edits,
    details,
  };
}
