import { useRef, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Download,
  Filter,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import type {
  FieldOccurrenceMode,
  FieldTargetFilters,
  MarcOperation,
  OperationStats,
  TaskPreset,
  WhereOperator,
} from '../types';
import { downloadBlob, generateId } from '../utils';

interface MarcBatchToolsPanelProps {
  operations: MarcOperation[];
  stats?: OperationStats;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onAddOperation: (op: MarcOperation) => void;
  onApplyPreset: (ops: MarcOperation[], mode: 'replace' | 'append') => void;
  onToggleOperation: (id: string) => void;
  onRemoveOperation: (id: string) => void;
  onClearOperations: () => void;
  onJumpToDiff: () => void;
}

type ToolSection = 'presets' | 'quick' | 'subfields' | 'addDelete' | 'proxy' | 'swap' | 'koha';
type SubfieldOpMode = 'add' | 'modify' | 'delete' | 'indicators';

const PRESETS_STORAGE_KEY = 'marc-wb-task-presets-v1';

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

function loadSavedPresets(): TaskPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESETS_STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

const INPUT_CLS =
  'w-full rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

function formatTargetSuffix(filters: FieldTargetFilters): string {
  const parts: string[] = [];
  if (filters.occurrence === 'first') parts.push('#1');
  else if (filters.occurrence === 'afterFirst') parts.push('#2+');
  else if (filters.occurrence === 'last') parts.push('last');
  else if (filters.occurrence === 'nth') parts.push(`#${filters.occurrenceNumber || 1}`);

  if (filters.ind1Filter || filters.ind2Filter) {
    parts.push(`ind=${filters.ind1Filter || '*'}${filters.ind2Filter || '*'}`);
  }

  if (filters.whereOperator === 'missingSubfield' && filters.whereSubfield) {
    parts.push(`no $${filters.whereSubfield}`);
  } else if (filters.whereOperator === 'hasSubfield' && filters.whereSubfield) {
    parts.push(`has $${filters.whereSubfield}`);
  } else if (
    (filters.whereOperator === 'contains' ||
      filters.whereOperator === 'notContains' ||
      filters.whereOperator === 'regex') &&
    filters.whereValue
  ) {
    const scope = filters.whereSubfield ? `$${filters.whereSubfield}` : 'field';
    const op =
      filters.whereOperator === 'notContains'
        ? '!~'
        : filters.whereOperator === 'regex'
          ? '~/'
          : '~';
    const tail = filters.whereOperator === 'regex' ? '/' : '';
    parts.push(`${scope}${op}${filters.whereValue.slice(0, 14)}${tail}`);
  }

  return parts.length > 0 ? ` [${parts.join(', ')}]` : '';
}

function OccurrenceSelector({
  idPrefix,
  occurrence,
  occurrenceNumber,
  onOccurrenceChange,
  onNumberChange,
}: {
  idPrefix: string;
  occurrence: FieldOccurrenceMode;
  occurrenceNumber: string;
  onOccurrenceChange: (val: FieldOccurrenceMode) => void;
  onNumberChange: (val: string) => void;
}) {
  return (
    <div className="flex items-end gap-1.5">
      <div className="flex-1">
        <label htmlFor={`${idPrefix}-occ`} className="block text-[10px] text-zinc-500 mb-0.5">
          Which occurrence?
        </label>
        <select
          id={`${idPrefix}-occ`}
          value={occurrence}
          onChange={(e) => onOccurrenceChange(e.target.value as FieldOccurrenceMode)}
          className={INPUT_CLS}
        >
          <option value="all">All occurrences</option>
          <option value="first">1st only (#1)</option>
          <option value="afterFirst">2nd+ (after 1st)</option>
          <option value="last">Last only</option>
          <option value="nth">Specific #N</option>
        </select>
      </div>
      {occurrence === 'nth' && (
        <div className="w-16 shrink-0">
          <label htmlFor={`${idPrefix}-occ-n`} className="block text-[10px] text-zinc-500 mb-0.5">
            #N
          </label>
          <input
            id={`${idPrefix}-occ-n`}
            type="number"
            min={1}
            value={occurrenceNumber}
            onChange={(e) => onNumberChange(e.target.value)}
            className={INPUT_CLS}
          />
        </div>
      )}
    </div>
  );
}

export default function MarcBatchToolsPanel({
  operations,
  stats,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onAddOperation,
  onApplyPreset,
  onToggleOperation,
  onRemoveOperation,
  onClearOperations,
  onJumpToDiff,
}: MarcBatchToolsPanelProps) {
  const [openSection, setOpenSection] = useState<ToolSection | null>('subfields');
  const [savedPresets, setSavedPresets] = useState<TaskPreset[]>(loadSavedPresets);
  const [presetName, setPresetName] = useState('');
  const [presetMsg, setPresetMsg] = useState<string | null>(null);
  const importPresetRef = useRef<HTMLInputElement>(null);

  // Targeted Subfield & Indicator Ops form
  const [sfMode, setSfMode] = useState<SubfieldOpMode>('add');
  const [sfTag, setSfTag] = useState('700');
  const [sfCode, setSfCode] = useState('e');
  const [sfValue, setSfValue] = useState('author.');
  const [sfPosition, setSfPosition] = useState<'end' | 'start' | 'before' | 'after'>('end');
  const [sfAnchor, setSfAnchor] = useState('a');
  const [sfOnlyIfMissing, setSfOnlyIfMissing] = useState(true);

  // Modify subfield state
  const [modAction, setModAction] = useState<'replace' | 'set' | 'prepend' | 'append'>('replace');
  const [modFind, setModFind] = useState('');
  const [modReplace, setModReplace] = useState('');
  const [modRegex, setModRegex] = useState(false);
  const [modCase, setModCase] = useState(false);

  // Delete subfield state
  const [delSfMatch, setDelSfMatch] = useState('');
  const [delSfRegex, setDelSfRegex] = useState(false);
  const [delSfCase, setDelSfCase] = useState(false);

  // Edit indicators state
  const [editInd1, setEditInd1] = useState('');
  const [editInd2, setEditInd2] = useState('');

  // Shared occurrence & condition filter state for Subfield & Indicator Ops
  const [sfOcc, setSfOcc] = useState<FieldOccurrenceMode>('all');
  const [sfOccNum, setSfOccNum] = useState('2');
  const [showCondFilter, setShowCondFilter] = useState(false);
  const [condInd1, setCondInd1] = useState('');
  const [condInd2, setCondInd2] = useState('');
  const [condWhereOp, setCondWhereOp] = useState<WhereOperator>('');
  const [condWhereSub, setCondWhereSub] = useState('');
  const [condWhereVal, setCondWhereVal] = useState('');
  const [condWhereCase, setCondWhereCase] = useState(false);

  // Add / Delete field form
  const [fieldAction, setFieldAction] = useState<'add' | 'delete'>('delete');
  const [fieldTag, setFieldTag] = useState('938');
  const [fieldInd1, setFieldInd1] = useState('\\');
  const [fieldInd2, setFieldInd2] = useState('\\');
  const [fieldContent, setFieldContent] = useState('$a');
  const [fieldOnlyIfMissing, setFieldOnlyIfMissing] = useState(false);
  const [deleteMatchText, setDeleteMatchText] = useState('');
  const [deleteRegex, setDeleteRegex] = useState(false);
  const [deleteOcc, setDeleteOcc] = useState<FieldOccurrenceMode>('all');
  const [deleteOccNum, setDeleteOccNum] = useState('2');
  const [deleteInd1Filter, setDeleteInd1Filter] = useState('');
  const [deleteInd2Filter, setDeleteInd2Filter] = useState('');

  // Proxy URL builder
  const [proxyPrefix, setProxyPrefix] = useState('https://ezproxy.example.edu/login?url=');
  const [proxyNote, setProxyNote] = useState('');
  const [proxyInd2Filter, setProxyInd2Filter] = useState('');

  // Swap / Copy field
  const [swapSourceTag, setSwapSourceTag] = useState('100');
  const [swapSourceSub, setSwapSourceSub] = useState('');
  const [swapTargetTag, setSwapTargetTag] = useState('700');
  const [swapTargetSub, setSwapTargetSub] = useState('');
  const [swapMode, setSwapMode] = useState<'move' | 'copy'>('move');
  const [swapOcc, setSwapOcc] = useState<FieldOccurrenceMode>('afterFirst');
  const [swapOccNum, setSwapOccNum] = useState('2');

  // Koha 952 builder
  const [kohaHome, setKohaHome] = useState('MAIN');
  const [kohaHold, setKohaHold] = useState('MAIN');
  const [kohaLoc, setKohaLoc] = useState('GEN');
  const [kohaType, setKohaType] = useState('BK');
  const [kohaCallSrc, setKohaCallSrc] = useState<'auto' | '050' | '082' | 'none'>('auto');
  const [kohaBarcodePrefix, setKohaBarcodePrefix] = useState('');
  const [kohaBarcodeStart, setKohaBarcodeStart] = useState('1');
  const [kohaOnlyMissing, setKohaOnlyMissing] = useState(true);

  // Deduplicate selector
  const [dedupBy, setDedupBy] = useState<'001' | '020' | '245'>('001');

  const toggleSection = (key: ToolSection) => {
    setOpenSection((prev) => (prev === key ? null : key));
  };

  const hasQuickOp = (
    type:
      | 'fixIndicators'
      | 'generateRda'
      | 'normalizeLeader'
      | 'fixRepeatable100'
      | 'normalizeIsbn'
      | 'generate008',
  ) => operations.some((op) => op.type === type && op.enabled !== false);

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
        const ops = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.operations) ? parsed.operations : null;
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

  const buildSfFilters = (): FieldTargetFilters => {
    const filters: FieldTargetFilters = {};
    if (sfOcc !== 'all') {
      filters.occurrence = sfOcc;
      if (sfOcc === 'nth') filters.occurrenceNumber = Math.max(1, parseInt(sfOccNum, 10) || 1);
    }
    if (condInd1 !== '') filters.ind1Filter = condInd1[0];
    if (condInd2 !== '') filters.ind2Filter = condInd2[0];
    if (condWhereOp) {
      filters.whereOperator = condWhereOp;
      const cleanWhereSub = condWhereSub.trim().replace(/^\$/, '');
      if (cleanWhereSub) filters.whereSubfield = cleanWhereSub[0];
      if (
        condWhereOp === 'contains' ||
        condWhereOp === 'notContains' ||
        condWhereOp === 'regex'
      ) {
        filters.whereValue = condWhereVal;
        filters.whereCaseSensitive = condWhereCase;
      }
    }
    return filters;
  };

  const hasActiveCondFilter = Boolean(condInd1 !== '' || condInd2 !== '' || condWhereOp);

  const handleQueueSubfieldOp = () => {
    const rawTag = sfTag.trim();
    const filters = buildSfFilters();
    const suffix = formatTargetSuffix(filters);

    if (sfMode === 'add') {
      if (!/^[0-9A-Za-z]{3}$/.test(rawTag)) return;
      const cleanSub = sfCode.trim().replace(/^\$/, '');
      if (!/^[0-9A-Za-z]$/.test(cleanSub)) return;
      const cleanAnchor = sfAnchor.trim().replace(/^\$/, '');

      onAddOperation({
        id: generateId(),
        enabled: true,
        type: 'addSubfield',
        tag: rawTag,
        subfield: cleanSub,
        value: sfValue,
        position: sfPosition,
        anchorSubfield:
          sfPosition === 'before' || sfPosition === 'after' ? cleanAnchor || undefined : undefined,
        onlyIfMissing: sfOnlyIfMissing,
        ...filters,
        label: `Add $${cleanSub}="${sfValue.slice(0, 18)}" → =${rawTag}${suffix}`,
      });
    } else if (sfMode === 'modify') {
      const tag = rawTag || '*';
      if (tag !== '*' && !/^[0-9A-Za-z]{3}$/.test(tag)) return;
      const cleanSub = sfCode.trim().replace(/^\$/, '');
      if (cleanSub && !/^[0-9A-Za-z]$/.test(cleanSub)) return;
      if (modAction === 'replace' && !modFind) return;

      const targetDisp = `${tag}${cleanSub ? `$${cleanSub}` : ''}`;
      const desc =
        modAction === 'replace'
          ? `Replace "${modFind.slice(0, 12)}"→"${modReplace.slice(0, 12)}" in ${targetDisp}`
          : modAction === 'set'
            ? `Set ${targetDisp} = "${modReplace.slice(0, 16)}"`
            : modAction === 'prepend'
              ? `Prepend "${modReplace.slice(0, 14)}" to ${targetDisp}`
              : `Append "${modReplace.slice(0, 14)}" to ${targetDisp}`;

      onAddOperation({
        id: generateId(),
        enabled: true,
        type: 'editSubfield',
        tag,
        subfield: cleanSub || undefined,
        action: modAction,
        find: modAction === 'replace' ? modFind : undefined,
        replace: modAction === 'replace' ? modReplace : undefined,
        value: modAction !== 'replace' ? modReplace : undefined,
        useRegex: modAction === 'replace' ? modRegex : false,
        caseSensitive: modAction === 'replace' ? modCase : false,
        ...filters,
        label: `${desc}${suffix}`,
      });
      if (modAction === 'replace') {
        setModFind('');
        setModReplace('');
      }
    } else if (sfMode === 'delete') {
      if (!/^[0-9A-Za-z]{3}$/.test(rawTag)) return;
      const cleanSub = sfCode.trim().replace(/^\$/, '');
      if (!/^[0-9A-Za-z]$/.test(cleanSub)) return;

      onAddOperation({
        id: generateId(),
        enabled: true,
        type: 'deleteSubfield',
        tag: rawTag,
        subfield: cleanSub,
        matchText: delSfMatch.trim() || undefined,
        useRegex: delSfRegex,
        caseSensitive: delSfCase,
        ...filters,
        label: `Delete $${cleanSub} from =${rawTag}${delSfMatch.trim() ? ` (~"${delSfMatch.trim().slice(0, 12)}")` : ''}${suffix}`,
      });
    } else if (sfMode === 'indicators') {
      if (!/^[0-9A-Za-z]{3}$/.test(rawTag)) return;
      const i1 = editInd1.trim();
      const i2 = editInd2.trim();
      if (!i1 && !i2) return;

      onAddOperation({
        id: generateId(),
        enabled: true,
        type: 'editIndicators',
        tag: rawTag,
        ind1: i1 ? i1[0] : undefined,
        ind2: i2 ? i2[0] : undefined,
        ...filters,
        label: `Set Ind =${rawTag} → ${i1 || '·'}/${i2 || '·'}${suffix}`,
      });
    }
  };

  const handleAddFieldOp = () => {
    const cleanTag = fieldTag.trim();
    if (!/^[0-9A-Za-z]{3}$/.test(cleanTag)) return;

    if (fieldAction === 'delete') {
      const filters: FieldTargetFilters = {};
      if (deleteOcc !== 'all') {
        filters.occurrence = deleteOcc;
        if (deleteOcc === 'nth') {
          filters.occurrenceNumber = Math.max(1, parseInt(deleteOccNum, 10) || 1);
        }
      }
      if (deleteInd1Filter.trim()) filters.ind1Filter = deleteInd1Filter.trim()[0];
      if (deleteInd2Filter.trim()) filters.ind2Filter = deleteInd2Filter.trim()[0];
      const suffix = formatTargetSuffix(filters);

      onAddOperation({
        id: generateId(),
        enabled: true,
        type: 'deleteField',
        tag: cleanTag,
        matchText: deleteMatchText.trim() || undefined,
        useRegex: deleteRegex,
        ...filters,
        label: deleteMatchText.trim()
          ? `Delete =${cleanTag} matching "${deleteMatchText.trim()}"${suffix}`
          : `Delete =${cleanTag}${suffix || ' (all)'}`,
      });
    } else {
      const content = fieldContent.trim();
      if (!content) return;
      onAddOperation({
        id: generateId(),
        enabled: true,
        type: 'addField',
        tag: cleanTag,
        ind1: fieldInd1 || '\\',
        ind2: fieldInd2 || '\\',
        content,
        onlyIfMissing: fieldOnlyIfMissing,
        label: `Add =${cleanTag} ${content.slice(0, 26)}`,
      });
    }
  };

  const handleAddProxyOp = () => {
    if (!proxyPrefix.trim() && !proxyNote.trim()) return;
    const filters: FieldTargetFilters = proxyInd2Filter ? { ind2Filter: proxyInd2Filter } : {};
    const suffix = formatTargetSuffix(filters);
    onAddOperation({
      id: generateId(),
      enabled: true,
      type: 'proxyUrl',
      prefix: proxyPrefix.trim(),
      publicNote: proxyNote.trim() || undefined,
      ...filters,
      label: `${proxyPrefix.trim() ? 'Prepend proxy to 856$u' : 'Set 856$z note'}${suffix}`,
    });
  };

  const handleAddSwapOp = () => {
    const src = swapSourceTag.trim();
    const tgt = swapTargetTag.trim();
    if (!/^[0-9A-Za-z]{3}$/.test(src) || !/^[0-9A-Za-z]{3}$/.test(tgt)) return;
    const filters: FieldTargetFilters = {};
    if (swapOcc !== 'all') {
      filters.occurrence = swapOcc;
      if (swapOcc === 'nth') filters.occurrenceNumber = Math.max(1, parseInt(swapOccNum, 10) || 1);
    }
    const suffix = formatTargetSuffix(filters);
    onAddOperation({
      id: generateId(),
      enabled: true,
      type: 'swapField',
      sourceTag: src,
      sourceSubfield: swapSourceSub.trim() || undefined,
      targetTag: tgt,
      targetSubfield: swapTargetSub.trim() || undefined,
      mode: swapMode,
      ...filters,
      label: `${swapMode === 'move' ? 'Move' : 'Copy'} ${src}${swapSourceSub ? `$${swapSourceSub}` : ''}${suffix} → ${tgt}${swapTargetSub ? `$${swapTargetSub}` : ''}`,
    });
  };

  const handleAddKohaOp = () => {
    if (!kohaHome.trim() && !kohaType.trim() && !kohaLoc.trim()) return;
    onAddOperation({
      id: generateId(),
      enabled: true,
      type: 'koha952',
      homeBranch: kohaHome.trim(),
      holdingBranch: kohaHold.trim() || kohaHome.trim(),
      location: kohaLoc.trim(),
      itemType: kohaType.trim(),
      callNumberSource: kohaCallSrc,
      barcodePrefix: kohaBarcodePrefix.trim() || undefined,
      barcodeStart: parseInt(kohaBarcodeStart, 10) || 1,
      onlyIfMissing: kohaOnlyMissing,
      label: `Add Koha 952 (${[kohaHome.trim(), kohaType.trim()].filter(Boolean).join(' / ')})`,
    });
  };

  const isSubfieldSubmitDisabled =
    (sfMode === 'add' && (!/^[0-9A-Za-z]{3}$/.test(sfTag.trim()) || !/^[0-9A-Za-z]$/.test(sfCode.trim().replace(/^\$/, '')))) ||
    (sfMode === 'modify' && modAction === 'replace' && !modFind) ||
    (sfMode === 'delete' && (!/^[0-9A-Za-z]{3}$/.test(sfTag.trim()) || !/^[0-9A-Za-z]$/.test(sfCode.trim().replace(/^\$/, '')))) ||
    (sfMode === 'indicators' && (!/^[0-9A-Za-z]{3}$/.test(sfTag.trim()) || (!editInd1.trim() && !editInd2.trim())));

  return (
    <div className="flex flex-col text-xs divide-y divide-[#E5E5E5] dark:divide-[#262B33]">
      {/* Active Batch Pipeline Queue */}
      <div className="p-3 bg-[#F8F8F8] dark:bg-[#181B20]">
        <div className="flex items-center justify-between mb-1.5">
          <span className="font-semibold text-[11px] uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            Queued Operations ({operations.length})
          </span>
          <div className="flex items-center gap-1.5">
            {onUndo && (
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                title="Undo last batch rule change"
                aria-label="Undo"
                className="p-0.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-30 cursor-pointer disabled:cursor-default"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
            )}
            {onRedo && (
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                title="Redo batch rule change"
                aria-label="Redo"
                className="p-0.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-30 cursor-pointer disabled:cursor-default"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            )}
            {operations.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={onJumpToDiff}
                  className="text-[11px] font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Diff
                </button>
                <button
                  type="button"
                  onClick={onClearOperations}
                  className="text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer"
                >
                  Clear
                </button>
              </>
            )}
          </div>
        </div>

        {operations.length === 0 ? (
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            No batch rules queued. Add operations below to preview live diffs before exporting.
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-1 mt-1.5">
              {operations.map((op) => (
                <li
                  key={op.id}
                  className="flex items-center justify-between gap-1.5 px-2 py-1 rounded border border-[#DCDCDC] dark:border-[#2E343E] bg-white dark:bg-[#141619]"
                >
                  <label className="flex items-center gap-1.5 min-w-0 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={op.enabled !== false}
                      onChange={() => onToggleOperation(op.id)}
                      className="accent-[#0F4C81] dark:accent-blue-500 shrink-0"
                    />
                    <span
                      title={op.label}
                      className={`truncate font-mono text-[11px] ${
                        op.enabled === false
                          ? 'line-through text-zinc-400'
                          : 'text-zinc-800 dark:text-zinc-200'
                      }`}
                    >
                      {op.label}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onRemoveOperation(op.id)}
                    aria-label={`Remove ${op.label}`}
                    className="text-zinc-400 hover:text-rose-600 cursor-pointer shrink-0 p-0.5"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>

            {stats && (stats.modifiedRecords > 0 || stats.duplicatesRemoved > 0) && (
              <div className="mt-2 pt-2 border-t border-[#E5E5E5] dark:border-[#262B33] flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                <span>{stats.modifiedRecords} rec modified</span>
                {stats.fieldsAdded > 0 && (
                  <span className="text-emerald-700 dark:text-emerald-400">+{stats.fieldsAdded} added</span>
                )}
                {stats.fieldsDeleted > 0 && (
                  <span className="text-rose-700 dark:text-rose-400">-{stats.fieldsDeleted} deleted</span>
                )}
                {stats.fieldsModified > 0 && <span>{stats.fieldsModified} edited</span>}
                {stats.duplicatesRemoved > 0 && (
                  <span className="text-amber-700 dark:text-amber-400">{stats.duplicatesRemoved} deduped</span>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* 0. Saved Task Presets / Recipes (MarcEdit Task Lists) */}
      <div>
        <button
          type="button"
          onClick={() => toggleSection('presets')}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Bookmark className="h-3.5 w-3.5 text-zinc-400" />
            <span>Task Presets ({BUILTIN_PRESETS.length + savedPresets.length})</span>
          </span>
          {openSection === 'presets' ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>

        {openSection === 'presets' && (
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
              {[...savedPresets, ...BUILTIN_PRESETS].map((preset) => (
                <div
                  key={preset.id}
                  className="px-2 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] flex items-start justify-between gap-2"
                >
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
              ))}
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
                <button
                  type="button"
                  disabled={!presetName.trim() || operations.length === 0}
                  onClick={handleSaveCurrentPreset}
                  className="px-2.5 py-1 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black disabled:opacity-40 cursor-pointer shrink-0"
                >
                  Save
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={operations.length === 0}
                  onClick={handleExportPresetJson}
                  className="inline-flex items-center justify-center gap-1 py-1 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-700 dark:text-zinc-300 disabled:opacity-40 cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  <span>Export JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => importPresetRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1 py-1 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  <Upload className="h-3 w-3" />
                  <span>Import JSON</span>
                </button>
              </div>
              {presetMsg && <p className="text-[11px] text-emerald-700 dark:text-emerald-400">{presetMsg}</p>}
            </div>
          </div>
        )}
      </div>

      {/* 1. Subfield & Indicator Ops (Occurrence & Condition Targeted) */}
      <div>
        <button
          type="button"
          onClick={() => toggleSection('subfields')}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span>Subfield &amp; Indicator Ops</span>
          {openSection === 'subfields' ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>

        {openSection === 'subfields' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
            {/* Mode tabs */}
            <div className="grid grid-cols-4 rounded border border-[#D4D4D4] dark:border-[#323842] p-0.5 bg-[#EFEFEF] dark:bg-[#141619]">
              {(
                [
                  ['add', 'Add $'],
                  ['modify', 'Modify $'],
                  ['delete', 'Del $'],
                  ['indicators', 'Ind'],
                ] as [SubfieldOpMode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSfMode(m)}
                  className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                    sfMode === m
                      ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Target Tag + Subfield Code */}
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label htmlFor="sf-tag" className="block text-[10px] text-zinc-500 mb-0.5">
                  Tag{sfMode === 'modify' ? ' (* = all)' : ''}
                </label>
                <input
                  id="sf-tag"
                  type="text"
                  maxLength={3}
                  value={sfTag}
                  onChange={(e) => setSfTag(e.target.value)}
                  placeholder="700"
                  className={INPUT_CLS}
                />
              </div>

              {sfMode !== 'indicators' && (
                <div>
                  <label htmlFor="sf-code" className="block text-[10px] text-zinc-500 mb-0.5">
                    Subfield ${sfMode === 'modify' ? ' (opt)' : ''}
                  </label>
                  <input
                    id="sf-code"
                    type="text"
                    maxLength={2}
                    value={sfCode}
                    onChange={(e) => setSfCode(e.target.value)}
                    placeholder={sfMode === 'modify' ? 'all' : 'e'}
                    className={INPUT_CLS}
                  />
                </div>
              )}
            </div>

            {/* Occurrence selector (handles repeated 100 / 700 / 650 / 856) */}
            <OccurrenceSelector
              idPrefix="sf"
              occurrence={sfOcc}
              occurrenceNumber={sfOccNum}
              onOccurrenceChange={setSfOcc}
              onNumberChange={setSfOccNum}
            />

            {/* Mode-specific inputs */}
            {sfMode === 'add' && (
              <>
                <div>
                  <label htmlFor="sf-add-val" className="block text-[10px] text-zinc-500 mb-0.5">
                    Value to insert
                  </label>
                  <input
                    id="sf-add-val"
                    type="text"
                    value={sfValue}
                    onChange={(e) => setSfValue(e.target.value)}
                    placeholder="author."
                    className={INPUT_CLS}
                  />
                </div>
                <div className="flex items-end gap-1.5">
                  <div className="flex-1">
                    <label htmlFor="sf-pos" className="block text-[10px] text-zinc-500 mb-0.5">
                      Position in field
                    </label>
                    <select
                      id="sf-pos"
                      value={sfPosition}
                      onChange={(e) =>
                        setSfPosition(e.target.value as 'end' | 'start' | 'before' | 'after')
                      }
                      className={INPUT_CLS}
                    >
                      <option value="end">At end of field</option>
                      <option value="start">At start of field</option>
                      <option value="before">Before $x</option>
                      <option value="after">After $x</option>
                    </select>
                  </div>
                  {(sfPosition === 'before' || sfPosition === 'after') && (
                    <div className="w-16 shrink-0">
                      <label htmlFor="sf-anchor" className="block text-[10px] text-zinc-500 mb-0.5">
                        Anchor $
                      </label>
                      <input
                        id="sf-anchor"
                        type="text"
                        maxLength={2}
                        value={sfAnchor}
                        onChange={(e) => setSfAnchor(e.target.value)}
                        placeholder="a"
                        className={INPUT_CLS}
                      />
                    </div>
                  )}
                </div>
                <label className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sfOnlyIfMissing}
                    onChange={(e) => setSfOnlyIfMissing(e.target.checked)}
                    className="accent-[#0F4C81]"
                  />
                  <span>Only if subfield is missing on that occurrence</span>
                </label>
              </>
            )}

            {sfMode === 'modify' && (
              <>
                <div>
                  <label htmlFor="mod-action" className="block text-[10px] text-zinc-500 mb-0.5">
                    Action
                  </label>
                  <select
                    id="mod-action"
                    value={modAction}
                    onChange={(e) =>
                      setModAction(e.target.value as 'replace' | 'set' | 'prepend' | 'append')
                    }
                    className={INPUT_CLS}
                  >
                    <option value="replace">Find &amp; Replace</option>
                    <option value="set">Overwrite entire value</option>
                    <option value="prepend">Prepend text</option>
                    <option value="append">Append text</option>
                  </select>
                </div>

                {modAction === 'replace' ? (
                  <>
                    <div>
                      <label htmlFor="mod-find" className="block text-[10px] text-zinc-500 mb-0.5">
                        Find
                      </label>
                      <input
                        id="mod-find"
                        type="text"
                        value={modFind}
                        onChange={(e) => setModFind(e.target.value)}
                        placeholder="http://"
                        className={INPUT_CLS}
                      />
                    </div>
                    <div>
                      <label htmlFor="mod-rep" className="block text-[10px] text-zinc-500 mb-0.5">
                        Replace with
                      </label>
                      <input
                        id="mod-rep"
                        type="text"
                        value={modReplace}
                        onChange={(e) => setModReplace(e.target.value)}
                        placeholder="https://"
                        className={INPUT_CLS}
                      />
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-zinc-600 dark:text-zinc-400">
                      <label className="flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={modRegex}
                          onChange={(e) => setModRegex(e.target.checked)}
                          className="accent-[#0F4C81]"
                        />
                        <span>Regex</span>
                      </label>
                      <label className="flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={modCase}
                          onChange={(e) => setModCase(e.target.checked)}
                          className="accent-[#0F4C81]"
                        />
                        <span>Match case</span>
                      </label>
                    </div>
                  </>
                ) : (
                  <div>
                    <label htmlFor="mod-val" className="block text-[10px] text-zinc-500 mb-0.5">
                      {modAction === 'set'
                        ? 'New value'
                        : modAction === 'prepend'
                          ? 'Text to prepend'
                          : 'Text to append'}
                    </label>
                    <input
                      id="mod-val"
                      type="text"
                      value={modReplace}
                      onChange={(e) => setModReplace(e.target.value)}
                      placeholder={modAction === 'set' ? 'editor.' : 'Text…'}
                      className={INPUT_CLS}
                    />
                  </div>
                )}
              </>
            )}

            {sfMode === 'delete' && (
              <>
                <div>
                  <label htmlFor="del-sf-match" className="block text-[10px] text-zinc-500 mb-0.5">
                    Only if subfield value matches (optional)
                  </label>
                  <input
                    id="del-sf-match"
                    type="text"
                    value={delSfMatch}
                    onChange={(e) => setDelSfMatch(e.target.value)}
                    placeholder="Leave blank to delete all"
                    className={INPUT_CLS}
                  />
                </div>
                {delSfMatch && (
                  <div className="flex items-center gap-3 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={delSfRegex}
                        onChange={(e) => setDelSfRegex(e.target.checked)}
                        className="accent-[#0F4C81]"
                      />
                      <span>Regex</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={delSfCase}
                        onChange={(e) => setDelSfCase(e.target.checked)}
                        className="accent-[#0F4C81]"
                      />
                      <span>Match case</span>
                    </label>
                  </div>
                )}
              </>
            )}

            {sfMode === 'indicators' && (
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label htmlFor="edit-ind1" className="block text-[10px] text-zinc-500 mb-0.5">
                    New Ind 1 (blank=keep)
                  </label>
                  <input
                    id="edit-ind1"
                    type="text"
                    maxLength={1}
                    value={editInd1}
                    onChange={(e) => setEditInd1(e.target.value)}
                    placeholder="e.g. 1 or \"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label htmlFor="edit-ind2" className="block text-[10px] text-zinc-500 mb-0.5">
                    New Ind 2 (blank=keep)
                  </label>
                  <input
                    id="edit-ind2"
                    type="text"
                    maxLength={1}
                    value={editInd2}
                    onChange={(e) => setEditInd2(e.target.value)}
                    placeholder="e.g. 0 or \"
                    className={INPUT_CLS}
                  />
                </div>
              </div>
            )}

            {/* Collapsible Condition Filter (Ind1 / Ind2 / Where Subfield/Content) */}
            <div className="border-t border-[#EBEBEB] dark:border-[#242932] pt-1.5">
              <button
                type="button"
                onClick={() => setShowCondFilter((v) => !v)}
                className="w-full flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1">
                  <Filter className="h-3 w-3" />
                  <span>
                    Condition filter
                    {hasActiveCondFilter ? ' (active)' : ' (optional)'}
                  </span>
                </span>
                {showCondFilter ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>

              {showCondFilter && (
                <div className="mt-2 p-2 rounded border border-[#E0E0E0] dark:border-[#2C313A] bg-[#F8F8F8] dark:bg-[#141619] flex flex-col gap-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label htmlFor="cond-ind1" className="block text-[10px] text-zinc-500 mb-0.5">
                        Match Ind 1
                      </label>
                      <input
                        id="cond-ind1"
                        type="text"
                        maxLength={1}
                        value={condInd1}
                        onChange={(e) => setCondInd1(e.target.value)}
                        placeholder="any (\=blank)"
                        className={INPUT_CLS}
                      />
                    </div>
                    <div>
                      <label htmlFor="cond-ind2" className="block text-[10px] text-zinc-500 mb-0.5">
                        Match Ind 2
                      </label>
                      <input
                        id="cond-ind2"
                        type="text"
                        maxLength={1}
                        value={condInd2}
                        onChange={(e) => setCondInd2(e.target.value)}
                        placeholder="any (\=blank)"
                        className={INPUT_CLS}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="cond-where" className="block text-[10px] text-zinc-500 mb-0.5">
                      Where field…
                    </label>
                    <select
                      id="cond-where"
                      value={condWhereOp}
                      onChange={(e) => setCondWhereOp(e.target.value as WhereOperator)}
                      className={INPUT_CLS}
                    >
                      <option value="">No content condition</option>
                      <option value="contains">Contains text</option>
                      <option value="notContains">Does not contain text</option>
                      <option value="regex">Matches regex</option>
                      <option value="missingSubfield">Is missing subfield $x</option>
                      <option value="hasSubfield">Has subfield $x</option>
                    </select>
                  </div>

                  {condWhereOp && (
                    <div className="flex items-end gap-1.5">
                      <div className="w-16 shrink-0">
                        <label htmlFor="cond-sub" className="block text-[10px] text-zinc-500 mb-0.5">
                          In $
                        </label>
                        <input
                          id="cond-sub"
                          type="text"
                          maxLength={2}
                          value={condWhereSub}
                          onChange={(e) => setCondWhereSub(e.target.value)}
                          placeholder={
                            condWhereOp === 'missingSubfield' || condWhereOp === 'hasSubfield'
                              ? 'e'
                              : 'any'
                          }
                          className={INPUT_CLS}
                        />
                      </div>

                      {(condWhereOp === 'contains' ||
                        condWhereOp === 'notContains' ||
                        condWhereOp === 'regex') && (
                        <div className="flex-1 min-w-0">
                          <label htmlFor="cond-val" className="block text-[10px] text-zinc-500 mb-0.5">
                            Match text
                          </label>
                          <input
                            id="cond-val"
                            type="text"
                            value={condWhereVal}
                            onChange={(e) => setCondWhereVal(e.target.value)}
                            placeholder="Falola"
                            className={INPUT_CLS}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {(condWhereOp === 'contains' ||
                    condWhereOp === 'notContains' ||
                    condWhereOp === 'regex') && (
                    <label className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={condWhereCase}
                        onChange={(e) => setCondWhereCase(e.target.checked)}
                        className="accent-[#0F4C81]"
                      />
                      <span>Condition match case</span>
                    </label>
                  )}

                  {hasActiveCondFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setCondInd1('');
                        setCondInd2('');
                        setCondWhereOp('');
                        setCondWhereSub('');
                        setCondWhereVal('');
                        setCondWhereCase(false);
                      }}
                      className="self-end text-[10px] text-zinc-500 hover:text-rose-600 cursor-pointer"
                    >
                      Reset filter
                    </button>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleQueueSubfieldOp}
              disabled={isSubfieldSubmitDisabled}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                Queue{' '}
                {sfMode === 'add'
                  ? 'Add Subfield'
                  : sfMode === 'modify'
                    ? 'Modify Subfield'
                    : sfMode === 'delete'
                      ? 'Delete Subfield'
                      : 'Edit Indicators'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 2. Quick Fixes & Deduplication */}
      <div>
        <button
          type="button"
          onClick={() => toggleSection('quick')}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span>Quick Fixes &amp; RDA / Dedup</span>
          {openSection === 'quick' ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>
        {openSection === 'quick' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-1.5">
            <button
              type="button"
              disabled={hasQuickOp('fixRepeatable100')}
              onClick={() =>
                onAddOperation({
                  id: generateId(),
                  enabled: true,
                  type: 'fixRepeatable100',
                  label: 'Move extra 100 → 700 (keep 1st)',
                })
              }
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Fix multiple 100 → 700
              </div>
              <div className="text-[11px] text-zinc-500">
                Keeps 1st 100 (Main Entry); converts 2nd+ 100 authors to 700.
              </div>
            </button>

            <button
              type="button"
              disabled={hasQuickOp('fixIndicators')}
              onClick={() =>
                onAddOperation({
                  id: generateId(),
                  enabled: true,
                  type: 'fixIndicators',
                  label: 'Fix 245 non-filing indicators',
                })
              }
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Fix 245 non-filing indicators
              </div>
              <div className="text-[11px] text-zinc-500">
                Sets 2nd indicator for The (4), An (3), A (2), etc.
              </div>
            </button>

            <button
              type="button"
              disabled={hasQuickOp('generateRda')}
              onClick={() =>
                onAddOperation({
                  id: generateId(),
                  enabled: true,
                  type: 'generateRda',
                  label: 'Generate RDA 336/337/338',
                })
              }
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Generate RDA 336 / 337 / 338
              </div>
              <div className="text-[11px] text-zinc-500">
                Auto-detects online resource vs print per record.
              </div>
            </button>

            <button
              type="button"
              disabled={hasQuickOp('normalizeLeader')}
              onClick={() =>
                onAddOperation({
                  id: generateId(),
                  enabled: true,
                  type: 'normalizeLeader',
                  label: 'Normalize Leader (UTF-8 / 24 chars)',
                })
              }
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Normalize Leader &amp; UTF-8
              </div>
              <div className="text-[11px] text-zinc-500">
                Pads Leader to 24 bytes and sets UTF-8 flag (pos 9 = a).
              </div>
            </button>

            <button
              type="button"
              disabled={hasQuickOp('normalizeIsbn')}
              onClick={() =>
                onAddOperation({
                  id: generateId(),
                  enabled: true,
                  type: 'normalizeIsbn',
                  label: 'Normalize ISBN-10 → ISBN-13 (020$a)',
                })
              }
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Normalize ISBN-10 → ISBN-13
              </div>
              <div className="text-[11px] text-zinc-500">
                Converts 10-digit ISBNs to ISBN-13 &amp; cleans hyphens in 020$a.
              </div>
            </button>

            <button
              type="button"
              disabled={hasQuickOp('generate008')}
              onClick={() =>
                onAddOperation({
                  id: generateId(),
                  enabled: true,
                  type: 'generate008',
                  label: 'Generate 008 fixed field (if missing)',
                })
              }
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Generate 008 Fixed Field
              </div>
              <div className="text-[11px] text-zinc-500">
                Builds 40-char 008 from pub year (264/260), online status &amp; lang.
              </div>
            </button>

            <div className="pt-1.5 mt-1 border-t border-[#EBEBEB] dark:border-[#242932] flex items-center gap-1.5">
              <select
                aria-label="Deduplicate key"
                value={dedupBy}
                onChange={(e) => setDedupBy(e.target.value as '001' | '020' | '245')}
                className="flex-1 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-mono text-zinc-800 dark:text-zinc-200"
              >
                <option value="001">Dedup by 001 (Control #)</option>
                <option value="020">Dedup by 020$a (ISBN)</option>
                <option value="245">Dedup by 245$a (Title)</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  onAddOperation({
                    id: generateId(),
                    enabled: true,
                    type: 'deduplicate',
                    by: dedupBy,
                    label: `Deduplicate by =${dedupBy}`,
                  })
                }
                className="px-2.5 py-1 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 cursor-pointer shrink-0"
              >
                Add
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 3. Add / Delete Whole Field */}
      <div>
        <button
          type="button"
          onClick={() => toggleSection('addDelete')}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span>Add / Delete Field</span>
          {openSection === 'addDelete' ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>
        {openSection === 'addDelete' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
            <div className="grid grid-cols-2 rounded border border-[#D4D4D4] dark:border-[#323842] p-0.5 bg-[#EFEFEF] dark:bg-[#141619]">
              <button
                type="button"
                onClick={() => setFieldAction('delete')}
                className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                  fieldAction === 'delete'
                    ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500'
                }`}
              >
                Delete Field
              </button>
              <button
                type="button"
                onClick={() => setFieldAction('add')}
                className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                  fieldAction === 'add'
                    ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500'
                }`}
              >
                Add Field
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <div>
                <label htmlFor="op-field-tag" className="block text-[10px] text-zinc-500 mb-0.5">
                  Tag
                </label>
                <input
                  id="op-field-tag"
                  type="text"
                  maxLength={3}
                  value={fieldTag}
                  onChange={(e) => setFieldTag(e.target.value)}
                  placeholder="938"
                  className={INPUT_CLS}
                />
              </div>
              {fieldAction === 'add' ? (
                <>
                  <div>
                    <label htmlFor="op-ind1" className="block text-[10px] text-zinc-500 mb-0.5">
                      Ind 1
                    </label>
                    <input
                      id="op-ind1"
                      type="text"
                      maxLength={1}
                      value={fieldInd1}
                      onChange={(e) => setFieldInd1(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="op-ind2" className="block text-[10px] text-zinc-500 mb-0.5">
                      Ind 2
                    </label>
                    <input
                      id="op-ind2"
                      type="text"
                      maxLength={1}
                      value={fieldInd2}
                      onChange={(e) => setFieldInd2(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label htmlFor="del-ind1" className="block text-[10px] text-zinc-500 mb-0.5">
                      Ind 1 (opt)
                    </label>
                    <input
                      id="del-ind1"
                      type="text"
                      maxLength={1}
                      value={deleteInd1Filter}
                      onChange={(e) => setDeleteInd1Filter(e.target.value)}
                      placeholder="any"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="del-ind2" className="block text-[10px] text-zinc-500 mb-0.5">
                      Ind 2 (opt)
                    </label>
                    <input
                      id="del-ind2"
                      type="text"
                      maxLength={1}
                      value={deleteInd2Filter}
                      onChange={(e) => setDeleteInd2Filter(e.target.value)}
                      placeholder="any"
                      className={INPUT_CLS}
                    />
                  </div>
                </>
              )}
            </div>

            {fieldAction === 'add' ? (
              <>
                <div>
                  <label htmlFor="op-field-content" className="block text-[10px] text-zinc-500 mb-0.5">
                    Field Data (subfields, e.g. $aDoe, Jane$eauthor.)
                  </label>
                  <input
                    id="op-field-content"
                    type="text"
                    value={fieldContent}
                    onChange={(e) => setFieldContent(e.target.value)}
                    placeholder="$aValue$bSecond"
                    className={INPUT_CLS}
                  />
                </div>
                <label className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fieldOnlyIfMissing}
                    onChange={(e) => setFieldOnlyIfMissing(e.target.checked)}
                    className="accent-[#0F4C81]"
                  />
                  <span>Add only if tag is missing</span>
                </label>
              </>
            ) : (
              <>
                <OccurrenceSelector
                  idPrefix="del-field"
                  occurrence={deleteOcc}
                  occurrenceNumber={deleteOccNum}
                  onOccurrenceChange={setDeleteOcc}
                  onNumberChange={setDeleteOccNum}
                />
                <div>
                  <label htmlFor="op-del-match" className="block text-[10px] text-zinc-500 mb-0.5">
                    Only if content contains (optional)
                  </label>
                  <input
                    id="op-del-match"
                    type="text"
                    value={deleteMatchText}
                    onChange={(e) => setDeleteMatchText(e.target.value)}
                    placeholder="Leave blank to delete matched occurrences"
                    className={INPUT_CLS}
                  />
                </div>
                {deleteMatchText && (
                  <label className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deleteRegex}
                      onChange={(e) => setDeleteRegex(e.target.checked)}
                      className="accent-[#0F4C81]"
                    />
                    <span>Use Regular Expression</span>
                  </label>
                )}
              </>
            )}

            <button
              type="button"
              onClick={handleAddFieldOp}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Queue {fieldAction === 'add' ? 'Add Field' : 'Delete Field'}</span>
            </button>
          </div>
        )}
      </div>

      {/* 4. Proxy URL Builder (856$u) */}
      <div>
        <button
          type="button"
          onClick={() => toggleSection('proxy')}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span>Proxy URL Builder (856$u)</span>
          {openSection === 'proxy' ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>
        {openSection === 'proxy' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
            <div>
              <label htmlFor="proxy-prefix" className="block text-[10px] text-zinc-500 mb-0.5">
                EZproxy / OpenAthens Prefix
              </label>
              <input
                id="proxy-prefix"
                type="text"
                value={proxyPrefix}
                onChange={(e) => setProxyPrefix(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="proxy-ind2" className="block text-[10px] text-zinc-500 mb-0.5">
                Target 856 relationship (Ind 2)
              </label>
              <select
                id="proxy-ind2"
                value={proxyInd2Filter}
                onChange={(e) => setProxyInd2Filter(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">All 856 fields</option>
                <option value="0">Ind2 = 0 (Full-text resource only)</option>
                <option value="1">Ind2 = 1 (Version of resource)</option>
                <option value="2">Ind2 = 2 (Related / cover link)</option>
              </select>
            </div>
            <div>
              <label htmlFor="proxy-note" className="block text-[10px] text-zinc-500 mb-0.5">
                Public Note 856$z (optional)
              </label>
              <input
                id="proxy-note"
                type="text"
                value={proxyNote}
                onChange={(e) => setProxyNote(e.target.value)}
                placeholder="Click for institutional access"
                className={INPUT_CLS}
              />
            </div>
            <button
              type="button"
              onClick={handleAddProxyOp}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Queue 856 Proxy Rule</span>
            </button>
          </div>
        )}
      </div>

      {/* 5. Swap / Copy Field (with Occurrence Targeting) */}
      <div>
        <button
          type="button"
          onClick={() => toggleSection('swap')}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span>Swap / Copy Field</span>
          {openSection === 'swap' ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>
        {openSection === 'swap' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label htmlFor="swap-src" className="block text-[10px] text-zinc-500 mb-0.5">
                  From Tag
                </label>
                <input
                  id="swap-src"
                  type="text"
                  maxLength={3}
                  value={swapSourceTag}
                  onChange={(e) => setSwapSourceTag(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="swap-src-sub" className="block text-[10px] text-zinc-500 mb-0.5">
                  Subfield (opt)
                </label>
                <input
                  id="swap-src-sub"
                  type="text"
                  maxLength={1}
                  value={swapSourceSub}
                  onChange={(e) => setSwapSourceSub(e.target.value)}
                  placeholder="all"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="swap-tgt" className="block text-[10px] text-zinc-500 mb-0.5">
                  To Tag
                </label>
                <input
                  id="swap-tgt"
                  type="text"
                  maxLength={3}
                  value={swapTargetTag}
                  onChange={(e) => setSwapTargetTag(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="swap-tgt-sub" className="block text-[10px] text-zinc-500 mb-0.5">
                  Subfield (opt)
                </label>
                <input
                  id="swap-tgt-sub"
                  type="text"
                  maxLength={1}
                  value={swapTargetSub}
                  onChange={(e) => setSwapTargetSub(e.target.value)}
                  placeholder="same"
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <OccurrenceSelector
              idPrefix="swap"
              occurrence={swapOcc}
              occurrenceNumber={swapOccNum}
              onOccurrenceChange={setSwapOcc}
              onNumberChange={setSwapOccNum}
            />

            <div className="flex items-center gap-3 text-[11px] text-zinc-600 dark:text-zinc-400">
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="swap-mode"
                  checked={swapMode === 'move'}
                  onChange={() => setSwapMode('move')}
                  className="accent-[#0F4C81]"
                />
                <span>Move (delete source)</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="swap-mode"
                  checked={swapMode === 'copy'}
                  onChange={() => setSwapMode('copy')}
                  className="accent-[#0F4C81]"
                />
                <span>Copy</span>
              </label>
            </div>
            <button
              type="button"
              onClick={handleAddSwapOp}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Queue Swap / Copy</span>
            </button>
          </div>
        )}
      </div>

      {/* 6. Koha 952 Holdings Builder */}
      <div>
        <button
          type="button"
          onClick={() => toggleSection('koha')}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span>Koha 952 Holdings Builder</span>
          {openSection === 'koha' ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>
        {openSection === 'koha' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label htmlFor="koha-a" className="block text-[10px] text-zinc-500 mb-0.5">
                  $a Home Branch
                </label>
                <input
                  id="koha-a"
                  type="text"
                  value={kohaHome}
                  onChange={(e) => setKohaHome(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="koha-b" className="block text-[10px] text-zinc-500 mb-0.5">
                  $b Holding Branch
                </label>
                <input
                  id="koha-b"
                  type="text"
                  value={kohaHold}
                  onChange={(e) => setKohaHold(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="koha-c" className="block text-[10px] text-zinc-500 mb-0.5">
                  $c Shelving Loc
                </label>
                <input
                  id="koha-c"
                  type="text"
                  value={kohaLoc}
                  onChange={(e) => setKohaLoc(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="koha-y" className="block text-[10px] text-zinc-500 mb-0.5">
                  $y Item Type
                </label>
                <input
                  id="koha-y"
                  type="text"
                  value={kohaType}
                  onChange={(e) => setKohaType(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
            </div>
            <div>
              <label htmlFor="koha-o" className="block text-[10px] text-zinc-500 mb-0.5">
                $o Call Number Source
              </label>
              <select
                id="koha-o"
                value={kohaCallSrc}
                onChange={(e) => setKohaCallSrc(e.target.value as 'auto' | '050' | '082' | 'none')}
                className={INPUT_CLS}
              >
                <option value="auto">Auto (050 → 082 → 090)</option>
                <option value="050">050 (Library of Congress)</option>
                <option value="082">082 (Dewey Decimal)</option>
                <option value="none">None</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label htmlFor="koha-p" className="block text-[10px] text-zinc-500 mb-0.5">
                  $p Barcode Prefix
                </label>
                <input
                  id="koha-p"
                  type="text"
                  value={kohaBarcodePrefix}
                  onChange={(e) => setKohaBarcodePrefix(e.target.value)}
                  placeholder="Optional"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="koha-start" className="block text-[10px] text-zinc-500 mb-0.5">
                  Start #
                </label>
                <input
                  id="koha-start"
                  type="number"
                  min={1}
                  value={kohaBarcodeStart}
                  onChange={(e) => setKohaBarcodeStart(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
              <input
                type="checkbox"
                checked={kohaOnlyMissing}
                onChange={(e) => setKohaOnlyMissing(e.target.checked)}
                className="accent-[#0F4C81]"
              />
              <span>Skip records that already have 952</span>
            </label>
            <button
              type="button"
              onClick={handleAddKohaOp}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Queue Koha 952 Rule</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
