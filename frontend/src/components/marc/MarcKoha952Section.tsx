import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  ChevronDown,
  ChevronRight,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  HoldingsFilterMode,
  Koha952ActionMode,
  Koha952BarcodeMode,
  Koha952ExtraSubfield,
  Koha952ItemFilter,
  Koha952TargetScope,
  KohaHoldingsSummary,
  LibraryDefaults,
  MarcOperation,
} from '../../types';
import { generateId } from '../../utils';
import {
  BARCODE_PAD_OPTIONS,
  formatPreviewBarcode,
  getTodayIsoDate,
  KOHA_952_EXTRA_PRESETS,
} from '../../constants/koha952Options';
import HoverTip from '../HoverTip';

interface MarcKoha952SectionProps {
  isOpen: boolean;
  onToggle: () => void;
  libraryDefaults: LibraryDefaults;
  holdingsSummary?: KohaHoldingsSummary | null;
  totalRecords: number;
  activeRecordIndex: number;
  activeRecordOrigIndex?: number;
  selectedRecordIndices: number[];
  selectedRecordOrigIndices?: number[];
  onAddOperation: (op: MarcOperation) => void;
  onQuickFilterHoldings?: (mode: 'has952' | 'missing952' | 'multi952' | 'missingBarcode' | 'duplicateBarcode') => void;
  onOpenHoldingsTab?: (filter?: HoldingsFilterMode) => void;
}

const INPUT_CLS =
  'w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

const SELECT_CLS =
  'w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

