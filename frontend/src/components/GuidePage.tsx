import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Database,
  FileCode2,
  HelpCircle,
  Layers,
  Search,
  Server,
  Tag,
  X,
} from 'lucide-react';
import {
  BULK_UPLOAD_RECOMMENDATIONS,
  GUIDE_FAQS,
  GUIDE_FILE_TYPES,
  GUIDE_FORMATS,
  GUIDE_MARC_TAGS,
  GUIDE_MODULES,
  GUIDE_WORKFLOWS,
  IMPORTANT_FOR_DSPACE,
  IMPORTANT_FOR_KOHA,
  IMPORTANT_FOR_MARC_FORMATS,
  MARC_TAG_GROUPS,
} from '../constants/guideData';
import type { GuideChecklistItem, MarcTagGroup } from '../constants/guideData';
import { DEFAULT_SERVER_LIMITS } from '../constants/csvEncoding';
import type { AppMode, ServerLimits } from '../types';
import { copyToClipboard } from '../utils';
import MarcSyntaxBlock from './MarcSyntaxBlock';

type GuideSectionId = 'overview' | 'modules' | 'koha' | 'dspace' | 'marcFormats' | 'tags' | 'faqs';

interface GuidePageProps {
  onNavigateModule: (mode: Exclude<AppMode, 'book'>) => void;
  limits?: ServerLimits;
}

const SECTIONS: { id: GuideSectionId; label: string; shortLabel: string; description: string }[] = [
  {
    id: 'overview',
    label: 'Quick Start & Bulk Formats',
    shortLabel: 'Quick Start',
    description: 'Which module to pick, Koha vs DSpace bulk formats & workflows',
  },
  {
    id: 'modules',
    label: 'Module Guides (All 5)',
    shortLabel: 'Modules',
    description: 'Plain-English step-by-step guide for every workspace',
  },
  {
    id: 'koha',
    label: 'Important for Koha',
    shortLabel: 'For Koha',
    description: 'Best bulk format (.mrc), 952 holdings, barcodes & staging rules',
  },
  {
    id: 'dspace',
    label: 'Important for DSpace',
    shortLabel: 'For DSpace',
    description: 'Best bulk format (CSV No-BOM), || delimiter, handles & QA',
  },
  {
    id: 'marcFormats',
    label: 'Important for MARC21 & File Formats',
    shortLabel: 'MARC & Files',
    description: 'Vice-versa conversions, standards, encodings & all 10 file types',
  },
  {
    id: 'tags',
    label: 'MARC21 Tag Reference',
    shortLabel: 'MARC Tags',
    description: 'Detailed guide to LDR, 001–952 tags, indicators & subfields',
  },
  {
    id: 'faqs',
    label: 'FAQs & Troubleshooting',
    shortLabel: 'FAQs',
    description: '16 practical answers for Koha, DSpace, Excel & MARC21',
  },
];

