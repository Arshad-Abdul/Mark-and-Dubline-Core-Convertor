import type { AppMode } from '../types';

export interface GuideModuleItem {
  id: Exclude<AppMode, 'book'>;
  name: string;
  tagline: string;
  bestFor: string;
  inputs: string[];
  outputs: string[];
  quickSteps: string[];
  keyFeatures: { title: string; detail: string }[];
  proTip: string;
}

export interface GuideFileTypeItem {
  ext: string;
  name: string;
  kind: 'MARC' | 'Spreadsheet' | 'Citation' | 'Archive';
  nature: 'Binary' | 'Plain Text' | 'XML' | 'ZIP / Office';
  supportedIn: string[];
  direction: 'Import & Export' | 'Import Only' | 'Export Only';
  description: string;
  encodingNote: string;
  pitfall: string;
}

export interface GuideFormatItem {
  id: string;
  name: string;
  standard: string;
  summary: string;
  structurePoints: string[];
  exampleLabel: string;
  exampleCode: string;
  whenToUse: string;
}

export interface GuideChecklistItem {
  id: string;
  title: string;
  badge: string;
  summary: string;
  points: string[];
  exampleLabel?: string;
  exampleCode?: string;
  isMarcExample?: boolean;
}

export type MarcTagGroup =
  | 'control'
  | 'numbers'
  | 'main'
  | 'title'
  | 'physical'
  | 'series'
  | 'notes'
  | 'subjects'
  | 'added'
  | 'electronic'
  | 'koha';

export interface GuideMarcTag {
  tag: string;
  name: string;
  group: MarcTagGroup;
  repeatable: boolean;
  importance: 'Mandatory' | 'Recommended' | 'Koha' | 'RDA' | 'Optional';
  summary: string;
  ind1: string;
  ind2: string;
  subfields: { code: string; meaning: string }[];
  example: string;
}

export interface GuideWorkflowRecipe {
  id: string;
  title: string;
  moduleId: Exclude<AppMode, 'book'>;
  badge: string;
  summary: string;
  steps: string[];
}

export interface GuideFaqItem {
  id: string;
  category: 'Koha' | 'DSpace' | 'MARC21' | 'General';
  question: string;
  answer: string;
}

export const BULK_UPLOAD_RECOMMENDATIONS = [
  {
    platform: 'Koha ILS (Bulk Book / eBook Staging)',
    bestFormat: '.mrc (MARC21 Binary · UTF-8)',
    secondary: 'Split .zip (500–1,000 records per .mrc file) for large uploads',
    avoid: 'Do NOT upload .mrk, .csv, or .xlsx directly into Koha — convert them to .mrc first.',
    keyRule: 'Leader pos 9 must be "a" (UTF-8), 942$c & 952$a/$b/$y must match Koha codes, and every 952$p barcode must be unique.',
  },
  {
    platform: 'DSpace Institutional Repository (Bulk Metadata Import)',
    bestFormat: '.csv (UTF-8 without BOM)',
    secondary: 'Use || between multiple authors or subjects; set id = + for new items',
    avoid: 'Do NOT upload .xlsx into DSpace CLI (use .xlsx only for Excel viewing/reports); avoid UTF-8 with BOM for DSpace CLI.',
    keyRule: 'Fill your DSpace Collection Handle (e.g. 123456789/42) in the collection column before running dspace metadata-import.',
  },
  {
    platform: 'Microsoft Excel Review / Stock Verification / NAAC & NIRF Reports',
    bestFormat: '.xlsx (Formatted Excel Workbook)',
    secondary: 'Or .csv (UTF-8 with BOM) if plain CSV is required',
    avoid: 'Opening plain .csv directly in Excel can corrupt 13-digit ISBNs into 9.78E+12 and drop leading zeros from barcodes.',
    keyRule: 'Our .xlsx export locks every cell as Text (@) so ISBNs, DOIs, ISSNs, and 000123 barcodes stay 100% exact.',
  },
];

export const GUIDE_MODULES: GuideModuleItem[] = [
  {
    id: 'marc',
    name: 'MARC21 Workbench',
    tagline:
      'Convert MARC21 files (.mrc, .mrk, MARCXML .xml, and MARC-tagged Excel/CSV) vice versa — plus inspect, edit, validate, clean up, and add Koha 952 holdings & barcodes.',
    bestFor:
      'Converting .mrc, .mrk, MARCXML (.xml), and Excel/CSV files that already have MARC tag columns (like 245$a, 100$a, 020$a, 952$a) vice versa into any MARC or spreadsheet format — plus editing records, cleaning vendor eBook files (OUP, Springer, CUP, Wiley), checking Koha readiness, adding 952 holdings/barcodes, and copy-cataloging by ISBN.',
    inputs: ['.mrc', '.mrk', '.xml (MARCXML)', '.csv (with MARC tag headers)', '.xlsx / .xls (with MARC tag headers)'],
    outputs: ['.mrc (Best for Koha)', '.mrk (Mnemonic text)', '.xml (MARCXML)', '.csv (4 encodings)', '.xlsx (Text-safe)', '.zip (Split / Batch)'],
    quickSteps: [
      'Click "Open File(s)…" (or drag & drop 1 to 25 files), OR click "+ ISBN / LoC" to fetch MARC records by ISBN/Title, OR click "+ New" to create a blank Koha/RDA record.',
      'To convert directly (e.g. .mrc → .xlsx, .xlsx with MARC tags → .mrc, .mrk ↔ .mrc, .xml → .mrc), open the Export panel on the right, pick your target format, and click Export.',
      'To edit or inspect records first, use Breaker (Structured fields or Raw .mrk), All Records (continuous stream + full-file search), or Holdings (952) Register.',
      'Open Batch Tools to apply bulk edits (Add/Edit/Delete fields or subfields, EZproxy URLs, Koha 952 Holdings & Barcodes, Quick Fixes, Delete Records, or Task Presets).',
      'Verify changes in Diff, check Validation (Koha Framework checks + Excel QA Report), resolve Duplicates (with Merge 952 Holdings), or audit 856$u Links before exporting.',
    ],
    keyFeatures: [
      {
        title: 'Any-to-Any Vice-Versa MARC Converter',
        detail: 'Converts .mrc ↔ .mrk ↔ MARCXML (.xml) ↔ MARC-tagged CSV/Excel (.csv / .xlsx) cleanly with optional lossless indicator columns (245$ind) and repeated item blocks (952 #1, #2).',
      },
      {
        title: 'Breaker (Structured + Raw .mrk) & Authority Lookup',
        detail: 'Edit any tag, indicator, or subfield visually with live LCNAF/LCSH/VIAF/OCLC FAST/Wikidata authority lookup, book cover preview, and ISBN/DOI metadata fill.',
      },
      {
        title: 'Koha 952 Holdings & Smart Barcode Builder',
        detail: 'Add 1–50 copies per title, fill missing $p barcodes in existing 952 items without duplicates, choose exact zero-padding (None, 3, 4, 5, 6 digits), auto-pull $g price / $u URL, detect duplicate barcodes, and export an Accession Register.',
      },
      {
        title: 'All Records Stream + Bulk Page Edit',
        detail: 'View and search up to 50,000 records smoothly (50–500 per page), export matching subsets, or bulk-edit a page in raw MarcEditor text mode.',
      },
      {
        title: 'Smart Duplicates, Validation & Link Audit',
        detail: 'Deduplicate by ISBN-10/13, 001, DOI, Title, or 952$p barcode, merge multi-copy 952 holdings, download a 4-sheet QA Report (.xlsx), and check 856$u URLs in resumable batches.',
      },
      {
        title: 'Bulk Multi-File Join, Split (.zip) & Task Presets',
        detail: 'Merge up to 25 files, split large .mrc files into Koha-safe 500/1,000-record chunks (.zip), and run customizable Task Presets using your Library Defaults.',
      },
    ],
    proTip:
      'Use MARC21 Workbench when your Excel/CSV already has MARC tag column headers (like 245$a, 020$a, 952$a). If your Excel sheet has plain column names like "Title", "Author", "ISBN" without MARC tags, use the Excel/CSV → MARC module instead!',
  },
  {
    id: 'scopus',
    name: 'Scopus → DSpace Dublin Core',
    tagline:
      'Turn single or multiple Scopus research exports (.csv, .xlsx, .xls, .tsv) into a DSpace-ready Dublin Core CSV or Excel report.',
    bestFor:
      'Converting Scopus article/conference export spreadsheets into DSpace bulk-import CSV (UTF-8 without BOM) or NAAC/NIRF Excel reports, including merging multiple yearly Scopus exports beyond Scopus’s 2,000-row limit.',
    inputs: ['.csv', '.xlsx', '.xls', '.tsv', '.txt (multi-file merge supported)'],
    outputs: ['DSpace Dublin Core .csv (Best for DSpace)', 'Formatted .xlsx (Reports)', 'Open in MARC21 Workbench'],
    quickSteps: [
      'Upload one or multiple Scopus export files (e.g. scopus_2024.csv + scopus_2025.csv) — multiple files merge automatically.',
      'Browse the paginated Data Grid and double-click any cell to edit typos, titles, years, or document types inline.',
      'Check the QA tab for missing titles, missing authors, invalid years, missing DOIs/abstracts, or oversized cells, and resolve duplicates in Duplicates.',
      'Open the Columns tab to exclude unwanted fields, add constant institutional columns (e.g. dc.contributor.department = CSE), or Bulk Fill blank cells.',
      'Optionally enrich missing abstracts, OA PDF links, CC licenses, and check retracted papers (with 1-click Delete Retracted).',
      'Export full records or a Year Range subset (e.g. 2024–2026) as DSpace CSV (UTF-8 without BOM) or Excel (.xlsx), or send to MARC21 Workbench.',
    ],
    keyFeatures: [
      { title: 'Multi-File Auto-Merge & Cross-File Dedup', detail: 'Drop multiple Scopus exports together to merge unioned columns and deduplicate by DOI, EID, or Title+Year.' },
      { title: 'Inline Editing, Custom Columns & Bulk Fill', detail: 'Double-click any cell to edit, add department/campus columns, or fill missing dc.rights / dc.publisher values across all rows.' },
      { title: 'DSpace Pre-Import QA Audit', detail: 'Flags missing dc.title, invalid years ("In press"), >32K Excel-breaking cells, and retracted papers before import.' },
      { title: 'Year Range Filter & Excel (.xlsx) Export', detail: 'Filter by From–To year and export matching rows as DSpace CSV or text-safe Excel (.xlsx).' },
    ],
    proTip:
      'For direct DSpace upload, export CSV with UTF-8 without BOM. For sharing with faculty or Deans, export .xlsx so DOIs and ISSNs stay clean.',
  },
  {
    id: 'wos',
    name: 'WoS → DSpace Dublin Core',
    tagline:
      'Convert Web of Science exports (.xls, .xlsx, tab-delimited .txt, .tsv, .csv) into DSpace Dublin Core CSV or Excel.',
    bestFor:
      'Converting Web of Science Core Collection exports (including legacy .xls and tab-delimited .txt files) into DSpace bulk-import CSV, preserving ISSN + eISSN and WoS Accession Numbers (UT), and merging multiple 1,000-row WoS exports.',
    inputs: ['.xls', '.xlsx', '.txt (WoS tab-delimited)', '.tsv', '.csv (multi-file merge)'],
    outputs: ['DSpace Dublin Core .csv (Best for DSpace)', 'Formatted .xlsx (Reports)', 'Open in MARC21 Workbench'],
    quickSteps: [
      'Drop one or more Web of Science export files (.xls, .xlsx, .txt) — multiple files merge cleanly.',
      'Choose the target field for WoS Accession Number (UT / WOS:...) such as dc.identifier.other.',
      'Inspect and inline-edit rows in Data Grid, audit issues in QA, merge duplicates in Duplicates, and customize fields in Columns.',
      'Export as DSpace CSV (UTF-8 without BOM), formatted Excel (.xlsx), or open in MARC21 Workbench.',
    ],
    keyFeatures: [
      { title: 'Full WoS Tag Crosswalk', detail: 'Cleanly maps TI, AU/AF, PY, SO, VL, IS, BP–EP, DI, SN (ISSN), EI (eISSN), UT, AB, DE/ID keywords, and DT types.' },
      { title: 'Legacy .xls & Tab-Delimited .txt Support', detail: 'Reads WoS Excel 97–2003 (.xls) and UTF-8/UTF-16 tab-delimited exports without manual re-saving.' },
      { title: 'Full Editing, QA & Enrichment Parity', detail: 'Includes inline editing, custom columns, bulk fill, QA tab, retracted-paper removal, and year-filtered exports.' },
    ],
    proTip:
      'Since Web of Science caps exports at 1,000 rows per file, export batches (1–1000, 1001–2000, etc.) and drop them all here together for 1-click merge & deduplication.',
  },
  {
    id: 'delimited',
    name: 'Excel/CSV → MARC21 Field Mapper',
    tagline:
      'Convert any regular Excel/CSV booklist (plain columns like Title, Author, ISBN, Publisher, Price, Barcode — WITHOUT MARC tags) into Koha-ready MARC21.',
    bestFor:
      'Plain Excel spreadsheets, vendor booklists, purchase invoices, or accession registers that have ordinary column names (Title, Author, ISBN, Publisher, Year, Barcode, URL) instead of MARC tags — visually map columns and build Koha-ready .mrc / .mrk / .xml records.',
    inputs: ['.xlsx', '.xls', '.csv', '.tsv', '.txt (multi-file merge supported)'],
    outputs: ['.mrc (Best for Koha)', '.mrk', '.xml (MARCXML)', '.zip (Koha Split)', 'Open in MARC21 Workbench'],
    quickSteps: [
      'Upload one or multiple Excel/CSV spreadsheets (or click Load Sample to try a sample vendor sheet).',
      'Check auto-mapped MARC tags in Column → MARC Map, OR apply a built-in/saved Mapping Template (Koha Accession Register, Vendor eBook List, Print Purchase Invoice).',
      'Enter ; in Split by for multi-value cells (like multiple subjects), and map repeated item columns left-to-right for multiple 952 copies (#1, #2 badges appear live).',
      'Open Live .mrk Preview to verify output, filter by search/year, or click Edit Values on any record to fix typos inline.',
      'Configure Koha 942$c, Default Koha 952 Holdings (with Zero-Pad & extra subfields), optional ISBN enrichment, and Deduplicate/Merge 952.',
      'Export .mrc directly for Koha, Split into .zip chunks, OR click Open in MARC21 Workbench for full Breaker & batch tools.',
    ],
    keyFeatures: [
      { title: 'Saved Mapping Templates + JSON Share', detail: '3 built-in library templates plus save/load/export/import your own recurring vendor spreadsheet layouts.' },
      { title: 'Multi-Copy 952 Grouping (#1, #2…)', detail: 'Automatically groups repeated 952$a..$z columns on the same row into separate Koha =952 item fields.' },
      { title: 'Auto Leader, 008, RDA, 245 Ind2 & Default Koha 952', detail: 'Builds valid Koha-ready MARC21 automatically with unpadded or padded barcodes, extra subfields ($z/$8/$d), and Split (.zip) export.' },
      { title: 'Inline Row Value Editing', detail: 'Fix spelling or price errors directly inside Live .mrk Preview without returning to Excel.' },
    ],
    proTip:
      'If your Excel/CSV already uses MARC tag headers (LDR, 020$a, 245$a, 952$a), open it directly in MARC21 Workbench for instant 1-click conversion. Use Excel/CSV → MARC for regular spreadsheets with human column names!',
  },
  {
    id: 'citations',
    name: 'BibTeX / RIS → DSpace & MARC21',
    tagline:
      'Convert Zotero, Mendeley, Google Scholar, or IEEE reference files (.bib / .ris) — or fetch papers live by DOI, ORCID, Faculty Name, or Institution — into DSpace CSV/Excel or MARC21.',
    bestFor:
      'Converting .bib and .ris citation files (even mixed together) into DSpace CSV/Excel or MARC21 (.mrc/.mrk/.xml), OR harvesting faculty/university research outputs live without needing any export file.',
    inputs: ['.bib (BibTeX)', '.ris (RIS)', 'Mixed .bib + .ris merge', 'Live Fetch (DOIs / URLs / PMIDs / arXiv / ORCID / Faculty Name / Institution)'],
    outputs: ['DSpace .csv (UTF-8 No BOM)', 'DSpace Excel (.xlsx)', 'MARC21 .mrc / .mrk / .xml', 'Open in MARC21 Workbench'],
    quickSteps: [
      'Upload one or multiple .bib / .ris files, OR use Live Fetch (paste DOIs/PMIDs/arXiv IDs, Faculty ORCID, verified Faculty Name + Institute, or Institution + Year Range).',
      'Inspect and inline-edit records in DSpace Preview, or switch Output Target to MARC21 (.mrc/.mrk/.xml) to auto-switch into MARC preview.',
      'Audit quality in QA, merge duplicates in Duplicates, customize fields in Columns, and optionally enrich missing abstracts/OA links (syncs to both DSpace & MARC21!).',
      'Export full records or a Year Range subset as DSpace CSV, Excel (.xlsx), or MARC21, or click Open in MARC21 Workbench.',
    ],
    keyFeatures: [
      { title: 'Mixed .bib + .ris Multi-File Merge & LaTeX Decoder', detail: 'Combines Zotero .bib and Mendeley .ris files into one clean list and automatically decodes LaTeX accents into UTF-8.' },
      { title: 'Live Fetch Without a File', detail: 'Fetch publications by DOI list, ORCID iD, 2-step Verified Faculty Name picker, or Institution + Year Range (up to 1,000+ with Load More).' },
      { title: 'Synced Dual Output (DSpace + MARC21)', detail: 'Inline edits, deletions, and enrichments apply identically across both DSpace CSV/Excel and MARC21 exports.' },
    ],
    proTip:
      'When fetching by Faculty Name, enter your university name in the Institution box so you can verify the exact researcher profile before downloading papers.',
  },
];

