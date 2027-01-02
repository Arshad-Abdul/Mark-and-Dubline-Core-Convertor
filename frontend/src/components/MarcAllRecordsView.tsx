import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  Pencil,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AllRecordItem, MarcRecordEditEntry } from '../types';
import { copyToClipboard } from '../utils';
import { renderMarcLine } from '../utils/marcHighlight';
import HoverTip from './HoverTip';

interface MarcAllRecordsViewProps {
  items: AllRecordItem[];
  totalRecords: number;
  matchedRecords: number;
  offset: number;
  limit: number;
  globalQuery: string;
  isLoading: boolean;
  error?: string | null;
  isActive?: boolean;
  editedIndices: Record<number, MarcRecordEditEntry>;
  onSearchChange: (nextQuery: string) => void;
  onPageChange: (nextOffset: number, nextLimit?: number) => void;
  onEditRecord: (recordIndex: number) => void;
  onSavePageEdits: (edits: Record<number, string>) => void;
  onRetry?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onExportMatches?: (query: string) => void;
  isExportingMatches?: boolean;
  outputFormatLabel?: string;
  onDeleteRecord?: (origIndex: number, title: string) => void;
}

function splitEditedBlocks(rawText: string): string[] {
  const blocks: string[] = [];
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  let buf: string[] = [];

  for (const line of lines) {
    if (line.trim() === '') {
      if (buf.length > 0) {
        blocks.push(buf.join('\n'));
        buf = [];
      }
    } else {
      buf.push(line);
    }
  }
  if (buf.length > 0) blocks.push(buf.join('\n'));
  return blocks;
}

