import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';

interface Props {
  warnings: string[];
  totalCount: number;
}

export default function WarningsPanel({ warnings, totalCount }: Props) {
  const [expanded, setExpanded] = useState(false);
  if (totalCount === 0) return null;

  return (
    <div className="rounded-lg border border-amber-300/80 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200 cursor-pointer hover:bg-amber-100/50 dark:hover:bg-amber-950/50 transition-colors rounded-lg"
      >
        <span className="inline-flex items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            {totalCount} validation {totalCount === 1 ? 'warning' : 'warnings'}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 dark:text-amber-300">
          <span>{expanded ? 'Hide' : 'Details'}</span>
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </span>
      </button>
      {expanded && (
        <ul className="px-4 pb-3 pt-1 flex flex-col gap-1 text-xs text-amber-800 dark:text-amber-300 max-h-44 overflow-y-auto border-t border-amber-200/80 dark:border-amber-800/60">
          {warnings.map((w, i) => (
            <li key={i} className="leading-relaxed">
              {w}
            </li>
          ))}
          {totalCount > warnings.length && (
            <li className="text-amber-700/80 dark:text-amber-400/80">
              Showing first {warnings.length} of {totalCount} warnings.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
