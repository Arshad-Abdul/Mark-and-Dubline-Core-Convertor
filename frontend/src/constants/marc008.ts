export interface Marc008Option {
  code: string;
  label: string;
  note?: string;
}

export interface Marc008PositionDoc {
  pos: string;
  length: string;
  name: string;
  meaning: string;
  kohaImpact: string;
}

export interface Marc008Example {
  id: string;
  label: string;
  ldr: string;
  value008: string;
  explanation: string;
}

export const MARC_008_PUB_STATUS_OPTIONS: Marc008Option[] = [
  { code: 's', label: 's — Single known/probable year', note: 'Standard printed book or eBook (Date 1 = pub year, Date 2 = blank)' },
  { code: 'c', label: 'c — Continuing resource (active journal)', note: 'Currently published serial/journal (Date 2 = 9999)' },
  { code: 'd', label: 'd — Continuing resource ceased', note: 'Discontinued journal (Date 1 = start year, Date 2 = end year)' },
  { code: 'm', label: 'm — Multiple dates / multi-volume', note: 'Multi-volume set published across a span of years' },
  { code: 'r', label: 'r — Reprint / reissue', note: 'Date 1 = reprint year, Date 2 = original publication year' },
  { code: 't', label: 't — Publication + copyright date', note: 'Date 1 = pub year, Date 2 = copyright year' },
  { code: 'q', label: 'q — Questionable date range', note: 'Approximate date range (e.g. 1990–1999)' },
  { code: 'n', label: 'n — Dates unknown', note: 'No publication date known' },
];

export const MARC_COUNTRY_OPTIONS: Marc008Option[] = [
  { code: 'ii ', label: 'ii  — India', note: 'New Delhi, Mumbai, Hyderabad, Bengaluru, Chennai, Kolkata, Pune' },
  { code: 'xxu', label: 'xxu — United States (general)', note: 'General US publisher' },
  { code: 'nyu', label: 'nyu — New York (USA)', note: 'OUP New York, Springer NY, Wiley NY, Columbia UP' },
  { code: 'mau', label: 'mau — Massachusetts (USA)', note: 'MIT Press, Harvard UP, Boston' },
  { code: 'cau', label: 'cau — California (USA)', note: 'Stanford UP, UC Press, SAGE Thousand Oaks' },
  { code: 'nju', label: 'nju — New Jersey (USA)', note: 'Princeton UP, Wiley Hoboken, World Scientific NJ' },
  { code: 'enk', label: 'enk — England / UK', note: 'London, Oxford, Cambridge, Routledge, Palgrave' },
  { code: 'gw ', label: 'gw  — Germany', note: 'Berlin, Munich, Heidelberg, De Gruyter, Springer' },
  { code: 'ne ', label: 'ne  — Netherlands', note: 'Amsterdam, Elsevier, Brill, Kluwer' },
  { code: 'sz ', label: 'sz  — Switzerland', note: 'Cham (Springer Nature), Basel (MDPI), Geneva' },
  { code: 'fr ', label: 'fr  — France', note: 'Paris, Lyon' },
  { code: 'si ', label: 'si  — Singapore', note: 'World Scientific, Springer Singapore' },
  { code: 'ja ', label: 'ja  — Japan', note: 'Tokyo, Kyoto' },
  { code: 'cc ', label: 'cc  — China', note: 'Beijing, Shanghai' },
  { code: 'xxc', label: 'xxc — Canada', note: 'Toronto, Montreal, Ottawa' },
  { code: 'at ', label: 'at  — Australia', note: 'Sydney, Melbourne, Canberra' },
  { code: 'xx ', label: 'xx  — No place / Unknown', note: 'Default when place of publication is unknown' },
];

