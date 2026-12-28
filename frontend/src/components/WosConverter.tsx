import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Columns3,
  Copy,
  Download,
  Loader2,
  Table2,
  Terminal,
} from 'lucide-react';
import UploadBar from './UploadBar';
import { apiUrl, readErrorMessage } from '../api';
import type { HistoryEntry } from '../types';
import {
  copyToClipboard,
  downloadBlob,
  generateId,
  parseContentDispositionFilename,
} from '../utils';

interface ConvertState {
  status: 'idle' | 'converting' | 'done' | 'error';
  message: string;
  recordCount: number;
}

interface PreviewData {
  recordCount: number;
  detectedColumns: string[];
  header: string[];
  rows: string[][];
  previewCount: number;
}

interface WosConverterProps {
  onRecordHistory: (entry: HistoryEntry) => void;
}

const HANDLE_STORAGE_KEY = 'dspace-collection-handle';

const DC_ELEMENTS = [
  { key: 'dc.title',                  tag: 'TI',      label: 'Article title',             format: 'Plain text' },
  { key: 'dc.contributor.author',     tag: 'AF / AU', label: 'Authors (or book editors)', format: 'Name 1||Name 2' },
  { key: 'dc.source',                 tag: 'SO / VL', label: 'Journal citation',          format: 'Journal, vol. X, no. Y, pp. 1–12' },
  { key: 'dc.identifier.issn',        tag: 'SN / EI', label: 'ISSN & eISSN combined',     format: '0000-0000||1111-1111' },
  { key: 'dc.identifier.doi',         tag: 'DI',      label: 'DOI (bare identifier)',     format: '10.xxxx/xxxxx' },
  { key: 'dc.identifier.wos',         tag: 'UT',      label: 'WoS accession number',      format: 'WOS:...' },
  { key: 'dc.date.issued',            tag: 'PY / PD', label: 'Publication year',          format: 'YYYY' },
  { key: 'dc.type',                   tag: 'DT',      label: 'Document type',             format: 'Article, Review, etc.' },
  { key: 'dc.subject',                tag: 'DE / ID', label: 'Author & Keywords Plus',    format: 'Term 1||Term 2' },
  { key: 'dc.publisher',              tag: 'PU',      label: 'Publisher',                 format: 'Publisher name' },
  { key: 'dc.language.iso',           tag: 'LA',      label: 'Language (ISO 639-1)',      format: 'en, fr, de, etc.' },
  { key: 'dc.rights',                 tag: 'OA',      label: 'Open access designation',   format: 'Source value' },
  { key: 'dc.description.abstract',   tag: 'AB / FU', label: 'Abstract, conf. & funding', format: 'Single-line (pipe-separated)' },
  { key: 'dc.description.provenance', tag: 'Fixed',   label: 'Source provenance',         format: 'Web of Science' },
];

const WOS_MAPPED_COLUMNS = new Set([
  'article title', 'title', 'ti', 'document title',
  'author full names', 'authors', 'af', 'au', 'book editors', 'editors', 'ed',
  'author keywords', 'de', 'keywords plus', 'id', 'keywords',
  'source title', 'source', 'so', 'volume', 'vl', 'issue', 'is',
  'beginning page', 'page start', 'bp', 'start page',
  'ending page', 'page end', 'ep', 'end page',
  'article number', 'art. no.', 'ar',
  'abstract', 'ab', 'conference title', 'conference name', 'ct',
  'conference date', 'cd', 'conference location', 'cl', 'conference sponsor', 'ho',
  'funding orgs', 'fu', 'funding text', 'fx',
  'publication year', 'year', 'py', 'publication date', 'pd', 'early access date', 'ea',
  'doi', 'di', 'doi link', 'ut (unique wos id)', 'accession number', 'ut',
  'publisher', 'pu', 'document type', 'dt',
  'issn', 'sn', 'eissn', 'ei', 'language', 'la',
  'open access designations', 'open access', 'oa',
]);

const WOS_COLUMNS_REFERENCE = [
  'Article Title (TI)', 'Author Full Names (AF)', 'Authors (AU)', 'Book Editors (ED)',
  'Source Title (SO)', 'Publication Year (PY)', 'Volume (VL)', 'Issue (IS)',
  'Beginning Page (BP)', 'Ending Page (EP)', 'Article Number (AR)', 'DOI (DI)',
  'Abstract (AB)', 'Author Keywords (DE)', 'Keywords Plus (ID)', 'Funding Orgs (FU)',
  'Funding Text (FX)', 'Publisher (PU)', 'ISSN (SN)', 'eISSN (EI)', 'Language (LA)',
  'Document Type (DT)', 'Conference Title (CT)', 'Conference Date (CD)',
  'Conference Location (CL)', 'UT (Unique WOS ID)', 'Open Access Designations (OA)',
];

