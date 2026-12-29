import ExcelJS from 'exceljs';
import app from '../src/index.js';
import { parseMarcMnemonic } from '../src/lib/marcMnemonic.js';
import { parseMarcBinary, writeMarcBinary } from '../src/lib/marcBinary.js';
import { parseMarcXml } from '../src/lib/marcXml.js';
import { applyMarcOperations } from '../src/lib/marcOperations.js';
import { validateRecordsDetailed } from '../src/lib/validate.js';
import { csvToGrid, gridToRecords, recordsToGrid, xlsxToGrid } from '../src/lib/tabular.js';
import { decodeMarc8 } from '../src/lib/marc8.js';
import { parseInput } from '../src/lib/convert.js';
import { buildMarcFromDelimitedMapping, inspectDelimitedForMarc } from '../src/lib/delimitedToMarc.js';

describe('Deep Audit Fixes (P0/P1/P2 Regressions)', () => {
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

  it('P0-1: converts MarcEdit backslash blanks in LDR/007/008 to spaces before .mrc serialization', () => {
    const mrk = [
      '=LDR  04706nam\\ 2200409\\i\\4500',
      '=007  cr\\|||||||||||',
      '=008  220207s2022\\\\\\\\nyu\\\\\\\\fob\\\\\\\\001|0|eng|d',
      '=245  04$aThe Oxford handbook of Nigerian history',
    ].join('\n');

    const parsed = parseMarcMnemonic(mrk);
    expect(parsed[0].leader).not.toContain('\\');
    expect(parsed[0].fields.find((f) => f.tag === '007').value).toBe('cr |||||||||||');
    expect(parsed[0].fields.find((f) => f.tag === '008').value).toBe(
      '220207s2022    nyu    fob    001|0|eng|d',
    );

    const bin = writeMarcBinary(parsed);
    const roundTrip = parseMarcBinary(bin);
    expect(roundTrip[0].fields.find((f) => f.tag === '008').value).not.toContain('\\');
    expect(roundTrip[0].fields.find((f) => f.tag === '008').value).toHaveLength(40);
  });

  it('P0-2: recovers subsequent records in .mrc after a corrupt mid-file length header & sanitizes non-ASCII leader', () => {
    const rec1 = {
      leader: '00000nam—a2200000 i 4500', // contains non-ASCII em-dash
      fields: [{ tag: '245', ind1: '0', ind2: '0', subfields: [{ code: 'a', value: 'First Book' }] }],
    };
    const rec2 = {
      leader: '00000nam a2200000 i 4500',
      fields: [{ tag: '245', ind1: '0', ind2: '0', subfields: [{ code: 'a', value: 'Recovered Book' }] }],
    };
    const validBuf1 = writeMarcBinary([rec1]);
    const validBuf2 = writeMarcBinary([rec2]);
    // Corrupt record 1's 5-byte length header to bogus "99999"
    const corruptBuf1 = Buffer.from(validBuf1);
    corruptBuf1.write('99999', 0, 5, 'ascii');

    const combined = Buffer.concat([corruptBuf1, validBuf2]);
    const parsed = parseMarcBinary(combined);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].fields[0].subfields[0].value).toBe('First Book');
    expect(parsed[1].fields[0].subfields[0].value).toBe('Recovered Book');
  });

  it('P0-3: generate008 repairs malformed non-40-char 008 fields so Koha auto-fix clears warnings', () => {
    const records = parseMarcMnemonic(
      '=LDR  00400nam a2200145 i 4500\n=008  220101s2022\n=245  00$aShort 008 Book\n=264  \\1$bPress,$c2023.',
    );
    const beforeWarn = validateRecordsDetailed(records, { kohaMode: true });
    expect(beforeWarn.some((w) => w.tag === '008' && w.fixable === 'generate008')).toBe(true);

    const { records: fixed } = applyMarcOperations(records, [{ type: 'generate008' }]);
    expect(fixed[0].fields.find((f) => f.tag === '008').value).toHaveLength(40);
    const afterWarn = validateRecordsDetailed(fixed, { kohaMode: true });
    expect(afterWarn.some((w) => w.tag === '008')).toBe(false);
  });

  it('P0-4: manual edits keyed by origIdx stay pinned to original book after deduplication', () => {
    const records = parseMarcMnemonic(
      [
        '=LDR  00100nam a2200049 i 4500\n=001  A1\n=245  00$aBook One',
        '=LDR  00100nam a2200049 i 4500\n=001  A1\n=245  00$aBook One Dup',
        '=LDR  00100nam a2200049 i 4500\n=001  B2\n=245  00$aBook Two',
        '=LDR  00100nam a2200049 i 4500\n=001  C3\n=245  00$aBook Three',
      ].join('\n\n'),
    );

    // Edit origIdx 2 ("Book Two") while deduplicating removes origIdx 1
    const { records: out, origIndices } = applyMarcOperations(
      records,
      [{ type: 'deduplicate', by: '001' }],
      { 2: '=LDR  00100nam a2200049 i 4500\n=001  B2\n=245  00$aBook Two Manually Edited' },
    );

    expect(out).toHaveLength(3);
    expect(origIndices).toEqual([0, 2, 3]);
    expect(out[1].fields.find((f) => f.tag === '245').subfields[0].value).toBe('Book Two Manually Edited');
    expect(out[2].fields.find((f) => f.tag === '245').subfields[0].value).toBe('Book Three');
  });

  it('P1-1: splits partial-leader .mrk files where only Record 1 has =LDR', () => {
    const partial = [
      '=LDR  00100nam a2200049 i 4500',
      '=001  R1',
      '=245  00$aFirst Title',
      '=952  \\\\$aMAIN',
      '=001  R2',
      '=245  00$aSecond Title Without Leader',
      '=952  \\\\$aMAIN',
    ].join('\n');

    const records = parseMarcMnemonic(partial);
    expect(records).toHaveLength(2);
    expect(records[1].fields.find((f) => f.tag === '245').subfields[0].value).toBe('Second Title Without Leader');
  });

  it('P1-2: xlsxToGrid preserves sparse blank cells & big-int ISBNs, and csvToGrid detects semicolons', async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('MARC');
    sheet.addRow(['LDR', '001', '020$a', '245$a']);
    const r = sheet.addRow([]);
    r.getCell(1).value = '00100nam a2200049 i 4500';
    // Leave cell 2 (001) intentionally empty (sparse!)
    r.getCell(3).value = 9780190050108;
    r.getCell(4).value = 'Sparse Row Book';
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const grid = await xlsxToGrid(buf);
    expect(grid.rows[0]).toEqual(['00100nam a2200049 i 4500', '', '9780190050108', 'Sparse Row Book']);

    const semiGrid = csvToGrid('LDR;001;245$a\n00100nam a2200049 i 4500;ID1;Semicolon Book\n');
    expect(semiGrid.header).toEqual(['LDR', '001', '245$a']);
    expect(semiGrid.rows[0][2]).toBe('Semicolon Book');
  });

  it('P1-3 & P1-4: rejects empty MARC input with 400 and parses OAI-PMH nested MARCXML', async () => {
    await expect(parseInput(Buffer.from('just random non-marc text'), 'mrk')).rejects.toMatchObject({
      status: 400,
    });

    const oaiXml = `<?xml version="1.0" encoding="UTF-8"?>
<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/">
  <ListRecords>
    <record>
      <header><identifier>oai:lib:1</identifier></header>
      <metadata>
        <marc:record xmlns:marc="http://www.loc.gov/MARC21/slim">
          <marc:leader>00100nam a2200049 i 4500</marc:leader>
          <marc:controlfield tag="001">OAI-1</marc:controlfield>
          <marc:datafield tag="245" ind1="0" ind2="0">
            <marc:subfield code="a">Harvested OAI Book</marc:subfield>
          </marc:datafield>
        </marc:record>
      </metadata>
    </record>
  </ListRecords>
</OAI-PMH>`;
    const parsed = parseMarcXml(oaiXml);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].fields.find((f) => f.tag === '245').subfields[0].value).toBe('Harvested OAI Book');
  });

  it('P1-5 & P2-2: blocks ReDoS nested quantifier regex, catches false-positive 245 Ind2, and supports DELETE /api/session/:id', async () => {
    const records = parseMarcMnemonic('=LDR  00100nam a2200049 i 4500\n=245  14$aQuantum Mechanics');
    const warns = validateRecordsDetailed(records);
    expect(warns.some((w) => w.tag === '245' && w.fixable === 'fixIndicators')).toBe(true);

    expect(() =>
      applyMarcOperations(records, [
        { type: 'editSubfield', tag: '245', subfield: 'a', find: '(a+)+$', replace: 'x', useRegex: true },
      ]),
    ).toThrow(/Unsafe nested quantifier/i);

    // Upload session -> DELETE -> subsequent preview returns 410 SESSION_EXPIRED
    const f1 = new FormData();
    f1.append('file', new Blob(['=LDR  00100nam a2200049 i 4500\n=245  00$aCache Test'], { type: 'text/plain' }), 'c.mrk');
    const r1 = await fetch(`${baseUrl}/api/preview`, { method: 'POST', body: f1 });
    const j1 = await r1.json();
    expect(j1.sessionId).toMatch(/^[a-f0-9]{32}$/);

    // skipSummaries=true returns window without summaries array
    const fSkip = new FormData();
    fSkip.append('sessionId', j1.sessionId);
    fSkip.append('skipSummaries', 'true');
    const rSkip = await fetch(`${baseUrl}/api/preview`, { method: 'POST', body: fSkip });
    const jSkip = await rSkip.json();
    expect(jSkip.summaries).toBeUndefined();
    expect(jSkip.activeRecordMrk).toContain('Cache Test');

    const delRes = await fetch(`${baseUrl}/api/session/${j1.sessionId}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);

    const fAfter = new FormData();
    fAfter.append('sessionId', j1.sessionId);
    const rAfter = await fetch(`${baseUrl}/api/preview`, { method: 'POST', body: fAfter });
    expect(rAfter.status).toBe(410);
  });

  it('P1-10: reuses sessionId & reports truncatedAuthorCount on Scopus, WoS, and Citations', async () => {
    const csv = 'Title,Authors,Year\nBig Collab,"A1; A2; A3; A4; A5; A6",2025\n';
    const pf = new FormData();
    pf.append('file', new Blob([csv], { type: 'text/csv' }), 'scopus.csv');
    pf.append('maxAuthors', '3');
    const pr = await fetch(`${baseUrl}/api/scopus-to-dc/preview`, { method: 'POST', body: pf });
    expect(pr.status).toBe(200);
    const pj = await pr.json();
    expect(pj.sessionId).toMatch(/^[a-f0-9]{32}$/);
    expect(pj.truncatedAuthorCount).toBe(1);

    // Export using sessionId ONLY (no re-upload!)
    const ef = new FormData();
    ef.append('sessionId', pj.sessionId);
    ef.append('collectionHandle', '123456789/99');
    ef.append('maxAuthors', '3');
    const er = await fetch(`${baseUrl}/api/scopus-to-dc`, { method: 'POST', body: ef });
    expect(er.status).toBe(200);
    expect(er.headers.get('x-record-count')).toBe('1');
  });

  it('decodes legacy MARC-8 (ANSEL) combining diacritics & special letters cleanly in .mrc files', () => {
    // MARC-8: 0xE2 + 'a' -> 'á', 0xE4 + 'n' -> 'ñ', 0xE8 + 'u' -> 'ü', 0xA6 -> 'Œ', 0xB1 -> 'ł'
    const marc8Bytes = Buffer.from([
      0x47, 0x61, 0x72, 0x63, 0xe2, 0x69, 0x61, // García
      0x20, 0x50, 0x65, 0xe4, 0x6e, 0x61, // Peña
      0x20, 0x4d, 0xe8, 0x75, 0x6c, 0x6c, 0x65, 0x72, // Müller
      0x20, 0xa6, 0xb1, // Œł
    ]);
    expect(decodeMarc8(marc8Bytes)).toBe('García Peña Müller Œł');

    // Build a genuine ISO 2709 binary record with blank leader[9] (' ') and MARC-8 field bytes
    const dataField = Buffer.concat([Buffer.from('1 \x1fa', 'ascii'), marc8Bytes, Buffer.from([0x1e])]);
    const dir = Buffer.from(`100${String(dataField.length).padStart(4, '0')}00000\x1e`, 'ascii');
    const baseAddr = 24 + dir.length;
    const totalLen = baseAddr + dataField.length + 1;
    const leader = `${String(totalLen).padStart(5, '0')}nam  22${String(baseAddr).padStart(5, '0')} i 4500`;
    const mrcBuf = Buffer.concat([Buffer.from(leader, 'ascii'), dir, dataField, Buffer.from([0x1d])]);

    const parsed = parseMarcBinary(mrcBuf);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].fields[0].subfields[0].value).toBe('García Peña Müller Œł');
  });

  it('preserves repeatable subfield alignment and optional indicators on lossless CSV round-trip', () => {
    const records = parseMarcMnemonic(
      [
        '=LDR  00400nam a2200145 i 4500',
        '=245  04$aThe Handbook',
        '=650  \\0$aEconomics',
        '=650  \\0$aHistory$xIndia',
        '=856  40$uhttps://example.org/full',
        '=856  42$uhttps://example.org/cover.jpg',
      ].join('\n'),
    );

    const grid = recordsToGrid(records, { includeLabels: false, includeIndicators: true });
    expect(grid.header).toContain('245$ind');
    expect(grid.header).toContain('856$ind');
    expect(grid.rows[0][grid.header.indexOf('650$x')]).toBe(' | India');

    const rebuilt = gridToRecords(grid);
    expect(rebuilt[0].fields.find((f) => f.tag === '245').ind2).toBe('4');
    const f650s = rebuilt[0].fields.filter((f) => f.tag === '650');
    expect(f650s[0].subfields).toEqual([{ code: 'a', value: 'Economics' }]);
    expect(f650s[1].subfields).toEqual([
      { code: 'a', value: 'History' },
      { code: 'x', value: 'India' },
    ]);
    const f856s = rebuilt[0].fields.filter((f) => f.tag === '856');
    expect(f856s[0].ind2).toBe('0');
    expect(f856s[1].ind2).toBe('2');
  });

  it('exports only matching subset records when filterQuery is provided to /api/convert', async () => {
    const three = [
      '=LDR  00100nam a2200049 i 4500\n=001  A1\n=245  00$aQuantum Physics',
      '=LDR  00100nam a2200049 i 4500\n=001  A2\n=245  00$aOrganic Chemistry',
      '=LDR  00100nam a2200049 i 4500\n=001  A3\n=245  00$aQuantum Computing',
    ].join('\n\n');

    const form = new FormData();
    form.append('file', new Blob([three], { type: 'text/plain' }), 'subset.mrk');
    form.append('outputFormat', 'mrk');
    form.append('filterQuery', 'quantum');
    const res = await fetch(`${baseUrl}/api/convert`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-record-count')).toBe('2');
    const text = await res.text();
    expect(text).toContain('Quantum Physics');
    expect(text).toContain('Quantum Computing');
    expect(text).not.toContain('Organic Chemistry');
  });

  it('supports manual whole-record deletion (__DELETED__), Restore via preview deletedSummaries, and conditional deleteRecords rules', async () => {
    const three = [
      '=LDR  00100nam a2200049 i 4500\n=001  A1\n=245  00$aKeep Online Book\n=856  40$uhttps://example.org/1',
      '=LDR  00100nam a2200049 i 4500\n=001  A2\n=245  00$aDraft Erratum Title',
      '=LDR  00100nam a2200049 i 4500\n=001  A3\n=245  00$aPrint Only Book',
    ].join('\n\n');

    // 1. Manual delete of record #2 (origIdx 1) via __DELETED__ sentinel
    const pForm = new FormData();
    pForm.append('file', new Blob([three], { type: 'text/plain' }), 'del.mrk');
    pForm.append('recordEdits', JSON.stringify({ 1: '__DELETED__' }));
    const pRes = await fetch(`${baseUrl}/api/preview`, { method: 'POST', body: pForm });
    expect(pRes.status).toBe(200);
    const pJson = await pRes.json();
    expect(pJson.recordCount).toBe(2);
    expect(pJson.stats.recordsDeleted).toBe(1);
    expect(pJson.deletedSummaries).toHaveLength(1);
    expect(pJson.deletedSummaries[0].origIndex).toBe(1);
    expect(pJson.deletedSummaries[0].title).toBe('Draft Erratum Title');

    // 2. Conditional deleteRecords rule: delete records missing tag 856
    const recs = parseMarcMnemonic(three);
    const { records: kept, stats } = applyMarcOperations(recs, [
      { type: 'deleteRecords', condition: 'missingTag', tag: '856' },
    ]);
    expect(kept).toHaveLength(1);
    expect(stats.recordsDeleted).toBe(2);
    expect(kept[0].fields.find((f) => f.tag === '001').value).toBe('A1');

    // 3. Conditional deleteRecords rule: contains text in 245$a
    const { records: kept2, stats: stats2 } = applyMarcOperations(recs, [
      { type: 'deleteRecords', condition: 'contains', tag: '245', subfield: 'a', matchText: 'erratum' },
    ]);
    expect(kept2).toHaveLength(2);
    expect(stats2.recordsDeleted).toBe(1);

    // 4. Exporting when all records are deleted returns HTTP 400
    const allDelForm = new FormData();
    allDelForm.append('file', new Blob([three], { type: 'text/plain' }), 'del.mrk');
    allDelForm.append('outputFormat', 'mrk');
    allDelForm.append('recordEdits', JSON.stringify({ 0: '__DELETED__', 1: '__DELETED__', 2: '__DELETED__' }));
    const allDelRes = await fetch(`${baseUrl}/api/convert`, { method: 'POST', body: allDelForm });
    expect(allDelRes.status).toBe(400);
  });

  it('parses repeated 952 item columns in CSV/Excel into separate =952 fields (tabular.js + repeatColumns round-trip)', () => {
    const csv = [
      '245$a,952$a,952$b,952$c,952$o,952$p,952$y,952$z,952$a,952$b,952$c,952$o,952$p,952$y,952$z',
      'Physics Vol 1,MAIN,MAIN,GEN,530 PHY,ACC001,BK,Copy 1,MAIN,MAIN,REF,530 PHY,ACC002,BK,Copy 2',
      'Chemistry Vol 1,MAIN,MAIN,GEN,540 CHE,ACC003,BK,Only 1,,,,,,,,',
      'Biology Vol 1,MAIN,MAIN,GEN,570 BIO,ACC004,BK,Copy 1,,,,,ACC005,REF,No branch in item 2',
    ].join('\n');

    const records = gridToRecords(csvToGrid(csv));
    expect(records).toHaveLength(3);

    // Row 1: 2 complete separate 952 fields
    const r1Items = records[0].fields.filter((f) => f.tag === '952');
    expect(r1Items).toHaveLength(2);
    expect(r1Items[0].subfields.find((s) => s.code === 'p').value).toBe('ACC001');
    expect(r1Items[0].subfields.find((s) => s.code === 'c').value).toBe('GEN');
    expect(r1Items[1].subfields.find((s) => s.code === 'p').value).toBe('ACC002');
    expect(r1Items[1].subfields.find((s) => s.code === 'c').value).toBe('REF');

    // Row 2: 2nd 952 block empty -> only 1 952 field
    const r2Items = records[1].fields.filter((f) => f.tag === '952');
    expect(r2Items).toHaveLength(1);
    expect(r2Items[0].subfields.find((s) => s.code === 'p').value).toBe('ACC003');

    // Row 3: 2nd 952 block missing $a -> STILL stays separate as Item #2 (never merges into Item #1!)
    const r3Items = records[2].fields.filter((f) => f.tag === '952');
    expect(r3Items).toHaveLength(2);
    expect(r3Items[0].subfields.find((s) => s.code === 'p').value).toBe('ACC004');
    expect(r3Items[1].subfields.find((s) => s.code === 'p').value).toBe('ACC005');
    expect(r3Items[1].subfields.find((s) => s.code === 'y').value).toBe('REF');

    // Round-trip export with repeatColumns: true -> expands into repeated 952$a..$z columns & re-imports identically
    const expanded = recordsToGrid(records, { includeLabels: true, repeatColumns: true });
    expect(expanded.header.filter((h) => h === '952$p')).toHaveLength(2);
    expect(expanded.labelRow.some((l) => l.includes('(#1)'))).toBe(true);
    expect(expanded.labelRow.some((l) => l.includes('(#2)'))).toBe(true);
    const reimported = gridToRecords(expanded);
    expect(reimported[0].fields.filter((f) => f.tag === '952')).toHaveLength(2);
    expect(reimported[1].fields.filter((f) => f.tag === '952')).toHaveLength(1);
    expect(reimported[2].fields.filter((f) => f.tag === '952')).toHaveLength(2);
  });

  it('auto-maps and groups repeated 952 item columns in Excel/CSV -> MARC (delimitedToMarc.js)', async () => {
    // Test with genuine .xlsx having exact duplicate 952$a..$z headers for 2 items
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Books');
    ws.addRow([
      'Title',
      '952$a', '952$b', '952$c', '952$o', '952$p', '952$y', '952$z',
      '952$a', '952$b', '952$c', '952$o', '952$p', '952$y', '952$z',
    ]);
    ws.addRow([
      'Linear Algebra',
      'MAIN', 'MAIN', 'GEN', '512 LIN', 'ACC101', 'BK', 'Shelf 1',
      'MAIN', 'MAIN', 'REF', '512 LIN', 'ACC102', 'BK', 'Reference',
    ]);
    ws.addRow([
      'Single Copy Book',
      'MAIN', 'MAIN', 'GEN', '510 SIN', 'ACC103', 'BK', 'Only copy',
      '', '', '', '', '', '', '',
    ]);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const inspected = await inspectDelimitedForMarc(xlsxBuf, 'multi_items.xlsx');
    // Every single one of the 15 columns (Title + 7 item-1 cols + 7 item-2 cols) auto-maps!
    expect(inspected.mappings.filter((m) => m.enabled)).toHaveLength(15);
    expect(inspected.mappings.filter((m) => m.tag === '952')).toHaveLength(14);

    const { records } = await buildMarcFromDelimitedMapping(xlsxBuf, 'multi_items.xlsx', {
      mappings: inspected.mappings,
    });
    expect(records).toHaveLength(2);

    const r1Items = records[0].fields.filter((f) => f.tag === '952');
    expect(r1Items).toHaveLength(2);
    expect(r1Items[0].subfields.find((s) => s.code === 'p').value).toBe('ACC101');
    expect(r1Items[1].subfields.find((s) => s.code === 'p').value).toBe('ACC102');
    expect(r1Items[1].subfields.find((s) => s.code === 'c').value).toBe('REF');

    const r2Items = records[1].fields.filter((f) => f.tag === '952');
    expect(r2Items).toHaveLength(1);
    expect(r2Items[0].subfields.find((s) => s.code === 'p').value).toBe('ACC103');
  });

  it('swapField handles control-to-data (001 -> 035$a) and data-to-control (020$a -> 001) cleanly', () => {
    const recs = parseMarcMnemonic(
      '=LDR  00100nam a2200049 i 4500\n=001  EDZ0001234\n=020  \\\\$a9780190050108\n=245  00$aTest Book',
    );
    const { records: r1 } = applyMarcOperations(recs, [
      { type: 'swapField', sourceTag: '001', targetTag: '035', targetSubfield: 'a', mode: 'copy' },
    ]);
    const f035 = r1[0].fields.find((f) => f.tag === '035');
    expect(f035.subfields).toEqual([{ code: 'a', value: 'EDZ0001234' }]);

    const { records: r2 } = applyMarcOperations(recs, [
      { type: 'swapField', sourceTag: '020', sourceSubfield: 'a', targetTag: '001', mode: 'copy' },
    ]);
    const f001s = r2[0].fields.filter((f) => f.tag === '001');
    expect(f001s.map((f) => f.value)).toEqual(['EDZ0001234', '9780190050108']);
  });
});
