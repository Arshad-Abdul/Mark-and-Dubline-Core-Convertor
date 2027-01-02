import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  GitMerge,
  GripVertical,
  Info,
  Loader2,
  RotateCcw,
  Scissors,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import MarcBreakerView from './MarcBreakerView';
import MarcAllRecordsView from './MarcAllRecordsView';
import MarcBatchToolsPanel from './MarcBatchToolsPanel';
import MarcDiffView from './MarcDiffView';
import CsvEncodingPicker from './CsvEncodingPicker';
import MarcEmptyState from './marc/MarcEmptyState';
import type { SampleTab } from './marc/MarcEmptyState';
import MarcTableView from './marc/MarcTableView';
import MarcTagsView from './marc/MarcTagsView';
import MarcValidationView from './marc/MarcValidationView';
import MarcLinksView from './marc/MarcLinksView';
import MarcHoldingsView from './marc/MarcHoldingsView';
import type { HoldingItemPatch } from './marc/MarcHoldingsView';
import MarcCopyCatalogModal from './marc/MarcCopyCatalogModal';
import DuplicatesInspectorView from './DuplicatesInspectorView';
import HoverTip from './HoverTip';
import {
  checkMarcLinks,
  convertBatch,
  convertFile,
  deleteUploadSession,
  downloadMarcQaReport,
  enrichMarcRecordsApi,
  exportMarcHoldingsApi,
  fetchAllRecordsPage,
  fetchMarcHoldingsApi,
  joinMarcFiles,
  previewFile,
  scanMarcDuplicatesApi,
  splitMarcFile,
} from '../api';
import type { MarcDuplicateScanResult } from '../api';
import {
  CSV_ENCODING_OPTIONS,
  DEFAULT_SERVER_LIMITS,
  getCsvEncodingMeta,
  validateFilesAgainstLimits,
} from '../constants/csvEncoding';
import { MARC_DEDUP_STRATEGY_OPTIONS, MARC_MATCH_BY_OPTIONS } from '../constants/dedupOptions';
import { loadLibraryDefaults } from '../constants/marcPresets';
import { DELETED_RECORD_SENTINEL, FORMATS } from '../types';
import type {
  AllRecordItem,
  CsvEncoding,
  FixableWarningKind,
  HistoryEntry,
  HoldingsFilterMode,
  HoldingsRegisterResponse,
  LinkAuditResponse,
  MarcDedupMatchBy,
  MarcDedupStrategy,
  MarcFormat,
  MarcOperation,
  MarcRecordEditEntry,
  PreviewResult,
  ServerLimits,
} from '../types';
import {
  arrayMove,
  downloadBlob,
  formatFileSize,
  generateId,
  isExternalFileDrag,
  REORDER_MIME,
} from '../utils';

const SETTINGS_KEY = 'marc-convertor-settings';
const ACCEPTED_EXTENSIONS = '.mrc,.mrk,.csv,.xlsx,.xls,.xml';

interface Settings {
  outputFormat: MarcFormat;
  includeLabels: boolean;
  includeIndicators: boolean;
  repeatColumns: boolean;
  csvEncoding: CsvEncoding;
}

interface MarcConverterProps {
  onRecordHistory: (entry: HistoryEntry) => void;
  limits?: ServerLimits;
  isActive?: boolean;
  registerOpenHandler?: (fn: ((file: File, sourceLabel: string) => void) | null) => void;
}

type CenterView = 'breaker' | 'all' | 'table' | 'diff' | 'tags' | 'holdings' | 'validation' | 'duplicates' | 'links';
type RightPane = 'tools' | 'export';

const VALID_FORMATS = new Set<string>(FORMATS.map((f) => f.id));
const VALID_ENCODINGS = new Set<string>(CSV_ENCODING_OPTIONS.map((e) => e.id));

function detectFormat(filename: string): MarcFormat | null {
  const parts = filename.split('.');
  if (parts.length < 2) return null;
  const ext = parts.pop()?.toLowerCase();
  if (ext === 'xls') return 'xlsx';
  if (ext === 'xml') return 'marcxml';
  if (ext === 'mrc' || ext === 'mrk' || ext === 'csv' || ext === 'xlsx') return ext;
  return null;
}

function formatMarcExportLabel(fmt: MarcFormat): string {
  switch (fmt) {
    case 'mrc':
      return 'MARC21 (.mrc)';
    case 'mrk':
      return 'MARC Breaker (.mrk)';
    case 'marcxml':
      return 'MARCXML (.xml)';
    case 'csv':
      return 'CSV (.csv)';
    case 'xlsx':
      return 'Excel (.xlsx)';
    default:
      return String(fmt).toUpperCase();
  }
}

function loadSettings(): Settings {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    const outputFormat: MarcFormat = VALID_FORMATS.has(parsed?.outputFormat)
      ? parsed.outputFormat
      : 'mrc';
    const csvEncoding: CsvEncoding = VALID_ENCODINGS.has(parsed?.csvEncoding)
      ? parsed.csvEncoding
      : 'utf8-bom';
    return {
      outputFormat,
      includeLabels: typeof parsed?.includeLabels === 'boolean' ? parsed.includeLabels : true,
      includeIndicators: typeof parsed?.includeIndicators === 'boolean' ? parsed.includeIndicators : false,
      repeatColumns: typeof parsed?.repeatColumns === 'boolean' ? parsed.repeatColumns : false,
      csvEncoding,
    };
  } catch {
    return {
      outputFormat: 'mrc',
      includeLabels: true,
      includeIndicators: false,
      repeatColumns: false,
      csvEncoding: 'utf8-bom',
    };
  }
}

function pickAlternateFormat(inputFormat: MarcFormat): MarcFormat {
  const fallbackOrder: MarcFormat[] = ['mrk', 'mrc', 'csv', 'xlsx', 'marcxml'];
  return fallbackOrder.find((f) => f !== inputFormat) || 'csv';
}

function buildBlankMarcRecordMrk(): string {
  const lib = loadLibraryDefaults();
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  const field008 = `${yy}${mm}${dd}s${yyyy}    xx            000 0 eng d`;
  return [
    '=LDR  00000nam a2200000 i 4500',
    `=008  ${field008}`,
    '=020  \\\\$a',
    '=100  1\\$a$eauthor.',
    '=245  10$aUntitled Book',
    `=264  \\1$a$b$c${yyyy}.`,
    '=300  \\\\$a pages.',
    '=336  \\\\$atext$btxt$2rdacontent',
    '=337  \\\\$aunmediated$bn$2rdamedia',
    '=338  \\\\$avolume$bnc$2rdacarrier',
    '=650  \\0$a',
    `=942  \\\\$c${lib.printItemType}`,
    `=952  \\\\$a${lib.homeBranch}$b${lib.homeBranch}$c${lib.location}$y${lib.printItemType}`,
  ].join('\n');
}

