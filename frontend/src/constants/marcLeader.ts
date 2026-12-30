export interface LeaderMaterialPreset {
  id: string;
  label: string;
  shortLabel: string;
  typeCode: string; // Pos 06
  bibLevel: string; // Pos 07
  template: string;
  useCase: string;
}

export interface LeaderOption {
  code: string;
  label: string;
  note: string;
}

export const LDR_MATERIAL_PRESETS: LeaderMaterialPreset[] = [
  {
    id: 'book',
    label: 'Print Books & eBooks',
    shortLabel: 'Book / eBook (am)',
    typeCode: 'a',
    bibLevel: 'm',
    template: '00000nam a2200000 i 4500',
    useCase: 'Standard printed books, eBooks (OUP/Springer/CUP/Wiley PDF/EPUB), monographs, reports',
  },
  {
    id: 'serial',
    label: 'Journals / Magazines / Serials',
    shortLabel: 'Journal / Serial (as)',
    typeCode: 'a',
    bibLevel: 's',
    template: '00000nas a2200000 i 4500',
    useCase: 'Print & electronic journals, periodicals, magazines, newspapers, annual yearbooks',
  },
  {
    id: 'thesis',
    label: 'Theses / Dissertations / Manuscripts',
    shortLabel: 'Thesis / Manuscript (tm)',
    typeCode: 't',
    bibLevel: 'm',
    template: '00000ntm a2200000 i 4500',
    useCase: 'Unpublished university PhD, MTech, and MSc theses & archival manuscripts',
  },
  {
    id: 'article',
    label: 'Book Chapters / Journal Articles',
    shortLabel: 'Chapter / Article (aa)',
    typeCode: 'a',
    bibLevel: 'a',
    template: '00000naa a2200000 i 4500',
    useCase: 'Monographic component parts (book chapters or analytic articles linked via 773)',
  },
  {
    id: 'computer',
    label: 'Software / Datasets / Multimedia',
    shortLabel: 'Computer File / Dataset (mm)',
    typeCode: 'm',
    bibLevel: 'm',
    template: '00000nmm a2200000 i 4500',
    useCase: 'Research datasets, GIS/numeric data, software programs, CD-ROM apps, interactive games (NOT plain text eBooks)',
  },
  {
    id: 'integrating',
    label: 'Updating Websites / Databases',
    shortLabel: 'Website / Database (ai)',
    typeCode: 'a',
    bibLevel: 'i',
    template: '00000nai a2200000 i 4500',
    useCase: 'Continuously updated online databases, loose-leaf legal manuals, institutional websites',
  },
  {
    id: 'video',
    label: 'Videos / DVDs / Streaming Lectures',
    shortLabel: 'Video / Film (gm)',
    typeCode: 'g',
    bibLevel: 'm',
    template: '00000ngm a2200000 i 4500',
    useCase: 'DVDs, films, recorded video lectures (NPTEL/MOOC), slides (projected medium)',
  },
  {
    id: 'audiobook',
    label: 'Audiobooks / Spoken Audio',
    shortLabel: 'Audiobook / Speech (im)',
    typeCode: 'i',
    bibLevel: 'm',
    template: '00000nim a2200000 i 4500',
    useCase: 'Audiobooks, podcasts, oral histories, recorded lectures (nonmusical sound)',
  },
  {
    id: 'music-audio',
    label: 'Music CDs / Musical Recordings',
    shortLabel: 'Music Audio (jm)',
    typeCode: 'j',
    bibLevel: 'm',
    template: '00000njm a2200000 i 4500',
    useCase: 'Musical sound recordings, albums, concerts',
  },
  {
    id: 'score',
    label: 'Sheet Music / Notated Scores',
    shortLabel: 'Notated Music (cm)',
    typeCode: 'c',
    bibLevel: 'm',
    template: '00000ncm a2200000 i 4500',
    useCase: 'Printed musical scores and sheet music',
  },
  {
    id: 'map',
    label: 'Maps & Atlases',
    shortLabel: 'Map / Atlas (em)',
    typeCode: 'e',
    bibLevel: 'm',
    template: '00000nem a2200000 i 4500',
    useCase: 'Cartographic material, sheet maps, globes, atlases',
  },
  {
    id: 'graphic',
    label: 'Photos / Posters / Charts',
    shortLabel: '2D Graphic / Photo (km)',
    typeCode: 'k',
    bibLevel: 'm',
    template: '00000nkm a2200000 i 4500',
    useCase: 'Photographs, posters, architectural drawings, charts (2D non-projectable)',
  },
  {
    id: 'artifact',
    label: 'Lab Models / 3D Artifacts',
    shortLabel: '3D Object / Model (rm)',
    typeCode: 'r',
    bibLevel: 'm',
    template: '00000nrm a2200000 i 4500',
    useCase: '3D physical models, lab specimens, realia, educational equipment',
  },
  {
    id: 'kit',
    label: 'Multimedia Kits',
    shortLabel: 'Kit (om)',
    typeCode: 'o',
    bibLevel: 'm',
    template: '00000nom a2200000 i 4500',
    useCase: 'Multi-item kits (e.g. textbook + CD + flashcards)',
  },
  {
    id: 'archive',
    label: 'Archival Mixed Collections',
    shortLabel: 'Archival Collection (pc)',
    typeCode: 'p',
    bibLevel: 'c',
    template: '00000npc a2200000 i 4500',
    useCase: 'Institutional archive collections with mixed papers, photos, and media',
  },
];

