export type MarcFormat = 'mrc' | 'mrk' | 'csv' | 'xlsx' | 'marcxml';

export type CsvEncoding = 'utf8-bom' | 'utf8' | 'win1252' | 'ascii';

export interface ServerLimits {
  maxFileSizeMb: number;
  maxRecords: number;
  maxXlsxRecords: number;
  maxBatchFiles: number;
  maxBatchTotalMb: number;
}

export type AppMode = 'marc' | 'delimited' | 'scopus' | 'wos' | 'citations' | 'book';

export interface FormatInfo {
  id: MarcFormat;
  label: string;
  extension: string;
  description: string;
}

export const FORMATS: FormatInfo[] = [
  { id: 'mrc', label: 'MARC21 Binary', extension: '.mrc', description: 'ISO 2709 (UTF-8)' },
  { id: 'mrk', label: 'MARC Breaker', extension: '.mrk', description: 'MarcEdit mnemonic text' },
  { id: 'marcxml', label: 'MARCXML', extension: '.xml', description: 'LoC slim XML schema' },
  { id: 'csv', label: 'CSV', extension: '.csv', description: 'Delimited UTF-8 table' },
  { id: 'xlsx', label: 'Excel', extension: '.xlsx', description: 'Excel workbook' },
];

export interface HistoryEntry {
  id: string;
  tool: AppMode;
  filename: string;
  outputFilename: string;
  outputLabel: string;
  recordCount: number;
  warningsCount: number;
  timestamp: number;
}

export interface TagInfo {
  tag: string;
  count: number;
  label?: string;
}

export type FixableWarningKind =
  | 'normalizeLeader'
  | 'fixIndicators'
  | 'generateRda'
  | 'generate008'
  | 'deduplicate'
  | 'fixRepeatable100';

export interface KohaHighestBarcode {
  raw: string;
  prefix: string;
  number: number;
  padDigits: number;
  nextNumber: number;
  suffix: string;
}

export interface KohaDuplicateBarcodeItem {
  barcode: string;
  count: number;
  recordIndices: number[];
}

export interface KohaHoldingsSummary {
  totalBibs: number;
  totalItems: number;
  bibsWith952: number;
  bibsMissing952: number;
  multiItemBibs: number;
  itemsWithBarcode: number;
  itemsMissingBarcode: number;
  bibsMissingBarcode: number;
  duplicateBarcodesCount: number;
  duplicateBarcodeRowsCount?: number;
  duplicateBarcodes: KohaDuplicateBarcodeItem[];
  highestBarcode: KohaHighestBarcode | null;
}

export type HoldingsFilterMode =
  | 'all'
  | 'missingBarcode'
  | 'duplicateBarcode'
  | 'multiItem'
  | 'missing952';

export interface HoldingsRegisterRow {
  bibIndex: number;
  origIndex: number;
  itemOccurrence: number;
  itemsInBib: number;
  title: string;
  isbn: string;
  homeBranch: string;
  holdingBranch: string;
  location: string;
  callNumber: string;
  barcode: string;
  itemType: string;
  collectionCode: string;
  dateAcquired: string;
  source: string;
  price: string;
  copyNumber: string;
  publicNote: string;
  url: string;
  extraSubfields: string;
  isDuplicateBarcode: boolean;
  isMissingRequired: boolean;
}

export interface HoldingsRegisterResponse {
  holdingsSummary: KohaHoldingsSummary;
  filter: HoldingsFilterMode;
  totalRows: number;
  offset: number;
  limit: number;
  rows: HoldingsRegisterRow[];
}

export interface KohaReadiness {
  total: number;
  ready: number;
  percent: number;
  missing008: number;
  missing942c: number;
  missing952: number;
  invalid952: number;
  holdingsSummary?: KohaHoldingsSummary;
}

export interface LinkAuditItem {
  url: string;
  finalUrl: string;
  recordIndices: number[];
  title: string;
  ind2: string;
  status: number;
  state: 'ok' | 'redirect' | 'restricted' | 'broken' | 'timeout' | 'blocked';
  latencyMs: number;
  note: string;
}

export interface LinkAuditResponse {
  summary: {
    totalUniqueUrls: number;
    offset?: number;
    checked: number;
    nextOffset?: number;
    hasMore?: boolean;
    ok: number;
    restricted: number;
    broken: number;
  };
  results: LinkAuditItem[];
}