export const IMPORTANT_FOR_KOHA: GuideChecklistItem[] = [
  {
    id: 'koha-bulk-format',
    title: 'Best Format for Koha Bulk Upload: .mrc (ISO 2709 Binary · UTF-8)',
    badge: 'Format Rule',
    summary: 'Always export .mrc (MARC21 Binary) for Koha → Cataloging → Stage MARC Records for Import.',
    points: [
      'Koha Staging natively ingests .mrc (ISO 2709) fastest and most reliably. MARCXML (.xml) also works for small files, but .mrk, .csv, and .xlsx CANNOT be uploaded directly into Koha — convert them to .mrc first.',
      'For large catalogs (2,000 to 50,000 records), use Export → Split File (.zip) with 500 or 1,000 records per .mrc part so Koha staging and background indexing never time out.',
      'Verify Character Encoding in Koha Staging is set to UTF-8 and Leader position 9 is "a" (use Quick Fixes → Normalize Leader).',
    ],
  },
  {
    id: 'koha-mandatory-tags',
    title: 'Mandatory & Recommended Tags Checklist Before Koha Import',
    badge: 'Validation',
    summary: 'Enable "Koha Framework Checks" in MARC21 Workbench → Validation to verify every record automatically.',
    points: [
      'LDR (24 chars, pos 9 = "a"): Required for valid UTF-8 encoding in Koha.',
      '008 (40 chars): Powers Koha OPAC search facets (Publication Year, Language, Online vs Print filter).',
      '245 (Title Statement): Required by Koha; set Ind2 non-filing count ("The " = 4, "A " = 2) for clean alphabetical title sorting.',
      '942$c (Biblio Item Type): Controls the biblio-level item type icon and OPAC type filter (e.g. BK, EBK, OAEBK).',
      '952$a, 952$b, 952$y: Required for Koha to create item holdings — branch codes and item types MUST match your Koha Administration → Libraries & Item Types codes EXACTLY (case-sensitive!).',
    ],
    exampleLabel: 'Koha-Ready Record Essentials',
    exampleCode: [
      '=LDR  00480nam a2200169 i 4500',
      '=008  261230s2025\\\\ii\\\\\\\\\\\\001\\0\\eng\\d',
      '=245  14$aThe Handbook of Library Automation /$cby A. Sharma.',
      '=942  \\\\$cBK',
      '=952  \\\\$aIITH$bIITH$cGEN$o025.3$pIITH-1001$yBK',
    ].join('\n'),
    isMarcExample: true,
  },
  {
    id: 'koha-barcodes-multi',
    title: 'Koha 952 Barcodes ($p), Zero-Padding & Multi-Copy Biblios',
    badge: '952 Holdings',
    summary: 'Avoid Koha’s #1 import rejection cause: duplicate 952$p barcodes or duplicate 952 fields.',
    points: [
      'Unique Barcode Rule: Koha rejects any item whose 952$p barcode already exists in the batch or in Koha. Always check the Holdings (952) tab for "Duplicate $p" collisions before exporting!',
      'Control Zero-Padding: In Koha 952 Holdings Builder, set Zero-Pad to "None (1, 2, 3)" for unpadded barcodes (e.g. ACC1 or 10001), or choose 3 / 4 / 5 / 6 digits only if your library uses leading zeros.',
      'Existing 952 Missing Barcodes: Switch Action Mode to "Fill Missing" (or click "Fill Missing $p Only") — it fills blank $p barcodes inside existing 952 items without creating duplicate 952 tags!',
      'Multiple Copies of 1 Book: 1 bibliographic title with 3 physical copies = 1 record with 3 separate =952 lines (distinct $p barcodes and optional $t1, $t2, $t3 copy numbers). Check the bottom status bar (e.g. "794 bibs · 1,142 items") and Holdings tab to verify counts.',
      'Consolidating Duplicate Vendor Rows: If a spreadsheet has 3 rows for the same ISBN (one per copy), use Duplicates → Strategy: "Merge 952 Holdings" to combine all 3 copies onto 1 Koha biblio automatically!',
    ],
  },
  {
    id: 'koha-ebooks-proxy',
    title: 'Koha eBook Imports (856$u, EZproxy, Cover Images & Open Access)',
    badge: 'eBooks',
    summary: 'Make vendor eBooks (OUP, Springer, Cambridge, Wiley) work cleanly in Koha OPAC.',
    points: [
      'Set 856 indicators to 40 (HTTP/HTTPS + Full electronic resource) and optionally prepend your campus EZproxy prefix via Batch Tools → Proxy URL Builder.',
      'Tag Open Access eBooks with 506 0\\$aOpen access and 540 Creative Commons license, and set 942$c / 952$y to your OA item type (e.g. OAEBK).',
      'Use Library Defaults (inside Task Presets) to store your Branch, Shelving Location, Item Types (BK/EBK/OAEBK), and EZproxy URL once so every Koha preset uses your institute’s exact codes.',
      'Export the Holdings (952) Register as .xlsx anytime for stock verification or accession register audits.',
    ],
  },
];

