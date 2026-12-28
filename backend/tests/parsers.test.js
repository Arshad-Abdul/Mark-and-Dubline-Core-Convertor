import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { parseMarcBinary, writeMarcBinary } from '../src/lib/marcBinary.js';
import { parseMarcMnemonic, writeMarcMnemonic } from '../src/lib/marcMnemonic.js';
import { parseMarcXml, writeMarcXml } from '../src/lib/marcXml.js';
import { xlsxToGrid } from '../src/lib/tabular.js';
import { scopusCsvToDublinCoreCsv } from '../src/lib/scopusDublinCore.js';
import { wosToDublinCoreCsv } from '../src/lib/wosDublinCore.js';
import { detectFormatFromFilename } from '../src/lib/convert.js';
import { decodeTextBuffer, encodeCsvBuffer, getCsvContentType } from '../src/lib/csvEncoding.js';
import { encodeWarningsHeader, getFileExtension, setDownloadHeaders } from '../src/lib/httpUtils.js';

describe('MARC Binary (ISO 2709) UTF-8 & Safety', () => {
  it('round-trips UTF-8 accented and non-Latin characters without mojibake', () => {
    const original = [
      {
        leader: '00000nam a2200000 i 4500',
        fields: [
          { tag: '001', value: 'REC-001' },
          {
            tag: '100',
            ind1: '1',
            ind2: ' ',
            subfields: [{ code: 'a', value: 'García Márquez, Gabriel — Müller' }],
          },
          {
            tag: '245',
            ind1: '1',
            ind2: '0',
            subfields: [{ code: 'a', value: 'Cien años de soledad · हिंदी संस्करण' }],
          },
        ],
      },
    ];

    const binary = writeMarcBinary(original);
    const parsed = parseMarcBinary(binary);

    expect(parsed).toHaveLength(1);
    expect(parsed[0].leader[9]).toBe('a');
    expect(parsed[0].fields[1].subfields[0].value).toBe('García Márquez, Gabriel — Müller');
    expect(parsed[0].fields[2].subfields[0].value).toBe('Cien años de soledad · हिंदी संस्करण');
  });

  it('throws 400 error when a field exceeds ISO 2709 9,999-byte limit', () => {
    const oversized = [
      {
        leader: '00000nam a2200000 i 4500',
        fields: [
          {
            tag: '505',
            ind1: '0',
            ind2: '0',
            subfields: [{ code: 'a', value: 'A'.repeat(10050) }],
          },
        ],
      },
    ];

    expect(() => writeMarcBinary(oversized)).toThrow(/9,999 bytes/);
  });
});