function loadSavedHandle(): string {
  try {
    return localStorage.getItem(HANDLE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export default function WosConverter({ onRecordHistory }: WosConverterProps) {
  const [file, setFile] = useState<File | null>(null);
  const [maxAuthors, setMaxAuthors] = useState<number>(20);
  const [collectionHandle, setCollectionHandle] = useState<string>(loadSavedHandle);
  const [wosIdField, setWosIdField] = useState<'dc.identifier.wos' | 'dc.identifier.other'>(
    'dc.identifier.wos',
  );
  const [activeTab, setActiveTab] = useState<'preview' | 'columns'>('preview');
  const [copiedCli, setCopiedCli] = useState(false);

  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [state, setState] = useState<ConvertState>({
    status: 'idle',
    message: '',
    recordCount: 0,
  });
  const [handleWarning, setHandleWarning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const fetchPreview = useCallback(
    (
      targetFile: File | null,
      targetMaxAuthors: number,
      targetWosIdField: 'dc.identifier.wos' | 'dc.identifier.other',
      targetHandle: string,
    ) => {
      abortRef.current?.abort();
      if (!targetFile) {
        setPreview(null);
        setPreviewError(null);
        setIsPreviewLoading(false);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setIsPreviewLoading(true);
      setPreviewError(null);

      const form = new FormData();
      form.append('file', targetFile);
      form.append('maxAuthors', String(targetMaxAuthors));
      form.append('wosIdField', targetWosIdField);
      form.append('collectionHandle', targetHandle.trim());

      fetch(apiUrl('/api/wos-to-dc/preview'), {
        method: 'POST',
        body: form,
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(await readErrorMessage(res, 'Preview failed'));
          return res.json() as Promise<PreviewData>;
        })
        .then((data) => {
          if (!controller.signal.aborted) setPreview(data);
        })
        .catch((err) => {
          if (!controller.signal.aborted) {
            setPreview(null);
            setPreviewError(err instanceof Error ? err.message : 'Unable to read Web of Science file.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsPreviewLoading(false);
        });
    },
    [],
  );

  const handleSelectFiles = useCallback(
    (selected: File[]) => {
      const next = selected[0] || null;
      setFile(next);
      setState({ status: 'idle', message: '', recordCount: 0 });
      fetchPreview(next, maxAuthors, wosIdField, collectionHandle);
    },
    [collectionHandle, fetchPreview, maxAuthors, wosIdField],
  );

  const handleClear = useCallback(() => {
    setFile(null);
    setState({ status: 'idle', message: '', recordCount: 0 });
    fetchPreview(null, maxAuthors, wosIdField, collectionHandle);
  }, [collectionHandle, fetchPreview, maxAuthors, wosIdField]);

  const handleMaxAuthorsChange = (n: number) => {
    setMaxAuthors(n);
    if (file) fetchPreview(file, n, wosIdField, collectionHandle);
  };

  const handleWosIdFieldChange = (val: 'dc.identifier.wos' | 'dc.identifier.other') => {
    setWosIdField(val);
    if (file) fetchPreview(file, maxAuthors, val, collectionHandle);
  };

  const handleHandleChange = (val: string) => {
    setCollectionHandle(val);
    setHandleWarning(false);
    try {
      localStorage.setItem(HANDLE_STORAGE_KEY, val);
    } catch {
      // Ignore storage errors
    }
  };

  const handleConvert = async () => {
    if (!file) return;
    if (!collectionHandle.trim()) {
      setHandleWarning(true);
      return;
    }
    setHandleWarning(false);
    setState({ status: 'converting', message: '', recordCount: 0 });

    try {
      const form = new FormData();
      form.append('file', file);
      form.append('maxAuthors', String(maxAuthors));
      form.append('wosIdField', wosIdField);
      form.append('collectionHandle', collectionHandle.trim());

      const res = await fetch(apiUrl('/api/wos-to-dc'), { method: 'POST', body: form });
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Conversion failed'));

      const fallbackName = `${file.name.replace(/\.[^.]+$/, '')}_dublin_core.csv`;
      const filename = parseContentDispositionFilename(
        res.headers.get('Content-Disposition'),
        fallbackName,
      );
      const recordCount = Number(res.headers.get('X-Record-Count') || '0');
      const blob = await res.blob();
      downloadBlob(blob, filename);

      setState({
        status: 'done',
        message: `Exported ${recordCount.toLocaleString()} records to ${filename}`,
        recordCount,
      });
      onRecordHistory({
        id: generateId(),
        tool: 'wos',
        filename: file.name,
        outputFilename: filename,
        outputLabel: 'DSpace CSV',
        recordCount,
        warningsCount: 0,
        timestamp: Date.now(),
      });
    } catch (err) {
      setState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Conversion failed.',
        recordCount: 0,
      });
    }
  };

  const outputFilename = file
    ? `${file.name.replace(/\.[^.]+$/, '')}_dublin_core.csv`
    : 'wos_export_dublin_core.csv';
  const cliCommand = `dspace metadata-import -f "${outputFilename}" -e admin@yourdomain.edu`;

  const handleCopyCli = async () => {
    const ok = await copyToClipboard(cliCommand);
    if (ok) {
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 2000);
    }
  };

  const detectedCols = preview?.detectedColumns || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left column: upload bar & data inspector */}
      <div className="lg:col-span-8 flex flex-col gap-4 min-w-0">
        <UploadBar
          accept=".csv,.tsv,.txt,.xlsx,.xls"
          files={file ? [file] : []}
          title="Drop a Web of Science export file"
          subtitle="Supports Excel (.xls, .xlsx), UTF-16LE tab-delimited (.txt, .tsv), and CSV exports"
          recordCount={preview?.recordCount ?? null}
          onSelectFiles={handleSelectFiles}
          onClearAll={handleClear}
        />

        <div className="rounded-lg border border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#181B21] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#E4E2DA] dark:border-[#2C313B] bg-[#FBFAF7] dark:bg-[#15181E] flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="Web of Science inspector tabs" className="flex items-center gap-1">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'preview'}
                onClick={() => setActiveTab('preview')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer
                  ${activeTab === 'preview'
                    ? 'bg-white dark:bg-[#232731] text-zinc-900 dark:text-zinc-100 border border-[#DCD9D0] dark:border-[#343A46]'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 border border-transparent'}`}
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>
                  {preview
                    ? `Preview (${preview.previewCount} of ${preview.recordCount.toLocaleString()})`
                    : 'Dublin Core Crosswalk'}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'columns'}
                onClick={() => setActiveTab('columns')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer
                  ${activeTab === 'columns'
                    ? 'bg-white dark:bg-[#232731] text-zinc-900 dark:text-zinc-100 border border-[#DCD9D0] dark:border-[#343A46]'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 border border-transparent'}`}
              >
                <Columns3 className="h-3.5 w-3.5" />
                <span>
                  {detectedCols.length > 0
                    ? `Source Columns (${detectedCols.length})`
                    : `Recognized Columns (${WOS_COLUMNS_REFERENCE.length})`}
                </span>
              </button>
            </div>

            <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              14 Dublin Core fields
            </span>
          </div>

          {isPreviewLoading && (
            <div className="p-12 flex flex-col items-center justify-center gap-2 text-zinc-500 dark:text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin text-[#1B365D] dark:text-blue-400" />
              <p className="text-xs">Reading Web of Science export…</p>
            </div>
          )}

          {!isPreviewLoading && previewError && (
            <div className="p-5 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{previewError}</span>
            </div>
          )}

          {!isPreviewLoading && !previewError && activeTab === 'preview' && (
            preview && preview.rows.length > 0 ? (
              <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-[#F3F1EB] dark:bg-[#1E222B] border-b border-[#E4E2DA] dark:border-[#2C313B]">
                    <tr>
                      <th className="py-2.5 px-3 font-mono text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 border-r border-[#E4E2DA] dark:border-[#2C313B] w-10 text-center">
                        #
                      </th>
                      {preview.header.map((col, idx) => (
                        <th
                          key={idx}
                          className="py-2.5 px-3 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 border-r border-[#E4E2DA] dark:border-[#2C313B] whitespace-nowrap"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEAE2] dark:divide-[#242832]">
                    {preview.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="hover:bg-[#F9F8F4] dark:hover:bg-[#1D212A] transition-colors"
                      >
                        <td className="py-2 px-2.5 font-mono text-[11px] text-zinc-400 border-r border-[#ECEAE2] dark:border-[#242832] text-center bg-[#FBFAF7] dark:bg-[#15181E]">
                          {rIdx + 1}
                        </td>
                        {preview.header.map((col, cIdx) => {
                          const val = col === 'collection' ? collectionHandle.trim() : (row[cIdx] ?? '');
                          const isMono =
                            col === 'id' ||
                            col === 'collection' ||
                            col.startsWith('dc.identifier') ||
                            col === 'dc.date.issued' ||
                            col === 'dc.language.iso';
                          return (
                            <td
                              key={cIdx}
                              title={val}
                              className={`py-2 px-3 border-r border-[#F0EEE8] dark:border-[#222630] max-w-[240px] truncate
                                ${isMono ? 'font-mono text-[11px] text-zinc-700 dark:text-zinc-300' : 'text-zinc-800 dark:text-zinc-200'}`}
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
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[#F3F1EB] dark:bg-[#1E222B] border-b border-[#E4E2DA] dark:border-[#2C313B] text-zinc-600 dark:text-zinc-300">
                    <tr>
                      <th className="py-2.5 px-3.5 font-mono text-[11px] font-semibold">DSpace Field</th>
                      <th className="py-2.5 px-3 font-mono text-[11px] font-semibold">WoS Tag</th>
                      <th className="py-2.5 px-3 font-semibold">Description</th>
                      <th className="py-2.5 px-3.5 font-mono text-[11px] font-semibold">Format</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEAE2] dark:divide-[#242832]">
                    {DC_ELEMENTS.map(({ key, tag, label, format }) => {
                      const displayKey = key === 'dc.identifier.wos' ? wosIdField : key;
                      return (
                        <tr key={key} className="hover:bg-[#F9F8F4] dark:hover:bg-[#1D212A]">
                          <td className="py-2 px-3.5 font-mono text-[11px] font-medium text-[#1B365D] dark:text-blue-300 whitespace-nowrap">
                            {displayKey}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                            {tag}
                          </td>
                          <td className="py-2 px-3 text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                            {label}
                          </td>
                          <td className="py-2 px-3.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                            {format}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          )}

          {!isPreviewLoading && activeTab === 'columns' && (
            <div className="p-4">
              {detectedCols.length > 0 ? (
                <>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-3">
                    {detectedCols.length} columns found in <span className="font-mono">{file?.name}</span>{' '}
                    (highlighted columns map into Dublin Core):
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {detectedCols.map((col) => {
                      const isMapped = WOS_MAPPED_COLUMNS.has(col.trim().toLowerCase());
                      return (
                        <div
                          key={col}
                          title={col}
                          className={`px-2.5 py-1.5 rounded-md border text-xs font-mono truncate
                            ${isMapped
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80 text-emerald-900 dark:text-emerald-200 font-medium'
                              : 'bg-[#FBFAF7] dark:bg-[#14171C] border-[#E4E2DA] dark:border-[#2C313B] text-zinc-500 dark:text-zinc-400'}`}
                        >
                          {col}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-3">
                    Web of Science Core Collection column headers and 2-letter field tags recognized by this tool:
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {WOS_COLUMNS_REFERENCE.map((col) => (
                      <div
                        key={col}
                        className="px-2.5 py-1.5 rounded-md border border-[#E4E2DA] dark:border-[#2C313B] bg-[#FBFAF7] dark:bg-[#14171C] text-xs font-mono text-zinc-600 dark:text-zinc-400 truncate"
                      >
                        {col}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right column: DSpace settings & CLI */}
      <aside className="lg:col-span-4 flex flex-col gap-4">
        <div className="rounded-lg border border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#181B21] divide-y divide-[#ECEAE2] dark:divide-[#242832]">
          <div className="px-4 py-3 bg-[#FBFAF7] dark:bg-[#15181E]">
            <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              DSpace Export Settings
            </h2>
          </div>

          <div className="p-4 flex flex-col gap-4">
            <div>
              <label
                htmlFor="wos-collection-handle"
                className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1"
              >
                Collection Handle <span className="text-rose-600">*</span>
              </label>
              <input
                id="wos-collection-handle"
                type="text"
                value={collectionHandle}
                onChange={(e) => handleHandleChange(e.target.value)}
                placeholder="e.g. 123456789/42"
                className={`w-full rounded-md border bg-[#FBFAF7] dark:bg-[#12151A] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:ring-2 transition-colors
                  ${handleWarning
                    ? 'border-rose-500 focus:ring-rose-500/20'
                    : 'border-[#D4D0C5] dark:border-[#343A46] focus:border-[#1B365D] dark:focus:border-blue-400 focus:ring-[#1B365D]/15'}`}
              />
              {handleWarning ? (
                <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">
                  Enter your DSpace collection handle before exporting.
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Written to the <code className="font-mono">collection</code> column for DSpace 5–8 batch import.
                </p>
              )}
            </div>

            <div>
              <span className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1.5">
                WoS Accession Field (UT)
              </span>
              <div
                role="radiogroup"
                aria-label="Web of Science accession target field"
                className="grid grid-cols-2 rounded-md border border-[#D4D0C5] dark:border-[#343A46] bg-[#F3F1EB] dark:bg-[#12151A] p-0.5 gap-0.5"
              >
                {(['dc.identifier.wos', 'dc.identifier.other'] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    role="radio"
                    aria-checked={wosIdField === val}
                    onClick={() => handleWosIdFieldChange(val)}
                    className={`rounded py-1.5 px-2 text-[11px] font-mono transition-colors cursor-pointer truncate
                      ${wosIdField === val
                        ? 'bg-white dark:bg-[#232731] text-[#1B365D] dark:text-blue-200 font-semibold border border-[#DCD9D0] dark:border-[#343A46]'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 border border-transparent'}`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1.5">
                Max Authors per Record
              </span>
              <div
                role="radiogroup"
                aria-label="Maximum authors per record"
                className="grid grid-cols-5 rounded-md border border-[#D4D0C5] dark:border-[#343A46] bg-[#F3F1EB] dark:bg-[#12151A] p-0.5 gap-0.5"
              >
                {[5, 10, 20, 50, 0].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={maxAuthors === n}
                    onClick={() => handleMaxAuthorsChange(n)}
                    className={`rounded py-1.5 text-xs font-mono transition-colors cursor-pointer
                      ${maxAuthors === n
                        ? 'bg-white dark:bg-[#232731] text-[#1B365D] dark:text-blue-200 font-semibold border border-[#DCD9D0] dark:border-[#343A46]'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 border border-transparent'}`}
                  >
                    {n === 0 ? 'All' : n}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleConvert}
              disabled={!file || state.status === 'converting'}
              className="w-full flex items-center justify-center gap-2 rounded-md bg-[#1B365D] hover:bg-[#142947] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:bg-zinc-200 dark:disabled:bg-zinc-800 disabled:text-zinc-400 dark:disabled:text-zinc-600 disabled:cursor-not-allowed text-white font-medium text-xs py-2.5 px-4 transition-colors cursor-pointer"
            >
              {state.status === 'converting' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Converting…</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>Export DSpace CSV</span>
                </>
              )}
            </button>

            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Combines print ISSN and eISSN, strips DOI URL prefixes, and formats multi-value fields with{' '}
              <code className="font-mono">||</code>.
            </p>

            {state.status === 'done' && (
              <div
                role="status"
                className="rounded-md border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{state.message}</span>
              </div>
            )}

            {state.status === 'error' && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2"
              >
                <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{state.message}</span>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#E4E2DA] dark:border-[#2C313B] bg-[#FBFAF7] dark:bg-[#15181E] p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              <Terminal className="h-3.5 w-3.5 text-zinc-500" />
              <span>DSpace Import Command</span>
            </span>
            <button
              type="button"
              onClick={handleCopyCli}
              className="inline-flex items-center gap-1 rounded border border-[#D4D0C5] dark:border-[#343A46] bg-white dark:bg-[#20242D] px-2 py-0.5 text-[11px] text-zinc-700 dark:text-zinc-300 hover:border-[#1B365D] transition-colors cursor-pointer"
            >
              {copiedCli ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
              <span>{copiedCli ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 bg-white dark:bg-[#111317] p-2.5 rounded border border-[#E4E2DA] dark:border-[#2C313B] overflow-x-auto">
            <code>{cliCommand}</code>
          </pre>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-2 leading-relaxed">
            Or upload in DSpace Admin under <span className="font-medium text-zinc-700 dark:text-zinc-300">Import → Batch Metadata Import (CSV)</span>.
          </p>
        </div>
      </aside>
    </div>
  );
}