export const IMPORTANT_FOR_DSPACE: GuideChecklistItem[] = [
  {
    id: 'dspace-bulk-format',
    title: 'Best Format for DSpace Bulk Import: .csv (UTF-8 without BOM)',
    badge: 'Format Rule',
    summary: 'DSpace 5, 6, 7, and 8 require UTF-8 CSV without BOM for Batch Metadata Editing (Web UI or CLI).',
    points: [
      'Always pick CSV Encoding = "UTF-8 without BOM" when importing into DSpace. A BOM byte at the start of the file can make DSpace misread the first "id" column header and reject the import.',
      'Excel (.xlsx) export is provided for NAAC/NIRF/Dean reporting and review — do NOT upload .xlsx directly into DSpace metadata-import; export CSV (UTF-8 without BOM) for DSpace.',
      'CLI import command: dspace metadata-import -f "your_file_dublin_core.csv" -e admin@yourdomain.edu (add -s for silent/non-interactive mode after testing!).',
    ],
    exampleLabel: 'DSpace CLI Command & CSV Structure',
    exampleCode: [
      'dspace metadata-import -f "scopus_2025_dublin_core.csv" -e admin@yourdomain.edu',
      '',
      'id,collection,dc.title,dc.contributor.author,dc.date.issued,dc.identifier.doi',
      '+,123456789/42,"Quantum Machine Learning","Sharma, A.||Patel, R.",2025,10.1000/qml-25',
    ].join('\n'),
  },
  {
    id: 'dspace-id-collection',
    title: 'Understanding id (+), collection Handle, and || Multi-Value Delimiter',
    badge: 'Schema Rules',
    summary: 'Three special DSpace syntax rules every repository manager must check before uploading.',
    points: [
      'id = "+": Tells DSpace to create a brand-new repository item for every row. (Existing numeric IDs are only used when updating items already exported from DSpace.)',
      'collection column: Your DSpace Collection Handle (e.g. 123456789/42). It is optional while working in this app (you can preview, edit, enrich, and export with it blank), and you can fill it anytime before DSpace upload.',
      'Double pipe "||" separator: DSpace splits multi-value fields like dc.contributor.author and dc.subject using || (never single commas or semicolons). All our modules format || automatically.',
    ],
  },
  {
    id: 'dspace-qa-retraction',
    title: 'Pre-Import QA Checks, Retracted Papers & Custom Institutional Fields',
    badge: 'Quality & Rights',
    summary: 'Prevent DSpace import failures, copyright mistakes, and retracted papers entering your repository.',
    points: [
      'Always inspect the QA tab before exporting: fix missing dc.title, invalid dc.date.issued values (like "In press" or "Early Access"), and cells exceeding 32,767 characters.',
      'Use Columns tab to uncheck unwanted columns (e.g. internal/provenance columns), add custom constant columns (like dc.contributor.department = CSE), or Bulk Fill blank dc.rights / dc.language.iso cells.',
      'Run Open APIs Enrichment to pull missing abstracts, legal Open Access status, exact Creative Commons license URIs (dc.rights.uri), and CrossRef Retraction Alerts — then remove any retracted papers in 1 click!',
    ],
  },
  {
    id: 'dspace-merge-year',
    title: 'Bypassing Scopus (2,000) & WoS (1,000) Export Caps + Year Reports',
    badge: 'Bulk Workflow',
    summary: 'Combine multi-year or multi-database exports into one clean deduplicated DSpace CSV.',
    points: [
      'Drop multiple Scopus CSVs, multiple WoS .xls/.txt files, or mixed .bib + .ris files at once (or click "+ Add Files") — they auto-merge into one dataset.',
      'Open the Duplicates tab and pick Strategy = "Merge Best Fields" (keeps the richest abstract while combining subjects/DOIs from duplicate rows!).',
      'Use the Year Range filter (From – To, e.g. 2024–2026) in Data Grid to export exact annual subsets for NAAC, NIRF, or annual library reports.',
    ],
  },
];

export const IMPORTANT_FOR_MARC_FORMATS: GuideChecklistItem[] = [
  {
    id: 'marc-vice-versa',
    title: 'Vice-Versa Format Conversion Guide (When to Use Which Module)',
    badge: 'Conversion Map',
    summary: 'Choosing the right starting module saves hours of manual mapping.',
    points: [
      'Have .mrc, .mrk, MARCXML (.xml), OR an Excel/CSV that ALREADY has MARC tag headers (LDR, 020$a, 100$a, 245$a, 952$a)? → Open in MARC21 Workbench to convert vice versa into any MARC or spreadsheet format.',
      'Have a plain Excel/CSV booklist WITHOUT MARC tags (columns like Title, Author, ISBN, Publisher, Year, Price, Barcode, URL)? → Open in Excel/CSV → MARC Field Mapper to visually map columns into .mrc / .mrk / .xml.',
      'Have Scopus, Web of Science, or BibTeX/RIS research citations? → Use their dedicated modules to export DSpace CSV/Excel OR click "Open in MARC21 Workbench" for advanced MARC21 editing.',
    ],
  },
  {
    id: 'marc-lossless-roundtrip',
    title: 'Lossless CSV / Excel ↔ MARC21 Round-Trip (Keep Indicators & Multi-Copy 952s)',
    badge: 'Round-Trip',
    summary: 'If you export MARC to Excel/CSV to edit in bulk and convert back to .mrc later, enable these two options.',
    points: [
      'Check "Preserve indicators (245$ind)" in MARC21 Workbench → Export so 245 non-filing indicators, 856 40, and 650 \\0 are preserved when re-importing back to .mrc.',
      'Check "Split repeated fields into separate columns (952 #1, #2…)" so multiple item copies export into separate column blocks instead of joining with " | " in one cell — re-importing recreates every =952 item cleanly!',
      'Always prefer .xlsx (Excel) over plain .csv when editing in Microsoft Excel so 13-digit ISBNs never turn into 9.78E+12 and leading-zero barcodes (000123) never turn into 123.',
    ],
  },
  {
    id: 'marc-encodings-rule',
    title: 'Character Encodings: UTF-8 BOM vs No-BOM vs Windows-1252 vs MARC-8',
    badge: 'Encodings',
    summary: 'Prevent garbled accents (mojibake like Ã© or â€“) across Excel, Koha, and DSpace.',
    points: [
      'MARC21 (.mrc / .mrk / .xml): Always use UTF-8 (Leader pos 9 = "a"). Legacy 1990s MARC-8 ANSEL and Latin-1 .mrc files are automatically decoded to UTF-8 on upload.',
      'CSV for Microsoft Excel (Windows): Use UTF-8 with BOM (or export .xlsx) so international accents and Hindi/Unicode text open cleanly on double-click.',
      'CSV for DSpace CLI, Koha, Linux, Python, R: Use UTF-8 without BOM.',
      'Legacy Windows / ERP / SQL tools: Use Windows-1252 (ANSI) or ASCII transliteration.',
    ],
  },
];

