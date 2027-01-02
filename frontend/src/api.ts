import type {
  AllRecordsPageResult,
  ConvertOptions,
  DuplicateGroup,
  EnrichResponse,
  HoldingsFilterMode,
  HoldingsRegisterResponse,
  LinkAuditResponse,
  MarcFormat,
  MarcOperation,
  MarcRecordEditEntry,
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
  onSessionExpired?: () => void,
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
    onSessionExpired?.();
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
  onSessionExpired?: () => void,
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
    onSessionExpired?.();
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
  deduplicateBy: 'none' | '001' | '020' | '024' | '245' | '952p' | 'smart',
  options?: ConvertOptions,
  perFileEdits?: Record<string, Record<number, MarcRecordEditEntry>>,
  dedupStrategy?: string,
  activeFileName?: string,
): Promise<ConvertResult> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  form.append('outputFormat', outputFormat);
  form.append('deduplicateBy', deduplicateBy);
  if (dedupStrategy) form.append('dedupStrategy', dedupStrategy);
  if (activeFileName) form.append('activeFileName', activeFileName);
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
  perFileEdits?: Record<string, Record<number, MarcRecordEditEntry>>,
  activeFileName?: string,
): Promise<BatchResult> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  form.append('outputFormat', outputFormat);
  if (activeFileName) form.append('activeFileName', activeFileName);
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
  recordEdits?: Record<number, MarcRecordEditEntry>;
  kohaMode?: boolean;
  skipSummaries?: boolean;
  dedupMatchBy?: string;
  includeLabels?: boolean;
  includeIndicators?: boolean;
  repeatColumns?: boolean;
  includeTags?: string[];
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
    if (options.dedupMatchBy) {
      form.append('dedupMatchBy', options.dedupMatchBy);
    }
    if (options.includeLabels !== undefined) {
      form.append('includeLabels', String(options.includeLabels));
    }
    if (options.includeIndicators) {
      form.append('includeIndicators', 'true');
    }
    if (options.repeatColumns) {
      form.append('repeatColumns', 'true');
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
  recordEdits?: Record<number, MarcRecordEditEntry>;
  sessionId?: string | null;
  onSessionExpired?: () => void;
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
    options.onSessionExpired?.();
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Failed to load MARC records'));
  return res.json();
}

export async function downloadMarcQaReport(
  file: File,
  options?: ConvertOptions,
  sessionId?: string | null,
  onSessionExpired?: () => void,
): Promise<{ blob: Blob; filename: string }> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    appendOptions(form, options);
    return fetch(apiUrl('/api/marc/qa-report'), { method: 'POST', body: form });
  };
  let res = await send(sessionId || null);
  if (res.status === 410 && sessionId) {
    onSessionExpired?.();
    res = await send(null);
  }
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
  offset = 0,
  onSessionExpired?: () => void,
): Promise<LinkAuditResponse> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    form.append('maxUrls', String(maxUrls));
    form.append('offset', String(offset));
    appendOptions(form, options);
    return fetch(apiUrl('/api/marc/check-links'), { method: 'POST', body: form, signal });
  };
  let res = await send(sessionId || null);
  if (res.status === 410 && sessionId) {
    onSessionExpired?.();
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Link check failed'));
  return res.json();
}

export interface MarcEnrichFlags {
  includeCoverLink?: boolean;
  doabOnly?: boolean;
  standardizeAuthors?: boolean;
}

export async function enrichMarcRecordsApi(
  file: File,
  recordIndices: number[],
  options?: ConvertOptions,
  sessionId?: string | null,
  signal?: AbortSignal,
  flags?: MarcEnrichFlags,
  onSessionExpired?: () => void,
): Promise<EnrichResponse> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    form.append('recordIndices', JSON.stringify(recordIndices));
    if (flags?.includeCoverLink) form.append('includeCoverLink', 'true');
    if (flags?.doabOnly) form.append('doabOnly', 'true');
    if (flags?.standardizeAuthors) form.append('standardizeAuthors', 'true');
    appendOptions(form, options);
    return fetch(apiUrl('/api/marc/enrich'), { method: 'POST', body: form, signal });
  };
  let res = await send(sessionId || null);
  if (res.status === 410 && sessionId) {
    onSessionExpired?.();
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Enrichment failed'));
  return res.json();
}

