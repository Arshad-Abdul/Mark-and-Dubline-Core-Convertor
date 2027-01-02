import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Filter,
  GripVertical,
  Plus,
  Redo2,
  Trash2,
  Undo2,
} from 'lucide-react';
import type {
  FieldOccurrenceMode,
  FieldTargetFilters,
  HoldingsFilterMode,
  KohaHoldingsSummary,
  LibraryDefaults,
  MarcOperation,
  OperationStats,
  WhereOperator,
} from '../types';
import { generateId, REORDER_MIME } from '../utils';
import { loadLibraryDefaults } from '../constants/marcPresets';
import MarcPresetsSection from './marc/MarcPresetsSection';
import MarcQuickFixesSection from './marc/MarcQuickFixesSection';
import MarcDeleteRecordsSection from './marc/MarcDeleteRecordsSection';
import MarcFixedFieldsSection from './marc/MarcFixedFieldsSection';
import MarcKoha952Section from './marc/MarcKoha952Section';
import HoverTip from './HoverTip';

interface MarcBatchToolsPanelProps {
  operations: MarcOperation[];
  stats?: OperationStats;
  holdingsSummary?: KohaHoldingsSummary | null;
  totalRecords?: number;
  activeRecordIndex?: number;
  activeRecordOrigIndex?: number;
  selectedRecordIndices?: number[];
  selectedRecordOrigIndices?: number[];
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onAddOperation: (op: MarcOperation) => void;
  onApplyPreset: (ops: MarcOperation[], mode: 'replace' | 'append') => boolean | void;
  onToggleOperation: (id: string) => void;
  onMoveOperation?: (index: number, direction: -1 | 1) => void;
  onReorderOperation?: (fromIndex: number, toIndex: number) => void;
  onRemoveOperation: (id: string) => void;
  onClearOperations: () => void;
  onJumpToDiff: () => void;
  onQuickFilterHoldings?: (mode: 'has952' | 'missing952' | 'multi952' | 'missingBarcode' | 'duplicateBarcode') => void;
  onOpenHoldingsTab?: (filter?: HoldingsFilterMode) => void;
}

type ToolSection =
  | 'presets'
  | 'quick'
  | 'fixedFields'
  | 'subfields'
  | 'addDelete'
  | 'deleteRecords'
  | 'proxy'
  | 'swap'
  | 'koha';
type SubfieldOpMode = 'add' | 'modify' | 'delete' | 'indicators';

const INPUT_CLS =
  'w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

const SELECT_CLS =
  'w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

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
    <HoverTip
      side="left"
      block
      heading="Target Specific Occurrence"
      text="When a record repeats the same tag (like multiple 700 authors, 650 subjects, or 856 links), choose whether this rule edits every copy, only #1, only #2+, only the last one, or a specific #N."
    >
      <div className="w-full flex items-end gap-1.5">
        <div className="flex-1">
          <label htmlFor={`${idPrefix}-occ`} className="block text-[11px] text-zinc-500 mb-0.5">
            Which occurrence?
          </label>
          <select
            id={`${idPrefix}-occ`}
            value={occurrence}
            onChange={(e) => onOccurrenceChange(e.target.value as FieldOccurrenceMode)}
            className={SELECT_CLS}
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
            <label htmlFor={`${idPrefix}-occ-n`} className="block text-[11px] text-zinc-500 mb-0.5">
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
    </HoverTip>
  );
}