export const GUIDE_FORMATS: GuideFormatItem[] = [
  {
    id: 'marc21',
    name: 'MARC21 Bibliographic & Holdings',
    standard: 'ISO 2709 / Library of Congress MARC 21',
    summary:
      'International machine-readable cataloging standard used by Koha, Alma, Symphony, WorldCat, and Library of Congress. Every record has a 24-character Leader, control fields (001–009), and variable data fields (010–999) with two indicators and $-prefixed subfields.',
    structurePoints: [
      'Leader (=LDR): Exactly 24 characters. Position 9 = "a" means UTF-8 Unicode (required for Koha); position 18 = "i" marks ISBD/RDA punctuation.',
      'Control Fields (001–009): No indicators and no subfields. 008 is a 40-character fixed field storing publication year (pos 7–10), online form "o" (pos 23), and language code "eng" (pos 35–37).',
      'Data Fields (010–999): Have 2 single-character indicators (blank shown as \\ in .mrk) plus one or more subfields like $a, $b, $c, $u.',
      'Non-Filing Indicator (245 Ind2): Counts leading article + space ("The " = 4, "An " = 3, "A " = 2) so OPAC alphabetical sorting skips articles.',
    ],
    exampleLabel: 'Standard RDA + Koha MARC21 (.mrk)',
    exampleCode: [
      '=LDR  00520nam a2200181 i 4500',
      '=001  OUP-0001',
      '=008  261230s2024\\\\nyu\\\\\\o\\\\\\001\\0\\eng\\d',
      '=020  \\\\$a9780190050108$cRs. 1250.00',
      '=082  04$a966.9$223',
      '=100  1\\$aFalola, Toyin,$eeditor.',
      '=245  04$aThe Oxford handbook of Nigerian history /$cedited by Toyin Falola.',
      '=264  \\1$aNew York :$bOxford University Press,$c2024.',
      '=336  \\\\$atext$btxt$2rdacontent',
      '=337  \\\\$acomputer$bc$2rdamedia',
      '=338  \\\\$aonline resource$bcr$2rdacarrier',
      '=650  \\0$aHistory$zNigeria.',
      '=856  40$uhttps://academic.oup.com/book/42619',
      '=942  \\\\$cEBK',
      '=952  \\\\$aIITH$bIITH$cGEN$o966.9$pIITH-0001$yEBK',
    ].join('\n'),
    whenToUse: 'Use MARC21 (.mrc or .xml) whenever importing books, eBooks, theses, or journals into Koha, Alma, FOLIO, or LibSys.',
  },
  {
    id: 'dublin-core',
    name: 'DSpace Qualified Dublin Core CSV',
    standard: 'Dublin Core (DCMI) · DSpace Batch Metadata Editing',
    summary:
      'Flat tabular metadata schema used by DSpace 5/6/7/8 institutional repositories for bulk-importing articles, theses, conference papers, and datasets via Web UI or CLI (dspace metadata-import).',
    structurePoints: [
      'id column: Always "+" for brand-new items (or existing numeric item ID when updating existing DSpace items).',
      'collection column: Target DSpace Collection Handle (e.g. 123456789/42). Optional here — fill before uploading into DSpace.',
      'Multi-value separator: Double pipe || separates multiple authors or subjects inside one cell (e.g. Sharma, Ananya||Patel, Rohan).',
      'Qualified headers: dc.element.qualifier such as dc.title, dc.contributor.author, dc.date.issued, dc.identifier.doi, dc.description.abstract, dc.rights.uri.',
    ],
    exampleLabel: 'DSpace Metadata Import CSV',
    exampleCode: [
      'id,collection,dc.title,dc.contributor.author,dc.date.issued,dc.identifier.doi,dc.subject',
      '+,123456789/42,"Quantum Computing Basics","Sharma, Ananya||Patel, Rohan",2025,10.1000/qc-2025,"Quantum Computing||Algorithms"',
    ].join('\n'),
    whenToUse: 'Use DSpace Dublin Core CSV (UTF-8 without BOM) for importing faculty research outputs from Scopus, Web of Science, BibTeX, RIS, or ORCID into DSpace.',
  },
  {
    id: 'koha-952',
    name: 'Koha Holdings & Item Schema (942 & 952)',
    standard: 'Koha ILS MARC21 Framework',
    summary:
      'Koha reads biblio-level item type from tag 942$c and creates one physical or electronic item copy for every repeatable 952 field attached to the record.',
    structurePoints: [
      'Required Koha 952 subfields: $a (Home branch code), $b (Holding branch code), and $y (Koha item type code like BK, EBK, OAEBK) — all must match your Koha Administration codes exactly.',
      'Unique Barcode ($p): Koha enforces uniqueness across the entire catalog — duplicate $p barcodes cause staging rejection.',
      'Multi-Copy Biblios: One book title (= 1 Bib record) with 3 physical copies must have 3 separate =952 lines with distinct $p barcodes and optional $t1, $t2, $t3 copy numbers.',
      'Rich Subfields: $c Shelving location, $o Full call number, $8 Collection code (CCODE), $d Date acquired (YYYY-MM-DD), $e Vendor/Source, $g Purchase price, $u Item URL, $z Public note.',
    ],
    exampleLabel: '1 Bib Record with 2 Physical Copies in Koha',
    exampleCode: [
      '=942  \\\\$cBK',
      '=952  \\\\$aIITH$bIITH$cGEN$d2026-12-30$eOxford Press$g950.00$oQA76.76$pIITH-1001$t1$yBK$zMain Copy',
      '=952  \\\\$aIITH$bIITH$cREF$d2026-12-30$eOxford Press$g950.00$oQA76.76$pIITH-1002$t2$yREF$zReference Only',
    ].join('\n'),
    whenToUse: 'Use Koha 952 Holdings Builder in MARC21 Workbench (or Default Koha 952 in Excel/CSV → MARC) before staging .mrc files in Koha.',
  },
  {
    id: 'csv-encodings',
    name: 'CSV Character Encodings (BOM vs No-BOM vs ANSI)',
    standard: 'UTF-8 / Windows-1252 / ASCII',
    summary:
      'Choosing the right CSV encoding prevents broken Hindi/European accents (mojibake like Ã© instead of é) and prevents dspace metadata-import header errors.',
    structurePoints: [
      'UTF-8 with BOM (Best for Microsoft Excel): Adds EF BB BF bytes at file start so double-clicking in Excel displays accents (García, Müller, Hindi/Unicode) cleanly.',
      'UTF-8 without BOM (Best for DSpace, Koha, Linux, Python): Standard clean UTF-8 with no BOM bytes — avoids DSpace misreading the first "id" column header.',
      'Windows-1252 (ANSI): Legacy Western European single-byte encoding for older Windows/Access/SQL tools.',
      'ASCII (Safe transliteration): Strips/transliterates accents to pure 7-bit ASCII for strict legacy systems.',
    ],
    exampleLabel: 'Quick Selection Rule',
    exampleCode: [
      'Opening directly in Microsoft Excel?   → UTF-8 with BOM  (or export .xlsx!)',
      'Importing into DSpace CLI / Koha?      → UTF-8 without BOM',
      'Legacy Windows / ERP / SQL import?     → Windows-1252 (ANSI)',
    ].join('\n'),
    whenToUse: 'Whenever exporting CSV from MARC21 Workbench, Scopus, WoS, or BibTeX/RIS — pick the encoding matching your destination software.',
  },
];

export const GUIDE_FILE_TYPES: GuideFileTypeItem[] = [
  {
    ext: '.mrc',
    name: 'MARC21 Binary (ISO 2709)',
    kind: 'MARC',
    nature: 'Binary',
    supportedIn: ['MARC21 Workbench', 'Excel/CSV → MARC (export)', 'BibTeX / RIS (export)'],
    direction: 'Import & Export',
    description: 'Compact binary record format with byte-offset directory. Official bulk-upload format for Koha, Alma, Symphony, and OCLC.',
    encodingNote: 'Supports UTF-8 (Leader pos 9 = "a") and automatically decodes legacy MARC-8 ANSEL / Latin-1.',
    pitfall: 'Never edit and save .mrc in Notepad — it breaks byte lengths! Always edit in MARC21 Workbench or convert to .mrk.',
  },
  {
    ext: '.mrk',
    name: 'MarcEdit Mnemonic Text',
    kind: 'MARC',
    nature: 'Plain Text',
    supportedIn: ['MARC21 Workbench', 'Excel/CSV → MARC (export)', 'BibTeX / RIS (export)'],
    direction: 'Import & Export',
    description: 'Human-readable plain-text MARC format (=245  04$aThe book) separated by blank lines. Best for visual review, diffs, and bulk text edits.',
    encodingNote: 'UTF-8 plain text; blank indicator represented as backslash \\.',
    pitfall: 'Cannot be uploaded directly into Koha Staging — convert .mrk → .mrc before Koha import.',
  },
  {
    ext: '.xml',
    name: 'Library of Congress MARCXML',
    kind: 'MARC',
    nature: 'XML',
    supportedIn: ['MARC21 Workbench', 'Excel/CSV → MARC (export)', 'BibTeX / RIS (export)'],
    direction: 'Import & Export',
    description: 'XML representation of MARC21 (<collection><record><datafield tag="245">...). Standard for LoC SRU, OAI-PMH, and XML pipelines.',
    encodingNote: 'UTF-8 XML with automatic entity escaping (&amp;, &lt;).',
    pitfall: 'Much larger file size than .mrc — for 10,000+ records, .mrc is much faster for Koha staging.',
  },
  {
    ext: '.csv',
    name: 'Comma-Separated Values',
    kind: 'Spreadsheet',
    nature: 'Plain Text',
    supportedIn: ['MARC21 Workbench', 'Scopus', 'WoS', 'Excel/CSV → MARC', 'BibTeX / RIS (export)'],
    direction: 'Import & Export',
    description: 'Universal tabular format used for DSpace bulk metadata import, Scopus exports, MARC-tagged spreadsheets, QA reports, and Holdings Registers.',
    encodingNote: '4 export encoding choices (UTF-8 BOM, UTF-8 No-BOM, Windows-1252, ASCII); auto-detects BOM & delimiter on import.',
    pitfall: 'Opening raw CSV in Excel can turn 13-digit ISBNs into 9.78E+12 and strip leading zeros from barcodes (000123 → 123). Use .xlsx for Excel viewing!',
  },
  {
    ext: '.xlsx',
    name: 'Microsoft Excel Workbook (Modern)',
    kind: 'Spreadsheet',
    nature: 'ZIP / Office',
    supportedIn: ['MARC21 Workbench', 'Scopus', 'WoS', 'Excel/CSV → MARC', 'BibTeX / RIS (export)'],
    direction: 'Import & Export',
    description: 'Formatted Excel workbook with styled headers and text-locked (@) cells so ISBNs, DOIs, ISSNs, and leading-zero barcodes never corrupt.',
    encodingNote: 'Native Unicode UTF-8 inside OpenXML; server cap up to 20,000 rows per .xlsx (use CSV for 20,001–50,000 rows).',
    pitfall: 'Only the first worksheet is parsed on import; keep column headers in Row 1.',
  },
  {
    ext: '.xls',
    name: 'Microsoft Excel 97–2003 (Legacy)',
    kind: 'Spreadsheet',
    nature: 'Binary',
    supportedIn: ['MARC21 Workbench', 'Scopus', 'WoS', 'Excel/CSV → MARC'],
    direction: 'Import Only',
    description: 'Classic binary Excel format commonly exported by Web of Science and older library vendors.',
    encodingNote: 'Parsed cleanly via SheetJS; outputs export in modern .xlsx or .csv.',
    pitfall: 'Excel 97–2003 has a 65,536-row format limit; prefer .xlsx or .csv for exports.',
  },
  {
    ext: '.tsv / .txt',
    name: 'Tab-Delimited Text (WoS / Vendor)',
    kind: 'Spreadsheet',
    nature: 'Plain Text',
    supportedIn: ['Scopus', 'WoS', 'Excel/CSV → MARC', 'BibTeX / RIS'],
    direction: 'Import Only',
    description: 'Tab-separated exports (especially Web of Science Core Collection "Tab delimited file" exports) or plain-text RIS/BibTeX dumps saved as .txt.',
    encodingNote: 'Automatically detects tab delimiter and UTF-8/UTF-16 BOM.',
    pitfall: 'Export as "Full Record" in Web of Science so abstracts, DOIs, and ISSNs are included.',
  },
  {
    ext: '.bib',
    name: 'BibTeX Reference File',
    kind: 'Citation',
    nature: 'Plain Text',
    supportedIn: ['BibTeX / RIS'],
    direction: 'Import Only',
    description: 'Academic bibliography format (@article{key, title={...}, author={...}}) exported by Google Scholar, IEEE Xplore, ACM, Zotero, and Overleaf.',
    encodingNote: 'Automatically decodes LaTeX diacritics into clean UTF-8.',
    pitfall: 'Some Google Scholar BibTeX exports omit abstracts and DOIs — use Enrichment right after upload to fill them!',
  },
  {
    ext: '.ris',
    name: 'Research Information Systems (RIS)',
    kind: 'Citation',
    nature: 'Plain Text',
    supportedIn: ['BibTeX / RIS'],
    direction: 'Import Only',
    description: 'Tagged citation format (TY  - JOUR, TI  - ..., AU  - ..., ER  -) exported by Mendeley, EndNote, Zotero, ScienceDirect, and PubMed.',
    encodingNote: 'UTF-8; can be mixed with .bib files in Multi-File Upload — backend merges them cleanly.',
    pitfall: 'Each record must end with an "ER  -" terminator line.',
  },
  {
    ext: '.zip',
    name: 'Compressed Batch / Split Archive',
    kind: 'Archive',
    nature: 'ZIP / Office',
    supportedIn: ['MARC21 Workbench (export)', 'Excel/CSV → MARC (export)'],
    direction: 'Export Only',
    description: 'Packages Split files (e.g. 500 or 1,000 MARC records per .mrc part for safe Koha staging) or multi-file Individual batch conversions.',
    encodingNote: 'Includes a split-report.json manifest listing record ranges per file part.',
    pitfall: 'Unzip the .zip archive first and upload the individual .mrc files into Koha.',
  },
];

export const MARC_TAG_GROUPS: { id: 'all' | MarcTagGroup; label: string; range: string }[] = [
  { id: 'all', label: 'All Tags', range: 'LDR–9XX' },
  { id: 'control', label: 'Leader & Control', range: 'LDR, 001–008' },
  { id: 'numbers', label: 'IDs & Call Numbers', range: '010–090' },
  { id: 'main', label: 'Main Entry (Author)', range: '100–111' },
  { id: 'title', label: 'Title, Edition & Imprint', range: '245–264' },
  { id: 'physical', label: 'Physical & RDA', range: '300–338' },
  { id: 'series', label: 'Series Statements', range: '490, 830' },
  { id: 'notes', label: 'Notes, TOC & Abstract', range: '500–588' },
  { id: 'subjects', label: 'Subject Headings', range: '600–655' },
  { id: 'added', label: 'Added Entries & Links', range: '700–776' },
  { id: 'electronic', label: 'Electronic / URL', range: '852, 856' },
  { id: 'koha', label: 'Koha Local Holdings', range: '942, 952' },
];