export default function MarcAllRecordsView({
  items,
  totalRecords,
  matchedRecords,
  offset,
  limit,
  globalQuery,
  isLoading,
  error = null,
  isActive = true,
  editedIndices,
  onSearchChange,
  onPageChange,
  onEditRecord,
  onSavePageEdits,
  onRetry,
  onDirtyChange,
  onExportMatches,
  isExportingMatches = false,
  outputFormatLabel = 'MRC',
  onDeleteRecord,
}: MarcAllRecordsViewProps) {
  const [syncedQuery, setSyncedQuery] = useState(globalQuery);
  const [searchInput, setSearchInput] = useState(globalQuery);
  const [jumpValue, setJumpValue] = useState('');
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  if (globalQuery !== syncedQuery) {
    setSyncedQuery(globalQuery);
    setSearchInput(globalQuery);
  }

  // MarcEditor-style inline raw bulk editor for all records on current page
  const [bulkEditMode, setBulkEditMode] = useState(false);
  const [bulkDraft, setBulkDraft] = useState('');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const itemsSignature = items.map((it) => `${it.origIndex ?? it.index}:${it.mrk}`).join('\u0000');
  const [syncedItemsSig, setSyncedItemsSig] = useState(itemsSignature);
  if (itemsSignature !== syncedItemsSig) {
    setSyncedItemsSig(itemsSignature);
    // If items refresh externally (e.g., batch op or deletion ran), exit stale bulk edit mode cleanly
    if (bulkEditMode) {
      setBulkEditMode(false);
      setBulkError(null);
    }
  }

  useEffect(() => {
    onDirtyChange?.(bulkEditMode);
    return () => {
      onDirtyChange?.(false);
    };
  }, [bulkEditMode, onDirtyChange]);

  // Debounce global search query to server (searches ALL 50,000 records, not just current page)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== globalQuery) {
        onSearchChange(searchInput);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [globalQuery, onSearchChange, searchInput]);

  const effectiveTotal = matchedRecords;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / limit));
  const currentPage = Math.floor(offset / limit) + 1;
  const startNum = effectiveTotal === 0 ? 0 : offset + 1;
  const endNum = Math.min(effectiveTotal, offset + items.length);

  const handleEnterBulkEdit = () => {
    setBulkDraft(items.map((it) => it.mrk).join('\n\n'));
    setBulkError(null);
    setBulkEditMode(true);
  };

  const handleApplyBulkEdit = useCallback(() => {
    const blocks = splitEditedBlocks(bulkDraft);
    if (blocks.length !== items.length) {
      setBulkError(
        `Record count mismatch: this page has ${items.length} ${items.length === 1 ? 'record' : 'records'}, but editor contains ${blocks.length} blank-line-separated ${blocks.length === 1 ? 'block' : 'blocks'}. Keep one blank line between records.`,
      );
      return;
    }
    for (let i = 0; i < blocks.length; i += 1) {
      const bLines = blocks[i].split(/\r?\n/);
      const hasValidTag = bLines.some((l) => /^=[0-9A-Za-z]{3}(?:\s|$)/.test(l.trimEnd()));
      if (!hasValidTag) {
        setBulkError(
          `Block #${i + 1} does not contain any valid MARC field line starting with =TAG (e.g. =LDR or =245).`,
        );
        return;
      }
      const ldrLines = bLines.filter((l) => /^=LDR(?:\s|$)/.test(l.trimEnd())).length;
      if (ldrLines > 1) {
        setBulkError(
          `Block #${i + 1} contains ${ldrLines} =LDR headers without a blank line between them.`,
        );
        return;
      }
    }
    const edits: Record<number, string> = {};
    items.forEach((item, i) => {
      if (blocks[i].trimEnd() !== item.mrk.trimEnd()) {
        edits[item.origIndex ?? item.index] = blocks[i];
      }
    });
    setBulkError(null);
    setBulkEditMode(false);
    if (Object.keys(edits).length > 0) {
      onSavePageEdits(edits);
    }
  }, [bulkDraft, items, onSavePageEdits]);

  useEffect(() => {
    if (!bulkEditMode || !isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleApplyBulkEdit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bulkEditMode, handleApplyBulkEdit, isActive]);

  const handleJump = () => {
    const num = parseInt(jumpValue, 10);
    if (Number.isNaN(num) || num < 1) return;
    const clamped = Math.min(effectiveTotal, num);
    const nextOffset = Math.floor((clamped - 1) / limit) * limit;
    setBulkEditMode(false);
    onPageChange(nextOffset, limit);
    setJumpValue('');
  };

  const handleCopyAllShown = async () => {
    const combined = (bulkEditMode ? bulkDraft : items.map((it) => it.mrk).join('\n\n')) + '\n';
    const ok = await copyToClipboard(combined);
    if (ok) {
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    }
  };

  const handleCopyOne = async (item: AllRecordItem) => {
    const ok = await copyToClipboard(item.mrk);
    if (ok) {
      setCopiedIdx(item.index);
      setTimeout(() => setCopiedIdx(null), 1500);
    }
  };

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#141619]">
      {/* Sticky MarcEditor-style Multi-Record Toolbar */}
      <div className="px-3 py-1.5 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">
            {globalQuery.trim()
              ? `Matches: ${effectiveTotal.toLocaleString()} / ${totalRecords.toLocaleString()} (#${startNum}–#${endNum})`
              : `Showing #${startNum.toLocaleString()}–#${endNum.toLocaleString()} of ${totalRecords.toLocaleString()}`}
          </span>

          <select
            aria-label="Records per page"
            value={limit}
            disabled={bulkEditMode}
            onChange={(e) => onPageChange(0, Number(e.target.value))}
            className="rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-1.5 py-0.5 text-[11px] text-zinc-700 dark:text-zinc-300 disabled:opacity-45 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
          >
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
            <option value={250}>250 / page</option>
            <option value={500}>500 / page</option>
          </select>

          <div className="relative">
            <Search className="h-3 w-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              disabled={bulkEditMode}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Global search ALL records…"
              aria-label="Search across all MARC records"
              className="w-48 pl-6 pr-6 py-0.5 text-[11px] font-mono rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400 disabled:opacity-45"
            />
            {searchInput && !bulkEditMode && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  onSearchChange('');
                }}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {totalPages > 1 && !bulkEditMode && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleJump();
              }}
              className="inline-flex items-center gap-1"
            >
              <input
                type="number"
                min={1}
                max={effectiveTotal}
                value={jumpValue}
                onChange={(e) => setJumpValue(e.target.value)}
                placeholder={globalQuery.trim() ? 'Match #' : 'Jump #'}
                aria-label={globalQuery.trim() ? 'Jump to match number' : 'Jump to record number'}
                className="w-16 px-1.5 py-0.5 text-[11px] font-mono rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100"
              />
              <button
                type="submit"
                className="px-1.5 py-0.5 text-[11px] rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] cursor-pointer"
              >
                Go
              </button>
            </form>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {totalPages > 1 && !bulkEditMode && (
            <div className="inline-flex items-center gap-0.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums">
              <button
                type="button"
                disabled={offset <= 0 || isLoading}
                onClick={() => onPageChange(Math.max(0, offset - limit), limit)}
                aria-label="Previous page"
                className="p-1 rounded hover:bg-[#E5E5E5] dark:hover:bg-[#282D36] disabled:opacity-30 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1">
                Page {currentPage}/{totalPages}
              </span>
              <button
                type="button"
                disabled={offset + limit >= effectiveTotal || isLoading}
                onClick={() => onPageChange(offset + limit, limit)}
                aria-label="Next page"
                className="p-1 rounded hover:bg-[#E5E5E5] dark:hover:bg-[#282D36] disabled:opacity-30 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!bulkEditMode ? (
            <>
              {globalQuery.trim() && matchedRecords > 0 && onExportMatches && (
                <HoverTip
                  side="bottom"
                  heading="Export Matched Subset"
                  text={`Download a new ${outputFormatLabel} file containing ONLY the ${matchedRecords.toLocaleString()} records that match "${globalQuery.trim()}".`}
                >
                  <button
                    type="button"
                    disabled={isExportingMatches || isLoading}
                    onClick={() => onExportMatches(globalQuery.trim())}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#0F4C81] dark:border-blue-500 bg-white dark:bg-[#20242B] text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    {isExportingMatches ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Download className="h-3 w-3" />
                    )}
                    <span>
                      Export {matchedRecords.toLocaleString()} {matchedRecords === 1 ? 'Match' : 'Matches'} ({outputFormatLabel})
                    </span>
                  </button>
                </HoverTip>
              )}

              <HoverTip
                side="bottom"
                heading="Edit Page as Raw .mrk"
                text="Opens all records currently shown on this page inside one continuous plain-text editor (just like MarcEdit's MarcEditor) so you can edit multiple records at once and click Apply Page."
              >
                <button
                  type="button"
                  disabled={items.length === 0 || isLoading}
                  onClick={handleEnterBulkEdit}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-[#0F4C81] dark:bg-blue-600 text-white hover:bg-[#0B3B66] disabled:opacity-40 cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                  <span>Edit Page (.mrk)</span>
                </button>
              </HoverTip>

              <HoverTip
                side="bottom"
                text={`Copy all ${items.length} records displayed on this page as plain .mrk text.`}
              >
                <button
                  type="button"
                  disabled={items.length === 0}
                  onClick={handleCopyAllShown}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:bg-[#F3F3F3] dark:hover:bg-[#282D36] disabled:opacity-40 cursor-pointer"
                >
                  {copiedAll ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedAll ? 'Copied' : `Copy ${items.length}`}</span>
                </button>
              </HoverTip>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setBulkEditMode(false);
                  setBulkError(null);
                }}
                className="px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyBulkEdit}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-[#0F4C81] dark:bg-blue-600 text-white hover:bg-[#0B3B66] cursor-pointer"
              >
                <Save className="h-3 w-3" />
                <span>Apply Page ({items.length})</span>
              </button>
            </>
          )}
        </div>
      </div>

      {bulkError && (
        <div
          role="alert"
          className="px-3 py-1.5 border-b border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-[11px] text-rose-800 dark:text-rose-200 flex items-center gap-1.5 shrink-0"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{bulkError}</span>
        </div>
      )}

      {/* MODE A: Inline Raw Bulk MarcEditor Textarea */}
      {bulkEditMode ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="px-3 py-1 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50 text-[11px] text-amber-900 dark:text-amber-200 shrink-0">
            MarcEditor Bulk Mode — editing all {items.length} {items.length === 1 ? 'record' : 'records'} on this page. Keep one blank line between records. Press <kbd className="font-mono font-semibold">Ctrl+S</kbd> or click <strong>Apply Page</strong> to save.
          </div>
          <textarea
            value={bulkDraft}
            onChange={(e) => setBulkDraft(e.target.value)}
            spellCheck={false}
            aria-label="Bulk edit MARC records on current page"
            className="flex-1 w-full p-4 font-mono text-xs leading-[1.6] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100 resize-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F4C81] dark:focus-visible:ring-blue-400"
          />
        </div>
      ) : (
        /* MODE B: Syntax-Highlighted Multi-Record Stream */
        <div className="flex-1 overflow-auto relative divide-y divide-[#DCDCDC] dark:divide-[#282E38]">
          {isLoading && (
            <div className="absolute inset-0 z-10 bg-white/75 dark:bg-[#141619]/75 flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81] dark:text-blue-400" />
              <span>Loading MARC records…</span>
            </div>
          )}

          {error && !isLoading ? (
            <div className="p-8 text-center flex flex-col items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="h-4 w-4" />
              <span>{error}</span>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="px-2.5 py-1 rounded border border-rose-400 dark:border-rose-700 bg-white dark:bg-[#20242B] text-rose-800 dark:text-rose-200 hover:bg-rose-50 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          ) : items.length === 0 && !isLoading ? (
            <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {globalQuery.trim()
                ? `No records across the entire file match "${globalQuery.trim()}".`
                : 'No records to display.'}
            </div>
          ) : (
            items.map((item) => {
              const editKey = item.origIndex ?? item.index;
              const isEdited = Boolean(editedIndices[editKey]);
              const lines = item.mrk.split('\n');
              const qLower = globalQuery.trim().toLowerCase();
              return (
                <article key={item.index} className="bg-white dark:bg-[#141619]">
                  <div className="px-3 py-1 bg-[#F4F5F7] dark:bg-[#1B1E24] border-b border-[#E5E5E5] dark:border-[#242933] flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-[#0F4C81] dark:text-blue-300 tabular-nums shrink-0">
                        #{item.index + 1}
                      </span>
                      <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                        {item.title}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-400 shrink-0 tabular-nums">
                        ({lines.length} lines)
                      </span>
                      {isEdited && (
                        <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400 font-semibold shrink-0">
                          edited
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyOne(item)}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] text-zinc-600 dark:text-zinc-300 hover:border-[#0F4C81] cursor-pointer"
                      >
                        {copiedIdx === item.index ? (
                          <Check className="h-2.5 w-2.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-2.5 w-2.5" />
                        )}
                        <span>{copiedIdx === item.index ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditRecord(item.index)}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#0F4C81] dark:border-blue-500 text-[11px] font-medium text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white cursor-pointer"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                        <span>Edit</span>
                      </button>
                      {onDeleteRecord && (
                        <button
                          type="button"
                          onClick={() => onDeleteRecord(editKey, item.title)}
                          title={`Delete record #${item.index + 1}`}
                          aria-label={`Delete record #${item.index + 1}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:border-rose-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="px-3 py-2 font-mono text-xs leading-[1.55] overflow-x-auto">
                    {lines.map((line, lineIdx) => {
                      const isMatch = Boolean(qLower && line.toLowerCase().includes(qLower));
                      return (
                        <div
                          key={lineIdx}
                          className={`whitespace-pre-wrap break-words ${
                            isMatch ? 'bg-amber-100/70 dark:bg-amber-900/35 px-1 -mx-1 rounded' : ''
                          }`}
                        >
                          {renderMarcLine(line)}
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })
          )}

          {totalPages > 1 && (
            <div className="px-4 py-2.5 bg-[#F8F8F8] dark:bg-[#191C21] flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
              <span>
                Page {currentPage} of {totalPages} ({effectiveTotal.toLocaleString()}{' '}
                {globalQuery.trim() ? 'matching' : 'total'} records)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={offset <= 0 || isLoading}
                  onClick={() => onPageChange(Math.max(0, offset - limit), limit)}
                  className="px-2.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-200 disabled:opacity-35 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={offset + limit >= effectiveTotal || isLoading}
                  onClick={() => onPageChange(offset + limit, limit)}
                  className="px-2.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-200 disabled:opacity-35 cursor-pointer"
                >
                  Next Page
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
