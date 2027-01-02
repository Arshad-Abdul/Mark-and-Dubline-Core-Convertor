import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import type { DcQaIssue, DcQaIssueKind, DcQaSummary } from '../types';
import { downloadBlob } from '../utils';
import HoverTip from './HoverTip';

interface DublinCoreQaViewProps {
  summary?: DcQaSummary;
  issues?: DcQaIssue[];
  flaggedByKind?: Record<string, number[]>;
  truncated?: boolean;
  deletedIndices: Set<number>;
  onDeleteIndices: (indices: number[]) => void;
  onRestoreIndices: (indices: number[]) => void;
  onInspectRow: (rowIndex: number) => void;
  filename?: string;
}

const KIND_META: {
  kind: DcQaIssueKind;
  label: string;
  severity: 'error' | 'warning' | 'info';
}[] = [
  { kind: 'retracted', label: 'Retracted', severity: 'error' },
  { kind: 'missingTitle', label: 'Missing Title', severity: 'error' },
  { kind: 'oversizedField', label: 'Oversized >32K', severity: 'error' },
  { kind: 'missingAuthor', label: 'Missing Author', severity: 'warning' },
  { kind: 'invalidYear', label: 'Invalid/No Year', severity: 'warning' },
  { kind: 'missingDoi', label: 'Missing DOI', severity: 'info' },
  { kind: 'missingAbstract', label: 'Missing Abstract', severity: 'info' },
];

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export default function DublinCoreQaView({
  summary,
  issues = [],
  flaggedByKind,
  truncated = false,
  deletedIndices,
  onDeleteIndices,
  onRestoreIndices,
  onInspectRow,
  filename = 'dublin_core',
}: DublinCoreQaViewProps) {
  const [kindFilter, setKindFilter] = useState<'ALL' | DcQaIssueKind>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const effectiveKind =
    kindFilter !== 'ALL' && summary && (summary[kindFilter] ?? 0) === 0 ? 'ALL' : kindFilter;

  const filteredIssues = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const qNum = q.replace(/^#/, '');
    return issues.filter((it) => {
      if (effectiveKind !== 'ALL' && it.kind !== effectiveKind) return false;
      if (!q) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        it.field.toLowerCase().includes(q) ||
        it.message.toLowerCase().includes(q) ||
        (qNum !== '' && String(it.rowIndex + 1) === qNum)
      );
    });
  }, [effectiveKind, issues, searchTerm]);

  const flaggedActiveRows = useMemo(() => {
    const set = new Set<number>();
    if (!searchTerm.trim() && flaggedByKind) {
      if (effectiveKind === 'ALL') {
        for (const list of Object.values(flaggedByKind)) {
          for (const idx of list) {
            if (!deletedIndices.has(idx)) set.add(idx);
          }
        }
      } else {
        for (const idx of flaggedByKind[effectiveKind] || []) {
          if (!deletedIndices.has(idx)) set.add(idx);
        }
      }
      return Array.from(set);
    }
    for (const it of filteredIssues) {
      if (!deletedIndices.has(it.rowIndex)) set.add(it.rowIndex);
    }
    return Array.from(set);
  }, [deletedIndices, effectiveKind, filteredIssues, flaggedByKind, searchTerm]);

  const handleDownloadCsv = () => {
    if (issues.length === 0) return;
    const header = ['Row #', 'Severity', 'Category', 'DSpace Field', 'Title', 'Issue', 'Status'];
    const lines = [header.map(csvEscape).join(',')];
    for (const it of issues) {
      lines.push(
        [
          it.rowIndex + 1,
          it.severity.toUpperCase(),
          it.kind,
          it.field,
          it.title,
          it.message,
          deletedIndices.has(it.rowIndex) ? 'Deleted' : 'Active',
        ]
          .map(csvEscape)
          .join(','),
      );
    }
    const base = filename.replace(/\.[^.]+$/, '') || 'dublin_core';
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    downloadBlob(blob, `${base}_dspace_qa_report.csv`);
  };

  if (!summary) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-500">
        No quality audit data available yet.
      </div>
    );
  }

  const readinessPct =
    summary.totalActive > 0
      ? Math.round((summary.cleanRows / summary.totalActive) * 100)
      : 100;

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#141619]">
      {/* Summary & Action Toolbar */}
      <div className="px-3 py-2 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F6F7F9] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <span className="text-zinc-700 dark:text-zinc-300">
            DSpace QA:{' '}
            <strong
              className={
                readinessPct === 100
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-[#0F4C81] dark:text-blue-300'
              }
            >
              {summary.cleanRows.toLocaleString()}/{summary.totalActive.toLocaleString()} clean ({readinessPct}%)
            </strong>
          </span>
          {summary.totalIssues > 0 && (
            <span className="text-amber-800 dark:text-amber-300">
              {summary.totalIssues.toLocaleString()} issue{summary.totalIssues === 1 ? '' : 's'} flagged
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {flaggedActiveRows.length > 0 && (
            <HoverTip
              side="bottom"
              text="Marks every currently filtered flagged row as deleted (non-destructive — restore anytime from Data Grid or Restore All)."
            >
              <button
                type="button"
                onClick={() => onDeleteIndices(flaggedActiveRows)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>
                  Delete {flaggedActiveRows.length.toLocaleString()} Flagged Row
                  {flaggedActiveRows.length === 1 ? '' : 's'}
                </span>
              </button>
            </HoverTip>
          )}
          {issues.length > 0 && (
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] font-medium cursor-pointer"
            >
              <Download className="h-3 w-3" />
              <span>QA Report (.csv)</span>
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Pills + Search */}
      <div className="px-3 py-1.5 border-b border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setKindFilter('ALL')}
            className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
              effectiveKind === 'ALL'
                ? 'bg-[#0F4C81] dark:bg-blue-600 text-white'
                : 'bg-[#F0F0F0] dark:bg-[#222730] text-zinc-700 dark:text-zinc-300'
            }`}
          >
            All ({summary.totalIssues.toLocaleString()})
          </button>
          {KIND_META.map(({ kind, label, severity }) => {
            const cnt = summary[kind] ?? 0;
            if (cnt === 0) return null;
            const active = effectiveKind === kind;
            const colorCls = active
              ? 'bg-[#0F4C81] dark:bg-blue-600 text-white'
              : severity === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                : severity === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                  : 'bg-[#F0F0F0] dark:bg-[#222730] text-zinc-700 dark:text-zinc-300';
            return (
              <button
                key={kind}
                type="button"
                onClick={() => setKindFilter(kind)}
                className={`px-2 py-0.5 rounded font-medium cursor-pointer ${colorCls}`}
              >
                {label} ({cnt.toLocaleString()})
              </button>
            );
          })}
        </div>

        <div className="relative">
          <Search className="h-3 w-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Filter QA issues"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter QA issues…"
            className="pl-6 pr-2 py-0.5 w-44 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
          />
        </div>
      </div>

      {truncated && (
        <div className="px-3 py-1 border-b border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-900 dark:text-amber-200 shrink-0">
          Showing first {issues.length.toLocaleString()} of {summary.totalIssues.toLocaleString()} issues.
        </div>
      )}

      {/* Issues Table */}
      <div className="flex-1 min-h-0 overflow-auto">
        {issues.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
            <span>
              All {summary.totalActive.toLocaleString()} active records passed DSpace pre-import quality checks!
            </span>
          </div>
        ) : filteredIssues.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-500">
            No issues match your current filter.
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
              <tr>
                <th className="py-1.5 px-3 font-mono w-20">Row</th>
                <th className="py-1.5 px-2 w-24">Severity</th>
                <th className="py-1.5 px-2 font-mono w-40">DSpace Field</th>
                <th className="py-1.5 px-3">Title &amp; Issue</th>
                <th className="py-1.5 px-3 text-right w-36">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
              {filteredIssues.map((it, idx) => {
                const isDeleted = deletedIndices.has(it.rowIndex);
                return (
                  <tr
                    key={`${it.rowIndex}-${it.kind}-${idx}`}
                    className={
                      isDeleted
                        ? 'bg-rose-50/40 dark:bg-rose-950/20 opacity-60'
                        : 'hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]'
                    }
                  >
                    <td className="py-1.5 px-3 font-mono text-[11px] text-zinc-500 tabular-nums">
                      #{it.rowIndex + 1}
                    </td>
                    <td className="py-1.5 px-2">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold ${
                          it.severity === 'error'
                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                            : it.severity === 'warning'
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                              : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {it.severity === 'error' ? (
                          <AlertCircle className="h-2.5 w-2.5" />
                        ) : it.severity === 'warning' ? (
                          <AlertTriangle className="h-2.5 w-2.5" />
                        ) : (
                          <Info className="h-2.5 w-2.5" />
                        )}
                        <span>{it.severity}</span>
                      </span>
                    </td>
                    <td className="py-1.5 px-2 font-mono text-[11px] text-[#0F4C81] dark:text-blue-300 whitespace-nowrap">
                      {it.field}
                    </td>
                    <td className="py-1.5 px-3 min-w-0">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate max-w-[420px]">
                        {it.title}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{it.message}</div>
                    </td>
                    <td className="py-1.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onInspectRow(it.rowIndex)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] text-[11px] cursor-pointer"
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            isDeleted
                              ? onRestoreIndices([it.rowIndex])
                              : onDeleteIndices([it.rowIndex])
                          }
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                            isDeleted
                              ? 'border border-emerald-600/60 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 bg-white dark:bg-[#141619]'
                              : 'border border-rose-200 dark:border-rose-900/70 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                          }`}
                        >
                          {isDeleted ? (
                            <>
                              <RotateCcw className="h-2.5 w-2.5" />
                              <span>Restore</span>
                            </>
                          ) : (
                            <>
                              <Trash2 className="h-2.5 w-2.5" />
                              <span>Delete</span>
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
