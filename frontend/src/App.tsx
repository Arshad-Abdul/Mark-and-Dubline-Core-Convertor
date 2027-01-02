import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, BookOpen, History as HistoryIcon, Moon, Sun } from 'lucide-react';
import MarcConverter from './components/MarcConverter';
import DelimitedToMarcConverter from './components/DelimitedToMarcConverter';
import ScopusConverter from './components/ScopusConverter';
import WosConverter from './components/WosConverter';
import CitationConverter from './components/CitationConverter';
import History from './components/History';
import HoverTip from './components/HoverTip';
import { checkHealth } from './api';
import { DEFAULT_SERVER_LIMITS } from './constants/csvEncoding';
import type { AppMode, HistoryEntry, ServerLimits } from './types';

const GuidePage = lazy(() => import('./components/GuidePage'));
const BookCatalogConverter = lazy(() => import('./components/BookCatalogConverter'));

class WorkspaceErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected UI error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Workspace render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="h-full flex flex-col items-center justify-center p-6 text-center gap-3 bg-white dark:bg-[#141619]"
        >
          <AlertTriangle className="h-6 w-6 text-rose-600 dark:text-rose-400" />
          <div className="max-w-md space-y-1">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Workspace encountered an unexpected error
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 font-mono break-words">
              {this.state.message}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-3 py-1.5 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] text-zinc-700 dark:text-zinc-300 text-xs font-medium cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const HISTORY_KEY = 'marc-convertor-history-v2';
const THEME_KEY = 'marc-convertor-theme';
// Temporarily hidden from navigation before hosting (all module code preserved intact)
const SHOW_BOOK_CATALOG = false as boolean;

function loadHistory(): HistoryEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    const validTools = new Set<string>(['marc', 'delimited', 'scopus', 'wos', 'citations', 'book']);
    return raw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx): HistoryEntry => ({
        id: typeof item.id === 'string' && item.id ? item.id : `hist-${idx}`,
        tool: (validTools.has(String(item.tool)) ? String(item.tool) : 'marc') as AppMode,
        filename: typeof item.filename === 'string' ? item.filename : 'Untitled',
        outputFilename: typeof item.outputFilename === 'string' ? item.outputFilename : 'output',
        outputLabel: typeof item.outputLabel === 'string' ? item.outputLabel : 'Export',
        recordCount: Number.isFinite(Number(item.recordCount)) ? Number(item.recordCount) : 0,
        warningsCount: Number.isFinite(Number(item.warningsCount)) ? Number(item.warningsCount) : 0,
        timestamp:
          Number.isFinite(Number(item.timestamp)) && Number(item.timestamp) > 0
            ? Number(item.timestamp)
            : Date.now(),
      }))
      .slice(0, 30);
  } catch {
    return [];
  }
}

function loadInitialTheme(): boolean {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'dark') return true;
    if (stored === 'light') return false;
  } catch {
    // Ignore storage access restrictions (private browsing / sandboxed iframes)
  }
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

const ALL_TABS: readonly { id: AppMode; label: string; shortLabel: string; tip: string }[] = [
  {
    id: 'marc',
    label: 'MARC21 Workbench',
    shortLabel: 'MARC21',
    tip: 'Open, edit, validate (MARC21 & Koha), batch-fix, delete records, check eBook links, split/merge, and convert MARC files (.mrc, .mrk, .xml, .csv, .xlsx).',
  },
  {
    id: 'scopus',
    label: 'Scopus → Dublin Core',
    shortLabel: 'Scopus',
    tip: 'Convert Scopus research export files (.csv, .xlsx, .xls, .tsv) into a DSpace-ready Dublin Core CSV with duplicate detection.',
  },
  {
    id: 'wos',
    label: 'WoS → Dublin Core',
    shortLabel: 'WoS',
    tip: 'Convert Web of Science export files (.xls, .xlsx, .txt, .tsv, .csv) into a DSpace-ready Dublin Core CSV with ISSN + eISSN mapping.',
  },
  {
    id: 'delimited',
    label: 'Excel/CSV → MARC',
    shortLabel: 'CSV → MARC',
    tip: 'Map any plain Excel/CSV booklist (Title, Author, ISBN, Publisher, URL) visually into Koha-ready MARC21 (.mrc, .mrk, .xml) records.',
  },
  {
    id: 'citations',
    label: 'BibTeX / RIS',
    shortLabel: 'Bib/RIS',
    tip: 'Convert Zotero, Mendeley, Google Scholar, or IEEE reference files (.bib, .ris) into DSpace Dublin Core CSV or MARC21.',
  },
  {
    id: 'book',
    label: 'Catalog → Book CSV',
    shortLabel: 'Book CSV',
    tip: 'Convert book catalogs into a clean 12-column Book CSV.',
  },
];

