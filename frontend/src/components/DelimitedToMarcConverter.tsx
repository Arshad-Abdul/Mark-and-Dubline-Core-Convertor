import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  GripVertical,
  Layers,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiUrl, deleteUploadSession, mergeModuleFilesApi, readErrorMessage } from '../api';
import { DEFAULT_SERVER_LIMITS, validateFilesAgainstLimits } from '../constants/csvEncoding';
import { MARC_DEDUP_STRATEGY_OPTIONS, MARC_MATCH_BY_OPTIONS } from '../constants/dedupOptions';
import {
  applyPresetToMappings,
  buildPresetFromMappings,
  BUILTIN_DELIMITED_PRESETS,
  loadSavedDelimitedPresets,
  saveDelimitedPresets,
} from '../constants/delimitedPresets';
import {
  LIBRARY_DEFAULTS_EVENT,
  LIBRARY_DEFAULTS_STORAGE_KEY,
  loadLibraryDefaults,
} from '../constants/marcPresets';
import {
  BARCODE_PAD_OPTIONS,
  formatPreviewBarcode,
  getTodayIsoDate,
  KOHA_952_EXTRA_PRESETS,
} from '../constants/koha952Options';
import { LDR_MATERIAL_PRESETS } from '../constants/marcLeader';
import { MARC_COUNTRY_OPTIONS, MARC_LANGUAGE_OPTIONS } from '../constants/marc008';
import {
  createSampleFile,
  downloadSampleFile,
  SAMPLE_SNIPPETS,
  VENDOR_CSV_SAMPLE_FILENAME,
} from '../constants/sampleFiles';
import type {
  DcCellEditsMap,
  DefaultKoha952Config,
  DelimitedColumnMapping,
  DelimitedMappingPreset,
  DuplicateGroup,
  HistoryEntry,
  Koha952ActionMode,
  LibraryDefaults,
  MarcDedupMatchBy,
  MarcDedupStrategy,
  ServerLimits,
} from '../types';
import {
  arrayMove,
  copyToClipboard,
  downloadBlob,
  formatFileSize,
  generateId,
  isExternalFileDrag,
  parseContentDispositionFilename,
  REORDER_MIME,
} from '../utils';
import MarcSyntaxBlock from './MarcSyntaxBlock';
import HoverTip from './HoverTip';
import PaginationToolbar from './PaginationToolbar';
import RowSelectionBar from './RowSelectionBar';
import DuplicatesInspectorView from './DuplicatesInspectorView';

interface DelimitedPreviewRecord {
  index: number;
  title: string;
  identifier: string;
  mrk: string;
}

interface DelimitedRowDataItem {
  index: number;
  origIndex: number;
  values: Record<string, string>;
}

function indexRowData(raw: unknown): Record<number, DelimitedRowDataItem> {
  const out: Record<number, DelimitedRowDataItem> = {};
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    if (item && typeof item === 'object' && typeof (item as DelimitedRowDataItem).index === 'number') {
      const typed = item as DelimitedRowDataItem;
      out[typed.index] = typed;
    }
  }
  return out;
}

interface DelimitedToMarcProps {
  onRecordHistory: (entry: HistoryEntry) => void;
  limits?: ServerLimits;
  onOpenInMarcWorkbench?: (file: File, sourceLabel: string) => void;
}

type MapperView = 'map' | 'preview' | 'duplicates';
type TargetMarcFormat = 'mrc' | 'mrk' | 'marcxml';

const CONTROL_TAGS = new Set(['001', '002', '003', '004', '005', '006', '007', '008', '009']);

