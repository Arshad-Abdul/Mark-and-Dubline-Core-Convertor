import { useCallback, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { DuplicateGroup, DuplicateGroupItem } from '../types';
import { downloadBlob } from '../utils';
import HoverTip from './HoverTip';

export interface SelectOption {
  value: string;
  label: string;
  tip?: string;
}

interface DuplicatesInspectorViewProps {
  groups: DuplicateGroup[];
  totalDuplicates: number;
  reasons: Record<string, number>;
  truncatedGroups?: boolean;
  matchBy: string;
  matchByOptions: SelectOption[];
  onChangeMatchBy: (next: string) => void;
  strategy: string;
  strategyOptions: SelectOption[];
  onChangeStrategy: (next: string) => void;
  isLoading?: boolean;
  autoDedupActive?: boolean;
  autoDedupBannerHint?: string;
  onApplyAutoDedup?: () => void;
  applyAutoLabel?: string;
  deletedIndices: Set<number>;
  useOrigIndex?: boolean;
  onDeleteIndices: (indices: number[]) => void;
  onRestoreIndices: (indices: number[]) => void;
  onKeepOnlyIndex?: (keepIdx: number, dropIndices: number[]) => void;
  onInspectRecord?: (rowIndex: number) => void;
  filename?: string;
}

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export default function DuplicatesInspectorView({
  groups,
  totalDuplicates,
  reasons,
  truncatedGroups = false,
  matchBy,
  matchByOptions,
  onChangeMatchBy,
  strategy,
  strategyOptions,
  onChangeStrategy,
  isLoading = false,
  autoDedupActive = false,
  autoDedupBannerHint = 'Turn off the sidebar checkbox to manually pick individual rows below.',
  onApplyAutoDedup,
  applyAutoLabel = 'Apply Auto-Dedup / Merge',
  deletedIndices,
  useOrigIndex = false,
  onDeleteIndices,
  onRestoreIndices,
  onKeepOnlyIndex,
  onInspectRecord,
  filename = 'catalog',
}: DuplicatesInspectorViewProps) {
  const [reasonFilter, setReasonFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const itemKeyIndex = useCallback(
    (it: DuplicateGroupItem) =>
      useOrigIndex && it.origIndex !== undefined ? it.origIndex : it.rowIndex,
    [useOrigIndex],
  );

  const reasonEntries = useMemo(
    () => Object.entries(reasons || {}).filter(([, count]) => count > 0),
    [reasons],
  );

  // Reset reason filter seamlessly if current filter disappears after changing Match By
  const effectiveReason =
    reasonFilter !== 'ALL' && !reasons?.[reasonFilter] ? 'ALL' : reasonFilter;

  const filteredGroups = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return groups.filter((g) => {
      if (effectiveReason !== 'ALL' && g.reason !== effectiveReason) return false;
      if (!q) return true;
      if (g.key.toLowerCase().includes(q) || g.reason.toLowerCase().includes(q)) return true;
      return g.items.some(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          (it.identifier || '').toLowerCase().includes(q) ||
          (it.authorPreview || '').toLowerCase().includes(q),
      );
    });
  }, [effectiveReason, groups, searchTerm]);

  const visibleDropIndices = useMemo(() => {
    const out: number[] = [];
    for (const grp of filteredGroups) {
      for (const it of grp.items) {
        if (!it.recommended) {
          out.push(itemKeyIndex(it));
        }
      }
    }
    return out;
  }, [filteredGroups, itemKeyIndex]);

  const visibleAllIndices = useMemo(() => {
    const out: number[] = [];
    for (const grp of filteredGroups) {
      for (const it of grp.items) {
        out.push(itemKeyIndex(it));
      }
    }
    return out;
  }, [filteredGroups, itemKeyIndex]);

  const visibleDeletedCount = useMemo(
    () => visibleAllIndices.filter((idx) => deletedIndices.has(idx)).length,
    [deletedIndices, visibleAllIndices],
  );

  const handleExportReport = () => {
    if (groups.length === 0) return;
    const header = [
      'Group #',
      'Match Reason',
      'Match Key',
      'Row #',
      'Recommendation',
      'Current Status',
      'Title',
      'Year',
      'Identifier',
      'Author',
      'Fields Filled',
      'Holdings (952)',
      'Completeness Score',
    ];
    const lines = [header.map(csvEscape).join(',')];
    groups.forEach((grp, gIdx) => {
      for (const it of grp.items) {
        const keyIdx = itemKeyIndex(it);
        const displayRowNum = (it.origIndex !== undefined ? it.origIndex : it.rowIndex) + 1;
        const status = it.droppedByDedup
          ? 'Merged / Removed (Auto-Dedup)'
          : deletedIndices.has(keyIdx)
            ? 'Marked Deleted'
            : 'Active';
        lines.push(
          [
            gIdx + 1,
            grp.reason,
            grp.key,
            displayRowNum,
            it.recommended ? 'Keep (Richest)' : 'Duplicate',
            status,
            it.title,
            it.year || '',
            it.identifier || '',
            it.authorPreview || '',
            `${it.filledFields}/${it.totalFields}`,
            it.holdingsCount ?? '',
            it.score,
          ]
            .map(csvEscape)
            .join(','),
        );
      }
    });
    const csvWithBom = `\uFEFF${lines.join('\r\n')}`;
    const blob = new Blob([csvWithBom], { type: 'text/csv;charset=utf-8' });
    const base = filename.replace(/\.[^.]+$/, '') || 'catalog';
    downloadBlob(blob, `${base}_duplicates_report.csv`);
  };

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#141619]">
      {/* Top Smart Controls Bar */}
      <div className="px-3 py-2 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F6F7F9] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <HoverTip
            side="bottom"
            text="Choose which field(s) determine whether two records are duplicates (e.g., exact DOI/ISBN only, or Smart multi-field)."
          >
            <label className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300">
              <span className="font-semibold">Match by:</span>
              <select
                aria-label="Duplicate match criterion"
                value={matchBy}
                disabled={isLoading}
                onChange={(e) => onChangeMatchBy(e.target.value)}
                className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
              >
                {matchByOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </HoverTip>

          <HoverTip
            side="bottom"
            text="Choose how duplicates are resolved: keep the richest record, non-destructively merge best fields / 952 holdings, or keep first/last."
          >
            <label className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300">
              <span className="font-semibold">Strategy:</span>
              <select
                aria-label="Duplicate resolution strategy"
                value={strategy}
                disabled={isLoading}
                onChange={(e) => onChangeStrategy(e.target.value)}
                className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
              >
                {strategyOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </HoverTip>

          {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F4C81] dark:text-blue-400" />}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {visibleDropIndices.length > 0 && !autoDedupActive && (
            <HoverTip
              side="bottom"
              text="Marks all lower-completeness duplicate rows in the currently visible groups as deleted (100% undoable with Restore All)."
            >
              <button
                type="button"
                onClick={() => onDeleteIndices(visibleDropIndices)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>
                  Mark {visibleDropIndices.length.toLocaleString()} Duplicate
                  {visibleDropIndices.length === 1 ? '' : 's'} Deleted
                </span>
              </button>
            </HoverTip>
          )}

          {visibleDeletedCount > 0 && (
            <button
              type="button"
              onClick={() => onRestoreIndices(visibleAllIndices)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-600/60 dark:border-emerald-700 bg-white dark:bg-[#141619] text-emerald-700 dark:text-emerald-300 font-medium cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Restore ({visibleDeletedCount})</span>
            </button>
          )}

          {onApplyAutoDedup && totalDuplicates > 0 && (
            <HoverTip
              side="bottom"
              text="Applies the selected Match By & Strategy (including Merge Best Fields / Merge 952 Holdings) across the entire dataset."
            >
              <button
                type="button"
                onClick={onApplyAutoDedup}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-medium cursor-pointer ${
                  autoDedupActive
                    ? 'bg-emerald-700 text-white'
                    : 'bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                <span>{applyAutoLabel}</span>
              </button>
            </HoverTip>
          )}

          {groups.length > 0 && (
            <HoverTip
              side="bottom"
              text="Download a UTF-8 Excel-ready CSV audit report listing every duplicate group, match key, and completeness score."
            >
              <button
                type="button"
                onClick={handleExportReport}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] font-medium cursor-pointer"
              >
                <Download className="h-3 w-3" />
                <span>Report (.csv)</span>
              </button>
            </HoverTip>
          )}
        </div>
      </div>

      {/* Reason Filter Pills + Search */}
      {groups.length > 0 && (
        <div className="px-3 py-1.5 border-b border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setReasonFilter('ALL')}
              className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                effectiveReason === 'ALL'
                  ? 'bg-[#0F4C81] dark:bg-blue-600 text-white'
                  : 'bg-[#F0F0F0] dark:bg-[#222730] text-zinc-700 dark:text-zinc-300 hover:bg-[#E5E5E5] dark:hover:bg-[#2C323E]'
              }`}
            >
              All ({totalDuplicates.toLocaleString()})
            </button>
            {reasonEntries.map(([reason, count]) => (
              <button
                key={reason}
                type="button"
                onClick={() => setReasonFilter(reason)}
                className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                  effectiveReason === reason
                    ? 'bg-[#0F4C81] dark:bg-blue-600 text-white'
                    : 'bg-[#F0F0F0] dark:bg-[#222730] text-zinc-700 dark:text-zinc-300 hover:bg-[#E5E5E5] dark:hover:bg-[#2C323E]'
                }`}
              >
                {reason} ({count.toLocaleString()})
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="h-3 w-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Filter duplicate groups by title, DOI, or ISBN"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter groups by title, DOI, ISBN…"
              className="pl-6 pr-2 py-0.5 w-52 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            />
          </div>
        </div>
      )}

      {autoDedupActive && totalDuplicates > 0 && (
        <div className="px-3 py-1.5 border-b border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/35 text-[11px] text-emerald-900 dark:text-emerald-200 flex items-center gap-2 shrink-0">
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span>
            Auto-deduplication is active (<strong>{totalDuplicates.toLocaleString()}</strong> duplicate
            {totalDuplicates === 1 ? '' : 's'} resolved using{' '}
            <strong>{strategyOptions.find((o) => o.value === strategy)?.label || strategy}</strong>).{' '}
            {autoDedupBannerHint}
          </span>
        </div>
      )}

      {/* Duplicate Groups List */}
      <div className="flex-1 min-h-0 overflow-auto p-3 flex flex-col gap-3">
        {groups.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
            <span>
              No duplicates detected using{' '}
              <strong>{matchByOptions.find((o) => o.value === matchBy)?.label || matchBy}</strong>.
            </span>
            <span className="text-[11px] text-zinc-500">
              Try switching &ldquo;Match by&rdquo; above (e.g., Title or Barcode) to scan another field.
            </span>
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-500">
            No duplicate groups match your current filter.
          </div>
        ) : (
          <>
            {filteredGroups.map((grp, gIdx) => {
              const grpIndices = grp.items.map(itemKeyIndex);
              const grpDropIndices = grp.items.filter((it) => !it.recommended).map(itemKeyIndex);
              const anyDeleted = grpIndices.some((i) => deletedIndices.has(i));
              return (
                <div
                  key={grp.groupId}
                  className="rounded border border-[#D8D8D8] dark:border-[#2C323C] bg-white dark:bg-[#141619] overflow-hidden"
                >
                  <div className="px-3 py-1.5 bg-[#F6F7F9] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-zinc-500">#{gIdx + 1}</span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 font-mono text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                        {grp.reason}
                      </span>
                      <span
                        title={grp.key}
                        className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 truncate max-w-full sm:max-w-[360px]"
                      >
                        {grp.key}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500">
                        ({grp.items.length} copies)
                      </span>
                    </div>

                    {!autoDedupActive && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const keepIdx = itemKeyIndex(grp.items.find((i) => i.recommended) || grp.items[0]);
                            if (onKeepOnlyIndex) {
                              onKeepOnlyIndex(keepIdx, grpDropIndices);
                            } else {
                              onRestoreIndices([keepIdx]);
                              onDeleteIndices(grpDropIndices);
                            }
                          }}
                          className="px-2 py-0.5 rounded border border-[#0F4C81]/50 dark:border-blue-500/50 bg-white dark:bg-[#141619] text-[#0F4C81] dark:text-blue-300 hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B] text-[11px] font-medium cursor-pointer"
                        >
                          Keep Richest Only
                        </button>
                        {anyDeleted && (
                          <button
                            type="button"
                            onClick={() => onRestoreIndices(grpIndices)}
                            className="px-2 py-0.5 rounded border border-emerald-600/50 dark:border-emerald-700 bg-white dark:bg-[#141619] text-emerald-700 dark:text-emerald-300 text-[11px] font-medium cursor-pointer"
                          >
                            Keep All
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                    {grp.items.map((it, itemPos) => {
                      const keyIdx = itemKeyIndex(it);
                      const uniqueItemKey =
                        it.origIndex !== undefined ? `orig-${it.origIndex}` : `row-${it.rowIndex}-${itemPos}`;
                      const isDeleted = deletedIndices.has(keyIdx);
                      const isDropped = Boolean(it.droppedByDedup);
                      const rowLabel = isDropped
                        ? `Orig #${(it.origIndex ?? it.rowIndex) + 1}`
                        : `Row #${it.rowIndex + 1}`;
                      return (
                        <div
                          key={`${grp.groupId}-${uniqueItemKey}`}
                          className={`px-3 py-2 flex items-start justify-between gap-3 text-xs ${
                            isDeleted || isDropped
                              ? 'bg-rose-50/50 dark:bg-rose-950/20 opacity-65'
                              : it.recommended
                                ? 'bg-emerald-50/35 dark:bg-emerald-950/15'
                                : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] font-semibold text-zinc-500 tabular-nums">
                                {rowLabel}
                              </span>
                              {it.recommended && !isDeleted && !isDropped && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 font-mono text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                                  Recommended Keep
                                </span>
                              )}
                              {isDropped && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 font-mono text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                  {strategy === 'merge' ? `Merged into Row #${it.rowIndex + 1}` : 'Removed by Auto-Dedup'}
                                </span>
                              )}
                              {isDeleted && !isDropped && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 font-mono text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                                  Marked Deleted
                                </span>
                              )}
                              <span
                                className={`font-medium truncate max-w-full sm:max-w-[480px] ${
                                  isDeleted || isDropped
                                    ? 'line-through text-zinc-500'
                                    : 'text-zinc-900 dark:text-zinc-100'
                                }`}
                              >
                                {it.title}
                              </span>
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                              <span>
                                {it.filledFields}
                                {it.totalFields !== it.filledFields ? `/${it.totalFields}` : ''} fields
                              </span>
                              {it.year && <span>· {it.year}</span>}
                              {it.authorPreview && (
                                <span className="truncate max-w-[200px]">· {it.authorPreview}</span>
                              )}
                              {it.hasAbstract && (
                                <span className="px-1 py-0.2 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300">
                                  Abstract
                                </span>
                              )}
                              {it.hasDoi && (
                                <span className="px-1 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300">
                                  DOI
                                </span>
                              )}
                              {it.hasCallNo && (
                                <span className="px-1 py-0.2 rounded bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300">
                                  Call #
                                </span>
                              )}
                              {it.hasSubjects && (
                                <span className="px-1 py-0.2 rounded bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300">
                                  Subjects
                                </span>
                              )}
                              {(it.holdingsCount ?? 0) > 0 && (
                                <span className="px-1 py-0.2 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
                                  {it.holdingsCount}× 952
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {onInspectRecord && !isDeleted && !isDropped && (
                              <button
                                type="button"
                                onClick={() => onInspectRecord(it.rowIndex)}
                                title="Inspect this record"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] text-[11px] cursor-pointer"
                              >
                                <ExternalLink className="h-2.5 w-2.5" />
                                <span>View</span>
                              </button>
                            )}
                            {!autoDedupActive && (
                              <button
                                type="button"
                                onClick={() =>
                                  isDeleted
                                    ? onRestoreIndices([keyIdx])
                                    : onDeleteIndices([keyIdx])
                                }
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                                  isDeleted
                                    ? 'border border-emerald-600/60 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 bg-white dark:bg-[#141619]'
                                    : 'border border-rose-200 dark:border-rose-900/70 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                }`}
                              >
                                {isDeleted ? (
                                  <>
                                    <RotateCcw className="h-3 w-3" />
                                    <span>Restore</span>
                                  </>
                                ) : (
                                  <>
                                    <Trash2 className="h-3 w-3" />
                                    <span>Delete</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {truncatedGroups && (
              <p className="text-center font-mono text-[11px] text-zinc-500 py-1">
                Showing first {groups.length} duplicate groups of {totalDuplicates.toLocaleString()} total duplicates. Use &ldquo;{applyAutoLabel}&rdquo; to process 100% of records.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
