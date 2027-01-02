import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Download, Loader2, Search, X } from 'lucide-react';

interface PaginationToolbarProps {
  offset: number;
  limit: number;
  totalCount: number;
  filteredCount: number;
  exportFilteredCount?: number;
  query: string;
  placeholder?: string;
  pageSizes?: number[];
  isLoading?: boolean;
  itemLabel?: string;
  onPageChange: (nextOffset: number, nextLimit?: number) => void;
  onSearch: (nextQuery: string) => void;
  yearFrom?: string;
  yearTo?: string;
  onYearRangeChange?: (from: string, to: string) => void;
  onExportFiltered?: () => void;
  isExportingFiltered?: boolean;
  exportFilteredLabel?: string;
  rightSlot?: ReactNode;
}

export default function PaginationToolbar({
  offset,
  limit,
  totalCount,
  filteredCount,
  exportFilteredCount,
  query,
  placeholder = 'Filter records…',
  pageSizes = [25, 50, 100, 200],
  isLoading = false,
  itemLabel = 'records',
  onPageChange,
  onSearch,
  yearFrom = '',
  yearTo = '',
  onYearRangeChange,
  onExportFiltered,
  isExportingFiltered = false,
  exportFilteredLabel,
  rightSlot,
}: PaginationToolbarProps) {
  const [syncedQuery, setSyncedQuery] = useState(query);
  const [draftQuery, setDraftQuery] = useState(query);
  const [syncedYearFrom, setSyncedYearFrom] = useState(yearFrom);
  const [syncedYearTo, setSyncedYearTo] = useState(yearTo);
  const [draftYearFrom, setDraftYearFrom] = useState(yearFrom);
  const [draftYearTo, setDraftYearTo] = useState(yearTo);
  const [jumpInput, setJumpInput] = useState('');

  if (query !== syncedQuery) {
    setSyncedQuery(query);
    setDraftQuery(query);
  }
  if (yearFrom !== syncedYearFrom) {
    setSyncedYearFrom(yearFrom);
    setDraftYearFrom(yearFrom);
  }
  if (yearTo !== syncedYearTo) {
    setSyncedYearTo(yearTo);
    setDraftYearTo(yearTo);
  }

  // Debounced live search when user pauses typing
  useEffect(() => {
    if (draftQuery === query) return;
    const timer = setTimeout(() => {
      onSearch(draftQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [draftQuery, onSearch, query]);

  // Debounced year range filter with automatic swap when inverted (e.g. 2026–2024 → 2024–2026)
  useEffect(() => {
    if (!onYearRangeChange) return;
    if (draftYearFrom === yearFrom && draftYearTo === yearTo) return;
    const timer = setTimeout(() => {
      let nextFrom = draftYearFrom;
      let nextTo = draftYearTo;
      if (nextFrom.length === 4 && nextTo.length === 4 && Number(nextFrom) > Number(nextTo)) {
        [nextFrom, nextTo] = [nextTo, nextFrom];
        setDraftYearFrom(nextFrom);
        setDraftYearTo(nextTo);
      }
      onYearRangeChange(nextFrom, nextTo);
    }, 300);
    return () => clearTimeout(timer);
  }, [draftYearFrom, draftYearTo, onYearRangeChange, yearFrom, yearTo]);

  const commitYearsNow = () => {
    if (!onYearRangeChange) return;
    let nextFrom = draftYearFrom;
    let nextTo = draftYearTo;
    if (nextFrom.length === 4 && nextTo.length === 4 && Number(nextFrom) > Number(nextTo)) {
      [nextFrom, nextTo] = [nextTo, nextFrom];
      setDraftYearFrom(nextFrom);
      setDraftYearTo(nextTo);
    }
    onYearRangeChange(nextFrom, nextTo);
  };

  const startNum = filteredCount === 0 ? 0 : offset + 1;
  const endNum = Math.min(filteredCount, offset + limit);
  const hasPrev = offset > 0;
  const hasNext = offset + limit < filteredCount;
  const hasActiveFilter = Boolean(query.trim() || yearFrom.trim() || yearTo.trim());
  const effectiveExportCount = exportFilteredCount ?? filteredCount;

  const handleJump = () => {
    const n = parseInt(jumpInput.trim(), 10);
    if (!Number.isInteger(n) || n < 1 || filteredCount === 0) return;
    const clamped = Math.min(filteredCount, Math.max(1, n));
    const pageStart = Math.floor((clamped - 1) / limit) * limit;
    onPageChange(pageStart);
    setJumpInput('');
  };

  return (
    <div className="px-3 py-1.5 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
      {/* Search + Optional Year Range Filter */}
      <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[200px]">
        <div className="relative flex-1 min-w-[150px] max-w-xs">
          <Search className="h-3 w-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={draftQuery}
            onChange={(e) => setDraftQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSearch(draftQuery);
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            className="w-full pl-6 pr-6 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
          />
          {draftQuery && (
            <button
              type="button"
              onClick={() => {
                setDraftQuery('');
                onSearch('');
              }}
              aria-label="Clear filter"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {onYearRangeChange && (
          <div className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-500">
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={draftYearFrom}
              onChange={(e) =>
                setDraftYearFrom(e.target.value.replace(/[^\d]/g, '').slice(0, 4))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitYearsNow();
              }}
              placeholder="From yr"
              aria-label="Filter from year"
              className="w-16 px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            />
            <span>–</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={draftYearTo}
              onChange={(e) =>
                setDraftYearTo(e.target.value.replace(/[^\d]/g, '').slice(0, 4))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitYearsNow();
              }}
              placeholder="To yr"
              aria-label="Filter to year"
              className="w-16 px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            />
            {(draftYearFrom || draftYearTo || yearFrom || yearTo) && (
              <button
                type="button"
                onClick={() => {
                  setDraftYearFrom('');
                  setDraftYearTo('');
                  onYearRangeChange('', '');
                }}
                aria-label="Clear year filter"
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer p-0.5"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {onExportFiltered && hasActiveFilter && effectiveExportCount > 0 && (
          <button
            type="button"
            disabled={isExportingFiltered || isLoading}
            onClick={onExportFiltered}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white text-[11px] font-medium cursor-pointer shrink-0"
          >
            {isExportingFiltered ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Download className="h-3 w-3" />
            )}
            <span>
              {exportFilteredLabel ||
                `Export ${effectiveExportCount.toLocaleString()} ${effectiveExportCount === 1 ? 'Match' : 'Matches'}`}
            </span>
          </button>
        )}
      </div>

      {/* Showing Range + Pagination Controls */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
        <span>
          {filteredCount === 0 ? (
            `0 ${itemLabel}`
          ) : (
            <>
              Showing <strong>{startNum.toLocaleString()}–{endNum.toLocaleString()}</strong> of{' '}
              <strong>{filteredCount.toLocaleString()}</strong>
              {hasActiveFilter && filteredCount !== totalCount && (
                <span className="text-zinc-400"> ({totalCount.toLocaleString()} total)</span>
              )}
            </>
          )}
        </span>

        <select
          aria-label="Rows per page"
          value={limit}
          disabled={isLoading}
          onChange={(e) => onPageChange(0, Number(e.target.value))}
          className="px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] text-zinc-700 dark:text-zinc-300"
        >
          {pageSizes.map((sz) => (
            <option key={sz} value={sz}>
              {sz} / page
            </option>
          ))}
        </select>

        {filteredCount > limit && (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={!hasPrev || isLoading}
              onClick={() => onPageChange(Math.max(0, offset - limit))}
              aria-label="Previous page"
              className="p-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!hasNext || isLoading}
              onClick={() => onPageChange(offset + limit)}
              aria-label="Next page"
              className="p-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="h-3 w-3" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value.replace(/[^\d]/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleJump();
              }}
              placeholder="Go #"
              aria-label="Jump to row number"
              className="w-14 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            />
          </div>
        )}

        {rightSlot}
      </div>
    </div>
  );
}