export const GUIDE_MARC_TAGS: GuideMarcTag[] = [
  {
    tag: 'LDR',
    name: 'Leader (Fixed 24-Character Record Header)',
    group: 'control',
    repeatable: false,
    importance: 'Mandatory',
    summary: 'Fixed 24-character header at the start of every MARC21 record defining byte length, record status, material type, bibliographic level, UTF-8 encoding, and RDA/ISBD rules. Text .mrk files use 00000 placeholders that auto-calculate when compiled to binary .mrc.',
    ind1: 'None (fixed 24-char control block)',
    ind2: 'None (fixed 24-char control block)',
    subfields: [
      { code: 'pos 00–04', meaning: 'Record length in bytes (e.g. 00520 in binary .mrc; 00000 placeholder in .mrk auto-computed on .mrc export)' },
      { code: 'pos 05', meaning: 'Record status: n = New, c = Corrected/revised (WorldCat/LoC), d = Deleted, p = Prepublication (CIP)' },
      { code: 'pos 06', meaning: 'Type of record: a = Language material (print books & textual eBooks!), m = Computer file/dataset/software, t = Thesis/manuscript, g = Video/DVD, i = Audiobook, e = Map' },
      { code: 'pos 07', meaning: 'Bibliographic level: m = Monograph (book/eBook), s = Serial (journal), a = Component part (chapter/article), i = Integrating (website/database), c = Collection' },
      { code: 'pos 09', meaning: 'Character coding: a = UCS/Unicode (UTF-8) — REQUIRED by Koha! Blank = legacy MARC-8 (causes garbled accents)' },
      { code: 'pos 12–16', meaning: 'Base address of data in bytes (e.g. 00181 in .mrc; 00000 placeholder in .mrk auto-computed on .mrc export)' },
      { code: 'pos 17', meaning: 'Encoding level: blank = Full cataloging, 4 = Core, 7 = Minimal vendor stub, 8 = Prepublication (CIP)' },
      { code: 'pos 18', meaning: 'Descriptive cataloging form: i = ISBD/Modern RDA (recommended), a = AACR2 (legacy), blank = Non-ISBD' },
      { code: 'pos 20–23', meaning: 'Entry map: always fixed as 4500 in MARC21' },
    ],
    example: '=LDR  00000nam a2200000 i 4500',
  },
  {
    tag: '001',
    name: 'Control Number',
    group: 'control',
    repeatable: false,
    importance: 'Recommended',
    summary: 'Unique system identifier assigned by the cataloging agency or eBook vendor (e.g. OUP/Springer ID or OCLC number). Commonly used for record matching and deduplication.',
    ind1: 'None (control field)',
    ind2: 'None (control field)',
    subfields: [{ code: 'value', meaning: 'Unique alphanumeric control identifier string' }],
    example: '=001  EDZ0002719268',
  },
  {
    tag: '003',
    name: 'Control Number Identifier',
    group: 'control',
    repeatable: false,
    importance: 'Optional',
    summary: 'MARC organization code identifying the agency whose control number appears in field 001 (e.g. OCoLC, StDuBDS, DLC).',
    ind1: 'None (control field)',
    ind2: 'None (control field)',
    subfields: [{ code: 'value', meaning: 'MARC agency code' }],
    example: '=003  StDuBDS',
  },
  {
    tag: '005',
    name: 'Date and Time of Latest Transaction',
    group: 'control',
    repeatable: false,
    importance: 'Optional',
    summary: '16-character timestamp (YYYYMMDDHHMMSS.F) recording when the record was last modified.',
    ind1: 'None (control field)',
    ind2: 'None (control field)',
    subfields: [{ code: 'value', meaning: 'YYYYMMDDHHMMSS.F timestamp' }],
    example: '=005  20261230143000.0',
  },
  {
    tag: '006',
    name: 'Fixed-Length Data Elements — Additional Material',
    group: 'control',
    repeatable: true,
    importance: 'Optional',
    summary: '18-character fixed field describing secondary aspects — commonly starts with "m" + "d" for online eBook text.',
    ind1: 'None (control field)',
    ind2: 'None (control field)',
    subfields: [{ code: 'pos 00', meaning: 'm = Computer file / electronic resource' }],
    example: '=006  m|||||o||d||||||||',
  },
  {
    tag: '007',
    name: 'Physical Description Fixed Field',
    group: 'control',
    repeatable: true,
    importance: 'Optional',
    summary: 'Coded physical characteristics. For online eBooks, starts with "cr" (c = electronic resource, r = remote online access).',
    ind1: 'None (control field)',
    ind2: 'None (control field)',
    subfields: [{ code: 'pos 00–01', meaning: 'cr = Electronic resource, remote access (eBook)' }],
    example: '=007  cr\\|||||||||||',
  },
  {
    tag: '008',
    name: 'Fixed-Length Data Elements (40-Character Field)',
    group: 'control',
    repeatable: false,
    importance: 'Koha',
    summary: 'Exact 40-character coded control field (positions 00–39) that powers Koha OPAC search facets: Publication Year, Language, Online vs Print format, Country, Thesis, and Fiction/Non-fiction. Missing or non-40-char 008 breaks Koha search filters.',
    ind1: 'None (fixed 40-char control block)',
    ind2: 'None (fixed 40-char control block)',
    subfields: [
      { code: 'pos 00–05', meaning: 'Date entered on file (YYMMDD, e.g. 261230)' },
      { code: 'pos 06', meaning: 'Type of date: s = single year, c = ongoing serial (Date 2 = 9999), d = ceased, m = multi-year, r = reprint, t = pub + copyright, n = unknown' },
      { code: 'pos 07–10', meaning: 'Date 1 — 4-digit publication year (e.g. 2025). Powers Koha Year filter & sort!' },
      { code: 'pos 11–14', meaning: 'Date 2 — blank for single-year books, 9999 for active journals, or end/original year' },
      { code: 'pos 15–17', meaning: 'Place/Country of publication (3 chars, right-padded: ii  India, nyu New York, enk UK, gw  Germany, xx  Unknown)' },
      { code: 'pos 23', meaning: 'Form of item: blank = Print book, o = Online eBook/eJournal (powers Koha Online facet!), q = CD/DVD' },
      { code: 'pos 24–27', meaning: 'Nature of contents (Books): m = Thesis/dissertation, b = Bibliography, f = Handbook, d = Dictionary' },
      { code: 'pos 29 / 33', meaning: 'Pos 29: Conference (0/1); Pos 33: Literary form (0 = Non-fiction, 1 = Fiction)' },
      { code: 'pos 35–37', meaning: '3-letter ISO 639-2 language code (eng, hin, tel, tam, san, urd, fre, ger, mul). Powers Koha Language filter!' },
      { code: 'pos 39', meaning: 'Cataloging source: d = Local/other library, c = Cooperative (OCLC), blank = National (LoC)' },
    ],
    example: '=008  261230s2025    ii      ob    001 0 eng d',
  },
  {
    tag: '010',
    name: 'Library of Congress Control Number (LCCN)',
    group: 'numbers',
    repeatable: false,
    importance: 'Optional',
    summary: 'Unique bibliographic control number assigned by the Library of Congress.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [{ code: 'a', meaning: 'LC control number' }],
    example: '=010  \\\\$a  2021045123',
  },
  {
    tag: '020',
    name: 'International Standard Book Number (ISBN)',
    group: 'numbers',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Stores ISBN-10 or ISBN-13 (prefer normalized 13-digit ISBN without hyphens in $a), qualifier like (ebook) or (hardback), and optional publisher price in $c.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Valid ISBN-10 or ISBN-13' },
      { code: 'c', meaning: 'Terms of availability / Price (can auto-pull into Koha 952$g!)' },
      { code: 'q', meaning: 'Qualifying information (e.g. hardback, ebook)' },
      { code: 'z', meaning: 'Canceled or invalid ISBN' },
    ],
    example: '=020  \\\\$a9780190050108$q(ebook)$cRs. 1250.00',
  },
  {
    tag: '022',
    name: 'International Standard Serial Number (ISSN)',
    group: 'numbers',
    repeatable: true,
    importance: 'Optional',
    summary: '8-digit identifier (1234-5678) for journals, magazines, and continuing series.',
    ind1: '\\ (No level specified) or 0 (International interest)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'ISSN' },
      { code: 'l', meaning: 'ISSN-L (linking ISSN)' },
    ],
    example: '=022  \\\\$a0099-1333',
  },
  {
    tag: '024',
    name: 'Other Standard Identifier (DOI / Handle / EAN)',
    group: 'numbers',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Standard identifiers other than ISBN/ISSN — most commonly used for DOIs with Ind1 = 7 and $2doi.',
    ind1: '7 = Source specified in $2 (use 7 for DOI); 3 = EAN-13',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Standard number or DOI (e.g. 10.1093/oxfordhb/...)' },
      { code: '2', meaning: 'Source of number (e.g. doi)' },
    ],
    example: '=024  7\\$a10.1093/oxfordhb/9780190050092.001.0001$2doi',
  },
  {
    tag: '035',
    name: 'System Control Number (OCLC / Vendor Cross-Ref)',
    group: 'numbers',
    repeatable: true,
    importance: 'Optional',
    summary: 'Control number from another system prefixed with organization code in parentheses, e.g. (OCoLC)123456789.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [{ code: 'a', meaning: 'System control number with (OrgCode) prefix' }],
    example: '=035  \\\\$a(OCoLC)1303678901',
  },
  {
    tag: '040',
    name: 'Cataloging Source',
    group: 'numbers',
    repeatable: false,
    importance: 'Recommended',
    summary: 'Identifies cataloging agencies, cataloging language ($beng), and rules ($erda for RDA cataloging).',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Original cataloging agency code' },
      { code: 'b', meaning: 'Language of cataloging (e.g. eng)' },
      { code: 'c', meaning: 'Transcribing agency' },
      { code: 'e', meaning: 'Description conventions (rda)' },
    ],
    example: '=040  \\\\$aIITH-KRC$beng$erda$cIITH-KRC',
  },
  {
    tag: '041',
    name: 'Language Code (Multilingual / Translations)',
    group: 'numbers',
    repeatable: true,
    importance: 'Optional',
    summary: 'Used when an item has multiple languages or is a translation (008 only holds one primary language).',
    ind1: '0 = Not a translation; 1 = Includes translation',
    ind2: '\\ (MARC language code)',
    subfields: [
      { code: 'a', meaning: 'Language code of text (repeatable)' },
      { code: 'h', meaning: 'Language code of original work' },
    ],
    example: '=041  1\\$aeng$hfre',
  },
  {
    tag: '050',
    name: 'Library of Congress Call Number (LCC)',
    group: 'numbers',
    repeatable: true,
    importance: 'Recommended',
    summary: 'LC Classification number ($a) and Cutter/item number ($b). Can be auto-copied into Koha 952$o.',
    ind1: '0 = Item in LC; \\ = No info',
    ind2: '0 = Assigned by LC; 4 = Assigned by other library',
    subfields: [
      { code: 'a', meaning: 'Classification number (e.g. QA76.73)' },
      { code: 'b', meaning: 'Item / Cutter number (e.g. .P98 2024)' },
    ],
    example: '=050  \\4$aDT515.57$b.O94 2022',
  },
  {
    tag: '082',
    name: 'Dewey Decimal Classification Number (DDC)',
    group: 'numbers',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Dewey Decimal class number widely used by academic and public libraries. Auto-copied into Koha 952$o when Call Number Source is Auto or 082.',
    ind1: '0 = Full edition; 1 = Abridged edition',
    ind2: '0 = Assigned by LC; 4 = Assigned by local library',
    subfields: [
      { code: 'a', meaning: 'DDC Classification number (e.g. 005.133)' },
      { code: 'b', meaning: 'Item / Book number (optional)' },
      { code: '2', meaning: 'DDC Edition number (e.g. 23)' },
    ],
    example: '=082  04$a966.9$223',
  },
  {
    tag: '090',
    name: 'Locally Assigned Call Number',
    group: 'numbers',
    repeatable: true,
    importance: 'Optional',
    summary: 'Local shelf/call number assigned by the institution when not using official 050 or 082.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Local classification number' },
      { code: 'b', meaning: 'Local Cutter / book number' },
    ],
    example: '=090  \\\\$a005.13$bSHA',
  },
  {
    tag: '100',
    name: 'Main Entry — Personal Name (Primary Author)',
    group: 'main',
    repeatable: false,
    importance: 'Recommended',
    summary: 'Primary personal author (NON-REPEATABLE in MARC21! Co-authors or additional editors MUST go in 700). Format: Surname, Forename.',
    ind1: '1 = Surname first (most common); 0 = Forename only; 3 = Family name',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Personal name (Last, First)' },
      { code: 'd', meaning: 'Dates associated with name (e.g. 1861-1941)' },
      { code: 'e', meaning: 'Relator term (author, editor, translator)' },
      { code: '0', meaning: 'Authority URI (LCNAF / VIAF)' },
      { code: '1', meaning: 'Real World Object URI (Wikidata)' },
    ],
    example: '=100  1\\$aTagore, Rabindranath,$d1861-1941,$eauthor.$0http://id.loc.gov/authorities/names/n80036680',
  },
  {
    tag: '110',
    name: 'Main Entry — Corporate Name',
    group: 'main',
    repeatable: false,
    importance: 'Optional',
    summary: 'Primary corporate body responsible for a work (government report, committee, university, IEEE standards). Non-repeatable; cannot coexist with 100.',
    ind1: '2 = Name in direct order (most common); 1 = Jurisdiction name',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Corporate name or jurisdiction' },
      { code: 'b', meaning: 'Subordinate unit / department' },
    ],
    example: '=110  2\\$aIndian Institute of Technology Hyderabad,$eissuing body.',
  },
  {
    tag: '111',
    name: 'Main Entry — Meeting / Conference Name',
    group: 'main',
    repeatable: false,
    importance: 'Optional',
    summary: 'Conference, symposium, or workshop entered as the main heading for published proceedings.',
    ind1: '2 = Name in direct order',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Meeting name' },
      { code: 'n', meaning: 'Number of conference (e.g. 14th :)' },
      { code: 'd', meaning: 'Date (2025 :)' },
      { code: 'c', meaning: 'Location (Hyderabad, India)' },
    ],
    example: '=111  2\\$aInternational Conference on Digital Libraries$d(2025 :$cNew Delhi, India)',
  },
  {
    tag: '245',
    name: 'Title Statement',
    group: 'title',
    repeatable: false,
    importance: 'Mandatory',
    summary: 'Title proper ($a), subtitle ($b), and statement of responsibility ($c). Required by MARC21 and Koha. Non-filing Ind2 controls alphabetical sorting.',
    ind1: '1 = Title added entry (when 100/110/111 present); 0 = No added entry (no 1XX)',
    ind2: '0–9 = Non-filing chars to skip ("The "=4, "An "=3, "A "=2, no article=0)',
    subfields: [
      { code: 'a', meaning: 'Title proper' },
      { code: 'b', meaning: 'Remainder of title (subtitle)' },
      { code: 'c', meaning: 'Statement of responsibility (by / edited by ...)' },
      { code: 'n', meaning: 'Number of part/section (e.g. Volume 2)' },
      { code: 'p', meaning: 'Name of part/section' },
    ],
    example: '=245  04$aThe Oxford handbook of Nigerian history /$cedited by Toyin Falola and Matthew M. Heaton.',
  },
  {
    tag: '246',
    name: 'Varying Form of Title',
    group: 'title',
    repeatable: true,
    importance: 'Optional',
    summary: 'Alternate title forms (cover title, spine title, shortened title) indexed for OPAC search.',
    ind1: '3 = No note, added entry; 1 = Note + added entry',
    ind2: '0 = Portion of title; 4 = Cover title; \\ = No type specified',
    subfields: [{ code: 'a', meaning: 'Title proper / short title' }],
    example: '=246  30$aHandbook of Nigerian history',
  },
  {
    tag: '250',
    name: 'Edition Statement',
    group: 'title',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Edition information transcribed from the book (e.g. Third edition., 2nd revised ed.).',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Edition statement' },
      { code: 'b', meaning: 'Remainder of edition statement' },
    ],
    example: '=250  \\\\$aFourth edition.',
  },
  {
    tag: '260',
    name: 'Publication, Distribution (AACR2 Legacy Imprint)',
    group: 'title',
    repeatable: true,
    importance: 'Optional',
    summary: 'Older AACR2 publication tag (Place $a, Publisher $b, Date $c). Modern RDA records prefer 264 \\1, though Koha indexes both.',
    ind1: '\\ (Not applicable)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Place of publication' },
      { code: 'b', meaning: 'Name of publisher' },
      { code: 'c', meaning: 'Date of publication' },
    ],
    example: '=260  \\\\$aCambridge :$bCambridge University Press,$c2013.',
  },
  {
    tag: '264',
    name: 'Production, Publication, Distribution, Copyright (RDA)',
    group: 'title',
    repeatable: true,
    importance: 'RDA',
    summary: 'Modern RDA replacement for 260. Indicator 2 distinguishes Publication (1) from Copyright (4).',
    ind1: '\\ (Not applicable) or 3 (Current publisher)',
    ind2: '1 = Publication (most common); 4 = Copyright notice date (©2024)',
    subfields: [
      { code: 'a', meaning: 'Place of publication' },
      { code: 'b', meaning: 'Name of publisher' },
      { code: 'c', meaning: 'Date of publication / copyright' },
    ],
    example: '=264  \\1$aNew York :$bOxford University Press,$c2024.',
  },
  {
    tag: '300',
    name: 'Physical Description',
    group: 'physical',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Extent (pages or "1 online resource"), illustrations ($b), and dimensions ($c).',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Extent (e.g. xii, 779 pages or 1 online resource (420 pages))' },
      { code: 'b', meaning: 'Other physical details (illustrations, charts)' },
      { code: 'c', meaning: 'Dimensions (e.g. 24 cm)' },
    ],
    example: '=300  \\\\$a1 online resource (xii, 779 pages) :$billustrations.',
  },
  {
    tag: '336',
    name: 'Content Type (RDA)',
    group: 'physical',
    repeatable: true,
    importance: 'RDA',
    summary: 'RDA form of communication — "text" ($btxt) for books and eBooks.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Content type term (text, still image, cartographic image)' },
      { code: 'b', meaning: 'Content type code (txt)' },
      { code: '2', meaning: 'Source vocabulary (rdacontent)' },
    ],
    example: '=336  \\\\$atext$btxt$2rdacontent',
  },
  {
    tag: '337',
    name: 'Media Type (RDA)',
    group: 'physical',
    repeatable: true,
    importance: 'RDA',
    summary: 'RDA device required to view the resource — "unmediated" ($bn) for print books, "computer" ($bc) for eBooks.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Media type term (unmediated or computer)' },
      { code: 'b', meaning: 'Media type code (n or c)' },
      { code: '2', meaning: 'Source vocabulary (rdamedia)' },
    ],
    example: '=337  \\\\$acomputer$bc$2rdamedia',
  },
  {
    tag: '338',
    name: 'Carrier Type (RDA)',
    group: 'physical',
    repeatable: true,
    importance: 'RDA',
    summary: 'RDA physical/electronic format — "volume" ($bnc) for print books, "online resource" ($bcr) for eBooks.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Carrier type term (volume or online resource)' },
      { code: 'b', meaning: 'Carrier type code (nc or cr)' },
      { code: '2', meaning: 'Source vocabulary (rdacarrier)' },
    ],
    example: '=338  \\\\$aonline resource$bcr$2rdacarrier',
  },
  {
    tag: '490',
    name: 'Series Statement',
    group: 'series',
    repeatable: true,
    importance: 'Optional',
    summary: 'Transcribed series name ($a) and volume number ($v) as printed on the book. Pair Ind1 = 1 with authorized series heading in 830.',
    ind1: '0 = Series not traced; 1 = Series traced (paired with 830)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Series title' },
      { code: 'v', meaning: 'Volume / sequential number' },
      { code: 'x', meaning: 'Series ISSN' },
    ],
    example: '=490  1\\$aOxford handbooks online ;$vvol. 12',
  },
  {
    tag: '500',
    name: 'General Note',
    group: 'notes',
    repeatable: true,
    importance: 'Optional',
    summary: 'General bibliographic remarks (e.g. Also issued in print: 2022., Includes index., vendor or donation note).',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [{ code: 'a', meaning: 'General note text' }],
    example: '=500  \\\\$aAlso issued in print: 2022.',
  },
  {
    tag: '504',
    name: 'Bibliography, Etc. Note',
    group: 'notes',
    repeatable: true,
    importance: 'Optional',
    summary: 'Notes presence of bibliographic references, discographies, or indexes.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [{ code: 'a', meaning: 'Bibliography note' }],
    example: '=504  \\\\$aIncludes bibliographical references and index.',
  },
  {
    tag: '505',
    name: 'Formatted Contents Note (Table of Contents)',
    group: 'notes',
    repeatable: true,
    importance: 'Optional',
    summary: 'Chapter listing / table of contents — improves OPAC full-text discovery for edited handbooks.',
    ind1: '0 = Complete contents; 1 = Incomplete; 2 = Partial',
    ind2: '\\ = Basic; 0 = Enhanced (uses $t chapter title and $r author)',
    subfields: [
      { code: 'a', meaning: 'Basic contents note' },
      { code: 't', meaning: 'Chapter title (enhanced)' },
      { code: 'r', meaning: 'Chapter author (enhanced)' },
    ],
    example: '=505  00$tIndigenous Knowledge in Nigeria /$rToyin Falola --$tReligious Nationalisms /$rMatthews A. Ojo.',
  },
  {
    tag: '506',
    name: 'Restrictions on Access Note (Open Access Flag)',
    group: 'notes',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Identifies Open Access vs Campus-Restricted eBooks. Use Ind1 = 0 ("Open access") for OA eBooks.',
    ind1: '0 = No restrictions (Open Access); 1 = Restrictions apply (Subscribed)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Terms governing access (e.g. Open access)' },
      { code: 'f', meaning: 'Standardized terminology (Unrestricted online access)' },
      { code: '2', meaning: 'Source (star)' },
    ],
    example: '=506  0\\$aOpen access$fUnrestricted online access$2star',
  },
  {
    tag: '520',
    name: 'Summary / Abstract Note',
    group: 'notes',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Book summary, description, or journal abstract displayed on the Koha OPAC detail page.',
    ind1: '\\ = Summary; 3 = Abstract; 8 = No display constant',
    ind2: '\\ (Undefined)',
    subfields: [{ code: 'a', meaning: 'Summary or abstract text' }],
    example: '=520  \\\\$aProvides a comprehensive history of political, economic, and social institutions in Nigeria.',
  },
  {
    tag: '540',
    name: 'Terms Governing Use and Reproduction (CC License)',
    group: 'notes',
    repeatable: true,
    importance: 'Optional',
    summary: 'Records Creative Commons or copyright licensing terms for Open Access books.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'License terms (e.g. CC BY 4.0)' },
      { code: 'u', meaning: 'License URI (https://creativecommons.org/licenses/by/4.0/)' },
    ],
    example: '=540  \\\\$aCreative Commons Attribution 4.0 International$uhttps://creativecommons.org/licenses/by/4.0/',
  },
  {
    tag: '588',
    name: 'Source of Description Note',
    group: 'notes',
    repeatable: true,
    importance: 'RDA',
    summary: 'Standard RDA eBook note stating where bibliographic details came from (e.g. title screen / online home page).',
    ind1: '0 = Identification of resource; \\ = No display constant',
    ind2: '\\ (Undefined)',
    subfields: [{ code: 'a', meaning: 'Source of description note' }],
    example: '=588  \\\\$aDescription based on online resource; title from home page (viewed on March 14, 2022).',
  },
  {
    tag: '650',
    name: 'Subject Added Entry — Topical Term',
    group: 'subjects',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Topical subject headings (LCSH, OCLC FAST, MeSH). Use Breaker’s live Auth button to insert verified headings + $0 authority URIs.',
    ind1: '\\ (No info) or 0 (Primary)',
    ind2: '0 = Library of Congress Subject Headings (LCSH); 2 = MeSH; 7 = Source in $2 (e.g. fast)',
    subfields: [
      { code: 'a', meaning: 'Topical subject heading (e.g. Artificial intelligence)' },
      { code: 'x', meaning: 'General subdivision (e.g. History, Textbooks)' },
      { code: 'z', meaning: 'Geographic subdivision (e.g. India)' },
      { code: '2', meaning: 'Source vocabulary (fast) when Ind2 = 7' },
      { code: '0', meaning: 'Authority record URI' },
    ],
    example: '=650  \\7$aArtificial intelligence$2fast$0(OCoLC)fst00817247',
  },
  {
    tag: '651',
    name: 'Subject Added Entry — Geographic Name',
    group: 'subjects',
    repeatable: true,
    importance: 'Optional',
    summary: 'Geographic place names as subjects (countries, cities, regions).',
    ind1: '\\ (Undefined)',
    ind2: '0 = LCSH; 7 = Source in $2 (e.g. fast)',
    subfields: [
      { code: 'a', meaning: 'Geographic name (e.g. Nigeria, India)' },
      { code: 'x', meaning: 'General subdivision (e.g. History, Civilization)' },
    ],
    example: '=651  \\0$aNigeria$xHistory.',
  },
  {
    tag: '655',
    name: 'Index Term — Genre / Form',
    group: 'subjects',
    repeatable: true,
    importance: 'Optional',
    summary: 'Genre or form of the work (e.g. Electronic books., Handbooks and manuals., Textbooks.).',
    ind1: '\\ (Basic)',
    ind2: '7 = Source in $2 (lcgft / fast)',
    subfields: [
      { code: 'a', meaning: 'Genre / form term' },
      { code: '2', meaning: 'Source vocabulary (lcgft, fast)' },
    ],
    example: '=655  \\7$aElectronic books.$2lcgft',
  },
  {
    tag: '700',
    name: 'Added Entry — Personal Name (Co-Author / Editor)',
    group: 'added',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Additional personal authors, co-authors, editors, illustrators, or translators. Always repeatable (unlike 100!).',
    ind1: '1 = Surname first; 0 = Forename',
    ind2: '\\ (No info) or 2 (Analytical entry)',
    subfields: [
      { code: 'a', meaning: 'Personal name (Last, First)' },
      { code: 'd', meaning: 'Dates' },
      { code: 'e', meaning: 'Relator term (author, editor, translator)' },
      { code: '0', meaning: 'Authority URI (LCNAF / VIAF)' },
    ],
    example: '=700  1\\$aHeaton, Matthew M.,$eeditor.',
  },
  {
    tag: '710',
    name: 'Added Entry — Corporate Name',
    group: 'added',
    repeatable: true,
    importance: 'Optional',
    summary: 'Secondary corporate contributors, sponsors, or institutional publishers.',
    ind1: '2 = Name in direct order',
    ind2: '\\ (No info)',
    subfields: [
      { code: 'a', meaning: 'Corporate name' },
      { code: 'b', meaning: 'Subordinate unit' },
    ],
    example: '=710  2\\$aOxford University Press,$epublisher.',
  },
  {
    tag: '776',
    name: 'Additional Physical Form Entry (Print ↔ eBook Link)',
    group: 'added',
    repeatable: true,
    importance: 'Optional',
    summary: 'Links an eBook MARC record to its corresponding Print edition ISBN ($z), or vice versa.',
    ind1: '0 = Display note; 1 = Do not display note',
    ind2: '8 = No display constant generated',
    subfields: [
      { code: 'i', meaning: 'Relationship info (e.g. Print version:)' },
      { code: 'z', meaning: 'Print edition ISBN' },
    ],
    example: '=776  08$iPrint version :$z9780190050092',
  },
  {
    tag: '830',
    name: 'Series Added Entry — Uniform Title',
    group: 'series',
    repeatable: true,
    importance: 'Optional',
    summary: 'Authorized uniform series title paired with 490 1\\.',
    ind1: '\\ (Undefined)',
    ind2: '0–9 = Non-filing characters',
    subfields: [
      { code: 'a', meaning: 'Uniform series title' },
      { code: 'v', meaning: 'Volume number' },
    ],
    example: '=830  \\0$aOxford handbooks online.',
  },
  {
    tag: '852',
    name: 'Location (MARC Holdings Standard)',
    group: 'electronic',
    repeatable: true,
    importance: 'Optional',
    summary: 'Standard MARC21 library location/call number tag (used in Alma/Symphony; Koha uses 952 instead).',
    ind1: '0 = LCC; 1 = DDC; 8 = Other',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Institution / Library code' },
      { code: 'b', meaning: 'Sublocation / Collection' },
      { code: 'h', meaning: 'Classification part' },
      { code: 'i', meaning: 'Item part' },
    ],
    example: '=852  1\\$aIITH$bGEN$h005.13$iSHA',
  },
  {
    tag: '856',
    name: 'Electronic Location and Access (eBook URL / Cover Link)',
    group: 'electronic',
    repeatable: true,
    importance: 'Recommended',
    summary: 'Primary clickable URL in OPAC. Indicator 2 distinguishes Full-Text eBook (0) from Related/Cover image (2). Use Proxy URL Builder to prepend EZproxy to 856$u.',
    ind1: '4 = HTTP / HTTPS',
    ind2: '0 = Full electronic resource (eBook); 1 = Version of resource; 2 = Related resource (Cover / TOC)',
    subfields: [
      { code: 'u', meaning: 'Full URL (https://...)' },
      { code: 'z', meaning: 'Public display note (e.g. Click here for full text)' },
      { code: '3', meaning: 'Materials specified (e.g. Oxford handbooks online)' },
    ],
    example: '=856  40$3Oxford Handbooks Online$uhttps://dx.doi.org/10.1093/oxfordhb/9780190050092.001.0001$zFull text available',
  },
  {
    tag: '942',
    name: 'Koha Added Entry Elements (Biblio-Level Item Type)',
    group: 'koha',
    repeatable: false,
    importance: 'Koha',
    summary: 'Koha-specific biblio-level control tag. $c sets the default Koha Item Type icon & OPAC search limit for the whole record.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'c', meaning: 'Koha Biblio Item Type code (e.g. BK, EBK, OAEBK, REF, THESIS)' },
      { code: 'n', meaning: 'Suppress in OPAC (1 = hide from public OPAC)' },
    ],
    example: '=942  \\\\$cEBK',
  },
  {
    tag: '952',
    name: 'Koha Holdings / Item Data (Repeatable per Copy)',
    group: 'koha',
    repeatable: true,
    importance: 'Koha',
    summary: 'Koha creates ONE physical or electronic item copy for every =952 field in the record. Required for Koha circulation, stock verification, and item display.',
    ind1: '\\ (Undefined)',
    ind2: '\\ (Undefined)',
    subfields: [
      { code: 'a', meaning: 'Home library / branch code (REQUIRED — must match Koha branch code)' },
      { code: 'b', meaning: 'Current holding library / branch code (REQUIRED)' },
      { code: 'c', meaning: 'Shelving location code (e.g. GEN, REF, STACK)' },
      { code: 'd', meaning: 'Date acquired (YYYY-MM-DD)' },
      { code: 'e', meaning: 'Source of acquisition / Vendor name' },
      { code: 'g', meaning: 'Normal purchase price (numeric, e.g. 950.00)' },
      { code: 'o', meaning: 'Full Koha call number (auto-pulled from 050/082/090)' },
      { code: 'p', meaning: 'Barcode / Accession Number (MUST be unique across Koha!)' },
      { code: 't', meaning: 'Copy number (1, 2, 3…)' },
      { code: 'u', meaning: 'Uniform Resource Identifier (Item-level eBook URL)' },
      { code: 'v', meaning: 'Cost, replacement price' },
      { code: 'x', meaning: 'Non-public internal staff note' },
      { code: 'y', meaning: 'Koha Item Type code (REQUIRED — e.g. BK, EBK, OAEBK)' },
      { code: 'z', meaning: 'Public item note (visible in OPAC)' },
      { code: '2', meaning: 'Source of classification (ddc, lcc)' },
      { code: '7', meaning: 'Not for loan status (0 = Loanable, 1 = Not for loan, -1 = Ordered)' },
      { code: '8', meaning: 'Collection code (CCODE, e.g. TEXTBOOK, CS-DEPT)' },
    ],
    example: '=952  \\\\$aIITH$bIITH$cGEN$d2026-12-30$eOxford Press$g950.00$oQA76.76$pIITH-1001$t1$yBK$zMain Copy$8TEXTBOOK',
  },
];

