import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookMarked,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  Globe,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  apiUrl,
  deleteUploadSession,
  exportEnrichedDublinCoreApi,
  importScholarlyWorksApi,
  mergeModuleFilesApi,
  readErrorMessage,
  searchOpenAlexAuthorsApi,
} from '../api';
import type { OpenAlexAuthorCandidate } from '../api';
import CsvEncodingPicker from './CsvEncodingPicker';
import ScholarlyEnrichPanel from './ScholarlyEnrichPanel';
import {
  DEFAULT_SERVER_LIMITS,
  getCsvEncodingMeta,
  validateFilesAgainstLimits,
} from '../constants/csvEncoding';
import {
  BIBTEX_SAMPLE_FILENAME,
  createSampleFile,
  downloadSampleFile,
  RIS_SAMPLE_FILENAME,
  SAMPLE_SNIPPETS,
} from '../constants/sampleFiles';
import type {
  CsvEncoding,
  DcBulkFillMap,
  DcCellEditsMap,
  DcCustomColumn,
  DcDedupMatchBy,
  DcDedupStrategy,
  DcQaIssue,
  DcQaSummary,
  DublinCoreDuplicate,
  DuplicateGroup,
  HistoryEntry,
  ServerLimits,
} from '../types';
import {
  copyToClipboard,
  downloadBlob,
  formatFileSize,
  generateId,
  isExternalFileDrag,
  parseContentDispositionFilename,
} from '../utils';
import MarcSyntaxBlock from './MarcSyntaxBlock';
import HoverTip from './HoverTip';
import PaginationToolbar from './PaginationToolbar';
import RowSelectionBar from './RowSelectionBar';
import DuplicatesInspectorView from './DuplicatesInspectorView';
import DublinCoreDataGrid from './DublinCoreDataGrid';
import DublinCoreQaView from './DublinCoreQaView';
import DublinCoreColumnsView from './DublinCoreColumnsView';
import { CITATION_MATCH_BY_OPTIONS, DC_DEDUP_STRATEGY_OPTIONS } from '../constants/dedupOptions';

interface CitationMarcPreviewRecord {
  index: number;
  title: string;
  identifier: string;
  mrk: string;
}

interface CitationPreview {
  sessionId?: string;
  detectedFormat: 'bibtex' | 'ris';
  recordCount: number;
  originalRecordCount: number;
  filteredCount?: number;
  activeFilteredCount?: number;
  offset?: number;
  limit?: number;
  rowIndices?: number[];
  duplicateCount: number;
  duplicates: DublinCoreDuplicate[];
  duplicateReasons?: Record<string, number>;
  duplicateGroups?: DuplicateGroup[];
  truncatedGroups?: boolean;
  qaSummary?: DcQaSummary;
  qaIssues?: DcQaIssue[];
  qaFlaggedByKind?: Record<string, number[]>;
  qaTruncated?: boolean;
  header: string[];
  rows: string[][];
  previewCount: number;
  previewMrk: string;
  marcRecords?: CitationMarcPreviewRecord[];
  marcPreviewCount?: number;
  marcFilteredCount?: number;
  marcOffset?: number;
  marcLimit?: number;
}

interface LiveFetchMeta {
  mode: 'ids' | 'orcid' | 'author' | 'institution';
  input: string;
  label: string;
  yearFrom: string;
  yearTo: string;
  loadedCount: number;
  totalAvailable: number;
  nextCursor: string;
  hasMore: boolean;
  risText: string;
  filename: string;
}

interface CitationConverterProps {
  onRecordHistory: (entry: HistoryEntry) => void;
  limits?: ServerLimits;
  onOpenInMarcWorkbench?: (file: File, sourceLabel: string) => void;
}

type CitationView = 'dc' | 'marc' | 'qa' | 'duplicates' | 'columns';
type ExportTarget = 'dspace-csv' | 'dspace-xlsx' | 'mrc' | 'mrk' | 'marcxml';

const HANDLE_STORAGE_KEY = 'dspace-collection-handle';