export interface CopyCatalogResponse {
  mode: 'isbn' | 'title';
  requested: number;
  foundCount: number;
  notFound: string[];
  mrk: string;
  items: {
    index: number;
    isbn?: string;
    title: string;
    source: string;
    lcCall?: string;
    dewey?: string;
    isOpenAccess?: boolean;
  }[];
}

export async function copyCatalogBooksApi(params: {
  mode: 'isbn' | 'title';
  input: string;
  maxRecords?: number;
  signal?: AbortSignal;
}): Promise<CopyCatalogResponse> {
  const res = await fetch(apiUrl('/api/open-apis/copy-catalog'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: params.mode,
      input: params.input,
      maxRecords: params.maxRecords ?? 5,
    }),
    signal: params.signal,
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Copy-cataloging search failed'));
  return res.json();
}

export interface AuthoritySuggestion {
  source: string;
  label: string;
  uri: string;
  scheme?: string;
  fastCode?: string;
  description?: string;
}

export async function searchAuthorityApi(
  q: string,
  kind: 'author' | 'subject' | 'wikidata',
  signal?: AbortSignal,
): Promise<AuthoritySuggestion[]> {
  const res = await fetch(
    apiUrl(`/api/open-apis/authority?q=${encodeURIComponent(q)}&kind=${encodeURIComponent(kind)}`),
    { signal },
  );
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data?.results) ? data.results : [];
}

export interface BookCoverResponse {
  found: boolean;
  url: string;
  source: string;
}

export async function fetchBookCoverApi(
  isbn: string,
  signal?: AbortSignal,
): Promise<BookCoverResponse> {
  if (!isbn) return { found: false, url: '', source: '' };
  try {
    const res = await fetch(
      apiUrl(`/api/open-apis/cover?isbn=${encodeURIComponent(isbn)}`),
      { signal },
    );
    if (!res.ok) return { found: false, url: '', source: '' };
    return await res.json();
  } catch {
    return { found: false, url: '', source: '' };
  }
}

export interface OpenAlexAuthorCandidate {
  id: string;
  name: string;
  orcid: string;
  worksCount: number;
  citedByCount: number;
  institution: string;
  country: string;
  researchArea: string;
  source?: string;
}

export interface AuthorSearchResponse {
  query: string;
  provider?: string;
  institutionMatched: string;
  institutionFilterApplied: boolean;
  authors: OpenAlexAuthorCandidate[];
}

