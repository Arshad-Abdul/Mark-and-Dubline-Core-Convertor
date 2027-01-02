import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Binary,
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
  SlidersHorizontal,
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
import {
  LDR_BIB_LEVEL_OPTIONS,
  LDR_CATALOGING_FORM_OPTIONS,
  LDR_ENCODING_LEVEL_OPTIONS,
  LDR_ENCODING_OPTIONS,
  LDR_MATERIAL_PRESETS,
  LDR_RECORD_STATUS_OPTIONS,
  LDR_TYPE_OPTIONS,
} from '../constants/marcLeader';
import {
  MARC_008_CONFERENCE_OPTIONS,
  MARC_008_EXAMPLES,
  MARC_008_FORM_OPTIONS,
  MARC_008_LITERARY_FORM_OPTIONS,
  MARC_008_NATURE_OPTIONS,
  MARC_008_POSITIONS_DOC,
  MARC_008_PUB_STATUS_OPTIONS,
  MARC_008_SOURCE_OPTIONS,
  MARC_COUNTRY_OPTIONS,
  MARC_LANGUAGE_OPTIONS,
} from '../constants/marc008';
import type { AppMode, ServerLimits } from '../types';
import { copyToClipboard } from '../utils';
import MarcSyntaxBlock from './MarcSyntaxBlock';

