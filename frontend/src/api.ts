import type {
  AllRecordsPageResult,
  ConvertOptions,
  EnrichResponse,
  LinkAuditResponse,
  MarcFormat,
  MarcOperation,
  PreviewResult,
  ServerLimits,
} from './types';
import { parseContentDispositionFilename } from './utils';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}

export interface ConvertResult {
  blob: Blob;
  filename: string;
  recordCount: number;
  warnings: string[];
}

export interface BatchResult {
  blob: Blob;
  filename: string;
  fileCount: number;
  recordCount: number;
  warningsCount: number;
}

export interface HealthResult {
  ok: boolean;
  maxFileSizeMb?: number;
  limits?: ServerLimits;
}

function appendOptions(form: FormData, options?: ConvertOptions) {
  if (!options) return;
  form.append('includeLabels', String(options.includeLabels));
  if (options.includeIndicators) {
    form.append('includeIndicators', 'true');
  }
  if (options.repeatColumns) {
    form.append('repeatColumns', 'true');
  }
  if (options.filterQuery && options.filterQuery.trim()) {
    form.append('filterQuery', options.filterQuery.trim());
  }
  if (options.csvEncoding) {
    form.append('csvEncoding', options.csvEncoding);
  }
  if (options.includeTags && options.includeTags.length > 0) {
    form.append('includeTags', options.includeTags.join(','));
  }
  if (options.operations && options.operations.length > 0) {
    form.append('operations', JSON.stringify(options.operations));
  }
  if (options.recordEdits && Object.keys(options.recordEdits).length > 0) {
    form.append('recordEdits', JSON.stringify(options.recordEdits));
  }
}

export async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null);
  if (body?.error) {
    return body.error;
  }
  if (res.status === 413) {
    return 'This file or dataset exceeds the server size/record limit.';
  }
  if (res.status === 429) {
    return 'Too many requests in a short period. Wait a moment and try again.';
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return 'The conversion service is temporarily unavailable. Please try again shortly.';
  }
  return `${fallback} (HTTP ${res.status})`;
}

export async function checkHealth(): Promise<HealthResult> {
  try {
    const res = await fetch(apiUrl('/api/health'));
    if (!res.ok) return { ok: false };
    return (await res.json()) as HealthResult;
  } catch {
    return { ok: false };
  }
}

export function deleteUploadSession(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  fetch(apiUrl(`/api/session/${encodeURIComponent(sessionId)}`), { method: 'DELETE' }).catch(() => {});
}

export async function convertFile(
  file: File,
  outputFormat: MarcFormat,
  options?: ConvertOptions,
  sessionId?: string | null,
): Promise<ConvertResult> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    form.append('outputFormat', outputFormat);
    appendOptions(form, options);
    return fetch(apiUrl('/api/convert'), { method: 'POST', body: form });
  };

  let res = await send(sessionId || null);
  if (res.status === 410 && sessionId) {
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Conversion failed'));

  const filename = parseContentDispositionFilename(
    res.headers.get('Content-Disposition'),
    `converted.${outputFormat === 'marcxml' ? 'xml' : outputFormat}`,
  );
  const recordCount = Number(res.headers.get('X-Record-Count') || '0');
  const warningsHeader = res.headers.get('X-Warnings');
  let warnings: string[] = [];
  if (warningsHeader) {
    try {
      warnings = JSON.parse(decodeURIComponent(warningsHeader));
    } catch {
      warnings = [];
    }
  }
  const blob = await res.blob();

  return { blob, filename, recordCount, warnings };
}

export async function splitMarcFile(
  file: File,
  outputFormat: MarcFormat,
  chunkSize: number,
  options?: ConvertOptions,
  sessionId?: string | null,
): Promise<BatchResult> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    form.append('outputFormat', outputFormat);
    form.append('chunkSize', String(chunkSize));
    appendOptions(form, options);
    return fetch(apiUrl('/api/marc/split'), { method: 'POST', body: form });
  };

  let res = await send(sessionId || null);
  if (res.status === 410 && sessionId) {
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Split failed'));

  const filename = parseContentDispositionFilename(
    res.headers.get('Content-Disposition'),
    'split-records.zip',
  );
  const fileCount = Number(res.headers.get('X-File-Count') || '0');
  const recordCount = Number(res.headers.get('X-Record-Count') || '0');
  const warningsCount = Number(res.headers.get('X-Warnings-Count') || '0');
  const blob = await res.blob();

  return { blob, filename, fileCount, recordCount, warningsCount };
}

export async function joinMarcFiles(
  files: File[],
  outputFormat: MarcFormat,
  deduplicateBy: 'none' | '001' | '020' | '245',
  options?: ConvertOptions,
  perFileEdits?: Record<string, Record<number, string>>,
): Promise<ConvertResult> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  form.append('outputFormat', outputFormat);
  form.append('deduplicateBy', deduplicateBy);
  appendOptions(form, options);
  if (perFileEdits && Object.keys(perFileEdits).length > 0) {
    form.append('perFileEdits', JSON.stringify(perFileEdits));
  }

  const res = await fetch(apiUrl('/api/marc/join'), { method: 'POST', body: form });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Merge failed'));

  const filename = parseContentDispositionFilename(
    res.headers.get('Content-Disposition'),
    `merged.${outputFormat === 'marcxml' ? 'xml' : outputFormat}`,
  );
  const recordCount = Number(res.headers.get('X-Record-Count') || '0');
  const warningsHeader = res.headers.get('X-Warnings');
  let warnings: string[] = [];
  if (warningsHeader) {
    try {
      warnings = JSON.parse(decodeURIComponent(warningsHeader));
    } catch {
      warnings = [];
    }
  }
  const blob = await res.blob();
  return { blob, filename, recordCount, warnings };
}

