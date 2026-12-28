import ExcelJS from 'exceljs';
import app from '../src/index.js';
import { computeKohaReadiness, validateRecordsDetailed } from '../src/lib/validate.js';
import { parseMarcMnemonic } from '../src/lib/marcMnemonic.js';
import { parseBibtex, parseRis } from '../src/lib/citationParser.js';
import { isPrivateOrReservedIp } from '../src/lib/marcAudit.js';

describe('Advanced Library Tools (Koha, QA Report, SSRF Links, Delimited→MARC, BibTeX/RIS, Bulk Edits)', () => {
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

  it('validates Koha framework requirements (008, 942$c, 952$a/$b/$y) and computes readiness score', () => {
    const records = parseMarcMnemonic(
      [
        '=LDR  00480nam a2200169 i 4500',
        '=008  240315s2024    enk     o           eng d',
        '=245  10$aKoha Ready Book',
        '=942  \\\\$cEBK',
        '=952  \\\\$aMAIN$bMAIN$yEBK',
        '',
        '=LDR  00480nam  2200169 i 4500',
        '=245  10$aIncomplete Vendor Record',
        '=952  \\\\$aMAIN',
      ].join('\n'),
    );

    const kohaIssues = validateRecordsDetailed(records, { kohaMode: true });
    expect(kohaIssues.some((w) => w.recordIndex === 1 && w.tag === '008' && w.fixable === 'generate008')).toBe(true);
    expect(kohaIssues.some((w) => w.recordIndex === 1 && w.tag === '942')).toBe(true);
    expect(kohaIssues.some((w) => w.recordIndex === 1 && w.tag === '952' && w.message.includes('$b'))).toBe(true);

    const readiness = computeKohaReadiness(records);
    expect(readiness.total).toBe(2);
    expect(readiness.ready).toBe(1);
    expect(readiness.percent).toBe(50);
    expect(readiness.missing942c).toBe(1);
    expect(readiness.invalid952).toBe(1);
  });

  it('blocks private/loopback IPs in SSRF guard and /api/marc/check-links', async () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.10')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);

    const mrk = '=LDR  00100nam a2200049 i 4500\n=245  10$aSSRF Test\n=856  40$uhttp://127.0.0.1:4000/api/health\n';
    const form = new FormData();
    form.append('file', new Blob([mrk], { type: 'text/plain' }), 'ssrf.mrk');
    const res = await fetch(`${baseUrl}/api/marc/check-links`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.results).toHaveLength(1);
    expect(json.results[0].state).toBe('blocked');
  });

  it('exports a valid 4-sheet QA Audit .xlsx workbook via /api/marc/qa-report', async () => {
    const mrk = '=LDR  00100nam a2200049 i 4500\n=001  QA1\n=245  10$aAudit Book\n';
    const form = new FormData();
    form.append('file', new Blob([mrk], { type: 'text/plain' }), 'audit.mrk');
    const res = await fetch(`${baseUrl}/api/marc/qa-report`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('audit_qa_report.xlsx');

    const buf = Buffer.from(await res.arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const names = wb.worksheets.map((ws) => ws.name);
    expect(names).toEqual(['Summary', 'Validation Issues', 'Tag Inventory', 'Record Completeness']);
  });

  it('supports global search across all pages in /api/preview/records and perFileEdits in /api/marc/join', async () => {
    const fiveRecs = [
      '=LDR  00100nam a2200049 i 4500\n=001  A1\n=245  10$aPhysics Volume',
      '=LDR  00100nam a2200049 i 4500\n=001  A2\n=245  10$aQuantum Needle Title',
      '=LDR  00100nam a2200049 i 4500\n=001  A3\n=245  10$aChemistry Volume',
    ].join('\n\n');

    const searchForm = new FormData();
    searchForm.append('file', new Blob([fiveRecs], { type: 'text/plain' }), 'search.mrk');
    searchForm.append('query', 'needle');
    const searchRes = await fetch(`${baseUrl}/api/preview/records`, { method: 'POST', body: searchForm });
    expect(searchRes.status).toBe(200);
    const searchJson = await searchRes.json();
    expect(searchJson.totalRecords).toBe(3);
    expect(searchJson.matchedRecords).toBe(1);
    expect(searchJson.items[0].index).toBe(1);

    // Per-file manual edit carried into /api/marc/join
    const jForm = new FormData();
    jForm.append('files', new Blob(['=LDR  00100nam a2200049 i 4500\n=245  10$aOrig A'], { type: 'text/plain' }), 'a.mrk');
    jForm.append('files', new Blob(['=LDR  00100nam a2200049 i 4500\n=245  10$aOrig B'], { type: 'text/plain' }), 'b.mrk');
    jForm.append('outputFormat', 'mrk');
    jForm.append(
      'perFileEdits',
      JSON.stringify({ 'b.mrk': { 0: '=LDR  00100nam a2200049 i 4500\n=245  10$aEdited B Manual' } }),
    );
    const jRes = await fetch(`${baseUrl}/api/marc/join`, { method: 'POST', body: jForm });
    expect(jRes.status).toBe(200);
    const merged = await jRes.text();
    expect(merged).toContain('Orig A');
    expect(merged).toContain('Edited B Manual');
  });

  it('auto-maps plain vendor CSV into valid MARC21 records via /api/delimited-to-marc', async () => {
    const csv = [
      'Book Title,Author,ISBN,Publisher,Year,Subjects,URL,Branch,Item Type',
      '"The Digital Library","Cetto, Ana María; de la Peña, Luis","978-1-009-67962-6","Cambridge Press","2024","Metadata; MARC21","https://example.org/book","MAIN","EBK"',
    ].join('\n');

    const inspectForm = new FormData();
    inspectForm.append('file', new Blob([csv], { type: 'text/csv' }), 'vendor.csv');
    const iRes = await fetch(`${baseUrl}/api/delimited-to-marc/inspect`, { method: 'POST', body: inspectForm });
    expect(iRes.status).toBe(200);
    const iJson = await iRes.json();
    expect(iJson.recordCount).toBe(1);
    expect(iJson.sessionId).toMatch(/^[a-f0-9]{32}$/);
    expect(iJson.previewMrk).toContain('=245  14$aThe Digital Library');
    expect(iJson.previewMrk).toContain('=100  1\\$aCetto, Ana María');
    expect(iJson.previewMrk).toContain('=700  1\\$ade la Peña, Luis');
    expect(iJson.previewMrk).toContain('=650  \\0$aMetadata');
    expect(iJson.previewMrk).toContain('=650  \\0$aMARC21');
    expect(iJson.previewMrk).toContain('=952  \\\\$aMAIN$bMAIN$yEBK');

    // Convert using sessionId -> .mrk with 942$c
    const cForm = new FormData();
    cForm.append('sessionId', iJson.sessionId);
    cForm.append('outputFormat', 'mrk');
    cForm.append('mappings', JSON.stringify(iJson.mappings));
    cForm.append('kohaItemType942c', 'EBK');
    const cRes = await fetch(`${baseUrl}/api/delimited-to-marc/convert`, { method: 'POST', body: cForm });
    expect(cRes.status).toBe(200);
    const mrkOut = await cRes.text();
    expect(mrkOut).toContain('=942  \\\\$cEBK');
    expect(mrkOut).toContain('=008');
    expect(mrkOut).toContain('=336');
  });

  it('parses BibTeX and RIS citations and exports both DSpace CSV and MARC21 via /api/citations', async () => {
    const bib = `@article{key1,
      author = {Garc{\\'i}a, Mar{\\'i}a and {\\"O}zdemir, {\\'E}mile},
      title = {The Future of Open Repositories},
      journal = {Library Journal},
      pages = {112-128},
      year = {2025},
      doi = {10.1000/bib1}
    }\n@article{key2,
      author = {Garc{\\'i}a, Mar{\\'i}a},
      title = {Duplicate DOI Entry},
      doi = {https://doi.org/10.1000/BIB1}
    }`;
    const parsedBib = parseBibtex(bib);
    expect(parsedBib).toHaveLength(2);
    expect(parsedBib[0].authors[0]).toBe('García, María');
    expect(parsedBib[0].authors[1]).toBe('Özdemir, Émile');

    const ris = 'TY  - JOUR\nTI  - RIS Study\nAU  - Sharma, A.\nAB  - First line of abstract\n  continued on second line.\nPY  - 2025\nDO  - 10.1000/ris1\nER  - \n';
    const parsedRis = parseRis(ris);
    expect(parsedRis).toHaveLength(1);
    expect(parsedRis[0].title).toBe('RIS Study');
    expect(parsedRis[0].abstract).toBe('First line of abstract continued on second line.');

    // Preview detects 1 DOI duplicate
    const pForm = new FormData();
    pForm.append('file', new Blob([bib], { type: 'text/plain' }), 'refs.bib');
    const pRes = await fetch(`${baseUrl}/api/citations/preview`, { method: 'POST', body: pForm });
    expect(pRes.status).toBe(200);
    const pJson = await pRes.json();
    expect(pJson.detectedFormat).toBe('bibtex');
    expect(pJson.duplicateCount).toBe(1);
    expect(pJson.previewMrk).toContain('=245  14$aThe Future of Open Repositories');
    expect(pJson.previewMrk).toContain('=300  \\\\$app. 112-128.');

    // Export deduplicated DSpace CSV
    const cForm = new FormData();
    cForm.append('file', new Blob([bib], { type: 'text/plain' }), 'refs.bib');
    cForm.append('target', 'dspace-csv');
    cForm.append('collectionHandle', '123456789/7');
    cForm.append('deduplicate', 'true');
    const cRes = await fetch(`${baseUrl}/api/citations/convert`, { method: 'POST', body: cForm });
    expect(cRes.status).toBe(200);
    expect(cRes.headers.get('x-record-count')).toBe('1');

    // Export RIS -> MARC21 .mrk
    const mForm = new FormData();
    mForm.append('file', new Blob([ris], { type: 'text/plain' }), 'refs.ris');
    mForm.append('target', 'mrk');
    const mRes = await fetch(`${baseUrl}/api/citations/convert`, { method: 'POST', body: mForm });
    expect(mRes.status).toBe(200);
    const mText = await mRes.text();
    expect(mText).toContain('=245  10$aRIS Study');
    expect(mText).toContain('=024  7\\$a10.1000/ris1$2doi');
  });
});
