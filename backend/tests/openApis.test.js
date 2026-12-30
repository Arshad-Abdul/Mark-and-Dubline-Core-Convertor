import app from '../src/index.js';
import {
  clearApiCache,
  getApiCacheStats,
  getCached,
  setCached,
  withOpenAlexParams,
} from '../src/lib/externalApiClient.js';
import {
  buildMarcRecordFromBookMeta,
  cleanIsbn,
  isMeaningfulAbstract,
} from '../src/lib/openBookApis.js';
import {
  buildOrcidAuthorQueries,
  reconstructOpenAlexAbstract,
  worksToRis,
} from '../src/lib/openScholarlyApis.js';
import { isSafeViafPersonalMatch } from '../src/lib/marcAudit.js';
import { scopusCsvToDublinCoreCsv } from '../src/lib/scopusDublinCore.js';
import { citationsToDublinCore, parseBibtex } from '../src/lib/citationParser.js';
import { buildMarcFromDelimitedMapping } from '../src/lib/delimitedToMarc.js';

describe('Open & Free APIs Integration (All 15 APIs + LRU Cache)', () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    if (server) await new Promise((r) => server.close(r));
  });

  it('LRU cache stores, hits, tracks stats, and clears cleanly', () => {
    clearApiCache();
    expect(getCached('k1').hit).toBe(false);
    setCached('k1', { title: 'Cached Book' });
    const hit = getCached('k1');
    expect(hit.hit).toBe(true);
    expect(hit.value.title).toBe('Cached Book');
    const stats = getApiCacheStats();
    expect(stats.entries).toBe(1);
    expect(stats.hits).toBe(1);
    expect(stats.misses).toBe(1);
    clearApiCache();
  });

  it('reconstructs OpenAlex inverted-index abstracts and builds valid RIS output', () => {
    const abs = reconstructOpenAlexAbstract({
      Quantum: [0],
      mechanics: [1],
      explains: [2],
      'atoms.': [3],
    });
    expect(abs).toBe('Quantum mechanics explains atoms.');

    const ris = worksToRis([
      {
        title: 'Attention Is All You Need',
        authors: ['Vaswani, Ashish', 'Shazeer, Noam'],
        year: '2017',
        journal: 'NeurIPS',
        doi: '10.48550/arXiv.1706.03762',
        abstract: abs,
        keywords: ['Transformers', 'Deep Learning'],
        oaPdfUrl: 'https://arxiv.org/pdf/1706.03762.pdf',
      },
    ]);
    expect(ris).toContain('TI  - Attention Is All You Need');
    expect(ris).toContain('AU  - Vaswani, Ashish');
    expect(ris).toContain('DO  - 10.48550/arXiv.1706.03762');
    expect(ris).toContain('UR  - https://arxiv.org/pdf/1706.03762.pdf');
    expect(ris).toContain('KW  - Transformers');
  });

  it('builds complete Koha/RDA MARC21 records from multi-source book metadata (050, 082, 506, 540, 650, 856)', () => {
    expect(cleanIsbn('978-0-19-005010-8 (ebook)')).toBe('9780190050108');
    const rec = buildMarcRecordFromBookMeta(
      {
        source: 'Library of Congress + DOAB',
        isOpenAccess: true,
        title: 'The Oxford Handbook of Nigerian History',
        authors: ['Falola, Toyin', 'Heaton, Matthew M.'],
        place: 'New York',
        publisher: 'Oxford University Press',
        year: '2022',
        pages: '779 pages.',
        lcCall: 'DT515.57 .O94 2022',
        dewey: '966.9',
        abstract: 'Comprehensive history of Nigeria.',
        subjects: ['Nigeria -- History'],
        openAccessUrl: 'https://directory.doabooks.org/handle/123',
        license: 'https://creativecommons.org/licenses/by/4.0/',
      },
      '9780190050108',
    );
    expect(rec.leader).toHaveLength(24);
    expect(rec.fields.some((f) => f.tag === '008' && f.value.length === 40)).toBe(true);
    expect(rec.fields.some((f) => f.tag === '050')).toBe(true);
    expect(rec.fields.some((f) => f.tag === '082')).toBe(true);
    expect(rec.fields.some((f) => f.tag === '336')).toBe(true);
    expect(rec.fields.some((f) => f.tag === '506')).toBe(true);
    expect(rec.fields.some((f) => f.tag === '540')).toBe(true);
    expect(rec.fields.find((f) => f.tag === '245').ind2).toBe('4');
  });

  it('exposes /api/open-apis/status listing all integrated free APIs and validates bad inputs cleanly', async () => {
    const statusRes = await fetch(`${baseUrl}/api/open-apis/status`);
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.ok).toBe(true);
    expect(statusJson.apis.length).toBeGreaterThanOrEqual(15);

    // Invalid ORCID returns HTTP 400
    const badOrcid = await fetch(`${baseUrl}/api/open-apis/scholarly-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'orcid', input: 'not-an-orcid' }),
    });
    expect(badOrcid.status).toBe(400);

    // Empty ISBN copy-catalog returns HTTP 400
    const badIsbn = await fetch(`${baseUrl}/api/open-apis/copy-catalog`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'isbn', input: 'abc' }),
    });
    expect(badIsbn.status).toBe(400);

    // Short authority query returns empty list cleanly
    const shortAuth = await fetch(`${baseUrl}/api/open-apis/authority?q=a&kind=subject`);
    expect(shortAuth.status).toBe(200);
    const shortJson = await shortAuth.json();
    expect(shortJson.results).toEqual([]);

    // Empty ISBN cover lookup returns found: false cleanly
    const emptyCover = await fetch(`${baseUrl}/api/open-apis/cover?isbn=`);
    expect(emptyCover.status).toBe(200);
    const coverJson = await emptyCover.json();
    expect(coverJson.found).toBe(false);

    // Short author search returns empty candidate list cleanly
    const shortAuthor = await fetch(`${baseUrl}/api/open-apis/search-authors?q=a`);
    expect(shortAuthor.status).toBe(200);
    const authorJson = await shortAuthor.json();
    expect(authorJson.authors).toEqual([]);
  });

  it('appends polite mailto and optional OPENALEX_API_KEY to OpenAlex URLs', () => {
    const prevKey = process.env.OPENALEX_API_KEY;
    try {
      delete process.env.OPENALEX_API_KEY;
      const u1 = withOpenAlexParams('https://api.openalex.org/authors?search=Amit');
      expect(u1).toContain('mailto=');
      expect(u1).not.toContain('api_key=');

      process.env.OPENALEX_API_KEY = 'oa_test_key_123';
      const u2 = withOpenAlexParams('https://api.openalex.org/authors?search=Amit');
      expect(u2).toContain('mailto=');
      expect(u2).toContain('api_key=oa_test_key_123');
    } finally {
      if (prevKey === undefined) delete process.env.OPENALEX_API_KEY;
      else process.env.OPENALEX_API_KEY = prevKey;
    }
  });

  it('builds smart ORCID name queries for initials, comma-inverted, and full names', () => {
    const q1 = buildOrcidAuthorQueries('B S Murty');
    expect(q1.family).toBe('Murty');
    expect(q1.nameClauses[0]).toContain('given-names:"BS"');
    expect(q1.nameClauses[0]).toContain('given-names:B*');

    const q2 = buildOrcidAuthorQueries('Dr. B.S. Murty');
    expect(q2.family).toBe('Murty');
    expect(q2.nameClauses[0]).toContain('given-names:"BS"');

    const q3 = buildOrcidAuthorQueries('Murty, B. S.');
    expect(q3.family).toBe('Murty');
    expect(q3.nameClauses[0]).toContain('given-names:"BS"');

    const q4 = buildOrcidAuthorQueries('Murty B S');
    expect(q4.family).toBe('Murty');
    expect(q4.nameClauses[0]).toContain('given-names:"BS"');

    const q5 = buildOrcidAuthorQueries('Budaraju Srinivasa Murty');
    expect(q5.family).toBe('Murty');
    expect(q5.nameClauses[0]).toBe('given-names:"Budaraju" AND family-name:"Murty"');
    expect(q5.nameClauses[1]).toContain('given-names:"BS"');
  });

  it('guards VIAF batch standardization against multi-author or mismatched headings and decodes LaTeX dotless-i', () => {
    expect(
      isSafeViafPersonalMatch('Cetto, Ana María; de la Peña, Luis', {
        label: 'Cetto, Ana María',
        uri: 'https://viaf.org/viaf/123',
        nametype: 'personal',
      }),
    ).toBe(false);
    expect(
      isSafeViafPersonalMatch('Toyin Falola', {
        label: 'Toyin Falola International Conference',
        uri: 'https://viaf.org/viaf/456',
        nametype: 'corporate',
      }),
    ).toBe(false);
    expect(
      isSafeViafPersonalMatch('O\'Riordan, Lenton', {
        label: 'Smith, John',
        uri: 'https://viaf.org/viaf/789',
        nametype: 'personal',
      }),
    ).toBe(false);
    expect(
      isSafeViafPersonalMatch('Toyin Falola', {
        label: 'Falola, Toyin, 1953-',
        uri: 'https://viaf.org/viaf/109356800',
        nametype: 'personal',
      }),
    ).toBe(true);

    const parsed = parseBibtex(
      '@article{k1, title={Test}, author={Garc{\\\'\\i}a, Mar{\\\'\\i}a and Mart{\\\'\\i}nez, Jos{\\\'e}}, year={2025}}',
    );
    expect(parsed[0].authors).toEqual(['García, María', 'Martínez, José']);
  });

  it('filters short junk OpenLibrary notes from 520 abstracts', () => {
    expect(isMeaningfulAbstract('British Academy English.')).toBe(false);
    expect(isMeaningfulAbstract('Short note.')).toBe(false);
    expect(
      isMeaningfulAbstract(
        'This book examines climate tipping points, ecological resilience, and global policy strategies across modern societies.',
      ),
    ).toBe(true);
  });

  it('supports server-side pagination, search, optional blank collection handle, and patched enriched CSV export', async () => {
    const csvLines = [
      'Title,Authors,Year,DOI,ISSN,Source title,Abstract',
      ...Array.from({ length: 12 }, (_, i) =>
        `"Research Paper #${i + 1} on ${i % 2 === 0 ? 'Quantum' : 'Biology'}","Author ${i + 1}",${2015 + (i % 10)},10.1000/test.${i + 1},1234-5678,"Test Journal",""`,
      ),
    ].join('\n');
    const buf = Buffer.from(csvLines, 'utf8');

    // Paginated preview (page 2, 5 rows/page) + blank collectionHandle
    const page2 = await scopusCsvToDublinCoreCsv(buf, {
      filename: 'test.csv',
      collectionHandle: '',
      previewLimit: 5,
      previewOffset: 5,
    });
    expect(page2.recordCount).toBe(12);
    expect(page2.filteredCount).toBe(12);
    expect(page2.rows).toHaveLength(5);
    expect(page2.rowIndices).toEqual([5, 6, 7, 8, 9]);
    expect(page2.rows[0][1]).toBe(''); // blank collection handle allowed

    // Search filter returns only Quantum rows (6 of 12)
    const filtered = await scopusCsvToDublinCoreCsv(buf, {
      filename: 'test.csv',
      collectionHandle: '',
      previewLimit: 50,
      previewOffset: 0,
      searchQuery: 'quantum',
    });
    expect(filtered.filteredCount).toBe(6);
    expect(filtered.rowIndices).toEqual([0, 2, 4, 6, 8, 10]);

    // Excel/CSV -> MARC pagination & search
    const marcPage = await buildMarcFromDelimitedMapping(buf, 'test.csv', {
      mappings: [
        { sourceColumn: 'Title', tag: '245', ind1: '0', ind2: '0', subfield: 'a', splitDelimiter: '', enabled: true },
        { sourceColumn: 'Year', tag: '264', ind1: ' ', ind2: '1', subfield: 'c', splitDelimiter: '', enabled: true },
      ],
      previewLimit: 4,
      previewOffset: 4,
      searchQuery: 'Biology',
    });
    expect(marcPage.totalRecords).toBe(12);
    expect(marcPage.filteredRecords).toBe(6);
    expect(marcPage.records).toHaveLength(2); // 6 matched - offset 4 = 2 remaining

    // Citations pagination + blank handle
    const risText = Array.from({ length: 8 }, (_, i) => `TY  - JOUR\nTI  - Cite Paper ${i + 1}\nPY  - 2024\nER  - `).join('\n\n');
    const citPage = citationsToDublinCore(Buffer.from(risText, 'utf8'), {
      filename: 'c.ris',
      collectionHandle: '',
      previewLimit: 3,
      previewOffset: 3,
    });
    expect(citPage.recordCount).toBe(8);
    expect(citPage.rows).toHaveLength(3);
    expect(citPage.rowIndices).toEqual([3, 4, 5]);

    // Export enriched CSV endpoint merges client chunk patches onto full dataset with zero API calls
    // AND updates the `collection` column on patched rows to the user's latest Collection Handle
    const form = new FormData();
    form.append('file', new Blob([csvLines], { type: 'text/csv' }), 'scopus.csv');
    form.append('module', 'scopus');
    form.append('collectionHandle', '123456789/99');
    const enrichedHeader = [...page2.header, 'dc.rights.uri', 'oa_pdf_url'];
    const patchedRow0 = new Array(enrichedHeader.length).fill('');
    patchedRow0[0] = '+';
    patchedRow0[1] = ''; // stale blank handle from before user typed a handle
    patchedRow0[enrichedHeader.indexOf('dc.title')] = 'Research Paper #1 on Quantum';
    patchedRow0[enrichedHeader.indexOf('dc.rights.uri')] = 'https://creativecommons.org/licenses/by/4.0/';
    patchedRow0[enrichedHeader.indexOf('oa_pdf_url')] = 'https://example.org/paper1.pdf';
    form.append('enrichedHeader', JSON.stringify(enrichedHeader));
    form.append('patches', JSON.stringify({ 0: patchedRow0 }));

    const expRes = await fetch(`${baseUrl}/api/open-apis/export-enriched-dc`, {
      method: 'POST',
      body: form,
    });
    expect(expRes.status).toBe(200);
    expect(expRes.headers.get('X-Record-Count')).toBe('12');
    const csvOut = await expRes.text();
    expect(csvOut).toContain('dc.rights.uri');
    expect(csvOut).toContain('https://example.org/paper1.pdf');
    expect(csvOut).toContain('+,123456789/99,Research Paper #1 on Quantum');
    expect(csvOut).toContain('Research Paper #12 on Biology');
  });

  it('reflects enrichment in BibTeX/RIS MARC21 preview & export, supports deletedIndices across all modules, and converts Scopus/WoS to MARC21 for Workbench handoff', async () => {
    const risText = [
      'TY  - JOUR\nTI  - First Article Without Abstract\nAU  - Sharma, Ananya\nPY  - 2024\nJO  - Library Tech\nER  - ',
      'TY  - JOUR\nTI  - Second Article To Delete\nAU  - Patel, Rohan\nPY  - 2025\nJO  - Library Tech\nER  - ',
    ].join('\n\n');

    const enrichedHeader = [
      'id',
      'collection',
      'dc.title',
      'dc.contributor.author',
      'dc.subject',
      'dc.description.abstract',
      'dc.publisher',
      'dc.date.issued',
      'dc.type',
      'dc.identifier.doi',
      'dc.identifier.isbn',
      'dc.identifier.issn',
      'dc.identifier.uri',
      'dc.source',
      'dc.language.iso',
      'dc.description.provenance',
      'dc.rights',
      'dc.rights.uri',
      'oa_pdf_url',
    ];
    const patchRow0 = new Array(enrichedHeader.length).fill('');
    patchRow0[enrichedHeader.indexOf('dc.description.abstract')] =
      'Enriched OpenAlex abstract describing automated MARC workflows.';
    patchRow0[enrichedHeader.indexOf('dc.subject')] = 'Library Automation||Cataloging';
    patchRow0[enrichedHeader.indexOf('dc.identifier.doi')] = '10.1234/enriched.2024';
    patchRow0[enrichedHeader.indexOf('dc.rights')] = 'Open Access (gold)';
    patchRow0[enrichedHeader.indexOf('dc.rights.uri')] = 'https://creativecommons.org/licenses/by/4.0/';
    patchRow0[enrichedHeader.indexOf('oa_pdf_url')] = 'https://example.org/enriched.pdf';

    // 1. BibTeX/RIS MARC21 preview includes enriched fields + individual marcRecords cards
    const prevForm = new FormData();
    prevForm.append('file', new Blob([risText], { type: 'text/plain' }), 'sample.ris');
    prevForm.append('enrichedHeader', JSON.stringify(enrichedHeader));
    prevForm.append('patches', JSON.stringify({ 0: patchRow0 }));
    const prevRes = await fetch(`${baseUrl}/api/citations/preview`, { method: 'POST', body: prevForm });
    expect(prevRes.status).toBe(200);
    const prevJson = await prevRes.json();
    expect(prevJson.marcRecords).toHaveLength(2);
    expect(prevJson.previewMrk).toContain('=520');
    expect(prevJson.previewMrk).toContain('Enriched OpenAlex abstract');
    expect(prevJson.previewMrk).toContain('=650  \\0$aLibrary Automation');
    expect(prevJson.previewMrk).toContain('=024  7\\$a10.1234/enriched.2024$2doi');
    expect(prevJson.previewMrk).toContain('=506  0\\$aOpen Access (gold)');
    expect(prevJson.previewMrk).toContain('=540  \\\\$ahttps://creativecommons.org/licenses/by/4.0/');
    expect(prevJson.previewMrk).toContain('https://example.org/enriched.pdf');

    // 2. BibTeX/RIS MARC export applies BOTH enriched patches AND deletedIndices
    const convForm = new FormData();
    convForm.append('file', new Blob([risText], { type: 'text/plain' }), 'sample.ris');
    convForm.append('target', 'mrk');
    convForm.append('enrichedHeader', JSON.stringify(enrichedHeader));
    convForm.append('patches', JSON.stringify({ 0: patchRow0 }));
    convForm.append('deletedIndices', JSON.stringify([1]));
    const convRes = await fetch(`${baseUrl}/api/citations/convert`, { method: 'POST', body: convForm });
    expect(convRes.status).toBe(200);
    expect(convRes.headers.get('X-Record-Count')).toBe('1');
    const mrkOut = await convRes.text();
    expect(mrkOut).toContain('First Article Without Abstract');
    expect(mrkOut).toContain('Enriched OpenAlex abstract');
    expect(mrkOut).not.toContain('Second Article To Delete');

    // 3. Scopus -> MARC21 Workbench handoff (/api/open-apis/export-dc-as-marc) respects enriched patches & deletedIndices
    const scopusCsv = [
      'Title,Authors,Year,DOI,ISSN,Source title,Abstract',
      '"Quantum Cataloging","Kumar, A.",2025,"10.1000/q1","1234-5678","Journal A",""',
      '"Deleted Paper","Singh, B.",2024,"10.1000/q2","1234-5678","Journal B",""',
    ].join('\n');
    const handoffForm = new FormData();
    handoffForm.append('file', new Blob([scopusCsv], { type: 'text/csv' }), 'scopus.csv');
    handoffForm.append('module', 'scopus');
    handoffForm.append('outputFormat', 'mrk');
    handoffForm.append('deletedIndices', JSON.stringify([1]));
    const handoffRes = await fetch(`${baseUrl}/api/open-apis/export-dc-as-marc`, {
      method: 'POST',
      body: handoffForm,
    });
    expect(handoffRes.status).toBe(200);
    expect(handoffRes.headers.get('X-Record-Count')).toBe('1');
    const scopusMrk = await handoffRes.text();
    expect(scopusMrk).toContain('Quantum Cataloging');
    expect(scopusMrk).toContain('=024  7\\$a10.1000/q1$2doi');
    expect(scopusMrk).not.toContain('Deleted Paper');

    // 4. Scopus CSV export & Excel/CSV -> MARC export both honor deletedIndices and guard against deleting all rows
    const scopusDelForm = new FormData();
    scopusDelForm.append('file', new Blob([scopusCsv], { type: 'text/csv' }), 'scopus.csv');
    scopusDelForm.append('deletedIndices', JSON.stringify([0, 1]));
    const scopusAllDel = await fetch(`${baseUrl}/api/scopus-to-dc`, {
      method: 'POST',
      body: scopusDelForm,
    });
    expect(scopusAllDel.status).toBe(400);

    const delimForm = new FormData();
    delimForm.append('file', new Blob([scopusCsv], { type: 'text/csv' }), 'books.csv');
    delimForm.append('outputFormat', 'mrk');
    delimForm.append(
      'mappings',
      JSON.stringify([
        { sourceColumn: 'Title', tag: '245', ind1: '0', ind2: '0', subfield: 'a', splitDelimiter: '', enabled: true },
      ]),
    );
    delimForm.append('deletedIndices', JSON.stringify([0]));
    const delimRes = await fetch(`${baseUrl}/api/delimited-to-marc/convert`, {
      method: 'POST',
      body: delimForm,
    });
    expect(delimRes.status).toBe(200);
    expect(delimRes.headers.get('X-Record-Count')).toBe('1');
    const delimMrk = await delimRes.text();
    expect(delimMrk).toContain('Deleted Paper');
    expect(delimMrk).not.toContain('Quantum Cataloging');
  });
});
