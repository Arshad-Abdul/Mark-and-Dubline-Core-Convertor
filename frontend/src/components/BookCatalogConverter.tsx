import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Columns3,
  Download,
  Loader2,
  RotateCcw,
  Table2,
} from 'lucide-react';
import UploadBar from './UploadBar';
import { apiUrl, readErrorMessage } from '../api';
import { TARGET_COLUMNS } from '../constants/bookCatalog';
import type { HistoryEntry } from '../types';
import { downloadBlob, generateId, parseContentDispositionFilename } from '../utils';

interface ConvertState {
  status: 'idle' | 'converting' | 'done' | 'error';
  message: string;
  recordCount: number;
}

interface PreviewData {
  recordCount: number;
  detectedColumns: string[];
  columnLabels?: Record<string, string>;
  autoMapping?: Record<string, string | null>;
  effectiveMapping: Record<string, string | null>;
  header: string[];
  targetColumns?: string[];
  hasMultipleSubjects?: boolean;
  rows: string[][];
  previewCount: number;
}

interface BookCatalogConverterProps {
  onRecordHistory: (entry: HistoryEntry) => void;
}

interface PreviewRequestParams {
  file: File;
  mapping: Record<string, string>;
  defaults: Record<string, string>;
  overrides: Record<string, string>;
  splitSubjects: boolean;
  excelSafeIsbn: boolean;
  syncMappingFromResponse?: boolean;
}

