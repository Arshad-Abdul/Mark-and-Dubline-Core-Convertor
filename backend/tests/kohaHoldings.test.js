import ExcelJS from 'exceljs';
import app from '../src/index.js';
import { applyMarcOperations, buildRecordSummaries } from '../src/lib/marcOperations.js';
import { parseMarcMnemonic } from '../src/lib/marcMnemonic.js';
import { analyzeKohaHoldings, parseBarcodePattern } from '../src/lib/kohaHoldings.js';

describe('Upgraded Koha 952 Holdings & Smart Barcode Engine', () => {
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

  const sampleMrk = [
    '=LDR  00300nam a2200121 i 4500',
    '=001  BIB-001',
    '=020  \\\\$a9780190050108$cRs. 1,250.00',
    '=082  04$a005.13',
    '=245  00$aClean Architecture',
    '=856  40$uhttps://ebook.example.edu/clean-arch',
    '',
    '=LDR  00300nam a2200121 i 4500',
    '=001  BIB-002',
    '=020  \\\\$a9780262033848$cNo price',
    '=245  00$aIntroduction to Algorithms',
    '=952  \\\\$aIITH$bIITH$cGEN$yBK',
    '=952  \\\\$aIITH$bIITH$cREF$pIITH-0412$yBK',
    '',
    '=LDR  00300nam a2200121 i 4500',
    '=001  BIB-003',
    '=245  00$aDatabase Systems',
    '=952  \\\\$aIITH$bIITH$cGEN$pIITH-0412$yBK',
  ].join('\n');

  it('parseBarcodePattern detects prefix, zero-pad digits, and next number cleanly', () => {
    expect(parseBarcodePattern('IITH-0412')).toMatchObject({
      prefix: 'IITH-',
      number: 412,
      padDigits: 4,
      nextNumber: 413,
      suffix: '',
    });
    expect(parseBarcodePattern('10050')).toMatchObject({
      prefix: '',
      number: 10050,
      padDigits: 0,
      nextNumber: 10051,
      suffix: '',
    });
    expect(parseBarcodePattern('ACC009-C2')).toMatchObject({
      prefix: 'ACC',
      number: 9,
      padDigits: 3,
      nextNumber: 10,
    });
  });

  it('supports numeric-only unpadded barcodes, multi-copies, extra subfields ($z/$8/$d), and dynamic 020$c + 856$u pull', () => {
    const records = parseMarcMnemonic(sampleMrk);
    const { records: out } = applyMarcOperations(records, [
      {
        type: 'koha952',
        actionMode: 'add',
        targetScope: 'missing952',
        copiesPerRecord: 2,
        homeBranch: 'IITH',
        holdingBranch: 'IITH',
        location: 'GEN',
        itemType: 'BK',
        callNumberSource: '082',
        barcodeMode: 'sequential',
        barcodePrefix: '',
        barcodeStart: 10001,
        barcodePadDigits: 0,
        autoCopyNumber: true,
        autoPriceFrom020c: true,
        autoUrlFrom856u: true,
        extraSubfields: [
          { code: 'z', value: 'Core Textbook' },
          { code: '8', value: 'CS-DEPT' },
        ],
      },
    ]);

    const rec0Items = out[0].fields.filter((f) => f.tag === '952');
    expect(rec0Items).toHaveLength(2);
    const getSf = (f, c) => f.subfields.find((s) => s.code === c)?.value;
    expect(getSf(rec0Items[0], 'p')).toBe('10001'); // NO forced 0000 padding!
    expect(getSf(rec0Items[1], 'p')).toBe('10002');
    expect(getSf(rec0Items[0], 't')).toBe('1');
    expect(getSf(rec0Items[1], 't')).toBe('2');
    expect(getSf(rec0Items[0], 'g')).toBe('1250.00');
    expect(getSf(rec0Items[0], 'u')).toBe('https://ebook.example.edu/clean-arch');
    expect(getSf(rec0Items[0], 'z')).toBe('Core Textbook');
    expect(getSf(rec0Items[0], '8')).toBe('CS-DEPT');
    // Record 1 already had 952 -> untouched in missing952 scope
    expect(out[1].fields.filter((f) => f.tag === '952')).toHaveLength(2);
  });

  it('fills missing $p barcodes in existing multi-item 952s without creating duplicate 952 fields', () => {
    const records = parseMarcMnemonic(sampleMrk);
    const { records: out } = applyMarcOperations(records, [
      {
        type: 'koha952',
        actionMode: 'fillMissing',
        targetScope: 'all',
        itemFilter: 'missingBarcode',
        homeBranch: '',
        holdingBranch: '',
        location: '',
        itemType: '',
        callNumberSource: 'none',
        barcodeMode: 'sequential',
        barcodePrefix: 'IITH-',
        barcodeStart: 413,
        barcodePadDigits: 4,
      },
    ]);

    // Rec 1 had 2 items: #1 lacked $p -> gets IITH-0413; #2 already had IITH-0412 -> untouched!
    const rec1Items = out[1].fields.filter((f) => f.tag === '952');
    expect(rec1Items).toHaveLength(2);
    expect(rec1Items[0].subfields.find((s) => s.code === 'p')?.value).toBe('IITH-0413');
    expect(rec1Items[1].subfields.find((s) => s.code === 'p')?.value).toBe('IITH-0412');
  });

  it('supports perRecordCopy, fromField (001), pasted barcodeList, and current/range target scopes', () => {
    const records = parseMarcMnemonic(sampleMrk);

    // perRecordCopy on current record #1 with 2 copies
    const perCopy = applyMarcOperations(records, [
      {
        type: 'koha952',
        actionMode: 'add',
        targetScope: 'current',
        targetIndices: [0],
        copiesPerRecord: 2,
        homeBranch: 'MAIN',
        holdingBranch: 'MAIN',
        location: 'GEN',
        itemType: 'BK',
        callNumberSource: 'none',
        barcodeMode: 'perRecordCopy',
        barcodePrefix: 'ACC',
        barcodeStart: 5,
        barcodePadDigits: 3,
        barcodeCopySeparator: '-C',
      },
    ]).records;
    const ps = perCopy[0].fields
      .filter((f) => f.tag === '952')
      .map((f) => f.subfields.find((s) => s.code === 'p')?.value);
    expect(ps).toEqual(['ACC005-C1', 'ACC005-C2']);

    // Custom pasted barcodeList overwrite on records #2..#3
    const pasted = applyMarcOperations(records, [
      {
        type: 'koha952',
        actionMode: 'overwrite',
        targetScope: 'range',
        rangeStart: 2,
        rangeEnd: 3,
        itemFilter: 'all',
        homeBranch: '',
        holdingBranch: '',
        location: '',
        itemType: '',
        callNumberSource: 'none',
        barcodeMode: 'list',
        barcodeList: ['SCAN-01', 'SCAN-02', 'SCAN-03'],
      },
    ]).records;
    expect(
      pasted[1].fields
        .filter((f) => f.tag === '952')
        .map((f) => f.subfields.find((s) => s.code === 'p')?.value),
    ).toEqual(['SCAN-01', 'SCAN-02']);
    expect(
      pasted[2].fields
        .filter((f) => f.tag === '952')
        .map((f) => f.subfields.find((s) => s.code === 'p')?.value),
    ).toEqual(['SCAN-03']);

    // fromField (001) on rec #1
    const from001 = applyMarcOperations(records, [
      {
        type: 'koha952',
        actionMode: 'add',
        targetScope: 'missing952',
        homeBranch: 'MAIN',
        holdingBranch: 'MAIN',
        location: '',
        itemType: 'EBK',
        callNumberSource: 'none',
        barcodeMode: 'fromField',
        barcodeSourceField: '001',
        barcodePrefix: 'EBK-',
      },
    ]).records;
    expect(
      from001[0].fields.find((f) => f.tag === '952')?.subfields.find((s) => s.code === 'p')?.value,
    ).toBe('EBK-BIB-001');
  });

  it('analyzeKohaHoldings & buildRecordSummaries accurately count bibs, total items, missing/duplicate barcodes', () => {
    const records = parseMarcMnemonic(sampleMrk);
    const { summary } = analyzeKohaHoldings(records);
    expect(summary.totalBibs).toBe(3);
    expect(summary.totalItems).toBe(3);
    expect(summary.bibsWith952).toBe(2);
    expect(summary.bibsMissing952).toBe(1);
    expect(summary.multiItemBibs).toBe(1);
    expect(summary.itemsMissingBarcode).toBe(1);
    expect(summary.duplicateBarcodesCount).toBe(1);
    expect(summary.highestBarcode.raw).toBe('IITH-0412');
    expect(summary.highestBarcode.nextNumber).toBe(413);

    const summaries = buildRecordSummaries(records);
    expect(summaries[0]).toMatchObject({ itemCount: 0, missingBarcodeCount: 0, hasDuplicateBarcode: false });
    expect(summaries[1]).toMatchObject({ itemCount: 2, missingBarcodeCount: 1, hasDuplicateBarcode: true });
    expect(summaries[2]).toMatchObject({ itemCount: 1, missingBarcodeCount: 0, hasDuplicateBarcode: true });
  });

  it('POST /api/marc/holdings & /holdings/export return filtered item register and text-safe .xlsx', async () => {
    const form = new FormData();
    form.append('file', new Blob([sampleMrk], { type: 'text/plain' }), 'catalog.mrk');
    form.append('filter', 'duplicateBarcode');
    const res = await fetch(`${baseUrl}/api/marc/holdings`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.holdingsSummary.totalBibs).toBe(3);
    expect(data.holdingsSummary.totalItems).toBe(3);
    expect(data.totalRows).toBe(2);
    expect(data.rows[0].isDuplicateBarcode).toBe(true);

    const expForm = new FormData();
    expForm.append('file', new Blob([sampleMrk], { type: 'text/plain' }), 'catalog.mrk');
    expForm.append('format', 'xlsx');
    const expRes = await fetch(`${baseUrl}/api/marc/holdings/export`, { method: 'POST', body: expForm });
    expect(expRes.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await expRes.arrayBuffer()));
    const ws = wb.worksheets[0];
    expect(ws.rowCount).toBe(4); // header + 3 items
    expect(ws.getRow(3).getCell(11).value).toBe('IITH-0412');
    expect(ws.getRow(3).getCell(11).numFmt).toBe('@');
  });
});