export default function MarcConverter({
  onRecordHistory,
  limits = DEFAULT_SERVER_LIMITS,
  isActive = true,
  registerOpenHandler,
}: MarcConverterProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [sampleTab, setSampleTab] = useState<SampleTab>('mrk');

  const [centerView, setCenterView] = useState<CenterView>('breaker');
  const [rightPane, setRightPane] = useState<RightPane>('tools');

  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Record navigation & filtering
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [navFilter, setNavFilter] = useState<'all' | 'warnings' | 'deleted'>('all');
  const [selectedOrigSet, setSelectedOrigSet] = useState<Set<number>>(new Set());
  const [lastDeletedBatch, setLastDeletedBatch] = useState<number[]>([]);
  const [kohaMode, setKohaMode] = useState(false);
  const [tagFilterMode, setTagFilterMode] = useState<'none' | 'missing' | 'has'>('none');
  const [tagFilterCode, setTagFilterCode] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(true);
  const [holdingsNavFilter, setHoldingsNavFilter] = useState<
    'none' | 'has952' | 'missing952' | 'multi952' | 'missingBarcode' | 'duplicateBarcode'
  >('none');
  const [visibleListCount, setVisibleListCount] = useState(120);

  // Koha Holdings (952) Register view state
  const [holdingsData, setHoldingsData] = useState<HoldingsRegisterResponse | null>(null);
  const [holdingsFilter, setHoldingsFilter] = useState<HoldingsFilterMode>('all');
  const [holdingsQuery, setHoldingsQuery] = useState('');
  const [holdingsOffset, setHoldingsOffset] = useState(0);
  const [isLoadingHoldings, setIsLoadingHoldings] = useState(false);
  const [isExportingHoldings, setIsExportingHoldings] = useState(false);
  const holdingsAbortRef = useRef<AbortController | null>(null);

  // Tag filtering, MarcEdit batch operations (with Undo/Redo) & per-file manual edits
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [operations, setOperations] = useState<MarcOperation[]>([]);
  const [undoStack, setUndoStack] = useState<MarcOperation[][]>([]);
  const [redoStack, setRedoStack] = useState<MarcOperation[][]>([]);
  const [perFileEdits, setPerFileEdits] = useState<
    Record<string, Record<number, MarcRecordEditEntry>>
  >({});

  // Split (single file) & Join (multi-file) export controls
  const [splitChunkSize, setSplitChunkSize] = useState('1000');
  const [isSplitting, setIsSplitting] = useState(false);
  const [batchMode, setBatchMode] = useState<'individual' | 'join'>('individual');
  const [joinDedupBy, setJoinDedupBy] = useState<'none' | MarcDedupMatchBy>('none');
  const [joinDedupStrategy, setJoinDedupStrategy] = useState<MarcDedupStrategy>('merge952');

  // Interactive Duplicates Inspector state
  const [dedupMatchBy, setDedupMatchBy] = useState<MarcDedupMatchBy>('smart');
  const [dedupStrategy, setDedupStrategy] = useState<MarcDedupStrategy>('merge952');
  const [marcDupScan, setMarcDupScan] = useState<MarcDuplicateScanResult | null>(null);
  const [isScanningDups, setIsScanningDups] = useState(false);

  // All Records (.mrk) continuous view state (with Global Search & Error Recovery)
  const [allRecordsState, setAllRecordsState] = useState<{
    key: string;
    items: AllRecordItem[];
    matchedRecords: number;
    error: string | null;
  }>({ key: '', items: [], matchedRecords: 0, error: null });
  const [allRecordsOffset, setAllRecordsOffset] = useState(0);
  const [allRecordsLimit, setAllRecordsLimit] = useState(100);
  const [allRecordsQuery, setAllRecordsQuery] = useState('');
  const [allRecordsRetryTick, setAllRecordsRetryTick] = useState(0);

  // QA Report, Live 856$u Link Audit & ISBN/DOI Metadata Enrichment
  const [isExportingQa, setIsExportingQa] = useState(false);
  const [linkAudit, setLinkAudit] = useState<LinkAuditResponse | null>(null);
  const [isCheckingLinks, setIsCheckingLinks] = useState(false);
  const [brokenLinksOnly, setBrokenLinksOnly] = useState(false);
  const [isEnriching, setIsEnriching] = useState(false);
  const [enrichProgress, setEnrichProgress] = useState<{
    done: number;
    total: number;
    enriched: number;
    modeLabel: string;
  } | null>(null);
  const [enrichCursor, setEnrichCursor] = useState<{ full: number; doab: number; viaf: number }>({
    full: 0,
    doab: 0,
    viaf: 0,
  });
  const [copyCatalogOpen, setCopyCatalogOpen] = useState(false);

  // Export feedback
  const [isConverting, setIsConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  // Full-workspace drag overlay & refs
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const linkAbortRef = useRef<AbortController | null>(null);
  const enrichAbortRef = useRef<AbortController | null>(null);
  const dupScanAbortRef = useRef<AbortController | null>(null);
  const dedupMatchByRef = useRef<MarcDedupMatchBy>('smart');
  const sessionByFileRef = useRef<Record<string, string>>({});
  const knownTagsRef = useRef<Set<string>>(new Set());
  const breakerDirtyRef = useRef(false);
  const allRecordsDirtyRef = useRef(false);
  const workspaceEpochRef = useRef(0);
  const tablePreviewOptsRef = useRef<{
    includeLabels: boolean;
    includeIndicators: boolean;
    repeatColumns: boolean;
    includeTags?: string[];
  }>({
    includeLabels: settings.includeLabels,
    includeIndicators: settings.includeIndicators,
    repeatColumns: settings.repeatColumns,
  });

  const safeFileIndex = files.length > 0 ? Math.min(activeFileIndex, files.length - 1) : 0;
  const activeFile = files[safeFileIndex] || null;
  const activeFileKey = activeFile ? `${activeFile.name}-${activeFile.size}` : '';
  const recordEdits = useMemo(
    () => (activeFile ? perFileEdits[activeFile.name] || {} : {}),
    [activeFile, perFileEdits],
  );
  const clearActiveSession = useCallback(() => {
    if (activeFileKey) delete sessionByFileRef.current[activeFileKey];
  }, [activeFileKey]);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      linkAbortRef.current?.abort();
      enrichAbortRef.current?.abort();
      dupScanAbortRef.current?.abort();
      holdingsAbortRef.current?.abort();
    };
  }, []);

  const confirmDiscardUnsaved = useCallback((actionDesc: string): boolean => {
    if (!breakerDirtyRef.current && !allRecordsDirtyRef.current) return true;
    const ok = window.confirm(`You have unsaved edits. Discard them and ${actionDesc}?`);
    if (ok) {
      breakerDirtyRef.current = false;
      allRecordsDirtyRef.current = false;
    }
    return ok;
  }, []);

  const inputFormat = useMemo(
    () => (files.length === 1 ? detectFormat(files[0].name) : null),
    [files],
  );

  const { totalManualEditsCount, totalDeletedRecordsCount } = useMemo(() => {
    let edits = 0;
    let deleted = 0;
    for (const map of Object.values(perFileEdits)) {
      for (const val of Object.values(map || {})) {
        if (val === DELETED_RECORD_SENTINEL) deleted += 1;
        else edits += 1;
      }
    }
    return { totalManualEditsCount: edits, totalDeletedRecordsCount: deleted };
  }, [perFileEdits]);

  const hasActiveEdits = useMemo(() => {
    const enabledOps = operations.filter((o) => o.enabled !== false);
    const hasFilteredTags =
      files.length === 1 && preview !== null && selectedTags.size < preview.tags.length;
    return (
      enabledOps.length > 0 ||
      totalManualEditsCount > 0 ||
      totalDeletedRecordsCount > 0 ||
      hasFilteredTags
    );
  }, [
    files.length,
    operations,
    totalManualEditsCount,
    totalDeletedRecordsCount,
    preview,
    selectedTags,
  ]);

  // Allow exporting/splitting in any format (including same format for .mrc chunk splitting,
  // filtered subset exports, or CSV encoding changes) without requiring a dummy edit.
  const disabledOutputFormat: MarcFormat | null = null;
  const effectiveOutputFormat = settings.outputFormat;

  const allRecordsKey = useMemo(() => {
    if (centerView !== 'all' || !activeFile) return '';
    return JSON.stringify([
      activeFileKey,
      allRecordsOffset,
      allRecordsLimit,
      allRecordsQuery,
      allRecordsRetryTick,
      operations.filter((o) => o.enabled !== false),
      recordEdits,
    ]);
  }, [
    activeFile,
    activeFileKey,
    allRecordsLimit,
    allRecordsOffset,
    allRecordsQuery,
    allRecordsRetryTick,
    centerView,
    operations,
    recordEdits,
  ]);

  useEffect(() => {
    if (!allRecordsKey || !activeFile) return;
    const controller = new AbortController();
    const targetFile = activeFile;
    const targetKey = activeFileKey;

    fetchAllRecordsPage(targetFile, {
      offset: allRecordsOffset,
      limit: allRecordsLimit,
      query: allRecordsQuery,
      operations: operations.filter((o) => o.enabled !== false),
      recordEdits,
      sessionId: sessionByFileRef.current[targetKey] || null,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.sessionId) sessionByFileRef.current[targetKey] = res.sessionId;
        setAllRecordsState({
          key: allRecordsKey,
          items: res.items,
          matchedRecords: res.matchedRecords ?? res.totalRecords,
          error: null,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setAllRecordsState({
          key: allRecordsKey,
          items: [],
          matchedRecords: 0,
          error: err instanceof Error ? err.message : 'Unable to load MARC records.',
        });
      });

    return () => {
      controller.abort();
    };
  }, [
    activeFile,
    activeFileKey,
    allRecordsKey,
    allRecordsLimit,
    allRecordsOffset,
    allRecordsQuery,
    operations,
    recordEdits,
  ]);

  const allRecordsLoading = Boolean(allRecordsKey) && allRecordsState.key !== allRecordsKey;
  const allRecordsItems = allRecordsKey ? allRecordsState.items : [];
  const allRecordsError = allRecordsState.key === allRecordsKey ? allRecordsState.error : null;
  const allRecordsMatched =
    allRecordsState.key === allRecordsKey
      ? allRecordsState.matchedRecords
      : preview?.recordCount ?? 0;

  // Warn before accidental browser tab close/refresh when unsaved edits or queued rules exist
  useEffect(() => {
    const enabledCount = operations.filter((o) => o.enabled !== false).length;
    const hasWork = totalManualEditsCount > 0 || totalDeletedRecordsCount > 0 || enabledCount > 0;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasWork || breakerDirtyRef.current || allRecordsDirtyRef.current) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [operations, totalManualEditsCount, totalDeletedRecordsCount]);

  const runPreview = useCallback(
    (
      targetFile: File | null,
      targetIndex: number,
      targetOps: MarcOperation[],
      targetEdits: Record<number, MarcRecordEditEntry>,
      resetTags: boolean,
      targetKohaMode: boolean,
      skipSummaries = false,
    ) => {
      abortRef.current?.abort();
      if (!targetFile) {
        knownTagsRef.current = new Set();
        setPreview(null);
        setPreviewError(null);
        setSelectedTags(new Set());
        setIsPreviewLoading(false);
        return;
      }

      const fileKey = `${targetFile.name}-${targetFile.size}`;
      const controller = new AbortController();
      abortRef.current = controller;
      setIsPreviewLoading(true);
      setPreviewError(null);

      const tblOpts = tablePreviewOptsRef.current;
      previewFile(targetFile, {
        recordIndex: targetIndex,
        operations: targetOps.filter((o) => o.enabled !== false),
        recordEdits: targetEdits,
        kohaMode: targetKohaMode,
        skipSummaries,
        dedupMatchBy: dedupMatchByRef.current,
        includeLabels: tblOpts.includeLabels,
        includeIndicators: tblOpts.includeIndicators,
        repeatColumns: tblOpts.repeatColumns,
        includeTags: resetTags ? undefined : tblOpts.includeTags,
        sessionId: resetTags ? null : sessionByFileRef.current[fileKey] || null,
        signal: controller.signal,
      })
        .then((result) => {
          if (controller.signal.aborted) return;
          if (result.sessionId) sessionByFileRef.current[fileKey] = result.sessionId;
          setMarcDupScan(null);
          setPreview((prev) => ({
            ...result,
            summaries: result.summaries ?? prev?.summaries,
          }));
          setActiveIndex(result.activeRecordIndex ?? 0);

          const nextTagSet = new Set(result.tags.map((t) => t.tag));
          if (resetTags) {
            knownTagsRef.current = nextTagSet;
            setSelectedTags(new Set(nextTagSet));
          } else {
            const prevKnown = knownTagsRef.current;
            setSelectedTags((prev) => {
              const next = new Set<string>();
              for (const tag of nextTagSet) {
                if (prev.has(tag) || !prevKnown.has(tag)) {
                  next.add(tag);
                }
              }
              return next;
            });
            knownTagsRef.current = nextTagSet;
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setPreviewError(err instanceof Error ? err.message : 'Unable to parse MARC file.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsPreviewLoading(false);
        });
    },
    [],
  );

  const syncFiles = useCallback(
    (nextFiles: File[], preserveOps = false, focusFileIndex = 0) => {
      if (
        (nextFiles.length === 0 || files.length > 0) &&
        !confirmDiscardUnsaved(nextFiles.length === 0 ? 'close the workspace' : 'change loaded files')
      ) {
        return;
      }
      if (nextFiles.length > 0) {
        const limitErr = validateFilesAgainstLimits(nextFiles, limits);
        if (limitErr) {
          setError(limitErr);
          return;
        }
      }
      // Abort any in-flight link check, duplicate scan, holdings load, or chunked enrichment before replacing/clearing files
      workspaceEpochRef.current += 1;
      linkAbortRef.current?.abort();
      enrichAbortRef.current?.abort();
      dupScanAbortRef.current?.abort();
      holdingsAbortRef.current?.abort();
      setMarcDupScan(null);
      setIsScanningDups(false);
      setHoldingsNavFilter('none');
      setHoldingsData(null);
      setHoldingsFilter('all');
      setHoldingsQuery('');
      setHoldingsOffset(0);
      // Clean up server temp cache for removed/closed files immediately
      const remainingKeys = new Set(nextFiles.map((f) => `${f.name}-${f.size}`));
      for (const [k, sid] of Object.entries(sessionByFileRef.current)) {
        if (!remainingKeys.has(k) || !preserveOps) {
          deleteUploadSession(sid);
          delete sessionByFileRef.current[k];
        }
      }

      const clampedFileIdx =
        nextFiles.length > 0
          ? Math.max(0, Math.min(nextFiles.length - 1, focusFileIndex))
          : 0;
      breakerDirtyRef.current = false;
      allRecordsDirtyRef.current = false;
      setFiles(nextFiles);
      setActiveFileIndex(clampedFileIdx);
      setError(null);
      setSuccess(null);
      setInfoNotice(null);
      setLinkAudit(null);
      setSearchQuery('');
      setNavFilter('all');
      setSelectedOrigSet(new Set());
      setLastDeletedBatch([]);
      setTagFilterMode('none');
      setTagFilterCode('');
      setVisibleListCount(120);
      setActiveIndex(0);
      setAllRecordsState({ key: '', items: [], matchedRecords: 0, error: null });
      setAllRecordsOffset(0);
      setAllRecordsQuery('');
      setEnrichCursor({ full: 0, doab: 0, viaf: 0 });

      if (!preserveOps) {
        sessionByFileRef.current = {};
        setOperations([]);
        setUndoStack([]);
        setRedoStack([]);
        setPerFileEdits({});
      } else {
        const remainingNames = new Set(nextFiles.map((f) => f.name));
        setPerFileEdits((prev) => {
          const cleaned: Record<string, Record<number, MarcRecordEditEntry>> = {};
          for (const [fname, map] of Object.entries(prev)) {
            if (remainingNames.has(fname)) cleaned[fname] = map;
          }
          return cleaned;
        });
      }

      if (nextFiles.length > 0) {
        if (nextFiles.length === 1) {
          const detected = detectFormat(nextFiles[0].name);
          if (detected) {
            setSettings((prev) =>
              prev.outputFormat === detected
                ? { ...prev, outputFormat: pickAlternateFormat(detected) }
                : prev,
            );
          }
        }
        setCenterView('breaker');
        const focusedFile = nextFiles[clampedFileIdx];
        const targetEdits = preserveOps ? perFileEdits[focusedFile.name] || {} : {};
        runPreview(
          focusedFile,
          0,
          preserveOps ? operations : [],
          targetEdits,
          true,
          kohaMode,
        );
      } else {
        runPreview(null, 0, [], {}, true, kohaMode);
      }
    },
    [confirmDiscardUnsaved, files.length, kohaMode, limits, operations, perFileEdits, runPreview],
  );

  const handleIncomingHandoff = useCallback(
    (incomingFile: File, sourceLabel: string) => {
      // Ensure unique filename when appending alongside an existing open file
      let safeFile = incomingFile;
      const existingNames = new Set(files.map((f) => f.name.toLowerCase()));
      if (existingNames.has(incomingFile.name.toLowerCase())) {
        const dotIdx = incomingFile.name.lastIndexOf('.');
        const base = dotIdx > 0 ? incomingFile.name.slice(0, dotIdx) : incomingFile.name;
        const ext = dotIdx > 0 ? incomingFile.name.slice(dotIdx) : '.mrk';
        let n = 2;
        while (existingNames.has(`${base}_${n}${ext}`.toLowerCase())) n += 1;
        safeFile = new File([incomingFile], `${base}_${n}${ext}`, { type: incomingFile.type });
      }
      if (files.length === 0) {
        syncFiles([safeFile], false, 0);
      } else {
        syncFiles([...files, safeFile], true, files.length);
      }
      setCenterView('breaker');
      setSuccess(
        `Opened "${safeFile.name}" from ${sourceLabel} in MARC21 Workbench (edit, validate, batch-fix & export).`,
      );
    },
    [files, syncFiles],
  );

  useEffect(() => {
    if (!registerOpenHandler) return;
    registerOpenHandler(handleIncomingHandoff);
    return () => registerOpenHandler(null);
  }, [handleIncomingHandoff, registerOpenHandler]);

  const handleAddFiles = useCallback(
    (incoming: File[], replace = false, focusNew = false) => {
      if (replace) {
        syncFiles(incoming, false, 0);
        return;
      }
      // Preserve identically named files from different folders by disambiguating cleanly instead of silently dropping
      const usedNames = new Set(files.map((f) => f.name.toLowerCase()));
      const disambiguated = incoming.map((f) => {
        if (!usedNames.has(f.name.toLowerCase())) {
          usedNames.add(f.name.toLowerCase());
          return f;
        }
        const dotIdx = f.name.lastIndexOf('.');
        const base = dotIdx > 0 ? f.name.slice(0, dotIdx) : f.name;
        const ext = dotIdx > 0 ? f.name.slice(dotIdx) : '';
        let n = 2;
        while (usedNames.has(`${base}_${n}${ext}`.toLowerCase())) n += 1;
        const nextName = `${base}_${n}${ext}`;
        usedNames.add(nextName.toLowerCase());
        return new File([f], nextName, { type: f.type, lastModified: f.lastModified });
      });
      const unique = [...files, ...disambiguated];
      const focusIdx =
        focusNew && unique.length > files.length
          ? unique.length - 1
          : files.length > 0
            ? safeFileIndex
            : 0;
      syncFiles(unique, files.length > 0, focusIdx);
    },
    [files, safeFileIndex, syncFiles],
  );

  const handleAppendFetchedMrk = useCallback(
    async (newMrkText: string, addedCount: number) => {
      if (!activeFile || !newMrkText.trim()) return;
      if (!confirmDiscardUnsaved('append records')) return;
      try {
        // Decode safely: try strict UTF-8 first, fall back to Windows-1252 so ANSI .mrk files never corrupt!
        const rawBytes = new Uint8Array(await activeFile.arrayBuffer());
        let existingText = '';
        try {
          existingText = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
        } catch {
          existingText = new TextDecoder('windows-1252').decode(rawBytes);
        }
        const combined = existingText.trimEnd()
          ? `${existingText.trimEnd()}\n\n${newMrkText.trim()}`
          : newMrkText.trim();
        const updatedFile = new File([combined], activeFile.name, {
          type: 'text/plain;charset=utf-8',
        });

        // Clear old server session for the previous version of this file
        const prevKey = `${activeFile.name}-${activeFile.size}`;
        if (sessionByFileRef.current[prevKey]) {
          deleteUploadSession(sessionByFileRef.current[prevKey]);
          delete sessionByFileRef.current[prevKey];
        }

        const nextFiles = files.map((f, i) => (i === safeFileIndex ? updatedFile : f));
        const limitErr = validateFilesAgainstLimits(nextFiles, limits);
        if (limitErr) {
          setError(limitErr);
          return;
        }
        const targetRecordIdx = preview?.recordCount ?? 0;
        const targetEdits = perFileEdits[updatedFile.name] || {};
        setFiles(nextFiles);
        setActiveIndex(targetRecordIdx);
        setAllRecordsOffset(0);
        setLinkAudit(null);
        setError(null);
        setInfoNotice(null);
        setSuccess(
          `Added ${addedCount} record${addedCount === 1 ? '' : 's'} to ${updatedFile.name} (now #${targetRecordIdx + 1}).`,
        );
        runPreview(updatedFile, targetRecordIdx, operations, targetEdits, false, kohaMode);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to append fetched MARC record.');
      }
    },
    [
      activeFile,
      confirmDiscardUnsaved,
      files,
      kohaMode,
      limits,
      operations,
      perFileEdits,
      preview,
      runPreview,
      safeFileIndex,
    ],
  );

  const [armedFileIdx, setArmedFileIdx] = useState<number | null>(null);
  const [dragFileIdx, setDragFileIdx] = useState<number | null>(null);
  const [overFileIdx, setOverFileIdx] = useState<number | null>(null);

  useEffect(() => {
    if (armedFileIdx === null) return;
    const reset = () => setArmedFileIdx(null);
    window.addEventListener('mouseup', reset);
    return () => window.removeEventListener('mouseup', reset);
  }, [armedFileIdx]);

  const handleReorderBatchFile = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= files.length ||
      toIdx >= files.length
    ) {
      return;
    }
    const activeTarget = files[safeFileIndex];
    const next = arrayMove(files, fromIdx, toIdx);
    setFiles(next);
    const nextActiveIdx = next.indexOf(activeTarget);
    if (nextActiveIdx >= 0) setActiveFileIndex(nextActiveIdx);
  };

  const handleMoveBatchFile = (fileIdx: number, direction: -1 | 1) => {
    handleReorderBatchFile(fileIdx, fileIdx + direction);
  };

  const handleSelectBatchFile = (fileIdx: number) => {
    if (fileIdx === safeFileIndex || !files[fileIdx]) return;
    if (!confirmDiscardUnsaved('switch files')) return;
    workspaceEpochRef.current += 1;
    linkAbortRef.current?.abort();
    enrichAbortRef.current?.abort();
    dupScanAbortRef.current?.abort();
    holdingsAbortRef.current?.abort();
    setMarcDupScan(null);
    setIsScanningDups(false);
    setHoldingsNavFilter('none');
    setHoldingsData(null);
    setHoldingsFilter('all');
    setHoldingsQuery('');
    setHoldingsOffset(0);
    setSearchQuery('');
    setTagFilterMode('none');
    setTagFilterCode('');
    setAllRecordsState({ key: '', items: [], matchedRecords: 0, error: null });
    setError(null);
    setSuccess(null);
    setInfoNotice(null);
    setActiveFileIndex(fileIdx);
    setActiveIndex(0);
    setNavFilter('all');
    setSelectedOrigSet(new Set());
    setLastDeletedBatch([]);
    setLinkAudit(null);
    setEnrichCursor({ full: 0, doab: 0, viaf: 0 });
    setAllRecordsOffset(0);
    setAllRecordsQuery('');
    const nextFile = files[fileIdx];
    const nextEdits = perFileEdits[nextFile.name] || {};
    runPreview(nextFile, 0, operations, nextEdits, true, kohaMode);
  };

  const handleSelectRecord = useCallback(
    (idx: number, switchingToBreaker = false): boolean => {
      if (idx === activeIndex && (!switchingToBreaker || centerView === 'breaker')) return true;
      if (!confirmDiscardUnsaved('switch records')) return false;
      setActiveIndex(idx);
      if (preview?.recordsWindow && preview.recordsWindow[idx] !== undefined) {
        return true;
      }
      if (activeFile) {
        // Only fetching a new record window — skip resending all 50,000 summaries
        runPreview(activeFile, idx, operations, recordEdits, false, kohaMode, true);
      }
      return true;
    },
    [activeFile, activeIndex, centerView, confirmDiscardUnsaved, kohaMode, operations, preview, recordEdits, runPreview],
  );

  // Power-user keyboard shortcuts: Alt+ArrowDown / Alt+ArrowUp (only while MARC tab is active!)
  useEffect(() => {
    if (!isActive || !activeFile || !preview || preview.recordCount <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleSelectRecord(Math.min(preview.recordCount - 1, activeIndex + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleSelectRecord(Math.max(0, activeIndex - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFile, activeIndex, handleSelectRecord, isActive, preview]);

  const commitOperations = (nextOps: MarcOperation[]): boolean => {
    if (!confirmDiscardUnsaved('update batch rules')) return false;
    setUndoStack((prev) => [...prev.slice(-24), operations]);
    setRedoStack([]);
    setOperations(nextOps);
    setLinkAudit(null);
    setInfoNotice(null);
    setAllRecordsOffset(0);
    if (activeFile) {
      runPreview(activeFile, activeIndex, nextOps, recordEdits, false, kohaMode);
    }
    return true;
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    if (!confirmDiscardUnsaved('undo the last batch rule')) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, operations]);
    setOperations(previous);
    setLinkAudit(null);
    setAllRecordsOffset(0);
    if (activeFile) {
      runPreview(activeFile, activeIndex, previous, recordEdits, false, kohaMode);
    }
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    if (!confirmDiscardUnsaved('redo the batch rule')) return;
    const nextOps = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, operations]);
    setOperations(nextOps);
    setLinkAudit(null);
    setAllRecordsOffset(0);
    if (activeFile) {
      runPreview(activeFile, activeIndex, nextOps, recordEdits, false, kohaMode);
    }
  };

  const handleAddOperation = (op: MarcOperation): boolean => {
    // Stamp owning filename onto single-file-scoped ops so multi-file Batch ZIP / Join never mutate the wrong file
    let stampedOp = op;
    if (
      activeFile &&
      (op.type === 'koha952' || op.type === 'setLeader' || op.type === 'set008') &&
      (op.targetScope === 'current' || op.targetScope === 'selected' || op.targetScope === 'range') &&
      !op.targetFileName
    ) {
      stampedOp = { ...op, targetFileName: activeFile.name };
    }
    return commitOperations([...operations, stampedOp]);
  };

  const handleApplyPreset = (presetOps: MarcOperation[], mode: 'replace' | 'append'): boolean => {
    return commitOperations(mode === 'replace' ? presetOps : [...operations, ...presetOps]);
  };

  const handleToggleOperation = (id: string) => {
    commitOperations(
      operations.map((op) =>
        op.id === id ? { ...op, enabled: op.enabled === false ? true : false } : op,
      ),
    );
  };

  const handleRemoveOperation = (id: string) => {
    commitOperations(operations.filter((op) => op.id !== id));
  };

  const handleReorderOperation = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= operations.length ||
      toIdx >= operations.length
    ) {
      return;
    }
    commitOperations(arrayMove(operations, fromIdx, toIdx));
  };

  const handleMoveOperation = (index: number, direction: -1 | 1) => {
    handleReorderOperation(index, index + direction);
  };

  const handleClearOperations = () => {
    if (operations.length === 0) return;
    commitOperations([]);
  };

  const updateActiveFileEdits = useCallback(
    (nextFileEdits: Record<number, MarcRecordEditEntry>, focusIdx = activeIndex) => {
      if (!activeFile) return;
      breakerDirtyRef.current = false;
      setLinkAudit(null);
      setPerFileEdits((prev) => {
        const next = { ...prev };
        if (Object.keys(nextFileEdits).length === 0) {
          delete next[activeFile.name];
        } else {
          next[activeFile.name] = nextFileEdits;
        }
        return next;
      });
      runPreview(activeFile, focusIdx, operations, nextFileEdits, false, kohaMode);
    },
    [activeFile, activeIndex, kohaMode, operations, runPreview],
  );

  const getOrigIndexForVisible = (visIdx: number): number =>
    preview?.summaries?.[visIdx]?.origIndex ??
    (visIdx === activeIndex && preview?.activeRecordOrigIndex !== undefined
      ? preview.activeRecordOrigIndex
      : visIdx);

  const wrapEditWithActiveOps = (mrk: string): MarcRecordEditEntry => {
    const appliedOpIds = operations.filter((o) => o.enabled !== false).map((o) => o.id);
    return appliedOpIds.length > 0 ? { mrk, appliedOpIds } : mrk;
  };

  const handleSaveRecordEdit = (idx: number, nextMrk: string) => {
    const origKey = getOrigIndexForVisible(idx);
    setLastDeletedBatch([]);
    updateActiveFileEdits({ ...recordEdits, [origKey]: wrapEditWithActiveOps(nextMrk) }, idx);
  };

  const handleSavePageEdits = (editsMap: Record<number, string>) => {
    allRecordsDirtyRef.current = false;
    setLastDeletedBatch([]);
    const wrapped: Record<number, MarcRecordEditEntry> = { ...recordEdits };
    for (const [k, mrk] of Object.entries(editsMap)) {
      wrapped[Number(k)] = wrapEditWithActiveOps(mrk);
    }
    updateActiveFileEdits(wrapped, activeIndex);
    setSuccess(`Applied inline edits to ${Object.keys(editsMap).length} record(s).`);
  };

  const handleRevertRecordEdit = (idx: number) => {
    const origKey = getOrigIndexForVisible(idx);
    const nextEdits = { ...recordEdits };
    delete nextEdits[origKey];
    setLastDeletedBatch([]);
    updateActiveFileEdits(nextEdits, idx);
  };

  const handleToggleSelectOrig = (origIdx: number) => {
    setSelectedOrigSet((prev) => {
      const next = new Set(prev);
      if (next.has(origIdx)) next.delete(origIdx);
      else next.add(origIdx);
      return next;
    });
  };

  const handleDeleteRecordsByOrig = (origIndices: number[], description?: string) => {
    const uniqueOrigs = Array.from(new Set(origIndices)).filter(
      (n) => Number.isInteger(n) && n >= 0,
    );
    if (uniqueOrigs.length === 0) return;
    if (!confirmDiscardUnsaved('delete the selected record(s)')) return;

    const nextEdits: Record<number, MarcRecordEditEntry> = { ...recordEdits };
    for (const orig of uniqueOrigs) {
      nextEdits[orig] = DELETED_RECORD_SENTINEL;
    }

    setSelectedOrigSet((prev) => {
      const next = new Set(prev);
      for (const orig of uniqueOrigs) next.delete(orig);
      return next;
    });
    setLastDeletedBatch(uniqueOrigs);

    const remainingCount = Math.max(0, (preview?.recordCount ?? 0) - uniqueOrigs.length);
    const nextFocusIdx = remainingCount > 0 ? Math.min(activeIndex, remainingCount - 1) : 0;
    setError(null);
    setSuccess(
      uniqueOrigs.length === 1
        ? `Deleted ${description || '1 record'}. Restore anytime from Deleted or Undo.`
        : `Deleted ${uniqueOrigs.length} records. Restore anytime from Deleted or Undo.`,
    );
    updateActiveFileEdits(nextEdits, nextFocusIdx);
  };

  const handleRestoreDeleted = (origIndices: number[]) => {
    const uniqueOrigs = Array.from(new Set(origIndices));
    if (uniqueOrigs.length === 0) return;
    if (!confirmDiscardUnsaved('restore deleted records')) return;

    const nextEdits: Record<number, MarcRecordEditEntry> = { ...recordEdits };
    for (const orig of uniqueOrigs) {
      if (nextEdits[orig] === DELETED_RECORD_SENTINEL) {
        delete nextEdits[orig];
      }
    }
    const remainingDeleted = Object.values(nextEdits).filter(
      (v) => v === DELETED_RECORD_SENTINEL,
    ).length;
    if (remainingDeleted === 0 && navFilter === 'deleted') {
      setNavFilter('all');
    }
    setLastDeletedBatch([]);
    setError(null);
    setSuccess(
      uniqueOrigs.length === 1
        ? 'Restored 1 deleted record.'
        : `Restored ${uniqueOrigs.length} deleted records.`,
    );
    updateActiveFileEdits(nextEdits, activeIndex);
  };

  // Atomic Keep Richest Only (prevents stale closure race where delete overwrites restore!)
  const handleKeepOnlyRecordInGroup = (keepOrigIdx: number, dropOrigIndices: number[]) => {
    if (!confirmDiscardUnsaved('resolve this duplicate group')) return;
    const nextEdits: Record<number, MarcRecordEditEntry> = { ...recordEdits };
    if (nextEdits[keepOrigIdx] === DELETED_RECORD_SENTINEL) {
      delete nextEdits[keepOrigIdx];
    }
    const uniqueDrops = Array.from(new Set(dropOrigIndices)).filter((n) => n !== keepOrigIdx);
    for (const orig of uniqueDrops) {
      nextEdits[orig] = DELETED_RECORD_SENTINEL;
    }
    setSelectedOrigSet((prev) => {
      const next = new Set(prev);
      for (const orig of uniqueDrops) next.delete(orig);
      return next;
    });
    setLastDeletedBatch(uniqueDrops);
    setError(null);
    setSuccess(`Kept richest record and marked ${uniqueDrops.length} duplicate(s) deleted.`);
    const remainingCount = Math.max(0, (preview?.recordCount ?? 0) - uniqueDrops.length);
    updateActiveFileEdits(nextEdits, remainingCount > 0 ? Math.min(activeIndex, remainingCount - 1) : 0);
  };

  const handleUndoLastDelete = () => {
    if (lastDeletedBatch.length === 0) return;
    handleRestoreDeleted(lastDeletedBatch);
  };

  const handleToggleKohaMode = (checked: boolean) => {
    setKohaMode(checked);
    if (activeFile) {
      runPreview(activeFile, activeIndex, operations, recordEdits, false, checked);
    }
  };

  const isQuickFixQueued = (fixable: FixableWarningKind) =>
    operations.some((op) => {
      if (op.enabled === false) return false;
      if (fixable === 'deduplicate') {
        return op.type === 'deduplicate' && (op.by === '001' || op.by === 'smart');
      }
      return op.type === fixable;
    });

  const handleQuickFixFromWarning = (fixable: FixableWarningKind) => {
    if (isQuickFixQueued(fixable)) return;
    if (fixable === 'fixIndicators') {
      handleAddOperation({ id: generateId(), enabled: true, type: 'fixIndicators', label: 'Fix 245 non-filing indicators' });
    } else if (fixable === 'normalizeLeader') {
      handleAddOperation({ id: generateId(), enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' });
    } else if (fixable === 'generateRda') {
      handleAddOperation({ id: generateId(), enabled: true, type: 'generateRda', label: 'Generate RDA 336/337/338' });
    } else if (fixable === 'generate008') {
      handleAddOperation({ id: generateId(), enabled: true, type: 'generate008', label: 'Generate 008 fixed field (if missing)' });
    } else if (fixable === 'deduplicate') {
      handleAddOperation({
        id: generateId(),
        enabled: true,
        type: 'deduplicate',
        by: '001',
        strategy: 'merge952',
        label: 'Deduplicate (=001 · Merge 952)',
      });
    } else if (fixable === 'fixRepeatable100') {
      handleAddOperation({ id: generateId(), enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' });
    }
  };

  const buildExportOptions = (forSingle = true, filterQuery?: string) => {
    const activeOps = operations.filter((o) => o.enabled !== false);
    const includeTags =
      forSingle && preview && selectedTags.size < preview.tags.length
        ? Array.from(selectedTags)
        : undefined;
    return {
      includeLabels: settings.includeLabels,
      includeIndicators: settings.includeIndicators,
      repeatColumns: settings.repeatColumns,
      filterQuery: filterQuery?.trim() || undefined,
      csvEncoding: effectiveOutputFormat === 'csv' ? settings.csvEncoding : undefined,
      includeTags,
      operations: activeOps.length > 0 ? activeOps : undefined,
      recordEdits: forSingle && Object.keys(recordEdits).length > 0 ? recordEdits : undefined,
    };
  };

  const handleExportMatchingSubset = async (query: string) => {
    if (!activeFile || !query.trim()) return;
    if (preview && selectedTags.size === 0) {
      setError('Select at least one MARC tag in the Tags tab before exporting.');
      return;
    }
    setIsConverting(true);
    setError(null);
    setSuccess(null);
    setLastDeletedBatch([]);
    try {
      const result = await convertFile(
        activeFile,
        effectiveOutputFormat,
        buildExportOptions(true, query),
        sessionByFileRef.current[activeFileKey] || null,
        clearActiveSession,
      );
      const base = result.filename.replace(/\.([^.]+)$/, '');
      const ext = result.filename.split('.').pop() || effectiveOutputFormat;
      const subsetName = `${base}_filtered.${ext}`;
      downloadBlob(result.blob, subsetName);
      setSuccess(
        `Exported ${result.recordCount.toLocaleString()} matching records for "${query}" → ${subsetName}`,
      );
      onRecordHistory({
        id: generateId(),
        tool: 'marc',
        filename: `${activeFile.name} (filtered)`,
        outputFilename: subsetName,
        outputLabel: `subset ${effectiveOutputFormat}`,
        recordCount: result.recordCount,
        warningsCount: result.warnings.length,
        timestamp: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Subset export failed.');
    } finally {
      setIsConverting(false);
    }
  };

  const handleConvert = async () => {
    if (files.length === 0) return;
    setIsConverting(true);
    setError(null);
    setSuccess(null);
    setLastDeletedBatch([]);

    try {
      if (files.length === 1) {
        if (!inputFormat) {
          throw new Error('Unrecognized file format. Use .mrc, .mrk, .xml, .csv, .xlsx, or .xls.');
        }
        const result = await convertFile(
          files[0],
          effectiveOutputFormat,
          buildExportOptions(true),
          sessionByFileRef.current[activeFileKey] || null,
          clearActiveSession,
        );
        downloadBlob(result.blob, result.filename);
        setSuccess(`Saved ${result.recordCount.toLocaleString()} records → ${result.filename}`);
        onRecordHistory({
          id: generateId(),
          tool: 'marc',
          filename: files[0].name,
          outputFilename: result.filename,
          outputLabel:
            effectiveOutputFormat === 'csv'
              ? `csv (${getCsvEncodingMeta(settings.csvEncoding).shortLabel})`
              : effectiveOutputFormat,
          recordCount: result.recordCount,
          warningsCount: result.warnings.length,
          timestamp: Date.now(),
        });
      } else if (batchMode === 'join') {
        const result = await joinMarcFiles(
          files,
          effectiveOutputFormat,
          joinDedupBy,
          buildExportOptions(false),
          perFileEdits,
          joinDedupBy !== 'none' ? joinDedupStrategy : undefined,
          activeFile?.name,
        );
        downloadBlob(result.blob, result.filename);
        setSuccess(
          `Merged ${files.length} files (${result.recordCount.toLocaleString()} records) → ${result.filename}`,
        );
        onRecordHistory({
          id: generateId(),
          tool: 'marc',
          filename: `${files.length} files (merged)`,
          outputFilename: result.filename,
          outputLabel:
            effectiveOutputFormat === 'csv'
              ? `merged csv (${getCsvEncodingMeta(settings.csvEncoding).shortLabel})`
              : `merged ${effectiveOutputFormat}`,
          recordCount: result.recordCount,
          warningsCount: result.warnings.length,
          timestamp: Date.now(),
        });
      } else {
        const result = await convertBatch(
          files,
          effectiveOutputFormat,
          buildExportOptions(false),
          perFileEdits,
          activeFile?.name,
        );
        downloadBlob(result.blob, result.filename);
        setSuccess(
          `Converted ${result.fileCount} files (${result.recordCount.toLocaleString()} records) → ${result.filename}`,
        );
        onRecordHistory({
          id: generateId(),
          tool: 'marc',
          filename: `${files.length} files (batch)`,
          outputFilename: result.filename,
          outputLabel:
            effectiveOutputFormat === 'csv'
              ? `csv (${getCsvEncodingMeta(settings.csvEncoding).shortLabel}) zip`
              : `${effectiveOutputFormat} zip`,
          recordCount: result.recordCount,
          warningsCount: result.warningsCount,
          timestamp: Date.now(),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsConverting(false);
    }
  };

  const handleSplitDownload = async () => {
    if (!activeFile) return;
    const chunkNum = Math.max(1, parseInt(splitChunkSize, 10) || 1000);
    setIsSplitting(true);
    setError(null);
    setSuccess(null);
    setInfoNotice(null);
    setLastDeletedBatch([]);

    try {
      const result = await splitMarcFile(
        activeFile,
        effectiveOutputFormat,
        chunkNum,
        buildExportOptions(true),
        sessionByFileRef.current[activeFileKey] || null,
        clearActiveSession,
      );
      downloadBlob(result.blob, result.filename);
      setSuccess(
        `Split ${result.recordCount.toLocaleString()} ${result.recordCount === 1 ? 'record' : 'records'} into ${result.fileCount} ${result.fileCount === 1 ? 'part' : 'parts'} → ${result.filename}`,
      );
      onRecordHistory({
        id: generateId(),
        tool: 'marc',
        filename: activeFile.name,
        outputFilename: result.filename,
        outputLabel: `split ${effectiveOutputFormat} (${result.fileCount} parts)`,
        recordCount: result.recordCount,
        warningsCount: result.warningsCount,
        timestamp: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Split failed.');
    } finally {
      setIsSplitting(false);
    }
  };

  const handleDownloadQaReport = async () => {
    if (!activeFile) return;
    setIsExportingQa(true);
    setError(null);
    setLastDeletedBatch([]);
    try {
      const { blob, filename } = await downloadMarcQaReport(
        activeFile,
        buildExportOptions(true),
        sessionByFileRef.current[activeFileKey] || null,
        clearActiveSession,
      );
      downloadBlob(blob, filename);
      setSuccess(`Downloaded QA Audit Report → ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QA report export failed.');
    } finally {
      setIsExportingQa(false);
    }
  };

  const handleCreateBlankRecord = () => {
    const blankMrk = buildBlankMarcRecordMrk();
    if (!activeFile) {
      const freshFile = new File([`${blankMrk}\n`], 'new_catalog.mrk', {
        type: 'text/plain;charset=utf-8',
      });
      syncFiles([freshFile], false, 0);
      setCenterView('breaker');
      setSuccess('Created a new Koha/RDA MARC21 record template — edit fields in Breaker and Export.');
      return;
    }
    if (activeFile.name.toLowerCase().endsWith('.mrk')) {
      handleAppendFetchedMrk(blankMrk, 1);
      setCenterView('breaker');
      return;
    }
    // Non-.mrk open file: create a new .mrk file alongside in queue so original binary stays untouched
    const existingNames = new Set(files.map((f) => f.name.toLowerCase()));
    let name = 'new_catalog.mrk';
    let n = 2;
    while (existingNames.has(name.toLowerCase())) {
      name = `new_catalog_${n}.mrk`;
      n += 1;
    }
    const freshFile = new File([`${blankMrk}\n`], name, { type: 'text/plain;charset=utf-8' });
    handleAddFiles([freshFile], false, true);
    setCenterView('breaker');
    setSuccess(`Created new blank MARC21 file "${name}" and opened it in Breaker.`);
  };

  const handleRunLinkAudit = async (batchSize = 50, append = false) => {
    if (!activeFile) return;
    linkAbortRef.current?.abort();
    const controller = new AbortController();
    linkAbortRef.current = controller;
    setIsCheckingLinks(true);
    setError(null);
    const offset = append && linkAudit ? (linkAudit.summary.nextOffset ?? linkAudit.results.length) : 0;
    try {
      const result = await checkMarcLinks(
        activeFile,
        buildExportOptions(true),
        sessionByFileRef.current[activeFileKey] || null,
        batchSize,
        controller.signal,
        offset,
        clearActiveSession,
      );
      if (!controller.signal.aborted) {
        if (append && linkAudit) {
          const combined = [...linkAudit.results, ...result.results];
          setLinkAudit({
            results: combined,
            summary: {
              totalUniqueUrls: result.summary.totalUniqueUrls,
              offset: 0,
              checked: combined.length,
              nextOffset: result.summary.nextOffset ?? combined.length,
              hasMore: result.summary.hasMore,
              ok: combined.filter((r) => r.state === 'ok' || r.state === 'redirect').length,
              restricted: combined.filter((r) => r.state === 'restricted').length,
              broken: combined.filter(
                (r) => r.state === 'broken' || r.state === 'timeout' || r.state === 'blocked',
              ).length,
            },
          });
        } else {
          setLinkAudit(result);
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Link audit failed.');
      }
    } finally {
      if (!controller.signal.aborted) setIsCheckingLinks(false);
    }
  };

  const handleDeleteBrokenLinkRecords = (visibleIndices: number[]) => {
    const origs = visibleIndices.map((vIdx) => getOrigIndexForVisible(vIdx));
    handleDeleteRecordsByOrig(origs, `${origs.length} broken-link record(s)`);
  };

  const handleCancelLinkAudit = () => {
    linkAbortRef.current?.abort();
    setIsCheckingLinks(false);
  };

  const handleEnrichRecords = async (
    indices: number[],
    flags?: { includeCoverLink?: boolean; doabOnly?: boolean; standardizeAuthors?: boolean },
  ) => {
    if (!activeFile || indices.length === 0) return;
    enrichAbortRef.current?.abort();
    const controller = new AbortController();
    enrichAbortRef.current = controller;
    setIsEnriching(true);
    setError(null);
    setSuccess(null);
    setInfoNotice(null);
    setLastDeletedBatch([]);

    const modeKey: 'full' | 'doab' | 'viaf' = flags?.doabOnly
      ? 'doab'
      : flags?.standardizeAuthors
        ? 'viaf'
        : 'full';
    const modeLabel = flags?.doabOnly
      ? 'Unpaywall / DOAB Open Access'
      : flags?.standardizeAuthors
        ? 'VIAF Authority'
        : 'LoC / Harvard / OpenLibrary / Google Books / Unpaywall / CrossRef';

    const startEpoch = workspaceEpochRef.current;
    const CHUNK_SIZE = 25;
    let accumulatedEdits: Record<number, MarcRecordEditEntry> = { ...recordEdits };
    const activeOpIdsSnapshot = operations.filter((o) => o.enabled !== false).map((o) => o.id);
    let totalChecked = 0;
    let totalEnriched = 0;
    let lastProcessedIdx = -1;
    let firstReason = '';
    const isMultiChunk = indices.length > 1;

    if (isMultiChunk) {
      setEnrichProgress({ done: 0, total: indices.length, enriched: 0, modeLabel });
    }

    try {
      for (let start = 0; start < indices.length; start += CHUNK_SIZE) {
        if (controller.signal.aborted || workspaceEpochRef.current !== startEpoch) break;
        const chunk = indices.slice(start, start + CHUNK_SIZE);
        const res = await enrichMarcRecordsApi(
          activeFile,
          chunk,
          { ...buildExportOptions(true), recordEdits: Object.keys(accumulatedEdits).length > 0 ? accumulatedEdits : undefined },
          sessionByFileRef.current[activeFileKey] || null,
          controller.signal,
          flags,
          clearActiveSession,
        );
        if (controller.signal.aborted || workspaceEpochRef.current !== startEpoch) break;

        totalChecked += res.checked;
        totalEnriched += res.enrichedCount;
        lastProcessedIdx = Math.max(lastProcessedIdx, chunk[chunk.length - 1]);
        if (!firstReason && res.details?.[0]?.reason) {
          firstReason = res.details[0].reason;
        }
        if (res.enrichedCount > 0) {
          const wrappedChunk: Record<number, MarcRecordEditEntry> = {};
          for (const [k, mrk] of Object.entries(res.edits)) {
            wrappedChunk[Number(k)] =
              activeOpIdsSnapshot.length > 0
                ? { mrk, appliedOpIds: activeOpIdsSnapshot }
                : mrk;
          }
          accumulatedEdits = { ...accumulatedEdits, ...wrappedChunk };
        }
        if (isMultiChunk) {
          setEnrichProgress({
            done: Math.min(indices.length, start + chunk.length),
            total: indices.length,
            enriched: totalEnriched,
            modeLabel,
          });
        }
      }

      // Guard against file switch or workspace close mid-enrichment (prevents File A bleeding onto File B!)
      if (workspaceEpochRef.current !== startEpoch) return;

      if (totalEnriched > 0) {
        updateActiveFileEdits(accumulatedEdits, activeIndex);
      }
      if (isMultiChunk && lastProcessedIdx >= 0) {
        setEnrichCursor((prev) => ({ ...prev, [modeKey]: lastProcessedIdx + 1 }));
      }

      if (controller.signal.aborted) {
        if (totalChecked > 0) {
          if (totalEnriched > 0) {
            setSuccess(
              `Stopped after ${totalChecked} record(s) — kept ${totalEnriched} enriched record(s).`,
            );
          } else {
            setInfoNotice(`Stopped after checking ${totalChecked} record(s) — 0 records needed updates.`);
          }
        }
      } else if (totalEnriched > 0) {
        setSuccess(
          `Enriched ${totalEnriched} of ${totalChecked} record(s) via ${modeLabel}.`,
        );
      } else {
        setInfoNotice(
          `Checked ${totalChecked} record(s): ${firstReason || `No new metadata found in ${modeLabel}.`}`,
        );
      }
    } catch (err) {
      if (workspaceEpochRef.current !== startEpoch) return;
      if (totalEnriched > 0) {
        updateActiveFileEdits(accumulatedEdits, activeIndex);
      }
      if (isMultiChunk && lastProcessedIdx >= 0) {
        setEnrichCursor((prev) => ({ ...prev, [modeKey]: lastProcessedIdx + 1 }));
      }
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Metadata enrichment failed.');
      } else if (totalChecked > 0) {
        setSuccess(
          `Stopped after ${totalChecked} record(s) — kept ${totalEnriched} enriched record(s).`,
        );
      }
    } finally {
      if (workspaceEpochRef.current === startEpoch) {
        setIsEnriching(false);
        setEnrichProgress(null);
      }
    }
  };

  const handleCancelEnrich = () => {
    enrichAbortRef.current?.abort();
  };

  const handleSelectCenterView = (viewKey: CenterView) => {
    if (viewKey === centerView) return;
    if (!confirmDiscardUnsaved('switch views')) return;
    setCenterView(viewKey);
  };

  const handleChangeMarcDedupMatchBy = async (nextMatch: MarcDedupMatchBy) => {
    setDedupMatchBy(nextMatch);
    dedupMatchByRef.current = nextMatch;
    if (!activeFile) return;
    dupScanAbortRef.current?.abort();
    const controller = new AbortController();
    dupScanAbortRef.current = controller;
    setIsScanningDups(true);
    try {
      const res = await scanMarcDuplicatesApi(activeFile, {
        matchBy: nextMatch,
        operations: operations.filter((o) => o.enabled !== false),
        recordEdits,
        sessionId: sessionByFileRef.current[activeFileKey] || null,
        onSessionExpired: clearActiveSession,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setMarcDupScan(res);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Duplicate scan failed.');
      }
    } finally {
      if (!controller.signal.aborted) setIsScanningDups(false);
    }
  };

  const handleQueueMarcAutoDedup = () => {
    const mShort =
      dedupMatchBy === 'smart'
        ? 'Smart'
        : dedupMatchBy === '952p'
          ? '952$p'
          : `=${dedupMatchBy}`;
    const sShort =
      dedupStrategy === 'merge952'
        ? 'Merge 952'
        : dedupStrategy === 'merge'
          ? 'Merge Best + 952'
          : dedupStrategy === 'richest'
            ? 'Keep Richest'
            : dedupStrategy === 'last'
              ? 'Keep Last'
              : 'Keep First';
    const queued = handleAddOperation({
      id: generateId(),
      enabled: true,
      type: 'deduplicate',
      by: dedupMatchBy,
      strategy: dedupStrategy,
      label: `Deduplicate (${mShort} · ${sShort})`,
    });
    if (queued) {
      setSuccess(
        `Queued Deduplicate (${mShort} · ${sShort}) in Batch Tools — inspect Diff tab or Undo anytime.`,
      );
    }
  };

  const activeDupGroups = marcDupScan?.duplicateGroups ?? preview?.duplicateGroups ?? [];
  const activeDupCount = marcDupScan?.duplicateCount ?? preview?.duplicateCount ?? 0;
  const activeDupReasons = marcDupScan?.duplicateReasons ?? preview?.duplicateReasons ?? {};
  const activeDupTruncated = marcDupScan?.truncatedGroups ?? preview?.truncatedGroups ?? false;

  const deletedOrigSet = useMemo(() => {
    const s = new Set<number>();
    for (const [k, v] of Object.entries(recordEdits)) {
      if (v === DELETED_RECORD_SENTINEL) {
        const n = Number(k);
        if (Number.isInteger(n) && n >= 0) s.add(n);
      }
    }
    return s;
  }, [recordEdits]);

  const handleAllRecordsPageChange = (nextOffset: number, nextLimit?: number) => {
    setAllRecordsOffset(nextOffset);
    if (nextLimit !== undefined) setAllRecordsLimit(nextLimit);
  };

  const handleAllRecordsSearch = useCallback((q: string) => {
    setAllRecordsQuery(q);
    setAllRecordsOffset(0);
  }, []);

  const holdingsSummary = preview?.holdingsSummary ?? preview?.kohaReadiness?.holdingsSummary ?? null;

  const loadHoldingsRegister = useCallback(
    async (
      nextFilter: HoldingsFilterMode = holdingsFilter,
      nextQuery: string = holdingsQuery,
      nextOffset: number = holdingsOffset,
    ) => {
      if (!activeFile) return;
      holdingsAbortRef.current?.abort();
      const controller = new AbortController();
      holdingsAbortRef.current = controller;
      setIsLoadingHoldings(true);
      try {
        const res = await fetchMarcHoldingsApi(activeFile, {
          filter: nextFilter,
          query: nextQuery,
          offset: nextOffset,
          limit: 100,
          operations: operations.filter((o) => o.enabled !== false),
          recordEdits,
          sessionId: sessionByFileRef.current[activeFileKey] || null,
          onSessionExpired: clearActiveSession,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setHoldingsData(res);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Failed to load holdings register.');
        }
      } finally {
        if (!controller.signal.aborted) setIsLoadingHoldings(false);
      }
    },
    [activeFile, activeFileKey, clearActiveSession, holdingsFilter, holdingsOffset, holdingsQuery, operations, recordEdits],
  );

  // Inline edit or delete a single 952 item directly inside Holdings Register
  const mutateSingleHoldingItem = useCallback(
    async (
      bibIndex: number,
      origIndex: number,
      itemOccurrence: number,
      action: { type: 'update'; patch: HoldingItemPatch } | { type: 'delete' },
    ) => {
      if (!activeFile) return;
      let bibMrk = preview?.recordsWindow?.[bibIndex];
      if (!bibMrk) {
        const page = await previewFile(activeFile, {
          recordIndex: bibIndex,
          operations: operations.filter((o) => o.enabled !== false),
          recordEdits,
          kohaMode,
          skipSummaries: true,
          sessionId: sessionByFileRef.current[activeFileKey] || null,
        });
        bibMrk = page.recordsWindow?.[bibIndex] || page.activeRecordMrk || '';
      }
      if (!bibMrk) return;

      const lines = bibMrk.split(/\r?\n/);
      let occSeen = 0;
      const nextLines: string[] = [];
      let changed = false;

      const updateSubfieldInLine = (line: string, code: string, val: string): string => {
        const cleanVal = val.trim().replace(/\$/g, '{dollar}');
        const match = line.match(/^(=952\s\s?)(..)(.*)$/);
        if (!match) return line;
        const [, prefix, inds, body] = match;
        const parts = body.split(/(?=\$[0-9A-Za-z])/).filter(Boolean);
        // Remove any duplicate occurrences of `$code` (e.g. repeated `$z`) so saving never doubles values
        const firstIdx = parts.findIndex((p) => p.startsWith(`$${code}`));
        const deduped = parts.filter((p, i) => !p.startsWith(`$${code}`) || i === firstIdx);
        const idx = deduped.findIndex((p) => p.startsWith(`$${code}`));
        if (cleanVal === '') {
          if (idx >= 0) deduped.splice(idx, 1);
        } else if (idx >= 0) {
          deduped[idx] = `$${code}${cleanVal}`;
        } else {
          deduped.push(`$${code}${cleanVal}`);
        }
        return `${prefix}${inds}${deduped.join('')}`;
      };

      const readSubfieldInLine = (line: string, code: string): string => {
        const match = line.match(/^(=952\s\s?)(..)(.*)$/);
        if (!match) return '';
        const part = match[3]
          .split(/(?=\$[0-9A-Za-z])/)
          .find((p) => p.startsWith(`$${code}`));
        return part ? part.slice(2).trim() : '';
      };

      for (const line of lines) {
        if (/^=952(?:\s|$)/.test(line)) {
          occSeen += 1;
          if (occSeen === itemOccurrence) {
            changed = true;
            if (action.type === 'delete') continue;
            let updatedLine = line;
            const p = action.patch;
            if (p.homeBranch !== undefined) {
              const prevA = readSubfieldInLine(updatedLine, 'a');
              const prevB = readSubfieldInLine(updatedLine, 'b');
              updatedLine = updateSubfieldInLine(updatedLine, 'a', p.homeBranch);
              // Only mirror $a -> $b if $b was blank or previously matched $a (never clobber distinct multi-branch $b!)
              if (p.homeBranch.trim() && (!prevB || prevB === prevA)) {
                updatedLine = updateSubfieldInLine(updatedLine, 'b', p.homeBranch);
              }
            }
            if (p.location !== undefined) updatedLine = updateSubfieldInLine(updatedLine, 'c', p.location);
            if (p.itemType !== undefined) updatedLine = updateSubfieldInLine(updatedLine, 'y', p.itemType);
            if (p.callNumber !== undefined) updatedLine = updateSubfieldInLine(updatedLine, 'o', p.callNumber);
            if (p.barcode !== undefined) updatedLine = updateSubfieldInLine(updatedLine, 'p', p.barcode);
            if (p.publicNote !== undefined) updatedLine = updateSubfieldInLine(updatedLine, 'z', p.publicNote);
            nextLines.push(updatedLine);
            continue;
          }
        }
        nextLines.push(line);
      }

      if (!changed) return;
      const updatedMrk = nextLines.join('\n');
      const appliedOpIds = operations.filter((o) => o.enabled !== false).map((o) => o.id);
      const entry: MarcRecordEditEntry =
        appliedOpIds.length > 0 ? { mrk: updatedMrk, appliedOpIds } : updatedMrk;
      updateActiveFileEdits({ ...recordEdits, [origIndex]: entry }, activeIndex);
      setSuccess(
        action.type === 'delete'
          ? `Removed 952 item #${itemOccurrence} from Bib #${bibIndex + 1}.`
          : `Updated 952 item #${itemOccurrence} on Bib #${bibIndex + 1}.`,
      );
    },
    [activeFile, activeFileKey, activeIndex, kohaMode, operations, preview?.recordsWindow, recordEdits, updateActiveFileEdits],
  );

  useEffect(() => {
    if (centerView !== 'holdings' || !activeFile) return;
    const timer = setTimeout(() => {
      void loadHoldingsRegister(holdingsFilter, holdingsQuery, holdingsOffset);
    }, 180);
    return () => {
      clearTimeout(timer);
      holdingsAbortRef.current?.abort();
    };
  }, [activeFile, centerView, holdingsFilter, holdingsOffset, holdingsQuery, loadHoldingsRegister]);

  const handleExportHoldings = async (format: 'csv' | 'xlsx') => {
    if (!activeFile) return;
    setIsExportingHoldings(true);
    setError(null);
    setSuccess(null);
    try {
      const { blob, filename, recordCount } = await exportMarcHoldingsApi(activeFile, {
        format,
        filter: holdingsFilter,
        query: holdingsQuery,
        csvEncoding: settings.csvEncoding,
        operations: operations.filter((o) => o.enabled !== false),
        recordEdits,
        sessionId: sessionByFileRef.current[activeFileKey] || null,
        onSessionExpired: clearActiveSession,
      });
      downloadBlob(blob, filename);
      setSuccess(`Exported ${recordCount.toLocaleString()} holdings rows → ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Holdings export failed.');
    } finally {
      setIsExportingHoldings(false);
    }
  };

  const handleQuickFilterHoldings = (
    mode: 'has952' | 'missing952' | 'multi952' | 'missingBarcode' | 'duplicateBarcode',
  ) => {
    setNavFilter('all');
    setTagFilterMode('none');
    setTagFilterCode('');
    setHoldingsNavFilter((prev) => (prev === mode ? 'none' : mode));
    setVisibleListCount(120);
  };

  const handleOpenHoldingsTab = (filter: HoldingsFilterMode = 'all') => {
    if (!confirmDiscardUnsaved('open the Holdings Register')) return;
    setHoldingsFilter(filter);
    setHoldingsOffset(0);
    setCenterView('holdings');
  };

  // Keep Table Preview synced with Export CSV/Excel options ONLY when table-specific display toggles change
  // (never aborting full runPreview summaries when batch ops or record edits run!)
  const selectedTagsKey = useMemo(
    () => (preview && selectedTags.size < preview.tags.length ? Array.from(selectedTags).sort().join(',') : ''),
    [preview, selectedTags],
  );
  const tableOptsSig = `${settings.includeLabels}|${settings.includeIndicators}|${settings.repeatColumns}|${selectedTagsKey}`;
  const prevTableOptsSigRef = useRef(tableOptsSig);
  useEffect(() => {
    tablePreviewOptsRef.current = {
      includeLabels: settings.includeLabels,
      includeIndicators: settings.includeIndicators,
      repeatColumns: settings.repeatColumns,
      includeTags: selectedTagsKey ? selectedTagsKey.split(',') : undefined,
    };
    const changed = prevTableOptsSigRef.current !== tableOptsSig;
    prevTableOptsSigRef.current = tableOptsSig;
    if (changed && centerView === 'table' && activeFile) {
      const timer = setTimeout(() => {
        runPreview(activeFile, activeIndex, operations, recordEdits, false, kohaMode, true);
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [
    activeFile,
    activeIndex,
    centerView,
    kohaMode,
    operations,
    recordEdits,
    runPreview,
    selectedTagsKey,
    settings.includeIndicators,
    settings.includeLabels,
    settings.repeatColumns,
    tableOptsSig,
  ]);

  const { selectedActiveIndices, selectedActiveOrigIndices } = useMemo(() => {
    if (selectedOrigSet.size === 0 || !preview?.summaries) {
      return { selectedActiveIndices: [] as number[], selectedActiveOrigIndices: [] as number[] };
    }
    const vis: number[] = [];
    const origs: number[] = [];
    for (const item of preview.summaries) {
      const orig = item.origIndex ?? item.index;
      if (selectedOrigSet.has(orig)) {
        vis.push(item.index);
        origs.push(orig);
      }
    }
    return { selectedActiveIndices: vis, selectedActiveOrigIndices: origs };
  }, [preview, selectedOrigSet]);

  const filteredSummaries = useMemo(() => {
    const all = preview?.summaries || [];
    const q = searchQuery.trim().toLowerCase();
    const cleanTag = tagFilterCode.trim().toUpperCase();
    return all.filter((item) => {
      if (navFilter === 'warnings' && item.warningCount === 0) return false;
      if (holdingsNavFilter === 'has952' && (item.itemCount ?? 0) === 0) return false;
      if (holdingsNavFilter === 'missing952' && (item.itemCount ?? 0) > 0) return false;
      if (holdingsNavFilter === 'multi952' && (item.itemCount ?? 0) < 2) return false;
      if (holdingsNavFilter === 'missingBarcode' && (item.missingBarcodeCount ?? 0) === 0) return false;
      if (holdingsNavFilter === 'duplicateBarcode' && !item.hasDuplicateBarcode) return false;
      if (tagFilterMode !== 'none' && cleanTag.length === 3 && Array.isArray(item.tags)) {
        const hasTag = item.tags.some((t) => t.toUpperCase() === cleanTag);
        if (tagFilterMode === 'has' && !hasTag) return false;
        if (tagFilterMode === 'missing' && hasTag) return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.isbn.toLowerCase().includes(q) ||
        item.controlNumber.toLowerCase().includes(q) ||
        String(item.index + 1) === q
      );
    });
  }, [holdingsNavFilter, navFilter, preview, searchQuery, tagFilterCode, tagFilterMode]);

  const deletedSummaries = useMemo(() => preview?.deletedSummaries || [], [preview]);

  const filteredDeletedSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return deletedSummaries;
    return deletedSummaries.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.isbn.toLowerCase().includes(q) ||
        item.controlNumber.toLowerCase().includes(q) ||
        String((item.origIndex ?? item.index) + 1) === q,
    );
  }, [deletedSummaries, searchQuery]);

  const handleSelectFiltered = () => {
    setSelectedOrigSet((prev) => {
      const next = new Set(prev);
      for (const item of filteredSummaries) {
        next.add(item.origIndex ?? item.index);
      }
      return next;
    });
  };

  const activeMrk =
    preview?.recordsWindow?.[activeIndex] ??
    (preview?.activeRecordIndex === activeIndex ? preview?.activeRecordMrk : undefined) ??
    '';

  const isTabularOutput = effectiveOutputFormat === 'csv' || effectiveOutputFormat === 'xlsx';
  const enabledOpsCount = operations.filter((o) => o.enabled !== false).length;

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };
  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  };
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      const dropped = Array.from(e.dataTransfer.files);
      const supported = dropped.filter((f) => detectFormat(f.name) !== null);
      if (supported.length === 0) {
        setError(
          `Unsupported file format ("${dropped[0].name}"). Drop MARC21 (.mrc, .mrk, .xml) or spreadsheet (.csv, .xlsx, .xls) files.`,
        );
        return;
      }
      if (supported.length < dropped.length) {
        setInfoNotice(
          `Skipped ${dropped.length - supported.length} unsupported file${dropped.length - supported.length === 1 ? '' : 's'} — loaded ${supported.length} supported file${supported.length === 1 ? '' : 's'}.`,
        );
      }
      handleAddFiles(supported, files.length === 0);
    }
  };

  const visibleLinks = useMemo(() => {
    const all = linkAudit?.results || [];
    if (!brokenLinksOnly) return all;
    return all.filter((r) => r.state === 'broken' || r.state === 'timeout' || r.state === 'blocked');
  }, [brokenLinksOnly, linkAudit]);

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={(e) => {
        if (isExternalFileDrag(e)) e.preventDefault();
      }}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative min-h-full lg:h-full flex flex-col bg-white dark:bg-[#141619]"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_EXTENSIONS}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            handleAddFiles(Array.from(e.target.files), files.length === 0);
          }
          e.target.value = '';
        }}
      />

      {isDragging && (
        <div className="absolute inset-0 z-40 bg-[#0F4C81]/10 dark:bg-blue-500/15 border-2 border-dashed border-[#0F4C81] dark:border-blue-400 flex items-center justify-center pointer-events-none">
          <div className="px-5 py-3 bg-white dark:bg-[#1B1E23] border border-[#0F4C81] dark:border-blue-400 text-xs font-semibold text-[#0F4C81] dark:text-blue-300">
            Drop single or multiple MARC21 (.mrc, .mrk, .xml) or spreadsheet files
          </div>
        </div>
      )}

      {/* EMPTY WORKBENCH STATE */}
      {files.length === 0 ? (
        <MarcEmptyState
          sampleTab={sampleTab}
          onSelectSampleTab={setSampleTab}
          onLoadSample={(sampleFile) => syncFiles([sampleFile])}
          onOpenFilePicker={() => fileInputRef.current?.click()}
          onOpenCopyCatalog={() => setCopyCatalogOpen(true)}
          onCreateBlankRecord={handleCreateBlankRecord}
          limits={limits}
          error={error}
        />
      ) : (
        /* ACTIVE 3-PANE WORKBENCH (BOTH SINGLE & BULK MULTI-FILE SUPPORT FULL INSPECT/EDIT!) */
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* LEFT PANE: Batch File Selector (when 2+ files) + Record Navigator for active file */}
          <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-[#D8D8D8] dark:border-[#262B33] bg-[#F5F5F5] dark:bg-[#181B20] flex flex-col lg:max-h-none">
            {/* Mobile/Tablet collapse bar for Left Record Navigator */}
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-expanded={mobileNavOpen}
              className="lg:hidden px-3 py-1.5 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#EDEDED] dark:bg-[#1E2127] flex items-center justify-between text-xs font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer"
            >
              <span>
                Records Navigator ({preview?.recordCount?.toLocaleString() ?? 0} bibs
                {holdingsSummary ? ` · ${holdingsSummary.totalItems.toLocaleString()} items` : ''})
              </span>
              <span className="font-mono text-[11px] text-[#0F4C81] dark:text-blue-300">
                {mobileNavOpen ? 'Hide ▲' : 'Show ▼'}
              </span>
            </button>
            <div className={`${mobileNavOpen ? 'flex max-h-[60vh] lg:max-h-none' : 'hidden lg:flex'} flex-1 min-h-0 flex-col`}>
            {files.length > 1 && (
              <div className="border-b border-[#D8D8D8] dark:border-[#262B33] flex flex-col max-h-32 lg:max-h-40 shrink-0 bg-[#EFEFEF] dark:bg-[#15181D]">
                <div className="px-2.5 py-1.5 border-b border-[#D8D8D8] dark:border-[#262B33] flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                    Bulk Queue ({files.length} files — click to inspect)
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[#0F4C81] dark:text-blue-400 font-medium hover:underline cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
                <ul className="overflow-y-auto divide-y divide-[#E2E2E2] dark:divide-[#232830]">
                  {files.map((f, idx) => {
                    const isActive = idx === safeFileIndex;
                    const fileMap = perFileEdits[f.name] || {};
                    let editCount = 0;
                    let deletedCount = 0;
                    for (const v of Object.values(fileMap)) {
                      if (v === DELETED_RECORD_SENTINEL) deletedCount += 1;
                      else editCount += 1;
                    }
                    const isDraggedFile = dragFileIdx === idx;
                    const dropBeforeFile =
                      overFileIdx === idx && dragFileIdx !== null && dragFileIdx > idx;
                    const dropAfterFile =
                      overFileIdx === idx && dragFileIdx !== null && dragFileIdx < idx;
                    return (
                      <li
                        key={`${f.name}-${idx}`}
                        draggable={armedFileIdx === idx}
                        onDragStart={(e) => {
                          if (armedFileIdx !== idx) {
                            e.preventDefault();
                            return;
                          }
                          e.stopPropagation();
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData(REORDER_MIME, `file:${idx}`);
                          setDragFileIdx(idx);
                        }}
                        onDragOver={(e) => {
                          if (dragFileIdx === null) return;
                          e.preventDefault();
                          e.stopPropagation();
                          e.dataTransfer.dropEffect = 'move';
                          if (overFileIdx !== idx) setOverFileIdx(idx);
                        }}
                        onDrop={(e) => {
                          if (dragFileIdx === null) return;
                          e.preventDefault();
                          e.stopPropagation();
                          handleReorderBatchFile(dragFileIdx, idx);
                          setDragFileIdx(null);
                          setOverFileIdx(null);
                          setArmedFileIdx(null);
                        }}
                        onDragEnd={() => {
                          setDragFileIdx(null);
                          setOverFileIdx(null);
                          setArmedFileIdx(null);
                        }}
                        className={`px-2 py-1.5 flex items-center justify-between gap-1 text-xs border-l-2 ${
                          isDraggedFile ? 'opacity-45' : ''
                        } ${
                          dropBeforeFile
                            ? 'border-t-2 border-t-[#0F4C81] dark:border-t-blue-400'
                            : dropAfterFile
                              ? 'border-b-2 border-b-[#0F4C81] dark:border-b-blue-400'
                              : ''
                        } ${
                          isActive
                            ? 'bg-[#E8EEF5] dark:bg-[#1E293B] border-l-[#0F4C81] dark:border-l-blue-400'
                            : 'border-l-transparent hover:bg-[#E7E7E7] dark:hover:bg-[#1D2129]'
                        }`}
                      >
                        <button
                          type="button"
                          onMouseDown={() => setArmedFileIdx(idx)}
                          onMouseUp={() => setArmedFileIdx(null)}
                          onKeyDown={(e) => {
                            if (e.altKey && e.key === 'ArrowUp' && idx > 0) {
                              e.preventDefault();
                              e.stopPropagation();
                              handleReorderBatchFile(idx, idx - 1);
                            } else if (
                              e.altKey &&
                              e.key === 'ArrowDown' &&
                              idx < files.length - 1
                            ) {
                              e.preventDefault();
                              e.stopPropagation();
                              handleReorderBatchFile(idx, idx + 1);
                            }
                          }}
                          title="Drag to reorder Join / Merge & sequential barcode order (or Alt+↑ / Alt+↓)"
                          aria-label={`Drag to reorder file ${f.name}`}
                          className="text-zinc-300 dark:text-zinc-600 hover:text-zinc-600 dark:hover:text-zinc-300 cursor-grab active:cursor-grabbing shrink-0 p-0.5"
                        >
                          <GripVertical className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectBatchFile(idx)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate text-[11px]">
                            {f.name}
                          </div>
                          <div className="font-mono text-[11px] text-zinc-500 flex items-center gap-1.5 flex-wrap">
                            <span>{formatFileSize(f.size)}</span>
                            {editCount > 0 && (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                · {editCount} edited
                              </span>
                            )}
                            {deletedCount > 0 && (
                              <span className="text-rose-700 dark:text-rose-400 font-semibold">
                                · {deletedCount} deleted
                              </span>
                            )}
                          </div>
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveBatchFile(idx, -1)}
                            aria-label={`Move ${f.name} up`}
                            title="Move up (controls merge order)"
                            className="text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-25 cursor-pointer p-0.5"
                          >
                            <ArrowUp className="h-2.5 w-2.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === files.length - 1}
                            onClick={() => handleMoveBatchFile(idx, 1)}
                            aria-label={`Move ${f.name} down`}
                            title="Move down (controls merge order)"
                            className="text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-25 cursor-pointer p-0.5"
                          >
                            <ArrowDown className="h-2.5 w-2.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => syncFiles(files.filter((_, i) => i !== idx), true)}
                            aria-label={`Remove ${f.name}`}
                            className="text-zinc-400 hover:text-rose-600 cursor-pointer p-0.5"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Record Navigator for currently inspected file */}
            <div className="p-2 border-b border-[#E5E5E5] dark:border-[#262B33] flex flex-col gap-1.5 shrink-0">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setVisibleListCount(120);
                  }}
                  placeholder="Filter title, ISBN, 001, #..."
                  aria-label="Filter records"
                  className="w-full pl-7 pr-2 py-1 text-xs rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
                />
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-1 flex-wrap">
                  <HoverTip side="right" text="Show all active records in the current file.">
                    <button
                      type="button"
                      onClick={() => setNavFilter('all')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        navFilter === 'all'
                          ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100 font-medium border border-[#CECECE] dark:border-[#323842]'
                          : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                      }`}
                    >
                      All ({preview?.recordCount?.toLocaleString() ?? 0})
                    </button>
                  </HoverTip>
                  <HoverTip side="right" text="Filter list to only records with MARC21 or Koha validation warnings.">
                    <button
                      type="button"
                      onClick={() => setNavFilter('warnings')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        navFilter === 'warnings'
                          ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 font-medium border border-amber-300 dark:border-amber-800'
                          : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                      }`}
                    >
                      Warnings ({preview?.warningsCount ?? 0})
                    </button>
                  </HoverTip>
                  {deletedSummaries.length > 0 && (
                    <HoverTip side="right" text="View records you manually deleted from this file so you can restore any or all of them.">
                      <button
                        type="button"
                        onClick={() => setNavFilter('deleted')}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          navFilter === 'deleted'
                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200 font-medium border border-rose-300 dark:border-rose-800'
                            : 'text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                        }`}
                      >
                        Deleted ({deletedSummaries.length})
                      </button>
                    </HoverTip>
                  )}
                </div>
              </div>

              {/* Tag presence & Holdings (952) quick filters */}
              {navFilter !== 'deleted' && (
                <div className="flex flex-col gap-1 pt-0.5">
                  <div className="flex items-center gap-1">
                    <HoverTip
                      side="right"
                      text="Filter records by whether a specific 3-digit MARC tag (e.g. 020 ISBN, 856 URL, 952 Koha holdings) is present or missing."
                    >
                      <select
                        aria-label="Tag filter mode"
                        value={tagFilterMode}
                        onChange={(e) => {
                          setTagFilterMode(e.target.value as 'none' | 'missing' | 'has');
                          setVisibleListCount(120);
                        }}
                        className="rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-1.5 py-0.5 text-[11px] text-zinc-700 dark:text-zinc-300"
                      >
                        <option value="none">Tag filter…</option>
                        <option value="missing">Missing tag</option>
                        <option value="has">Has tag</option>
                      </select>
                    </HoverTip>
                    {tagFilterMode !== 'none' && (
                      <input
                        type="text"
                        maxLength={3}
                        aria-label="3-digit MARC tag to filter"
                        value={tagFilterCode}
                        onChange={(e) => {
                          setTagFilterCode(e.target.value);
                          setVisibleListCount(120);
                        }}
                        placeholder="020"
                        className="w-12 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-1.5 py-0.5 text-[11px] font-mono text-zinc-900 dark:text-zinc-100"
                      />
                    )}
                    {tagFilterMode === 'none' && (
                      <div className="flex items-center gap-1 overflow-x-auto">
                        {(
                          [
                            ['020', 'Quick filter: show only records missing =020 (ISBN).'],
                            ['856', 'Quick filter: show only records missing =856 (eBook / Online URL).'],
                          ] as const
                        ).map(([t, tip]) => (
                          <HoverTip key={t} side="right" text={tip}>
                            <button
                              type="button"
                              onClick={() => {
                                setTagFilterMode('missing');
                                setTagFilterCode(t);
                                setVisibleListCount(120);
                              }}
                              className="px-1.5 py-0.5 rounded border border-[#D8D8D8] dark:border-[#323842] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-600 dark:text-zinc-400 hover:border-[#0F4C81] hover:text-[#0F4C81] dark:hover:text-blue-300 cursor-pointer whitespace-nowrap"
                            >
                              -{t}
                            </button>
                          </HoverTip>
                        ))}
                      </div>
                    )}
                    {(tagFilterMode !== 'none' || holdingsNavFilter !== 'none') && (
                      <button
                        type="button"
                        onClick={() => {
                          setTagFilterMode('none');
                          setTagFilterCode('');
                          setHoldingsNavFilter('none');
                        }}
                        className="ml-auto text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {/* Quick Koha 952 holdings filter chips */}
                  <div className="flex items-center gap-1 flex-wrap">
                    {(
                      [
                        ['has952', '+952', 'Show only records that HAVE 952 holdings'],
                        ['missing952', '-952', 'Show only records MISSING 952 holdings'],
                        ['multi952', '2+ 952', 'Show only multi-item records (2+ copies in 952)'],
                        ['missingBarcode', '-$p', 'Show only records whose 952 item is missing $p barcode'],
                      ] as const
                    ).map(([key, label, tip]) => (
                      <HoverTip key={key} side="right" text={tip}>
                        <button
                          type="button"
                          onClick={() => handleQuickFilterHoldings(key)}
                          className={`px-1.5 py-0.5 rounded border font-mono text-[11px] cursor-pointer whitespace-nowrap ${
                            holdingsNavFilter === key
                              ? 'border-[#0F4C81] dark:border-blue-500 bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-300 font-semibold'
                              : 'border-[#D8D8D8] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-600 dark:text-zinc-400 hover:border-[#0F4C81]'
                          }`}
                        >
                          {label}
                        </button>
                      </HoverTip>
                    ))}
                  </div>
                </div>
              )}

              {/* Multi-select delete bar OR Restore All bar */}
              {navFilter === 'deleted' ? (
                <div className="flex items-center justify-between gap-1 pt-0.5 text-[11px]">
                  <span className="font-mono text-rose-700 dark:text-rose-400">
                    {deletedSummaries.length} deleted record(s)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleRestoreDeleted(deletedSummaries.map((d) => d.origIndex ?? d.index))
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-600/50 dark:border-emerald-700 bg-white dark:bg-[#141619] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 font-medium cursor-pointer"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    Restore All
                  </button>
                </div>
              ) : (
                filteredSummaries.length > 0 && (
                  <div className="flex items-center justify-between gap-1 pt-0.5 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleSelectFiltered}
                        className="text-zinc-600 dark:text-zinc-400 hover:text-[#0F4C81] dark:hover:text-blue-400 hover:underline cursor-pointer"
                      >
                        Select {filteredSummaries.length === preview?.recordCount ? 'all' : `filtered (${filteredSummaries.length})`}
                      </button>
                      {selectedOrigSet.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedOrigSet(new Set())}
                          className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    {selectedActiveOrigIndices.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRecordsByOrig(selectedActiveOrigIndices)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                        Delete ({selectedActiveOrigIndices.length})
                      </button>
                    )}
                  </div>
                )
              )}

              {navFilter !== 'deleted' &&
                (navFilter === 'warnings' ||
                  holdingsNavFilter !== 'none' ||
                  (tagFilterMode !== 'none' && tagFilterCode.trim().length === 3) ||
                  searchQuery.trim()) && (
                  <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                    Showing {filteredSummaries.length.toLocaleString()} of{' '}
                    {(preview?.recordCount ?? 0).toLocaleString()} records
                  </div>
                )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E8E8E8] dark:divide-[#22272F]">
              {navFilter === 'deleted' ? (
                <>
                  {filteredDeletedSummaries.map((item) => {
                    const origIdx = item.origIndex ?? item.index;
                    return (
                      <div
                        key={`deleted-${origIdx}`}
                        className="px-2.5 py-2 bg-rose-50/40 dark:bg-rose-950/15 border-l-2 border-l-rose-400 dark:border-l-rose-700 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-[11px] text-rose-700 dark:text-rose-400 tabular-nums">
                            Orig #{origIdx + 1}
                            {item.year ? ` · ${item.year}` : ''}
                          </div>
                          <div className="text-xs font-medium text-zinc-600 dark:text-zinc-400 line-through truncate mt-0.5">
                            {item.title}
                          </div>
                          {(item.isbn || item.controlNumber) && (
                            <div className="font-mono text-[11px] text-zinc-400 truncate mt-0.5">
                              {item.isbn || item.controlNumber}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRestoreDeleted([origIdx])}
                          title="Restore this record"
                          className="shrink-0 mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-600/50 dark:border-emerald-700 bg-white dark:bg-[#141619] text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          Restore
                        </button>
                      </div>
                    );
                  })}
                  {filteredDeletedSummaries.length === 0 && (
                    <p className="p-4 text-xs text-zinc-500">No matching deleted records.</p>
                  )}
                </>
              ) : (
                <>
                  {filteredSummaries.slice(0, visibleListCount).map((item) => {
                    const origIdx = item.origIndex ?? item.index;
                    const isSelected = item.index === activeIndex;
                    const isChecked = selectedOrigSet.has(origIdx);
                    const rawEdit = recordEdits[origIdx];
                    const isEdited = Boolean(rawEdit && rawEdit !== DELETED_RECORD_SENTINEL);
                    return (
                      <div
                        key={`${origIdx}-${item.index}`}
                        className={`group flex items-start gap-1.5 px-2 py-2 transition-colors border-l-2 ${
                          isSelected
                            ? 'bg-[#E8EEF5] dark:bg-[#1E293B] border-l-[#0F4C81] dark:border-l-blue-400'
                            : 'border-l-transparent hover:bg-[#ECECEC] dark:hover:bg-[#1E222A]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleSelectOrig(origIdx)}
                          aria-label={`Select record #${item.index + 1} (${item.title})`}
                          className="mt-1 shrink-0 accent-[#0F4C81] dark:accent-blue-500 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (handleSelectRecord(item.index, true) && centerView !== 'breaker') {
                              setCenterView('breaker');
                            }
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                              #{item.index + 1}
                              {item.year ? ` · ${item.year}` : ''}
                              {isEdited ? ' · edited' : ''}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {(item.itemCount ?? 0) > 1 && (
                                <span
                                  title={`${item.itemCount} Koha 952 item copies`}
                                  className="px-1 rounded bg-blue-50 dark:bg-blue-950/60 font-mono text-[11px] text-[#0F4C81] dark:text-blue-300 font-semibold"
                                >
                                  {item.itemCount}×952
                                </span>
                              )}
                              {item.itemCount === 0 && (
                                <span
                                  title="No 952 holdings item"
                                  className="px-1 rounded bg-amber-50 dark:bg-amber-950/50 font-mono text-[11px] text-amber-800 dark:text-amber-300"
                                >
                                  no 952
                                </span>
                              )}
                              {(item.missingBarcodeCount ?? 0) > 0 && (
                                <span
                                  title={`${item.missingBarcodeCount} item(s) missing $p barcode`}
                                  className="px-1 rounded bg-amber-50 dark:bg-amber-950/50 font-mono text-[11px] text-amber-800 dark:text-amber-300"
                                >
                                  -$p
                                </span>
                              )}
                              {item.hasDuplicateBarcode && (
                                <span
                                  title="Duplicate 952$p barcode collision"
                                  className="px-1 rounded bg-rose-100 dark:bg-rose-950/70 font-mono text-[11px] text-rose-800 dark:text-rose-200 font-semibold"
                                >
                                  dup $p
                                </span>
                              )}
                              {item.warningCount > 0 && (
                                <span
                                  title={`${item.warningCount} warning(s)`}
                                  className="inline-flex items-center gap-0.5 font-mono text-[11px] text-amber-700 dark:text-amber-400"
                                >
                                  <AlertTriangle className="h-2.5 w-2.5" />
                                  {item.warningCount}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate mt-0.5">
                            {item.title}
                          </div>
                          {(item.isbn || item.controlNumber) && (
                            <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                              {item.isbn || item.controlNumber}
                            </div>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRecordsByOrig([origIdx], item.title)}
                          title={`Delete record #${item.index + 1}`}
                          aria-label={`Delete record #${item.index + 1}`}
                          className="mt-0.5 p-1 rounded text-zinc-400 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0 transition-opacity"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}

                  {filteredSummaries.length > visibleListCount && (
                    <button
                      type="button"
                      onClick={() => setVisibleListCount((c) => c + 200)}
                      className="w-full py-2 text-[11px] font-medium text-[#0F4C81] dark:text-blue-400 hover:bg-[#ECECEC] dark:hover:bg-[#1E222A] cursor-pointer"
                    >
                      Load more ({filteredSummaries.length - visibleListCount} remaining)
                    </button>
                  )}

                  {filteredSummaries.length === 0 && !isPreviewLoading && (
                    <p className="p-4 text-xs text-zinc-500">
                      {preview?.recordCount === 0
                        ? 'All records are deleted or filtered out.'
                        : 'No matching records.'}
                    </p>
                  )}
                </>
              )}
            </div>
            </div>
          </aside>

          {/* CENTER PANE: View Toolbar + 9 Views */}
          <section className="flex-1 min-w-0 min-h-[460px] lg:min-h-0 flex flex-col bg-white dark:bg-[#141619]">
            <div className="min-h-9 px-2 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-x-2 gap-y-1 shrink-0">
              <div
                role="tablist"
                aria-label="MARC workspace views"
                className="flex items-center gap-0.5 h-9 max-w-full overflow-x-auto"
              >
                {(
                  [
                    [
                      'breaker',
                      'Breaker',
                      'Inspect and edit one MARC record at a time — structured fields/subfields or raw .mrk text.',
                    ],
                    [
                      'all',
                      `All Records (${preview?.recordCount?.toLocaleString() ?? 0})`,
                      'View all records in a continuous stream, search across the whole file, bulk-edit a page as raw .mrk, or export matched records.',
                    ],
                    [
                      'table',
                      `Table (${preview?.previewCount ?? 0})`,
                      'Spreadsheet-style column preview of the first 50 records to check how CSV/Excel export will look.',
                    ],
                    [
                      'diff',
                      `Diff${(preview?.stats?.modifiedRecords || preview?.stats?.recordsDeleted) ? ` (${(preview?.stats?.modifiedRecords ?? 0) + (preview?.stats?.recordsDeleted ?? 0)})` : ''}`,
                      'Side-by-side before/after comparison showing every change made by Batch Tools or manual edits.',
                    ],
                    [
                      'tags',
                      `Tags (${selectedTags.size}/${preview?.tags.length ?? 0})`,
                      'See every MARC tag found in this file, its occurrence count, and uncheck tags you want to exclude from export.',
                    ],
                    [
                      'holdings',
                      `Holdings${holdingsSummary ? ` (${holdingsSummary.totalItems.toLocaleString()})` : ''}`,
                      'Item-level Koha 952 Accession & Holdings Register — see total items across multi-copy bibs, spot missing/duplicate $p barcodes, and export CSV/Excel.',
                    ],
                    [
                      'validation',
                      `Validation${preview?.warningsCount ? ` (${preview.warningsCount})` : ''}`,
                      'MARC21 & Koha quality audit with 1-click Auto-fix buttons, ISBN/DOI enrichment, and Excel QA report export.',
                    ],
                    [
                      'duplicates',
                      `Duplicates${activeDupCount > 0 ? ` (${activeDupCount})` : ''}`,
                      'Inspect grouped duplicate records (ISBN-10/13, Control # 001, DOI, Title, Barcode 952$p), merge multiple Koha 952 copies into 1 biblio, or selectively delete duplicates.',
                    ],
                    [
                      'links',
                      `Links${linkAudit ? ` (${linkAudit.summary.broken > 0 ? `${linkAudit.summary.broken} err` : `${linkAudit.summary.ok} ok`})` : ''}`,
                      'Test 856$u eBook URLs live to catch broken 404 links, timeouts, or restricted publisher URLs.',
                    ],
                  ] as [CenterView, string, string][]
                ).map(([viewKey, label, tip]) => (
                  <HoverTip key={viewKey} side="bottom" className="h-full flex" text={tip}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={centerView === viewKey}
                      onClick={() => handleSelectCenterView(viewKey)}
                      className={`h-full px-2.5 text-xs font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                        centerView === viewKey
                          ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-white dark:bg-[#141619]'
                          : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  </HoverTip>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1 py-1 ml-auto shrink-0">
                {preview && preview.recordCount > 1 && centerView === 'breaker' && (
                  <div className="flex items-center gap-0.5 mr-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                    <button
                      type="button"
                      disabled={activeIndex <= 0}
                      onClick={() => handleSelectRecord(Math.max(0, activeIndex - 1))}
                      aria-label="Previous record"
                      className="p-1 rounded hover:bg-[#E5E5E5] dark:hover:bg-[#282D36] disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="px-1 tabular-nums">
                      {activeIndex + 1}/{preview.recordCount.toLocaleString()}
                    </span>
                    <button
                      type="button"
                      disabled={activeIndex >= preview.recordCount - 1}
                      onClick={() => handleSelectRecord(Math.min(preview.recordCount - 1, activeIndex + 1))}
                      aria-label="Next record"
                      className="p-1 rounded hover:bg-[#E5E5E5] dark:hover:bg-[#282D36] disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                <HoverTip
                  side="bottom"
                  text="Create a new blank Koha/RDA MARC21 record (appends to active .mrk file or opens a fresh new_catalog.mrk)."
                >
                  <button
                    type="button"
                    onClick={handleCreateBlankRecord}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] hover:text-[#0F4C81] dark:hover:text-blue-300 cursor-pointer"
                  >
                    <FilePlus2 className="h-3 w-3" />
                    <span>+ New</span>
                  </button>
                </HoverTip>

                <HoverTip
                  side="bottom"
                  text="Fetch complete MARC21 records by ISBN list or Title search from Library of Congress SRU, Harvard, OpenLibrary, Google Books & DOAB."
                >
                  <button
                    type="button"
                    onClick={() => setCopyCatalogOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#0F4C81] dark:border-blue-500 bg-white dark:bg-[#20242B] text-[#0F4C81] dark:text-blue-300 hover:bg-[#E8EEF5] dark:hover:bg-[#1E293B] cursor-pointer"
                  >
                    <BookPlus className="h-3 w-3" />
                    <span>+ ISBN / LoC</span>
                  </button>
                </HoverTip>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:bg-[#FAFAFA] dark:hover:bg-[#282D36] cursor-pointer"
                >
                  Open / Add…
                </button>
                <HoverTip
                  side="bottom"
                  text="Clear all loaded files, queued rules, and edits to start fresh."
                >
                  <button
                    type="button"
                    onClick={() => syncFiles([])}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-rose-200 dark:border-rose-900/70 bg-white dark:bg-[#20242B] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                </HoverTip>
              </div>
            </div>

            {files.length > 1 && activeFile && (
              <div className="px-3 py-1 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F7F9FC] dark:bg-[#171D26] flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-300 shrink-0">
                <span>
                  Inspecting file <strong className="font-mono">{safeFileIndex + 1}/{files.length}</strong>:{' '}
                  <strong className="font-mono text-[#0F4C81] dark:text-blue-300">{activeFile.name}</strong>
                </span>
                <span className="text-[11px] text-zinc-500">
                  Batch rules apply to all {files.length} files · manual edits save per file
                </span>
              </div>
            )}

            {/* Always-visible inline status / error feedback banner across all center views */}
            {(error || success || infoNotice) && (
              <div
                role={error ? 'alert' : 'status'}
                className={`px-3 py-1.5 border-b text-[11px] flex items-center justify-between gap-2 shrink-0 ${
                  error
                    ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                    : success
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                      : 'border-[#CECECE] dark:border-[#323842] bg-[#F4F6F9] dark:bg-[#1D2129] text-zinc-700 dark:text-zinc-300'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  {error ? (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  ) : success ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Info className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
                  )}
                  <span className="truncate" title={error || success || infoNotice || undefined}>
                    {error || success || infoNotice}
                  </span>
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!error && success && lastDeletedBatch.length > 0 && (
                    <button
                      type="button"
                      onClick={handleUndoLastDelete}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-700/40 dark:border-emerald-700 bg-white dark:bg-[#141619] text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-950 font-medium cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Undo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setSuccess(null);
                      setInfoNotice(null);
                      setLastDeletedBatch([]);
                    }}
                    aria-label="Dismiss notification"
                    className="opacity-70 hover:opacity-100 cursor-pointer shrink-0 p-0.5"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            {/* Center View Body */}
            <div className="flex-1 min-h-0 overflow-hidden relative">
              {isPreviewLoading && (
                <div className="absolute inset-0 z-20 bg-white/75 dark:bg-[#141619]/75 flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81] dark:text-blue-400" />
                  <span>Processing records…</span>
                </div>
              )}

              {previewError && (
                <div className="p-4 m-4 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{previewError}</span>
                </div>
              )}

              {preview && (
                <>
                  {centerView === 'breaker' &&
                    (preview.recordCount === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3">
                        <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                          All records in this file have been deleted or filtered out
                        </div>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md">
                          {deletedSummaries.length > 0
                            ? `${deletedSummaries.length} record(s) are in the Deleted list and can be restored individually or all at once.`
                            : 'A Batch Tools rule (such as Delete Records) removed every record. Disable or remove the rule in Batch Tools to bring records back.'}
                        </p>
                        <div className="flex items-center gap-2">
                          {deletedSummaries.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleRestoreDeleted(
                                  deletedSummaries.map((d) => d.origIndex ?? d.index),
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Restore All Deleted ({deletedSummaries.length})
                            </button>
                          )}
                          {(preview.stats?.recordsDeleted ?? 0) > deletedSummaries.length && (
                            <button
                              type="button"
                              onClick={() => setRightPane('tools')}
                              className="px-3 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-[#F5F5F5] dark:hover:bg-[#1E222A] cursor-pointer"
                            >
                              Open Batch Tools
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <MarcBreakerView
                        key={`${activeFileKey}-${activeIndex}`}
                        recordIndex={activeIndex}
                        mrkText={activeMrk}
                        isManuallyEdited={Boolean(
                          recordEdits[getOrigIndexForVisible(activeIndex)] &&
                            recordEdits[getOrigIndexForVisible(activeIndex)] !==
                              DELETED_RECORD_SENTINEL,
                        )}
                        isActive={isActive}
                        onSaveEdit={handleSaveRecordEdit}
                        onRevertEdit={handleRevertRecordEdit}
                        onDirtyChange={(dirty) => {
                          breakerDirtyRef.current = dirty;
                        }}
                        onEnrichRecord={() => handleEnrichRecords([activeIndex])}
                        isEnriching={isEnriching}
                        onDeleteRecord={() =>
                          handleDeleteRecordsByOrig(
                            [getOrigIndexForVisible(activeIndex)],
                            preview.summaries?.[activeIndex]?.title ||
                              `Record #${activeIndex + 1}`,
                          )
                        }
                        onApplyLeaderToAll={(ldrStr) => {
                          const padded = ldrStr.padEnd(24, ' ').slice(0, 24);
                          const queued = handleAddOperation({
                            id: generateId(),
                            enabled: true,
                            type: 'setLeader',
                            targetScope: 'all',
                            status: padded[5] || 'n',
                            typeCode: padded[6] || 'a',
                            bibLevel: padded[7] || 'm',
                            encoding: padded[9] || 'a',
                            encodingLevel: padded[17],
                            catalogingForm: padded[18],
                            label: `Set LDR (${padded[6]}${padded[7]} · ${padded[9] === 'a' ? 'UTF-8' : 'MARC-8'} · all)`,
                          });
                          if (queued) {
                            setRightPane('tools');
                            setSuccess(
                              `Queued Batch Leader (${padded[6]}${padded[7]}) across all ${preview.recordCount.toLocaleString()} ${preview.recordCount === 1 ? 'record' : 'records'} — inspect Diff or Undo anytime.`,
                            );
                          }
                        }}
                        onApply008ToAll={(val008) => {
                          const norm = val008.padEnd(40, ' ').slice(0, 40);
                          const country = norm.slice(15, 18);
                          const form = norm[23] === 'o' ? 'o' : norm[23] === ' ' ? ' ' : 'keep';
                          const formLabel = form === 'o' ? 'Online' : form === ' ' ? 'Print' : 'keep form';
                          const lang = norm.slice(35, 38).trim() || 'eng';
                          const nat = norm[24] === ' ' ? 'keep' : norm[24];
                          const queued = handleAddOperation({
                            id: generateId(),
                            enabled: true,
                            type: 'set008',
                            mode: 'updateExisting',
                            targetScope: 'all',
                            countryMode: country.trim() ? 'fixed' : 'keep',
                            countryCode: country,
                            formMode: form,
                            languageMode: 'fixed',
                            languageCode: lang,
                            natureOfContents: nat,
                            label: `Set 008 (${country.trim() || 'xx'}, ${formLabel}, ${lang} · all)`,
                          });
                          if (queued) {
                            setRightPane('tools');
                            setSuccess(
                              `Queued Batch 008 (${country.trim() || 'xx'}, ${formLabel}, ${lang}) across all ${preview.recordCount.toLocaleString()} ${preview.recordCount === 1 ? 'record' : 'records'}.`,
                            );
                          }
                        }}
                      />
                    ))}

                  {centerView === 'all' && (
                    <MarcAllRecordsView
                      key={activeFileKey}
                      items={allRecordsItems}
                      totalRecords={preview.recordCount}
                      matchedRecords={allRecordsMatched}
                      offset={allRecordsOffset}
                      limit={allRecordsLimit}
                      globalQuery={allRecordsQuery}
                      isLoading={allRecordsLoading}
                      error={allRecordsError}
                      isActive={isActive}
                      editedIndices={recordEdits}
                      onSearchChange={handleAllRecordsSearch}
                      onPageChange={handleAllRecordsPageChange}
                      onEditRecord={(idx) => {
                        handleSelectRecord(idx);
                        setCenterView('breaker');
                      }}
                      onSavePageEdits={handleSavePageEdits}
                      onRetry={() => setAllRecordsRetryTick((t) => t + 1)}
                      onDirtyChange={(dirty) => {
                        allRecordsDirtyRef.current = dirty;
                      }}
                      onExportMatches={handleExportMatchingSubset}
                      isExportingMatches={isConverting}
                      outputFormatLabel={effectiveOutputFormat.toUpperCase()}
                      onDeleteRecord={(origIdx, title) =>
                        handleDeleteRecordsByOrig([origIdx], title)
                      }
                    />
                  )}

                  {centerView === 'table' && (
                    <MarcTableView
                      preview={preview}
                      includeLabels={settings.includeLabels}
                      activeIndex={activeIndex}
                      onSelectRow={(rIdx) => {
                        handleSelectRecord(rIdx);
                        setCenterView('breaker');
                      }}
                    />
                  )}

                  {centerView === 'diff' && (
                    <MarcDiffView
                      diffs={preview.diffs || []}
                      stats={preview.stats}
                      onJumpToRecord={(idx) => {
                        handleSelectRecord(idx);
                        setCenterView('breaker');
                      }}
                    />
                  )}

                  {centerView === 'tags' && (
                    <MarcTagsView
                      tags={preview.tags}
                      selectedTags={selectedTags}
                      fileCount={files.length}
                      onChangeSelectedTags={setSelectedTags}
                    />
                  )}

                  {centerView === 'validation' && (
                    <MarcValidationView
                      preview={preview}
                      kohaMode={kohaMode}
                      isEnriching={isEnriching}
                      enrichProgress={enrichProgress}
                      enrichCursor={enrichCursor}
                      isExportingQa={isExportingQa}
                      isQuickFixQueued={isQuickFixQueued}
                      onToggleKohaMode={handleToggleKohaMode}
                      onEnrichBatch={handleEnrichRecords}
                      onResetEnrichCursor={() => setEnrichCursor({ full: 0, doab: 0, viaf: 0 })}
                      onCancelEnrich={handleCancelEnrich}
                      onDownloadQaReport={handleDownloadQaReport}
                      onInspectRecord={(idx) => {
                        handleSelectRecord(idx);
                        setCenterView('breaker');
                      }}
                      onQuickFix={handleQuickFixFromWarning}
                    />
                  )}

                  {centerView === 'duplicates' && (
                    <DuplicatesInspectorView
                      groups={activeDupGroups}
                      totalDuplicates={activeDupCount}
                      reasons={activeDupReasons}
                      truncatedGroups={activeDupTruncated}
                      matchBy={dedupMatchBy}
                      matchByOptions={MARC_MATCH_BY_OPTIONS}
                      onChangeMatchBy={(next) =>
                        handleChangeMarcDedupMatchBy(next as MarcDedupMatchBy)
                      }
                      strategy={dedupStrategy}
                      strategyOptions={MARC_DEDUP_STRATEGY_OPTIONS}
                      onChangeStrategy={(next) => setDedupStrategy(next as MarcDedupStrategy)}
                      isLoading={isScanningDups || isPreviewLoading}
                      autoDedupActive={operations.some(
                        (op) =>
                          op.type === 'deduplicate' &&
                          op.enabled !== false &&
                          op.by === dedupMatchBy,
                      )}
                      autoDedupBannerHint="Disable or remove the queued Deduplicate rule in Batch Tools to manually pick individual records below."
                      onApplyAutoDedup={handleQueueMarcAutoDedup}
                      applyAutoLabel="Queue Dedup / Merge Rule"
                      deletedIndices={deletedOrigSet}
                      useOrigIndex={true}
                      onDeleteIndices={(indices) => handleDeleteRecordsByOrig(indices)}
                      onRestoreIndices={handleRestoreDeleted}
                      onKeepOnlyIndex={handleKeepOnlyRecordInGroup}
                      onInspectRecord={(rowIdx) => {
                        handleSelectRecord(rowIdx);
                        setCenterView('breaker');
                      }}
                      filename={activeFile?.name || 'marc_catalog'}
                    />
                  )}

                  {centerView === 'holdings' && (
                    <MarcHoldingsView
                      data={holdingsData}
                      fallbackSummary={holdingsSummary}
                      filter={holdingsFilter}
                      query={holdingsQuery}
                      isLoading={isLoadingHoldings}
                      isExporting={isExportingHoldings}
                      onChangeFilter={(next) => {
                        setHoldingsFilter(next);
                        setHoldingsOffset(0);
                      }}
                      onChangeQuery={(q) => {
                        setHoldingsQuery(q);
                        setHoldingsOffset(0);
                      }}
                      onPageChange={setHoldingsOffset}
                      onRefresh={() => void loadHoldingsRegister(holdingsFilter, holdingsQuery, holdingsOffset)}
                      onExport={(fmt) => void handleExportHoldings(fmt)}
                      onInspectBib={(idx) => {
                        handleSelectRecord(idx);
                        setCenterView('breaker');
                      }}
                      onUpdateHoldingItem={(bibIdx, origIdx, occ, patch) =>
                        mutateSingleHoldingItem(bibIdx, origIdx, occ, { type: 'update', patch })
                      }
                      onDeleteHoldingItem={(bibIdx, origIdx, occ) =>
                        mutateSingleHoldingItem(bibIdx, origIdx, occ, { type: 'delete' })
                      }
                    />
                  )}

                  {centerView === 'links' && (
                    <MarcLinksView
                      linkAudit={linkAudit}
                      visibleLinks={visibleLinks}
                      brokenLinksOnly={brokenLinksOnly}
                      isCheckingLinks={isCheckingLinks}
                      filename={activeFile?.name || 'marc_catalog'}
                      onToggleBrokenOnly={setBrokenLinksOnly}
                      onRunAudit={handleRunLinkAudit}
                      onResetAudit={() => setLinkAudit(null)}
                      onCancelAudit={handleCancelLinkAudit}
                      onInspectRecord={(idx) => {
                        handleSelectRecord(idx);
                        setCenterView('breaker');
                      }}
                      onDeleteBrokenRecords={handleDeleteBrokenLinkRecords}
                    />
                  )}
                </>
              )}
            </div>
          </section>

          {/* RIGHT DOCKED PANEL: Batch Tools & Export */}
          <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col">
            <div className="h-9 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] grid grid-cols-2 shrink-0">
              <HoverTip
                side="bottom"
                className="h-full flex"
                text="Apply bulk rules across all records (Presets, Subfields, Quick Fixes, Delete Records, Proxy URLs, Koha 952)."
              >
                <button
                  type="button"
                  onClick={() => setRightPane('tools')}
                  className={`w-full text-xs font-medium border-b-2 cursor-pointer transition-colors ${
                    rightPane === 'tools'
                      ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-[#FAFAFA] dark:bg-[#181B20]'
                      : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  Batch Tools{enabledOpsCount > 0 ? ` (${enabledOpsCount})` : ''}
                </button>
              </HoverTip>
              <HoverTip
                side="bottom"
                className="h-full flex"
                text="Choose output format (.mrc, .mrk, .csv, .xlsx, .xml), CSV encoding, Merge/ZIP mode, or split large files for Koha staging."
              >
                <button
                  type="button"
                  onClick={() => setRightPane('export')}
                  className={`w-full text-xs font-medium border-b-2 cursor-pointer transition-colors ${
                    rightPane === 'export'
                      ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-[#FAFAFA] dark:bg-[#181B20]'
                      : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  Export
                </button>
              </HoverTip>
            </div>

            <div className="flex-1 overflow-y-auto">
              {rightPane === 'tools' ? (
                <MarcBatchToolsPanel
                  operations={operations}
                  stats={preview?.stats}
                  holdingsSummary={holdingsSummary}
                  totalRecords={preview?.recordCount ?? 0}
                  activeRecordIndex={activeIndex}
                  activeRecordOrigIndex={getOrigIndexForVisible(activeIndex)}
                  selectedRecordIndices={selectedActiveIndices}
                  selectedRecordOrigIndices={selectedActiveOrigIndices}
                  canUndo={undoStack.length > 0}
                  canRedo={redoStack.length > 0}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onAddOperation={handleAddOperation}
                  onApplyPreset={handleApplyPreset}
                  onToggleOperation={handleToggleOperation}
                  onMoveOperation={handleMoveOperation}
                  onReorderOperation={handleReorderOperation}
                  onRemoveOperation={handleRemoveOperation}
                  onClearOperations={handleClearOperations}
                  onJumpToDiff={() => handleSelectCenterView('diff')}
                  onQuickFilterHoldings={handleQuickFilterHoldings}
                  onOpenHoldingsTab={handleOpenHoldingsTab}
                />
              ) : (
                <div className="p-3.5 flex flex-col gap-3.5 text-xs">
                  <div>
                    <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
                      Output Format
                    </div>
                    <div role="radiogroup" aria-label="Output format" className="flex flex-col gap-1">
                      {FORMATS.map((fmt) => {
                        const isDisabled = fmt.id === disabledOutputFormat;
                        const isSelected = fmt.id === effectiveOutputFormat && !isDisabled;
                        const formatHelp: Record<MarcFormat, string> = {
                          mrc: 'Standard ISO 2709 binary MARC21 file — best for direct staging & import into Koha, Alma, Symphony, or OCLC.',
                          mrk: 'Human-readable MarcEdit mnemonic text (.mrk) — easy to review, diff, or edit in any text editor.',
                          marcxml: 'Library of Congress MARCXML (.xml) — best for XML pipelines, OAI-PMH, and institutional repositories.',
                          csv: 'Flat spreadsheet CSV with one column per MARC subfield — works with Excel, Google Sheets, and scripts.',
                          xlsx: 'Formatted Microsoft Excel workbook (.xlsx) — preserves ISBNs as text (no 9.78E+12 truncation).',
                        };
                        return (
                          <HoverTip
                            key={fmt.id}
                            side="left"
                            block
                            heading={`${fmt.label} (${fmt.extension})`}
                            text={
                              isDisabled
                                ? 'Input is already in this format with no active edits. Queue a batch rule or edit a record to re-export in the same format.'
                                : formatHelp[fmt.id]
                            }
                          >
                            <button
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              disabled={isDisabled}
                              onClick={() => {
                                setSettings((s) => ({ ...s, outputFormat: fmt.id }));
                                setSuccess(null);
                                setError(null);
                                setInfoNotice(null);
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-2 rounded border text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C81] dark:focus-visible:ring-blue-400 ${
                                isSelected
                                  ? 'border-[#0F4C81] dark:border-blue-500 bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-200'
                                  : 'border-[#D8D8D8] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-800 dark:text-zinc-200 hover:border-zinc-400'
                              } ${isDisabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                            >
                              <div>
                                <div className="font-semibold leading-tight">{fmt.label}</div>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {isDisabled ? 'Unmodified input format' : fmt.description}
                                </div>
                              </div>
                              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                {fmt.extension}
                              </span>
                            </button>
                          </HoverTip>
                        );
                      })}
                    </div>
                  </div>

                  {isTabularOutput && (
                    <div className="flex flex-col gap-1.5">
                      <HoverTip
                        side="left"
                        block
                        text="Adds a friendly second header row showing plain-English MARC field names (e.g. 'Title Statement', 'ISBN') underneath tags like 245$a and 020$a."
                      >
                        <label
                          htmlFor="marc-include-labels"
                          className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
                        >
                          <input
                            id="marc-include-labels"
                            type="checkbox"
                            checked={settings.includeLabels}
                            onChange={(e) => setSettings((s) => ({ ...s, includeLabels: e.target.checked }))}
                            className="mt-0.5 accent-[#0F4C81] dark:accent-blue-500"
                          />
                          <span>Include MARC field name header row in CSV/Excel</span>
                        </label>
                      </HoverTip>
                      <HoverTip
                        side="left"
                        block
                        text="Includes indicator columns (like 245$ind) and preserves empty-slot alignment so if you edit this CSV in Excel and convert it back to .mrc later, zero indicators or repeatable subfields are lost."
                      >
                        <label
                          htmlFor="marc-include-indicators"
                          className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
                        >
                          <input
                            id="marc-include-indicators"
                            type="checkbox"
                            checked={settings.includeIndicators}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, includeIndicators: e.target.checked }))
                            }
                            className="mt-0.5 accent-[#0F4C81] dark:accent-blue-500"
                          />
                          <span>
                            Preserve indicators (<code className="font-mono">245$ind</code>) for lossless CSV→MARC round-trip
                          </span>
                        </label>
                      </HoverTip>
                      <HoverTip
                        side="left"
                        block
                        heading="Repeated Columns per Item / Occurrence"
                        text="Exports each copy or repeated MARC field into its own repeated column block (e.g. 952$a..$z for Item #1, then 952$a..$z for Item #2) instead of joining values with ' | ' in one column. Re-imports cleanly back into separate MARC fields."
                      >
                        <label
                          htmlFor="marc-repeat-columns"
                          className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
                        >
                          <input
                            id="marc-repeat-columns"
                            type="checkbox"
                            checked={settings.repeatColumns}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, repeatColumns: e.target.checked }))
                            }
                            className="mt-0.5 accent-[#0F4C81] dark:accent-blue-500"
                          />
                          <span>
                            Split repeated fields into separate columns (<code className="font-mono">952 #1, #2…</code>)
                          </span>
                        </label>
                      </HoverTip>
                    </div>
                  )}

                  {effectiveOutputFormat === 'csv' && (
                    <CsvEncodingPicker
                      idPrefix="marc"
                      value={settings.csvEncoding}
                      onChange={(csvEncoding) => setSettings((s) => ({ ...s, csvEncoding }))}
                      recommendedId="utf8-bom"
                      recommendedContext="Excel"
                    />
                  )}

                  {effectiveOutputFormat === 'xlsx' &&
                    preview &&
                    preview.recordCount > limits.maxXlsxRecords && (
                      <div className="p-2.5 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>
                          Excel (.xlsx) export is capped at{' '}
                          {limits.maxXlsxRecords.toLocaleString()} records. Switch to CSV for this{' '}
                          {preview.recordCount.toLocaleString()}-record dataset.
                        </span>
                      </div>
                    )}

                  {files.length > 1 && (
                    <div className="p-2.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] flex flex-col gap-2">
                      <span className="font-semibold text-[11px] text-zinc-800 dark:text-zinc-200">
                        Multi-File Output Mode
                      </span>
                      <div className="grid grid-cols-2 rounded border border-[#CECECE] dark:border-[#323842] p-0.5 bg-[#EFEFEF] dark:bg-[#141619]">
                        <HoverTip
                          side="left"
                          block
                          text="Converts each uploaded file separately with your rules & edits and packages all outputs into a single .zip download."
                        >
                          <button
                            type="button"
                            onClick={() => setBatchMode('individual')}
                            className={`w-full py-1 rounded text-[11px] font-medium cursor-pointer ${
                              batchMode === 'individual'
                                ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                                : 'text-zinc-500'
                            }`}
                          >
                            Separate (.zip)
                          </button>
                        </HoverTip>
                        <HoverTip
                          side="left"
                          block
                          text="Joins all uploaded files in queue order into ONE combined MARC/CSV file (with optional cross-file deduplication)."
                        >
                          <button
                            type="button"
                            onClick={() => setBatchMode('join')}
                            className={`w-full py-1 rounded text-[11px] font-medium cursor-pointer ${
                              batchMode === 'join'
                                ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                                : 'text-zinc-500'
                            }`}
                          >
                            Merge into 1 File
                          </button>
                        </HoverTip>
                      </div>
                      {batchMode === 'join' && (
                        <div className="flex flex-col gap-1.5">
                          <div>
                            <label htmlFor="join-dedup" className="block text-[11px] text-zinc-500 mb-0.5">
                              Cross-file deduplication
                            </label>
                            <select
                              id="join-dedup"
                              value={joinDedupBy}
                              onChange={(e) =>
                                setJoinDedupBy(e.target.value as 'none' | MarcDedupMatchBy)
                              }
                              className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
                            >
                              <option value="none">Keep all records</option>
                              {MARC_MATCH_BY_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          {joinDedupBy !== 'none' && (
                            <div>
                              <label
                                htmlFor="join-dedup-strategy"
                                className="block text-[11px] text-zinc-500 mb-0.5"
                              >
                                Merge / keep strategy
                              </label>
                              <select
                                id="join-dedup-strategy"
                                value={joinDedupStrategy}
                                onChange={(e) =>
                                  setJoinDedupStrategy(e.target.value as MarcDedupStrategy)
                                }
                                className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100"
                              >
                                {MARC_DEDUP_STRATEGY_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {hasActiveEdits && (
                    <div className="p-2.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-600 dark:text-zinc-400 space-y-0.5">
                      <div className="font-semibold text-zinc-800 dark:text-zinc-200">Active modifications:</div>
                      {enabledOpsCount > 0 && <div>· {enabledOpsCount} batch rule(s)</div>}
                      {totalManualEditsCount > 0 && (
                        <div>· {totalManualEditsCount} manually edited record(s)</div>
                      )}
                      {totalDeletedRecordsCount > 0 && (
                        <div className="text-rose-700 dark:text-rose-400">
                          · {totalDeletedRecordsCount} manually deleted record(s)
                        </div>
                      )}
                      {files.length === 1 && preview && selectedTags.size < preview.tags.length && (
                        <div>· Tag filter active ({selectedTags.size}/{preview.tags.length} tags)</div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleConvert}
                    disabled={
                      isConverting ||
                      isSplitting ||
                      (files.length === 1 &&
                        preview !== null &&
                        (selectedTags.size === 0 || preview.recordCount === 0))
                    }
                    className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium text-xs cursor-pointer"
                  >
                    {isConverting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{files.length > 1 && batchMode === 'join' ? 'Merging…' : 'Exporting…'}</span>
                      </>
                    ) : files.length > 1 && batchMode === 'join' ? (
                      <>
                        <GitMerge className="h-3.5 w-3.5" />
                        <span>
                          Merge {files.length} Files → {effectiveOutputFormat.toUpperCase()}
                        </span>
                      </>
                    ) : (
                      <>
                        <Download className="h-3.5 w-3.5" />
                        <span>
                          {files.length > 1
                            ? `Convert ${files.length} Files (.zip)`
                            : `Export ${formatMarcExportLabel(effectiveOutputFormat)}`}
                        </span>
                      </>
                    )}
                  </button>

                  {/* Split active file into chunks */}
                  {preview && preview.recordCount > 1 && (
                    <div className="pt-3 border-t border-[#E5E5E5] dark:border-[#262B33] flex flex-col gap-2">
                      <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        Split Active File (Koha Staging)
                      </div>
                      <div className="flex items-end gap-1.5">
                        <div className="flex-1">
                          <label htmlFor="split-chunk" className="block text-[11px] text-zinc-500 mb-0.5">
                            Records per chunk
                          </label>
                          <input
                            id="split-chunk"
                            type="number"
                            min={1}
                            max={limits.maxRecords}
                            value={splitChunkSize}
                            onChange={(e) => setSplitChunkSize(e.target.value)}
                            className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                          />
                        </div>
                        <div className="flex items-center gap-1 pb-0.5">
                          {['500', '1000', '2500'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setSplitChunkSize(preset)}
                              className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-600 dark:text-zinc-400 hover:border-[#0F4C81] cursor-pointer"
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                      <HoverTip
                        side="left"
                        block
                        heading="Split File for Koha Staging"
                        text="Breaks a large catalog file into smaller numbered parts (e.g. 1,000 records per file inside a .zip) so Koha's web uploader never times out."
                      >
                        <button
                          type="button"
                          onClick={handleSplitDownload}
                          disabled={isSplitting || isConverting || selectedTags.size === 0}
                          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white disabled:opacity-45 font-medium text-xs cursor-pointer"
                        >
                          {isSplitting ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Splitting…</span>
                            </>
                          ) : (
                            <>
                              <Scissors className="h-3.5 w-3.5" />
                              <span>
                                Split into{' '}
                                {Math.ceil(
                                  preview.recordCount / Math.max(1, parseInt(splitChunkSize, 10) || 1000),
                                )}{' '}
                                {effectiveOutputFormat.toUpperCase()}{' '}
                                {Math.ceil(
                                  preview.recordCount / Math.max(1, parseInt(splitChunkSize, 10) || 1000),
                                ) === 1
                                  ? 'File'
                                  : 'Files'}{' '}
                                (.zip)
                              </span>
                            </>
                          )}
                        </button>
                      </HoverTip>
                    </div>
                  )}

                  {error && (
                    <div role="alert" className="p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 flex items-start gap-1.5">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  {success && (
                    <div role="status" className="p-2.5 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 flex items-start gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{success}</span>
                    </div>
                  )}

                  {infoNotice && !success && !error && (
                    <div role="status" className="p-2.5 rounded border border-[#CECECE] dark:border-[#323842] bg-[#F4F6F9] dark:bg-[#1D2129] text-zinc-700 dark:text-zinc-300 flex items-start gap-1.5">
                      <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-zinc-500 dark:text-zinc-400" />
                      <span>{infoNotice}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {rightPane === 'tools' && (
              <div className="p-2.5 border-t border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center gap-2 shrink-0">
                <select
                  aria-label="Quick export format"
                  value={effectiveOutputFormat}
                  onChange={(e) => {
                    setSettings((s) => ({ ...s, outputFormat: e.target.value as MarcFormat }));
                    setSuccess(null);
                    setError(null);
                    setInfoNotice(null);
                  }}
                  className="rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
                >
                  {FORMATS.map((fmt) => (
                    <option key={fmt.id} value={fmt.id} disabled={fmt.id === disabledOutputFormat}>
                      {fmt.extension}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleConvert}
                  disabled={
                    isConverting ||
                    isSplitting ||
                    (files.length === 1 &&
                      preview !== null &&
                      (selectedTags.size === 0 || preview.recordCount === 0))
                  }
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium text-xs cursor-pointer"
                >
                  {isConverting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  <span>
                    {files.length > 1
                      ? batchMode === 'join'
                        ? `Merge → ${effectiveOutputFormat.toUpperCase()}`
                        : `Export ZIP`
                      : `Export ${formatMarcExportLabel(effectiveOutputFormat)}`}
                  </span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      <MarcCopyCatalogModal
        open={copyCatalogOpen}
        onClose={() => setCopyCatalogOpen(false)}
        onLoadFile={(fetchedFile) => handleAddFiles([fetchedFile], files.length === 0, true)}
        canAppendToOpen={Boolean(activeFile && detectFormat(activeFile.name) === 'mrk')}
        openFileName={activeFile?.name || ''}
        onAppendMrk={handleAppendFetchedMrk}
      />

      {/* IDE-STYLE BOTTOM STATUS BAR */}
      <footer className="min-h-7 py-1 pb-safe px-3 border-t border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between gap-4 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0 overflow-x-auto no-scrollbar tabular-nums">
        <div className="flex items-center gap-3 whitespace-nowrap">
          <span>
            {files.length === 0
              ? 'No file open'
              : files.length === 1
                ? files[0].name
                : `${files.length} files · active: ${activeFile?.name}`}
          </span>
          {preview && (
            <>
              <span>·</span>
              <span>
                {preview.recordCount.toLocaleString()} {preview.recordCount === 1 ? 'bib' : 'bibs'}
              </span>
              {holdingsSummary && (
                <>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => handleOpenHoldingsTab('all')}
                    title={`${holdingsSummary.bibsWith952} bibs with 952 · ${holdingsSummary.bibsMissing952} missing 952 · ${holdingsSummary.multiItemBibs} multi-item bibs · ${holdingsSummary.itemsMissingBarcode} items missing $p`}
                    className="hover:text-[#0F4C81] dark:hover:text-blue-400 hover:underline cursor-pointer"
                  >
                    {holdingsSummary.totalItems.toLocaleString()}{' '}
                    {holdingsSummary.totalItems === 1 ? 'item' : 'items'} (952)
                  </button>
                </>
              )}
              <span>·</span>
              <span className="uppercase">{preview.inputFormat}</span>
              <span>·</span>
              <span>UTF-8</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3 whitespace-nowrap">
          {effectiveOutputFormat === 'csv' && files.length > 0 && (
            <button
              type="button"
              onClick={() => setRightPane('export')}
              title="Click to change CSV encoding in Export panel"
              className="text-zinc-600 dark:text-zinc-300 hover:text-[#0F4C81] dark:hover:text-blue-400 cursor-pointer"
            >
              CSV: {getCsvEncodingMeta(settings.csvEncoding).shortLabel}
            </button>
          )}
          {deletedSummaries.length > 0 && (
            <button
              type="button"
              onClick={() => setNavFilter('deleted')}
              className="text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
            >
              {deletedSummaries.length} deleted
            </button>
          )}
          {activeDupCount > 0 && (
            <button
              type="button"
              onClick={() => handleSelectCenterView('duplicates')}
              className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
            >
              {activeDupCount} duplicate{activeDupCount === 1 ? '' : 's'}
            </button>
          )}
          {preview && preview.warningsCount > 0 && (
            <button
              type="button"
              onClick={() => handleSelectCenterView('validation')}
              className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
            >
              {preview.warningsCount} {preview.warningsCount === 1 ? 'warning' : 'warnings'}
            </button>
          )}
          {enabledOpsCount > 0 && (
            <button
              type="button"
              onClick={() => handleSelectCenterView('diff')}
              className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
            >
              {enabledOpsCount} batch rule{enabledOpsCount === 1 ? '' : 's'}
            </button>
          )}
          {success && <span className="text-emerald-700 dark:text-emerald-400">{success}</span>}
          {infoNotice && !success && !error && (
            <span className="text-zinc-700 dark:text-zinc-300">{infoNotice}</span>
          )}
          {error && <span className="text-rose-700 dark:text-rose-400">{error}</span>}
        </div>
      </footer>
    </div>
  );
}