describe('MARC Mnemonic (.mrk) BOM & Dollar Escapes', () => {
  it('strips leading UTF-8 BOM so Record 1 leader is preserved', () => {
    const mrk = '\uFEFF=LDR  01234nam a2200241 i 4500\n=245  10$aTest Title\n';
    const records = parseMarcMnemonic(mrk);
    expect(records).toHaveLength(1);
    expect(records[0].leader).toBe('01234nam a2200241 i 4500');
    expect(records[0].fields[0].subfields[0].value).toBe('Test Title');
  });

  it('handles currency $c$49.99, {dollar} escapes, and numeric subfield codes like $223', () => {
    const mrk = [
      '=LDR  01234nam a2200241 i 4500',
      '=020  \\\\$a9780190050108$c$49.99',
      '=082  04$a966.9$223',
      '=520  \\\\$aBudget of {dollar}20 million.',
    ].join('\n');

    const records = parseMarcMnemonic(mrk);
    const f020 = records[0].fields.find((f) => f.tag === '020');
    const f082 = records[0].fields.find((f) => f.tag === '082');
    const f520 = records[0].fields.find((f) => f.tag === '520');

    expect(f020.subfields).toEqual([
      { code: 'a', value: '9780190050108' },
      { code: 'c', value: '$49.99' },
    ]);
    expect(f082.subfields).toEqual([
      { code: 'a', value: '966.9' },
      { code: '2', value: '23' },
    ]);
    expect(f520.subfields[0].value).toBe('Budget of $20 million.');

    const serialized = writeMarcMnemonic(records);
    expect(serialized).toContain('{dollar}49.99');
    expect(serialized).toContain('{dollar}20 million.');
    const roundTripped = parseMarcMnemonic(serialized);
    expect(roundTripped[0].fields[0].subfields[1].value).toBe('$49.99');
  });

  it('splits records with empty =LDR lines instead of merging them', () => {
    const mrk = [
      '=LDR  ',
      '=020  \\\\$a978-1-009-67962-6',
      '=245  \\\\$aQuantum Mechanics',
      '',
      '=LDR  ',
      '=020  \\\\$a978-1-108-83612-8',
      '=245  \\\\$aNon-Canonical English Syntax',
    ].join('\n');

    const records = parseMarcMnemonic(mrk);
    expect(records).toHaveLength(2);
    expect(records[0].fields.find((f) => f.tag === '245').subfields[0].value).toBe('Quantum Mechanics');
    expect(records[1].fields.find((f) => f.tag === '245').subfields[0].value).toBe('Non-Canonical English Syntax');
  });

  it('splits leaderless .mrk records separated by blank lines', () => {
    const mrk = [
      '=020  \\\\$a978-1-009-67962-6',
      '=100  \\\\$aCetto, Ana María',
      '=245  \\\\$aQuantum Mechanics: A Physical Approach',
      '=952  \\\\$aIITHLIB$yOAEBK',
      '',
      '=020  \\\\$a978-1-108-83612-8',
      '=245  \\\\$aNon-Canonical English Syntax',
      '=952  \\\\$aIITHLIB$yOAEBK',
    ].join('\n');

    const records = parseMarcMnemonic(mrk);
    expect(records).toHaveLength(2);
    expect(records[0].fields).toHaveLength(4);
    expect(records[1].fields).toHaveLength(3);
    expect(records[1].fields[0].subfields[0].value).toBe('978-1-108-83612-8');
  });

  it('splits contiguous leaderless .mrk records even with no blank lines', () => {
    const mrk = [
      '=020  \\\\$a978-1-009-67962-6',
      '=100  \\\\$aCetto, Ana María',
      '=245  \\\\$aQuantum Mechanics: A Physical Approach',
      '=952  \\\\$aIITHLIB',
      '=020  \\\\$a978-1-108-83612-8',
      '=245  \\\\$aNon-Canonical English Syntax',
      '=952  \\\\$aIITHLIB',
      '=245  \\\\$aTitle Without ISBN',
      '=952  \\\\$aIITHLIB',
    ].join('\n');

    const records = parseMarcMnemonic(mrk);
    expect(records).toHaveLength(3);
    expect(records[0].fields.map((f) => f.tag)).toEqual(['020', '100', '245', '952']);
    expect(records[1].fields.map((f) => f.tag)).toEqual(['020', '245', '952']);
    expect(records[2].fields.map((f) => f.tag)).toEqual(['245', '952']);
  });
});