export default function MarcKoha952Section({
  isOpen,
  onToggle,
  libraryDefaults,
  holdingsSummary,
  totalRecords,
  activeRecordIndex,
  activeRecordOrigIndex,
  selectedRecordIndices,
  selectedRecordOrigIndices,
  onAddOperation,
  onQuickFilterHoldings,
  onOpenHoldingsTab,
}: MarcKoha952SectionProps) {
  // Mode & scope
  const [actionMode, setActionMode] = useState<Koha952ActionMode>('add');
  const [targetScope, setTargetScope] = useState<Koha952TargetScope>('missing952');
  const [rangeStart, setRangeStart] = useState('1');
  const [rangeEnd, setRangeEnd] = useState('50');
  const [itemFilter, setItemFilter] = useState<Koha952ItemFilter>('all');
  const [copiesPerRecord, setCopiesPerRecord] = useState('1');

  // Core holdings fields (softly synced with libraryDefaults when unchanged — never wipes barcode settings!)
  const [homeBranch, setHomeBranch] = useState(libraryDefaults.homeBranch);
  const [holdingBranch, setHoldingBranch] = useState(libraryDefaults.homeBranch);
  const [location, setLocation] = useState(libraryDefaults.location);
  const [itemType, setItemType] = useState(libraryDefaults.printItemType);
  const prevLibRef = useRef(libraryDefaults);
  useEffect(() => {
    const prev = prevLibRef.current;
    prevLibRef.current = libraryDefaults;
    setHomeBranch((cur) => (cur === prev.homeBranch ? libraryDefaults.homeBranch : cur));
    setHoldingBranch((cur) => (cur === prev.homeBranch ? libraryDefaults.homeBranch : cur));
    setLocation((cur) => (cur === prev.location ? libraryDefaults.location : cur));
    setItemType((cur) => (cur === prev.printItemType ? libraryDefaults.printItemType : cur));
  }, [libraryDefaults]);
  const [callNumberSource, setCallNumberSource] = useState<'auto' | '050' | '082' | 'none'>('auto');

  // Smart barcode ($p) engine
  const [barcodeMode, setBarcodeMode] = useState<Koha952BarcodeMode>('none');
  const [barcodePrefix, setBarcodePrefix] = useState('');
  const [barcodeSuffix, setBarcodeSuffix] = useState('');
  const [barcodeStart, setBarcodeStart] = useState('1');
  const [barcodeStep, setBarcodeStep] = useState('1');
  const [barcodePadDigits, setBarcodePadDigits] = useState<number>(0);
  const [barcodeCopySep, setBarcodeCopySep] = useState('-C');
  const [barcodeFixed, setBarcodeFixed] = useState('');
  const [barcodeSourceField, setBarcodeSourceField] = useState<'001' | '020a' | '024a'>('001');
  const [barcodeListRaw, setBarcodeListRaw] = useState('');

  // Dynamic auto-pull options
  const [autoCopyNumber, setAutoCopyNumber] = useState(false);
  const [autoPriceFrom020c, setAutoPriceFrom020c] = useState(false);
  const [autoUrlFrom856u, setAutoUrlFrom856u] = useState(false);

  // Extra custom subfields ($z, $8, $d, $e, $g, $v, $t, $u, $x, $2, $7, or any custom $code)
  const [extraSubfields, setExtraSubfields] = useState<Koha952ExtraSubfield[]>([]);
  const [newSubCode, setNewSubCode] = useState('z');
  const [useCustomSubCode, setUseCustomSubCode] = useState(false);
  const [newSubValue, setNewSubValue] = useState('');

  const parsedBarcodeList = useMemo(
    () =>
      barcodeListRaw
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    [barcodeListRaw],
  );

  const handleActionModeChange = (nextMode: Koha952ActionMode) => {
    setActionMode(nextMode);
    if (nextMode === 'add' && targetScope === 'all') {
      // Keep user's choice if intentional, only fix incompatible missing952 when switching to fill/overwrite
    }
    if (nextMode !== 'add' && targetScope === 'missing952') {
      setTargetScope('all');
    }
  };

  const handleBarcodeOnlyShortcut = () => {
    setActionMode('fillMissing');
    setTargetScope('all');
    setItemFilter('missingBarcode');
    setHomeBranch('');
    setHoldingBranch('');
    setLocation('');
    setItemType('');
    setCallNumberSource('none');
    setBarcodeMode('sequential');
    if (holdingsSummary?.highestBarcode) {
      setBarcodePrefix(holdingsSummary.highestBarcode.prefix);
      setBarcodeSuffix(holdingsSummary.highestBarcode.suffix);
      setBarcodePadDigits(holdingsSummary.highestBarcode.padDigits);
      setBarcodeStart(String(holdingsSummary.highestBarcode.nextNumber));
    }
  };

  const handleContinueAfterHighest = () => {
    const hi = holdingsSummary?.highestBarcode;
    if (!hi) return;
    if (barcodeMode === 'none') setBarcodeMode('sequential');
    setBarcodePrefix(hi.prefix);
    setBarcodeSuffix(hi.suffix);
    setBarcodePadDigits(hi.padDigits);
    setBarcodeStart(String(hi.nextNumber));
  };

  const handleAddExtraSubfield = () => {
    const cleanCode = newSubCode.trim().replace(/^\$/, '').slice(0, 1);
    const cleanVal = newSubValue.trim();
    if (!/^[0-9A-Za-z]$/.test(cleanCode) || !cleanVal) return;
    setExtraSubfields((prev) => [
      ...prev.filter((sf) => sf.code !== cleanCode),
      { code: cleanCode, value: cleanVal },
    ]);
    setNewSubValue('');
  };

  const parsedStart = parseInt(barcodeStart, 10);
  const startNum = Number.isNaN(parsedStart) ? 1 : Math.max(0, parsedStart);
  const stepNum = Math.max(1, parseInt(barcodeStep, 10) || 1);
  const copiesNum = Math.min(50, Math.max(1, parseInt(copiesPerRecord, 10) || 1));

  // Build crisp 1-line live preview of the generated =952 & next barcodes
  const livePreview = useMemo(() => {
    const parts: string[] = [];
    if (homeBranch.trim()) parts.push(`$a${homeBranch.trim()}`);
    if (holdingBranch.trim()) {
      parts.push(`$b${holdingBranch.trim()}`);
    } else if (actionMode === 'add' && homeBranch.trim()) {
      parts.push(`$b${homeBranch.trim()}`);
    }
    if (location.trim()) parts.push(`$c${location.trim()}`);
    if (callNumberSource !== 'none') parts.push(`$o[${callNumberSource.toUpperCase()}]`);

    let sampleBarcodes: string[] = [];
    if (barcodeMode === 'sequential') {
      sampleBarcodes = [0, 1, 2].map((i) =>
        formatPreviewBarcode(startNum + i * stepNum, barcodePrefix.trim(), barcodeSuffix.trim(), barcodePadDigits),
      );
      parts.push(`$p${sampleBarcodes[0]}`);
    } else if (barcodeMode === 'perRecordCopy') {
      const b1 = formatPreviewBarcode(startNum, barcodePrefix.trim(), barcodeSuffix.trim(), barcodePadDigits);
      const b2 = formatPreviewBarcode(startNum + stepNum, barcodePrefix.trim(), barcodeSuffix.trim(), barcodePadDigits);
      sampleBarcodes = [`${b1}${barcodeCopySep}1`, `${b1}${barcodeCopySep}2`, `${b2}${barcodeCopySep}1`];
      parts.push(`$p${sampleBarcodes[0]}`);
    } else if (barcodeMode === 'fixed' && barcodeFixed.trim()) {
      sampleBarcodes = [barcodeFixed.trim()];
      parts.push(`$p${barcodeFixed.trim()}`);
    } else if (barcodeMode === 'fromField') {
      const ex = `${barcodePrefix.trim()}{${barcodeSourceField}}${barcodeSuffix.trim()}`;
      sampleBarcodes = [ex];
      parts.push(`$p${ex}`);
    } else if (barcodeMode === 'list' && parsedBarcodeList.length > 0) {
      sampleBarcodes = parsedBarcodeList.slice(0, 3);
      parts.push(`$p${sampleBarcodes[0]}`);
    }

    if (autoCopyNumber) parts.push('$t1');
    if (autoPriceFrom020c) parts.push('$g[020$c]');
    if (autoUrlFrom856u) parts.push('$u[856$u]');
    if (itemType.trim()) parts.push(`$y${itemType.trim()}`);
    for (const ex of extraSubfields) {
      parts.push(`$${ex.code}${ex.value}`);
    }

    return {
      line: parts.length > 0 ? `=952  \\\\${parts.join(' ')}` : '',
      nextBarcodes: sampleBarcodes.slice(1),
    };
  }, [
    actionMode,
    autoCopyNumber,
    autoPriceFrom020c,
    autoUrlFrom856u,
    barcodeCopySep,
    barcodeFixed,
    barcodeMode,
    barcodePadDigits,
    barcodePrefix,
    barcodeSourceField,
    barcodeSuffix,
    callNumberSource,
    extraSubfields,
    holdingBranch,
    homeBranch,
    itemType,
    location,
    parsedBarcodeList,
    startNum,
    stepNum,
  ]);

  const hasValidPayload =
    Boolean(homeBranch.trim()) ||
    Boolean(holdingBranch.trim()) ||
    Boolean(location.trim()) ||
    Boolean(itemType.trim()) ||
    callNumberSource !== 'none' ||
    (barcodeMode === 'sequential' ||
      barcodeMode === 'perRecordCopy' ||
      barcodeMode === 'fromField' ||
      (barcodeMode === 'fixed' && Boolean(barcodeFixed.trim())) ||
      (barcodeMode === 'list' && parsedBarcodeList.length > 0)) ||
    autoCopyNumber ||
    autoPriceFrom020c ||
    autoUrlFrom856u ||
    extraSubfields.length > 0 ||
    (Boolean(newSubValue.trim()) && /^[0-9A-Za-z]$/.test(newSubCode.trim().replace(/^\$/, '').slice(0, 1)));

  const scopeBlocked = targetScope === 'selected' && selectedRecordIndices.length === 0;

  const handleQueueRule = () => {
    if (!hasValidPayload || scopeBlocked) return;

    // Auto-include any pending typed extra subfield even if user didn't click '+' first
    const pendingCode = newSubCode.trim().replace(/^\$/, '').slice(0, 1);
    const pendingVal = newSubValue.trim();
    const effectiveExtra =
      pendingVal && /^[0-9A-Za-z]$/.test(pendingCode)
        ? [...extraSubfields.filter((sf) => sf.code !== pendingCode), { code: pendingCode, value: pendingVal }]
        : extraSubfields;
    if (pendingVal && /^[0-9A-Za-z]$/.test(pendingCode)) {
      setExtraSubfields(effectiveExtra);
      setNewSubValue('');
    }

    const targetIndices =
      targetScope === 'current'
        ? [activeRecordIndex]
        : targetScope === 'selected'
          ? [...selectedRecordIndices]
          : undefined;
    const targetOrigIndices =
      targetScope === 'current' && activeRecordOrigIndex !== undefined
        ? [activeRecordOrigIndex]
        : targetScope === 'selected' && selectedRecordOrigIndices && selectedRecordOrigIndices.length > 0
          ? [...selectedRecordOrigIndices]
          : undefined;

    const actionVerb =
      actionMode === 'add'
        ? copiesNum > 1
          ? `Add ${copiesNum}× Koha 952`
          : 'Add Koha 952'
        : actionMode === 'fillMissing'
          ? 'Fill missing 952'
          : 'Overwrite 952';

    const parsedRangeStart = Math.max(1, parseInt(rangeStart, 10) || 1);
    const parsedRangeEnd = Math.max(1, parseInt(rangeEnd, 10) || Math.max(1, totalRecords));
    const safeRangeStart = Math.min(parsedRangeStart, parsedRangeEnd);
    const safeRangeEnd = Math.max(parsedRangeStart, parsedRangeEnd);

    const scopeTag =
      targetScope === 'current'
        ? ` [Rec #${activeRecordIndex + 1}]`
        : targetScope === 'selected'
          ? ` [${selectedRecordIndices.length} sel]`
          : targetScope === 'range'
            ? ` [#${safeRangeStart}–#${safeRangeEnd}]`
            : targetScope === 'missing952'
              ? ' [no-952]'
              : '';

    const detailParts = [
      homeBranch.trim() || holdingBranch.trim(),
      itemType.trim(),
      barcodeMode !== 'none'
        ? barcodeMode === 'sequential'
          ? `$p ${formatPreviewBarcode(startNum, barcodePrefix.trim(), barcodeSuffix.trim(), barcodePadDigits)}…`
          : barcodeMode === 'perRecordCopy'
            ? `$p ${formatPreviewBarcode(startNum, barcodePrefix.trim(), barcodeSuffix.trim(), barcodePadDigits)}${barcodeCopySep}1…`
            : barcodeMode === 'list'
              ? `$p list (${parsedBarcodeList.length})`
              : barcodeMode === 'fromField'
                ? `$p from ${barcodeSourceField}`
                : `$p ${barcodeFixed.trim()}`
        : '',
      effectiveExtra.length > 0 ? `+${effectiveExtra.map((e) => `$${e.code}`).join('')}` : '',
    ].filter(Boolean);

    onAddOperation({
      id: generateId(),
      enabled: true,
      type: 'koha952',
      actionMode,
      targetScope,
      targetIndices,
      targetOrigIndices,
      rangeStart: targetScope === 'range' ? safeRangeStart : undefined,
      rangeEnd: targetScope === 'range' ? safeRangeEnd : undefined,
      itemFilter: actionMode !== 'add' ? itemFilter : undefined,
      copiesPerRecord: actionMode === 'add' ? copiesNum : undefined,
      homeBranch: homeBranch.trim(),
      holdingBranch:
        actionMode === 'add'
          ? holdingBranch.trim() || (homeBranch.trim() ? homeBranch.trim() : '')
          : holdingBranch.trim(),
      location: location.trim(),
      itemType: itemType.trim(),
      callNumberSource,
      barcodeMode,
      barcodePrefix: barcodePrefix.trim() || undefined,
      barcodeSuffix: barcodeSuffix.trim() || undefined,
      barcodeCopySeparator: barcodeMode === 'perRecordCopy' ? barcodeCopySep : undefined,
      barcodeStart: startNum,
      barcodeStep: stepNum,
      barcodePadDigits,
      barcodeFixedValue: barcodeMode === 'fixed' ? barcodeFixed.trim() : undefined,
      barcodeSourceField: barcodeMode === 'fromField' ? barcodeSourceField : undefined,
      barcodeList: barcodeMode === 'list' ? parsedBarcodeList : undefined,
      autoCopyNumber: autoCopyNumber || undefined,
      autoPriceFrom020c: autoPriceFrom020c || undefined,
      autoUrlFrom856u: autoUrlFrom856u || undefined,
      extraSubfields: effectiveExtra.length > 0 ? effectiveExtra : undefined,
      onlyIfMissing: targetScope === 'missing952',
      label: `${actionVerb} (${detailParts.join(' · ') || 'Holdings'})${scopeTag}`,
    });
  };

  const presetPlaceholder =
    KOHA_952_EXTRA_PRESETS.find((p) => p.code === newSubCode)?.placeholder || 'Subfield value…';

  return (
    <div>
      <HoverTip
        side="left"
        block
        heading="Koha 952 Holdings & Barcode Builder"
        text="Add new 952 items (single or multiple copies), fill missing barcodes ($p) or subfields ($z, $8, $d, $e, $g, $t, $u) in existing 952 items, control exact barcode zero-padding, and target all, missing, current, selected, or range of records."
      >
        <button
          type="button"
          onClick={onToggle}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <span>Koha 952 Holdings Builder</span>
            {holdingsSummary && (
              <span className="font-mono text-[11px] text-zinc-500 font-normal">
                ({holdingsSummary.totalItems.toLocaleString()} items)
              </span>
            )}
          </span>
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
          )}
        </button>
      </HoverTip>

      {isOpen && (
        <div className="px-3 pb-3 pt-1 flex flex-col gap-2.5">
          {/* Live Bibs vs Items Holdings Summary Strip (Clickable Filters) */}
          {holdingsSummary && (
            <div className="p-2 rounded border border-[#D8D8D8] dark:border-[#323842] bg-[#F6F8FA] dark:bg-[#181C22] flex flex-col gap-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                  {holdingsSummary.totalBibs.toLocaleString()} Bibs ·{' '}
                  {holdingsSummary.totalItems.toLocaleString()} Items (952)
                </span>
                {onOpenHoldingsTab && (
                  <button
                    type="button"
                    onClick={() => onOpenHoldingsTab('all')}
                    className="text-[11px] font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Open Register →
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => onQuickFilterHoldings?.('has952')}
                  title="Filter left navigator to records that have 952"
                  className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 font-mono text-[11px] hover:border-emerald-500 cursor-pointer"
                >
                  Has 952: {holdingsSummary.bibsWith952}
                </button>
                <button
                  type="button"
                  onClick={() => onQuickFilterHoldings?.('missing952')}
                  title="Filter left navigator to records missing 952"
                  className={`px-1.5 py-0.5 rounded border font-mono text-[11px] cursor-pointer ${
                    holdingsSummary.bibsMissing952 > 0
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-300 hover:border-amber-500'
                      : 'bg-white dark:bg-[#141619] border-[#D8D8D8] dark:border-[#323842] text-zinc-500'
                  }`}
                >
                  No 952: {holdingsSummary.bibsMissing952}
                </button>
                {holdingsSummary.multiItemBibs > 0 && (
                  <button
                    type="button"
                    onClick={() => onQuickFilterHoldings?.('multi952')}
                    title="Filter left navigator to records with 2+ items (multiple 952)"
                    className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[#0F4C81] dark:text-blue-300 font-mono text-[11px] cursor-pointer"
                  >
                    Multi-Item: {holdingsSummary.multiItemBibs}
                  </button>
                )}
                {holdingsSummary.itemsMissingBarcode > 0 && (
                  <button
                    type="button"
                    onClick={() => onQuickFilterHoldings?.('missingBarcode')}
                    title="Filter left navigator to records with 952 items missing $p barcode"
                    className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-300 font-mono text-[11px] cursor-pointer"
                  >
                    No $p: {holdingsSummary.itemsMissingBarcode}
                  </button>
                )}
                {holdingsSummary.duplicateBarcodesCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenHoldingsTab
                        ? onOpenHoldingsTab('duplicateBarcode')
                        : onQuickFilterHoldings?.('duplicateBarcode')
                    }
                    title="Inspect duplicate 952$p barcodes (Koha rejects duplicate barcodes on import)"
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300 font-mono text-[11px] font-semibold cursor-pointer"
                  >
                    <AlertTriangle className="h-2.5 w-2.5" />
                    <span>Dup $p: {holdingsSummary.duplicateBarcodesCount}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Action Mode Switcher + 1-click Barcode-Only shortcut */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Action Mode
              </span>
              {holdingsSummary && holdingsSummary.itemsMissingBarcode > 0 && (
                <button
                  type="button"
                  onClick={handleBarcodeOnlyShortcut}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <Barcode className="h-3 w-3" />
                  <span>Fill Missing $p Only</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 gap-0.5 text-[11px]">
              {(
                [
                  ['add', 'Add 952', 'Append new 952 item(s) to each targeted bib record.'],
                  ['fillMissing', 'Fill Missing', 'Do NOT create duplicate 952s — fill only blank subfields (e.g. $p, $z) inside existing 952 items.'],
                  ['overwrite', 'Overwrite', 'Replace chosen non-blank subfields inside existing 952 items (leaves empty inputs untouched).'],
                ] as const
              ).map(([m, label, tip]) => (
                <HoverTip key={m} side="left" block text={tip}>
                  <button
                    type="button"
                    onClick={() => handleActionModeChange(m)}
                    className={`w-full py-1 rounded cursor-pointer ${
                      actionMode === m
                        ? 'bg-white dark:bg-[#252A33] text-[#0F4C81] dark:text-blue-300 font-semibold'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {label}
                  </button>
                </HoverTip>
              ))}
            </div>
          </div>

          {/* Target Records & Multi-Item Options */}
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-1 gap-1.5">
              <div>
                <label htmlFor="koha-scope" className="block text-[11px] text-zinc-500 mb-0.5">
                  Target Records
                </label>
                <select
                  id="koha-scope"
                  value={targetScope}
                  onChange={(e) => setTargetScope(e.target.value as Koha952TargetScope)}
                  className={SELECT_CLS}
                >
                  {actionMode === 'add' && (
                    <option value="missing952">
                      Only records missing 952 ({holdingsSummary?.bibsMissing952 ?? '—'})
                    </option>
                  )}
                  <option value="all">
                    All records ({totalRecords.toLocaleString()})
                  </option>
                  <option value="current">
                    Only current record (#{activeRecordIndex + 1})
                  </option>
                  <option value="selected">
                    Only checked records ({selectedRecordIndices.length} selected)
                  </option>
                  <option value="range">Custom range (From # → To #)</option>
                </select>
              </div>

              {scopeBlocked && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Tick checkboxes in the left Record Navigator first to target selected records.
                </p>
              )}

              {targetScope === 'range' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label htmlFor="koha-rstart" className="block text-[11px] text-zinc-500 mb-0.5">
                      From Record #
                    </label>
                    <input
                      id="koha-rstart"
                      type="number"
                      min={1}
                      max={Math.max(1, totalRecords)}
                      value={rangeStart}
                      onChange={(e) => setRangeStart(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="koha-rend" className="block text-[11px] text-zinc-500 mb-0.5">
                      To Record #
                    </label>
                    <input
                      id="koha-rend"
                      type="number"
                      min={1}
                      max={Math.max(1, totalRecords)}
                      value={rangeEnd}
                      onChange={(e) => setRangeEnd(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
              )}

              {actionMode === 'add' ? (
                <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <label htmlFor="koha-copies">Copies (952 items) per record:</label>
                  <input
                    id="koha-copies"
                    type="number"
                    min={1}
                    max={50}
                    value={copiesPerRecord}
                    onChange={(e) => setCopiesPerRecord(e.target.value)}
                    className="w-16 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-0.5 font-mono text-xs text-right text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="koha-itemfilter" className="block text-[11px] text-zinc-500 mb-0.5">
                    Multi-Item Records (Which 952 to update)
                  </label>
                  <select
                    id="koha-itemfilter"
                    value={itemFilter}
                    onChange={(e) => setItemFilter(e.target.value as Koha952ItemFilter)}
                    className={SELECT_CLS}
                  >
                    <option value="all">All 952 items (item #1, #2, #3…)</option>
                    <option value="missingBarcode">Only 952 items missing $p barcode</option>
                    <option value="first">Only 1st 952 item per record</option>
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Core Subfields ($a, $b, $c, $y, $o) */}
          <div className="pt-1.5 border-t border-[#E5E5E5] dark:border-[#262B33] flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Core Subfields ($a, $b, $c, $y, $o)
              </span>
              {actionMode !== 'add' && (homeBranch || holdingBranch || location || itemType) && (
                <button
                  type="button"
                  onClick={() => {
                    setHomeBranch('');
                    setHoldingBranch('');
                    setLocation('');
                    setItemType('');
                    setCallNumberSource('none');
                  }}
                  className="text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer"
                >
                  Clear $a–$o
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label htmlFor="koha-a" className="block text-[11px] text-zinc-500 mb-0.5">
                  $a Home Branch
                </label>
                <input
                  id="koha-a"
                  type="text"
                  value={homeBranch}
                  onChange={(e) => {
                    const next = e.target.value;
                    setHomeBranch(next);
                    if (holdingBranch === homeBranch) setHoldingBranch(next);
                  }}
                  placeholder={actionMode === 'add' ? 'MAIN' : '(keep)'}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="koha-b" className="block text-[11px] text-zinc-500 mb-0.5">
                  $b Holding Branch
                </label>
                <input
                  id="koha-b"
                  type="text"
                  value={holdingBranch}
                  onChange={(e) => setHoldingBranch(e.target.value)}
                  placeholder={actionMode === 'add' ? 'MAIN' : '(keep)'}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="koha-c" className="block text-[11px] text-zinc-500 mb-0.5">
                  $c Shelving Loc
                </label>
                <input
                  id="koha-c"
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={actionMode === 'add' ? 'GEN' : '(keep)'}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="koha-y" className="block text-[11px] text-zinc-500 mb-0.5">
                  $y Item Type
                </label>
                <input
                  id="koha-y"
                  type="text"
                  value={itemType}
                  onChange={(e) => setItemType(e.target.value)}
                  placeholder={actionMode === 'add' ? 'BK' : '(keep)'}
                  className={INPUT_CLS}
                />
              </div>
            </div>
            <div>
              <label htmlFor="koha-o" className="block text-[11px] text-zinc-500 mb-0.5">
                $o Call Number Source
              </label>
              <select
                id="koha-o"
                value={callNumberSource}
                onChange={(e) => setCallNumberSource(e.target.value as 'auto' | '050' | '082' | 'none')}
                className={SELECT_CLS}
              >
                <option value="auto">Auto (050 → 082 → 090)</option>
                <option value="050">050 (Library of Congress)</option>
                <option value="082">082 (Dewey Decimal)</option>
                <option value="none">None (skip $o)</option>
              </select>
            </div>
          </div>

          {/* Smart Barcode ($p) Engine */}
          <div className="pt-1.5 border-t border-[#E5E5E5] dark:border-[#262B33] flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-1">
              <label htmlFor="koha-bc-mode" className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Barcode ($p) Engine
              </label>
              {holdingsSummary?.highestBarcode && (
                <button
                  type="button"
                  onClick={handleContinueAfterHighest}
                  title={`Auto-fill Prefix, Pad & Start # continuing after highest existing barcode "${holdingsSummary.highestBarcode.raw}"`}
                  className="inline-flex items-center gap-0.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  <Sparkles className="h-2.5 w-2.5" />
                  <span>
                    After {holdingsSummary.highestBarcode.raw} → {holdingsSummary.highestBarcode.nextNumber}
                  </span>
                </button>
              )}
            </div>

            <select
              id="koha-bc-mode"
              value={barcodeMode}
              onChange={(e) => setBarcodeMode(e.target.value as Koha952BarcodeMode)}
              className={SELECT_CLS}
            >
              <option value="none">None (do not set $p barcode)</option>
              <option value="sequential">Sequential across EVERY item (unique per 952)</option>
              <option value="perRecordCopy">Sequential per Record + Copy suffix (-C1, -C2)</option>
              <option value="fromField">From Record Field (001 / ISBN / DOI)</option>
              <option value="list">Paste Custom Barcode List (1 per line)</option>
              <option value="fixed">Fixed / Single Barcode</option>
            </select>

            {(barcodeMode === 'sequential' || barcodeMode === 'perRecordCopy') && (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label htmlFor="koha-p" className="block text-[11px] text-zinc-500 mb-0.5">
                      Prefix (blank = numeric)
                    </label>
                    <input
                      id="koha-p"
                      type="text"
                      value={barcodePrefix}
                      onChange={(e) => setBarcodePrefix(e.target.value)}
                      placeholder="e.g. ACC or blank"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="koha-suf" className="block text-[11px] text-zinc-500 mb-0.5">
                      Suffix (optional)
                    </label>
                    <input
                      id="koha-suf"
                      type="text"
                      value={barcodeSuffix}
                      onChange={(e) => setBarcodeSuffix(e.target.value)}
                      placeholder="Optional"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <label htmlFor="koha-start" className="block text-[11px] text-zinc-500 mb-0.5">
                      Start #
                    </label>
                    <input
                      id="koha-start"
                      type="number"
                      min={0}
                      value={barcodeStart}
                      onChange={(e) => setBarcodeStart(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="koha-step" className="block text-[11px] text-zinc-500 mb-0.5">
                      Step
                    </label>
                    <input
                      id="koha-step"
                      type="number"
                      min={1}
                      value={barcodeStep}
                      onChange={(e) => setBarcodeStep(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="koha-pad" className="block text-[11px] text-zinc-500 mb-0.5">
                      Zero-Pad
                    </label>
                    <select
                      id="koha-pad"
                      value={barcodePadDigits}
                      onChange={(e) => setBarcodePadDigits(Number(e.target.value))}
                      className={SELECT_CLS}
                    >
                      {BARCODE_PAD_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                      {!BARCODE_PAD_OPTIONS.some((o) => o.value === barcodePadDigits) && barcodePadDigits > 0 && (
                        <option value={barcodePadDigits}>
                          {barcodePadDigits} digits ({'0'.repeat(Math.max(0, barcodePadDigits - 1))}1)
                        </option>
                      )}
                    </select>
                  </div>
                </div>
                {barcodeMode === 'perRecordCopy' && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <label htmlFor="koha-copysep">Copy separator:</label>
                    <input
                      id="koha-copysep"
                      type="text"
                      value={barcodeCopySep}
                      onChange={(e) => setBarcodeCopySep(e.target.value)}
                      placeholder="-C"
                      className="w-20 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-0.5 font-mono text-xs text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                )}
              </>
            )}

            {barcodeMode === 'fixed' && (
              <div className="flex flex-col gap-1">
                <input
                  type="text"
                  aria-label="Fixed barcode value"
                  value={barcodeFixed}
                  onChange={(e) => setBarcodeFixed(e.target.value)}
                  placeholder="Enter exact barcode (e.g. IITH-9001)"
                  className={INPUT_CLS}
                />
                {targetScope !== 'current' && (
                  <span className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span>Koha requires unique barcodes — prefer &ldquo;Only current record&rdquo; for fixed values.</span>
                  </span>
                )}
              </div>
            )}

            {barcodeMode === 'fromField' && (
              <div className="flex flex-col gap-1.5">
                <select
                  aria-label="Barcode source field"
                  value={barcodeSourceField}
                  onChange={(e) => setBarcodeSourceField(e.target.value as '001' | '020a' | '024a')}
                  className={SELECT_CLS}
                >
                  <option value="001">001 Control Number</option>
                  <option value="020a">020$a ISBN (digits only)</option>
                  <option value="024a">024$a Other Standard ID / DOI</option>
                </select>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    aria-label="Barcode prefix"
                    value={barcodePrefix}
                    onChange={(e) => setBarcodePrefix(e.target.value)}
                    placeholder="Prefix (e.g. EBK-)"
                    className={INPUT_CLS}
                  />
                  <input
                    type="text"
                    aria-label="Barcode suffix"
                    value={barcodeSuffix}
                    onChange={(e) => setBarcodeSuffix(e.target.value)}
                    placeholder="Suffix (opt)"
                    className={INPUT_CLS}
                  />
                </div>
              </div>
            )}

            {barcodeMode === 'list' && (
              <div className="flex flex-col gap-1">
                <textarea
                  rows={3}
                  aria-label="Paste barcode list"
                  value={barcodeListRaw}
                  onChange={(e) => setBarcodeListRaw(e.target.value)}
                  placeholder={'Paste 1 barcode per line:\nACC101\nACC102\nACC103'}
                  className={`${INPUT_CLS} resize-y`}
                />
                <span className="font-mono text-[11px] text-zinc-500">
                  {parsedBarcodeList.length} barcode{parsedBarcodeList.length === 1 ? '' : 's'} ready (assigned 1-by-1 across matching items)
                </span>
              </div>
            )}
          </div>

          {/* Extra Custom Subfields + Dynamic Auto-Pull */}
          <div className="pt-1.5 border-t border-[#E5E5E5] dark:border-[#262B33] flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Extra Subfields ($z, $8, $d, $e, $g, custom $)
            </span>

            <select
              aria-label="Koha 952 extra subfield preset"
              value={
                useCustomSubCode || !KOHA_952_EXTRA_PRESETS.some((p) => p.code === newSubCode)
                  ? '__custom__'
                  : newSubCode
              }
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setUseCustomSubCode(true);
                  setNewSubCode('');
                } else {
                  setUseCustomSubCode(false);
                  setNewSubCode(e.target.value);
                }
              }}
              className={SELECT_CLS}
            >
              {KOHA_952_EXTRA_PRESETS.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.label}
                </option>
              ))}
              <option value="__custom__">Custom subfield code ($…)</option>
            </select>

            <div className="flex items-center gap-1">
              <div className="relative w-12 shrink-0">
                <span className="absolute left-1.5 top-1/2 -translate-y-1/2 font-mono text-[11px] text-zinc-400">
                  $
                </span>
                <input
                  type="text"
                  maxLength={1}
                  aria-label="Extra subfield code"
                  value={newSubCode}
                  onChange={(e) => setNewSubCode(e.target.value.replace(/[^0-9A-Za-z]/g, '').slice(0, 1))}
                  className={`${INPUT_CLS} pl-4 text-center`}
                />
              </div>
              <input
                type="text"
                aria-label="Extra subfield value"
                value={newSubValue}
                onChange={(e) => setNewSubValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddExtraSubfield();
                  }
                }}
                placeholder={presetPlaceholder}
                className={INPUT_CLS}
              />
              {newSubCode === 'd' && (
                <button
                  type="button"
                  onClick={() => setNewSubValue(getTodayIsoDate())}
                  title="Insert today's date (YYYY-MM-DD)"
                  className="px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[11px] font-mono text-[#0F4C81] dark:text-blue-300 shrink-0 cursor-pointer"
                >
                  Today
                </button>
              )}
              <button
                type="button"
                onClick={handleAddExtraSubfield}
                disabled={!/^[0-9A-Za-z]$/.test(newSubCode) || !newSubValue.trim()}
                aria-label="Add extra 952 subfield"
                className="px-2 py-1 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 disabled:opacity-40 text-white text-[11px] font-medium shrink-0 cursor-pointer"
              >
                +
              </button>
            </div>

            {extraSubfields.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {extraSubfields.map((sf) => (
                  <span
                    key={sf.code}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EEF4FA] dark:bg-[#192536] border border-[#0F4C81]/30 dark:border-blue-500/35 font-mono text-[11px] text-[#0F4C81] dark:text-blue-200 max-w-full"
                  >
                    <span className="truncate">
                      <strong>${sf.code}</strong>
                      {sf.value}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove $${sf.code}`}
                      onClick={() => setExtraSubfields((prev) => prev.filter((x) => x.code !== sf.code))}
                      className="text-zinc-500 hover:text-rose-600 cursor-pointer shrink-0"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
                {extraSubfields.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setExtraSubfields([])}
                    className="inline-flex items-center gap-0.5 text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer px-1"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            )}

            {/* Dynamic Auto-Pull Toggles */}
            <div className="flex flex-col gap-1 pt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCopyNumber}
                  onChange={(e) => setAutoCopyNumber(e.target.checked)}
                  className="accent-[#0F4C81]"
                />
                <span>Auto-number $t Copy # (1, 2, 3… per record)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPriceFrom020c}
                  onChange={(e) => setAutoPriceFrom020c(e.target.checked)}
                  className="accent-[#0F4C81]"
                />
                <span>Auto-pull $g Price from 020$c</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoUrlFrom856u}
                  onChange={(e) => setAutoUrlFrom856u(e.target.checked)}
                  className="accent-[#0F4C81]"
                />
                <span>Auto-copy $u Item URL from 856$u</span>
              </label>
            </div>
          </div>

          {/* Live Preview before Queueing */}
          {livePreview.line && (
            <div className="p-2 rounded border border-[#0F4C81]/25 dark:border-blue-500/30 bg-[#F4F8FC] dark:bg-[#131C28] text-[11px]">
              <div className="font-semibold text-[11px] uppercase tracking-wider text-[#0F4C81] dark:text-blue-300 mb-0.5">
                Live Preview
              </div>
              <div className="font-mono text-[11px] text-zinc-900 dark:text-zinc-100 break-all">
                {livePreview.line}
              </div>
              {livePreview.nextBarcodes.length > 0 && (
                <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Next $p: {livePreview.nextBarcodes.join(' → ')}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={!hasValidPayload || scopeBlocked}
            onClick={handleQueueRule}
            className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>
              {actionMode === 'add'
                ? 'Queue Koha 952 Rule'
                : actionMode === 'fillMissing'
                  ? 'Queue Fill Missing 952'
                  : 'Queue Overwrite 952'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
