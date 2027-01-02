import { useEffect, useRef, useState } from 'react';
import { AlertCircle, BookPlus, CheckCircle2, Loader2, Search, X } from 'lucide-react';
import { copyCatalogBooksApi } from '../../api';
import type { CopyCatalogResponse } from '../../api';
import HoverTip from '../HoverTip';

interface MarcCopyCatalogModalProps {
  open: boolean;
  onClose: () => void;
  onLoadFile: (file: File) => void;
  canAppendToOpen?: boolean;
  openFileName?: string;
  onAppendMrk?: (mrkText: string, addedCount: number) => void;
}

export default function MarcCopyCatalogModal({
  open,
  onClose,
  onLoadFile,
  canAppendToOpen = false,
  openFileName = '',
  onAppendMrk,
}: MarcCopyCatalogModalProps) {
  const [mode, setMode] = useState<'isbn' | 'title'>('isbn');
  const [input, setInput] = useState('');
  const [maxRecords, setMaxRecords] = useState(5);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CopyCatalogResponse | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        abortRef.current?.abort();
        setIsLoading(false);
        setResult(null);
        setError(null);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleFetch = async () => {
    if (!input.trim()) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true);
    setError(null);
    setResult(null);

    try {
      const data = await copyCatalogBooksApi({
        mode,
        input: input.trim(),
        maxRecords,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setResult(data);
      if (data.foundCount === 0) {
        setError(
          mode === 'isbn'
            ? 'ISBN not indexed yet in LoC SRU, Harvard, OpenLibrary, Google Books, DOAB, or CrossRef — try the Title Search tab instead.'
            : 'No matching books found in LoC SRU, Harvard LibraryCloud, OpenLibrary, or Google Books. Try a shorter title or ISBN.',
        );
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Copy-cataloging lookup failed.');
      }
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setIsLoading(false);
  };

  const buildUniqueFilename = () => {
    const count = result?.foundCount ?? 1;
    const firstIsbn = result?.items?.[0]?.isbn?.replace(/[^0-9Xx]/g, '') || '';
    const suffix = String(Date.now()).slice(-4);
    if (mode === 'isbn' && count === 1 && firstIsbn) {
      return `copy_catalog_${firstIsbn}_${suffix}.mrk`;
    }
    return mode === 'isbn'
      ? `copy_catalog_${count}books_${suffix}.mrk`
      : `title_search_${count}books_${suffix}.mrk`;
  };

  const handleOpenAsNewFile = () => {
    if (!result?.mrk) return;
    const file = new File([result.mrk], buildUniqueFilename(), {
      type: 'text/plain;charset=utf-8',
    });
    setResult(null);
    setError(null);
    setInput('');
    onLoadFile(file);
    onClose();
  };

  const handleAppendToCurrent = () => {
    if (!result?.mrk || !onAppendMrk) return;
    const mrk = result.mrk;
    const count = result.foundCount;
    setResult(null);
    setError(null);
    setInput('');
    onAppendMrk(mrk, count);
    onClose();
  };

  const handleCloseModal = () => {
    handleCancel();
    setResult(null);
    setError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fetch MARC21 Records by ISBN or Title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseModal();
      }}
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#181B20] shadow-xl flex flex-col max-h-[85vh]">
        <div className="px-4 py-2.5 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1E2127] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookPlus className="h-4 w-4 text-[#0F4C81] dark:text-blue-400" />
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Copy-Cataloging: Fetch MARC21 by ISBN or Title (Free Open APIs)
            </span>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Close modal"
            className="p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex flex-col gap-3 text-xs">
          <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Pull full Koha/RDA-ready MARC21 records (with <code className="font-mono">050</code> LC &amp;{' '}
            <code className="font-mono">082</code> Dewey call numbers, <code className="font-mono">650</code> LCSH subjects,{' '}
            <code className="font-mono">520</code> abstract, and Open Access tags) automatically from{' '}
            <strong>Library of Congress SRU → Harvard LibraryCloud → OpenLibrary → Google Books → CrossRef</strong>.
          </p>

          <div className="grid grid-cols-2 rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5">
            <HoverTip
              side="bottom"
              block
              text="Paste 1 to 30 ISBN-10 or ISBN-13 numbers (one per line or comma-separated) to batch-fetch complete MARC21 records."
            >
              <button
                type="button"
                onClick={() => {
                  handleCancel();
                  setMode('isbn');
                  setInput('');
                  setResult(null);
                  setError(null);
                }}
                className={`w-full py-1.5 rounded text-xs font-medium cursor-pointer ${
                  mode === 'isbn'
                    ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Batch ISBNs (up to 30)
              </button>
            </HoverTip>
            <HoverTip
              side="bottom"
              block
              text="Search Library of Congress SRU, Harvard LibraryCloud, OpenLibrary Search, and Google Books in parallel by book title to fetch ready MARC21 records."
            >
              <button
                type="button"
                onClick={() => {
                  handleCancel();
                  setMode('title');
                  setInput('');
                  setResult(null);
                  setError(null);
                }}
                className={`w-full py-1.5 rounded text-xs font-medium cursor-pointer ${
                  mode === 'title'
                    ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Title Search (LoC / Harvard / OL)
              </button>
            </HoverTip>
          </div>

          {mode === 'isbn' ? (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="copycat-input" className="font-medium text-zinc-800 dark:text-zinc-200">
                  Paste ISBN-10 / ISBN-13 (one per line)
                </label>
                <button
                  type="button"
                  onClick={() => setInput('9780190050108\n9780262033848\n9781108836128')}
                  className="text-[11px] text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Insert sample ISBNs
                </button>
              </div>
              <textarea
                id="copycat-input"
                rows={4}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={'9780190050108\n9780262033848\n9780131103627'}
                className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
              />
            </div>
          ) : (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label htmlFor="copycat-title" className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Book Title
                </label>
                <input
                  id="copycat-title"
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleFetch();
                  }}
                  placeholder="e.g. Introduction to Algorithms"
                  className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
                />
              </div>
              <div className="w-20">
                <label htmlFor="copycat-max" className="block text-[11px] text-zinc-500 mb-1">
                  Max results
                </label>
                <select
                  id="copycat-max"
                  value={maxRecords}
                  onChange={(e) => setMaxRecords(Number(e.target.value))}
                  className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
                >
                  {[3, 5, 10].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isLoading || !input.trim()}
              onClick={handleFetch}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium cursor-pointer"
            >
              {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              <span>{isLoading ? 'Fetching from LoC / Harvard / OL…' : 'Fetch MARC Records'}</span>
            </button>
            {isLoading && (
              <button
                type="button"
                onClick={handleCancel}
                className="px-3 py-1.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 font-medium cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>

          {error && (
            <div role="alert" className="p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 flex items-start gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {result && result.foundCount > 0 && (
            <div className="rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/25 p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Found {result.foundCount} MARC21 record{result.foundCount === 1 ? '' : 's'}
                </span>
                {result.notFound.length > 0 && (
                  <span className="font-mono text-[11px] text-amber-800 dark:text-amber-300">
                    Not found: {result.notFound.join(', ')}
                  </span>
                )}
              </div>

              <ul className="divide-y divide-[#E5E5E5] dark:divide-[#262B33] rounded border border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] max-h-48 overflow-y-auto">
                {result.items.map((it) => (
                  <li key={it.index} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {it.title}
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500 flex items-center gap-2 flex-wrap">
                        {it.isbn && <span>ISBN {it.isbn}</span>}
                        {it.lcCall && <span>LC: {it.lcCall}</span>}
                        {it.dewey && <span>DDC: {it.dewey}</span>}
                        {it.isOpenAccess && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            DOAB Open Access
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-[#0F4C81] dark:text-blue-300 shrink-0">
                      {it.source}
                    </span>
                  </li>
                ))}
              </ul>

              {canAppendToOpen && onAppendMrk ? (
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={handleAppendToCurrent}
                    className="flex-1 py-2 px-3 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-medium cursor-pointer"
                  >
                    Add {result.foundCount} Record{result.foundCount === 1 ? '' : 's'} to{' '}
                    {openFileName ? `"${openFileName}"` : 'Open Catalog'}
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenAsNewFile}
                    className="py-2 px-3 rounded border border-emerald-700/50 dark:border-emerald-700 bg-white dark:bg-[#141619] text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 font-medium cursor-pointer shrink-0"
                  >
                    Add as Separate File
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenAsNewFile}
                  className="w-full py-2 px-3 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-medium cursor-pointer"
                >
                  Open {result.foundCount} Record{result.foundCount === 1 ? '' : 's'} in MARC21 Workbench
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