export default function BookCatalogConverter({ onRecordHistory }: BookCatalogConverterProps) {
  const [file, setFile] = useState<File | null>(null);
  const [activeTab, setActiveTab] = useState<'preview' | 'columns'>('preview');

  const [splitSubjects, setSplitSubjects] = useState<boolean>(true);
  const [excelSafeIsbn, setExcelSafeIsbn] = useState<boolean>(false);

  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [customDefaults, setCustomDefaults] = useState<Record<string, string>>({});
  const [customOverrides, setCustomOverrides] = useState<Record<string, string>>({});
  const [fieldModes, setFieldModes] = useState<Record<string, 'column' | 'manual'>>({});

  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [state, setState] = useState<ConvertState>({
    status: 'idle',
    message: '',
    recordCount: 0,
  });

  const abortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  const activeTargetColumns = useMemo(() => {
    const cols = preview?.targetColumns;
    if (!cols || cols.length === 0) {
      return TARGET_COLUMNS.map((c) => ({ ...c, isDynamicSubject: false }));
    }
    return cols.map((colKey) => {
      const standard = TARGET_COLUMNS.find((c) => c.key === colKey);
      if (standard) return { ...standard, isDynamicSubject: false };
      if (colKey.startsWith('subject_')) {
        const num = colKey.replace('subject_', '');
        return {
          key: colKey,
          label: `Subject ${num}`,
          note: `Additional subject column (#${num})`,
          sample: 'Additional heading',
          isDynamicSubject: true,
        };
      }
      return {
        key: colKey,
        label: colKey,
        note: colKey,
        sample: '',
        isDynamicSubject: false,
      };
    });
  }, [preview]);

  const requestPreview = useCallback((params: PreviewRequestParams) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsPreviewLoading(true);
    setPreviewError(null);

    const form = new FormData();
    form.append('file', params.file);
    form.append('splitSubjects', String(params.splitSubjects));
    form.append('excelSafeIsbn', String(params.excelSafeIsbn));
    if (Object.keys(params.mapping).length > 0) {
      form.append('mapping', JSON.stringify(params.mapping));
    }
    if (Object.keys(params.defaults).length > 0) {
      form.append('customDefaults', JSON.stringify(params.defaults));
    }
    if (Object.keys(params.overrides).length > 0) {
      form.append('customOverrides', JSON.stringify(params.overrides));
    }

    fetch(apiUrl('/api/book-catalog/preview'), {
      method: 'POST',
      body: form,
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(await readErrorMessage(res, 'Preview failed'));
        return res.json() as Promise<PreviewData>;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setPreview(data);
        if (params.syncMappingFromResponse) {
          const init: Record<string, string> = {};
          const sourceMap = data.autoMapping || data.effectiveMapping || {};
          const colsToInit =
            data.targetColumns && data.targetColumns.length > 0
              ? data.targetColumns
              : TARGET_COLUMNS.map((c) => c.key);
          for (const colKey of colsToInit) {
            init[colKey] = sourceMap[colKey] || '';
          }
          setMapping(init);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setPreviewError(err instanceof Error ? err.message : 'Unable to parse file preview.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsPreviewLoading(false);
      });
  }, []);

  const schedulePreview = useCallback(
    (params: PreviewRequestParams, delayMs = 220) => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        requestPreview(params);
      }, delayMs);
    },
    [requestPreview],
  );

  const handleSelectFiles = useCallback(
    (selected: File[]) => {
      const nextFile = selected[0] || null;
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      setFile(nextFile);
      setState({ status: 'idle', message: '', recordCount: 0 });
      setMapping({});
      setCustomDefaults({});
      setCustomOverrides({});
      setFieldModes({});

      if (!nextFile) {
        abortRef.current?.abort();
        setPreview(null);
        setPreviewError(null);
        setIsPreviewLoading(false);
        return;
      }

      requestPreview({
        file: nextFile,
        mapping: {},
        defaults: {},
        overrides: {},
        splitSubjects,
        excelSafeIsbn,
        syncMappingFromResponse: true,
      });
    },
    [excelSafeIsbn, requestPreview, splitSubjects],
  );

  const handleClear = useCallback(() => {
    handleSelectFiles([]);
  }, [handleSelectFiles]);

  const handleToggleSplitSubjects = (val: boolean) => {
    setSplitSubjects(val);
    if (!file) return;
    requestPreview({
      file,
      mapping: {},
      defaults: customDefaults,
      overrides: customOverrides,
      splitSubjects: val,
      excelSafeIsbn,
      syncMappingFromResponse: true,
    });
  };

  const handleToggleExcelSafeIsbn = (val: boolean) => {
    setExcelSafeIsbn(val);
    if (!file) return;
    requestPreview({
      file,
      mapping,
      defaults: customDefaults,
      overrides: customOverrides,
      splitSubjects,
      excelSafeIsbn: val,
    });
  };

  const handleMappingChange = (targetKey: string, sourceCol: string) => {
    const nextMapping = { ...mapping, [targetKey]: sourceCol };
    setMapping(nextMapping);
    if (!file) return;
    schedulePreview({
      file,
      mapping: nextMapping,
      defaults: customDefaults,
      overrides: customOverrides,
      splitSubjects,
      excelSafeIsbn,
    });
  };

  const handleDefaultChange = (targetKey: string, val: string) => {
    const nextDefaults = { ...customDefaults, [targetKey]: val };
    setCustomDefaults(nextDefaults);
    if (!file) return;
    schedulePreview({
      file,
      mapping,
      defaults: nextDefaults,
      overrides: customOverrides,
      splitSubjects,
      excelSafeIsbn,
    });
  };

  const handleOverrideChange = (targetKey: string, val: string) => {
    const nextOverrides = { ...customOverrides, [targetKey]: val };
    setCustomOverrides(nextOverrides);
    if (!file) return;
    schedulePreview({
      file,
      mapping,
      defaults: customDefaults,
      overrides: nextOverrides,
      splitSubjects,
      excelSafeIsbn,
    });
  };

  const toggleFieldMode = (targetKey: string, nextMode: 'column' | 'manual') => {
    setFieldModes((prev) => ({ ...prev, [targetKey]: nextMode }));
    if (!file) return;

    if (nextMode === 'manual') {
      if (customOverrides[targetKey]) {
        requestPreview({
          file,
          mapping,
          defaults: customDefaults,
          overrides: customOverrides,
          splitSubjects,
          excelSafeIsbn,
        });
      }
    } else {
      const nextOverrides = { ...customOverrides };
      delete nextOverrides[targetKey];
      setCustomOverrides(nextOverrides);
      requestPreview({
        file,
        mapping,
        defaults: customDefaults,
        overrides: nextOverrides,
        splitSubjects,
        excelSafeIsbn,
      });
    }
  };

  const resetToAuto = () => {
    if (!file) return;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    setCustomDefaults({});
    setCustomOverrides({});
    setFieldModes({});
    requestPreview({
      file,
      mapping: {},
      defaults: {},
      overrides: {},
      splitSubjects,
      excelSafeIsbn,
      syncMappingFromResponse: true,
    });
  };

  const handleConvert = async () => {
    if (!file) return;
    setState({ status: 'converting', message: '', recordCount: 0 });

    try {
      const form = new FormData();
      form.append('file', file);
      form.append('splitSubjects', String(splitSubjects));
      form.append('excelSafeIsbn', String(excelSafeIsbn));
      if (Object.keys(mapping).length > 0) {
        form.append('mapping', JSON.stringify(mapping));
      }
      if (Object.keys(customDefaults).length > 0) {
        form.append('customDefaults', JSON.stringify(customDefaults));
      }
      if (Object.keys(customOverrides).length > 0) {
        form.append('customOverrides', JSON.stringify(customOverrides));
      }

      const res = await fetch(apiUrl('/api/book-catalog/convert'), { method: 'POST', body: form });
      if (!res.ok) throw new Error(await readErrorMessage(res, 'Conversion failed'));

      const fallbackName = `${file.name.replace(/\.[^.]+$/, '')}_standard_books.csv`;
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
        tool: 'book',
        filename: file.name,
        outputFilename: filename,
        outputLabel: 'Book CSV',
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

  const detectedCols = preview?.detectedColumns || [];
  const mappedCount = activeTargetColumns.filter((c) => {
    if (fieldModes[c.key] === 'manual') return Boolean(customOverrides[c.key]);
    return Boolean(mapping[c.key] || customDefaults[c.key]);
  }).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left column: upload bar & data inspector */}
      <div className="lg:col-span-8 flex flex-col gap-4 min-w-0">
        <UploadBar
          accept=".csv,.tsv,.txt,.xlsx,.xls,.mrc,.mrk,.xml,.marcxml"
          files={file ? [file] : []}
          title="Drop a MARC, CSV, or Excel catalog file"
          subtitle="Maps .mrc, .mrk, .xml, .csv, .tsv, and Excel (.xlsx, .xls) into the 12-column book catalog schema"
          recordCount={preview?.recordCount ?? null}
          onSelectFiles={handleSelectFiles}
          onClearAll={handleClear}
        />

        <div className="rounded-lg border border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#181B21] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#E4E2DA] dark:border-[#2C313B] bg-[#FBFAF7] dark:bg-[#15181E] flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="Book catalog inspector tabs" className="flex items-center gap-1">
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
                    : 'Target Book Catalog Schema'}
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
                <span>Source Columns ({detectedCols.length})</span>
              </button>
            </div>

            <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              {activeTargetColumns.length} output columns
            </span>
          </div>

          {isPreviewLoading && (
            <div className="p-12 flex flex-col items-center justify-center gap-2 text-zinc-500 dark:text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin text-[#1B365D] dark:text-blue-400" />
              <p className="text-xs">Updating catalog preview…</p>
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
              <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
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
                          const val = row[cIdx] ?? '';
                          const isMono = col === 'isbn' || col === 'year' || col === 'pages' || col === 'price';
                          return (
                            <td
                              key={cIdx}
                              title={val}
                              className={`py-2 px-3 border-r border-[#F0EEE8] dark:border-[#222630] max-w-[220px] truncate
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
                      <th className="py-2.5 px-3.5 font-mono text-[11px] font-semibold">Column</th>
                      <th className="py-2.5 px-3 font-semibold">Field</th>
                      <th className="py-2.5 px-3 font-semibold">Notes</th>
                      <th className="py-2.5 px-3.5 font-mono text-[11px] font-semibold">Example</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEAE2] dark:divide-[#242832]">
                    {TARGET_COLUMNS.map(({ key, label, note, sample }) => (
                      <tr key={key} className="hover:bg-[#F9F8F4] dark:hover:bg-[#1D212A]">
                        <td className="py-2 px-3.5 font-mono text-[11px] font-medium text-[#1B365D] dark:text-blue-300 whitespace-nowrap">
                          {key}
                        </td>
                        <td className="py-2 px-3 text-zinc-800 dark:text-zinc-200 whitespace-nowrap font-medium">
                          {label}
                        </td>
                        <td className="py-2 px-3 text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                          {note}
                        </td>
                        <td className="py-2 px-3.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[240px]">
                          {sample}
                        </td>
                      </tr>
                    ))}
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
                    {detectedCols.length} source columns detected in{' '}
                    <span className="font-mono">{file?.name}</span>:
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {detectedCols.map((col) => {
                      const mappedTo = Object.entries(mapping).find(([, src]) => src === col)?.[0];
                      return (
                        <div
                          key={col}
                          title={preview?.columnLabels?.[col] || col}
                          className={`px-2.5 py-1.5 rounded-md border text-xs font-mono truncate flex items-center justify-between gap-1.5
                            ${mappedTo
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80 text-emerald-900 dark:text-emerald-200 font-medium'
                              : 'bg-[#FBFAF7] dark:bg-[#14171C] border-[#E4E2DA] dark:border-[#2C313B] text-zinc-600 dark:text-zinc-400'}`}
                        >
                          <span className="truncate">{preview?.columnLabels?.[col] || col}</span>
                          {mappedTo && (
                            <span className="text-[10px] text-emerald-800 dark:text-emerald-300 shrink-0">
                              → {mappedTo}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Upload a file to inspect its detected source columns and MARC tags.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right column: field mapping & export */}
      <aside className="lg:col-span-4 flex flex-col gap-4">
        <div className="rounded-lg border border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#181B21] divide-y divide-[#ECEAE2] dark:divide-[#242832]">
          <div className="px-4 py-3 bg-[#FBFAF7] dark:bg-[#15181E] flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Column Mapping &amp; Manual Values
            </h2>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                {mappedCount}/{activeTargetColumns.length}
              </span>
              {file && (
                <button
                  type="button"
                  onClick={resetToAuto}
                  title="Reset mappings and clear manual edits"
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Formatting options (single consolidated location, no duplicate toggles) */}
          <div className="px-4 py-3 flex flex-col gap-2 bg-[#FBFAF7]/60 dark:bg-[#14171C]">
            <label
              htmlFor="book-split-subjects"
              className="flex items-center justify-between gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer select-none"
            >
              <span>One subject per column</span>
              <input
                id="book-split-subjects"
                type="checkbox"
                checked={splitSubjects}
                onChange={(e) => handleToggleSplitSubjects(e.target.checked)}
                className="rounded border-zinc-300 dark:border-zinc-600 accent-[#1B365D] dark:accent-blue-500"
              />
            </label>
            <label
              htmlFor="book-excel-isbn"
              className="flex items-center justify-between gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer select-none"
              title="Formats 13-digit ISBNs as 978-xxxxxxxxxx so Excel treats them as text instead of 9.78E+12"
            >
              <span>Hyphenate ISBN for Excel</span>
              <input
                id="book-excel-isbn"
                type="checkbox"
                checked={excelSafeIsbn}
                onChange={(e) => handleToggleExcelSafeIsbn(e.target.checked)}
                className="rounded border-zinc-300 dark:border-zinc-600 accent-[#1B365D] dark:accent-blue-500"
              />
            </label>
          </div>

          {/* Field mapping rows */}
          <div className="p-3.5 flex flex-col gap-2.5">
            {activeTargetColumns.map(({ key, label }) => {
              const currentSrc = mapping[key] || '';
              const isAutoMatched =
                Boolean(currentSrc) && (preview?.autoMapping?.[key] ?? preview?.effectiveMapping?.[key]) === currentSrc;
              const currentDefault = customDefaults[key] || '';
              const currentOverride = customOverrides[key] || '';
              const mode = fieldModes[key] || (currentOverride ? 'manual' : 'column');
              const selectId = `book-map-${key}`;
              const overrideId = `book-override-${key}`;

              return (
                <div
                  key={key}
                  className="p-2.5 rounded-md border border-[#ECEAE2] dark:border-[#262A34] bg-[#FBFAF7] dark:bg-[#14171C] flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={mode === 'column' ? selectId : overrideId}
                      className="flex items-center gap-1.5 min-w-0"
                    >
                      <span className="font-mono text-xs font-semibold text-[#1B365D] dark:text-blue-300">
                        {key}
                      </span>
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {label}
                      </span>
                    </label>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isAutoMatched && mode === 'column' && (
                        <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                          auto
                        </span>
                      )}
                      <div className="flex rounded border border-[#D4D0C5] dark:border-[#343A46] bg-[#EFECE4] dark:bg-[#1D212A] p-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => toggleFieldMode(key, 'column')}
                          className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                            mode === 'column'
                              ? 'bg-white dark:bg-[#2A2F3B] text-zinc-900 dark:text-zinc-100 font-medium'
                              : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                          }`}
                        >
                          Column
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleFieldMode(key, 'manual')}
                          className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                            mode === 'manual'
                              ? 'bg-[#1B365D] dark:bg-blue-600 text-white font-medium'
                              : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                          }`}
                        >
                          Manual
                        </button>
                      </div>
                    </div>
                  </div>

                  {mode === 'column' ? (
                    <div className="flex items-center gap-1.5">
                      <select
                        id={selectId}
                        value={currentSrc}
                        onChange={(e) => handleMappingChange(key, e.target.value)}
                        disabled={detectedCols.length === 0}
                        className="flex-1 min-w-0 rounded border border-[#D4D0C5] dark:border-[#343A46] bg-white dark:bg-[#181B21] px-2 py-1 text-xs text-zinc-800 dark:text-zinc-200 font-mono focus:outline-none focus:ring-1 focus:ring-[#1B365D] dark:focus:ring-blue-400 disabled:opacity-50"
                      >
                        <option value="">(None / Blank)</option>
                        {detectedCols.map((col) => (
                          <option key={col} value={col}>
                            {preview?.columnLabels?.[col] || col}
                          </option>
                        ))}
                      </select>

                      <input
                        type="text"
                        aria-label={`Fallback value for ${key}`}
                        placeholder="Fallback"
                        value={currentDefault}
                        onChange={(e) => handleDefaultChange(key, e.target.value)}
                        title={`Optional fallback value when source ${key} is empty`}
                        className="w-24 rounded border border-[#D4D0C5] dark:border-[#343A46] bg-white dark:bg-[#181B21] px-2 py-1 text-[11px] text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-[#1B365D] dark:focus:ring-blue-400 font-mono"
                      />
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        id={overrideId}
                        type="text"
                        placeholder={`Fixed ${label.toLowerCase()} for all rows`}
                        value={currentOverride}
                        onChange={(e) => handleOverrideChange(key, e.target.value)}
                        className="flex-1 rounded border border-[#1B365D]/40 dark:border-blue-500/50 bg-white dark:bg-[#181B21] px-2.5 py-1 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-[#1B365D] dark:focus:ring-blue-400 font-mono"
                      />
                      {currentOverride && (
                        <button
                          type="button"
                          onClick={() => handleOverrideChange(key, '')}
                          aria-label={`Clear manual ${key}`}
                          className="text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 px-1 cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="p-4 flex flex-col gap-3">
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
                  <span>Export Book Catalog CSV</span>
                </>
              )}
            </button>

            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Recovers Excel-truncated ISBNs from DOI/URL fields when check-digit verified and exports UTF-8
              CSV with BOM.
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
      </aside>
    </div>
  );
}