export const LDR_RECORD_STATUS_OPTIONS: LeaderOption[] = [
  { code: 'n', label: 'n — New', note: 'Newly created bibliographic record' },
  { code: 'c', label: 'c — Corrected / Revised', note: 'Updated record (common in WorldCat / LoC)' },
  { code: 'd', label: 'd — Deleted', note: 'Marked for deletion in union catalogs' },
  { code: 'a', label: 'a — Increase in encoding level', note: 'Upgraded from minimal/CIP to full cataloging' },
  { code: 'p', label: 'p — Prepublication (CIP)', note: 'Cataloging-in-Publication pre-release record' },
];

export const LDR_TYPE_OPTIONS: LeaderOption[] = [
  { code: 'a', label: 'a — Language material (Books & eBooks)', note: 'Print books, textual eBooks, journals' },
  { code: 'm', label: 'm — Computer file (Datasets / Software)', note: 'Software, datasets, interactive multimedia' },
  { code: 't', label: 't — Manuscript / Unpublished Thesis', note: 'Theses, dissertations, manuscripts' },
  { code: 'g', label: 'g — Projected medium (Video / DVD)', note: 'Films, DVDs, streaming video lectures' },
  { code: 'i', label: 'i — Nonmusical sound (Audiobook)', note: 'Audiobooks, spoken recordings, podcasts' },
  { code: 'j', label: 'j — Musical sound recording', note: 'Music CDs and audio recordings' },
  { code: 'c', label: 'c — Notated music (Scores)', note: 'Printed sheet music' },
  { code: 'e', label: 'e — Cartographic material (Maps)', note: 'Maps, globes, atlases' },
  { code: 'k', label: 'k — 2D Graphic (Photos / Posters)', note: 'Photographs, posters, charts' },
  { code: 'r', label: 'r — 3D Artifact / Model', note: 'Lab models, realia, 3D objects' },
  { code: 'o', label: 'o — Kit', note: 'Multi-part mixed media kit' },
  { code: 'p', label: 'p — Mixed materials', note: 'Archival mixed collection' },
];

export const LDR_BIB_LEVEL_OPTIONS: LeaderOption[] = [
  { code: 'm', label: 'm — Monograph / Item', note: 'Standalone book, eBook, thesis, DVD' },
  { code: 's', label: 's — Serial', note: 'Journal, magazine, newspaper, periodical' },
  { code: 'a', label: 'a — Monographic component part', note: 'Book chapter or conference paper' },
  { code: 'b', label: 'b — Serial component part', note: 'Journal article inside a serial' },
  { code: 'i', label: 'i — Integrating resource', note: 'Updating website, database, loose-leaf' },
  { code: 'c', label: 'c — Collection', note: 'Archival or curated multi-item collection' },
  { code: 'd', label: 'd — Subunit', note: 'Part of an archival collection' },
];

export const LDR_ENCODING_OPTIONS: LeaderOption[] = [
  { code: 'a', label: 'a — UTF-8 / Unicode (Koha Required)', note: 'Modern Unicode encoding for accents & Hindi/Devanagari' },
  { code: ' ', label: '(blank) — Legacy MARC-8', note: 'Older 1990s encoding — avoid for Koha imports' },
];

