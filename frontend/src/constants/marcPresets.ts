import type { LibraryDefaults, MarcOperation, TaskPreset } from '../types';

export const PRESETS_STORAGE_KEY = 'marc-wb-task-presets-v1';
export const LIBRARY_DEFAULTS_STORAGE_KEY = 'marc-wb-library-defaults-v1';

export const DEFAULT_LIBRARY_DEFAULTS: LibraryDefaults = {
  homeBranch: 'MAIN',
  location: 'GEN',
  printItemType: 'BK',
  ebookItemType: 'EBK',
  oaItemType: 'OAEBK',
  proxyPrefix: '',
};

export function loadLibraryDefaults(): LibraryDefaults {
  try {
    const raw = JSON.parse(localStorage.getItem(LIBRARY_DEFAULTS_STORAGE_KEY) || '{}');
    return {
      homeBranch: String(raw?.homeBranch || DEFAULT_LIBRARY_DEFAULTS.homeBranch).trim() || 'MAIN',
      location: String(raw?.location || DEFAULT_LIBRARY_DEFAULTS.location).trim() || 'GEN',
      printItemType: String(raw?.printItemType || DEFAULT_LIBRARY_DEFAULTS.printItemType).trim() || 'BK',
      ebookItemType: String(raw?.ebookItemType || DEFAULT_LIBRARY_DEFAULTS.ebookItemType).trim() || 'EBK',
      oaItemType: String(raw?.oaItemType || DEFAULT_LIBRARY_DEFAULTS.oaItemType).trim() || 'OAEBK',
      proxyPrefix: String(raw?.proxyPrefix || '').trim(),
    };
  } catch {
    return { ...DEFAULT_LIBRARY_DEFAULTS };
  }
}

export const LIBRARY_DEFAULTS_EVENT = 'marc-wb-library-defaults-updated';

