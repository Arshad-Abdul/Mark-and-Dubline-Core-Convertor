/**
 * Open & Free Book, Cataloging, Authority & Linked Data APIs (APIs #1–#7 + #15):
 *   1. Library of Congress SRU (official MARCXML) + LC Authorities (id.loc.gov LCSH/LCNAF)
 *   2. Harvard LibraryCloud Item API (16M+ academic monographs, call numbers & subjects)
 *   3. OpenLibrary Books + Covers API (LC/DDC call nos, LCCN, OCLC, edition, covers)
 *   4. Google Books API (strong Indian/regional/recent publisher coverage & abstracts)
 *   5. VIAF (Virtual International Authority File — authorized author headings + $0 URI)
 *   6. OCLC FAST Linked Data API (modern Koha-ready 650$2fast + $0 URI subject headings)
 *   7. DOAB (Directory of Open Access Books — verified OA status 506, CC license 540, 856$u)
 *  15. Wikidata API (Linked Data $1 Real World Object URIs)
 */

import { cachedFetchJson, cachedFetchText, getCached, runBoundedPool, setCached } from './externalApiClient.js';
import { parseMarcXml } from './marcXml.js';
import { applyMarcOperations } from './marcOperations.js';
import { writeMarcMnemonic } from './marcMnemonic.js';
import { fetchCrossRefByIsbn, fetchUnpaywallByDoi } from './openScholarlyApis.js';

export function cleanIsbn(raw) {
  const match = String(raw || '').match(/(97[89][\d-]{10,14}|\d[\d-]{8,12}[\dXx])/);
  return match ? match[1].replace(/[^0-9Xx]/g, '').toUpperCase() : '';
}

