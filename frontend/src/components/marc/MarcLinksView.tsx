import { CheckCircle2, Link2, Loader2 } from 'lucide-react';
import type { LinkAuditItem, LinkAuditResponse } from '../../types';
import HoverTip from '../HoverTip';

interface MarcLinksViewProps {
  linkAudit: LinkAuditResponse | null;
  visibleLinks: LinkAuditItem[];
  brokenLinksOnly: boolean;
  isCheckingLinks: boolean;
  onToggleBrokenOnly: (checked: boolean) => void;
  onRunAudit: () => void;
  onCancelAudit: () => void;
  onInspectRecord: (recordIndex: number) => void;
}

export default function MarcLinksView({
  linkAudit,
  visibleLinks,
  brokenLinksOnly,
  isCheckingLinks,
  onToggleBrokenOnly,
  onRunAudit,
  onCancelAudit,
  onInspectRecord,
}: MarcLinksViewProps) {
  return (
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
            <HoverTip
              side="bottom"
              text="Show only broken (404/500), timed-out, or blocked URLs so you can fix or delete dead eBook links quickly."
            >
              <label className="inline-flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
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
          {isCheckingLinks && (
            <button
              type="button"
              onClick={onCancelAudit}
              className="px-2 py-1 text-[11px] font-medium rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 cursor-pointer"
            >
              Cancel
            </button>
          )}
          <HoverTip
            side="bottom"
            heading="Live 856$u URL Health Check"
            text="Pings up to 50 unique eBook links in this file to find dead 404 pages, publisher paywall redirects (403), or timeouts."
          >
            <button
              type="button"
              disabled={isCheckingLinks}
              onClick={onRunAudit}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#0F4C81] dark:bg-blue-600 text-white font-medium text-[11px] hover:bg-[#0B3B66] disabled:opacity-45 cursor-pointer"
            >
              {isCheckingLinks ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Link2 className="h-3 w-3" />
              )}
              <span>{isCheckingLinks ? 'Checking URLs…' : 'Run Link Audit (up to 50)'}</span>
            </button>
          </HoverTip>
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
                      onClick={() => onInspectRecord(row.recordIndices[0])}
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
