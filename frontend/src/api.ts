import type { ConvertOptions, MarcFormat, PreviewResult } from './types';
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
  fileCount: number;
  recordCount: number;
  warningsCount: number;
}

export interface HealthResult {
  ok: boolean;
  maxFileSizeMb?: number;
}

function appendOptions(form: FormData, options?: ConvertOptions) {
  if (!options) return;
  form.append('includeLabels', String(options.includeLabels));
  if (options.includeTags && options.includeTags.length > 0) {
    form.append('includeTags', options.includeTags.join(','));
  }
}

export async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  if (res.status === 413) {
    return 'This file exceeds the server upload size limit.';
  }
  if (res.status === 429) {
    return 'Too many requests in a short period. Wait a moment and try again.';
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return 'The conversion service is temporarily unavailable. Please try again shortly.';
  }
  const body = await res.json().catch(() => null);
  return body?.error || `${fallback} (HTTP ${res.status})`;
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

export async function convertFile(
  file: File,
  outputFormat: MarcFormat,
  options?: ConvertOptions,
): Promise<ConvertResult> {
  const form = new FormData();
  form.append('file', file);
  form.append('outputFormat', outputFormat);
  appendOptions(form, options);

  const res = await fetch(apiUrl('/api/convert'), { method: 'POST', body: form });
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

export async function convertBatch(
  files: File[],
  outputFormat: MarcFormat,
  options?: ConvertOptions,
): Promise<BatchResult> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  form.append('outputFormat', outputFormat);
  appendOptions(form, options);

  const res = await fetch(apiUrl('/api/convert/batch'), { method: 'POST', body: form });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Batch conversion failed'));

  const fileCount = Number(res.headers.get('X-File-Count') || '0');
  const recordCount = Number(res.headers.get('X-Record-Count') || '0');
  const warningsCount = Number(res.headers.get('X-Warnings-Count') || '0');
  const blob = await res.blob();

  return { blob, fileCount, recordCount, warningsCount };
}

export async function previewFile(file: File, signal?: AbortSignal): Promise<PreviewResult> {
  const form = new FormData();
  form.append('file', file);

  const res = await fetch(apiUrl('/api/preview'), { method: 'POST', body: form, signal });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Preview failed'));

  return res.json();
}