export default function DelimitedToMarcConverter({
  onRecordHistory,
  limits = DEFAULT_SERVER_LIMITS,
  onOpenInMarcWorkbench,
}: DelimitedToMarcProps) {
  const [file, setFile] = useState<File | null>(null);
  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [mergedBreakdown, setMergedBreakdown] = useState<string[]>([]);
  const [isMergingFiles, setIsMergingFiles] = useState(false);

  const [recordCount, setRecordCount] = useState(0);
  const [filteredCount, setFilteredCount] = useState(0);
  const [activeFilteredCount, setActiveFilteredCount] = useState(0);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [showWarningsBanner, setShowWarningsBanner] = useState(false);
  const [previewOffset, setPreviewOffset] = useState(0);
  const [previewLimit, setPreviewLimit] = useState(50);
  const [previewQuery, setPreviewQuery] = useState('');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [mappings, setMappings] = useState<DelimitedColumnMapping[]>([]);
  const [previewMrk, setPreviewMrk] = useState('');
  const [previewRecords, setPreviewRecords] = useState<DelimitedPreviewRecord[]>([]);
  const [previewRowData, setPreviewRowData] = useState<Record<number, DelimitedRowDataItem>>({});
  const [cellEdits, setCellEdits] = useState<DcCellEditsMap>({});
  const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, string>>({});
  const [deletedIndices, setDeletedIndices] = useState<Set<number>>(new Set());
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [isOpeningWorkbench, setIsOpeningWorkbench] = useState(false);
  const [activeView, setActiveView] = useState<MapperView>('map');

  // Saved Column Mapping Templates (#3)
  const [savedPresets, setSavedPresets] = useState<DelimitedMappingPreset[]>(() =>
    loadSavedDelimitedPresets(),
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>(BUILTIN_DELIMITED_PRESETS[0].id);
  const [newPresetName, setNewPresetName] = useState('');
  const [presetNotice, setPresetNotice] = useState<string | null>(null);

  // Duplicate detection & 952 holdings merge controls
  const [deduplicate, setDeduplicate] = useState(false);
  const [dedupMatchBy, setDedupMatchBy] = useState<MarcDedupMatchBy>('smart');
  const [dedupStrategy, setDedupStrategy] = useState<MarcDedupStrategy>('merge952');
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [duplicateReasons, setDuplicateReasons] = useState<Record<string, number>>({});
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [truncatedGroups, setTruncatedGroups] = useState(false);

  // Output, Koha 952, Split & enrichment options
  const [outputFormat, setOutputFormat] = useState<TargetMarcFormat>('mrc');
  const [generateLeader, setGenerateLeader] = useState(true);
  const [leaderMaterial, setLeaderMaterial] = useState('am');
  const [generate008, setGenerate008] = useState(true);
  const [defaultLanguage, setDefaultLanguage] = useState('eng');
  const [defaultCountry, setDefaultCountry] = useState('auto');
  const [generateRda, setGenerateRda] = useState(true);
  const [fix245Indicators, setFix245Indicators] = useState(true);
  const [enrichByIsbn, setEnrichByIsbn] = useState(false);
  const [includeCoverLink, setIncludeCoverLink] = useState(false);
  const [enrichLimit, setEnrichLimit] = useState(50);
  const [kohaItemType942c, setKohaItemType942c] = useState(() => loadLibraryDefaults().printItemType);
  const [defaultKoha952, setDefaultKoha952] = useState<DefaultKoha952Config>(() => {
    const lib = loadLibraryDefaults();
    return {
      enabled: false,
      actionMode: 'add',
      homeBranch: lib.homeBranch,
      holdingBranch: lib.homeBranch,
      location: lib.location,
      itemType: lib.printItemType,
      callNumberSource: 'auto',
      barcodeMode: 'none',
      barcodePrefix: '',
      barcodeSuffix: '',
      barcodeStart: '1',
      barcodeStep: '1',
      barcodePadDigits: 0,
      barcodeCopySeparator: '-C',
      copiesPerRecord: 1,
      autoCopyNumber: false,
      autoPriceFrom020c: false,
      autoUrlFrom856u: false,
      extraSubfields: [],
      onlyIfMissing: true,
    };
  });
  const [extra952Code, setExtra952Code] = useState('z');
  const [custom952Code, setCustom952Code] = useState('');
  const [extra952Val, setExtra952Val] = useState('');
  const [showSplitPanel, setShowSplitPanel] = useState(false);
  const [splitChunkSize, setSplitChunkSize] = useState(1000);
  const [isSplitting, setIsSplitting] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingFiltered, setIsExportingFiltered] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addFilesInputRef = useRef<HTMLInputElement>(null);
  const importPresetInputRef = useRef<HTMLInputElement>(null);
  const sessionIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const koha942Ref = useRef(kohaItemType942c);
  const initialOptsRef = useRef({
    leaderMaterial,
    defaultLanguage,
    defaultCountry,
    defaultKoha952,
  });

  useEffect(() => {
    koha942Ref.current = kohaItemType942c;
    initialOptsRef.current = {
      leaderMaterial,
      defaultLanguage,
      defaultCountry,
      defaultKoha952,
    };
  }, [defaultCountry, defaultKoha952, defaultLanguage, kohaItemType942c, leaderMaterial]);

  // Live-sync Library Defaults saved in MARC21 Workbench into Excel/CSV -> MARC
  useEffect(() => {
    const applyLibDefaults = (lib: LibraryDefaults) => {
      setKohaItemType942c((prev) => (!prev || prev === 'BK' ? lib.printItemType : prev));
      setDefaultKoha952((prev) =>
        prev.enabled
          ? prev
          : {
              ...prev,
              homeBranch: lib.homeBranch,
              holdingBranch: lib.homeBranch,
              location: lib.location,
              itemType: lib.printItemType,
            },
      );
    };
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<LibraryDefaults>).detail;
      if (detail) applyLibDefaults(detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === LIBRARY_DEFAULTS_STORAGE_KEY) applyLibDefaults(loadLibraryDefaults());
    };
    window.addEventListener(LIBRARY_DEFAULTS_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LIBRARY_DEFAULTS_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Warn before accidental browser refresh when mappings/edits/deletions exist
  useEffect(() => {
    const hasUnsavedWork =
      Boolean(file) &&
      (Object.keys(cellEdits).length > 0 || deletedIndices.size > 0 || defaultKoha952.enabled);
    if (!hasUnsavedWork) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [cellEdits, defaultKoha952.enabled, deletedIndices.size, file]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      previewAbortRef.current?.abort();
    };
  }, []);

  const inspectFile = useCallback(
    (
      next: File | null,
      nextSources?: File[],
      nextBreakdown?: string[],
      preCachedSessionId: string | null = null,
    ) => {
      if (!next && file && (deletedIndices.size > 0 || Object.keys(cellEdits).length > 0)) {
        if (!window.confirm('Clear loaded spreadsheet and your row edits / deletions?')) {
          return;
        }
      }
      abortRef.current?.abort();
      previewAbortRef.current?.abort();
      if (sessionIdRef.current && sessionIdRef.current !== preCachedSessionId) {
        deleteUploadSession(sessionIdRef.current);
      }
      sessionIdRef.current = preCachedSessionId;
      if (!next) {
        setFile(null);
        setSourceFiles([]);
        setMergedBreakdown([]);
        setMappings([]);
        setPreviewMrk('');
        setPreviewRecords([]);
        setPreviewRowData({});
        setCellEdits({});
        setEditingRowIndex(null);
        setEditDraft({});
        setDeletedIndices(new Set());
        setSelectedIndices(new Set());
        setRecordCount(0);
        setFilteredCount(0);
        setActiveFilteredCount(0);
        setPreviewWarnings([]);
        setShowWarningsBanner(false);
        setPreviewOffset(0);
        setPreviewQuery('');
        setYearFrom('');
        setYearTo('');
        setDeduplicate(false);
        setDedupMatchBy('smart');
        setDedupStrategy('merge952');
        setDuplicateCount(0);
        setDuplicateReasons({});
        setDuplicateGroups([]);
        setTruncatedGroups(false);
        setPresetNotice(null);
        setError(null);
        setSuccess(null);
        return;
      }

      if (!preCachedSessionId) {
        const limitErr = validateFilesAgainstLimits([next], limits);
        if (limitErr) {
          setError(limitErr);
          return;
        }
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setFile(next);
      setSourceFiles(nextSources || [next]);
      setMergedBreakdown(nextBreakdown || []);
      setDeletedIndices(new Set());
      setSelectedIndices(new Set());
      setCellEdits({});
      setEditingRowIndex(null);
      setEditDraft({});
      setDeduplicate(false);
      setDedupMatchBy('smart');
      setDedupStrategy('merge952');
      setDuplicateCount(0);
      setDuplicateReasons({});
      setDuplicateGroups([]);
      setTruncatedGroups(false);
      setIsLoading(true);
      setPreviewOffset(0);
      setPreviewQuery('');
      setYearFrom('');
      setYearTo('');
      setPresetNotice(null);
      setError(null);
      setSuccess(null);
      setActiveView('map');

      const initOpts = initialOptsRef.current;
      const sendInspect = (sid: string | null) => {
        const form = new FormData();
        if (sid) form.append('sessionId', sid);
        else form.append('file', next);
        form.append('leaderMaterial', initOpts.leaderMaterial);
        form.append('defaultLanguage', initOpts.defaultLanguage);
        form.append('defaultCountry', initOpts.defaultCountry);
        form.append('dedupMatchBy', 'smart');
        form.append('dedupStrategy', 'merge952');
        if (koha942Ref.current.trim()) {
          form.append('kohaItemType942c', koha942Ref.current.trim());
        }
        if (initOpts.defaultKoha952.enabled) {
          form.append('defaultKoha952', JSON.stringify(initOpts.defaultKoha952));
        }
        return fetch(apiUrl('/api/delimited-to-marc/inspect'), {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
      };

      sendInspect(preCachedSessionId)
        .then(async (res) => {
          if (res.status === 410 && preCachedSessionId) {
            sessionIdRef.current = null;
            return sendInspect(null);
          }
          return res;
        })
        .then(async (res) => {
          if (!res.ok) throw new Error(await readErrorMessage(res, 'Could not read spreadsheet'));
          return res.json();
        })
        .then((data) => {
          if (controller.signal.aborted) return;
          if (data.sessionId) sessionIdRef.current = data.sessionId;
          setRecordCount(data.recordCount || data.totalRecords || 0);
          setFilteredCount(data.filteredRecords ?? data.recordCount ?? data.totalRecords ?? 0);
          setActiveFilteredCount(data.activeFilteredRecords ?? data.filteredRecords ?? data.recordCount ?? 0);
          setPreviewWarnings(Array.isArray(data.warnings) ? data.warnings : []);
          setMappings(data.mappings || []);
          setPreviewMrk(data.previewMrk || '');
          setPreviewRecords(Array.isArray(data.previewRecords) ? data.previewRecords : []);
          setPreviewRowData(indexRowData(data.previewRowData));
          setDuplicateCount(data.duplicateCount ?? 0);
          setDuplicateReasons(data.duplicateReasons || {});
          setDuplicateGroups(Array.isArray(data.duplicateGroups) ? data.duplicateGroups : []);
          setTruncatedGroups(Boolean(data.truncatedGroups));
        })
        .catch((err) => {
          if (!controller.signal.aborted) {
            setError(err instanceof Error ? err.message : 'Unable to read spreadsheet.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsLoading(false);
        });
    },
    [cellEdits, deletedIndices.size, file, limits],
  );

  const handleFilesSelected = useCallback(
    async (picked: File[], append: boolean) => {
      const valid = picked.filter(Boolean);
      if (valid.length === 0) return;
      if (
        file &&
        (Object.keys(cellEdits).length > 0 || deletedIndices.size > 0 || mappings.length > 0)
      ) {
        const msg = append
          ? 'Merging additional spreadsheet(s) will re-inspect columns and reset current mappings, inline row edits, and row deletions. Continue?'
          : 'Replacing the spreadsheet will reset current mappings, inline row edits, and row deletions. Continue?';
        if (!window.confirm(msg)) return;
      }
      const combined = append && sourceFiles.length > 0 ? [...sourceFiles, ...valid] : valid;
      const limitErr = validateFilesAgainstLimits(combined, limits);
      if (limitErr) {
        setError(limitErr);
        return;
      }
      if (combined.length === 1) {
        inspectFile(combined[0], [combined[0]], []);
        return;
      }
      setIsMergingFiles(true);
      setError(null);
      setSuccess(null);
      try {
        const merged = await mergeModuleFilesApi('delimited', combined);
        const breakdown = merged.perFile.map((p) => `${p.filename} (${p.records.toLocaleString()})`);
        inspectFile(merged.file, combined, breakdown, merged.sessionId || null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to merge spreadsheets.');
      } finally {
        setIsMergingFiles(false);
      }
    },
    [cellEdits, deletedIndices.size, file, inspectFile, limits, mappings.length, sourceFiles],
  );

  const appendBuildParams = useCallback(
    (
      form: FormData,
      overrides?: {
        deduplicate?: boolean;
        dedupMatchBy?: MarcDedupMatchBy;
        dedupStrategy?: MarcDedupStrategy;
      },
    ) => {
      const effDedup = overrides?.deduplicate ?? deduplicate;
      const effMatch = overrides?.dedupMatchBy ?? dedupMatchBy;
      const effStrat = overrides?.dedupStrategy ?? dedupStrategy;
      form.append('mappings', JSON.stringify(mappings));
      form.append('generateLeader', String(generateLeader));
      form.append('leaderMaterial', leaderMaterial);
      form.append('generate008', String(generate008));
      form.append('defaultLanguage', defaultLanguage);
      form.append('defaultCountry', defaultCountry);
      form.append('generateRda', String(generateRda));
      form.append('fix245Indicators', String(fix245Indicators));
      form.append('deduplicate', String(effDedup));
      form.append('dedupMatchBy', effMatch);
      form.append('dedupStrategy', effStrat);
      if (enrichByIsbn) form.append('enrichByIsbn', 'true');
      if (includeCoverLink) form.append('includeCoverLink', 'true');
      if (enrichByIsbn || includeCoverLink) form.append('enrichLimit', String(enrichLimit));
      if (kohaItemType942c.trim()) {
        form.append('kohaItemType942c', kohaItemType942c.trim());
      }
      if (defaultKoha952.enabled) {
        // Auto-include any pending typed extra 952 subfield even if user forgot to click '+'
        const pendingCode =
          extra952Code === '__custom__'
            ? custom952Code.trim().replace(/^\$/, '').slice(0, 1)
            : extra952Code;
        const pendingVal = extra952Val.trim();
        const effectiveExtra =
          pendingVal && /^[0-9A-Za-z]$/.test(pendingCode)
            ? [
                ...(defaultKoha952.extraSubfields || []).filter((x) => x.code !== pendingCode),
                { code: pendingCode, value: pendingVal },
              ]
            : defaultKoha952.extraSubfields || [];
        form.append('defaultKoha952', JSON.stringify({ ...defaultKoha952, extraSubfields: effectiveExtra }));
      }
      if (Object.keys(cellEdits).length > 0) {
        form.append('cellEdits', JSON.stringify(cellEdits));
      }
    },
    [
      cellEdits,
      custom952Code,
      dedupMatchBy,
      dedupStrategy,
      deduplicate,
      defaultCountry,
      defaultKoha952,
      defaultLanguage,
      enrichByIsbn,
      enrichLimit,
      extra952Code,
      extra952Val,
      fix245Indicators,
      generate008,
      generateLeader,
      generateRda,
      includeCoverLink,
      kohaItemType942c,
      leaderMaterial,
      mappings,
    ],
  );

  const refreshMarcPreview = useCallback(
    async (
      nextOffset = previewOffset,
      nextLimit = previewLimit,
      nextQuery = previewQuery,
      dedupOverrides?: {
        deduplicate?: boolean;
        dedupMatchBy?: MarcDedupMatchBy;
        dedupStrategy?: MarcDedupStrategy;
      },
      nextYearFrom = yearFrom,
      nextYearTo = yearTo,
      skipEnrich = false,
    ) => {
      if (!file) return;
      previewAbortRef.current?.abort();
      const controller = new AbortController();
      previewAbortRef.current = controller;
      setIsPreviewing(true);
      setError(null);
      try {
        const deletedArr = Array.from(deletedIndices);
        const send = async (useSession: string | null) => {
          const form = new FormData();
          if (useSession) form.append('sessionId', useSession);
          else form.append('file', file);
          appendBuildParams(form, dedupOverrides);
          if (skipEnrich) form.append('skipEnrich', 'true');
          if (deletedArr.length > 0) form.append('deletedIndices', JSON.stringify(deletedArr));
          form.append('offset', String(nextOffset));
          form.append('limit', String(nextLimit));
          if (nextQuery.trim()) form.append('query', nextQuery.trim());
          if (nextYearFrom.trim()) form.append('yearFrom', nextYearFrom.trim());
          if (nextYearTo.trim()) form.append('yearTo', nextYearTo.trim());
          return fetch(apiUrl('/api/delimited-to-marc/preview'), {
            method: 'POST',
            body: form,
            signal: controller.signal,
          });
        };
        let res = await send(sessionIdRef.current);
        if (res.status === 410 && sessionIdRef.current) {
          sessionIdRef.current = null;
          res = await send(null);
        }
        if (controller.signal.aborted) return;
        if (!res.ok) throw new Error(await readErrorMessage(res, 'Preview failed'));
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (data.sessionId) sessionIdRef.current = data.sessionId;
        setRecordCount((prev) => data.totalRecords ?? prev);
        setFilteredCount((prev) => data.filteredRecords ?? data.totalRecords ?? prev);
        setActiveFilteredCount(
          data.activeFilteredRecords ?? data.filteredRecords ?? data.totalRecords ?? 0,
        );
        if (Array.isArray(data.warnings)) setPreviewWarnings(data.warnings);
        setPreviewMrk(data.previewMrk || '');
        setPreviewRecords(Array.isArray(data.previewRecords) ? data.previewRecords : []);
        setPreviewRowData(indexRowData(data.previewRowData));
        if (data.duplicateCount !== undefined) setDuplicateCount(data.duplicateCount);
        if (data.duplicateReasons) setDuplicateReasons(data.duplicateReasons);
        if (Array.isArray(data.duplicateGroups)) setDuplicateGroups(data.duplicateGroups);
        if (data.truncatedGroups !== undefined) setTruncatedGroups(Boolean(data.truncatedGroups));
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Preview failed.');
        }
      } finally {
        if (!controller.signal.aborted) setIsPreviewing(false);
      }
    },
    [appendBuildParams, deletedIndices, file, previewLimit, previewOffset, previewQuery, yearFrom, yearTo],
  );

  // Auto-refresh Live .mrk Preview / Duplicates Inspector whenever MARC options, edits, filters, or mappings change
  useEffect(() => {
    if ((activeView !== 'preview' && activeView !== 'duplicates') || !file || mappings.length === 0) return;
    const timer = setTimeout(() => {
      refreshMarcPreview(
        previewOffset,
        previewLimit,
        previewQuery,
        undefined,
        yearFrom,
        yearTo,
        activeView === 'duplicates',
      );
    }, 220);
    return () => clearTimeout(timer);
  }, [
    activeView,
    cellEdits,
    dedupMatchBy,
    dedupStrategy,
    deduplicate,
    defaultCountry,
    defaultKoha952,
    defaultLanguage,
    file,
    fix245Indicators,
    generate008,
    generateLeader,
    generateRda,
    kohaItemType942c,
    leaderMaterial,
    mappings,
    previewLimit,
    previewOffset,
    previewQuery,
    refreshMarcPreview,
    yearFrom,
    yearTo,
  ]);

  const handleDedupSettingsChange = (
    nextDedup: boolean,
    nextMatchBy: MarcDedupMatchBy = dedupMatchBy,
    nextStrategy: MarcDedupStrategy = dedupStrategy,
  ) => {
    const indicesChanged =
      nextDedup !== deduplicate ||
      (nextDedup && (nextMatchBy !== dedupMatchBy || nextStrategy !== dedupStrategy));
    if (
      indicesChanged &&
      deletedIndices.size > 0 &&
      !window.confirm(
        'Changing deduplication settings resets row indices and clears your manual row deletions. Continue?',
      )
    ) {
      return;
    }
    setDeduplicate(nextDedup);
    setDedupMatchBy(nextMatchBy);
    setDedupStrategy(nextStrategy);
    if (indicesChanged) {
      setDeletedIndices(new Set());
      setSelectedIndices(new Set());
      setEditingRowIndex(null);
      setPreviewOffset(0);
    }
    if (file && activeView === 'map') {
      refreshMarcPreview(0, previewLimit, previewQuery, {
        deduplicate: nextDedup,
        dedupMatchBy: nextMatchBy,
        dedupStrategy: nextStrategy,
      });
    }
  };

  const handleBulkDeleteIndices = (indices: number[]) => {
    if (indices.length === 0) return;
    setDeletedIndices((prev) => {
      const next = new Set(prev);
      for (const idx of indices) next.add(idx);
      return next;
    });
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      for (const idx of indices) next.delete(idx);
      return next;
    });
  };

  const handleBulkRestoreIndices = (indices: number[]) => {
    if (indices.length === 0) return;
    setDeletedIndices((prev) => {
      const next = new Set(prev);
      for (const idx of indices) next.delete(idx);
      return next;
    });
  };

  const toggleSelectRow = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleDeleteRow = (idx: number) => {
    setDeletedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
    setSelectedIndices((prev) => {
      if (!prev.has(idx)) return prev;
      const next = new Set(prev);
      next.delete(idx);
      return next;
    });
  };

  const handleDeleteSelected = () => {
    if (selectedIndices.size === 0) return;
    setDeletedIndices((prev) => {
      const next = new Set(prev);
      for (const idx of selectedIndices) next.add(idx);
      return next;
    });
    setSelectedIndices(new Set());
  };

  const handleOpenInWorkbench = async (filteredOnly = false) => {
    if (!file || !onOpenInMarcWorkbench) return;
    setIsOpeningWorkbench(true);
    setError(null);
    setSuccess(null);
    try {
      const deletedArr = Array.from(deletedIndices);
      const send = async (useSession: string | null) => {
        const form = new FormData();
        if (useSession) form.append('sessionId', useSession);
        else form.append('file', file);
        form.append('outputFormat', 'mrk');
        appendBuildParams(form);
        if (deletedArr.length > 0) form.append('deletedIndices', JSON.stringify(deletedArr));
        if (filteredOnly) {
          if (previewQuery.trim()) form.append('filterQuery', previewQuery.trim());
          if (yearFrom.trim()) form.append('yearFrom', yearFrom.trim());
          if (yearTo.trim()) form.append('yearTo', yearTo.trim());
        }
        return fetch(apiUrl('/api/delimited-to-marc/convert'), { method: 'POST', body: form });
      };
      let res = await send(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) {
        sessionIdRef.current = null;
        res = await send(null);
      }
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Could not build MARC21 records'));
      const blob = await res.blob();
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'mapped_records';
      const mrkFile = new File(
        [blob],
        `${baseName}${filteredOnly ? '_filtered' : ''}_mapped.mrk`,
        {
          type: 'text/plain;charset=utf-8',
        },
      );
      onOpenInMarcWorkbench(mrkFile, 'Excel/CSV → MARC');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open in MARC21 Workbench.');
    } finally {
      setIsOpeningWorkbench(false);
    }
  };

  const handleExport = async (filteredOnly = false) => {
    if (!file) return;
    if (filteredOnly) setIsExportingFiltered(true);
    else setIsExporting(true);
    setError(null);
    setSuccess(null);

    try {
      const deletedArr = Array.from(deletedIndices);
      const send = async (useSession: string | null) => {
        const form = new FormData();
        if (useSession) form.append('sessionId', useSession);
        else form.append('file', file);
        form.append('outputFormat', outputFormat);
        appendBuildParams(form);
        if (deletedArr.length > 0) form.append('deletedIndices', JSON.stringify(deletedArr));
        if (filteredOnly) {
          if (previewQuery.trim()) form.append('filterQuery', previewQuery.trim());
          if (yearFrom.trim()) form.append('yearFrom', yearFrom.trim());
          if (yearTo.trim()) form.append('yearTo', yearTo.trim());
        }
        return fetch(apiUrl('/api/delimited-to-marc/convert'), { method: 'POST', body: form });
      };
      let res = await send(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) {
        sessionIdRef.current = null;
        res = await send(null);
      }
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Conversion failed'));

      const ext = outputFormat === 'marcxml' ? 'xml' : outputFormat;
      const fallback = `${file.name.replace(/\.[^.]+$/, '')}${filteredOnly ? '_filtered' : ''}.${ext}`;
      const filename = parseContentDispositionFilename(res.headers.get('Content-Disposition'), fallback);
      const count = Number(res.headers.get('X-Record-Count') || recordCount);
      const warningsCount = Number(res.headers.get('X-Warnings-Count') || '0');
      const blob = await res.blob();
      downloadBlob(blob, filename);

      setSuccess(
        `Exported ${count.toLocaleString()}${filteredOnly ? ' matching' : ''} MARC21 ${count === 1 ? 'record' : 'records'} → ${filename}`,
      );
      onRecordHistory({
        id: generateId(),
        tool: 'delimited',
        filename: file.name,
        outputFilename: filename,
        outputLabel: `Mapped ${outputFormat}${filteredOnly ? ' (filtered)' : ''}`,
        recordCount: count,
        warningsCount,
        timestamp: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      if (filteredOnly) setIsExportingFiltered(false);
      else setIsExporting(false);
    }
  };

  const handleSplitExport = async () => {
    if (!file) return;
    setIsSplitting(true);
    setError(null);
    setSuccess(null);
    try {
      const deletedArr = Array.from(deletedIndices);
      const send = async (useSession: string | null) => {
        const form = new FormData();
        if (useSession) form.append('sessionId', useSession);
        else form.append('file', file);
        form.append('outputFormat', outputFormat);
        form.append('chunkSize', String(Math.max(1, splitChunkSize)));
        appendBuildParams(form);
        if (deletedArr.length > 0) form.append('deletedIndices', JSON.stringify(deletedArr));
        return fetch(apiUrl('/api/delimited-to-marc/split'), { method: 'POST', body: form });
      };
      let res = await send(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) {
        sessionIdRef.current = null;
        res = await send(null);
      }
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Split export failed'));

      const fallback = `${file.name.replace(/\.[^.]+$/, '')}_split.zip`;
      const filename = parseContentDispositionFilename(res.headers.get('Content-Disposition'), fallback);
      const parts = Number(res.headers.get('X-File-Count') || '1');
      const count = Number(res.headers.get('X-Record-Count') || recordCount);
      const warningsCount = Number(res.headers.get('X-Warnings-Count') || '0');
      const blob = await res.blob();
      downloadBlob(blob, filename);
      setSuccess(
        `Split ${count.toLocaleString()} ${count === 1 ? 'record' : 'records'} into ${parts} ${outputFormat.toUpperCase()} ${parts === 1 ? 'file' : 'files'} → ${filename}`,
      );
      onRecordHistory({
        id: generateId(),
        tool: 'delimited',
        filename: file.name,
        outputFilename: filename,
        outputLabel: `Split ${parts}× ${outputFormat.toUpperCase()} (.zip)`,
        recordCount: count,
        warningsCount,
        timestamp: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Split export failed.');
    } finally {
      setIsSplitting(false);
    }
  };

  // Mapping Template handlers (#3)
  const allPresets = useMemo(
    () => [...BUILTIN_DELIMITED_PRESETS, ...savedPresets],
    [savedPresets],
  );
  const selectedPreset = allPresets.find((p) => p.id === selectedPresetId) || allPresets[0];

  const handleApplyPreset = () => {
    if (!selectedPreset || mappings.length === 0) return;
    const { next, matchedCount } = applyPresetToMappings(mappings, selectedPreset);
    setMappings(next);
    setPresetNotice(
      matchedCount > 0
        ? `Applied "${selectedPreset.name}" (${matchedCount} of ${mappings.length} columns matched).`
        : `No columns matched "${selectedPreset.name}" — you can still adjust tags manually.`,
    );
  };

  const handleSavePreset = () => {
    const cleanName = newPresetName.trim();
    if (!cleanName || mappings.length === 0) return;
    const created = buildPresetFromMappings(cleanName, mappings, `custom-${generateId()}`);
    const next = [created, ...savedPresets.filter((p) => p.name.toLowerCase() !== cleanName.toLowerCase())];
    setSavedPresets(next);
    saveDelimitedPresets(next);
    setSelectedPresetId(created.id);
    setNewPresetName('');
    setPresetNotice(`Saved template "${cleanName}" (${created.rules.filter((r) => r.enabled && r.tag).length} mapped cols).`);
  };

  const handleDeletePreset = (id: string) => {
    const next = savedPresets.filter((p) => p.id !== id);
    setSavedPresets(next);
    saveDelimitedPresets(next);
    setSelectedPresetId(BUILTIN_DELIMITED_PRESETS[0].id);
    setPresetNotice('Removed saved mapping template.');
  };

  const handleExportPresetsJson = () => {
    const payload = savedPresets.length > 0 ? savedPresets : BUILTIN_DELIMITED_PRESETS;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    downloadBlob(blob, 'marc-column-mapping-templates.json');
    setPresetNotice(`Exported ${payload.length} template(s) as JSON.`);
  };

  const handleImportPresetsJson = async (f: File) => {
    try {
      const text = await f.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const valid: DelimitedMappingPreset[] = list
        .filter((p) => p && typeof p.name === 'string' && Array.isArray(p.rules))
        .map((p) => ({
          id: `custom-${generateId()}`,
          name: String(p.name).trim(),
          description: p.description ? String(p.description) : `${p.rules.length} rules`,
          builtIn: false,
          rules: p.rules,
        }));
      if (valid.length === 0) {
        setError('JSON file does not contain valid mapping templates.');
        return;
      }
      const next = [...valid, ...savedPresets];
      setSavedPresets(next);
      saveDelimitedPresets(next);
      setSelectedPresetId(valid[0].id);
      setPresetNotice(`Imported ${valid.length} mapping template(s).`);
    } catch {
      setError('Could not read mapping templates JSON file.');
    }
  };

  // Inline row editor handlers (#1)
  const handleStartEditRow = (recIndex: number) => {
    const rowInfo = previewRowData[recIndex];
    if (!rowInfo) return;
    setEditingRowIndex(recIndex);
    setEditDraft({ ...rowInfo.values });
  };

  const handleSaveRowEdit = (recIndex: number) => {
    const rowInfo = previewRowData[recIndex];
    if (!rowInfo) return;
    const origIdx = rowInfo.origIndex;
    const changed: Record<string, string> = {};
    for (const [col, val] of Object.entries(editDraft)) {
      if (val !== (rowInfo.values[col] ?? '')) {
        changed[col] = val;
      }
    }
    if (Object.keys(changed).length > 0) {
      setCellEdits((prev) => ({
        ...prev,
        [origIdx]: { ...(prev[origIdx] || {}), ...changed },
      }));
    }
    setEditingRowIndex(null);
  };

  const handleRevertRowEdit = (origIdx: number) => {
    setCellEdits((prev) => {
      const next = { ...prev };
      delete next[origIdx];
      return next;
    });
    setEditingRowIndex(null);
  };

  const updateMapping = (idx: number, patch: Partial<DelimitedColumnMapping>) => {
    setMappings((prev) =>
      prev.map((m, i) => {
        if (i !== idx) return m;
        const next = { ...m, ...patch };
        if (patch.tag !== undefined && patch.tag.trim().length === 3 && !m.enabled) {
          next.enabled = true;
        }
        return next;
      }),
    );
  };

  const mappedCount = mappings.filter((m) => m.enabled && /^[0-9A-Za-z]{3}$/.test(m.tag.trim())).length;

  // Mirror backend left-to-right occurrence grouping so repeated item blocks (e.g. 952 #1, #2, #3)
  // show live occurrence badges right inside the mapping table.
  const { rowGroupNumber, tagGroupCounts } = useMemo(() => {
    const groupsByTag = new Map<string, Array<Set<string>>>();
    const rowGroup = new Map<number, number>();
    const counts = new Map<string, number>();

    mappings.forEach((m, idx) => {
      const tag = m.tag.trim();
      if (!m.enabled || !/^[0-9A-Za-z]{3}$/.test(tag) || CONTROL_TAGS.has(tag) || m.splitDelimiter) {
        return;
      }
      const subCode = (m.subfield || 'a').trim().replace(/^\$/, '')[0] || 'a';
      if (!groupsByTag.has(tag)) groupsByTag.set(tag, []);
      const groups = groupsByTag.get(tag)!;

      const explicitMatch = m.sourceColumn.trim().match(/^[0-9A-Za-z]{3}#(\d+)/);
      let groupIdx: number;
      if (explicitMatch) {
        groupIdx = Math.max(0, parseInt(explicitMatch[1], 10) - 1);
        while (groups.length <= groupIdx) groups.push(new Set());
      } else {
        const last = groups[groups.length - 1];
        if (!last || last.has(subCode)) {
          groups.push(new Set());
        }
        groupIdx = groups.length - 1;
      }

      groups[groupIdx].add(subCode);
      rowGroup.set(idx, groupIdx + 1);
      counts.set(tag, groups.length);
    });

    return { rowGroupNumber: rowGroup, tagGroupCounts: counts };
  }, [mappings]);

  const [armedMapIdx, setArmedMapIdx] = useState<number | null>(null);
  const [dragMapIdx, setDragMapIdx] = useState<number | null>(null);
  const [overMapIdx, setOverMapIdx] = useState<number | null>(null);

  useEffect(() => {
    if (armedMapIdx === null) return;
    const clearArm = () => setArmedMapIdx(null);
    window.addEventListener('mouseup', clearArm);
    return () => window.removeEventListener('mouseup', clearArm);
  }, [armedMapIdx]);

  const handleReorderMapping = (fromIdx: number, toIdx: number) => {
    setMappings((prev) => {
      if (
        fromIdx === toIdx ||
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= prev.length ||
        toIdx >= prev.length
      ) {
        return prev;
      }
      return arrayMove(prev, fromIdx, toIdx);
    });
  };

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
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) void handleFilesSelected(dropped, Boolean(file));
  };

  const cellInputCls =
    'rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-1.5 py-0.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81]';

  const editedRowCount = Object.keys(cellEdits).length;
  const activeExportCount = Math.max(0, recordCount - deletedIndices.size);
  const hasFilter = Boolean(previewQuery.trim() || yearFrom.trim() || yearTo.trim());
  const estimatedSplitParts = Math.max(1, Math.ceil(activeExportCount / Math.max(1, splitChunkSize)));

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
        accept=".xlsx,.xls,.csv,.tsv,.txt"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) void handleFilesSelected(files, false);
          e.target.value = '';
        }}
      />
      <input
        ref={addFilesInputRef}
        type="file"
        multiple
        accept=".xlsx,.xls,.csv,.tsv,.txt"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) void handleFilesSelected(files, true);
          e.target.value = '';
        }}
      />
      <input
        ref={importPresetInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportPresetsJson(f);
          e.target.value = '';
        }}
      />

      {isDragging && (
        <div className="absolute inset-0 z-40 bg-[#0F4C81]/10 dark:bg-blue-500/15 border-2 border-dashed border-[#0F4C81] dark:border-blue-400 flex items-center justify-center pointer-events-none">
          <div className="px-5 py-3 bg-white dark:bg-[#1B1E23] border border-[#0F4C81] dark:border-blue-400 text-xs font-semibold text-[#0F4C81] dark:text-blue-300">
            {file
              ? 'Drop more Excel / CSV files to auto-merge with current sheet'
              : 'Drop one or multiple Excel (.xlsx, .xls) or CSV/TSV booklists to map & merge into MARC21'}
          </div>
        </div>
      )}

      {!file ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-auto">
          <div className="w-full max-w-3xl">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E5E5] dark:border-[#262B33]">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  Excel / CSV → MARC21 Field Mapper
                </h2>
                <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  Convert any regular booklist Excel or CSV (Title, Author, ISBN, URL) into Koha-ready MARC21 catalog records.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => inspectFile(createSampleFile('vendorCsv'))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-800 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
                  <span>Load Sample</span>
                </button>
                <button
                  type="button"
                  disabled={isMergingFiles}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white text-xs font-medium cursor-pointer"
                >
                  {isMergingFiles ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FolderOpen className="h-3.5 w-3.5" />
                  )}
                  <span>{isMergingFiles ? 'Merging files…' : 'Open Excel / CSV(s)…'}</span>
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-zinc-600 dark:text-zinc-400">
              <div className="space-y-1">
                <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500">
                  Automatic Smart Mapping
                </div>
                <p>· <code className="font-mono">Title → 245$a</code>, <code className="font-mono">Author → 100$a</code> (+ auto <code className="font-mono">700$a</code>)</p>
                <p>· <code className="font-mono">ISBN → 020$a</code>, <code className="font-mono">Publisher/Place/Year → 264$a/$b/$c</code></p>
                <p>· <code className="font-mono">Subjects (;) → repeated 650$a</code>, <code className="font-mono">URL → 856$u</code></p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500">
                  Koha &amp; RDA Ready Output
                </div>
                <p>· Auto-generates valid 24-char UTF-8 <code className="font-mono">=LDR</code> &amp; 40-char <code className="font-mono">=008</code></p>
                <p>· Auto-generates RDA <code className="font-mono">336 / 337 / 338</code> &amp; <code className="font-mono">245</code> indicators</p>
                <p>· Groups <code className="font-mono">952$a/$b/$c/$p/$y</code> holdings + <code className="font-mono">942$c</code> item type</p>
              </div>
            </div>

            <div className="mt-5 p-3 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#181B20]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 text-xs">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  Reference Example ({VENDOR_CSV_SAMPLE_FILENAME})
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => inspectFile(createSampleFile('vendorCsv'))}
                    className="font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Load Sample
                  </button>
                  <span className="text-zinc-300 dark:text-zinc-600">|</span>
                  <button
                    type="button"
                    onClick={() => downloadSampleFile('vendorCsv')}
                    className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 hover:text-[#0F4C81] dark:hover:text-blue-300 cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download Sample .csv</span>
                  </button>
                </div>
              </div>
              <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                <code>{SAMPLE_SNIPPETS.vendorCsv}</code>
              </pre>
            </div>

            <p className="mt-4 pt-3 border-t border-[#E5E5E5] dark:border-[#232830] font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
              Limits: Max {limits.maxFileSizeMb} MB / file · up to {limits.maxRecords.toLocaleString()} rows
            </p>

            {error && (
              <div role="alert" className="mt-3 p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* Center Mapping & Preview Pane */}
          <section className="flex-1 min-w-0 min-h-[460px] lg:min-h-0 flex flex-col bg-white dark:bg-[#141619]">
            <div className="min-h-9 px-2 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-x-2 gap-y-1 shrink-0">
              <div
                role="tablist"
                aria-label="Field mapper views"
                className="flex items-center gap-0.5 h-9 max-w-full overflow-x-auto no-scrollbar"
              >
                <HoverTip
                  side="bottom"
                  className="h-full flex"
                  text="Assign each spreadsheet column to its MARC21 tag, indicators, subfield ($a/$b/$u), and multi-value split character."
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeView === 'map'}
                    onClick={() => setActiveView('map')}
                    className={`h-full px-2.5 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                      activeView === 'map'
                        ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-white dark:bg-[#141619]'
                        : 'border-transparent text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    Column → MARC Map ({mappedCount}/{mappings.length})
                  </button>
                </HoverTip>
                <HoverTip
                  side="bottom"
                  className="h-full flex"
                  text="Browse and search ALL mapped MARC21 .mrk records (paginated 50/100/200 per page) before exporting the full file."
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeView === 'preview'}
                    onClick={() => setActiveView('preview')}
                    className={`h-full px-2.5 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                      activeView === 'preview'
                        ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-white dark:bg-[#141619]'
                        : 'border-transparent text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    Live .mrk Preview ({recordCount.toLocaleString()})
                  </button>
                </HoverTip>
                <HoverTip
                  side="bottom"
                  className="h-full flex"
                  text="Inspect grouped duplicate books (ISBN-10/13, Control #, DOI, Title, Barcode 952$p), merge multiple copies into 1 Koha biblio with all 952 holdings, or selectively delete duplicates."
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeView === 'duplicates'}
                    onClick={() => setActiveView('duplicates')}
                    className={`h-full px-2.5 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                      activeView === 'duplicates'
                        ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-white dark:bg-[#141619]'
                        : 'border-transparent text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    Duplicates{duplicateCount > 0 ? ` (${duplicateCount})` : ''}
                  </button>
                </HoverTip>
              </div>

              <div className="flex flex-wrap items-center gap-1 py-1 ml-auto shrink-0">
                <HoverTip
                  side="bottom"
                  text="Merge additional Excel/CSV vendor sheets into this dataset with unioned headers so you can cross-deduplicate and build 1 combined MARC21 file."
                >
                  <button
                    type="button"
                    disabled={isMergingFiles}
                    onClick={() => addFilesInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#0F4C81]/60 dark:border-blue-500/60 bg-white dark:bg-[#20242B] text-[#0F4C81] dark:text-blue-300 hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B] disabled:opacity-45 cursor-pointer"
                  >
                    {isMergingFiles ? <Loader2 className="h-3 w-3 animate-spin" /> : <FilePlus2 className="h-3 w-3" />}
                    <span>Add Files</span>
                  </button>
                </HoverTip>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  Replace…
                </button>
                <HoverTip
                  side="bottom"
                  text="Clear loaded spreadsheet, mappings, inline edits, and deleted rows to start fresh."
                >
                  <button
                    type="button"
                    onClick={() => inspectFile(null)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-rose-200 dark:border-rose-900/70 bg-white dark:bg-[#20242B] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                </HoverTip>
              </div>
            </div>

            {mergedBreakdown.length > 1 && (
              <div className="px-3 py-1 border-b border-[#0F4C81]/20 dark:border-blue-500/25 bg-[#F4F8FC] dark:bg-[#141D28] flex flex-wrap items-center gap-1.5 text-[11px] text-[#0F4C81] dark:text-blue-300 shrink-0">
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className="font-semibold">Merged {mergedBreakdown.length} spreadsheets:</span>
                <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300 truncate">
                  {mergedBreakdown.join(' + ')}
                </span>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-hidden relative">
              {(isLoading || isPreviewing || isMergingFiles) && (
                <div className="absolute inset-0 z-20 bg-white/75 dark:bg-[#141619]/75 flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81] dark:text-blue-400" />
                  <span>
                    {isMergingFiles
                      ? 'Merging spreadsheets…'
                      : isLoading
                        ? 'Inspecting spreadsheet columns…'
                        : 'Generating MARC preview…'}
                  </span>
                </div>
              )}

              {activeView === 'map' ? (
                <div className="h-full flex flex-col">
                  {/* Saved Column Mapping Templates Bar (#3) */}
                  <div className="px-3 py-2 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 font-semibold text-[11px] text-zinc-700 dark:text-zinc-300">
                        <Bookmark className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
                        <span>Templates:</span>
                      </span>
                      <select
                        aria-label="Column mapping template"
                        value={selectedPresetId}
                        onChange={(e) => setSelectedPresetId(e.target.value)}
                        className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-xs text-zinc-800 dark:text-zinc-200 max-w-[230px]"
                      >
                        <optgroup label="Built-in Library Templates">
                          {BUILTIN_DELIMITED_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </optgroup>
                        {savedPresets.length > 0 && (
                          <optgroup label="Saved Custom Templates">
                            {savedPresets.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      <HoverTip
                        side="bottom"
                        text={selectedPreset?.description || 'Apply selected template rules onto matching columns.'}
                      >
                        <button
                          type="button"
                          onClick={handleApplyPreset}
                          className="px-2.5 py-1 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer"
                        >
                          Apply
                        </button>
                      </HoverTip>
                      {selectedPreset && !selectedPreset.builtIn && (
                        <HoverTip side="bottom" text={`Delete saved template "${selectedPreset.name}".`}>
                          <button
                            type="button"
                            onClick={() => handleDeletePreset(selectedPreset.id)}
                            aria-label="Delete selected template"
                            className="p-1 rounded border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </HoverTip>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        value={newPresetName}
                        onChange={(e) => setNewPresetName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && newPresetName.trim()) handleSavePreset();
                        }}
                        placeholder="Save current map as…"
                        className="w-40 px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                      />
                      <button
                        type="button"
                        disabled={!newPresetName.trim()}
                        onClick={handleSavePreset}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] disabled:opacity-40 text-[11px] text-zinc-800 dark:text-zinc-200 cursor-pointer"
                      >
                        <Save className="h-3 w-3" />
                        <span>Save</span>
                      </button>
                      <HoverTip side="bottom" text="Export saved mapping templates as JSON to share with colleagues.">
                        <button
                          type="button"
                          onClick={handleExportPresetsJson}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          <span>JSON</span>
                        </button>
                      </HoverTip>
                      <HoverTip side="bottom" text="Import shared column mapping templates from a JSON file.">
                        <button
                          type="button"
                          onClick={() => importPresetInputRef.current?.click()}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                        >
                          <Upload className="h-3 w-3" />
                          <span>Import</span>
                        </button>
                      </HoverTip>
                    </div>

                    {presetNotice && (
                      <div className="w-full text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-2">
                        <span>{presetNotice}</span>
                        <button
                          type="button"
                          onClick={() => setPresetNotice(null)}
                          className="text-zinc-400 hover:text-zinc-600 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-h-0 overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
                      <tr>
                        <th className="py-1.5 pl-2 pr-1 w-7" aria-label="Reorder">
                          <HoverTip
                            side="bottom"
                            text="Drag rows up or down to change subfield order (e.g. 245$a/$b/$c) and repeated field grouping (952 #1, #2)."
                          >
                            <GripVertical className="h-3 w-3 text-zinc-400 cursor-help" />
                          </HoverTip>
                        </th>
                        <th className="py-1.5 px-2 w-10">
                          <HoverTip side="bottom" text="Uncheck a column to skip it during MARC conversion.">
                            <span className="cursor-help">Use</span>
                          </HoverTip>
                        </th>
                        <th className="py-1.5 px-3">Source Spreadsheet Column</th>
                        <th className="py-1.5 px-2 font-mono w-20">
                          <HoverTip side="bottom" text="3-digit MARC21 tag (e.g. 245 Title, 100 Author, 020 ISBN, 264 Publisher, 650 Subject, 856 URL, 952 Koha item).">
                            <span className="cursor-help">Tag</span>
                          </HoverTip>
                        </th>
                        <th className="py-1.5 px-2 font-mono w-14">
                          <HoverTip side="bottom" text="First MARC indicator (use \\ for blank). Controls filing/display rules on variable fields.">
                            <span className="cursor-help">Ind1</span>
                          </HoverTip>
                        </th>
                        <th className="py-1.5 px-2 font-mono w-14">
                          <HoverTip side="bottom" text="Second MARC indicator (use \\ for blank). For 245, non-filing count can be auto-calculated on the right.">
                            <span className="cursor-help">Ind2</span>
                          </HoverTip>
                        </th>
                        <th className="py-1.5 px-2 font-mono w-16">
                          <HoverTip side="bottom" text="Single subfield letter without $ (e.g. a for 245$a Title, b for 264$b Publisher, u for 856$u URL).">
                            <span className="cursor-help">Sub $</span>
                          </HoverTip>
                        </th>
                        <th className="py-1.5 px-2 font-mono w-24">
                          <HoverTip side="bottom" text="Character that separates multiple values inside one cell (e.g. ';' splits 'Physics; Math' into two 650$a subject fields). Leave blank for single value.">
                            <span className="cursor-help">Split by</span>
                          </HoverTip>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                      {mappings.map((m, idx) => {
                        const isControl = CONTROL_TAGS.has(m.tag.trim());
                        const cleanTag = m.tag.trim();
                        const grpNum = rowGroupNumber.get(idx);
                        const hasMultipleGroups = (tagGroupCounts.get(cleanTag) || 0) > 1 && grpNum !== undefined;
                        const isDraggedMap = dragMapIdx === idx;
                        const dropBeforeMap =
                          overMapIdx === idx && dragMapIdx !== null && dragMapIdx > idx;
                        const dropAfterMap =
                          overMapIdx === idx && dragMapIdx !== null && dragMapIdx < idx;
                        return (
                          <tr
                            key={m.sourceColumn}
                            draggable={armedMapIdx === idx}
                            onDragStart={(e) => {
                              if (armedMapIdx !== idx) {
                                e.preventDefault();
                                return;
                              }
                              e.stopPropagation();
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData(REORDER_MIME, `map:${idx}`);
                              setDragMapIdx(idx);
                            }}
                            onDragOver={(e) => {
                              if (dragMapIdx === null) return;
                              e.preventDefault();
                              e.stopPropagation();
                              e.dataTransfer.dropEffect = 'move';
                              if (overMapIdx !== idx) setOverMapIdx(idx);
                            }}
                            onDrop={(e) => {
                              if (dragMapIdx === null) return;
                              e.preventDefault();
                              e.stopPropagation();
                              handleReorderMapping(dragMapIdx, idx);
                              setDragMapIdx(null);
                              setOverMapIdx(null);
                              setArmedMapIdx(null);
                            }}
                            onDragEnd={() => {
                              setDragMapIdx(null);
                              setOverMapIdx(null);
                              setArmedMapIdx(null);
                            }}
                            className={`${
                              isDraggedMap ? 'opacity-45' : m.enabled ? 'hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]' : 'opacity-55'
                            } ${
                              dropBeforeMap
                                ? 'border-t-2 border-t-[#0F4C81] dark:border-t-blue-400'
                                : dropAfterMap
                                  ? 'border-b-2 border-b-[#0F4C81] dark:border-b-blue-400'
                                  : ''
                            }`}
                          >
                            <td className="py-1.5 pl-2 pr-1">
                              <button
                                type="button"
                                onMouseDown={() => setArmedMapIdx(idx)}
                                onMouseUp={() => setArmedMapIdx(null)}
                                onKeyDown={(e) => {
                                  if (e.altKey && e.key === 'ArrowUp' && idx > 0) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleReorderMapping(idx, idx - 1);
                                  } else if (
                                    e.altKey &&
                                    e.key === 'ArrowDown' &&
                                    idx < mappings.length - 1
                                  ) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleReorderMapping(idx, idx + 1);
                                  }
                                }}
                                title="Drag to reorder column mapping (or Alt+↑ / Alt+↓)"
                                aria-label={`Drag to reorder mapping ${m.sourceColumn}`}
                                className="p-0.5 text-zinc-300 dark:text-zinc-600 hover:text-zinc-600 dark:hover:text-zinc-300 cursor-grab active:cursor-grabbing"
                              >
                                <GripVertical className="h-3.5 w-3.5" />
                              </button>
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="checkbox"
                                checked={m.enabled}
                                onChange={(e) => updateMapping(idx, { enabled: e.target.checked })}
                                aria-label={`Include ${m.sourceColumn}`}
                                className="accent-[#0F4C81] cursor-pointer"
                              />
                            </td>
                            <td className="py-1.5 px-3 max-w-[260px]">
                              <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                {m.sourceColumn}
                              </div>
                              {m.samples && m.samples.length > 0 && (
                                <div className="font-mono text-[11px] text-zinc-500 truncate">
                                  e.g. {m.samples[0]}
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 px-2 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="text"
                                  maxLength={3}
                                  value={m.tag}
                                  onChange={(e) => updateMapping(idx, { tag: e.target.value })}
                                  placeholder="245"
                                  className={`w-14 ${cellInputCls}`}
                                />
                                {hasMultipleGroups && (
                                  <HoverTip
                                    side="top"
                                    text={`Repeated item / field occurrence #${grpNum} for =${cleanTag}. Columns marked #${grpNum} are grouped into their own separate =${cleanTag} field.`}
                                  >
                                    <span className="px-1 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-300 font-mono text-[11px] font-semibold cursor-help">
                                      #{grpNum}
                                    </span>
                                  </HoverTip>
                                )}
                              </div>
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                maxLength={1}
                                disabled={isControl}
                                value={m.ind1 === ' ' ? '\\' : m.ind1}
                                onChange={(e) => updateMapping(idx, { ind1: e.target.value || ' ' })}
                                className={`w-9 text-center disabled:opacity-35 ${cellInputCls}`}
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                maxLength={1}
                                disabled={isControl}
                                value={m.ind2 === ' ' ? '\\' : m.ind2}
                                onChange={(e) => updateMapping(idx, { ind2: e.target.value || ' ' })}
                                className={`w-9 text-center disabled:opacity-35 ${cellInputCls}`}
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                maxLength={1}
                                disabled={isControl}
                                value={isControl ? '' : m.subfield}
                                onChange={(e) => updateMapping(idx, { subfield: e.target.value })}
                                placeholder="a"
                                className={`w-10 text-center disabled:opacity-35 ${cellInputCls}`}
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                maxLength={3}
                                disabled={isControl}
                                value={m.splitDelimiter}
                                onChange={(e) => updateMapping(idx, { splitDelimiter: e.target.value })}
                                placeholder="none (;)"
                                title="Split multi-value cells into repeated MARC fields (e.g. ; for 650 subjects)"
                                className={`w-16 disabled:opacity-35 ${cellInputCls}`}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
              ) : activeView === 'duplicates' ? (
                <DuplicatesInspectorView
                  groups={duplicateGroups}
                  totalDuplicates={duplicateCount}
                  reasons={duplicateReasons}
                  truncatedGroups={truncatedGroups}
                  matchBy={dedupMatchBy}
                  matchByOptions={MARC_MATCH_BY_OPTIONS}
                  onChangeMatchBy={(next) =>
                    handleDedupSettingsChange(deduplicate, next as MarcDedupMatchBy, dedupStrategy)
                  }
                  strategy={dedupStrategy}
                  strategyOptions={MARC_DEDUP_STRATEGY_OPTIONS}
                  onChangeStrategy={(next) =>
                    handleDedupSettingsChange(deduplicate, dedupMatchBy, next as MarcDedupStrategy)
                  }
                  isLoading={isPreviewing}
                  autoDedupActive={deduplicate}
                  onApplyAutoDedup={() =>
                    handleDedupSettingsChange(!deduplicate, dedupMatchBy, dedupStrategy)
                  }
                  applyAutoLabel={
                    deduplicate ? 'Auto-Dedup / Merge Active ✓' : 'Apply Auto-Dedup / Merge'
                  }
                  deletedIndices={deletedIndices}
                  onDeleteIndices={handleBulkDeleteIndices}
                  onRestoreIndices={handleBulkRestoreIndices}
                  onKeepOnlyIndex={(keepIdx, allIndices) => {
                    const toDelete = allIndices.filter((i) => i !== keepIdx);
                    setDeletedIndices((prev) => {
                      const next = new Set(prev);
                      next.delete(keepIdx);
                      for (const i of toDelete) next.add(i);
                      return next;
                    });
                    setSelectedIndices((prev) => {
                      const next = new Set(prev);
                      for (const i of toDelete) next.delete(i);
                      return next;
                    });
                  }}
                  onInspectRecord={(rowIdx) => {
                    setPreviewQuery('');
                    setYearFrom('');
                    setYearTo('');
                    setPreviewOffset(Math.floor(rowIdx / previewLimit) * previewLimit);
                    setActiveView('preview');
                  }}
                  filename={file.name}
                />
              ) : (
                <div className="h-full flex flex-col">
                  <PaginationToolbar
                    offset={previewOffset}
                    limit={previewLimit}
                    totalCount={recordCount}
                    filteredCount={filteredCount}
                    query={previewQuery}
                    placeholder="Filter title, author, ISBN, barcode…"
                    isLoading={isPreviewing}
                    itemLabel="records"
                    yearFrom={yearFrom}
                    yearTo={yearTo}
                    onYearRangeChange={(from, to) => {
                      setYearFrom(from);
                      setYearTo(to);
                      setEditingRowIndex(null);
                      setPreviewOffset(0);
                    }}
                    onExportFiltered={
                      hasFilter && activeFilteredCount > 0 ? () => void handleExport(true) : undefined
                    }
                    isExportingFiltered={isExportingFiltered}
                    exportFilteredLabel={`Export ${outputFormat.toUpperCase()} ${activeFilteredCount === 1 ? 'Match' : 'Matches'} (${activeFilteredCount.toLocaleString()})`}
                    onPageChange={(nextOffset, nextLimit) => {
                      setEditingRowIndex(null);
                      setPreviewOffset(nextOffset);
                      if (nextLimit !== undefined) setPreviewLimit(nextLimit);
                    }}
                    onSearch={(q) => {
                      setEditingRowIndex(null);
                      setPreviewQuery(q);
                      setPreviewOffset(0);
                    }}
                    rightSlot={
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!previewMrk}
                          onClick={async () => {
                            if (!previewMrk) return;
                            const ok = await copyToClipboard(previewMrk);
                            if (ok) {
                              setCopiedPreview(true);
                              setTimeout(() => setCopiedPreview(false), 1600);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] disabled:opacity-40 cursor-pointer"
                        >
                          {copiedPreview ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedPreview ? 'Copied' : 'Copy page'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            refreshMarcPreview(previewOffset, previewLimit, previewQuery, undefined, yearFrom, yearTo)
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Refresh</span>
                        </button>
                      </div>
                    }
                  />
                  <RowSelectionBar
                    selectedCount={selectedIndices.size}
                    deletedCount={deletedIndices.size}
                    editedCount={editedRowCount}
                    totalCount={recordCount}
                    onDeleteSelected={handleDeleteSelected}
                    onClearSelection={() => setSelectedIndices(new Set())}
                    onRestoreAll={() => setDeletedIndices(new Set())}
                    onResetEdits={() => {
                      setCellEdits({});
                      setEditingRowIndex(null);
                    }}
                  />
                  {previewWarnings.length > 0 && (
                    <div className="px-3 py-1.5 border-b border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 text-[11px] text-amber-900 dark:text-amber-200 shrink-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <AlertCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>
                            {previewWarnings.length} MARC21 validation warning{previewWarnings.length === 1 ? '' : 's'} on this preview page
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowWarningsBanner((v) => !v)}
                          className="underline text-amber-800 dark:text-amber-300 cursor-pointer"
                        >
                          {showWarningsBanner ? 'Hide' : 'Show details'}
                        </button>
                      </div>
                      {showWarningsBanner && (
                        <ul className="mt-1.5 max-h-28 overflow-auto space-y-0.5 font-mono text-[11px] list-disc pl-4">
                          {previewWarnings.slice(0, 30).map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                          {previewWarnings.length > 30 && (
                            <li className="italic">…and {previewWarnings.length - 30} more warnings</li>
                          )}
                        </ul>
                      )}
                    </div>
                  )}
                  <div className="flex-1 overflow-auto p-3 flex flex-col gap-3">
                    {previewRecords.length > 0 ? (
                      previewRecords.map((rec) => {
                        const isDeleted = deletedIndices.has(rec.index);
                        const isSelected = selectedIndices.has(rec.index);
                        const rowInfo = previewRowData[rec.index];
                        const isEditingThis = editingRowIndex === rec.index && Boolean(rowInfo);
                        const isRowEdited = Boolean(rowInfo && cellEdits[rowInfo.origIndex]);
                        return (
                          <div
                            key={rec.index}
                            className={`rounded border ${
                              isDeleted
                                ? 'border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20 opacity-65'
                                : isSelected
                                  ? 'border-[#0F4C81] dark:border-blue-500 bg-[#F7FAFE] dark:bg-[#161F2C]'
                                  : isRowEdited
                                    ? 'border-blue-300 dark:border-blue-700 bg-white dark:bg-[#141619]'
                                    : 'border-[#D8D8D8] dark:border-[#262B33] bg-white dark:bg-[#141619]'
                            }`}
                          >
                            <div className="px-2.5 py-1.5 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F7F7F7] dark:bg-[#1B1E23] flex items-center justify-between gap-2 text-[11px]">
                              <div className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  disabled={isDeleted}
                                  checked={isSelected}
                                  onChange={() => toggleSelectRow(rec.index)}
                                  aria-label={`Select row #${rec.index + 1}`}
                                  className="accent-[#0F4C81] cursor-pointer disabled:opacity-30 shrink-0"
                                />
                                <span className="font-mono font-semibold text-zinc-500 shrink-0">
                                  #{rec.index + 1}
                                </span>
                                <span
                                  className={`font-medium truncate ${
                                    isDeleted
                                      ? 'line-through text-rose-700 dark:text-rose-400'
                                      : 'text-zinc-800 dark:text-zinc-200'
                                  }`}
                                >
                                  {rec.title}
                                </span>
                                {rec.identifier && (
                                  <span className="font-mono text-[11px] text-zinc-500 shrink-0">
                                    {rec.identifier}
                                  </span>
                                )}
                                {isRowEdited && !isDeleted && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 font-mono text-[11px] text-blue-700 dark:text-blue-300 shrink-0">
                                    edited
                                  </span>
                                )}
                                {isDeleted && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 font-mono text-[11px] text-rose-700 dark:text-rose-300 shrink-0">
                                    Deleted
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {rowInfo && !isDeleted && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      isEditingThis ? setEditingRowIndex(null) : handleStartEditRow(rec.index)
                                    }
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                                      isEditingThis
                                        ? 'bg-[#0F4C81] text-white'
                                        : 'text-zinc-600 dark:text-zinc-300 hover:text-[#0F4C81] hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B]'
                                    }`}
                                  >
                                    <Pencil className="h-3 w-3" />
                                    <span>{isEditingThis ? 'Close Editor' : 'Edit Values'}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => toggleDeleteRow(rec.index)}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                                    isDeleted
                                      ? 'border border-emerald-600/60 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 bg-white dark:bg-[#141619]'
                                      : 'text-zinc-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                  }`}
                                >
                                  {isDeleted ? (
                                    <>
                                      <RotateCcw className="h-3 w-3" />
                                      <span>Restore</span>
                                    </>
                                  ) : (
                                    <>
                                      <Trash2 className="h-3 w-3" />
                                      <span>Delete</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>

                            {isEditingThis && rowInfo && (
                              <div className="p-2.5 border-b border-[#0F4C81]/25 dark:border-blue-500/30 bg-[#F4F8FC] dark:bg-[#131C28] flex flex-col gap-2 text-xs">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {Object.keys(rowInfo.values).map((colName) => (
                                    <label key={colName} className="flex flex-col gap-0.5">
                                      <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 truncate">
                                        {colName}
                                      </span>
                                      <input
                                        type="text"
                                        value={editDraft[colName] ?? ''}
                                        onChange={(e) =>
                                          setEditDraft((prev) => ({ ...prev, [colName]: e.target.value }))
                                        }
                                        className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81]"
                                      />
                                    </label>
                                  ))}
                                </div>
                                <div className="flex items-center justify-between gap-2 pt-1">
                                  <div>
                                    {isRowEdited && (
                                      <button
                                        type="button"
                                        onClick={() => handleRevertRowEdit(rowInfo.origIndex)}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] cursor-pointer"
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                        <span>Revert Row</span>
                                      </button>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setEditingRowIndex(null)}
                                      className="px-2.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 text-[11px] cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveRowEdit(rec.index)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 text-white text-[11px] font-medium cursor-pointer"
                                    >
                                      <Check className="h-3 w-3" />
                                      <span>Apply Row Edit</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}

                            <div className="p-2.5 overflow-x-auto">
                              <MarcSyntaxBlock text={rec.mrk} />
                            </div>
                          </div>
                        );
                      })
                    ) : previewMrk ? (
                      <MarcSyntaxBlock text={previewMrk} />
                    ) : (
                      <p className="text-xs text-zinc-500">
                        {hasFilter
                          ? 'No rows matched your search / year filter.'
                          : 'No MARC records generated yet.'}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Right Docked MARC Output Settings */}
          <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col overflow-y-auto">
            <div className="h-9 px-3.5 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center text-xs font-semibold text-zinc-800 dark:text-zinc-200 shrink-0">
              MARC21 Output Settings
            </div>

            <div className="p-3.5 flex flex-col gap-3.5 text-xs">
              <div>
                <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                  Target MARC Format
                </div>
                <div className="grid grid-cols-3 rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5">
                  {(
                    [
                      ['mrc', '.mrc', 'Binary ISO 2709 MARC21 — upload this directly into Koha, Alma, or Symphony staging.'],
                      ['mrk', '.mrk', 'Plain-text MarcEdit mnemonic format — easy to read or inspect in MARC21 Workbench.'],
                      ['marcxml', '.xml', 'Library of Congress MARCXML — best for XML tools and institutional repositories.'],
                    ] as [TargetMarcFormat, string, string][]
                  ).map(([fmt, label, tip]) => (
                    <HoverTip key={fmt} side="left" block heading={`MARC ${label}`} text={tip}>
                      <button
                        type="button"
                        onClick={() => {
                          setOutputFormat(fmt);
                          setSuccess(null);
                          setError(null);
                        }}
                        className={`w-full py-1 rounded font-mono text-xs cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C81] dark:focus-visible:ring-blue-400 ${
                          outputFormat === fmt
                            ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {label}
                      </button>
                    </HoverTip>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5 text-zinc-700 dark:text-zinc-300">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500">
                  Auto-Generate MARC Essentials
                </span>
                <HoverTip
                  side="left"
                  block
                  text="Automatically builds the mandatory 24-character =LDR header with UTF-8 flag and chosen material type so Koha & MarcEdit read accents and records cleanly."
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={generateLeader} onChange={(e) => setGenerateLeader(e.target.checked)} className="accent-[#0F4C81]" />
                    <span>Valid 24-char UTF-8 Leader (=LDR)</span>
                  </label>
                </HoverTip>
                {generateLeader && (
                  <div className="pl-5 flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <span className="shrink-0">Material:</span>
                    <select
                      aria-label="MARC Leader material type"
                      value={leaderMaterial}
                      onChange={(e) => setLeaderMaterial(e.target.value)}
                      className="flex-1 min-w-0 px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-800 dark:text-zinc-200"
                    >
                      {LDR_MATERIAL_PRESETS.map((p) => (
                        <option key={p.id} value={`${p.typeCode}${p.bibLevel}`}>
                          {p.shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <HoverTip
                  side="left"
                  block
                  text="Automatically generates the 40-character =008 fixed field using each record's publication year, country, online/print status, and language (powers Koha OPAC search facets)."
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={generate008} onChange={(e) => setGenerate008(e.target.checked)} className="accent-[#0F4C81]" />
                    <span>40-char 008 fixed field</span>
                  </label>
                </HoverTip>
                {generate008 && (
                  <div className="pl-5 grid grid-cols-2 gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[11px]">008 Language</span>
                      <select
                        aria-label="Default 008 language"
                        value={defaultLanguage}
                        onChange={(e) => setDefaultLanguage(e.target.value)}
                        className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-800 dark:text-zinc-200"
                      >
                        {MARC_LANGUAGE_OPTIONS.map((o) => (
                          <option key={o.code} value={o.code}>
                            {o.code} — {o.label.slice(6)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[11px]">008 Country</span>
                      <select
                        aria-label="Default 008 country"
                        value={defaultCountry}
                        onChange={(e) => setDefaultCountry(e.target.value)}
                        className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-800 dark:text-zinc-200"
                      >
                        <option value="auto">Auto (264$a)</option>
                        {MARC_COUNTRY_OPTIONS.map((o) => (
                          <option key={o.code} value={o.code}>
                            {o.code.trim()} — {o.label.slice(6)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                <HoverTip
                  side="left"
                  block
                  text="Adds modern RDA 336 (text), 337 (computer/unmediated), and 338 (online resource/volume) tags automatically based on whether a URL (856$u) is mapped."
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={generateRda} onChange={(e) => setGenerateRda(e.target.checked)} className="accent-[#0F4C81]" />
                    <span>RDA 336 / 337 / 338 fields</span>
                  </label>
                </HoverTip>
                <HoverTip
                  side="left"
                  block
                  text="Automatically sets the 245 second indicator (e.g. 4 for 'The ', 3 for 'An ', 2 for 'A ') so titles sort alphabetically without leading articles."
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={fix245Indicators} onChange={(e) => setFix245Indicators(e.target.checked)} className="accent-[#0F4C81]" />
                    <span>Auto-set 245 non-filing indicator</span>
                  </label>
                </HoverTip>
                <HoverTip
                  side="left"
                  block
                  heading="Auto-Fill Missing Details via Free Open APIs"
                  text="For rows that have an ISBN (020$a), automatically fills missing call numbers (050/082), publisher (264), pages (300), abstract (520), and subjects (650) from Library of Congress, Harvard, OpenLibrary, Google Books & DOAB. For 500+ books, export first and run resumable batch enrichment in MARC21 Workbench."
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={enrichByIsbn} onChange={(e) => setEnrichByIsbn(e.target.checked)} className="accent-[#0F4C81]" />
                    <span>Auto-fill missing metadata by ISBN</span>
                  </label>
                </HoverTip>
                <HoverTip
                  side="left"
                  block
                  text="Adds a verified 856 42 Cover Image URL (OpenLibrary Covers with Google Books Jackets fallback) to records with an ISBN so Koha OPAC displays book jackets."
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={includeCoverLink} onChange={(e) => setIncludeCoverLink(e.target.checked)} className="accent-[#0F4C81]" />
                    <span>Add verified cover link (856 42 · OL / Google)</span>
                  </label>
                </HoverTip>
                {(enrichByIsbn || includeCoverLink) && (
                  <div className="pl-5 flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <span>Enrich on export:</span>
                    <select
                      aria-label="ISBN enrichment limit on export"
                      value={enrichLimit}
                      onChange={(e) => setEnrichLimit(Number(e.target.value))}
                      className="px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-800 dark:text-zinc-200"
                    >
                      {[25, 50, 100, 200].map((n) => (
                        <option key={n} value={n}>
                          First {n} rows
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <HoverTip
                side="left"
                block
                heading="Koha 942$c Item Type"
                text="Writes the biblio-level item type code (e.g. BK for Books, EBK for eBooks) into tag 942$c so Koha displays the right material icon and circulation rules. Leave blank to omit 942."
              >
                <div className="w-full">
                  <label htmlFor="delim-942c" className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Koha 942$c Item Type (optional)
                  </label>
                  <input
                    id="delim-942c"
                    type="text"
                    value={kohaItemType942c}
                    onChange={(e) => setKohaItemType942c(e.target.value)}
                    placeholder="BK, EBK, etc. (blank to skip)"
                    className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </HoverTip>

              {/* Default Koha 952 Holdings Builder (#12) */}
              <div className="p-2.5 rounded border border-[#D8D8D8] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-2">
                <HoverTip
                  side="left"
                  block
                  heading="Default Koha 952 Item Holdings"
                  text="Automatically adds a Koha 952 item record (using your saved Library Defaults) to rows that don't already have 952 columns in the spreadsheet."
                >
                  <label className="flex items-center gap-2 font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={defaultKoha952.enabled}
                      onChange={(e) =>
                        setDefaultKoha952((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="accent-[#0F4C81]"
                    />
                    <span>Add default Koha 952 item</span>
                  </label>
                </HoverTip>

                {defaultKoha952.enabled && (
                  <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                    <label className="col-span-2 flex flex-col gap-0.5">
                      <span className="text-[11px] text-zinc-500">Action Mode</span>
                      <select
                        value={defaultKoha952.actionMode || 'add'}
                        onChange={(e) =>
                          setDefaultKoha952((prev) => ({
                            ...prev,
                            actionMode: e.target.value as Koha952ActionMode,
                          }))
                        }
                        className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] text-[11px] text-zinc-900 dark:text-zinc-100"
                      >
                        <option value="add">Add new 952 item(s)</option>
                        <option value="fillMissing">Fill missing subfields in existing 952</option>
                        <option value="overwrite">Overwrite chosen subfields in existing 952</option>
                      </select>
                    </label>
                    {(defaultKoha952.actionMode || 'add') === 'add' && (
                      <>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] text-zinc-500">Copies / row</span>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={defaultKoha952.copiesPerRecord ?? 1}
                            onChange={(e) =>
                              setDefaultKoha952((prev) => ({
                                ...prev,
                                copiesPerRecord: Math.min(20, Math.max(1, parseInt(e.target.value || '1', 10) || 1)),
                              }))
                            }
                            className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                          />
                        </label>
                        <label className="flex items-end pb-1 gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(defaultKoha952.autoCopyNumber)}
                            onChange={(e) =>
                              setDefaultKoha952((prev) => ({ ...prev, autoCopyNumber: e.target.checked }))
                            }
                            className="accent-[#0F4C81]"
                          />
                          <span>Auto $t Copy #</span>
                        </label>
                      </>
                    )}
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-zinc-500">$a Home Branch</span>
                      <input
                        type="text"
                        value={defaultKoha952.homeBranch}
                        onChange={(e) =>
                          setDefaultKoha952((prev) => ({
                            ...prev,
                            homeBranch: e.target.value,
                            holdingBranch: prev.holdingBranch === prev.homeBranch ? e.target.value : prev.holdingBranch,
                          }))
                        }
                        className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-zinc-500">$b Holding</span>
                      <input
                        type="text"
                        value={defaultKoha952.holdingBranch}
                        onChange={(e) =>
                          setDefaultKoha952((prev) => ({ ...prev, holdingBranch: e.target.value }))
                        }
                        placeholder={(defaultKoha952.actionMode || 'add') === 'add' ? 'Same as $a' : '(keep)'}
                        className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-zinc-500">$c Location</span>
                      <input
                        type="text"
                        value={defaultKoha952.location}
                        onChange={(e) =>
                          setDefaultKoha952((prev) => ({ ...prev, location: e.target.value }))
                        }
                        className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-zinc-500">$y Item Type</span>
                      <input
                        type="text"
                        value={defaultKoha952.itemType}
                        onChange={(e) =>
                          setDefaultKoha952((prev) => ({ ...prev, itemType: e.target.value }))
                        }
                        className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="col-span-2 flex flex-col gap-0.5">
                      <span className="text-[11px] text-zinc-500">$o Call Number Source</span>
                      <select
                        value={defaultKoha952.callNumberSource}
                        onChange={(e) =>
                          setDefaultKoha952((prev) => ({
                            ...prev,
                            callNumberSource: e.target.value as DefaultKoha952Config['callNumberSource'],
                          }))
                        }
                        className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] text-[11px] text-zinc-900 dark:text-zinc-100"
                      >
                        <option value="auto">Auto (050 → 082)</option>
                        <option value="050">LC Call # (050)</option>
                        <option value="082">Dewey (082)</option>
                        <option value="none">None</option>
                      </select>
                    </label>
                    <label className="col-span-2 flex flex-col gap-0.5">
                      <span className="text-[11px] text-zinc-500">$p Barcode Mode</span>
                      <select
                        value={defaultKoha952.barcodeMode || 'none'}
                        onChange={(e) =>
                          setDefaultKoha952((prev) => ({
                            ...prev,
                            barcodeMode: e.target.value as DefaultKoha952Config['barcodeMode'],
                          }))
                        }
                        className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] text-[11px] text-zinc-900 dark:text-zinc-100"
                      >
                        <option value="none">No barcode ($p skipped)</option>
                        <option value="sequential">Sequential per item (1, 2, 3…)</option>
                        <option value="perRecordCopy">Per row + copy suffix (-C1, -C2)</option>
                      </select>
                    </label>
                    {(defaultKoha952.barcodeMode === 'sequential' ||
                      defaultKoha952.barcodeMode === 'perRecordCopy') && (
                      <>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] text-zinc-500">Prefix (blank = numeric)</span>
                          <input
                            type="text"
                            value={defaultKoha952.barcodePrefix}
                            onChange={(e) =>
                              setDefaultKoha952((prev) => ({ ...prev, barcodePrefix: e.target.value }))
                            }
                            placeholder="ACC- or blank"
                            className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] text-zinc-500">Suffix (opt)</span>
                          <input
                            type="text"
                            value={defaultKoha952.barcodeSuffix || ''}
                            onChange={(e) =>
                              setDefaultKoha952((prev) => ({ ...prev, barcodeSuffix: e.target.value }))
                            }
                            placeholder="Optional"
                            className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] text-zinc-500">Start #</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={defaultKoha952.barcodeStart}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/[^\d]/g, '');
                              setDefaultKoha952((prev) => ({
                                ...prev,
                                barcodeStart: cleaned,
                              }));
                            }}
                            onBlur={() => {
                              if (defaultKoha952.barcodeStart === '') {
                                setDefaultKoha952((prev) => ({ ...prev, barcodeStart: '1' }));
                              }
                            }}
                            className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] text-zinc-500">Step</span>
                          <input
                            type="number"
                            min={1}
                            max={1000}
                            value={defaultKoha952.barcodeStep || '1'}
                            onChange={(e) =>
                              setDefaultKoha952((prev) => ({
                                ...prev,
                                barcodeStep: String(Math.max(1, parseInt(e.target.value || '1', 10) || 1)),
                              }))
                            }
                            className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] text-zinc-500">Zero-Pad</span>
                          <select
                            value={defaultKoha952.barcodePadDigits ?? 0}
                            onChange={(e) =>
                              setDefaultKoha952((prev) => ({
                                ...prev,
                                barcodePadDigits: Number(e.target.value),
                              }))
                            }
                            className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] text-[11px] text-zinc-900 dark:text-zinc-100"
                          >
                            {BARCODE_PAD_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        {defaultKoha952.barcodeMode === 'perRecordCopy' && (
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[11px] text-zinc-500">Copy Suffix</span>
                            <input
                              type="text"
                              value={defaultKoha952.barcodeCopySeparator ?? '-C'}
                              onChange={(e) =>
                                setDefaultKoha952((prev) => ({
                                  ...prev,
                                  barcodeCopySeparator: e.target.value,
                                }))
                              }
                              placeholder="-C"
                              className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                            />
                          </label>
                        )}
                        <div className="col-span-2 px-1.5 py-1 rounded bg-[#F4F8FC] dark:bg-[#131C28] font-mono text-[11px] text-[#0F4C81] dark:text-blue-300">
                          $p preview:{' '}
                          {(() => {
                            const parsedS = parseInt(defaultKoha952.barcodeStart || '0', 10);
                            const s = Number.isNaN(parsedS) ? 1 : Math.max(0, parsedS);
                            const step = Math.max(1, parseInt(defaultKoha952.barcodeStep || '1', 10) || 1);
                            const p = defaultKoha952.barcodePrefix.trim();
                            const suf = (defaultKoha952.barcodeSuffix || '').trim();
                            const pad = defaultKoha952.barcodePadDigits ?? 0;
                            const sep = defaultKoha952.barcodeCopySeparator ?? '-C';
                            const b1 = formatPreviewBarcode(s, p, suf, pad);
                            const b2 = formatPreviewBarcode(s + step, p, suf, pad);
                            return defaultKoha952.barcodeMode === 'perRecordCopy'
                              ? `${b1}${sep}1, ${b1}${sep}2 → ${b2}${sep}1`
                              : `${b1} → ${b2}`;
                          })()}
                        </div>
                      </>
                    )}

                    {/* Extra 952 Subfields ($z, $8, $d, $e, custom $) */}
                    <div className="col-span-2 pt-1 border-t border-[#E5E5E5] dark:border-[#262B33] flex flex-col gap-1">
                      <span className="text-[11px] text-zinc-500">Extra 952 Subfields ($z, $8, $d, custom $)</span>
                      <div className="flex items-center gap-1">
                        <select
                          aria-label="Extra 952 subfield code"
                          value={extra952Code}
                          onChange={(e) => setExtra952Code(e.target.value)}
                          className="w-24 px-1 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] text-[11px] text-zinc-900 dark:text-zinc-100"
                        >
                          {KOHA_952_EXTRA_PRESETS.map((p) => (
                            <option key={p.code} value={p.code}>
                              ${p.code}
                            </option>
                          ))}
                          <option value="__custom__">Custom $</option>
                        </select>
                        {extra952Code === '__custom__' && (
                          <input
                            type="text"
                            maxLength={2}
                            value={custom952Code}
                            onChange={(e) => setCustom952Code(e.target.value.replace(/^\$/, '').slice(0, 1))}
                            placeholder="x"
                            aria-label="Custom subfield code"
                            className="w-8 px-1 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-center text-[11px] text-zinc-900 dark:text-zinc-100"
                          />
                        )}
                        <input
                          type="text"
                          value={extra952Val}
                          onChange={(e) => setExtra952Val(e.target.value)}
                          placeholder="Value…"
                          className="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                        />
                        {extra952Code === 'd' && (
                          <button
                            type="button"
                            onClick={() => setExtra952Val(getTodayIsoDate())}
                            className="px-1 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] text-[11px] font-mono text-[#0F4C81] dark:text-blue-300 cursor-pointer"
                          >
                            Today
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={
                            !extra952Val.trim() ||
                            (extra952Code === '__custom__' && !/^[0-9A-Za-z]$/.test(custom952Code.trim()))
                          }
                          onClick={() => {
                            const code =
                              extra952Code === '__custom__' ? custom952Code.trim().slice(0, 1) : extra952Code;
                            const val = extra952Val.trim();
                            if (!val || !/^[0-9A-Za-z]$/.test(code)) return;
                            setDefaultKoha952((prev) => ({
                              ...prev,
                              extraSubfields: [
                                ...(prev.extraSubfields || []).filter((x) => x.code !== code),
                                { code, value: val },
                              ],
                            }));
                            setExtra952Val('');
                            if (extra952Code === '__custom__') setCustom952Code('');
                          }}
                          className="px-1.5 py-0.5 rounded bg-[#0F4C81] dark:bg-blue-600 disabled:opacity-40 text-white font-mono text-[11px] cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                      {(defaultKoha952.extraSubfields || []).length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {(defaultKoha952.extraSubfields || []).map((sf) => (
                            <span
                              key={sf.code}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EEF4FA] dark:bg-[#192536] font-mono text-[11px] text-[#0F4C81] dark:text-blue-200"
                            >
                              <strong>${sf.code}</strong>
                              {sf.value}
                              <button
                                type="button"
                                onClick={() =>
                                  setDefaultKoha952((prev) => ({
                                    ...prev,
                                    extraSubfields: (prev.extraSubfields || []).filter((x) => x.code !== sf.code),
                                  }))
                                }
                                className="text-zinc-500 hover:text-rose-600 cursor-pointer"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <label className="col-span-2 flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(defaultKoha952.autoPriceFrom020c)}
                        onChange={(e) =>
                          setDefaultKoha952((prev) => ({ ...prev, autoPriceFrom020c: e.target.checked }))
                        }
                        className="accent-[#0F4C81]"
                      />
                      <span>Auto-pull $g Price from 020$c</span>
                    </label>
                    <label className="col-span-2 flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(defaultKoha952.autoUrlFrom856u)}
                        onChange={(e) =>
                          setDefaultKoha952((prev) => ({ ...prev, autoUrlFrom856u: e.target.checked }))
                        }
                        className="accent-[#0F4C81]"
                      />
                      <span>Auto-copy $u URL from 856$u</span>
                    </label>
                    {(defaultKoha952.actionMode || 'add') === 'add' && (
                      <label className="col-span-2 flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer pt-0.5">
                        <input
                          type="checkbox"
                          checked={defaultKoha952.onlyIfMissing}
                          onChange={(e) =>
                            setDefaultKoha952((prev) => ({ ...prev, onlyIfMissing: e.target.checked }))
                          }
                          className="accent-[#0F4C81]"
                        />
                        <span>Only add if row has no 952</span>
                      </label>
                    )}
                  </div>
                )}
              </div>

              {(duplicateCount > 0 || deduplicate) && (
                <div className="p-2.5 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-amber-900 dark:text-amber-200">
                      {duplicateCount.toLocaleString()} duplicate{duplicateCount === 1 ? '' : 's'} found
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveView('duplicates')}
                      className="text-[11px] underline text-amber-800 dark:text-amber-300 cursor-pointer"
                    >
                      Inspect &amp; Resolve
                    </button>
                  </div>
                  <HoverTip
                    side="left"
                    block
                    heading="Auto-Deduplicate & Merge 952 Holdings"
                    text="Consolidates duplicate ISBN/Title rows automatically using your chosen Match By and Strategy (e.g. Merge 952 Holdings combines multiple book copies into 1 Koha biblio with all barcodes preserved)."
                  >
                    <label className="flex items-center gap-2 text-amber-900 dark:text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deduplicate}
                        onChange={(e) => handleDedupSettingsChange(e.target.checked)}
                        className="accent-[#0F4C81]"
                      />
                      <span>Auto-deduplicate / merge on export</span>
                    </label>
                  </HoverTip>
                  <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                    <select
                      aria-label="Spreadsheet duplicate match rule"
                      value={dedupMatchBy}
                      onChange={(e) =>
                        handleDedupSettingsChange(
                          deduplicate,
                          e.target.value as MarcDedupMatchBy,
                          dedupStrategy,
                        )
                      }
                      className="px-1.5 py-1 rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#141619] text-zinc-800 dark:text-zinc-200"
                    >
                      {MARC_MATCH_BY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          Match: {o.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Spreadsheet duplicate merge strategy"
                      value={dedupStrategy}
                      onChange={(e) =>
                        handleDedupSettingsChange(
                          deduplicate,
                          dedupMatchBy,
                          e.target.value as MarcDedupStrategy,
                        )
                      }
                      className="px-1.5 py-1 rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#141619] text-zinc-800 dark:text-zinc-200"
                    >
                      {MARC_DEDUP_STRATEGY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleExport(false)}
                disabled={isExporting || mappedCount === 0 || (recordCount > 0 && deletedIndices.size >= recordCount)}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium text-xs cursor-pointer"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Building MARC21…</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      {outputFormat === 'mrc'
                        ? `Export MARC21 (.mrc · ${activeExportCount.toLocaleString()})`
                        : outputFormat === 'mrk'
                          ? `Export MARC Breaker (.mrk · ${activeExportCount.toLocaleString()})`
                          : `Export MARCXML (.xml · ${activeExportCount.toLocaleString()})`}
                    </span>
                  </>
                )}
              </button>

              {onOpenInMarcWorkbench && (
                <div className="flex flex-col gap-1">
                  <HoverTip
                    side="left"
                    block
                    heading="Advanced MARC21 Editing"
                    text="Converts your mapped spreadsheet rows (with Koha 952/942, RDA, inline edits, optional ISBN enrichment & deletions applied) into .mrk and opens them straight inside MARC21 Workbench for Breaker editing, batch presets, authority lookup, and QA."
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenInWorkbench(false)}
                      disabled={
                        isOpeningWorkbench ||
                        mappedCount === 0 ||
                        (recordCount > 0 && deletedIndices.size >= recordCount)
                      }
                      className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded border border-[#0F4C81] dark:border-blue-500 bg-white dark:bg-[#141619] hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B] disabled:opacity-45 text-[#0F4C81] dark:text-blue-300 font-medium text-xs cursor-pointer"
                    >
                      {isOpeningWorkbench ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ArrowRight className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isOpeningWorkbench ? 'Opening Workbench…' : 'Open in MARC21 Workbench'}
                      </span>
                    </button>
                  </HoverTip>
                  {hasFilter && activeFilteredCount > 0 && activeFilteredCount < activeExportCount && (
                    <button
                      type="button"
                      onClick={() => void handleOpenInWorkbench(true)}
                      disabled={isOpeningWorkbench || mappedCount === 0}
                      className="w-full py-1 px-2 rounded border border-[#0F4C81]/40 dark:border-blue-500/40 bg-[#F4F8FC] dark:bg-[#141D28] hover:border-[#0F4C81] text-[#0F4C81] dark:text-blue-300 text-[11px] font-medium cursor-pointer disabled:opacity-45"
                    >
                      Open Filtered Subset ({activeFilteredCount.toLocaleString()}) in Workbench →
                    </button>
                  )}
                </div>
              )}

              {/* File Split for Koha Staging (.zip) (#12) */}
              {activeExportCount > 1 && (
                <div className="pt-2 border-t border-[#E5E5E5] dark:border-[#262B33] flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSplitPanel((prev) => !prev)}
                    className="flex items-center justify-between text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 hover:text-[#0F4C81] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Scissors className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
                      <span>Split for Koha Staging (.zip)</span>
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {showSplitPanel ? 'Hide' : 'Show'}
                    </span>
                  </button>
                  {showSplitPanel && (
                    <div className="p-2 rounded border border-[#D8D8D8] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-600 dark:text-zinc-400">Records / file:</span>
                        <input
                          type="number"
                          min={1}
                          max={limits.maxRecords}
                          value={splitChunkSize}
                          onChange={(e) => setSplitChunkSize(Math.max(1, Number(e.target.value) || 1000))}
                          className="w-20 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-[#FAFAFA] dark:bg-[#181B20] font-mono text-[11px] text-right text-zinc-900 dark:text-zinc-100"
                        />
                      </div>
                      <div className="flex items-center gap-1">
                        {[500, 1000, 2500].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setSplitChunkSize(n)}
                            className={`flex-1 py-0.5 rounded border font-mono text-[11px] cursor-pointer ${
                              splitChunkSize === n
                                ? 'border-[#0F4C81] bg-[#EEF4FA] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-300 font-semibold'
                                : 'border-[#CECECE] dark:border-[#323842] text-zinc-600 dark:text-zinc-400'
                            }`}
                          >
                            {n.toLocaleString()}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={isSplitting || mappedCount === 0}
                        onClick={handleSplitExport}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded border border-[#CECECE] dark:border-[#323842] bg-[#F7F7F7] dark:bg-[#20242B] hover:border-[#0F4C81] disabled:opacity-45 text-zinc-800 dark:text-zinc-200 font-medium text-[11px] cursor-pointer"
                      >
                        {isSplitting ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Scissors className="h-3 w-3" />
                        )}
                        <span>
                          {isSplitting
                            ? 'Splitting…'
                            : `Split into ${estimatedSplitParts} ${outputFormat.toUpperCase()} File${estimatedSplitParts === 1 ? '' : 's'} (.zip)`}
                        </span>
                      </button>
                    </div>
                  )}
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
            </div>
          </aside>
        </div>
      )}

      <footer className="min-h-7 py-1 pb-safe px-3 border-t border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0 tabular-nums">
        <div className="flex items-center gap-3 truncate">
          <span className="truncate">{file ? `${file.name} (${formatFileSize(file.size)})` : 'No spreadsheet open'}</span>
          {recordCount > 0 && (
            <>
              <span>·</span>
              {deletedIndices.size > 0 ? (
                <span className="text-rose-700 dark:text-rose-400">
                  {activeExportCount.toLocaleString()}/{recordCount.toLocaleString()} active ({deletedIndices.size.toLocaleString()} deleted)
                </span>
              ) : (
                <span>
                  {recordCount.toLocaleString()} {recordCount === 1 ? 'row' : 'rows'}
                </span>
              )}
              {editedRowCount > 0 && (
                <>
                  <span>·</span>
                  <span className="text-[#0F4C81] dark:text-blue-300">{editedRowCount} edited</span>
                </>
              )}
              <span>·</span>
              <span>
                {mappedCount} mapped {mappedCount === 1 ? 'col' : 'cols'}
              </span>
            </>
          )}
        </div>
        <span className="hidden sm:inline shrink-0">
          {outputFormat === 'mrc'
            ? 'MARC21 (.mrc)'
            : outputFormat === 'mrk'
              ? 'MARC Breaker (.mrk)'
              : 'MARCXML (.xml)'}{' '}
          · UTF-8 · max {limits.maxFileSizeMb} MB
        </span>
      </footer>
    </div>
  );
}