export const MARC_LANGUAGE_OPTIONS: Marc008Option[] = [
  { code: 'eng', label: 'eng — English' },
  { code: 'hin', label: 'hin — Hindi' },
  { code: 'tel', label: 'tel — Telugu' },
  { code: 'tam', label: 'tam — Tamil' },
  { code: 'san', label: 'san — Sanskrit' },
  { code: 'ben', label: 'ben — Bengali' },
  { code: 'mar', label: 'mar — Marathi' },
  { code: 'urd', label: 'urd — Urdu' },
  { code: 'kan', label: 'kan — Kannada' },
  { code: 'mal', label: 'mal — Malayalam' },
  { code: 'guj', label: 'guj — Gujarati' },
  { code: 'pan', label: 'pan — Punjabi' },
  { code: 'ori', label: 'ori — Odia' },
  { code: 'asm', label: 'asm — Assamese' },
  { code: 'fre', label: 'fre — French' },
  { code: 'ger', label: 'ger — German' },
  { code: 'spa', label: 'spa — Spanish' },
  { code: 'ara', label: 'ara — Arabic' },
  { code: 'chi', label: 'chi — Chinese' },
  { code: 'jpn', label: 'jpn — Japanese' },
  { code: 'rus', label: 'rus — Russian' },
  { code: 'mul', label: 'mul — Multiple languages' },
  { code: 'und', label: 'und — Undetermined' },
];

export const MARC_008_FORM_OPTIONS: Marc008Option[] = [
  { code: ' ', label: '(blank) — Print / Regular physical item', note: 'Standard physical print book, journal, or thesis' },
  { code: 'o', label: 'o — Online / Electronic (eBook / eJournal)', note: 'Required for Koha Online/eBook facets & icons' },
  { code: 'q', label: 'q — Direct electronic (CD-ROM / USB / DVD)', note: 'Physical electronic media carrier' },
  { code: 's', label: 's — Electronic (general)', note: 'Generic electronic format' },
  { code: 'd', label: 'd — Large print', note: 'Accessibility large-print edition' },
  { code: 'f', label: 'f — Braille', note: 'Braille edition' },
  { code: 'a', label: 'a — Microfilm', note: 'Microfilm reproduction' },
];

export const MARC_008_NATURE_OPTIONS: Marc008Option[] = [
  { code: ' ', label: '(blank) — None specified' },
  { code: 'm', label: 'm — Thesis / Dissertation' },
  { code: 'b', label: 'b — Bibliographies' },
  { code: 'f', label: 'f — Handbook / Manual' },
  { code: 'd', label: 'd — Dictionary' },
  { code: 'e', label: 'e — Encyclopedia' },
  { code: 'c', label: 'c — Catalog' },
  { code: 'i', label: 'i — Index' },
  { code: 'r', label: 'r — Directory' },
  { code: 's', label: 's — Statistics' },
];

export const MARC_008_CONFERENCE_OPTIONS: Marc008Option[] = [
  { code: ' ', label: '(blank) — Not specified' },
  { code: '0', label: '0 — Not a conference publication' },
  { code: '1', label: '1 — Conference proceedings / publication' },
];

export const MARC_008_LITERARY_FORM_OPTIONS: Marc008Option[] = [
  { code: ' ', label: '(blank) — Not specified' },
  { code: '0', label: '0 — Non-fiction (Academic / Textbook)' },
  { code: '1', label: '1 — Fiction (Novel / Stories)' },
  { code: 'p', label: 'p — Poetry' },
  { code: 'd', label: 'd — Drama / Plays' },
  { code: 'e', label: 'e — Essays' },
];

export const MARC_008_SOURCE_OPTIONS: Marc008Option[] = [
  { code: 'd', label: 'd — Other / Local library (Standard)' },
  { code: 'c', label: 'c — Cooperative cataloging (OCLC / PCC)' },
  { code: ' ', label: '(blank) — National agency (Library of Congress)' },
];