export async function searchOpenAlexAuthorsApi(params: {
  q: string;
  institution?: string;
  limit?: number;
  signal?: AbortSignal;
}): Promise<AuthorSearchResponse> {
  const qs = new URLSearchParams({
    q: params.q.trim(),
    limit: String(params.limit ?? 8),
  });
  if (params.institution?.trim()) {
    qs.set('institution', params.institution.trim());
  }
  const res = await fetch(apiUrl(`/api/open-apis/search-authors?${qs.toString()}`), {
    signal: params.signal,
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Faculty search failed'));
  return res.json();
}

export interface ScholarlyImportResponse {
  mode: 'ids' | 'orcid' | 'author' | 'institution';
  label: string;
  foundCount: number;
  totalAvailable?: number;
  nextCursor?: string;
  hasMore?: boolean;
  retractedCount: number;
  retractedIndices?: number[];
  notFound: string[];
  ris: string;
  filename: string;
}

export async function importScholarlyWorksApi(params: {
  mode: 'ids' | 'orcid' | 'author' | 'institution';
  input: string;
  authorLabel?: string;
  limit?: number;
  yearFrom?: string;
  yearTo?: string;
  cursor?: string;
  signal?: AbortSignal;
}): Promise<ScholarlyImportResponse> {
  const res = await fetch(apiUrl('/api/open-apis/scholarly-import'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: params.mode,
      input: params.input,
      authorLabel: params.authorLabel || '',
      limit: params.limit ?? 25,
      yearFrom: params.yearFrom || '',
      yearTo: params.yearTo || '',
      cursor: params.cursor || '*',
    }),
    signal: params.signal,
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Scholarly import failed'));
  return res.json();
}

export interface EnrichDcStats {
  startRow: number;
  endRow: number;
  checked: number;
  skippedDeleted?: number;
  modifiedRows?: number;
  totalRows: number;
  hasMore: boolean;
  abstractsAdded: number;
  keywordsAdded: number;
  doisFound: number;
  oaLinksFound: number;
  doajVerified: number;
  retractedCount: number;
}

export interface EnrichDcResponse {
  header: string[];
  rows: string[][];
  modifiedIndices?: number[];
  startRow: number;
  endRow: number;
  hasMore: boolean;
  totalRows: number;
  stats: EnrichDcStats;
  retractions: { rowIndex: number; doi: string; title: string }[];
}

export async function enrichDublinCoreApi(params: {
  module: 'scopus' | 'wos' | 'citations';
  file: File;
  sessionId?: string | null;
  collectionHandle: string;
  maxAuthors: number;
  deduplicate: boolean;
  dedupMatchBy?: string;
  dedupStrategy?: string;
  wosIdField?: string;
  csvEncoding?: string;
  enrichAbstracts: boolean;
  enrichUnpaywall: boolean;
  findMissingDois: boolean;
  checkRetractions: boolean;
  verifyDoaj: boolean;
  startRow?: number;
  maxRows?: number;
  download?: boolean;
  deletedIndices?: number[];
  customColumns?: Array<{ name: string; value: string }>;
  bulkFill?: Record<string, { value: string; onlyIfEmpty: boolean }>;
  cellEdits?: Record<number, Record<string, string>>;
  onSessionExpired?: () => void;
  signal?: AbortSignal;
}): Promise<EnrichDcResponse | { blob: Blob; filename: string; recordCount: number }> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', params.file);
    form.append('module', params.module);
    form.append('collectionHandle', params.collectionHandle.trim());
    form.append('maxAuthors', String(params.maxAuthors));
    form.append('deduplicate', String(params.deduplicate));
    if (params.dedupMatchBy) form.append('dedupMatchBy', params.dedupMatchBy);
    if (params.dedupStrategy) form.append('dedupStrategy', params.dedupStrategy);
    if (params.wosIdField) form.append('wosIdField', params.wosIdField);
    if (params.csvEncoding) form.append('csvEncoding', params.csvEncoding);
    form.append('enrichAbstracts', String(params.enrichAbstracts));
    form.append('enrichUnpaywall', String(params.enrichUnpaywall));
    form.append('findMissingDois', String(params.findMissingDois));
    form.append('checkRetractions', String(params.checkRetractions));
    form.append('verifyDoaj', String(params.verifyDoaj));
    form.append('startRow', String(params.startRow ?? 0));
    form.append('maxRows', String(params.maxRows ?? 25));
    if (params.deletedIndices && params.deletedIndices.length > 0) {
      form.append('deletedIndices', JSON.stringify(params.deletedIndices));
    }
    if (params.customColumns && params.customColumns.length > 0) {
      form.append('customColumns', JSON.stringify(params.customColumns));
    }
    if (params.bulkFill && Object.keys(params.bulkFill).length > 0) {
      form.append('bulkFill', JSON.stringify(params.bulkFill));
    }
    if (params.cellEdits && Object.keys(params.cellEdits).length > 0) {
      form.append('cellEdits', JSON.stringify(params.cellEdits));
    }
    if (params.download) form.append('download', 'true');
    return fetch(apiUrl('/api/open-apis/enrich-dc'), {
      method: 'POST',
      body: form,
      signal: params.signal,
    });
  };

  let res = await send(params.sessionId || null);
  if (res.status === 410 && params.sessionId) {
    params.onSessionExpired?.();
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Scholarly enrichment failed'));

  if (params.download) {
    const fallback = `${params.file.name.replace(/\.[^.]+$/, '')}_enriched_dublin_core.csv`;
    const filename = parseContentDispositionFilename(
      res.headers.get('Content-Disposition'),
      fallback,
    );
    const recordCount = Number(res.headers.get('X-Record-Count') || '0');
    return { blob: await res.blob(), filename, recordCount };
  }
  return res.json();
}

export async function exportEnrichedDublinCoreApi(params: {
  module: 'scopus' | 'wos' | 'citations';
  file: File;
  sessionId?: string | null;
  collectionHandle: string;
  maxAuthors: number;
  deduplicate: boolean;
  dedupMatchBy?: string;
  dedupStrategy?: string;
  wosIdField?: string;
  csvEncoding?: string;
  outputFormat?: 'csv' | 'xlsx';
  enrichedHeader: string[];
  patches: Record<number, string[]>;
  deletedIndices?: number[];
  customColumns?: Array<{ name: string; value: string }>;
  bulkFill?: Record<string, { value: string; onlyIfEmpty: boolean }>;
  cellEdits?: Record<number, Record<string, string>>;
  includeColumns?: string[];
  filterQuery?: string;
  yearFrom?: string;
  yearTo?: string;
  onSessionExpired?: () => void;
}): Promise<{ blob: Blob; filename: string; recordCount: number }> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', params.file);
    form.append('module', params.module);
    form.append('collectionHandle', params.collectionHandle.trim());
    form.append('maxAuthors', String(params.maxAuthors));
    form.append('deduplicate', String(params.deduplicate));
    if (params.dedupMatchBy) form.append('dedupMatchBy', params.dedupMatchBy);
    if (params.dedupStrategy) form.append('dedupStrategy', params.dedupStrategy);
    if (params.wosIdField) form.append('wosIdField', params.wosIdField);
    if (params.csvEncoding) form.append('csvEncoding', params.csvEncoding);
    if (params.outputFormat) form.append('outputFormat', params.outputFormat);
    form.append('enrichedHeader', JSON.stringify(params.enrichedHeader));
    form.append('patches', JSON.stringify(params.patches));
    if (params.deletedIndices && params.deletedIndices.length > 0) {
      form.append('deletedIndices', JSON.stringify(params.deletedIndices));
    }
    if (params.customColumns && params.customColumns.length > 0) {
      form.append('customColumns', JSON.stringify(params.customColumns));
    }
    if (params.bulkFill && Object.keys(params.bulkFill).length > 0) {
      form.append('bulkFill', JSON.stringify(params.bulkFill));
    }
    if (params.cellEdits && Object.keys(params.cellEdits).length > 0) {
      form.append('cellEdits', JSON.stringify(params.cellEdits));
    }
    if (params.includeColumns && params.includeColumns.length > 0) {
      form.append('includeColumns', JSON.stringify(params.includeColumns));
    }
    if (params.filterQuery?.trim()) form.append('filterQuery', params.filterQuery.trim());
    if (params.yearFrom?.trim()) form.append('yearFrom', params.yearFrom.trim());
    if (params.yearTo?.trim()) form.append('yearTo', params.yearTo.trim());
    return fetch(apiUrl('/api/open-apis/export-enriched-dc'), {
      method: 'POST',
      body: form,
    });
  };

  let res = await send(params.sessionId || null);
  if (res.status === 410 && params.sessionId) {
    params.onSessionExpired?.();
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Exporting enriched file failed'));

  const ext = params.outputFormat === 'xlsx' ? 'xlsx' : 'csv';
  const fallback = `${params.file.name.replace(/\.[^.]+$/, '')}_enriched_dublin_core.${ext}`;
  const filename = parseContentDispositionFilename(
    res.headers.get('Content-Disposition'),
    fallback,
  );
  const recordCount = Number(res.headers.get('X-Record-Count') || '0');
  return { blob: await res.blob(), filename, recordCount };
}