export async function convertBatch(
  files: File[],
  outputFormat: MarcFormat,
  options?: ConvertOptions,
  perFileEdits?: Record<string, Record<number, string>>,
): Promise<BatchResult> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  form.append('outputFormat', outputFormat);
  appendOptions(form, options);
  if (perFileEdits && Object.keys(perFileEdits).length > 0) {
    form.append('perFileEdits', JSON.stringify(perFileEdits));
  }

  const res = await fetch(apiUrl('/api/convert/batch'), { method: 'POST', body: form });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Batch conversion failed'));

  const filename = parseContentDispositionFilename(
    res.headers.get('Content-Disposition'),
    'converted-files.zip',
  );
  const fileCount = Number(res.headers.get('X-File-Count') || '0');
  const recordCount = Number(res.headers.get('X-Record-Count') || '0');
  const warningsCount = Number(res.headers.get('X-Warnings-Count') || '0');
  const blob = await res.blob();

  return { blob, filename, fileCount, recordCount, warningsCount };
}

export interface PreviewRequestOptions {
  recordIndex?: number;
  operations?: MarcOperation[];
  recordEdits?: Record<number, string>;
  kohaMode?: boolean;
  skipSummaries?: boolean;
  sessionId?: string | null;
  signal?: AbortSignal;
}

export async function previewFile(
  file: File,
  options: PreviewRequestOptions = {},
): Promise<PreviewResult> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    if (typeof options.recordIndex === 'number') {
      form.append('recordIndex', String(options.recordIndex));
    }
    if (options.kohaMode) {
      form.append('kohaMode', 'true');
    }
    if (options.skipSummaries) {
      form.append('skipSummaries', 'true');
    }
    if (options.operations && options.operations.length > 0) {
      form.append('operations', JSON.stringify(options.operations));
    }
    if (options.recordEdits && Object.keys(options.recordEdits).length > 0) {
      form.append('recordEdits', JSON.stringify(options.recordEdits));
    }
    return fetch(apiUrl('/api/preview'), {
      method: 'POST',
      body: form,
      signal: options.signal,
    });
  };

  let res = await send(options.sessionId || null);
  if (res.status === 410 && options.sessionId) {
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Preview failed'));

  return res.json();
}

export interface AllRecordsRequestOptions {
  offset?: number;
  limit?: number;
  query?: string;
  operations?: MarcOperation[];
  recordEdits?: Record<number, string>;
  sessionId?: string | null;
  signal?: AbortSignal;
}

export async function fetchAllRecordsPage(
  file: File,
  options: AllRecordsRequestOptions = {},
): Promise<AllRecordsPageResult> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    form.append('offset', String(options.offset ?? 0));
    form.append('limit', String(options.limit ?? 100));
    if (options.query && options.query.trim()) {
      form.append('query', options.query.trim());
    }
    if (options.operations && options.operations.length > 0) {
      form.append('operations', JSON.stringify(options.operations));
    }
    if (options.recordEdits && Object.keys(options.recordEdits).length > 0) {
      form.append('recordEdits', JSON.stringify(options.recordEdits));
    }
    return fetch(apiUrl('/api/preview/records'), {
      method: 'POST',
      body: form,
      signal: options.signal,
    });
  };

  let res = await send(options.sessionId || null);
  if (res.status === 410 && options.sessionId) {
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Failed to load MARC records'));
  return res.json();
}

export async function downloadMarcQaReport(
  file: File,
  options?: ConvertOptions,
  sessionId?: string | null,
): Promise<{ blob: Blob; filename: string }> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    appendOptions(form, options);
    return fetch(apiUrl('/api/marc/qa-report'), { method: 'POST', body: form });
  };
  let res = await send(sessionId || null);
  if (res.status === 410 && sessionId) res = await send(null);
  if (!res.ok) throw new Error(await readErrorMessage(res, 'QA report failed'));
  const filename = parseContentDispositionFilename(
    res.headers.get('Content-Disposition'),
    'marc_qa_report.xlsx',
  );
  return { blob: await res.blob(), filename };
}

export async function checkMarcLinks(
  file: File,
  options?: ConvertOptions,
  sessionId?: string | null,
  maxUrls = 50,
  signal?: AbortSignal,
): Promise<LinkAuditResponse> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    form.append('maxUrls', String(maxUrls));
    appendOptions(form, options);
    return fetch(apiUrl('/api/marc/check-links'), { method: 'POST', body: form, signal });
  };
  let res = await send(sessionId || null);
  if (res.status === 410 && sessionId) res = await send(null);
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Link check failed'));
  return res.json();
}

export async function enrichMarcRecordsApi(
  file: File,
  recordIndices: number[],
  options?: ConvertOptions,
  sessionId?: string | null,
  signal?: AbortSignal,
): Promise<EnrichResponse> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    form.append('recordIndices', JSON.stringify(recordIndices));
    appendOptions(form, options);
    return fetch(apiUrl('/api/marc/enrich'), { method: 'POST', body: form, signal });
  };
  let res = await send(sessionId || null);
  if (res.status === 410 && sessionId) res = await send(null);
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Enrichment failed'));
  return res.json();
}