describe('MARCXML Namespace & Control Character Safety', () => {
  it('parses namespace-prefixed <marc:collection> records', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<marc:collection xmlns:marc="http://www.loc.gov/MARC21/slim">
  <marc:record>
    <marc:leader>01234nam a2200241 i 4500</marc:leader>
    <marc:controlfield tag="001">LOC-42</marc:controlfield>
    <marc:datafield tag="245" ind1="1" ind2="0">
      <marc:subfield code="a">Namespaced Book</marc:subfield>
    </marc:datafield>
  </marc:record>
</marc:collection>`;

    const records = parseMarcXml(xml);
    expect(records).toHaveLength(1);
    expect(records[0].leader).toBe('01234nam a2200241 i 4500');
    expect(records[0].fields[0]).toEqual({ tag: '001', value: 'LOC-42' });
    expect(records[0].fields[1].subfields[0]).toEqual({ code: 'a', value: 'Namespaced Book' });
  });

  it('strips illegal XML 1.0 control characters when serializing MARCXML', () => {
    const xml = writeMarcXml([
      {
        leader: '01234nam a2200241 i 4500',
        fields: [{ tag: '245', ind1: '0', ind2: '0', subfields: [{ code: 'a', value: 'Bad\x00Char\x07Title' }] }],
      },
    ]);
    expect(xml).toContain('BadCharTitle');
    expect(xml).not.toContain('\x00');
  });
});

describe('Tabular Excel Reader (.xlsx, richText, empty, legacy .xls)', () => {
  it('reads ExcelJS richText, hyperlink, and formula cells cleanly without [object Object]', async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('MARC');
    sheet.addRow(['LDR', '245$a', '856$u']);
    sheet.addRow([
      '01234nam a2200241 i 4500',
      { richText: [{ text: 'Rich ' }, { text: 'Title' }] },
      { text: 'https://example.org/book', hyperlink: 'https://example.org/book' },
    ]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const grid = await xlsxToGrid(buf);

    expect(grid.header).toEqual(['LDR', '245$a', '856$u']);
    expect(grid.rows[0][1]).toBe('Rich Title');
    expect(grid.rows[0][2]).toBe('https://example.org/book');
  });

  it('handles empty workbooks without throwing', async () => {
    const wb = new ExcelJS.Workbook();
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const grid = await xlsxToGrid(buf);
    expect(grid).toEqual({ header: [], rows: [] });
  });

  it('reads legacy BIFF8 .xls workbooks cleanly', async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['LDR', '245$a'],
      ['01234nam a2200241 i 4500', 'Legacy XLS Record'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'biff8' });
    const grid = await xlsxToGrid(buf);
    expect(grid.header).toEqual(['LDR', '245$a']);
    expect(grid.rows[0][1]).toBe('Legacy XLS Record');
  });
});

describe('Scopus & Web of Science Dublin Core Mappers', () => {
  it('WoS combines both ISSN and eISSN, strips dx.doi.org, strips CR, and respects previewLimit', async () => {
    const tsv = [
      'TI\tAF\tSO\tPY\tSN\tEI\tDI\tUT\tAB',
      'Sample Study\tDoe, Jane; Smith, John\tLibrary Journal\t2024\t0022-3229\t1875-5879\thttp://dx.doi.org/10.1000/xyz\tWOS:0001\tLine one\rLine two',
      'Second Study\tLee, Kim\tLibrary Journal\t1899\t1234567X\t\thttps://doi.org/10.1000/abc\tWOS:0002\tShort abstract',
    ].join('\n');

    const preview = await wosToDublinCoreCsv(Buffer.from(tsv, 'utf-8'), {
      filename: 'wos.tsv',
      collectionHandle: '123456789/10',
      wosIdField: 'dc.identifier.other',
      previewLimit: 1,
    });

    expect(preview.recordCount).toBe(2);
    expect(preview.rows).toHaveLength(1);
    expect(preview.header).toContain('dc.identifier.other');

    const issnIdx = preview.header.indexOf('dc.identifier.issn');
    const doiIdx = preview.header.indexOf('dc.identifier.doi');
    const absIdx = preview.header.indexOf('dc.description.abstract');
    expect(preview.rows[0][issnIdx]).toBe('0022-3229||1875-5879');
    expect(preview.rows[0][doiIdx]).toBe('10.1000/xyz');
    expect(preview.rows[0][absIdx]).toBe('Line one Line two');
  });

  it('Scopus normalizes DOI URLs and strips CR/LF cleanly', async () => {
    const csv = [
      'Title,Authors,Year,DOI,ISSN,Abstract',
      '"Study A","Patel, A.; Nair, R.",2024,"https://doi.org/10.1016/test","1389130","Para 1\rPara 2"',
    ].join('\n');

    const res = await scopusCsvToDublinCoreCsv(Buffer.from(csv, 'utf-8'), {
      filename: 'scopus.csv',
      collectionHandle: '123456789/5',
      previewLimit: 10,
    });

    const doiIdx = res.header.indexOf('dc.identifier.doi');
    const issnIdx = res.header.indexOf('dc.identifier.issn');
    const absIdx = res.header.indexOf('dc.description.abstract');
    expect(res.rows[0][doiIdx]).toBe('10.1016/test');
    expect(res.rows[0][issnIdx]).toBe('0138-9130');
    expect(res.rows[0][absIdx]).toBe('Para 1 Para 2');
  });
});

describe('HTTP & Filename Utilities', () => {
  it('handles extensionless filenames safely', () => {
    expect(getFileExtension('csv')).toBe('');
    expect(detectFormatFromFilename('csv')).toBeNull();
    expect(getFileExtension('export.MRK')).toBe('mrk');
  });

  it('builds ASCII-safe + RFC 5987 Content-Disposition for Unicode filenames', () => {
    const headers = {};
    const mockRes = { setHeader: (k, v) => { headers[k] = v; } };
    setDownloadHeaders(mockRes, 'catálogo "2026".csv', 'text/csv; charset=utf-8');
    expect(headers['Content-Disposition']).toContain('filename="cat_logo _2026_.csv"');
    expect(headers['Content-Disposition']).toContain("filename*=UTF-8''cat%C3%A1logo%20%222026%22.csv");
  });

  it('caps X-Warnings header strictly under byte budget', () => {
    const bigWarnings = Array.from({ length: 50 }, (_, i) => `Record ${i + 1}: missing leader and title field with extra diagnostic context`);
    const encoded = encodeWarningsHeader(bigWarnings, 1200);
    expect(encoded.length).toBeLessThanOrEqual(1200);
    expect(JSON.parse(decodeURIComponent(encoded)).length).toBeGreaterThan(0);
  });
});

describe('CSV Encodings (UTF-8 BOM, UTF-8, Windows-1252, ASCII)', () => {
  const sample = 'author,note\r\n"Cetto, Ana María; de la Peña, Luis","€50 — हिंदी"\r\n';

  it('encodes utf8-bom with exact EF BB BF prefix and no double BOM', () => {
    const buf = encodeCsvBuffer('\uFEFF' + sample, 'utf8-bom');
    expect(buf[0]).toBe(0xef);
    expect(buf[1]).toBe(0xbb);
    expect(buf[2]).toBe(0xbf);
    expect(buf.slice(3).toString('utf-8')).toBe(sample);
    expect(getCsvContentType('utf8-bom')).toBe('text/csv; charset=utf-8');
  });

  it('encodes plain utf8 without BOM', () => {
    const buf = encodeCsvBuffer('\uFEFF' + sample, 'utf8');
    expect(buf[0]).not.toBe(0xef);
    expect(buf.toString('utf-8')).toBe(sample);
    expect(getCsvContentType('utf8')).toBe('text/csv; charset=utf-8');
  });

  it('encodes Windows-1252 accurately for Western accents and CP-1252 punctuation, and decodes back cleanly', () => {
    const buf = encodeCsvBuffer(sample, 'win1252');
    expect(buf.includes(0xed)).toBe(true); // í
    expect(buf.includes(0xf1)).toBe(true); // ñ
    expect(buf.includes(0x80)).toBe(true); // €
    expect(buf.includes(0x97)).toBe(true); // —
    expect(getCsvContentType('win1252')).toBe('text/csv; charset=windows-1252');

    // Decoding back through decodeTextBuffer auto-detects non-UTF-8 and preserves accents cleanly
    const decoded = decodeTextBuffer(buf);
    expect(decoded).toContain('Ana María; de la Peña');
    expect(decoded).toContain('€50 —');
    expect(decoded).toContain('?'); // non-Latin fallback instead of corrupt byte truncation
  });

  it('encodes ASCII cleanly by stripping diacritics and transliterating punctuation', () => {
    const buf = encodeCsvBuffer(sample, 'ascii');
    const text = buf.toString('ascii');
    expect(text).toContain('Ana Maria; de la Pena');
    expect(text).toContain('EUR50 -');
    expect(getCsvContentType('ascii')).toBe('text/csv; charset=us-ascii');
  });
});