export const LDR_ENCODING_LEVEL_OPTIONS: LeaderOption[] = [
  { code: ' ', label: '(blank) — Full level', note: 'Complete cataloger-verified record' },
  { code: '1', label: '1 — Full (material not examined)', note: 'Retrospective conversion from card catalog' },
  { code: '4', label: '4 — Core level', note: 'Standard core cataloging' },
  { code: '7', label: '7 — Minimal level', note: 'Brief vendor / acquisition stub record' },
  { code: '8', label: '8 — Prepublication (CIP)', note: 'Publisher pre-release metadata' },
  { code: 'I', label: 'I — OCLC Full level', note: 'Full OCLC member cataloging' },
  { code: 'K', label: 'K — OCLC Less-than-full', note: 'Minimal OCLC record' },
  { code: 'M', label: 'M — Batch-loaded', note: 'Vendor batch-loaded eBook record' },
];

export const LDR_CATALOGING_FORM_OPTIONS: LeaderOption[] = [
  { code: 'i', label: 'i — ISBD / Modern RDA', note: 'Modern RDA standard (use with 040$e rda + 336/337/338)' },
  { code: 'a', label: 'a — AACR2', note: 'Legacy Anglo-American Cataloguing Rules (pre-2013)' },
  { code: 'c', label: 'c — ISBD punctuation omitted', note: 'ISBD without trailing punctuation' },
  { code: ' ', label: '(blank) — Non-ISBD', note: 'Legacy non-ISBD record' },
];

export interface ParsedLeaderInfo {
  raw24: string;
  lengthStr: string;
  isPlaceholderLength: boolean;
  status: string;
  typeCode: string;
  bibLevel: string;
  encoding: string;
  isUtf8: boolean;
  baseAddressStr: string;
  encodingLevel: string;
  catalogingForm: string;
  matchedPreset: LeaderMaterialPreset | null;
}

export function normalizeLeader24(leader: string): string {
  const base = (leader || '00000nam a2200000 i 4500').padEnd(24, ' ').slice(0, 24).split('');
  for (let i = 0; i < 5; i += 1) {
    if (!/\d/.test(base[i])) base[i] = '0';
  }
  for (let i = 12; i < 17; i += 1) {
    if (!/\d/.test(base[i])) base[i] = '0';
  }
  if (base[10] === ' ') base[10] = '2';
  if (base[11] === ' ') base[11] = '2';
  base[20] = '4';
  base[21] = '5';
  base[22] = '0';
  base[23] = '0';
  return base.join('');
}

export function parseLeaderFields(leader: string): ParsedLeaderInfo {
  const raw24 = (leader || '').padEnd(24, ' ').slice(0, 24);
  const lengthStr = raw24.slice(0, 5);
  const status = raw24[5];
  const typeCode = raw24[6];
  const bibLevel = raw24[7];
  const encoding = raw24[9];
  const baseAddressStr = raw24.slice(12, 17);
  const encodingLevel = raw24[17];
  const catalogingForm = raw24[18];

  const matchedPreset =
    LDR_MATERIAL_PRESETS.find((p) => p.typeCode === typeCode && p.bibLevel === bibLevel) || null;

  return {
    raw24,
    lengthStr,
    isPlaceholderLength: lengthStr === '00000' && baseAddressStr === '00000',
    status,
    typeCode,
    bibLevel,
    encoding,
    isUtf8: encoding === 'a',
    baseAddressStr,
    encodingLevel,
    catalogingForm,
    matchedPreset,
  };
}

export function patchLeaderPosition(leader: string, position: number, char: string): string {
  const chars = normalizeLeader24(leader).split('');
  if (position >= 0 && position < 24) {
    chars[position] = char.length > 0 ? char[0] : ' ';
  }
  return chars.join('');
}

export function applyLeaderMaterialPreset(
  leader: string,
  preset: Pick<LeaderMaterialPreset, 'typeCode' | 'bibLevel'>,
): string {
  const chars = normalizeLeader24(leader).split('');
  if (chars[5] === ' ') chars[5] = 'n';
  chars[6] = preset.typeCode;
  chars[7] = preset.bibLevel;
  chars[9] = 'a'; // Modern UTF-8 (required by Koha)
  chars[10] = '2';
  chars[11] = '2';
  chars[18] = 'i'; // Modern ISBD / RDA
  chars[20] = '4';
  chars[21] = '5';
  chars[22] = '0';
  chars[23] = '0';
  return chars.join('');
}
