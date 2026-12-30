import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { enrichDublinCoreApi, exportEnrichedDublinCoreApi } from '../api';
import type { DcBulkFillMap, DcCellEditsMap, DcCustomColumn } from '../types';
import { downloadBlob } from '../utils';
import HoverTip from './HoverTip';

interface ScholarlyEnrichPanelProps {
  module: 'scopus' | 'wos' | 'citations';
  file: File;
  totalRows: number;
  getSessionId?: () => string | null;
  onSessionExpired?: () => void;
  collectionHandle: string;
  maxAuthors: number;
  deduplicate: boolean;
  dedupMatchBy?: string;
  dedupStrategy?: string;
  wosIdField?: string;
  csvEncoding: string;
  outputFormat?: 'csv' | 'xlsx';
  isMarcTarget?: boolean;
  deletedIndices?: number[];
  customColumns?: DcCustomColumn[];
  bulkFill?: DcBulkFillMap;
  cellEdits?: DcCellEditsMap;
  includeColumns?: string[];
  filterQuery?: string;
  yearFrom?: string;
  yearTo?: string;
  onEnrichedPatches?: (
    header: string[],
    patches: Record<number, string[]>,
    retractedRowIndices: number[],
  ) => void;
  onRetractedChange?: (rowIndices: number[]) => void;
  onDeleteRetracted?: (rowIndices: number[]) => void;
  onDownloaded?: (filename: string, recordCount: number) => void;
}

interface CumulativeTotals {
  checked: number;
  abstractsAdded: number;
  keywordsAdded: number;
  doisFound: number;
  oaLinksFound: number;
  doajVerified: number;
  retractedCount: number;
}

const EMPTY_TOTALS: CumulativeTotals = {
  checked: 0,
  abstractsAdded: 0,
  keywordsAdded: 0,
  doisFound: 0,
  oaLinksFound: 0,
  doajVerified: 0,
  retractedCount: 0,
};

