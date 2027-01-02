import app from '../src/index.js';
import { extractPriceFrom020c } from '../src/lib/kohaHoldings.js';
import { inspectDelimitedForMarc } from '../src/lib/delimitedToMarc.js';
import { parseMarcMnemonic, writeMarcMnemonic } from '../src/lib/marcMnemonic.js';
import { formatFieldContent, parseFieldContent } from '../src/lib/fieldFormat.js';
import { parseMarcXml } from '../src/lib/marcXml.js';
import { applyMarcOperations, DELETED_RECORD_SENTINEL, detectMarcDuplicatesPreservingLifecycle } from '../src/lib/marcOperations.js';
import { isPrivateOrReservedIp } from '../src/lib/marcAudit.js';
import { formatIssn, validateDublinCoreGrid } from '../src/lib/dublinCoreUtils.js';
import { parseBibtex, parseRis } from '../src/lib/citationParser.js';
import {
  csvToGrid,
  gridToCsv,
  gridToRecords,
  recordsToGrid,
} from '../src/lib/tabular.js';
import { decodeTextBuffer, sanitizeCsvMatrix } from '../src/lib/csvEncoding.js';
import { decodeMarc8 } from '../src/lib/marc8.js';

describe('Deep Audit Report v2 — P0/P1/P2/P3 Backend Regressions', () => {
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

  it('P0-1: extractPriceFrom020c preserves 4+ digit prices and Indian comma grouping', () => {
    const recWith020c = (val) => ({
      fields: [{ tag: '020', ind1: ' ', ind2: ' ', subfields: [{ code: 'c', value: val }] }],
    });
    expect(extractPriceFrom020c(recWith020c('$1250.00'))).toBe('1250.00');
    expect(extractPriceFrom020c(recWith020c('Rs. 1,25,000'))).toBe('125000');
    expect(extractPriceFrom020c(recWith020c('Rs. 1500'))).toBe('1500');
    expect(extractPriceFrom020c(recWith020c('INR 2,499.50 (hardback)'))).toBe('2499.50');
    expect(extractPriceFrom020c(recWith020c('Free'))).toBe('');
  });

  it('P0-2: delimitedToMarc does not hijack 3-letter words (DOI/URL/DDC/Qty) as invalid MARC tags', async () => {
    const csv = Buffer.from(
      'Title,Author,DOI,URL,DDC,Qty,Vol\nQuantum Optics,Sharma A,10.1000/qo,https://example.org/qo,535.15,3,2\n',
      'utf8',
    );
    const inspected = await inspectDelimitedForMarc(csv, 'vendor.csv');
    const byCol = Object.fromEntries(inspected.mappings.map((m) => [m.sourceColumn, m]));

    expect(byCol.DOI.tag).toBe('024');
    expect(byCol.DOI.subfield).toBe('a');
    expect(byCol.URL.tag).toBe('856');
    expect(byCol.URL.subfield).toBe('u');
    expect(byCol.DDC.tag).toBe('082');
    expect(byCol.Qty.tag).not.toBe('Qty');
    expect(byCol.Vol.tag).not.toBe('Vol');
  });

  it('P0-3 & P1-5: .mrk round-trip preserves 40-char 008 trailing spaces and flattens multiline 520$a', () => {
    const fortyTrailingSpace = '260101s2025    ii            000 0 eng  ';
    expect(fortyTrailingSpace).toHaveLength(40);
    const rec = {
      leader: '00000nam a2200000 i 4500',
      fields: [
        { tag: '008', value: fortyTrailingSpace },
        { tag: '245', ind1: '0', ind2: '0', subfields: [{ code: 'a', value: 'Multiline Test' }] },
        {
          tag: '520',
          ind1: ' ',
          ind2: ' ',
          subfields: [{ code: 'a', value: 'Line one.\nLine two.\r\nLine three.' }],
        },
      ],
    };

    const mrk = writeMarcMnemonic([rec]);
    const parsed = parseMarcMnemonic(mrk);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].fields.find((f) => f.tag === '008').value).toBe(fortyTrailingSpace);
    expect(parsed[0].fields.find((f) => f.tag === '520').subfields[0].value).toBe(
      'Line one. Line two. Line three.',
    );
  });

  it('P0-4: fieldFormat distinguishes Dewey 082 $223 from literal currency US $49.99', () => {
    const ddc = parseFieldContent('082', '04$a$223');
    expect(ddc.subfields).toEqual([
      { code: 'a', value: '' },
      { code: '2', value: '23' },
    ]);

    const price = parseFieldContent('020', '\\\\$a9780190050108$cUS $49.99');
    expect(price.subfields).toEqual([
      { code: 'a', value: '9780190050108' },
      { code: 'c', value: 'US $49.99' },
    ]);

    // MarcEdit brace escapes round-trip cleanly
    const formatted = formatFieldContent({
      tag: '500',
      ind1: ' ',
      ind2: ' ',
      subfields: [{ code: 'a', value: 'Cost $50 {note}' }],
    });
    expect(formatted).toContain('{dollar}50');
    const reparsed = parseFieldContent('500', formatted);
    expect(reparsed.subfields[0].value).toBe('Cost $50 {note}');
  });

  it('P0-6: blocks nested-quantifier and overlapping-alternation ReDoS patterns in regex editSubfield', () => {
    const recs = parseMarcMnemonic('=LDR  00000nam a2200000 i 4500\n=245  00$aSample Title');
    const unsafePatterns = ['((a+))+', '(a{1,10})+', '(a|aa)+', '(a+)\\1+', '.*.*.*.*X'];
    for (const pattern of unsafePatterns) {
      expect(() =>
        applyMarcOperations(recs, [
          {
            type: 'editSubfield',
            tag: '245',
            subfield: 'a',
            action: 'replace',
            find: pattern,
            replace: 'x',
            useRegex: true,
          },
        ]),
      ).toThrow(/Unsafe nested quantifier|backtracking/i);
    }
  });

  it('P0-7: SSRF validator blocks full IPv4/IPv6 reserved CIDRs, link-local, multicast, 6to4, and bracketed IPv6', () => {
    const blocked = [
      '127.0.0.1',
      '10.0.0.1',
      '169.254.169.254',
      '198.18.0.1',
      '::1',
      '[::1]',
      'fe81::1',
      'febf::1234',
      'ff02::1',
      '2002:7f00:1::',
      '64:ff9b::7f00:1',
      '2001::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:0001',
    ];
    for (const ip of blocked) {
      expect(isPrivateOrReservedIp(ip)).toBe(true);
    }
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
    expect(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });

  it('P0-8 & P1-14: CSV formula neutralization blocks spreadsheet injection while preserving DSpace "+" and negative numbers', () => {
    const matrix = [
      ['id', 'dc.title', 'dc.note', 'dc.temp'],
      ['+', '=CMD|\' /C calc\'!A0', '+SUM(A1:A2)', '-42.5'],
      ['+', '@IMPORTXML("http://evil")', '-1+2', 'Normal Title'],
    ];
    const safe = sanitizeCsvMatrix(matrix, { exemptCols: [0] });
    expect(safe[1][0]).toBe('+');
    expect(safe[1][1]).toBe("'=CMD|' /C calc'!A0");
    expect(safe[1][2]).toBe("'+SUM(A1:A2)");
    expect(safe[1][3]).toBe('-42.5');
    expect(safe[2][1]).toBe("'@IMPORTXML(\"http://evil\")");
    expect(safe[2][2]).toBe("'-1+2");
    expect(safe[2][3]).toBe('Normal Title');

    // UTF-16BE BOM decode check
    const utf16be = Buffer.from([0xfe, 0xff, 0x00, 0x41, 0x00, 0x42]);
    expect(decodeTextBuffer(utf16be)).toBe('AB');
  });

  it('P0-10 & P0-11: set008 accepts poetry/drama/essay literary forms and empty selected koha952 is a safe no-op', () => {
    const recs = parseMarcMnemonic(
      '=LDR  00000nam a2200000 i 4500\n=008  260101s2025    ii            000 0 eng d\n=245  00$aPoems',
    );
    const { records: updated } = applyMarcOperations(recs, [
      { type: 'set008', mode: 'updateExisting', literaryForm: 'p' },
    ]);
    expect(updated[0].fields.find((f) => f.tag === '008').value[33]).toBe('p');

    const { records: afterEmptySelected } = applyMarcOperations(recs, [
      {
        type: 'koha952',
        targetScope: 'selected',
        selectedIndices: [],
        homeBranch: 'IITH',
        itemType: 'BK',
      },
    ]);
    expect(afterEmptySelected[0].fields.some((f) => f.tag === '952')).toBe(false);
    expect(afterEmptySelected[0].fields).toHaveLength(recs[0].fields.length);
  });

  it('P0-12 & P1-10: formatIssn strips non-ISSN labels and validateDublinCoreGrid prioritizes errors and returns full flaggedByKind', () => {
    expect(formatIssn('Print 0028-0836; Online 1476-4687')).toBe('0028-0836||1476-4687');
    expect(formatIssn('Print')).toBe('');

    const header = ['id', 'collection', 'dc.title', 'dc.contributor.author', 'dc.date.issued', 'dc.identifier.doi', 'dc.description.abstract'];
    const rows = [];
    // 260 rows missing DOI (info severity) before 1 retracted row with missing title (error severity)
    for (let i = 0; i < 260; i += 1) {
      rows.push(['+', '', `Paper ${i + 1}`, 'Author A', '2025', '', 'Abstract text']);
    }
    rows.push(['+', '', '', 'Author B', '2025', '10.1000/retracted', 'Abstract text']);

    const qa = validateDublinCoreGrid(header, rows, {
      retractedIndices: [260],
      maxIssues: 250,
    });
    expect(qa.issues[0].severity).toBe('error');
    expect(qa.issues[0].rowIndex).toBe(260);
    expect(qa.flaggedByKind.missingDoi).toHaveLength(260);
    expect(qa.flaggedByKind.retracted).toEqual([260]);
    expect(qa.flaggedByKind.missingTitle).toEqual([260]);
  });

  it('P1-9: BibTeX handles inner braces inside quotes and preserves -- in URLs; RIS strips (text) ISBN qualifiers', () => {
    const bib = `@article{k1,
      title = "Study of {\\"Quoted\\"} -- Dashes",
      author = "Sharma, Ananya",
      url = "https://example.org/a--b/c---d",
      year = "2025"
    }`;
    const bibEntries = parseBibtex(bib);
    expect(bibEntries).toHaveLength(1);
    expect(bibEntries[0].title).toContain('Quoted');
    expect(bibEntries[0].url).toBe('https://example.org/a--b/c---d');

    const ris = [
      'TY  - BOOK',
      'TI  - Modern Cataloging',
      'AU  - Patel, Rohan',
      'SN  - 978-0-13-468599-1 (hardback)',
      'SN  - 978-0-13-468600-4 (ebook)',
      'ER  -',
    ].join('\n');
    const risEntries = parseRis(ris);
    expect(risEntries).toHaveLength(1);
    expect(risEntries[0].isbn).toContain('978-0-13-468599-1');
    expect(risEntries[0].isbn).toContain('978-0-13-468600-4');
  });

  it('P1-6 & P1-16: tabular repeatColumns round-trips literal pipes cleanly and MARC-8 decodes ISO 2022 escapes', () => {
    const rec = {
      leader: '00000nam a2200000 i 4500',
      fields: [
        { tag: '245', ind1: '0', ind2: '0', subfields: [{ code: 'a', value: 'Part A | Part B' }] },
      ],
    };
    const grid = recordsToGrid([rec], { repeatColumns: true });
    const csv = gridToCsv(grid, { encoding: 'utf8' });
    const parsedGrid = csvToGrid(csv);
    const rebuilt = gridToRecords(parsedGrid);
    expect(rebuilt[0].fields.find((f) => f.tag === '245').subfields[0].value).toBe('Part A | Part B');

    // ISO 2022 subscript escape ESC b 2 ESC s -> ₂ + ANSEL 0xC2 -> ℗
    const marc8Buf = Buffer.from([0xc2, 0x20, 0x48, 0x1b, 0x62, 0x32, 0x1b, 0x73, 0x4f]);
    expect(decodeMarc8(marc8Buf)).toBe('℗ H₂O');
  });

  it('P1-13: /api/open-apis/merge-files caches merged output and returns X-Session-Id header', async () => {
    const form = new FormData();
    form.append('module', 'scopus');
    form.append(
      'files',
      new Blob(['Title,Authors,Year,DOI\nPaper One,Doe J,2024,10.1000/1\n'], { type: 'text/csv' }),
      'scopus_2024.csv',
    );
    form.append(
      'files',
      new Blob(['Title,Authors,Year,DOI\nPaper Two,Roe A,2025,10.1000/2\n'], { type: 'text/csv' }),
      'scopus_2025.csv',
    );

    const res = await fetch(`${baseUrl}/api/open-apis/merge-files`, {
      method: 'POST',
      body: form,
    });
    expect(res.status).toBe(200);
    const sessionId = res.headers.get('X-Session-Id');
    expect(sessionId).toBeTruthy();
    expect(Number(res.headers.get('X-Record-Count'))).toBe(2);

    // Immediately preview using ONLY the returned pre-cached sessionId (no file re-upload!)
    const prevForm = new FormData();
    prevForm.append('sessionId', sessionId);
    const prevRes = await fetch(`${baseUrl}/api/scopus-to-dc/preview`, {
      method: 'POST',
      body: prevForm,
    });
    expect(prevRes.status).toBe(200);
    const prevData = await prevRes.json();
    expect(prevData.recordCount).toBe(2);
  });

  it('P1-9 & P1-14d: MARCXML rejects DOCTYPE/ENTITY bombs and MARC duplicates stay visible for Restore/Auto-Dedup', () => {
    const evilXml = '<!DOCTYPE collection [<!ENTITY xxe "bomb">]><collection><record><leader>00000nam a2200000 i 4500</leader><datafield tag="245" ind1="0" ind2="0"><subfield code="a">&xxe;</subfield></datafield></record></collection>';
    expect(() => parseMarcXml(evilXml)).toThrow(/DOCTYPE|ENTITY/i);

    const dupMrk = [
      '=LDR  00000nam a2200000 i 4500\n=020  \\\\$a9780190050108\n=245  00$aDuplicate Book A',
      '=LDR  00000nam a2200000 i 4500\n=020  \\\\$a9780190050108\n=245  00$aDuplicate Book A (copy 2)\n=520  \\\\$aFull abstract',
    ].join('\n\n');
    const originalRecords = parseMarcMnemonic(dupMrk);

    // 1. Manually deleting one duplicate keeps the duplicate group visible for Restore/Keep All
    const afterManualDel = applyMarcOperations(originalRecords, [], { 0: DELETED_RECORD_SENTINEL });
    const dupManual = detectMarcDuplicatesPreservingLifecycle({
      originalRecords,
      currentRecords: afterManualDel.records,
      currentOrigIndices: afterManualDel.origIndices,
      options: { recordEdits: { 0: DELETED_RECORD_SENTINEL } },
      matchBy: 'smart',
    });
    expect(dupManual.duplicateCount).toBe(1);
    expect(dupManual.duplicateGroups[0].items.map((i) => i.origIndex)).toEqual([0, 1]);
    expect(dupManual.duplicateGroups[0].items[0].droppedByDedup).toBe(false);

    // 2. Queuing Auto-Dedup keeps resolved group visible with droppedByDedup=true
    const dedupOp = { id: 'd1', enabled: true, type: 'deduplicate', by: 'smart', strategy: 'merge952' };
    const afterAutoDedup = applyMarcOperations(originalRecords, [dedupOp], {});
    const dupAuto = detectMarcDuplicatesPreservingLifecycle({
      originalRecords,
      currentRecords: afterAutoDedup.records,
      currentOrigIndices: afterAutoDedup.origIndices,
      options: { operations: [dedupOp] },
      matchBy: 'smart',
    });
    expect(dupAuto.duplicateCount).toBe(1);
    expect(dupAuto.duplicateGroups[0].items.some((i) => i.droppedByDedup === true)).toBe(true);
  });
});