type GuideSectionId =
  | 'overview'
  | 'modules'
  | 'koha'
  | 'dspace'
  | 'marcFormats'
  | 'ldrGuide'
  | 'f008Guide'
  | 'tags'
  | 'faqs';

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
    id: 'ldrGuide',
    label: 'Leader (=LDR) Detailed Guide',
    shortLabel: 'Leader (=LDR)',
    description: 'All 24 positions, nam vs nmm, 00520 vs 00000, UTF-8, RDA & 15 presets',
  },
  {
    id: 'f008Guide',
    label: '008 Fixed Field Guide',
    shortLabel: '008 Field',
    description: 'All 40 positions, Koha facets, country & language codes & examples',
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
  const [openLdrGuide, setOpenLdrGuide] = useState(false);
  const [openLdrAccIds, setOpenLdrAccIds] = useState<Set<string>>(() => new Set());
  const [open008AccIds, setOpen008AccIds] = useState<Set<string>>(() => new Set());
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

  const filteredLdrPresets = useMemo(() => {
    if (!q) return LDR_MATERIAL_PRESETS;
    return LDR_MATERIAL_PRESETS.filter(
      (p) =>
        `${p.typeCode}${p.bibLevel}`.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q) ||
        p.shortLabel.toLowerCase().includes(q) ||
        p.template.toLowerCase().includes(q) ||
        p.useCase.toLowerCase().includes(q),
    );
  }, [q]);

  const ldrAccMatches = useMemo(() => {
    if (!q) {
      return { compare: true, positions: true, presets: true, codes: true, howto: true };
    }
    const has = (text: string) => text.toLowerCase().includes(q);
    return {
      compare: has('leader ldr 00520 00000 nam nmm cam marc-8 utf-8 rda ebook computer file 4500 2200181'),
      positions: has('leader ldr positions 00 04 05 06 07 08 09 10 11 12 16 17 18 19 20 23 record length status type bibliographic level character coding encoding isbd rda entry map 4500'),
      presets: filteredLdrPresets.length > 0 || has('leader ldr preset material'),
      codes:
        [
          ...LDR_RECORD_STATUS_OPTIONS,
          ...LDR_ENCODING_OPTIONS,
          ...LDR_TYPE_OPTIONS,
          ...LDR_BIB_LEVEL_OPTIONS,
          ...LDR_ENCODING_LEVEL_OPTIONS,
          ...LDR_CATALOGING_FORM_OPTIONS,
        ].some((o) => has(o.code) || has(o.label) || has(o.note || '')) || has('leader ldr code'),
      howto: has('leader ldr edit bulk batch tools breaker excel csv preset apply all marc-8 nmm nam'),
    };
  }, [filteredLdrPresets.length, q]);

  const filtered008Positions = useMemo(() => {
    if (!q) return MARC_008_POSITIONS_DOC;
    return MARC_008_POSITIONS_DOC.filter(
      (r) =>
        r.pos.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.meaning.toLowerCase().includes(q) ||
        r.kohaImpact.toLowerCase().includes(q),
    );
  }, [q]);

  const filtered008Examples = useMemo(() => {
    if (!q) return MARC_008_EXAMPLES;
    return MARC_008_EXAMPLES.filter(
      (ex) =>
        ex.label.toLowerCase().includes(q) ||
        ex.ldr.toLowerCase().includes(q) ||
        ex.value008.toLowerCase().includes(q) ||
        ex.explanation.toLowerCase().includes(q),
    );
  }, [q]);

  const f008AccMatches = useMemo(() => {
    if (!q) {
      return { positions: true, examples: true, statusForm: true, countryLang: true, flagsHowto: true };
    }
    const has = (text: string) => text.toLowerCase().includes(q);
    return {
      positions: filtered008Positions.length > 0 || has('008 fixed field koha facet'),
      examples: filtered008Examples.length > 0 || has('008 example print ebook hindi thesis journal'),
      statusForm:
        [...MARC_008_PUB_STATUS_OPTIONS, ...MARC_008_FORM_OPTIONS].some(
          (o) => has(o.code) || has(o.label) || has(o.note || ''),
        ) || has('008 pub status form online print'),
      countryLang:
        [...MARC_COUNTRY_OPTIONS, ...MARC_LANGUAGE_OPTIONS].some(
          (o) => has(o.code) || has(o.label) || has(o.note || ''),
        ) || has('008 country language india eng hin'),
      flagsHowto:
        [
          ...MARC_008_NATURE_OPTIONS,
          ...MARC_008_CONFERENCE_OPTIONS,
          ...MARC_008_LITERARY_FORM_OPTIONS,
          ...MARC_008_SOURCE_OPTIONS,
        ].some((o) => has(o.code) || has(o.label)) ||
        has('008 thesis conference fiction literary bulk batch tools auto-fill'),
    };
  }, [filtered008Examples.length, filtered008Positions.length, q]);

  const ldrMatchedSections = Object.values(ldrAccMatches).filter(Boolean).length;
  const f008MatchedSections = Object.values(f008AccMatches).filter(Boolean).length;

  const sectionCounts: Record<GuideSectionId, number> = {
    overview: filteredWorkflows.length,
    modules: filteredModules.length,
    koha: filteredKoha.length,
    dspace: filteredDspace.length,
    marcFormats: filteredMarcRules.length + filteredFormats.length + filteredFiles.length,
    ldrGuide: q ? ldrMatchedSections : LDR_MATERIAL_PRESETS.length,
    f008Guide: q ? f008MatchedSections : MARC_008_POSITIONS_DOC.length,
    tags: filteredTags.length,
    faqs: filteredFaqs.length,
  };

  const sectionIcon = (id: GuideSectionId) => {
    if (id === 'overview') return <Compass className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'modules') return <Layers className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'koha') return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'dspace') return <Server className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'marcFormats') return <FileCode2 className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'ldrGuide') return <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'f008Guide') return <Binary className="h-3.5 w-3.5 shrink-0" />;
    if (id === 'tags') return <Tag className="h-3.5 w-3.5 shrink-0" />;
    return <HelpCircle className="h-3.5 w-3.5 shrink-0" />;
  };

  const renderChecklistAccordions = (
    items: GuideChecklistItem[],
    openSet: Set<string>,
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    prefix: string,
  ) => (
    <div className="flex flex-col gap-3">
      {items.length === 0 ? (
        <p className="p-6 text-center text-xs text-zinc-500">
          No items matched your search. Clear the search box above to view all topics.
        </p>
      ) : (
        items.map((item) => {
        const isOpen = openSet.has(item.id) || Boolean(q);
        return (
          <div
            key={item.id}
            className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => toggleSet(setter, item.id)}
              aria-expanded={isOpen}
              className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                    {item.title}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] font-mono text-[11px] text-[#0F4C81] dark:text-blue-300">
                    {item.badge}
                  </span>
                </div>
                <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  {item.summary}
                </p>
              </div>
              {isOpen ? (
                <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
              ) : (
                <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
              )}
            </button>

            {isOpen && (
              <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-4 text-[13px] sm:text-sm">
                <ul className="list-disc pl-5 space-y-2 text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  {item.points.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>

                {item.exampleCode && (
                  <div className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-hidden">
                    <div className="px-3.5 py-2 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                        {item.exampleLabel || 'Example'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(`${prefix}-${item.id}`, item.exampleCode!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
                      >
                        {copiedKey === `${prefix}-${item.id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedKey === `${prefix}-${item.id}` ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <div className="p-3.5 overflow-x-auto bg-white dark:bg-[#141619]">
                      {item.isMarcExample ? (
                        <MarcSyntaxBlock text={item.exampleCode} />
                      ) : (
                        <pre className="font-mono text-xs text-zinc-800 dark:text-zinc-200 whitespace-pre leading-relaxed">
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
      })
      )}
    </div>
  );

  return (
    <div className="min-h-full lg:h-full flex flex-col bg-white dark:bg-[#141619]">
      {/* Top Guide Command Toolbar */}
      <div className="px-4 py-2.5 border-b border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="inline-flex items-center gap-2 text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
            <BookOpen className="h-4 w-4 text-[#0F4C81] dark:text-blue-400 shrink-0" />
            <span>User Guide &amp; MARC21 Reference</span>
          </div>

          {/* Mobile/Tablet Section Dropdown */}
          <select
            aria-label="Jump to guide section"
            value={activeSection}
            onChange={(e) => setActiveSection(e.target.value as GuideSectionId)}
            className="lg:hidden rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100"
          >
            {SECTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} ({sectionCounts[s.id]})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          {/* Global Search across Guide */}
          <div className="relative flex-1 sm:flex-initial sm:w-80">
            <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Search Koha, DSpace, tag 245, 952, .mrc…"
              aria-label="Search guide"
              className="w-full pl-8 pr-7 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            />
            {globalQuery && (
              <button
                type="button"
                aria-label="Clear guide search"
                onClick={() => setGlobalQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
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
            className="rounded border border-[#0F4C81]/50 dark:border-blue-500/50 bg-[#EEF4FA] dark:bg-[#182536] px-3 py-1.5 text-xs font-medium text-[#0F4C81] dark:text-blue-300 cursor-pointer"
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

      {/* Main 2-Pane Guide Layout (Clean Rail + Spacious 100% Width Content) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Left Navigation Rail — Desktop only (mobile/tablet uses the section dropdown above) */}
        <aside className="hidden lg:flex lg:w-64 shrink-0 border-r border-[#D8D8D8] dark:border-[#262B33] bg-[#F7F7F7] dark:bg-[#181B20] overflow-y-auto flex-col justify-between">
          <nav
            aria-label="Guide sections"
            className="flex flex-col gap-1 p-3"
          >
            {SECTIONS.map((sec) => {
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  title={sec.description}
                  onClick={() => setActiveSection(sec.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-left transition-colors cursor-pointer w-full border ${
                    active
                      ? 'bg-[#E8EEF5] dark:bg-[#1E293B] border-[#0F4C81]/40 dark:border-blue-500/40 text-[#0F4C81] dark:text-blue-200 font-semibold'
                      : 'bg-transparent border-transparent text-zinc-700 dark:text-zinc-300 hover:bg-[#ECECEC] dark:hover:bg-[#1E222A]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="shrink-0">{sectionIcon(sec.id)}</span>
                    <span className="text-[13px] leading-snug">{sec.label}</span>
                  </div>
                  <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 shrink-0 tabular-nums">
                    {sectionCounts[sec.id]}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Desktop Quick Server Limits Card */}
          <div className="m-3 p-3.5 rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-white dark:bg-[#141619] text-xs space-y-1.5">
            <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5" />
              <span>Active Server Limits</span>
            </div>
            <div className="font-mono text-[13px] text-zinc-700 dark:text-zinc-300 space-y-1 leading-snug">
              <div>Max File: {limits.maxFileSizeMb} MB</div>
              <div>Max Records: {limits.maxRecords.toLocaleString()}</div>
              <div>Max .xlsx: {limits.maxXlsxRecords.toLocaleString()} rows</div>
              <div>Batch Merge: {limits.maxBatchFiles} files ({limits.maxBatchTotalMb} MB)</div>
            </div>
          </div>
        </aside>

        {/* Right Full-Width (100%) Scrollable Documentation Content with Generous Whitespace */}
        <div className="flex-1 min-w-0 lg:overflow-y-auto p-5 sm:p-8">
          <div className="w-full flex flex-col gap-6">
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
                  <button type="button" onClick={() => setActiveSection('ldrGuide')} className="underline text-[#0F4C81] dark:text-blue-300 cursor-pointer">
                    {ldrMatchedSections} LDR
                  </button>
                  {' · '}
                  <button type="button" onClick={() => setActiveSection('f008Guide')} className="underline text-[#0F4C81] dark:text-blue-300 cursor-pointer">
                    {f008MatchedSections} 008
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
                <div className="pb-4 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                    Quick Start — Which Module &amp; Format Should I Use?
                  </h1>
                  <p className="text-[13px] sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1.5 leading-relaxed">
                    Pick the right workspace for your file, check the recommended bulk-upload format for Koha and DSpace, or expand a step-by-step recipe below.
                  </p>
                </div>

                {/* Best Format for Bulk Upload: Koha vs DSpace vs Excel */}
                <div className="flex flex-col gap-3">
                  <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                    Recommended Format for Bulk Upload (Koha vs DSpace vs Excel)
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
                    {BULK_UPLOAD_RECOMMENDATIONS.map((rec) => (
                      <div
                        key={rec.platform}
                        className="p-4 rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] flex flex-col gap-2.5"
                      >
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {rec.platform}
                        </div>
                        <div className="px-2 py-1 rounded bg-[#E8EEF5] dark:bg-[#1E293B] border border-[#0F4C81]/30 dark:border-blue-500/35 font-mono text-[11px] font-semibold text-[#0F4C81] dark:text-blue-300">
                          Best: {rec.bestFormat}
                        </div>
                        <p className="text-[13px] text-zinc-700 dark:text-zinc-300 leading-relaxed">
                          <strong>Also:</strong> {rec.secondary}
                        </p>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                          <strong>Key Rule:</strong> {rec.keyRule}
                        </p>
                        <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded px-2 py-1 mt-auto">
                          {rec.avoid}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Module Decision Table */}
                <div className="flex flex-col gap-3">
                  <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                    Which Module Should I Open?
                  </h2>
                  <div className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-x-auto">
                    <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
                      <thead className="bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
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
                            <td className="py-2.5 px-3 font-mono text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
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
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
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
                        className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenWorkflowIds, wf.id)}
                          aria-expanded={open}
                          className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {wf.title}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] font-mono text-[11px] text-[#0F4C81] dark:text-blue-300">
                                {wf.badge}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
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
                          <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-3 text-[13px] sm:text-sm">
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
                <div className="flex flex-wrap items-end justify-between gap-2 pb-4 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                      How to Use Every Module ({filteredModules.length})
                    </h1>
                    <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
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
                      className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden"
                    >
                      <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]">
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
                            <div className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                              {mod.name}
                            </div>
                            <div className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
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
                        <div className="p-4 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-4 text-[13px] sm:text-sm">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="p-2.5 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F9FA] dark:bg-[#181B20]">
                              <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 mb-1">
                                Accepted Inputs
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {mod.inputs.map((inp) => (
                                  <span
                                    key={inp}
                                    className="px-1.5 py-0.5 rounded bg-white dark:bg-[#141619] border border-[#D8D8D8] dark:border-[#323842] font-mono text-[11px] text-zinc-800 dark:text-zinc-200"
                                  >
                                    {inp}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div className="p-2.5 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F9FA] dark:bg-[#181B20]">
                              <div className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 mb-1">
                                Output Formats
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {mod.outputs.map((out) => (
                                  <span
                                    key={out}
                                    className="px-1.5 py-0.5 rounded bg-[#EEF4FA] dark:bg-[#182536] border border-[#0F4C81]/30 dark:border-blue-500/35 font-mono text-[11px] text-[#0F4C81] dark:text-blue-200"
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
                                  className="p-2.5 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20]"
                                >
                                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                                    {feat.title}
                                  </div>
                                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-snug">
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
                {filteredModules.length === 0 && (
                  <p className="p-6 text-center text-xs text-zinc-500">
                    No modules matched &ldquo;{globalQuery}&rdquo;. Clear the search box above to view all 5 modules.
                  </p>
                )}
              </>
            )}

            {/* SECTION 3: IMPORTANT FOR KOHA */}
            {activeSection === 'koha' && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2 pb-4 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                      Important for Koha ILS ({filteredKoha.length})
                    </h1>
                    <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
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
                <div className="flex flex-wrap items-end justify-between gap-2 pb-4 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                      Important for DSpace Repository ({filteredDspace.length})
                    </h1>
                    <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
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
                <div className="flex flex-wrap items-end justify-between gap-2 pb-4 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                      Important for MARC21 &amp; All File Formats
                    </h1>
                    <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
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
                <div className="flex flex-col gap-3">
                  <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                    Key MARC21 &amp; Conversion Rules ({filteredMarcRules.length})
                  </h2>
                  {renderChecklistAccordions(filteredMarcRules, openMarcRuleIds, setOpenMarcRuleIds, 'marcr')}
                </div>

                {/* Part B: Metadata Format Standards */}
                <div className="flex flex-col gap-3">
                  <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                    Metadata Standards &amp; Encodings ({filteredFormats.length})
                  </h2>
                  {filteredFormats.map((fmt) => {
                    const isOpen = openFormatIds.has(fmt.id) || Boolean(q);
                    return (
                      <div
                        key={fmt.id}
                        className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenFormatIds, fmt.id)}
                          aria-expanded={isOpen}
                          className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                {fmt.name}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-white dark:bg-[#141619] border border-[#D8D8D8] dark:border-[#323842] font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                                {fmt.standard}
                              </span>
                            </div>
                            <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">{fmt.summary}</p>
                          </div>
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                          )}
                        </button>

                        {isOpen && (
                          <div className="p-4 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-4 text-[13px] sm:text-sm">
                            <ul className="list-disc pl-5 space-y-1.5 text-zinc-700 dark:text-zinc-300 leading-relaxed">
                              {fmt.structurePoints.map((pt, i) => (
                                <li key={i}>{pt}</li>
                              ))}
                            </ul>

                            <div className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-hidden">
                              <div className="px-3 py-1.5 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                                  {fmt.exampleLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(`fmt-${fmt.id}`, fmt.exampleCode)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-700 dark:text-zinc-300 cursor-pointer"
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

                {/* Part B2: MARC21 Leader (=LDR) Format Reference & All 15 Material Presets (Collapsed by default) */}
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpenLdrGuide((v) => !v)}
                    aria-expanded={openLdrGuide || Boolean(q && /ldr|leader|nam|nmm|4500/i.test(q))}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          MARC21 Leader (=LDR) Formats &amp; All {LDR_MATERIAL_PRESETS.length} Material Types
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] font-mono text-[11px] text-[#0F4C81] dark:text-blue-300">
                          nam vs nmm · 00520 vs 00000 · UTF-8 &amp; RDA
                        </span>
                      </div>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed mt-0.5">
                        Understand every position in the 24-character Leader (record length, books/eBooks vs datasets, UTF-8 pos 09, RDA pos 18) and copy any material preset.
                      </p>
                    </div>
                    {openLdrGuide || Boolean(q && /ldr|leader|nam|nmm|4500/i.test(q)) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>

                  {(openLdrGuide || Boolean(q && /ldr|leader|nam|nmm|4500/i.test(q))) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-4 text-[13px] sm:text-sm">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                        <div className="p-2.5 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] space-y-1">
                          <div className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                            00520…2200181 vs 00000…2200000
                          </div>
                          <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                            Binary <code className="font-mono">.mrc</code> stores real byte length (<code className="font-mono">00520</code>) and base address (<code className="font-mono">00181</code>). Text <code className="font-mono">.mrk</code> uses <code className="font-mono">00000</code> placeholders — exact byte counts are automatically recalculated whenever you export <code className="font-mono">.mrc</code>.
                          </p>
                        </div>
                        <div className="p-2.5 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] space-y-1">
                          <div className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                            nam (Books/eBooks) vs nmm (Datasets/Software)
                          </div>
                          <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                            Under modern RDA, both printed books <strong>and textual eBooks (PDF/EPUB)</strong> use <code className="font-mono">nam</code> (Type <code className="font-mono">a</code> + Monograph <code className="font-mono">m</code>). Reserve <code className="font-mono">nmm</code> for software, research datasets, GIS data, or interactive multimedia.
                          </p>
                        </div>
                        <div className="p-2.5 rounded border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/25 space-y-1">
                          <div className="font-mono font-semibold text-amber-900 dark:text-amber-200">
                            Pos 09: Blank (MARC-8) vs &lsquo;a&rsquo; (UTF-8)
                          </div>
                          <p className="text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                            A space at position 09 (<code className="font-mono">nam  22</code>) means legacy MARC-8. Koha requires <code className="font-mono">a</code> (<code className="font-mono">nam a22</code>) for UTF-8 Unicode so Hindi/Devanagari and European accents stay intact.
                          </p>
                        </div>
                        <div className="p-2.5 rounded border border-[#0F4C81]/25 dark:border-blue-500/30 bg-[#F4F8FC] dark:bg-[#131C28] space-y-1">
                          <div className="font-mono font-semibold text-[#0F4C81] dark:text-blue-200">
                            Pos 18: Blank / &lsquo;a&rsquo; (AACR2) vs &lsquo;i&rsquo; (RDA)
                          </div>
                          <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                            Modern RDA records (with <code className="font-mono">040$e rda</code> and <code className="font-mono">336/337/338</code>) use <code className="font-mono">i</code> at position 18 (<code className="font-mono">… i 4500</code>). Use Breaker&rsquo;s <strong>LDR Helper</strong> to switch presets in 1 click!
                          </p>
                        </div>
                      </div>

                      <div className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-x-auto">
                        <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
                          <thead className="bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
                            <tr>
                              <th className="py-2.5 px-3.5 font-mono w-16">06+07</th>
                              <th className="py-2.5 px-3.5">Material Type</th>
                              <th className="py-2.5 px-3.5 font-mono">Modern UTF-8 + RDA Leader</th>
                              <th className="py-2.5 px-3.5">Library Use Case</th>
                              <th className="py-2.5 px-3.5 text-right w-16">Copy</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#232830]">
                            {LDR_MATERIAL_PRESETS.map((p) => (
                              <tr key={p.id} className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]">
                                <td className="py-2.5 px-3.5 font-mono font-semibold text-[#0F4C81] dark:text-blue-300">
                                  {p.typeCode}
                                  {p.bibLevel}
                                </td>
                                <td className="py-2.5 px-3.5 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                                  {p.label}
                                </td>
                                <td className="py-2.5 px-3.5 font-mono text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                                  {p.template}
                                </td>
                                <td className="py-2.5 px-3.5 text-zinc-600 dark:text-zinc-400">
                                  {p.useCase}
                                </td>
                                <td className="py-2.5 px-3.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(`ldr-fmt-${p.id}`, `=LDR  ${p.template}`)}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer"
                                  >
                                    {copiedKey === `ldr-fmt-${p.id}` ? (
                                      <Check className="h-2.5 w-2.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-2.5 w-2.5" />
                                    )}
                                    <span>{copiedKey === `ldr-fmt-${p.id}` ? 'Done' : 'Copy'}</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>

                {/* Part C: All Supported File Types */}
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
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
                      className="rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="ALL">All Categories ({GUIDE_FILE_TYPES.length})</option>
                      <option value="MARC">MARC Files (.mrc, .mrk, .xml)</option>
                      <option value="Spreadsheet">Spreadsheets (.csv, .xlsx, .xls, .tsv)</option>
                      <option value="Citation">Citation Files (.bib, .ris)</option>
                      <option value="Archive">Archives (.zip)</option>
                    </select>
                  </div>

                  <div className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-x-auto">
                    <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
                      <thead className="bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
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
                            <td className="py-2 px-3 font-mono text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">{f.nature}</td>
                            <td className="py-2 px-3">
                              <span className="px-1.5 py-0.5 rounded bg-[#EEF4FA] dark:bg-[#182536] font-mono text-[11px] text-[#0F4C81] dark:text-blue-300 whitespace-nowrap">
                                {f.direction}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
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
                        className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenFileExts, f.ext)}
                          aria-expanded={isOpen}
                          className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-[#0F4C81] dark:bg-blue-600 text-white font-mono text-[11px] font-semibold">
                              {f.ext}
                            </span>
                            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {f.name}
                            </span>
                            <span className="font-mono text-[11px] text-zinc-500">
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
                          <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] text-xs space-y-2">
                            <p className="text-zinc-700 dark:text-zinc-300">{f.description}</p>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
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

            {/* SECTION 6A: DEDICATED LEADER (=LDR) DETAILED GUIDE */}
            {activeSection === 'ldrGuide' && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2 pb-4 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                      MARC21 Leader (=LDR) — Complete 24-Character Guide
                    </h1>
                    <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                      Everything about the mandatory 24-character record header: byte offsets (00520 vs 00000), material types (nam vs nmm), UTF-8 pos 09, RDA pos 18, and all 15 library presets.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenLdrAccIds(new Set(['compare', 'positions', 'presets', 'codes', 'howto']))
                      }
                      className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Expand all
                    </button>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <button
                      type="button"
                      onClick={() => setOpenLdrAccIds(new Set())}
                      className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      Collapse all
                    </button>
                  </div>
                </div>

                {/* Visual 24-Character Ruler Map */}
                <div className="p-4 sm:p-5 rounded-md border border-[#0F4C81]/30 dark:border-blue-500/35 bg-[#F4F8FC] dark:bg-[#131C28] flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0F4C81] dark:text-blue-300">
                      Visual 24-Character Leader Map (0-Indexed Positions 00–23)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('ldr-ruler', '=LDR  00000nam a2200000 i 4500')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                    >
                      {copiedKey === 'ldr-ruler' ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === 'ldr-ruler' ? 'Copied' : 'Copy Recommended Book/eBook LDR'}</span>
                    </button>
                  </div>
                  <div className="overflow-x-auto pb-1">
                    <div className="inline-flex items-stretch gap-1 font-mono text-[11px] min-w-[660px]">
                      {[
                        { pos: '00–04', val: '00520', label: 'Rec Length', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '05', val: 'n', label: 'Status', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '06', val: 'a', label: 'Type', cls: 'bg-blue-100/80 dark:bg-blue-950/60 border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-200' },
                        { pos: '07', val: 'm', label: 'Bib Lvl', cls: 'bg-blue-100/80 dark:bg-blue-950/60 border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-200' },
                        { pos: '08', val: '␣', label: 'Ctrl', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '09', val: 'a', label: 'UTF-8', cls: 'bg-emerald-100/80 dark:bg-emerald-950/60 border-emerald-600 text-emerald-900 dark:text-emerald-200' },
                        { pos: '10–11', val: '22', label: 'Fixed', cls: 'bg-zinc-100 dark:bg-[#181B20] border-[#CECECE] dark:border-[#323842] text-zinc-500' },
                        { pos: '12–16', val: '00181', label: 'Base Addr', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '17', val: '␣', label: 'Enc Lvl', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '18', val: 'i', label: 'RDA/ISBD', cls: 'bg-indigo-100/80 dark:bg-indigo-950/60 border-indigo-500 text-indigo-900 dark:text-indigo-200' },
                        { pos: '19', val: '␣', label: 'Multi', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '20–23', val: '4500', label: 'Entry Map', cls: 'bg-zinc-100 dark:bg-[#181B20] border-[#CECECE] dark:border-[#323842] text-zinc-500' },
                      ].map((seg) => (
                        <div
                          key={seg.pos}
                          className={`px-2.5 py-2 rounded border text-center flex flex-col items-center ${seg.cls}`}
                        >
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{seg.pos}</span>
                          <span className="text-sm font-bold leading-tight mt-0.5">{seg.val}</span>
                          <span className="font-sans text-[11px] mt-0.5 whitespace-nowrap">{seg.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Highlighted positions are the ones librarians check most: <strong>06+07</strong> (Material Type &amp; Level), <strong>09</strong> (<code className="font-mono">a</code> = UTF-8 required by Koha), and <strong>18</strong> (<code className="font-mono">i</code> = Modern RDA).
                  </p>
                </div>

                {/* Accordion 1: Real Side-by-Side Comparison (00520 vs 00000, nam vs nmm, MARC-8 vs UTF-8) */}
                {ldrAccMatches.compare && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpenLdrAccIds, 'compare')}
                    aria-expanded={openLdrAccIds.has('compare') || Boolean(q && ldrAccMatches.compare)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        1. Real Leader Comparison: 00520 vs 00000 · nam vs nmm · Blank vs &lsquo;a&rsquo; · Blank vs &lsquo;i&rsquo;
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        Why different MARC files show 00520nam, 00520nmm, 00000nam a…i, or 00000nmm a…i — and which one to pick.
                      </p>
                    </div>
                    {openLdrAccIds.has('compare') || Boolean(q && ldrAccMatches.compare) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(openLdrAccIds.has('compare') || Boolean(q && ldrAccMatches.compare)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-4 text-[13px] sm:text-sm">
                      <div className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-x-auto">
                        <table className="w-full min-w-[660px] border-collapse text-left text-[13px]">
                          <thead className="bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
                            <tr>
                              <th className="py-2.5 px-3.5 font-mono">Leader String (24 chars)</th>
                              <th className="py-2.5 px-3.5">Key Flags</th>
                              <th className="py-2.5 px-3.5">Real Meaning &amp; Recommendation</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#232830]">
                            <tr>
                              <td className="py-2.5 px-3.5 font-mono whitespace-pre">00520nam  2200181   4500</td>
                              <td className="py-2.5 px-3.5 font-mono text-amber-700 dark:text-amber-300 whitespace-nowrap">Book · MARC-8 · Non-ISBD</td>
                              <td className="py-2.5 px-3.5 text-zinc-700 dark:text-zinc-300">
                                Came from an older binary <code className="font-mono">.mrc</code> (520 bytes, base 181). Pos 09 is blank (legacy MARC-8) — upgrade pos 09 to <code className="font-mono">a</code> before Koha import!
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3.5 font-mono whitespace-pre">00520nmm  2200181   4500</td>
                              <td className="py-2.5 px-3.5 font-mono text-amber-700 dark:text-amber-300 whitespace-nowrap">Computer File · MARC-8</td>
                              <td className="py-2.5 px-3.5 text-zinc-700 dark:text-zinc-300">
                                Legacy <code className="font-mono">.mrc</code> tagged as Computer File (<code className="font-mono">m</code>). Use only for software/datasets — if it is a textual eBook (PDF/EPUB), change <code className="font-mono">nmm → nam</code> in Batch Tools!
                              </td>
                            </tr>
                            <tr className="bg-emerald-50/50 dark:bg-emerald-950/20">
                              <td className="py-2.5 px-3.5 font-mono font-semibold text-emerald-900 dark:text-emerald-200 whitespace-pre">00000nam a2200000 i 4500</td>
                              <td className="py-2.5 px-3.5 font-mono text-emerald-700 dark:text-emerald-300 whitespace-nowrap">Book/eBook · UTF-8 · RDA</td>
                              <td className="py-2.5 px-3.5 text-zinc-800 dark:text-zinc-200">
                                <strong>BEST STANDARD for 90% of library print books &amp; eBooks!</strong> <code className="font-mono">00000</code> placeholders auto-compute into exact byte lengths when exported to <code className="font-mono">.mrc</code>.
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3.5 font-mono whitespace-pre">00000nmm a2200000 i 4500</td>
                              <td className="py-2.5 px-3.5 font-mono text-[#0F4C81] dark:text-blue-300 whitespace-nowrap">Dataset/Software · UTF-8 · RDA</td>
                              <td className="py-2.5 px-3.5 text-zinc-700 dark:text-zinc-300">
                                Modern UTF-8 + RDA leader for research datasets, software programs, GIS files, CD-ROMs, and interactive multimedia.
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3.5 font-mono whitespace-pre">00520cam a2200181 i 4500</td>
                              <td className="py-2.5 px-3.5 font-mono text-[#0F4C81] dark:text-blue-300 whitespace-nowrap">Revised Book · UTF-8 · RDA</td>
                              <td className="py-2.5 px-3.5 text-zinc-700 dark:text-zinc-300">
                                Very common in WorldCat &amp; Library of Congress: <code className="font-mono">c</code> at pos 05 means Corrected/Revised record.
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <div className="p-2.5 rounded border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/25 text-[11px] text-amber-900 dark:text-amber-200">
                        <strong>Important RDA Rule for eBooks:</strong> Always use <code className="font-mono">nam</code> (Language material) for textual eBooks (OUP, Springer, CUP, Wiley PDF/EPUB), NOT <code className="font-mono">nmm</code>. Online format is indicated via <code className="font-mono">006 m</code>, <code className="font-mono">007 cr</code>, <code className="font-mono">008 pos 23 = o</code>, and RDA <code className="font-mono">337/338</code>!
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Accordion 2: Complete 24-Char Position Reference */}
                {ldrAccMatches.positions && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpenLdrAccIds, 'positions')}
                    aria-expanded={openLdrAccIds.has('positions') || Boolean(q && ldrAccMatches.positions)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        2. Every Character Position Explained (Positions 00 through 23)
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        Complete ISO 2709 / Library of Congress specification for all 24 Leader bytes.
                      </p>
                    </div>
                    {openLdrAccIds.has('positions') || Boolean(q && ldrAccMatches.positions) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(openLdrAccIds.has('positions') || Boolean(q && ldrAccMatches.positions)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619]">
                      <div className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-x-auto">
                        <table className="w-full min-w-[580px] border-collapse text-left text-[13px]">
                          <thead className="bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
                            <tr>
                              <th className="py-2.5 px-3.5 font-mono w-20">Pos</th>
                              <th className="py-2.5 px-3.5 w-44">Element Name</th>
                              <th className="py-2.5 px-3.5">Allowed Values &amp; Practical Meaning</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#232830]">
                            {[
                              ['00–04', 'Record Length', '5-digit byte length of the full ISO 2709 binary record (e.g. 00520). In .mrk text files, 00000 is a placeholder automatically recalculated when exporting .mrc.'],
                              ['05', 'Record Status', 'n = New, c = Corrected/revised, d = Deleted, a = Increase in encoding level, p = Prepublication (CIP).'],
                              ['06', 'Type of Record', 'a = Language material (books & eBooks), m = Computer file/dataset, t = Thesis/manuscript, g = Video/DVD, i = Audiobook, j = Music, e = Map, k = Photo/graphic.'],
                              ['07', 'Bibliographic Level', 'm = Monograph (book/eBook), s = Serial (journal), a = Monographic component part (chapter), b = Serial component (article), i = Integrating (website/DB), c = Collection.'],
                              ['08', 'Type of Control', 'Blank = No specified control (standard); a = Archival control.'],
                              ['09', 'Character Coding Scheme', 'a = UCS/Unicode (UTF-8) — MANDATORY for Koha & modern ILS! Blank = Legacy MARC-8 (breaks non-ASCII accents).'],
                              ['10', 'Indicator Count', 'Always fixed as 2 in MARC21.'],
                              ['11', 'Subfield Code Count', 'Always fixed as 2 in MARC21 ($ + 1-char code).'],
                              ['12–16', 'Base Address of Data', '5-digit byte offset where variable fields begin (Leader 24 + Directory + terminator). 00000 in .mrk auto-computes on .mrc export.'],
                              ['17', 'Encoding Level', 'Blank = Full cataloging, 1 = Full not examined, 4 = Core, 7 = Minimal vendor stub, 8 = Prepublication (CIP), I/K/M = OCLC levels.'],
                              ['18', 'Descriptive Cataloging Form', 'i = ISBD punctuation included (Modern RDA standard), a = AACR2 (legacy), c = ISBD punctuation omitted, blank = Non-ISBD.'],
                              ['19', 'Multipart Resource Level', 'Blank = Not specified (standard), a = Set, b = Part with independent title, c = Part with dependent title.'],
                              ['20–23', 'Entry Map', 'Always fixed as 4500 in MARC21 (4-digit field length, 5-digit starting offset, 0 implementation-defined).'],
                            ].map(([pos, name, desc]) => (
                              <tr key={pos}>
                                <td className="py-2.5 px-3.5 font-mono font-semibold text-[#0F4C81] dark:text-blue-300">{pos}</td>
                                <td className="py-2.5 px-3.5 font-medium text-zinc-900 dark:text-zinc-100">{name}</td>
                                <td className="py-2.5 px-3.5 text-zinc-700 dark:text-zinc-300">{desc}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Accordion 3: All 15 Official Material Presets */}
                {ldrAccMatches.presets && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpenLdrAccIds, 'presets')}
                    aria-expanded={openLdrAccIds.has('presets') || Boolean(q && ldrAccMatches.presets)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        3. Official MARC21 Material Presets ({filteredLdrPresets.length}{q ? ` of ${LDR_MATERIAL_PRESETS.length}` : ''} · Pos 06 + 07 · UTF-8 + RDA)
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        Ready-to-copy Leaders for Books, eBooks, Journals, Theses, Datasets, Videos, Audiobooks, Maps &amp; Archives.
                      </p>
                    </div>
                    {openLdrAccIds.has('presets') || Boolean(q && ldrAccMatches.presets) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(openLdrAccIds.has('presets') || Boolean(q && ldrAccMatches.presets)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619]">
                      <div className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-x-auto">
                        <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
                          <thead className="bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
                            <tr>
                              <th className="py-2.5 px-3.5 font-mono w-16">06+07</th>
                              <th className="py-2.5 px-3.5">Material Type</th>
                              <th className="py-2.5 px-3.5 font-mono">Modern UTF-8 + RDA Leader</th>
                              <th className="py-2.5 px-3.5">Use Case</th>
                              <th className="py-2.5 px-3.5 text-right w-16">Copy</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#232830]">
                            {(filteredLdrPresets.length > 0 ? filteredLdrPresets : LDR_MATERIAL_PRESETS).map((p) => (
                              <tr key={p.id} className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]">
                                <td className="py-2.5 px-3.5 font-mono font-semibold text-[#0F4C81] dark:text-blue-300">
                                  {p.typeCode}
                                  {p.bibLevel}
                                </td>
                                <td className="py-2.5 px-3.5 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                                  {p.label}
                                </td>
                                <td className="py-2.5 px-3.5 font-mono text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                                  {p.template}
                                </td>
                                <td className="py-2.5 px-3.5 text-zinc-600 dark:text-zinc-400">
                                  {p.useCase}
                                </td>
                                <td className="py-2.5 px-3.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(`ldr-sec-${p.id}`, `=LDR  ${p.template}`)}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer"
                                  >
                                    {copiedKey === `ldr-sec-${p.id}` ? (
                                      <Check className="h-2.5 w-2.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-2.5 w-2.5" />
                                    )}
                                    <span>{copiedKey === `ldr-sec-${p.id}` ? 'Done' : 'Copy'}</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Accordion 4: Status, Type, Level, Encoding, Rules Code Tables */}
                {ldrAccMatches.codes && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpenLdrAccIds, 'codes')}
                    aria-expanded={openLdrAccIds.has('codes') || Boolean(q && ldrAccMatches.codes)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        4. Code Tables: Pos 05 Status · Pos 06 Type · Pos 07 Level · Pos 09 · Pos 17 · Pos 18
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        Complete dropdown code reference for custom cataloging and WorldCat/OCLC record inspection.
                      </p>
                    </div>
                    {openLdrAccIds.has('codes') || Boolean(q && ldrAccMatches.codes) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(openLdrAccIds.has('codes') || Boolean(q && ldrAccMatches.codes)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                      {[
                        ['Pos 05 — Record Status', LDR_RECORD_STATUS_OPTIONS],
                        ['Pos 09 — Character Coding', LDR_ENCODING_OPTIONS],
                        ['Pos 06 — Type of Record', LDR_TYPE_OPTIONS],
                        ['Pos 07 — Bibliographic Level', LDR_BIB_LEVEL_OPTIONS],
                        ['Pos 17 — Encoding Level', LDR_ENCODING_LEVEL_OPTIONS],
                        ['Pos 18 — Descriptive Cataloging Form', LDR_CATALOGING_FORM_OPTIONS],
                      ].map(([heading, list]) => (
                        <div
                          key={heading as string}
                          className="rounded border border-[#E5E5E5] dark:border-[#262B33] overflow-hidden"
                        >
                          <div className="px-2.5 py-1.5 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] font-semibold text-zinc-800 dark:text-zinc-200">
                            {heading as string}
                          </div>
                          <ul className="divide-y divide-[#F0F0F0] dark:divide-[#22272F]">
                            {(list as typeof LDR_RECORD_STATUS_OPTIONS).map((opt) => (
                              <li key={opt.code} className="px-2.5 py-1.5">
                                <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                                  {opt.label}
                                </div>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {opt.note}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                )}

                {/* Accordion 5: How to Edit LDR in This App (Single vs Bulk vs Excel) */}
                {ldrAccMatches.howto && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpenLdrAccIds, 'howto')}
                    aria-expanded={openLdrAccIds.has('howto') || Boolean(q && ldrAccMatches.howto)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        5. How to Edit =LDR in This App (1 Record, 500+ Records in Bulk, or From Excel)
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        Never edit 500 records one-by-one — use Batch Tools or Excel Material selector.
                      </p>
                    </div>
                    {openLdrAccIds.has('howto') || Boolean(q && ldrAccMatches.howto) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(openLdrAccIds.has('howto') || Boolean(q && ldrAccMatches.howto)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] space-y-3 text-[13px] sm:text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                      <ul className="list-disc pl-5 space-y-1.5">
                        <li>
                          <strong>Single record (Breaker):</strong> Click the pill button right beside <code className="font-mono">=LDR</code> (e.g. <code className="font-mono">am · UTF-8</code> or amber <code className="font-mono">am · MARC-8!</code>) to pick a 1-click preset or adjust any position. Need that same Leader across the entire file? Click <strong>Apply this LDR to All Records →</strong> right inside the Helper!
                        </li>
                        <li>
                          <strong>Bulk all / selected / filtered records (Batch Tools):</strong> Open <strong>MARC21 Workbench → Batch Tools → Leader (LDR) &amp; 008 Batch → Leader (=LDR)</strong>. Choose <em>All records</em>, <em>Selected records</em>, <em>Only legacy MARC-8</em>, or <em>Only matching type</em> (for example, replace all <code className="font-mono">nmm</code> vendor eBooks with <code className="font-mono">nam</code> across 1,000+ records in 1 click!).
                        </li>
                        <li>
                          <strong>From spreadsheets (Excel/CSV → MARC):</strong> In the right sidebar under <em>Auto-Generate MARC Essentials</em>, choose your <strong>Material</strong> preset (Book/eBook, Journal, Thesis, Dataset, Video, etc.) before exporting.
                        </li>
                      </ul>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onNavigateModule('marc')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer"
                        >
                          <span>Open MARC21 Workbench</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateModule('delimited')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 text-[11px] font-medium hover:bg-[#EEF4FA] dark:hover:bg-[#1E293B] cursor-pointer"
                        >
                          <span>Open Excel/CSV → MARC</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                )}

                {q && ldrMatchedSections === 0 && (
                  <p className="p-6 text-center text-xs text-zinc-500">
                    No Leader (=LDR) sections matched &ldquo;{globalQuery}&rdquo;. Try &ldquo;nam&rdquo;, &ldquo;UTF-8&rdquo;, &ldquo;RDA&rdquo;, or clear search above.
                  </p>
                )}
              </>
            )}

            {/* SECTION 6B: DEDICATED 008 FIXED FIELD GUIDE */}
            {activeSection === 'f008Guide' && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2 pb-4 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                      MARC21 =008 Fixed-Length Data Elements — Complete 40-Character Guide
                    </h1>
                    <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                      Master the exact 40-character control field that drives Koha OPAC search facets: Publication Year, Language, Online/eBook vs Print, Country, Thesis &amp; Fiction flags.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setOpen008AccIds(new Set(['positions', 'examples', 'statusForm', 'countryLang', 'flagsHowto']))
                      }
                      className="text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Expand all
                    </button>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <button
                      type="button"
                      onClick={() => setOpen008AccIds(new Set())}
                      className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      Collapse all
                    </button>
                  </div>
                </div>

                {/* Visual 40-Character 008 Ruler Map */}
                <div className="p-4 sm:p-5 rounded-md border border-[#0F4C81]/30 dark:border-blue-500/35 bg-[#F4F8FC] dark:bg-[#131C28] flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0F4C81] dark:text-blue-300">
                      Visual 40-Character =008 Ruler (Books / eBooks Layout · Pos 00–39)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy('f008-ruler', '=008  261230s2025    ii      ob    001 0 eng d')
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                    >
                      {copiedKey === 'f008-ruler' ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === 'f008-ruler' ? 'Copied' : 'Copy Sample Indian eBook 008'}</span>
                    </button>
                  </div>
                  <div className="overflow-x-auto pb-1">
                    <div className="inline-flex items-stretch gap-1 font-mono text-[11px] min-w-[700px]">
                      {[
                        { pos: '00–05', val: '261230', label: 'Entered', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '06', val: 's', label: 'Status', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '07–10', val: '2025', label: 'Year (Koha)', cls: 'bg-blue-100/80 dark:bg-blue-950/60 border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-200' },
                        { pos: '11–14', val: '␣␣␣␣', label: 'Date 2', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '15–17', val: 'ii␣', label: 'Country', cls: 'bg-indigo-100/80 dark:bg-indigo-950/60 border-indigo-500 text-indigo-900 dark:text-indigo-200' },
                        { pos: '18–22', val: '␣␣␣␣␣', label: 'Ill/Aud', cls: 'bg-zinc-100 dark:bg-[#181B20] border-[#CECECE] dark:border-[#323842] text-zinc-500' },
                        { pos: '23', val: 'o', label: 'Online/Print', cls: 'bg-emerald-100/80 dark:bg-emerald-950/60 border-emerald-600 text-emerald-900 dark:text-emerald-200' },
                        { pos: '24–27', val: 'b␣␣␣', label: 'Contents', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '28–34', val: '␣001␣0␣', label: 'Conf/Idx/Fic', cls: 'bg-white dark:bg-[#1B1E23] border-[#CECECE] dark:border-[#323842]' },
                        { pos: '35–37', val: 'eng', label: 'Lang (Koha)', cls: 'bg-blue-100/80 dark:bg-blue-950/60 border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-200' },
                        { pos: '38–39', val: '␣d', label: 'Mod/Src', cls: 'bg-zinc-100 dark:bg-[#181B20] border-[#CECECE] dark:border-[#323842] text-zinc-500' },
                      ].map((seg) => (
                        <div
                          key={seg.pos}
                          className={`px-2.5 py-2 rounded border text-center flex flex-col items-center ${seg.cls}`}
                        >
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{seg.pos}</span>
                          <span className="text-sm font-bold leading-tight mt-0.5">{seg.val}</span>
                          <span className="font-sans text-[11px] mt-0.5 whitespace-nowrap">{seg.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Never add or remove spaces manually in <code className="font-mono">=008</code> — if total length shifts from <strong>40 characters</strong>, Koha reads the wrong column for Language &amp; Year! Always use Breaker&rsquo;s <strong>008 Helper</strong> or <strong>Batch Tools → Leader &amp; 008 Batch</strong>.
                  </p>
                </div>

                {/* Accordion 1: All 40 Positions Breakdown */}
                {f008AccMatches.positions && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpen008AccIds, 'positions')}
                    aria-expanded={open008AccIds.has('positions') || Boolean(q && f008AccMatches.positions)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        1. Every =008 Position Explained (Positions 00–39 &amp; Koha OPAC Impact)
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        Exact byte offsets, meanings, and how Koha search facets read each block.
                      </p>
                    </div>
                    {open008AccIds.has('positions') || Boolean(q && f008AccMatches.positions) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(open008AccIds.has('positions') || Boolean(q && f008AccMatches.positions)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619]">
                      <div className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-x-auto">
                        <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
                          <thead className="bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
                            <tr>
                              <th className="py-2.5 px-3.5 font-mono w-20">Pos</th>
                              <th className="py-2.5 px-3.5 font-mono w-12">Len</th>
                              <th className="py-2.5 px-3.5 w-44">Element</th>
                              <th className="py-2.5 px-3.5">Meaning</th>
                              <th className="py-2.5 px-3.5 w-52">Koha / ILS Impact</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#232830]">
                            {(filtered008Positions.length > 0 ? filtered008Positions : MARC_008_POSITIONS_DOC).map((row) => (
                              <tr key={row.pos}>
                                <td className="py-2.5 px-3.5 font-mono font-semibold text-[#0F4C81] dark:text-blue-300">
                                  {row.pos}
                                </td>
                                <td className="py-2.5 px-3.5 font-mono text-zinc-500">{row.length}</td>
                                <td className="py-2.5 px-3.5 font-medium text-zinc-900 dark:text-zinc-100">
                                  {row.name}
                                </td>
                                <td className="py-2.5 px-3.5 text-zinc-700 dark:text-zinc-300">
                                  {row.meaning}
                                </td>
                                <td className="py-2.5 px-3.5 text-[#0F4C81] dark:text-blue-300">
                                  {row.kohaImpact}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Accordion 2: Real-World Examples (Print, eBook, Hindi, Thesis, Serial) */}
                {f008AccMatches.examples && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpen008AccIds, 'examples')}
                    aria-expanded={open008AccIds.has('examples') || Boolean(q && f008AccMatches.examples)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        2. Real-World =LDR + =008 Examples (Print, eBook, Hindi, PhD Thesis, Journal)
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        Copy-ready 40-character templates paired with their matching Leaders.
                      </p>
                    </div>
                    {open008AccIds.has('examples') || Boolean(q && f008AccMatches.examples) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(open008AccIds.has('examples') || Boolean(q && f008AccMatches.examples)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-3 text-[13px] sm:text-sm">
                      {(filtered008Examples.length > 0 ? filtered008Examples : MARC_008_EXAMPLES).map((ex) => {
                        const snippet = `=LDR  ${ex.ldr}\n=008  ${ex.value008}`;
                        return (
                          <div
                            key={ex.id}
                            className="rounded border border-[#D8D8D8] dark:border-[#262B33] overflow-hidden"
                          >
                            <div className="px-3 py-1.5 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                                {ex.label}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(`ex008-${ex.id}`, snippet)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-600 dark:text-zinc-300 cursor-pointer"
                              >
                                {copiedKey === `ex008-${ex.id}` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>{copiedKey === `ex008-${ex.id}` ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>
                            <div className="p-2.5 bg-white dark:bg-[#141619] space-y-1.5 overflow-x-auto">
                              <MarcSyntaxBlock text={snippet} />
                              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                                {ex.explanation}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                )}

                {/* Accordion 3: Pub Status (Pos 06) & Form of Item (Pos 23) */}
                {f008AccMatches.statusForm && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpen008AccIds, 'statusForm')}
                    aria-expanded={open008AccIds.has('statusForm') || Boolean(q && f008AccMatches.statusForm)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        3. Publication Date Status (Pos 06) &amp; Print vs Online Form of Item (Pos 23)
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        When to use s, c (ongoing journal 9999), m, r, t — and o (Online eBook) vs blank (Print).
                      </p>
                    </div>
                    {open008AccIds.has('statusForm') || Boolean(q && f008AccMatches.statusForm) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(open008AccIds.has('statusForm') || Boolean(q && f008AccMatches.statusForm)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                      {[
                        ['Pos 06 — Type of Date / Publication Status', MARC_008_PUB_STATUS_OPTIONS],
                        ['Pos 23 — Form of Item (Print / Online / Media)', MARC_008_FORM_OPTIONS],
                      ].map(([heading, list]) => (
                        <div
                          key={heading as string}
                          className="rounded border border-[#E5E5E5] dark:border-[#262B33] overflow-hidden"
                        >
                          <div className="px-2.5 py-1.5 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] font-semibold text-zinc-800 dark:text-zinc-200">
                            {heading as string}
                          </div>
                          <ul className="divide-y divide-[#F0F0F0] dark:divide-[#22272F]">
                            {(list as typeof MARC_008_PUB_STATUS_OPTIONS).map((opt) => (
                              <li key={opt.code} className="px-2.5 py-1.5">
                                <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                                  {opt.label}
                                </div>
                                {opt.note && (
                                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                    {opt.note}
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                )}

                {/* Accordion 4: Indian & Global Country (15-17) + Language (35-37) Codes */}
                {f008AccMatches.countryLang && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpen008AccIds, 'countryLang')}
                    aria-expanded={open008AccIds.has('countryLang') || Boolean(q && f008AccMatches.countryLang)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        4. Indian &amp; Global MARC Country Codes (Pos 15–17) &amp; Language Codes (Pos 35–37)
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        3-character MARC codes: ii  (India), nyu, enk, gw , sz  and eng, hin, tel, tam, san, urd, ben, mar…
                      </p>
                    </div>
                    {open008AccIds.has('countryLang') || Boolean(q && f008AccMatches.countryLang) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(open008AccIds.has('countryLang') || Boolean(q && f008AccMatches.countryLang)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                      <div className="rounded border border-[#E5E5E5] dark:border-[#262B33] overflow-hidden">
                        <div className="px-2.5 py-1.5 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] font-semibold text-zinc-800 dark:text-zinc-200">
                          Pos 15–17 · Country Codes (2-letter codes end with 1 trailing space!)
                        </div>
                        <ul className="divide-y divide-[#F0F0F0] dark:divide-[#22272F] max-h-80 overflow-y-auto">
                          {MARC_COUNTRY_OPTIONS.map((opt) => (
                            <li key={opt.code} className="px-2.5 py-1.5">
                              <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                                {opt.label}
                              </div>
                              {opt.note && (
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {opt.note}
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="rounded border border-[#E5E5E5] dark:border-[#262B33] overflow-hidden">
                        <div className="px-2.5 py-1.5 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] font-semibold text-zinc-800 dark:text-zinc-200">
                          Pos 35–37 · Language Codes (ISO 639-2 · Koha Language Facet)
                        </div>
                        <ul className="divide-y divide-[#F0F0F0] dark:divide-[#22272F] max-h-80 overflow-y-auto">
                          {MARC_LANGUAGE_OPTIONS.map((opt) => (
                            <li key={opt.code} className="px-2.5 py-1.5 font-mono text-zinc-800 dark:text-zinc-200">
                              {opt.label}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Accordion 5: Books/Thesis Special Flags & How to Edit 008 in This App */}
                {f008AccMatches.flagsHowto && (
                <div className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSet(setOpen008AccIds, 'flagsHowto')}
                    aria-expanded={open008AccIds.has('flagsHowto') || Boolean(q && f008AccMatches.flagsHowto)}
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        5. Thesis / Conference / Fiction Flags (Pos 24, 29, 33, 39) &amp; Bulk Editing in This App
                      </div>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        Auto-fill 008 per record or batch-update Country, Language &amp; Online status across thousands of records.
                      </p>
                    </div>
                    {open008AccIds.has('flagsHowto') || Boolean(q && f008AccMatches.flagsHowto) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {(open008AccIds.has('flagsHowto') || Boolean(q && f008AccMatches.flagsHowto)) && (
                    <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-3 text-[11px]">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {[
                          ['Pos 24 — Nature of Contents (m = Thesis)', MARC_008_NATURE_OPTIONS],
                          ['Pos 29 — Conference & Pos 33 — Literary Form', [...MARC_008_CONFERENCE_OPTIONS, ...MARC_008_LITERARY_FORM_OPTIONS.slice(1)]],
                          ['Pos 39 — Cataloging Source', MARC_008_SOURCE_OPTIONS],
                        ].map(([heading, list]) => (
                          <div
                            key={heading as string}
                            className="rounded border border-[#E5E5E5] dark:border-[#262B33] overflow-hidden"
                          >
                            <div className="px-2.5 py-1.5 bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] font-semibold text-zinc-800 dark:text-zinc-200">
                              {heading as string}
                            </div>
                            <ul className="divide-y divide-[#F0F0F0] dark:divide-[#22272F]">
                              {(list as typeof MARC_008_NATURE_OPTIONS).map((opt, idx) => (
                                <li key={`${opt.code}-${idx}`} className="px-2.5 py-1 font-mono text-zinc-800 dark:text-zinc-200">
                                  {opt.label}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>

                      <div className="p-3 rounded border border-[#0F4C81]/25 dark:border-blue-500/30 bg-[#F4F8FC] dark:bg-[#131C28] text-xs text-zinc-700 dark:text-zinc-300 space-y-1.5">
                        <div className="font-semibold text-[#0F4C81] dark:text-blue-300">
                          How to Edit =008 Without Breaking Alignment
                        </div>
                        <ul className="list-disc pl-5 space-y-1 text-[13px]">
                          <li>
                            <strong>Single record (Breaker):</strong> Click the live pill on the <code className="font-mono">=008</code> row (e.g. <code className="font-mono">2025 · eng · Online</code>) — or click <code className="font-mono">+ 008</code> on the <code className="font-mono">=LDR</code> bar if missing — to edit dropdowns or click <strong>Auto-Fill 008 from Record</strong>.
                          </li>
                          <li>
                            <strong>Bulk update (Batch Tools):</strong> Open <strong>Batch Tools → Leader (LDR) &amp; 008 Batch → 008 Fixed Field</strong>. Choose <em>Update chosen pos</em> to safely update ONLY Country (auto-detected from <code className="font-mono">264$a</code>!), Language (e.g. <code className="font-mono">hin</code>), or Online (<code className="font-mono">o</code>) across 50,000 records without touching each book&rsquo;s publication year!
                          </li>
                          <li>
                            <strong>From Excel/CSV:</strong> Pick <strong>008 Language</strong> and <strong>008 Country</strong> (or <em>Auto from 264$a</em>) right inside <em>Excel/CSV → MARC</em>.
                          </li>
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
                )}

                {q && f008MatchedSections === 0 && (
                  <p className="p-6 text-center text-xs text-zinc-500">
                    No =008 sections matched &ldquo;{globalQuery}&rdquo;. Try &ldquo;India&rdquo;, &ldquo;hin&rdquo;, &ldquo;Online&rdquo;, or &ldquo;thesis&rdquo;.
                  </p>
                )}
              </>
            )}

            {/* SECTION 7: DETAILED MARC21 TAGS ENCYCLOPEDIA */}
            {activeSection === 'tags' && (
              <>
                <div className="pb-4 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                    Detailed MARC21 Tags, Indicators &amp; Subfields ({filteredTags.length} of {GUIDE_MARC_TAGS.length})
                  </h1>
                  <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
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
                      className="rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100"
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
                        className="w-full pl-8 pr-6 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
                      />
                      {tagSearch && (
                        <button
                          type="button"
                          onClick={() => setTagSearch('')}
                          aria-label="Clear tag filter"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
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
                      className={`px-2 py-1 rounded border font-mono text-[11px] whitespace-nowrap cursor-pointer ${
                        tagGroupFilter === g.id
                          ? 'bg-[#0F4C81] dark:bg-blue-600 text-white border-[#0F4C81] dark:border-blue-600 font-semibold'
                          : 'bg-white dark:bg-[#181B20] text-zinc-600 dark:text-zinc-400 border-[#CECECE] dark:border-[#323842] hover:border-[#0F4C81]'
                      }`}
                    >
                      {g.range}
                    </button>
                  ))}
                </div>

                {/* Tag Accordion List (Collapsed by default) */}
                <div className="flex flex-col gap-3">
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
                        className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenTagIds, t.tag)}
                          aria-expanded={isOpen}
                          className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded bg-[#1E242E] dark:bg-[#0F4C81] text-white font-mono text-xs font-semibold">
                              ={t.tag}
                            </span>
                            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {t.name}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-medium ${badgeCls}`}
                            >
                              {t.importance}
                            </span>
                            <span className="px-1.5 py-0.5 rounded border border-[#D8D8D8] dark:border-[#323842] font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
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
                          <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] flex flex-col gap-4 text-[13px] sm:text-sm">
                            <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">{t.summary}</p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                              <div className="p-2 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20]">
                                <span className="font-mono font-semibold text-zinc-600 dark:text-zinc-400">
                                  Indicator 1:{' '}
                                </span>
                                <span className="text-zinc-800 dark:text-zinc-200">{t.ind1}</span>
                              </div>
                              <div className="p-2 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20]">
                                <span className="font-mono font-semibold text-zinc-600 dark:text-zinc-400">
                                  Indicator 2:{' '}
                                </span>
                                <span className="text-zinc-800 dark:text-zinc-200">{t.ind2}</span>
                              </div>
                            </div>

                            <div className="rounded border border-[#E5E5E5] dark:border-[#262B33] overflow-x-auto">
                              <table className="w-full border-collapse text-left text-[13px]">
                                <thead className="bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] text-zinc-600 dark:text-zinc-400">
                                  <tr>
                                    <th className="py-2.5 px-3.5 font-mono w-24">Subfield / Pos</th>
                                    <th className="py-2.5 px-3.5">Meaning &amp; Cataloging Usage</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#F0F0F0] dark:divide-[#22272F]">
                                  {t.subfields.map((sf) => (
                                    <tr key={sf.code}>
                                      <td className="py-2.5 px-3.5 font-mono font-semibold text-[#B91C1C] dark:text-[#F87171] whitespace-nowrap">
                                        {sf.code.length === 1 ? `$${sf.code}` : sf.code}
                                      </td>
                                      <td className="py-2.5 px-3.5 text-zinc-700 dark:text-zinc-300">
                                        {sf.meaning}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>

                            <div className="flex items-start justify-between gap-2 p-2.5 rounded border border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F9FA] dark:bg-[#181B20] overflow-x-auto">
                              <div className="min-w-0 flex-1 overflow-x-auto">
                                <MarcSyntaxBlock text={t.example} />
                              </div>
                              <button
                                type="button"
                                onClick={() => handleCopy(`tag-${t.tag}`, t.example)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer shrink-0"
                              >
                                {copiedKey === `tag-${t.tag}` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>{copiedKey === `tag-${t.tag}` ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>

                            {t.tag === 'LDR' && (
                              <div className="rounded border border-[#E5E5E5] dark:border-[#262B33] overflow-x-auto">
                                <div className="px-2.5 py-1.5 bg-[#F4F8FC] dark:bg-[#131C28] border-b border-[#E5E5E5] dark:border-[#262B33] text-[11px] font-semibold text-[#0F4C81] dark:text-blue-300">
                                  All {LDR_MATERIAL_PRESETS.length} Official MARC21 Leader Material Templates (UTF-8 + RDA)
                                </div>
                                <table className="w-full min-w-[540px] border-collapse text-left text-[13px]">
                                  <thead className="bg-[#F5F5F5] dark:bg-[#1B1E23] border-b border-[#E5E5E5] dark:border-[#262B33] text-zinc-600 dark:text-zinc-400">
                                    <tr>
                                      <th className="py-2 px-3 font-mono w-14">06+07</th>
                                      <th className="py-2 px-3">Material</th>
                                      <th className="py-2 px-3 font-mono">Template</th>
                                      <th className="py-2 px-3">Use Case</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#F0F0F0] dark:divide-[#22272F]">
                                    {LDR_MATERIAL_PRESETS.map((p) => (
                                      <tr key={p.id}>
                                        <td className="py-2 px-3 font-mono font-semibold text-[#0F4C81] dark:text-blue-300">
                                          {p.typeCode}
                                          {p.bibLevel}
                                        </td>
                                        <td className="py-2 px-3 font-medium text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                                          {p.label}
                                        </td>
                                        <td className="py-2 px-3 font-mono text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                                          {p.template}
                                        </td>
                                        <td className="py-2 px-3 text-zinc-600 dark:text-zinc-400">
                                          {p.useCase}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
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
                <div className="flex flex-wrap items-end justify-between gap-2 pb-4 border-b border-[#E5E5E5] dark:border-[#262B33]">
                  <div>
                    <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                      Frequently Asked Questions &amp; Troubleshooting ({filteredFaqs.length})
                    </h1>
                    <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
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
                      className="rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100"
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

                <div className="flex flex-col gap-3">
                  {filteredFaqs.map((faq) => {
                    const isOpen = openFaqIds.has(faq.id) || Boolean(q);
                    return (
                      <div
                        key={faq.id}
                        className="rounded-md border border-[#D8D8D8] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#181B20]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSet(setOpenFaqIds, faq.id)}
                          aria-expanded={isOpen}
                          className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left text-xs font-semibold text-zinc-900 dark:text-zinc-100 cursor-pointer hover:bg-[#F1F3F6] dark:hover:bg-[#1E222A]"
                        >
                          <span className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] font-mono text-[11px] font-medium text-[#0F4C81] dark:text-blue-300 shrink-0">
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
                          <div className="p-4 sm:p-5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-white dark:bg-[#141619] text-[13px] sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                            {faq.answer}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {filteredFaqs.length === 0 && (
                    <p className="p-6 text-center text-xs text-zinc-500">
                      No FAQs matched your filter. Try clearing the search or switching topics above.
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Consistent Status Bar Footer */}
      <footer className="min-h-7 py-1 pb-safe px-3 border-t border-[#D8D8D8] dark:border-[#262B33] bg-[#F3F3F3] dark:bg-[#1B1E23] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0">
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
