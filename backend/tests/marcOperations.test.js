import {
  applyMarcOperations,
  buildRecordSummaries,
  computeRecordDiffs,
} from '../src/lib/marcOperations.js';
import { parseMarcMnemonic } from '../src/lib/marcMnemonic.js';
import { validateRecordsDetailed } from '../src/lib/validate.js';
import app from '../src/index.js';

const SAMPLE_MRK = `=LDR  00400nam  2200145   4500
=001  REC001
=020  \\\\$a9780190050108
=050  \\0$aDT515.57$b.O94 2022
=245  00$aThe Oxford handbook of history /$cedited by A. Scholar.
=260  \\\\$aNew York :$bOxford Press,$c2022.
=300  \\\\$a1 online resource (500 pages).
=856  40$uhttps://academic.oup.com/book/123
=938  \\\\$aVendor Junk Field

=LDR  00400nam  2200145   4500
=001  REC001
=020  \\\\$a9780190050108
=245  00$aThe Oxford handbook of history /
`;

describe('MARC21 Batch Operations Engine (MarcEdit parity+)', () => {
  it('supports Add Field, Delete Field, Edit Subfield (Regex), Proxy URL, and Swap Field', () => {
    const records = parseMarcMnemonic(SAMPLE_MRK).slice(0, 1);
    const { records: out, stats } = applyMarcOperations(records, [
      { type: 'deleteField', tag: '938' },
      { type: 'addField', tag: '942', ind1: ' ', ind2: ' ', content: '$cEBK' },
      { type: 'proxyUrl', prefix: 'https://ezproxy.uni.edu/login?url=', publicNote: 'Campus Access' },
      { type: 'swapField', sourceTag: '260', targetTag: '264', mode: 'move' },
      { type: 'editSubfield', tag: '264', subfield: 'b', find: 'Oxford Press', replace: 'Oxford University Press' },
    ]);

    expect(out[0].fields.some((f) => f.tag === '938')).toBe(false);
    expect(out[0].fields.find((f) => f.tag === '942')?.subfields).toEqual([{ code: 'c', value: 'EBK' }]);
    const f856 = out[0].fields.find((f) => f.tag === '856');
    expect(f856.subfields.find((s) => s.code === 'u').value).toBe(
      'https://ezproxy.uni.edu/login?url=https://academic.oup.com/book/123',
    );
    expect(f856.subfields.find((s) => s.code === 'z').value).toBe('Campus Access');
    expect(out[0].fields.some((f) => f.tag === '260')).toBe(false);
    const f264 = out[0].fields.find((f) => f.tag === '264');
    expect(f264.ind2).toBe('1');
    expect(f264.subfields.find((s) => s.code === 'b').value).toBe('Oxford University Press,');
    expect(stats.fieldsDeleted).toBeGreaterThanOrEqual(2);
    expect(stats.fieldsAdded).toBeGreaterThanOrEqual(2);
  });

  it('fixes 245 non-filing indicator, generates online RDA 336/337/338, normalizes Leader, adds Koha 952, and deduplicates', () => {
    const records = parseMarcMnemonic(SAMPLE_MRK);
    const { records: out, stats } = applyMarcOperations(records, [
      { type: 'deduplicate', by: '001' },
      { type: 'fixIndicators' },
      { type: 'generateRda' },
      { type: 'normalizeLeader' },
      {
        type: 'koha952',
        homeBranch: 'MAIN',
        holdingBranch: 'MAIN',
        location: 'EBOOK',
        itemType: 'EBK',
        callNumberSource: 'auto',
        barcodePrefix: 'LIB',
        barcodeStart: 10,
      },
    ]);

    expect(out).toHaveLength(1);
    expect(stats.duplicatesRemoved).toBe(1);
    expect(out[0].fields.find((f) => f.tag === '245').ind2).toBe('4'); // "The "
    expect(out[0].leader[9]).toBe('a'); // UTF-8
    expect(out[0].leader[18]).toBe('i'); // RDA/ISBD
    expect(out[0].fields.find((f) => f.tag === '336').subfields[0].value).toBe('text');
    expect(out[0].fields.find((f) => f.tag === '337').subfields[0].value).toBe('computer');
    expect(out[0].fields.find((f) => f.tag === '338').subfields[0].value).toBe('online resource');

    const f952 = out[0].fields.find((f) => f.tag === '952');
    expect(f952.subfields.find((s) => s.code === 'a').value).toBe('MAIN');
    expect(f952.subfields.find((s) => s.code === 'o').value).toBe('DT515.57 .O94 2022');
    expect(f952.subfields.find((s) => s.code === 'p').value).toBe('LIB00010');
    expect(f952.subfields.find((s) => s.code === 'y').value).toBe('EBK');
  });

  it('applies manual per-record .mrk edits and computes before/after line diffs', () => {
    const before = parseMarcMnemonic(SAMPLE_MRK).slice(0, 1);
    const editedMrk = `=LDR  00400nam a2200145 i 4500\n=001  REC001\n=245  04$aThe Edited Handbook`;
    const { records: after, stats } = applyMarcOperations(before, [], { 0: editedMrk });

    expect(stats.manualEditsApplied).toBe(1);
    expect(after[0].fields.find((f) => f.tag === '245').subfields[0].value).toBe('The Edited Handbook');

    const diffs = computeRecordDiffs(before, after);
    expect(diffs).toHaveLength(1);
    expect(diffs[0].lines.some((l) => l.kind === 'added' && l.text.includes('The Edited Handbook'))).toBe(true);
    expect(diffs[0].lines.some((l) => l.kind === 'removed' && l.text.includes('938'))).toBe(true);
  });

  it('builds summaries and detailed warnings with recordIndex & fixable tags', () => {
    const records = parseMarcMnemonic(SAMPLE_MRK);
    const detailed = validateRecordsDetailed(records);
    expect(detailed.some((w) => w.tag === '245' && w.fixable === 'fixIndicators')).toBe(true);
    expect(detailed.some((w) => w.tag === '001' && w.fixable === 'deduplicate')).toBe(true);

    const summaries = buildRecordSummaries(records, detailed);
    expect(summaries).toHaveLength(2);
    expect(summaries[0].controlNumber).toBe('REC001');
    expect(summaries[0].isbn).toBe('9780190050108');
    expect(summaries[0].warningCount).toBeGreaterThan(0);
  });

  it('POST /api/preview and POST /api/convert execute queued operations end-to-end', async () => {
    const server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
      const ops = JSON.stringify([
        { type: 'deduplicate', by: '001' },
        { type: 'fixIndicators' },
        { type: 'deleteField', tag: '938' },
      ]);

      const previewForm = new FormData();
      previewForm.append('file', new Blob([SAMPLE_MRK], { type: 'text/plain' }), 'sample.mrk');
      previewForm.append('operations', ops);

      const previewRes = await fetch(`${baseUrl}/api/preview`, { method: 'POST', body: previewForm });
      expect(previewRes.status).toBe(200);
      const previewJson = await previewRes.json();
      expect(previewJson.originalRecordCount).toBe(2);
      expect(previewJson.recordCount).toBe(1);
      expect(previewJson.stats.duplicatesRemoved).toBe(1);
      expect(previewJson.activeRecordMrk).toContain('=245  04$a');
      expect(previewJson.activeRecordMrk).not.toContain('=938');
      expect(previewJson.diffs.length).toBeGreaterThan(0);

      const convertForm = new FormData();
      convertForm.append('file', new Blob([SAMPLE_MRK], { type: 'text/plain' }), 'sample.mrk');
      convertForm.append('outputFormat', 'mrk');
      convertForm.append('operations', ops);

      const convertRes = await fetch(`${baseUrl}/api/convert`, { method: 'POST', body: convertForm });
      expect(convertRes.status).toBe(200);
      const mrkOut = await convertRes.text();
      expect(mrkOut).toContain('=245  04$a');
      expect(mrkOut).not.toContain('=938');
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it('targets exact occurrences (1st, 2nd+, #N) and indicator/content conditions for Add/Modify/Delete Subfield & Indicators', () => {
    const multiAuthorMrk = [
      '=LDR  00400nam a2200145 i 4500',
      '=100  1\\$aFalola, Toyin,$eauthor.',
      '=100  1\\$aHeaton, Matthew M.,',
      '=100  1\\$aOjo, Matthews A.,',
      '=245  04$aThe Handbook',
      '=856  40$uhttps://example.edu/fulltext',
      '=856  42$uhttps://example.edu/cover.jpg',
    ].join('\n');

    const records = parseMarcMnemonic(multiAuthorMrk);
    const issues = validateRecordsDetailed(records);
    expect(issues.some((w) => w.tag === '100' && w.fixable === 'fixRepeatable100')).toBe(true);

    // 1. Add $e only to 2nd 100 (#2), insert $d before $e on 1st 100, add $z ONLY to 856 where ind2=0
    const { records: step1 } = applyMarcOperations(records, [
      {
        type: 'addSubfield',
        tag: '100',
        subfield: 'e',
        value: 'editor.',
        occurrence: 'nth',
        occurrenceNumber: 2,
      },
      {
        type: 'addSubfield',
        tag: '100',
        subfield: 'd',
        value: '1953-',
        occurrence: 'first',
        position: 'before',
        anchorSubfield: 'e',
      },
      {
        type: 'addSubfield',
        tag: '100',
        subfield: 'e',
        value: 'contributor.',
        occurrence: 'all',
        whereOperator: 'missingSubfield',
        whereSubfield: 'e',
        onlyIfMissing: true,
      },
      {
        type: 'addSubfield',
        tag: '856',
        subfield: 'z',
        value: 'Full text online',
        ind2Filter: '0',
      },
    ]);

    const f100s = step1[0].fields.filter((f) => f.tag === '100');
    expect(f100s[0].subfields).toEqual([
      { code: 'a', value: 'Falola, Toyin,' },
      { code: 'd', value: '1953-' },
      { code: 'e', value: 'author.' },
    ]);
    expect(f100s[1].subfields).toEqual([
      { code: 'a', value: 'Heaton, Matthew M.,' },
      { code: 'e', value: 'editor.' },
    ]);
    expect(f100s[2].subfields).toEqual([
      { code: 'a', value: 'Ojo, Matthews A.,' },
      { code: 'e', value: 'contributor.' },
    ]);

    const f856s = step1[0].fields.filter((f) => f.tag === '856');
    expect(f856s[0].subfields.some((s) => s.code === 'z' && s.value === 'Full text online')).toBe(true);
    expect(f856s[1].subfields.some((s) => s.code === 'z')).toBe(false);

    // 2. Modify subfield (set / append), Delete subfield on specific occurrence, Edit Indicators, & fixRepeatable100
    const { records: step2 } = applyMarcOperations(step1, [
      {
        type: 'editSubfield',
        tag: '100',
        subfield: 'e',
        action: 'set',
        value: 'co-editor.',
        occurrence: 'nth',
        occurrenceNumber: 2,
      },
      {
        type: 'deleteSubfield',
        tag: '100',
        subfield: 'd',
        occurrence: 'first',
      },
      {
        type: 'editIndicators',
        tag: '100',
        ind1: '0',
        occurrence: 'last',
      },
      {
        type: 'fixRepeatable100',
      },
    ]);

    const remaining100 = step2[0].fields.filter((f) => f.tag === '100');
    const added700 = step2[0].fields.filter((f) => f.tag === '700');
    expect(remaining100).toHaveLength(1);
    expect(remaining100[0].subfields.some((s) => s.code === 'd')).toBe(false);
    expect(added700).toHaveLength(2);
    expect(added700[0].subfields.find((s) => s.code === 'e').value).toBe('co-editor.');
    expect(added700[1].ind1).toBe('0');
  });

  it('avoids false diffs after deduplication, respects 008 language for 245 indicators, normalizes ISBN-10→13, and generates 40-char 008', () => {
    const records = parseMarcMnemonic(
      [
        '=LDR  01234',
        '=001  A1',
        '=008  220101s2022    xx      o           eng d',
        '=020  \\\\$a0-19-852663-6 (pbk)',
        '=245  00$aDie Casting Handbook',
        '',
        '=LDR  01234',
        '=001  A1',
        '=008  220101s2022    xx      o           eng d',
        '=245  00$aDie Casting Handbook',
        '',
        '=LDR  00400nam a2200145 i 4500',
        '=001  B2',
        '=008  220101s2022    gw                  ger d',
        '=020  \\\\$a978-1-009-67962-6',
        '=245  00$aDie Verwandlung',
        '=264  \\1$aBerlin :$bVerlag,$c2021.',
      ].join('\n'),
    );

    // Language-aware validation: English "Die Casting" NOT flagged; German "Die Verwandlung" IS flagged
    const warnings = validateRecordsDetailed(records);
    expect(warnings.some((w) => w.recordIndex === 0 && w.tag === '245')).toBe(false);
    expect(warnings.some((w) => w.recordIndex === 2 && w.tag === '245' && w.fixable === 'fixIndicators')).toBe(true);

    // Pure deduplication produces ZERO fake diffs when origIndices are passed
    const dedupOnly = applyMarcOperations(records, [{ type: 'deduplicate', by: '001' }]);
    expect(dedupOnly.records).toHaveLength(2);
    const fakeDiffs = computeRecordDiffs(records, dedupOnly.records, 25, dedupOnly.origIndices);
    expect(fakeDiffs).toHaveLength(0);

    // normalizeLeader pads short malformed leader digits; normalizeIsbn converts ISBN-10→13 & strips hyphens;
    // generate008 creates valid 40-char 008 when missing; fixIndicators fixes German "Die " only
    const recWithout008 = parseMarcMnemonic(
      '=LDR  01234\n=020  \\\\$a0-19-852663-6 (pbk)\n=245  00$aLa Paz Guide\n=264  \\1$aLondon :$bPress,$c2023.\n=856  40$uhttps://example.org/book',
    );
    const { records: fixed } = applyMarcOperations(recWithout008, [
      { type: 'normalizeLeader' },
      { type: 'normalizeIsbn' },
      { type: 'generate008' },
      { type: 'fixIndicators' },
    ]);

    expect(fixed[0].leader).toHaveLength(24);
    expect(/^\d{5}/.test(fixed[0].leader)).toBe(true);
    expect(/^\d{5}/.test(fixed[0].leader.slice(12, 17))).toBe(true);
    expect(fixed[0].fields.find((f) => f.tag === '020').subfields[0].value).toBe('9780198526636 (pbk)');
    const f008 = fixed[0].fields.find((f) => f.tag === '008');
    expect(f008.value).toHaveLength(40);
    expect(f008.value.slice(6, 11)).toBe('s2023');
    expect(f008.value[23]).toBe('o');
    // "La Paz Guide" (eng) must stay ind2=0
    expect(fixed[0].fields.find((f) => f.tag === '245').ind2).toBe('0');

    // Summary includes tags array for Has/Missing Tag sidebar filter
    const summaries = buildRecordSummaries(fixed, []);
    expect(summaries[0].tags).toContain('008');
    expect(summaries[0].tags).toContain('020');
  });
});
