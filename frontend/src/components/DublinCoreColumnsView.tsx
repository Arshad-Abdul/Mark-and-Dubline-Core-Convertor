import { useEffect, useState } from 'react';
import { GripVertical, PaintBucket, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { DcBulkFillMap, DcCustomColumn } from '../types';
import { arrayMove, REORDER_MIME } from '../utils';
import HoverTip from './HoverTip';

interface DublinCoreColumnsViewProps {
  idPrefix?: string;
  allColumns: string[];
  excludedColumns: Set<string>;
  onChangeExcluded: (next: Set<string>) => void;
  hasCustomOrder?: boolean;
  onReorderColumns?: (nextOrder: string[]) => void;
  onResetOrder?: () => void;
  customColumns: DcCustomColumn[];
  onChangeCustomColumns: (next: DcCustomColumn[]) => void;
  bulkFill: DcBulkFillMap;
  onChangeBulkFill: (next: DcBulkFillMap) => void;
  detectedSourceColumns?: string[];
  mappedSourceColumns?: Set<string>;
  filename?: string;
}

const LOCKED_COLUMNS = new Set(['id']);

export default function DublinCoreColumnsView({
  idPrefix = 'dc',
  allColumns,
  excludedColumns,
  onChangeExcluded,
  hasCustomOrder = false,
  onReorderColumns,
  onResetOrder,
  customColumns,
  onChangeCustomColumns,
  bulkFill,
  onChangeBulkFill,
  detectedSourceColumns = [],
  mappedSourceColumns,
  filename = '',
}: DublinCoreColumnsViewProps) {
  const [newColName, setNewColName] = useState('');
  const [newColVal, setNewColVal] = useState('');
  const [customErr, setCustomErr] = useState<string | null>(null);
  const [armedColIdx, setArmedColIdx] = useState<number | null>(null);
  const [dragColIdx, setDragColIdx] = useState<number | null>(null);
  const [overColIdx, setOverColIdx] = useState<number | null>(null);

  useEffect(() => {
    if (armedColIdx === null) return;
    const clearArm = () => setArmedColIdx(null);
    window.addEventListener('mouseup', clearArm);
    return () => window.removeEventListener('mouseup', clearArm);
  }, [armedColIdx]);

  const handleReorderCol = (fromIdx: number, toIdx: number) => {
    if (!onReorderColumns) return;
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= allColumns.length ||
      toIdx >= allColumns.length
    ) {
      return;
    }
    if (LOCKED_COLUMNS.has(allColumns[fromIdx]) || LOCKED_COLUMNS.has(allColumns[toIdx])) return;
    onReorderColumns(arrayMove(allColumns, fromIdx, toIdx));
  };

  const fillableCols = allColumns.filter((c) => c !== 'id' && c !== 'collection');
  const [bulkCol, setBulkCol] = useState<string>(fillableCols[0] || 'dc.publisher');
  const [bulkVal, setBulkVal] = useState('');
  const [bulkOnlyEmpty, setBulkOnlyEmpty] = useState(true);

  const effectiveBulkCol = fillableCols.includes(bulkCol) ? bulkCol : fillableCols[0] || '';
  const includedCount = allColumns.filter((c) => !excludedColumns.has(c)).length;
  const activeExcludedCount = allColumns.length - includedCount;

  const toggleColumn = (col: string) => {
    if (LOCKED_COLUMNS.has(col)) return;
    const next = new Set(excludedColumns);
    if (next.has(col)) next.delete(col);
    else next.add(col);
    onChangeExcluded(next);
  };

  const handleAddCustom = () => {
    const clean = newColName.trim();
    if (!clean) {
      setCustomErr('Enter a DSpace column name (e.g. dc.contributor.department).');
      return;
    }
    if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(clean)) {
      setCustomErr('Use only letters, numbers, dots, hyphens, or underscores (no spaces).');
      return;
    }
    const lower = clean.toLowerCase();
    if (lower === 'id' || lower === 'collection') {
      setCustomErr('Reserved DSpace column ("id" / "collection") cannot be added as a custom column.');
      return;
    }
    const existingCustomIdx = customColumns.findIndex((c) => c.name.toLowerCase() === lower);
    if (existingCustomIdx < 0 && allColumns.some((c) => c.toLowerCase() === lower)) {
      setCustomErr(
        `Column "${clean}" already exists in this dataset — use Bulk Fill below to populate or overwrite it.`,
      );
      return;
    }
    setCustomErr(null);
    if (existingCustomIdx >= 0) {
      const updated = [...customColumns];
      updated[existingCustomIdx] = { name: clean, value: newColVal };
      onChangeCustomColumns(updated);
    } else {
      onChangeCustomColumns([...customColumns, { name: clean, value: newColVal }]);
    }
    setNewColName('');
    setNewColVal('');
  };

  const handleApplyBulkFill = () => {
    if (!effectiveBulkCol) return;
    onChangeBulkFill({
      ...bulkFill,
      [effectiveBulkCol]: { value: bulkVal, onlyIfEmpty: bulkOnlyEmpty },
    });
    setBulkVal('');
  };

  const bulkEntries = Object.entries(bulkFill);

  return (
    <div className="h-full overflow-auto p-4 flex flex-col gap-5 text-xs bg-white dark:bg-[#141619]">
      {/* Section 1: Output Column Picker */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">
              Output DSpace Columns ({includedCount}/{allColumns.length} included on export)
            </h3>
            <p className="text-[11px] text-zinc-500">
              Uncheck columns to skip, or drag <span className="font-mono">⋮⋮</span> handles to set exact CSV/Excel export &amp; Data Grid order.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {hasCustomOrder && onResetOrder && (
              <button
                type="button"
                onClick={onResetOrder}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] text-[11px] text-zinc-600 dark:text-zinc-300 hover:border-[#0F4C81] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Order</span>
              </button>
            )}
            {activeExcludedCount > 0 && (
              <button
                type="button"
                onClick={() => onChangeExcluded(new Set())}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] text-[11px] text-[#0F4C81] dark:text-blue-300 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Include All</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
          {allColumns.map((col, colIdx) => {
            const locked = LOCKED_COLUMNS.has(col);
            const included = !excludedColumns.has(col);
            const isCustom = customColumns.some((c) => c.name === col);
            const canDrag = Boolean(onReorderColumns && !locked);
            const isDragged = dragColIdx === colIdx;
            const isOver = overColIdx === colIdx && dragColIdx !== null && dragColIdx !== colIdx && !locked;
            return (
              <div
                key={col}
                draggable={canDrag && armedColIdx === colIdx}
                onDragStart={(e) => {
                  if (!canDrag || armedColIdx !== colIdx) {
                    e.preventDefault();
                    return;
                  }
                  e.stopPropagation();
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData(REORDER_MIME, `col:${colIdx}`);
                  setDragColIdx(colIdx);
                }}
                onDragOver={(e) => {
                  if (dragColIdx === null || locked) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  if (overColIdx !== colIdx) setOverColIdx(colIdx);
                }}
                onDrop={(e) => {
                  if (dragColIdx === null || locked) return;
                  e.preventDefault();
                  e.stopPropagation();
                  handleReorderCol(dragColIdx, colIdx);
                  setDragColIdx(null);
                  setOverColIdx(null);
                  setArmedColIdx(null);
                }}
                onDragEnd={() => {
                  setDragColIdx(null);
                  setOverColIdx(null);
                  setArmedColIdx(null);
                }}
                className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded border transition-colors ${
                  isDragged ? 'opacity-45' : ''
                } ${
                  isOver
                    ? 'ring-2 ring-[#0F4C81] dark:ring-blue-400 border-[#0F4C81] dark:border-blue-400 bg-[#EEF4FA] dark:bg-[#192434]'
                    : included
                      ? 'border-[#CECECE] dark:border-[#323842] bg-[#FAFBFD] dark:bg-[#191D24]'
                      : 'border-[#E5E5E5] dark:border-[#262B33] bg-[#F5F5F5] dark:bg-[#141619] opacity-55'
                }`}
              >
                <div className="inline-flex items-center gap-1.5 min-w-0 flex-1">
                  {canDrag ? (
                    <button
                      type="button"
                      onMouseDown={() => setArmedColIdx(colIdx)}
                      onMouseUp={() => setArmedColIdx(null)}
                      onKeyDown={(e) => {
                        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowLeft') && colIdx > 1) {
                          e.preventDefault();
                          e.stopPropagation();
                          handleReorderCol(colIdx, colIdx - 1);
                        } else if (
                          e.altKey &&
                          (e.key === 'ArrowDown' || e.key === 'ArrowRight') &&
                          colIdx < allColumns.length - 1
                        ) {
                          e.preventDefault();
                          e.stopPropagation();
                          handleReorderCol(colIdx, colIdx + 1);
                        }
                      }}
                      title="Drag to reorder output column (or Alt+↑ / Alt+↓)"
                      aria-label={`Drag to reorder column ${col}`}
                      className="p-0.5 text-zinc-300 dark:text-zinc-600 hover:text-zinc-600 dark:hover:text-zinc-300 cursor-grab active:cursor-grabbing shrink-0"
                    >
                      <GripVertical className="h-3 w-3" />
                    </button>
                  ) : (
                    <span className="w-4 shrink-0" aria-hidden="true" />
                  )}
                  <label className="inline-flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={locked}
                      checked={included}
                      onChange={() => toggleColumn(col)}
                      className="accent-[#0F4C81] cursor-pointer disabled:opacity-45"
                    />
                    <span className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 truncate">
                      {col}
                    </span>
                  </label>
                </div>
                {isCustom && (
                  <span className="px-1 py-0.2 rounded bg-blue-50 dark:bg-blue-950/60 font-mono text-[11px] text-[#0F4C81] dark:text-blue-300 shrink-0">
                    custom
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Add Custom Constant Column */}
      <section className="pt-4 border-t border-[#E5E5E5] dark:border-[#262B33]">
        <div className="mb-2">
          <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">
            Add Custom Constant Column (e.g. Department / Campus / Repository Note)
          </h3>
          <p className="text-[11px] text-zinc-500">
            Adds a new DSpace metadata column with the same value across all rows (e.g.{' '}
            <code className="font-mono">dc.contributor.department</code> ={' '}
            <code className="font-mono">Computer Science</code>).
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[180px]">
            <label htmlFor={`${idPrefix}-custom-name`} className="block text-[11px] text-zinc-500 mb-0.5">
              DSpace Column Name
            </label>
            <input
              id={`${idPrefix}-custom-name`}
              type="text"
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
              placeholder="dc.contributor.department"
              className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            />
          </div>
          <div className="flex-1 min-w-[180px]">
            <label htmlFor={`${idPrefix}-custom-val`} className="block text-[11px] text-zinc-500 mb-0.5">
              Constant Value (applied to every row)
            </label>
            <input
              id={`${idPrefix}-custom-val`}
              type="text"
              value={newColVal}
              onChange={(e) => setNewColVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddCustom();
              }}
              placeholder="e.g. IIT Hyderabad"
              className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            />
          </div>
          <button
            type="button"
            onClick={handleAddCustom}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-medium text-xs cursor-pointer shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Column</span>
          </button>
        </div>
        {customErr && <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{customErr}</p>}

        {customColumns.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {customColumns.map((cc) => (
              <span
                key={cc.name}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-[#0F4C81]/40 dark:border-blue-500/40 bg-[#EEF4FA] dark:bg-[#182434] font-mono text-[11px] text-[#0F4C81] dark:text-blue-200"
              >
                <strong>{cc.name}</strong> = {cc.value || '(blank)'}
                <button
                  type="button"
                  aria-label={`Remove custom column ${cc.name}`}
                  onClick={() =>
                    onChangeCustomColumns(customColumns.filter((c) => c.name !== cc.name))
                  }
                  className="text-zinc-500 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Bulk Fill Existing Column */}
      <section className="pt-4 border-t border-[#E5E5E5] dark:border-[#262B33]">
        <div className="mb-2">
          <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">
            Bulk Fill / Standardize Any Column Across All Rows
          </h3>
          <p className="text-[11px] text-zinc-500">
            Set a default value (e.g. fill missing <code className="font-mono">dc.rights</code>,{' '}
            <code className="font-mono">dc.publisher</code>, or <code className="font-mono">dc.language.iso</code>) without editing cells one by one.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="w-52">
            <label htmlFor={`${idPrefix}-bulk-col`} className="block text-[11px] text-zinc-500 mb-0.5">
              Target Column
            </label>
            <select
              id={`${idPrefix}-bulk-col`}
              value={effectiveBulkCol}
              onChange={(e) => setBulkCol(e.target.value)}
              className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            >
              {fillableCols.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1 min-w-[180px]">
            <label htmlFor={`${idPrefix}-bulk-val`} className="block text-[11px] text-zinc-500 mb-0.5">
              Fill Value
            </label>
            <input
              id={`${idPrefix}-bulk-val`}
              type="text"
              value={bulkVal}
              onChange={(e) => setBulkVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleApplyBulkFill();
              }}
              placeholder="e.g. Open Access / en / Journal Article"
              className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
            />
          </div>
          <HoverTip
            side="top"
            text="When checked, existing non-empty values are kept safe and only blank cells receive this value."
          >
            <label className="inline-flex items-center gap-1.5 py-1.5 text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={bulkOnlyEmpty}
                onChange={(e) => setBulkOnlyEmpty(e.target.checked)}
                className="accent-[#0F4C81]"
              />
              <span>Only fill blank cells</span>
            </label>
          </HoverTip>
          <button
            type="button"
            onClick={handleApplyBulkFill}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#1F2328] hover:bg-black dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-medium text-xs cursor-pointer shrink-0"
          >
            <PaintBucket className="h-3.5 w-3.5" />
            <span>Apply Bulk Fill</span>
          </button>
        </div>

        {bulkEntries.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {bulkEntries.map(([col, spec]) => (
              <span
                key={col}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/35 font-mono text-[11px] text-emerald-900 dark:text-emerald-200"
              >
                <strong>{col}</strong> ← &ldquo;{spec.value}&rdquo; ({spec.onlyIfEmpty ? 'blanks only' : 'all rows'})
                <button
                  type="button"
                  aria-label={`Remove bulk fill for ${col}`}
                  onClick={() => {
                    const next = { ...bulkFill };
                    delete next[col];
                    onChangeBulkFill(next);
                  }}
                  className="text-emerald-700 dark:text-emerald-300 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Section 4: Detected Source File Columns (for Scopus / WoS) */}
      {detectedSourceColumns.length > 0 && (
        <section className="pt-4 border-t border-[#E5E5E5] dark:border-[#262B33]">
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-2">
            {detectedSourceColumns.length} source columns detected in{' '}
            <span className="font-mono">{filename}</span> (green = auto-mapped to Dublin Core):
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
            {detectedSourceColumns.map((col) => {
              const mapped = mappedSourceColumns?.has(col.trim().toLowerCase()) ?? false;
              return (
                <div
                  key={col}
                  title={col}
                  className={`px-2 py-1 rounded border text-xs font-mono truncate ${
                    mapped
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                      : 'border-[#E5E5E5] dark:border-[#2A2F38] bg-[#F8F8F8] dark:bg-[#191C21] text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {col}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