export const GUIDE_WORKFLOWS: GuideWorkflowRecipe[] = [
  {
    id: 'koha-ebook',
    title: 'Convert & Clean Vendor eBook MARC → Koha Bulk Upload (.mrc)',
    moduleId: 'marc',
    badge: 'MARC21 Workbench',
    summary: 'Clean raw publisher MARC files (OUP, Springer, Cambridge, Wiley) with valid Leader/008, RDA, EZproxy URLs, and Koha 952 items.',
    steps: [
      'Open vendor .mrc, .mrk, .xml, or MARC-tagged Excel/CSV file(s) in MARC21 Workbench.',
      'Open Batch Tools → Task Presets → set your Library Defaults (Branch, Location, Item Type, EZproxy) once.',
      'Click "Run" on eBook Vendor Cleanup (OUP / Springer / CUP / Wiley) — or stack "+ Add" with Open Access eBook Prep.',
      'Check Diff tab + Validation (enable Koha Checks) + Holdings (952) tab to confirm zero duplicate barcodes.',
      'Switch to Export → choose .mrc (or Split into 1,000-record chunks .zip) and upload into Koha → Stage MARC Records.',
    ],
  },
  {
    id: 'excel-to-koha',
    title: 'Plain Excel Accession Register / Purchase Invoice → Koha MARC21 (.mrc)',
    moduleId: 'delimited',
    badge: 'Excel/CSV → MARC',
    summary: 'Convert a regular Excel booklist with Title, Author, ISBN, Price & Barcodes (without MARC tags) into full Koha-ready MARC21.',
    steps: [
      'Drop one or more Excel/CSV sheets into Excel/CSV → MARC.',
      'In Column → MARC Map, apply "Koha Accession Register" template (or customize tags & save your own template).',
      'In the right sidebar, set Koha 942$c (e.g. BK), enable Default Koha 952 if needed (pick Zero-Pad = None for unpadded barcodes!), and enable Auto-fill missing metadata by ISBN.',
      'Verify in Live .mrk Preview (edit any row inline via Edit Values) and resolve duplicates in Duplicates.',
      'Export .mrc directly, Split .zip, or click "Open in MARC21 Workbench" for authority lookup & QA.',
    ],
  },
  {
    id: 'naac-dspace',
    title: 'NAAC / NIRF Faculty Research Harvesting → DSpace CSV & Excel',
    moduleId: 'citations',
    badge: 'BibTeX / RIS + Scopus / WoS',
    summary: 'Harvest all faculty or institution papers for a year range (2024–2026), enrich OA PDFs & abstracts, strip retracted papers, and export.',
    steps: [
      'In BibTeX / RIS, use Live Fetch → Institution (or Verified Faculty Name / ORCID) with Years = 2024–2026 (or drop multi-year Scopus/WoS exports in Scopus/WoS tabs).',
      'Open QA tab to spot missing abstracts/DOIs, then run Resumable Enrichment to fill missing abstracts, OA licenses & check retractions.',
      'If any paper is flagged Retracted, click "Delete N Retracted Papers" in 1 click.',
      'Open Columns tab to add your department (dc.contributor.department) or exclude unneeded fields.',
      'Export DSpace CSV (UTF-8 without BOM) for DSpace bulk import AND Excel (.xlsx) for Dean/NAAC reporting.',
    ],
  },
];

