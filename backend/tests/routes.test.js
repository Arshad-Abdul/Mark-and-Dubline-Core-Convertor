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
});