export const MARC_008_POSITIONS_DOC: Marc008PositionDoc[] = [
  {
    pos: '00–05',
    length: '6',
    name: 'Date Entered on File',
    meaning: 'YYMMDD date when the MARC record was originally created (e.g. 261230 = Dec 30, 2026).',
    kohaImpact: 'Cataloging audit & new-arrivals tracking',
  },
  {
    pos: '06',
    length: '1',
    name: 'Type of Date / Pub Status',
    meaning: 's = single known year, c = ongoing serial, d = ceased serial, m = multi-year span, r = reprint, t = pub + copyright, n = unknown.',
    kohaImpact: 'Controls how ILS interprets Date 1 & Date 2',
  },
  {
    pos: '07–10',
    length: '4',
    name: 'Date 1 (Primary Year)',
    meaning: '4-digit publication year (e.g. 2025) or spaces if unknown.',
    kohaImpact: 'Powers Koha OPAC Publication Year search, sorting & date range filters!',
  },
  {
    pos: '11–14',
    length: '4',
    name: 'Date 2 (Secondary Year)',
    meaning: 'Blank for single-year books; 9999 for currently active journals; end year or original year for reprints.',
    kohaImpact: 'Used for serial run ranges and reprint history',
  },
  {
    pos: '15–17',
    length: '3',
    name: 'Place of Publication (Country)',
    meaning: '3-character MARC country code padded right with spaces (ii  = India, nyu = New York, enk = UK, gw  = Germany, xx  = Unknown).',
    kohaImpact: 'Powers place/country search facets',
  },
  {
    pos: '18–22',
    length: '5',
    name: 'Illustrations & Audience (Books)',
    meaning: 'Pos 18–21: illustrations (a = illus); Pos 22: target audience (blank = general/academic, j = juvenile). Varies for Serials/Maps.',
    kohaImpact: 'Audience & illustration filters',
  },
  {
    pos: '23',
    length: '1',
    name: 'Form of Item (Print vs Online)',
    meaning: 'Blank = Print/physical book; o = Online electronic resource (eBook/eJournal); q = Direct electronic (CD/DVD).',
    kohaImpact: 'Critical for Koha eBook / Online Resource format filter & icon!',
  },
  {
    pos: '24–27',
    length: '4',
    name: 'Nature of Contents (Books)',
    meaning: 'Up to 4 codes: m = Thesis/dissertation, b = Bibliography, f = Handbook, d = Dictionary, e = Encyclopedia.',
    kohaImpact: 'Identifies theses, handbooks & reference works',
  },
  {
    pos: '28–34',
    length: '7',
    name: 'Govt / Conf / Index / Fiction',
    meaning: 'Pos 28 Govt pub; Pos 29 Conference (0/1); Pos 31 Index (0/1); Pos 33 Literary form (0 Non-fiction / 1 Fiction); Pos 34 Biography.',
    kohaImpact: 'Academic vs fiction & conference proceedings filters',
  },
  {
    pos: '35–37',
    length: '3',
    name: 'Language Code (ISO 639-2)',
    meaning: '3-letter MARC language code (eng = English, hin = Hindi, tel = Telugu, tam = Tamil, san = Sanskrit, mul = Multiple).',
    kohaImpact: 'Powers Koha OPAC Language facet (left sidebar filter)!',
  },
  {
    pos: '38',
    length: '1',
    name: 'Modified Record',
    meaning: 'Blank = not modified (standard for UTF-8 records).',
    kohaImpact: 'Legacy transliteration flag',
  },
  {
    pos: '39',
    length: '1',
    name: 'Cataloging Source',
    meaning: 'd = Other/local library (standard), c = Cooperative (OCLC), blank = National agency (LoC).',
    kohaImpact: 'Indicates provenance of cataloging record',
  },
];

export const MARC_008_EXAMPLES: Marc008Example[] = [
  {
    id: 'indian-print-book',
    label: 'Indian Print Textbook (English)',
    ldr: '00000nam a2200000 i 4500',
    value008: '261230s2025    ii            001 0 eng d',
    explanation: 'Entered 261230 · s2025 (single year 2025) · ii  (India) · pos 23 blank (Print) · 001 (index present) · 0 (Non-fiction) · eng · d (local)',
  },
  {
    id: 'ebook-online',
    label: 'OUP / Springer Online eBook',
    ldr: '00000nam a2200000 i 4500',
    value008: '261230s2024    nyu     ob    001 0 eng d',
    explanation: 's2024 · nyu (New York) · pos 23 = o (Online eBook!) · b (bibliography) · 001 (index) · 0 (Non-fiction) · eng',
  },
  {
    id: 'hindi-print',
    label: 'Hindi Print Book (India)',
    ldr: '00000nam a2200000 i 4500',
    value008: '261230s2023    ii            000 1 hin d',
    explanation: 's2023 · ii  (India) · pos 23 blank (Print) · pos 33 = 1 (Fiction) · hin (Hindi language)',
  },
  {
    id: 'phd-thesis',
    label: 'University PhD / MTech Thesis (Online)',
    ldr: '00000ntm a2200000 i 4500',
    value008: '261230s2025    ii      om    000 0 eng d',
    explanation: 'LDR ntm (Thesis/Manuscript) · s2025 · ii  (India) · pos 23 = o (Online) · pos 24 = m (Thesis!) · eng',
  },
  {
    id: 'active-journal',
    label: 'Currently Published e-Journal (Serial)',
    ldr: '00000nas a2200000 i 4500',
    value008: '261230c20109999enk     o           eng d',
    explanation: 'LDR nas (Serial) · c20109999 (continuing from 2010 to present 9999) · enk (UK) · pos 23 = o (Online) · eng',
  },
];

