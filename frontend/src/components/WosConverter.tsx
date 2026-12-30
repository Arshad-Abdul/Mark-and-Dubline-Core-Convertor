import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  apiUrl,
  deleteUploadSession,
  exportDcAsMarcApi,
  exportEnrichedDublinCoreApi,
  readErrorMessage,
} from '../api';
import CsvEncodingPicker from './CsvEncodingPicker';
import ScholarlyEnrichPanel from './ScholarlyEnrichPanel';
import HoverTip from './HoverTip';
import PaginationToolbar from './PaginationToolbar';
import RowSelectionBar from './RowSelectionBar';
import DuplicatesInspectorView from './DuplicatesInspectorView';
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
  DcDedupMatchBy,
  DcDedupStrategy,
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
  header: string[];
  rows: string[][];
  previewCount: number;
}

interface WosConverterProps {
  onRecordHistory: (entry: HistoryEntry) => void;
  limits?: ServerLimits;
  onOpenInMarcWorkbench?: (file: File, sourceLabel: string) => void;
}

type WosView = 'preview' | 'duplicates' | 'crosswalk' | 'columns';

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

export default function WosConverter({
  onRecordHistory,
  limits = DEFAULT_SERVER_LIMITS,
  onOpenInMarcWorkbench,
}: WosConverterProps) {
  const [file, setFile] = useState<File | null>(null);
  const [maxAuthors, setMaxAuthors] = useState<number>(20);
  const [collectionHandle, setCollectionHandle] = useState<string>(loadSavedHandle);
  const [wosIdField, setWosIdField] = useState<'dc.identifier.wos' | 'dc.identifier.other'>(
    'dc.identifier.wos',
  );
  const [csvEncoding, setCsvEncoding] = useState<CsvEncoding>('utf8');
  const [deduplicate, setDeduplicate] = useState<boolean>(false);
  const [dedupMatchBy, setDedupMatchBy] = useState<DcDedupMatchBy>('smart');
  const [dedupStrategy, setDedupStrategy] = useState<DcDedupStrategy>('richest');
  const [activeView, setActiveView] = useState<WosView>('preview');
  const [copiedCli, setCopiedCli] = useState(false);

  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [pageOffset, setPageOffset] = useState(0);
  const [pageLimit, setPageLimit] = useState(50);
  const [searchQuery, setSearchQuery] = useState('');
  const [enrichedOverlay, setEnrichedOverlay] = useState<{
    header: string[];
    patches: Record<number, string[]>;
  } | null>(null);
  const [deletedIndices, setDeletedIndices] = useState<Set<number>>(new Set());
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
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
  const abortRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const fetchPreview = useCallback(
    (
      targetFile: File | null,
      targetMaxAuthors: number,
      targetWosIdField: 'dc.identifier.wos' | 'dc.identifier.other',
      targetHandle: string,
      targetDedup: boolean,
      useCachedSession = false,
      targetOffset = 0,
      targetLimit = 50,
      targetQuery = '',
      targetMatchBy = 'smart',
      targetStrategy = 'richest',
    ) => {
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

      const controller = new AbortController();
      abortRef.current = controller;
      setIsPreviewLoading(true);
      setPreviewError(null);

      const send = (sid: string | null) => {
        const form = new FormData();
        if (sid) form.append('sessionId', sid);
        else form.append('file', targetFile);
        form.append('maxAuthors', String(targetMaxAuthors));
        form.append('wosIdField', targetWosIdField);
        form.append('collectionHandle', targetHandle.trim());
        form.append('deduplicate', String(targetDedup));
        form.append('dedupMatchBy', targetMatchBy);
        form.append('dedupStrategy', targetStrategy);
        form.append('offset', String(targetOffset));
        form.append('limit', String(targetLimit));
        if (targetQuery.trim()) form.append('query', targetQuery.trim());
        return fetch(apiUrl('/api/wos-to-dc/preview'), {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
      };

      const initialSid = useCachedSession ? sessionIdRef.current : null;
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
            setPreview(null);
            setPreviewError(err instanceof Error ? err.message : 'Unable to read Web of Science file.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsPreviewLoading(false);
        });
    },
    [],
  );

  const handleSelectFile = useCallback(
    (next: File | null) => {
      if (!next && file) {
        const hasPendingWork =
          deletedIndices.size > 0 ||
          Boolean(enrichedOverlay && Object.keys(enrichedOverlay.patches).length > 0);
        if (
          hasPendingWork &&
          !window.confirm(
            'Clear loaded Web of Science file along with your deleted rows and Open APIs enrichment?',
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
      if (sessionIdRef.current) {
        deleteUploadSession(sessionIdRef.current);
        sessionIdRef.current = null;
      }
      setFile(next);
      setPreviewError(null);
      setDeduplicate(false);
      setDedupMatchBy('smart');
      setDedupStrategy('richest');
      setPageOffset(0);
      setSearchQuery('');
      setEnrichedOverlay(null);
      setDeletedIndices(new Set());
      setSelectedIndices(new Set());
      setState({ status: 'idle', message: '', recordCount: 0 });
      setActiveView('preview');
      fetchPreview(next, maxAuthors, wosIdField, collectionHandle, false, false, 0, pageLimit, '', 'smart', 'richest');
    },
    [collectionHandle, deletedIndices.size, enrichedOverlay, fetchPreview, file, limits, maxAuthors, pageLimit, wosIdField],
  );

  const handleMaxAuthorsChange = (n: number) => {
    setMaxAuthors(n);
    setPageOffset(0);
    setEnrichedOverlay(null);
    if (file) fetchPreview(file, n, wosIdField, collectionHandle, deduplicate, true, 0, pageLimit, searchQuery, dedupMatchBy, dedupStrategy);
  };

  const handleWosIdFieldChange = (val: 'dc.identifier.wos' | 'dc.identifier.other') => {
    setWosIdField(val);
    setEnrichedOverlay(null);
    if (file) fetchPreview(file, maxAuthors, val, collectionHandle, deduplicate, true, pageOffset, pageLimit, searchQuery, dedupMatchBy, dedupStrategy);
  };

  const handleDeduplicateChange = (
    checked: boolean,
    nextMatchBy: DcDedupMatchBy = dedupMatchBy,
    nextStrategy: DcDedupStrategy = dedupStrategy,
  ) => {
    setDeduplicate(checked);
    setDedupMatchBy(nextMatchBy);
    setDedupStrategy(nextStrategy);
    setPageOffset(0);
    setEnrichedOverlay(null);
    setDeletedIndices(new Set());
    setSelectedIndices(new Set());
    if (file) {
      fetchPreview(
        file,
        maxAuthors,
        wosIdField,
        collectionHandle,
        checked,
        true,
        0,
        pageLimit,
        searchQuery,
        nextMatchBy,
        nextStrategy,
      );
    }
  };

  const handleDeleteBatch = (indices: number[]) => {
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

  const handleRestoreBatch = (indices: number[]) => {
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
        outputFormat: 'mrk',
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
      if (file) {
        fetchPreview(
          file,
          maxAuthors,
          wosIdField,
          collectionHandle,
          deduplicate,
          true,
          nextOffset,
          resolvedLimit,
          searchQuery,
          dedupMatchBy,
          dedupStrategy,
        );
      }
    },
    [collectionHandle, dedupMatchBy, dedupStrategy, deduplicate, fetchPreview, file, maxAuthors, pageLimit, searchQuery, wosIdField],
  );

  const handleSearchChange = useCallback(
    (nextQuery: string) => {
      setSearchQuery(nextQuery);
      setPageOffset(0);
      if (file) {
        fetchPreview(
          file,
          maxAuthors,
          wosIdField,
          collectionHandle,
          deduplicate,
          true,
          0,
          pageLimit,
          nextQuery,
          dedupMatchBy,
          dedupStrategy,
        );
      }
    },
    [collectionHandle, dedupMatchBy, dedupStrategy, deduplicate, fetchPreview, file, maxAuthors, pageLimit, wosIdField],
  );

  const handleHandleChange = (val: string) => {
    setCollectionHandle(val);
    try {
      localStorage.setItem(HANDLE_STORAGE_KEY, val);
    } catch {
      // Ignore storage errors
    }
  };

  const handleConvert = async () => {
    if (!file) return;
    setState({ status: 'converting', message: '', recordCount: 0 });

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
          enrichedHeader: enrichedOverlay.header,
          patches: enrichedOverlay.patches,
          deletedIndices: deletedArr,
        });
        downloadBlob(res.blob, res.filename);
        setState({
          status: 'done',
          message: `Saved enriched ${res.recordCount.toLocaleString()} records → ${res.filename}`,
          recordCount: res.recordCount,
        });
        onRecordHistory({
          id: generateId(),
          tool: 'wos',
          filename: `${file.name} (enriched)`,
          outputFilename: res.filename,
          outputLabel: `Enriched DSpace CSV (${getCsvEncodingMeta(csvEncoding).shortLabel})`,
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
        form.append('csvEncoding', csvEncoding);
        form.append('deduplicate', String(deduplicate));
        form.append('dedupMatchBy', dedupMatchBy);
        form.append('dedupStrategy', dedupStrategy);
        if (deletedArr.length > 0) form.append('deletedIndices', JSON.stringify(deletedArr));
        return fetch(apiUrl('/api/wos-to-dc'), { method: 'POST', body: form });
      };
      let res = await sendExport(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) {
        sessionIdRef.current = null;
        res = await sendExport(null);
      }
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Conversion failed'));

      const fallbackName = `${file.name.replace(/\.[^.]+$/, '')}_dublin_core.csv`;
      const filename = parseContentDispositionFilename(
        res.headers.get('Content-Disposition'),
        fallbackName,
      );
      const recordCount = Number(res.headers.get('X-Record-Count') || '0');
      const blob = await res.blob();
      downloadBlob(blob, filename);

      setState({
        status: 'done',
        message: `Saved ${recordCount.toLocaleString()} records → ${filename}`,
        recordCount,
      });
      onRecordHistory({
        id: generateId(),
        tool: 'wos',
        filename: file.name,
        outputFilename: filename,
        outputLabel: `DSpace CSV (${getCsvEncodingMeta(csvEncoding).shortLabel})`,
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

  const outputFilename = file
    ? `${file.name.replace(/\.[^.]+$/, '')}_dublin_core.csv`
    : 'wos_export_dublin_core.csv';
  const cliCommand = `dspace metadata-import -f "${outputFilename}" -e admin@yourdomain.edu`;

  const handleCopyCli = async () => {
    const ok = await copyToClipboard(cliCommand);
    if (ok) {
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 1800);
    }
  };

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
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) handleSelectFile(dropped);
  };

  const detectedCols = preview?.detectedColumns || [];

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
        accept=".csv,.tsv,.txt,.xlsx,.xls"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleSelectFile(f);
          e.target.value = '';
        }}
      />

      {isDragging && (
        <div className="absolute inset-0 z-40 bg-[#0F4C81]/10 dark:bg-blue-500/15 border-2 border-dashed border-[#0F4C81] dark:border-blue-400 flex items-center justify-center pointer-events-none">
          <div className="px-5 py-3 bg-white dark:bg-[#1B1E23] border border-[#0F4C81] dark:border-blue-400 text-xs font-semibold text-[#0F4C81] dark:text-blue-300">
            Drop Web of Science export (.xls, .xlsx, .txt, .tsv, .csv) to inspect
          </div>
        </div>
      )}

      {!file ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-auto">
          <div className="w-full max-w-3xl">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E5E5] dark:border-[#262B33]">
              <div>
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Web of Science → DSpace Dublin Core
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  Turn a Web of Science export file (Excel, tab-delimited, or CSV) into a ready-to-upload DSpace repository CSV.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectFile(createSampleFile('wos'))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-800 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
                  <span>Load Sample</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Open WoS File…</span>
                </button>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-[#DCDCDC] dark:border-[#2B3038] text-zinc-500 dark:text-zinc-400">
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
                    className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 hover:text-[#0F4C81] cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download Sample</span>
                  </button>
                </div>
              </div>
              <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#2A303A] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                <code>{SAMPLE_SNIPPETS.wos}</code>
              </pre>
            </div>

            <p className="mt-4 pt-3 border-t border-[#EFEFEF] dark:border-[#232830] font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
              Limits: Max {limits.maxFileSizeMb} MB / file · up to{' '}
              {limits.maxRecords.toLocaleString()} records · Default CSV encoding: UTF-8 without BOM (DSpace-safe)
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
            <div className="h-9 px-2 border-b border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between gap-2 shrink-0">
              <div role="tablist" aria-label="Web of Science views" className="flex items-center gap-0.5 h-full">
                {(
                  [
                    [
                      'preview',
                      `Data Grid (${preview?.recordCount?.toLocaleString() ?? 0})`,
                      'Browse and search ALL converted DSpace Dublin Core records (paginated 50/100/200 per page) before exporting.',
                    ],
                    [
                      'duplicates',
                      `Duplicates (${preview?.duplicateCount ?? 0})`,
                      'Lists rows sharing the same DOI, WoS UT accession ID, or Title so you can remove duplicates before DSpace import.',
                    ],
                    [
                      'columns',
                      `Source Columns (${detectedCols.length})`,
                      'Shows every column/tag detected in your WoS export — green entries are mapped to Dublin Core.',
                    ],
                    [
                      'crosswalk',
                      'Crosswalk Spec',
                      'Reference chart showing how 2-letter WoS tags (TI, AF, SO, SN, EI, UT, DE) map into DSpace Dublin Core.',
                    ],
                  ] as [WosView, string, string][]
                ).map(([v, label, tip]) => (
                  <HoverTip key={v} side="bottom" className="h-full flex" text={tip}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeView === v}
                      onClick={() => setActiveView(v)}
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

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  Replace…
                </button>
                <HoverTip
                  side="bottom"
                  text="Clear loaded Web of Science file, deleted rows, and enrichment to start fresh."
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

            <div className="flex-1 min-h-0 overflow-hidden relative">
              {isPreviewLoading && (
                <div className="absolute inset-0 z-20 bg-white/75 dark:bg-[#141619]/75 flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81] dark:text-blue-400" />
                  <span>Reading Web of Science export…</span>
                </div>
              )}

              {previewError && (
                <div className="p-4 m-4 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{previewError}</span>
                </div>
              )}

              {activeView === 'preview' && preview && (() => {
                const activeHeader = enrichedOverlay?.header || preview.header;
                const baseColMap = activeHeader.map((col) => preview.header.indexOf(col));
                const pageTrueIndices = preview.rows.map(
                  (_, rIdx) => preview.rowIndices?.[rIdx] ?? (preview.offset ?? pageOffset) + rIdx,
                );
                const activePageIndices = pageTrueIndices.filter((idx) => !deletedIndices.has(idx));
                const allPageSelected =
                  activePageIndices.length > 0 &&
                  activePageIndices.every((idx) => selectedIndices.has(idx));
                return (
                  <div className="h-full flex flex-col">
                    <PaginationToolbar
                      offset={preview.offset ?? pageOffset}
                      limit={preview.limit ?? pageLimit}
                      totalCount={preview.recordCount}
                      filteredCount={preview.filteredCount ?? preview.recordCount}
                      query={searchQuery}
                      placeholder="Filter title, author, DOI, WoS UT, year…"
                      isLoading={isPreviewLoading}
                      onPageChange={handlePageChange}
                      onSearch={handleSearchChange}
                    />
                    <RowSelectionBar
                      selectedCount={selectedIndices.size}
                      deletedCount={deletedIndices.size}
                      totalCount={preview.recordCount}
                      onDeleteSelected={handleDeleteSelected}
                      onClearSelection={() => setSelectedIndices(new Set())}
                      onRestoreAll={() => setDeletedIndices(new Set())}
                    />
                    <div className="flex-1 overflow-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038]">
                          <tr>
                            <th className="py-1.5 px-2 border-r border-[#DCDCDC] dark:border-[#2B3038] w-8 text-center">
                              <input
                                type="checkbox"
                                checked={allPageSelected}
                                onChange={(e) => {
                                  setSelectedIndices((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) {
                                      for (const idx of activePageIndices) next.add(idx);
                                    } else {
                                      for (const idx of pageTrueIndices) next.delete(idx);
                                    }
                                    return next;
                                  });
                                }}
                                aria-label="Select all records on this page"
                                className="accent-[#0F4C81] cursor-pointer"
                              />
                            </th>
                            <th className="py-1.5 px-2 font-mono text-[11px] font-semibold text-zinc-500 border-r border-[#DCDCDC] dark:border-[#2B3038] w-16 text-center">
                              #
                            </th>
                            {activeHeader.map((col, idx) => (
                              <th
                                key={idx}
                                className="py-1.5 px-2.5 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 border-r border-[#DCDCDC] dark:border-[#2B3038] whitespace-nowrap"
                              >
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                          {preview.rows.map((row, rIdx) => {
                            const trueRowIdx =
                              preview.rowIndices?.[rIdx] ?? (preview.offset ?? pageOffset) + rIdx;
                            const patchedRow = enrichedOverlay?.patches[trueRowIdx];
                            const isDeleted = deletedIndices.has(trueRowIdx);
                            const isSelected = selectedIndices.has(trueRowIdx);
                            return (
                              <tr
                                key={trueRowIdx}
                                className={
                                  isDeleted
                                    ? 'bg-rose-50/60 dark:bg-rose-950/25 opacity-65'
                                    : isSelected
                                      ? 'bg-[#EEF4FA] dark:bg-[#192434]'
                                      : 'hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]'
                                }
                              >
                                <td className="py-1.5 px-2 border-r border-[#EFEFEF] dark:border-[#22272F] text-center">
                                  <input
                                    type="checkbox"
                                    disabled={isDeleted}
                                    checked={isSelected}
                                    onChange={() => toggleSelectRow(trueRowIdx)}
                                    aria-label={`Select record #${trueRowIdx + 1}`}
                                    className="accent-[#0F4C81] cursor-pointer disabled:opacity-30"
                                  />
                                </td>
                                <td className="py-1.5 px-2 font-mono text-[11px] text-zinc-400 border-r border-[#EFEFEF] dark:border-[#22272F] text-center tabular-nums whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <span className={isDeleted ? 'line-through text-rose-600 dark:text-rose-400' : ''}>
                                      {trueRowIdx + 1}
                                    </span>
                                    {patchedRow && !isDeleted && (
                                      <span
                                        title="Enriched via Open APIs"
                                        className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500"
                                      />
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => toggleDeleteRow(trueRowIdx)}
                                      title={isDeleted ? 'Restore this record' : 'Delete this record'}
                                      aria-label={isDeleted ? `Restore record #${trueRowIdx + 1}` : `Delete record #${trueRowIdx + 1}`}
                                      className={`p-0.5 rounded cursor-pointer ${
                                        isDeleted
                                          ? 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950/50'
                                          : 'text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                      }`}
                                    >
                                      {isDeleted ? <RotateCcw className="h-3 w-3" /> : <Trash2 className="h-3 w-3" />}
                                    </button>
                                  </div>
                                </td>
                                {activeHeader.map((col, cIdx) => {
                                  const rawVal = patchedRow
                                    ? (patchedRow[cIdx] ?? '')
                                    : baseColMap[cIdx] >= 0
                                      ? (row[baseColMap[cIdx]] ?? '')
                                      : '';
                                  const val =
                                    col === 'collection' ? collectionHandle.trim() : rawVal;
                                  const isMono =
                                    col === 'id' ||
                                    col === 'collection' ||
                                    col.startsWith('dc.identifier') ||
                                    col === 'dc.date.issued' ||
                                    col === 'dc.language.iso';
                                  return (
                                    <td
                                      key={cIdx}
                                      title={val}
                                      className={`py-1.5 px-2.5 border-r border-[#F3F3F3] dark:border-[#1E232B] max-w-[240px] truncate ${
                                        isDeleted
                                          ? 'line-through text-zinc-500 dark:text-zinc-500'
                                          : isMono
                                            ? 'font-mono text-[11px] text-zinc-700 dark:text-zinc-300'
                                            : 'text-zinc-800 dark:text-zinc-200'
                                      }`}
                                    >
                                      {val || <span className="text-zinc-300 dark:text-zinc-600">—</span>}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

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
                  filename={file.name}
                />
              )}

              {activeView === 'columns' && (
                <div className="h-full overflow-auto p-4">
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-3">
                    {detectedCols.length} source columns detected in <span className="font-mono">{file.name}</span>{' '}
                    (green = mapped to Dublin Core, including 2-letter WoS field tags):
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                    {detectedCols.map((col) => {
                      const mapped = WOS_MAPPED_COLUMNS.has(col.trim().toLowerCase());
                      return (
                        <div
                          key={col}
                          title={col}
                          className={`px-2 py-1 rounded border text-xs font-mono truncate ${
                            mapped
                              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                              : 'border-[#E5E5E5] dark:border-[#2A2F38] bg-[#F8F8F8] dark:bg-[#191C21] text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {col}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeView === 'crosswalk' && (
                <div className="h-full overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038] text-zinc-600 dark:text-zinc-300">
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
          <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-[#DCDCDC] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col overflow-y-auto">
            <div className="h-9 px-3.5 border-b border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center text-xs font-semibold text-zinc-800 dark:text-zinc-200 shrink-0">
              DSpace Export Settings
            </div>

            <div className="p-3.5 flex flex-col gap-4 text-xs">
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
                    placeholder="e.g. 123456789/42 (leave blank to skip)"
                    className="w-full rounded border border-[#D4D4D4] dark:border-[#323842] focus:border-[#0F4C81] dark:focus:border-blue-400 bg-white dark:bg-[#141619] px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Written to the <code className="font-mono">collection</code> column for DSpace 5–8 (blank is allowed).
                  </p>
                </div>
              </HoverTip>

              <div>
                <span className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Accession Field (UT)
                </span>
                <div
                  role="radiogroup"
                  aria-label="Web of Science accession target field"
                  className="grid grid-cols-2 rounded border border-[#D4D4D4] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5"
                >
                  {(
                    [
                      [
                        'dc.identifier.wos',
                        'Stores the WOS:... accession number in custom column dc.identifier.wos (requires registering the "wos" qualifier in DSpace metadata registry).',
                      ],
                      [
                        'dc.identifier.other',
                        'Stores the WOS:... accession number in standard built-in dc.identifier.other — works out-of-the-box on any default DSpace install with zero schema edits.',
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
                text="Caps how many authors are written into dc.contributor.author to avoid bloated CSV rows on large collaborative papers. Choose 'All' to retain every author."
              >
                <div className="w-full">
                  <span className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Max Authors per Record
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Maximum authors per record"
                    className="grid grid-cols-5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5"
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
                  <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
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

              <CsvEncodingPicker
                idPrefix="wos"
                value={csvEncoding}
                onChange={setCsvEncoding}
                recommendedId="utf8"
                recommendedContext="DSpace"
              />

              <ScholarlyEnrichPanel
                key={`${file.name}-${maxAuthors}-${wosIdField}-${deduplicate}-${dedupMatchBy}-${dedupStrategy}`}
                module="wos"
                file={file}
                totalRows={preview?.recordCount ?? 0}
                getSessionId={() => sessionIdRef.current}
                collectionHandle={collectionHandle}
                maxAuthors={maxAuthors}
                deduplicate={deduplicate}
                dedupMatchBy={dedupMatchBy}
                dedupStrategy={dedupStrategy}
                wosIdField={wosIdField}
                csvEncoding={csvEncoding}
                deletedIndices={Array.from(deletedIndices)}
                onEnrichedPatches={(header, patches) => {
                  setEnrichedOverlay(
                    header.length > 0 && Object.keys(patches).length > 0
                      ? { header, patches }
                      : null,
                  );
                }}
                onDownloaded={(filename, recordCount) => {
                  setState({
                    status: 'done',
                    message: `Saved enriched ${recordCount.toLocaleString()} records → ${filename}`,
                    recordCount,
                  });
                  onRecordHistory({
                    id: generateId(),
                    tool: 'wos',
                    filename: `${file.name} (enriched)`,
                    outputFilename: filename,
                    outputLabel: 'Enriched DSpace CSV',
                    recordCount,
                    warningsCount: 0,
                    timestamp: Date.now(),
                  });
                }}
              />

              <button
                type="button"
                onClick={handleConvert}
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
                        ? 'Export Enriched DSpace CSV'
                        : 'Export DSpace CSV'}
                    </span>
                  </>
                )}
              </button>

              {onOpenInMarcWorkbench && (
                <HoverTip
                  side="left"
                  block
                  heading="Open Web of Science Records in MARC21 Workbench"
                  text="Converts your active Web of Science records (including Open APIs enrichment & deleted rows) into Koha/RDA-ready MARC21 (.mrk) and opens them directly inside MARC21 Workbench for advanced editing and export."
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

              <div className="pt-3 border-t border-[#E5E5E5] dark:border-[#262B33]">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-semibold text-[11px] text-zinc-700 dark:text-zinc-300">
                    DSpace CLI Import
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCli}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-600 dark:text-zinc-300 cursor-pointer"
                  >
                    {copiedCli ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedCli ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#2B3038] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-800 dark:text-zinc-200 overflow-x-auto">
                  <code>{cliCommand}</code>
                </pre>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Bottom Status Bar */}
      <footer className="h-7 px-3 border-t border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between gap-4 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0 tabular-nums">
        <div className="flex items-center gap-3 truncate">
          <span className="truncate">{file ? `${file.name} (${formatFileSize(file.size)})` : 'No file open'}</span>
          {preview && (
            <>
              <span>·</span>
              <span>{preview.recordCount.toLocaleString()} records</span>
              <span>·</span>
              <span>{detectedCols.length} source cols</span>
            </>
          )}
        </div>
        <span className="shrink-0">
          DSpace 5–8 · ISSN + eISSN · {getCsvEncodingMeta(csvEncoding).shortLabel} · max{' '}
          {limits.maxFileSizeMb} MB
        </span>
      </footer>
    </div>
  );
}