export default function MarcBatchToolsPanel({
  operations,
  stats,
  holdingsSummary,
  totalRecords = 0,
  activeRecordIndex = 0,
  activeRecordOrigIndex,
  selectedRecordIndices = [],
  selectedRecordOrigIndices = [],
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onAddOperation,
  onApplyPreset,
  onToggleOperation,
  onMoveOperation,
  onReorderOperation,
  onRemoveOperation,
  onClearOperations,
  onJumpToDiff,
  onQuickFilterHoldings,
  onOpenHoldingsTab,
}: MarcBatchToolsPanelProps) {
  const [openSection, setOpenSection] = useState<ToolSection | null>(null);
  const [libraryDefaults, setLibraryDefaults] = useState<LibraryDefaults>(loadLibraryDefaults);
  const [armedOpIdx, setArmedOpIdx] = useState<number | null>(null);
  useEffect(() => {
    if (armedOpIdx === null) return;
    const reset = () => setArmedOpIdx(null);
    window.addEventListener('mouseup', reset);
    return () => window.removeEventListener('mouseup', reset);
  }, [armedOpIdx]);
  const [dragOpIdx, setDragOpIdx] = useState<number | null>(null);
  const [overOpIdx, setOverOpIdx] = useState<number | null>(null);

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
  const [deleteCaseSensitive, setDeleteCaseSensitive] = useState(false);
  const [deleteOcc, setDeleteOcc] = useState<FieldOccurrenceMode>('all');
  const [deleteOccNum, setDeleteOccNum] = useState('2');
  const [deleteInd1Filter, setDeleteInd1Filter] = useState('');
  const [deleteInd2Filter, setDeleteInd2Filter] = useState('');

  // Proxy URL builder (leave blank unless user saved a proxyPrefix in Library Defaults)
  const [proxyPrefix, setProxyPrefix] = useState(() => libraryDefaults.proxyPrefix || '');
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

  const handleChangeLibraryDefaults = (next: LibraryDefaults) => {
    setLibraryDefaults(next);
    if (next.proxyPrefix.trim()) {
      setProxyPrefix(next.proxyPrefix.trim());
    }
  };

  const toggleSection = (key: ToolSection) => {
    setOpenSection((prev) => (prev === key ? null : key));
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
      const cleanWhereSub = condWhereSub.trim().replace(/^\$/, '');
      const needsVal =
        condWhereOp === 'contains' || condWhereOp === 'notContains' || condWhereOp === 'regex';
      const needsSub = condWhereOp === 'missingSubfield' || condWhereOp === 'hasSubfield';
      const validCond =
        (needsVal && condWhereVal.trim().length > 0) ||
        (needsSub && /^[0-9A-Za-z]$/.test(cleanWhereSub));
      if (validCond) {
        filters.whereOperator = condWhereOp;
        if (cleanWhereSub) filters.whereSubfield = cleanWhereSub[0];
        if (needsVal) {
          filters.whereValue = condWhereVal;
          filters.whereCaseSensitive = condWhereCase;
        }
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
      const i1 = editInd1;
      const i2 = editInd2;
      if (i1 === '' && i2 === '') return;

      const disp1 = i1 === '' ? '·' : i1 === ' ' ? '\\' : i1[0];
      const disp2 = i2 === '' ? '·' : i2 === ' ' ? '\\' : i2[0];
      onAddOperation({
        id: generateId(),
        enabled: true,
        type: 'editIndicators',
        tag: rawTag,
        ind1: i1 !== '' ? i1[0] : undefined,
        ind2: i2 !== '' ? i2[0] : undefined,
        ...filters,
        label: `Set Ind =${rawTag} → ${disp1}/${disp2}${suffix}`,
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
      if (deleteInd1Filter !== '') filters.ind1Filter = deleteInd1Filter[0];
      if (deleteInd2Filter !== '') filters.ind2Filter = deleteInd2Filter[0];
      const suffix = formatTargetSuffix(filters);

      onAddOperation({
        id: generateId(),
        enabled: true,
        type: 'deleteField',
        tag: cleanTag,
        matchText: deleteMatchText.trim() || undefined,
        useRegex: deleteRegex,
        caseSensitive: deleteCaseSensitive || undefined,
        ...filters,
        label: deleteMatchText.trim()
          ? `Delete =${cleanTag} matching "${deleteMatchText.trim()}"${suffix}`
          : `Delete =${cleanTag}${suffix || ' (all)'}`,
      });
    } else {
      const isCtrl = /^00[1-9]$/.test(cleanTag);
      const content = isCtrl ? fieldContent : fieldContent.trim();
      if (!content.trim() || (!isCtrl && /^\$[0-9A-Za-z]$/.test(content))) return;
      onAddOperation({
        id: generateId(),
        enabled: true,
        type: 'addField',
        tag: cleanTag,
        ind1: fieldInd1 || '\\',
        ind2: fieldInd2 || '\\',
        content,
        onlyIfMissing: fieldOnlyIfMissing,
        label: `Add =${cleanTag} ${content.trim().slice(0, 26)}`,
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

  const sfTagClean = sfTag.trim();
  const isLdrSfTag = sfTagClean.toUpperCase() === 'LDR';
  const isControlSfTag = /^00[1-9]$/.test(sfTagClean) || isLdrSfTag;
  const isValidSfTag3 = /^[0-9A-Za-z]{3}$/.test(sfTagClean) && !isLdrSfTag;
  const cleanSfCodeForValidation = sfCode.trim().replace(/^\$/, '');
  const isCondWhereIncomplete =
    Boolean(condWhereOp) &&
    (((condWhereOp === 'contains' || condWhereOp === 'notContains' || condWhereOp === 'regex') &&
      !condWhereVal.trim()) ||
      ((condWhereOp === 'missingSubfield' || condWhereOp === 'hasSubfield') &&
        !/^[0-9A-Za-z]$/.test(condWhereSub.trim().replace(/^\$/, ''))));
  const isSubfieldSubmitDisabled =
    isCondWhereIncomplete ||
    (sfMode === 'add' &&
      (!isValidSfTag3 || isControlSfTag || !/^[0-9A-Za-z]$/.test(cleanSfCodeForValidation))) ||
    (sfMode === 'modify' &&
      ((sfTagClean !== '' && sfTagClean !== '*' && !isValidSfTag3) ||
        (cleanSfCodeForValidation !== '' && !/^[0-9A-Za-z]$/.test(cleanSfCodeForValidation)) ||
        (modAction === 'replace' && !modFind) ||
        ((modAction === 'prepend' || modAction === 'append') && !modReplace))) ||
    (sfMode === 'delete' &&
      (!isValidSfTag3 || isControlSfTag || !/^[0-9A-Za-z]$/.test(cleanSfCodeForValidation))) ||
    (sfMode === 'indicators' &&
      (!isValidSfTag3 || isControlSfTag || (editInd1 === '' && editInd2 === '')));

  const fieldTagClean = fieldTag.trim();
  const isFieldLdrTag = fieldTagClean.toUpperCase() === 'LDR';
  const isFieldControlTag = /^00[1-9]$/.test(fieldTagClean);
  const isFieldOpDisabled =
    !/^[0-9A-Za-z]{3}$/.test(fieldTagClean) ||
    isFieldLdrTag ||
    (fieldAction === 'add' &&
      (!fieldContent.trim() || (!isFieldControlTag && /^\$[0-9A-Za-z]$/.test(fieldContent.trim()))));

  const isProxyDisabled = !proxyPrefix.trim() && !proxyNote.trim();

  const isSwapDisabled =
    !/^[0-9A-Za-z]{3}$/.test(swapSourceTag.trim()) ||
    swapSourceTag.trim().toUpperCase() === 'LDR' ||
    !/^[0-9A-Za-z]{3}$/.test(swapTargetTag.trim()) ||
    swapTargetTag.trim().toUpperCase() === 'LDR';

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
              <HoverTip side="left" text="Undo the last change to your queued batch rules.">
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={onUndo}
                  aria-label="Undo"
                  className="p-0.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
              </HoverTip>
            )}
            {onRedo && (
              <HoverTip side="left" text="Redo a batch rule change you just undid.">
                <button
                  type="button"
                  disabled={!canRedo}
                  onClick={onRedo}
                  aria-label="Redo"
                  className="p-0.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
              </HoverTip>
            )}
            {operations.length > 0 && (
              <>
                <HoverTip side="left" text="Inspect side-by-side before/after changes produced by your queued rules.">
                  <button
                    type="button"
                    onClick={onJumpToDiff}
                    className="text-[11px] font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Diff
                  </button>
                </HoverTip>
                <HoverTip side="left" text="Remove all queued batch rules and revert records to their unmodified state.">
                  <button
                    type="button"
                    onClick={onClearOperations}
                    className="text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer"
                  >
                    Clear
                  </button>
                </HoverTip>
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
              {operations.map((op, opIdx) => {
                const canDrag = Boolean(onReorderOperation && operations.length > 1);
                const isDragged = dragOpIdx === opIdx;
                const dropBefore =
                  overOpIdx === opIdx && dragOpIdx !== null && dragOpIdx > opIdx;
                const dropAfter =
                  overOpIdx === opIdx && dragOpIdx !== null && dragOpIdx < opIdx;
                return (
                <li
                  key={op.id}
                  draggable={canDrag && armedOpIdx === opIdx}
                  onDragStart={(e) => {
                    if (!canDrag || armedOpIdx !== opIdx) {
                      e.preventDefault();
                      return;
                    }
                    e.stopPropagation();
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData(REORDER_MIME, `op:${opIdx}`);
                    setDragOpIdx(opIdx);
                  }}
                  onDragOver={(e) => {
                    if (dragOpIdx === null) return;
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    if (overOpIdx !== opIdx) setOverOpIdx(opIdx);
                  }}
                  onDrop={(e) => {
                    if (dragOpIdx === null) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (onReorderOperation && dragOpIdx !== opIdx) {
                      onReorderOperation(dragOpIdx, opIdx);
                    }
                    setDragOpIdx(null);
                    setOverOpIdx(null);
                    setArmedOpIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragOpIdx(null);
                    setOverOpIdx(null);
                    setArmedOpIdx(null);
                  }}
                  className={`flex items-center justify-between gap-1 px-1.5 py-1 rounded border bg-white dark:bg-[#141619] ${
                    isDragged ? 'opacity-45' : ''
                  } ${
                    dropBefore
                      ? 'border-t-2 border-t-[#0F4C81] dark:border-t-blue-400 border-[#D8D8D8] dark:border-[#323842]'
                      : dropAfter
                        ? 'border-b-2 border-b-[#0F4C81] dark:border-b-blue-400 border-[#D8D8D8] dark:border-[#323842]'
                        : 'border-[#D8D8D8] dark:border-[#323842]'
                  }`}
                >
                  {canDrag && (
                    <button
                      type="button"
                      onMouseDown={() => setArmedOpIdx(opIdx)}
                      onMouseUp={() => setArmedOpIdx(null)}
                      onKeyDown={(e) => {
                        if (e.altKey && e.key === 'ArrowUp' && opIdx > 0) {
                          e.preventDefault();
                          e.stopPropagation();
                          onReorderOperation?.(opIdx, opIdx - 1);
                        } else if (
                          e.altKey &&
                          e.key === 'ArrowDown' &&
                          opIdx < operations.length - 1
                        ) {
                          e.preventDefault();
                          e.stopPropagation();
                          onReorderOperation?.(opIdx, opIdx + 1);
                        }
                      }}
                      title="Drag to reorder execution step (or Alt+↑ / Alt+↓)"
                      aria-label={`Drag to reorder ${op.label}`}
                      className="text-zinc-300 dark:text-zinc-600 hover:text-zinc-600 dark:hover:text-zinc-300 cursor-grab active:cursor-grabbing shrink-0 p-0.5"
                    >
                      <GripVertical className="h-3 w-3" />
                    </button>
                  )}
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
                  <div className="flex items-center gap-0.5 shrink-0">
                    {onMoveOperation && operations.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={opIdx === 0}
                          onClick={() => onMoveOperation(opIdx, -1)}
                          aria-label={`Move ${op.label} up`}
                          title="Move rule earlier"
                          className="text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-25 cursor-pointer disabled:cursor-default p-0.5"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={opIdx === operations.length - 1}
                          onClick={() => onMoveOperation(opIdx, 1)}
                          aria-label={`Move ${op.label} down`}
                          title="Move rule later"
                          className="text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-25 cursor-pointer disabled:cursor-default p-0.5"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveOperation(op.id)}
                      aria-label={`Remove ${op.label}`}
                      className="text-zinc-400 hover:text-rose-600 cursor-pointer p-0.5"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </li>
                );
              })}
            </ul>

            {stats &&
              (stats.modifiedRecords > 0 ||
                stats.duplicatesRemoved > 0 ||
                (stats.recordsDeleted ?? 0) > 0) && (
                <div className="mt-2 pt-2 border-t border-[#E5E5E5] dark:border-[#262B33] flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                  {stats.modifiedRecords > 0 && <span>{stats.modifiedRecords} rec modified</span>}
                  {stats.fieldsAdded > 0 && (
                    <span className="text-emerald-700 dark:text-emerald-400">+{stats.fieldsAdded} added</span>
                  )}
                  {stats.fieldsDeleted > 0 && (
                    <span className="text-rose-700 dark:text-rose-400">-{stats.fieldsDeleted} fields</span>
                  )}
                  {stats.fieldsModified > 0 && <span>{stats.fieldsModified} edited</span>}
                  {stats.duplicatesRemoved > 0 && (
                    <span className="text-amber-700 dark:text-amber-400">{stats.duplicatesRemoved} deduped</span>
                  )}
                  {(stats.recordsDeleted ?? 0) > 0 && (
                    <span className="text-rose-700 dark:text-rose-400 font-semibold">
                      -{stats.recordsDeleted} rec deleted
                    </span>
                  )}
                </div>
              )}
          </>
        )}
      </div>

      {/* 1. Subfield & Indicator Ops (Occurrence & Condition Targeted) */}
      <div>
        <HoverTip
          side="left"
          block
          heading="Subfield & Indicator Ops"
          text="Add, modify, find & replace, or delete a specific subfield ($a, $e, $u) or indicator across all records — with optional occurrence (#1, #2+) and content filters."
        >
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
        </HoverTip>

        {openSection === 'subfields' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
            {/* Mode tabs */}
            <div className="grid grid-cols-4 rounded border border-[#CECECE] dark:border-[#323842] p-0.5 bg-[#EFEFEF] dark:bg-[#141619]">
              {(
                [
                  ['add', 'Add $', 'Insert a new subfield (e.g. $e author.) into matching fields.'],
                  ['modify', 'Modify $', 'Find & replace, overwrite, prepend, or append text inside existing subfields.'],
                  ['delete', 'Del $', 'Remove a specific subfield (e.g. strip $c price from 020) from matching fields.'],
                  ['indicators', 'Ind', 'Change Indicator 1 and/or Indicator 2 on matching MARC tags.'],
                ] as [SubfieldOpMode, string, string][]
              ).map(([m, label, tip]) => (
                <HoverTip key={m} side="left" block text={tip}>
                  <button
                    type="button"
                    onClick={() => setSfMode(m)}
                    className={`w-full py-1 rounded text-[11px] font-medium cursor-pointer ${
                      sfMode === m
                        ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                </HoverTip>
              ))}
            </div>

            {/* Target Tag + Subfield Code */}
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label htmlFor="sf-tag" className="block text-[11px] text-zinc-500 mb-0.5">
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
                  <label htmlFor="sf-code" className="block text-[11px] text-zinc-500 mb-0.5">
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
                  <label htmlFor="sf-add-val" className="block text-[11px] text-zinc-500 mb-0.5">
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
                    <label htmlFor="sf-pos" className="block text-[11px] text-zinc-500 mb-0.5">
                      Position in field
                    </label>
                    <select
                      id="sf-pos"
                      value={sfPosition}
                      onChange={(e) =>
                        setSfPosition(e.target.value as 'end' | 'start' | 'before' | 'after')
                      }
                      className={SELECT_CLS}
                    >
                      <option value="end">At end of field</option>
                      <option value="start">At start of field</option>
                      <option value="before">Before $x</option>
                      <option value="after">After $x</option>
                    </select>
                  </div>
                  {(sfPosition === 'before' || sfPosition === 'after') && (
                    <div className="w-16 shrink-0">
                      <label htmlFor="sf-anchor" className="block text-[11px] text-zinc-500 mb-0.5">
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
                  <label htmlFor="mod-action" className="block text-[11px] text-zinc-500 mb-0.5">
                    Action
                  </label>
                  <select
                    id="mod-action"
                    value={modAction}
                    onChange={(e) =>
                      setModAction(e.target.value as 'replace' | 'set' | 'prepend' | 'append')
                    }
                    className={SELECT_CLS}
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
                      <label htmlFor="mod-find" className="block text-[11px] text-zinc-500 mb-0.5">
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
                      <label htmlFor="mod-rep" className="block text-[11px] text-zinc-500 mb-0.5">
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
                    <label htmlFor="mod-val" className="block text-[11px] text-zinc-500 mb-0.5">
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
                  <label htmlFor="del-sf-match" className="block text-[11px] text-zinc-500 mb-0.5">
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
                  <label htmlFor="edit-ind1" className="block text-[11px] text-zinc-500 mb-0.5">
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
                  <label htmlFor="edit-ind2" className="block text-[11px] text-zinc-500 mb-0.5">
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
            <div className="border-t border-[#EBEBEB] dark:border-[#262B33] pt-1.5">
              <HoverTip
                side="left"
                block
                heading="Condition Filter (Optional)"
                text="Restrict this rule so it only modifies fields whose indicators match or whose text contains / lacks a specific phrase or subfield."
              >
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
              </HoverTip>

              {showCondFilter && (
                <div className="mt-2 p-2 rounded border border-[#D8D8D8] dark:border-[#2C313A] bg-[#F8F8F8] dark:bg-[#141619] flex flex-col gap-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label htmlFor="cond-ind1" className="block text-[11px] text-zinc-500 mb-0.5">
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
                      <label htmlFor="cond-ind2" className="block text-[11px] text-zinc-500 mb-0.5">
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
                    <label htmlFor="cond-where" className="block text-[11px] text-zinc-500 mb-0.5">
                      Where field…
                    </label>
                    <select
                      id="cond-where"
                      value={condWhereOp}
                      onChange={(e) => setCondWhereOp(e.target.value as WhereOperator)}
                      className={SELECT_CLS}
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
                        <label htmlFor="cond-sub" className="block text-[11px] text-zinc-500 mb-0.5">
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
                          <label htmlFor="cond-val" className="block text-[11px] text-zinc-500 mb-0.5">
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
                      className="self-end text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer"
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
      <MarcQuickFixesSection
        isOpen={openSection === 'quick'}
        onToggle={() => toggleSection('quick')}
        operations={operations}
        onAddOperation={onAddOperation}
      />

      {/* 3. Add / Delete Whole Field */}
      <div>
        <HoverTip
          side="left"
          block
          heading="Add / Delete Field"
          text="Insert a brand-new MARC tag into every record (e.g. local note 500 or collection 942$c) or delete an unwanted field (e.g. vendor pricing tag 938) across the entire file."
        >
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
        </HoverTip>
        {openSection === 'addDelete' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
            <div className="grid grid-cols-2 rounded border border-[#CECECE] dark:border-[#323842] p-0.5 bg-[#EFEFEF] dark:bg-[#141619]">
              <HoverTip side="left" block text="Remove a MARC tag (like 938 or 029) from records, optionally filtering by occurrence, indicators, or text.">
                <button
                  type="button"
                  onClick={() => setFieldAction('delete')}
                  className={`w-full py-1 rounded text-[11px] font-medium cursor-pointer ${
                    fieldAction === 'delete'
                      ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                      : 'text-zinc-500'
                  }`}
                >
                  Delete Field
                </button>
              </HoverTip>
              <HoverTip side="left" block text="Insert a new MARC tag with your chosen indicators and subfields into every record.">
                <button
                  type="button"
                  onClick={() => setFieldAction('add')}
                  className={`w-full py-1 rounded text-[11px] font-medium cursor-pointer ${
                    fieldAction === 'add'
                      ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100'
                      : 'text-zinc-500'
                  }`}
                >
                  Add Field
                </button>
              </HoverTip>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <div>
                <label htmlFor="op-field-tag" className="block text-[11px] text-zinc-500 mb-0.5">
                  Tag
                </label>
                <input
                  id="op-field-tag"
                  type="text"
                  maxLength={3}
                  value={fieldTag}
                  onChange={(e) => {
                    const nextTag = e.target.value;
                    setFieldTag(nextTag);
                    if (/^00[1-9]$/.test(nextTag.trim()) && fieldContent === '$a') {
                      setFieldContent('');
                    } else if (!/^00[1-9]$/.test(nextTag.trim()) && fieldContent === '') {
                      setFieldContent('$a');
                    }
                  }}
                  placeholder="938"
                  className={INPUT_CLS}
                />
              </div>
              {fieldAction === 'add' && !isFieldControlTag ? (
                <>
                  <div>
                    <label htmlFor="op-ind1" className="block text-[11px] text-zinc-500 mb-0.5">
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
                    <label htmlFor="op-ind2" className="block text-[11px] text-zinc-500 mb-0.5">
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
                    <label htmlFor="del-ind1" className="block text-[11px] text-zinc-500 mb-0.5">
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
                    <label htmlFor="del-ind2" className="block text-[11px] text-zinc-500 mb-0.5">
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
                  <label htmlFor="op-field-content" className="block text-[11px] text-zinc-500 mb-0.5">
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
                  <label htmlFor="op-del-match" className="block text-[11px] text-zinc-500 mb-0.5">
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
                  <div className="flex items-center gap-3 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deleteRegex}
                        onChange={(e) => setDeleteRegex(e.target.checked)}
                        className="accent-[#0F4C81]"
                      />
                      <span>Regular Expression</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deleteCaseSensitive}
                        onChange={(e) => setDeleteCaseSensitive(e.target.checked)}
                        className="accent-[#0F4C81]"
                      />
                      <span>Match case</span>
                    </label>
                  </div>
                )}
              </>
            )}

            <button
              type="button"
              disabled={isFieldOpDisabled}
              onClick={handleAddFieldOp}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Queue {fieldAction === 'add' ? 'Add Field' : 'Delete Field'}</span>
            </button>
          </div>
        )}
      </div>

      {/* 3B. Delete Whole Records (Bulk Rule) */}
      <MarcDeleteRecordsSection
        isOpen={openSection === 'deleteRecords'}
        onToggle={() => toggleSection('deleteRecords')}
        onAddOperation={onAddOperation}
      />

      {/* 4. Proxy URL Builder (856$u) */}
      <div>
        <HoverTip
          side="left"
          block
          heading="Proxy URL Builder (856$u)"
          text="Prepends your library's EZproxy or OpenAthens login prefix to every eBook link (856$u) so students can access licensed eBooks off-campus, and optionally adds a public note (856$z)."
        >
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
        </HoverTip>
        {openSection === 'proxy' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
            <div>
              <label htmlFor="proxy-prefix" className="block text-[11px] text-zinc-500 mb-0.5">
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
              <label htmlFor="proxy-ind2" className="block text-[11px] text-zinc-500 mb-0.5">
                Target 856 relationship (Ind 2)
              </label>
              <select
                id="proxy-ind2"
                value={proxyInd2Filter}
                onChange={(e) => setProxyInd2Filter(e.target.value)}
                className={SELECT_CLS}
              >
                <option value="">All 856 fields</option>
                <option value="0">Ind2 = 0 (Full-text resource only)</option>
                <option value="1">Ind2 = 1 (Version of resource)</option>
                <option value="2">Ind2 = 2 (Related / cover link)</option>
              </select>
            </div>
            <div>
              <label htmlFor="proxy-note" className="block text-[11px] text-zinc-500 mb-0.5">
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
              disabled={isProxyDisabled}
              onClick={handleAddProxyOp}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Queue 856 Proxy Rule</span>
            </button>
          </div>
        )}
      </div>

      {/* 5. Swap / Copy Field (with Occurrence Targeting) */}
      <div>
        <HoverTip
          side="left"
          block
          heading="Swap / Copy Field"
          text="Move or copy data from one MARC tag/subfield to another across all records (for example, move extra 100 authors to 700, or copy local call number 090 to 050)."
        >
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
        </HoverTip>
        {openSection === 'swap' && (
          <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label htmlFor="swap-src" className="block text-[11px] text-zinc-500 mb-0.5">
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
                <label htmlFor="swap-src-sub" className="block text-[11px] text-zinc-500 mb-0.5">
                  Subfield (opt)
                </label>
                <input
                  id="swap-src-sub"
                  type="text"
                  maxLength={2}
                  value={swapSourceSub}
                  onChange={(e) => setSwapSourceSub(e.target.value.replace(/^\$/, '').slice(0, 1))}
                  placeholder="all"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="swap-tgt" className="block text-[11px] text-zinc-500 mb-0.5">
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
                <label htmlFor="swap-tgt-sub" className="block text-[11px] text-zinc-500 mb-0.5">
                  Subfield (opt)
                </label>
                <input
                  id="swap-tgt-sub"
                  type="text"
                  maxLength={2}
                  value={swapTargetSub}
                  onChange={(e) => setSwapTargetSub(e.target.value.replace(/^\$/, '').slice(0, 1))}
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
              disabled={isSwapDisabled}
              onClick={handleAddSwapOp}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Queue Swap / Copy</span>
            </button>
          </div>
        )}
      </div>

      {/* 6. Batch Leader (=LDR) & 008 Fixed Fields */}
      <MarcFixedFieldsSection
        isOpen={openSection === 'fixedFields'}
        onToggle={() => toggleSection('fixedFields')}
        totalRecords={totalRecords}
        selectedRecordOrigIndices={selectedRecordOrigIndices}
        onAddOperation={onAddOperation}
      />

      {/* 7. Upgraded Koha 952 Holdings & Barcode Builder */}
      <MarcKoha952Section
        isOpen={openSection === 'koha'}
        onToggle={() => toggleSection('koha')}
        libraryDefaults={libraryDefaults}
        holdingsSummary={holdingsSummary}
        totalRecords={totalRecords}
        activeRecordIndex={activeRecordIndex}
        activeRecordOrigIndex={activeRecordOrigIndex}
        selectedRecordIndices={selectedRecordIndices}
        selectedRecordOrigIndices={selectedRecordOrigIndices}
        onAddOperation={onAddOperation}
        onQuickFilterHoldings={onQuickFilterHoldings}
        onOpenHoldingsTab={onOpenHoldingsTab}
      />

      {/* 7. Saved Task Presets / Recipes (MarcEdit Task Lists) */}
      <MarcPresetsSection
        isOpen={openSection === 'presets'}
        onToggle={() => toggleSection('presets')}
        operations={operations}
        libraryDefaults={libraryDefaults}
        onChangeLibraryDefaults={handleChangeLibraryDefaults}
        onApplyPreset={onApplyPreset}
      />
    </div>
  );
}
