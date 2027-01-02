import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  HoldingsFilterMode,
  HoldingsRegisterResponse,
  KohaHoldingsSummary,
} from '../../types';
import HoverTip from '../HoverTip';

export interface HoldingItemPatch {
  homeBranch?: string;
  location?: string;
  itemType?: string;
  callNumber?: string;
  barcode?: string;
  publicNote?: string;
}

interface MarcHoldingsViewProps {
  data: HoldingsRegisterResponse | null;
  fallbackSummary?: KohaHoldingsSummary | null;
  filter: HoldingsFilterMode;
  query: string;
  isLoading: boolean;
  isExporting: boolean;
  onChangeFilter: (next: HoldingsFilterMode) => void;
  onChangeQuery: (q: string) => void;
  onPageChange: (nextOffset: number) => void;
  onRefresh: () => void;
  onExport: (format: 'csv' | 'xlsx') => void;
  onInspectBib: (bibIndex: number) => void;
  onUpdateHoldingItem?: (
    bibIndex: number,
    origIndex: number,
    itemOccurrence: number,
    patch: HoldingItemPatch,
  ) => Promise<void> | void;
  onDeleteHoldingItem?: (
    bibIndex: number,
    origIndex: number,
    itemOccurrence: number,
  ) => Promise<void> | void;
}

