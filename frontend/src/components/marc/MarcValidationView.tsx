import {
  BookOpenCheck,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import type { FixableWarningKind, PreviewResult } from '../../types';
import HoverTip from '../HoverTip';

interface MarcValidationViewProps {
  preview: PreviewResult;
  kohaMode: boolean;
  isEnriching: boolean;
  isExportingQa: boolean;
  isQuickFixQueued: (fixable: FixableWarningKind) => boolean;
  onToggleKohaMode: (checked: boolean) => void;
  onEnrichBatch: (indices: number[]) => void;
  onCancelEnrich: () => void;
  onDownloadQaReport: () => void;
  onInspectRecord: (recordIndex: number) => void;
  onQuickFix: (fixable: FixableWarningKind) => void;
}

export default function MarcValidationView({
  preview,
  kohaMode,
  isEnriching,
  isExportingQa,
  isQuickFixQueued,
  onToggleKohaMode,
  onEnrichBatch,
  onCancelEnrich,
  onDownloadQaReport,
  onInspectRecord,
  onQuickFix,
}: MarcValidationViewProps) {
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

        <div className="flex items-center gap-1.5">
          {isEnriching && (
            <button
              type="button"
              onClick={onCancelEnrich}
              className="px-2 py-1 text-[11px] font-medium rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 cursor-pointer"
            >
              Cancel
            </button>
          )}
          <HoverTip
            side="bottom"
            heading="Live ISBN / DOI Metadata Enrichment"
            text="Looks up each book's ISBN (020$a) or DOI in free OpenLibrary & CrossRef databases and fills missing publisher (264), pages (300), abstract (520), and subjects (650) without overwriting existing data."
          >
            <button
              type="button"
              disabled={isEnriching}
              onClick={() =>
                onEnrichBatch(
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
          </HoverTip>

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
