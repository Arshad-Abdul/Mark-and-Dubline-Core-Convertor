import type { AppMode, HistoryEntry } from '../types';
import { ArrowRight, Clock, Trash2 } from 'lucide-react';

interface Props {
  entries: HistoryEntry[];
  onClear: () => void;
}

const TOOL_LABELS: Record<AppMode, string> = {
  marc: 'MARC21',
  scopus: 'Scopus',
  wos: 'Web of Science',
  book: 'Book Catalog',
};

export default function History({ entries, onClear }: Props) {
  if (entries.length === 0) return null;

  return (
    <section aria-label="Recent conversions" className="mt-8 pt-6 border-t border-[#E4E2DA] dark:border-[#262A33]">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
          Recent Conversions ({entries.length})
        </h2>
        <button
          type="button"
          onClick={onClear}
          className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-rose-700 dark:text-zinc-400 dark:hover:text-rose-400 transition-colors cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Clear</span>
        </button>
      </div>

      <ul className="divide-y divide-[#ECEAE2] dark:divide-[#242832] rounded-lg border border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#181B21]">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 text-xs"
          >
            <div className="flex flex-col gap-0.5 min-w-0">
              <div className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100">
                <span className="truncate max-w-[220px]">{entry.filename}</span>
                <ArrowRight className="h-3 w-3 text-zinc-400 shrink-0" />
                <span className="font-mono text-[#1B365D] dark:text-blue-300 truncate max-w-[240px]">
                  {entry.outputFilename}
                </span>
              </div>
              <div className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400 text-[11px]">
                <Clock className="h-3 w-3 shrink-0" />
                <span>{new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                <span>·</span>
                <span>{TOOL_LABELS[entry.tool] || entry.tool}</span>
                <span>·</span>
                <span>
                  {entry.recordCount.toLocaleString()} {entry.recordCount === 1 ? 'record' : 'records'}
                </span>
                {entry.warningsCount > 0 && (
                  <span className="text-amber-700 dark:text-amber-400">
                    · {entry.warningsCount} {entry.warningsCount === 1 ? 'warning' : 'warnings'}
                  </span>
                )}
              </div>
            </div>
            <span className="font-mono text-[11px] font-medium uppercase text-zinc-600 dark:text-zinc-300 bg-[#F3F1EB] dark:bg-[#232731] px-2 py-0.5 rounded self-start sm:self-center shrink-0">
              {entry.outputLabel}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
