import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import app from '../src/index.js';
import {
  applyDublinCoreUserTransforms,
  buildDublinCoreXlsxBuffer,
  validateDublinCoreGrid,
} from '../src/lib/dublinCoreUtils.js';
import { mergeModuleFiles } from '../src/lib/multiFileMerge.js';
import { checkRecordLinks } from '../src/lib/marcAudit.js';
import { parseMarcMnemonic } from '../src/lib/marcMnemonic.js';

describe('Cross-Module Parity Upgrades (12-Feature Suite)', () => {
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

  it('applyDublinCoreUserTransforms applies custom columns, bulk fill, cell edits, column picker, and year/search filters', () => {
    const baseHeader = [
      'id',
      'collection',
      'dc.title',
      'dc.contributor.author',
      'dc.date.issued',
      'dc.publisher',
      'dc.description.provenance',
    ];
    const rows = [
      ['+', '123456789/1', 'Old Paper', 'Doe, Jane', '2021', '', 'prov-1'],
      ['+', '123456789/1', 'Recent AI Paper', 'Sharma, A.', '2025', 'IEEE', 'prov-2'],
      ['+', '123456789/1', 'Deleted Paper', 'Patel, R.', '2025', '', 'prov-3'],
    ];

    const res = applyDublinCoreUserTransforms(baseHeader, rows, {
      customColumns: [{ name: 'dc.contributor.department', value: 'CSE' }],
      bulkFill: { 'dc.publisher': { value: 'IITH Press', onlyIfEmpty: true } },
      cellEdits: { '1': { 'dc.title': 'Recent AI Paper (Edited)' } },
      includeColumns: [
        'id',
        'collection',
        'dc.title',
        'dc.date.issued',
        'dc.publisher',
        'dc.contributor.department',
      ],
      deletedIndices: [2],
      yearFrom: '2024',
      yearTo: '2026',
      searchQuery: 'Edited',
      filterRows: true,
      applyColumnFilter: true,
    });

    expect(res.header).toEqual([
      'id',
      'collection',
      'dc.title',
      'dc.date.issued',
      'dc.publisher',
      'dc.contributor.department',
    ]);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toEqual([
      '+',
      '123456789/1',
      'Recent AI Paper (Edited)',
      '2025',
      'IEEE',
      'CSE',
    ]);
  });

  it('validateDublinCoreGrid flags missing title/author/DOI/abstract, invalid year, oversized >32K, and retracted rows', () => {
    const header = [
      'id',
      'dc.title',
      'dc.contributor.author',
      'dc.date.issued',
      'dc.identifier.doi',
      'dc.description.abstract',
    ];
    const rows = [
      ['+', 'Clean Research Article', 'Sharma, A.', '2025', '10.1000/ok', 'Valid abstract text.'],
      ['+', '', '', 'In press', '', 'X'.repeat(33000)],
    ];

    const qa = validateDublinCoreGrid(header, rows, { retractedIndices: [0] });
    expect(qa.summary.totalActive).toBe(2);
    expect(qa.summary.retracted).toBe(1);
    expect(qa.summary.missingTitle).toBe(1);
    expect(qa.summary.missingAuthor).toBe(1);
    expect(qa.summary.invalidYear).toBe(1);
    expect(qa.summary.missingDoi).toBe(1);
    expect(qa.summary.oversizedField).toBe(1);
    expect(qa.summary.cleanRows).toBe(0);
    expect(qa.issues.some((i) => i.kind === 'retracted' && i.rowIndex === 0)).toBe(true);
    expect(qa.issues.some((i) => i.kind === 'oversizedField' && i.rowIndex === 1)).toBe(true);
  });

  it('buildDublinCoreXlsxBuffer creates a valid text-formatted Excel (.xlsx) workbook', async () => {
    const buf = await buildDublinCoreXlsxBuffer(
      ['id', 'dc.title', 'dc.identifier.doi', 'dc.identifier.issn'],
      [['+', 'Sample Paper', '10.1000/123456', '0123-4567']],
      'DSpace Test',
    );
    expect(Buffer.isBuffer(buf)).toBe(true);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet('DSpace Test');
    expect(ws).toBeDefined();
    expect(ws.getRow(1).getCell(2).value).toBe('dc.title');
    expect(ws.getRow(2).getCell(3).value).toBe('10.1000/123456');
    expect(ws.getRow(2).getCell(4).numFmt).toBe('@');
  });

  it('mergeModuleFiles merges multi-file tabular CSVs with unioned headers and merges mixed .bib + .ris files', async () => {
    const csv1 = Buffer.from('Title,Author,Year\n"Paper A","Doe, J.",2024\n', 'utf8');
    const csv2 = Buffer.from('Title,DOI,Year\n"Paper B","10.1000/b",2025\n', 'utf8');
    const tabMerged = await mergeModuleFiles('scopus', [
      { buffer: csv1, originalname: 'scopus_2024.csv' },
      { buffer: csv2, originalname: 'scopus_2025.csv' },
    ]);
    expect(tabMerged.fileCount).toBe(2);
    expect(tabMerged.totalRecords).toBe(2);
    const text = tabMerged.buffer.toString('utf8');
    expect(text).toContain('Title,Author,Year,DOI');
    expect(text).toContain('Paper A');
    expect(text).toContain('Paper B');

    const bib = Buffer.from(
      '@article{k1,\n  title = {BibTeX Study},\n  author = {Sharma, Ananya},\n  year = {2024},\n  doi = {10.1000/bib1}\n}\n',
      'utf8',
    );
    const ris = Buffer.from(
      'TY  - JOUR\nTI  - RIS Study\nAU  - Patel, Rohan\nPY  - 2025\nDO  - 10.1000/ris1\nER  -\n',
      'utf8',
    );
    const citMerged = await mergeModuleFiles('citations', [
      { buffer: bib, originalname: 'zotero.bib' },
      { buffer: ris, originalname: 'mendeley.ris' },
    ]);
    expect(citMerged.fileCount).toBe(2);
    expect(citMerged.totalRecords).toBe(2);
    expect(citMerged.filename).toMatch(/\.ris$/);
    const risText = citMerged.buffer.toString('utf8');
    expect(risText).toContain('TI  - BibTeX Study');
    expect(risText).toContain('TI  - RIS Study');
  });

  it('POST /api/open-apis/merge-files merges multiple uploaded files over HTTP', async () => {
    const form = new FormData();
    form.append('module', 'scopus');
    form.append(
      'files',
      new Blob(['Title,Authors,Year\n"Alpha","Doe J.",2024\n'], { type: 'text/csv' }),
      'part1.csv',
    );
    form.append(
      'files',
      new Blob(['Title,Authors,Year,DOI\n"Beta","Rao K.",2025,"10.1000/beta"\n'], { type: 'text/csv' }),
      'part2.csv',
    );

    const res = await fetch(`${baseUrl}/api/open-apis/merge-files`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    expect(res.headers.get('X-File-Count')).toBe('2');
    expect(res.headers.get('X-Record-Count')).toBe('2');
    const body = await res.text();
    expect(body).toContain('Alpha');
    expect(body).toContain('Beta');
  });

  it('POST /api/scopus-to-dc supports QA summary, inline edits, custom columns, year filter, and .xlsx export', async () => {
    const scopusCsv = [
      'Authors,Title,Year,Source title,DOI,Abstract',
      '"Sharma, A.","Early Study",2020,"J. Test","10.1000/early","A comprehensive study of early research methods across university libraries."',
      '"Patel, R.","Modern AI",2025,"J. AI","",""',
    ].join('\n');

    // Preview returns QA summary flagging missing DOI & Abstract on row 2
    const previewForm = new FormData();
    previewForm.append('file', new Blob([scopusCsv], { type: 'text/csv' }), 'scopus.csv');
    const previewRes = await fetch(`${baseUrl}/api/scopus-to-dc/preview`, {
      method: 'POST',
      body: previewForm,
    });
    expect(previewRes.status).toBe(200);
    const pData = await previewRes.json();
    expect(pData.qaSummary).toBeDefined();
    expect(pData.qaSummary.missingDoi).toBe(1);
    expect(pData.qaSummary.missingAbstract).toBe(1);

    // Export as .xlsx with yearFrom=2024, custom column, and inline cell edit
    const expForm = new FormData();
    expForm.append('file', new Blob([scopusCsv], { type: 'text/csv' }), 'scopus.csv');
    expForm.append('outputFormat', 'xlsx');
    expForm.append('yearFrom', '2024');
    expForm.append('customColumns', JSON.stringify([{ name: 'dc.contributor.department', value: 'AI' }]));
    expForm.append('cellEdits', JSON.stringify({ '1': { 'dc.title': 'Modern AI (Verified)' } }));

    const expRes = await fetch(`${baseUrl}/api/scopus-to-dc`, { method: 'POST', body: expForm });
    expect(expRes.status).toBe(200);
    expect(expRes.headers.get('X-Record-Count')).toBe('1');
    const buf = Buffer.from(await expRes.arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];
    const headers = ws.getRow(1).values;
    const row2 = ws.getRow(2).values;
    expect(headers).toContain('dc.contributor.department');
    expect(row2).toContain('Modern AI (Verified)');
    expect(row2).toContain('AI');
  });

  it('POST /api/citations/convert supports dspace-xlsx target and edited MARC21 export with year filter', async () => {
    const bibText = [
      '@article{a2020, title={Older Paper}, author={Doe, Jane}, journal={J1}, year={2020}}',
      '@article{b2025, title={Newer Paper}, author={Rao, Kiran}, journal={J2}, year={2025}, doi={10.1000/new}}',
    ].join('\n');

    const xlsxForm = new FormData();
    xlsxForm.append('file', new Blob([bibText], { type: 'text/plain' }), 'refs.bib');
    xlsxForm.append('target', 'dspace-xlsx');
    xlsxForm.append('yearFrom', '2024');
    const xlsxRes = await fetch(`${baseUrl}/api/citations/convert`, {
      method: 'POST',
      body: xlsxForm,
    });
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get('X-Record-Count')).toBe('1');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await xlsxRes.arrayBuffer()));
    expect(wb.worksheets[0].rowCount).toBe(2); // header + 1 row

    // MARC21 export with inline cell edit
    const mrkForm = new FormData();
    mrkForm.append('file', new Blob([bibText], { type: 'text/plain' }), 'refs.bib');
    mrkForm.append('target', 'mrk');
    mrkForm.append('yearFrom', '2024');
    mrkForm.append('cellEdits', JSON.stringify({ '1': { 'dc.title': 'Newer Paper (Edited)' } }));
    const mrkRes = await fetch(`${baseUrl}/api/citations/convert`, {
      method: 'POST',
      body: mrkForm,
    });
    expect(mrkRes.status).toBe(200);
    const mrkText = await mrkRes.text();
    expect(mrkText).toContain('Newer Paper (Edited)');
    expect(mrkText).not.toContain('Older Paper');
  });

  it('POST /api/delimited-to-marc/convert & /split honor cellEdits, defaultKoha952, year filter, and ZIP splitting', async () => {
    const csv = [
      'Title,Author,ISBN,Publisher,Year',
      '"Book One","Author A","9780190050108","OUP",2021',
      '"Book Two","Author B","9780262033848","MIT Press",2024',
      '"Book Three","Author C","9781108836128","CUP",2025',
    ].join('\n');

    // Inspect first to grab auto mappings + previewRowData
    const inspectForm = new FormData();
    inspectForm.append('file', new Blob([csv], { type: 'text/csv' }), 'books.csv');
    const inspectRes = await fetch(`${baseUrl}/api/delimited-to-marc/inspect`, {
      method: 'POST',
      body: inspectForm,
    });
    expect(inspectRes.status).toBe(200);
    const info = await inspectRes.json();
    expect(Array.isArray(info.previewRowData)).toBe(true);
    expect(info.previewRowData).toHaveLength(3);

    // Convert with defaultKoha952 + inline edit on row 1 + yearFrom=2024
    const convForm = new FormData();
    convForm.append('file', new Blob([csv], { type: 'text/csv' }), 'books.csv');
    convForm.append('outputFormat', 'mrk');
    convForm.append('mappings', JSON.stringify(info.mappings));
    convForm.append('yearFrom', '2024');
    convForm.append('cellEdits', JSON.stringify({ '1': { Title: 'Book Two (Revised)' } }));
    convForm.append(
      'defaultKoha952',
      JSON.stringify({
        enabled: true,
        homeBranch: 'IITH',
        holdingBranch: 'IITH',
        location: 'GEN',
        itemType: 'BK',
        callNumberSource: 'auto',
        barcodePrefix: 'ACC',
        barcodeStart: '10',
        onlyIfMissing: true,
      }),
    );

    const convRes = await fetch(`${baseUrl}/api/delimited-to-marc/convert`, {
      method: 'POST',
      body: convForm,
    });
    expect(convRes.status).toBe(200);
    expect(convRes.headers.get('X-Record-Count')).toBe('2');
    const mrk = await convRes.text();
    expect(mrk).toContain('Book Two (Revised)');
    expect(mrk).not.toContain('Book One');
    expect(mrk).toContain('=952  \\\\$aIITH$bIITH$cGEN$pACC00010$yBK');

    // Split 3 records into chunks of 2 -> 2 files inside ZIP
    const splitForm = new FormData();
    splitForm.append('file', new Blob([csv], { type: 'text/csv' }), 'books.csv');
    splitForm.append('outputFormat', 'mrk');
    splitForm.append('chunkSize', '2');
    splitForm.append('mappings', JSON.stringify(info.mappings));
    const splitRes = await fetch(`${baseUrl}/api/delimited-to-marc/split`, {
      method: 'POST',
      body: splitForm,
    });
    expect(splitRes.status).toBe(200);
    expect(splitRes.headers.get('X-File-Count')).toBe('2');
    const zip = await JSZip.loadAsync(Buffer.from(await splitRes.arrayBuffer()));
    expect(Object.keys(zip.files).sort()).toEqual([
      'books_part001.mrk',
      'books_part002.mrk',
      'split-report.json',
    ]);
  });

  it('checkRecordLinks supports resumable offset pagination without external network calls for blocked/private URLs', async () => {
    const records = parseMarcMnemonic(
      [
        '=LDR  00100nam a2200049 i 4500',
        '=245  00$aPrivate Link 1',
        '=856  40$uhttp://127.0.0.1/book1',
        '',
        '=LDR  00100nam a2200049 i 4500',
        '=245  00$aPrivate Link 2',
        '=856  40$uhttp://127.0.0.1/book2',
        '',
        '=LDR  00100nam a2200049 i 4500',
        '=245  00$aPrivate Link 3',
        '=856  40$uhttp://127.0.0.1/book3',
      ].join('\n'),
    );

    const page1 = await checkRecordLinks(records, { offset: 0, maxUrls: 2 });
    expect(page1.summary.totalUniqueUrls).toBe(3);
    expect(page1.summary.checked).toBe(2);
    expect(page1.summary.offset).toBe(0);
    expect(page1.summary.nextOffset).toBe(2);
    expect(page1.summary.hasMore).toBe(true);
    expect(page1.results[0].state).toBe('blocked');

    const page2 = await checkRecordLinks(records, { offset: 2, maxUrls: 2 });
    expect(page2.summary.checked).toBe(1);
    expect(page2.summary.nextOffset).toBe(3);
    expect(page2.summary.hasMore).toBe(false);
  });
});