export interface EnrichResponse {
  checked: number;
  enrichedCount: number;
  edits: Record<number, string>;
  details: {
    recordIndex: number;
    status: 'enriched' | 'complete' | 'not_found' | 'skipped';
    source?: string;
    identifier?: string;
    added?: string[];
    reason?: string;
  }[];
}

export interface DelimitedColumnMapping {
  sourceColumn: string;
  tag: string;
  ind1: string;
  ind2: string;
  subfield: string;
  splitDelimiter: string;
  enabled: boolean;
  samples?: string[];
}

export interface DetailedWarning {
  recordIndex: number;
  tag: string;
  message: string;
  fixable: FixableWarningKind | null;
}

export interface RecordSummary {
  index: number;
  origIndex?: number;
  title: string;
  controlNumber: string;
  isbn: string;
  year: string;
  fieldCount: number;
  itemCount?: number;
  missingBarcodeCount?: number;
  hasDuplicateBarcode?: boolean;
  warningCount: number;
  tags?: string[];
}

export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

export interface RecordDiff {
  recordIndex: number;
  title: string;
  lines: DiffLine[];
}

export const DELETED_RECORD_SENTINEL = '__DELETED__';

export interface OperationStats {
  originalCount: number;
  finalCount: number;
  modifiedRecords: number;
  fieldsAdded: number;
  fieldsDeleted: number;
  fieldsModified: number;
  duplicatesRemoved: number;
  recordsDeleted?: number;
  manualEditsApplied: number;
}

export type FieldOccurrenceMode = 'all' | 'first' | 'afterFirst' | 'last' | 'nth';

export type WhereOperator = '' | 'contains' | 'notContains' | 'regex' | 'missingSubfield' | 'hasSubfield';

export interface FieldTargetFilters {
  occurrence?: FieldOccurrenceMode;
  occurrenceNumber?: number;
  ind1Filter?: string;
  ind2Filter?: string;
  whereOperator?: WhereOperator;
  whereSubfield?: string;
  whereValue?: string;
  whereCaseSensitive?: boolean;
}

export type Koha952ActionMode = 'add' | 'fillMissing' | 'overwrite';
export type Koha952TargetScope = 'all' | 'missing952' | 'current' | 'selected' | 'range';
export type Koha952ItemFilter = 'all' | 'missingBarcode' | 'first';
export type Koha952BarcodeMode = 'none' | 'sequential' | 'perRecordCopy' | 'fixed' | 'fromField' | 'list';

export interface Koha952ExtraSubfield {
  code: string;
  value: string;
}

