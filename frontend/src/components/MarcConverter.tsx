import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ListFilter,
  Loader2,
  Table2,
} from 'lucide-react';
import UploadBar from './UploadBar';
import FormatPicker from './FormatPicker';
import PreviewTable from './PreviewTable';
import TagFilter from './TagFilter';
import WarningsPanel from './WarningsPanel';
import { convertBatch, convertFile, previewFile } from '../api';
import { FORMATS } from '../types';
import type { HistoryEntry, MarcFormat, PreviewResult } from '../types';
import { downloadBlob, generateId } from '../utils';

const SETTINGS_KEY = 'marc-convertor-settings';

interface Settings {
  outputFormat: MarcFormat;
  includeLabels: boolean;
}

interface MarcConverterProps {
  onRecordHistory: (entry: HistoryEntry) => void;
}

function detectFormat(filename: string): MarcFormat | null {
  const parts = filename.split('.');
  if (parts.length < 2) return null;
  const ext = parts.pop()?.toLowerCase();
  if (ext === 'xls') return 'xlsx';
  if (ext === 'xml') return 'marcxml';
  if (ext === 'mrc' || ext === 'mrk' || ext === 'csv' || ext === 'xlsx') return ext;
  return null;
}

function loadSettings(): Settings {
  try {
    return {
      outputFormat: 'csv',
      includeLabels: true,
      ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'),
    };
  } catch {
    return { outputFormat: 'csv', includeLabels: true };
  }
}

function pickAlternateFormat(inputFormat: MarcFormat): MarcFormat {
  const fallbackOrder: MarcFormat[] = ['csv', 'xlsx', 'mrk', 'mrc', 'marcxml'];
  return fallbackOrder.find((f) => f !== inputFormat) || 'csv';
}

const ACCEPTED_EXTENSIONS = '.mrc,.mrk,.csv,.xlsx,.xls,.xml';

