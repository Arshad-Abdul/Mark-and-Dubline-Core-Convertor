import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Link2, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import type { LinkAuditItem, LinkAuditResponse } from '../../types';
import { downloadBlob } from '../../utils';
import HoverTip from '../HoverTip';

interface MarcLinksViewProps {
  linkAudit: LinkAuditResponse | null;
  visibleLinks: LinkAuditItem[];
  brokenLinksOnly: boolean;
  isCheckingLinks: boolean;
  filename?: string;
  onToggleBrokenOnly: (checked: boolean) => void;
  onRunAudit: (batchSize: number, append: boolean) => void;
  onResetAudit?: () => void;
  onCancelAudit: () => void;
  onInspectRecord: (recordIndex: number) => void;
  onDeleteBrokenRecords?: (recordIndices: number[]) => void;
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export default function MarcLinksView({
  linkAudit,
  visibleLinks,
  brokenLinksOnly,
  isCheckingLinks,
  filename = 'catalog',
  onToggleBrokenOnly,
  onRunAudit,
  onResetAudit,
  onCancelAudit,
  onInspectRecord,
  onDeleteBrokenRecords,
}: MarcLinksViewProps) {
  const [batchSize, setBatchSize] = useState<number>(50);

  const brokenRecordIndices = useMemo(() => {
    if (!linkAudit) return [];
    const set = new Set<number>();
    for (const row of linkAudit.results) {
      if (row.state === 'broken' || row.state === 'timeout' || row.state === 'blocked') {
        for (const rIdx of row.recordIndices || []) set.add(rIdx);
      }
    }
    return Array.from(set);
  }, [linkAudit]);

  const handleExportCsv = () => {
    if (!linkAudit || linkAudit.results.length === 0) return;
    const header = [
      'Status Code',
      'Health State',
      '856 Ind2',
      'URL (856$u)',
      'Final URL',
      'Latency (ms)',
      'Record Numbers',
      'Sample Title',
      'Note',
    ];
    const lines = [header.map(csvEscape).join(',')];
    for (const row of linkAudit.results) {
      lines.push(
        [
          row.status || 0,
          row.state,
          row.ind2 === ' ' ? '\\' : row.ind2,
          row.url,
          row.finalUrl || row.url,
          row.latencyMs,
          (row.recordIndices || []).map((i) => `#${i + 1}`).join('; '),
          row.title,
          row.note || '',
        ]
          .map(csvEscape)
          .join(','),
      );
    }
    const base = filename.replace(/\.[^.]+$/, '') || 'catalog';
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `${base}_856_link_audit.csv`);
  };

  const hasMore = Boolean(linkAudit?.summary.hasMore);
  const nextStart = (linkAudit?.summary.nextOffset ?? linkAudit?.results.length ?? 0) + 1;
  const totalUnique = linkAudit?.summary.totalUniqueUrls ?? 0;
  const nextEnd = totalUnique > 0 ? Math.min(totalUnique, nextStart + batchSize - 1) : batchSize;

  return (
    <div className="h-full flex flex-col">
      <div className="px-4 py-2 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-3">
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
        <div className="flex flex-wrap items-center gap-1.5">
          {linkAudit && (
            <HoverTip
              side="bottom"
              text="Show only broken (404/500), timed-out, or blocked URLs so you can fix or delete dead eBook links quickly."
            >
              <label className="inline-flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer mr-1">
                <input
                  type="checkbox"
                  checked={brokenLinksOnly}
                  onChange={(e) => onToggleBrokenOnly(e.target.checked)}
                  className="accent-[#0F4C81]"
                />
                <span>Broken only</span>
              </label>
            </HoverTip>
          )}

          {brokenRecordIndices.length > 0 && onDeleteBrokenRecords && !isCheckingLinks && (
            <HoverTip
              side="bottom"
              text="Marks every record with a broken/dead 856$u link as deleted (100% undoable from Deleted tab or Undo)."
            >
              <button
                type="button"
                onClick={() => onDeleteBrokenRecords(brokenRecordIndices)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete {brokenRecordIndices.length} Broken</span>
              </button>
            </HoverTip>
          )}

          {linkAudit && linkAudit.results.length > 0 && !isCheckingLinks && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] cursor-pointer"
            >
              <Download className="h-3 w-3" />
              <span>Export CSV</span>
            </button>
          )}

          <select
            aria-label="Link audit batch size"
            value={batchSize}
            disabled={isCheckingLinks}
            onChange={(e) => setBatchSize(Number(e.target.value))}
            className="px-1.5 py-1 text-[11px] rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-800 dark:text-zinc-200 disabled:opacity-45 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
          >
            <option value={50}>50 URLs</option>
            <option value={100}>100 URLs</option>
            <option value={200}>200 URLs</option>
          </select>

          {isCheckingLinks && (
            <button
              type="button"
              onClick={onCancelAudit}
              className="px-2 py-1 text-[11px] font-medium rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 cursor-pointer"
            >
              Cancel
            </button>
          )}

          {linkAudit && !isCheckingLinks && onResetAudit && (
            <HoverTip side="bottom" text="Clear results and restart link audit from URL #1.">
              <button
                type="button"
                onClick={onResetAudit}
                aria-label="Reset link audit"
                className="p-1 rounded border border-[#CECECE] dark:border-[#323842] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </HoverTip>
          )}

          <HoverTip
            side="bottom"
            heading="Resumable 856$u URL Health Check"
            text="Probes unique eBook links in safe batches (50, 100, or 200 at a time). Click again to seamlessly check the next batch across large 500+ book files."
          >
            <button
              type="button"
              disabled={isCheckingLinks || (Boolean(linkAudit) && !hasMore)}
              onClick={() => onRunAudit(batchSize, Boolean(linkAudit && hasMore))}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#0F4C81] dark:bg-blue-600 text-white font-medium text-[11px] hover:bg-[#0B3B66] disabled:opacity-45 cursor-pointer"
            >
              {isCheckingLinks ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Link2 className="h-3 w-3" />
              )}
              <span>
                {isCheckingLinks
                  ? 'Checking URLs…'
                  : linkAudit && hasMore
                    ? `Check Next (#${nextStart}–#${nextEnd})`
                    : linkAudit && !hasMore
                      ? 'All URLs Checked ✓'
                      : `Run Link Audit (#1–#${batchSize})`}
              </span>
            </button>
          </HoverTip>
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        {!linkAudit ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
            <Link2 className="h-5 w-5 text-zinc-400" />
            <p className="max-w-md">
              Click <strong>Run Link Audit</strong> to check live HTTP reachability (404s, timeouts, redirects) across unique <code className="font-mono">856$u</code> eBook URLs in resumable batches of 50, 100, or 200.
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
            <thead className="sticky top-0 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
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
                      onClick={() => onInspectRecord(row.recordIndices[0])}
                      title={
                        row.recordIndices.length > 1
                          ? `Appears in records: ${row.recordIndices.map((i) => `#${i + 1}`).join(', ')} (click to open #${row.recordIndices[0] + 1})`
                          : `Open Record #${row.recordIndices[0] + 1} in Breaker`
                      }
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
  );
}