export async function exportDcAsMarcApi(params: {
  module: 'scopus' | 'wos' | 'citations';
  file: File;
  sessionId?: string | null;
  collectionHandle: string;
  maxAuthors: number;
  deduplicate: boolean;
  dedupMatchBy?: string;
  dedupStrategy?: string;
  wosIdField?: string;
  enrichedHeader?: string[];
  patches?: Record<number, string[]>;
  deletedIndices?: number[];
  customColumns?: Array<{ name: string; value: string }>;
  bulkFill?: Record<string, { value: string; onlyIfEmpty: boolean }>;
  cellEdits?: Record<number, Record<string, string>>;
  filterQuery?: string;
  yearFrom?: string;
  yearTo?: string;
  outputFormat?: 'mrk' | 'mrc' | 'marcxml';
  onSessionExpired?: () => void;
}): Promise<{ blob: Blob; filename: string; recordCount: number }> {
  const outputFormat = params.outputFormat || 'mrk';
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', params.file);
    form.append('module', params.module);
    form.append('collectionHandle', params.collectionHandle.trim());
    form.append('maxAuthors', String(params.maxAuthors));
    form.append('deduplicate', String(params.deduplicate));
    if (params.dedupMatchBy) form.append('dedupMatchBy', params.dedupMatchBy);
    if (params.dedupStrategy) form.append('dedupStrategy', params.dedupStrategy);
    form.append('outputFormat', outputFormat);
    if (params.wosIdField) form.append('wosIdField', params.wosIdField);
    if (params.enrichedHeader && params.enrichedHeader.length > 0) {
      form.append('enrichedHeader', JSON.stringify(params.enrichedHeader));
    }
    if (params.patches && Object.keys(params.patches).length > 0) {
      form.append('patches', JSON.stringify(params.patches));
    }
    if (params.deletedIndices && params.deletedIndices.length > 0) {
      form.append('deletedIndices', JSON.stringify(params.deletedIndices));
    }
    if (params.customColumns && params.customColumns.length > 0) {
      form.append('customColumns', JSON.stringify(params.customColumns));
    }
    if (params.bulkFill && Object.keys(params.bulkFill).length > 0) {
      form.append('bulkFill', JSON.stringify(params.bulkFill));
    }
    if (params.cellEdits && Object.keys(params.cellEdits).length > 0) {
      form.append('cellEdits', JSON.stringify(params.cellEdits));
    }
    if (params.filterQuery?.trim()) form.append('filterQuery', params.filterQuery.trim());
    if (params.yearFrom?.trim()) form.append('yearFrom', params.yearFrom.trim());
    if (params.yearTo?.trim()) form.append('yearTo', params.yearTo.trim());
    return fetch(apiUrl('/api/open-apis/export-dc-as-marc'), {
      method: 'POST',
      body: form,
    });
  };

  let res = await send(params.sessionId || null);
  if (res.status === 410 && params.sessionId) {
    params.onSessionExpired?.();
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Converting to MARC21 failed'));

  const ext = outputFormat === 'marcxml' ? 'xml' : outputFormat;
  const fallback = `${params.file.name.replace(/\.[^.]+$/, '')}_marc.${ext}`;
  const filename = parseContentDispositionFilename(
    res.headers.get('Content-Disposition'),
    fallback,
  );
  const recordCount = Number(res.headers.get('X-Record-Count') || '0');
  return { blob: await res.blob(), filename, recordCount };
}

