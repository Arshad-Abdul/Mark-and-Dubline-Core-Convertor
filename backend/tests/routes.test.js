import app from '../src/index.js';

describe('Express API Routes (Integration)', () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('GET /api/health returns ok and maxFileSizeMb with helmet security headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.maxFileSizeMb).toBeGreaterThan(0);
    expect(body.limits).toMatchObject({
      maxFileSizeMb: expect.any(Number),
      maxRecords: expect.any(Number),
      maxXlsxRecords: expect.any(Number),
      maxBatchFiles: expect.any(Number),
      maxBatchTotalMb: expect.any(Number),
    });
  });

  it('POST /api/convert handles Unicode filenames via RFC 5987 without ERR_INVALID_CHAR', async () => {
    const form = new FormData();
    form.append(
      'file',
      new Blob(['=LDR  00100nam a2200049 i 4500\n=245  10$aGarcía Márquez\n'], { type: 'text/plain' }),
      'catálogo_2026.mrk',
    );
    form.append('outputFormat', 'csv');

    const res = await fetch(`${baseUrl}/api/convert`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    const disp = res.headers.get('content-disposition') || '';
    expect(disp).toContain("filename*=UTF-8''");
    expect(res.headers.get('x-record-count')).toBe('1');
  });

  it('POST /api/convert rejects executable uploads with HTTP 400 (not 500)', async () => {
    const form = new FormData();
    form.append('file', new Blob(['MZ'], { type: 'application/x-msdownload' }), 'bad.exe');
    form.append('outputFormat', 'csv');

    const res = await fetch(`${baseUrl}/api/convert`, { method: 'POST', body: form });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/not permitted/i);
  });

  it('POST /api/convert/batch deduplicates colliding output filenames in ZIP', async () => {
    const mrk = '=LDR  00100nam a2200049 i 4500\n=245  10$aBook One\n';
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?><collection><record><leader>00100nam a2200049 i 4500</leader><datafield tag="245" ind1="1" ind2="0"><subfield code="a">Book Two</subfield></datafield></record></collection>';

    const form = new FormData();
    form.append('files', new Blob([mrk], { type: 'text/plain' }), 'catalog.mrk');
    form.append('files', new Blob([xml], { type: 'application/xml' }), 'catalog.xml');
    form.append('outputFormat', 'csv');

    const res = await fetch(`${baseUrl}/api/convert/batch`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-file-count')).toBe('2');
    expect(res.headers.get('x-record-count')).toBe('2');
  });

  it('POST /api/wos-to-dc/preview rejects invalid wosIdField with HTTP 400', async () => {
    const form = new FormData();
    form.append('file', new Blob(['TI\tPY\nTitle\t2024'], { type: 'text/tab-separated-values' }), 'wos.tsv');
    form.append('wosIdField', 'dc.evil,injected');

    const res = await fetch(`${baseUrl}/api/wos-to-dc/preview`, { method: 'POST', body: form });
    expect(res.status).toBe(400);
  });

  it('POST /api/scopus-to-dc omits oversized X-Detected-Columns response header', async () => {
    const form = new FormData();
    form.append('file', new Blob(['Title,Authors,Year\nPaper,Doe J.,2025'], { type: 'text/csv' }), 'scopus.csv');
    form.append('collectionHandle', '123456789/9');

    const res = await fetch(`${baseUrl}/api/scopus-to-dc`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-detected-columns')).toBeNull();
    expect(res.headers.get('x-record-count')).toBe('1');
  });

  it('POST /api/book-catalog/preview returns autoMapping and preserves single-subject CSV rows', async () => {
    const form = new FormData();
    form.append(
      'file',
      new Blob(['title,subject\nBook A,History\nBook B,Physics; Math'], { type: 'text/csv' }),
      'books.csv',
    );

    const res = await fetch(`${baseUrl}/api/book-catalog/preview`, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.autoMapping).toBeDefined();
    const subjIdx = json.header.indexOf('subject');
    expect(json.rows[0][subjIdx]).toBe('History');
    expect(json.rows[1][subjIdx]).toBe('Physics');
  });

  it('supports utf8, utf8-bom, win1252, and ascii CSV encodings on /api/convert and /api/scopus-to-dc', async () => {
    const mrk = '=LDR  00100nam a2200049 i 4500\n=100  1\\$aCetto, Ana María\n=245  10$aFísica\n';

    const formAscii = new FormData();
    formAscii.append('file', new Blob([mrk], { type: 'text/plain' }), 'test.mrk');
    formAscii.append('outputFormat', 'csv');
    formAscii.append('csvEncoding', 'ascii');
    const resAscii = await fetch(`${baseUrl}/api/convert`, { method: 'POST', body: formAscii });
    expect(resAscii.status).toBe(200);
    expect(resAscii.headers.get('content-type')).toContain('charset=us-ascii');
    const asciiText = await resAscii.text();
    expect(asciiText).toContain('Ana Maria');
    expect(asciiText).toContain('Fisica');

    const formWin = new FormData();
    formWin.append('file', new Blob([mrk], { type: 'text/plain' }), 'test.mrk');
    formWin.append('outputFormat', 'csv');
    formWin.append('csvEncoding', 'win1252');
    const resWin = await fetch(`${baseUrl}/api/convert`, { method: 'POST', body: formWin });
    expect(resWin.status).toBe(200);
    expect(resWin.headers.get('content-type')).toContain('charset=windows-1252');

    // Scopus defaults to UTF-8 without BOM (DSpace-safe)
    const formScopus = new FormData();
    formScopus.append('file', new Blob(['Title,Authors,Year\nFísica,Ana María,2025'], { type: 'text/csv' }), 's.csv');
    formScopus.append('collectionHandle', '123456789/1');
    const resScopus = await fetch(`${baseUrl}/api/scopus-to-dc`, { method: 'POST', body: formScopus });
    expect(resScopus.status).toBe(200);
    const scopusBytes = new Uint8Array(await resScopus.arrayBuffer());
    expect(scopusBytes[0]).not.toBe(0xef); // no BOM by default for DSpace!

    // Invalid encoding returns HTTP 400
    const formBad = new FormData();
    formBad.append('file', new Blob([mrk], { type: 'text/plain' }), 'test.mrk');
    formBad.append('outputFormat', 'csv');
    formBad.append('csvEncoding', 'ebcdic');
    const resBad = await fetch(`${baseUrl}/api/convert`, { method: 'POST', body: formBad });
    expect(resBad.status).toBe(400);
  });

  it('reuses Upload-Once sessionId across preview, convert, and split without re-uploading file', async () => {
    const fiveRecs = Array.from({ length: 5 }, (_, i) =>
      `=LDR  00100nam a2200049 i 4500\n=001  ID${i + 1}\n=245  10$aBook ${i + 1}`,
    ).join('\n\n');

    const p1 = new FormData();
    p1.append('file', new Blob([fiveRecs], { type: 'text/plain' }), 'five.mrk');
    const res1 = await fetch(`${baseUrl}/api/preview`, { method: 'POST', body: p1 });
    expect(res1.status).toBe(200);
    const json1 = await res1.json();
    expect(json1.sessionId).toMatch(/^[a-f0-9]{32}$/);

    // Subsequent preview with sessionId ONLY (no file)
    const p2 = new FormData();
    p2.append('sessionId', json1.sessionId);
    p2.append('recordIndex', '2');
    const res2 = await fetch(`${baseUrl}/api/preview`, { method: 'POST', body: p2 });
    expect(res2.status).toBe(200);
    const json2 = await res2.json();
    expect(json2.activeRecordMrk).toContain('Book 3');

    // Convert using sessionId ONLY
    const cForm = new FormData();
    cForm.append('sessionId', json1.sessionId);
    cForm.append('outputFormat', 'mrk');
    const cRes = await fetch(`${baseUrl}/api/convert`, { method: 'POST', body: cForm });
    expect(cRes.status).toBe(200);
    expect(cRes.headers.get('x-record-count')).toBe('5');

    // Split into chunks of 2 using sessionId ONLY -> 3 parts in ZIP
    const sForm = new FormData();
    sForm.append('sessionId', json1.sessionId);
    sForm.append('outputFormat', 'mrk');
    sForm.append('chunkSize', '2');
    const sRes = await fetch(`${baseUrl}/api/marc/split`, { method: 'POST', body: sForm });
    expect(sRes.status).toBe(200);
    expect(sRes.headers.get('x-file-count')).toBe('3');
    expect(sRes.headers.get('x-record-count')).toBe('5');

    // All-records paginated view using sessionId ONLY (offset=2, limit=2 -> Book 3 & Book 4)
    const allForm = new FormData();
    allForm.append('sessionId', json1.sessionId);
    allForm.append('offset', '2');
    allForm.append('limit', '2');
    const allRes = await fetch(`${baseUrl}/api/preview/records`, { method: 'POST', body: allForm });
    expect(allRes.status).toBe(200);
    const allJson = await allRes.json();
    expect(allJson.totalRecords).toBe(5);
    expect(allJson.items).toHaveLength(2);
    expect(allJson.items[0].index).toBe(2);
    expect(allJson.items[0].mrk).toContain('Book 3');
    expect(allJson.items[1].mrk).toContain('Book 4');
  });

  it('POST /api/marc/join merges multiple files with deduplication and batch rejects 0-converted sets', async () => {
    const fileA = '=LDR  00100nam a2200049 i 4500\n=020  \\\\$a9780190050108\n=245  10$aBook A\n';
    const fileB = [
      '=LDR  00100nam a2200049 i 4500\n=020  \\\\$a9780190050108\n=245  10$aBook A Dup',
      '=LDR  00100nam a2200049 i 4500\n=020  \\\\$a9781009679626\n=245  10$aBook B',
    ].join('\n\n');

    const jForm = new FormData();
    jForm.append('files', new Blob([fileA], { type: 'text/plain' }), 'a.mrk');
    jForm.append('files', new Blob([fileB], { type: 'text/plain' }), 'b.mrk');
    jForm.append('outputFormat', 'mrk');
    jForm.append('deduplicateBy', '020');
    const jRes = await fetch(`${baseUrl}/api/marc/join`, { method: 'POST', body: jForm });
    expect(jRes.status).toBe(200);
    expect(jRes.headers.get('x-record-count')).toBe('2');
    const mergedText = await jRes.text();
    expect(mergedText).toContain('Book A');
    expect(mergedText).toContain('Book B');
    expect(mergedText).not.toContain('Book A Dup');

    // Batch with 0 convertible files returns HTTP 400 (not 200 empty ZIP)
    const badBatch = new FormData();
    badBatch.append('files', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
    badBatch.append('outputFormat', 'csv');
    const badRes = await fetch(`${baseUrl}/api/convert/batch`, { method: 'POST', body: badBatch });
    expect(badRes.status).toBe(400);
  });

  it('Scopus preview detects duplicate DOIs and export removes them when deduplicate=true', async () => {
    const csv = [
      'Title,Authors,Year,DOI,EID',
      'Paper One,Doe J.,2025,10.1000/dup,2-s2.0-111',
      'Paper One Duplicate,Doe J.,2025,https://doi.org/10.1000/DUP,2-s2.0-222',
      'Paper Two,Smith A.,2025,10.1000/unique,2-s2.0-333',
    ].join('\n');

    const prevForm = new FormData();
    prevForm.append('file', new Blob([csv], { type: 'text/csv' }), 'scopus.csv');
    const prevRes = await fetch(`${baseUrl}/api/scopus-to-dc/preview`, { method: 'POST', body: prevForm });
    expect(prevRes.status).toBe(200);
    const prevJson = await prevRes.json();
    expect(prevJson.duplicateCount).toBe(1);
    expect(prevJson.duplicates[0].reason).toBe('DOI');

    const expForm = new FormData();
    expForm.append('file', new Blob([csv], { type: 'text/csv' }), 'scopus.csv');
    expForm.append('collectionHandle', '123456789/1');
    expForm.append('deduplicate', 'true');
    const expRes = await fetch(`${baseUrl}/api/scopus-to-dc`, { method: 'POST', body: expForm });
    expect(expRes.status).toBe(200);
    expect(expRes.headers.get('x-record-count')).toBe('2');
  });
});
