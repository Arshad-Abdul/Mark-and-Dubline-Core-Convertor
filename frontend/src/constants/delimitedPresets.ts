import type { DelimitedColumnMapping, DelimitedMappingPreset } from '../types';

const STORAGE_KEY = 'marc-wb-delimited-mapping-presets-v1';

export const BUILTIN_DELIMITED_PRESETS: DelimitedMappingPreset[] = [
  {
    id: 'builtin-koha-accession',
    name: 'Koha Accession Register',
    description: 'Maps Title, Subtitle, Author, Co-Author, ISBN, Call #, Barcode (952$p), Branch (952$a), Location (952$c), Date Acquired (952$d), Price (020$c)',
    builtIn: true,
    rules: [
      { columnPattern: 'subtitle|sub-title|sub title|245$b', tag: '245', ind1: '1', ind2: '0', subfield: 'b', splitDelimiter: '', enabled: true },
      { columnPattern: 'title|book title|main title|245|245$a', tag: '245', ind1: '1', ind2: '0', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'co-author|coauthor|additional author|contributor|700', tag: '700', ind1: '1', ind2: ' ', subfield: 'a', splitDelimiter: ';', enabled: true },
      { columnPattern: 'author|main author|creator|100', tag: '100', ind1: '1', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'isbn|isbn-13|isbn-10|020', tag: '020', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: ';', enabled: true },
      { columnPattern: 'publisher|imprint|264$b|264', tag: '264', ind1: ' ', ind2: '1', subfield: 'b', splitDelimiter: '', enabled: true },
      { columnPattern: 'date acquired|accession date|acq date|952$d', tag: '952', ind1: ' ', ind2: ' ', subfield: 'd', splitDelimiter: '', enabled: true },
      { columnPattern: 'year|pub year|publication year|pub date|copyright|264$c', tag: '264', ind1: ' ', ind2: '1', subfield: 'c', splitDelimiter: '', enabled: true },
      { columnPattern: 'place|city|pub place|264$a', tag: '264', ind1: ' ', ind2: '1', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'pages|extent|pagination|300', tag: '300', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'item call number|item call no|full call no|952$o', tag: '952', ind1: ' ', ind2: ' ', subfield: 'o', splitDelimiter: '', enabled: true },
      { columnPattern: 'call number|call no|class no|ddc|dewey|082', tag: '082', ind1: '0', ind2: '4', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'subject|subjects|keyword|keywords|650', tag: '650', ind1: ' ', ind2: '0', subfield: 'a', splitDelimiter: ';', enabled: true },
      { columnPattern: 'holding branch|current location|952$b', tag: '952', ind1: ' ', ind2: ' ', subfield: 'b', splitDelimiter: '', enabled: true },
      { columnPattern: 'branch|home branch|library|952$a', tag: '952', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'location|shelving location|shelf|952$c', tag: '952', ind1: ' ', ind2: ' ', subfield: 'c', splitDelimiter: '', enabled: true },
      { columnPattern: 'barcode|accession no|accession number|acc no|952$p', tag: '952', ind1: ' ', ind2: ' ', subfield: 'p', splitDelimiter: '', enabled: true },
      { columnPattern: 'item type|itype|952$y', tag: '952', ind1: ' ', ind2: ' ', subfield: 'y', splitDelimiter: '', enabled: true },
      { columnPattern: 'price|cost|list price|020$c', tag: '020', ind1: ' ', ind2: ' ', subfield: 'c', splitDelimiter: '', enabled: true },
    ],
  },
  {
    id: 'builtin-vendor-ebook',
    name: 'Vendor eBook List (OUP / Springer / CUP)',
    description: 'Maps Title, Subtitle, Author, Co-Author, eISBN, DOI (024), Publisher, Year, Abstract (520), Subjects (650), URL (856$u)',
    builtIn: true,
    rules: [
      { columnPattern: 'ebook url|access url|url|link|doi link|web link|856$u', tag: '856', ind1: '4', ind2: '0', subfield: 'u', splitDelimiter: '', enabled: true },
      { columnPattern: 'subtitle|sub-title|sub title', tag: '245', ind1: '1', ind2: '0', subfield: 'b', splitDelimiter: '', enabled: true },
      { columnPattern: 'title|book title|main title', tag: '245', ind1: '1', ind2: '0', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'co-author|coauthor|additional author|contributor|contributors', tag: '700', ind1: '1', ind2: ' ', subfield: 'a', splitDelimiter: ';', enabled: true },
      { columnPattern: 'author|authors|editor|editors|creator', tag: '100', ind1: '1', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'isbn|eisbn|isbn-13|isbn-10', tag: '020', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: ';', enabled: true },
      { columnPattern: 'doi|digital object identifier', tag: '024', ind1: '7', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'publisher|imprint|press', tag: '264', ind1: ' ', ind2: '1', subfield: 'b', splitDelimiter: '', enabled: true },
      { columnPattern: 'year|pub year|publication year|copyright', tag: '264', ind1: ' ', ind2: '1', subfield: 'c', splitDelimiter: '', enabled: true },
      { columnPattern: 'abstract|description|summary|synopsis', tag: '520', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'subject|subjects|category|discipline|disciplines|keyword|keywords', tag: '650', ind1: ' ', ind2: '0', subfield: 'a', splitDelimiter: ';', enabled: true },
    ],
  },
  {
    id: 'builtin-print-purchase',
    name: 'Print Book Purchase Invoice',
    description: 'Maps Title, Subtitle, Author, Edition (250), ISBN, Publisher, Year, Price (020$c), Date Acquired (952$d), Vendor Note (500), Barcode (952$p)',
    builtIn: true,
    rules: [
      { columnPattern: 'ebook url|access url|url|link', tag: '856', ind1: '4', ind2: '0', subfield: 'u', splitDelimiter: '', enabled: true },
      { columnPattern: 'date acquired|accession date|order date|ordered date|952$d', tag: '952', ind1: ' ', ind2: ' ', subfield: 'd', splitDelimiter: '', enabled: true },
      { columnPattern: 'subtitle|sub-title|sub title', tag: '245', ind1: '1', ind2: '0', subfield: 'b', splitDelimiter: '', enabled: true },
      { columnPattern: 'title|book title|book name', tag: '245', ind1: '1', ind2: '0', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'co-author|coauthor|contributor', tag: '700', ind1: '1', ind2: ' ', subfield: 'a', splitDelimiter: ';', enabled: true },
      { columnPattern: 'author|authors|creator', tag: '100', ind1: '1', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'edition|ed.|edn|250', tag: '250', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'isbn|isbn-13|isbn-10', tag: '020', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: ';', enabled: true },
      { columnPattern: 'publisher|imprint', tag: '264', ind1: ' ', ind2: '1', subfield: 'b', splitDelimiter: '', enabled: true },
      { columnPattern: 'year|pub year|publication year|published year', tag: '264', ind1: ' ', ind2: '1', subfield: 'c', splitDelimiter: '', enabled: true },
      { columnPattern: 'price|cost|amount|list price', tag: '020', ind1: ' ', ind2: ' ', subfield: 'c', splitDelimiter: '', enabled: true },
      { columnPattern: 'vendor|supplier|note|remarks', tag: '500', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '', enabled: true },
      { columnPattern: 'barcode|accession no|accession number|acc no|952$p', tag: '952', ind1: ' ', ind2: ' ', subfield: 'p', splitDelimiter: '', enabled: true },
    ],
  },
];