export async function mergeModuleFilesApi(
  moduleName: 'scopus' | 'wos' | 'delimited' | 'citations',
  files: File[],
): Promise<{
  file: File;
  sessionId: string;
  fileCount: number;
  recordCount: number;
  perFile: Array<{ filename: string; records: number }>;
}> {
  const form = new FormData();
  form.append('module', moduleName);
  for (const f of files) form.append('files', f);

  const res = await fetch(apiUrl('/api/open-apis/merge-files'), {
    method: 'POST',
    body: form,
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Could not merge files'));

  const fallback =
    moduleName === 'citations'
      ? `merged_${files.length}_citations.ris`
      : `merged_${files.length}_${moduleName}.csv`;
  const filename = parseContentDispositionFilename(
    res.headers.get('Content-Disposition'),
    fallback,
  );
  const fileCount = Number(res.headers.get('X-File-Count') || String(files.length));
  const recordCount = Number(res.headers.get('X-Record-Count') || '0');
  const sessionId = res.headers.get('X-Session-Id') || '';
  let perFile: Array<{ filename: string; records: number }> = [];
  const rawBreakdown = res.headers.get('X-Merged-Breakdown');
  if (rawBreakdown) {
    try {
      perFile = JSON.parse(decodeURIComponent(rawBreakdown));
    } catch {
      perFile = [];
    }
  }
  const blob = await res.blob();
  const mergedFile = new File([blob], filename, {
    type: blob.type || (moduleName === 'citations' ? 'text/plain;charset=utf-8' : 'text/csv;charset=utf-8'),
  });
  return { file: mergedFile, sessionId, fileCount, recordCount, perFile };
}

export interface MarcDuplicateScanResult {
  matchBy: string;
  recordCount: number;
  duplicateCount: number;
  duplicateReasons: Record<string, number>;
  duplicateGroups: DuplicateGroup[];
  truncatedGroups?: boolean;
}

export async function scanMarcDuplicatesApi(
  file: File,
  params: {
    matchBy: string;
    operations?: MarcOperation[];
    recordEdits?: Record<number, MarcRecordEditEntry>;
    sessionId?: string | null;
    onSessionExpired?: () => void;
    signal?: AbortSignal;
  },
): Promise<MarcDuplicateScanResult> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    form.append('matchBy', params.matchBy);
    if (params.operations && params.operations.length > 0) {
      form.append('operations', JSON.stringify(params.operations));
    }
    if (params.recordEdits && Object.keys(params.recordEdits).length > 0) {
      form.append('recordEdits', JSON.stringify(params.recordEdits));
    }
    return fetch(apiUrl('/api/marc/duplicates'), {
      method: 'POST',
      body: form,
      signal: params.signal,
    });
  };

  let res = await send(params.sessionId || null);
  if (res.status === 410 && params.sessionId) {
    params.onSessionExpired?.();
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Duplicate scan failed'));
  return res.json();
}

export async function fetchMarcHoldingsApi(
  file: File,
  params: {
    filter?: HoldingsFilterMode;
    query?: string;
    offset?: number;
    limit?: number;
    operations?: MarcOperation[];
    recordEdits?: Record<number, MarcRecordEditEntry>;
    sessionId?: string | null;
    onSessionExpired?: () => void;
    signal?: AbortSignal;
  } = {},
): Promise<HoldingsRegisterResponse> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    if (params.filter) form.append('filter', params.filter);
    if (params.query?.trim()) form.append('query', params.query.trim());
    if (params.offset !== undefined) form.append('offset', String(params.offset));
    if (params.limit !== undefined) form.append('limit', String(params.limit));
    if (params.operations && params.operations.length > 0) {
      form.append('operations', JSON.stringify(params.operations));
    }
    if (params.recordEdits && Object.keys(params.recordEdits).length > 0) {
      form.append('recordEdits', JSON.stringify(params.recordEdits));
    }
    return fetch(apiUrl('/api/marc/holdings'), {
      method: 'POST',
      body: form,
      signal: params.signal,
    });
  };

  let res = await send(params.sessionId || null);
  if (res.status === 410 && params.sessionId) {
    params.onSessionExpired?.();
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Failed to load holdings register'));
  return res.json();
}