export default function MarcConverter({ onRecordHistory }: MarcConverterProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [activeTab, setActiveTab] = useState<'preview' | 'tags'>('preview');

  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());

  const [isConverting, setIsConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [lastWarnings, setLastWarnings] = useState<string[]>([]);
  const [lastWarningsCount, setLastWarningsCount] = useState(0);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const inputFormat = useMemo(
    () => (files.length === 1 ? detectFormat(files[0].name) : null),
    [files],
  );

  // Derive effective output format so single-file same-format conversion is never possible
  const effectiveOutputFormat = useMemo<MarcFormat>(() => {
    if (inputFormat && settings.outputFormat === inputFormat) {
      return pickAlternateFormat(inputFormat);
    }
    return settings.outputFormat;
  }, [inputFormat, settings.outputFormat]);

  const loadSinglePreview = useCallback((targetFile: File | null) => {
    abortRef.current?.abort();
    if (!targetFile) {
      setPreview(null);
      setPreviewError(null);
      setSelectedTags(new Set());
      setIsPreviewLoading(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsPreviewLoading(true);
    setPreviewError(null);

    previewFile(targetFile, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setPreview(result);
        setSelectedTags(new Set(result.tags.map((t) => t.tag)));
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setPreview(null);
        setPreviewError(err instanceof Error ? err.message : 'Unable to read this file.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsPreviewLoading(false);
      });
  }, []);

  const syncFiles = useCallback(
    (nextFiles: File[]) => {
      setFiles(nextFiles);
      setError(null);
      setSuccess(null);
      setLastWarnings([]);
      setLastWarningsCount(0);

      if (nextFiles.length === 1) {
        const detected = detectFormat(nextFiles[0].name);
        if (detected) {
          setSettings((prev) =>
            prev.outputFormat === detected
              ? { ...prev, outputFormat: pickAlternateFormat(detected) }
              : prev,
          );
        }
        loadSinglePreview(nextFiles[0]);
      } else {
        loadSinglePreview(null);
      }
    },
    [loadSinglePreview],
  );

  const handleFilesSelected = useCallback(
    (newFiles: File[]) => {
      const merged = [...files, ...newFiles];
      const seen = new Set<string>();
      const unique = merged.filter((f) => {
        const key = `${f.name}-${f.size}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      syncFiles(unique);
    },
    [files, syncFiles],
  );

  const handleRemoveFile = useCallback(
    (index: number) => {
      syncFiles(files.filter((_, i) => i !== index));
    },
    [files, syncFiles],
  );

  const handleClearAll = useCallback(() => {
    syncFiles([]);
  }, [syncFiles]);

  const isTabularOutput = effectiveOutputFormat === 'csv' || effectiveOutputFormat === 'xlsx';

  const handleConvert = async () => {
    if (files.length === 0) return;

    setIsConverting(true);
    setError(null);
    setSuccess(null);
    setLastWarnings([]);
    setLastWarningsCount(0);

    const includeTags =
      preview && selectedTags.size < preview.tags.length ? Array.from(selectedTags) : undefined;
    const options = { includeLabels: settings.includeLabels, includeTags };

    try {
      if (files.length === 1) {
        if (!inputFormat) {
          throw new Error('Unrecognized file format. Use .mrc, .mrk, .csv, .xlsx, .xls, or .xml.');
        }
        const result = await convertFile(files[0], effectiveOutputFormat, options);
        downloadBlob(result.blob, result.filename);
        setSuccess(
          `Converted ${result.recordCount.toLocaleString()} ${result.recordCount === 1 ? 'record' : 'records'} to ${result.filename}`,
        );
        setLastWarnings(result.warnings);
        setLastWarningsCount(result.warnings.length);
        onRecordHistory({
          id: generateId(),
          tool: 'marc',
          filename: files[0].name,
          outputFilename: result.filename,
          outputLabel: effectiveOutputFormat,
          recordCount: result.recordCount,
          warningsCount: result.warnings.length,
          timestamp: Date.now(),
        });
      } else {
        const result = await convertBatch(files, effectiveOutputFormat, options);
        downloadBlob(result.blob, 'converted-files.zip');
        setSuccess(
          `Converted ${result.fileCount} files (${result.recordCount.toLocaleString()} records) into converted-files.zip`,
        );
        setLastWarningsCount(result.warningsCount);
        onRecordHistory({
          id: generateId(),
          tool: 'marc',
          filename: `${files.length} files (batch)`,
          outputFilename: 'converted-files.zip',
          outputLabel: `${effectiveOutputFormat} zip`,
          recordCount: result.recordCount,
          warningsCount: result.warningsCount,
          timestamp: Date.now(),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left column: upload bar & data inspector */}
      <div className="lg:col-span-8 flex flex-col gap-4 min-w-0">
        <UploadBar
          accept={ACCEPTED_EXTENSIONS}
          multiple
          files={files}
          title="Drop MARC21, MarcEdit, MARCXML, CSV, or Excel files"
          subtitle="Supports single-file preview and multi-file batch conversion (.mrc, .mrk, .xml, .csv, .xlsx, .xls)"
          recordCount={preview?.recordCount ?? null}
          sourceNote={
            inputFormat
              ? `Detected format: ${inputFormat.toUpperCase()} · Drop additional files for batch ZIP export.`
              : undefined
          }
          onSelectFiles={handleFilesSelected}
          onRemoveFile={handleRemoveFile}
          onClearAll={handleClearAll}
        />

        <div className="rounded-lg border border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#181B21] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#E4E2DA] dark:border-[#2C313B] bg-[#FBFAF7] dark:bg-[#15181E] flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="MARC inspector tabs" className="flex items-center gap-1">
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
                    : 'Supported Formats'}
                </span>
              </button>

              {preview && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'tags'}
                  onClick={() => setActiveTab('tags')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer
                    ${activeTab === 'tags'
                      ? 'bg-white dark:bg-[#232731] text-zinc-900 dark:text-zinc-100 border border-[#DCD9D0] dark:border-[#343A46]'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 border border-transparent'}`}
                >
                  <ListFilter className="h-3.5 w-3.5" />
                  <span>
                    Filter Tags ({selectedTags.size}/{preview.tags.length})
                  </span>
                </button>
              )}
            </div>

            {preview && (
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                {preview.header.length} columns detected
              </span>
            )}
          </div>

          {isPreviewLoading && (
            <div className="p-12 flex flex-col items-center justify-center gap-2 text-zinc-500 dark:text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin text-[#1B365D] dark:text-blue-400" />
              <p className="text-xs">Reading MARC records…</p>
            </div>
          )}

          {!isPreviewLoading && previewError && (
            <div className="p-5 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{previewError}</span>
            </div>
          )}

          {!isPreviewLoading && !previewError && files.length > 1 && (
            <div className="p-6 text-xs text-zinc-600 dark:text-zinc-400 space-y-2">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                Batch mode active ({files.length} files queued)
              </p>
              <p>
                All MARC fields will be preserved across every file. Converted outputs and a{' '}
                <code className="font-mono">conversion-report.json</code> summary will be packaged into a
                single ZIP archive.
              </p>
            </div>
          )}

          {!isPreviewLoading && !previewError && files.length <= 1 && activeTab === 'preview' && (
            preview && preview.rows.length > 0 ? (
              <PreviewTable
                header={preview.header}
                labelRow={settings.includeLabels ? preview.labelRow : null}
                rows={preview.rows}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[#F3F1EB] dark:bg-[#1E222B] border-b border-[#E4E2DA] dark:border-[#2C313B] text-zinc-600 dark:text-zinc-300">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Format</th>
                      <th className="py-2.5 px-3 font-mono text-[11px] font-semibold">Extension</th>
                      <th className="py-2.5 px-4 font-semibold">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEAE2] dark:divide-[#242832]">
                    {FORMATS.map((fmt) => (
                      <tr key={fmt.id}>
                        <td className="py-2.5 px-4 font-medium text-zinc-900 dark:text-zinc-100">
                          {fmt.label}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                          {fmt.extension}
                        </td>
                        <td className="py-2.5 px-4 text-zinc-600 dark:text-zinc-400">
                          {fmt.description}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="px-4 py-2.5 text-[11px] text-zinc-500 dark:text-zinc-400 border-t border-[#ECEAE2] dark:border-[#242832] bg-[#FBFAF7] dark:bg-[#15181E]">
                  Direct .mrc, .mrk, and .xml conversions preserve leaders and indicators in full UTF-8.
                  Legacy .xls spreadsheets are also accepted as input.
                </p>
              </div>
            )
          )}

          {!isPreviewLoading && !previewError && activeTab === 'tags' && preview && (
            <TagFilter tags={preview.tags} selected={selectedTags} onChange={setSelectedTags} />
          )}
        </div>

        {preview && <WarningsPanel warnings={preview.warnings} totalCount={preview.warningsCount} />}
        {!preview && <WarningsPanel warnings={lastWarnings} totalCount={lastWarningsCount} />}
      </div>

      {/* Right column: export settings */}
      <aside className="lg:col-span-4 flex flex-col gap-4">
        <div className="rounded-lg border border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#181B21] divide-y divide-[#ECEAE2] dark:divide-[#242832]">
          <div className="px-4 py-3 bg-[#FBFAF7] dark:bg-[#15181E]">
            <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Export Format &amp; Options
            </h2>
          </div>

          <div className="p-4 flex flex-col gap-4">
            <FormatPicker
              value={effectiveOutputFormat}
              onChange={(outputFormat) => setSettings((s) => ({ ...s, outputFormat }))}
              disabledFormat={inputFormat}
            />

            {isTabularOutput && (
              <label
                htmlFor="marc-include-labels"
                className="flex items-start gap-2.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer select-none pt-1"
              >
                <input
                  id="marc-include-labels"
                  type="checkbox"
                  checked={settings.includeLabels}
                  onChange={(e) => setSettings((s) => ({ ...s, includeLabels: e.target.checked }))}
                  className="mt-0.5 rounded border-zinc-300 dark:border-zinc-600 accent-[#1B365D] dark:accent-blue-500"
                />
                <span>
                  Include field description row in CSV/Excel header{' '}
                  <span className="text-zinc-500 dark:text-zinc-400">(e.g. Title, ISBN)</span>
                </span>
              </label>
            )}

            <button
              type="button"
              onClick={handleConvert}
              disabled={files.length === 0 || isConverting || (preview !== null && selectedTags.size === 0)}
              className="w-full flex items-center justify-center gap-2 rounded-md bg-[#1B365D] hover:bg-[#142947] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:bg-zinc-200 dark:disabled:bg-zinc-800 disabled:text-zinc-400 dark:disabled:text-zinc-600 disabled:cursor-not-allowed text-white font-medium text-xs py-2.5 px-4 transition-colors cursor-pointer"
            >
              {isConverting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Converting…</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>
                    {files.length > 1
                      ? `Convert ${files.length} Files (.zip)`
                      : `Export ${effectiveOutputFormat.toUpperCase()}`}
                  </span>
                </>
              )}
            </button>

            {preview !== null && selectedTags.size === 0 && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                Select at least one MARC tag in the Filter Tags tab to export.
              </p>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2"
              >
                <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div
                role="status"
                className="rounded-md border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{success}</span>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