export function saveLibraryDefaults(defaults: LibraryDefaults): void {
  try {
    localStorage.setItem(LIBRARY_DEFAULTS_STORAGE_KEY, JSON.stringify(defaults));
    window.dispatchEvent(new CustomEvent<LibraryDefaults>(LIBRARY_DEFAULTS_EVENT, { detail: defaults }));
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedPresets(): TaskPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESETS_STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/**
 * Dynamically builds the 6 ready-made library presets using the user's configured
 * Library Defaults (Branch Code, Shelving Location, Item Types, optional EZproxy prefix)
 * so no preset ever hardcodes another institute's Koha codes.
 */
export function buildBuiltinPresets(lib: LibraryDefaults): TaskPreset[] {
  const branch = lib.homeBranch.trim() || 'MAIN';
  const loc = lib.location.trim() || 'GEN';
  const printType = lib.printItemType.trim() || 'BK';
  const ebookType = lib.ebookItemType.trim() || 'EBK';
  const oaType = lib.oaItemType.trim() || 'OAEBK';
  const proxy = lib.proxyPrefix.trim();

  const vendorEbookOps: MarcOperation[] = [
    { id: 've1', enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' },
    { id: 've2', enabled: true, type: 'generate008', label: 'Generate 008 fixed field (if missing)' },
    { id: 've3', enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' },
    { id: 've4', enabled: true, type: 'fixIndicators', label: 'Fix 245 non-filing indicators' },
    { id: 've5', enabled: true, type: 'normalizeIsbn', label: 'Normalize ISBN-10 → ISBN-13 (020$a)' },
    { id: 've6', enabled: true, type: 'generateRda', forceOnline: true, label: 'Generate RDA 336/337/338 (online)' },
    { id: 've7', enabled: true, type: 'deleteField', tag: '019', label: 'Delete vendor field =019' },
    { id: 've8', enabled: true, type: 'deleteField', tag: '938', label: 'Delete vendor field =938' },
    { id: 've9', enabled: true, type: 'deleteField', tag: '948', label: 'Delete vendor field =948' },
    { id: 've10', enabled: true, type: 'editIndicators', tag: '856', ind1: '4', ind2: '0', label: 'Set =856 indicators → 40' },
    { id: 've11', enabled: true, type: 'addField', tag: '942', ind1: ' ', ind2: ' ', content: `$c${ebookType}`, onlyIfMissing: true, label: `Add =942 $c${ebookType} (if missing)` },
    {
      id: 've12',
      enabled: true,
      type: 'koha952',
      homeBranch: branch,
      holdingBranch: branch,
      location: loc,
      itemType: ebookType,
      callNumberSource: 'auto',
      onlyIfMissing: true,
      label: `Add Koha 952 (${branch} / ${ebookType})`,
    },
  ];
  if (proxy) {
    vendorEbookOps.push({
      id: 've13',
      enabled: true,
      type: 'proxyUrl',
      prefix: proxy,
      label: 'Prepend EZproxy to 856$u',
    });
  }

  return [
    {
      id: 'builtin-ebook-cleanup',
      name: 'eBook Full Cleanup & RDA',
      description: 'Leader UTF-8, 008, ISBN-13, 100→700, 245 Ind2, RDA 336–338',
      builtIn: true,
      operations: [
        { id: 'p1', enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' },
        { id: 'p2', enabled: true, type: 'generate008', label: 'Generate 008 fixed field (if missing)' },
        { id: 'p3', enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' },
        { id: 'p4', enabled: true, type: 'fixIndicators', label: 'Fix 245 non-filing indicators' },
        { id: 'p5', enabled: true, type: 'normalizeIsbn', label: 'Normalize ISBN-10 → ISBN-13 (020$a)' },
        { id: 'p6', enabled: true, type: 'generateRda', label: 'Generate RDA 336/337/338' },
      ],
    },
    {
      id: 'builtin-print-koha',
      name: 'Print Book Cataloging (Koha)',
      description: `Full cleanup + 942$c ${printType} + Koha 952 (${branch} / ${loc} / ${printType})`,
      builtIn: true,
      operations: [
        { id: 'pb1', enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' },
        { id: 'pb2', enabled: true, type: 'generate008', label: 'Generate 008 fixed field (if missing)' },
        { id: 'pb3', enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' },
        { id: 'pb4', enabled: true, type: 'fixIndicators', label: 'Fix 245 non-filing indicators' },
        { id: 'pb5', enabled: true, type: 'normalizeIsbn', label: 'Normalize ISBN-10 → ISBN-13 (020$a)' },
        { id: 'pb6', enabled: true, type: 'generateRda', label: 'Generate RDA 336/337/338' },
        { id: 'pb7', enabled: true, type: 'addField', tag: '942', ind1: ' ', ind2: ' ', content: `$c${printType}`, onlyIfMissing: true, label: `Add =942 $c${printType} (if missing)` },
        {
          id: 'pb8',
          enabled: true,
          type: 'koha952',
          homeBranch: branch,
          holdingBranch: branch,
          location: loc,
          itemType: printType,
          callNumberSource: 'auto',
          onlyIfMissing: true,
          label: `Add Koha 952 (${branch} / ${printType})`,
        },
      ],
    },
    {
      id: 'builtin-vendor-ebook',
      name: 'eBook Vendor Cleanup (OUP/Springer)',
      description: `RDA + strip 019/938/948 + 856 40 + 942/952 (${branch} / ${ebookType})${proxy ? ' + EZproxy' : ''}`,
      builtIn: true,
      operations: vendorEbookOps,
    },
    {
      id: 'builtin-oa-ebook',
      name: 'Open Access eBook Prep (OAEBK)',
      description: `Cleanup + 506 Open access + 942$c ${oaType} + Koha 952 (${branch} / ${oaType})`,
      builtIn: true,
      operations: [
        { id: 'oa1', enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' },
        { id: 'oa2', enabled: true, type: 'generate008', label: 'Generate 008 fixed field (if missing)' },
        { id: 'oa3', enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' },
        { id: 'oa4', enabled: true, type: 'fixIndicators', label: 'Fix 245 non-filing indicators' },
        { id: 'oa5', enabled: true, type: 'normalizeIsbn', label: 'Normalize ISBN-10 → ISBN-13 (020$a)' },
        { id: 'oa6', enabled: true, type: 'generateRda', forceOnline: true, label: 'Generate RDA 336/337/338 (online)' },
        { id: 'oa7', enabled: true, type: 'addField', tag: '506', ind1: '0', ind2: ' ', content: '$aOpen access', onlyIfMissing: true, label: 'Add =506 0\\ $aOpen access (if missing)' },
        { id: 'oa8', enabled: true, type: 'addField', tag: '942', ind1: ' ', ind2: ' ', content: `$c${oaType}`, onlyIfMissing: true, label: `Add =942 $c${oaType} (if missing)` },
        {
          id: 'oa9',
          enabled: true,
          type: 'koha952',
          homeBranch: branch,
          holdingBranch: branch,
          location: loc,
          itemType: oaType,
          callNumberSource: 'auto',
          onlyIfMissing: true,
          label: `Add Koha 952 (${branch} / ${oaType})`,
        },
      ],
    },
    {
      id: 'builtin-union-export',
      name: 'Union Catalog Export (DELNET/INFLIBNET)',
      description: 'Strip local 942/952/938/948/019 + normalize Leader/008/ISBN/245',
      builtIn: true,
      operations: [
        { id: 'uc1', enabled: true, type: 'deleteField', tag: '942', label: 'Strip local =942' },
        { id: 'uc2', enabled: true, type: 'deleteField', tag: '952', label: 'Strip local =952 holdings' },
        { id: 'uc3', enabled: true, type: 'deleteField', tag: '938', label: 'Strip vendor =938' },
        { id: 'uc4', enabled: true, type: 'deleteField', tag: '948', label: 'Strip local =948' },
        { id: 'uc5', enabled: true, type: 'deleteField', tag: '019', label: 'Strip OCLC =019' },
        { id: 'uc6', enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' },
        { id: 'uc7', enabled: true, type: 'generate008', label: 'Generate 008 fixed field (if missing)' },
        { id: 'uc8', enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' },
        { id: 'uc9', enabled: true, type: 'fixIndicators', label: 'Fix 245 non-filing indicators' },
        { id: 'uc10', enabled: true, type: 'normalizeIsbn', label: 'Normalize ISBN-10 → ISBN-13 (020$a)' },
      ],
    },
    {
      id: 'builtin-dedup-clean',
      name: 'Deduplicate & Merge 952 Holdings',
      description: 'Normalize ISBN-13, Smart Dedup (020/024/245 · Merge 952), fix Leader & 100→700',
      builtIn: true,
      operations: [
        { id: 'dd1', enabled: true, type: 'normalizeIsbn', label: 'Normalize ISBN-10 → ISBN-13 (020$a)' },
        { id: 'dd2', enabled: true, type: 'deduplicate', by: 'smart', strategy: 'merge952', label: 'Deduplicate (Smart · Merge 952)' },
        { id: 'dd3', enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' },
        { id: 'dd4', enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' },
      ],
    },
  ];
}

export const PRESET_HELP_DETAILS: Record<string, { text: string; steps: string[] }> = {
  'builtin-ebook-cleanup': {
    text: 'Runs a complete 6-step cleanup to make vendor eBook MARC records valid, RDA-compliant, and ready for import:',
    steps: [
      'Normalize Leader to 24 chars & UTF-8 encoding',
      'Generate/repair 40-char 008 fixed field (year, language, online flag)',
      'Move extra 100 author fields to 700 (MARC allows only one 100)',
      'Fix 245 title non-filing indicator (The = 4, An = 3, A = 2)',
      'Convert 10-digit ISBNs to clean 13-digit ISBNs in 020$a',
      'Add missing RDA 336 / 337 / 338 content, media & carrier tags',
    ],
  },
  'builtin-print-koha': {
    text: 'Prepares print monograph records for Koha staging using your Library Defaults branch, location, and print item type.',
    steps: [
      'Normalize Leader, 008, 100→700, 245 Ind2, ISBN-13, and RDA 336–338',
      'Add 942$c biblio item type (if missing) from Library Defaults',
      'Add Koha 952 holdings with your Branch, Location, Item Type & auto call number',
    ],
  },
  'builtin-vendor-ebook': {
    text: 'Cleans OUP, Springer, Cambridge, and Wiley vendor eBook MARC files and prepares Koha 942/952 holdings (+ EZproxy if configured).',
    steps: [
      'Full MARC21 + online RDA 336–338 cleanup',
      'Strip vendor junk local fields (=019, =938, =948)',
      'Normalize =856 indicators to 40 (Electronic Resource)',
      'Add 942$c + Koha 952 holdings using your Library Defaults (+ EZproxy if set)',
    ],
  },
  'builtin-oa-ebook': {
    text: 'Tags Open Access eBooks with 506 Open Access notice, RDA online fields, and Koha OAEBK holdings.',
    steps: [
      'Full MARC21 + online RDA cleanup',
      'Add =506 0\\ $aOpen access (if missing)',
      'Add 942$c + Koha 952 with your OA item type & branch',
    ],
  },
  'builtin-union-export': {
    text: 'Produces clean bibliographic-only MARC21 records for DELNET, INFLIBNET IndCat, or union catalog sharing.',
    steps: [
      'Strip local holdings & vendor fields (=942, =952, =938, =948, =019)',
      'Normalize Leader, 008, 100→700, 245 Ind2, and ISBN-13',
    ],
  },
  'builtin-dedup-clean': {
    text: 'Standardizes ISBNs first, then smart-deduplicates records sharing the same ISBN (020), DOI (024), or Title (245) while merging all Koha 952 copy holdings into 1 biblio.',
    steps: [
      'Convert ISBN-10 → ISBN-13 so matching editions collapse cleanly',
      'Smart Deduplicate (020 ISBN + 024 DOI + 245 Title) & Merge 952 Holdings',
      'Normalize Leader & move duplicate 100 → 700',
    ],
  },
};
