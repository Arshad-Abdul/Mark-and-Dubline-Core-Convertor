import app from '../src/index.js';
import { parseMarcMnemonic } from '../src/lib/marcMnemonic.js';
import { parseMarcBinary, writeMarcBinary } from '../src/lib/marcBinary.js';
import { parseFieldContent } from '../src/lib/fieldFormat.js';
import { applyMarcOperations, DELETED_RECORD_SENTINEL } from '../src/lib/marcOperations.js';
import { parseBarcodePattern } from '../src/lib/kohaHoldings.js';
import { computeKohaReadiness } from '../src/lib/validate.js';
import { detectMarcDuplicates, mergeMarcRecords } from '../src/lib/marcDedup.js';
import { csvToGrid, gridToRecords, recordsToGrid } from '../src/lib/tabular.js';
import { buildMarcFromDelimitedMapping } from '../src/lib/delimitedToMarc.js';
import { scopusCsvToDublinCoreCsv } from '../src/lib/scopusDublinCore.js';
import { citationsToDublinCore, citationsToMarcRecords, parseBibtex, parseRis } from '../src/lib/citationParser.js';
import { applyDublinCoreUserTransforms, detectDublinCoreDuplicates } from '../src/lib/dublinCoreUtils.js';
import { mergeModuleFiles } from '../src/lib/multiFileMerge.js';
import { getCached, setCached } from '../src/lib/externalApiClient.js';
import { enrichDublinCoreGrid } from '../src/lib/openScholarlyApis.js';

