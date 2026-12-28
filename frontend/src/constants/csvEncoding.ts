import type { CsvEncoding, ServerLimits } from '../types';

export interface CsvEncodingMeta {
  id: CsvEncoding;
  label: string;
  shortLabel: string;
  bestFor: string;
  description: string;
}

export const CSV_ENCODING_OPTIONS: CsvEncodingMeta[] = [
  {
    id: 'utf8-bom',
    label: 'UTF-8 with BOM',
    shortLabel: 'UTF-8 BOM',
    bestFor: 'Microsoft Excel (Windows)',
    description:
      'Adds UTF-8 BOM so double-clicking in Excel displays accents (María, Peña) and Hindi/CJK scripts cleanly.',
  },
  {
    id: 'utf8',
    label: 'UTF-8 without BOM',
    shortLabel: 'UTF-8',
    bestFor: 'DSpace, Koha, MarcEdit, scripts & SQL',
    description:
      'Standard plain UTF-8. Prevents BOM header errors (\\uFEFFid / \\uFEFFLDR) in batch importers and CLI tools.',
  },
  {
    id: 'win1252',
    label: 'Windows-1252 (ANSI / No UTF-8)',
    shortLabel: 'ANSI 1252',
    bestFor: 'Legacy Windows tools & older ILS',
    description:
      'Single-byte ANSI encoding. Keeps Western accents (é, ñ, ü); non-Latin scripts fall back to ?.',
  },
  {
    id: 'ascii',
    label: 'ASCII (Plain / No UTF-8)',
    shortLabel: 'ASCII',
    bestFor: 'Strict legacy portals (SOUL / LibSys)',
    description:
      'Pure 7-bit ASCII. Strips diacritics automatically (María → Maria, Peña → Pena) for maximum compatibility.',
  },
];

export function getCsvEncodingMeta(id: CsvEncoding): CsvEncodingMeta {
  return CSV_ENCODING_OPTIONS.find((opt) => opt.id === id) || CSV_ENCODING_OPTIONS[0];
}

export const DEFAULT_SERVER_LIMITS: ServerLimits = {
  maxFileSizeMb: 50,
  maxRecords: 50000,
  maxXlsxRecords: 20000,
  maxBatchFiles: 25,
  maxBatchTotalMb: 150,
};

export function validateFilesAgainstLimits(
  files: File[],
  limits: ServerLimits = DEFAULT_SERVER_LIMITS,
): string | null {
  if (files.length === 0) return null;

  const maxFileBytes = limits.maxFileSizeMb * 1024 * 1024;
  for (const file of files) {
    if (file.size > maxFileBytes) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      return `"${file.name}" (${sizeMb} MB) exceeds the ${limits.maxFileSizeMb} MB per-file limit.`;
    }
  }

  if (files.length > limits.maxBatchFiles) {
    return `Selected ${files.length} files, exceeding the ${limits.maxBatchFiles}-file batch limit.`;
  }

  if (files.length > 1) {
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    const maxTotalBytes = limits.maxBatchTotalMb * 1024 * 1024;
    if (totalBytes > maxTotalBytes) {
      const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
      return `Combined batch size (${totalMb} MB) exceeds the ${limits.maxBatchTotalMb} MB batch limit.`;
    }
  }

  return null;
}
