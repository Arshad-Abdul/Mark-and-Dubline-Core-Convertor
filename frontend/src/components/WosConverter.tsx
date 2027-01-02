import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  Loader2,
  Plus,
  X,
} from 'lucide-react';
import {
  apiUrl,
  deleteUploadSession,
  exportDcAsMarcApi,
  exportEnrichedDublinCoreApi,
  mergeModuleFilesApi,
  readErrorMessage,
} from '../api';
import CsvEncodingPicker from './CsvEncodingPicker';
import ScholarlyEnrichPanel from './ScholarlyEnrichPanel';
import HoverTip from './HoverTip';
import PaginationToolbar from './PaginationToolbar';
import RowSelectionBar from './RowSelectionBar';
import DuplicatesInspectorView from './DuplicatesInspectorView';
import DublinCoreDataGrid from './DublinCoreDataGrid';
import DublinCoreQaView from './DublinCoreQaView';
import DublinCoreColumnsView from './DublinCoreColumnsView';
import { DC_DEDUP_STRATEGY_OPTIONS, WOS_MATCH_BY_OPTIONS } from '../constants/dedupOptions';
import {
  DEFAULT_SERVER_LIMITS,
  getCsvEncodingMeta,
  validateFilesAgainstLimits,
} from '../constants/csvEncoding';
import {
  createSampleFile,
  downloadSampleFile,
  SAMPLE_SNIPPETS,
  WOS_SAMPLE_FILENAME,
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

interface ConvertState {
  status: 'idle' | 'converting' | 'done' | 'error';
  message: string;
  recordCount: number;
}

interface PreviewData {
  sessionId?: string;
  recordCount: number;
  originalRecordCount?: number;
  filteredCount?: number;
  activeFilteredCount?: number;
  offset?: number;
  limit?: number;
  rowIndices?: number[];
  duplicateCount?: number;
  duplicates?: DublinCoreDuplicate[];
  duplicateReasons?: Record<string, number>;
  duplicateGroups?: DuplicateGroup[];
  truncatedGroups?: boolean;
  truncatedAuthorCount?: number;
  detectedColumns: string[];
  qaSummary?: DcQaSummary;
  qaIssues?: DcQaIssue[];
  qaFlaggedByKind?: Record<string, number[]>;
  qaTruncated?: boolean;
  header: string[];
  rows: string[][];
  previewCount: number;
}

interface WosConverterProps {
  onRecordHistory: (entry: HistoryEntry) => void;
  limits?: ServerLimits;
  onOpenInMarcWorkbench?: (file: File, sourceLabel: string) => void;
}

type WosView = 'preview' | 'qa' | 'duplicates' | 'columns' | 'crosswalk';

const HANDLE_STORAGE_KEY = 'dspace-collection-handle';

const DC_ELEMENTS = [
  { key: 'dc.title',                  tag: 'TI',      label: 'Article title',             format: 'Plain text' },
  { key: 'dc.contributor.author',     tag: 'AF / AU', label: 'Authors (or book editors)', format: 'Name 1||Name 2' },
  { key: 'dc.source',                 tag: 'SO / VL', label: 'Journal citation',          format: 'Journal, vol. X, no. Y, pp. 1–12' },
  { key: 'dc.identifier.issn',        tag: 'SN / EI', label: 'ISSN & eISSN combined',     format: '0000-0000||1111-1111' },
  { key: 'dc.identifier.doi',         tag: 'DI',      label: 'DOI (bare identifier)',     format: '10.xxxx/xxxxx' },
  { key: 'dc.identifier.wos',         tag: 'UT',      label: 'WoS accession number',      format: 'WOS:...' },
  { key: 'dc.date.issued',            tag: 'PY / PD', label: 'Publication year',          format: 'YYYY' },
  { key: 'dc.type',                   tag: 'DT',      label: 'Document type',             format: 'Article, Review' },
  { key: 'dc.subject',                tag: 'DE / ID', label: 'Author & Keywords Plus',    format: 'Term 1||Term 2' },
  { key: 'dc.publisher',              tag: 'PU',      label: 'Publisher',                 format: 'Publisher name' },
  { key: 'dc.language.iso',           tag: 'LA',      label: 'Language (ISO 639-1)',      format: 'en, fr, de' },
  { key: 'dc.rights',                 tag: 'OA',      label: 'Open access designation',   format: 'Source value' },
  { key: 'dc.description.abstract',   tag: 'AB / FU', label: 'Abstract, conf. & funding', format: 'Single-line (pipe-joined)' },
  { key: 'dc.description.provenance', tag: 'Fixed',   label: 'Source provenance',         format: 'Web of Science' },
];

const WOS_MAPPED_COLUMNS = new Set([
  'article title', 'title', 'ti', 'document title',
  'author full names', 'authors', 'af', 'au', 'book editors', 'editors', 'ed',
  'author keywords', 'de', 'keywords plus', 'id', 'keywords',
  'source title', 'source', 'so', 'volume', 'vl', 'issue', 'is',
  'beginning page', 'page start', 'bp', 'start page',
  'ending page', 'page end', 'ep', 'end page',
  'article number', 'art. no.', 'ar',
  'abstract', 'ab', 'conference title', 'conference name', 'ct',
  'conference date', 'cd', 'conference location', 'cl', 'conference sponsor', 'ho',
  'funding orgs', 'fu', 'funding text', 'fx',
  'publication year', 'year', 'py', 'publication date', 'pd', 'early access date', 'ea',
  'doi', 'di', 'doi link', 'ut (unique wos id)', 'accession number', 'ut',
  'publisher', 'pu', 'document type', 'dt',
  'issn', 'sn', 'eissn', 'ei', 'language', 'la',
  'open access designations', 'open access', 'oa',
]);

function loadSavedHandle(): string {
  try {
    return localStorage.getItem(HANDLE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

interface PreviewFetchOverrides {
  file?: File | null;
  maxAuthors?: number;
  wosIdField?: 'dc.identifier.wos' | 'dc.identifier.other';
  collectionHandle?: string;
  deduplicate?: boolean;
  dedupMatchBy?: DcDedupMatchBy;
  dedupStrategy?: DcDedupStrategy;
  offset?: number;
  limit?: number;
  query?: string;
  yearFrom?: string;
  yearTo?: string;
  customColumns?: DcCustomColumn[];
  bulkFill?: DcBulkFillMap;
  cellEdits?: DcCellEditsMap;
  deletedIndices?: Set<number>;
  retractedIndices?: number[];
  enrichedOverlay?: { header: string[]; patches: Record<number, string[]> } | null;
  useCachedSession?: boolean;
  preCachedSessionId?: string | null;
}

export default function WosConverter({
  onRecordHistory,
  limits = DEFAULT_SERVER_LIMITS,
  onOpenInMarcWorkbench,
}: WosConverterProps) {
  const [file, setFile] = useState<File | null>(null);
  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [mergedBreakdown, setMergedBreakdown] = useState<Array<{ filename: string; records: number }>>([]);
  const [isMergingFiles, setIsMergingFiles] = useState(false);

  const [maxAuthors, setMaxAuthors] = useState<number>(20);
  const [collectionHandle, setCollectionHandle] = useState<string>(loadSavedHandle);
  const [wosIdField, setWosIdField] = useState<'dc.identifier.wos' | 'dc.identifier.other'>(
    'dc.identifier.wos',
  );
  const [outputFormat, setOutputFormat] = useState<'csv' | 'xlsx'>('csv');
  const [csvEncoding, setCsvEncoding] = useState<CsvEncoding>('utf8');
  const [deduplicate, setDeduplicate] = useState<boolean>(false);
  const [dedupMatchBy, setDedupMatchBy] = useState<DcDedupMatchBy>('smart');
  const [dedupStrategy, setDedupStrategy] = useState<DcDedupStrategy>('richest');
  const [activeView, setActiveView] = useState<WosView>('preview');
  const [copiedCli, setCopiedCli] = useState(false);
  const [lastExportedCsvName, setLastExportedCsvName] = useState<string | null>(null);

  const [preview, setPreview] = useState<PreviewData | null>(null);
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
  const [deletedIndices, setDeletedIndices] = useState<Set<number>>(new Set());
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());

  const [customColumns, setCustomColumns] = useState<DcCustomColumn[]>([]);
  const [bulkFill, setBulkFill] = useState<DcBulkFillMap>({});
  const [cellEdits, setCellEdits] = useState<DcCellEditsMap>({});
  const [excludedColumns, setExcludedColumns] = useState<Set<string>>(new Set());
  const [columnOrder, setColumnOrder] = useState<string[]>([]);

  const [isOpeningWorkbench, setIsOpeningWorkbench] = useState(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [state, setState] = useState<ConvertState>({
    status: 'idle',
    message: '',
    recordCount: 0,
  });

  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addFilesInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  const latestRef = useRef({
    file,
    maxAuthors,
    wosIdField,
    collectionHandle,
    deduplicate,
    dedupMatchBy,
    dedupStrategy,
    pageOffset,
    pageLimit,
    searchQuery,
    yearFrom,
    yearTo,
    customColumns,
    bulkFill,
    cellEdits,
    deletedIndices,
    retractedIndices,
    enrichedOverlay,
  });
  useEffect(() => {
    latestRef.current = {
      file,
      maxAuthors,
      wosIdField,
      collectionHandle,
      deduplicate,
      dedupMatchBy,
      dedupStrategy,
      pageOffset,
      pageLimit,
      searchQuery,
      yearFrom,
      yearTo,
      customColumns,
      bulkFill,
      cellEdits,
      deletedIndices,
      retractedIndices,
      enrichedOverlay,
    };
  });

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

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const fetchPreview = useCallback((overrides: PreviewFetchOverrides = {}) => {
    const cur = latestRef.current;
    const targetFile = overrides.file !== undefined ? overrides.file : cur.file;
    abortRef.current?.abort();
    if (!targetFile) {
      if (sessionIdRef.current) {
        deleteUploadSession(sessionIdRef.current);
        sessionIdRef.current = null;
      }
      setPreview(null);
      setPreviewError(null);
      setIsPreviewLoading(false);
      return;
    }

    const effMaxAuthors = overrides.maxAuthors ?? cur.maxAuthors;
    const effWosId = overrides.wosIdField ?? cur.wosIdField;
    const effHandle = overrides.collectionHandle ?? cur.collectionHandle;
    const effDedup = overrides.deduplicate ?? cur.deduplicate;
    const effMatch = overrides.dedupMatchBy ?? cur.dedupMatchBy;
    const effStrat = overrides.dedupStrategy ?? cur.dedupStrategy;
    const effOffset = overrides.offset ?? cur.pageOffset;
    const effLimit = overrides.limit ?? cur.pageLimit;
    const effQuery = overrides.query ?? cur.searchQuery;
    const effYearFrom = overrides.yearFrom ?? cur.yearFrom;
    const effYearTo = overrides.yearTo ?? cur.yearTo;
    const effCustom = overrides.customColumns ?? cur.customColumns;
    const effBulk = overrides.bulkFill ?? cur.bulkFill;
    const effEdits = overrides.cellEdits ?? cur.cellEdits;
    const effDeleted = overrides.deletedIndices ?? cur.deletedIndices;
    const effRetracted = overrides.retractedIndices ?? cur.retractedIndices;
    const effOverlay =
      overrides.enrichedOverlay !== undefined ? overrides.enrichedOverlay : cur.enrichedOverlay;
    const useCachedSession = overrides.useCachedSession ?? true;

    const controller = new AbortController();
    abortRef.current = controller;
    setIsPreviewLoading(true);
    setPreviewError(null);

    const send = (sid: string | null) => {
      const form = new FormData();
      if (sid) form.append('sessionId', sid);
      else form.append('file', targetFile);
      form.append('maxAuthors', String(effMaxAuthors));
      form.append('wosIdField', effWosId);
      form.append('collectionHandle', effHandle.trim());
      form.append('deduplicate', String(effDedup));
      form.append('dedupMatchBy', effMatch);
      form.append('dedupStrategy', effStrat);
      form.append('offset', String(effOffset));
      form.append('limit', String(effLimit));
      if (effQuery.trim()) form.append('query', effQuery.trim());
      if (effYearFrom.trim()) form.append('yearFrom', effYearFrom.trim());
      if (effYearTo.trim()) form.append('yearTo', effYearTo.trim());
      if (effCustom.length > 0) form.append('customColumns', JSON.stringify(effCustom));
      if (Object.keys(effBulk).length > 0) form.append('bulkFill', JSON.stringify(effBulk));
      if (Object.keys(effEdits).length > 0) form.append('cellEdits', JSON.stringify(effEdits));
      if (effDeleted.size > 0) form.append('deletedIndices', JSON.stringify(Array.from(effDeleted)));
      if (effRetracted.length > 0) form.append('retractedIndices', JSON.stringify(effRetracted));
      if (
        effOverlay &&
        effOverlay.header.length > 0 &&
        Object.keys(effOverlay.patches).length > 0
      ) {
        form.append('enrichedHeader', JSON.stringify(effOverlay.header));
        form.append('patches', JSON.stringify(effOverlay.patches));
      }
      return fetch(apiUrl('/api/wos-to-dc/preview'), {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
    };

    const initialSid =
      overrides.preCachedSessionId !== undefined
        ? overrides.preCachedSessionId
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
        return res.json() as Promise<PreviewData>;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.sessionId) sessionIdRef.current = data.sessionId;
        setPreview(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          if (!useCachedSession) setPreview(null);
          setState((prev) =>
            prev.status === 'done' ? { status: 'idle', message: '', recordCount: 0 } : prev,
          );
          setPreviewError(err instanceof Error ? err.message : 'Unable to read Web of Science file.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsPreviewLoading(false);
      });
  }, []);

  const loadResolvedFile = useCallback(
    (
      next: File | null,
      nextSources: File[] = [],
      breakdown: Array<{ filename: string; records: number }> = [],
      preCachedSessionId: string | null = null,
    ) => {
      if (sessionIdRef.current && sessionIdRef.current !== preCachedSessionId) {
        deleteUploadSession(sessionIdRef.current);
      }
      sessionIdRef.current = preCachedSessionId;
      setFile(next);
      setSourceFiles(nextSources);
      setMergedBreakdown(breakdown);
      setPreviewError(null);
      setDeduplicate(false);
      setDedupMatchBy('smart');
      setDedupStrategy('richest');
      setPageOffset(0);
      setSearchQuery('');
      setYearFrom('');
      setYearTo('');
      setEnrichedOverlay(null);
      setRetractedIndices([]);
      setDeletedIndices(new Set());
      setSelectedIndices(new Set());
      setCustomColumns([]);
      setBulkFill({});
      setCellEdits({});
      setExcludedColumns(new Set());
      setColumnOrder([]);
      setLastExportedCsvName(null);
      setState({ status: 'idle', message: '', recordCount: 0 });
      setActiveView('preview');
      fetchPreview({
        file: next,
        deduplicate: false,
        dedupMatchBy: 'smart',
        dedupStrategy: 'richest',
        offset: 0,
        query: '',
        yearFrom: '',
        yearTo: '',
        customColumns: [],
        bulkFill: {},
        cellEdits: {},
        deletedIndices: new Set(),
        retractedIndices: [],
        enrichedOverlay: null,
        useCachedSession: Boolean(preCachedSessionId),
        preCachedSessionId,
      });
    },
    [fetchPreview],
  );

  const handleSelectFile = useCallback(
    (next: File | null) => {
      if (!next && file) {
        const hasPendingWork =
          deletedIndices.size > 0 ||
          Object.keys(cellEdits).length > 0 ||
          Object.keys(bulkFill).length > 0 ||
          customColumns.length > 0 ||
          Boolean(enrichedOverlay && Object.keys(enrichedOverlay.patches).length > 0);
        if (
          hasPendingWork &&
          !window.confirm(
            'Clear loaded Web of Science file along with your edits, deleted rows, and Open APIs enrichment?',
          )
        ) {
          return;
        }
      }
      if (next) {
        const limitErr = validateFilesAgainstLimits([next], limits);
        if (limitErr) {
          setPreviewError(limitErr);
          return;
        }
      }
      loadResolvedFile(next, next ? [next] : [], []);
    },
    [bulkFill, cellEdits, customColumns.length, deletedIndices.size, enrichedOverlay, file, limits, loadResolvedFile],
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
        setPreviewError(limitErr);
        return;
      }
      setIsMergingFiles(true);
      setPreviewError(null);
      try {
        const merged = await mergeModuleFilesApi('wos', combined);
        loadResolvedFile(merged.file, combined, merged.perFile, merged.sessionId || null);
        setState({
          status: 'done',
          message: `Merged ${merged.fileCount} Web of Science files (${merged.recordCount.toLocaleString()} total rows). Check Duplicates tab to clean cross-file overlaps.`,
          recordCount: merged.recordCount,
        });
      } catch (err) {
        setPreviewError(err instanceof Error ? err.message : 'Failed to merge Web of Science files.');
      } finally {
        setIsMergingFiles(false);
      }
    },
    [file, handleSelectFile, hasPendingWork, limits, loadResolvedFile, sourceFiles],
  );

  const handleMaxAuthorsChange = (n: number) => {
    if (
      n !== maxAuthors &&
      enrichedOverlay &&
      Object.keys(enrichedOverlay.patches).length > 0 &&
      !window.confirm('Changing Max Authors resets Open APIs enrichment patches. Continue?')
    ) {
      return;
    }
    setMaxAuthors(n);
    setPageOffset(0);
    setEnrichedOverlay(null);
    setRetractedIndices([]);
    if (file) {
      fetchPreview({
        maxAuthors: n,
        offset: 0,
        enrichedOverlay: null,
        retractedIndices: [],
      });
    }
  };

  const handleWosIdFieldChange = (val: 'dc.identifier.wos' | 'dc.identifier.other') => {
    if (val === wosIdField) return;
    if (
      enrichedOverlay &&
      Object.keys(enrichedOverlay.patches).length > 0 &&
      !window.confirm('Changing Accession Field resets Open APIs enrichment patches. Continue?')
    ) {
      return;
    }
    const oldField = wosIdField;
    // Migrate column-keyed state from old accession column name to new column name
    let nextBulk = bulkFill;
    if (Object.prototype.hasOwnProperty.call(bulkFill, oldField)) {
      nextBulk = { ...bulkFill };
      nextBulk[val] = nextBulk[oldField];
      delete nextBulk[oldField];
      setBulkFill(nextBulk);
    }
    const nextEdits: DcCellEditsMap = {};
    let editsChanged = false;
    for (const [rowKey, rowMap] of Object.entries(cellEdits)) {
      if (Object.prototype.hasOwnProperty.call(rowMap, oldField)) {
        const renamed = { ...rowMap, [val]: rowMap[oldField] };
        delete renamed[oldField];
        nextEdits[Number(rowKey)] = renamed;
        editsChanged = true;
      } else {
        nextEdits[Number(rowKey)] = rowMap;
      }
    }
    if (editsChanged) setCellEdits(nextEdits);
    if (excludedColumns.has(oldField)) {
      setExcludedColumns((prev) => {
        const copy = new Set(prev);
        copy.delete(oldField);
        copy.add(val);
        return copy;
      });
    }
    if (columnOrder.includes(oldField)) {
      setColumnOrder((prev) => prev.map((c) => (c === oldField ? val : c)));
    }
    setWosIdField(val);
    setEnrichedOverlay(null);
    setRetractedIndices([]);
    if (file) {
      fetchPreview({
        wosIdField: val,
        bulkFill: nextBulk,
        cellEdits: editsChanged ? nextEdits : cellEdits,
        enrichedOverlay: null,
        retractedIndices: [],
      });
    }
  };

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
        fetchPreview({
          deduplicate: checked,
          dedupMatchBy: nextMatchBy,
          dedupStrategy: nextStrategy,
        });
      }
      return;
    }

    const hasDedupAffectedWork =
      deletedIndices.size > 0 ||
      Object.keys(cellEdits).length > 0 ||
      Boolean(enrichedOverlay && Object.keys(enrichedOverlay.patches).length > 0);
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
    setEnrichedOverlay(null);
    setRetractedIndices([]);
    setDeletedIndices(new Set());
    setSelectedIndices(new Set());
    setCellEdits({});
    if (file) {
      fetchPreview({
        deduplicate: checked,
        dedupMatchBy: nextMatchBy,
        dedupStrategy: nextStrategy,
        offset: 0,
        deletedIndices: new Set(),
        retractedIndices: [],
        enrichedOverlay: null,
        cellEdits: {},
      });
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
    if (file) fetchPreview({ deletedIndices: next });
  };

  const handleRestoreBatch = (indices: number[]) => {
    if (indices.length === 0) return;
    const next = new Set(deletedIndices);
    for (const idx of indices) next.delete(idx);
    setDeletedIndices(next);
    if (file) fetchPreview({ deletedIndices: next });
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
    if (file) fetchPreview({ deletedIndices: next });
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
    if (file) fetchPreview({ deletedIndices: next });
  };

  const handleDeleteSelected = () => {
    if (selectedIndices.size === 0) return;
    handleDeleteBatch(Array.from(selectedIndices));
  };

  const handleResetEdits = () => {
    setCellEdits({});
    if (file) fetchPreview({ cellEdits: {} });
  };

  const handleRestoreAllDeleted = () => {
    const empty = new Set<number>();
    setDeletedIndices(empty);
    if (file) fetchPreview({ deletedIndices: empty });
  };

  const handleEditCell = (rowIdx: number, colName: string, nextValue: string) => {
    const nextEdits: DcCellEditsMap = {
      ...cellEdits,
      [rowIdx]: { ...(cellEdits[rowIdx] || {}), [colName]: nextValue },
    };
    setCellEdits(nextEdits);
    if (file) fetchPreview({ cellEdits: nextEdits });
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
      setActiveView('preview');
      if (file) {
        fetchPreview({ offset: nextOffset, query: '', yearFrom: '', yearTo: '' });
      }
    },
    [fetchPreview, file, pageLimit],
  );

  const handleSwitchView = (v: WosView) => {
    setActiveView(v);
    if (v === 'qa' && file) {
      fetchPreview({});
    }
  };

  const handleOpenInWorkbench = async () => {
    if (!file || !onOpenInMarcWorkbench) return;
    setIsOpeningWorkbench(true);
    setState({ status: 'idle', message: '', recordCount: 0 });
    try {
      const res = await exportDcAsMarcApi({
        module: 'wos',
        file,
        sessionId: sessionIdRef.current,
        collectionHandle,
        maxAuthors,
        deduplicate,
        dedupMatchBy,
        dedupStrategy,
        wosIdField,
        enrichedHeader: enrichedOverlay?.header,
        patches: enrichedOverlay?.patches,
        deletedIndices: Array.from(deletedIndices),
        customColumns,
        bulkFill,
        cellEdits,
        outputFormat: 'mrk',
        onSessionExpired: () => {
          sessionIdRef.current = null;
        },
      });
      const mrkFile = new File([res.blob], res.filename, {
        type: 'text/plain;charset=utf-8',
      });
      onOpenInMarcWorkbench(mrkFile, 'WoS → Dublin Core');
    } catch (err) {
      setState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Failed to open in MARC21 Workbench.',
        recordCount: 0,
      });
    } finally {
      setIsOpeningWorkbench(false);
    }
  };

  const handlePageChange = useCallback(
    (nextOffset: number, nextLimit?: number) => {
      const resolvedLimit = nextLimit ?? pageLimit;
      setPageOffset(nextOffset);
      if (nextLimit !== undefined) setPageLimit(nextLimit);
      if (file) fetchPreview({ offset: nextOffset, limit: resolvedLimit });
    },
    [fetchPreview, file, pageLimit],
  );

  const handleSearchChange = useCallback(
    (nextQuery: string) => {
      setSearchQuery(nextQuery);
      setPageOffset(0);
      if (file) fetchPreview({ offset: 0, query: nextQuery });
    },
    [fetchPreview, file],
  );

  const handleYearRangeChange = useCallback(
    (nextFrom: string, nextTo: string) => {
      setYearFrom(nextFrom);
      setYearTo(nextTo);
      setPageOffset(0);
      if (file) fetchPreview({ offset: 0, yearFrom: nextFrom, yearTo: nextTo });
    },
    [fetchPreview, file],
  );

  const handleHandleChange = (val: string) => {
    setCollectionHandle(val);
    try {
      localStorage.setItem(HANDLE_STORAGE_KEY, val);
    } catch {
      // Ignore storage errors
    }
  };

  const handleConvert = async (filteredOnly = false) => {
    if (!file) return;
    setState({ status: 'converting', message: '', recordCount: 0 });

    const activeFilterQuery = filteredOnly ? searchQuery.trim() : '';
    const activeYearFrom = filteredOnly ? yearFrom.trim() : '';
    const activeYearTo = filteredOnly ? yearTo.trim() : '';

    try {
      const deletedArr = Array.from(deletedIndices);
      const hasEnriched =
        enrichedOverlay && Object.keys(enrichedOverlay.patches).length > 0;

      if (hasEnriched) {
        const res = await exportEnrichedDublinCoreApi({
          module: 'wos',
          file,
          sessionId: sessionIdRef.current,
          collectionHandle,
          maxAuthors,
          deduplicate,
          dedupMatchBy,
          dedupStrategy,
          wosIdField,
          csvEncoding,
          outputFormat,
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
        if (outputFormat === 'csv') setLastExportedCsvName(res.filename);
        setState({
          status: 'done',
          message: `Saved enriched ${res.recordCount.toLocaleString()} ${res.recordCount === 1 ? 'record' : 'records'} → ${res.filename}`,
          recordCount: res.recordCount,
        });
        onRecordHistory({
          id: generateId(),
          tool: 'wos',
          filename: `${file.name} (enriched)`,
          outputFilename: res.filename,
          outputLabel:
            outputFormat === 'xlsx'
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
        form.append('maxAuthors', String(maxAuthors));
        form.append('wosIdField', wosIdField);
        form.append('collectionHandle', collectionHandle.trim());
        form.append('outputFormat', outputFormat);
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
        return fetch(apiUrl('/api/wos-to-dc'), { method: 'POST', body: form });
      };
      let res = await sendExport(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) {
        sessionIdRef.current = null;
        res = await sendExport(null);
      }
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Conversion failed'));

      const ext = outputFormat === 'xlsx' ? 'xlsx' : 'csv';
      const fallbackName = `${file.name.replace(/\.[^.]+$/, '')}_dublin_core.${ext}`;
      const filename = parseContentDispositionFilename(
        res.headers.get('Content-Disposition'),
        fallbackName,
      );
      const recordCount = Number(res.headers.get('X-Record-Count') || '0');
      const blob = await res.blob();
      downloadBlob(blob, filename);
      if (outputFormat === 'csv') setLastExportedCsvName(filename);

      setState({
        status: 'done',
        message: `Saved ${recordCount.toLocaleString()} ${recordCount === 1 ? 'record' : 'records'} → ${filename}`,
        recordCount,
      });
      onRecordHistory({
        id: generateId(),
        tool: 'wos',
        filename: file.name,
        outputFilename: filename,
        outputLabel:
          outputFormat === 'xlsx'
            ? 'DSpace Excel (.xlsx)'
            : `DSpace CSV (${getCsvEncodingMeta(csvEncoding).shortLabel})`,
        recordCount,
        warningsCount: 0,
        timestamp: Date.now(),
      });
    } catch (err) {
      setState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Conversion failed.',
        recordCount: 0,
      });
    }
  };

  const hasEnrichedActive = Boolean(
    enrichedOverlay && Object.keys(enrichedOverlay.patches).length > 0,
  );
  const outputFilename =
    lastExportedCsvName ||
    (file
      ? `${file.name.replace(/\.[^.]+$/, '')}${hasEnrichedActive ? '_enriched' : ''}_dublin_core.csv`
      : 'wos_export_dublin_core.csv');
  const cliCommand = `dspace metadata-import -f "${outputFilename}" -e admin@yourdomain.edu`;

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

  const detectedCols = preview?.detectedColumns || [];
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
        accept=".csv,.tsv,.txt,.xlsx,.xls"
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
        accept=".csv,.tsv,.txt,.xlsx,.xls"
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
              ? 'Drop more Web of Science file(s) to merge & deduplicate with current dataset'
              : 'Drop single or multiple Web of Science exports (.xls, .xlsx, .txt, .tsv, .csv) to merge & inspect'}
          </div>
        </div>
      )}

      {!file ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-auto">
          <div className="w-full max-w-3xl">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E5E5] dark:border-[#262B33]">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  Web of Science → DSpace Dublin Core
                </h2>
                <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  Convert one or multiple Web of Science exports (Excel, tab-delimited, or CSV) with cross-file dedup, inline editing, QA checks, and CSV/Excel output.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectFile(createSampleFile('wos'))}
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
                  <span>{isMergingFiles ? 'Merging files…' : 'Open WoS File(s)…'}</span>
                </button>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-2 pr-3 font-mono text-[11px] font-semibold">DSpace Field</th>
                    <th className="py-2 px-3 font-mono text-[11px] font-semibold">WoS Tag</th>
                    <th className="py-2 px-3 font-semibold">Description</th>
                    <th className="py-2 pl-3 font-mono text-[11px] font-semibold">Output Format</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                  {DC_ELEMENTS.map(({ key, tag, label, format }) => {
                    const displayKey = key === 'dc.identifier.wos' ? wosIdField : key;
                    return (
                      <tr key={key}>
                        <td className="py-1.5 pr-3 font-mono text-[11px] font-medium text-[#0F4C81] dark:text-blue-300 whitespace-nowrap">
                          {displayKey}
                        </td>
                        <td className="py-1.5 px-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                          {tag}
                        </td>
                        <td className="py-1.5 px-3 text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                          {label}
                        </td>
                        <td className="py-1.5 pl-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                          {format}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 p-3 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#181B20]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 text-xs">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  Reference Example ({WOS_SAMPLE_FILENAME})
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => handleSelectFile(createSampleFile('wos'))}
                    className="font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Load Sample
                  </button>
                  <span className="text-zinc-300 dark:text-zinc-600">|</span>
                  <button
                    type="button"
                    onClick={() => downloadSampleFile('wos')}
                    className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 hover:text-[#0F4C81] dark:hover:text-blue-300 cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download Sample</span>
                  </button>
                </div>
              </div>
              <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                <code>{SAMPLE_SNIPPETS.wos}</code>
              </pre>
            </div>

            <p className="mt-4 pt-3 border-t border-[#E5E5E5] dark:border-[#232830] font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
              Limits: Max {limits.maxFileSizeMb} MB / file · up to {limits.maxBatchFiles} files merged · up to{' '}
              {limits.maxRecords.toLocaleString()} records · Default CSV encoding: UTF-8 without BOM
            </p>

            {previewError && (
              <div role="alert" className="mt-3 p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{previewError}</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* Center full-height data pane */}
          <section className="flex-1 min-w-0 min-h-[460px] lg:min-h-0 flex flex-col bg-white dark:bg-[#141619]">
            <div className="min-h-9 px-2 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-x-2 gap-y-1 shrink-0">
              <div
                role="tablist"
                aria-label="Web of Science views"
                className="flex items-center gap-0.5 h-9 max-w-full overflow-x-auto no-scrollbar"
              >
                {(
                  [
                    [
                      'preview',
                      `Data Grid (${preview?.recordCount?.toLocaleString() ?? 0})`,
                      'Browse, search, year-filter, and double-click any cell to inline-edit DSpace Dublin Core records.',
                    ],
                    [
                      'qa',
                      `QA${qaIssueCount > 0 ? ` (${qaIssueCount})` : ''}`,
                      'DSpace pre-import quality validator: checks missing titles, authors, DOIs, abstracts, invalid years, oversized cells & retracted papers.',
                    ],
                    [
                      'duplicates',
                      `Duplicates (${preview?.duplicateCount ?? 0})`,
                      'Inspect grouped duplicate papers by DOI, WoS UT, Title + Year, or Title — keep richest, merge best fields, or selectively delete.',
                    ],
                    [
                      'columns',
                      `Columns (${includedColumnsCount}/${allOutputColumns.length})`,
                      'Choose which DSpace columns to export, add custom constant fields, bulk-fill blank cells, and inspect detected WoS tags.',
                    ],
                    [
                      'crosswalk',
                      'Crosswalk',
                      'Reference chart showing how 2-letter WoS tags (TI, AF, SO, SN, EI, UT, DE) map into DSpace Dublin Core.',
                    ],
                  ] as [WosView, string, string][]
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
                          : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  </HoverTip>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1 py-1 ml-auto shrink-0">
                <HoverTip side="bottom" text="Append and merge additional Web of Science files (e.g. savedrecs_2.xls) into this workspace.">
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
                  text="Clear loaded Web of Science file(s), edits, deleted rows, and enrichment to start fresh."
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

            <div className="flex-1 min-h-0 overflow-hidden relative">
              {(isPreviewLoading || isMergingFiles) && (
                <div className="absolute inset-0 z-20 bg-white/75 dark:bg-[#141619]/75 flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81] dark:text-blue-400" />
                  <span>{isMergingFiles ? 'Merging Web of Science files…' : 'Reading Web of Science export…'}</span>
                </div>
              )}

              {previewError && (
                <div className="p-3 m-3 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{previewError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => fetchPreview({})}
                    className="px-2 py-0.5 rounded border border-rose-400 text-[11px] font-medium cursor-pointer shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}

              {activeView === 'preview' && preview && (
                <div className="h-full flex flex-col">
                  <PaginationToolbar
                    offset={preview.offset ?? pageOffset}
                    limit={preview.limit ?? pageLimit}
                    totalCount={preview.recordCount}
                    filteredCount={preview.filteredCount ?? preview.recordCount}
                    exportFilteredCount={activeFilteredExportCount}
                    query={searchQuery}
                    placeholder="Filter title, author, DOI, WoS UT, year…"
                    isLoading={isPreviewLoading}
                    onPageChange={handlePageChange}
                    onSearch={handleSearchChange}
                    yearFrom={yearFrom}
                    yearTo={yearTo}
                    onYearRangeChange={handleYearRangeChange}
                    onExportFiltered={() => handleConvert(true)}
                    isExportingFiltered={state.status === 'converting'}
                    exportFilteredLabel={`Export ${activeFilteredExportCount.toLocaleString()} ${activeFilteredExportCount === 1 ? 'Match' : 'Matches'} (${outputFormat.toUpperCase()})`}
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
                  matchByOptions={WOS_MATCH_BY_OPTIONS}
                  onChangeMatchBy={(next) =>
                    handleDeduplicateChange(deduplicate, next as DcDedupMatchBy, dedupStrategy)
                  }
                  strategy={dedupStrategy}
                  strategyOptions={DC_DEDUP_STRATEGY_OPTIONS}
                  onChangeStrategy={(next) =>
                    handleDeduplicateChange(deduplicate, dedupMatchBy, next as DcDedupStrategy)
                  }
                  isLoading={isPreviewLoading}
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
                  idPrefix="wos"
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
                      fetchPreview({
                        customColumns: next,
                        bulkFill: nextBulk,
                        cellEdits: nextEdits,
                      });
                    }
                  }}
                  bulkFill={bulkFill}
                  onChangeBulkFill={(next) => {
                    setBulkFill(next);
                    if (file) fetchPreview({ bulkFill: next });
                  }}
                  detectedSourceColumns={detectedCols}
                  mappedSourceColumns={WOS_MAPPED_COLUMNS}
                  filename={file.name}
                />
              )}

              {activeView === 'crosswalk' && (
                <div className="h-full overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
                      <tr>
                        <th className="py-1.5 px-4 font-mono">DSpace Field</th>
                        <th className="py-1.5 px-3 font-mono">WoS Tag</th>
                        <th className="py-1.5 px-3">Description</th>
                        <th className="py-1.5 px-4 font-mono">Format</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                      {DC_ELEMENTS.map(({ key, tag, label, format }) => {
                        const displayKey = key === 'dc.identifier.wos' ? wosIdField : key;
                        return (
                          <tr key={key}>
                            <td className="py-1.5 px-4 font-mono text-[11px] font-medium text-[#0F4C81] dark:text-blue-300 whitespace-nowrap">
                              {displayKey}
                            </td>
                            <td className="py-1.5 px-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                              {tag}
                            </td>
                            <td className="py-1.5 px-3 text-zinc-800 dark:text-zinc-200">{label}</td>
                            <td className="py-1.5 px-4 font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                              {format}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          {/* Right docked DSpace Export Inspector */}
          <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col overflow-y-auto">
            <div className="h-9 px-3.5 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center text-xs font-semibold text-zinc-800 dark:text-zinc-200 shrink-0">
              DSpace Export Settings
            </div>

            <div className="p-3.5 flex flex-col gap-3.5 text-xs">
              <div>
                <span className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Output Format
                </span>
                <div className="grid grid-cols-2 rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5">
                  <HoverTip side="left" block heading="DSpace CSV (.csv)" text="Standard DSpace 5–8 batch metadata-import CSV with || multi-value delimiters.">
                    <button
                      type="button"
                      onClick={() => {
                        setOutputFormat('csv');
                        setState({ status: 'idle', message: '', recordCount: 0 });
                      }}
                      className={`w-full rounded py-1 text-xs font-mono cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C81] dark:focus-visible:ring-blue-400 ${
                        outputFormat === 'csv'
                          ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      DSpace .csv
                    </button>
                  </HoverTip>
                  <HoverTip side="left" block heading="Excel Workbook (.xlsx)" text="Formatted Excel file with text-locked cells (preserves DOIs, ISSNs & years cleanly for NAAC/NIRF/Dean review).">
                    <button
                      type="button"
                      onClick={() => {
                        setOutputFormat('xlsx');
                        setState({ status: 'idle', message: '', recordCount: 0 });
                      }}
                      className={`w-full rounded py-1 text-xs font-mono cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C81] dark:focus-visible:ring-blue-400 ${
                        outputFormat === 'xlsx'
                          ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      Excel .xlsx
                    </button>
                  </HoverTip>
                </div>
                {outputFormat === 'xlsx' && activeCountForExport > limits.maxXlsxRecords && (
                  <div className="mt-1.5 p-2 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>
                      Excel export caps at {limits.maxXlsxRecords.toLocaleString()} rows. Switch to CSV or apply a year/search filter.
                    </span>
                  </div>
                )}
              </div>

              <HoverTip
                side="left"
                block
                heading="DSpace Collection Handle (Optional)"
                text="Optionally paste the handle ID of your target DSpace collection (e.g. 123456789/42). Leave blank if you prefer to assign the collection later inside DSpace."
              >
                <div className="w-full">
                  <label
                    htmlFor="wos-collection-handle"
                    className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1"
                  >
                    Collection Handle <span className="text-zinc-400 font-normal">(optional)</span>
                  </label>
                  <input
                    id="wos-collection-handle"
                    type="text"
                    value={collectionHandle}
                    onChange={(e) => handleHandleChange(e.target.value)}
                    placeholder="e.g. 123456789/42 (optional)"
                    className="w-full rounded border border-[#CECECE] dark:border-[#323842] focus:border-[#0F4C81] dark:focus:border-blue-400 bg-white dark:bg-[#141619] px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none"
                  />
                </div>
              </HoverTip>

              <div>
                <span className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Accession Field (UT)
                </span>
                <div
                  role="radiogroup"
                  aria-label="Web of Science accession target field"
                  className="grid grid-cols-2 rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5"
                >
                  {(
                    [
                      [
                        'dc.identifier.wos',
                        'Stores the WOS:... accession number in custom column dc.identifier.wos.',
                      ],
                      [
                        'dc.identifier.other',
                        'Stores the WOS:... accession number in standard built-in dc.identifier.other.',
                      ],
                    ] as const
                  ).map(([val, tip]) => (
                    <HoverTip key={val} side="left" block heading={val} text={tip}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={wosIdField === val}
                        onClick={() => handleWosIdFieldChange(val)}
                        className={`w-full rounded py-1 px-1.5 text-[11px] font-mono truncate cursor-pointer ${
                          wosIdField === val
                            ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {val}
                      </button>
                    </HoverTip>
                  ))}
                </div>
              </div>

              <HoverTip
                side="left"
                block
                heading="Max Authors per Record"
                text="Caps how many authors are written into dc.contributor.author. Choose 'All' to retain every author."
              >
                <div className="w-full">
                  <span className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Max Authors per Record
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Maximum authors per record"
                    className="grid grid-cols-5 rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5"
                  >
                    {[5, 10, 20, 50, 0].map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={maxAuthors === n}
                        onClick={() => handleMaxAuthorsChange(n)}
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
                  {maxAuthors > 0 && (preview?.truncatedAuthorCount ?? 0) > 0 && (
                    <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                      {preview?.truncatedAuthorCount?.toLocaleString()} paper
                      {preview?.truncatedAuthorCount === 1 ? '' : 's'} exceed {maxAuthors} authors (select{' '}
                      <strong>All</strong> to keep every author).
                    </p>
                  )}
                </div>
              </HoverTip>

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
                      aria-label="WoS duplicate match criterion"
                      value={dedupMatchBy}
                      onChange={(e) =>
                        handleDeduplicateChange(deduplicate, e.target.value as DcDedupMatchBy, dedupStrategy)
                      }
                      className="px-1.5 py-1 rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#141619] text-zinc-800 dark:text-zinc-200"
                    >
                      {WOS_MATCH_BY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="WoS duplicate strategy"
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

              {outputFormat === 'csv' && (
                <CsvEncodingPicker
                  idPrefix="wos"
                  value={csvEncoding}
                  onChange={setCsvEncoding}
                  recommendedId="utf8"
                  recommendedContext="DSpace"
                />
              )}

              <ScholarlyEnrichPanel
                key={`${file.name}-${file.size}-${file.lastModified}-${maxAuthors}-${wosIdField}-${deduplicate ? `${dedupMatchBy}-${dedupStrategy}` : 'raw'}`}
                module="wos"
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
                wosIdField={wosIdField}
                csvEncoding={csvEncoding}
                deletedIndices={Array.from(deletedIndices)}
                customColumns={customColumns}
                bulkFill={bulkFill}
                cellEdits={cellEdits}
                onEnrichedPatches={(header, patches, retractedRows) => {
                  const nextOverlay =
                    header.length > 0 && Object.keys(patches).length > 0
                      ? { header, patches }
                      : null;
                  setEnrichedOverlay(nextOverlay);
                  setRetractedIndices(retractedRows);
                  if (file) {
                    fetchPreview({
                      enrichedOverlay: nextOverlay,
                      retractedIndices: retractedRows,
                    });
                  }
                }}
                onRetractedChange={(rows) => {
                  setRetractedIndices(rows);
                }}
                onDeleteRetracted={(rows) => {
                  const nextDel = new Set(deletedIndices);
                  for (const r of rows) nextDel.add(r);
                  handleDeleteBatch(rows);
                  setState({
                    status: 'done',
                    message: `Marked ${rows.length} retracted ${rows.length === 1 ? 'paper' : 'papers'} deleted — excluded from export.`,
                    recordCount: Math.max(0, (preview?.recordCount ?? 0) - nextDel.size),
                  });
                }}
              />

              <button
                type="button"
                onClick={() => handleConvert(false)}
                disabled={
                  state.status === 'converting' ||
                  (preview !== null && deletedIndices.size >= preview.recordCount)
                }
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium text-xs cursor-pointer"
              >
                {state.status === 'converting' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Exporting…</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      {enrichedOverlay && Object.keys(enrichedOverlay.patches).length > 0
                        ? `Export Enriched ${outputFormat.toUpperCase()}`
                        : `Export DSpace ${outputFormat.toUpperCase()}`}
                    </span>
                  </>
                )}
              </button>

              {onOpenInMarcWorkbench && (
                <HoverTip
                  side="left"
                  block
                  heading="Open Web of Science Records in MARC21 Workbench"
                  text="Converts your active Web of Science records (including inline edits, bulk fills, Open APIs enrichment & deleted rows) into Koha/RDA-ready MARC21 (.mrk) and opens them directly inside MARC21 Workbench."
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

              {state.status === 'done' && (
                <div role="status" className="p-2.5 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 flex items-start gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{state.message}</span>
                </div>
              )}

              {state.status === 'error' && (
                <div role="alert" className="p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 flex items-start gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{state.message}</span>
                </div>
              )}

              {outputFormat === 'csv' && (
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

      {/* Bottom Status Bar */}
      <footer className="min-h-7 py-1 pb-safe px-3 border-t border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0 tabular-nums">
        <div className="flex items-center gap-3 truncate">
          <span className="truncate">{file ? `${file.name} (${formatFileSize(file.size)})` : 'No file open'}</span>
          {preview && (
            <>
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
          DSpace 5–8 · ISSN + eISSN · {outputFormat === 'xlsx' ? 'Excel .xlsx' : getCsvEncodingMeta(csvEncoding).shortLabel} · max{' '}
          {limits.maxFileSizeMb} MB
        </span>
      </footer>
    </div>
  );
}
