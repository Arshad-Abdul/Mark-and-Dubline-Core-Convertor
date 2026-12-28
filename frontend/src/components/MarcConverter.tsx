import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCode2,
  FileSpreadsheet,
  FolderOpen,
  GitMerge,
  Link2,
  Loader2,
  Scissors,
  Search,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import MarcBreakerView from './MarcBreakerView';
import MarcAllRecordsView from './MarcAllRecordsView';
import MarcBatchToolsPanel from './MarcBatchToolsPanel';
import MarcDiffView from './MarcDiffView';
import CsvEncodingPicker from './CsvEncodingPicker';
import {
  checkMarcLinks,
  convertBatch,
  convertFile,
  deleteUploadSession,
  downloadMarcQaReport,
  enrichMarcRecordsApi,
  fetchAllRecordsPage,
  joinMarcFiles,
  previewFile,
  splitMarcFile,
} from '../api';
import {
  CSV_ENCODING_OPTIONS,
  DEFAULT_SERVER_LIMITS,
  getCsvEncodingMeta,
  validateFilesAgainstLimits,
} from '../constants/csvEncoding';
import {
  createSampleFile,
  downloadSampleFile,
  MARC_CSV_SAMPLE_FILENAME,
  MARC_SAMPLE_FILENAME,
  MARC_XML_SAMPLE_FILENAME,
  SAMPLE_SNIPPETS,
} from '../constants/sampleFiles';
import { FORMATS } from '../types';
import type {
  AllRecordItem,
  CsvEncoding,
  FixableWarningKind,
  HistoryEntry,
  LinkAuditResponse,
  MarcFormat,
  MarcOperation,
  PreviewResult,
  ServerLimits,
} from '../types';
import { downloadBlob, formatFileSize, generateId } from '../utils';

const SETTINGS_KEY = 'marc-convertor-settings';
const ACCEPTED_EXTENSIONS = '.mrc,.mrk,.csv,.xlsx,.xls,.xml';

interface Settings {
  outputFormat: MarcFormat;
  includeLabels: boolean;
  csvEncoding: CsvEncoding;
}

interface MarcConverterProps {
  onRecordHistory: (entry: HistoryEntry) => void;
  limits?: ServerLimits;
  isActive?: boolean;
}

type CenterView = 'breaker' | 'all' | 'table' | 'diff' | 'tags' | 'validation' | 'links';
type RightPane = 'tools' | 'export';
type SampleTab = 'mrk' | 'csv' | 'xml';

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
      csvEncoding,
    };
  } catch {
    return { outputFormat: 'mrc', includeLabels: true, csvEncoding: 'utf8-bom' };
  }
}

function pickAlternateFormat(inputFormat: MarcFormat): MarcFormat {
  const fallbackOrder: MarcFormat[] = ['mrk', 'mrc', 'csv', 'xlsx', 'marcxml'];
  return fallbackOrder.find((f) => f !== inputFormat) || 'csv';
}

