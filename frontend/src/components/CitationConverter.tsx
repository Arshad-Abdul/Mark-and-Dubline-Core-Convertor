import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  Loader2,
} from 'lucide-react';
import { apiUrl, deleteUploadSession, readErrorMessage } from '../api';
import CsvEncodingPicker from './CsvEncodingPicker';
import {
  DEFAULT_SERVER_LIMITS,
  getCsvEncodingMeta,
  validateFilesAgainstLimits,
} from '../constants/csvEncoding';
import {
  BIBTEX_SAMPLE_FILENAME,
  createSampleFile,
  downloadSampleFile,
  RIS_SAMPLE_FILENAME,
  SAMPLE_SNIPPETS,
} from '../constants/sampleFiles';
import type { CsvEncoding, DublinCoreDuplicate, HistoryEntry, ServerLimits } from '../types';
import {
  copyToClipboard,
  downloadBlob,
  formatFileSize,
  generateId,
  parseContentDispositionFilename,
} from '../utils';
import MarcSyntaxBlock from './MarcSyntaxBlock';
import HoverTip from './HoverTip';

interface CitationPreview {
  sessionId?: string;
  detectedFormat: 'bibtex' | 'ris';
  recordCount: number;
  originalRecordCount: number;
  duplicateCount: number;
  duplicates: DublinCoreDuplicate[];
  header: string[];
  rows: string[][];
  previewCount: number;
  previewMrk: string;
}

interface CitationConverterProps {
  onRecordHistory: (entry: HistoryEntry) => void;
  limits?: ServerLimits;
}

type CitationView = 'dc' | 'marc' | 'duplicates';
type ExportTarget = 'dspace-csv' | 'mrc' | 'mrk' | 'marcxml';

const HANDLE_STORAGE_KEY = 'dspace-collection-handle';