const PLACE_COUNTRY_PATTERNS: Array<[RegExp, string]> = [
  [/\b(new\s+delhi|delhi|mumbai|bombay|hyderabad|bengaluru|bangalore|chennai|madras|kolkata|calcutta|pune|jaipur|lucknow|chandigarh|noida|gurgaon|gurugram|ahmedabad|kochi|varanasi|patna|bhopal|indore|india)\b/i, 'ii '],
  [/\b(new\s+york|ithaca|albany|\bny\b)\b/i, 'nyu'],
  [/\b(boston|cambridge,?\s*ma|massachusetts|\bma\b)\b/i, 'mau'],
  [/\b(chicago|illinois|\bil\b)\b/i, 'ilu'],
  [/\b(berkeley|stanford|los\s+angeles|san\s+francisco|thousand\s+oaks|california|\bca\b)\b/i, 'cau'],
  [/\b(princeton|hoboken|upper\s+saddle\s+river|new\s+jersey|\bnj\b)\b/i, 'nju'],
  [/\b(london|oxford|cambridge|manchester|edinburgh|abingdon|england|united\s+kingdom|\bu\.?k\.?)\b/i, 'enk'],
  [/\b(berlin|munich|münchen|heidelberg|wiesbaden|frankfurt|stuttgart|germany)\b/i, 'gw '],
  [/\b(amsterdam|dordrecht|leiden|rotterdam|netherlands)\b/i, 'ne '],
  [/\b(cham|basel|geneva|zurich|zürich|switzerland)\b/i, 'sz '],
  [/\b(paris|france)\b/i, 'fr '],
  [/\b(singapore)\b/i, 'si '],
  [/\b(tokyo|japan)\b/i, 'ja '],
  [/\b(beijing|shanghai|hong\s+kong|china)\b/i, 'cc '],
  [/\b(toronto|montreal|ottawa|canada)\b/i, 'xxc'],
  [/\b(sydney|melbourne|canberra|australia)\b/i, 'at '],
  [/\b(united\s+states|\bu\.?s\.?a\.?)\b/i, 'xxu'],
];

export function detectCountryFromPlace(placeText: string): string {
  const clean = String(placeText || '').trim();
  if (!clean) return 'xx ';
  for (const [rx, code] of PLACE_COUNTRY_PATTERNS) {
    if (rx.test(clean)) return code;
  }
  return 'xx ';
}

export function normalize008(val: string): string {
  return String(val || '').replace(/\\/g, ' ').padEnd(40, ' ').slice(0, 40);
}

export interface Parsed008Info {
  rawLength: number;
  isValidLength: boolean;
  raw40: string;
  dateEntered: string;
  pubStatus: string;
  date1: string;
  date2: string;
  country: string;
  formOfItem: string;
  natureOfContents: string;
  conference: string;
  literaryForm: string;
  language: string;
  catalogingSource: string;
  summaryPill: string;
}