export default function MarcHoldingsView({
  data,
  fallbackSummary,
  filter,
  query,
  isLoading,
  isExporting,
  onChangeFilter,
  onChangeQuery,
  onPageChange,
  onRefresh,
  onExport,
  onInspectBib,
  onUpdateHoldingItem,
  onDeleteHoldingItem,
}: MarcHoldingsViewProps) {
  const [syncedQuery, setSyncedQuery] = useState(query);
  const [searchDraft, setSearchDraft] = useState(query);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<HoldingItemPatch>({});
  const [savingItemKey, setSavingItemKey] = useState<string | null>(null);

  if (query !== syncedQuery) {
    setSyncedQuery(query);
    setSearchDraft(query);
  }

  const summary = data?.holdingsSummary || fallbackSummary;
  const rows = data?.rows || [];
  const totalRows = data?.totalRows ?? 0;
  const offset = data?.offset ?? 0;
  const limit = data?.limit ?? 100;

  const duplicateCollidingRowsCount =
    summary?.duplicateBarcodeRowsCount ??
    (summary?.duplicateBarcodes
      ? summary.duplicateBarcodes.reduce((sum, d) => sum + d.count, 0)
      : summary?.duplicateBarcodesCount ?? 0);

  const filterPills: { id: HoldingsFilterMode; label: string; count: number; suffix?: string; tone?: string }[] = [
    { id: 'all', label: 'All Items (952)', count: summary?.totalItems ?? 0 },
    {
      id: 'missing952',
      label: 'Bibs Missing 952',
      count: summary?.bibsMissing952 ?? 0,
      tone: (summary?.bibsMissing952 ?? 0) > 0 ? 'amber' : undefined,
    },
    {
      id: 'missingBarcode',
      label: 'Missing $p Barcode',
      count: summary?.itemsMissingBarcode ?? 0,
      tone: (summary?.itemsMissingBarcode ?? 0) > 0 ? 'amber' : undefined,
    },
    {
      id: 'duplicateBarcode',
      label: 'Duplicate $p',
      count: duplicateCollidingRowsCount,
      suffix: summary?.duplicateBarcodesCount ? ` items` : '',
      tone: (summary?.duplicateBarcodesCount ?? 0) > 0 ? 'rose' : undefined,
    },
    {
      id: 'multiItem',
      label: 'Multi-Item Bibs',
      count: summary?.multiItemBibs ?? 0,
      suffix: ' bibs',
    },
  ];

  const startDisp = totalRows === 0 ? 0 : offset + 1;
  const endDisp = Math.min(totalRows, offset + rows.length);

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#141619]">
      {/* Summary & Export Header */}
      <div className="px-3.5 py-2.5 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
            Koha Holdings / Accession Register (952)
          </span>
          {summary && (
            <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
              <strong>{summary.totalBibs.toLocaleString()}</strong> {summary.totalBibs === 1 ? 'bib' : 'bibs'} ·{' '}
              <strong>{summary.totalItems.toLocaleString()}</strong> {summary.totalItems === 1 ? 'item' : 'items'} ·{' '}
              <span className="text-emerald-700 dark:text-emerald-400">
                {summary.bibsWith952.toLocaleString()} with 952
              </span>
              {summary.bibsMissing952 > 0 && (
                <>
                  {' · '}
                  <span className="text-amber-700 dark:text-amber-400">
                    {summary.bibsMissing952.toLocaleString()} without 952
                  </span>
                </>
              )}
              {summary.highestBarcode && (
                <>
                  {' · '}
                  <span>Max $p: {summary.highestBarcode.raw}</span>
                </>
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <HoverTip side="bottom" text="Export the active Holdings Register view as CSV (using your selected Export CSV encoding) for Koha stock verification.">
            <button
              type="button"
              disabled={isExporting || totalRows === 0}
              onClick={() => onExport('csv')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] disabled:opacity-40 text-[11px] font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              <span>Export CSV</span>
            </button>
          </HoverTip>
          <HoverTip side="bottom" text="Export as formatted Excel (.xlsx) with text-locked cells so leading-zero barcodes (e.g. 000123) never corrupt.">
            <button
              type="button"
              disabled={isExporting || totalRows === 0}
              onClick={() => onExport('xlsx')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-40 text-[11px] font-medium text-white cursor-pointer"
            >
              {isExporting ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3 w-3" />
              )}
              <span>Export .xlsx</span>
            </button>
          </HoverTip>
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh holdings register"
            className="p-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-600 dark:text-zinc-300 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Filter Pills + Search + Pagination Bar */}
      <div className="px-3.5 py-2 border-b border-[#E5E5E5] dark:border-[#262B33] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          {filterPills.map((p) => {
            const active = filter === p.id;
            const toneCls = active
              ? 'bg-[#0F4C81] dark:bg-blue-600 text-white border-[#0F4C81] dark:border-blue-600'
              : p.tone === 'rose'
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800 hover:border-rose-500'
                : p.tone === 'amber'
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:border-amber-500'
                  : 'bg-white dark:bg-[#1B1E23] text-zinc-700 dark:text-zinc-300 border-[#CECECE] dark:border-[#323842] hover:border-[#0F4C81]';
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onChangeFilter(p.id)}
                className={`px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer ${toneCls}`}
              >
                {p.label}{' '}
                <span className="font-mono opacity-80">
                  ({p.count.toLocaleString()}{p.suffix || ''})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="h-3 w-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search holdings register"
              value={searchDraft}
              onChange={(e) => {
                setSearchDraft(e.target.value);
                onChangeQuery(e.target.value);
              }}
              placeholder="Search barcode, title, call #, branch…"
              className="w-full sm:w-56 pl-6 pr-6 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            />
            {searchDraft && (
              <button
                type="button"
                aria-label="Clear holdings search"
                onClick={() => {
                  setSearchDraft('');
                  onChangeQuery('');
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {totalRows > limit && (
            <div className="flex items-center gap-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
              <span>
                {startDisp}–{endDisp} / {totalRows.toLocaleString()}
              </span>
              <button
                type="button"
                disabled={offset <= 0}
                onClick={() => onPageChange(Math.max(0, offset - limit))}
                className="px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] disabled:opacity-35 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={offset + limit >= totalRows}
                onClick={() => onPageChange(offset + limit)}
                className="px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] disabled:opacity-35 cursor-pointer"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Duplicate Barcode Alert Banner */}
      {summary && summary.duplicateBarcodesCount > 0 && filter !== 'duplicateBarcode' && (
        <div className="px-3.5 py-1.5 border-b border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/35 flex items-center justify-between gap-2 text-[11px] text-rose-800 dark:text-rose-200 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              <strong>{summary.duplicateBarcodesCount}</strong> duplicate barcode collision
              {summary.duplicateBarcodesCount === 1 ? '' : 's'} detected in 952$p (Koha rejects duplicate barcodes on import).
            </span>
          </span>
          <button
            type="button"
            onClick={() => onChangeFilter('duplicateBarcode')}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Inspect Duplicates
          </button>
        </div>
      )}

      {/* Item-Level Holdings Table */}
      <div className="flex-1 min-h-0 overflow-auto relative">
        {isLoading && (
          <div className="absolute inset-0 z-10 bg-white/70 dark:bg-[#141619]/70 flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
            <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81] dark:text-blue-400" />
            <span>Loading holdings register…</span>
          </div>
        )}

        {rows.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            {filter === 'missing952'
              ? 'All bibliographic records have at least one 952 holdings item!'
              : filter === 'missingBarcode'
                ? 'Every 952 item has a $p barcode!'
                : filter === 'duplicateBarcode'
                  ? 'Zero duplicate 952$p barcodes — Koha-safe!'
                  : filter === 'multiItem'
                    ? 'No bibliographic records have multiple 952 items.'
                    : 'No 952 holdings found. Use Koha 952 Holdings Builder in Batch Tools to add items.'}
          </div>
        ) : (
          <table className="w-full min-w-[820px] border-collapse text-left text-[11px]">
            <thead className="sticky top-0 z-10 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33] text-zinc-600 dark:text-zinc-300">
              <tr>
                <th className="py-1.5 px-2.5 font-mono w-16">Bib #</th>
                <th className="py-1.5 px-2 font-mono w-16">Item</th>
                <th className="py-1.5 px-2.5">Title (245)</th>
                <th className="py-1.5 px-2 font-mono">$a/$b</th>
                <th className="py-1.5 px-2 font-mono">$c Loc</th>
                <th className="py-1.5 px-2 font-mono">$y Type</th>
                <th className="py-1.5 px-2 font-mono">$o Call #</th>
                <th className="py-1.5 px-2 font-mono">$p Barcode</th>
                <th className="py-1.5 px-2 font-mono">$t/$8/$d/$g</th>
                <th className="py-1.5 px-2 font-mono">$z Note / Extra</th>
                <th className="py-1.5 px-2 w-28 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
              {rows.map((r) => {
                const rowKey = `${r.bibIndex}-${r.itemOccurrence}`;
                const isEditingThis = editingKey === rowKey;
                const isSavingThis = savingItemKey === rowKey;
                const branchLabel =
                  r.homeBranch && r.holdingBranch && r.homeBranch !== r.holdingBranch
                    ? `${r.homeBranch}/${r.holdingBranch}`
                    : r.homeBranch || r.holdingBranch || '—';
                const metaBits = [
                  r.copyNumber ? `c.${r.copyNumber}` : '',
                  r.collectionCode,
                  r.dateAcquired,
                  r.price ? `₹/$ ${r.price}` : '',
                ].filter(Boolean);
                const noteBits = [r.publicNote, r.source ? `[${r.source}]` : '', r.extraSubfields].filter(Boolean);
                const cellInp =
                  'w-full px-1 py-0.5 rounded border border-[#0F4C81] dark:border-blue-500 bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-900 dark:text-zinc-100';
                return (
                  <tr
                    key={rowKey}
                    className={`hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26] ${
                      r.isDuplicateBarcode ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''
                    }`}
                  >
                    <td className="py-1.5 px-2.5 font-mono text-zinc-600 dark:text-zinc-400">
                      #{r.bibIndex + 1}
                    </td>
                    <td className="py-1.5 px-2 font-mono">
                      {r.itemsInBib === 0 ? (
                        <span className="px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[11px]">
                          none
                        </span>
                      ) : (
                        <span
                          className={`px-1 py-0.5 rounded text-[11px] ${
                            r.itemsInBib > 1
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0F4C81] dark:text-blue-300 font-semibold'
                              : 'text-zinc-500'
                          }`}
                        >
                          {r.itemOccurrence}/{r.itemsInBib}
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-2.5 max-w-[240px]">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate" title={r.title}>
                        {r.title}
                      </div>
                      {r.isbn && (
                        <div className="font-mono text-[11px] text-zinc-400 truncate">{r.isbn}</div>
                      )}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {isEditingThis ? (
                        <input
                          type="text"
                          value={editDraft.homeBranch ?? ''}
                          onChange={(e) => setEditDraft((p) => ({ ...p, homeBranch: e.target.value }))}
                          aria-label="Edit $a branch"
                          className={`${cellInp} w-20`}
                        />
                      ) : (
                        branchLabel
                      )}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {isEditingThis ? (
                        <input
                          type="text"
                          value={editDraft.location ?? ''}
                          onChange={(e) => setEditDraft((p) => ({ ...p, location: e.target.value }))}
                          aria-label="Edit $c location"
                          className={`${cellInp} w-16`}
                        />
                      ) : (
                        r.location || '—'
                      )}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {isEditingThis ? (
                        <input
                          type="text"
                          value={editDraft.itemType ?? ''}
                          onChange={(e) => setEditDraft((p) => ({ ...p, itemType: e.target.value }))}
                          aria-label="Edit $y item type"
                          className={`${cellInp} w-14`}
                        />
                      ) : (
                        r.itemType || '—'
                      )}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-zinc-700 dark:text-zinc-300 max-w-[140px] truncate" title={r.callNumber}>
                      {isEditingThis ? (
                        <input
                          type="text"
                          value={editDraft.callNumber ?? ''}
                          onChange={(e) => setEditDraft((p) => ({ ...p, callNumber: e.target.value }))}
                          aria-label="Edit $o call number"
                          className={`${cellInp} w-28`}
                        />
                      ) : (
                        r.callNumber || '—'
                      )}
                    </td>
                    <td className="py-1.5 px-2 font-mono whitespace-nowrap">
                      {isEditingThis ? (
                        <input
                          type="text"
                          value={editDraft.barcode ?? ''}
                          onChange={(e) => setEditDraft((p) => ({ ...p, barcode: e.target.value }))}
                          aria-label="Edit $p barcode"
                          className={`${cellInp} w-28`}
                        />
                      ) : r.itemsInBib === 0 ? (
                        <span className="text-zinc-400">—</span>
                      ) : r.barcode ? (
                        <span
                          className={
                            r.isDuplicateBarcode
                              ? 'px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 font-semibold'
                              : 'text-zinc-900 dark:text-zinc-100 font-medium'
                          }
                        >
                          {r.barcode}
                        </span>
                      ) : (
                        <span className="px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[11px]">
                          missing
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-[11px] text-zinc-600 dark:text-zinc-400 max-w-[150px] truncate" title={metaBits.join(' · ')}>
                      {metaBits.join(' · ') || '—'}
                    </td>
                    <td className="py-1.5 px-2 text-zinc-600 dark:text-zinc-400 max-w-[180px] truncate" title={noteBits.join(' · ')}>
                      {isEditingThis ? (
                        <input
                          type="text"
                          value={editDraft.publicNote ?? ''}
                          onChange={(e) => setEditDraft((p) => ({ ...p, publicNote: e.target.value }))}
                          aria-label="Edit $z note"
                          className={`${cellInp} w-32`}
                        />
                      ) : (
                        noteBits.join(' · ') || '—'
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-right whitespace-nowrap">
                      {isEditingThis ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={savingItemKey !== null}
                            onClick={async () => {
                              if (!onUpdateHoldingItem) return;
                              // Only transmit fields that actually changed so unchanged $b Holding Branch / repeated $z are NEVER clobbered!
                              const changedPatch: typeof editDraft = {};
                              if ((editDraft.homeBranch ?? '') !== r.homeBranch) {
                                changedPatch.homeBranch = editDraft.homeBranch;
                              }
                              if ((editDraft.location ?? '') !== r.location) {
                                changedPatch.location = editDraft.location;
                              }
                              if ((editDraft.itemType ?? '') !== r.itemType) {
                                changedPatch.itemType = editDraft.itemType;
                              }
                              if ((editDraft.callNumber ?? '') !== r.callNumber) {
                                changedPatch.callNumber = editDraft.callNumber;
                              }
                              if ((editDraft.barcode ?? '') !== r.barcode) {
                                changedPatch.barcode = editDraft.barcode;
                              }
                              if ((editDraft.publicNote ?? '') !== r.publicNote) {
                                changedPatch.publicNote = editDraft.publicNote;
                              }
                              if (Object.keys(changedPatch).length === 0) {
                                setEditingKey(null);
                                return;
                              }
                              setSavingItemKey(rowKey);
                              try {
                                await onUpdateHoldingItem(r.bibIndex, r.origIndex, r.itemOccurrence, changedPatch);
                                setEditingKey(null);
                              } finally {
                                setSavingItemKey(null);
                              }
                            }}
                            title="Save 952 item edit"
                            className="p-1 rounded bg-[#0F4C81] text-white hover:bg-[#0B3B66] disabled:opacity-40 cursor-pointer"
                          >
                            {isSavingThis ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingKey(null)}
                            title="Cancel"
                            className="p-1 rounded border border-[#CECECE] dark:border-[#323842] text-zinc-600 dark:text-zinc-300 cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          {r.itemsInBib > 0 && onUpdateHoldingItem && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingKey(rowKey);
                                setEditDraft({
                                  homeBranch: r.homeBranch,
                                  location: r.location,
                                  itemType: r.itemType,
                                  callNumber: r.callNumber,
                                  barcode: r.barcode,
                                  publicNote: r.publicNote,
                                });
                              }}
                              title="Inline-edit this 952 item"
                              className="p-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                            >
                              <Pencil className="h-2.5 w-2.5" />
                            </button>
                          )}
                          {r.itemsInBib > 0 && onDeleteHoldingItem && (
                            <button
                              type="button"
                              disabled={isSavingThis}
                              onClick={async () => {
                                if (!window.confirm(`Remove 952 item #${r.itemOccurrence} (${r.barcode || 'no barcode'}) from Bib #${r.bibIndex + 1}?`)) return;
                                setSavingItemKey(rowKey);
                                try {
                                  await onDeleteHoldingItem(r.bibIndex, r.origIndex, r.itemOccurrence);
                                } finally {
                                  setSavingItemKey(null);
                                }
                              }}
                              title="Delete this single 952 item copy"
                              className="p-1 rounded border border-rose-200 dark:border-rose-900 bg-white dark:bg-[#20242B] hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-700 dark:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onInspectBib(r.bibIndex)}
                            title="Open full bib record in Breaker"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] hover:border-[#0F4C81] text-[#0F4C81] dark:text-blue-300 text-[11px] cursor-pointer"
                          >
                            <ExternalLink className="h-2.5 w-2.5" />
                            <span>Bib</span>
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
