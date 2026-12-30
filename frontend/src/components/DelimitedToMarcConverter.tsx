import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { apiUrl, deleteUploadSession, readErrorMessage } from '../api';
import { DEFAULT_SERVER_LIMITS, validateFilesAgainstLimits } from '../constants/csvEncoding';
import { MARC_DEDUP_STRATEGY_OPTIONS, MARC_MATCH_BY_OPTIONS } from '../constants/dedupOptions';
import {
  createSampleFile,
  downloadSampleFile,
  SAMPLE_SNIPPETS,
  VENDOR_CSV_SAMPLE_FILENAME,
} from '../constants/sampleFiles';
import type {
  DelimitedColumnMapping,
  DuplicateGroup,
  HistoryEntry,
  MarcDedupMatchBy,
  MarcDedupStrategy,
  ServerLimits,
} from '../types';
import {
  copyToClipboard,
  downloadBlob,
  formatFileSize,
  generateId,
  parseContentDispositionFilename,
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
  const [recordCount, setRecordCount] = useState(0);
  const [filteredCount, setFilteredCount] = useState(0);
  const [previewOffset, setPreviewOffset] = useState(0);
  const [previewLimit, setPreviewLimit] = useState(50);
  const [previewQuery, setPreviewQuery] = useState('');
  const [mappings, setMappings] = useState<DelimitedColumnMapping[]>([]);
  const [previewMrk, setPreviewMrk] = useState('');
  const [previewRecords, setPreviewRecords] = useState<DelimitedPreviewRecord[]>([]);
  const [deletedIndices, setDeletedIndices] = useState<Set<number>>(new Set());
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [isOpeningWorkbench, setIsOpeningWorkbench] = useState(false);
  const [activeView, setActiveView] = useState<MapperView>('map');

  // Duplicate detection & 952 holdings merge controls
  const [deduplicate, setDeduplicate] = useState(false);
  const [dedupMatchBy, setDedupMatchBy] = useState<MarcDedupMatchBy>('smart');
  const [dedupStrategy, setDedupStrategy] = useState<MarcDedupStrategy>('merge952');
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [duplicateReasons, setDuplicateReasons] = useState<Record<string, number>>({});
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [truncatedGroups, setTruncatedGroups] = useState(false);

  // Output & enrichment options
  const [outputFormat, setOutputFormat] = useState<TargetMarcFormat>('mrc');
  const [generateLeader, setGenerateLeader] = useState(true);
  const [generate008, setGenerate008] = useState(true);
  const [generateRda, setGenerateRda] = useState(true);
  const [fix245Indicators, setFix245Indicators] = useState(true);
  const [enrichByIsbn, setEnrichByIsbn] = useState(false);
  const [includeCoverLink, setIncludeCoverLink] = useState(false);
  const [enrichLimit, setEnrichLimit] = useState(50);
  const [kohaItemType942c, setKohaItemType942c] = useState('BK');

  const [isLoading, setIsLoading] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sessionIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const koha942Ref = useRef(kohaItemType942c);

  useEffect(() => {
    koha942Ref.current = kohaItemType942c;
  }, [kohaItemType942c]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      previewAbortRef.current?.abort();
    };
  }, []);

  const inspectFile = useCallback(
    (next: File | null) => {
      if (!next && file && deletedIndices.size > 0) {
        if (!window.confirm('Clear loaded spreadsheet and your deleted row selections?')) {
          return;
        }
      }
      abortRef.current?.abort();
      previewAbortRef.current?.abort();
      if (sessionIdRef.current) {
        deleteUploadSession(sessionIdRef.current);
        sessionIdRef.current = null;
      }
      if (!next) {
        setFile(null);
        setMappings([]);
        setPreviewMrk('');
        setPreviewRecords([]);
        setDeletedIndices(new Set());
        setSelectedIndices(new Set());
        setRecordCount(0);
        setFilteredCount(0);
        setPreviewOffset(0);
        setPreviewQuery('');
        setDeduplicate(false);
        setDuplicateCount(0);
        setDuplicateReasons({});
        setDuplicateGroups([]);
        setTruncatedGroups(false);
        setError(null);
        setSuccess(null);
        return;
      }

      const limitErr = validateFilesAgainstLimits([next], limits);
      if (limitErr) {
        setError(limitErr);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setFile(next);
      setDeletedIndices(new Set());
      setSelectedIndices(new Set());
      setDeduplicate(false);
      setDuplicateCount(0);
      setDuplicateReasons({});
      setDuplicateGroups([]);
      setTruncatedGroups(false);
      setIsLoading(true);
      setPreviewOffset(0);
      setPreviewQuery('');
      setError(null);
      setSuccess(null);
      setActiveView('map');

      const form = new FormData();
      form.append('file', next);
      if (koha942Ref.current.trim()) {
        form.append('kohaItemType942c', koha942Ref.current.trim());
      }

      fetch(apiUrl('/api/delimited-to-marc/inspect'), {
        method: 'POST',
        body: form,
        signal: controller.signal,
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
          setMappings(data.mappings || []);
          setPreviewMrk(data.previewMrk || '');
          setPreviewRecords(Array.isArray(data.previewRecords) ? data.previewRecords : []);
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
    [deletedIndices.size, file, limits],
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
      form.append('generate008', String(generate008));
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
    },
    [
      dedupMatchBy,
      dedupStrategy,
      deduplicate,
      enrichByIsbn,
      enrichLimit,
      fix245Indicators,
      generate008,
      generateLeader,
      generateRda,
      includeCoverLink,
      kohaItemType942c,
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
    ) => {
      if (!file) return;
      previewAbortRef.current?.abort();
      const controller = new AbortController();
      previewAbortRef.current = controller;
      setIsPreviewing(true);
      setError(null);
      try {
        const send = async (useSession: string | null) => {
          const form = new FormData();
          if (useSession) form.append('sessionId', useSession);
          else form.append('file', file);
          appendBuildParams(form, dedupOverrides);
          form.append('offset', String(nextOffset));
          form.append('limit', String(nextLimit));
          if (nextQuery.trim()) form.append('query', nextQuery.trim());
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
        setPreviewMrk(data.previewMrk || '');
        setPreviewRecords(Array.isArray(data.previewRecords) ? data.previewRecords : []);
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
    [appendBuildParams, file, previewLimit, previewOffset, previewQuery],
  );

  // Auto-refresh Live .mrk Preview / Duplicates Inspector whenever MARC options, pagination, search, or mappings change
  useEffect(() => {
    if ((activeView !== 'preview' && activeView !== 'duplicates') || !file || mappings.length === 0) return;
    const timer = setTimeout(() => {
      refreshMarcPreview(previewOffset, previewLimit, previewQuery);
    }, 220);
    return () => clearTimeout(timer);
  }, [
    activeView,
    dedupMatchBy,
    dedupStrategy,
    deduplicate,
    file,
    fix245Indicators,
    generate008,
    generateLeader,
    generateRda,
    kohaItemType942c,
    mappings,
    previewLimit,
    previewOffset,
    previewQuery,
    refreshMarcPreview,
  ]);

  const handleDedupSettingsChange = (
    nextDedup: boolean,
    nextMatchBy: MarcDedupMatchBy = dedupMatchBy,
    nextStrategy: MarcDedupStrategy = dedupStrategy,
  ) => {
    const indicesChanged =
      nextDedup !== deduplicate ||
      (nextDedup && (nextMatchBy !== dedupMatchBy || nextStrategy !== dedupStrategy));
    setDeduplicate(nextDedup);
    setDedupMatchBy(nextMatchBy);
    setDedupStrategy(nextStrategy);
    if (indicesChanged) {
      setDeletedIndices(new Set());
      setSelectedIndices(new Set());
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

  const handleOpenInWorkbench = async () => {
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
        return fetch(apiUrl('/api/delimited-to-marc/convert'), { method: 'POST', body: form });
      };
      let res = await send(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) res = await send(null);
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Could not build MARC21 records'));
      const blob = await res.blob();
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'mapped_records';
      const mrkFile = new File([blob], `${baseName}_mapped.mrk`, {
        type: 'text/plain;charset=utf-8',
      });
      onOpenInMarcWorkbench(mrkFile, 'Excel/CSV → MARC');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open in MARC21 Workbench.');
    } finally {
      setIsOpeningWorkbench(false);
    }
  };

  const handleExport = async () => {
    if (!file) return;
    setIsExporting(true);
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
        return fetch(apiUrl('/api/delimited-to-marc/convert'), { method: 'POST', body: form });
      };
      let res = await send(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) res = await send(null);
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Conversion failed'));

      const ext = outputFormat === 'marcxml' ? 'xml' : outputFormat;
      const fallback = `${file.name.replace(/\.[^.]+$/, '')}.${ext}`;
      const filename = parseContentDispositionFilename(res.headers.get('Content-Disposition'), fallback);
      const count = Number(res.headers.get('X-Record-Count') || recordCount);
      const warningsCount = Number(res.headers.get('X-Warnings-Count') || '0');
      const blob = await res.blob();
      downloadBlob(blob, filename);

      setSuccess(`Exported ${count.toLocaleString()} MARC21 records → ${filename}`);
      onRecordHistory({
        id: generateId(),
        tool: 'delimited',
        filename: file.name,
        outputFilename: filename,
        outputLabel: `Mapped ${outputFormat}`,
        recordCount: count,
        warningsCount,
        timestamp: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setIsExporting(false);
    }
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
    if (dropped) inspectFile(dropped);
  };

  const cellInputCls =
    'rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-1.5 py-0.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81]';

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
        accept=".xlsx,.xls,.csv,.tsv,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) inspectFile(f);
          e.target.value = '';
        }}
      />

      {isDragging && (
        <div className="absolute inset-0 z-40 bg-[#0F4C81]/10 dark:bg-blue-500/15 border-2 border-dashed border-[#0F4C81] dark:border-blue-400 flex items-center justify-center pointer-events-none">
          <div className="px-5 py-3 bg-white dark:bg-[#1B1E23] border border-[#0F4C81] dark:border-blue-400 text-xs font-semibold text-[#0F4C81] dark:text-blue-300">
            Drop any Excel (.xlsx, .xls) or CSV/TSV booklist to map into MARC21
          </div>
        </div>
      )}

      {!file ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-auto">
          <div className="w-full max-w-3xl">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E5E5] dark:border-[#262B33]">
              <div>
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Excel / CSV → MARC21 Field Mapper
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  Convert any regular booklist Excel or CSV (Title, Author, ISBN, URL) into Koha-ready MARC21 catalog records.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => inspectFile(createSampleFile('vendorCsv'))}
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
                  <span>Open Excel / CSV…</span>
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
                    className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 hover:text-[#0F4C81] cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download Sample .csv</span>
                  </button>
                </div>
              </div>
              <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#2A303A] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                <code>{SAMPLE_SNIPPETS.vendorCsv}</code>
              </pre>
            </div>

            <p className="mt-4 pt-3 border-t border-[#EFEFEF] dark:border-[#232830] font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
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
            <div className="h-9 px-2 border-b border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between gap-2 shrink-0">
              <div role="tablist" aria-label="Field mapper views" className="flex items-center gap-0.5 h-full">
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
                  text="Clear loaded spreadsheet, mappings, and deleted rows to start fresh."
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

            <div className="flex-1 min-h-0 overflow-hidden relative">
              {(isLoading || isPreviewing) && (
                <div className="absolute inset-0 z-20 bg-white/75 dark:bg-[#141619]/75 flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81] dark:text-blue-400" />
                  <span>{isLoading ? 'Inspecting spreadsheet columns…' : 'Generating MARC preview…'}</span>
                </div>
              )}

              {activeView === 'map' ? (
                <div className="h-full overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038] text-zinc-600 dark:text-zinc-300">
                      <tr>
                        <th className="py-1.5 px-3 w-10">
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
                        return (
                          <tr
                            key={m.sourceColumn}
                            className={m.enabled ? 'hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]' : 'opacity-55'}
                          >
                            <td className="py-1.5 px-3">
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
                                <div className="font-mono text-[10px] text-zinc-500 truncate">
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
                                    <span className="px-1 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-300 font-mono text-[10px] font-semibold cursor-help">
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
                  onInspectRecord={(rowIdx) => {
                    setPreviewQuery('');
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
                    onPageChange={(nextOffset, nextLimit) => {
                      setPreviewOffset(nextOffset);
                      if (nextLimit !== undefined) setPreviewLimit(nextLimit);
                    }}
                    onSearch={(q) => {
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
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] disabled:opacity-40 cursor-pointer"
                        >
                          {copiedPreview ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedPreview ? 'Copied' : 'Copy page'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => refreshMarcPreview(previewOffset, previewLimit, previewQuery)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] cursor-pointer"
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
                    totalCount={recordCount}
                    onDeleteSelected={handleDeleteSelected}
                    onClearSelection={() => setSelectedIndices(new Set())}
                    onRestoreAll={() => setDeletedIndices(new Set())}
                  />
                  <div className="flex-1 overflow-auto p-3 flex flex-col gap-3">
                    {previewRecords.length > 0 ? (
                      previewRecords.map((rec) => {
                        const isDeleted = deletedIndices.has(rec.index);
                        const isSelected = selectedIndices.has(rec.index);
                        return (
                          <div
                            key={rec.index}
                            className={`rounded border ${
                              isDeleted
                                ? 'border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20 opacity-65'
                                : isSelected
                                  ? 'border-[#0F4C81] dark:border-blue-500 bg-[#F7FAFE] dark:bg-[#161F2C]'
                                  : 'border-[#E0E0E0] dark:border-[#2A303A] bg-white dark:bg-[#141619]'
                            }`}
                          >
                            <div className="px-2.5 py-1.5 border-b border-[#EAEAEA] dark:border-[#242932] bg-[#F7F7F7] dark:bg-[#1B1E23] flex items-center justify-between gap-2 text-[11px]">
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
                                  <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                                    {rec.identifier}
                                  </span>
                                )}
                                {isDeleted && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 font-mono text-[9.5px] text-rose-700 dark:text-rose-300 shrink-0">
                                    Deleted
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleDeleteRow(rec.index)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium cursor-pointer shrink-0 ${
                                  isDeleted
                                    ? 'border border-emerald-600/60 text-emerald-700 dark:text-emerald-300 bg-white dark:bg-[#141619]'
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
                    ) : previewMrk ? (
                      <MarcSyntaxBlock text={previewMrk} />
                    ) : (
                      <p className="text-xs text-zinc-500">
                        {previewQuery.trim()
                          ? `No rows matched "${previewQuery}".`
                          : 'No MARC records generated yet.'}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Right Docked MARC Output Settings */}
          <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-[#DCDCDC] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col overflow-y-auto">
            <div className="h-9 px-3.5 border-b border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center text-xs font-semibold text-zinc-800 dark:text-zinc-200 shrink-0">
              MARC21 Output Settings
            </div>

            <div className="p-3.5 flex flex-col gap-3.5 text-xs">
              <div>
                <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                  Target MARC Format
                </div>
                <div className="grid grid-cols-3 rounded border border-[#D4D4D4] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5">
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
                        onClick={() => setOutputFormat(fmt)}
                        className={`w-full py-1 rounded font-mono text-xs cursor-pointer ${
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
                  text="Automatically builds the mandatory 24-character =LDR header with UTF-8 flag so Koha & MarcEdit read accents and records cleanly."
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={generateLeader} onChange={(e) => setGenerateLeader(e.target.checked)} className="accent-[#0F4C81]" />
                    <span>Valid 24-char UTF-8 Leader (=LDR)</span>
                  </label>
                </HoverTip>
                <HoverTip
                  side="left"
                  block
                  text="Automatically generates the 40-character =008 fixed field using each book's publication year and online/print status (needed for Koha search filters)."
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={generate008} onChange={(e) => setGenerate008(e.target.checked)} className="accent-[#0F4C81]" />
                    <span>40-char 008 fixed field</span>
                  </label>
                </HoverTip>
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
                      className="px-1.5 py-0.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-800 dark:text-zinc-200"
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
                    className="w-full rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </HoverTip>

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
                onClick={handleExport}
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
                      Export {outputFormat.toUpperCase()} ({Math.max(0, recordCount - deletedIndices.size).toLocaleString()} rec)
                    </span>
                  </>
                )}
              </button>

              {onOpenInMarcWorkbench && (
                <HoverTip
                  side="left"
                  block
                  heading="Advanced MARC21 Editing"
                  text="Converts your mapped spreadsheet rows (with Koha 952/942, RDA, optional ISBN enrichment & deletions applied) into .mrk and opens them straight inside MARC21 Workbench for Breaker editing, batch presets, authority lookup, and QA."
                >
                  <button
                    type="button"
                    onClick={handleOpenInWorkbench}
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

      <footer className="h-7 px-3 border-t border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between gap-4 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0 tabular-nums">
        <div className="flex items-center gap-3 truncate">
          <span className="truncate">{file ? `${file.name} (${formatFileSize(file.size)})` : 'No spreadsheet open'}</span>
          {recordCount > 0 && (
            <>
              <span>·</span>
              <span>{recordCount.toLocaleString()} rows</span>
              <span>·</span>
              <span>{mappedCount} mapped cols</span>
            </>
          )}
        </div>
        <span className="shrink-0">Excel / CSV → MARC21 · UTF-8 · max {limits.maxFileSizeMb} MB</span>
      </footer>
    </div>
  );
}