export default function GuidePage({
  onNavigateModule,
  limits = DEFAULT_SERVER_LIMITS,
}: GuidePageProps) {
  const [activeSection, setActiveSection] = useState<GuideSectionId>('overview');
  const [globalQuery, setGlobalQuery] = useState('');

  // ALL accordions start COLLAPSED by default for a clean scannable overview
  const [openModuleIds, setOpenModuleIds] = useState<Set<string>>(() => new Set());
  const [openWorkflowIds, setOpenWorkflowIds] = useState<Set<string>>(() => new Set());
  const [openKohaIds, setOpenKohaIds] = useState<Set<string>>(() => new Set());
  const [openDspaceIds, setOpenDspaceIds] = useState<Set<string>>(() => new Set());
  const [openMarcRuleIds, setOpenMarcRuleIds] = useState<Set<string>>(() => new Set());
  const [openFormatIds, setOpenFormatIds] = useState<Set<string>>(() => new Set());
  const [fileKindFilter, setFileKindFilter] = useState<
    'ALL' | 'MARC' | 'Spreadsheet' | 'Citation' | 'Archive'
  >('ALL');
  const [openFileExts, setOpenFileExts] = useState<Set<string>>(() => new Set());
  const [tagGroupFilter, setTagGroupFilter] = useState<'all' | MarcTagGroup>('all');
  const [tagSearch, setTagSearch] = useState('');
  const [openTagIds, setOpenTagIds] = useState<Set<string>>(() => new Set());
  const [faqCategory, setFaqCategory] = useState<'ALL' | 'Koha' | 'DSpace' | 'MARC21' | 'General'>('ALL');
  const [openFaqIds, setOpenFaqIds] = useState<Set<string>>(() => new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, key: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    }
  };

  const q = globalQuery.trim().toLowerCase();

  const matchesChecklist = (item: GuideChecklistItem, needle: string) =>
    !needle ||
    item.title.toLowerCase().includes(needle) ||
    item.summary.toLowerCase().includes(needle) ||
    item.badge.toLowerCase().includes(needle) ||
    item.points.some((p) => p.toLowerCase().includes(needle));

  const filteredWorkflows = useMemo(() => {
    if (!q) return GUIDE_WORKFLOWS;
    return GUIDE_WORKFLOWS.filter(
      (wf) =>
        wf.title.toLowerCase().includes(q) ||
        wf.summary.toLowerCase().includes(q) ||
        wf.badge.toLowerCase().includes(q) ||
        wf.steps.some((s) => s.toLowerCase().includes(q)),
    );
  }, [q]);

  const filteredModules = useMemo(() => {
    if (!q) return GUIDE_MODULES;
    return GUIDE_MODULES.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.tagline.toLowerCase().includes(q) ||
        m.bestFor.toLowerCase().includes(q) ||
        m.inputs.some((x) => x.toLowerCase().includes(q)) ||
        m.outputs.some((x) => x.toLowerCase().includes(q)) ||
        m.keyFeatures.some(
          (f) => f.title.toLowerCase().includes(q) || f.detail.toLowerCase().includes(q),
        ),
    );
  }, [q]);

  const filteredKoha = useMemo(
    () => IMPORTANT_FOR_KOHA.filter((it) => matchesChecklist(it, q)),
    [q],
  );
  const filteredDspace = useMemo(
    () => IMPORTANT_FOR_DSPACE.filter((it) => matchesChecklist(it, q)),
    [q],
  );
  const filteredMarcRules = useMemo(
    () => IMPORTANT_FOR_MARC_FORMATS.filter((it) => matchesChecklist(it, q)),
    [q],
  );

  const filteredFormats = useMemo(() => {
    if (!q) return GUIDE_FORMATS;
    return GUIDE_FORMATS.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.standard.toLowerCase().includes(q) ||
        f.summary.toLowerCase().includes(q) ||
        f.structurePoints.some((p) => p.toLowerCase().includes(q)),
    );
  }, [q]);

  const filteredFiles = useMemo(() => {
    return GUIDE_FILE_TYPES.filter((f) => {
      if (fileKindFilter !== 'ALL' && f.kind !== fileKindFilter) return false;
      if (!q) return true;
      return (
        f.ext.toLowerCase().includes(q) ||
        f.name.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.encodingNote.toLowerCase().includes(q) ||
        f.pitfall.toLowerCase().includes(q)
      );
    });
  }, [fileKindFilter, q]);

  const effectiveTagQuery = (tagSearch.trim() || q).toLowerCase();
  const filteredTags = useMemo(() => {
    return GUIDE_MARC_TAGS.filter((t) => {
      if (tagGroupFilter !== 'all' && t.group !== tagGroupFilter) return false;
      if (!effectiveTagQuery) return true;
      return (
        t.tag.toLowerCase().includes(effectiveTagQuery) ||
        t.name.toLowerCase().includes(effectiveTagQuery) ||
        t.summary.toLowerCase().includes(effectiveTagQuery) ||
        t.ind1.toLowerCase().includes(effectiveTagQuery) ||
        t.ind2.toLowerCase().includes(effectiveTagQuery) ||
        t.subfields.some(
          (s) =>
            `$${s.code}`.toLowerCase().includes(effectiveTagQuery) ||
            s.code.toLowerCase().includes(effectiveTagQuery) ||
            s.meaning.toLowerCase().includes(effectiveTagQuery),
        )
      );
    });
  }, [effectiveTagQuery, tagGroupFilter]);

  const filteredFaqs = useMemo(() => {
    return GUIDE_FAQS.filter((f) => {
      if (faqCategory !== 'ALL' && f.category !== faqCategory) return false;
      if (!q) return true;
      return (
        f.question.toLowerCase().includes(q) ||
        f.answer.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q)
      );
    });
  }, [faqCategory, q]);

  const sectionCounts: Record<GuideSectionId, number> = {
    overview: filteredWorkflows.length,
    modules: filteredModules.length,
    koha: filteredKoha.length,
    dspace: filteredDspace.length,
    marcFormats: filteredMarcRules.length + filteredFormats.length + filteredFiles.length,
    tags: filteredTags.length,
    faqs: filteredFaqs.length,
  };

  const sectionIcon = (id: GuideSectionId) => {
    if (id === 'overview') return <Compass className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'modules') return <Layers className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'koha') return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'dspace') return <Server className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'marcFormats') return <FileCode2 className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'tags') return <Tag className="h-3.5 w-3.5 shrink-0" />;
    return <HelpCircle className="h-3.5 w-3.5 shrink-0" />;
  };

  const renderChecklistAccordions = (
    items: GuideChecklistItem[],
    openSet: Set<string>,
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    prefix: string,
  ) => (
    <div className="flex flex-col gap-2">
      {items.map((item) => {
        const isOpen = openSet.has(item.id) || Boolean(q);
        return (
          <div
            key={item.id}
            className="rounded border border-[#DCDCDC] dark:border-[#2A303A] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => toggleSet(setter, item.id)}
              aria-expanded={isOpen}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {item.title}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] font-mono text-[10px] text-[#0F4C81] dark:text-blue-300">
                    {item.badge}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{item.summary}</p>
              </div>
              {isOpen ? (
                <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
              ) : (
                <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
              )}
            </button>

            {isOpen && (
              <div className="p-4 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-3 text-xs">
                <ul className="list-disc pl-5 space-y-1.5 text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  {item.points.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>

                {item.exampleCode && (
                  <div className="rounded border border-[#E0E0E0] dark:border-[#2A303A] overflow-hidden">
                    <div className="px-3 py-1.5 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                        {item.exampleLabel || 'Example'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(`${prefix}-${item.id}`, item.exampleCode!)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                      >
                        {copiedKey === `${prefix}-${item.id}` ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedKey === `${prefix}-${item.id}` ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <div className="p-2.5 overflow-x-auto bg-white dark:bg-[#141619]">
                      {item.isMarcExample ? (
                        <MarcSyntaxBlock text={item.exampleCode} />
                      ) : (
                        <pre className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 whitespace-pre">
                          <code>{item.exampleCode}</code>
                        </pre>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-full lg:h-full flex flex-col bg-white dark:bg-[#141619]">
      {/* Top Guide Command Toolbar */}
      <div className="px-3 py-2 border-b border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="inline-flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
            <BookOpen className="h-4 w-4 text-[#0F4C81] dark:text-blue-400 shrink-0" />
            <span>User Guide &amp; MARC21 Reference</span>
          </div>

          {/* Mobile/Tablet Section Dropdown */}
          <select
            aria-label="Jump to guide section"
            value={activeSection}
            onChange={(e) => setActiveSection(e.target.value as GuideSectionId)}
            className="lg:hidden rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-medium text-zinc-900 dark:text-zinc-100"
          >
            {SECTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} ({sectionCounts[s.id]})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* Global Search across Guide */}
          <div className="relative flex-1 sm:flex-initial sm:w-72">
            <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Search Koha, DSpace, tag 245, 952, .mrc…"
              aria-label="Search guide"
              className="w-full pl-8 pr-7 py-1 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81]"
            />
            {globalQuery && (
              <button
                type="button"
                aria-label="Clear guide search"
                onClick={() => setGlobalQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Quick Jump-to-Workspace Dropdown */}
          <select
            aria-label="Launch a workspace module"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                onNavigateModule(e.target.value as Exclude<AppMode, 'book'>);
                e.target.value = '';
              }
            }}
            className="rounded border border-[#0F4C81]/50 dark:border-blue-500/50 bg-[#EEF4FA] dark:bg-[#182536] px-2.5 py-1 text-xs font-medium text-[#0F4C81] dark:text-blue-300 cursor-pointer"
          >
            <option value="" disabled>
              Launch Module…
            </option>
            {GUIDE_MODULES.map((m) => (
              <option key={m.id} value={m.id}>
                Open {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main 2-Pane Guide Layout (Full 100% Width Content!) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Left Navigation Rail */}
        <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-[#DCDCDC] dark:border-[#262B33] bg-[#F7F7F7] dark:bg-[#181B20] lg:overflow-y-auto">
          <nav
            aria-label="Guide sections"
            className="flex lg:flex-col gap-1 p-2 overflow-x-auto no-scrollbar"
          >
            {SECTIONS.map((sec) => {
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`flex items-start justify-between gap-2 px-2.5 py-2 rounded text-left transition-colors cursor-pointer shrink-0 lg:shrink lg:w-full border ${
                    active
                      ? 'bg-[#E8EEF5] dark:bg-[#1E293B] border-[#0F4C81]/40 dark:border-blue-500/40 text-[#0F4C81] dark:text-blue-300'
                      : 'bg-white lg:bg-transparent dark:bg-[#141619] lg:dark:bg-transparent border-[#E2E2E2] lg:border-transparent dark:border-[#262B33] lg:dark:border-transparent text-zinc-700 dark:text-zinc-300 hover:bg-[#ECECEC] dark:hover:bg-[#1E222A]'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="mt-0.5">{sectionIcon(sec.id)}</span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold leading-tight whitespace-nowrap lg:whitespace-normal">
                        <span className="hidden sm:inline">{sec.label}</span>
                        <span className="sm:hidden">{sec.shortLabel}</span>
                      </div>
                      <div className="hidden lg:block text-[10.5px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                        {sec.description}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 shrink-0">
                    {sectionCounts[sec.id]}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Desktop Quick Server Limits Card */}
          <div className="hidden lg:block m-2 mt-2 p-2.5 rounded border border-[#E0E0E0] dark:border-[#2A303A] bg-white dark:bg-[#141619] text-[11px] space-y-1">
            <div className="font-semibold text-[10px] uppercase tracking-wider text-zinc-500 flex items-center gap-1">
              <Database className="h-3 w-3" />
              <span>Active Server Limits</span>
            </div>
            <div className="font-mono text-[10.5px] text-zinc-700 dark:text-zinc-300 space-y-0.5">
              <div>Max File: {limits.maxFileSizeMb} MB</div>
              <div>Max Records: {limits.maxRecords.toLocaleString()}</div>
              <div>Max .xlsx: {limits.maxXlsxRecords.toLocaleString()} rows</div>
              <div>Batch Merge: {limits.maxBatchFiles} files ({limits.maxBatchTotalMb} MB)</div>
            </div>
          </div>
        </aside>

        {/* Right Full-Width (100%) Scrollable Documentation Content */}
        <div className="flex-1 min-w-0 lg:overflow-y-auto p-4 sm:p-5">
          <div className="w-full flex flex-col gap-5">
            {/* Search Banner when globalQuery active */}
            {q && (
              <div className="p-2.5 rounded border border-[#0F4C81]/30 dark:border-blue-500/35 bg-[#F4F8FC] dark:bg-[#131C28] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-zinc-800 dark:text-zinc-200">
                  Matches for <strong className="font-mono">&ldquo;{globalQuery}&rdquo;</strong>:{' '}
                  <button type="button" onClick={() => setActiveSection('modules')} className="underline text-[#0F4C81] dark:text-blue-300 cursor-pointer">
                    {filteredModules.length} modules
                  </button>
                  {' · '}
                  <button type="button" onClick={() => setActiveSection('koha')} className="underline text-[#0F4C81] dark:text-blue-300 cursor-pointer">
                    {filteredKoha.length} Koha
                  </button>
                  {' · '}
                  <button type="button" onClick={() => setActiveSection('dspace')} className="underline text-[#0F4C81] dark:text-blue-300 cursor-pointer">
                    {filteredDspace.length} DSpace
                  </button>
                  {' · '}
                  <button type="button" onClick={() => setActiveSection('marcFormats')} className="underline text-[#0F4C81] dark:text-blue-300 cursor-pointer">
                    {filteredMarcRules.length + filteredFormats.length + filteredFiles.length} formats/files
                  </button>
                  {' · '}
                  <button type="button" onClick={() => setActiveSection('tags')} className="underline text-[#0F4C81] dark:text-blue-300 cursor-pointer">
                    {filteredTags.length} MARC tags
                  </button>
                  {' · '}
                  <button type="button" onClick={() => setActiveSection('faqs')} className="underline text-[#0F4C81] dark:text-blue-300 cursor-pointer">
                    {filteredFaqs.length} FAQs
                  </button>
                </span>
                <button
                  type="button"
                  onClick={() => setGlobalQuery('')}
                  className="text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer"
                >
                  Clear search
                </button>
              </div>
            )}

            {/* SECTION 1: QUICK START & BULK UPLOAD FORMATS */}
            {activeSection === 'overview' && (
              <>
                <div className="pb-3 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <h1 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                    Quick Start — Which Module &amp; Format Should I Use?
                  </h1>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    Pick the right workspace for your file, check the recommended bulk-upload format for Koha and DSpace, or expand a step-by-step recipe below.
                  </p>
                </div>

                {/* Best Format for Bulk Upload: Koha vs DSpace vs Excel */}
                <div className="flex flex-col gap-2">
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Recommended Format for Bulk Upload (Koha vs DSpace vs Excel)
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    {BULK_UPLOAD_RECOMMENDATIONS.map((rec) => (
                      <div
                        key={rec.platform}
                        className="p-3 rounded border border-[#DCDCDC] dark:border-[#2A303A] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col gap-1.5"
                      >
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {rec.platform}
                        </div>
                        <div className="px-2 py-1 rounded bg-[#E8EEF5] dark:bg-[#1E293B] border border-[#0F4C81]/30 dark:border-blue-500/35 font-mono text-[11px] font-semibold text-[#0F4C81] dark:text-blue-300">
                          Best: {rec.bestFormat}
                        </div>
                        <p className="text-[11px] text-zinc-700 dark:text-zinc-300">
                          <strong>Also:</strong> {rec.secondary}
                        </p>
                        <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                          <strong>Key Rule:</strong> {rec.keyRule}
                        </p>
                        <p className="text-[10.5px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded px-2 py-1 mt-auto">
                          {rec.avoid}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Module Decision Table */}
                <div className="flex flex-col gap-2">
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Which Module Should I Open?
                  </h2>
                  <div className="rounded border border-[#DCDCDC] dark:border-[#2A303A] overflow-x-auto">
                    <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                      <thead className="bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2A303A] text-zinc-600 dark:text-zinc-300">
                        <tr>
                          <th className="py-2 px-3">What You Have / Want to Do</th>
                          <th className="py-2 px-3">Use Module</th>
                          <th className="py-2 px-3">Outputs</th>
                          <th className="py-2 px-3 w-24">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#232830]">
                        {GUIDE_MODULES.map((m) => (
                          <tr key={m.id} className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]">
                            <td className="py-2.5 px-3 text-zinc-700 dark:text-zinc-300 leading-relaxed">
                              {m.bestFor}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                              {m.name}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                              {m.outputs.slice(0, 3).join(', ')}
                            </td>
                            <td className="py-2.5 px-3">
                              <button
                                type="button"
                                onClick={() => onNavigateModule(m.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer whitespace-nowrap"
                              >
                                <span>Open</span>
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Common Library Recipes (Collapsed by default) */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Step-by-Step Library Workflow Recipes ({filteredWorkflows.length})
                    </h2>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setOpenWorkflowIds(new Set(filteredWorkflows.map((w) => w.id)))}
                        className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Expand all
                      </button>
                      <span className="text-zinc-300 dark:text-zinc-600">|</span>
                      <button
                        type="button"
                        onClick={() => setOpenWorkflowIds(new Set())}
                        className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                      >
                        Collapse all
                      </button>
                    </div>
                  </div>

                  {filteredWorkflows.map((wf) => {
                    const open = openWorkflowIds.has(wf.id) || Boolean(q);
                    return (
                      <div
                        key={wf.id}
                        className="rounded border border-[#DCDCDC] dark:border-[#2A303A] bg-[#FAFAFA] dark:bg-[#181B20]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenWorkflowIds, wf.id)}
                          aria-expanded={open}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {wf.title}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] font-mono text-[10px] text-[#0F4C81] dark:text-blue-300">
                                {wf.badge}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {wf.summary}
                            </p>
                          </div>
                          {open ? (
                            <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                          )}
                        </button>
                        {open && (
                          <div className="px-3.5 pb-3 pt-2 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-2.5 text-xs">
                            <ol className="list-decimal pl-5 space-y-1.5 text-zinc-700 dark:text-zinc-300">
                              {wf.steps.map((step, i) => (
                                <li key={i}>{step}</li>
                              ))}
                            </ol>
                            <div>
                              <button
                                type="button"
                                onClick={() => onNavigateModule(wf.moduleId)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer"
                              >
                                <span>Open {wf.badge}</span>
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* SECTION 2: ALL 5 MODULES HOW-TO GUIDE */}
            {activeSection === 'modules' && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2 pb-3 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                      How to Use Every Module ({filteredModules.length})
                    </h1>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Click any module below to expand step-by-step instructions, supported formats, and tips.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setOpenModuleIds(new Set(filteredModules.map((m) => m.id)))}
                      className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Expand all
                    </button>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <button
                      type="button"
                      onClick={() => setOpenModuleIds(new Set())}
                      className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      Collapse all
                    </button>
                  </div>
                </div>

                {filteredModules.map((mod) => {
                  const isOpen = openModuleIds.has(mod.id) || Boolean(q);
                  return (
                    <div
                      key={mod.id}
                      className="rounded border border-[#DCDCDC] dark:border-[#2A303A] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden"
                    >
                      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]">
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenModuleIds, mod.id)}
                          aria-expanded={isOpen}
                          className="flex-1 min-w-0 text-left flex items-start gap-2 cursor-pointer"
                        >
                          <span className="mt-0.5 text-zinc-400">
                            {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {mod.name}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {mod.tagline}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateModule(mod.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer shrink-0"
                        >
                          <span>Launch</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>

                      {isOpen && (
                        <div className="p-4 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-4 text-xs">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="p-2.5 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F9FA] dark:bg-[#181B20]">
                              <div className="font-semibold text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
                                Accepted Inputs
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {mod.inputs.map((inp) => (
                                  <span
                                    key={inp}
                                    className="px-1.5 py-0.5 rounded bg-white dark:bg-[#141619] border border-[#DCDCDC] dark:border-[#323842] font-mono text-[10.5px] text-zinc-800 dark:text-zinc-200"
                                  >
                                    {inp}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div className="p-2.5 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F9FA] dark:bg-[#181B20]">
                              <div className="font-semibold text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
                                Output Formats
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {mod.outputs.map((out) => (
                                  <span
                                    key={out}
                                    className="px-1.5 py-0.5 rounded bg-[#EEF4FA] dark:bg-[#182536] border border-[#0F4C81]/30 dark:border-blue-500/35 font-mono text-[10.5px] text-[#0F4C81] dark:text-blue-200"
                                  >
                                    {out}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div>
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100 mb-1.5">
                              Step-by-Step Workflow
                            </div>
                            <ol className="list-decimal pl-5 space-y-1 text-zinc-700 dark:text-zinc-300 leading-relaxed">
                              {mod.quickSteps.map((s, idx) => (
                                <li key={idx}>{s}</li>
                              ))}
                            </ol>
                          </div>

                          <div>
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100 mb-1.5">
                              Key Capabilities
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                              {mod.keyFeatures.map((feat) => (
                                <div
                                  key={feat.title}
                                  className="p-2.5 rounded border border-[#E8E8E8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20]"
                                >
                                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                                    {feat.title}
                                  </div>
                                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5 leading-snug">
                                    {feat.detail}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="p-2.5 rounded border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/25 text-emerald-900 dark:text-emerald-200 text-[11px]">
                            <strong>Tip:</strong> {mod.proTip}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}

            {/* SECTION 3: IMPORTANT FOR KOHA */}
            {activeSection === 'koha' && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2 pb-3 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                      Important for Koha ILS ({filteredKoha.length})
                    </h1>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Best bulk-upload format (.mrc UTF-8), mandatory Koha tags (942$c &amp; 952), barcode uniqueness, and multi-copy holdings rules.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setOpenKohaIds(new Set(filteredKoha.map((i) => i.id)))}
                      className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Expand all
                    </button>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <button
                      type="button"
                      onClick={() => setOpenKohaIds(new Set())}
                      className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      Collapse all
                    </button>
                  </div>
                </div>

                {renderChecklistAccordions(filteredKoha, openKohaIds, setOpenKohaIds, 'koha')}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigateModule('marc')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 text-white text-xs font-medium cursor-pointer"
                  >
                    <span>Open MARC21 Workbench</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateModule('delimited')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 text-xs font-medium cursor-pointer hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B]"
                  >
                    <span>Open Excel/CSV → MARC</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            )}

            {/* SECTION 4: IMPORTANT FOR DSPACE */}
            {activeSection === 'dspace' && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2 pb-3 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                      Important for DSpace Repository ({filteredDspace.length})
                    </h1>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Best bulk-import format (CSV UTF-8 without BOM), collection handle, || delimiter, QA checks, and Scopus/WoS/BibTeX merging.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setOpenDspaceIds(new Set(filteredDspace.map((i) => i.id)))}
                      className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Expand all
                    </button>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <button
                      type="button"
                      onClick={() => setOpenDspaceIds(new Set())}
                      className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      Collapse all
                    </button>
                  </div>
                </div>

                {renderChecklistAccordions(filteredDspace, openDspaceIds, setOpenDspaceIds, 'dspace')}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigateModule('scopus')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 text-white text-xs font-medium cursor-pointer"
                  >
                    <span>Open Scopus → DC</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateModule('wos')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 text-xs font-medium cursor-pointer hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B]"
                  >
                    <span>Open WoS → DC</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateModule('citations')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 text-xs font-medium cursor-pointer hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B]"
                  >
                    <span>Open BibTeX / RIS</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            )}

            {/* SECTION 5: IMPORTANT FOR MARC21 & ALL FILE FORMATS */}
            {activeSection === 'marcFormats' && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2 pb-3 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                      Important for MARC21 &amp; All File Formats
                    </h1>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Vice-versa conversion rules, lossless Excel/CSV round-trips, standards, character encodings, and every supported file extension.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMarcRuleIds(new Set(filteredMarcRules.map((i) => i.id)));
                        setOpenFormatIds(new Set(filteredFormats.map((f) => f.id)));
                        setOpenFileExts(new Set(filteredFiles.map((f) => f.ext)));
                      }}
                      className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Expand all
                    </button>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMarcRuleIds(new Set());
                        setOpenFormatIds(new Set());
                        setOpenFileExts(new Set());
                      }}
                      className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      Collapse all
                    </button>
                  </div>
                </div>

                {/* Part A: Essential MARC21 & Round-Trip Rules */}
                <div className="flex flex-col gap-2">
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Key MARC21 &amp; Conversion Rules ({filteredMarcRules.length})
                  </h2>
                  {renderChecklistAccordions(filteredMarcRules, openMarcRuleIds, setOpenMarcRuleIds, 'marcr')}
                </div>

                {/* Part B: Metadata Format Standards */}
                <div className="flex flex-col gap-2">
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Metadata Standards &amp; Encodings ({filteredFormats.length})
                  </h2>
                  {filteredFormats.map((fmt) => {
                    const isOpen = openFormatIds.has(fmt.id) || Boolean(q);
                    return (
                      <div
                        key={fmt.id}
                        className="rounded border border-[#DCDCDC] dark:border-[#2A303A] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenFormatIds, fmt.id)}
                          aria-expanded={isOpen}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                {fmt.name}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-white dark:bg-[#141619] border border-[#DCDCDC] dark:border-[#323842] font-mono text-[10px] text-zinc-600 dark:text-zinc-400">
                                {fmt.standard}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{fmt.summary}</p>
                          </div>
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                          )}
                        </button>

                        {isOpen && (
                          <div className="p-4 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-3 text-xs">
                            <ul className="list-disc pl-5 space-y-1.5 text-zinc-700 dark:text-zinc-300 leading-relaxed">
                              {fmt.structurePoints.map((pt, i) => (
                                <li key={i}>{pt}</li>
                              ))}
                            </ul>

                            <div className="rounded border border-[#E0E0E0] dark:border-[#2A303A] overflow-hidden">
                              <div className="px-3 py-1.5 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                                  {fmt.exampleLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(`fmt-${fmt.id}`, fmt.exampleCode)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                                >
                                  {copiedKey === `fmt-${fmt.id}` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                  <span>{copiedKey === `fmt-${fmt.id}` ? 'Copied' : 'Copy'}</span>
                                </button>
                              </div>
                              <div className="p-2.5 overflow-x-auto bg-white dark:bg-[#141619]">
                                {fmt.id === 'marc21' || fmt.id === 'koha-952' ? (
                                  <MarcSyntaxBlock text={fmt.exampleCode} />
                                ) : (
                                  <pre className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 whitespace-pre">
                                    <code>{fmt.exampleCode}</code>
                                  </pre>
                                )}
                              </div>
                            </div>

                            <div className="p-2 rounded bg-[#F4F8FC] dark:bg-[#131C28] border border-[#0F4C81]/25 dark:border-blue-500/30 text-[11px] text-[#0F4C81] dark:text-blue-200">
                              <strong>When to use:</strong> {fmt.whenToUse}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Part C: All Supported File Types */}
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      All Supported File Types ({filteredFiles.length})
                    </h2>
                    <select
                      aria-label="Filter file types by category"
                      value={fileKindFilter}
                      onChange={(e) =>
                        setFileKindFilter(
                          e.target.value as 'ALL' | 'MARC' | 'Spreadsheet' | 'Citation' | 'Archive',
                        )
                      }
                      className="rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="ALL">All Categories ({GUIDE_FILE_TYPES.length})</option>
                      <option value="MARC">MARC Files (.mrc, .mrk, .xml)</option>
                      <option value="Spreadsheet">Spreadsheets (.csv, .xlsx, .xls, .tsv)</option>
                      <option value="Citation">Citation Files (.bib, .ris)</option>
                      <option value="Archive">Archives (.zip)</option>
                    </select>
                  </div>

                  <div className="rounded border border-[#DCDCDC] dark:border-[#2A303A] overflow-x-auto">
                    <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                      <thead className="bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2A303A] text-zinc-600 dark:text-zinc-300">
                        <tr>
                          <th className="py-2 px-3 font-mono w-24">Extension</th>
                          <th className="py-2 px-3">File Type</th>
                          <th className="py-2 px-3">Nature</th>
                          <th className="py-2 px-3">Support</th>
                          <th className="py-2 px-3">Modules</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#232830]">
                        {filteredFiles.map((f) => (
                          <tr
                            key={f.ext}
                            onClick={() => toggleSet(setOpenFileExts, f.ext)}
                            className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26] cursor-pointer"
                          >
                            <td className="py-2 px-3 font-mono font-semibold text-[#0F4C81] dark:text-blue-300">
                              {f.ext}
                            </td>
                            <td className="py-2 px-3 font-medium text-zinc-900 dark:text-zinc-100">{f.name}</td>
                            <td className="py-2 px-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">{f.nature}</td>
                            <td className="py-2 px-3">
                              <span className="px-1.5 py-0.5 rounded bg-[#EEF4FA] dark:bg-[#182536] font-mono text-[10px] text-[#0F4C81] dark:text-blue-300 whitespace-nowrap">
                                {f.direction}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-[11px] text-zinc-600 dark:text-zinc-400">
                              {f.supportedIn.join(', ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {filteredFiles.map((f) => {
                    const isOpen = openFileExts.has(f.ext) || Boolean(q);
                    return (
                      <div
                        key={f.ext}
                        className="rounded border border-[#DCDCDC] dark:border-[#2A303A] bg-[#FAFAFA] dark:bg-[#181B20]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenFileExts, f.ext)}
                          aria-expanded={isOpen}
                          className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-[#0F4C81] dark:bg-blue-600 text-white font-mono text-[11px] font-semibold">
                              {f.ext}
                            </span>
                            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {f.name}
                            </span>
                            <span className="font-mono text-[10px] text-zinc-500">
                              · {f.kind} · {f.direction}
                            </span>
                          </div>
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                          )}
                        </button>
                        {isOpen && (
                          <div className="px-3.5 py-3 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] text-xs space-y-2">
                            <p className="text-zinc-700 dark:text-zinc-300">{f.description}</p>
                            <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                              <strong>Encoding &amp; Limits:</strong> {f.encodingNote}
                            </p>
                            <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 text-[11px] text-amber-900 dark:text-amber-200">
                              <strong>Watch Out:</strong> {f.pitfall}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* SECTION 6: DETAILED MARC21 TAGS ENCYCLOPEDIA */}
            {activeSection === 'tags' && (
              <>
                <div className="pb-3 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <h1 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                    Detailed MARC21 Tags, Indicators &amp; Subfields ({filteredTags.length} of {GUIDE_MARC_TAGS.length})
                  </h1>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Click any tag to expand its indicators, subfields, and real .mrk example — or search by tag number (245, 008, 856, 952) or subfield ($p, $u).
                  </p>
                </div>

                {/* Filter Controls: Dropdown + Search + Expand/Collapse */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                    <select
                      aria-label="Filter MARC21 tags by group"
                      value={tagGroupFilter}
                      onChange={(e) => setTagGroupFilter(e.target.value as 'all' | MarcTagGroup)}
                      className="rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                    >
                      {MARC_TAG_GROUPS.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.label} ({g.range})
                        </option>
                      ))}
                    </select>

                    <div className="relative flex-1 min-w-[180px] max-w-sm">
                      <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={tagSearch}
                        onChange={(e) => setTagSearch(e.target.value)}
                        placeholder="Filter tag #, $subfield, or keyword…"
                        aria-label="Filter MARC tags"
                        className="w-full pl-8 pr-6 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81]"
                      />
                      {tagSearch && (
                        <button
                          type="button"
                          onClick={() => setTagSearch('')}
                          aria-label="Clear tag filter"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setOpenTagIds(new Set(filteredTags.map((t) => t.tag)))}
                      className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Expand all
                    </button>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <button
                      type="button"
                      onClick={() => setOpenTagIds(new Set())}
                      className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      Collapse all
                    </button>
                  </div>
                </div>

                {/* Quick Group Chips */}
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                  {MARC_TAG_GROUPS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setTagGroupFilter(g.id)}
                      className={`px-2 py-1 rounded border font-mono text-[10.5px] whitespace-nowrap cursor-pointer ${
                        tagGroupFilter === g.id
                          ? 'bg-[#0F4C81] dark:bg-blue-600 text-white border-[#0F4C81] dark:border-blue-600 font-semibold'
                          : 'bg-white dark:bg-[#181B20] text-zinc-600 dark:text-zinc-400 border-[#D4D4D4] dark:border-[#323842] hover:border-[#0F4C81]'
                      }`}
                    >
                      {g.range}
                    </button>
                  ))}
                </div>

                {/* Tag Accordion List (Collapsed by default) */}
                <div className="flex flex-col gap-2">
                  {filteredTags.map((t) => {
                    const isOpen = openTagIds.has(t.tag) || Boolean(effectiveTagQuery);
                    const badgeCls =
                      t.importance === 'Mandatory'
                        ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                        : t.importance === 'Koha'
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          : t.importance === 'RDA'
                            ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300'
                            : t.importance === 'Recommended'
                              ? 'bg-blue-100 dark:bg-blue-950/60 text-[#0F4C81] dark:text-blue-300'
                              : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400';

                    return (
                      <div
                        key={t.tag}
                        className="rounded border border-[#DCDCDC] dark:border-[#2A303A] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenTagIds, t.tag)}
                          aria-expanded={isOpen}
                          className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded bg-[#1E242E] dark:bg-[#0F4C81] text-white font-mono text-xs font-semibold">
                              ={t.tag}
                            </span>
                            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {t.name}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-medium ${badgeCls}`}
                            >
                              {t.importance}
                            </span>
                            <span className="px-1.5 py-0.5 rounded border border-[#DCDCDC] dark:border-[#323842] font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                              {t.repeatable ? 'R (Repeatable)' : 'NR (Non-Repeatable)'}
                            </span>
                          </div>
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                          )}
                        </button>

                        {isOpen && (
                          <div className="p-3.5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-3 text-xs">
                            <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">{t.summary}</p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                              <div className="p-2 rounded border border-[#EAEAEA] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20]">
                                <span className="font-mono font-semibold text-zinc-600 dark:text-zinc-400">
                                  Indicator 1:{' '}
                                </span>
                                <span className="text-zinc-800 dark:text-zinc-200">{t.ind1}</span>
                              </div>
                              <div className="p-2 rounded border border-[#EAEAEA] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20]">
                                <span className="font-mono font-semibold text-zinc-600 dark:text-zinc-400">
                                  Indicator 2:{' '}
                                </span>
                                <span className="text-zinc-800 dark:text-zinc-200">{t.ind2}</span>
                              </div>
                            </div>

                            <div className="rounded border border-[#EAEAEA] dark:border-[#262B33] overflow-x-auto">
                              <table className="w-full border-collapse text-left text-[11px]">
                                <thead className="bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] text-zinc-600 dark:text-zinc-400">
                                  <tr>
                                    <th className="py-1.5 px-2.5 font-mono w-24">Subfield / Pos</th>
                                    <th className="py-1.5 px-2.5">Meaning &amp; Cataloging Usage</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#F0F0F0] dark:divide-[#22272F]">
                                  {t.subfields.map((sf) => (
                                    <tr key={sf.code}>
                                      <td className="py-1.5 px-2.5 font-mono font-semibold text-[#B91C1C] dark:text-[#F87171] whitespace-nowrap">
                                        {sf.code.length === 1 ? `$${sf.code}` : sf.code}
                                      </td>
                                      <td className="py-1.5 px-2.5 text-zinc-700 dark:text-zinc-300">
                                        {sf.meaning}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>

                            <div className="flex items-start justify-between gap-2 p-2.5 rounded border border-[#E5E5E5] dark:border-[#2A303A] bg-[#F8F9FA] dark:bg-[#181B20] overflow-x-auto">
                              <div className="min-w-0 flex-1 overflow-x-auto">
                                <MarcSyntaxBlock text={t.example} />
                              </div>
                              <button
                                type="button"
                                onClick={() => handleCopy(`tag-${t.tag}`, t.example)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-[10.5px] text-zinc-600 dark:text-zinc-300 cursor-pointer shrink-0"
                              >
                                {copiedKey === `tag-${t.tag}` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>{copiedKey === `tag-${t.tag}` ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {filteredTags.length === 0 && (
                    <p className="p-6 text-center text-xs text-zinc-500">
                      No MARC21 tags matched your filter. Try searching &ldquo;245&rdquo;, &ldquo;952&rdquo;, &ldquo;ISBN&rdquo;, or &ldquo;barcode&rdquo;.
                    </p>
                  )}
                </div>
              </>
            )}

            {/* SECTION 7: FAQs & TROUBLESHOOTING (Only FAQs — Open APIs removed!) */}
            {activeSection === 'faqs' && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2 pb-3 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                      Frequently Asked Questions &amp; Troubleshooting ({filteredFaqs.length})
                    </h1>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Practical answers covering Koha bulk upload, DSpace import, MARC21 conversions, barcodes, Excel formatting, and duplicates.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <select
                      aria-label="Filter FAQs by topic"
                      value={faqCategory}
                      onChange={(e) =>
                        setFaqCategory(
                          e.target.value as 'ALL' | 'Koha' | 'DSpace' | 'MARC21' | 'General',
                        )
                      }
                      className="rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="ALL">All Topics ({GUIDE_FAQS.length})</option>
                      <option value="Koha">Koha ({GUIDE_FAQS.filter((f) => f.category === 'Koha').length})</option>
                      <option value="DSpace">DSpace ({GUIDE_FAQS.filter((f) => f.category === 'DSpace').length})</option>
                      <option value="MARC21">MARC21 &amp; Formats ({GUIDE_FAQS.filter((f) => f.category === 'MARC21').length})</option>
                      <option value="General">General ({GUIDE_FAQS.filter((f) => f.category === 'General').length})</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setOpenFaqIds(new Set(filteredFaqs.map((f) => f.id)))}
                      className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Expand all
                    </button>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <button
                      type="button"
                      onClick={() => setOpenFaqIds(new Set())}
                      className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      Collapse all
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  {filteredFaqs.map((faq) => {
                    const isOpen = openFaqIds.has(faq.id) || Boolean(q);
                    return (
                      <div
                        key={faq.id}
                        className="rounded border border-[#DCDCDC] dark:border-[#2A303A] bg-[#FAFAFA] dark:bg-[#181B20]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenFaqIds, faq.id)}
                          aria-expanded={isOpen}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-xs font-semibold text-zinc-900 dark:text-zinc-100 cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <span className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] font-mono text-[10px] font-medium text-[#0F4C81] dark:text-blue-300 shrink-0">
                              {faq.category}
                            </span>
                            <span>{faq.question}</span>
                          </span>
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                          )}
                        </button>
                        {isOpen && (
                          <div className="px-3.5 py-3 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                            {faq.answer}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Consistent Status Bar Footer */}
      <footer className="min-h-7 py-1 pb-safe px-3 border-t border-[#DCDCDC] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0">
        <span>
          Guide &amp; Reference · {GUIDE_MODULES.length} Modules · {GUIDE_FILE_TYPES.length} File Types ·{' '}
          {GUIDE_MARC_TAGS.length} MARC21 Tags · {GUIDE_FAQS.length} FAQs
        </span>
        <span className="hidden sm:inline">
          Max {limits.maxFileSizeMb} MB / file · {limits.maxRecords.toLocaleString()} records · {limits.maxXlsxRecords.toLocaleString()} .xlsx
        </span>
      </footer>
    </div>
  );
}