export const GUIDE_FAQS: GuideFaqItem[] = [
  {
    id: 'koha-best-format',
    category: 'Koha',
    question: 'Which format is best for bulk uploading books/eBooks into Koha?',
    answer: 'Always export .mrc (MARC21 Binary with UTF-8 Leader pos 9 = "a") for Koha → Cataloging → Stage MARC Records for Import. For files with 2,000+ records, use Export → Split File (.zip) in chunks of 500 or 1,000 records per .mrc file so Koha staging never times out. Do not upload .mrk, .csv, or .xlsx directly into Koha — convert them to .mrc first.',
  },
  {
    id: 'dspace-best-format',
    category: 'DSpace',
    question: 'Which format and CSV encoding is best for DSpace bulk metadata upload?',
    answer: 'Always export .csv with "UTF-8 without BOM" for DSpace CLI (dspace metadata-import) and DSpace Web Batch Metadata Import. BOM bytes at the start of a CSV can cause DSpace to reject the "id" column header. Export .xlsx only when opening in Microsoft Excel or sending reports to Deans/NAAC/NIRF.',
  },
  {
    id: 'marc-vs-excel-module',
    category: 'MARC21',
    question: 'What is the difference between "MARC21 Workbench" and "Excel/CSV → MARC"?',
    answer: 'Use MARC21 Workbench when your file is already in MARC format (.mrc, .mrk, MARCXML .xml) OR is an Excel/CSV sheet that ALREADY has MARC tag headers like LDR, 020$a, 100$a, 245$a, 952$a (it converts all of these vice versa!). Use Excel/CSV → MARC when your spreadsheet has ordinary human column names like "Title", "Author", "ISBN", "Publisher", "Barcode" with NO MARC tags yet.',
  },
  {
    id: 'excel-isbn',
    category: 'MARC21',
    question: 'Why did my 13-digit ISBN turn into 9.78E+12 (or barcode lose leading zeros) in Microsoft Excel?',
    answer: 'Microsoft Excel auto-converts long digit strings inside plain .csv files into scientific notation (9.78E+12) and drops leading zeros (000123 → 123). Always export .xlsx (Excel Workbook) from any module — every cell is locked to Text format (@) so ISBNs, DOIs, ISSNs, and barcodes never corrupt.',
  },
  {
    id: 'barcode-padding',
    category: 'Koha',
    question: 'How do I add Koha 952 barcodes without forced "0000" zeros, or fill missing barcodes in existing 952 items?',
    answer: 'Open MARC21 Workbench → Batch Tools → Koha 952 Holdings Builder. Set Zero-Pad to "None (1, 2, 3)" for unpadded barcodes (e.g. ACC1 or pure numeric 10001 with blank prefix). If records already have 952 fields missing $p, switch Action Mode to "Fill Missing" (or click the 1-click "Fill Missing $p Only" shortcut) so barcodes are added cleanly without creating duplicate 952 tags.',
  },
  {
    id: 'multi-item-952',
    category: 'Koha',
    question: 'How does the workbench handle 1 book title with multiple copies (multiple 952 items)?',
    answer: 'Every =952 field represents 1 physical/electronic copy. The bottom status bar displays both unique titles and total items (e.g. "794 bibs · 1,142 items (952)"). Open the Holdings tab to inspect every copy on its own row, spot missing or duplicate $p barcodes, and export an Accession Register (.csv / .xlsx). In Excel/CSV → MARC, mapping repeated 952 columns left-to-right creates separate =952 fields automatically.',
  },
  {
    id: 'koha-rejection',
    category: 'Koha',
    question: 'Why did Koha reject my MARC import, and how do I prevent it?',
    answer: 'The top 5 causes of Koha staging rejection are: (1) Duplicate 952$p barcodes — check the Holdings tab for "Duplicate $p" alerts; (2) Branch/Location/Item Type codes in 952$a/$b/$c/$y or 942$c not matching Koha Administration codes exactly; (3) Missing UTF-8 Leader flag (pos 9 = "a"); (4) Missing 245 Title; (5) Uploading a huge file without splitting into 500–1,000 record chunks. Enable "Koha Framework Checks" in the Validation tab to catch these before exporting.',
  },
  {
    id: 'which-records-have-952',
    category: 'Koha',
    question: 'How can I see which records have 952 holdings and which records are missing 952?',
    answer: 'Look at the left Record Navigator in MARC21 Workbench: click "+952" (has 952), "-952" (missing 952), "2+ 952" (multi-copy titles), or "-$p" (missing barcode). You can also open the Holdings tab and click the "Bibs Missing 952" filter to view and export all titles lacking holdings.',
  },
  {
    id: 'lossless-roundtrip',
    category: 'MARC21',
    question: 'Can I export .mrc to Excel/CSV, edit it in Excel, and convert it back to .mrc without losing indicators or repeated fields?',
    answer: 'Yes! In MARC21 Workbench → Export (when choosing .xlsx or .csv), enable "Preserve indicators (245$ind)" and "Split repeated fields into separate columns (952 #1, #2…)". When you re-upload that edited Excel/CSV back into MARC21 Workbench and export .mrc, your indicators and separate repeated item copies stay intact.',
  },
  {
    id: 'dspace-collection-optional',
    category: 'DSpace',
    question: 'Is the DSpace Collection Handle compulsory before exporting?',
    answer: 'No — it is 100% optional. If you leave it blank, the collection column simply exports empty without blocking you. Fill in your actual handle (e.g. 123456789/42) only when you are ready to run DSpace metadata-import.',
  },
  {
    id: 'multi-file-merge',
    category: 'DSpace',
    question: 'Scopus caps exports at 2,000 rows and Web of Science at 1,000 rows — how do I combine multiple files?',
    answer: 'Select or drop all your Scopus CSVs, WoS .xls/.txt files, Excel sheets, or mixed .bib + .ris files at once (or click "+ Add Files" in the toolbar). The app merges all files with unioned headers automatically so you can deduplicate, edit, and export 1 unified output.',
  },
  {
    id: 'dedup-strategies',
    category: 'General',
    question: 'What is the difference between "Keep Richest", "Merge Best Fields", and "Merge 952 Holdings" in Duplicates?',
    answer: '"Keep Richest" scores each duplicate by completeness (abstract, call number, subjects, DOI, holdings) and keeps the fullest record. "Merge Best Fields" keeps the richest record AND fills any missing fields/subjects from its duplicates. "Merge 952 Holdings" (in MARC21 & Excel→MARC) consolidates all =952 copies/barcodes from duplicate rows onto one single Koha biblio so zero copies are lost!',
  },
  {
    id: 'enrich-large',
    category: 'General',
    question: 'Can I enrich 3,000+ records without hitting a timeout?',
    answer: 'Yes! Enrichment runs automatically in timeout-safe 25-record chunks with a live progress bar, a "Stop" button (keeps everything enriched so far), and an automatic resume cursor so you can enrich #1–#25 first and then continue from #26 onward.',
  },
  {
    id: 'non-filing-245',
    category: 'MARC21',
    question: 'What is the 245 non-filing indicator warning, and how do I fix it across all records?',
    answer: 'In MARC21, 245 Indicator 2 tells Koha how many characters to ignore when sorting titles alphabetically (e.g. "The " = 4, "An " = 3, "A " = 2; no leading article = 0). Click Quick Fixes → "Fix 245 non-filing indicators" (or 1-click Auto-fix in Validation) to repair every record automatically (supports English, French, German, and Spanish articles).',
  },
  {
    id: 'delete-restore-records',
    category: 'General',
    question: 'Can I delete individual or multiple unwanted records, and undo if I make a mistake?',
    answer: 'Yes — every module supports deleting single rows or checkbox-selected batches (plus conditional bulk Delete Records rules in MARC21 Workbench). Deleted records are completely reversible: restore individual rows or click "Restore All" / "Undo" anytime before exporting.',
  },
  {
    id: 'limits-devices',
    category: 'General',
    question: 'What are the file size & record limits, and does this work on mobile or tablet?',
    answer: 'By default the server supports up to 50 MB per file, up to 50,000 records per file (20,000 rows for .xlsx), and up to 25 files (150 MB combined) in bulk/merge mode. All 5 modules and this Guide are responsive across desktop monitors, laptops, tablets, and mobile phones in both Light and Dark mode.',
  },
];