export function cleanDoi(raw) {
  const str = String(raw || '').trim();
  const match = str.match(/(10\.\d{4,}\/[^\s?#]+)/i);
  return match ? match[1].replace(/[.),;]+$/, '') : '';
}

export function openLibraryCoverUrl(isbn) {
  const clean = cleanIsbn(isbn);
  return clean ? `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(clean)}-M.jpg?default=false` : '';
}

export function isMeaningfulAbstract(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length < 40) return false;
  // Filter out 2–4 word cataloger/series/language notes masquerading as abstracts
  if (clean.split(/\s+/).length < 7) return false;
  return true;
}

/**
 * Multi-source Koha-style Book Cover Lookup (100% free, zero blank boxes):
 *   1. OpenLibrary Covers (verified via HEAD default=false so 404s never produce blank images)
 *   2. Google Books Jackets (volumeInfo.imageLinks.thumbnail)
 */
export async function lookupBookCoverUrl(isbn) {
  const clean = cleanIsbn(isbn);
  if (!clean) return null;
  const cacheKey = `cover-url:${clean}`;
  const cached = getCached(cacheKey);
  if (cached.hit) return cached.value;

  // 1. Fast OpenLibrary Cover check using redirect:'manual' (~1s vs ~5s following archive.org)
  //    With ?default=false, OpenLibrary returns 302 (Location -> archive.org JPEG) when a cover exists, or 404 when none.
  const olUrl = openLibraryCoverUrl(clean);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const res = await fetch(olUrl, {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'MARC-Workbench/2.0 (+library-catalog-cover)' },
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const loc = res.headers.get('location') || '';
      const isRedirectWithTarget = res.status >= 300 && res.status < 400 && Boolean(loc);
      const isDirectImage = res.ok && ct.startsWith('image/');
      if (isRedirectWithTarget || isDirectImage) {
        const hit = { url: olUrl, source: 'OpenLibrary Covers' };
        setCached(cacheKey, hit);
        return hit;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fall through to Google Books Jackets
  }

  // 2. Fallback: Google Books Jackets (volumeInfo.imageLinks.thumbnail)
  try {
    const gbooks = await fetchGoogleBooksByIsbn(clean);
    if (gbooks?.coverUrl) {
      const cleanJacket = gbooks.coverUrl.replace(/&edge=curl/gi, '');
      const hit = { url: cleanJacket, source: 'Google Books Jackets' };
      setCached(cacheKey, hit);
      return hit;
    }
  } catch {
    // Ignore
  }

  // Cache misses briefly (5 min) so transient network/rate-limit blips don't hide covers for an hour
  setCached(cacheKey, null, 5 * 60 * 1000);
  return null;
}

function extractYear(raw) {
  const m = String(raw || '').match(/\b(1[789]\d{2}|20\d{2})\b/);
  return m ? m[1] : '';
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function stripHtml(raw) {
  return decodeHtmlEntities(String(raw || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetadataFromMarcRecord(rec, source = 'Library of Congress') {
  const fields = rec.fields || [];
  const getSf = (tag, code) =>
    fields.find((f) => f.tag === tag)?.subfields?.find((s) => s.code === code)?.value?.trim() || '';

  const titleA = getSf('245', 'a').replace(/\s*[:/=;,]\s*$/, '');
  const titleB = getSf('245', 'b').replace(/\s*[:/=;,]\s*$/, '');
  const title = [titleA, titleB].filter(Boolean).join(': ');

  const authors = [];
  for (const f of fields) {
    if ((f.tag === '100' || f.tag === '700') && Array.isArray(f.subfields)) {
      const name = f.subfields
        .filter((s) => s.code === 'a' || s.code === 'd')
        .map((s) => s.value.trim())
        .join(' ')
        .replace(/[,.\s]+$/, '');
      if (name) authors.push(name);
    }
  }

  const f264 = fields.find((f) => f.tag === '264') || fields.find((f) => f.tag === '260');
  const place = f264?.subfields?.find((s) => s.code === 'a')?.value?.replace(/[\s:;]+$/, '') || '';
  const publisher = f264?.subfields?.find((s) => s.code === 'b')?.value?.replace(/[\s,;]+$/, '') || '';
  const year = extractYear(f264?.subfields?.find((s) => s.code === 'c')?.value || '');

  const f050 = fields.find((f) => f.tag === '050');
  const lcCall = f050
    ? [
        f050.subfields?.find((s) => s.code === 'a')?.value || '',
        f050.subfields?.find((s) => s.code === 'b')?.value || '',
      ]
        .filter(Boolean)
        .join(' ')
        .trim()
    : '';
  const dewey = getSf('082', 'a').replace(/\//g, '');
  const lccn = getSf('010', 'a');
  const edition = getSf('250', 'a');
  const pages = getSf('300', 'a');
  const toc = getSf('505', 'a');
  const abstract = getSf('520', 'a');
  const subjects = fields
    .filter((f) => (f.tag === '650' || f.tag === '651') && Array.isArray(f.subfields))
    .map((f) =>
      f.subfields
        .filter((s) => ['a', 'x', 'y', 'z'].includes(s.code))
        .map((s) => s.value.replace(/[.\s]+$/, ''))
        .join(' -- '),
    )
    .filter(Boolean)
    .slice(0, 8);

  const isbn = cleanIsbn(getSf('020', 'a'));
  return {
    source,
    marcRecord: rec,
    isbn,
    title,
    authors,
    place,
    publisher,
    year,
    edition,
    pages,
    lcCall,
    dewey,
    lccn,
    oclc: '',
    toc,
    abstract,
    subjects,
    language: getSf('041', 'a'),
    openAccessUrl: getSf('856', 'u'),
    license: '',
    coverUrl: '',
  };
}

/**
 * API #1A: Library of Congress SRU (Official MARCXML)
 */
export async function fetchLocSruByIsbn(isbn) {
  const clean = cleanIsbn(isbn);
  if (!clean) return null;
  const url = `https://lx2.loc.gov:210/LCDB?operation=searchRetrieve&version=1.1&query=bath.isbn=${encodeURIComponent(clean)}&maximumRecords=1&recordSchema=marcxml`;
  const xml = await cachedFetchText(`loc-sru-isbn:${clean}`, url, { timeoutMs: 6500 });
  if (!xml || !xml.includes('<record')) return null;
  try {
    const recs = parseMarcXml(xml);
    if (!recs || recs.length === 0) return null;
    return extractMetadataFromMarcRecord(recs[0], 'Library of Congress (SRU)');
  } catch {
    return null;
  }
}

export async function searchLocSruByTitle(query, maxRecords = 5) {
  const clean = String(query || '').trim();
  if (!clean) return [];
  const cap = Math.min(10, Math.max(1, maxRecords));
  const safeQ = clean.replace(/"/g, '');
  const url = `https://lx2.loc.gov:210/LCDB?operation=searchRetrieve&version=1.1&query=dc.title%20all%20%22${encodeURIComponent(safeQ)}%22&maximumRecords=${cap}&recordSchema=marcxml`;
  const xml = await cachedFetchText(`loc-sru-title:${safeQ.toLowerCase()}:${cap}`, url, {
    timeoutMs: 7000,
  });
  if (!xml || !xml.includes('<record')) return [];
  try {
    return parseMarcXml(xml).map((r) => extractMetadataFromMarcRecord(r, 'Library of Congress (SRU)'));
  } catch {
    return [];
  }
}

/**
 * API #1B: Library of Congress Authorities (id.loc.gov — LCSH Subjects & LCNAF Names)
 * For authors, queries PersonalName with inverted "Last, First" priority so personal names
 * (e.g. "Falola, Toyin") rank above conference/corporate names.
 */
export async function lookupLcAuthorities(query, kind = 'subject', limit = 6) {
  const clean = String(query || '').trim();
  if (clean.length < 2) return [];
  const endpoint = kind === 'author' ? 'names' : 'subjects';

  const fetchSuggest = async (term, rdfType = '') => {
    const typeParam = rdfType ? `&rdftype=${encodeURIComponent(rdfType)}` : '';
    const url = `https://id.loc.gov/authorities/${endpoint}/suggest2?q=${encodeURIComponent(term)}&count=${limit}${typeParam}`;
    const data = await cachedFetchJson(
      `lc-auth:${endpoint}:${rdfType || 'any'}:${term.toLowerCase()}`,
      url,
      { timeoutMs: 5000 },
    );
    const hits = Array.isArray(data?.hits) ? data.hits : [];
    return hits
      .slice(0, limit)
      .map((h) => ({
        source: kind === 'author' ? 'LCNAF' : 'LCSH',
        label: String(h.aLabel || h.suggestLabel || '').trim(),
        uri: String(h.uri || '').trim(),
        scheme: kind === 'author' ? '' : 'lcsh',
      }))
      .filter((item) => item.label);
  };

  if (kind === 'author') {
    const queries = [];
    if (!clean.includes(',')) {
      const parts = clean.replace(/\./g, ' ').trim().split(/\s+/).filter(Boolean);
      if (parts.length >= 2) {
        const inverted = `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(' ')}`;
        queries.push(inverted);
      }
    }
    queries.push(clean);

    const seen = new Set();
    const collected = [];
    const pushUnique = (list) => {
      for (const item of list) {
        const key = (item.uri || item.label).toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        collected.push(item);
        if (collected.length >= limit) break;
      }
    };

    // Prioritize PersonalName headings first
    const personalLists = await Promise.all(queries.map((q) => fetchSuggest(q, 'PersonalName')));
    for (const list of personalLists) pushUnique(list);

    // Fallback to unrestricted names (handles CorporateName / ConferenceName if no PersonalName hit)
    if (collected.length === 0) {
      pushUnique(await fetchSuggest(clean, ''));
    }
    return collected.slice(0, limit);
  }

  return fetchSuggest(clean, '');
}

/**
 * API #2: Harvard LibraryCloud Item API (16M+ academic monographs & textbooks)
 */
function parseHarvardModsItem(item) {
  if (!item) return null;

  const asArr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
  const textOf = (node) => {
    if (!node) return '';
    if (typeof node === 'string') return node.trim();
    if (typeof node['#text'] === 'string') return node['#text'].trim();
    return '';
  };

  const titleInfo = asArr(item.titleInfo)[0];
  const title = [textOf(titleInfo?.nonSort), textOf(titleInfo?.title), textOf(titleInfo?.subTitle)]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  const isbn =
    asArr(item.identifier)
      .filter((id) => String(id?.['@type'] || '').toLowerCase() === 'isbn')
      .map((id) => cleanIsbn(textOf(id)))
      .find(Boolean) || '';

  const authors = asArr(item.name)
    .map((n) =>
      asArr(n.namePart)
        .map((p) => textOf(p))
        .filter(Boolean)
        .join(', '),
    )
    .filter(Boolean)
    .slice(0, 6);

  const origin = asArr(item.originInfo)[0] || {};
  const place = asArr(origin.place)
    .map((p) => textOf(p.placeTerm))
    .find(Boolean) || '';
  const publisher = textOf(asArr(origin.publisher)[0]);
  const year = extractYear(
    textOf(asArr(origin.dateIssued)[0]) || textOf(asArr(origin.copyrightDate)[0]),
  );
  const edition = textOf(origin.edition);
  const pages = textOf(asArr(item.physicalDescription)[0]?.extent);

  let lcCall = '';
  let dewey = '';
  for (const cls of asArr(item.classification)) {
    const auth = String(cls?.['@authority'] || '').toLowerCase();
    const val = textOf(cls);
    if (!val) continue;
    if (auth === 'lcc' && !lcCall) lcCall = val;
    else if (auth === 'ddc' && !dewey) dewey = val;
  }

  const subjects = asArr(item.subject)
    .map((s) =>
      [...asArr(s.topic), ...asArr(s.geographic)]
        .map(textOf)
        .filter(Boolean)
        .join(' -- '),
    )
    .filter(Boolean)
    .slice(0, 8);

  const rawAbstract = stripHtml(textOf(asArr(item.abstract)[0]));
  const abstract = isMeaningfulAbstract(rawAbstract) ? rawAbstract : '';
  const toc = stripHtml(textOf(asArr(item.tableOfContents)[0]));

  return {
    source: 'Harvard LibraryCloud',
    isbn,
    title,
    authors,
    place,
    publisher,
    year,
    edition,
    pages,
    lcCall,
    dewey,
    lccn: '',
    oclc: '',
    toc,
    abstract,
    subjects,
    language: '',
    openAccessUrl: '',
    license: '',
    coverUrl: '',
  };
}

export async function fetchHarvardByIsbn(isbn) {
  const clean = cleanIsbn(isbn);
  if (!clean) return null;
  const url = `https://api.lib.harvard.edu/v2/items.json?identifier=${encodeURIComponent(clean)}&limit=1`;
  const data = await cachedFetchJson(`harvard-isbn:${clean}`, url, { timeoutMs: 5500 });
  const rawMods = data?.items?.mods;
  const item = Array.isArray(rawMods) ? rawMods[0] : rawMods;
  return parseHarvardModsItem(item);
}

export async function searchHarvardByTitle(query, maxRecords = 5) {
  const clean = String(query || '').trim();
  if (!clean) return [];
  const cap = Math.min(10, Math.max(1, maxRecords));
  const run = async (param) => {
    const url = `https://api.lib.harvard.edu/v2/items.json?${param}=${encodeURIComponent(clean)}&limit=${cap}`;
    const data = await cachedFetchJson(`harvard-${param}:${clean.toLowerCase()}:${cap}`, url, {
      timeoutMs: 6000,
    });
    const rawMods = data?.items?.mods;
    const list = Array.isArray(rawMods) ? rawMods : rawMods ? [rawMods] : [];
    return list.map(parseHarvardModsItem).filter((b) => b?.title);
  };
  const byTitle = await run('title');
  if (byTitle.length > 0) return byTitle;
  // Fallback to general keyword query when user includes author alongside title (e.g. "Higher Engineering Mathematics B S Grewal")
  return run('q');
}

/**
 * API #3: OpenLibrary Books & Covers API (upgraded with 050 LC, 082 Dewey, 010 LCCN, 035 OCLC, 250 Edition)
 */
export async function fetchOpenLibraryByIsbn(isbn) {
  const clean = cleanIsbn(isbn);
  if (!clean) return null;
  const url = `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(clean)}&format=json&jscmd=data`;
  const data = await cachedFetchJson(`ol-isbn:${clean}`, url, { timeoutMs: 5000 });
  const book = data?.[`ISBN:${clean}`];
  if (!book) return null;

  const rawExcerpt = stripHtml(book.excerpts?.[0]?.text || '');
  const rawNotes = stripHtml(
    typeof book.notes === 'string' ? book.notes : book.notes?.value || '',
  );
  // Prefer meaningful abstracts (>= 40 chars); skip short cataloger/language notes like "British Academy English."
  const abstract = isMeaningfulAbstract(rawExcerpt)
    ? rawExcerpt
    : isMeaningfulAbstract(rawNotes)
      ? rawNotes
      : '';

  const toc = Array.isArray(book.table_of_contents)
    ? book.table_of_contents
        .map((c) => c?.title)
        .filter(Boolean)
        .join(' -- ')
    : '';

  return {
    source: 'OpenLibrary',
    title: [book.title, book.subtitle].filter(Boolean).join(': ').trim(),
    authors: (book.authors || []).map((a) => a.name).filter(Boolean).slice(0, 6),
    place: book.publish_places?.[0]?.name || '',
    publisher: book.publishers?.[0]?.name || '',
    year: extractYear(book.publish_date || ''),
    edition: book.edition_name || '',
    pages: book.number_of_pages ? `${book.number_of_pages} pages.` : '',
    lcCall: book.classifications?.lc_classifications?.[0] || '',
    dewey: book.classifications?.dewey_decimal_class?.[0] || '',
    lccn: book.identifiers?.lccn?.[0] || '',
    oclc: book.identifiers?.oclc?.[0] || '',
    toc,
    abstract,
    subjects: (book.subjects || []).slice(0, 8).map((s) => s.name).filter(Boolean),
    language: '',
    openAccessUrl: book.ebooks?.[0]?.read_url || '',
    license: '',
    coverUrl: book.cover?.medium || book.cover?.large || '',
  };
}

export async function searchOpenLibraryByTitle(query, maxRecords = 5) {
  const clean = String(query || '').trim();
  if (!clean) return [];
  const cap = Math.min(10, Math.max(1, maxRecords));
  const fields = 'title,subtitle,author_name,first_publish_year,publisher,publish_place,isbn,lcc,ddc,subject,number_of_pages_median';
  const run = async (param) => {
    const url = `https://openlibrary.org/search.json?${param}=${encodeURIComponent(clean)}&limit=${cap}&fields=${fields}`;
    const data = await cachedFetchJson(`ol-${param}:${clean.toLowerCase()}:${cap}`, url, {
      timeoutMs: 6000,
    });
    const docs = Array.isArray(data?.docs) ? data.docs : [];
    return docs
      .map((doc) => {
        const isbns = Array.isArray(doc.isbn) ? doc.isbn.map(cleanIsbn).filter(Boolean) : [];
        const bestIsbn = isbns.find((i) => i.length === 13) || isbns[0] || '';
        return {
          source: 'OpenLibrary',
          isbn: bestIsbn,
          title: [doc.title, doc.subtitle].filter(Boolean).join(': ').trim(),
          authors: (doc.author_name || []).slice(0, 6),
          place: doc.publish_place?.[0] || '',
          publisher: doc.publisher?.[0] || '',
          year: doc.first_publish_year ? String(doc.first_publish_year) : '',
          edition: '',
          pages: doc.number_of_pages_median ? `${doc.number_of_pages_median} pages.` : '',
          lcCall: doc.lcc?.[0] || '',
          dewey: doc.ddc?.[0] || '',
          lccn: '',
          oclc: '',
          toc: '',
          abstract: '',
          subjects: (doc.subject || []).slice(0, 6),
          language: '',
          openAccessUrl: '',
          license: '',
          coverUrl: bestIsbn ? openLibraryCoverUrl(bestIsbn) : '',
        };
      })
      .filter((b) => b.title);
  };

  const byTitle = await run('title');
  if (byTitle.length >= cap) return byTitle;

  // Fallback to general keyword query (?q=) when user enters "Title + Author" (e.g. "Higher Engineering Mathematics B S Grewal")
  const byKeyword = await run('q');
  const seen = new Set(byTitle.map((b) => (b.isbn || b.title).toLowerCase()));
  const merged = [...byTitle];
  for (const item of byKeyword) {
    if (merged.length >= cap) break;
    const key = (item.isbn || item.title).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

/**
 * API #4: Google Books API (excellent for Indian / South Asian & recent publisher books)
 */
export async function fetchGoogleBooksByIsbn(isbn) {
  const clean = cleanIsbn(isbn);
  if (!clean) return null;
  const keyParam = process.env.GOOGLE_BOOKS_API_KEY
    ? `&key=${encodeURIComponent(process.env.GOOGLE_BOOKS_API_KEY)}`
    : '';
  const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(clean)}&maxResults=1${keyParam}`;
  const data = await cachedFetchJson(`gbooks-isbn:${clean}`, url, { timeoutMs: 5000 });
  const vol = data?.items?.[0]?.volumeInfo;
  if (!vol) return null;

  return {
    source: 'Google Books',
    title: [vol.title, vol.subtitle].filter(Boolean).join(': ').trim(),
    authors: (vol.authors || []).slice(0, 6),
    place: '',
    publisher: vol.publisher || '',
    year: extractYear(vol.publishedDate || ''),
    edition: '',
    pages: vol.pageCount ? `${vol.pageCount} pages.` : '',
    lcCall: '',
    dewey: '',
    lccn: '',
    oclc: '',
    toc: '',
    abstract: stripHtml(vol.description || ''),
    subjects: (vol.categories || []).slice(0, 6),
    language: vol.language || '',
    openAccessUrl: '',
    license: '',
    coverUrl: (vol.imageLinks?.thumbnail || '').replace(/^http:/, 'https:'),
  };
}

export async function searchGoogleBooksByTitle(query, maxRecords = 5) {
  const clean = String(query || '').trim();
  if (!clean) return [];
  const cap = Math.min(10, Math.max(1, maxRecords));
  const keyParam = process.env.GOOGLE_BOOKS_API_KEY
    ? `&key=${encodeURIComponent(process.env.GOOGLE_BOOKS_API_KEY)}`
    : '';
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(clean)}&maxResults=${cap}${keyParam}`;
  const data = await cachedFetchJson(`gbooks-title:${clean.toLowerCase()}:${cap}`, url, {
    timeoutMs: 5500,
  });
  return (data?.items || [])
    .map((it) => {
      const vol = it.volumeInfo || {};
      const isbn13 = (vol.industryIdentifiers || []).find((i) => i.type === 'ISBN_13')?.identifier || '';
      const isbn10 = (vol.industryIdentifiers || []).find((i) => i.type === 'ISBN_10')?.identifier || '';
      return {
        source: 'Google Books',
        isbn: isbn13 || isbn10,
        title: [vol.title, vol.subtitle].filter(Boolean).join(': ').trim(),
        authors: (vol.authors || []).slice(0, 6),
        place: '',
        publisher: vol.publisher || '',
        year: extractYear(vol.publishedDate || ''),
        edition: '',
        pages: vol.pageCount ? `${vol.pageCount} pages.` : '',
        lcCall: '',
        dewey: '',
        lccn: '',
        oclc: '',
        toc: '',
        abstract: stripHtml(vol.description || ''),
        subjects: (vol.categories || []).slice(0, 6),
        language: vol.language || '',
        openAccessUrl: '',
        license: '',
        coverUrl: (vol.imageLinks?.thumbnail || '').replace(/^http:/, 'https:'),
      };
    })
    .filter((b) => b.title);
}

/**
 * API #5: VIAF — Virtual International Authority File (international authorized author names + $0 URI)
 */
export async function lookupViafAuthorities(query, limit = 6) {
  const clean = String(query || '').trim();
  if (clean.length < 2) return [];
  const url = `https://viaf.org/viaf/AutoSuggest?query=${encodeURIComponent(clean)}`;
  const data = await cachedFetchJson(`viaf:${clean.toLowerCase()}`, url, { timeoutMs: 5000 });
  const results = Array.isArray(data?.result) ? data.result : [];
  return results
    .filter((r) => !r.nametype || r.nametype === 'personal' || r.nametype === 'corporate')
    .slice(0, limit)
    .map((r) => ({
      source: 'VIAF',
      label: String(r.displayForm || r.term || '').trim(),
      uri: r.viafid ? `https://viaf.org/viaf/${r.viafid}` : '',
      nametype: r.nametype || 'personal',
      scheme: 'viaf',
    }))
    .filter((item) => item.label);
}

/**
 * API #6: OCLC FAST Linked Data API (modern Koha-friendly 650$2fast subject headings + $0 URI)
 */
export async function lookupFastSubjects(query, limit = 6) {
  const clean = String(query || '').trim();
  if (clean.length < 2) return [];
  const url = `https://fast.oclc.org/searchfast/fastsuggest?query=${encodeURIComponent(clean)}&queryIndex=suggestall&queryReturn=suggestall,idroot,auth,tag&rows=${limit}&wt=json`;
  const data = await cachedFetchJson(`fast:${clean.toLowerCase()}`, url, { timeoutMs: 5000 });
  const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
  return docs
    .slice(0, limit)
    .map((d) => {
      const rawId = String(d.idroot || '').replace(/^fst/i, '');
      const paddedId = rawId ? `fst${rawId.padStart(8, '0')}` : '';
      return {
        source: 'OCLC FAST',
        label: String(d.auth || d.suggestall?.[0] || '').trim(),
        uri: paddedId ? `http://id.worldcat.org/fast/${rawId.replace(/^0+/, '') || '0'}` : '',
        fastCode: paddedId ? `(OCoLC)${paddedId}` : '',
        scheme: 'fast',
      };
    })
    .filter((item) => item.label);
}

/**
 * API #7: Open Access eBook Verifier (DOAB / OAPEN via Unpaywall + CrossRef ISBN->DOI fallback)
 * Note: directory.doabooks.org/rest/search now blocks public IPs with HTTP 403, whereas Unpaywall
 * indexes DOAB & OAPEN records (oai:directory.doabooks.org:...) freely with exact CC licenses!
 */
export async function fetchDoabByIdentifier(isbn, doi) {
  const cleanI = cleanIsbn(isbn);
  let resolvedDoi = cleanDoi(doi);
  let crBook = null;

  if (!resolvedDoi && cleanI) {
    crBook = await fetchCrossRefByIsbn(cleanI);
    if (crBook?.doi) resolvedDoi = cleanDoi(crBook.doi);
  }

  if (resolvedDoi) {
    const up = await fetchUnpaywallByDoi(resolvedDoi);
    if (up?.isOa) {
      const isDoabRepo = Boolean(up.isDoab);
      return {
        source: isDoabRepo ? 'DOAB / OAPEN (via Unpaywall)' : 'Open Access (Unpaywall)',
        isOpenAccess: true,
        title: crBook?.title || '',
        authors: crBook?.authors || [],
        place: crBook?.place || '',
        publisher: crBook?.publisher || '',
        year: crBook?.year || '',
        edition: '',
        pages: crBook?.pages ? `${crBook.pages} pages.` : '',
        lcCall: '',
        dewey: '',
        lccn: '',
        oclc: '',
        toc: '',
        abstract: crBook?.abstract || '',
        subjects: crBook?.keywords || [],
        language: '',
        openAccessUrl: up.pdfUrl || `https://doi.org/${resolvedDoi}`,
        license: up.licenseUri || up.license || 'Open Access',
        coverUrl: '',
      };
    }
    if (crBook?.licenseUri && /creativecommons\.org/i.test(crBook.licenseUri)) {
      return {
        source: 'CrossRef Open Access',
        isOpenAccess: true,
        title: crBook.title || '',
        authors: crBook.authors || [],
        place: crBook.place || '',
        publisher: crBook.publisher || '',
        year: crBook.year || '',
        edition: '',
        pages: crBook.pages ? `${crBook.pages} pages.` : '',
        lcCall: '',
        dewey: '',
        lccn: '',
        oclc: '',
        toc: '',
        abstract: crBook.abstract || '',
        subjects: crBook.keywords || [],
        language: '',
        openAccessUrl: `https://doi.org/${resolvedDoi}`,
        license: crBook.licenseUri,
        coverUrl: '',
      };
    }
  }

  return null;
}

/**
 * API #15: Wikidata Linked Data Entity Search ($1 Real World Object URIs)
 */
export async function lookupWikidataEntities(query, limit = 5) {
  const raw = String(query || '').trim();
  if (raw.length < 2) return [];
  // Strip LC subdivision syntax (e.g. "Political science--Anthropological aspects" -> "Political science")
  const runSearch = async (term) => {
    const url = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(term)}&language=en&format=json&limit=${limit}`;
    const data = await cachedFetchJson(`wikidata:${term.toLowerCase()}`, url, { timeoutMs: 5000 });
    const results = Array.isArray(data?.search) ? data.search : [];
    return results
      .slice(0, limit)
      .map((item) => ({
        source: 'Wikidata',
        label: String(item.label || '').trim(),
        description: String(item.description || '').trim(),
        uri: item.id ? `https://www.wikidata.org/entity/${item.id}` : '',
        scheme: 'wikidata',
      }))
      .filter((x) => x.label && x.uri);
  };

  const baseTerm = raw.includes('--') ? raw.split('--')[0].trim() : raw;
  const direct = await runSearch(baseTerm);
  if (direct.length > 0 || baseTerm === raw) return direct;
  return runSearch(raw);
}

/**
 * Unified Authority & Linked Data Search (LCNAF/LCSH + VIAF + OCLC FAST + Wikidata)
 */
export async function searchAuthoritiesUnified(query, kind = 'subject') {
  const clean = String(query || '').trim();
  if (clean.length < 2) return [];

  if (kind === 'author') {
    const [lcnaf, viaf, wiki] = await Promise.all([
      lookupLcAuthorities(clean, 'author', 5),
      lookupViafAuthorities(clean, 5),
      lookupWikidataEntities(clean, 3),
    ]);
    return [...lcnaf, ...viaf, ...wiki];
  }

  if (kind === 'wikidata') {
    return lookupWikidataEntities(clean, 8);
  }

  // Default: subject (LCSH + OCLC FAST + Wikidata)
  const [lcsh, fast, wiki] = await Promise.all([
    lookupLcAuthorities(clean, 'subject', 5),
    lookupFastSubjects(clean, 5),
    lookupWikidataEntities(clean, 3),
  ]);
  return [...lcsh, ...fast, ...wiki];
}

function mergeBookMeta(list) {
  const valid = list.filter(Boolean);
  if (valid.length === 0) return null;
  const pick = (key) => valid.find((m) => m[key])?.[key] || '';
  const pickArr = (key) => valid.find((m) => Array.isArray(m[key]) && m[key].length > 0)?.[key] || [];
  const bestAbstract =
    valid
      .map((m) => String(m.abstract || '').trim())
      .filter((a) => isMeaningfulAbstract(a))
      .sort((a, b) => b.length - a.length)[0] || '';
  const doabEntry = valid.find((m) => m.isOpenAccess);
  return {
    sources: [...new Set(valid.map((m) => m.source))],
    source: [...new Set(valid.map((m) => m.source))].join(' + '),
    marcRecord: valid.find((m) => m.marcRecord)?.marcRecord || null,
    isOpenAccess: Boolean(doabEntry),
    title: pick('title'),
    authors: pickArr('authors'),
    place: pick('place'),
    publisher: pick('publisher'),
    year: pick('year'),
    edition: pick('edition'),
    pages: pick('pages'),
    lcCall: pick('lcCall'),
    dewey: pick('dewey'),
    lccn: pick('lccn'),
    oclc: pick('oclc'),
    toc: pick('toc'),
    abstract: bestAbstract,
    subjects: pickArr('subjects'),
    language: pick('language'),
    openAccessUrl: pick('openAccessUrl'),
    license: pick('license'),
    coverUrl: pick('coverUrl'),
  };
}

/**
 * Multi-source Book Metadata Waterfall:
 *   1. Library of Congress SRU (MARCXML)
 *   2. Harvard LibraryCloud (Academic books)
 *   3. OpenLibrary Books + Covers
 *   4. Google Books (Indian/regional & abstracts)
 *   5. DOAB (Open Access status & CC license)
 *   6. CrossRef ISBN (Academic publisher eBooks fallback)
 */
export async function lookupBookMetadataWaterfall(isbn, doi = '', { checkDoab = true } = {}) {
  const cleanI = cleanIsbn(isbn);
  const cleanD = cleanDoi(doi);
  if (!cleanI && !cleanD) return null;

  const collected = [];

  if (cleanI) {
    // Query LoC SRU + OpenLibrary + DOAB in parallel for fast, high-hit response
    const [loc, ol, doab] = await Promise.all([
      fetchLocSruByIsbn(cleanI),
      fetchOpenLibraryByIsbn(cleanI),
      checkDoab ? fetchDoabByIdentifier(cleanI, cleanD) : Promise.resolve(null),
    ]);
    if (loc) collected.push(loc);
    if (ol) collected.push(ol);
    if (doab) collected.push(doab);

    const current = mergeBookMeta(collected);
    const needsHarvardOrGoogle =
      !current ||
      !current.title ||
      !current.abstract ||
      (!current.lcCall && !current.dewey) ||
      current.subjects.length === 0;

    if (needsHarvardOrGoogle) {
      const [harvard, gbooks] = await Promise.all([
        fetchHarvardByIsbn(cleanI),
        fetchGoogleBooksByIsbn(cleanI),
      ]);
      if (harvard) collected.push(harvard);
      if (gbooks) collected.push(gbooks);
    }

    // Fallback: CrossRef ISBN (academic publisher books/chapters not in LoC/OL yet)
    const afterAll = mergeBookMeta(collected);
    if (!afterAll || !afterAll.title) {
      const cr = await fetchCrossRefByIsbn(cleanI);
      if (cr?.title) {
        collected.push({
          source: 'CrossRef',
          title: cr.title,
          authors: cr.authors || [],
          place: cr.place || '',
          publisher: cr.publisher || '',
          year: cr.year || '',
          edition: '',
          pages: cr.pages ? `${cr.pages} pages.` : '',
          lcCall: '',
          dewey: '',
          lccn: '',
          oclc: '',
          toc: '',
          abstract: isMeaningfulAbstract(cr.abstract) ? cr.abstract : '',
          subjects: cr.keywords || [],
          language: '',
          openAccessUrl: cr.doi ? `https://doi.org/${cr.doi}` : '',
          license: cr.licenseUri || '',
          coverUrl: '',
        });
      }
    }
  } else if (cleanD && checkDoab) {
    const doab = await fetchDoabByIdentifier('', cleanD);
    if (doab) collected.push(doab);
  }

  return mergeBookMeta(collected);
}

/**
 * Converts a merged book metadata object into a clean, Koha/RDA-ready canonical MARC21 record.
 * If Library of Congress SRU returned an official MARCXML record, starts from that record and
 * augments any missing abstract/DOAB OA/cover info cleanly.
 */
export function buildMarcRecordFromBookMeta(meta, isbn = '') {
  if (meta.marcRecord) {
    const rec = {
      leader: meta.marcRecord.leader || '00000nam a2200000 i 4500',
      fields: (meta.marcRecord.fields || []).map((f) =>
        f.value !== undefined ? { ...f } : { ...f, subfields: (f.subfields || []).map((s) => ({ ...s })) },
      ),
    };
    if (meta.abstract && !rec.fields.some((f) => f.tag === '520')) {
      rec.fields.push({ tag: '520', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.abstract.slice(0, 1200) }] });
    }
    if (meta.isOpenAccess && !rec.fields.some((f) => f.tag === '506')) {
      const oaTag = meta.oaSource || (meta.source && /doab|oapen/i.test(meta.source) ? meta.source : 'Open Access verified');
      rec.fields.push({ tag: '506', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: `Open access (${oaTag})` }] });
    }
    if (meta.license && !rec.fields.some((f) => f.tag === '540')) {
      rec.fields.push({ tag: '540', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.license }] });
    }
    if (meta.openAccessUrl && !rec.fields.some((f) => f.tag === '856' && f.ind2 !== '2')) {
      rec.fields.push({
        tag: '856',
        ind1: '4',
        ind2: '0',
        subfields: [
          { code: 'u', value: meta.openAccessUrl },
          { code: 'z', value: 'Open Access eBook' },
        ],
      });
    }
    rec.fields.sort((a, b) => {
      const na = parseInt(a.tag, 10);
      const nb = parseInt(b.tag, 10);
      return (Number.isNaN(na) ? 999 : na) - (Number.isNaN(nb) ? 999 : nb);
    });
    return applyMarcOperations([rec], [
      { type: 'normalizeLeader' },
      { type: 'generate008' },
      { type: 'generateRda' },
      { type: 'fixIndicators' },
    ]).records[0];
  }

  const fields = [];
  const cleanI = cleanIsbn(isbn || meta.isbn || '');
  if (meta.lccn) fields.push({ tag: '010', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.lccn }] });
  if (cleanI) fields.push({ tag: '020', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: cleanI }] });
  if (meta.oclc) fields.push({ tag: '035', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: `(OCoLC)${meta.oclc}` }] });
  if (meta.lcCall) fields.push({ tag: '050', ind1: ' ', ind2: '4', subfields: [{ code: 'a', value: meta.lcCall }] });
  if (meta.dewey) fields.push({ tag: '082', ind1: '0', ind2: '4', subfields: [{ code: 'a', value: meta.dewey }] });

  if (meta.authors?.length > 0) {
    fields.push({ tag: '100', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: meta.authors[0] }] });
    for (const co of meta.authors.slice(1, 6)) {
      fields.push({ tag: '700', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: co }] });
    }
  }

  fields.push({
    tag: '245',
    ind1: meta.authors?.length > 0 ? '1' : '0',
    ind2: '0',
    subfields: [{ code: 'a', value: meta.title || '(Untitled)' }],
  });

  if (meta.edition) fields.push({ tag: '250', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.edition }] });

  if (meta.place || meta.publisher || meta.year) {
    const sfs = [];
    if (meta.place) sfs.push({ code: 'a', value: `${meta.place} :` });
    if (meta.publisher) sfs.push({ code: 'b', value: meta.year ? `${meta.publisher},` : meta.publisher });
    if (meta.year) sfs.push({ code: 'c', value: `${meta.year}.` });
    fields.push({ tag: '264', ind1: ' ', ind2: '1', subfields: sfs });
  }

  if (meta.pages) fields.push({ tag: '300', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.pages }] });
  if (meta.toc) fields.push({ tag: '505', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: meta.toc.slice(0, 1500) }] });
  if (meta.isOpenAccess) {
    const oaTag = meta.oaSource || (meta.source && /doab|oapen/i.test(meta.source) ? meta.source : 'Open Access verified');
    fields.push({ tag: '506', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: `Open access (${oaTag})` }] });
  }
  if (meta.abstract) {
    fields.push({ tag: '520', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.abstract.slice(0, 1200) }] });
  }
  if (meta.license) {
    fields.push({ tag: '540', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: meta.license }] });
  }
  for (const subj of (meta.subjects || []).slice(0, 6)) {
    fields.push({ tag: '650', ind1: ' ', ind2: '0', subfields: [{ code: 'a', value: subj }] });
  }
  if (meta.openAccessUrl) {
    fields.push({
      tag: '856',
      ind1: '4',
      ind2: '0',
      subfields: [
        { code: 'u', value: meta.openAccessUrl },
        { code: 'z', value: meta.isOpenAccess ? 'Open Access eBook' : 'Electronic resource' },
      ],
    });
  }

  fields.sort((a, b) => {
    const na = parseInt(a.tag, 10);
    const nb = parseInt(b.tag, 10);
    return (Number.isNaN(na) ? 999 : na) - (Number.isNaN(nb) ? 999 : nb);
  });

  const raw = { leader: '00000nam a2200000 i 4500', fields };
  return applyMarcOperations([raw], [
    { type: 'normalizeLeader' },
    { type: 'generate008' },
    { type: 'generateRda' },
    { type: 'fixIndicators' },
    { type: 'normalizeIsbn' },
  ]).records[0];
}

