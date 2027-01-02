/**
 * Open & Free Scholarly, Repository & Citation APIs (APIs #8–#14):
 *   8. OpenAlex API (250M+ works — abstracts, ORCIDs, topics, OA status, institution search)
 *   9. Unpaywall API (legal OA status, exact Creative Commons dc.rights.uri, legal PDF URLs)
 *  10. CrossRef API (DOI lookup, missing DOI finder by title+author, Retraction/Erratum alerts)
 *  11. ORCID Public API (pull all publications of a faculty member by ORCID iD for NAAC/NIRF/DSpace)
 *  12. DOAJ API (verify Open Access journal status & license by ISSN)
 *  13. DataCite API (fallback for dataset/Zenodo/Figshare/thesis DOIs where CrossRef returns 404)
 *  14. Europe PMC / PubMed & arXiv APIs (PMID/PMCID + MeSH subjects & STEM preprints + PDFs)
 */

import crypto from 'crypto';
import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { sanitizeCsvMatrix } from './csvEncoding.js';
import {
  cachedFetchJson,
  cachedFetchText,
  getPoliteEmail,
  runBoundedPool,
  withOpenAlexParams,
} from './externalApiClient.js';

function cleanDoi(raw) {
  const m = String(raw || '').trim().match(/(10\.\d{4,}\/[^\s?#]+)/i);
  return m ? m[1].replace(/[.),;]+$/, '') : '';
}

function cleanIssn(raw) {
  const m = String(raw || '').toUpperCase().match(/\b(\d{4})-?(\d{3}[\dX])\b/);
  return m ? `${m[1]}-${m[2]}` : '';
}

function stripHtml(raw) {
  return String(raw || '')
    .replace(/<\/?(?:inf|sub|sup|i|b|em|strong|scp|italic|bold)[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function reconstructOpenAlexAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (Number.isInteger(pos) && pos >= 0 && pos < 2500) {
        words[pos] = word;
      }
    }
  }
  return words.filter(Boolean).join(' ').trim();
}

function normalizeOpenAlexWork(w) {
  if (!w) return null;
  const doi = cleanDoi(w.doi || '');
  const authors = (w.authorships || [])
    .map((a) => a.author?.display_name)
    .filter(Boolean);
  const orcids = (w.authorships || [])
    .map((a) => a.author?.orcid)
    .filter(Boolean);
  const journal = w.primary_location?.source?.display_name || '';
  const issn =
    cleanIssn(w.primary_location?.source?.issn_l || '') ||
    cleanIssn(w.primary_location?.source?.issn?.[0] || '');
  const publisher = w.primary_location?.source?.host_organization_name || '';
  const bib = w.biblio || {};
  const pages = [bib.first_page, bib.last_page].filter(Boolean).join('-');
  const keywords = [
    ...(w.keywords || []).map((k) => k.display_name),
    ...(w.topics || []).slice(0, 4).map((t) => t.display_name),
  ]
    .filter(Boolean)
    .slice(0, 8);
  const oaPdfUrl =
    w.best_oa_location?.pdf_url ||
    w.open_access?.oa_url ||
    w.primary_location?.pdf_url ||
    '';

  return {
    source: 'OpenAlex',
    title: stripHtml(w.display_name || w.title || ''),
    authors,
    orcids,
    year: w.publication_year ? String(w.publication_year) : '',
    journal,
    volume: bib.volume || '',
    issue: bib.issue || '',
    pages,
    issn,
    publisher,
    doi,
    type: w.type || 'article',
    abstract: reconstructOpenAlexAbstract(w.abstract_inverted_index),
    keywords: [...new Set(keywords)],
    isOa: Boolean(w.open_access?.is_oa),
    oaStatus: w.open_access?.oa_status || '',
    oaPdfUrl,
    license: w.best_oa_location?.license || '',
    retracted: Boolean(w.is_retracted),
    citedByCount: Number(w.cited_by_count || 0),
  };
}

function buildYearFilter(yearFrom, yearTo) {
  const from = parseInt(String(yearFrom || '').trim(), 10);
  const to = parseInt(String(yearTo || '').trim(), 10);
  const validFrom = Number.isInteger(from) && from >= 1700 && from <= 2100 ? from : null;
  const validTo = Number.isInteger(to) && to >= 1700 && to <= 2100 ? to : null;
  if (validFrom && validTo) {
    const lo = Math.min(validFrom, validTo);
    const hi = Math.max(validFrom, validTo);
    return `publication_year:${lo}-${hi}`;
  }
  if (validFrom) return `publication_year:${validFrom}-2100`;
  if (validTo) return `publication_year:1700-${validTo}`;
  return '';
}

/**
 * Fetches paginated works from OpenAlex using cursor pagination (`per-page=200` per request).
 * Fetches up to 1,000 works in <= 5 fast calls (~3-5 seconds total!).
 */
async function fetchOpenAlexWorksPaged(filterStr, { limit = 25, cursor = '*', cachePrefix = 'oa-paged' } = {}) {
  const target = Math.min(1000, Math.max(1, parseInt(String(limit), 10) || 25));
  let currentCursor = cursor && String(cursor).trim() ? String(cursor).trim() : '*';
  let totalAvailable = 0;
  const works = [];
  let pagesFetched = 0;
  const maxPages = Math.min(6, Math.ceil(target / 200) + 1);

  while (works.length < target && currentCursor && pagesFetched < maxPages) {
    const remaining = target - works.length;
    const perPage = Math.min(200, Math.max(1, remaining));
    const url = withOpenAlexParams(
      `https://api.openalex.org/works?filter=${encodeURIComponent(filterStr)}&sort=publication_year:desc&per-page=${perPage}&cursor=${encodeURIComponent(currentCursor)}`,
    );
    const cacheKey = `${cachePrefix}:${filterStr}:${perPage}:${currentCursor}`;
    const data = await cachedFetchJson(cacheKey, url, { timeoutMs: 9000 });
    if (!data || !Array.isArray(data.results)) break;

    if (pagesFetched === 0 && typeof data.meta?.count === 'number') {
      totalAvailable = data.meta.count;
    }

    const batch = data.results.map(normalizeOpenAlexWork).filter((w) => w?.title);
    works.push(...batch);
    currentCursor = data.meta?.next_cursor || '';
    pagesFetched += 1;
    if (data.results.length < perPage || !currentCursor) break;
  }

  return {
    works: works.slice(0, target),
    totalAvailable: totalAvailable || works.length,
    nextCursor: currentCursor || '',
    hasMore: Boolean(currentCursor) && works.length < totalAvailable,
  };
}

/**
 * Batch-hydrates up to 500 DOIs using OpenAlex pipe-delimited DOI filter (50 DOIs per 1 request!).
 */
async function batchHydrateDoisViaOpenAlex(dois) {
  const cleanList = [...new Set((dois || []).map(cleanDoi).filter(Boolean))];
  const map = new Map();
  if (cleanList.length === 0) return map;

  const chunks = [];
  for (let i = 0; i < cleanList.length; i += 50) {
    chunks.push(cleanList.slice(i, i + 50));
  }

  await runBoundedPool(chunks, 3, async (chunk) => {
    const filterVal = chunk.map((d) => `https://doi.org/${d}`).join('|');
    const url = withOpenAlexParams(
      `https://api.openalex.org/works?filter=doi:${encodeURIComponent(filterVal)}&per-page=50`,
    );
    const chunkHash = crypto.createHash('sha1').update(chunk.join('|')).digest('hex').slice(0, 16);
    const data = await cachedFetchJson(`oa-batch-doi:${chunkHash}`, url, {
      timeoutMs: 8500,
    });
    for (const raw of data?.results || []) {
      const w = normalizeOpenAlexWork(raw);
      if (w?.doi) {
        map.set(w.doi.toLowerCase(), w);
      }
    }
  });

  return map;
}

/**
 * API #8A: OpenAlex lookup by DOI, Landing Page URL, or Title
 */
export async function fetchOpenAlexWork({ doi = '', title = '', url: landingUrl = '' } = {}) {
  const d = cleanDoi(doi);
  if (d) {
    const url = withOpenAlexParams(
      `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(d)}`,
    );
    const data = await cachedFetchJson(`oa-doi:${d.toLowerCase()}`, url, { timeoutMs: 5500 });
    if (data?.id) return normalizeOpenAlexWork(data);
  }
  const cleanUrl = String(landingUrl || '').trim();
  if (/^https?:\/\//i.test(cleanUrl)) {
    const candidates = [cleanUrl, cleanUrl.replace(/\/+$/, '')];
    for (const candidate of [...new Set(candidates)]) {
      const apiUrl = withOpenAlexParams(
        `https://api.openalex.org/works?filter=primary_location.landing_page_url:${encodeURIComponent(candidate)}&per-page=1`,
      );
      const data = await cachedFetchJson(`oa-url:${candidate.toLowerCase()}`, apiUrl, {
        timeoutMs: 6000,
      });
      if (data?.results?.[0]) return normalizeOpenAlexWork(data.results[0]);
    }
    const locUrl = withOpenAlexParams(
      `https://api.openalex.org/works?filter=locations.landing_page_url:${encodeURIComponent(cleanUrl)}&per-page=1`,
    );
    const locData = await cachedFetchJson(`oa-locurl:${cleanUrl.toLowerCase()}`, locUrl, {
      timeoutMs: 6000,
    });
    if (locData?.results?.[0]) return normalizeOpenAlexWork(locData.results[0]);
  }
  const cleanTitle = String(title || '').trim();
  if (cleanTitle.length >= 6) {
    const url = withOpenAlexParams(
      `https://api.openalex.org/works?search=${encodeURIComponent(cleanTitle)}&per-page=1`,
    );
    const data = await cachedFetchJson(`oa-title:${cleanTitle.toLowerCase().slice(0, 80)}`, url, {
      timeoutMs: 5500,
    });
    const hit = data?.results?.[0];
    if (hit) return normalizeOpenAlexWork(hit);
  }
  return null;
}

function normalizeEuropePmcRecord(r, fallbackPmid = '', fallbackDoi = '') {
  if (!r) return null;
  const authors = (r.authorList?.author || [])
    .map((a) => a.fullName || [a.lastName, a.firstName].filter(Boolean).join(', '))
    .filter(Boolean);
  const keywords = [
    ...(r.keywordList?.keyword || []),
    ...(r.meshHeadingList?.meshHeading || []).map((m) => m.descriptorName),
  ]
    .filter(Boolean)
    .slice(0, 8);
  const oaPdfUrl =
    (r.fullTextUrlList?.fullTextUrl || []).find((u) => u.availabilityCode === 'OA')?.url || '';

  return {
    source: 'Europe PMC',
    title: stripHtml(r.title || ''),
    authors,
    year: r.pubYear ? String(r.pubYear) : '',
    journal: r.journalInfo?.journal?.title || r.journalTitle || '',
    volume: r.journalInfo?.volume || '',
    issue: r.journalInfo?.issue || '',
    pages: r.pageInfo || '',
    issn: cleanIssn(r.journalInfo?.journal?.issn || ''),
    publisher: '',
    doi: cleanDoi(r.doi || fallbackDoi),
    pmid: r.pmid || fallbackPmid,
    pmcid: r.pmcid || '',
    type: 'article',
    abstract: stripHtml(r.abstractText || ''),
    keywords: [...new Set(keywords)],
    isOa: r.isOpenAccess === 'Y',
    oaPdfUrl,
    license: '',
    retracted: false,
  };
}

/**
 * Fallback Institution Works Search via free Europe PMC (AFF:"<canonicalName>", no API key, no IP budget!)
 */
async function fetchEuropePmcByInstitution(
  canonicalName,
  { limit = 25, yearFrom = '', yearTo = '', cursor = '*' } = {},
) {
  const cap = Math.min(300, Math.max(1, parseInt(String(limit), 10) || 25));
  const from = parseInt(String(yearFrom || '').trim(), 10);
  const to = parseInt(String(yearTo || '').trim(), 10);
  const lo = Number.isInteger(from) && from >= 1700 && from <= 2100 ? from : null;
  const hi = Number.isInteger(to) && to >= 1700 && to <= 2100 ? to : null;

  const queryParts = [`AFF:"${escapeLuceneTerm(canonicalName)}"`];
  if (lo && hi) queryParts.push(`PUB_YEAR:[${Math.min(lo, hi)} TO ${Math.max(lo, hi)}]`);
  else if (lo) queryParts.push(`PUB_YEAR:[${lo} TO 2100]`);
  else if (hi) queryParts.push(`PUB_YEAR:[1700 TO ${hi}]`);
  const queryStr = queryParts.join(' AND ');

  let cursorMark = cursor && cursor.startsWith('epmc:') ? cursor.slice(5) : '*';
  let totalAvailable = 0;
  const works = [];
  let pages = 0;
  const maxPages = Math.min(4, Math.ceil(cap / 100) + 1);

  while (works.length < cap && cursorMark && pages < maxPages) {
    const pageSize = Math.min(100, Math.max(1, cap - works.length));
    const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(queryStr)}&format=json&resultType=core&pageSize=${pageSize}&sort=P_PDATE_D%20desc&cursorMark=${encodeURIComponent(cursorMark)}`;
    const data = await cachedFetchJson(
      `epmc-inst:${queryStr.toLowerCase()}:${pageSize}:${cursorMark}`,
      url,
      { timeoutMs: 8500 },
    );
    const list = data?.resultList?.result;
    if (!Array.isArray(list) || list.length === 0) break;

    if (pages === 0 && typeof data.hitCount === 'number') {
      totalAvailable = data.hitCount;
    }
    for (const r of list) {
      const w = normalizeEuropePmcRecord(r);
      if (w?.title) works.push(w);
    }
    const nextMark = data.nextCursorMark || '';
    pages += 1;
    if (!nextMark || nextMark === cursorMark || list.length < pageSize) {
      cursorMark = '';
      break;
    }
    cursorMark = nextMark;
  }

  return {
    works: works.slice(0, cap),
    totalAvailable: totalAvailable || works.length,
    nextCursor: cursorMark ? `epmc:${cursorMark}` : '',
    hasMore: Boolean(cursorMark) && works.length < totalAvailable,
  };
}

/**
 * Secondary Fallback Institution Works Search via CrossRef ROR filter (filter=ror-id:..., free & no key!)
 */
async function fetchCrossRefByRorId(
  rorId,
  { limit = 25, yearFrom = '', yearTo = '', cursor = '' } = {},
) {
  if (!rorId) return { works: [], totalAvailable: 0, nextCursor: '', hasMore: false };
  const cap = Math.min(100, Math.max(1, parseInt(String(limit), 10) || 25));
  const offset =
    cursor && cursor.startsWith('cr:') ? Math.max(0, parseInt(cursor.slice(3), 10) || 0) : 0;

  const from = parseInt(String(yearFrom || '').trim(), 10);
  const to = parseInt(String(yearTo || '').trim(), 10);
  const filters = [`ror-id:${rorId}`];
  if (Number.isInteger(from) && from >= 1700 && from <= 2100) filters.push(`from-pub-date:${from}-01-01`);
  if (Number.isInteger(to) && to >= 1700 && to <= 2100) filters.push(`until-pub-date:${to}-12-31`);

  const filterStr = filters.join(',');
  const url = `https://api.crossref.org/works?filter=${encodeURIComponent(filterStr)}&sort=published&order=desc&rows=${cap}&offset=${offset}`;
  const data = await cachedFetchJson(`cr-ror:${filterStr}:${cap}:${offset}`, url, {
    timeoutMs: 8500,
  });
  const items = Array.isArray(data?.message?.items) ? data.message.items : [];
  const totalAvailable = Number(data?.message?.['total-results'] || items.length);
  const works = items.map(parseCrossRefWork).filter((w) => w?.title);
  const nextOffset = offset + items.length;
  const hasMore = items.length === cap && nextOffset < totalAvailable;

  return {
    works,
    totalAvailable,
    nextCursor: hasMore ? `cr:${nextOffset}` : '',
    hasMore,
  };
}

/**
 * API #8B: OpenAlex Institution Works Search (+ automatic ROR v2 -> Europe PMC -> CrossRef ROR fallback!)
 * Supports up to 1,000 works/call + year range + cursor pagination even when OpenAlex hits shared-IP 429.
 */
export async function fetchOpenAlexByInstitution(query, optsOrLimit = 25) {
  const clean = String(query || '').trim();
  if (!clean) return { institution: '', totalAvailable: 0, nextCursor: '', hasMore: false, works: [] };

  const opts =
    typeof optsOrLimit === 'object' && optsOrLimit !== null
      ? optsOrLimit
      : { limit: optsOrLimit };
  const cap = Math.min(1000, Math.max(1, parseInt(String(opts.limit || 25), 10) || 25));
  const rawCursor = String(opts.cursor || '*').trim();

  // Direct continuation on Europe PMC or CrossRef fallback cursor
  if (rawCursor.startsWith('epmc:') || rawCursor.startsWith('cr:')) {
    const rorInst = await resolveInstitutionViaRor(clean);
    const canonicalName = rorInst?.name || clean;
    if (rawCursor.startsWith('epmc:')) {
      const epmc = await fetchEuropePmcByInstitution(canonicalName, {
        limit: cap,
        yearFrom: opts.yearFrom,
        yearTo: opts.yearTo,
        cursor: rawCursor,
      });
      return {
        institution: `${canonicalName} (via Europe PMC)`,
        institutionId: rorInst?.rorId || '',
        totalAvailable: epmc.totalAvailable,
        nextCursor: epmc.nextCursor,
        hasMore: epmc.hasMore,
        works: epmc.works,
      };
    }
    const cr = await fetchCrossRefByRorId(rorInst?.rorId || '', {
      limit: cap,
      yearFrom: opts.yearFrom,
      yearTo: opts.yearTo,
      cursor: rawCursor,
    });
    return {
      institution: `${canonicalName} (via CrossRef ROR)`,
      institutionId: rorInst?.rorId || '',
      totalAvailable: cr.totalAvailable,
      nextCursor: cr.nextCursor,
      hasMore: cr.hasMore,
      works: cr.works,
    };
  }

  // Primary: OpenAlex (fastest, widest coverage across all disciplines)
  const instUrl = withOpenAlexParams(
    `https://api.openalex.org/institutions?search=${encodeURIComponent(clean)}&per-page=1`,
  );
  const instData = await cachedFetchJson(`oa-inst:${clean.toLowerCase()}`, instUrl, {
    timeoutMs: 5500,
  });
  const inst = instData?.results?.[0];
  if (inst?.id) {
    const instId = inst.id.split('/').pop();
    const yearFilter = buildYearFilter(opts.yearFrom, opts.yearTo);
    const filterStr = [`authorships.institutions.id:${instId}`, yearFilter].filter(Boolean).join(',');

    const paged = await fetchOpenAlexWorksPaged(filterStr, {
      limit: cap,
      cursor: rawCursor || '*',
      cachePrefix: 'oa-inst-works',
    });

    if (paged.works.length > 0) {
      return {
        institution: inst.display_name || clean,
        institutionId: instId,
        totalAvailable: paged.totalAvailable,
        nextCursor: paged.nextCursor,
        hasMore: paged.hasMore,
        works: paged.works,
      };
    }
  }

  // Automatic Fallback when OpenAlex is rate-limited (429) or misses an institution:
  // ROR v2 canonical name + ROR ID -> Europe PMC -> CrossRef ROR
  const rorInst = await resolveInstitutionViaRor(clean);
  const canonicalName = rorInst?.name || clean;

  const epmc = await fetchEuropePmcByInstitution(canonicalName, {
    limit: cap,
    yearFrom: opts.yearFrom,
    yearTo: opts.yearTo,
    cursor: '*',
  });
  if (epmc.works.length > 0) {
    return {
      institution: `${canonicalName} (via Europe PMC)`,
      institutionId: rorInst?.rorId || '',
      totalAvailable: epmc.totalAvailable,
      nextCursor: epmc.nextCursor,
      hasMore: epmc.hasMore,
      works: epmc.works,
    };
  }

  if (rorInst?.rorId) {
    const cr = await fetchCrossRefByRorId(rorInst.rorId, {
      limit: cap,
      yearFrom: opts.yearFrom,
      yearTo: opts.yearTo,
      cursor: '',
    });
    if (cr.works.length > 0) {
      return {
        institution: `${canonicalName} (via CrossRef ROR)`,
        institutionId: rorInst.rorId,
        totalAvailable: cr.totalAvailable,
        nextCursor: cr.nextCursor,
        hasMore: cr.hasMore,
        works: cr.works,
      };
    }
  }

  return { institution: canonicalName, totalAvailable: 0, nextCursor: '', hasMore: false, works: [] };
}

function escapeLuceneTerm(raw) {
  return String(raw || '')
    .replace(/["\\:*?()[\]{}!^~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds ordered ORCID Lucene name clauses handling initials ("B S Murty", "B.S. Murty"),
 * comma-inverted names ("Murty, B. S."), surname-first initials ("Murty B S"),
 * and full names whose ORCID profile stores initials ("Budaraju Srinivasa Murty" -> "BS Murty").
 */
export function buildOrcidAuthorQueries(rawName) {
  const cleaned = String(rawName || '')
    .replace(/^(?:dr|prof|professor|mr|ms|mrs|shri)\.?\s+/i, '')
    .trim();
  if (!cleaned) return { family: '', nameClauses: [] };

  let family = '';
  let givenTokens = [];

  if (cleaned.includes(',')) {
    const [left, ...rest] = cleaned.split(',');
    const leftTokens = left.replace(/\./g, ' ').trim().split(/\s+/).filter(Boolean);
    const rightTokens = rest.join(' ').replace(/\./g, ' ').trim().split(/\s+/).filter(Boolean);
    family = escapeLuceneTerm(leftTokens[leftTokens.length - 1] || '');
    givenTokens = rightTokens.map(escapeLuceneTerm).filter(Boolean);
  } else {
    const tokens = cleaned
      .replace(/\./g, ' ')
      .split(/\s+/)
      .map(escapeLuceneTerm)
      .filter(Boolean);
    if (tokens.length === 1) {
      family = tokens[0];
    } else if (tokens.length >= 2) {
      // Handle South Indian surname-first initials without comma (e.g. "Murty B S")
      const lastTok = tokens[tokens.length - 1];
      const firstTok = tokens[0];
      if (lastTok.length <= 2 && firstTok.length >= 3 && tokens.slice(1).every((t) => t.length <= 2)) {
        family = firstTok;
        givenTokens = tokens.slice(1);
      } else {
        family = tokens[tokens.length - 1];
        givenTokens = tokens.slice(0, -1);
      }
    }
  }

  const nameClauses = [];
  if (family && givenTokens.length > 0) {
    const firstGiven = givenTokens[0];
    const joinedInitials = givenTokens.map((t) => t[0]).join('');
    const isInitial = firstGiven.length <= 2;

    if (isInitial) {
      // Matches "BS", "B. S.", "B", "Budaraju", etc.
      const prefix = firstGiven.replace(/[^A-Za-z0-9]/g, '');
      if (joinedInitials.length >= 2) {
        nameClauses.push(
          `(given-names:"${joinedInitials}" OR given-names:${prefix}*) AND family-name:"${family}"`,
        );
      } else if (prefix) {
        nameClauses.push(`given-names:${prefix}* AND family-name:"${family}"`);
      }
    } else {
      nameClauses.push(`given-names:"${firstGiven}" AND family-name:"${family}"`);
      const initialPrefix = firstGiven[0].replace(/[^A-Za-z0-9]/g, '');
      if (joinedInitials.length >= 2) {
        nameClauses.push(
          `(given-names:"${joinedInitials}" OR given-names:${initialPrefix}*) AND family-name:"${family}"`,
        );
      } else if (initialPrefix) {
        nameClauses.push(`given-names:${initialPrefix}* AND family-name:"${family}"`);
      }
    }
  } else if (family) {
    nameClauses.push(`(family-name:"${family}" OR given-names:"${family}")`);
  }

  return { family, nameClauses: [...new Set(nameClauses)] };
}

/**
 * Resolves an institution abbreviation/name (e.g. "IIT Hyderabad") to its canonical name via free ROR v2 API.
 */
async function resolveInstitutionViaRor(query) {
  const clean = String(query || '').trim();
  if (clean.length < 2) return null;
  const url = `https://api.ror.org/v2/organizations?query=${encodeURIComponent(clean)}`;
  const data = await cachedFetchJson(`ror-org:${clean.toLowerCase()}`, url, { timeoutMs: 5500 });
  const top = data?.items?.[0];
  if (!top) return null;
  const displayName =
    top.names?.find((n) => Array.isArray(n.types) && n.types.includes('ror_display'))?.value ||
    top.names?.[0]?.value ||
    clean;
  const country = top.locations?.[0]?.geonames_details?.country_code || '';
  return {
    rorId: String(top.id || '').trim(),
    name: String(displayName).trim(),
    country: String(country).trim(),
  };
}

/**
 * Fallback Faculty Disambiguation via free ROR v2 + ORCID Expanded Search (no API key, no IP budget!).
 * Enriches candidate cards with live public works counts so active faculty appear at the top.
 */
async function searchOrcidExpandedAuthors(cleanName, cleanInst, cap) {
  let rorInst = null;
  if (cleanInst.length >= 2) {
    rorInst = await resolveInstitutionViaRor(cleanInst);
  }
  const institutionMatched = rorInst?.name || cleanInst || '';

  const { family, nameClauses } = buildOrcidAuthorQueries(cleanName);
  if (nameClauses.length === 0) {
    return {
      provider: 'ORCID',
      institutionMatched,
      institutionFilterApplied: false,
      authors: [],
    };
  }

  const fetchRows = Math.min(14, Math.max(cap + 4, 10));
  const queryOrcid = async (q) => {
    const url = `https://pub.orcid.org/v3.0/expanded-search/?q=${encodeURIComponent(q)}&rows=${fetchRows}`;
    const data = await cachedFetchJson(`orcid-exp:${q.toLowerCase()}:${fetchRows}`, url, {
      timeoutMs: 6500,
      headers: { Accept: 'application/json' },
    });
    return Array.isArray(data?.['expanded-result']) ? data['expanded-result'] : [];
  };

  let rows = [];
  let institutionFilterApplied = false;

  if (cleanInst.length >= 2) {
    const orgTerms = [...new Set([rorInst?.name, cleanInst].map(escapeLuceneTerm).filter(Boolean))];
    const orgClause =
      orgTerms.length === 1
        ? `affiliation-org-name:"${orgTerms[0]}"`
        : `(${orgTerms.map((t) => `affiliation-org-name:"${t}"`).join(' OR ')})`;

    for (const nc of nameClauses) {
      const hit = await queryOrcid(`${nc} AND ${orgClause}`);
      if (hit.length > 0) {
        rows = hit;
        institutionFilterApplied = true;
        break;
      }
    }

    // Last org-scoped fallback: family name at the exact institution (handles credit-name / missing given-name)
    if (rows.length === 0 && family) {
      const hit = await queryOrcid(`(family-name:"${family}" OR given-names:"${family}") AND ${orgClause}`);
      if (hit.length > 0) {
        rows = hit;
        institutionFilterApplied = true;
      }
    }
  }

  if (rows.length === 0) {
    for (const nc of nameClauses) {
      const hit = await queryOrcid(nc);
      if (hit.length > 0) {
        rows = hit;
        break;
      }
    }
  }

  if (rows.length === 0) {
    return {
      provider: 'ORCID',
      institutionMatched,
      institutionFilterApplied: false,
      authors: [],
    };
  }

  const instNeedle = (rorInst?.name || cleanInst || '').toLowerCase();
  const enriched = await runBoundedPool(rows.slice(0, fetchRows), 4, async (row) => {
    const orcidId = String(row['orcid-id'] || '').trim().toUpperCase();
    if (!orcidId) return null;
    const given = String(row['given-names'] || '').trim();
    const family = String(row['family-names'] || '').trim();
    const fullName = [given, family].filter(Boolean).join(' ').trim() || orcidId;
    const instList = Array.isArray(row['institution-name'])
      ? row['institution-name'].map((s) => String(s || '').trim()).filter(Boolean)
      : [];
    const matchedInst =
      (instNeedle && instList.find((i) => i.toLowerCase().includes(instNeedle))) ||
      instList[0] ||
      '';

    // Pull lightweight public works summary (also warms orcid:<id> cache for instant Step 2 Fetch!)
    const worksData = await cachedFetchJson(
      `orcid:${orcidId}`,
      `https://pub.orcid.org/v3.0/${encodeURIComponent(orcidId)}/works`,
      { timeoutMs: 5000, headers: { Accept: 'application/orcid+json' } },
    );
    const worksCount = Array.isArray(worksData?.group) ? worksData.group.length : 0;

    return {
      id: `orcid:${orcidId}`,
      name: fullName,
      orcid: orcidId,
      worksCount,
      citedByCount: 0,
      institution: matchedInst,
      country: institutionFilterApplied && rorInst?.country ? rorInst.country : '',
      researchArea: instList.length > 1 ? `Also affiliated: ${instList.filter((i) => i !== matchedInst).slice(0, 2).join(', ')}` : '',
      source: 'ORCID',
    };
  });

  const sorted = enriched
    .filter(Boolean)
    .sort((a, b) => b.worksCount - a.worksCount)
    .slice(0, cap);

  return {
    provider: 'ORCID',
    institutionMatched,
    institutionFilterApplied,
    authors: sorted,
  };
}

/**
 * API #8C: OpenAlex (+ automatic ROR/ORCID fallback) Faculty Disambiguation Search
 * Returns top 8 matching researcher profiles with Institution, Works Count, Citations, ORCID,
 * and Research Area so librarians verify the exact faculty member before pulling papers.
 */
export async function searchOpenAlexAuthors(nameQuery, institutionQuery = '', limit = 8) {
  const cleanName = String(nameQuery || '').trim();
  if (cleanName.length < 2) {
    return { provider: 'OpenAlex', institutionMatched: '', institutionFilterApplied: false, authors: [] };
  }
  const cap = Math.min(12, Math.max(1, parseInt(String(limit), 10) || 8));
  const cleanInst = String(institutionQuery || '').trim();

  let instId = '';
  let institutionMatched = '';
  if (cleanInst.length >= 2) {
    const instUrl = withOpenAlexParams(
      `https://api.openalex.org/institutions?search=${encodeURIComponent(cleanInst)}&per-page=1`,
    );
    const instData = await cachedFetchJson(`oa-inst:${cleanInst.toLowerCase()}`, instUrl, {
      timeoutMs: 5500,
    });
    const inst = instData?.results?.[0];
    if (inst?.id) {
      instId = inst.id.split('/').pop();
      institutionMatched = inst.display_name || cleanInst;
    }
  }

  const mapAuthor = (a) => {
    const id = String(a.id || '').split('/').pop() || '';
    const lastInst = a.last_known_institutions?.[0] || a.affiliations?.[0]?.institution || null;
    const topics = (a.topics || [])
      .slice(0, 2)
      .map((t) => t?.display_name)
      .filter(Boolean)
      .join(' · ');
    return {
      id,
      name: String(a.display_name || '').trim(),
      orcid: String(a.orcid || '')
        .replace(/^https?:\/\/orcid\.org\//i, '')
        .trim(),
      worksCount: Number(a.works_count || 0),
      citedByCount: Number(a.cited_by_count || 0),
      institution: String(lastInst?.display_name || '').trim(),
      country: String(lastInst?.country_code || '').trim(),
      researchArea: topics,
      source: 'OpenAlex',
    };
  };

  let results = [];
  let institutionFilterApplied = false;

  if (instId) {
    const filteredUrl = withOpenAlexParams(
      `https://api.openalex.org/authors?search=${encodeURIComponent(cleanName)}&filter=affiliations.institution.id:${encodeURIComponent(instId)}&sort=works_count:desc&per-page=${cap}`,
    );
    const filteredData = await cachedFetchJson(
      `oa-author-search:${cleanName.toLowerCase()}:inst:${instId}:${cap}`,
      filteredUrl,
      { timeoutMs: 6500 },
    );
    if (Array.isArray(filteredData?.results) && filteredData.results.length > 0) {
      results = filteredData.results;
      institutionFilterApplied = true;
    }
  }

  if (results.length === 0) {
    const broadUrl = withOpenAlexParams(
      `https://api.openalex.org/authors?search=${encodeURIComponent(cleanName)}&sort=works_count:desc&per-page=${cap}`,
    );
    const broadData = await cachedFetchJson(
      `oa-author-search:${cleanName.toLowerCase()}:all:${cap}`,
      broadUrl,
      { timeoutMs: 6500 },
    );
    results = Array.isArray(broadData?.results) ? broadData.results : [];
  }

  const openAlexAuthors = results.map(mapAuthor).filter((a) => a.id && a.name);
  if (openAlexAuthors.length > 0) {
    return {
      provider: 'OpenAlex',
      institutionMatched,
      institutionFilterApplied,
      authors: openAlexAuthors,
    };
  }

  // Automatic Fallback: free ROR v2 + ORCID Expanded Search (works even if OpenAlex hits shared-IP 429)
  return searchOrcidExpandedAuthors(cleanName, cleanInst, cap);
}

/**
 * API #8D: OpenAlex (+ verified ORCID ID) Faculty Works Fetch
 * Supports exact OpenAlex Author ID ("A50..."), verified ORCID picker ID ("orcid:0000-..."),
 * and direct name search fallback.
 */
export async function fetchOpenAlexByAuthor(query, optsOrLimit = 100) {
  const clean = String(query || '').trim();
  if (!clean) return { authorName: '', totalAvailable: 0, nextCursor: '', hasMore: false, works: [] };

  const opts =
    typeof optsOrLimit === 'object' && optsOrLimit !== null
      ? optsOrLimit
      : { limit: optsOrLimit };
  const cap = Math.min(500, Math.max(1, parseInt(String(opts.limit || 100), 10) || 100));

  // Verified ORCID candidate from ROR + ORCID fallback picker
  const orcidPick = clean.match(/^orcid:(\d{4}-\d{4}-\d{4}-\d{3}[\dX])$/i);
  if (orcidPick) {
    const orcidId = orcidPick[1].toUpperCase();
    const orcidRes = await fetchOrcidWorks(orcidId, {
      limit: cap,
      yearFrom: opts.yearFrom,
      yearTo: opts.yearTo,
      cursor: opts.cursor,
      authorLabel: opts.authorLabel,
    });
    return {
      authorName: String(opts.authorLabel || '').trim() || orcidRes.personName || `ORCID ${orcidId}`,
      authorId: `orcid:${orcidId}`,
      orcid: orcidId,
      totalAvailable: orcidRes.totalAvailable,
      nextCursor: orcidRes.nextCursor,
      hasMore: orcidRes.hasMore,
      works: orcidRes.works,
    };
  }

  let authorId = '';
  let authorName = String(opts.authorLabel || '').trim();
  let orcid = '';

  const exactIdMatch = clean.match(/^(?:https?:\/\/openalex\.org\/)?(A\d+)$/i);
  if (exactIdMatch) {
    authorId = exactIdMatch[1].toUpperCase();
    if (!authorName) {
      const profileUrl = withOpenAlexParams(
        `https://api.openalex.org/authors/${encodeURIComponent(authorId)}`,
      );
      const profile = await cachedFetchJson(`oa-author-id:${authorId}`, profileUrl, { timeoutMs: 5500 });
      authorName = profile?.display_name || authorId;
      orcid = profile?.orcid || '';
    }
  } else {
    const authorUrl = withOpenAlexParams(
      `https://api.openalex.org/authors?search=${encodeURIComponent(clean)}&per-page=1`,
    );
    const authorData = await cachedFetchJson(`oa-author:${clean.toLowerCase()}`, authorUrl, {
      timeoutMs: 6000,
    });
    const author = authorData?.results?.[0];
    if (!author?.id) {
      return { authorName: '', totalAvailable: 0, nextCursor: '', hasMore: false, works: [] };
    }
    authorId = author.id.split('/').pop();
    authorName = author.display_name || clean;
    orcid = author.orcid || '';
  }

  const yearFilter = buildYearFilter(opts.yearFrom, opts.yearTo);
  const filterStr = [`authorships.author.id:${authorId}`, yearFilter].filter(Boolean).join(',');
  const paged = await fetchOpenAlexWorksPaged(filterStr, {
    limit: cap,
    cursor: opts.cursor || '*',
    cachePrefix: 'oa-author-works',
  });

  return {
    authorName: authorName || clean,
    authorId,
    orcid,
    totalAvailable: paged.totalAvailable,
    nextCursor: paged.nextCursor,
    hasMore: paged.hasMore,
    works: paged.works,
  };
}

/**
 * API #9: Unpaywall API (Legal Open Access status, CC dc.rights.uri, direct legal PDF URL)
 */
export async function fetchUnpaywallByDoi(doi) {
  const d = cleanDoi(doi);
  if (!d) return null;
  const email = encodeURIComponent(getPoliteEmail());
  const url = `https://api.unpaywall.org/v2/${encodeURIComponent(d)}?email=${email}`;
  const data = await cachedFetchJson(`unpaywall:${d.toLowerCase()}`, url, { timeoutMs: 5000 });
  if (!data) return null;

  const best = data.best_oa_location || {};
  const licenseCode = best.license || '';
  const licenseUri = licenseCode
    ? licenseCode.startsWith('http')
      ? licenseCode
      : `https://creativecommons.org/licenses/${licenseCode.replace(/^cc-/i, '')}/4.0/`
    : '';
  const isDoab = /doabooks\.org|oapen/i.test(
    `${best.pmh_id || ''} ${best.repository_institution || ''} ${best.url || ''}`,
  );

  return {
    source: 'Unpaywall',
    isOa: Boolean(data.is_oa),
    isDoab,
    repository: String(best.repository_institution || '').trim(),
    oaStatus: data.oa_status || 'closed',
    license: licenseCode,
    licenseUri,
    pdfUrl: best.url_for_pdf || best.url || '',
  };
}

function parseCrossRefWork(msg) {
  if (!msg) return null;
  const year = String(
    msg.published?.['date-parts']?.[0]?.[0] ||
      msg['published-print']?.['date-parts']?.[0]?.[0] ||
      msg['published-online']?.['date-parts']?.[0]?.[0] ||
      msg.issued?.['date-parts']?.[0]?.[0] ||
      '',
  );
  const rel = msg.relation || {};
  const updateTo = Array.isArray(msg['update-to']) ? msg['update-to'] : [];
  const isRetracted =
    Boolean(rel['is-retracted-by']) ||
    updateTo.some((u) => /retract/i.test(String(u.type || u.label || ''))) ||
    /retracted/i.test(String(msg.title?.[0] || ''));

  const licenseUri =
    (msg.license || []).find((l) => /creativecommons\.org/i.test(l.URL || ''))?.URL ||
    msg.license?.[0]?.URL ||
    '';

  return {
    source: 'CrossRef',
    title: stripHtml(msg.title?.[0] || ''),
    authors: (msg.author || [])
      .map((a) => [a.family, a.given].filter(Boolean).join(', '))
      .filter(Boolean),
    year,
    journal: msg['container-title']?.[0] || '',
    volume: msg.volume || '',
    issue: msg.issue || '',
    pages: msg.page || '',
    issn: cleanIssn(msg.ISSN?.[0] || ''),
    publisher: msg.publisher || '',
    place: msg['publisher-location'] || '',
    doi: cleanDoi(msg.DOI || ''),
    type: msg.type || 'article',
    abstract: stripHtml(msg.abstract || ''),
    keywords: (msg.subject || []).slice(0, 6),
    licenseUri,
    retracted: isRetracted,
  };
}

/**
 * API #10: CrossRef REST API (DOI lookup, Missing DOI Finder by Title, Retraction Alert)
 */
export async function fetchCrossRefByDoi(doi) {
  const d = cleanDoi(doi);
  if (!d) return null;
  const url = `https://api.crossref.org/works/${encodeURIComponent(d)}`;
  const data = await cachedFetchJson(`cr-doi:${d.toLowerCase()}`, url, { timeoutMs: 5500 });
  return parseCrossRefWork(data?.message);
}

export async function fetchCrossRefByIsbn(isbn) {
  const clean = String(isbn || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if (!clean) return null;
  const url = `https://api.crossref.org/works?filter=isbn:${encodeURIComponent(clean)}&rows=1`;
  const data = await cachedFetchJson(`cr-isbn:${clean}`, url, { timeoutMs: 5500 });
  return parseCrossRefWork(data?.message?.items?.[0]);
}

export async function findDoiByTitleCrossRef(title, author = '', year = '') {
  const cleanTitle = String(title || '').trim();
  if (cleanTitle.length < 8) return null;
  const queryParts = [cleanTitle, author ? String(author).split(/[;,|]/)[0] : '', year]
    .filter(Boolean)
    .join(' ');
  const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(queryParts)}&rows=1`;
  const data = await cachedFetchJson(`cr-find:${queryParts.toLowerCase().slice(0, 90)}`, url, {
    timeoutMs: 5500,
  });
  const top = data?.message?.items?.[0];
  if (!top || !top.DOI) return null;

  // Guard against false positives: require strong title word overlap (>= 60%)
  const normalizeWords = (s) =>
    new Set(
      String(s || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2),
    );
  const srcWords = normalizeWords(cleanTitle);
  const hitWords = normalizeWords(top.title?.[0] || '');
  if (srcWords.size === 0 || hitWords.size === 0) return null;
  let shared = 0;
  for (const w of srcWords) {
    if (hitWords.has(w)) shared += 1;
  }
  const overlap = shared / Math.max(srcWords.size, hitWords.size);
  if (overlap < 0.6) return null;

  return parseCrossRefWork(top);
}

async function fetchOrcidPersonName(orcid) {
  const url = `https://pub.orcid.org/v3.0/${encodeURIComponent(orcid)}/person`;
  const data = await cachedFetchJson(`orcid-person:${orcid}`, url, {
    timeoutMs: 4500,
    headers: { Accept: 'application/orcid+json' },
  });
  const nameObj = data?.name;
  if (!nameObj) return '';
  const credit = String(nameObj['credit-name']?.value || '').trim();
  if (credit) return credit;
  const given = String(nameObj['given-names']?.value || '').trim();
  const family = String(nameObj['family-name']?.value || '').trim();
  return family && given ? `${family}, ${given}` : [given, family].filter(Boolean).join(' ').trim();
}

/**
 * API #11: ORCID Public API + OpenAlex ORCID Fallback + Full Batch DOI Hydration
 */
export async function fetchOrcidWorks(rawOrcid, optsOrLimit = 100) {
  const clean = String(rawOrcid || '')
    .trim()
    .replace(/^https?:\/\/orcid\.org\//i, '')
    .toUpperCase();
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(clean)) {
    const err = new Error('Invalid ORCID iD format. Expected 0000-0002-1825-0097.');
    err.status = 400;
    throw err;
  }

  const opts =
    typeof optsOrLimit === 'object' && optsOrLimit !== null
      ? optsOrLimit
      : { limit: optsOrLimit };
  const cap = Math.min(500, Math.max(1, parseInt(String(opts.limit || 100), 10) || 100));
  const yearFromNum = parseInt(String(opts.yearFrom || '').trim(), 10) || null;
  const yearToNum = parseInt(String(opts.yearTo || '').trim(), 10) || null;

  const url = `https://pub.orcid.org/v3.0/${encodeURIComponent(clean)}/works`;
  const data = await cachedFetchJson(`orcid:${clean}`, url, {
    timeoutMs: 7000,
    headers: { Accept: 'application/orcid+json' },
  });

  const allGroups = Array.isArray(data?.group) ? data.group : [];
  let rawSummaries = allGroups
    .map((g) => g['work-summary']?.[0])
    .filter(Boolean)
    .map((summary) => {
      const extIds = summary['external-ids']?.['external-id'] || [];
      const doiId = extIds.find((e) => String(e['external-id-type']).toLowerCase() === 'doi');
      return {
        title: stripHtml(summary.title?.title?.value || ''),
        year: summary['publication-date']?.year?.value || '',
        journal: stripHtml(summary['journal-title']?.value || ''),
        doi: cleanDoi(doiId?.['external-id-value'] || ''),
        type: summary.type || 'article',
      };
    });

  // Apply year filter if provided
  if (yearFromNum || yearToNum) {
    rawSummaries = rawSummaries.filter((s) => {
      const y = parseInt(s.year, 10);
      if (!y) return false;
      if (yearFromNum && y < yearFromNum) return false;
      if (yearToNum && y > yearToNum) return false;
      return true;
    });
  }

  // Fallback to OpenAlex authorships.author.orcid when ORCID public works are empty/private
  if (rawSummaries.length === 0) {
    const yearFilter = buildYearFilter(opts.yearFrom, opts.yearTo);
    const filterStr = [`authorships.author.orcid:https://orcid.org/${clean}`, yearFilter]
      .filter(Boolean)
      .join(',');
    const oaFallback = await fetchOpenAlexWorksPaged(filterStr, {
      limit: cap,
      cursor: opts.cursor || '*',
      cachePrefix: 'oa-orcid-works',
    });
    return {
      orcid: clean,
      totalAvailable: oaFallback.totalAvailable,
      nextCursor: oaFallback.nextCursor,
      hasMore: oaFallback.hasMore,
      sourceUsed: oaFallback.works.length > 0 ? 'OpenAlex (ORCID fallback)' : 'ORCID',
      works: oaFallback.works,
    };
  }

  const totalAvailable = rawSummaries.length;
  const startOffset =
    opts.cursor && /^\d+$/.test(String(opts.cursor).trim())
      ? Math.max(0, parseInt(String(opts.cursor).trim(), 10))
      : 0;
  const sliced = rawSummaries.slice(startOffset, startOffset + cap);
  const nextOffset = startOffset + sliced.length;
  const hasMoreOrcid = nextOffset < totalAvailable;

  // Batch-hydrate all DOIs via OpenAlex (50 DOIs per 1 request — 15x faster than per-DOI lookups!)
  const doisToHydrate = sliced.map((s) => s.doi).filter(Boolean);
  const [oaMap, personName] = await Promise.all([
    batchHydrateDoisViaOpenAlex(doisToHydrate),
    opts.authorLabel ? Promise.resolve(String(opts.authorLabel).trim()) : fetchOrcidPersonName(clean),
  ]);

  // Fallback CrossRef/DataCite for ALL DOIs missed by OpenAlex (up to 100/batch, concurrency 5 — prevents blank authors when OA hits 429!)
  const missedDois = [...new Set(doisToHydrate.filter((d) => !oaMap.has(d.toLowerCase())))].slice(0, 100);
  const fallbackMap = new Map();
  if (missedDois.length > 0) {
    await runBoundedPool(missedDois, 5, async (doi) => {
      const resolved = (await fetchCrossRefByDoi(doi)) || (await fetchDataCiteByDoi(doi));
      if (resolved) fallbackMap.set(doi.toLowerCase(), resolved);
    });
  }

  const fallbackAuthorName = String(personName || '').replace(/\s*\([^)]+\)\s*$/, '').trim();

  const works = sliced
    .map((s) => {
      const key = s.doi.toLowerCase();
      const hydrated = (s.doi && oaMap.get(key)) || (s.doi && fallbackMap.get(key)) || null;
      if (hydrated) {
        if ((!hydrated.authors || hydrated.authors.length === 0) && fallbackAuthorName) {
          return { ...hydrated, authors: [fallbackAuthorName] };
        }
        return hydrated;
      }
      return {
        source: 'ORCID',
        title: s.title,
        authors: fallbackAuthorName ? [fallbackAuthorName] : [],
        year: s.year,
        journal: s.journal,
        volume: '',
        issue: '',
        pages: '',
        issn: '',
        publisher: '',
        doi: s.doi,
        type: s.type,
        abstract: '',
        keywords: [],
        oaPdfUrl: '',
        license: '',
        retracted: false,
      };
    })
    .filter((w) => w?.title);

  return {
    orcid: clean,
    personName: fallbackAuthorName,
    totalAvailable,
    nextCursor: hasMoreOrcid ? String(nextOffset) : '',
    hasMore: hasMoreOrcid,
    sourceUsed: oaMap.size > 0 ? 'ORCID + OpenAlex Batch' : 'ORCID + CrossRef',
    works,
  };
}

/**
 * API #12: DOAJ — Directory of Open Access Journals (verify journal OA status by ISSN)
 */
export async function lookupDoajByIssn(issn) {
  const clean = cleanIssn(issn);
  if (!clean) return null;
  const url = `https://doaj.org/api/search/journals/issn:${encodeURIComponent(clean)}`;
  const data = await cachedFetchJson(`doaj:${clean}`, url, { timeoutMs: 5000 });
  const j = data?.results?.[0]?.bibjson;
  if (!j) return null;

  return {
    source: 'DOAJ',
    isDoaj: true,
    journalTitle: j.title || '',
    publisher: j.publisher?.name || '',
    license: j.license?.[0]?.type || '',
    licenseUrl: j.license?.[0]?.url || '',
    hasApc: Boolean(j.apc?.has_apc),
    subjects: (j.subject || []).map((s) => s.term).filter(Boolean).slice(0, 4),
  };
}

/**
 * API #13: DataCite REST API (Fallback for datasets, Zenodo, Figshare, university theses DOIs)
 */
export async function fetchDataCiteByDoi(doi) {
  const d = cleanDoi(doi);
  if (!d) return null;
  const url = `https://api.datacite.org/dois/${encodeURIComponent(d)}`;
  const data = await cachedFetchJson(`datacite:${d.toLowerCase()}`, url, { timeoutMs: 5500 });
  const attr = data?.data?.attributes;
  if (!attr) return null;

  return {
    source: 'DataCite',
    title: stripHtml(attr.titles?.[0]?.title || ''),
    authors: (attr.creators || [])
      .map((c) => c.name || [c.familyName, c.givenName].filter(Boolean).join(', '))
      .filter(Boolean),
    year: attr.publicationYear ? String(attr.publicationYear) : '',
    journal: attr.container?.title || '',
    volume: attr.container?.volume || '',
    issue: attr.container?.issue || '',
    pages: [attr.container?.firstPage, attr.container?.lastPage].filter(Boolean).join('-'),
    issn: '',
    publisher: attr.publisher || '',
    doi: d,
    type: attr.types?.resourceTypeGeneral || 'dataset',
    abstract: stripHtml(attr.descriptions?.[0]?.description || ''),
    keywords: (attr.subjects || []).map((s) => s.subject).filter(Boolean).slice(0, 6),
    oaPdfUrl: attr.url || '',
    license: attr.rightsList?.[0]?.rights || '',
    licenseUri: attr.rightsList?.[0]?.rightsUri || '',
    retracted: false,
  };
}

/**
 * API #14A: Europe PMC / PubMed REST API (PMID / PMCID + MeSH subjects + OA full-text link)
 */
export async function fetchEuropePmc({ pmid = '', doi = '' } = {}) {
  const cleanPmid = String(pmid || '').replace(/[^\d]/g, '');
  const d = cleanDoi(doi);
  const query = cleanPmid ? `EXT_ID:${cleanPmid}` : d ? `DOI:"${d}"` : '';
  if (!query) return null;

  const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=1`;
  const data = await cachedFetchJson(`epmc:${query.toLowerCase()}`, url, { timeoutMs: 5500 });
  const r = data?.resultList?.result?.[0];
  return normalizeEuropePmcRecord(r, cleanPmid, d);
}

/**
 * API #14B: arXiv Atom API (STEM preprints — metadata, abstract, authors, free PDF link)
 */
export async function fetchArxivById(rawId) {
  const clean = String(rawId || '')
    .trim()
    .replace(/^arxiv:\s*/i, '')
    .replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//i, '')
    .replace(/\.pdf$/i, '');
  if (!/^(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[a-z-]+)?\/\d{7})$/i.test(clean)) {
    return null;
  }

  const url = `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(clean)}`;
  const xml = await cachedFetchText(`arxiv:${clean.toLowerCase()}`, url, { timeoutMs: 6000 });
  if (!xml || !xml.includes('<entry>')) return null;

  const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/i);
  if (!entryMatch) return null;
  const entry = entryMatch[1];

  const tagVal = (tag) => {
    const m = entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? stripHtml(m[1]) : '';
  };
  const title = tagVal('title');
  if (!title) return null;
  const abstract = tagVal('summary');
  const published = tagVal('published');
  const year = published.match(/\b(19\d{2}|20\d{2})\b/)?.[1] || '';
  const authors = [...entry.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi)]
    .map((m) => stripHtml(m[1]))
    .filter(Boolean);
  const categories = [...entry.matchAll(/<category[^>]*term="([^"]+)"/gi)]
    .map((m) => m[1])
    .filter(Boolean)
    .slice(0, 6);
  const doi = cleanDoi(tagVal('arxiv:doi'));

  return {
    source: 'arXiv',
    title,
    authors,
    year,
    journal: 'arXiv Preprint',
    volume: '',
    issue: '',
    pages: '',
    issn: '',
    publisher: 'arXiv',
    doi,
    arxivId: clean,
    type: 'Preprint',
    abstract,
    keywords: categories,
    isOa: true,
    oaStatus: 'green',
    oaPdfUrl: `https://arxiv.org/pdf/${clean}.pdf`,
    license: '',
    retracted: false,
  };
}

/**
 * Resolves any scholarly identifier (DOI, PMID, arXiv ID, or publisher landing page URL) across:
 *   arXiv -> Europe PMC -> OpenAlex + CrossRef -> DataCite -> Unpaywall
 */
export async function resolveScholarlyIdentifier(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token) return null;

  // 1. arXiv ID (modern YYMM.NNNNN AND pre-2007 archive/YYMMNNN like hep-th/9901001 or math.GT/0309136)
  if (
    /^(?:arxiv:|https?:\/\/arxiv\.org\/|\d{4}\.\d{4,5}(?:v\d+)?$|[a-z-]+(?:\.[A-Z]{2})?\/\d{7}(?:v\d+)?$)/i.test(
      token,
    )
  ) {
    const arx = await fetchArxivById(token);
    if (arx) return arx;
  }

  // 2. PMID (e.g. PMID:12345678 or 7-9 digit numeric)
  if (/^(?:pmid:\s*)?\d{6,9}$/i.test(token)) {
    const epmc = await fetchEuropePmc({ pmid: token });
    if (epmc) return epmc;
  }

  // 3. DOI -> OpenAlex + CrossRef in parallel, fallback to DataCite & Europe PMC, augment with Unpaywall
  const doi = cleanDoi(token);
  if (!doi) {
    // 4. Publisher landing URL (e.g. https://academic.oup.com/book/14287) via OpenAlex landing_page_url lookup
    if (/^https?:\/\//i.test(token)) {
      const byUrl = await fetchOpenAlexWork({ url: token });
      if (byUrl) return byUrl;
    }
    return null;
  }

  const [oa, cr] = await Promise.all([
    fetchOpenAlexWork({ doi }),
    fetchCrossRefByDoi(doi),
  ]);

  let base = oa || cr;
  if (!base) {
    base = (await fetchDataCiteByDoi(doi)) || (await fetchEuropePmc({ doi }));
  }
  if (!base) return null;

  // Merge best fields between OpenAlex and CrossRef
  const merged = {
    ...base,
    source: [oa?.source, cr?.source].filter(Boolean).join(' + ') || base.source,
    title: oa?.title || cr?.title || base.title,
    authors: (oa?.authors?.length ? oa.authors : cr?.authors) || base.authors || [],
    year: oa?.year || cr?.year || base.year,
    journal: oa?.journal || cr?.journal || base.journal,
    volume: oa?.volume || cr?.volume || base.volume,
    issue: oa?.issue || cr?.issue || base.issue,
    pages: oa?.pages || cr?.pages || base.pages,
    issn: oa?.issn || cr?.issn || base.issn,
    publisher: cr?.publisher || oa?.publisher || base.publisher,
    abstract: oa?.abstract || cr?.abstract || base.abstract,
    keywords: (oa?.keywords?.length ? oa.keywords : cr?.keywords) || base.keywords || [],
    licenseUri: cr?.licenseUri || base.licenseUri || '',
    retracted: Boolean(oa?.retracted || cr?.retracted),
    doi,
  };

  if (!merged.oaPdfUrl || !merged.licenseUri) {
    const up = await fetchUnpaywallByDoi(doi);
    if (up) {
      merged.isOa = merged.isOa || up.isOa;
      merged.oaStatus = up.oaStatus || merged.oaStatus;
      merged.oaPdfUrl = merged.oaPdfUrl || up.pdfUrl;
      merged.licenseUri = merged.licenseUri || up.licenseUri;
      merged.license = merged.license || up.license;
    }
  }

  return merged;
}

/**
 * Formats an array of normalized scholarly works into standard RIS text
 * so it loads seamlessly into BibTeX / RIS (and exports to DSpace CSV OR MARC21!).
 */
export function worksToRis(works) {
  const flat = (v) => String(v ?? '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  return works
    .map((w) => {
      const lines = [];
      const ty = /book/i.test(w.type)
        ? 'BOOK'
        : /conf|proc/i.test(w.type)
          ? 'CONF'
          : /data/i.test(w.type)
            ? 'DATA'
            : 'JOUR';
      lines.push(`TY  - ${ty}`);
      if (w.title) lines.push(`TI  - ${flat(w.title)}`);
      for (const a of w.authors || []) {
        const ca = flat(a);
        if (ca) lines.push(`AU  - ${ca}`);
      }
      if (w.year) lines.push(`PY  - ${flat(w.year)}`);
      if (w.journal) lines.push(`JO  - ${flat(w.journal)}`);
      if (w.volume) lines.push(`VL  - ${flat(w.volume)}`);
      if (w.issue) lines.push(`IS  - ${flat(w.issue)}`);
      if (w.pages) {
        const parts = String(w.pages).split(/[-–—]+/);
        if (parts[0]?.trim()) lines.push(`SP  - ${parts[0].trim()}`);
        if (parts[1]?.trim()) lines.push(`EP  - ${parts[1].trim()}`);
      }
      if (w.issn) lines.push(`SN  - ${flat(w.issn)}`);
      if (w.publisher) lines.push(`PB  - ${flat(w.publisher)}`);
      if (w.doi) lines.push(`DO  - ${flat(w.doi)}`);
      if (w.oaPdfUrl) lines.push(`UR  - ${flat(w.oaPdfUrl)}`);
      if (w.abstract) lines.push(`AB  - ${flat(w.abstract).slice(0, 2000)}`);
      for (const kw of w.keywords || []) {
        const ckw = flat(kw);
        if (ckw) lines.push(`KW  - ${ckw}`);
      }
      lines.push('ER  - ');
      return lines.join('\n');
    })
    .join('\n\n');
}

/**
 * Unified Scholarly Importer (DOI / URL / PMID / arXiv list, Faculty ORCID iD, Faculty Name, or OpenAlex Institution)
 */
export async function importScholarlyWorks({
  mode = 'ids',
  input = '',
  authorLabel = '',
  limit = 25,
  yearFrom = '',
  yearTo = '',
  cursor = '*',
} = {}) {
  const clean = String(input || '').trim();
  if (!clean) {
    const err = new Error(
      'Enter DOIs/URLs/PMIDs/arXiv IDs, a Faculty ORCID iD, Faculty Name, or an institution name.',
    );
    err.status = 400;
    throw err;
  }

  const extractRetractedIndices = (worksList) =>
    worksList.reduce((acc, w, idx) => {
      if (w?.retracted) acc.push(idx);
      return acc;
    }, []);

  if (mode === 'orcid') {
    const cap = Math.min(500, Math.max(1, parseInt(String(limit), 10) || 100));
    const res = await fetchOrcidWorks(clean, { limit: cap, yearFrom, yearTo, cursor });
    const retractedIndices = extractRetractedIndices(res.works);
    return {
      mode: 'orcid',
      label: `ORCID ${res.orcid}${res.sourceUsed ? ` (${res.sourceUsed})` : ''}`,
      foundCount: res.works.length,
      totalAvailable: res.totalAvailable ?? res.works.length,
      nextCursor: res.nextCursor || '',
      hasMore: Boolean(res.hasMore),
      retractedCount: retractedIndices.length,
      retractedIndices,
      notFound: res.works.length === 0 ? [res.orcid] : [],
      ris: worksToRis(res.works),
      filename: `orcid_${res.orcid}.ris`,
    };
  }

  if (mode === 'author') {
    const cap = Math.min(500, Math.max(1, parseInt(String(limit), 10) || 100));
    const res = await fetchOpenAlexByAuthor(clean, {
      limit: cap,
      yearFrom,
      yearTo,
      cursor,
      authorLabel,
    });
    const displayLabel = res.authorName || authorLabel || clean;
    const retractedIndices = extractRetractedIndices(res.works);
    return {
      mode: 'author',
      label: displayLabel,
      foundCount: res.works.length,
      totalAvailable: res.totalAvailable ?? res.works.length,
      nextCursor: res.nextCursor || '',
      hasMore: Boolean(res.hasMore),
      retractedCount: retractedIndices.length,
      retractedIndices,
      notFound: res.works.length === 0 ? [displayLabel] : [],
      ris: worksToRis(res.works),
      filename: `${displayLabel.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40)}_author.ris`,
    };
  }

  if (mode === 'institution') {
    const cap = Math.min(1000, Math.max(1, parseInt(String(limit), 10) || 100));
    const res = await fetchOpenAlexByInstitution(clean, { limit: cap, yearFrom, yearTo, cursor });
    const retractedIndices = extractRetractedIndices(res.works);
    return {
      mode: 'institution',
      label: res.institution || clean,
      foundCount: res.works.length,
      totalAvailable: res.totalAvailable ?? res.works.length,
      nextCursor: res.nextCursor || '',
      hasMore: Boolean(res.hasMore),
      retractedCount: retractedIndices.length,
      retractedIndices,
      notFound: res.works.length === 0 ? [clean] : [],
      ris: worksToRis(res.works),
      filename: `${(res.institution || clean).replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40)}_openalex.ris`,
    };
  }

  // Default: batch list of DOIs, Landing URLs, PMIDs, or arXiv IDs (up to 50)
  // Split primarily by newlines; only split comma/semicolon-separated tokens on a single line when NOT inside a DOI/URL suffix
  const tokens = clean
    .split(/\r?\n/)
    .flatMap((line) => {
      const trimmed = line.trim();
      if (!trimmed) return [];
      // Only split inline delimiters when followed by whitespace + another clear identifier start
      return trimmed.split(/[,;]\s+(?=(?:https?:\/\/|10\.\d{4,}\/|doi:|pmid:|arxiv:|\d{4}\.\d{4,5}|\d{6,9}\b|[a-z-]+\/\d{7}))/i);
    })
    .map((t) => t.trim())
    .filter(Boolean);
  const uniqueTokens = [...new Set(tokens)].slice(0, 50);

  const fetched = await runBoundedPool(uniqueTokens, 4, async (tok) => {
    const work = await resolveScholarlyIdentifier(tok);
    return { token: tok, work };
  });

  const works = fetched.filter((f) => f.work).map((f) => f.work);
  const notFound = fetched.filter((f) => !f.work).map((f) => f.token);
  const retractedIndices = extractRetractedIndices(works);

  return {
    mode: 'ids',
    label: `${works.length} resolved works`,
    foundCount: works.length,
    totalAvailable: uniqueTokens.length,
    nextCursor: '',
    hasMore: false,
    retractedCount: retractedIndices.length,
    retractedIndices,
    notFound,
    ris: worksToRis(works),
    filename: `open_apis_${works.length}_works.ris`,
  };
}

/**
 * Enriches a chunk of a DSpace Dublin Core grid (from Scopus, WoS, or BibTeX/RIS) using:
 *   OpenAlex + Unpaywall + CrossRef (Retraction check + Missing DOI finder) + DOAJ + DataCite + Europe PMC
 * Supports resumable chunking via `startRow` (0-indexed) + `maxRows` (1..50).
 * Never overwrites existing non-empty fields; adds dc.rights.uri, oa_pdf_url, doaj_oa_journal.
 */
export async function enrichDublinCoreGrid(
  { header, rows },
  {
    enrichAbstracts = true,
    enrichUnpaywall = true,
    findMissingDois = true,
    checkRetractions = true,
    verifyDoaj = true,
    startRow = 0,
    maxRows = 25,
    deletedIndices = null,
    includeCsv = false,
    lookupHeader = null,
    lookupRows = null,
  } = {},
) {
  const outHeader = [...header];
  const ensureCol = (name) => {
    let idx = outHeader.indexOf(name);
    if (idx === -1) {
      outHeader.push(name);
      idx = outHeader.length - 1;
    }
    return idx;
  };

  const colTitle = outHeader.indexOf('dc.title');
  const colAuthor = outHeader.indexOf('dc.contributor.author');
  const colYear = outHeader.indexOf('dc.date.issued');
  const colDoi = outHeader.indexOf('dc.identifier.doi');
  const colIssn = outHeader.indexOf('dc.identifier.issn');
  const colAbstract = outHeader.indexOf('dc.description.abstract');
  const colSubject = outHeader.indexOf('dc.subject');
  const colPublisher = outHeader.indexOf('dc.publisher');
  const colRights = outHeader.indexOf('dc.rights');

  const originalColSet = new Set(header);
  const colRightsUri = enrichUnpaywall ? ensureCol('dc.rights.uri') : -1;
  const colOaPdf = enrichUnpaywall ? ensureCol('oa_pdf_url') : -1;
  const colDoaj = verifyDoaj ? ensureCol('doaj_oa_journal') : -1;

  const outRows = rows.map((r) => {
    const copy = [...r];
    while (copy.length < outHeader.length) copy.push('');
    return copy;
  });

  const deletedSet = new Set();
  if (deletedIndices instanceof Set) {
    for (const d of deletedIndices) deletedSet.add(Number(d));
  } else if (Array.isArray(deletedIndices)) {
    for (const d of deletedIndices) deletedSet.add(Number(d));
  } else if (typeof deletedIndices === 'string' && deletedIndices.trim()) {
    try {
      const parsed = JSON.parse(deletedIndices);
      if (Array.isArray(parsed)) for (const d of parsed) deletedSet.add(Number(d));
    } catch {
      // ignore invalid JSON
    }
  }

  const safeStart = Math.max(0, Math.min(outRows.length, parseInt(String(startRow || 0), 10) || 0));
  const cap = Math.max(1, Math.min(50, parseInt(String(maxRows || 25), 10) || 25));
  const safeEnd = Math.min(outRows.length, safeStart + cap);
  const targetIndices = Array.from({ length: Math.max(0, safeEnd - safeStart) }, (_, i) => safeStart + i).filter(
    (idx) => !deletedSet.has(idx),
  );

  const stats = {
    startRow: safeStart,
    endRow: safeEnd,
    checked: targetIndices.length,
    skippedDeleted: Math.max(0, safeEnd - safeStart - targetIndices.length),
    modifiedRows: 0,
    totalRows: outRows.length,
    hasMore: safeEnd < outRows.length,
    abstractsAdded: 0,
    keywordsAdded: 0,
    doisFound: 0,
    oaLinksFound: 0,
    doajVerified: 0,
    retractedCount: 0,
  };
  const retractions = [];
  const modifiedIndices = new Set();

  const lkHeader = Array.isArray(lookupHeader) && lookupHeader.length > 0 ? lookupHeader : outHeader;
  const lkIdx = (colName, fallbackIdx) => {
    const i = lkHeader.indexOf(colName);
    return i >= 0 ? i : fallbackIdx;
  };
  const lkTitle = lkIdx('dc.title', colTitle);
  const lkAuthor = lkIdx('dc.contributor.author', colAuthor);
  const lkYear = lkIdx('dc.date.issued', colYear);
  const lkDoi = lkIdx('dc.identifier.doi', colDoi);
  const lkIssn = lkIdx('dc.identifier.issn', colIssn);
  const lkAbstract = lkIdx('dc.description.abstract', colAbstract);
  const lkSubject = lkIdx('dc.subject', colSubject);
  const lkPublisher = lkIdx('dc.publisher', colPublisher);
  const lkRights = lkIdx('dc.rights', colRights);

  await runBoundedPool(
    targetIndices,
    4,
    async (rowIdx) => {
      const row = outRows[rowIdx];
      const lkRow = Array.isArray(lookupRows) && lookupRows[rowIdx] ? lookupRows[rowIdx] : row;
      const readHint = (lkCol, baseCol) =>
        (lkCol >= 0 ? String(lkRow[lkCol] || '').trim() : '') ||
        (baseCol >= 0 ? String(row[baseCol] || '').trim() : '');
      let rowChanged = false;
      const title = readHint(lkTitle, colTitle);
      const author = readHint(lkAuthor, colAuthor);
      const year = readHint(lkYear, colYear);
      let doi = cleanDoi(readHint(lkDoi, colDoi));
      const issnRaw = readHint(lkIssn, colIssn);
      const issn = cleanIssn(issnRaw.split('||')[0] || '');

      let crWork = null;
      // 1. Missing DOI Finder via CrossRef
      if (!doi && findMissingDois && title) {
        crWork = await findDoiByTitleCrossRef(title, author, year);
        if (crWork?.doi && colDoi >= 0) {
          doi = crWork.doi;
          row[colDoi] = doi;
          stats.doisFound += 1;
          rowChanged = true;
        }
      }

      // 2. Parallel lookups: OpenAlex, Unpaywall, CrossRef retraction check, DOAJ
      const hasEffectiveAbstract = Boolean(readHint(lkAbstract, colAbstract));
      const hasEffectiveSubject = Boolean(readHint(lkSubject, colSubject));
      const hasEffectivePublisher = Boolean(readHint(lkPublisher, colPublisher));
      const hasEffectiveRights = Boolean(readHint(lkRights, colRights));
      const needsAbstractOrKw =
        enrichAbstracts &&
        ((colAbstract >= 0 && !hasEffectiveAbstract) || (colSubject >= 0 && !hasEffectiveSubject));

      const [oaWork, upData, crByDoi, doajData] = await Promise.all([
        needsAbstractOrKw || checkRetractions
          ? fetchOpenAlexWork({ doi, title: doi ? '' : title })
          : Promise.resolve(null),
        enrichUnpaywall && doi ? fetchUnpaywallByDoi(doi) : Promise.resolve(null),
        checkRetractions && doi && !crWork ? fetchCrossRefByDoi(doi) : Promise.resolve(crWork),
        verifyDoaj && issn ? lookupDoajByIssn(issn) : Promise.resolve(null),
      ]);

      // Fallback to DataCite / Europe PMC if both OpenAlex & CrossRef missed a DOI
      let fallbackWork = null;
      if (doi && !oaWork && !crByDoi && needsAbstractOrKw) {
        fallbackWork = (await fetchDataCiteByDoi(doi)) || (await fetchEuropePmc({ doi }));
      }

      const bestWork = oaWork || crByDoi || fallbackWork;

      if (bestWork) {
        if (colAbstract >= 0 && !hasEffectiveAbstract && bestWork.abstract) {
          row[colAbstract] = bestWork.abstract.replace(/\s+/g, ' ').slice(0, 2000);
          stats.abstractsAdded += 1;
          rowChanged = true;
        }
        if (colSubject >= 0 && !hasEffectiveSubject && bestWork.keywords?.length > 0) {
          row[colSubject] = bestWork.keywords.join('||');
          stats.keywordsAdded += 1;
          rowChanged = true;
        }
        if (colPublisher >= 0 && !hasEffectivePublisher && bestWork.publisher) {
          row[colPublisher] = bestWork.publisher;
          rowChanged = true;
        }
        if (colIssn >= 0 && !issnRaw && bestWork.issn) {
          row[colIssn] = bestWork.issn;
          rowChanged = true;
        }
      }

      // Apply Unpaywall, CrossRef license, and OpenAlex OA PDF fallbacks independently
      // (closed-access Unpaywall response must NEVER block OpenAlex OA PDF or CrossRef license!)
      if (colRights >= 0 && !hasEffectiveRights && upData?.isOa) {
        row[colRights] = `Open Access (${upData.oaStatus})${upData.license ? ` - ${upData.license.toUpperCase()}` : ''}`;
        rowChanged = true;
      }
      const bestLicenseUri = upData?.licenseUri || crByDoi?.licenseUri || '';
      if (colRightsUri >= 0 && !row[colRightsUri] && bestLicenseUri) {
        row[colRightsUri] = bestLicenseUri;
        rowChanged = true;
      }
      const bestOaPdf = upData?.pdfUrl || oaWork?.oaPdfUrl || '';
      if (colOaPdf >= 0 && !row[colOaPdf] && bestOaPdf) {
        row[colOaPdf] = bestOaPdf;
        stats.oaLinksFound += 1;
        rowChanged = true;
      }

      if (doajData?.isDoaj && colDoaj >= 0) {
        row[colDoaj] = `DOAJ Verified${doajData.license ? ` (${doajData.license})` : ''}`;
        stats.doajVerified += 1;
        rowChanged = true;
        if (colPublisher >= 0 && !row[colPublisher] && doajData.publisher) {
          row[colPublisher] = doajData.publisher;
        }
      }

      if (rowChanged) {
        modifiedIndices.add(rowIdx);
      }

      if (checkRetractions && (crByDoi?.retracted || oaWork?.retracted)) {
        stats.retractedCount += 1;
        retractions.push({ rowIndex: rowIdx, doi, title });
      }
    },
  );

  stats.modifiedRows = modifiedIndices.size;

  // Drop newly added empty enrichment columns (dc.rights.uri / oa_pdf_url / doaj_oa_journal)
  // if NO row in this chunk populated them, so Columns tab doesn't fill with blank columns on 0-match runs.
  const keepColIdx = outHeader
    .map((col, cIdx) => {
      if (originalColSet.has(col)) return cIdx;
      const anyFilled = outRows.some((r) => String(r[cIdx] || '').trim() !== '');
      return anyFilled ? cIdx : -1;
    })
    .filter((i) => i >= 0);

  const finalHeader =
    keepColIdx.length === outHeader.length
      ? outHeader
      : keepColIdx.map((i) => outHeader[i]);
  const finalRows =
    keepColIdx.length === outHeader.length
      ? outRows
      : outRows.map((r) => keepColIdx.map((i) => r[i] ?? ''));

  const chunkRows = finalRows.slice(safeStart, safeEnd);
  const nonDeletedRows =
    includeCsv && deletedSet.size > 0
      ? finalRows.filter((_, idx) => !deletedSet.has(idx))
      : finalRows;
  const csv = includeCsv
    ? stringifyCsv(sanitizeCsvMatrix([finalHeader, ...nonDeletedRows], { exemptCols: [0] }), {
        record_delimiter: '\r\n',
      })
    : '';
  return {
    header: finalHeader,
    rows: includeCsv ? nonDeletedRows : finalRows,
    chunkRows,
    modifiedIndices: Array.from(modifiedIndices).sort((a, b) => a - b),
    startRow: safeStart,
    endRow: safeEnd,
    hasMore: safeEnd < finalRows.length,
    csv,
    stats,
    retractions,
  };
}