function loadSavedHandle(): string {
  try {
    return localStorage.getItem(HANDLE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export default function CitationConverter({
  onRecordHistory,
  limits = DEFAULT_SERVER_LIMITS,
  onOpenInMarcWorkbench,
}: CitationConverterProps) {
  const [file, setFile] = useState<File | null>(null);
  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [mergedBreakdown, setMergedBreakdown] = useState<Array<{ filename: string; records: number }>>([]);
  const [isMergingFiles, setIsMergingFiles] = useState(false);

  const [target, setTarget] = useState<ExportTarget>('dspace-csv');
  const [collectionHandle, setCollectionHandle] = useState(loadSavedHandle);
  const [maxAuthors, setMaxAuthors] = useState(20);
  const [csvEncoding, setCsvEncoding] = useState<CsvEncoding>('utf8');
  const [deduplicate, setDeduplicate] = useState(false);
  const [dedupMatchBy, setDedupMatchBy] = useState<DcDedupMatchBy>('smart');
  const [dedupStrategy, setDedupStrategy] = useState<DcDedupStrategy>('richest');
  const [activeView, setActiveView] = useState<CitationView>('dc');
  const [copiedCli, setCopiedCli] = useState(false);
  const [copiedMrk, setCopiedMrk] = useState(false);
  const [lastExportedCsvName, setLastExportedCsvName] = useState<string | null>(null);

  const [preview, setPreview] = useState<CitationPreview | null>(null);
  const [pageOffset, setPageOffset] = useState(0);
  const [pageLimit, setPageLimit] = useState(50);
  const [searchQuery, setSearchQuery] = useState('');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [enrichedOverlay, setEnrichedOverlay] = useState<{
    header: string[];
    patches: Record<number, string[]>;
  } | null>(null);
  const [retractedIndices, setRetractedIndices] = useState<number[]>([]);
  const liveRetractedRef = useRef<number[]>([]);
  const [deletedIndices, setDeletedIndices] = useState<Set<number>>(new Set());
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [customColumns, setCustomColumns] = useState<DcCustomColumn[]>([]);
  const [bulkFill, setBulkFill] = useState<DcBulkFillMap>({});
  const [cellEdits, setCellEdits] = useState<DcCellEditsMap>({});
  const [excludedColumns, setExcludedColumns] = useState<Set<string>>(new Set());
  const [columnOrder, setColumnOrder] = useState<string[]>([]);
  const [isOpeningWorkbench, setIsOpeningWorkbench] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const enrichedOverlayRef = useRef<{
    header: string[];
    patches: Record<number, string[]>;
  } | null>(null);
  const extraPreviewRef = useRef({
    yearFrom: '',
    yearTo: '',
    customColumns: [] as DcCustomColumn[],
    bulkFill: {} as DcBulkFillMap,
    cellEdits: {} as DcCellEditsMap,
    deletedIndices: new Set<number>(),
    retractedIndices: [] as number[],
  });
  useEffect(() => {
    extraPreviewRef.current = {
      yearFrom,
      yearTo,
      customColumns,
      bulkFill,
      cellEdits,
      deletedIndices,
      retractedIndices,
    };
  });

  const [isDragging, setIsDragging] = useState(false);
  const [liveImportMode, setLiveImportMode] = useState<'ids' | 'orcid' | 'author' | 'institution'>('ids');
  const [liveImportInput, setLiveImportInput] = useState('');
  const [liveAuthorInst, setLiveAuthorInst] = useState('');
  const [authorCandidates, setAuthorCandidates] = useState<OpenAlexAuthorCandidate[]>([]);
  const [authorSearchMeta, setAuthorSearchMeta] = useState<{
    searched: boolean;
    provider: string;
    institutionMatched: string;
    institutionFilterApplied: boolean;
  }>({ searched: false, provider: '', institutionMatched: '', institutionFilterApplied: false });
  const [isSearchingAuthors, setIsSearchingAuthors] = useState(false);
  const [fetchingAuthorId, setFetchingAuthorId] = useState<string | null>(null);
  const [liveImportLimit, setLiveImportLimit] = useState<number>(100);
  const [liveYearFrom, setLiveYearFrom] = useState('');
  const [liveYearTo, setLiveYearTo] = useState('');
  const [liveFetchMeta, setLiveFetchMeta] = useState<LiveFetchMeta | null>(null);
  const [isImportingLive, setIsImportingLive] = useState(false);
  const [isLoadingMoreLive, setIsLoadingMoreLive] = useState(false);
  const liveAbortRef = useRef<AbortController | null>(null);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addFilesInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      liveAbortRef.current?.abort();
    };
  }, []);

  const hasPendingWork =
    deletedIndices.size > 0 ||
    Object.keys(cellEdits).length > 0 ||
    Object.keys(bulkFill).length > 0 ||
    customColumns.length > 0 ||
    Boolean(enrichedOverlay && Object.keys(enrichedOverlay.patches).length > 0);

  useEffect(() => {
    if (!file || !hasPendingWork) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [file, hasPendingWork]);

  const fetchPreview = useCallback(
    (
      targetFile: File | null,
      targetMaxAuthors: number,
      targetHandle: string,
      targetDedup: boolean,
      useCachedSession = false,
      targetOffset = 0,
      targetLimit = 50,
      targetQuery = '',
      overlayOverride?: { header: string[]; patches: Record<number, string[]> } | null,
      targetMatchBy = 'smart',
      targetStrategy = 'richest',
      extraOverride?: Partial<{
        yearFrom: string;
        yearTo: string;
        customColumns: DcCustomColumn[];
        bulkFill: DcBulkFillMap;
        cellEdits: DcCellEditsMap;
        deletedIndices: Set<number>;
        retractedIndices: number[];
        preCachedSessionId: string | null;
      }>,
    ) => {
      abortRef.current?.abort();
      if (!targetFile) {
        if (sessionIdRef.current) {
          deleteUploadSession(sessionIdRef.current);
          sessionIdRef.current = null;
        }
        setPreview(null);
        setError(null);
        setIsLoading(false);
        return;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setIsLoading(true);
      setError(null);

      const activeOverlay =
        overlayOverride !== undefined ? overlayOverride : enrichedOverlayRef.current;
      const ex = { ...extraPreviewRef.current, ...(extraOverride || {}) };

      const send = (sid: string | null) => {
        const form = new FormData();
        if (sid) form.append('sessionId', sid);
        else form.append('file', targetFile);
        form.append('maxAuthors', String(targetMaxAuthors));
        form.append('collectionHandle', targetHandle.trim());
        form.append('deduplicate', String(targetDedup));
        form.append('dedupMatchBy', targetMatchBy);
        form.append('dedupStrategy', targetStrategy);
        form.append('offset', String(targetOffset));
        form.append('limit', String(targetLimit));
        if (targetQuery.trim()) form.append('query', targetQuery.trim());
        if (ex.yearFrom.trim()) form.append('yearFrom', ex.yearFrom.trim());
        if (ex.yearTo.trim()) form.append('yearTo', ex.yearTo.trim());
        if (ex.customColumns.length > 0) form.append('customColumns', JSON.stringify(ex.customColumns));
        if (Object.keys(ex.bulkFill).length > 0) form.append('bulkFill', JSON.stringify(ex.bulkFill));
        if (Object.keys(ex.cellEdits).length > 0) form.append('cellEdits', JSON.stringify(ex.cellEdits));
        if (ex.deletedIndices.size > 0) {
          form.append('deletedIndices', JSON.stringify(Array.from(ex.deletedIndices)));
        }
        if (ex.retractedIndices.length > 0) {
          form.append('retractedIndices', JSON.stringify(ex.retractedIndices));
        }
        if (
          activeOverlay &&
          activeOverlay.header.length > 0 &&
          Object.keys(activeOverlay.patches).length > 0
        ) {
          form.append('enrichedHeader', JSON.stringify(activeOverlay.header));
          form.append('patches', JSON.stringify(activeOverlay.patches));
        }
        return fetch(apiUrl('/api/citations/preview'), {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
      };

      const initialSid =
        extraOverride?.preCachedSessionId !== undefined
          ? extraOverride.preCachedSessionId
          : useCachedSession
            ? sessionIdRef.current
            : null;
      send(initialSid)
        .then(async (res) => {
          if (res.status === 410 && initialSid) {
            sessionIdRef.current = null;
            return send(null);
          }
          return res;
        })
        .then(async (res) => {
          if (!res.ok) throw new Error(await readErrorMessage(res, 'Preview failed'));
          return res.json() as Promise<CitationPreview>;
        })
        .then((data) => {
          if (controller.signal.aborted) return;
          if (data.sessionId) sessionIdRef.current = data.sessionId;
          setPreview(data);
        })
        .catch((err) => {
          if (!controller.signal.aborted) {
            if (!useCachedSession) setPreview(null);
            setSuccess(null);
            setError(err instanceof Error ? err.message : 'Unable to parse BibTeX/RIS file.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsLoading(false);
        });
    },
    [],
  );

  const handleSelectFile = useCallback(
    (
      next: File | null,
      preserveLiveMeta = false,
      mergedSources?: File[],
      breakdown?: Array<{ filename: string; records: number }>,
      initialRetracted: number[] = [],
      preCachedSessionId: string | null = null,
    ) => {
      if (!next && file) {
        const pendingWork =
          deletedIndices.size > 0 ||
          Object.keys(cellEdits).length > 0 ||
          Object.keys(bulkFill).length > 0 ||
          customColumns.length > 0 ||
          Boolean(enrichedOverlayRef.current && Object.keys(enrichedOverlayRef.current.patches).length > 0);
        if (
          pendingWork &&
          !window.confirm(
            'Clear loaded citations along with your edits, deleted rows, and Open APIs enrichment?',
          )
        ) {
          return;
        }
      }
      if (next && !mergedSources) {
        const limitErr = validateFilesAgainstLimits([next], limits);
        if (limitErr) {
          setError(limitErr);
          return;
        }
      }
      if (sessionIdRef.current && sessionIdRef.current !== preCachedSessionId) {
        deleteUploadSession(sessionIdRef.current);
      }
      sessionIdRef.current = preCachedSessionId;
      setFile(next);
      setSourceFiles(mergedSources ?? (next ? [next] : []));
      setMergedBreakdown(breakdown ?? []);
      setDeduplicate(false);
      setDedupMatchBy('smart');
      setDedupStrategy('richest');
      setPageOffset(0);
      setSearchQuery('');
      setYearFrom('');
      setYearTo('');
      enrichedOverlayRef.current = null;
      setEnrichedOverlay(null);
      liveRetractedRef.current = initialRetracted;
      setRetractedIndices(initialRetracted);
      setDeletedIndices(new Set());
      setSelectedIndices(new Set());
      setCustomColumns([]);
      setBulkFill({});
      setCellEdits({});
      setExcludedColumns(new Set());
      setColumnOrder([]);
      setLastExportedCsvName(null);
      if (!preserveLiveMeta) setLiveFetchMeta(null);
      setSuccess(null);
      setError(null);
      setActiveView(target === 'dspace-csv' || target === 'dspace-xlsx' ? 'dc' : 'marc');
      fetchPreview(
        next,
        maxAuthors,
        collectionHandle,
        false,
        Boolean(preCachedSessionId),
        0,
        pageLimit,
        '',
        null,
        'smart',
        'richest',
        {
          yearFrom: '',
          yearTo: '',
          customColumns: [],
          bulkFill: {},
          cellEdits: {},
          deletedIndices: new Set(),
          retractedIndices: initialRetracted,
          preCachedSessionId,
        },
      );
    },
    [bulkFill, cellEdits, collectionHandle, customColumns.length, deletedIndices.size, fetchPreview, file, limits, maxAuthors, pageLimit, target],
  );

  const handleIncomingFiles = useCallback(
    async (incomingList: File[], append = false) => {
      if (!incomingList || incomingList.length === 0) return;
      if (
        file &&
        hasPendingWork &&
        !window.confirm(
          append
            ? 'Merging additional files resets your inline edits, deleted rows, custom columns, and Open APIs enrichment. Continue?'
            : 'Replacing the loaded file will discard your inline edits, deleted rows, custom columns, and Open APIs enrichment. Continue?',
        )
      ) {
        return;
      }
      const combined = append ? [...sourceFiles, ...incomingList] : [...incomingList];
      if (combined.length === 1) {
        handleSelectFile(combined[0]);
        return;
      }
      const limitErr = validateFilesAgainstLimits(combined, limits);
      if (limitErr) {
        setError(limitErr);
        return;
      }
      setIsMergingFiles(true);
      setError(null);
      try {
        const merged = await mergeModuleFilesApi('citations', combined);
        handleSelectFile(merged.file, false, combined, merged.perFile, [], merged.sessionId || null);
        setSuccess(
          `Merged ${merged.fileCount} BibTeX/RIS files (${merged.recordCount.toLocaleString()} total entries). Check Duplicates tab to clean overlaps.`,
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to merge citation files.');
      } finally {
        setIsMergingFiles(false);
      }
    },
    [file, handleSelectFile, hasPendingWork, limits, sourceFiles],
  );

  const handleDeduplicateChange = (
    checked: boolean,
    nextMatchBy: DcDedupMatchBy = dedupMatchBy,
    nextStrategy: DcDedupStrategy = dedupStrategy,
  ) => {
    const rowIndicesWillChange =
      checked !== deduplicate ||
      (checked && (nextMatchBy !== dedupMatchBy || nextStrategy !== dedupStrategy));

    if (!rowIndicesWillChange) {
      setDedupMatchBy(nextMatchBy);
      setDedupStrategy(nextStrategy);
      if (file) {
        fetchPreview(
          file,
          maxAuthors,
          collectionHandle,
          checked,
          true,
          pageOffset,
          pageLimit,
          searchQuery,
          undefined,
          nextMatchBy,
          nextStrategy,
        );
      }
      return;
    }

    const hasDedupAffectedWork =
      deletedIndices.size > 0 ||
      Object.keys(cellEdits).length > 0 ||
      Boolean(enrichedOverlayRef.current && Object.keys(enrichedOverlayRef.current.patches).length > 0);
    if (
      hasDedupAffectedWork &&
      !window.confirm(
        'Changing deduplication settings resets row indices (clearing inline edits, manual deletions, and Open APIs enrichment). Continue?',
      )
    ) {
      return;
    }
    setDeduplicate(checked);
    setDedupMatchBy(nextMatchBy);
    setDedupStrategy(nextStrategy);
    setPageOffset(0);
    enrichedOverlayRef.current = null;
    setEnrichedOverlay(null);
    liveRetractedRef.current = [];
    setRetractedIndices([]);
    setDeletedIndices(new Set());
    setSelectedIndices(new Set());
    setCellEdits({});
    if (file) {
      fetchPreview(
        file,
        maxAuthors,
        collectionHandle,
        checked,
        true,
        0,
        pageLimit,
        searchQuery,
        null,
        nextMatchBy,
        nextStrategy,
        { deletedIndices: new Set(), retractedIndices: [], cellEdits: {} },
      );
    }
  };

  const handleDeleteBatch = (indices: number[]) => {
    if (indices.length === 0) return;
    const next = new Set(deletedIndices);
    for (const idx of indices) next.add(idx);
    setDeletedIndices(next);
    setSelectedIndices((prev) => {
      const cleaned = new Set(prev);
      for (const idx of indices) cleaned.delete(idx);
      return cleaned;
    });
    if (file) {
      fetchPreview(
        file,
        maxAuthors,
        collectionHandle,
        deduplicate,
        true,
        pageOffset,
        pageLimit,
        searchQuery,
        undefined,
        dedupMatchBy,
        dedupStrategy,
        { deletedIndices: next },
      );
    }
  };

  const handleRestoreBatch = (indices: number[]) => {
    if (indices.length === 0) return;
    const next = new Set(deletedIndices);
    for (const idx of indices) next.delete(idx);
    setDeletedIndices(next);
    if (file) {
      fetchPreview(
        file,
        maxAuthors,
        collectionHandle,
        deduplicate,
        true,
        pageOffset,
        pageLimit,
        searchQuery,
        undefined,
        dedupMatchBy,
        dedupStrategy,
        { deletedIndices: next },
      );
    }
  };

  const handleKeepOnlyIndex = (keepIdx: number, allIndices: number[]) => {
    const next = new Set(deletedIndices);
    next.delete(keepIdx);
    const toRemove = allIndices.filter((i) => i !== keepIdx);
    for (const idx of toRemove) next.add(idx);
    setDeletedIndices(next);
    setSelectedIndices((prev) => {
      const cleaned = new Set(prev);
      for (const idx of toRemove) cleaned.delete(idx);
      return cleaned;
    });
    if (file) {
      fetchPreview(
        file,
        maxAuthors,
        collectionHandle,
        deduplicate,
        true,
        pageOffset,
        pageLimit,
        searchQuery,
        undefined,
        dedupMatchBy,
        dedupStrategy,
        { deletedIndices: next },
      );
    }
  };

  const handleTargetChange = (nextTarget: ExportTarget) => {
    setTarget(nextTarget);
    setSuccess(null);
    setError(null);
    const isDc = nextTarget === 'dspace-csv' || nextTarget === 'dspace-xlsx';
    if (isDc && activeView === 'marc') {
      setActiveView('dc');
    } else if (!isDc && activeView === 'dc') {
      setActiveView('marc');
    }
  };

  const handleEditCell = (rowIdx: number, colName: string, nextValue: string) => {
    const nextEdits: DcCellEditsMap = {
      ...cellEdits,
      [rowIdx]: { ...(cellEdits[rowIdx] || {}), [colName]: nextValue },
    };
    setCellEdits(nextEdits);
    if (file) {
      fetchPreview(
        file,
        maxAuthors,
        collectionHandle,
        deduplicate,
        true,
        pageOffset,
        pageLimit,
        searchQuery,
        undefined,
        dedupMatchBy,
        dedupStrategy,
        { cellEdits: nextEdits },
      );
    }
  };

  const editedCellsCount = useMemo(() => {
    let count = 0;
    for (const rowMap of Object.values(cellEdits)) {
      count += Object.keys(rowMap).length;
    }
    return count;
  }, [cellEdits]);

  const allOutputColumns = useMemo(() => {
    const base: string[] = [];
    const seen = new Set<string>();
    const add = (c: string) => {
      if (!seen.has(c)) {
        seen.add(c);
        base.push(c);
      }
    };
    for (const c of preview?.header || []) add(c);
    if (enrichedOverlay) {
      for (const c of enrichedOverlay.header) add(c);
    }
    for (const cc of customColumns) {
      if (cc.name.trim()) add(cc.name.trim());
    }
    if (columnOrder.length === 0) return base;
    const baseSet = new Set(base);
    const ordered: string[] = [];
    const placed = new Set<string>();
    if (baseSet.has('id')) {
      ordered.push('id');
      placed.add('id');
    }
    for (const c of columnOrder) {
      if (baseSet.has(c) && !placed.has(c)) {
        ordered.push(c);
        placed.add(c);
      }
    }
    for (const c of base) {
      if (!placed.has(c)) ordered.push(c);
    }
    return ordered;
  }, [columnOrder, customColumns, enrichedOverlay, preview?.header]);

  const includedColumnsList = useMemo(
    () =>
      excludedColumns.size > 0 || columnOrder.length > 0
        ? allOutputColumns.filter((c) => !excludedColumns.has(c))
        : undefined,
    [allOutputColumns, columnOrder.length, excludedColumns],
  );

  const jumpToRowInGrid = useCallback(
    (rowIdx: number) => {
      const nextOffset = Math.floor(rowIdx / pageLimit) * pageLimit;
      setSearchQuery('');
      setYearFrom('');
      setYearTo('');
      setPageOffset(nextOffset);
      setActiveView('dc');
      if (file) {
        fetchPreview(
          file,
          maxAuthors,
          collectionHandle,
          deduplicate,
          true,
          nextOffset,
          pageLimit,
          '',
          undefined,
          dedupMatchBy,
          dedupStrategy,
          { yearFrom: '', yearTo: '' },
        );
      }
    },
    [collectionHandle, dedupMatchBy, dedupStrategy, deduplicate, fetchPreview, file, maxAuthors, pageLimit],
  );

  const handleSwitchView = (v: CitationView) => {
    setActiveView(v);
    if ((v === 'qa' || v === 'marc') && file) {
      fetchPreview(
        file,
        maxAuthors,
        collectionHandle,
        deduplicate,
        true,
        pageOffset,
        pageLimit,
        searchQuery,
        undefined,
        dedupMatchBy,
        dedupStrategy,
      );
    }
  };

  const handleYearRangeChange = useCallback(
    (nextFrom: string, nextTo: string) => {
      setYearFrom(nextFrom);
      setYearTo(nextTo);
      setPageOffset(0);
      if (file) {
        fetchPreview(
          file,
          maxAuthors,
          collectionHandle,
          deduplicate,
          true,
          0,
          pageLimit,
          searchQuery,
          undefined,
          dedupMatchBy,
          dedupStrategy,
          { yearFrom: nextFrom, yearTo: nextTo },
        );
      }
    },
    [collectionHandle, dedupMatchBy, dedupStrategy, deduplicate, fetchPreview, file, maxAuthors, pageLimit, searchQuery],
  );

  const toggleSelectRow = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleDeleteRow = (idx: number) => {
    const next = new Set(deletedIndices);
    if (next.has(idx)) next.delete(idx);
    else next.add(idx);
    setDeletedIndices(next);
    setSelectedIndices((prev) => {
      if (!prev.has(idx)) return prev;
      const cleaned = new Set(prev);
      cleaned.delete(idx);
      return cleaned;
    });
    if (file) {
      fetchPreview(
        file,
        maxAuthors,
        collectionHandle,
        deduplicate,
        true,
        pageOffset,
        pageLimit,
        searchQuery,
        undefined,
        dedupMatchBy,
        dedupStrategy,
        { deletedIndices: next },
      );
    }
  };

  const handleDeleteSelected = () => {
    if (selectedIndices.size === 0) return;
    handleDeleteBatch(Array.from(selectedIndices));
  };

  const handleResetEdits = () => {
    setCellEdits({});
    if (file) {
      fetchPreview(
        file,
        maxAuthors,
        collectionHandle,
        deduplicate,
        true,
        pageOffset,
        pageLimit,
        searchQuery,
        undefined,
        dedupMatchBy,
        dedupStrategy,
        { cellEdits: {} },
      );
    }
  };

  const handleRestoreAllDeleted = () => {
    const empty = new Set<number>();
    setDeletedIndices(empty);
    if (file) {
      fetchPreview(
        file,
        maxAuthors,
        collectionHandle,
        deduplicate,
        true,
        pageOffset,
        pageLimit,
        searchQuery,
        undefined,
        dedupMatchBy,
        dedupStrategy,
        { deletedIndices: empty },
      );
    }
  };

  const handleOpenInWorkbench = async () => {
    if (!file || !onOpenInMarcWorkbench) return;
    setIsOpeningWorkbench(true);
    setError(null);
    setSuccess(null);
    try {
      const deletedArr = Array.from(deletedIndices);
      const sendConvert = (sid: string | null) => {
        const form = new FormData();
        if (sid) form.append('sessionId', sid);
        else form.append('file', file);
        form.append('target', 'mrk');
        form.append('maxAuthors', String(maxAuthors));
        form.append('collectionHandle', collectionHandle.trim());
        form.append('deduplicate', String(deduplicate));
        form.append('dedupMatchBy', dedupMatchBy);
        form.append('dedupStrategy', dedupStrategy);
        if (deletedArr.length > 0) form.append('deletedIndices', JSON.stringify(deletedArr));
        if (Object.keys(bulkFill).length > 0) form.append('bulkFill', JSON.stringify(bulkFill));
        if (Object.keys(cellEdits).length > 0) form.append('cellEdits', JSON.stringify(cellEdits));
        if (
          enrichedOverlay &&
          enrichedOverlay.header.length > 0 &&
          Object.keys(enrichedOverlay.patches).length > 0
        ) {
          form.append('enrichedHeader', JSON.stringify(enrichedOverlay.header));
          form.append('patches', JSON.stringify(enrichedOverlay.patches));
        }
        return fetch(apiUrl('/api/citations/convert'), { method: 'POST', body: form });
      };
      let res = await sendConvert(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) {
        sessionIdRef.current = null;
        res = await sendConvert(null);
      }
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Could not prepare MARC21 records'));
      const blob = await res.blob();
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'citations';
      const hasEnriched = Boolean(enrichedOverlay && Object.keys(enrichedOverlay.patches).length > 0);
      const mrkFilename = `${baseName}${hasEnriched ? '_enriched' : ''}_marc.mrk`;
      const mrkFile = new File([blob], mrkFilename, { type: 'text/plain;charset=utf-8' });
      onOpenInMarcWorkbench(mrkFile, 'BibTeX / RIS');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open in MARC21 Workbench.');
    } finally {
      setIsOpeningWorkbench(false);
    }
  };

  const handlePageChange = useCallback(
    (nextOffset: number, nextLimit?: number) => {
      const resolvedLimit = nextLimit ?? pageLimit;
      setPageOffset(nextOffset);
      if (nextLimit !== undefined) setPageLimit(nextLimit);
      if (file) {
        fetchPreview(
          file,
          maxAuthors,
          collectionHandle,
          deduplicate,
          true,
          nextOffset,
          resolvedLimit,
          searchQuery,
          undefined,
          dedupMatchBy,
          dedupStrategy,
        );
      }
    },
    [collectionHandle, dedupMatchBy, dedupStrategy, deduplicate, fetchPreview, file, maxAuthors, pageLimit, searchQuery],
  );

  const handleSearchChange = useCallback(
    (nextQuery: string) => {
      setSearchQuery(nextQuery);
      setPageOffset(0);
      if (file) {
        fetchPreview(
          file,
          maxAuthors,
          collectionHandle,
          deduplicate,
          true,
          0,
          pageLimit,
          nextQuery,
          undefined,
          dedupMatchBy,
          dedupStrategy,
        );
      }
    },
    [collectionHandle, dedupMatchBy, dedupStrategy, deduplicate, fetchPreview, file, maxAuthors, pageLimit],
  );

  const handleHandleChange = (val: string) => {
    setCollectionHandle(val);
    try {
      localStorage.setItem(HANDLE_STORAGE_KEY, val);
    } catch {
      // ignore
    }
  };

  const handleExport = async (filteredOnly = false) => {
    if (!file) return;
    setIsExporting(true);
    setError(null);
    setSuccess(null);

    const activeFilterQuery = filteredOnly ? searchQuery.trim() : '';
    const activeYearFrom = filteredOnly ? yearFrom.trim() : '';
    const activeYearTo = filteredOnly ? yearTo.trim() : '';

    try {
      const deletedArr = Array.from(deletedIndices);
      const hasEnriched = Boolean(
        enrichedOverlay &&
          enrichedOverlay.header.length > 0 &&
          Object.keys(enrichedOverlay.patches).length > 0,
      );

      if ((target === 'dspace-csv' || target === 'dspace-xlsx') && hasEnriched && enrichedOverlay) {
        const dcOutFmt = target === 'dspace-xlsx' ? 'xlsx' : 'csv';
        const res = await exportEnrichedDublinCoreApi({
          module: 'citations',
          file,
          sessionId: sessionIdRef.current,
          collectionHandle,
          maxAuthors,
          deduplicate,
          dedupMatchBy,
          dedupStrategy,
          csvEncoding,
          outputFormat: dcOutFmt,
          enrichedHeader: enrichedOverlay.header,
          patches: enrichedOverlay.patches,
          deletedIndices: deletedArr,
          customColumns,
          bulkFill,
          cellEdits,
          includeColumns: includedColumnsList,
          filterQuery: activeFilterQuery,
          yearFrom: activeYearFrom,
          yearTo: activeYearTo,
          onSessionExpired: () => {
            sessionIdRef.current = null;
          },
        });
        downloadBlob(res.blob, res.filename);
        if (dcOutFmt === 'csv') setLastExportedCsvName(res.filename);
        setSuccess(
          `Saved enriched ${res.recordCount.toLocaleString()} ${res.recordCount === 1 ? 'record' : 'records'} → ${res.filename}`,
        );
        onRecordHistory({
          id: generateId(),
          tool: 'citations',
          filename: `${file.name} (enriched)`,
          outputFilename: res.filename,
          outputLabel:
            dcOutFmt === 'xlsx'
              ? 'Enriched DSpace Excel'
              : `Enriched DSpace CSV (${getCsvEncodingMeta(csvEncoding).shortLabel})`,
          recordCount: res.recordCount,
          warningsCount: 0,
          timestamp: Date.now(),
        });
        return;
      }

      const sendExport = (sid: string | null) => {
        const form = new FormData();
        if (sid) form.append('sessionId', sid);
        else form.append('file', file);
        form.append('target', target);
        form.append('maxAuthors', String(maxAuthors));
        form.append('collectionHandle', collectionHandle.trim());
        form.append('csvEncoding', csvEncoding);
        form.append('deduplicate', String(deduplicate));
        form.append('dedupMatchBy', dedupMatchBy);
        form.append('dedupStrategy', dedupStrategy);
        if (deletedArr.length > 0) form.append('deletedIndices', JSON.stringify(deletedArr));
        if (customColumns.length > 0) form.append('customColumns', JSON.stringify(customColumns));
        if (Object.keys(bulkFill).length > 0) form.append('bulkFill', JSON.stringify(bulkFill));
        if (Object.keys(cellEdits).length > 0) form.append('cellEdits', JSON.stringify(cellEdits));
        if (includedColumnsList) form.append('includeColumns', JSON.stringify(includedColumnsList));
        if (activeFilterQuery) form.append('filterQuery', activeFilterQuery);
        if (activeYearFrom) form.append('yearFrom', activeYearFrom);
        if (activeYearTo) form.append('yearTo', activeYearTo);
        if (hasEnriched && enrichedOverlay) {
          form.append('enrichedHeader', JSON.stringify(enrichedOverlay.header));
          form.append('patches', JSON.stringify(enrichedOverlay.patches));
        }
        return fetch(apiUrl('/api/citations/convert'), { method: 'POST', body: form });
      };
      let res = await sendExport(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) {
        sessionIdRef.current = null;
        res = await sendExport(null);
      }
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Conversion failed'));

      const ext =
        target === 'dspace-csv'
          ? 'csv'
          : target === 'dspace-xlsx'
            ? 'xlsx'
            : target === 'marcxml'
              ? 'xml'
              : target;
      const fallback = `${file.name.replace(/\.[^.]+$/, '')}.${ext}`;
      const filename = parseContentDispositionFilename(res.headers.get('Content-Disposition'), fallback);
      const recordCount = Number(res.headers.get('X-Record-Count') || '0');
      const blob = await res.blob();
      downloadBlob(blob, filename);
      if (target === 'dspace-csv') setLastExportedCsvName(filename);

      setSuccess(
        `Saved ${hasEnriched ? 'enriched ' : ''}${recordCount.toLocaleString()} ${recordCount === 1 ? 'record' : 'records'} → ${filename}`,
      );
      onRecordHistory({
        id: generateId(),
        tool: 'citations',
        filename: hasEnriched ? `${file.name} (enriched)` : file.name,
        outputFilename: filename,
        outputLabel:
          target === 'dspace-csv'
            ? `DSpace CSV (${getCsvEncodingMeta(csvEncoding).shortLabel})`
            : target === 'dspace-xlsx'
              ? 'DSpace Excel (.xlsx)'
              : target === 'mrc'
                ? `${hasEnriched ? 'Enriched ' : ''}MARC21 (.mrc)`
                : target === 'mrk'
                  ? `${hasEnriched ? 'Enriched ' : ''}MARC Breaker (.mrk)`
                  : `${hasEnriched ? 'Enriched ' : ''}MARCXML (.xml)`,
        recordCount,
        warningsCount: 0,
        timestamp: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSearchFacultyCandidates = async () => {
    if (liveImportInput.trim().length < 2) {
      setError('Enter at least 2 characters of the faculty name to search.');
      return;
    }
    liveAbortRef.current?.abort();
    const controller = new AbortController();
    liveAbortRef.current = controller;
    setIsSearchingAuthors(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await searchOpenAlexAuthorsApi({
        q: liveImportInput.trim(),
        institution: liveAuthorInst.trim(),
        limit: 8,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setAuthorCandidates(res.authors);
      setAuthorSearchMeta({
        searched: true,
        provider: res.provider || 'OpenAlex',
        institutionMatched: res.institutionMatched,
        institutionFilterApplied: res.institutionFilterApplied,
      });
      if (res.authors.length === 0) {
        setError('No matching faculty profiles found in OpenAlex or ORCID. Check spelling or clear the institution filter.');
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Faculty search failed.');
      }
    } finally {
      if (!controller.signal.aborted) setIsSearchingAuthors(false);
    }
  };

  const handleFetchVerifiedAuthor = async (candidate: OpenAlexAuthorCandidate) => {
    liveAbortRef.current?.abort();
    const controller = new AbortController();
    liveAbortRef.current = controller;
    setFetchingAuthorId(candidate.id);
    setIsImportingLive(true);
    setError(null);
    setSuccess(null);

    let effYearFrom = liveYearFrom.trim();
    let effYearTo = liveYearTo.trim();
    if (effYearFrom.length === 4 && effYearTo.length === 4 && Number(effYearFrom) > Number(effYearTo)) {
      [effYearFrom, effYearTo] = [effYearTo, effYearFrom];
      setLiveYearFrom(effYearFrom);
      setLiveYearTo(effYearTo);
    }

    try {
      const res = await importScholarlyWorksApi({
        mode: 'author',
        input: candidate.id,
        authorLabel: candidate.name,
        limit: liveImportLimit,
        yearFrom: effYearFrom,
        yearTo: effYearTo,
        cursor: '*',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (res.foundCount === 0 || !res.ris.trim()) {
        setError(
          `No publications found for ${candidate.name}${effYearFrom || effYearTo ? ` in years ${effYearFrom || '…'}–${effYearTo || '…'}` : ''}. Try widening the year range.`,
        );
        return;
      }
      const virtualFile = new File([res.ris], res.filename, {
        type: 'application/x-research-info-systems',
      });
      setLiveFetchMeta({
        mode: 'author',
        input: candidate.id,
        label: candidate.institution
          ? `${candidate.name} (${candidate.institution})`
          : candidate.name,
        yearFrom: effYearFrom,
        yearTo: effYearTo,
        loadedCount: res.foundCount,
        totalAvailable: res.totalAvailable ?? res.foundCount,
        nextCursor: res.nextCursor || '',
        hasMore: Boolean(res.hasMore && res.nextCursor),
        risText: res.ris,
        filename: res.filename,
      });
      handleSelectFile(virtualFile, true, undefined, undefined, res.retractedIndices || []);
      const totalSuffix =
        res.totalAvailable && res.totalAvailable > res.foundCount
          ? ` of ${res.totalAvailable.toLocaleString()} available`
          : '';
      setSuccess(
        `Fetched ${res.foundCount.toLocaleString()}${totalSuffix} ${res.foundCount === 1 ? 'publication' : 'publications'} for ${candidate.name}${res.retractedCount > 0 ? ` · ⚠ ${res.retractedCount} retracted!` : ''}`,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Failed to fetch faculty papers.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsImportingLive(false);
        setFetchingAuthorId(null);
      }
    }
  };

  const handleLiveScholarlyImport = async () => {
    if (liveImportMode === 'author') {
      await handleSearchFacultyCandidates();
      return;
    }
    if (!liveImportInput.trim()) return;
    liveAbortRef.current?.abort();
    const controller = new AbortController();
    liveAbortRef.current = controller;
    setIsImportingLive(true);
    setError(null);
    setSuccess(null);

    let effYearFrom = liveImportMode === 'ids' ? '' : liveYearFrom.trim();
    let effYearTo = liveImportMode === 'ids' ? '' : liveYearTo.trim();
    if (effYearFrom.length === 4 && effYearTo.length === 4 && Number(effYearFrom) > Number(effYearTo)) {
      [effYearFrom, effYearTo] = [effYearTo, effYearFrom];
      setLiveYearFrom(effYearFrom);
      setLiveYearTo(effYearTo);
    }

    try {
      const res = await importScholarlyWorksApi({
        mode: liveImportMode,
        input: liveImportInput.trim(),
        limit: liveImportMode === 'ids' ? 50 : liveImportLimit,
        yearFrom: effYearFrom,
        yearTo: effYearTo,
        cursor: '*',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (res.foundCount === 0 || !res.ris.trim()) {
        const hasLandingUrl =
          liveImportMode === 'ids' &&
          /https?:\/\//i.test(liveImportInput) &&
          !/10\.\d{4,}\//i.test(liveImportInput);
        setError(
          liveImportMode === 'orcid'
            ? 'No public works found for this ORCID iD (profile may be private/empty). Try the Faculty Name + Institution picker instead!'
            : hasLandingUrl
              ? 'Publisher web URL could not be resolved directly (publisher blocked scraping or OpenAlex daily shared-IP limit reached). Paste the DOI instead (e.g. 10.5871/bacad/9780197265536.001.0001).'
              : 'No matching publications found. Check your DOIs/URLs, ORCID iD, or institution name.',
        );
        return;
      }
      const virtualFile = new File([res.ris], res.filename, {
        type: 'application/x-research-info-systems',
      });
      setLiveFetchMeta({
        mode: liveImportMode,
        input: liveImportInput.trim(),
        label: res.label,
        yearFrom: effYearFrom,
        yearTo: effYearTo,
        loadedCount: res.foundCount,
        totalAvailable: res.totalAvailable ?? res.foundCount,
        nextCursor: res.nextCursor || '',
        hasMore: Boolean(res.hasMore && res.nextCursor),
        risText: res.ris,
        filename: res.filename,
      });
      handleSelectFile(virtualFile, true, undefined, undefined, res.retractedIndices || []);
      const totalSuffix =
        res.totalAvailable && res.totalAvailable > res.foundCount
          ? ` of ${res.totalAvailable.toLocaleString()} available`
          : '';
      const missedUrlHint =
        res.notFound?.length > 0 &&
        res.notFound.some((u) => /^https?:\/\//i.test(u) && !/10\.\d{4,}\//i.test(u))
          ? ` · ${res.notFound.length} publisher URL${res.notFound.length === 1 ? '' : 's'} could not resolve directly (paste DOI instead)`
          : res.notFound?.length > 0
            ? ` · ${res.notFound.length} not found`
            : '';
      setSuccess(
        `Fetched ${res.foundCount.toLocaleString()}${totalSuffix} ${res.foundCount === 1 ? 'publication' : 'publications'} (${res.label})${res.retractedCount > 0 ? ` · ⚠ ${res.retractedCount} retracted!` : ''}${missedUrlHint}`,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Live scholarly import failed.');
      }
    } finally {
      if (!controller.signal.aborted) setIsImportingLive(false);
    }
  };

  const handleLoadMoreLive = async () => {
    if (!liveFetchMeta || !liveFetchMeta.hasMore || !liveFetchMeta.nextCursor) return;
    if (
      hasPendingWork &&
      !window.confirm(
        'Loading the next +200 publications rebuilds the citation list and resets your inline edits, deleted rows, custom columns, and Open APIs enrichment. Continue?',
      )
    ) {
      return;
    }
    liveAbortRef.current?.abort();
    const controller = new AbortController();
    liveAbortRef.current = controller;
    setIsLoadingMoreLive(true);
    setError(null);
    try {
      const res = await importScholarlyWorksApi({
        mode: liveFetchMeta.mode,
        input: liveFetchMeta.input,
        authorLabel: liveFetchMeta.mode === 'author' ? liveFetchMeta.label : undefined,
        limit: 200,
        yearFrom: liveFetchMeta.yearFrom,
        yearTo: liveFetchMeta.yearTo,
        cursor: liveFetchMeta.nextCursor,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (res.foundCount === 0 || !res.ris.trim()) {
        setLiveFetchMeta((prev) => (prev ? { ...prev, hasMore: false } : prev));
        return;
      }
      const prevCount = liveFetchMeta.loadedCount;
      const combinedRis = `${liveFetchMeta.risText}\n\n${res.ris}`;
      const nextLoaded = prevCount + res.foundCount;
      const nextFile = new File([combinedRis], liveFetchMeta.filename, {
        type: 'application/x-research-info-systems',
      });
      const limitErr = validateFilesAgainstLimits([nextFile], limits);
      if (limitErr) {
        setError(limitErr);
        return;
      }
      const combinedRetracted = Array.from(
        new Set([
          ...liveRetractedRef.current,
          ...(res.retractedIndices || []).map((idx) => prevCount + idx),
        ]),
      );
      setLiveFetchMeta({
        ...liveFetchMeta,
        loadedCount: nextLoaded,
        totalAvailable: res.totalAvailable ?? liveFetchMeta.totalAvailable,
        nextCursor: res.nextCursor || '',
        hasMore: Boolean(res.hasMore && res.nextCursor),
        risText: combinedRis,
      });
      handleSelectFile(nextFile, true, undefined, undefined, combinedRetracted);
      setSuccess(
        `Loaded +${res.foundCount.toLocaleString()} more → ${nextLoaded.toLocaleString()} of ${(res.totalAvailable ?? liveFetchMeta.totalAvailable).toLocaleString()} works (${liveFetchMeta.label})`,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Failed to load next batch.');
      }
    } finally {
      if (!controller.signal.aborted) setIsLoadingMoreLive(false);
    }
  };

  const hasEnrichedActive = Boolean(
    enrichedOverlay && Object.keys(enrichedOverlay.patches).length > 0,
  );
  const cliFilename =
    lastExportedCsvName ||
    `${file ? file.name.replace(/\.[^.]+$/, '') : 'citations'}${hasEnrichedActive ? '_enriched' : ''}_dublin_core.csv`;
  const cliCommand = `dspace metadata-import -f "${cliFilename}" -e admin@yourdomain.edu`;

  const handleCopyCli = async () => {
    const ok = await copyToClipboard(cliCommand);
    if (ok) {
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 1800);
    }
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
    if (dropped.length > 0) handleIncomingFiles(dropped, Boolean(file));
  };

  const retractedSet = useMemo(() => new Set(retractedIndices), [retractedIndices]);
  const qaIssueCount = preview?.qaSummary?.totalIssues ?? 0;
  const activeCountForExport = Math.max(0, (preview?.recordCount ?? 0) - deletedIndices.size);
  const includedColumnsCount = allOutputColumns.filter((c) => !excludedColumns.has(c)).length;
  const activeFilteredExportCount =
    preview?.activeFilteredCount ?? preview?.filteredCount ?? preview?.recordCount ?? 0;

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
        accept=".bib,.bibtex,.ris,.txt"
        className="hidden"
        onChange={(e) => {
          const list = Array.from(e.target.files || []);
          if (list.length > 0) handleIncomingFiles(list, false);
          e.target.value = '';
        }}
      />
      <input
        ref={addFilesInputRef}
        type="file"
        multiple
        accept=".bib,.bibtex,.ris,.txt"
        className="hidden"
        onChange={(e) => {
          const list = Array.from(e.target.files || []);
          if (list.length > 0) handleIncomingFiles(list, true);
          e.target.value = '';
        }}
      />

      {isDragging && (
        <div className="absolute inset-0 z-40 bg-[#0F4C81]/10 dark:bg-blue-500/15 border-2 border-dashed border-[#0F4C81] dark:border-blue-400 flex items-center justify-center pointer-events-none">
          <div className="px-5 py-3 bg-white dark:bg-[#1B1E23] border border-[#0F4C81] dark:border-blue-400 text-xs font-semibold text-[#0F4C81] dark:text-blue-300">
            {file
              ? 'Drop more .bib or .ris file(s) to merge & deduplicate with current citations'
              : 'Drop single or multiple BibTeX (.bib) / RIS (.ris) files to merge & convert'}
          </div>
        </div>
      )}

      {!file ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-auto">
          <div className="w-full max-w-3xl">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E5E5] dark:border-[#262B33]">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  BibTeX / RIS → DSpace &amp; MARC21
                </h2>
                <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  Convert reference files (.bib, .ris) from Zotero, Mendeley, Google Scholar, or IEEE into DSpace CSV or MARC21.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectFile(createSampleFile('bibtex'))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-800 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <BookMarked className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
                  <span>Load .bib Sample</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectFile(createSampleFile('ris'))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-800 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <span>Load .ris Sample</span>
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
                  <span>{isMergingFiles ? 'Merging files…' : 'Open .bib / .ris…'}</span>
                </button>
              </div>
            </div>

            {/* Live Open APIs Scholarly Import: DOIs/URLs/PMIDs/arXiv | Faculty ORCID | Faculty Name | Institution */}
            <div className="mt-5 p-3.5 rounded border border-[#0F4C81]/30 dark:border-blue-500/35 bg-[#F4F8FC] dark:bg-[#161D28] flex flex-col gap-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F4C81] dark:text-blue-300">
                  <Globe className="h-3.5 w-3.5" />
                  <span>Or Fetch Live Without a File (Free Open APIs)</span>
                </span>
                <div className="inline-flex flex-wrap rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] p-0.5 text-[11px]">
                  {(
                    [
                      ['ids', 'DOIs / URLs / PMIDs / arXiv', 'Paste up to 50 DOIs, publisher landing URLs (e.g. academic.oup.com/book/...), PubMed PMIDs, or arXiv IDs.'],
                      ['orcid', 'Faculty ORCID', 'Enter a researcher ORCID iD (e.g. 0000-0002-1825-0097) — pulls up to 500 works via ORCID + OpenAlex batch hydration with automatic OpenAlex fallback.'],
                      ['author', 'Faculty Name', '2-step verified researcher picker: search by Faculty Name + optional Institution, confirm the exact professor (affiliation, works count & ORCID), then fetch only their papers.'],
                      ['institution', 'Institution', 'Search any university or institute in OpenAlex (up to 1,000 works/fetch + year filter + Load Next +200 for NAAC/NIRF).'],
                    ] as const
                  ).map(([m, label, tip]) => (
                    <HoverTip key={m} side="top" text={tip}>
                      <button
                        type="button"
                        onClick={() => {
                          liveAbortRef.current?.abort();
                          setIsImportingLive(false);
                          setIsSearchingAuthors(false);
                          setFetchingAuthorId(null);
                          setLiveImportMode(m);
                          if (m !== 'institution' && liveImportLimit > 500) {
                            setLiveImportLimit(500);
                          }
                          setLiveImportInput('');
                          setAuthorCandidates([]);
                          setAuthorSearchMeta({
                            searched: false,
                            provider: '',
                            institutionMatched: '',
                            institutionFilterApplied: false,
                          });
                          setError(null);
                        }}
                        className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                          liveImportMode === m
                            ? 'bg-[#0F4C81] dark:bg-blue-600 text-white'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    </HoverTip>
                  ))}
                </div>
              </div>

              {liveImportMode === 'ids' ? (
                <textarea
                  rows={2}
                  value={liveImportInput}
                  onChange={(e) => setLiveImportInput(e.target.value)}
                  placeholder="Paste DOIs, URLs, PMIDs, or arXiv IDs (e.g. 10.1038/s41586-020-2649-2, https://academic.oup.com/book/14287, arXiv:1706.03762, PMID:32807955)"
                  className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 font-mono text-[11px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81]"
                />
              ) : (
                <div className="flex flex-col gap-2">
                  {liveImportMode === 'author' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="live-author-name" className="block text-[11px] text-zinc-500 mb-0.5">
                          Faculty Name
                        </label>
                        <input
                          id="live-author-name"
                          type="text"
                          value={liveImportInput}
                          onChange={(e) => setLiveImportInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSearchFacultyCandidates();
                          }}
                          placeholder="e.g. Amit Kumar or Toyin Falola"
                          className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81]"
                        />
                      </div>
                      <div>
                        <label htmlFor="live-author-inst" className="block text-[11px] text-zinc-500 mb-0.5">
                          University / Institute (recommended for common names)
                        </label>
                        <input
                          id="live-author-inst"
                          type="text"
                          value={liveAuthorInst}
                          onChange={(e) => setLiveAuthorInst(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSearchFacultyCandidates();
                          }}
                          placeholder="e.g. IIT Hyderabad (optional)"
                          className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81]"
                        />
                      </div>
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={liveImportInput}
                      onChange={(e) => setLiveImportInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleLiveScholarlyImport();
                      }}
                      placeholder={
                        liveImportMode === 'orcid'
                          ? 'Enter ORCID iD (e.g. 0000-0002-1825-0097)'
                          : 'Enter university / institute name (e.g. Indian Institute of Technology Hyderabad)'
                      }
                      className={`w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] ${
                        liveImportMode === 'orcid' ? 'font-mono' : ''
                      }`}
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <HoverTip
                      side="top"
                      text="How many works to pull in this initial fetch (OpenAlex fetches 200/request in ~1s). You can click Load Next +200 afterwards to pull even more."
                    >
                      <label className="inline-flex items-center gap-1.5">
                        <span>Fetch count:</span>
                        <select
                          aria-label="Number of works to fetch"
                          value={liveImportLimit}
                          onChange={(e) => setLiveImportLimit(Number(e.target.value))}
                          className="px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                        >
                          {(liveImportMode === 'institution'
                            ? [25, 50, 100, 200, 500, 1000]
                            : [25, 50, 100, 200, 500]
                          ).map((n) => (
                            <option key={n} value={n}>
                              {n.toLocaleString()} works
                            </option>
                          ))}
                        </select>
                      </label>
                    </HoverTip>

                    <span className="text-zinc-300 dark:text-zinc-600">|</span>

                    <HoverTip
                      side="top"
                      text="Filter publications by year range (e.g. 2024–2026 for NAAC / NIRF / Annual Reports). Leave blank for all years."
                    >
                      <label className="inline-flex items-center gap-1">
                        <span>Years (optional):</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={liveYearFrom}
                          onChange={(e) => setLiveYearFrom(e.target.value.replace(/[^\d]/g, ''))}
                          placeholder="From (2024)"
                          className="w-24 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                        />
                        <span>–</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={liveYearTo}
                          onChange={(e) => setLiveYearTo(e.target.value.replace(/[^\d]/g, ''))}
                          placeholder="To (2026)"
                          className="w-24 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                        />
                      </label>
                    </HoverTip>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {liveImportMode === 'author'
                    ? 'Step 1: Find matching researchers → Step 2: Confirm institution & click Fetch Papers (prevents same-name mix-ups)'
                    : 'Sources: ORCID · OpenAlex · CrossRef · DataCite · Europe PMC · arXiv · Unpaywall → export to DSpace CSV or MARC21'}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {(liveImportInput ||
                    liveAuthorInst ||
                    liveYearFrom ||
                    liveYearTo ||
                    authorCandidates.length > 0) &&
                    !isImportingLive &&
                    !isSearchingAuthors && (
                      <button
                        type="button"
                        onClick={() => {
                          setLiveImportInput('');
                          setLiveAuthorInst('');
                          setLiveYearFrom('');
                          setLiveYearTo('');
                          setAuthorCandidates([]);
                          setAuthorSearchMeta({
                            searched: false,
                            provider: '',
                            institutionMatched: '',
                            institutionFilterApplied: false,
                          });
                          setError(null);
                          setSuccess(null);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-600 dark:text-zinc-300 hover:text-rose-600 text-[11px] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                        <span>Clear</span>
                      </button>
                    )}
                  {(isImportingLive || isSearchingAuthors) && (
                    <button
                      type="button"
                      onClick={() => {
                        liveAbortRef.current?.abort();
                        setIsImportingLive(false);
                        setIsSearchingAuthors(false);
                        setFetchingAuthorId(null);
                      }}
                      className="px-2.5 py-1 rounded border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isImportingLive || isSearchingAuthors || !liveImportInput.trim()}
                    onClick={handleLiveScholarlyImport}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium text-[11px] cursor-pointer"
                  >
                    {isImportingLive || isSearchingAuthors ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : liveImportMode === 'author' ? (
                      <Search className="h-3 w-3" />
                    ) : (
                      <Globe className="h-3 w-3" />
                    )}
                    <span>
                      {isSearchingAuthors
                        ? 'Searching…'
                        : isImportingLive
                          ? 'Fetching…'
                          : liveImportMode === 'author'
                            ? 'Find Faculty'
                            : 'Fetch & Open'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Step 2: Verified Faculty Disambiguation Picker */}
              {liveImportMode === 'author' && authorCandidates.length > 0 && (
                <div className="pt-2 border-t border-[#0F4C81]/20 dark:border-blue-500/25 flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 font-semibold text-zinc-800 dark:text-zinc-200">
                      <UserCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>
                        Verify &amp; select faculty ({authorCandidates.length} profile
                        {authorCandidates.length === 1 ? '' : 's'}
                        {authorSearchMeta.provider ? ` · via ${authorSearchMeta.provider}` : ''})
                      </span>
                    </span>
                    {authorSearchMeta.institutionMatched && (
                      <span
                        className={`font-mono text-[11px] ${
                          authorSearchMeta.institutionFilterApplied
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {authorSearchMeta.institutionFilterApplied
                          ? `Filtered by: ${authorSearchMeta.institutionMatched}`
                          : `No match at ${authorSearchMeta.institutionMatched} — showing global matches`}
                      </span>
                    )}
                  </div>

                  <ul className="divide-y divide-[#E5E5E5] dark:divide-[#262B33] rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] max-h-60 overflow-y-auto">
                    {authorCandidates.map((cand) => {
                      const isThisFetching = fetchingAuthorId === cand.id;
                      return (
                        <li
                          key={cand.id}
                          className="px-2.5 py-2 flex items-center justify-between gap-3 hover:bg-[#F7F9FB] dark:hover:bg-[#1A2029]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                {cand.name}
                              </span>
                              {cand.orcid && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
                                  ORCID {cand.orcid}
                                </span>
                              )}
                              <span className="font-mono text-[11px] text-zinc-500">
                                {cand.source === 'ORCID'
                                  ? `${cand.worksCount.toLocaleString()} public ORCID ${cand.worksCount === 1 ? 'work' : 'works'}`
                                  : `${cand.worksCount.toLocaleString()} ${cand.worksCount === 1 ? 'work' : 'works'} · ${cand.citedByCount.toLocaleString()} ${cand.citedByCount === 1 ? 'citation' : 'citations'}`}
                              </span>
                            </div>
                            <div className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate mt-0.5">
                              {cand.institution
                                ? `${cand.institution}${cand.country ? ` (${cand.country})` : ''}`
                                : 'Institution not listed'}
                              {cand.researchArea ? ` · ${cand.researchArea}` : ''}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isImportingLive || isSearchingAuthors}
                            onClick={() => handleFetchVerifiedAuthor(cand)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-[11px] font-medium cursor-pointer shrink-0"
                          >
                            {isThisFetching && <Loader2 className="h-3 w-3 animate-spin" />}
                            <span>{isThisFetching ? 'Fetching…' : 'Fetch Papers'}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#181B20]">
                <div className="flex items-center justify-between mb-1.5 text-[11px]">
                  <span className="font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    BibTeX ({BIBTEX_SAMPLE_FILENAME})
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadSampleFile('bibtex')}
                    className="inline-flex items-center gap-1 text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download</span>
                  </button>
                </div>
                <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                  <code>{SAMPLE_SNIPPETS.bibtex}</code>
                </pre>
              </div>

              <div className="p-3 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#181B20]">
                <div className="flex items-center justify-between mb-1.5 text-[11px]">
                  <span className="font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    RIS ({RIS_SAMPLE_FILENAME})
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadSampleFile('ris')}
                    className="inline-flex items-center gap-1 text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download</span>
                  </button>
                </div>
                <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                  <code>{SAMPLE_SNIPPETS.ris}</code>
                </pre>
              </div>
            </div>

            <p className="mt-4 pt-3 border-t border-[#E5E5E5] dark:border-[#232830] font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
              Limits: Max {limits.maxFileSizeMb} MB / file · up to {limits.maxRecords.toLocaleString()} records · Decodes LaTeX accents automatically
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
          <section className="flex-1 min-w-0 min-h-[460px] lg:min-h-0 flex flex-col bg-white dark:bg-[#141619]">
            <div className="min-h-9 px-2 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-x-2 gap-y-1 shrink-0">
              <div
                role="tablist"
                aria-label="Citation views"
                className="flex items-center gap-0.5 h-9 max-w-full overflow-x-auto no-scrollbar"
              >
                {(
                  [
                    [
                      'dc',
                      `DSpace Grid (${preview?.recordCount?.toLocaleString() ?? 0})`,
                      'Browse, search, year-filter, and double-click any cell to inline-edit DSpace Dublin Core records.',
                    ],
                    [
                      'marc',
                      `MARC21 Preview (${preview?.recordCount?.toLocaleString() ?? 0})`,
                      'Browse and search ALL references converted directly into MARC21 (.mrk) catalog records.',
                    ],
                    [
                      'qa',
                      `QA${qaIssueCount > 0 ? ` (${qaIssueCount})` : ''}`,
                      'DSpace pre-import quality validator: checks missing titles, authors, DOIs, abstracts, invalid years & retracted papers.',
                    ],
                    [
                      'duplicates',
                      `Duplicates (${preview?.duplicateCount ?? 0})`,
                      'Inspect grouped duplicate entries by DOI, Title + Year, or Title — keep richest, merge best fields, or selectively delete.',
                    ],
                    [
                      'columns',
                      `Columns (${includedColumnsCount}/${allOutputColumns.length})`,
                      'Choose output DSpace columns, add custom constant columns (e.g. Department), and bulk-fill blank cells.',
                    ],
                  ] as [CitationView, string, string][]
                ).map(([v, label, tip]) => (
                  <HoverTip key={v} side="bottom" className="h-full flex" text={tip}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeView === v}
                      onClick={() => handleSwitchView(v)}
                      className={`h-full px-2.5 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                        activeView === v
                          ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-white dark:bg-[#141619]'
                          : 'border-transparent text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  </HoverTip>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1 py-1 ml-auto shrink-0">
                <HoverTip side="bottom" text="Merge additional .bib or .ris reference files (e.g. Zotero + Mendeley) into this workspace.">
                  <button
                    type="button"
                    disabled={isMergingFiles}
                    onClick={() => addFilesInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#0F4C81]/60 dark:border-blue-500/60 bg-white dark:bg-[#20242B] text-[#0F4C81] dark:text-blue-300 hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B] cursor-pointer"
                  >
                    {isMergingFiles ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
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
                  text="Clear loaded citations, edits, deleted rows, and enrichment to start fresh."
                >
                  <button
                    type="button"
                    onClick={() => handleSelectFile(null)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-rose-200 dark:border-rose-900/70 bg-white dark:bg-[#20242B] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                </HoverTip>
              </div>
            </div>

            {mergedBreakdown.length > 1 && (
              <div className="px-3 py-1 border-b border-[#0F4C81]/25 dark:border-blue-500/30 bg-[#EEF4FA] dark:bg-[#16202C] flex flex-wrap items-center gap-2 text-[11px] text-[#0F4C81] dark:text-blue-200 shrink-0">
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Merged <strong>{mergedBreakdown.length} files</strong>:{' '}
                  {mergedBreakdown.map((b) => `${b.filename} (${b.records})`).join(' · ')}
                </span>
              </div>
            )}

            {liveFetchMeta && (
              <div className="px-3 py-1.5 border-b border-[#0F4C81]/25 dark:border-blue-500/30 bg-[#EEF4FA] dark:bg-[#16202C] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
                <span className="text-[#0F4C81] dark:text-blue-200 font-medium">
                  Loaded <strong>{liveFetchMeta.loadedCount.toLocaleString()}</strong>
                  {liveFetchMeta.totalAvailable > liveFetchMeta.loadedCount && (
                    <> of <strong>{liveFetchMeta.totalAvailable.toLocaleString()}</strong></>
                  )}{' '}
                  works for <strong>{liveFetchMeta.label}</strong>
                  {(liveFetchMeta.yearFrom || liveFetchMeta.yearTo) && (
                    <span className="font-mono ml-1 text-[11px]">
                      ({liveFetchMeta.yearFrom || '…'}–{liveFetchMeta.yearTo || '…'})
                    </span>
                  )}
                </span>
                {liveFetchMeta.hasMore && (
                  <HoverTip
                    side="bottom"
                    text="Fetches the next 200 publications from the server cursor and appends them to your active dataset."
                  >
                    <button
                      type="button"
                      disabled={isLoadingMoreLive}
                      onClick={handleLoadMoreLive}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium cursor-pointer"
                    >
                      {isLoadingMoreLive ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Globe className="h-3 w-3" />
                      )}
                      <span>{isLoadingMoreLive ? 'Loading next 200…' : 'Load Next +200'}</span>
                    </button>
                  </HoverTip>
                )}
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-hidden relative">
              {(isLoading || isMergingFiles) && (
                <div className="absolute inset-0 z-20 bg-white/75 dark:bg-[#141619]/75 flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81] dark:text-blue-400" />
                  <span>{isMergingFiles ? 'Merging citation files…' : 'Parsing citations…'}</span>
                </div>
              )}

              {error && (
                <div className="p-3 m-3 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      fetchPreview(
                        file,
                        maxAuthors,
                        collectionHandle,
                        deduplicate,
                        true,
                        pageOffset,
                        pageLimit,
                        searchQuery,
                        undefined,
                        dedupMatchBy,
                        dedupStrategy,
                      )
                    }
                    className="px-2 py-0.5 rounded border border-rose-400 text-[11px] font-medium cursor-pointer shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}

              {activeView === 'dc' && preview && (
                <div className="h-full flex flex-col">
                  <PaginationToolbar
                    offset={preview.offset ?? pageOffset}
                    limit={preview.limit ?? pageLimit}
                    totalCount={preview.recordCount}
                    filteredCount={preview.filteredCount ?? preview.recordCount}
                    exportFilteredCount={activeFilteredExportCount}
                    query={searchQuery}
                    placeholder="Filter title, author, DOI, journal, year…"
                    isLoading={isLoading}
                    onPageChange={handlePageChange}
                    onSearch={handleSearchChange}
                    yearFrom={yearFrom}
                    yearTo={yearTo}
                    onYearRangeChange={handleYearRangeChange}
                    onExportFiltered={() => handleExport(true)}
                    isExportingFiltered={isExporting}
                    exportFilteredLabel={`Export ${activeFilteredExportCount.toLocaleString()} ${activeFilteredExportCount === 1 ? 'Match' : 'Matches'}`}
                  />
                  <RowSelectionBar
                    selectedCount={selectedIndices.size}
                    deletedCount={deletedIndices.size}
                    totalCount={preview.recordCount}
                    editedCount={editedCellsCount}
                    onResetEdits={handleResetEdits}
                    onDeleteSelected={handleDeleteSelected}
                    onClearSelection={() => setSelectedIndices(new Set())}
                    onRestoreAll={handleRestoreAllDeleted}
                  />
                  <DublinCoreDataGrid
                    baseHeader={preview.header}
                    orderedHeader={allOutputColumns}
                    rows={preview.rows}
                    rowIndices={preview.rowIndices}
                    pageOffset={preview.offset ?? pageOffset}
                    collectionHandle={collectionHandle}
                    enrichedOverlay={enrichedOverlay}
                    customColumns={customColumns}
                    bulkFill={bulkFill}
                    cellEdits={cellEdits}
                    excludedColumns={excludedColumns}
                    deletedIndices={deletedIndices}
                    selectedIndices={selectedIndices}
                    retractedSet={retractedSet}
                    onToggleSelectRow={toggleSelectRow}
                    onSetPageSelection={(indices, selected) => {
                      setSelectedIndices((prev) => {
                        const next = new Set(prev);
                        for (const idx of indices) {
                          if (selected) next.add(idx);
                          else next.delete(idx);
                        }
                        return next;
                      });
                    }}
                    onToggleDeleteRow={toggleDeleteRow}
                    onEditCell={handleEditCell}
                  />
                </div>
              )}

              {activeView === 'marc' && preview && (
                <div className="h-full flex flex-col">
                  <PaginationToolbar
                    offset={preview.marcOffset ?? preview.offset ?? pageOffset}
                    limit={preview.marcLimit ?? preview.limit ?? pageLimit}
                    pageSizes={[25, 50, 100, 200]}
                    totalCount={preview.recordCount}
                    filteredCount={preview.marcFilteredCount ?? preview.filteredCount ?? preview.recordCount}
                    exportFilteredCount={activeFilteredExportCount}
                    query={searchQuery}
                    placeholder="Filter MARC preview by title, author, DOI…"
                    isLoading={isLoading}
                    onPageChange={handlePageChange}
                    onSearch={handleSearchChange}
                    yearFrom={yearFrom}
                    yearTo={yearTo}
                    onYearRangeChange={handleYearRangeChange}
                    onExportFiltered={() => handleExport(true)}
                    isExportingFiltered={isExporting}
                    exportFilteredLabel={`Export ${activeFilteredExportCount.toLocaleString()} ${activeFilteredExportCount === 1 ? 'Match' : 'Matches'}`}
                    rightSlot={
                      <button
                        type="button"
                        disabled={!preview.previewMrk}
                        onClick={async () => {
                          if (!preview.previewMrk) return;
                          const ok = await copyToClipboard(preview.previewMrk);
                          if (ok) {
                            setCopiedMrk(true);
                            setTimeout(() => setCopiedMrk(false), 1600);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] disabled:opacity-40 cursor-pointer"
                      >
                        {copiedMrk ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedMrk ? 'Copied' : 'Copy page'}</span>
                      </button>
                    }
                  />
                  <RowSelectionBar
                    selectedCount={selectedIndices.size}
                    deletedCount={deletedIndices.size}
                    totalCount={preview.recordCount}
                    editedCount={editedCellsCount}
                    onResetEdits={handleResetEdits}
                    onDeleteSelected={handleDeleteSelected}
                    onClearSelection={() => setSelectedIndices(new Set())}
                    onRestoreAll={handleRestoreAllDeleted}
                  />
                  <div className="flex-1 overflow-auto p-3 flex flex-col gap-3">
                    {preview.marcRecords && preview.marcRecords.length > 0 ? (
                      preview.marcRecords.map((rec) => {
                        const isDeleted = deletedIndices.has(rec.index);
                        const isSelected = selectedIndices.has(rec.index);
                        const isEnriched = Boolean(enrichedOverlay?.patches[rec.index]);
                        return (
                          <div
                            key={rec.index}
                            className={`rounded border ${
                              isDeleted
                                ? 'border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20 opacity-65'
                                : isSelected
                                  ? 'border-[#0F4C81] dark:border-blue-500 bg-[#F7FAFE] dark:bg-[#161F2C]'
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
                                  aria-label={`Select MARC record #${rec.index + 1}`}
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
                                {isEnriched && !isDeleted && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 font-mono text-[11px] text-emerald-700 dark:text-emerald-300 shrink-0">
                                    Enriched
                                  </span>
                                )}
                                {isDeleted && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 font-mono text-[11px] text-rose-700 dark:text-rose-300 shrink-0">
                                    Deleted
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleDeleteRow(rec.index)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer shrink-0 ${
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
                            <div className="p-2.5 overflow-x-auto">
                              <MarcSyntaxBlock text={rec.mrk} />
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <MarcSyntaxBlock text={preview.previewMrk} />
                    )}
                  </div>
                </div>
              )}

              {activeView === 'qa' && (
                <DublinCoreQaView
                  summary={preview?.qaSummary}
                  issues={preview?.qaIssues}
                  flaggedByKind={preview?.qaFlaggedByKind}
                  truncated={preview?.qaTruncated}
                  deletedIndices={deletedIndices}
                  onDeleteIndices={handleDeleteBatch}
                  onRestoreIndices={handleRestoreBatch}
                  onInspectRow={jumpToRowInGrid}
                  filename={file.name}
                />
              )}

              {activeView === 'duplicates' && (
                <DuplicatesInspectorView
                  groups={preview?.duplicateGroups || []}
                  totalDuplicates={preview?.duplicateCount ?? 0}
                  reasons={preview?.duplicateReasons || {}}
                  truncatedGroups={preview?.truncatedGroups}
                  matchBy={dedupMatchBy}
                  matchByOptions={CITATION_MATCH_BY_OPTIONS}
                  onChangeMatchBy={(next) =>
                    handleDeduplicateChange(deduplicate, next as DcDedupMatchBy, dedupStrategy)
                  }
                  strategy={dedupStrategy}
                  strategyOptions={DC_DEDUP_STRATEGY_OPTIONS}
                  onChangeStrategy={(next) =>
                    handleDeduplicateChange(deduplicate, dedupMatchBy, next as DcDedupStrategy)
                  }
                  isLoading={isLoading}
                  autoDedupActive={deduplicate}
                  onApplyAutoDedup={() =>
                    handleDeduplicateChange(!deduplicate, dedupMatchBy, dedupStrategy)
                  }
                  applyAutoLabel={
                    deduplicate
                      ? 'Auto-Dedup Active (Click to Undo)'
                      : dedupStrategy === 'merge'
                        ? 'Merge All Duplicates'
                        : 'Apply Auto-Dedup on Export'
                  }
                  deletedIndices={deletedIndices}
                  onDeleteIndices={handleDeleteBatch}
                  onRestoreIndices={handleRestoreBatch}
                  onKeepOnlyIndex={handleKeepOnlyIndex}
                  onInspectRecord={jumpToRowInGrid}
                  filename={file.name}
                />
              )}

              {activeView === 'columns' && (
                <DublinCoreColumnsView
                  idPrefix="citations"
                  allColumns={allOutputColumns}
                  excludedColumns={excludedColumns}
                  onChangeExcluded={setExcludedColumns}
                  hasCustomOrder={columnOrder.length > 0}
                  onReorderColumns={setColumnOrder}
                  onResetOrder={() => setColumnOrder([])}
                  customColumns={customColumns}
                  onChangeCustomColumns={(next) => {
                    const nextNames = new Set(next.map((c) => c.name));
                    const removedNames = customColumns
                      .map((c) => c.name)
                      .filter((name) => !nextNames.has(name));
                    let nextBulk = bulkFill;
                    let nextEdits = cellEdits;
                    if (removedNames.length > 0) {
                      const removedSet = new Set(removedNames);
                      nextBulk = { ...bulkFill };
                      for (const name of removedSet) delete nextBulk[name];
                      setBulkFill(nextBulk);
                      const cleanedEdits: DcCellEditsMap = {};
                      for (const [rowKey, rowMap] of Object.entries(cellEdits)) {
                        const filteredEntries = Object.entries(rowMap).filter(
                          ([col]) => !removedSet.has(col),
                        );
                        if (filteredEntries.length > 0) {
                          cleanedEdits[Number(rowKey)] = Object.fromEntries(filteredEntries);
                        }
                      }
                      nextEdits = cleanedEdits;
                      setCellEdits(nextEdits);
                      setExcludedColumns((prev) => {
                        const copy = new Set(prev);
                        for (const name of removedSet) copy.delete(name);
                        return copy;
                      });
                      setColumnOrder((prev) => prev.filter((c) => !removedSet.has(c)));
                    }
                    setCustomColumns(next);
                    if (file) {
                      fetchPreview(
                        file,
                        maxAuthors,
                        collectionHandle,
                        deduplicate,
                        true,
                        pageOffset,
                        pageLimit,
                        searchQuery,
                        undefined,
                        dedupMatchBy,
                        dedupStrategy,
                        { customColumns: next, bulkFill: nextBulk, cellEdits: nextEdits },
                      );
                    }
                  }}
                  bulkFill={bulkFill}
                  onChangeBulkFill={(next) => {
                    setBulkFill(next);
                    if (file) {
                      fetchPreview(
                        file,
                        maxAuthors,
                        collectionHandle,
                        deduplicate,
                        true,
                        pageOffset,
                        pageLimit,
                        searchQuery,
                        undefined,
                        dedupMatchBy,
                        dedupStrategy,
                        { bulkFill: next },
                      );
                    }
                  }}
                  filename={file.name}
                />
              )}
            </div>
          </section>

          <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col overflow-y-auto">
            <div className="h-9 px-3.5 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center text-xs font-semibold text-zinc-800 dark:text-zinc-200 shrink-0">
              Export Settings
            </div>

            <div className="p-3.5 flex flex-col gap-3.5 text-xs">
              <div>
                <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                  Output Target
                </div>
                <div className="flex flex-col gap-1">
                  {(
                    [
                      [
                        'dspace-csv',
                        'DSpace Dublin Core CSV',
                        '.csv',
                        'Exports a DSpace 5–8 batch metadata CSV with || multi-value delimiters and your Collection Handle.',
                      ],
                      [
                        'dspace-xlsx',
                        'DSpace Dublin Core Excel',
                        '.xlsx',
                        'Exports a formatted Excel workbook with text-locked cells (preserves DOIs, ISSNs & years cleanly for NAAC/NIRF).',
                      ],
                      [
                        'mrc',
                        'MARC21 Binary (ISO 2709)',
                        '.mrc',
                        'Exports standard binary MARC21 (.mrc) ready to stage & import into Koha, Alma, or Symphony.',
                      ],
                      [
                        'mrk',
                        'MARC21 Breaker Text',
                        '.mrk',
                        'Exports human-readable MarcEdit .mrk text that you can review or open in MARC21 Workbench.',
                      ],
                      [
                        'marcxml',
                        'MARCXML (LoC slim)',
                        '.xml',
                        'Exports Library of Congress MARCXML (.xml) for XML workflows and repository ingest.',
                      ],
                    ] as [ExportTarget, string, string, string][]
                  ).map(([val, label, ext, tip]) => (
                    <HoverTip key={val} side="left" block heading={`${label} (${ext})`} text={tip}>
                      <button
                        type="button"
                        onClick={() => handleTargetChange(val)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded border text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C81] dark:focus-visible:ring-blue-400 ${
                          target === val
                            ? 'border-[#0F4C81] dark:border-blue-500 bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-200 font-semibold'
                            : 'border-[#D8D8D8] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-800 dark:text-zinc-200'
                        }`}
                      >
                        <span>{label}</span>
                        <span className="font-mono text-[11px] text-zinc-500">{ext}</span>
                      </button>
                    </HoverTip>
                  ))}
                </div>
                {target === 'dspace-xlsx' && activeCountForExport > limits.maxXlsxRecords && (
                  <div className="mt-1.5 p-2 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>
                      Excel export caps at {limits.maxXlsxRecords.toLocaleString()} rows. Switch to DSpace CSV or apply a year/search filter.
                    </span>
                  </div>
                )}
              </div>

              {(preview?.duplicateCount ?? 0) > 0 && (
                <div className="w-full p-2.5 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] text-amber-900 dark:text-amber-200">
                    <span className="font-semibold">
                      {preview?.duplicateCount} duplicate{preview?.duplicateCount === 1 ? '' : 's'} found
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveView('duplicates')}
                      className="font-medium underline cursor-pointer"
                    >
                      Inspect &amp; Resolve
                    </button>
                  </div>
                  <label className="flex items-center gap-1.5 text-[11px] text-amber-900 dark:text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deduplicate}
                      onChange={(e) => handleDeduplicateChange(e.target.checked)}
                      className="accent-[#0F4C81]"
                    />
                    <span>Auto-remove / merge duplicates</span>
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <select
                      aria-label="Citation duplicate match criterion"
                      value={dedupMatchBy}
                      onChange={(e) =>
                        handleDeduplicateChange(deduplicate, e.target.value as DcDedupMatchBy, dedupStrategy)
                      }
                      className="px-1.5 py-1 rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#141619] text-zinc-800 dark:text-zinc-200"
                    >
                      {CITATION_MATCH_BY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Citation duplicate strategy"
                      value={dedupStrategy}
                      onChange={(e) =>
                        handleDeduplicateChange(deduplicate, dedupMatchBy, e.target.value as DcDedupStrategy)
                      }
                      className="px-1.5 py-1 rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#141619] text-zinc-800 dark:text-zinc-200"
                    >
                      {DC_DEDUP_STRATEGY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {(target === 'dspace-csv' || target === 'dspace-xlsx') && (
                <>
                  <HoverTip
                    side="left"
                    block
                    heading="DSpace Collection Handle (Optional)"
                    text="Optionally paste your DSpace target collection handle (e.g. 123456789/42). Leave blank if you prefer to assign the collection later inside DSpace."
                  >
                    <div className="w-full">
                      <label htmlFor="cit-handle" className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                        DSpace Collection Handle <span className="text-zinc-400 font-normal">(optional)</span>
                      </label>
                      <input
                        id="cit-handle"
                        type="text"
                        value={collectionHandle}
                        onChange={(e) => handleHandleChange(e.target.value)}
                        placeholder="e.g. 123456789/42 (optional)"
                        className="w-full rounded border border-[#CECECE] dark:border-[#323842] focus:border-[#0F4C81] bg-white dark:bg-[#141619] px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none"
                      />
                    </div>
                  </HoverTip>

                  <HoverTip
                    side="left"
                    block
                    heading="Max Authors per Record"
                    text="Limits how many authors are written into dc.contributor.author per citation. Select 'All' to include every author."
                  >
                    <div className="w-full">
                      <span className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">Max Authors</span>
                      <div className="grid grid-cols-5 rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5">
                        {[5, 10, 20, 50, 0].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => {
                              if (
                                n !== maxAuthors &&
                                enrichedOverlayRef.current &&
                                Object.keys(enrichedOverlayRef.current.patches).length > 0 &&
                                !window.confirm(
                                  'Changing Max Authors resets Open APIs enrichment patches. Continue?',
                                )
                              ) {
                                return;
                              }
                              setMaxAuthors(n);
                              setPageOffset(0);
                              enrichedOverlayRef.current = null;
                              setEnrichedOverlay(null);
                              setRetractedIndices([]);
                              if (file) {
                                fetchPreview(
                                  file,
                                  n,
                                  collectionHandle,
                                  deduplicate,
                                  true,
                                  0,
                                  pageLimit,
                                  searchQuery,
                                  null,
                                  dedupMatchBy,
                                  dedupStrategy,
                                  { retractedIndices: [] },
                                );
                              }
                            }}
                            className={`rounded py-1 text-xs font-mono cursor-pointer ${
                              maxAuthors === n
                                ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                                : 'text-zinc-600 dark:text-zinc-400'
                            }`}
                          >
                            {n === 0 ? 'All' : n}
                          </button>
                        ))}
                      </div>
                    </div>
                  </HoverTip>

                  {target === 'dspace-csv' && (
                    <CsvEncodingPicker
                      idPrefix="cit"
                      value={csvEncoding}
                      onChange={setCsvEncoding}
                      recommendedId="utf8"
                      recommendedContext="DSpace"
                    />
                  )}
                </>
              )}

              <ScholarlyEnrichPanel
                key={`${file.name}-${file.size}-${file.lastModified}-${maxAuthors}-${deduplicate ? `${dedupMatchBy}-${dedupStrategy}` : 'raw'}`}
                module="citations"
                file={file}
                totalRows={preview?.recordCount ?? 0}
                getSessionId={() => sessionIdRef.current}
                onSessionExpired={() => {
                  sessionIdRef.current = null;
                }}
                collectionHandle={collectionHandle}
                maxAuthors={maxAuthors}
                deduplicate={deduplicate}
                dedupMatchBy={dedupMatchBy}
                dedupStrategy={dedupStrategy}
                csvEncoding={csvEncoding}
                deletedIndices={Array.from(deletedIndices)}
                customColumns={customColumns}
                bulkFill={bulkFill}
                cellEdits={cellEdits}
                onRetractedChange={(rows) => {
                  const merged = Array.from(new Set([...liveRetractedRef.current, ...rows]));
                  setRetractedIndices(merged);
                }}
                onDeleteRetracted={(rows) => {
                  handleDeleteBatch(rows);
                  setSuccess(
                    `Marked ${rows.length} retracted ${rows.length === 1 ? 'paper' : 'papers'} deleted — excluded from export.`,
                  );
                }}
                onEnrichedPatches={(header, patches, retractedRows) => {
                  const nextOverlay =
                    header.length > 0 && Object.keys(patches).length > 0
                      ? { header, patches }
                      : null;
                  const mergedRetracted = Array.from(
                    new Set([...liveRetractedRef.current, ...retractedRows]),
                  );
                  enrichedOverlayRef.current = nextOverlay;
                  setEnrichedOverlay(nextOverlay);
                  setRetractedIndices(mergedRetracted);
                  extraPreviewRef.current.retractedIndices = mergedRetracted;
                  // Sync MARC21 Preview & QA immediately so enriched 520/650/024/506/540/856 appear live
                  if (file) {
                    fetchPreview(
                      file,
                      maxAuthors,
                      collectionHandle,
                      deduplicate,
                      true,
                      pageOffset,
                      pageLimit,
                      searchQuery,
                      nextOverlay,
                      dedupMatchBy,
                      dedupStrategy,
                      { retractedIndices: mergedRetracted },
                    );
                  }
                }}
              />

              <button
                type="button"
                onClick={() => handleExport(false)}
                disabled={isExporting || (preview !== null && deletedIndices.size >= preview.recordCount)}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium text-xs cursor-pointer"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Exporting…</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      {target === 'dspace-csv'
                        ? hasEnrichedActive
                          ? 'Export Enriched DSpace CSV'
                          : 'Export DSpace CSV'
                        : target === 'dspace-xlsx'
                          ? hasEnrichedActive
                            ? 'Export Enriched DSpace Excel (.xlsx)'
                            : 'Export DSpace Excel (.xlsx)'
                          : target === 'mrc'
                            ? hasEnrichedActive
                              ? 'Export Enriched MARC21 (.mrc)'
                              : 'Export MARC21 (.mrc)'
                            : target === 'mrk'
                              ? hasEnrichedActive
                                ? 'Export Enriched MARC Breaker (.mrk)'
                                : 'Export MARC Breaker (.mrk)'
                              : hasEnrichedActive
                                ? 'Export Enriched MARCXML (.xml)'
                                : 'Export MARCXML (.xml)'}
                    </span>
                  </>
                )}
              </button>

              {onOpenInMarcWorkbench && (
                <HoverTip
                  side="left"
                  block
                  heading="Advanced MARC21 Editing"
                  text="Converts your active records (including Open APIs enrichment & deletions) into MARC21 (.mrk) and opens them directly inside MARC21 Workbench for Breaker editing, Koha 952 holdings, Task Presets, and QA validation."
                >
                  <button
                    type="button"
                    onClick={handleOpenInWorkbench}
                    disabled={
                      isOpeningWorkbench ||
                      (preview !== null && deletedIndices.size >= preview.recordCount)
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

              {target === 'dspace-csv' && (
                <div className="pt-3 border-t border-[#E5E5E5] dark:border-[#262B33]">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-semibold text-[11px] text-zinc-700 dark:text-zinc-300">
                      DSpace CLI Import
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCli}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-600 dark:text-zinc-300 cursor-pointer"
                    >
                      {copiedCli ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedCli ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-800 dark:text-zinc-200 overflow-x-auto">
                    <code>{cliCommand}</code>
                  </pre>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      <footer className="min-h-7 py-1 pb-safe px-3 border-t border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0 tabular-nums">
        <div className="flex items-center gap-3 truncate">
          <span className="truncate">{file ? `${file.name} (${formatFileSize(file.size)})` : 'No file open'}</span>
          {preview && (
            <>
              <span>·</span>
              <span className="uppercase">{preview.detectedFormat}</span>
              <span>·</span>
              {deletedIndices.size > 0 ? (
                <span className="text-rose-700 dark:text-rose-400">
                  {activeCountForExport.toLocaleString()}/{preview.recordCount.toLocaleString()} active ({deletedIndices.size.toLocaleString()} deleted)
                </span>
              ) : (
                <span>
                  {preview.recordCount.toLocaleString()}{' '}
                  {preview.recordCount === 1 ? 'record' : 'records'}
                </span>
              )}
              {editedCellsCount > 0 && (
                <>
                  <span>·</span>
                  <span className="text-[#0F4C81] dark:text-blue-300">{editedCellsCount} edited</span>
                </>
              )}
            </>
          )}
        </div>
        <span className="hidden sm:inline shrink-0">
          {target === 'dspace-csv'
            ? `DSpace CSV · ${getCsvEncodingMeta(csvEncoding).shortLabel}`
            : target === 'dspace-xlsx'
              ? 'DSpace Excel (.xlsx)'
              : target === 'mrc'
                ? 'MARC21 (.mrc)'
                : target === 'mrk'
                  ? 'MARC Breaker (.mrk)'
                  : 'MARCXML (.xml)'}
        </span>
      </footer>
    </div>
  );
}
