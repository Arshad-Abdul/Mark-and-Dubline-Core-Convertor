export interface Koha952SubfieldPreset {
  code: string;
  label: string;
  placeholder: string;
}

export const KOHA_952_EXTRA_PRESETS: Koha952SubfieldPreset[] = [
  { code: 'z', label: '$z Public note', placeholder: 'e.g. Reference copy / CD attached' },
  { code: '8', label: '$8 Collection (CCODE)', placeholder: 'e.g. TEXTBOOK / REF / EBOOK' },
  { code: 'd', label: '$d Date acquired (YYYY-MM-DD)', placeholder: 'YYYY-MM-DD' },
  { code: 'e', label: '$e Source / Vendor', placeholder: 'e.g. Oxford Univ Press / Gifted' },
  { code: 'g', label: '$g Purchase price', placeholder: 'e.g. 950.00' },
  { code: 'v', label: '$v Replacement price', placeholder: 'e.g. 1200.00' },
  { code: 't', label: '$t Copy number', placeholder: 'e.g. 1' },
  { code: 'u', label: '$u Item URI / Link', placeholder: 'https://...' },
  { code: 'x', label: '$x Internal staff note', placeholder: 'Staff-only remark' },
  { code: '2', label: '$2 Classification source', placeholder: 'ddc or lcc' },
  { code: '7', label: '$7 Not for loan (0 / 1 / -1)', placeholder: '0 = loanable, 1 = not for loan' },
];

export const BARCODE_PAD_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'None (1, 2, 3)' },
  { value: 3, label: '3 digits (001)' },
  { value: 4, label: '4 digits (0001)' },
  { value: 5, label: '5 digits (00001)' },
  { value: 6, label: '6 digits (000001)' },
];

export function formatPreviewBarcode(
  counter: number,
  prefix: string,
  suffix: string,
  padDigits: number,
): string {
  const pad = Math.max(0, Math.min(12, padDigits || 0));
  const numStr = pad > 0 ? String(counter).padStart(pad, '0') : String(counter);
  return `${prefix}${numStr}${suffix}`;
}

export function getTodayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