const TABS = SHOW_BOOK_CATALOG ? ALL_TABS : ALL_TABS.filter((t) => t.id !== 'book');

export default function App() {
  const [mode, setMode] = useState<AppMode>('marc');
  const [guideOpen, setGuideOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>(loadHistory);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [apiOffline, setApiOffline] = useState(false);
  const [serverLimits, setServerLimits] = useState<ServerLimits>(DEFAULT_SERVER_LIMITS);
  const [isDark, setIsDark] = useState(loadInitialTheme);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage quota or restricted-context errors
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      // Ignore quota errors
    }
  }, [history]);

  useEffect(() => {
    let active = true;
    checkHealth().then((result) => {
      if (!active) return;
      setApiOffline(!result.ok);
      if (result.limits) setServerLimits(result.limits);
    });
    return () => {
      active = false;
    };
  }, []);

  const marcOpenHandlerRef = useRef<((file: File, sourceLabel: string) => void) | null>(null);

  const registerMarcOpenHandler = useCallback(
    (fn: ((file: File, sourceLabel: string) => void) | null) => {
      marcOpenHandlerRef.current = fn;
    },
    [],
  );

  const handleOpenInMarcWorkbench = useCallback((file: File, sourceLabel: string) => {
    setGuideOpen(false);
    setMode('marc');
    marcOpenHandlerRef.current?.(file, sourceLabel);
  }, []);

  const handleSelectWorkspace = useCallback((nextMode: AppMode) => {
    setGuideOpen(false);
    setMode(nextMode);
  }, []);

  const handleRecordHistory = useCallback((entry: HistoryEntry) => {
    setHistory((prev) => [entry, ...prev].slice(0, 30));
  }, []);

  return (
    <div className="h-app-shell flex flex-col overflow-hidden bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100 antialiased">
      {/* Compact 40px Responsive Desktop & Mobile Command Bar */}
      <header className="h-10 px-2 sm:px-3 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#EBEBEB] dark:bg-[#1E2127] flex items-center justify-between gap-2 sm:gap-3 shrink-0 select-none">
        <div className="flex items-center gap-2 sm:gap-4 h-full min-w-0 flex-1">
          <span className="font-mono text-xs font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap shrink-0">
            <span className="hidden sm:inline">MARC Workbench</span>
            <span className="sm:hidden">MARC</span>
          </span>

          <nav
            role="tablist"
            aria-label="Conversion workspaces"
            className="flex items-center h-full gap-0.5 overflow-x-auto no-scrollbar overscroll-x-contain min-w-0"
          >
            {TABS.map(({ id, label, shortLabel, tip }, idx) => {
              const isSelected = !guideOpen && mode === id;
              return (
                <HoverTip key={id} side="bottom" className="h-full flex shrink-0" heading={label} text={tip}>
                  <button
                    id={`tab-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls={`panel-${id}`}
                    tabIndex={isSelected || (guideOpen && idx === 0) ? 0 : -1}
                    onClick={() => handleSelectWorkspace(id)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                        e.preventDefault();
                        const delta = e.key === 'ArrowRight' ? 1 : -1;
                        const nextTab = TABS[(idx + delta + TABS.length) % TABS.length];
                        handleSelectWorkspace(nextTab.id);
                        document.getElementById(`tab-${nextTab.id}`)?.focus();
                      }
                    }}
                    className={`h-full px-2 sm:px-3 text-xs font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#0F4C81] dark:border-blue-400 bg-white dark:bg-[#141619] text-[#0F4C81] dark:text-blue-300 font-semibold'
                        : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-white/50 dark:hover:bg-white/5'
                    }`}
                  >
                    <span className="hidden lg:inline">{label}</span>
                    <span className="lg:hidden">{shortLabel}</span>
                  </button>
                </HoverTip>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <HoverTip
            side="bottom"
            heading="User Guide & MARC21 Reference"
            text="Step-by-step guides for all 5 modules, format standards (MARC21, Dublin Core, Koha 952), supported file types, and a searchable 40+ MARC tag encyclopedia."
          >
            <button
              type="button"
              onClick={() => setGuideOpen((v) => !v)}
              aria-pressed={guideOpen}
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                guideOpen
                  ? 'border-[#0F4C81] dark:border-blue-500 bg-[#0F4C81] dark:bg-blue-600 text-white'
                  : 'border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81]'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Guide</span>
            </button>
          </HoverTip>

          <HoverTip
            side="bottom"
            text="View a log of your recent conversions, record counts, and exported filenames in this browser."
          >
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 text-xs font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 cursor-pointer tabular-nums"
            >
              <HistoryIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">History</span>
              {history.length > 0 && <span className="font-mono text-[11px]">({history.length})</span>}
            </button>
          </HoverTip>

          <HoverTip
            side="bottom"
            text={isDark ? 'Switch workspace to Light mode.' : 'Switch workspace to Dark mode.'}
          >
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="h-7 w-7 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
            >
              {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </HoverTip>
        </div>
      </header>

      {/* Real backend health warning banner (hidden when healthy) */}
      {apiOffline && (
        <div
          role="alert"
          className="px-4 py-2 border-b border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3 shrink-0"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>Conversion API is currently unreachable.</span>
          </span>
          <button
            type="button"
            onClick={() => {
              checkHealth().then((r) => {
                setApiOffline(!r.ok);
                if (r.limits) setServerLimits(r.limits);
              });
            }}
            className="px-2 py-0.5 rounded border border-amber-400 text-[11px] font-medium cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Full-viewport active workspace (scrolls naturally on mobile/tablet; fixed desktop IDE on lg+) */}
      <main className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
        <WorkspaceErrorBoundary>
          {guideOpen && (
            <div className="min-h-full lg:h-full">
              <Suspense
                fallback={
                  <div className="h-full flex items-center justify-center p-6 text-xs text-zinc-500 dark:text-zinc-400">
                    Loading User Guide &amp; MARC21 Reference…
                  </div>
                }
              >
                <GuidePage
                  limits={serverLimits}
                  onNavigateModule={(nextMode) => handleSelectWorkspace(nextMode)}
                />
              </Suspense>
            </div>
          )}
        <div
          id="panel-marc"
          role="tabpanel"
          aria-labelledby="tab-marc"
          className={!guideOpen && mode === 'marc' ? 'min-h-full lg:h-full' : 'hidden'}
        >
          <MarcConverter
            onRecordHistory={handleRecordHistory}
            limits={serverLimits}
            isActive={!guideOpen && mode === 'marc'}
            registerOpenHandler={registerMarcOpenHandler}
          />
        </div>
        <div
          id="panel-scopus"
          role="tabpanel"
          aria-labelledby="tab-scopus"
          className={!guideOpen && mode === 'scopus' ? 'min-h-full lg:h-full' : 'hidden'}
        >
          <ScopusConverter
            onRecordHistory={handleRecordHistory}
            limits={serverLimits}
            onOpenInMarcWorkbench={handleOpenInMarcWorkbench}
          />
        </div>
        <div
          id="panel-wos"
          role="tabpanel"
          aria-labelledby="tab-wos"
          className={!guideOpen && mode === 'wos' ? 'min-h-full lg:h-full' : 'hidden'}
        >
          <WosConverter
            onRecordHistory={handleRecordHistory}
            limits={serverLimits}
            onOpenInMarcWorkbench={handleOpenInMarcWorkbench}
          />
        </div>
        <div
          id="panel-delimited"
          role="tabpanel"
          aria-labelledby="tab-delimited"
          className={!guideOpen && mode === 'delimited' ? 'min-h-full lg:h-full' : 'hidden'}
        >
          <DelimitedToMarcConverter
            onRecordHistory={handleRecordHistory}
            limits={serverLimits}
            onOpenInMarcWorkbench={handleOpenInMarcWorkbench}
          />
        </div>
        <div
          id="panel-citations"
          role="tabpanel"
          aria-labelledby="tab-citations"
          className={!guideOpen && mode === 'citations' ? 'min-h-full lg:h-full' : 'hidden'}
        >
          <CitationConverter
            onRecordHistory={handleRecordHistory}
            limits={serverLimits}
            onOpenInMarcWorkbench={handleOpenInMarcWorkbench}
          />
        </div>
        {SHOW_BOOK_CATALOG && (
          <div
            id="panel-book"
            role="tabpanel"
            aria-labelledby="tab-book"
            className={!guideOpen && mode === 'book' ? 'min-h-full lg:h-full overflow-auto p-6' : 'hidden'}
          >
            <Suspense fallback={<div className="p-6 text-xs text-zinc-500">Loading…</div>}>
              <BookCatalogConverter onRecordHistory={handleRecordHistory} />
            </Suspense>
          </div>
        )}
        </WorkspaceErrorBoundary>
      </main>

      <History
        open={historyOpen}
        entries={history}
        onClose={() => setHistoryOpen(false)}
        onClear={() => setHistory([])}
      />
    </div>
  );
}