export type MarcOperation =
  | { id: string; enabled?: boolean; label: string; type: 'addField'; tag: string; ind1: string; ind2: string; content: string; onlyIfMissing?: boolean }
  | ({ id: string; enabled?: boolean; label: string; type: 'deleteField'; tag: string; matchText?: string; useRegex?: boolean; caseSensitive?: boolean } & FieldTargetFilters)
  | ({ id: string; enabled?: boolean; label: string; type: 'addSubfield'; tag: string; subfield: string; value: string; position?: 'end' | 'start' | 'before' | 'after'; anchorSubfield?: string; onlyIfMissing?: boolean } & FieldTargetFilters)
  | ({ id: string; enabled?: boolean; label: string; type: 'deleteSubfield'; tag: string; subfield: string; matchText?: string; useRegex?: boolean; caseSensitive?: boolean } & FieldTargetFilters)
  | ({ id: string; enabled?: boolean; label: string; type: 'editSubfield'; tag: string; subfield?: string; action?: 'replace' | 'set' | 'prepend' | 'append'; find?: string; replace?: string; value?: string; useRegex?: boolean; caseSensitive?: boolean } & FieldTargetFilters)
  | ({ id: string; enabled?: boolean; label: string; type: 'editIndicators'; tag: string; ind1?: string; ind2?: string } & FieldTargetFilters)
  | ({ id: string; enabled?: boolean; label: string; type: 'proxyUrl'; prefix: string; publicNote?: string } & FieldTargetFilters)
  | ({ id: string; enabled?: boolean; label: string; type: 'swapField'; sourceTag: string; sourceSubfield?: string; targetTag: string; targetSubfield?: string; mode: 'copy' | 'move' } & FieldTargetFilters)
  | {
      id: string;
      enabled?: boolean;
      label: string;
      type: 'koha952';
      actionMode?: Koha952ActionMode;
      targetScope?: Koha952TargetScope;
      targetFileName?: string;
      targetIndices?: number[];
      targetOrigIndices?: number[];
      rangeStart?: number;
      rangeEnd?: number;
      itemFilter?: Koha952ItemFilter;
      copiesPerRecord?: number;
      homeBranch: string;
      holdingBranch: string;
      location: string;
      itemType: string;
      callNumberSource: 'auto' | '050' | '082' | 'none';
      barcodeMode?: Koha952BarcodeMode;
      barcodePrefix?: string;
      barcodeSuffix?: string;
      barcodeCopySeparator?: string;
      barcodeStart?: number;
      barcodeStep?: number;
      barcodePadDigits?: number;
      barcodeFixedValue?: string;
      barcodeSourceField?: '001' | '020a' | '024a';
      barcodeList?: string[];
      autoCopyNumber?: boolean;
      autoPriceFrom020c?: boolean;
      autoUrlFrom856u?: boolean;
      extraSubfields?: Koha952ExtraSubfield[];
      onlyIfMissing?: boolean;
    }
  | { id: string; enabled?: boolean; label: string; type: 'fixIndicators' }
  | { id: string; enabled?: boolean; label: string; type: 'fixRepeatable100' }
  | { id: string; enabled?: boolean; label: string; type: 'normalizeIsbn' }
  | { id: string; enabled?: boolean; label: string; type: 'generate008' }
  | { id: string; enabled?: boolean; label: string; type: 'generateRda'; forceOnline?: boolean }
  | { id: string; enabled?: boolean; label: string; type: 'normalizeLeader' }
  | {
      id: string;
      enabled?: boolean;
      label: string;
      type: 'setLeader';
      targetScope?: 'all' | 'selected' | 'nonUtf8' | 'matchType';
      targetFileName?: string;
      targetOrigIndices?: number[];
      matchTypeCode?: string;
      matchBibLevel?: string;
      status?: string;
      typeCode?: string;
      bibLevel?: string;
      encoding?: string;
      encodingLevel?: string;
      catalogingForm?: string;
    }
  | {
      id: string;
      enabled?: boolean;
      label: string;
      type: 'set008';
      mode?: 'missingOnly' | 'updateExisting' | 'rebuildAll';
      targetScope?: 'all' | 'selected';
      targetFileName?: string;
      targetOrigIndices?: number[];
      pubStatus?: string;
      date1Mode?: 'keep' | 'auto' | 'fixed';
      date1Value?: string;
      date2Mode?: 'keep' | 'auto' | 'fixed';
      date2Value?: string;
      countryMode?: 'keep' | 'auto' | 'fixed';
      countryCode?: string;
      formMode?: 'keep' | 'auto' | 'o' | ' ';
      natureOfContents?: string;
      conference?: string;
      literaryForm?: string;
      languageMode?: 'keep' | 'auto' | 'fixed';
      languageCode?: string;
      defaultLanguage?: string;
      catalogingSource?: string;
    }
  | { id: string; enabled?: boolean; label: string; type: 'sortFields' }
  | {
      id: string;
      enabled?: boolean;
      label: string;
      type: 'deduplicate';
      by: MarcDedupMatchBy;
      strategy?: MarcDedupStrategy;
    }
  | {
      id: string;
      enabled?: boolean;
      label: string;
      type: 'deleteRecords';
      condition: 'missingTag' | 'hasTag' | 'contains' | 'notContains';
      tag?: string;
      subfield?: string;
      matchText?: string;
      useRegex?: boolean;
      caseSensitive?: boolean;
    };

export interface LibraryDefaults {
  homeBranch: string;
  location: string;
  printItemType: string;
  ebookItemType: string;
  oaItemType: string;
  proxyPrefix: string;
}

export interface TaskPreset {
  id: string;
  name: string;
  description?: string;
  builtIn?: boolean;
  operations: MarcOperation[];
}

export type DcDedupMatchBy = 'smart' | 'doi' | 'id' | 'title-year' | 'title';
export type DcDedupStrategy = 'richest' | 'merge' | 'first' | 'last';
export type MarcDedupMatchBy = 'smart' | '020' | '001' | '024' | '245' | '952p';
export type MarcDedupStrategy = 'first' | 'last' | 'richest' | 'merge' | 'merge952';

export interface DuplicateGroupItem {
  rowIndex: number;
  origIndex?: number;
  droppedByDedup?: boolean;
  title: string;
  year?: string;
  doi?: string;
  identifier?: string;
  authorPreview?: string;
  filledFields: number;
  totalFields: number;
  holdingsCount?: number;
  hasAbstract?: boolean;
  hasCallNo?: boolean;
  hasSubjects?: boolean;
  hasDoi?: boolean;
  score: number;
  recommended: boolean;
}