export default function ScholarlyEnrichPanel({
  module,
  file,
  totalRows,
  getSessionId,
  onSessionExpired,
  collectionHandle,
  maxAuthors,
  deduplicate,
  dedupMatchBy,
  dedupStrategy,
  wosIdField,
  csvEncoding,
  outputFormat = 'csv',
  isMarcTarget = false,
  deletedIndices,
  customColumns,
  bulkFill,
  cellEdits,
  includeColumns,
  filterQuery,
  yearFrom,
  yearTo,
  onEnrichedPatches,
  onRetractedChange,
  onDeleteRetracted,
  onDownloaded,
}: ScholarlyEnrichPanelProps) {
  const [enrichAbstracts, setEnrichAbstracts] = useState(true);
  const [enrichUnpaywall, setEnrichUnpaywall] = useState(true);
  const [findMissingDois, setFindMissingDois] = useState(true);
  const [checkRetractions, setCheckRetractions] = useState(true);
  const [verifyDoaj, setVerifyDoaj] = useState(true);
  const [batchChoice, setBatchChoice] = useState<'25' | '50' | '100' | '500' | 'all'>('25');

  const [isEnriching, setIsEnriching] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [nextStartRow, setNextStartRow] = useState(0);
  const [enrichedHeader, setEnrichedHeader] = useState<string[] | null>(null);
  const [patches, setPatches] = useState<Record<number, string[]>>({});
  const [totals, setTotals] = useState<CumulativeTotals>(EMPTY_TOTALS);
  const [retractions, setRetractions] = useState<
    { rowIndex: number; doi: string; title: string }[]
  >([]);
  const [progress, setProgress] = useState<{ done: number; target: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const effectiveTotal = Math.max(0, totalRows);
  const effectiveStart = nextStartRow >= effectiveTotal ? 0 : nextStartRow;
  const remaining = Math.max(0, effectiveTotal - effectiveStart);
  const batchTargetCount =
    batchChoice === 'all' ? remaining : Math.min(Number(batchChoice), remaining);
  const batchEndNum = effectiveStart + batchTargetCount;

  const handleReset = () => {
    setNextStartRow(0);
    setEnrichedHeader(null);
    setPatches({});
    setTotals(EMPTY_TOTALS);
    setRetractions([]);
    setError(null);
    onRetractedChange?.([]);
    onEnrichedPatches?.([], {}, []);
  };

  const runChunkedEnrich = async () => {
    if (effectiveTotal === 0 || batchTargetCount === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsEnriching(true);
    setError(null);

    const CHUNK_SIZE = 25;
    const isRestarting = nextStartRow >= effectiveTotal;
    let cursor = effectiveStart;
    const stopAt = effectiveStart + batchTargetCount;

    let accHeader: string[] = isRestarting ? [] : [...(enrichedHeader || [])];
    let accPatches: Record<number, string[]> = isRestarting ? {} : { ...patches };
    let accTotals: CumulativeTotals = isRestarting ? { ...EMPTY_TOTALS } : { ...totals };
    const retractionMap = new Map<number, { rowIndex: number; doi: string; title: string }>();
    if (!isRestarting) {
      for (const r of retractions) retractionMap.set(r.rowIndex, r);
    }

    setProgress({ done: 0, target: batchTargetCount });

    try {
      while (cursor < stopAt && !controller.signal.aborted) {
        const chunkCount = Math.min(CHUNK_SIZE, stopAt - cursor);
        const res = await enrichDublinCoreApi({
          module,
          file,
          sessionId: getSessionId ? getSessionId() : null,
          collectionHandle,
          maxAuthors,
          deduplicate,
          dedupMatchBy,
          dedupStrategy,
          wosIdField,
          csvEncoding,
          enrichAbstracts,
          enrichUnpaywall,
          findMissingDois,
          checkRetractions,
          verifyDoaj,
          startRow: cursor,
          maxRows: chunkCount,
          download: false,
          deletedIndices,
          customColumns,
          bulkFill,
          cellEdits,
          onSessionExpired,
          signal: controller.signal,
        });
        if (controller.signal.aborted || 'blob' in res) break;

        // Union headers cleanly so toggling checkboxes between chunks never misaligns columns
        const nextHeader =
          accHeader.length === 0
            ? [...res.header]
            : [...accHeader, ...res.header.filter((col) => !accHeader.includes(col))];

        if (nextHeader.length > accHeader.length && accHeader.length > 0) {
          const resized: Record<number, string[]> = {};
          for (const [k, row] of Object.entries(accPatches)) {
            const copy = [...row];
            while (copy.length < nextHeader.length) copy.push('');
            resized[Number(k)] = copy;
          }
          accPatches = resized;
        }
        accHeader = nextHeader;

        const resColMap = res.header.map((col) => accHeader.indexOf(col));
        res.rows.forEach((rowArr, i) => {
          const aligned = new Array(accHeader.length).fill('');
          for (let c = 0; c < rowArr.length; c += 1) {
            const targetIdx = resColMap[c];
            if (targetIdx >= 0) aligned[targetIdx] = rowArr[c] ?? '';
          }
          accPatches[res.startRow + i] = aligned;
        });

        accTotals = {
          checked: accTotals.checked + res.stats.checked,
          abstractsAdded: accTotals.abstractsAdded + res.stats.abstractsAdded,
          keywordsAdded: accTotals.keywordsAdded + res.stats.keywordsAdded,
          doisFound: accTotals.doisFound + res.stats.doisFound,
          oaLinksFound: accTotals.oaLinksFound + res.stats.oaLinksFound,
          doajVerified: accTotals.doajVerified + res.stats.doajVerified,
          retractedCount: accTotals.retractedCount + res.stats.retractedCount,
        };
        for (const r of res.retractions || []) {
          retractionMap.set(r.rowIndex, r);
        }

        cursor = res.endRow;
        setEnrichedHeader([...accHeader]);
        setPatches({ ...accPatches });
        setTotals({ ...accTotals });
        const nextRetracted = [...retractionMap.values()];
        const nextRetractedIndices = nextRetracted.map((r) => r.rowIndex);
        setRetractions(nextRetracted);
        onRetractedChange?.(nextRetractedIndices);
        setNextStartRow(cursor);
        setProgress({ done: Math.min(batchTargetCount, cursor - effectiveStart), target: batchTargetCount });
        onEnrichedPatches?.([...accHeader], { ...accPatches }, nextRetractedIndices);

        if (!res.hasMore || res.rows.length === 0) break;
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Enrichment failed.');
      }
    } finally {
      setIsEnriching(false);
      setProgress(null);
    }
  };

  const handleDownloadEnriched = async () => {
    if (!enrichedHeader || Object.keys(patches).length === 0) return;
    setIsDownloading(true);
    setError(null);
    try {
      const res = await exportEnrichedDublinCoreApi({
        module,
        file,
        sessionId: getSessionId ? getSessionId() : null,
        collectionHandle,
        maxAuthors,
        deduplicate,
        dedupMatchBy,
        dedupStrategy,
        wosIdField,
        csvEncoding,
        outputFormat,
        enrichedHeader,
        patches,
        deletedIndices,
        customColumns,
        bulkFill,
        cellEdits,
        includeColumns,
        filterQuery,
        yearFrom,
        yearTo,
        onSessionExpired,
      });
      downloadBlob(res.blob, res.filename);
      onDownloaded?.(res.filename, res.recordCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export enriched CSV.');
    } finally {
      setIsDownloading(false);
    }
  };

  const enrichedRowCount = Object.keys(patches).length;
  const actionLabel =
    effectiveTotal === 0
      ? 'Enrich'
      : nextStartRow > 0 && nextStartRow < effectiveTotal
        ? batchChoice === 'all'
          ? `Enrich Remaining (#${effectiveStart + 1}–#${effectiveTotal})`
          : `Enrich Next ${batchTargetCount} (#${effectiveStart + 1}–#${batchEndNum})`
        : batchChoice === 'all'
          ? `Enrich All (${effectiveTotal.toLocaleString()})`
          : `Enrich #1–#${batchEndNum}`;

  return (
    <div className="p-2.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] flex flex-col gap-2">
      <div className="flex items-center justify-between gap-1">
        <HoverTip
          side="left"
          heading="Resumable Free Open APIs Enrichment"
          text="Enriches records in safe 25-row chunks using OpenAlex, Unpaywall, CrossRef, DOAJ, DataCite & Europe PMC (zero timeouts on 3,000+ rows). Click again to seamlessly enrich the next batch (#26–#50, #51–#75…). Never overwrites existing fields."
        >
          <span className="inline-flex items-center gap-1 font-semibold text-[11px] text-zinc-800 dark:text-zinc-200 cursor-help">
            <Sparkles className="h-3 w-3 text-[#0F4C81] dark:text-blue-400" />
            <span>Open APIs Enrich &amp; Audit</span>
          </span>
        </HoverTip>

        <HoverTip
          side="left"
          heading="Batch Size per Run"
          text="Pick how many rows to enrich on each click (runs automatically in safe 25-row chunks). Click again to seamlessly continue the next batch (#26–#50, #51–#75…)."
        >
          <select
            aria-label="Enrichment batch size"
            value={batchChoice}
            disabled={isEnriching}
            onChange={(e) =>
              setBatchChoice(e.target.value as '25' | '50' | '100' | '500' | 'all')
            }
            className="px-1.5 py-0.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-[#F8F8F8] dark:bg-[#1B1E23] font-mono text-[10px] text-zinc-800 dark:text-zinc-200"
          >
            <option value="25">25 rows</option>
            <option value="50">50 rows</option>
            <option value="100">100 rows</option>
            <option value="500">500 rows</option>
            <option value="all">All ({effectiveTotal.toLocaleString()})</option>
          </select>
        </HoverTip>
      </div>

      <div className="flex flex-col gap-1 text-[11px] text-zinc-700 dark:text-zinc-300">
        <HoverTip
          side="left"
          block
          text="Fills missing abstracts, keywords, publisher, and ISSN using OpenAlex (with DataCite & Europe PMC fallback)."
        >
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={enrichAbstracts}
              onChange={(e) => setEnrichAbstracts(e.target.checked)}
              className="accent-[#0F4C81]"
            />
            <span>Abstracts &amp; keywords (OpenAlex)</span>
          </label>
        </HoverTip>
        <HoverTip
          side="left"
          block
          text="Queries Unpaywall by DOI to fill legal Open Access status, exact Creative Commons license URI (dc.rights.uri), and free legal PDF URL (oa_pdf_url)."
        >
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={enrichUnpaywall}
              onChange={(e) => setEnrichUnpaywall(e.target.checked)}
              className="accent-[#0F4C81]"
            />
            <span>OA license &amp; PDF URLs (Unpaywall)</span>
          </label>
        </HoverTip>
        <HoverTip
          side="left"
          block
          text="Uses CrossRef to locate missing DOIs by title/author and flags any Retracted papers before DSpace import."
        >
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={findMissingDois && checkRetractions}
              onChange={(e) => {
                setFindMissingDois(e.target.checked);
                setCheckRetractions(e.target.checked);
              }}
              className="accent-[#0F4C81]"
            />
            <span>Missing DOIs &amp; Retractions (CrossRef)</span>
          </label>
        </HoverTip>
        <HoverTip
          side="left"
          block
          text="Checks each journal ISSN against DOAJ (Directory of Open Access Journals) and adds a doaj_oa_journal verification column."
        >
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={verifyDoaj}
              onChange={(e) => setVerifyDoaj(e.target.checked)}
              className="accent-[#0F4C81]"
            />
            <span>Verify OA journals (DOAJ)</span>
          </label>
        </HoverTip>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={isEnriching || isDownloading || effectiveTotal === 0}
          onClick={runChunkedEnrich}
          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white disabled:opacity-45 font-medium text-[11px] cursor-pointer"
        >
          {isEnriching ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Sparkles className="h-3 w-3" />
          )}
          <span className="truncate">{isEnriching ? 'Enriching…' : actionLabel}</span>
        </button>

        {isEnriching ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            title="Stop after the current chunk and keep all enriched rows so far"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] font-medium cursor-pointer shrink-0"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            <span>Stop</span>
          </button>
        ) : (
          nextStartRow > 0 && (
            <HoverTip side="left" text="Reset enrichment progress back to row #1.">
              <button
                type="button"
                onClick={handleReset}
                className="p-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer shrink-0"
                aria-label="Reset enrichment cursor"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </HoverTip>
          )
        )}
      </div>

      {/* Live Chunked Progress Bar */}
      {isEnriching && progress && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between font-mono text-[10px] text-[#0F4C81] dark:text-blue-300 tabular-nums">
            <span>
              Chunk {progress.done}/{progress.target} ({Math.round((progress.done / Math.max(1, progress.target)) * 100)}%)
            </span>
            <span>Total done: {enrichedRowCount}/{effectiveTotal}</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#E5EAF0] dark:bg-[#252A33] overflow-hidden">
            <div
              className="h-full bg-[#0F4C81] dark:bg-blue-500 transition-all duration-300"
              style={{
                width: `${Math.min(100, Math.round((progress.done / Math.max(1, progress.target)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-[11px] text-rose-700 dark:text-rose-400">
          {error}
        </p>
      )}

      {enrichedRowCount > 0 && (
        <div className="pt-1.5 border-t border-[#EBEBEB] dark:border-[#242932] flex flex-col gap-1.5 text-[11px]">
          <div className="flex items-start gap-1 text-emerald-800 dark:text-emerald-300 font-mono text-[10px]">
            <CheckCircle2 className="h-3 w-3 shrink-0 mt-0.5" />
            <span>
              Enriched {enrichedRowCount.toLocaleString()}/{effectiveTotal.toLocaleString()} rows: +{totals.abstractsAdded} abs · +{totals.doisFound} DOIs · {totals.oaLinksFound} OA PDFs · {totals.doajVerified} DOAJ
            </span>
          </div>

          {retractions.length > 0 && (
            <div className="p-2 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 text-[10px] space-y-1">
              <div className="font-semibold inline-flex items-center gap-1">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>{retractions.length} Retracted paper(s) detected!</span>
              </div>
              {retractions.slice(0, 3).map((r) => (
                <div key={r.rowIndex} className="truncate font-mono">
                  Row #{r.rowIndex + 1}: {r.title || r.doi}
                </div>
              ))}
              {onDeleteRetracted && (
                <button
                  type="button"
                  onClick={() => onDeleteRetracted(retractions.map((r) => r.rowIndex))}
                  className="mt-1 w-full inline-flex items-center justify-center gap-1 py-1 px-2 rounded bg-rose-600 hover:bg-rose-700 text-white font-medium text-[10.5px] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>
                    Delete {retractions.length} Retracted Paper{retractions.length === 1 ? '' : 's'}
                  </span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={
              isDownloading ||
              isEnriching ||
              (effectiveTotal > 0 && (deletedIndices?.length ?? 0) >= effectiveTotal)
            }
            onClick={handleDownloadEnriched}
            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white font-medium text-[11px] cursor-pointer"
          >
            {isDownloading ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Download className="h-3 w-3" />
            )}
            <span>
              {isMarcTarget
                ? `Download Enriched DSpace CSV (${enrichedRowCount.toLocaleString()})`
                : `Download Full ${outputFormat.toUpperCase()} (${enrichedRowCount.toLocaleString()} enriched)`}
            </span>
          </button>
          {isMarcTarget && (
            <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
              Enriched fields are already synced into MARC21 Preview — use <strong>Export MARC</strong> below to download enriched MARC.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