export function loadSavedDelimitedPresets(): DelimitedMappingPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveDelimitedPresets(presets: DelimitedMappingPreset[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildPresetFromMappings(
  name: string,
  mappings: DelimitedColumnMapping[],
  id: string,
): DelimitedMappingPreset {
  return {
    id,
    name: name.trim(),
    description: `${mappings.filter((m) => m.enabled && m.tag).length} mapped columns`,
    builtIn: false,
    rules: mappings.map((m) => ({
      columnPattern: m.sourceColumn,
      tag: m.tag,
      ind1: m.ind1,
      ind2: m.ind2,
      subfield: m.subfield,
      splitDelimiter: m.splitDelimiter,
      enabled: m.enabled,
    })),
  };
}

/**
 * Applies a saved or built-in column mapping preset onto the currently loaded spreadsheet columns.
 * Matches exact column names first (for user-saved templates), then case-insensitive token patterns
 * (for built-in presets like "title|book title|245").
 */
export function applyPresetToMappings(
  current: DelimitedColumnMapping[],
  preset: DelimitedMappingPreset,
): { next: DelimitedColumnMapping[]; matchedCount: number } {
  let matchedCount = 0;
  const next = current.map((col) => {
    const colLower = col.sourceColumn.trim().toLowerCase();
    // 1. Exact column name match (highest priority — custom saved vendor templates)
    const exact = preset.rules.find(
      (r) => r.columnPattern.trim().toLowerCase() === colLower,
    );
    if (exact) {
      matchedCount += 1;
      return {
        ...col,
        tag: exact.tag,
        ind1: exact.ind1,
        ind2: exact.ind2,
        subfield: exact.subfield,
        splitDelimiter: exact.splitDelimiter,
        enabled: exact.enabled,
      };
    }

    // 2. Word-boundary pattern token match (prevents substring collisions like "ed" matching "Date Acquired" or "author" matching "Co-Author")
    if (preset.builtIn) {
      const normalizedCol = colLower.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
      const matchedRule = preset.rules.find((r) =>
        r.columnPattern
          .split('|')
          .map((tok) => tok.trim().toLowerCase())
          .filter(Boolean)
          .some((tok) => {
            if (colLower === tok) return true;
            const normTok = tok.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
            if (!normTok) return false;
            if (normalizedCol === normTok) return true;
            const escaped = normTok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(normalizedCol);
          }),
      );
      if (matchedRule) {
        matchedCount += 1;
        return {
          ...col,
          tag: matchedRule.tag,
          ind1: matchedRule.ind1,
          ind2: matchedRule.ind2,
          subfield: matchedRule.subfield,
          splitDelimiter: matchedRule.splitDelimiter,
          enabled: matchedRule.enabled,
        };
      }
    }
    return col;
  });

  return { next, matchedCount };
}
