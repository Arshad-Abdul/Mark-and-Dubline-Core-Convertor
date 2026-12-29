import { useRef, useState } from 'react';
import { Bookmark, ChevronDown, ChevronRight, Download, Trash2, Upload } from 'lucide-react';
import type { MarcOperation, TaskPreset } from '../../types';
import { downloadBlob, generateId } from '../../utils';
import HoverTip from '../HoverTip';

const PRESETS_STORAGE_KEY = 'marc-wb-task-presets-v1';

const INPUT_CLS =
  'w-full rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

const BUILTIN_PRESETS: TaskPreset[] = [
  {
    id: 'builtin-ebook-cleanup',
    name: 'eBook Full Cleanup & RDA',
    description: 'Leader UTF-8, 008, ISBN-13, 100→700, 245 Ind2, RDA 336–338',
    builtIn: true,
    operations: [
      { id: 'p1', enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' },
      { id: 'p2', enabled: true, type: 'generate008', label: 'Generate 008 fixed field (if missing)' },
      { id: 'p3', enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' },
      { id: 'p4', enabled: true, type: 'fixIndicators', label: 'Fix 245 non-filing indicators' },
      { id: 'p5', enabled: true, type: 'normalizeIsbn', label: 'Normalize ISBN-10 → ISBN-13 (020$a)' },
      { id: 'p6', enabled: true, type: 'generateRda', label: 'Generate RDA 336/337/338' },
    ],
  },
  {
    id: 'builtin-koha-staging',
    name: 'Koha Staging Prep',
    description: 'Normalize Leader, fix 100→700, dedup 001, add Koha 952 (MAIN/EBK)',
    builtIn: true,
    operations: [
      { id: 'k1', enabled: true, type: 'deduplicate', by: '001', label: 'Deduplicate by =001' },
      { id: 'k2', enabled: true, type: 'normalizeLeader', label: 'Normalize Leader (UTF-8 / 24 chars)' },
      { id: 'k3', enabled: true, type: 'fixRepeatable100', label: 'Move extra 100 → 700 (keep 1st)' },
      {
        id: 'k4',
        enabled: true,
        type: 'koha952',
        homeBranch: 'MAIN',
        holdingBranch: 'MAIN',
        location: 'GEN',
        itemType: 'EBK',
        callNumberSource: 'auto',
        onlyIfMissing: true,
        label: 'Add Koha 952 (MAIN / EBK)',
      },
    ],
  },
];

const PRESET_HELP_DETAILS: Record<string, { text: string; steps: string[] }> = {
  'builtin-ebook-cleanup': {
    text: 'Runs a complete 6-step cleanup to make vendor eBook MARC records valid, RDA-compliant, and ready for import:',
    steps: [
      'Normalize Leader to 24 chars & UTF-8 encoding',
      'Generate/repair 40-char 008 fixed field (year, language, online flag)',
      'Move extra 100 author fields to 700 (MARC allows only one 100)',
      'Fix 245 title non-filing indicator (The = 4, An = 3, A = 2)',
      'Convert 10-digit ISBNs to clean 13-digit ISBNs in 020$a',
      'Add missing RDA 336 / 337 / 338 content, media & carrier tags',
    ],
  },
  'builtin-koha-staging': {
    text: 'Prepares a MARC file for direct staging and import into Koha ILS in one click:',
    steps: [
      'Remove duplicate records sharing the same =001 Control Number',
      'Normalize Leader to 24 chars & UTF-8 so Koha imports diacritics cleanly',
      'Move extra 100 author tags to 700',
      'Add Koha 952 holdings (MAIN branch, GEN location, EBK item type, auto call number)',
    ],
  },
};

function loadSavedPresets(): TaskPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESETS_STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

interface MarcPresetsSectionProps {
  isOpen: boolean;
  onToggle: () => void;
  operations: MarcOperation[];
  onApplyPreset: (ops: MarcOperation[], mode: 'replace' | 'append') => void;
}

export default function MarcPresetsSection({
  isOpen,
  onToggle,
  operations,
  onApplyPreset,
}: MarcPresetsSectionProps) {
  const [savedPresets, setSavedPresets] = useState<TaskPreset[]>(loadSavedPresets);
  const [presetName, setPresetName] = useState('');
  const [presetMsg, setPresetMsg] = useState<string | null>(null);
  const importPresetRef = useRef<HTMLInputElement>(null);

  const persistPresets = (next: TaskPreset[]) => {
    setSavedPresets(next);
    try {
      localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const handleSaveCurrentPreset = () => {
    const cleanName = presetName.trim();
    if (!cleanName || operations.length === 0) return;
    const preset: TaskPreset = {
      id: generateId(),
      name: cleanName,
      description: `${operations.length} rule${operations.length === 1 ? '' : 's'}`,
      operations: operations.map((op) => ({ ...op })),
    };
    persistPresets([preset, ...savedPresets]);
    setPresetName('');
    setPresetMsg(`Saved "${cleanName}".`);
    setTimeout(() => setPresetMsg(null), 2200);
  };

  const handleExportPresetJson = () => {
    if (operations.length === 0) return;
    const payload = {
      name: presetName.trim() || 'MARC Task Preset',
      exportedAt: new Date().toISOString(),
      operations,
    };
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      `${(presetName.trim() || 'marc-task-preset').replace(/[^a-zA-Z0-9_-]+/g, '_')}.json`,
    );
  };

  const handleImportPresetFile = (file: File) => {
    file
      .text()
      .then((text) => {
        const parsed = JSON.parse(text);
        const ops = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.operations)
            ? parsed.operations
            : null;
        if (!ops || ops.length === 0) {
          setPresetMsg('Invalid preset JSON (no operations array found).');
          return;
        }
        const imported: TaskPreset = {
          id: generateId(),
          name: String(parsed?.name || file.name.replace(/\.json$/i, '')).slice(0, 48),
          description: `${ops.length} imported rules`,
          operations: ops.map((op: MarcOperation) => ({ ...op, id: generateId() })),
        };
        persistPresets([imported, ...savedPresets]);
        onApplyPreset(imported.operations, 'replace');
        setPresetMsg(`Imported & applied "${imported.name}".`);
        setTimeout(() => setPresetMsg(null), 2600);
      })
      .catch(() => setPresetMsg('Could not parse preset JSON file.'));
  };

  return (
    <div>
      <HoverTip
        side="left"
        block
        heading="Task Presets (1-Click Recipes)"
        text="Run a ready-made bundle of cleanup rules at once, or save your own queued rules as a reusable recipe to share as JSON."
      >
        <button
          type="button"
          onClick={onToggle}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Bookmark className="h-3.5 w-3.5 text-zinc-400" />
            <span>Task Presets ({BUILTIN_PRESETS.length + savedPresets.length})</span>
          </span>
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>
      </HoverTip>

      {isOpen && (
        <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
          <input
            ref={importPresetRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportPresetFile(f);
              e.target.value = '';
            }}
          />

          <div className="flex flex-col gap-1">
            {[...savedPresets, ...BUILTIN_PRESETS].map((preset) => {
              const builtInHelp = PRESET_HELP_DETAILS[preset.id];
              const tipText =
                builtInHelp?.text ||
                `Clicking Run replaces your current queue with this saved preset (${preset.operations.length} rule${preset.operations.length === 1 ? '' : 's'}):`;
              const tipSteps =
                builtInHelp?.steps || preset.operations.map((op) => op.label).slice(0, 8);
              return (
                <HoverTip
                  key={preset.id}
                  side="left"
                  block
                  heading={preset.name}
                  text={tipText}
                  steps={tipSteps}
                >
                  <div className="w-full px-2 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {preset.name}
                      </div>
                      {preset.description && (
                        <div className="text-[10px] text-zinc-500 truncate">{preset.description}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          onApplyPreset(
                            preset.operations.map((o) => ({ ...o, id: generateId() })),
                            'replace',
                          )
                        }
                        className="px-1.5 py-0.5 text-[10px] font-medium rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white cursor-pointer"
                      >
                        Run
                      </button>
                      {!preset.builtIn && (
                        <button
                          type="button"
                          onClick={() => persistPresets(savedPresets.filter((p) => p.id !== preset.id))}
                          aria-label={`Delete preset ${preset.name}`}
                          className="p-0.5 text-zinc-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </HoverTip>
              );
            })}
          </div>

          <div className="pt-1.5 border-t border-[#EBEBEB] dark:border-[#242932] flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Preset name (e.g. CUP eBooks)"
                className={INPUT_CLS}
              />
              <HoverTip
                side="left"
                text="Save your currently queued batch rules in this browser so you can re-run them on future files with 1 click."
              >
                <button
                  type="button"
                  disabled={!presetName.trim() || operations.length === 0}
                  onClick={handleSaveCurrentPreset}
                  className="px-2.5 py-1 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black disabled:opacity-40 cursor-pointer shrink-0"
                >
                  Save
                </button>
              </HoverTip>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <HoverTip
                side="left"
                block
                text="Download your currently queued batch rules as a .json file to back up or share with colleagues."
              >
                <button
                  type="button"
                  disabled={operations.length === 0}
                  onClick={handleExportPresetJson}
                  className="w-full inline-flex items-center justify-center gap-1 py-1 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-700 dark:text-zinc-300 disabled:opacity-40 cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  <span>Export JSON</span>
                </button>
              </HoverTip>
              <HoverTip
                side="left"
                block
                text="Load a previously exported .json preset file and apply all of its rules immediately."
              >
                <button
                  type="button"
                  onClick={() => importPresetRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1 py-1 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  <Upload className="h-3 w-3" />
                  <span>Import JSON</span>
                </button>
              </HoverTip>
            </div>
            {presetMsg && <p className="text-[11px] text-emerald-700 dark:text-emerald-400">{presetMsg}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