export interface DuplicateGroup {
  groupId: string;
  reason: string;
  key: string;
  recommendedKeepIndex: number;
  items: DuplicateGroupItem[];
}

export interface DublinCoreDuplicate {
  rowIndex: number;
  firstIndex: number;
  reason: string;
  key: string;
  title: string;
}

export type DcQaIssueKind =
  | 'missingTitle'
  | 'missingAuthor'
  | 'invalidYear'
  | 'missingDoi'
  | 'missingAbstract'
  | 'oversizedField'
  | 'retracted';

export interface DcQaSummary {
  totalActive: number;
  cleanRows: number;
  missingTitle: number;
  missingAuthor: number;
  invalidYear: number;
  missingDoi: number;
  missingAbstract: number;
  oversizedField: number;
  retracted: number;
  totalIssues: number;
}

export interface DcQaIssue {
  rowIndex: number;
  kind: DcQaIssueKind;
  severity: 'error' | 'warning' | 'info';
  field: string;
  message: string;
  title: string;
}

export interface DcCustomColumn {
  name: string;
  value: string;
}

export interface DcBulkFillRule {
  value: string;
  onlyIfEmpty: boolean;
}

export type DcBulkFillMap = Record<string, DcBulkFillRule>;
export type DcCellEditsMap = Record<number, Record<string, string>>;

export interface DefaultKoha952Config {
  enabled: boolean;
  actionMode?: Koha952ActionMode;
  homeBranch: string;
  holdingBranch: string;
  location: string;
  itemType: string;
  callNumberSource: 'auto' | '050' | '082' | 'none';
  barcodeMode?: Koha952BarcodeMode;
  barcodePrefix: string;
  barcodeSuffix?: string;
  barcodeStart: string;
  barcodeStep?: string;
  barcodePadDigits?: number;
  barcodeCopySeparator?: string;
  barcodeFixedValue?: string;
  barcodeSourceField?: '001' | '020a' | '024a';
  barcodeList?: string;
  copiesPerRecord?: number;
  autoCopyNumber?: boolean;
  autoPriceFrom020c?: boolean;
  autoUrlFrom856u?: boolean;
  extraSubfields?: Koha952ExtraSubfield[];
  onlyIfMissing: boolean;
}

export interface DelimitedMappingPreset {
  id: string;
  name: string;
  description?: string;
  builtIn?: boolean;
  rules: Array<{
    columnPattern: string;
    tag: string;
    ind1: string;
    ind2: string;
    subfield: string;
    splitDelimiter: string;
    enabled: boolean;
  }>;
}

export interface PreviewResult {
  sessionId?: string;
  inputFormat: MarcFormat;
  recordCount: number;
  originalRecordCount?: number;
  previewCount: number;
  tags: TagInfo[];
  header: string[];
  labelRow: string[] | null;
  rows: string[][];
  warnings: string[];
  detailedWarnings?: DetailedWarning[];
  warningsCount: number;
  truncatedWarnings?: boolean;
  kohaReadiness?: KohaReadiness;
  holdingsSummary?: KohaHoldingsSummary;
  duplicateCount?: number;
  duplicateReasons?: Record<string, number>;
  duplicateGroups?: DuplicateGroup[];
  truncatedGroups?: boolean;
  summaries?: RecordSummary[];
  deletedSummaries?: RecordSummary[];
  activeRecordIndex?: number;
  activeRecordOrigIndex?: number;
  activeRecordMrk?: string;
  recordsWindow?: Record<number, string>;
  stats?: OperationStats;
  diffs?: RecordDiff[];
}

export interface AllRecordItem {
  index: number;
  origIndex?: number;
  title: string;
  mrk: string;
}

export interface AllRecordsPageResult {
  sessionId?: string;
  totalRecords: number;
  matchedRecords?: number;
  offset: number;
  limit: number;
  items: AllRecordItem[];
}

export type MarcRecordEditEntry = string | { mrk: string; appliedOpIds?: string[] };

export interface ConvertOptions {
  includeLabels: boolean;
  includeIndicators?: boolean;
  repeatColumns?: boolean;
  filterQuery?: string;
  csvEncoding?: CsvEncoding;
  includeTags?: string[];
  operations?: MarcOperation[];
  recordEdits?: Record<number, MarcRecordEditEntry>;
}
