import app from '../src/index.js';
import {
  applyDublinCoreDeduplication,
  detectDublinCoreDuplicates,
} from '../src/lib/dublinCoreUtils.js';
import {
  deduplicateMarcItems,
  detectMarcDuplicates,
  isbnToIsbn13Key,
} from '../src/lib/marcDedup.js';
import { applyMarcOperations } from '../src/lib/marcOperations.js';
import { parseMarcMnemonic, writeMarcMnemonic } from '../src/lib/marcMnemonic.js';

describe('Advanced Deduplication & Holdings Merge Engine (All 5 Modules)', () => {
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

  it('normalizes ISBN-10 and ISBN-13 to the same dedup key', () => {
    // Design Patterns: ISBN-10 0-201-63361-2 <-> ISBN-13 978-0-201-63361-0
    expect(isbnToIsbn13Key('0-201-63361-2 (hardcover)')).toBe('9780201633610');
    expect(isbnToIsbn13Key('978-0-201-63361-0')).toBe('9780201633610');
    expect(isbnToIsbn13Key('9780201633610')).toBe('9780201633610');
  });

  it('Dublin Core dedup supports matchBy modes and richest / merge / first / last strategies', () => {
    const mappedRows = [
      {
        'dc.title': 'Quantum Computing Basics',
        'dc.date.issued': '2024',
        'dc.identifier.doi': '10.1000/qc-1',
        'dc.contributor.author': 'Sharma, A.',
        'dc.subject': 'Physics',
        'dc.description.abstract': '',
      },
      {
        'dc.title': 'Quantum Computing Basics:',
        'dc.date.issued': '2024',
        'dc.identifier.doi': 'https://doi.org/10.1000/QC-1',
        'dc.contributor.author': 'Sharma, A.||Patel, R.',
        'dc.subject': 'Quantum Computing',
        'dc.description.abstract':
          'A comprehensive introduction to quantum gates, entanglement, and algorithms for students.',
      },
      {
        'dc.title': 'Quantum Computing Basics',
        'dc.date.issued': '2023',
        'dc.identifier.doi': '',
        'dc.contributor.author': 'Sharma, A.',
        'dc.subject': 'Education',
        'dc.description.abstract': '',
      },
    ];

    // Match by DOI only: rows 0 & 1 match, row 2 (no DOI) stays distinct
    const byDoi = detectDublinCoreDuplicates(mappedRows, { matchBy: 'doi' });
    expect(byDoi.duplicateCount).toBe(1);
    expect(byDoi.duplicateGroups).toHaveLength(1);
    expect(byDoi.duplicateGroups[0].items.find((it) => it.recommended).rowIndex).toBe(1);

    // Match by title-year: rows 0 & 1 match (2024), row 2 (2023) stays distinct
    const byTitleYear = detectDublinCoreDuplicates(mappedRows, { matchBy: 'title-year' });
    expect(byTitleYear.duplicateCount).toBe(1);

    // Match by title only: all 3 rows collapse into 1 group (2 duplicates)
    const byTitle = detectDublinCoreDuplicates(mappedRows, { matchBy: 'title' });
    expect(byTitle.duplicateCount).toBe(2);

    // Strategy: richest -> picks row 1 (has abstract) over stub row 0
    const richest = applyDublinCoreDeduplication(mappedRows, {
      matchBy: 'doi',
      strategy: 'richest',
    });
    expect(richest.rows).toHaveLength(2);
    expect(richest.rows[0]['dc.description.abstract']).toContain('comprehensive introduction');

    // Strategy: merge -> keeps abstract from row 1 AND unions subjects from rows 0 + 1
    const merged = applyDublinCoreDeduplication(mappedRows, {
      matchBy: 'doi',
      strategy: 'merge',
    });
    expect(merged.rows).toHaveLength(2);
    expect(merged.rows[0]['dc.description.abstract']).toContain('comprehensive introduction');
    expect(merged.rows[0]['dc.subject']).toContain('Physics');
    expect(merged.rows[0]['dc.subject']).toContain('Quantum Computing');

    // Strategy: first -> keeps stub row 0
    const first = applyDublinCoreDeduplication(mappedRows, {
      matchBy: 'doi',
      strategy: 'first',
    });
    expect(first.rows[0]['dc.description.abstract']).toBe('');
  });

  it('MARC dedup matches ISBN-10 <-> ISBN-13, merges Koha 952 holdings, and detects duplicate 952$p barcodes', () => {
    const mrk = [
      '=LDR  00300nam a2200121 i 4500',
      '=001  REC-001',
      '=020  \\\\$a0-201-63361-2',
      '=245  00$aDesign Patterns',
      '=952  \\\\$aIITHLIB$bIITHLIB$pACC-1001$yBK',
      '',
      '=LDR  00400nam a2200145 i 4500',
      '=001  REC-002',
      '=020  \\\\$a9780201633610',
      '=050  \\0$aQA76.64$b.D47 1995',
      '=245  00$aDesign Patterns :$belements of reusable object-oriented software',
      '=520  \\\\$aClassic software engineering catalog of 23 reusable design patterns.',
      '=650  \\0$aSoftware patterns.',
      '=952  \\\\$aIITHLIB$bIITHLIB$pACC-1002$yBK',
      '',
      '=LDR  00300nam a2200121 i 4500',
      '=001  REC-003',
      '=020  \\\\$a9780131103627',
      '=245  00$aThe C Programming Language',
      '=952  \\\\$aIITHLIB$bIITHLIB$pACC-1002$yBK',
    ].join('\n');

    const records = parseMarcMnemonic(mrk);
    expect(records).toHaveLength(3);

    // ISBN detection matches REC-001 (ISBN-10) & REC-002 (ISBN-13) and recommends richer REC-002
    const isbnScan = detectMarcDuplicates(records, { matchBy: '020' });
    expect(isbnScan.duplicateCount).toBe(1);
    expect(isbnScan.duplicateGroups).toHaveLength(1);
    expect(isbnScan.duplicateGroups[0].items.find((i) => i.recommended).rowIndex).toBe(1);

    // Barcode 952$p scan catches ACC-1002 shared between REC-002 and REC-003
    const barcodeScan = detectMarcDuplicates(records, { matchBy: '952p' });
    expect(barcodeScan.duplicateCount).toBe(1);
    expect(barcodeScan.duplicateGroups[0].reason).toBe('Barcode (952$p)');
    expect(barcodeScan.duplicateGroups[0].key).toBe('ACC-1002');

    // merge952 via deduplicateMarcItems: combines REC-001 + REC-002 into 1 biblio with BOTH 952 barcodes!
    const { items: merged952Items, duplicatesRemoved } = deduplicateMarcItems(
      records.map((r, i) => ({ rec: r, origIdx: i })),
      { by: '020', strategy: 'merge952' },
    );
    expect(duplicatesRemoved).toBe(1);
    expect(merged952Items).toHaveLength(2);
    const designRec = merged952Items[0].rec;
    const holdings = designRec.fields.filter((f) => f.tag === '952');
    expect(holdings).toHaveLength(2);
    const barcodes = holdings
      .map((f) => f.subfields.find((sf) => sf.code === 'p')?.value)
      .sort();
    expect(barcodes).toEqual(['ACC-1001', 'ACC-1002']);

    // applyMarcOperations with strategy='merge' keeps richest bib fields (520, 650, 050) + BOTH 952 holdings
    const opResult = applyMarcOperations(records, [
      { type: 'deduplicate', by: '020', strategy: 'merge' },
    ]);
    expect(opResult.records).toHaveLength(2);
    expect(opResult.stats.duplicatesRemoved).toBe(1);
    expect(opResult.stats.modifiedRecords).toBe(1);
    const mergedBib = opResult.records[0];
    expect(mergedBib.fields.some((f) => f.tag === '520')).toBe(true);
    expect(mergedBib.fields.some((f) => f.tag === '650')).toBe(true);
    expect(mergedBib.fields.filter((f) => f.tag === '952')).toHaveLength(2);
  });

  it('POST /api/marc/duplicates and POST /api/marc/join support Match By + Merge 952 Holdings', async () => {
    const mrk1 = [
      '=LDR  00300nam a2200121 i 4500',
      '=020  \\\\$a9780201633610',
      '=245  00$aDesign Patterns',
      '=952  \\\\$aMAIN$bMAIN$pBAR-01$yBK',
    ].join('\n');
    const mrk2 = [
      '=LDR  00300nam a2200121 i 4500',
      '=020  \\\\$a0201633612',
      '=245  00$aDesign Patterns',
      '=520  \\\\$aDetailed software engineering reference on object-oriented design patterns.',
      '=952  \\\\$aMAIN$bMAIN$pBAR-02$yBK',
    ].join('\n');

    // Scan combined .mrk with /api/marc/duplicates
    const scanForm = new FormData();
    scanForm.append('file', new Blob([`${mrk1}\n\n${mrk2}`], { type: 'text/plain' }), 'dups.mrk');
    scanForm.append('matchBy', '020');
    const scanRes = await fetch(`${baseUrl}/api/marc/duplicates`, { method: 'POST', body: scanForm });
    expect(scanRes.status).toBe(200);
    const scanJson = await scanRes.json();
    expect(scanJson.duplicateCount).toBe(1);
    expect(scanJson.duplicateGroups).toHaveLength(1);

    // Join 2 files with deduplicateBy='020' & dedupStrategy='merge'
    const joinForm = new FormData();
    joinForm.append('files', new Blob([mrk1], { type: 'text/plain' }), 'a.mrk');
    joinForm.append('files', new Blob([mrk2], { type: 'text/plain' }), 'b.mrk');
    joinForm.append('outputFormat', 'mrk');
    joinForm.append('deduplicateBy', '020');
    joinForm.append('dedupStrategy', 'merge');
    const joinRes = await fetch(`${baseUrl}/api/marc/join`, { method: 'POST', body: joinForm });
    expect(joinRes.status).toBe(200);
    expect(joinRes.headers.get('X-Record-Count')).toBe('1');
    const joinedMrk = await joinRes.text();
    expect(joinedMrk).toContain('$pBAR-01');
    expect(joinedMrk).toContain('$pBAR-02');
    expect(joinedMrk).toContain('=520');
  });

  it('Excel/CSV -> MARC /inspect detects duplicates and /convert merges 952 holdings cleanly', async () => {
    const csv = [
      'Title,Author,ISBN,Barcode,Branch',
      'Clean Code,Martin Robert C.,9780132350884,CC-001,IITHLIB',
      'Clean Code,Martin Robert C.,978-0-13-235088-4,CC-002,IITHLIB',
      'Refactoring,Fowler Martin,9780134757599,RF-001,IITHLIB',
    ].join('\n');

    const inspectForm = new FormData();
    inspectForm.append('file', new Blob([csv], { type: 'text/csv' }), 'books.csv');
    const inspectRes = await fetch(`${baseUrl}/api/delimited-to-marc/inspect`, {
      method: 'POST',
      body: inspectForm,
    });
    expect(inspectRes.status).toBe(200);
    const inspectJson = await inspectRes.json();
    expect(inspectJson.duplicateCount).toBe(1);
    expect(inspectJson.duplicateGroups).toHaveLength(1);

    const convertForm = new FormData();
    convertForm.append('sessionId', inspectJson.sessionId);
    convertForm.append('mappings', JSON.stringify(inspectJson.mappings));
    convertForm.append('outputFormat', 'mrk');
    convertForm.append('deduplicate', 'true');
    convertForm.append('dedupMatchBy', '020');
    convertForm.append('dedupStrategy', 'merge952');

    const convertRes = await fetch(`${baseUrl}/api/delimited-to-marc/convert`, {
      method: 'POST',
      body: convertForm,
    });
    expect(convertRes.status).toBe(200);
    expect(convertRes.headers.get('X-Record-Count')).toBe('2');
    const outMrk = await convertRes.text();
    const outRecs = parseMarcMnemonic(outMrk);
    expect(outRecs).toHaveLength(2);
    const cleanCodeRec = outRecs[0];
    expect(cleanCodeRec.fields.filter((f) => f.tag === '952')).toHaveLength(2);
    expect(writeMarcMnemonic([cleanCodeRec])).toContain('$pCC-001');
    expect(writeMarcMnemonic([cleanCodeRec])).toContain('$pCC-002');
  });

  it('Scopus & BibTeX routes return duplicateGroups and apply merge strategy in CSV & MARC export', async () => {
    const scopusCsv = [
      'Authors,Title,Year,Source title,DOI,EID,Abstract,Author Keywords',
      '"Doe, J.","Neural Search",2024,"AI Journal","10.1000/ns-1","2-s2.0-111","","Information Retrieval"',
      '"Doe, J.; Smith, K.","Neural Search",2024,"AI Journal","10.1000/ns-1","2-s2.0-112","Full abstract for neural search benchmark evaluation across corpora.","Deep Learning"',
    ].join('\n');

    const scopusPrevForm = new FormData();
    scopusPrevForm.append('file', new Blob([scopusCsv], { type: 'text/csv' }), 'scopus.csv');
    scopusPrevForm.append('dedupMatchBy', 'doi');
    scopusPrevForm.append('dedupStrategy', 'merge');
    scopusPrevForm.append('deduplicate', 'true');
    const scopusPrevRes = await fetch(`${baseUrl}/api/scopus-to-dc/preview`, {
      method: 'POST',
      body: scopusPrevForm,
    });
    expect(scopusPrevRes.status).toBe(200);
    const scopusPrev = await scopusPrevRes.json();
    expect(scopusPrev.duplicateCount).toBe(1);
    expect(scopusPrev.duplicateGroups).toHaveLength(1);
    expect(scopusPrev.recordCount).toBe(1);

    const bib = [
      '@article{a1, author={Doe, Jane}, title={Graph Models}, year={2025}, doi={10.1000/gm-1}, keywords={Graphs}}',
      '@article{a2, author={Doe, Jane and Roe, John}, title={Graph Models}, year={2025}, doi={10.1000/gm-1}, abstract={Comprehensive study of graph neural architectures.}, keywords={Deep Learning}}',
    ].join('\n\n');

    const bibForm = new FormData();
    bibForm.append('file', new Blob([bib], { type: 'text/plain' }), 'refs.bib');
    bibForm.append('outputFormat', 'mrk');
    bibForm.append('deduplicate', 'true');
    bibForm.append('dedupMatchBy', 'doi');
    bibForm.append('dedupStrategy', 'merge');
    const bibRes = await fetch(`${baseUrl}/api/citations/convert`, {
      method: 'POST',
      body: bibForm,
    });
    expect(bibRes.status).toBe(200);
    expect(bibRes.headers.get('X-Record-Count')).toBe('1');
    const bibMrk = await bibRes.text();
    expect(bibMrk).toContain('Comprehensive study of graph neural architectures.');
  });
});
