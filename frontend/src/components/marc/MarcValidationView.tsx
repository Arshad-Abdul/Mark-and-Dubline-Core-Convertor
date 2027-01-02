import { useState } from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Square,
  Wrench,
} from 'lucide-react';
import type { FixableWarningKind, PreviewResult } from '../../types';
import HoverTip from '../HoverTip';

export interface MarcEnrichProgress {
  done: number;
  total: number;
  enriched: number;
  modeLabel: string;
}

export interface MarcEnrichCursor {
  full: number;
  doab: number;
  viaf: number;
}

interface MarcValidationViewProps {
  preview: PreviewResult;
  kohaMode: boolean;
  isEnriching: boolean;
  enrichProgress: MarcEnrichProgress | null;
  enrichCursor: MarcEnrichCursor;
  isExportingQa: boolean;
  isQuickFixQueued: (fixable: FixableWarningKind) => boolean;
  onToggleKohaMode: (checked: boolean) => void;
  onEnrichBatch: (
    indices: number[],
    flags?: { includeCoverLink?: boolean; doabOnly?: boolean; standardizeAuthors?: boolean },
  ) => void;
  onResetEnrichCursor: () => void;
  onCancelEnrich: () => void;
  onDownloadQaReport: () => void;
  onInspectRecord: (recordIndex: number) => void;
  onQuickFix: (fixable: FixableWarningKind) => void;
}