describe('Comprehensive System Deep Audit Rectification Suite', () => {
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

  it('P0-1: parses empty adjacent subfields ($a$e, $a$b$c) without swallowing next subfield while keeping currency literals ($49.99)', () => {
    const f100 = parseFieldContent('100', '1\\$a$eauthor.').subfields;
    expect(f100).toEqual([
      { code: 'a', value: '' },
      { code: 'e', value: 'author.' },
    ]);

    const f264 = parseFieldContent('264', '\\1$a$b$c2026.').subfields;
    expect(f264).toEqual([
      { code: 'a', value: '' },
      { code: 'b', value: '' },
      { code: 'c', value: '2026.' },
    ]);

    const f020Price = parseFieldContent('020', '\\\\$a9780190050108$c$49.99').subfields;
    expect(f020Price).toEqual([
      { code: 'a', value: '9780190050108' },
      { code: 'c', value: '$49.99' },
    ]);

    const f020SingleDigit = parseFieldContent('020', '\\\\$a9780190050108$c$5').subfields;
    expect(f020SingleDigit).toEqual([
      { code: 'a', value: '9780190050108' },
      { code: 'c', value: '$5' },
    ]);
  });

  it('P0-2: staged recordEdits ({ mrk, appliedOpIds }) allow subsequent batch ops on top & pre-op deletions never consume sequential barcodes', () => {
    const records = parseMarcMnemonic(
      [
        '=LDR  00100nam a2200049 i 4500\n=001  R1\n=245  00$aBook One',
        '=LDR  00100nam a2200049 i 4500\n=001  R2\n=245  00$aBook Two (To Delete)',
        '=LDR  00100nam a2200049 i 4500\n=001  R3\n=245  00$aBook Three',
      ].join('\n\n'),
    );

    const ops = [
      { id: 'op1', type: 'addField', tag: '942', ind1: ' ', ind2: ' ', content: '$cBK' },
      {
        id: 'op2',
        type: 'koha952',
        actionMode: 'add',
        homeBranch: 'IITH',
        holdingBranch: 'IITH',
        location: 'GEN',
        itemType: 'BK',
        barcodeMode: 'sequential',
        barcodePrefix: 'ACC',
        barcodeStart: 1,
        barcodePadDigits: 3,
      },
    ];

    // Record 0 was manually edited AFTER op1 was queued (appliedOpIds: ['op1']); op2 was added AFTER the edit!
    // Record 1 is deleted pre-ops and MUST NOT consume ACC002!
    const edits = {
      0: {
        mrk: '=LDR  00100nam a2200049 i 4500\n=001  R1\n=245  00$aBook One Edited\n=942  \\\\$cBK',
        appliedOpIds: ['op1'],
      },
      1: DELETED_RECORD_SENTINEL,
    };

    const { records: out } = applyMarcOperations(records, ops, edits);
    expect(out).toHaveLength(2);
    // Book One keeps manual edit AND receives op2's Koha 952 ACC001!
    expect(out[0].fields.find((f) => f.tag === '245').subfields[0].value).toBe('Book One Edited');
    const b0 = out[0].fields.find((f) => f.tag === '952')?.subfields.find((s) => s.code === 'p')?.value;
    // Book Three gets ACC002 (NOT ACC003, because deleted Book Two did not consume a barcode!)
    const b1 = out[1].fields.find((f) => f.tag === '952')?.subfields.find((s) => s.code === 'p')?.value;
    expect(b0).toBe('ACC001');
    expect(b1).toBe('ACC002');
  });

  it('P0-3: explicit =LDR record with duplicate 245 or 001 is NOT shredded into separate records', () => {
    const mrk = [
      '=LDR  00200nam a2200085 i 4500',
      '=001  DUP1',
      '=001  DUP2',
      '=245  00$aMain Title',
      '=245  00$aDuplicate Title Line',
    ].join('\n');

    const parsed = parseMarcMnemonic(mrk);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].fields.filter((f) => f.tag === '245')).toHaveLength(2);

    const single = parseMarcMnemonic(`${mrk}\n=LDR  00100nam a2200049 i 4500\n=245  00$aIgnored Split`, {
      singleRecord: true,
    });
    expect(single).toHaveLength(1);
  });

  it('P0-4: writeMarcBinary repairs blank Leader, empty indicators, and strips ISO 2709 delimiters from values', () => {
    const dirtyRecord = {
      leader: '',
      fields: [
        {
          tag: '245',
          ind1: '',
          ind2: '',
          subfields: [{ code: 'a', value: 'Clean\x1dTitle\x1eWith\x1fDelims' }],
        },
      ],
    };
    const buf = writeMarcBinary([dirtyRecord]);
    const roundTrip = parseMarcBinary(buf);
    expect(roundTrip).toHaveLength(1);
    expect(roundTrip[0].leader.slice(10, 12)).toBe('22');
    expect(roundTrip[0].leader.slice(20, 24)).toBe('4500');
    expect(roundTrip[0].fields[0].ind1).toBe(' ');
    expect(roundTrip[0].fields[0].ind2).toBe(' ');
    expect(roundTrip[0].fields[0].subfields[0].value).toBe('Clean Title With Delims');
  });

  it('P0-5: POST /api/marc/join runs ops post-combine so sequential 952$p barcodes never duplicate across files & respects dedupStrategy', async () => {
    const fileA = '=LDR  00100nam a2200049 i 4500\n=001  A1\n=245  00$aFile A Book 1\n\n=LDR  00100nam a2200049 i 4500\n=001  A2\n=245  00$aFile A Book 2';
    const fileB = '=LDR  00100nam a2200049 i 4500\n=001  A1\n=245  00$aFile B Richer Copy\n=520  \\\\$aDetailed abstract here\n\n=LDR  00100nam a2200049 i 4500\n=001  B2\n=245  00$aFile B Book 2';

    const form = new FormData();
    form.append('files', new Blob([fileA], { type: 'text/plain' }), 'a.mrk');
    form.append('files', new Blob([fileB], { type: 'text/plain' }), 'b.mrk');
    form.append('outputFormat', 'mrk');
    form.append('deduplicateBy', '001');
    form.append('dedupStrategy', 'richest');
    form.append(
      'operations',
      JSON.stringify([
        {
          id: 'k1',
          type: 'koha952',
          actionMode: 'add',
          homeBranch: 'IITH',
          holdingBranch: 'IITH',
          location: 'GEN',
          itemType: 'BK',
          barcodeMode: 'sequential',
          barcodePrefix: 'J-',
          barcodeStart: 1,
          barcodePadDigits: 3,
        },
      ]),
    );

    const res = await fetch(`${baseUrl}/api/marc/join`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    const text = await res.text();
    const joined = parseMarcMnemonic(text);
    // 4 records -> 1 duplicate on 001=A1 removed -> 3 unique records
    expect(joined).toHaveLength(3);
    // Richest strategy kept File B's copy of A1 (has 520 abstract)!
    expect(joined.some((r) => r.fields.some((f) => f.tag === '520'))).toBe(true);
    // Barcodes are strictly sequential J-001, J-002, J-003 (ZERO cross-file collision!)
    const barcodes = joined.map(
      (r) => r.fields.find((f) => f.tag === '952')?.subfields.find((s) => s.code === 'p')?.value,
    );
    expect(barcodes).toEqual(['J-001', 'J-002', 'J-003']);
  });

  it('P0-10: Excel/CSV->MARC unifies split 020$a with 020$c, appends $2doi to 024 7, splits 100->700, supports barcodeStart=0, and continues barcodes on page 2', async () => {
    const csv = [
      'Title,Author,ISBN,Price,DOI',
      '"Book One","Smith, Alice; Doe, Bob","9780190050108; 9780190050092","Rs 950","10.1000/abc"',
      '"Book Two","Patel, Rohan","9780132350884","Rs 500","10.1000/def"',
      '"Book Three","Gupta, Meera","9780201633610","Rs 750","10.1000/ghi"',
    ].join('\n');

    const mappings = [
      { sourceColumn: 'Title', tag: '245', ind1: '1', ind2: '0', subfield: 'a', splitDelimiter: '', enabled: true },
      { sourceColumn: 'Author', tag: '100', ind1: '1', ind2: ' ', subfield: 'a', splitDelimiter: ';', enabled: true },
      { sourceColumn: 'ISBN', tag: '020', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: ';', enabled: true },
      { sourceColumn: 'Price', tag: '020', ind1: ' ', ind2: ' ', subfield: 'c', splitDelimiter: '', enabled: true },
      { sourceColumn: 'DOI', tag: '024', ind1: '7', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
    ];

    const defaultKoha952 = {
      enabled: true,
      actionMode: 'add',
      homeBranch: 'IITH',
      holdingBranch: 'IITH',
      location: 'GEN',
      itemType: 'BK',
      barcodeMode: 'sequential',
      barcodePrefix: 'B',
      barcodeStart: 0,
      barcodePadDigits: 3,
    };

    const full = await buildMarcFromDelimitedMapping(Buffer.from(csv, 'utf8'), 'books.csv', {
      mappings,
      defaultKoha952,
    });
    expect(full.records).toHaveLength(3);

    // Unified 020: no orphan 020 with only $c!
    const f020s = full.records[0].fields.filter((f) => f.tag === '020');
    expect(f020s).toHaveLength(2);
    expect(f020s[0].subfields).toEqual([
      { code: 'a', value: '9780190050108' },
      { code: 'c', value: 'Rs 950' },
    ]);

    // 024 7 automatically has $2doi
    const f024 = full.records[0].fields.find((f) => f.tag === '024');
    expect(f024.subfields.some((s) => s.code === '2' && s.value === 'doi')).toBe(true);

    // 100$a splitDelimiter emits 100 + 700 (not repeatable 100!)
    expect(full.records[0].fields.filter((f) => f.tag === '100')).toHaveLength(1);
    expect(full.records[0].fields.filter((f) => f.tag === '700')).toHaveLength(1);

    // barcodeStart = 0 starts at B000
    const barcodes = full.records.map(
      (r) => r.fields.find((f) => f.tag === '952')?.subfields.find((s) => s.code === 'p')?.value,
    );
    expect(barcodes).toEqual(['B000', 'B001', 'B002']);

    // Page 2 preview (offset 2, limit 1) MUST display B002 (NOT reset to B000!)
    const page2 = await buildMarcFromDelimitedMapping(Buffer.from(csv, 'utf8'), 'books.csv', {
      mappings,
      defaultKoha952,
      previewOffset: 2,
      previewLimit: 1,
    });
    expect(page2.records).toHaveLength(1);
    expect(
      page2.records[0].fields.find((f) => f.tag === '952')?.subfields.find((s) => s.code === 'p')?.value,
    ).toBe('B002');
  });

  it('P0-13: Scopus & Citations preview/QA/search reflect Open API enrichment patches & activeFilteredCount excludes deleted rows', async () => {
    const scopusCsv = [
      'Title,Authors,Year,DOI,Abstract',
      '"Quantum Sensors","Sharma, A.",2025,"10.1000/qs-1",""',
      '"Classical Optics","Patel, R.",2024,"10.1000/co-2","A comprehensive peer-reviewed study of classical optics and wave propagation."',
    ].join('\n');

    const before = await scopusCsvToDublinCoreCsv(Buffer.from(scopusCsv, 'utf8'), {
      filename: 'scopus.csv',
      previewLimit: 50,
    });
    expect(before.qaSummary.missingAbstract).toBe(1);

    // Patch row 0 with enriched abstract containing unique token "ENTANGLEMENT_QA_TOKEN"
    const absIdx = before.header.indexOf('dc.description.abstract');
    const patchedRow0 = [...before.rows[0]];
    patchedRow0[absIdx] = 'Enriched abstract discussing ENTANGLEMENT_QA_TOKEN in depth.';

    const after = await scopusCsvToDublinCoreCsv(Buffer.from(scopusCsv, 'utf8'), {
      filename: 'scopus.csv',
      previewLimit: 50,
      enrichedHeader: before.header,
      patches: { 0: patchedRow0 },
      searchQuery: 'ENTANGLEMENT_QA_TOKEN',
      deletedIndices: [0],
    });
    expect(after.qaSummary.missingAbstract).toBe(0);
    expect(after.filteredCount).toBe(1);
    expect(after.activeFilteredCount).toBe(0);
  });

  it('P0-15: multiFileMerge deduplicates headers case-insensitively & preserves .bib when merging only BibTeX files', async () => {
    const mergedTab = await mergeModuleFiles('scopus', [
      { buffer: Buffer.from('Title,Year\nBook A,2024\n', 'utf8'), originalname: 'part1.csv' },
      { buffer: Buffer.from('TITLE,DOI\nBook B,10.1000/b\n', 'utf8'), originalname: 'part2.csv' },
    ]);
    const headerLine = mergedTab.buffer.toString('utf8').split(/\r?\n/)[0];
    expect(headerLine).toBe('Title,Year,DOI');

    const mergedBib = await mergeModuleFiles('citations', [
      { buffer: Buffer.from('@article{a, title={Alpha}, year={2024}}', 'utf8'), originalname: 'one.bib' },
      { buffer: Buffer.from('@article{b, title={Beta}, year={2025}}', 'utf8'), originalname: 'two.bib' },
    ]);
    expect(mergedBib.filename.endsWith('.bib')).toBe(true);
    expect(mergedBib.totalRecords).toBe(2);
    expect(parseBibtex(mergedBib.buffer.toString('utf8'))).toHaveLength(2);
  });

  it('P0-16 & P0-17: citationsToMarcRecords supports pagination >50, inline dc.source/dc.type/dc.language.iso/oa_pdf_url edits, and multi-ISSN', () => {
    const entries = Array.from({ length: 65 }, (_, i) =>
      `@article{k${i}, title={Paper ${i}}, author={Author ${i}}, year={2025}, issn={1234-5678; 8765-4321}}`,
    ).join('\n\n');

    const marc = citationsToMarcRecords(Buffer.from(entries, 'utf8'), {
      filename: 'bulk.bib',
      previewLimit: 60,
      previewOffset: 0,
      cellEdits: {
        0: {
          'dc.source': 'Nature, Vol. 10, no. 2, pp. 1-9',
          'dc.language.iso': 'fr',
          oa_pdf_url: 'https://example.org/open.pdf',
        },
      },
    });
    expect(marc.filteredCount).toBe(65);
    expect(marc.records).toHaveLength(60); // Not clamped to 50!
    expect(marc.records[0].fields.filter((f) => f.tag === '022')).toHaveLength(2);
    expect(marc.records[0].fields.find((f) => f.tag === '041')?.subfields[0]?.value).toBe('fr');
    expect(marc.records[0].fields.find((f) => f.tag === '773')?.subfields[0]?.value).toBe(
      'Nature, Vol. 10, no. 2, pp. 1-9',
    );
    expect(
      marc.records[0].fields.some(
        (f) => f.tag === '856' && f.subfields.some((s) => s.value === 'https://example.org/open.pdf'),
      ),
    ).toBe(true);
  });

  it('P1-1, P1-2, P1-3, P1-4: literal $ replace, Koha barcode parser/readiness, Unicode/transitive dedup, and quoted 245 indicators', () => {
    // P1-1: Non-regex Find/Replace keeps $& literally
    const base = parseMarcMnemonic('=LDR  00100nam a2200049 i 4500\n=020  \\\\$a9780190050108$cPRICE');
    const { records: rep } = applyMarcOperations(base, [
      { type: 'editSubfield', tag: '020', subfield: 'c', action: 'replace', find: 'PRICE', replace: '$&100', useRegex: false },
    ]);
    expect(rep[0].fields[0].subfields[1].value).toBe('$&100');

    // P1-2: parseBarcodePattern keeps year prefix intact & computeKohaReadiness flags duplicate $p
    const pat = parseBarcodePattern('2024-ACC123');
    expect(pat.prefix).toBe('2024-ACC');
    expect(pat.number).toBe(123);

    const dupBarRecs = parseMarcMnemonic(
      [
        '=LDR  00200nam a2200085 i 4500\n=008  260101s2025    xx            000 0 eng d\n=245  00$aOne\n=942  \\\\$cBK\n=952  \\\\$aIITH$bIITH$pDUP-1$yBK',
        '=LDR  00200nam a2200085 i 4500\n=008  260101s2025    xx            000 0 eng d\n=245  00$aTwo\n=942  \\\\$cBK\n=952  \\\\$aIITH$bIITH$pDUP-1$yBK',
      ].join('\n\n'),
    );
    const readiness = computeKohaReadiness(dupBarRecs);
    expect(readiness.ready).toBe(0);
    expect(readiness.duplicateBarcodeBibs).toBe(2);

    // P1-3: Non-Latin Hindi title dedup + transitive Union-Find + unbarcoded 952 preservation
    const hindiRecs = parseMarcMnemonic(
      [
        '=LDR  00100nam a2200049 i 4500\n=245  00$aभारत का इतिहास\n=952  \\\\$aIITH$bIITH$cGEN$yBK',
        '=LDR  00100nam a2200049 i 4500\n=245  00$aभारत का इतिहास\n=952  \\\\$aIITH$bIITH$cGEN$yBK',
      ].join('\n\n'),
    );
    const clusterHindi = detectMarcDuplicates(hindiRecs, { matchBy: '245' });
    expect(clusterHindi.duplicateCount).toBe(1);
    const mergedHindi = mergeMarcRecords(hindiRecs[0], [hindiRecs[1]], {
      mergeFields: false,
      mergeHoldings: true,
    });
    expect(mergedHindi.record.fields.filter((f) => f.tag === '952')).toHaveLength(2);

    const chainRecs = parseMarcMnemonic(
      [
        '=LDR  00100nam a2200049 i 4500\n=020  \\\\$a9780190050108\n=245  00$aBook X',
        '=LDR  00100nam a2200049 i 4500\n=020  \\\\$a9780190050108\n=020  \\\\$a9780190050092\n=245  00$aBook X (Print)',
        '=LDR  00100nam a2200049 i 4500\n=020  \\\\$a9780190050092\n=245  00$aBook X (Edition 2)',
      ].join('\n\n'),
    );
    const transitive = detectMarcDuplicates(chainRecs, { matchBy: '020' });
    expect(transitive.duplicateGroups).toHaveLength(1);
    expect(transitive.duplicateGroups[0].items).toHaveLength(3);

    // P1-4: Quoted 245 title is NOT given non-filing 4
    const quoted = parseMarcMnemonic('=LDR  00100nam a2200049 i 4500\n=245  00$a"The Quoted Title"');
    const { records: indFixed } = applyMarcOperations(quoted, [{ type: 'fixIndicators' }]);
    expect(indFixed[0].fields[0].ind2).toBe('0');
  });

  it('P1-8: tabular round-trip escapes literal " | " inside subfields & joins repeated same-code subfields with " ; "', () => {
    const rec = {
      leader: '00200nam a2200085 i 4500',
      fields: [
        {
          tag: '245',
          ind1: '0',
          ind2: '0',
          subfields: [{ code: 'a', value: 'Logic | Set Theory' }],
        },
        {
          tag: '650',
          ind1: ' ',
          ind2: '0',
          subfields: [
            { code: 'a', value: 'Mathematics' },
            { code: 'x', value: 'History' },
            { code: 'x', value: 'Philosophy' },
          ],
        },
      ],
    };
    const grid = recordsToGrid([rec], { includeIndicators: true });
    const titleIdx = grid.header.indexOf('245$a');
    expect(grid.rows[0][titleIdx]).toBe('Logic \\| Set Theory');
    const xIdx = grid.header.indexOf('650$x');
    expect(grid.rows[0][xIdx]).toBe('History ; Philosophy');

    const rebuilt = gridToRecords({ header: grid.header, rows: grid.rows });
    expect(rebuilt[0].fields.find((f) => f.tag === '245').subfields[0].value).toBe('Logic | Set Theory');

    // Quoted TSV with embedded tab
    const tsv = '245$a\t264$c\n"Title\tWithTab"\t2026\n';
    const parsedTsv = csvToGrid(Buffer.from(tsv, 'utf8'));
    expect(parsedTsv.rows[0][0]).toBe('Title\tWithTab');
  });

  it('P1-25: BibTeX handles (...) inner parens, braced corporate authors, BibLaTeX date, empty language; RIS prefers JF over JO', () => {
    const bib = `@article(key1,
      title = {Quantum Study (Phase 2)},
      author = {{Research and Development} and Smith, John},
      date = {2025-04-12},
      journaltitle = {Journal of Testing}
    )`;
    const entries = parseBibtex(bib);
    expect(entries).toHaveLength(1);
    expect(entries[0].title).toBe('Quantum Study (Phase 2)');
    expect(entries[0].authors).toEqual(['Research and Development', 'Smith, John']);
    expect(entries[0].year).toBe('2025');
    expect(entries[0].language).toBe('');

    const ris = [
      'TY  - DATA',
      'TI  - Climate Dataset',
      'JO  - J. Clim.',
      'JF  - Journal of Climate Research',
      'PY  - 2025',
      'ER  -',
    ].join('\n');
    const risEntries = parseRis(ris);
    expect(risEntries[0].type).toBe('Dataset');
    expect(risEntries[0].journal).toBe('Journal of Climate Research');

    // Citation DC custom column rejects reserved id/collection & case-insensitive collisions
    const dc = citationsToDublinCore(Buffer.from(bib, 'utf8'), { filename: 'test.bib', skipCsv: true });
    const transformed = applyDublinCoreUserTransforms(dc.header, dc.rows, {
      customColumns: [
        { name: 'id', value: 'BAD' },
        { name: 'DC.TITLE', value: 'BAD' },
        { name: 'dc.campus', value: 'IITH' },
      ],
    });
    expect(transformed.allHeader.filter((h) => h.toLowerCase() === 'id')).toHaveLength(1);
    expect(transformed.allHeader.filter((h) => h.toLowerCase() === 'dc.title')).toHaveLength(1);
    expect(transformed.allHeader).toContain('dc.campus');

    // Unicode DC dedup handles non-Latin titles cleanly
    const dupDc = detectDublinCoreDuplicates([
      { 'dc.title': 'हिन्दी साहित्य', 'dc.date.issued': '2025' },
      { 'dc.title': 'हिन्दी साहित्य', 'dc.date.issued': '2025' },
    ]);
    expect(dupDc.duplicateCount).toBe(1);
  });

  it('Security & VPS Hardening: /merge-files rejects disallowed extensions & apiCache enforces byte budget', async () => {
    const form = new FormData();
    form.append('module', 'scopus');
    form.append('files', new Blob(['binary'], { type: 'application/octet-stream' }), 'malware.exe');
    const res = await fetch(`${baseUrl}/api/open-apis/merge-files`, { method: 'POST', body: form });
    expect(res.status).toBe(400);

    // Oversized single cache entry (>512 KB) is cleanly rejected instead of bloating RAM
    const huge = 'X'.repeat(600 * 1024);
    setCached('test-oversized-entry', huge, 60_000);
    expect(getCached('test-oversized-entry').hit).toBe(false);
  });

  it('Sort Fields batch op & DSpace custom includeColumns ordering preserve exact user order', () => {
    const outOfOrder = parseMarcMnemonic(
      [
        '=LDR  00200nam a2200085 i 4500',
        '=100  1\\$aFalola, Toyin',
        '=700  1\\$aHeaton, Matthew M.',
        '=245  00$aHistory of Nigeria',
        '=856  40$uhttps://primary.example.org',
        '=856  42$uhttps://cover.example.org',
        '=651  \\0$aNigeria',
      ].join('\n'),
    );
    const { records: sorted, stats } = applyMarcOperations(outOfOrder, [{ type: 'sortFields' }]);
    expect(stats.modifiedRecords).toBe(1);
    expect(sorted[0].fields.map((f) => f.tag)).toEqual(['100', '245', '651', '700', '856', '856']);
    // Same-tag repeatable 856 order preserved
    expect(sorted[0].fields[4].subfields[0].value).toBe('https://primary.example.org');
    expect(sorted[0].fields[5].subfields[0].value).toBe('https://cover.example.org');

    // Already sorted record is NOT flagged as modified
    const { stats: secondStats } = applyMarcOperations(sorted, [{ type: 'sortFields' }]);
    expect(secondStats.modifiedRecords).toBe(0);

    // Custom DSpace includeColumns ordering reorders both headers and row values
    const dcRes = applyDublinCoreUserTransforms(
      ['id', 'collection', 'dc.title', 'dc.date.issued', 'dc.publisher'],
      [['+', '123/4', 'My Paper', '2026', 'OUP']],
      {
        includeColumns: ['id', 'dc.date.issued', 'dc.title', 'dc.publisher'],
        applyColumnFilter: true,
      },
    );
    expect(dcRes.header).toEqual(['id', 'dc.date.issued', 'dc.title', 'dc.publisher']);
    expect(dcRes.rows[0]).toEqual(['+', '2026', 'My Paper', 'OUP']);
  });

  it('Enrichment tracks modifiedIndices / skippedDeleted honestly & citationsToMarcRecords emits RDA author comma and clean 773$g', async () => {
    const ris = [
      'TY  - JOUR',
      'TI  - Automated Institutional Repository Workflows',
      'AU  - Patel, Rohan',
      'AU  - Nair, Sneha',
      'JO  - Library Hi Tech',
      'VL  - 43',
      'IS  - 1',
      'SP  - 45',
      'EP  - 62',
      'PY  - 2025',
      'ER  -',
    ].join('\n');

    const { records } = citationsToMarcRecords(Buffer.from(ris, 'utf8'), { filename: 'sample.ris' });
    expect(records).toHaveLength(1);
    const f100 = records[0].fields.find((f) => f.tag === '100');
    const f700 = records[0].fields.find((f) => f.tag === '700');
    const f773 = records[0].fields.find((f) => f.tag === '773');
    expect(f100.subfields).toEqual([
      { code: 'a', value: 'Patel, Rohan,' },
      { code: 'e', value: 'author.' },
    ]);
    expect(f700.subfields).toEqual([
      { code: 'a', value: 'Nair, Sneha,' },
      { code: 'e', value: 'author.' },
    ]);
    expect(f773.subfields.find((s) => s.code === 'g').value).toBe('Vol. 43, no. 1 (2025), pp. 45-62');

    // Enrichment with 1 deleted row and 0 metadata updates reports modifiedIndices: [] & drops empty extra columns
    const enrichRes = await enrichDublinCoreGrid(
      {
        header: ['id', 'dc.title', 'dc.identifier.doi'],
        rows: [
          ['+', 'Deleted Paper', ''],
          ['+', 'Active Paper', ''],
        ],
      },
      {
        enrichAbstracts: false,
        enrichUnpaywall: true,
        findMissingDois: false,
        checkRetractions: false,
        verifyDoaj: true,
        deletedIndices: [0],
      },
    );
    expect(enrichRes.modifiedIndices).toEqual([]);
    expect(enrichRes.stats.checked).toBe(1);
    expect(enrichRes.stats.skippedDeleted).toBe(1);
    expect(enrichRes.stats.modifiedRows).toBe(0);
    expect(enrichRes.header).toEqual(['id', 'dc.title', 'dc.identifier.doi']);
  });

  it('Batch setLeader & set008 ops + Delimited material/language/country work cleanly and preserve byte offsets & 40-char 008', async () => {
    const recs = parseMarcMnemonic(
      [
        '=LDR  00520nmm  2200181   4500\n=008  220207s2022    xx                  eng d\n=245  00$aVendor eBook\n=264  \\1$aNew Delhi :$bOxford,$c2022.\n=856  40$uhttps://example.org/ebook',
        '=LDR  00610nas a2200205 i 4500\n=245  00$aIndian Journal of Testing\n=264  \\1$aHyderabad :$bIITH Press,$c2020.',
      ].join('\n\n'),
    );

    // 1. Batch setLeader: matchType nmm -> nam + UTF-8 + RDA (leaves serial nas untouched!)
    const { records: ldrUpdated } = applyMarcOperations(recs, [
      {
        type: 'setLeader',
        targetScope: 'matchType',
        matchTypeCode: 'm',
        matchBibLevel: 'm',
        typeCode: 'a',
        bibLevel: 'm',
        encoding: 'a',
        catalogingForm: 'i',
      },
    ]);
    expect(ldrUpdated[0].leader).toBe('00520nam a2200181 i 4500');
    expect(ldrUpdated[1].leader).toBe('00610nas a2200205 i 4500');

    // 2. Batch set008 updateExisting: auto country from 264$a (New Delhi/Hyderabad -> 'ii '), auto Online/Print, preserve existing 2022 year, build serial 9999 for missing 008
    const { records: f008Updated } = applyMarcOperations(ldrUpdated, [
      {
        type: 'set008',
        mode: 'updateExisting',
        countryMode: 'auto',
        formMode: 'auto',
        languageMode: 'fixed',
        languageCode: 'hin',
      },
    ]);
    const v0 = f008Updated[0].fields.find((f) => f.tag === '008').value;
    const v1 = f008Updated[1].fields.find((f) => f.tag === '008').value;
    expect(v0).toHaveLength(40);
    expect(v0.slice(7, 11)).toBe('2022'); // preserved original year
    expect(v0.slice(15, 18)).toBe('ii '); // New Delhi -> India
    expect(v0[23]).toBe('o'); // 856$u -> Online
    expect(v0.slice(35, 38)).toBe('hin');
    expect(v1).toHaveLength(40);
    expect(v1[6]).toBe('c'); // serial nas -> continuing
    expect(v1.slice(7, 15)).toBe('20209999');
    expect(v1.slice(15, 18)).toBe('ii '); // Hyderabad -> India
    expect(v1[23]).toBe(' '); // Print

    // 3. Excel/CSV -> MARC honors leaderMaterial (tm thesis), defaultLanguage (tel), defaultCountry (auto -> ii )
    const csv = 'Title,Place,Year\n"PhD Thesis on AI","Hyderabad","2025"\n';
    const mapped = await buildMarcFromDelimitedMapping(Buffer.from(csv, 'utf8'), 'theses.csv', {
      mappings: [
        { sourceColumn: 'Title', tag: '245', ind1: '0', ind2: '0', subfield: 'a', enabled: true },
        { sourceColumn: 'Place', tag: '264', ind1: ' ', ind2: '1', subfield: 'a', enabled: true },
        { sourceColumn: 'Year', tag: '264', ind1: ' ', ind2: '1', subfield: 'c', enabled: true },
      ],
      leaderMaterial: 'tm',
      defaultLanguage: 'tel',
      defaultCountry: 'auto',
    });
    expect(mapped.records[0].leader).toBe('00000ntm a2200000 i 4500');
    const thesis008 = mapped.records[0].fields.find((f) => f.tag === '008').value;
    expect(thesis008).toHaveLength(40);
    expect(thesis008.slice(7, 11)).toBe('2025');
    expect(thesis008.slice(15, 18)).toBe('ii ');
    expect(thesis008[24]).toBe('m'); // thesis code auto-set
    expect(thesis008.slice(35, 38)).toBe('tel');
  });
});
