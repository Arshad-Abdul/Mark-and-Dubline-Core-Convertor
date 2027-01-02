import type { OperationStats, RecordDiff } from '../types';

interface MarcDiffViewProps {
  diffs: RecordDiff[];
  stats?: OperationStats;
  onJumpToRecord: (recordIndex: number) => void;
}

export default function MarcDiffView({ diffs, stats, onJumpToRecord }: MarcDiffViewProps) {
  if (
    diffs.length === 0 &&
    (!stats || (stats.duplicatesRemoved === 0 && (stats.recordsDeleted ?? 0) === 0))
  ) {
    return (
      <div className="h-full flex items-center justify-center p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
        No modifications yet. Queue a batch operation in the right panel or edit a record in Breaker view to
        inspect line-by-line Before/After changes here.
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#141619]">
      {stats && (
        <div className="px-4 py-2 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums shrink-0">
          <span className="text-zinc-700 dark:text-zinc-300 font-semibold">
            {stats.modifiedRecords.toLocaleString()} {stats.modifiedRecords === 1 ? 'record' : 'records'} modified
          </span>
          <span className="text-emerald-700 dark:text-emerald-400">
            +{stats.fieldsAdded.toLocaleString()} {stats.fieldsAdded === 1 ? 'field' : 'fields'} added
          </span>
          <span className="text-rose-700 dark:text-rose-400">
            -{stats.fieldsDeleted.toLocaleString()} {stats.fieldsDeleted === 1 ? 'field' : 'fields'} deleted
          </span>
          <span className="text-zinc-600 dark:text-zinc-400">
            {stats.fieldsModified.toLocaleString()} {stats.fieldsModified === 1 ? 'field' : 'fields'} edited
          </span>
          {stats.duplicatesRemoved > 0 && (
            <span className="text-amber-700 dark:text-amber-400">
              {stats.duplicatesRemoved.toLocaleString()} {stats.duplicatesRemoved === 1 ? 'duplicate' : 'duplicates'} removed
            </span>
          )}
          {(stats.recordsDeleted ?? 0) > 0 && (
            <span className="text-rose-700 dark:text-rose-400 font-semibold">
              {(stats.recordsDeleted ?? 0).toLocaleString()} {stats.recordsDeleted === 1 ? 'record' : 'records'} deleted
            </span>
          )}
          {(stats.duplicatesRemoved > 0 || (stats.recordsDeleted ?? 0) > 0) && (
            <span className="text-zinc-500">
              ({stats.originalCount.toLocaleString()} → {stats.finalCount.toLocaleString()})
            </span>
          )}
        </div>
      )}

      <div className="flex-1 overflow-auto divide-y divide-[#E5E5E5] dark:divide-[#262B33]">
        {diffs.length === 0 && (
          <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Only whole-record deletions or deduplication were applied ({stats?.originalCount.toLocaleString()} →{' '}
            {stats?.finalCount.toLocaleString()} records). No field-level line changes remain in surviving records.
          </div>
        )}
        {diffs.map((diff) => {
          // Only show changed lines plus 1 line of surrounding context, with explicit hunk gap dividers
          const changedIndices = new Set<number>();
          diff.lines.forEach((line, idx) => {
            if (line.kind !== 'same') {
              changedIndices.add(idx);
              if (idx > 0) changedIndices.add(idx - 1);
              if (idx + 1 < diff.lines.length) changedIndices.add(idx + 1);
            }
          });
          const visibleEntries: Array<{ idx: number; line: (typeof diff.lines)[number]; hasGapBefore: boolean }> = [];
          let lastShownIdx = -1;
          diff.lines.forEach((line, idx) => {
            if (!changedIndices.has(idx)) return;
            visibleEntries.push({
              idx,
              line,
              hasGapBefore: lastShownIdx !== -1 && idx > lastShownIdx + 1,
            });
            lastShownIdx = idx;
          });

          return (
            <div key={diff.recordIndex} className="text-xs">
              <div className="px-4 py-1.5 bg-[#F4F5F7] dark:bg-[#1B1E24] border-b border-[#E5E5E5] dark:border-[#262B33] flex items-center justify-between gap-2">
                <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  <span className="font-mono text-zinc-500 mr-2">#{diff.recordIndex + 1}</span>
                  {diff.title}
                </span>
                <button
                  type="button"
                  onClick={() => onJumpToRecord(diff.recordIndex)}
                  className="text-[11px] font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                >
                  Open in Breaker
                </button>
              </div>
              <div className="font-mono text-xs leading-[1.55]">
                {visibleEntries.map(({ idx, line, hasGapBefore }) => (
                  <div key={idx}>
                    {hasGapBefore && (
                      <div className="px-4 py-0.5 text-[11px] text-zinc-400 dark:text-zinc-500 bg-[#FAFAFA] dark:bg-[#171A20] border-y border-[#EFEFEF] dark:border-[#22272F] select-none">
                        ⋯
                      </div>
                    )}
                    <div
                      className={`px-4 py-0.5 whitespace-pre-wrap break-words ${
                        line.kind === 'added'
                          ? 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
                          : line.kind === 'removed'
                            ? 'bg-rose-50 dark:bg-rose-950/35 text-rose-900 dark:text-rose-200 line-through decoration-rose-400/60'
                            : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      <span className="select-none inline-block w-4 font-bold">
                        {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                      </span>
                      {line.text}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {diffs.length === 25 && stats && stats.modifiedRecords > 25 && (
          <p className="p-3 text-center text-[11px] text-zinc-500 dark:text-zinc-400">
            Showing first 25 of {stats.modifiedRecords.toLocaleString()} modified records. All records will
            receive these edits on export.
          </p>
        )}
      </div>
    </div>
  );
}
