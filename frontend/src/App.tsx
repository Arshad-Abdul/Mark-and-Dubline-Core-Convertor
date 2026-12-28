import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  FileCode2,
  Globe,
  GraduationCap,
  Moon,
  Sun,
} from 'lucide-react';
import MarcConverter from './components/MarcConverter';
import ScopusConverter from './components/ScopusConverter';
import WosConverter from './components/WosConverter';
import BookCatalogConverter from './components/BookCatalogConverter';
import History from './components/History';
import { checkHealth } from './api';
import type { AppMode, HistoryEntry } from './types';

const HISTORY_KEY = 'marc-convertor-history-v2';
const THEME_KEY = 'marc-convertor-theme';

function loadHistory(): HistoryEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

const TABS: readonly {
  id: AppMode;
  label: string;
  shortLabel: string;
  icon: typeof FileCode2;
}[] = [
  { id: 'marc',   label: 'MARC21 Conversion',          shortLabel: 'MARC21',       icon: FileCode2 },
  { id: 'scopus', label: 'Scopus → Dublin Core',       shortLabel: 'Scopus → DC',  icon: GraduationCap },
  { id: 'wos',    label: 'Web of Science → Dublin Core', shortLabel: 'WoS → DC',   icon: Globe },
  { id: 'book',   label: 'Catalog → Book CSV',         shortLabel: 'Book Catalog', icon: BookOpen },
];

export default function App() {
  const [mode, setMode] = useState<AppMode>('marc');
  const [history, setHistory] = useState<HistoryEntry[]>(loadHistory);
  const [apiOffline, setApiOffline] = useState(false);
  const [isDark, setIsDark] = useState(
    () =>
      localStorage.getItem(THEME_KEY) === 'dark' ||
      (!localStorage.getItem(THEME_KEY) &&
        window.matchMedia('(prefers-color-scheme: dark)').matches),
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      // Ignore quota errors
    }
  }, [history]);

  // Real backend health check — stays quiet when healthy, alerts only if unreachable
  useEffect(() => {
    let active = true;
    checkHealth().then((result) => {
      if (active) setApiOffline(!result.ok);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleRecordHistory = useCallback((entry: HistoryEntry) => {
    setHistory((prev) => [entry, ...prev].slice(0, 20));
  }, []);

  return (
    <div className="min-h-screen bg-[#F7F6F2] dark:bg-[#111317] text-zinc-900 dark:text-zinc-100 antialiased">
      {/* Top navigation bar */}
      <header className="border-b border-[#E4E2DA] dark:border-[#242832] bg-white dark:bg-[#16191F]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <svg
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
              className="h-8 w-8 shrink-0"
            >
              <rect width="32" height="32" rx="6" className="fill-[#1B365D] dark:fill-blue-600" />
              <rect x="6" y="7" width="20" height="18" rx="2" fill="#F7F6F2" />
              <line x1="6" y1="12" x2="26" y2="12" stroke="#1B365D" strokeWidth="1.5" />
              <line x1="10" y1="16" x2="22" y2="16" stroke="#475569" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="10" y1="19.5" x2="18" y2="19.5" stroke="#475569" strokeWidth="1.5" strokeLinecap="round" />
              <circle cx="16" cy="22.5" r="1.15" fill="#1B365D" />
            </svg>
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 leading-tight truncate">
                Catalog Convertor
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                MARC21, DSpace Dublin Core, and book catalog exports
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            className="rounded-md border border-[#DCD9D0] dark:border-[#2E333E] bg-[#FBFAF7] dark:bg-[#1D212A] h-8 w-8 flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:border-[#B9B4A7] dark:hover:border-[#434A59] transition-colors cursor-pointer shrink-0"
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        {/* Underline mode tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <nav
            role="tablist"
            aria-label="Conversion workflows"
            className="flex items-center gap-1 overflow-x-auto -mb-px"
          >
            {TABS.map(({ id, label, shortLabel, icon: Icon }) => {
              const isSelected = mode === id;
              return (
                <button
                  key={id}
                  id={`tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`panel-${id}`}
                  onClick={() => setMode(id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer
                    ${isSelected
                      ? 'border-[#1B365D] dark:border-blue-400 text-[#1B365D] dark:text-blue-200 font-semibold'
                      : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:border-zinc-300 dark:hover:border-zinc-700'}`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="hidden md:inline">{label}</span>
                  <span className="md:hidden">{shortLabel}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {apiOffline && (
          <div
            role="alert"
            className="mb-5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                The conversion backend is currently unreachable. Uploads and previews will not work until
                the service comes back online.
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                checkHealth().then((r) => setApiOffline(!r.ok));
              }}
              className="rounded border border-amber-400/80 dark:border-amber-700 px-2.5 py-1 text-[11px] font-medium hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* All four tool panels remain mounted so switching tabs preserves uploaded files and edits */}
        <div id="panel-marc" role="tabpanel" aria-labelledby="tab-marc" className={mode === 'marc' ? '' : 'hidden'}>
          <MarcConverter onRecordHistory={handleRecordHistory} />
        </div>
        <div id="panel-scopus" role="tabpanel" aria-labelledby="tab-scopus" className={mode === 'scopus' ? '' : 'hidden'}>
          <ScopusConverter onRecordHistory={handleRecordHistory} />
        </div>
        <div id="panel-wos" role="tabpanel" aria-labelledby="tab-wos" className={mode === 'wos' ? '' : 'hidden'}>
          <WosConverter onRecordHistory={handleRecordHistory} />
        </div>
        <div id="panel-book" role="tabpanel" aria-labelledby="tab-book" className={mode === 'book' ? '' : 'hidden'}>
          <BookCatalogConverter onRecordHistory={handleRecordHistory} />
        </div>

        <History entries={history} onClear={() => setHistory([])} />
      </main>
    </div>
  );
}