/**
 * Copy-Cataloging Engine: fetches full MARC21 records from a list of ISBNs (up to 30)
 * OR a Title search across LoC SRU → Harvard LibraryCloud → OpenLibrary → Google Books → DOAB.
 */
export async function copyCatalogBooks({ mode = 'isbn', input = '', maxRecords = 5 } = {}) {
  const rawInput = String(input || '').trim();
  if (!rawInput) {
    const err = new Error('Enter at least one ISBN or book title to search.');
    err.status = 400;
    throw err;
  }

  if (mode === 'title') {
    const cap = Math.min(10, Math.max(1, parseInt(String(maxRecords), 10) || 5));
    // Query LoC SRU, Harvard LibraryCloud, and OpenLibrary Search in parallel for high hit rate & speed
    const [locHits, harvardHits, olHits] = await Promise.all([
      searchLocSruByTitle(rawInput, cap),
      searchHarvardByTitle(rawInput, cap),
      searchOpenLibraryByTitle(rawInput, cap),
    ]);

    const seenKeys = new Set();
    const combined = [];
    const pushUnique = (list) => {
      for (const item of list) {
        if (combined.length >= cap) break;
        const key = (item.isbn || `${item.title}|${item.year}`).toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!key || seenKeys.has(key)) continue;
        seenKeys.add(key);
        combined.push(item);
      }
    };

    pushUnique(locHits);
    pushUnique(harvardHits);
    pushUnique(olHits);

    if (combined.length < cap) {
      const gbHits = await searchGoogleBooksByTitle(rawInput, cap);
      pushUnique(gbHits);
    }

    const records = combined.map((m) => buildMarcRecordFromBookMeta(m, m.isbn || ''));
    return {
      mode: 'title',
      requested: 1,
      foundCount: records.length,
      notFound: records.length === 0 ? [rawInput] : [],
      mrk: records.length > 0 ? writeMarcMnemonic(records).trimEnd() : '',
      items: combined.map((m, idx) => ({
        index: idx,
        title: m.title || '(Untitled)',
        source: m.source,
        isbn: m.isbn || '',
        lcCall: m.lcCall || '',
        dewey: m.dewey || '',
        isOpenAccess: Boolean(m.isOpenAccess),
      })),
    };
  }

  // ISBN batch copy-cataloging (up to 30 ISBNs per run)
  const rawTokens = rawInput
    .split(/[\r\n,;]+/)
    .map((t) => cleanIsbn(t))
    .filter(Boolean);
  const uniqueIsbns = [...new Set(rawTokens)].slice(0, 30);

  if (uniqueIsbns.length === 0) {
    const err = new Error('No valid ISBN-10 or ISBN-13 numbers found. Enter one ISBN per line.');
    err.status = 400;
    throw err;
  }

  const fetched = await runBoundedPool(uniqueIsbns, 4, async (isbn) => {
    const meta = await lookupBookMetadataWaterfall(isbn, '', { checkDoab: true });
    if (!meta || (!meta.title && !meta.marcRecord)) {
      return { isbn, found: false };
    }
    const rec = buildMarcRecordFromBookMeta(meta, isbn);
    return { isbn, found: true, meta, rec };
  });

  const foundItems = fetched.filter((x) => x.found);
  const notFound = fetched.filter((x) => !x.found).map((x) => x.isbn);
  const records = foundItems.map((x) => x.rec);

  return {
    mode: 'isbn',
    requested: uniqueIsbns.length,
    foundCount: records.length,
    notFound,
    mrk: records.length > 0 ? writeMarcMnemonic(records).trimEnd() : '',
    items: foundItems.map((x, idx) => ({
      index: idx,
      isbn: x.isbn,
      title: x.meta.title || '(Untitled)',
      source: x.meta.source,
      lcCall: x.meta.lcCall || '',
      dewey: x.meta.dewey || '',
      isOpenAccess: Boolean(x.meta.isOpenAccess),
    })),
  };
}