export default function MarcConverter({
  onRecordHistory,
  limits = DEFAULT_SERVER_LIMITS,
  isActive = true,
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
  const [warningsOnly, setWarningsOnly] = useState(false);
  const [kohaMode, setKohaMode] = useState(false);
  const [tagFilterMode, setTagFilterMode] = useState<'none' | 'missing' | 'has'>('none');
  const [tagFilterCode, setTagFilterCode] = useState('');
  const [visibleListCount, setVisibleListCount] = useState(120);

  // Tag filtering, MarcEdit batch operations (with Undo/Redo) & per-file manual edits
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [operations, setOperations] = useState<MarcOperation[]>([]);
  const [undoStack, setUndoStack] = useState<MarcOperation[][]>([]);
  const [redoStack, setRedoStack] = useState<MarcOperation[][]>([]);
  const [perFileEdits, setPerFileEdits] = useState<Record<string, Record<number, string>>>({});

  // Split (single file) & Join (multi-file) export controls
  const [splitChunkSize, setSplitChunkSize] = useState('1000');
  const [isSplitting, setIsSplitting] = useState(false);
  const [batchMode, setBatchMode] = useState<'individual' | 'join'>('individual');
  const [joinDedupBy, setJoinDedupBy] = useState<'none' | '001' | '020' | '245'>('none');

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

  // Export feedback
  const [isConverting, setIsConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Full-workspace drag overlay & refs
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const linkAbortRef = useRef<AbortController | null>(null);
  const enrichAbortRef = useRef<AbortController | null>(null);
  const sessionByFileRef = useRef<Record<string, string>>({});
  const knownTagsRef = useRef<Set<string>>(new Set());
  const breakerDirtyRef = useRef(false);
  const allRecordsDirtyRef = useRef(false);

  const safeFileIndex = files.length > 0 ? Math.min(activeFileIndex, files.length - 1) : 0;
  const activeFile = files[safeFileIndex] || null;
  const activeFileKey = activeFile ? `${activeFile.name}-${activeFile.size}` : '';
  const recordEdits = useMemo(
    () => (activeFile ? perFileEdits[activeFile.name] || {} : {}),
    [activeFile, perFileEdits],
  );

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      linkAbortRef.current?.abort();
      enrichAbortRef.current?.abort();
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

  const totalManualEditsCount = useMemo(
    () =>
      Object.values(perFileEdits).reduce((sum, map) => sum + Object.keys(map || {}).length, 0),
    [perFileEdits],
  );

  const hasActiveEdits = useMemo(() => {
    const enabledOps = operations.filter((o) => o.enabled !== false);
    const hasFilteredTags =
      files.length === 1 && preview !== null && selectedTags.size < preview.tags.length;
    return enabledOps.length > 0 || totalManualEditsCount > 0 || hasFilteredTags;
  }, [files.length, operations, totalManualEditsCount, preview, selectedTags]);

  // Allow exporting back to same format whenever edits/operations/tag filters are active
  const disabledOutputFormat = !hasActiveEdits ? inputFormat : null;
  const effectiveOutputFormat = useMemo<MarcFormat>(() => {
    if (disabledOutputFormat && settings.outputFormat === disabledOutputFormat) {
      return pickAlternateFormat(disabledOutputFormat);
    }
    return settings.outputFormat;
  }, [disabledOutputFormat, settings.outputFormat]);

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
    const hasWork = totalManualEditsCount > 0 || enabledCount > 0;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasWork || breakerDirtyRef.current || allRecordsDirtyRef.current) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [operations, totalManualEditsCount]);

  const runPreview = useCallback(
    (
      targetFile: File | null,
      targetIndex: number,
      targetOps: MarcOperation[],
      targetEdits: Record<number, string>,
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

      previewFile(targetFile, {
        recordIndex: targetIndex,
        operations: targetOps.filter((o) => o.enabled !== false),
        recordEdits: targetEdits,
        kohaMode: targetKohaMode,
        skipSummaries,
        sessionId: resetTags ? null : sessionByFileRef.current[fileKey] || null,
        signal: controller.signal,
      })
        .then((result) => {
          if (controller.signal.aborted) return;
          if (result.sessionId) sessionByFileRef.current[fileKey] = result.sessionId;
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
    (nextFiles: File[], preserveOps = false) => {
      if (nextFiles.length === 0 && !confirmDiscardUnsaved('close the workspace')) {
        return;
      }
      if (nextFiles.length > 0) {
        const limitErr = validateFilesAgainstLimits(nextFiles, limits);
        if (limitErr) {
          setError(limitErr);
          return;
        }
      }
      // Clean up server temp cache for removed/closed files immediately
      const remainingKeys = new Set(nextFiles.map((f) => `${f.name}-${f.size}`));
      for (const [k, sid] of Object.entries(sessionByFileRef.current)) {
        if (!remainingKeys.has(k) || !preserveOps) {
          deleteUploadSession(sid);
          delete sessionByFileRef.current[k];
        }
      }

      breakerDirtyRef.current = false;
      allRecordsDirtyRef.current = false;
      setFiles(nextFiles);
      setActiveFileIndex(0);
      setError(null);
      setSuccess(null);
      setLinkAudit(null);
      setSearchQuery('');
      setWarningsOnly(false);
      setTagFilterMode('none');
      setTagFilterCode('');
      setVisibleListCount(120);
      setActiveIndex(0);
      setAllRecordsState({ key: '', items: [], matchedRecords: 0, error: null });
      setAllRecordsOffset(0);
      setAllRecordsQuery('');

      if (!preserveOps) {
        sessionByFileRef.current = {};
        setOperations([]);
        setUndoStack([]);
        setRedoStack([]);
        setPerFileEdits({});
      } else {
        const remainingNames = new Set(nextFiles.map((f) => f.name));
        setPerFileEdits((prev) => {
          const cleaned: Record<string, Record<number, string>> = {};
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
        const targetEdits = preserveOps ? perFileEdits[nextFiles[0].name] || {} : {};
        runPreview(
          nextFiles[0],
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
    [confirmDiscardUnsaved, kohaMode, limits, operations, perFileEdits, runPreview],
  );

  const handleAddFiles = useCallback(
    (incoming: File[], replace = false) => {
      if (replace) {
        syncFiles(incoming, false);
        return;
      }
      const merged = [...files, ...incoming];
      // Deduplicate by filename (case-insensitive) so perFileEdits never collide across same-named files
      const seenNames = new Set<string>();
      const unique = merged.filter((f) => {
        const key = f.name.toLowerCase();
        if (seenNames.has(key)) return false;
        seenNames.add(key);
        return true;
      });
      syncFiles(unique, files.length > 0);
    },
    [files, syncFiles],
  );

  const handleMoveBatchFile = (fileIdx: number, direction: -1 | 1) => {
    const target = fileIdx + direction;
    if (target < 0 || target >= files.length) return;
    const next = [...files];
    const [moved] = next.splice(fileIdx, 1);
    next.splice(target, 0, moved);
    setFiles(next);
    if (safeFileIndex === fileIdx) setActiveFileIndex(target);
    else if (safeFileIndex === target) setActiveFileIndex(fileIdx);
  };

  const handleSelectBatchFile = (fileIdx: number) => {
    if (fileIdx === safeFileIndex || !files[fileIdx]) return;
    if (!confirmDiscardUnsaved('switch files')) return;
    setActiveFileIndex(fileIdx);
    setActiveIndex(0);
    setLinkAudit(null);
    setAllRecordsOffset(0);
    setAllRecordsQuery('');
    const nextFile = files[fileIdx];
    const nextEdits = perFileEdits[nextFile.name] || {};
    runPreview(nextFile, 0, operations, nextEdits, true, kohaMode);
  };

  const handleSelectRecord = useCallback(
    (idx: number) => {
      if (idx === activeIndex) return;
      if (!confirmDiscardUnsaved('switch records')) return;
      setActiveIndex(idx);
      if (preview?.recordsWindow && preview.recordsWindow[idx] !== undefined) {
        return;
      }
      if (activeFile) {
        // Only fetching a new record window — skip resending all 50,000 summaries
        runPreview(activeFile, idx, operations, recordEdits, false, kohaMode, true);
      }
    },
    [activeFile, activeIndex, confirmDiscardUnsaved, kohaMode, operations, preview, recordEdits, runPreview],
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

  const commitOperations = (nextOps: MarcOperation[]) => {
    if (!confirmDiscardUnsaved('update batch rules')) return;
    setUndoStack((prev) => [...prev.slice(-24), operations]);
    setRedoStack([]);
    setOperations(nextOps);
    setAllRecordsOffset(0);
    if (activeFile) {
      runPreview(activeFile, activeIndex, nextOps, recordEdits, false, kohaMode);
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, operations]);
    setOperations(previous);
    setAllRecordsOffset(0);
    if (activeFile) {
      runPreview(activeFile, activeIndex, previous, recordEdits, false, kohaMode);
    }
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextOps = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, operations]);
    setOperations(nextOps);
    setAllRecordsOffset(0);
    if (activeFile) {
      runPreview(activeFile, activeIndex, nextOps, recordEdits, false, kohaMode);
    }
  };

  const handleAddOperation = (op: MarcOperation) => {
    commitOperations([...operations, op]);
  };

  const handleApplyPreset = (presetOps: MarcOperation[], mode: 'replace' | 'append') => {
    commitOperations(mode === 'replace' ? presetOps : [...operations, ...presetOps]);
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

  const handleClearOperations = () => {
    if (operations.length === 0) return;
    commitOperations([]);
  };

  const updateActiveFileEdits = (nextFileEdits: Record<number, string>, focusIdx = activeIndex) => {
    if (!activeFile) return;
    breakerDirtyRef.current = false;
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
  };

  const getOrigIndexForVisible = (visIdx: number): number =>
    preview?.summaries?.[visIdx]?.origIndex ??
    (visIdx === activeIndex && preview?.activeRecordOrigIndex !== undefined
      ? preview.activeRecordOrigIndex
      : visIdx);

  const handleSaveRecordEdit = (idx: number, nextMrk: string) => {
    const origKey = getOrigIndexForVisible(idx);
    updateActiveFileEdits({ ...recordEdits, [origKey]: nextMrk }, idx);
  };

  const handleSavePageEdits = (editsMap: Record<number, string>) => {
    allRecordsDirtyRef.current = false;
    updateActiveFileEdits({ ...recordEdits, ...editsMap }, activeIndex);
    setSuccess(`Applied inline edits to ${Object.keys(editsMap).length} record(s).`);
  };

  const handleRevertRecordEdit = (idx: number) => {
    const origKey = getOrigIndexForVisible(idx);
    const nextEdits = { ...recordEdits };
    delete nextEdits[origKey];
    updateActiveFileEdits(nextEdits, idx);
  };

  const handleToggleKohaMode = (checked: boolean) => {
    setKohaMode(checked);
    if (activeFile) {
      runPreview(activeFile, activeIndex, operations, recordEdits, false, checked);
    }
  };

  const isQuickFixQueued = (fixable: FixableWarningKind) =>
    operations.some((op) => op.type === fixable && op.enabled !== false);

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
      handleAddOperation({ id: generateId(), enabled: true, type: 'deduplicate', by: '001', label: 'Deduplicate by =001' });
    } else if (fixable === 'fixRepeatable100') {
      handleAddOperation({ id: generateId(), enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' });
    }
  };

  const buildExportOptions = (forSingle = true) => {
    const activeOps = operations.filter((o) => o.enabled !== false);
    const includeTags =
      forSingle && preview && selectedTags.size < preview.tags.length
        ? Array.from(selectedTags)
        : undefined;
    return {
      includeLabels: settings.includeLabels,
      csvEncoding: effectiveOutputFormat === 'csv' ? settings.csvEncoding : undefined,
      includeTags,
      operations: activeOps.length > 0 ? activeOps : undefined,
      recordEdits: forSingle && Object.keys(recordEdits).length > 0 ? recordEdits : undefined,
    };
  };

  const handleConvert = async () => {
    if (files.length === 0) return;
    setIsConverting(true);
    setError(null);
    setSuccess(null);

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

    try {
      const result = await splitMarcFile(
        activeFile,
        effectiveOutputFormat,
        chunkNum,
        buildExportOptions(true),
        sessionByFileRef.current[activeFileKey] || null,
      );
      downloadBlob(result.blob, result.filename);
      setSuccess(
        `Split ${result.recordCount.toLocaleString()} records into ${result.fileCount} parts → ${result.filename}`,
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
    try {
      const { blob, filename } = await downloadMarcQaReport(
        activeFile,
        buildExportOptions(true),
        sessionByFileRef.current[activeFileKey] || null,
      );
      downloadBlob(blob, filename);
      setSuccess(`Downloaded QA Audit Report → ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QA report export failed.');
    } finally {
      setIsExportingQa(false);
    }
  };

  const handleRunLinkAudit = async () => {
    if (!activeFile) return;
    linkAbortRef.current?.abort();
    const controller = new AbortController();
    linkAbortRef.current = controller;
    setIsCheckingLinks(true);
    setError(null);
    try {
      const result = await checkMarcLinks(
        activeFile,
        buildExportOptions(true),
        sessionByFileRef.current[activeFileKey] || null,
        50,
        controller.signal,
      );
      if (!controller.signal.aborted) setLinkAudit(result);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Link audit failed.');
      }
    } finally {
      if (!controller.signal.aborted) setIsCheckingLinks(false);
    }
  };

  const handleCancelLinkAudit = () => {
    linkAbortRef.current?.abort();
    setIsCheckingLinks(false);
  };

  const handleEnrichRecords = async (indices: number[]) => {
    if (!activeFile || indices.length === 0) return;
    enrichAbortRef.current?.abort();
    const controller = new AbortController();
    enrichAbortRef.current = controller;
    setIsEnriching(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await enrichMarcRecordsApi(
        activeFile,
        indices,
        buildExportOptions(true),
        sessionByFileRef.current[activeFileKey] || null,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (res.enrichedCount > 0) {
        updateActiveFileEdits({ ...recordEdits, ...res.edits }, activeIndex);
        setSuccess(
          `Enriched ${res.enrichedCount} of ${res.checked} record(s) from OpenLibrary / CrossRef.`,
        );
      } else {
        const firstNote = res.details[0]?.reason || 'No missing metadata matched in OpenLibrary / CrossRef.';
        setSuccess(`Checked ${res.checked} record(s): ${firstNote}`);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Metadata enrichment failed.');
      }
    } finally {
      if (!controller.signal.aborted) setIsEnriching(false);
    }
  };

  const handleCancelEnrich = () => {
    enrichAbortRef.current?.abort();
    setIsEnriching(false);
  };

  const handleSelectCenterView = (viewKey: CenterView) => {
    if (viewKey === centerView) return;
    if (!confirmDiscardUnsaved('switch views')) return;
    setCenterView(viewKey);
  };

  const handleAllRecordsPageChange = (nextOffset: number, nextLimit?: number) => {
    setAllRecordsOffset(nextOffset);
    if (nextLimit !== undefined) setAllRecordsLimit(nextLimit);
  };

  const handleAllRecordsSearch = useCallback((q: string) => {
    setAllRecordsQuery(q);
    setAllRecordsOffset(0);
  }, []);

  const filteredSummaries = useMemo(() => {
    const all = preview?.summaries || [];
    const q = searchQuery.trim().toLowerCase();
    const cleanTag = tagFilterCode.trim().toUpperCase();
    return all.filter((item) => {
      if (warningsOnly && item.warningCount === 0) return false;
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
  }, [preview, searchQuery, tagFilterCode, tagFilterMode, warningsOnly]);

  const activeMrk =
    (preview?.recordsWindow && preview.recordsWindow[activeIndex]) ??
    preview?.activeRecordMrk ??
    '';

  const isTabularOutput = effectiveOutputFormat === 'csv' || effectiveOutputFormat === 'xlsx';
  const enabledOpsCount = operations.filter((o) => o.enabled !== false).length;

  const sampleKind = sampleTab === 'csv' ? 'marcCsv' : sampleTab === 'xml' ? 'marcXml' : 'marc';
  const sampleFilename =
    sampleTab === 'csv'
      ? MARC_CSV_SAMPLE_FILENAME
      : sampleTab === 'xml'
        ? MARC_XML_SAMPLE_FILENAME
        : MARC_SAMPLE_FILENAME;
  const sampleSnippet =
    sampleTab === 'csv'
      ? SAMPLE_SNIPPETS.marcCsv
      : sampleTab === 'xml'
        ? SAMPLE_SNIPPETS.marcXml
        : SAMPLE_SNIPPETS.marc;

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };
  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  };
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      handleAddFiles(Array.from(e.dataTransfer.files), files.length === 0);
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
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative h-full flex flex-col bg-white dark:bg-[#141619]"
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
        <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-auto">
          <div className="w-full max-w-3xl">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E5E5] dark:border-[#262B33]">
              <div>
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  MARC21 Workbench
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  View, edit, check for errors, and convert library catalog files (.mrc, .mrk, .xml, .csv, .xlsx) into any MARC or spreadsheet format.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => syncFiles([createSampleFile(sampleKind)])}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-800 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
                  <span>Load Sample (.{sampleTab})</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Open File(s)…</span>
                </button>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
              <div>
                <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
                  Supported Formats
                </h3>
                <table className="w-full border-collapse">
                  <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#232830]">
                    {FORMATS.map((fmt) => (
                      <tr key={fmt.id}>
                        <td className="py-1.5 font-mono text-[11px] font-semibold text-[#0F4C81] dark:text-blue-300 w-16">
                          {fmt.extension}
                        </td>
                        <td className="py-1.5 font-medium text-zinc-800 dark:text-zinc-200">
                          {fmt.label}
                        </td>
                        <td className="py-1.5 text-zinc-500 dark:text-zinc-400 text-right">
                          {fmt.description}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div>
                <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
                  Built-In MarcEdit+ Capabilities
                </h3>
                <ul className="space-y-1.5 text-zinc-600 dark:text-zinc-400">
                  <li>· Structured Field/Subfield Editor + <strong>All Records</strong> inline bulk editor</li>
                  <li>· Full file-by-file inspect, verify &amp; edit in <strong>Bulk Multi-File</strong> mode</li>
                  <li>· Targeted Subfield &amp; Indicator ops (<code className="font-mono text-zinc-800 dark:text-zinc-200">#1, #2+, #N, Where</code>) + Saved Presets</li>
                  <li>· Koha Framework Validator, <strong>QA Audit .xlsx Report</strong> &amp; <strong>856$u Link Checker</strong></li>
                  <li>· 1-click ISBN/DOI Enrichment (OpenLibrary/CrossRef), Split &amp; Join</li>
                </ul>
              </div>
            </div>

            {/* Multi-format Reference Sample Switcher (.mrk | .csv | .xml) */}
            <div className="mt-5 p-3 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#181B20]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[11px] uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    Reference Example
                  </span>
                  <div className="inline-flex rounded border border-[#D4D4D4] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 text-[11px] font-mono">
                    {(['mrk', 'csv', 'xml'] as SampleTab[]).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setSampleTab(tab)}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          sampleTab === tab
                            ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                            : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                        }`}
                      >
                        .{tab}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-[10px] text-zinc-400 hidden sm:inline">
                    {sampleFilename}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => syncFiles([createSampleFile(sampleKind)])}
                    className="font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Open in Workbench
                  </button>
                  <span className="text-zinc-300 dark:text-zinc-600">|</span>
                  <button
                    type="button"
                    onClick={() => downloadSampleFile(sampleKind)}
                    className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 hover:text-[#0F4C81] cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download .{sampleTab}</span>
                  </button>
                </div>
              </div>
              <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#2A303A] bg-white dark:bg-[#141619] font-mono text-[11px] leading-[1.5] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                <code>{sampleSnippet}</code>
              </pre>
              {sampleTab === 'csv' && (
                <p className="mt-1.5 text-[10px] text-zinc-500">
                  Have a plain spreadsheet with headers like <code className="font-mono">Title, Author, ISBN</code> (without MARC tags)? Use the <strong>Excel/CSV → MARC</strong> tab above!
                </p>
              )}
            </div>

            <div className="mt-5 pt-4 border-t border-[#EFEFEF] dark:border-[#232830] space-y-1 text-[11px] text-zinc-400 dark:text-zinc-500">
              <p>
                Tip: Drag and drop one or multiple files anywhere onto this window. In multi-file mode, click any file in the left queue to inspect, validate, and edit it individually.
              </p>
              <p className="font-mono text-[10px]">
                Limits: Max {limits.maxFileSizeMb} MB / file · {limits.maxRecords.toLocaleString()} records ({limits.maxXlsxRecords.toLocaleString()} for .xlsx) · {limits.maxBatchFiles} files / {limits.maxBatchTotalMb} MB batch
              </p>
            </div>

            {error && (
              <div role="alert" className="mt-4 p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ACTIVE 3-PANE WORKBENCH (BOTH SINGLE & BULK MULTI-FILE SUPPORT FULL INSPECT/EDIT!) */
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* LEFT PANE: Batch File Selector (when 2+ files) + Record Navigator for active file */}
          <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-[#DCDCDC] dark:border-[#262B33] bg-[#F5F5F5] dark:bg-[#181B20] flex flex-col max-h-64 lg:max-h-none">
            {files.length > 1 && (
              <div className="border-b border-[#DCDCDC] dark:border-[#262B33] flex flex-col max-h-40 shrink-0 bg-[#EFEFEF] dark:bg-[#15181D]">
                <div className="px-2.5 py-1.5 border-b border-[#DCDCDC] dark:border-[#262B33] flex items-center justify-between text-[11px]">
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
                    const editCount = Object.keys(perFileEdits[f.name] || {}).length;
                    return (
                      <li
                        key={`${f.name}-${idx}`}
                        className={`px-2.5 py-1.5 flex items-center justify-between gap-1.5 text-xs border-l-2 ${
                          isActive
                            ? 'bg-[#E8EEF5] dark:bg-[#1E293B] border-l-[#0F4C81] dark:border-l-blue-400'
                            : 'border-l-transparent hover:bg-[#E7E7E7] dark:hover:bg-[#1D2129]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectBatchFile(idx)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate text-[11px]">
                            {f.name}
                          </div>
                          <div className="font-mono text-[10px] text-zinc-500 flex items-center gap-1.5">
                            <span>{formatFileSize(f.size)}</span>
                            {editCount > 0 && (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                · {editCount} edited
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
                  className="w-full pl-7 pr-2 py-1 text-xs rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81]"
                />
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setWarningsOnly(false)}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      !warningsOnly
                        ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100 font-medium border border-[#D4D4D4] dark:border-[#323842]'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    All ({preview?.recordCount?.toLocaleString() ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWarningsOnly(true)}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      warningsOnly
                        ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 font-medium border border-amber-300 dark:border-amber-800'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    Warnings ({preview?.warningsCount ?? 0})
                  </button>
                </div>
              </div>

              {/* Tag presence / Missing-field filter */}
              <div className="flex items-center gap-1 pt-0.5">
                <select
                  aria-label="Tag filter mode"
                  value={tagFilterMode}
                  onChange={(e) => {
                    setTagFilterMode(e.target.value as 'none' | 'missing' | 'has');
                    setVisibleListCount(120);
                  }}
                  className="rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-1.5 py-0.5 text-[11px] text-zinc-700 dark:text-zinc-300"
                >
                  <option value="none">Tag filter…</option>
                  <option value="missing">Missing tag</option>
                  <option value="has">Has tag</option>
                </select>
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
                    className="w-12 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-1.5 py-0.5 text-[11px] font-mono text-zinc-900 dark:text-zinc-100"
                  />
                )}
                {tagFilterMode === 'none' && (
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {(['020', '856', '952'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setTagFilterMode('missing');
                          setTagFilterCode(t);
                          setVisibleListCount(120);
                        }}
                        title={`Filter records missing tag ${t}`}
                        className="px-1.5 py-0.5 rounded border border-[#DCDCDC] dark:border-[#2E343E] bg-white dark:bg-[#141619] font-mono text-[10px] text-zinc-600 dark:text-zinc-400 hover:border-[#0F4C81] hover:text-[#0F4C81] cursor-pointer whitespace-nowrap"
                      >
                        -{t}
                      </button>
                    ))}
                  </div>
                )}
                {tagFilterMode !== 'none' && (
                  <button
                    type="button"
                    onClick={() => {
                      setTagFilterMode('none');
                      setTagFilterCode('');
                    }}
                    className="ml-auto text-[10px] text-zinc-500 hover:text-rose-600 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              {(warningsOnly ||
                (tagFilterMode !== 'none' && tagFilterCode.trim().length === 3) ||
                searchQuery.trim()) && (
                <div className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  Showing {filteredSummaries.length.toLocaleString()} of{' '}
                  {(preview?.recordCount ?? 0).toLocaleString()} records
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E8E8E8] dark:divide-[#22272F]">
              {filteredSummaries.slice(0, visibleListCount).map((item) => {
                const isSelected = item.index === activeIndex;
                const isEdited = Boolean(recordEdits[item.origIndex ?? item.index]);
                return (
                  <button
                    key={item.index}
                    type="button"
                    onClick={() => {
                      handleSelectRecord(item.index);
                      if (centerView !== 'breaker') setCenterView('breaker');
                    }}
                    className={`w-full text-left px-2.5 py-2 transition-colors cursor-pointer block border-l-2 ${
                      isSelected
                        ? 'bg-[#E8EEF5] dark:bg-[#1E293B] border-l-[#0F4C81] dark:border-l-blue-400'
                        : 'border-l-transparent hover:bg-[#ECECEC] dark:hover:bg-[#1E222A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        #{item.index + 1}
                        {item.year ? ` · ${item.year}` : ''}
                        {isEdited ? ' · edited' : ''}
                      </span>
                      {item.warningCount > 0 && (
                        <span
                          title={`${item.warningCount} warning(s)`}
                          className="inline-flex items-center gap-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-400"
                        >
                          <AlertTriangle className="h-2.5 w-2.5" />
                          {item.warningCount}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate mt-0.5">
                      {item.title}
                    </div>
                    {(item.isbn || item.controlNumber) && (
                      <div className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {item.isbn || item.controlNumber}
                      </div>
                    )}
                  </button>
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
                <p className="p-4 text-xs text-zinc-500">No matching records.</p>
              )}
            </div>
          </aside>

          {/* CENTER PANE: View Toolbar + 7 Views */}
          <section className="flex-1 min-w-0 min-h-[460px] lg:min-h-0 flex flex-col bg-white dark:bg-[#141619]">
            <div className="h-9 px-2 border-b border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
              <div role="tablist" aria-label="MARC workspace views" className="flex items-center gap-0.5 h-full">
                {(
                  [
                    ['breaker', 'Breaker'],
                    ['all', `All Records (${preview?.recordCount?.toLocaleString() ?? 0})`],
                    ['table', `Table (${preview?.previewCount ?? 0})`],
                    ['diff', `Diff${preview?.stats?.modifiedRecords ? ` (${preview.stats.modifiedRecords})` : ''}`],
                    ['tags', `Tags (${selectedTags.size}/${preview?.tags.length ?? 0})`],
                    ['validation', `Validation${preview?.warningsCount ? ` (${preview.warningsCount})` : ''}`],
                    ['links', `Links${linkAudit ? ` (${linkAudit.summary.broken > 0 ? `${linkAudit.summary.broken} err` : `${linkAudit.summary.ok} ok`})` : ''}`],
                  ] as [CenterView, string][]
                ).map(([viewKey, label]) => (
                  <button
                    key={viewKey}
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
                ))}
              </div>

              <div className="flex items-center gap-1 shrink-0">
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

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:bg-[#FAFAFA] dark:hover:bg-[#282D36] cursor-pointer"
                >
                  Open / Add…
                </button>
                <button
                  type="button"
                  onClick={() => syncFiles([])}
                  className="px-2 py-1 text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer"
                  title="Close all files"
                >
                  Close
                </button>
              </div>
            </div>

            {files.length > 1 && activeFile && (
              <div className="px-3 py-1 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F7F9FC] dark:bg-[#171D26] flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-300 shrink-0">
                <span>
                  Inspecting file <strong className="font-mono">{safeFileIndex + 1}/{files.length}</strong>:{' '}
                  <strong className="font-mono text-[#0F4C81] dark:text-blue-300">{activeFile.name}</strong>
                </span>
                <span className="text-[10px] text-zinc-500">
                  Batch rules apply to all {files.length} files · manual edits save per file
                </span>
              </div>
            )}

            {/* Always-visible inline status / error feedback banner across all center views */}
            {(error || success) && (
              <div
                role={error ? 'alert' : 'status'}
                className={`px-3 py-1.5 border-b text-[11px] flex items-center justify-between gap-2 shrink-0 ${
                  error
                    ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                    : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  {error ? (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate">{error || success}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccess(null);
                  }}
                  aria-label="Dismiss notification"
                  className="opacity-70 hover:opacity-100 cursor-pointer shrink-0 p-0.5"
                >
                  <X className="h-3 w-3" />
                </button>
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
                  {centerView === 'breaker' && (
                    <MarcBreakerView
                      key={`${activeFileKey}-${activeIndex}-${activeMrk}`}
                      recordIndex={activeIndex}
                      mrkText={activeMrk}
                      isManuallyEdited={Boolean(recordEdits[getOrigIndexForVisible(activeIndex)])}
                      isActive={isActive}
                      onSaveEdit={handleSaveRecordEdit}
                      onRevertEdit={handleRevertRecordEdit}
                      onDirtyChange={(dirty) => {
                        breakerDirtyRef.current = dirty;
                      }}
                      onEnrichRecord={() => handleEnrichRecords([activeIndex])}
                      isEnriching={isEnriching}
                    />
                  )}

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
                    />
                  )}

                  {centerView === 'table' && (
                    <div className="h-full overflow-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038]">
                          <tr>
                            <th className="py-1.5 px-2.5 font-mono text-[11px] font-semibold text-zinc-500 border-r border-[#DCDCDC] dark:border-[#2B3038] w-10 text-center">
                              #
                            </th>
                            {preview.header.map((col, idx) => (
                              <th
                                key={idx}
                                className="py-1.5 px-2.5 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 border-r border-[#DCDCDC] dark:border-[#2B3038] whitespace-nowrap"
                              >
                                {col}
                              </th>
                            ))}
                          </tr>
                          {settings.includeLabels && preview.labelRow && (
                            <tr className="bg-[#FAFAFA] dark:bg-[#171A20]">
                              <th className="py-1 px-2 border-r border-b border-[#E5E5E5] dark:border-[#262B33]" />
                              {preview.labelRow.map((lbl, idx) => (
                                <th
                                  key={idx}
                                  className="py-1 px-2.5 font-normal italic text-[11px] text-zinc-500 border-r border-b border-[#E5E5E5] dark:border-[#262B33] whitespace-nowrap"
                                >
                                  {idx === 0 ? '' : lbl}
                                </th>
                              ))}
                            </tr>
                          )}
                        </thead>
                        <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                          {preview.rows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              onClick={() => {
                                handleSelectRecord(rIdx);
                                setCenterView('breaker');
                              }}
                              className={`cursor-pointer transition-colors ${
                                rIdx === activeIndex
                                  ? 'bg-[#E8EEF5] dark:bg-[#1E293B]'
                                  : 'hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]'
                              }`}
                            >
                              <td className="py-1.5 px-2 font-mono text-[11px] text-zinc-400 border-r border-[#EFEFEF] dark:border-[#22272F] text-center tabular-nums">
                                {rIdx + 1}
                              </td>
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  title={cell}
                                  className="py-1.5 px-2.5 border-r border-[#F3F3F3] dark:border-[#1E232B] max-w-[230px] truncate text-zinc-800 dark:text-zinc-200"
                                >
                                  {cell || <span className="text-zinc-300 dark:text-zinc-600">—</span>}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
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
                    <div className="h-full flex flex-col">
                      <div className="px-4 py-2 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                        <span className="text-zinc-600 dark:text-zinc-400">
                          {files.length > 1
                            ? `Tag checkboxes apply to Split Active File (${selectedTags.size}/${preview.tags.length}). To strip a tag across all ${files.length} files, use Batch Tools → Delete Field.`
                            : `Check tags to include in export (${selectedTags.size} of ${preview.tags.length} selected)`}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedTags(
                              selectedTags.size === preview.tags.length
                                ? new Set()
                                : new Set(preview.tags.map((t) => t.tag)),
                            )
                          }
                          className="text-[#0F4C81] dark:text-blue-400 font-medium hover:underline cursor-pointer"
                        >
                          {selectedTags.size === preview.tags.length ? 'Deselect all' : 'Select all'}
                        </button>
                      </div>
                      <div className="flex-1 overflow-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead className="sticky top-0 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038] text-zinc-600 dark:text-zinc-300">
                            <tr>
                              <th className="py-1.5 px-4 w-10">Inc</th>
                              <th className="py-1.5 px-3 font-mono w-20">Tag</th>
                              <th className="py-1.5 px-3">MARC21 Field Name</th>
                              <th className="py-1.5 px-4 text-right font-mono w-28">Occurrences</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                            {preview.tags.map(({ tag, count, label }) => {
                              const checked = selectedTags.has(tag);
                              const toggleTag = () => {
                                const next = new Set(selectedTags);
                                if (next.has(tag)) next.delete(tag);
                                else next.add(tag);
                                setSelectedTags(next);
                              };
                              return (
                                <tr
                                  key={tag}
                                  onClick={toggleTag}
                                  className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26] cursor-pointer"
                                >
                                  <td className="py-1.5 px-4">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={toggleTag}
                                      aria-label={`Include tag ${tag}`}
                                      className="accent-[#0F4C81] dark:accent-blue-500 cursor-pointer"
                                    />
                                  </td>
                                  <td className="py-1.5 px-3 font-mono font-semibold text-[#0F4C81] dark:text-blue-300">
                                    ={tag}
                                  </td>
                                  <td className="py-1.5 px-3 text-zinc-700 dark:text-zinc-300">
                                    {label || <span className="text-zinc-400">Local / Custom Field</span>}
                                  </td>
                                  <td className="py-1.5 px-4 text-right font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
                                    {count.toLocaleString()}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {centerView === 'validation' && (
                    <div className="h-full flex flex-col">
                      {/* Koha Readiness + QA Report + Batch ISBN/DOI Enrich bar */}
                      <div className="px-4 py-2 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={kohaMode}
                              onChange={(e) => handleToggleKohaMode(e.target.checked)}
                              className="accent-[#0F4C81]"
                            />
                            <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
                            <span>Koha Framework Check (008 / 942$c / 952)</span>
                          </label>

                          {preview.kohaReadiness && (
                            <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                              Koha-ready:{' '}
                              <strong
                                className={
                                  preview.kohaReadiness.percent === 100
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }
                              >
                                {preview.kohaReadiness.ready}/{preview.kohaReadiness.total} (
                                {preview.kohaReadiness.percent}%)
                              </strong>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {isEnriching && (
                            <button
                              type="button"
                              onClick={handleCancelEnrich}
                              className="px-2 py-1 text-[11px] font-medium rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isEnriching}
                            onClick={() =>
                              handleEnrichRecords(
                                Array.from({ length: Math.min(10, preview.recordCount) }, (_, i) => i),
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-200 hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer"
                          >
                            {isEnriching ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <BookOpenCheck className="h-3 w-3 text-[#0F4C81] dark:text-blue-400" />
                            )}
                            <span>Enrich First {Math.min(10, preview.recordCount)} (ISBN/DOI)</span>
                          </button>

                          <button
                            type="button"
                            disabled={isExportingQa}
                            onClick={handleDownloadQaReport}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-[#0F4C81] dark:bg-blue-600 text-white hover:bg-[#0B3B66] disabled:opacity-45 cursor-pointer"
                          >
                            {isExportingQa ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <FileSpreadsheet className="h-3 w-3" />
                            )}
                            <span>Download QA Report (.xlsx)</span>
                          </button>
                        </div>
                      </div>

                      {preview.truncatedWarnings && (
                        <div className="px-4 py-1.5 border-b border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-900 dark:text-amber-200 shrink-0">
                          Showing first 200 of {preview.warningsCount.toLocaleString()} warnings. Click{' '}
                          <strong>Download QA Report (.xlsx)</strong> to inspect the complete list.
                        </div>
                      )}

                      <div className="flex-1 overflow-auto">
                        {(preview.detailedWarnings || []).length === 0 ? (
                          <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-5 w-5" />
                            <span>
                              No {kohaMode ? 'MARC21 or Koha framework' : 'validation'} warnings across{' '}
                              {preview.recordCount.toLocaleString()} records.
                            </span>
                          </div>
                        ) : (
                          <table className="w-full border-collapse text-left text-xs">
                            <thead className="sticky top-0 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038] text-zinc-600 dark:text-zinc-300">
                              <tr>
                                <th className="py-1.5 px-4 font-mono w-20">Record</th>
                                <th className="py-1.5 px-3 font-mono w-16">Tag</th>
                                <th className="py-1.5 px-3">Issue</th>
                                <th className="py-1.5 px-4 text-right w-40">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                              {(preview.detailedWarnings || []).map((w, i) => (
                                <tr key={i} className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]">
                                  <td className="py-1.5 px-4 font-mono text-zinc-500 tabular-nums">
                                    #{w.recordIndex + 1}
                                  </td>
                                  <td className="py-1.5 px-3 font-mono font-semibold text-amber-700 dark:text-amber-400">
                                    {w.tag}
                                  </td>
                                  <td className="py-1.5 px-3 text-zinc-800 dark:text-zinc-200">{w.message}</td>
                                  <td className="py-1.5 px-4 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleSelectRecord(w.recordIndex);
                                        setCenterView('breaker');
                                      }}
                                      className="text-[11px] font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer mr-2.5"
                                    >
                                      Inspect
                                    </button>
                                    {w.fixable && (
                                      <button
                                        type="button"
                                        disabled={isQuickFixQueued(w.fixable)}
                                        onClick={() => handleQuickFixFromWarning(w.fixable!)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white disabled:opacity-45 cursor-pointer disabled:cursor-default"
                                      >
                                        <Wrench className="h-2.5 w-2.5" />
                                        {isQuickFixQueued(w.fixable) ? 'Queued' : 'Auto-fix'}
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  )}

                  {centerView === 'links' && (
                    <div className="h-full flex flex-col">
                      <div className="px-4 py-2 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                        <div className="flex items-center gap-3">
                          <span className="font-medium text-zinc-800 dark:text-zinc-200">
                            856$u Live Link Health Audit
                          </span>
                          {linkAudit && (
                            <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                              Checked {linkAudit.summary.checked}/{linkAudit.summary.totalUniqueUrls} ·{' '}
                              <span className="text-emerald-700 dark:text-emerald-400">{linkAudit.summary.ok} OK</span> ·{' '}
                              <span className="text-amber-700 dark:text-amber-400">{linkAudit.summary.restricted} Auth/403</span> ·{' '}
                              <span className="text-rose-700 dark:text-rose-400">{linkAudit.summary.broken} Broken</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {linkAudit && (
                            <label className="inline-flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={brokenLinksOnly}
                                onChange={(e) => setBrokenLinksOnly(e.target.checked)}
                                className="accent-[#0F4C81]"
                              />
                              <span>Broken only</span>
                            </label>
                          )}
                          {isCheckingLinks && (
                            <button
                              type="button"
                              onClick={handleCancelLinkAudit}
                              className="px-2 py-1 text-[11px] font-medium rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isCheckingLinks}
                            onClick={handleRunLinkAudit}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#0F4C81] dark:bg-blue-600 text-white font-medium text-[11px] hover:bg-[#0B3B66] disabled:opacity-45 cursor-pointer"
                          >
                            {isCheckingLinks ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Link2 className="h-3 w-3" />
                            )}
                            <span>{isCheckingLinks ? 'Checking URLs…' : 'Run Link Audit (up to 50)'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex-1 overflow-auto">
                        {!linkAudit ? (
                          <div className="h-full flex flex-col items-center justify-center gap-2 p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                            <Link2 className="h-5 w-5 text-zinc-400" />
                            <p className="max-w-md">
                              Click <strong>Run Link Audit</strong> to check live HTTP reachability (404s, timeouts, redirects) across up to 50 unique <code className="font-mono">856$u</code> eBook URLs in this file.
                            </p>
                          </div>
                        ) : visibleLinks.length === 0 ? (
                          <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-5 w-5" />
                            <span>
                              {brokenLinksOnly
                                ? 'No broken 856$u links found.'
                                : 'No HTTP/HTTPS 856$u links found in this file.'}
                            </span>
                          </div>
                        ) : (
                          <table className="w-full border-collapse text-left text-xs">
                            <thead className="sticky top-0 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038] text-zinc-600 dark:text-zinc-300">
                              <tr>
                                <th className="py-1.5 px-3 font-mono w-24">Status</th>
                                <th className="py-1.5 px-2 font-mono w-16">Ind2</th>
                                <th className="py-1.5 px-3">856$u URL</th>
                                <th className="py-1.5 px-3 font-mono w-20 text-right">Time</th>
                                <th className="py-1.5 px-3 text-right w-24">Record</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                              {visibleLinks.map((row, idx) => (
                                <tr key={idx} className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]">
                                  <td className="py-1.5 px-3 font-mono text-[11px] whitespace-nowrap">
                                    <span
                                      className={`px-1.5 py-0.5 rounded font-semibold ${
                                        row.state === 'ok' || row.state === 'redirect'
                                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                                          : row.state === 'restricted'
                                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                                            : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300'
                                      }`}
                                    >
                                      {row.status || row.state.toUpperCase()}
                                    </span>
                                  </td>
                                  <td className="py-1.5 px-2 font-mono text-zinc-500">
                                    {row.ind2 === ' ' ? '\\' : row.ind2}
                                  </td>
                                  <td className="py-1.5 px-3 font-mono text-[11px] max-w-[340px] truncate">
                                    <a
                                      href={row.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-[#0F4C81] dark:text-blue-400 hover:underline"
                                      title={row.note ? `${row.url} (${row.note})` : row.url}
                                    >
                                      {row.url}
                                    </a>
                                    {row.note && row.state !== 'ok' && (
                                      <span className="ml-2 text-zinc-400 font-sans">({row.note})</span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-3 font-mono text-[11px] text-zinc-500 text-right tabular-nums">
                                    {row.latencyMs}ms
                                  </td>
                                  <td className="py-1.5 px-3 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleSelectRecord(row.recordIndices[0]);
                                        setCenterView('breaker');
                                      }}
                                      className="text-[11px] font-mono text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                                    >
                                      #{row.recordIndices[0] + 1}
                                      {row.recordIndices.length > 1 ? ` (+${row.recordIndices.length - 1})` : ''}
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {/* RIGHT DOCKED PANEL: Batch Tools & Export */}
          <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-[#DCDCDC] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col">
            <div className="h-9 border-b border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] grid grid-cols-2 shrink-0">
              <button
                type="button"
                onClick={() => setRightPane('tools')}
                className={`text-xs font-medium border-b-2 cursor-pointer transition-colors ${
                  rightPane === 'tools'
                    ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-[#FAFAFA] dark:bg-[#181B20]'
                    : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                Batch Tools{enabledOpsCount > 0 ? ` (${enabledOpsCount})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setRightPane('export')}
                className={`text-xs font-medium border-b-2 cursor-pointer transition-colors ${
                  rightPane === 'export'
                    ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-[#FAFAFA] dark:bg-[#181B20]'
                    : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                Export
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {rightPane === 'tools' ? (
                <MarcBatchToolsPanel
                  operations={operations}
                  stats={preview?.stats}
                  canUndo={undoStack.length > 0}
                  canRedo={redoStack.length > 0}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onAddOperation={handleAddOperation}
                  onApplyPreset={handleApplyPreset}
                  onToggleOperation={handleToggleOperation}
                  onRemoveOperation={handleRemoveOperation}
                  onClearOperations={handleClearOperations}
                  onJumpToDiff={() => setCenterView('diff')}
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
                        return (
                          <button
                            key={fmt.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            disabled={isDisabled}
                            onClick={() => setSettings((s) => ({ ...s, outputFormat: fmt.id }))}
                            className={`flex items-center justify-between px-2.5 py-2 rounded border text-left transition-colors ${
                              isSelected
                                ? 'border-[#0F4C81] dark:border-blue-500 bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-200'
                                : 'border-[#DCDCDC] dark:border-[#2E343E] bg-white dark:bg-[#141619] text-zinc-800 dark:text-zinc-200 hover:border-zinc-400'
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
                        );
                      })}
                    </div>
                  </div>

                  {isTabularOutput && (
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
                    <div className="p-2.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] flex flex-col gap-2">
                      <span className="font-semibold text-[11px] text-zinc-800 dark:text-zinc-200">
                        Multi-File Output Mode
                      </span>
                      <div className="grid grid-cols-2 rounded border border-[#D4D4D4] dark:border-[#323842] p-0.5 bg-[#EFEFEF] dark:bg-[#141619]">
                        <button
                          type="button"
                          onClick={() => setBatchMode('individual')}
                          className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                            batchMode === 'individual'
                              ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                              : 'text-zinc-500'
                          }`}
                        >
                          Separate (.zip)
                        </button>
                        <button
                          type="button"
                          onClick={() => setBatchMode('join')}
                          className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                            batchMode === 'join'
                              ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                              : 'text-zinc-500'
                          }`}
                        >
                          Merge into 1 File
                        </button>
                      </div>
                      {batchMode === 'join' && (
                        <div>
                          <label htmlFor="join-dedup" className="block text-[10px] text-zinc-500 mb-0.5">
                            Cross-file deduplication
                          </label>
                          <select
                            id="join-dedup"
                            value={joinDedupBy}
                            onChange={(e) =>
                              setJoinDedupBy(e.target.value as 'none' | '001' | '020' | '245')
                            }
                            className="w-full rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                          >
                            <option value="none">Keep all records</option>
                            <option value="001">Deduplicate by 001 (Control #)</option>
                            <option value="020">Deduplicate by 020$a (ISBN)</option>
                            <option value="245">Deduplicate by 245$a (Title)</option>
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  {hasActiveEdits && (
                    <div className="p-2.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-600 dark:text-zinc-400 space-y-0.5">
                      <div className="font-semibold text-zinc-800 dark:text-zinc-200">Active modifications:</div>
                      {enabledOpsCount > 0 && <div>· {enabledOpsCount} batch rule(s)</div>}
                      {totalManualEditsCount > 0 && (
                        <div>· {totalManualEditsCount} manually edited record(s)</div>
                      )}
                      {files.length === 1 && preview && selectedTags.size < preview.tags.length && (
                        <div>· Tag filter active ({selectedTags.size}/{preview.tags.length} tags)</div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleConvert}
                    disabled={isConverting || isSplitting || (files.length === 1 && preview !== null && selectedTags.size === 0)}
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
                            : `Export ${effectiveOutputFormat.toUpperCase()}`}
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
                          <label htmlFor="split-chunk" className="block text-[10px] text-zinc-500 mb-0.5">
                            Records per chunk
                          </label>
                          <input
                            id="split-chunk"
                            type="number"
                            min={1}
                            max={limits.maxRecords}
                            value={splitChunkSize}
                            onChange={(e) => setSplitChunkSize(e.target.value)}
                            className="w-full rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                          />
                        </div>
                        <div className="flex items-center gap-1 pb-0.5">
                          {['500', '1000', '2500'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setSplitChunkSize(preset)}
                              className="px-1.5 py-1 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] font-mono text-[10px] text-zinc-600 dark:text-zinc-400 hover:border-[#0F4C81] cursor-pointer"
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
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
                              {effectiveOutputFormat.toUpperCase()} Files (.zip)
                            </span>
                          </>
                        )}
                      </button>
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
              )}
            </div>

            {rightPane === 'tools' && (
              <div className="p-2.5 border-t border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center gap-2 shrink-0">
                <select
                  aria-label="Quick export format"
                  value={effectiveOutputFormat}
                  onChange={(e) => setSettings((s) => ({ ...s, outputFormat: e.target.value as MarcFormat }))}
                  className="rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1.5 text-xs font-mono text-zinc-800 dark:text-zinc-200"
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
                  disabled={isConverting || (files.length === 1 && preview !== null && selectedTags.size === 0)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium text-xs cursor-pointer"
                >
                  {isConverting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  <span>
                    {files.length > 1
                      ? batchMode === 'join'
                        ? `Merge → ${effectiveOutputFormat.toUpperCase()}`
                        : `Export ZIP`
                      : `Export ${effectiveOutputFormat.toUpperCase()}`}
                  </span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* IDE-STYLE BOTTOM STATUS BAR */}
      <footer className="h-7 px-3 border-t border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between gap-4 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0 overflow-x-auto tabular-nums">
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
              <span>{preview.recordCount.toLocaleString()} records</span>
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
          {preview && preview.warningsCount > 0 && (
            <button
              type="button"
              onClick={() => setCenterView('validation')}
              className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
            >
              {preview.warningsCount} warnings
            </button>
          )}
          {enabledOpsCount > 0 && (
            <button
              type="button"
              onClick={() => setCenterView('diff')}
              className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
            >
              {enabledOpsCount} batch rule{enabledOpsCount === 1 ? '' : 's'}
            </button>
          )}
          {success && <span className="text-emerald-700 dark:text-emerald-400">{success}</span>}
          {error && <span className="text-rose-700 dark:text-rose-400">{error}</span>}
        </div>
      </footer>
    </div>
  );
}