function loadSavedHandle(): string {
  try {
    return localStorage.getItem(HANDLE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export default function CitationConverter({
  onRecordHistory,
  limits = DEFAULT_SERVER_LIMITS,
}: CitationConverterProps) {
  const [file, setFile] = useState<File | null>(null);
  const [target, setTarget] = useState<ExportTarget>('dspace-csv');
  const [collectionHandle, setCollectionHandle] = useState(loadSavedHandle);
  const [maxAuthors, setMaxAuthors] = useState(20);
  const [csvEncoding, setCsvEncoding] = useState<CsvEncoding>('utf8');
  const [deduplicate, setDeduplicate] = useState(false);
  const [activeView, setActiveView] = useState<CitationView>('dc');
  const [handleWarning, setHandleWarning] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);
  const [copiedMrk, setCopiedMrk] = useState(false);

  const [preview, setPreview] = useState<CitationPreview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const fetchPreview = useCallback(
    (
      targetFile: File | null,
      targetMaxAuthors: number,
      targetHandle: string,
      targetDedup: boolean,
      useCachedSession = false,
    ) => {
      abortRef.current?.abort();
      if (!targetFile) {
        if (sessionIdRef.current) {
          deleteUploadSession(sessionIdRef.current);
          sessionIdRef.current = null;
        }
        setPreview(null);
        setError(null);
        setIsLoading(false);
        return;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setIsLoading(true);
      setError(null);

      const send = (sid: string | null) => {
        const form = new FormData();
        if (sid) form.append('sessionId', sid);
        else form.append('file', targetFile);
        form.append('maxAuthors', String(targetMaxAuthors));
        form.append('collectionHandle', targetHandle.trim());
        form.append('deduplicate', String(targetDedup));
        return fetch(apiUrl('/api/citations/preview'), {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
      };

      const initialSid = useCachedSession ? sessionIdRef.current : null;
      send(initialSid)
        .then(async (res) => {
          if (res.status === 410 && initialSid) {
            sessionIdRef.current = null;
            return send(null);
          }
          return res;
        })
        .then(async (res) => {
          if (!res.ok) throw new Error(await readErrorMessage(res, 'Preview failed'));
          return res.json() as Promise<CitationPreview>;
        })
        .then((data) => {
          if (controller.signal.aborted) return;
          if (data.sessionId) sessionIdRef.current = data.sessionId;
          setPreview(data);
        })
        .catch((err) => {
          if (!controller.signal.aborted) {
            setPreview(null);
            setError(err instanceof Error ? err.message : 'Unable to parse BibTeX/RIS file.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsLoading(false);
        });
    },
    [],
  );

  const handleSelectFile = useCallback(
    (next: File | null) => {
      if (next) {
        const limitErr = validateFilesAgainstLimits([next], limits);
        if (limitErr) {
          setError(limitErr);
          return;
        }
      }
      if (sessionIdRef.current) {
        deleteUploadSession(sessionIdRef.current);
        sessionIdRef.current = null;
      }
      setFile(next);
      setDeduplicate(false);
      setSuccess(null);
      setError(null);
      setActiveView('dc');
      fetchPreview(next, maxAuthors, collectionHandle, false, false);
    },
    [collectionHandle, fetchPreview, limits, maxAuthors],
  );

  const handleHandleChange = (val: string) => {
    setCollectionHandle(val);
    setHandleWarning(false);
    try {
      localStorage.setItem(HANDLE_STORAGE_KEY, val);
    } catch {
      // ignore
    }
  };

  const handleExport = async () => {
    if (!file) return;
    if (target === 'dspace-csv' && !collectionHandle.trim()) {
      setHandleWarning(true);
      return;
    }
    setHandleWarning(false);
    setIsExporting(true);
    setError(null);
    setSuccess(null);

    try {
      const sendExport = (sid: string | null) => {
        const form = new FormData();
        if (sid) form.append('sessionId', sid);
        else form.append('file', file);
        form.append('target', target);
        form.append('maxAuthors', String(maxAuthors));
        form.append('collectionHandle', collectionHandle.trim());
        form.append('csvEncoding', csvEncoding);
        form.append('deduplicate', String(deduplicate));
        return fetch(apiUrl('/api/citations/convert'), { method: 'POST', body: form });
      };
      let res = await sendExport(sessionIdRef.current);
      if (res.status === 410 && sessionIdRef.current) {
        sessionIdRef.current = null;
        res = await sendExport(null);
      }
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Conversion failed'));

      const ext = target === 'dspace-csv' ? 'csv' : target === 'marcxml' ? 'xml' : target;
      const fallback = `${file.name.replace(/\.[^.]+$/, '')}.${ext}`;
      const filename = parseContentDispositionFilename(res.headers.get('Content-Disposition'), fallback);
      const recordCount = Number(res.headers.get('X-Record-Count') || '0');
      const blob = await res.blob();
      downloadBlob(blob, filename);

      setSuccess(`Saved ${recordCount.toLocaleString()} records → ${filename}`);
      onRecordHistory({
        id: generateId(),
        tool: 'citations',
        filename: file.name,
        outputFilename: filename,
        outputLabel:
          target === 'dspace-csv'
            ? `DSpace CSV (${getCsvEncodingMeta(csvEncoding).shortLabel})`
            : `MARC ${target}`,
        recordCount,
        warningsCount: 0,
        timestamp: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const cliCommand = `dspace metadata-import -f "${file ? file.name.replace(/\.[^.]+$/, '') : 'citations'}_dublin_core.csv" -e admin@yourdomain.edu`;

  const handleCopyCli = async () => {
    const ok = await copyToClipboard(cliCommand);
    if (ok) {
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 1800);
    }
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };
  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  };
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) handleSelectFile(dropped);
  };

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative h-full flex flex-col bg-white dark:bg-[#141619]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".bib,.bibtex,.ris,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleSelectFile(f);
          e.target.value = '';
        }}
      />

      {isDragging && (
        <div className="absolute inset-0 z-40 bg-[#0F4C81]/10 dark:bg-blue-500/15 border-2 border-dashed border-[#0F4C81] dark:border-blue-400 flex items-center justify-center pointer-events-none">
          <div className="px-5 py-3 bg-white dark:bg-[#1B1E23] border border-[#0F4C81] dark:border-blue-400 text-xs font-semibold text-[#0F4C81] dark:text-blue-300">
            Drop BibTeX (.bib) or RIS (.ris) file to convert
          </div>
        </div>
      )}

      {!file ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-auto">
          <div className="w-full max-w-3xl">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E5E5] dark:border-[#262B33]">
              <div>
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  BibTeX / RIS → DSpace &amp; MARC21
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  Convert reference files (.bib, .ris) from Zotero, Mendeley, Google Scholar, or IEEE into DSpace CSV or MARC21.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectFile(createSampleFile('bibtex'))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-800 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <BookMarked className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
                  <span>Load .bib Sample</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectFile(createSampleFile('ris'))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-800 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <span>Load .ris Sample</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Open .bib / .ris…</span>
                </button>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#181B20]">
                <div className="flex items-center justify-between mb-1.5 text-[11px]">
                  <span className="font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    BibTeX ({BIBTEX_SAMPLE_FILENAME})
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadSampleFile('bibtex')}
                    className="inline-flex items-center gap-1 text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download</span>
                  </button>
                </div>
                <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#2A303A] bg-white dark:bg-[#141619] font-mono text-[10px] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                  <code>{SAMPLE_SNIPPETS.bibtex}</code>
                </pre>
              </div>

              <div className="p-3 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#181B20]">
                <div className="flex items-center justify-between mb-1.5 text-[11px]">
                  <span className="font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    RIS ({RIS_SAMPLE_FILENAME})
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadSampleFile('ris')}
                    className="inline-flex items-center gap-1 text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download</span>
                  </button>
                </div>
                <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#2A303A] bg-white dark:bg-[#141619] font-mono text-[10px] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                  <code>{SAMPLE_SNIPPETS.ris}</code>
                </pre>
              </div>
            </div>

            <p className="mt-4 pt-3 border-t border-[#EFEFEF] dark:border-[#232830] font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
              Limits: Max {limits.maxFileSizeMb} MB / file · up to {limits.maxRecords.toLocaleString()} records · Decodes LaTeX accents automatically
            </p>

            {error && (
              <div role="alert" className="mt-3 p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <section className="flex-1 min-w-0 min-h-[460px] lg:min-h-0 flex flex-col bg-white dark:bg-[#141619]">
            <div className="h-9 px-2 border-b border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between gap-2 shrink-0">
              <div role="tablist" aria-label="Citation views" className="flex items-center gap-0.5 h-full">
                {(
                  [
                    [
                      'dc',
                      `DSpace Grid (${preview?.previewCount ?? 0} of ${preview?.recordCount?.toLocaleString() ?? 0})`,
                      'Preview how your BibTeX/RIS entries map into DSpace Dublin Core columns (dc.title, dc.contributor.author, dc.identifier.doi).',
                    ],
                    [
                      'marc',
                      'MARC21 Preview (.mrk)',
                      'Preview the first 5 references converted directly into MARC21 (.mrk) catalog records.',
                    ],
                    [
                      'duplicates',
                      `Duplicates (${preview?.duplicateCount ?? 0})`,
                      'Shows entries sharing the same DOI or Title so you can deduplicate them before export.',
                    ],
                  ] as [CitationView, string, string][]
                ).map(([v, label, tip]) => (
                  <HoverTip key={v} side="bottom" className="h-full flex" text={tip}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeView === v}
                      onClick={() => setActiveView(v)}
                      className={`h-full px-2.5 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                        activeView === v
                          ? 'border-[#0F4C81] dark:border-blue-400 text-[#0F4C81] dark:text-blue-300 bg-white dark:bg-[#141619]'
                          : 'border-transparent text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  </HoverTip>
                ))}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  Replace…
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectFile(null)}
                  className="px-2 py-1 text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-hidden relative">
              {isLoading && (
                <div className="absolute inset-0 z-20 bg-white/75 dark:bg-[#141619]/75 flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81] dark:text-blue-400" />
                  <span>Parsing citations…</span>
                </div>
              )}

              {activeView === 'dc' && preview && (
                <div className="h-full overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038]">
                      <tr>
                        <th className="py-1.5 px-2.5 font-mono text-[11px] font-semibold text-zinc-500 border-r border-[#DCDCDC] dark:border-[#2B3038] w-10 text-center">
                          #
                        </th>
                        {preview.header.map((col, idx) => (
                          <th
                            key={idx}
                            className="py-1.5 px-2.5 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 border-r border-[#DCDCDC] dark:border-[#2B3038] whitespace-nowrap"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                      {preview.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]">
                          <td className="py-1.5 px-2 font-mono text-[11px] text-zinc-400 border-r border-[#EFEFEF] dark:border-[#22272F] text-center tabular-nums">
                            {rIdx + 1}
                          </td>
                          {preview.header.map((col, cIdx) => {
                            const val = col === 'collection' ? collectionHandle.trim() : (row[cIdx] ?? '');
                            return (
                              <td
                                key={cIdx}
                                title={val}
                                className="py-1.5 px-2.5 border-r border-[#F3F3F3] dark:border-[#1E232B] max-w-[230px] truncate text-zinc-800 dark:text-zinc-200"
                              >
                                {val || <span className="text-zinc-300 dark:text-zinc-600">—</span>}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {activeView === 'marc' && preview && (
                <div className="h-full flex flex-col">
                  <div className="px-3 py-1.5 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex items-center justify-between text-xs shrink-0">
                    <span className="text-zinc-600 dark:text-zinc-400">
                      Previewing first {Math.min(5, preview.recordCount)} of{' '}
                      {preview.recordCount.toLocaleString()} MARC21 records
                    </span>
                    <button
                      type="button"
                      disabled={!preview.previewMrk}
                      onClick={async () => {
                        if (!preview.previewMrk) return;
                        const ok = await copyToClipboard(preview.previewMrk);
                        if (ok) {
                          setCopiedMrk(true);
                          setTimeout(() => setCopiedMrk(false), 1600);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] disabled:opacity-40 cursor-pointer"
                    >
                      {copiedMrk ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedMrk ? 'Copied' : 'Copy .mrk'}</span>
                    </button>
                  </div>
                  <div className="flex-1 overflow-auto p-4">
                    <MarcSyntaxBlock text={preview.previewMrk} />
                  </div>
                </div>
              )}

              {activeView === 'duplicates' && (
                <div className="h-full overflow-auto">
                  {(preview?.duplicates || []).length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-5 w-5" />
                      <span>No duplicate DOIs or titles detected.</span>
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038] text-zinc-600 dark:text-zinc-300">
                        <tr>
                          <th className="py-1.5 px-4 font-mono w-20">Row</th>
                          <th className="py-1.5 px-3 font-mono w-24">Matches</th>
                          <th className="py-1.5 px-3 font-mono w-28">Matched By</th>
                          <th className="py-1.5 px-3 font-mono">Key</th>
                          <th className="py-1.5 px-4">Title</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
                        {(preview?.duplicates || []).map((d, i) => (
                          <tr key={i} className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]">
                            <td className="py-1.5 px-4 font-mono text-zinc-500">#{d.rowIndex + 1}</td>
                            <td className="py-1.5 px-3 font-mono text-zinc-500">#{d.firstIndex + 1}</td>
                            <td className="py-1.5 px-3 font-mono font-semibold text-amber-700 dark:text-amber-400">
                              {d.reason}
                            </td>
                            <td className="py-1.5 px-3 font-mono text-[11px] max-w-[200px] truncate">{d.key}</td>
                            <td className="py-1.5 px-4 max-w-[300px] truncate">{d.title}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          </section>

          <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-[#DCDCDC] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col overflow-y-auto">
            <div className="h-9 px-3.5 border-b border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center text-xs font-semibold text-zinc-800 dark:text-zinc-200 shrink-0">
              Export Settings
            </div>

            <div className="p-3.5 flex flex-col gap-3.5 text-xs">
              <div>
                <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                  Output Target
                </div>
                <div className="flex flex-col gap-1">
                  {(
                    [
                      [
                        'dspace-csv',
                        'DSpace Dublin Core',
                        '.csv',
                        'Exports a DSpace 5–8 batch metadata CSV with || multi-value delimiters and your Collection Handle.',
                      ],
                      [
                        'mrc',
                        'MARC21 Binary (ISO 2709)',
                        '.mrc',
                        'Exports standard binary MARC21 (.mrc) ready to stage & import into Koha, Alma, or Symphony.',
                      ],
                      [
                        'mrk',
                        'MARC21 Breaker Text',
                        '.mrk',
                        'Exports human-readable MarcEdit .mrk text that you can review or open in MARC21 Workbench.',
                      ],
                      [
                        'marcxml',
                        'MARCXML (LoC slim)',
                        '.xml',
                        'Exports Library of Congress MARCXML (.xml) for XML workflows and repository ingest.',
                      ],
                    ] as [ExportTarget, string, string, string][]
                  ).map(([val, label, ext, tip]) => (
                    <HoverTip key={val} side="left" block heading={`${label} (${ext})`} text={tip}>
                      <button
                        type="button"
                        onClick={() => setTarget(val)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded border text-left cursor-pointer ${
                          target === val
                            ? 'border-[#0F4C81] dark:border-blue-500 bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-200 font-semibold'
                            : 'border-[#DCDCDC] dark:border-[#2E343E] bg-white dark:bg-[#141619] text-zinc-800 dark:text-zinc-200'
                        }`}
                      >
                        <span>{label}</span>
                        <span className="font-mono text-[11px] text-zinc-500">{ext}</span>
                      </button>
                    </HoverTip>
                  ))}
                </div>
              </div>

              {(preview?.duplicateCount ?? 0) > 0 && (
                <HoverTip
                  side="left"
                  block
                  text="When checked, keeps the first reference and removes later duplicates (matched by DOI or Title) before exporting."
                >
                  <div className="w-full p-2.5 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[11px] text-amber-900 dark:text-amber-200">
                      <span className="font-semibold">{preview?.duplicateCount} duplicate(s) found</span>
                      <button type="button" onClick={() => setActiveView('duplicates')} className="underline cursor-pointer">
                        Inspect
                      </button>
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] text-amber-900 dark:text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deduplicate}
                        onChange={(e) => {
                          setDeduplicate(e.target.checked);
                          if (file) fetchPreview(file, maxAuthors, collectionHandle, e.target.checked, true);
                        }}
                        className="accent-[#0F4C81]"
                      />
                      <span>Remove duplicate entries on export</span>
                    </label>
                  </div>
                </HoverTip>
              )}

              {target === 'dspace-csv' && (
                <>
                  <HoverTip
                    side="left"
                    block
                    heading="DSpace Collection Handle"
                    text="Paste your DSpace target collection handle (e.g. 123456789/42). Required so DSpace knows which collection to place imported citations in."
                  >
                    <div className="w-full">
                      <label htmlFor="cit-handle" className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                        DSpace Collection Handle <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="cit-handle"
                        type="text"
                        value={collectionHandle}
                        onChange={(e) => handleHandleChange(e.target.value)}
                        placeholder="e.g. 123456789/42"
                        className={`w-full rounded border bg-white dark:bg-[#141619] px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none ${
                          handleWarning ? 'border-rose-500' : 'border-[#D4D4D4] dark:border-[#323842] focus:border-[#0F4C81]'
                        }`}
                      />
                      {handleWarning && (
                        <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">
                          Enter your DSpace collection handle before exporting CSV.
                        </p>
                      )}
                    </div>
                  </HoverTip>

                  <HoverTip
                    side="left"
                    block
                    heading="Max Authors per Record"
                    text="Limits how many authors are written into dc.contributor.author per citation. Select 'All' to include every author."
                  >
                    <div className="w-full">
                      <span className="block font-medium text-zinc-800 dark:text-zinc-200 mb-1">Max Authors</span>
                      <div className="grid grid-cols-5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5">
                        {[5, 10, 20, 50, 0].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => {
                              setMaxAuthors(n);
                              if (file) fetchPreview(file, n, collectionHandle, deduplicate, true);
                            }}
                            className={`rounded py-1 text-xs font-mono cursor-pointer ${
                              maxAuthors === n
                                ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                                : 'text-zinc-600 dark:text-zinc-400'
                            }`}
                          >
                            {n === 0 ? 'All' : n}
                          </button>
                        ))}
                      </div>
                    </div>
                  </HoverTip>

                  <CsvEncodingPicker
                    idPrefix="cit"
                    value={csvEncoding}
                    onChange={setCsvEncoding}
                    recommendedId="utf8"
                    recommendedContext="DSpace"
                  />
                </>
              )}

              <button
                type="button"
                onClick={handleExport}
                disabled={isExporting}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white font-medium text-xs cursor-pointer"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Exporting…</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      {target === 'dspace-csv'
                        ? 'Export DSpace CSV'
                        : `Export MARC ${target.toUpperCase()}`}
                    </span>
                  </>
                )}
              </button>

              {error && (
                <div role="alert" className="p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 flex items-start gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {success && (
                <div role="status" className="p-2.5 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 flex items-start gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{success}</span>
                </div>
              )}

              {target === 'dspace-csv' && (
                <div className="pt-3 border-t border-[#E5E5E5] dark:border-[#262B33]">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-semibold text-[11px] text-zinc-700 dark:text-zinc-300">
                      DSpace CLI Import
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCli}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-600 dark:text-zinc-300 cursor-pointer"
                    >
                      {copiedCli ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedCli ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#2B3038] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-800 dark:text-zinc-200 overflow-x-auto">
                    <code>{cliCommand}</code>
                  </pre>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      <footer className="h-7 px-3 border-t border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex items-center justify-between gap-4 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0 tabular-nums">
        <div className="flex items-center gap-3 truncate">
          <span className="truncate">{file ? `${file.name} (${formatFileSize(file.size)})` : 'No file open'}</span>
          {preview && (
            <>
              <span>·</span>
              <span className="uppercase">{preview.detectedFormat}</span>
              <span>·</span>
              <span>{preview.recordCount.toLocaleString()} records</span>
            </>
          )}
        </div>
        <span className="shrink-0">
          {target === 'dspace-csv'
            ? `DSpace CSV · ${getCsvEncodingMeta(csvEncoding).shortLabel}`
            : `MARC21 (${target.toUpperCase()})`}
        </span>
      </footer>
    </div>
  );
}