export default function MarcValidationView({
  preview,
  kohaMode,
  isEnriching,
  enrichProgress,
  enrichCursor,
  isExportingQa,
  isQuickFixQueued,
  onToggleKohaMode,
  onEnrichBatch,
  onResetEnrichCursor,
  onCancelEnrich,
  onDownloadQaReport,
  onInspectRecord,
  onQuickFix,
}: MarcValidationViewProps) {
  const [batchSize, setBatchSize] = useState<'10' | '25' | '50' | '100' | 'all'>('25');
  const [includeCoverLink, setIncludeCoverLink] = useState(false);

  const computeRange = (cursorStart: number) => {
    const total = preview.recordCount;
    const start = cursorStart >= total ? 0 : cursorStart;
    const count =
      batchSize === 'all' ? total - start : Math.min(Number(batchSize), total - start);
    const indices = Array.from({ length: Math.max(0, count) }, (_, i) => start + i);
    return { start, end: start + indices.length, indices };
  };

  const fullRange = computeRange(enrichCursor.full);
  const doabRange = computeRange(enrichCursor.doab);
  const viafRange = computeRange(enrichCursor.viaf);
  const fullAllChecked = preview.recordCount > 0 && enrichCursor.full >= preview.recordCount;
  const doabAllChecked = preview.recordCount > 0 && enrichCursor.doab >= preview.recordCount;
  const viafAllChecked = preview.recordCount > 0 && enrichCursor.viaf >= preview.recordCount;

  const rangeLabel = (
    r: { start: number; end: number; indices: number[] },
    verb: string,
    allDone: boolean,
  ) => {
    if (preview.recordCount === 0) return verb;
    if (allDone) {
      return batchSize === 'all' || preview.recordCount <= Number(batchSize)
        ? `Re-check All (${preview.recordCount.toLocaleString()})`
        : `Re-check #1–#${r.end}`;
    }
    if (batchSize === 'all' && r.start === 0) return `${verb} All (${preview.recordCount.toLocaleString()})`;
    if (r.start > 0) return `${verb} Next ${r.indices.length} (#${r.start + 1}–#${r.end})`;
    return `${verb} #1–#${r.end}`;
  };

  const hasCursorProgress =
    enrichCursor.full > 0 || enrichCursor.doab > 0 || enrichCursor.viaf > 0;

  return (
    <div className="h-full flex flex-col">
      <div className="px-4 py-2 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <HoverTip
            side="bottom"
            heading="Koha Framework Check"
            text="Runs extra checks required by Koha ILS before staging import: verifies 40-char 008 fixed field, 942$c biblio item type, and 952$a/$b/$y holdings subfields."
          >
            <label className="inline-flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={kohaMode}
                onChange={(e) => onToggleKohaMode(e.target.checked)}
                className="accent-[#0F4C81]"
              />
              <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
              <span>Koha Framework Check (008 / 942$c / 952)</span>
            </label>
          </HoverTip>

          {preview.kohaReadiness && (
            <HoverTip
              side="bottom"
              text="Percentage of records in this file that pass all required Koha staging checks (008, 942$c, and valid 952 holdings)."
            >
              <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums cursor-help">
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
            </HoverTip>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <HoverTip
            side="bottom"
            heading="Resumable Batch Size"
            text="Choose how many records to enrich per click (10, 25, 50, 100, or All). Runs automatically in 25-record chunks with live progress — click again to seamlessly continue the next batch (#26–#50, #51–#75…)."
          >
            <select
              aria-label="Enrichment batch size"
              value={batchSize}
              disabled={isEnriching}
              onChange={(e) =>
                setBatchSize(e.target.value as '10' | '25' | '50' | '100' | 'all')
              }
              className="px-1.5 py-1 text-[11px] rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-800 dark:text-zinc-200 disabled:opacity-45 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            >
              <option value="10">10 recs</option>
              <option value="25">25 recs</option>
              <option value="50">50 recs</option>
              <option value="100">100 recs</option>
              <option value="all">All ({preview.recordCount.toLocaleString()})</option>
            </select>
          </HoverTip>

          <HoverTip
            side="bottom"
            heading="Include Book Cover Link (856 42)"
            text="Also adds a verified OpenLibrary / Google Books cover URL in =856 42$u alongside bibliographic enrichment."
          >
            <label className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeCoverLink}
                disabled={isEnriching}
                onChange={(e) => setIncludeCoverLink(e.target.checked)}
                className="accent-[#0F4C81]"
              />
              <span>+ Cover 856</span>
            </label>
          </HoverTip>

          <HoverTip
            side="bottom"
            heading="7-API Book & DOI Enrichment (Resumable)"
            text="Looks up ISBN/DOI across Library of Congress SRU, Harvard LibraryCloud, OpenLibrary, Google Books, DOAB, CrossRef & DataCite — fills missing 050/082 call numbers, 264 publisher, 300 pages, 505 TOC, 506/540 OA license, 520 abstract & 650 subjects. Automatically advances to the next batch on each click."
          >
            <button
              type="button"
              disabled={isEnriching || preview.recordCount === 0}
              onClick={() => onEnrichBatch(fullRange.indices, { includeCoverLink })}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-200 hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer"
            >
              {isEnriching ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <BookOpenCheck className="h-3 w-3 text-[#0F4C81] dark:text-blue-400" />
              )}
              <span>{rangeLabel(fullRange, 'Enrich', fullAllChecked)}</span>
            </button>
          </HoverTip>

          <HoverTip
            side="bottom"
            heading="Tag Open Access Books (Unpaywall / DOAB)"
            text="Checks this batch via Unpaywall (indexing DOAB & OAPEN) + CrossRef DOI resolution and automatically adds 506 Open Access status, 540 Creative Commons license, and verified free 856$u links."
          >
            <button
              type="button"
              disabled={isEnriching || preview.recordCount === 0}
              onClick={() => onEnrichBatch(doabRange.indices, { doabOnly: true })}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-200 hover:border-emerald-600 disabled:opacity-45 cursor-pointer"
            >
              <span>
                {doabAllChecked
                  ? 'Re-check OA'
                  : doabRange.start > 0
                    ? `OA #${doabRange.start + 1}–#${doabRange.end}`
                    : 'Tag OA (Unpaywall/DOAB)'}
              </span>
            </button>
          </HoverTip>

          <HoverTip
            side="bottom"
            heading="Standardize Authors (VIAF)"
            text="Looks up 100/700 authors in VIAF (Virtual International Authority File) to standardize name headings and attach official $0 VIAF authority URIs."
          >
            <button
              type="button"
              disabled={isEnriching || preview.recordCount === 0}
              onClick={() => onEnrichBatch(viafRange.indices, { standardizeAuthors: true })}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-200 hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer"
            >
              <span>
                {viafAllChecked
                  ? 'Re-check VIAF'
                  : viafRange.start > 0
                    ? `VIAF #${viafRange.start + 1}–#${viafRange.end}`
                    : 'Authors (VIAF)'}
              </span>
            </button>
          </HoverTip>

          {hasCursorProgress && !isEnriching && (
            <HoverTip side="bottom" text="Reset batch enrichment cursor back to Record #1.">
              <button
                type="button"
                onClick={onResetEnrichCursor}
                className="inline-flex items-center gap-0.5 px-1.5 py-1 text-[11px] rounded border border-[#CECECE] dark:border-[#323842] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>#1</span>
              </button>
            </HoverTip>
          )}

          <HoverTip
            side="bottom"
            heading="Download QA Audit Report (.xlsx)"
            text="Exports a multi-sheet Excel audit workbook with Summary & Koha readiness, Tag Statistics, and every validation warning — ready to share with vendors or library heads."
          >
            <button
              type="button"
              disabled={isExportingQa}
              onClick={onDownloadQaReport}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-[#0F4C81] dark:bg-blue-600 text-white hover:bg-[#0B3B66] disabled:opacity-45 cursor-pointer"
            >
              {isExportingQa ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3 w-3" />
              )}
              <span>Download QA Report (.xlsx)</span>
            </button>
          </HoverTip>
        </div>
      </div>

      {/* Live Chunked Enrichment Progress Bar */}
      {isEnriching && enrichProgress && (
        <div className="px-4 py-2 border-b border-[#0F4C81]/30 dark:border-blue-500/30 bg-[#EEF4FA] dark:bg-[#16202C] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex-1 min-w-[200px]">
            <div className="flex items-center justify-between gap-2 mb-1 text-[11px]">
              <span className="font-medium text-[#0F4C81] dark:text-blue-300 inline-flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin" />
                Enriching {enrichProgress.done.toLocaleString()} / {enrichProgress.total.toLocaleString()} (
                {Math.round((enrichProgress.done / Math.max(1, enrichProgress.total)) * 100)}%) ·{' '}
                {enrichProgress.enriched.toLocaleString()} updated ({enrichProgress.modeLabel})
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/80 dark:bg-[#252A33] overflow-hidden">
              <div
                className="h-full bg-[#0F4C81] dark:bg-blue-500 transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.round((enrichProgress.done / Math.max(1, enrichProgress.total)) * 100))}%`,
                }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelEnrich}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-rose-300 dark:border-rose-800 bg-white dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 hover:bg-rose-50 dark:hover:bg-rose-950/80 cursor-pointer shrink-0"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            <span>Stop &amp; Keep Enriched</span>
          </button>
        </div>
      )}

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
              {preview.recordCount.toLocaleString()} {preview.recordCount === 1 ? 'record' : 'records'}.
            </span>
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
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
                      onClick={() => onInspectRecord(w.recordIndex)}
                      className="text-[11px] font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer mr-2.5"
                    >
                      Inspect
                    </button>
                    {w.fixable && (
                      <button
                        type="button"
                        disabled={isQuickFixQueued(w.fixable)}
                        onClick={() => onQuickFix(w.fixable!)}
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
  );
}