export async function exportMarcHoldingsApi(
  file: File,
  params: {
    format: 'csv' | 'xlsx';
    filter?: HoldingsFilterMode;
    query?: string;
    csvEncoding?: string;
    operations?: MarcOperation[];
    recordEdits?: Record<number, MarcRecordEditEntry>;
    sessionId?: string | null;
    onSessionExpired?: () => void;
  },
): Promise<{ blob: Blob; filename: string; recordCount: number }> {
  const send = async (useSession: string | null) => {
    const form = new FormData();
    if (useSession) form.append('sessionId', useSession);
    else form.append('file', file);
    form.append('format', params.format);
    if (params.filter) form.append('filter', params.filter);
    if (params.query?.trim()) form.append('query', params.query.trim());
    if (params.csvEncoding) form.append('csvEncoding', params.csvEncoding);
    if (params.operations && params.operations.length > 0) {
      form.append('operations', JSON.stringify(params.operations));
    }
    if (params.recordEdits && Object.keys(params.recordEdits).length > 0) {
      form.append('recordEdits', JSON.stringify(params.recordEdits));
    }
    return fetch(apiUrl('/api/marc/holdings/export'), {
      method: 'POST',
      body: form,
    });
  };

  let res = await send(params.sessionId || null);
  if (res.status === 410 && params.sessionId) {
    params.onSessionExpired?.();
    res = await send(null);
  }
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Holdings register export failed'));

  const fallback = `${file.name.replace(/\.[^.]+$/, '')}_holdings_952.${params.format}`;
  const filename = parseContentDispositionFilename(
    res.headers.get('Content-Disposition'),
    fallback,
  );
  const recordCount = Number(res.headers.get('X-Record-Count') || '0');
  return { blob: await res.blob(), filename, recordCount };
}
