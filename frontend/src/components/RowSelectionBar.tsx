import { Pencil, RotateCcw, Trash2 } from 'lucide-react';
import HoverTip from './HoverTip';

interface RowSelectionBarProps {
  selectedCount: number;
  deletedCount: number;
  totalCount: number;
  itemLabel?: string;
  editedCount?: number;
  onResetEdits?: () => void;
  onDeleteSelected: () => void;
  onClearSelection: () => void;
  onRestoreAll: () => void;
}

export default function RowSelectionBar({
  selectedCount,
  deletedCount,
  totalCount,
  itemLabel = 'records',
  editedCount = 0,
  onResetEdits,
  onDeleteSelected,
  onClearSelection,
  onRestoreAll,
}: RowSelectionBarProps) {
  if (selectedCount === 0 && deletedCount === 0 && editedCount === 0) return null;
  const activeCount = Math.max(0, totalCount - deletedCount);

  return (
    <div className="px-3 py-1.5 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#FDF4F4] dark:bg-[#24171A] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
      <div className="flex flex-wrap items-center gap-2">
        {selectedCount > 0 && (
          <>
            <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
              {selectedCount.toLocaleString()} selected
            </span>
            <HoverTip
              side="bottom"
              text="Mark all checked records as deleted (non-destructive — excluded on export and MARC21 Workbench handoff, undoable anytime)."
            >
              <button
                type="button"
                onClick={onDeleteSelected}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete Selected</span>
              </button>
            </HoverTip>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer"
            >
              Clear selection
            </button>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {editedCount > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-mono text-[#0F4C81] dark:text-blue-300 tabular-nums">
              <Pencil className="h-3 w-3" />
              <strong>{editedCount.toLocaleString()}</strong> inline edit{editedCount === 1 ? '' : 's'}
            </span>
            {onResetEdits && (
              <button
                type="button"
                onClick={onResetEdits}
                className="px-1.5 py-0.5 rounded border border-[#0F4C81]/40 dark:border-blue-500/40 bg-white dark:bg-[#141619] text-[#0F4C81] dark:text-blue-300 hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B] font-medium cursor-pointer"
              >
                Reset Edits
              </button>
            )}
          </div>
        )}

        {deletedCount > 0 && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-rose-700 dark:text-rose-300 tabular-nums">
              {deletedCount.toLocaleString()} deleted · Active:{' '}
              <strong>{activeCount.toLocaleString()}</strong> / {totalCount.toLocaleString()} {itemLabel}
            </span>
            <HoverTip side="bottom" text="Restore all deleted records so every row is included on export.">
              <button
                type="button"
                onClick={onRestoreAll}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-600/60 dark:border-emerald-700 bg-white dark:bg-[#141619] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 font-medium cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Restore All</span>
              </button>
            </HoverTip>
          </div>
        )}
      </div>
    </div>
  );
}
