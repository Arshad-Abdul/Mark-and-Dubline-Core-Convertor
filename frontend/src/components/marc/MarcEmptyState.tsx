import { AlertCircle, BookPlus, Download, FileCode2, FilePlus2, FolderOpen } from 'lucide-react';
import {
  createSampleFile,
  downloadSampleFile,
  MARC_CSV_SAMPLE_FILENAME,
  MARC_SAMPLE_FILENAME,
  MARC_XML_SAMPLE_FILENAME,
  SAMPLE_SNIPPETS,
} from '../../constants/sampleFiles';
import { FORMATS } from '../../types';
import type { ServerLimits } from '../../types';
import HoverTip from '../HoverTip';

export type SampleTab = 'mrk' | 'csv' | 'xml';

interface MarcEmptyStateProps {
  sampleTab: SampleTab;
  onSelectSampleTab: (tab: SampleTab) => void;
  onLoadSample: (file: File) => void;
  onOpenFilePicker: () => void;
  onOpenCopyCatalog?: () => void;
  onCreateBlankRecord?: () => void;
  limits: ServerLimits;
  error: string | null;
}

export default function MarcEmptyState({
  sampleTab,
  onSelectSampleTab,
  onLoadSample,
  onOpenFilePicker,
  onOpenCopyCatalog,
  onCreateBlankRecord,
  limits,
  error,
}: MarcEmptyStateProps) {
  const sampleKind = sampleTab === 'csv' ? 'marcCsv' : sampleTab === 'xml' ? 'marcXml' : 'marc';
  const sampleFilename =
    sampleTab === 'csv'
      ? MARC_CSV_SAMPLE_FILENAME
      : sampleTab === 'xml'
        ? MARC_XML_SAMPLE_FILENAME
        : MARC_SAMPLE_FILENAME;
  const sampleSnippet =
    sampleTab === 'csv'
      ? SAMPLE_SNIPPETS.marcCsv
      : sampleTab === 'xml'
        ? SAMPLE_SNIPPETS.marcXml
        : SAMPLE_SNIPPETS.marc;

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-auto">
      <div className="w-full max-w-3xl">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E5E5] dark:border-[#262B33]">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              MARC21 Workbench
            </h2>
            <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
              View, edit, check for errors, and convert library catalog files (.mrc, .mrk, .xml, .csv, .xlsx) into any MARC or spreadsheet format.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onCreateBlankRecord && (
              <HoverTip
                side="bottom"
                heading="Original Cataloging — New Blank Record"
                text="Creates a brand-new Koha & RDA-ready MARC21 template record (Leader, 008, 020, 100, 245, 264, 300, 336–338, 650, 942, 952) so you can catalog local books, theses, or reports from scratch."
              >
                <button
                  type="button"
                  onClick={onCreateBlankRecord}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-800 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <FilePlus2 className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
                  <span>+ New Record</span>
                </button>
              </HoverTip>
            )}
            {onOpenCopyCatalog && (
              <HoverTip
                side="bottom"
                heading="Copy-Catalog by ISBN / Title"
                text="Fetch full Koha-ready MARC21 records straight from Library of Congress SRU, Harvard LibraryCloud, OpenLibrary, Google Books, and DOAB — just paste ISBNs or search a book title."
              >
                <button
                  type="button"
                  onClick={onOpenCopyCatalog}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#0F4C81] dark:border-blue-500 bg-white dark:bg-[#20242B] hover:bg-[#E8EEF5] dark:hover:bg-[#1E293B] text-[#0F4C81] dark:text-blue-300 text-xs font-medium cursor-pointer"
                >
                  <BookPlus className="h-3.5 w-3.5" />
                  <span>Fetch by ISBN / LoC</span>
                </button>
              </HoverTip>
            )}
            <button
              type="button"
              onClick={() => onLoadSample(createSampleFile(sampleKind))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-800 dark:text-zinc-200 text-xs font-medium cursor-pointer"
            >
              <FileCode2 className="h-3.5 w-3.5 text-[#0F4C81] dark:text-blue-400" />
              <span>Load Sample (.{sampleTab})</span>
            </button>
            <button
              type="button"
              onClick={onOpenFilePicker}
              className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Open File(s)…</span>
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
          <div>
            <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
              Supported Formats
            </h3>
            <table className="w-full border-collapse">
              <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#232830]">
                {FORMATS.map((fmt) => (
                  <tr key={fmt.id}>
                    <td className="py-1.5 font-mono text-[11px] font-semibold text-[#0F4C81] dark:text-blue-300 w-16">
                      {fmt.extension}
                    </td>
                    <td className="py-1.5 font-medium text-zinc-800 dark:text-zinc-200">
                      {fmt.label}
                    </td>
                    <td className="py-1.5 text-zinc-500 dark:text-zinc-400 text-right">
                      {fmt.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
              Built-In MarcEdit+ Capabilities
            </h3>
            <ul className="space-y-1.5 text-zinc-600 dark:text-zinc-400">
              <li>· Structured Field/Subfield Editor + <strong>All Records</strong> inline bulk editor</li>
              <li>· Full file-by-file inspect, verify &amp; edit in <strong>Bulk Multi-File</strong> mode</li>
              <li>· Targeted Subfield &amp; Indicator ops (<code className="font-mono text-zinc-800 dark:text-zinc-200">#1, #2+, #N, Where</code>) + Saved Presets</li>
              <li>· Koha Framework Validator, <strong>QA Audit .xlsx Report</strong> &amp; <strong>856$u Link Checker</strong></li>
              <li>· <strong>Copy-Cataloging &amp; Enrichment:</strong> LoC SRU, Harvard, OpenLibrary &amp; Google Books Covers, DOAB, VIAF, OCLC FAST &amp; Wikidata</li>
            </ul>
          </div>
        </div>

        {/* Multi-format Reference Sample Switcher (.mrk | .csv | .xml) */}
        <div className="mt-5 p-3 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#181B20]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[11px] uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                Reference Example
              </span>
              <div className="inline-flex rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 text-[11px] font-mono">
                {(['mrk', 'csv', 'xml'] as SampleTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => onSelectSampleTab(tab)}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      sampleTab === tab
                        ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    .{tab}
                  </button>
                ))}
              </div>
              <span className="font-mono text-[11px] text-zinc-400 hidden sm:inline">
                {sampleFilename}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => onLoadSample(createSampleFile(sampleKind))}
                className="font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Open in Workbench
              </button>
              <span className="text-zinc-300 dark:text-zinc-600">|</span>
              <button
                type="button"
                onClick={() => downloadSampleFile(sampleKind)}
                className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 hover:text-[#0F4C81] dark:hover:text-blue-300 cursor-pointer"
              >
                <Download className="h-3 w-3" />
                <span>Download .{sampleTab}</span>
              </button>
            </div>
          </div>
          <pre className="p-2 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] font-mono text-[11px] leading-[1.5] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
            <code>{sampleSnippet}</code>
          </pre>
          {sampleTab === 'csv' && (
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Have a plain spreadsheet with headers like <code className="font-mono">Title, Author, ISBN</code> (without MARC tags)? Use the <strong>Excel/CSV → MARC</strong> tab above!
            </p>
          )}
        </div>

        <div className="mt-5 pt-4 border-t border-[#E5E5E5] dark:border-[#232830] space-y-1 text-[11px] text-zinc-400 dark:text-zinc-500">
          <p>
            Tip: Drag and drop one or multiple files anywhere onto this window. In multi-file mode, click any file in the left queue to inspect, validate, and edit it individually.
          </p>
          <p className="font-mono text-[11px]">
            Limits: Max {limits.maxFileSizeMb} MB / file · {limits.maxRecords.toLocaleString()} records ({limits.maxXlsxRecords.toLocaleString()} for .xlsx) · {limits.maxBatchFiles} files / {limits.maxBatchTotalMb} MB batch
          </p>
        </div>

        {error && (
          <div role="alert" className="mt-4 p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
