import { useEffect, useRef } from 'react';
import type { AppMode, HistoryEntry } from '../types';
import { ArrowRight, Clock, Trash2, X } from 'lucide-react';

interface Props {
  open: boolean;
  entries: HistoryEntry[];
  onClose: () => void;
  onClear: () => void;
}

const TOOL_LABELS: Record<AppMode, string> = {
  marc: 'MARC21',
  delimited: 'CSV → MARC',
  scopus: 'Scopus',
  wos: 'WoS',
  citations: 'Bib/RIS',
  book: 'Book CSV',
};

export default function History({ open, entries, onClose, onClear }: Props) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/25 dark:bg-black/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recent conversions"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full bg-white dark:bg-[#181B20] border-l border-[#D8D8D8] dark:border-[#262B33] flex flex-col"
      >
        <div className="h-10 px-4 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between shrink-0">
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Recent History ({entries.length})
          </span>
          <div className="flex items-center gap-2">
            {entries.length > 0 && (
              <button
                type="button"
                onClick={onClear}
                className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close history"
              className="p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#EFEFEF] dark:divide-[#242832]">
          {entries.length === 0 ? (
            <p className="p-6 text-xs text-zinc-500 dark:text-zinc-400">
              No conversions saved in this browser yet.
            </p>
          ) : (
            entries.map((entry) => {
              const safeCount = Number.isFinite(Number(entry.recordCount))
                ? Number(entry.recordCount)
                : 0;
              const safeWarnings = Number.isFinite(Number(entry.warningsCount))
                ? Number(entry.warningsCount)
                : 0;
              const d = new Date(entry.timestamp);
              const formattedTime = Number.isNaN(d.getTime())
                ? '—'
                : d.toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
              return (
                <div key={entry.id} className="px-4 py-3 text-xs flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] uppercase text-zinc-500 dark:text-zinc-400">
                      {TOOL_LABELS[entry.tool] || entry.tool} · {entry.outputLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400 tabular-nums shrink-0">
                      <Clock className="h-3 w-3" />
                      {formattedTime}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100 min-w-0">
                    <span className="truncate">{entry.filename}</span>
                    <ArrowRight className="h-3 w-3 text-zinc-400 shrink-0" />
                    <span className="font-mono text-[#0F4C81] dark:text-blue-300 truncate">
                      {entry.outputFilename}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {safeCount.toLocaleString()} {safeCount === 1 ? 'record' : 'records'}
                    {safeWarnings > 0 && (
                      <span className="text-amber-700 dark:text-amber-400">
                        {' '}
                        · {safeWarnings.toLocaleString()} {safeWarnings === 1 ? 'warning' : 'warnings'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