export function parse008Fields(raw: string): Parsed008Info {
  const rawLength = (raw || '').length;
  const raw40 = normalize008(raw);
  const dateEntered = raw40.slice(0, 6);
  const pubStatus = raw40[6];
  const date1 = raw40.slice(7, 11);
  const date2 = raw40.slice(11, 15);
  const country = raw40.slice(15, 18);
  const formOfItem = raw40[23];
  const natureOfContents = raw40[24];
  const conference = raw40[29];
  const literaryForm = raw40[33];
  const language = raw40.slice(35, 38);
  const catalogingSource = raw40[39];

  const yearDisp = date1.trim() || '????';
  const langDisp = language.trim() || 'und';
  const formDisp = formOfItem === 'o' ? 'Online' : formOfItem === 'q' ? 'CD/Media' : 'Print';
  const summaryPill =
    rawLength !== 40
      ? `${rawLength}/40!`
      : `${yearDisp} · ${langDisp} · ${formDisp}`;

  return {
    rawLength,
    isValidLength: rawLength === 40,
    raw40,
    dateEntered,
    pubStatus,
    date1,
    date2,
    country,
    formOfItem,
    natureOfContents,
    conference,
    literaryForm,
    language,
    catalogingSource,
    summaryPill,
  };
}

export function patch008Range(raw: string, start: number, replacement: string, length?: number): string {
  const chars = normalize008(raw).split('');
  const targetLen = length ?? replacement.length;
  const padded = String(replacement ?? '').padEnd(targetLen, ' ').slice(0, targetLen);
  for (let i = 0; i < targetLen && start + i < 40; i += 1) {
    chars[start + i] = padded[i];
  }
  return chars.join('');
}

export function autoBuild008FromRecordFields(
  leader: string,
  fields: Array<{
    tag: string;
    ind1?: string;
    ind2?: string;
    isControl: boolean;
    value: string;
    subfields: Array<{ code: string; value: string }>;
  }>,
): string {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const dateEntered = `${yy}${mm}${dd}`;

  const ldrType = (leader || '')[6] || 'a';
  const ldrLevel = (leader || '')[7] || 'm';
  const isSerial = ldrLevel === 's';
  const isThesis = ldrType === 't';

  let year = '';
  let place = '';
  let isOnline = false;
  let lang = '';

  for (const f of fields) {
    if (f.tag === '007' && f.isControl && f.value.toLowerCase().startsWith('cr')) {
      isOnline = true;
    }
    if (!f.isControl) {
      // Exclude cover-image links (856 ind2 === '2') so print books with cover URLs aren't misclassified as Online eBooks
      if (f.tag === '856' && f.ind2 !== '2' && f.subfields.some((s) => s.code === 'u' && s.value.trim())) {
        isOnline = true;
      }
      if (f.tag === '300') {
        const joined = f.subfields.map((s) => s.value).join(' ');
        if (/online\s+resource|electronic/i.test(joined)) isOnline = true;
      }
      if ((f.tag === '264' || f.tag === '260') && !year) {
        const c = f.subfields.find((s) => s.code === 'c')?.value || '';
        const m = c.match(/\b(1[789]\d{2}|20\d{2})\b/);
        if (m) year = m[1];
      }
      if ((f.tag === '264' || f.tag === '260') && !place) {
        const a = f.subfields.find((s) => s.code === 'a')?.value || '';
        if (a.trim()) place = a;
      }
      if (f.tag === '041' && !lang) {
        const a = (f.subfields.find((s) => s.code === 'a')?.value || '').trim().toLowerCase();
        if (/^[a-z]{3}/.test(a)) lang = a.slice(0, 3);
      }
    }
  }

  const pubStatus = isSerial ? 'c' : year ? 's' : 'n';
  const date1 = (year || '    ').padEnd(4, ' ').slice(0, 4);
  const date2 = isSerial ? '9999' : '    ';
  const country = detectCountryFromPlace(place).padEnd(3, ' ').slice(0, 3);
  const form = isOnline ? 'o' : ' ';
  const lang3 = (lang || 'eng').padEnd(3, ' ').slice(0, 3);

  const chars = `${dateEntered}${pubStatus}${date1}${date2}${country}     ${form}           ${lang3} d`
    .padEnd(40, ' ')
    .slice(0, 40)
    .split('');
  if (isThesis) chars[24] = 'm';
  return chars.join('');
}
