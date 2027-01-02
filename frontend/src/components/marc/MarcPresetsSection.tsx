import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ListChecks,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { LibraryDefaults, MarcOperation, TaskPreset } from '../../types';
import {
  buildBuiltinPresets,
  DEFAULT_LIBRARY_DEFAULTS,
  loadSavedPresets,
  PRESET_HELP_DETAILS,
  PRESETS_STORAGE_KEY,
  saveLibraryDefaults,
} from '../../constants/marcPresets';
import { downloadBlob, generateId } from '../../utils';
import HoverTip from '../HoverTip';

const INPUT_CLS =
  'w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

interface MarcPresetsSectionProps {
  isOpen: boolean;
  onToggle: () => void;
  operations: MarcOperation[];
  libraryDefaults: LibraryDefaults;
  onChangeLibraryDefaults: (next: LibraryDefaults) => void;
  onApplyPreset: (ops: MarcOperation[], mode: 'replace' | 'append') => boolean | void;
}

export default function MarcPresetsSection({
  isOpen,
  onToggle,
  operations,
  libraryDefaults,
  onChangeLibraryDefaults,
  onApplyPreset,
}: MarcPresetsSectionProps) {
  const [savedPresets, setSavedPresets] = useState<TaskPreset[]>(loadSavedPresets);
  const [defaultsOpen, setDefaultsOpen] = useState(false);
  const [expandedPresetId, setExpandedPresetId] = useState<string | null>(null);

  // Create or Edit Custom Preset state
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('');
  const [presetDesc, setPresetDesc] = useState('');
  const [presetMsg, setPresetMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const msgTimerRef = useRef<number | null>(null);
  const importPresetRef = useRef<HTMLInputElement>(null);

  const builtInPresets = useMemo(
    () => buildBuiltinPresets(libraryDefaults),
    [libraryDefaults],
  );

  const flashMsg = (text: string, isError = false) => {
    if (msgTimerRef.current !== null) window.clearTimeout(msgTimerRef.current);
    setPresetMsg({ text, isError });
    msgTimerRef.current = window.setTimeout(() => {
      setPresetMsg(null);
      msgTimerRef.current = null;
    }, isError ? 4500 : 2600);
  };

  useEffect(() => {
    return () => {
      if (msgTimerRef.current !== null) window.clearTimeout(msgTimerRef.current);
    };
  }, []);

  const persistPresets = (next: TaskPreset[]) => {
    setSavedPresets(next);
    try {
      localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const updateDefault = (patch: Partial<LibraryDefaults>) => {
    const next = { ...libraryDefaults, ...patch };
    onChangeLibraryDefaults(next);
    saveLibraryDefaults(next);
  };

  const handleResetDefaults = () => {
    onChangeLibraryDefaults({ ...DEFAULT_LIBRARY_DEFAULTS });
    saveLibraryDefaults({ ...DEFAULT_LIBRARY_DEFAULTS });
    flashMsg('Library Defaults reset to MAIN / GEN / BK / EBK / OAEBK.');
  };

  const handleSaveOrUpdatePreset = () => {
    const cleanName = presetName.trim();
    if (!cleanName || operations.length === 0) return;
    const cleanDesc =
      presetDesc.trim() || `${operations.length} rule${operations.length === 1 ? '' : 's'}`;

    if (editingPresetId) {
      const next = savedPresets.map((p) =>
        p.id === editingPresetId
          ? {
              ...p,
              name: cleanName,
              description: cleanDesc,
              operations: operations.map((op) => ({ ...op })),
            }
          : p,
      );
      persistPresets(next);
      setEditingPresetId(null);
      setPresetName('');
      setPresetDesc('');
      flashMsg(`Updated "${cleanName}".`);
      return;
    }

    const preset: TaskPreset = {
      id: generateId(),
      name: cleanName,
      description: cleanDesc,
      operations: operations.map((op) => ({ ...op })),
    };
    persistPresets([preset, ...savedPresets]);
    setPresetName('');
    setPresetDesc('');
    flashMsg(`Saved "${cleanName}".`);
  };

  const handleStartEditPreset = (preset: TaskPreset) => {
    // Load its rules into the active queue so the user can add/remove/reorder/toggle rules directly
    const applied = onApplyPreset(
      preset.operations.map((o) => ({ ...o, id: generateId() })),
      'replace',
    );
    if (applied === false) return;
    if (preset.builtIn) {
      setEditingPresetId(null);
      setPresetName(`${preset.name} (Custom)`);
      setPresetDesc(preset.description || '');
      flashMsg(`Loaded "${preset.name}" into queue — edit rules & click Save.`);
    } else {
      setEditingPresetId(preset.id);
      setPresetName(preset.name);
      setPresetDesc(preset.description || '');
      flashMsg(`Editing "${preset.name}" — adjust rules above & click Update.`);
    }
  };

  const handleDuplicateCustomPreset = (preset: TaskPreset) => {
    const copy: TaskPreset = {
      id: generateId(),
      name: `${preset.name} (Copy)`,
      description: preset.description,
      operations: preset.operations.map((op) => ({ ...op, id: generateId() })),
    };
    persistPresets([copy, ...savedPresets]);
    flashMsg(`Duplicated "${preset.name}".`);
  };

  const handleExportSingleJson = () => {
    if (operations.length === 0) return;
    const payload = {
      format: 'marc-workbench-preset-v1',
      name: presetName.trim() || 'MARC Task Preset',
      description: presetDesc.trim() || `${operations.length} rules`,
      exportedAt: new Date().toISOString(),
      operations,
    };
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      `${(presetName.trim() || 'marc-task-preset').replace(/[^a-zA-Z0-9_-]+/g, '_')}.json`,
    );
  };

  const handleExportAllPackJson = () => {
    if (savedPresets.length === 0) return;
    const payload = {
      format: 'marc-workbench-preset-pack-v1',
      exportedAt: new Date().toISOString(),
      libraryDefaults,
      presets: savedPresets,
    };
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      `marc-presets-pack_${savedPresets.length}.json`,
    );
    flashMsg(`Exported ${savedPresets.length} custom preset(s) + Library Defaults.`);
  };

  const handleImportPresetFile = (file: File) => {
    file
      .text()
      .then((text) => {
        const parsed = JSON.parse(text);

        const isValidOp = (op: unknown): op is MarcOperation =>
          Boolean(
            op &&
              typeof op === 'object' &&
              typeof (op as MarcOperation).type === 'string' &&
              typeof (op as MarcOperation).label === 'string',
          );

        // Case 1: Full team preset pack ({ presets: [...], libraryDefaults? })
        if (parsed && Array.isArray(parsed.presets)) {
          const validPresets: TaskPreset[] = parsed.presets
            .filter((p: unknown) => p && typeof p === 'object' && Array.isArray((p as TaskPreset).operations))
            .map((p: TaskPreset) => ({
              id: generateId(),
              name: String(p.name || 'Imported Preset').slice(0, 56),
              description: String(p.description || `${p.operations.length} rules`).slice(0, 120),
              operations: p.operations.filter(isValidOp).map((op) => ({ ...op, id: generateId() })),
            }))
            .filter((p: TaskPreset) => p.operations.length > 0);
          if (validPresets.length === 0) {
            flashMsg('No valid presets found in pack JSON.', true);
            return;
          }
          persistPresets([...validPresets, ...savedPresets]);
          if (parsed.libraryDefaults && typeof parsed.libraryDefaults === 'object') {
            updateDefault({
              homeBranch: String(parsed.libraryDefaults.homeBranch || libraryDefaults.homeBranch),
              location: String(parsed.libraryDefaults.location || libraryDefaults.location),
              printItemType: String(parsed.libraryDefaults.printItemType || libraryDefaults.printItemType),
              ebookItemType: String(parsed.libraryDefaults.ebookItemType || libraryDefaults.ebookItemType),
              oaItemType: String(parsed.libraryDefaults.oaItemType || libraryDefaults.oaItemType),
              proxyPrefix: String(parsed.libraryDefaults.proxyPrefix || ''),
            });
          }
          flashMsg(`Imported ${validPresets.length} preset(s) from pack.`);
          return;
        }

        // Case 2: Single preset ({ name, operations }) or raw operations array
        const ops = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.operations)
            ? parsed.operations
            : null;
        const validOps = Array.isArray(ops) ? ops.filter(isValidOp) : [];
        if (validOps.length === 0) {
          flashMsg('Invalid preset JSON (no valid operations found).', true);
          return;
        }
        const imported: TaskPreset = {
          id: generateId(),
          name: String(parsed?.name || file.name.replace(/\.json$/i, '')).slice(0, 56),
          description: String(parsed?.description || `${validOps.length} imported rules`).slice(0, 120),
          operations: validOps.map((op: MarcOperation) => ({ ...op, id: generateId() })),
        };
        persistPresets([imported, ...savedPresets]);
        onApplyPreset(imported.operations, 'replace');
        flashMsg(`Imported & applied "${imported.name}".`);
      })
      .catch(() => flashMsg('Could not parse preset JSON file.', true));
  };

  return (
    <div>
      <HoverTip
        side="left"
        block
        heading="Task Presets (1-Click Recipes)"
        text="Run ready-made library workflows customized to your branch & item codes, stack them with + Add, inspect every step, or save, edit & share your own custom presets as JSON."
      >
        <button
          type="button"
          onClick={onToggle}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Bookmark className="h-3.5 w-3.5 text-zinc-400" />
            <span>Task Presets ({builtInPresets.length + savedPresets.length})</span>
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

          {/* Library Defaults Bar (replaces hardcoded MAIN / EBK across all presets!) */}
          <div className="rounded border border-[#CECECE] dark:border-[#323842] bg-[#F8FAFC] dark:bg-[#161B22]">
            <HoverTip
              side="left"
              block
              heading="Your Library Defaults"
              text="Set your Koha Branch Code, Shelving Location, Item Types (Print/eBook/OA), and optional EZproxy prefix once — all Koha & eBook presets automatically use these codes."
            >
              <button
                type="button"
                onClick={() => setDefaultsOpen((v) => !v)}
                className="w-full px-2 py-1.5 flex items-center justify-between gap-1.5 text-[11px] cursor-pointer"
              >
                <span className="inline-flex items-center gap-1 font-medium text-[#0F4C81] dark:text-blue-300 truncate">
                  <Settings2 className="h-3 w-3 shrink-0" />
                  <span>Library Defaults</span>
                </span>
                <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {libraryDefaults.homeBranch} · {libraryDefaults.location} · {libraryDefaults.printItemType}/
                  {libraryDefaults.ebookItemType}
                </span>
              </button>
            </HoverTip>

            {defaultsOpen && (
              <div className="px-2 pb-2 pt-1.5 border-t border-[#E5E8EE] dark:border-[#262C36] flex flex-col gap-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label htmlFor="lib-def-branch" className="block text-[11px] text-zinc-500 mb-0.5">
                      Home Branch (952$a/$b)
                    </label>
                    <input
                      id="lib-def-branch"
                      type="text"
                      value={libraryDefaults.homeBranch}
                      onChange={(e) => updateDefault({ homeBranch: e.target.value })}
                      placeholder="IITH / MAIN"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="lib-def-loc" className="block text-[11px] text-zinc-500 mb-0.5">
                      Location (952$c)
                    </label>
                    <input
                      id="lib-def-loc"
                      type="text"
                      value={libraryDefaults.location}
                      onChange={(e) => updateDefault({ location: e.target.value })}
                      placeholder="GEN / REF"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <label htmlFor="lib-def-print" className="block text-[11px] text-zinc-500 mb-0.5">
                      Print Type
                    </label>
                    <input
                      id="lib-def-print"
                      type="text"
                      value={libraryDefaults.printItemType}
                      onChange={(e) => updateDefault({ printItemType: e.target.value })}
                      placeholder="BK"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="lib-def-ebook" className="block text-[11px] text-zinc-500 mb-0.5">
                      eBook Type
                    </label>
                    <input
                      id="lib-def-ebook"
                      type="text"
                      value={libraryDefaults.ebookItemType}
                      onChange={(e) => updateDefault({ ebookItemType: e.target.value })}
                      placeholder="EBK"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="lib-def-oa" className="block text-[11px] text-zinc-500 mb-0.5">
                      OA Type
                    </label>
                    <input
                      id="lib-def-oa"
                      type="text"
                      value={libraryDefaults.oaItemType}
                      onChange={(e) => updateDefault({ oaItemType: e.target.value })}
                      placeholder="OAEBK"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="lib-def-proxy" className="block text-[11px] text-zinc-500 mb-0.5">
                    EZproxy Prefix (optional — auto-added to Vendor eBook preset)
                  </label>
                  <input
                    id="lib-def-proxy"
                    type="text"
                    value={libraryDefaults.proxyPrefix}
                    onChange={(e) => updateDefault({ proxyPrefix: e.target.value })}
                    placeholder="https://ezproxy.inst.edu/login?url="
                    className={INPUT_CLS}
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>Reset defaults</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Preset List (Custom first, then Built-in Templates) */}
          <div className="flex flex-col gap-1.5">
            {[...savedPresets, ...builtInPresets].map((preset) => {
              const builtInHelp = PRESET_HELP_DETAILS[preset.id];
              const tipText =
                builtInHelp?.text ||
                `Custom preset (${preset.operations.length} rule${preset.operations.length === 1 ? '' : 's'}). Click Run to replace queue, + Add to stack on existing rules, or Edit to modify.`;
              const tipSteps =
                builtInHelp?.steps || preset.operations.map((op) => op.label).slice(0, 8);
              const isExpanded = expandedPresetId === preset.id;
              const isEditingThis = editingPresetId === preset.id;

              return (
                <div
                  key={preset.id}
                  className={`rounded border bg-white dark:bg-[#141619] ${
                    isEditingThis
                      ? 'border-[#0F4C81] dark:border-blue-500 ring-1 ring-[#0F4C81]/30'
                      : 'border-[#CECECE] dark:border-[#323842]'
                  }`}
                >
                  <HoverTip
                    side="left"
                    block
                    heading={preset.name}
                    text={tipText}
                    steps={tipSteps}
                  >
                    <div className="w-full px-2 py-1.5 flex flex-col gap-1">
                      <div className="flex items-start justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPresetId(isExpanded ? null : preset.id)
                          }
                          aria-expanded={isExpanded}
                          aria-label={`Preview steps for ${preset.name}`}
                          className="min-w-0 flex-1 text-left flex items-start gap-1 cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3 w-3 text-zinc-400 shrink-0 mt-0.5" />
                          ) : (
                            <ChevronRight className="h-3 w-3 text-zinc-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate flex items-center gap-1">
                              <span className="truncate">{preset.name}</span>
                              {!preset.builtIn && (
                                <span className="px-1 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-mono text-[11px] shrink-0">
                                  Custom
                                </span>
                              )}
                            </div>
                            {preset.description && (
                              <div className="text-[11px] text-zinc-500 truncate">
                                {preset.description}
                              </div>
                            )}
                          </div>
                        </button>
                      </div>

                      {/* Action Row: Run (replace) | + Add (append) | Edit/Copy | Duplicate/Delete */}
                      <div className="flex items-center justify-between gap-1 pl-4">
                        <span className="font-mono text-[11px] text-zinc-400 inline-flex items-center gap-0.5">
                          <ListChecks className="h-2.5 w-2.5" />
                          {preset.operations.length} steps
                        </span>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title="Replace current queue with this preset"
                            onClick={() =>
                              onApplyPreset(
                                preset.operations.map((o) => ({ ...o, id: generateId() })),
                                'replace',
                              )
                            }
                            className="px-1.5 py-0.5 text-[11px] font-medium rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white cursor-pointer"
                          >
                            Run
                          </button>
                          <button
                            type="button"
                            title="Append these rules onto your existing queued operations"
                            onClick={() =>
                              onApplyPreset(
                                preset.operations.map((o) => ({ ...o, id: generateId() })),
                                'append',
                              )
                            }
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] hover:text-[#0F4C81] cursor-pointer"
                          >
                            <Plus className="h-2.5 w-2.5" />
                            <span>Add</span>
                          </button>
                          <button
                            type="button"
                            title={
                              preset.builtIn
                                ? 'Load into queue and customize as your own preset'
                                : 'Edit this custom preset'
                            }
                            onClick={() => handleStartEditPreset(preset)}
                            aria-label={
                              preset.builtIn
                                ? `Customize ${preset.name}`
                                : `Edit preset ${preset.name}`
                            }
                            className="p-0.5 text-zinc-400 hover:text-[#0F4C81] dark:hover:text-blue-400 cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          {!preset.builtIn && (
                            <>
                              <button
                                type="button"
                                title="Duplicate custom preset"
                                onClick={() => handleDuplicateCustomPreset(preset)}
                                aria-label={`Duplicate preset ${preset.name}`}
                                className="p-0.5 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                title="Delete custom preset"
                                onClick={() => {
                                  if (editingPresetId === preset.id) {
                                    setEditingPresetId(null);
                                    setPresetName('');
                                    setPresetDesc('');
                                  }
                                  persistPresets(savedPresets.filter((p) => p.id !== preset.id));
                                }}
                                aria-label={`Delete preset ${preset.name}`}
                                className="p-0.5 text-zinc-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </HoverTip>

                  {/* Expandable Step-by-Step Rules Preview */}
                  {isExpanded && (
                    <ol className="px-3 py-1.5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-[#FAFAFA] dark:bg-[#171B22] space-y-0.5 text-[11px] font-mono text-zinc-600 dark:text-zinc-300">
                      {preset.operations.map((op, i) => (
                        <li key={op.id || i} className="truncate">
                          <span className="text-zinc-400 mr-1.5">{i + 1}.</span>
                          <span>{op.label}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              );
            })}
          </div>

          {/* Save New / Update Existing Custom Preset Form */}
          <div className="pt-2 border-t border-[#EBEBEB] dark:border-[#262B33] flex flex-col gap-1.5">
            {editingPresetId && (
              <div className="px-2 py-1 rounded bg-[#E8EEF5] dark:bg-[#1E293B] text-[11px] text-[#0F4C81] dark:text-blue-300 flex items-center justify-between gap-1">
                <span className="truncate font-medium">
                  Editing preset — modify rules above &amp; click Update
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPresetId(null);
                    setPresetName('');
                    setPresetDesc('');
                  }}
                  aria-label="Cancel preset edit"
                  className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Preset name (e.g. IITH OUP eBooks)"
                className={INPUT_CLS}
              />
              <HoverTip
                side="left"
                text={
                  editingPresetId
                    ? 'Overwrite this saved preset with the current queued rules, name, and description.'
                    : 'Save your currently queued batch rules in this browser so you can re-run them on future files with 1 click.'
                }
              >
                <button
                  type="button"
                  disabled={!presetName.trim() || operations.length === 0}
                  onClick={handleSaveOrUpdatePreset}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 disabled:opacity-40 cursor-pointer shrink-0"
                >
                  {editingPresetId && <Check className="h-3 w-3" />}
                  <span>{editingPresetId ? 'Update' : 'Save'}</span>
                </button>
              </HoverTip>
            </div>

            <input
              type="text"
              value={presetDesc}
              onChange={(e) => setPresetDesc(e.target.value)}
              placeholder="Short description (optional)"
              className={INPUT_CLS}
            />

            <div className="grid grid-cols-3 gap-1">
              <HoverTip
                side="left"
                block
                text="Download your currently queued batch rules as a single .json preset file."
              >
                <button
                  type="button"
                  disabled={operations.length === 0}
                  onClick={handleExportSingleJson}
                  className="w-full inline-flex items-center justify-center gap-1 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-700 dark:text-zinc-300 disabled:opacity-40 cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  <span>Export</span>
                </button>
              </HoverTip>
              <HoverTip
                side="left"
                block
                text="Export ALL your custom saved presets + Library Defaults together as a single shareable team pack (.json)."
              >
                <button
                  type="button"
                  disabled={savedPresets.length === 0}
                  onClick={handleExportAllPackJson}
                  className="w-full inline-flex items-center justify-center gap-1 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-700 dark:text-zinc-300 disabled:opacity-40 cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  <span>All ({savedPresets.length})</span>
                </button>
              </HoverTip>
              <HoverTip
                side="left"
                block
                text="Import a single preset .json or a full team preset pack .json (also restores Library Defaults)."
              >
                <button
                  type="button"
                  onClick={() => importPresetRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  <Upload className="h-3 w-3" />
                  <span>Import</span>
                </button>
              </HoverTip>
            </div>
            {presetMsg && (
              <p
                className={`text-[11px] ${
                  presetMsg.isError
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {presetMsg.text}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
