import { useState } from 'react';
import { Pencil, RotateCcw, Trash2 } from 'lucide-react';
import type { DcBulkFillMap, DcCellEditsMap, DcCustomColumn } from '../types';

interface DublinCoreDataGridProps {
  baseHeader: string[];
  orderedHeader?: string[];
  rows: string[][];
  rowIndices?: number[];
  pageOffset: number;
  collectionHandle: string;
  enrichedOverlay: { header: string[]; patches: Record<number, string[]> } | null;
  customColumns: DcCustomColumn[];
  bulkFill: DcBulkFillMap;
  cellEdits: DcCellEditsMap;
  excludedColumns: Set<string>;
  deletedIndices: Set<number>;
  selectedIndices: Set<number>;
  retractedSet?: Set<number>;
  onToggleSelectRow: (rowIdx: number) => void;
  onSetPageSelection: (indices: number[], selected: boolean) => void;
  onToggleDeleteRow: (rowIdx: number) => void;
  onEditCell: (rowIdx: number, colName: string, nextValue: string) => void;
}

const READONLY_COLS = new Set(['id', 'collection']);

export default function DublinCoreDataGrid({
  baseHeader,
  orderedHeader,
  rows,
  rowIndices,
  pageOffset,
  collectionHandle,
  enrichedOverlay,
  customColumns,
  bulkFill,
  cellEdits,
  excludedColumns,
  deletedIndices,
  selectedIndices,
  retractedSet,
  onToggleSelectRow,
  onSetPageSelection,
  onToggleDeleteRow,
  onEditCell,
}: DublinCoreDataGridProps) {
  const [editingCell, setEditingCell] = useState<{
    rowIdx: number;
    col: string;
    initialVal: string;
  } | null>(null);
  const [draftVal, setDraftVal] = useState('');

  // Merge base header + enriched extra columns + custom constant columns in deterministic (or user-dragged) order
  const combinedHeader: string[] = [];
  const seenCols = new Set<string>();
  const pushCol = (c: string) => {
    const key = c.toLowerCase();
    if (!seenCols.has(key)) {
      seenCols.add(key);
      combinedHeader.push(c);
    }
  };
  if (orderedHeader && orderedHeader.length > 0) {
    for (const c of orderedHeader) pushCol(c);
  }
  for (const c of baseHeader) pushCol(c);
  if (enrichedOverlay) {
    for (const c of enrichedOverlay.header) pushCol(c);
  }
  for (const cc of customColumns) {
    if (cc.name.trim()) pushCol(cc.name.trim());
  }

  const visibleHeader = combinedHeader.filter((c) => !excludedColumns.has(c));
  const baseColMap = visibleHeader.map((col) => baseHeader.indexOf(col));
  const enrichedColMap = visibleHeader.map((col) =>
    enrichedOverlay ? enrichedOverlay.header.indexOf(col) : -1,
  );
  const customValByName = new Map(customColumns.map((c) => [c.name.trim().toLowerCase(), c.value]));

  const pageTrueIndices = rows.map((_, rIdx) => rowIndices?.[rIdx] ?? pageOffset + rIdx);
  const activePageIndices = pageTrueIndices.filter((idx) => !deletedIndices.has(idx));
  const allPageSelected =
    activePageIndices.length > 0 && activePageIndices.every((idx) => selectedIndices.has(idx));

  const startEdit = (rowIdx: number, col: string, currentVal: string) => {
    if (READONLY_COLS.has(col) || deletedIndices.has(rowIdx)) return;
    setEditingCell({ rowIdx, col, initialVal: currentVal });
    setDraftVal(currentVal);
  };

  const commitEdit = () => {
    if (!editingCell) return;
    if (draftVal !== editingCell.initialVal) {
      onEditCell(editingCell.rowIdx, editingCell.col, draftVal);
    }
    setEditingCell(null);
  };

  const cancelEdit = () => {
    setEditingCell(null);
  };

  return (
    <div className="flex-1 overflow-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33]">
          <tr>
            <th className="py-1.5 px-2 border-r border-[#D8D8D8] dark:border-[#262B33] w-8 text-center">
              <input
                type="checkbox"
                disabled={activePageIndices.length === 0}
                checked={allPageSelected}
                onChange={(e) =>
                  onSetPageSelection(
                    e.target.checked ? activePageIndices : pageTrueIndices,
                    e.target.checked,
                  )
                }
                aria-label="Select all records on this page"
                className="accent-[#0F4C81] cursor-pointer disabled:opacity-35"
              />
            </th>
            <th className="py-1.5 px-2 font-mono text-[11px] font-semibold text-zinc-500 border-r border-[#D8D8D8] dark:border-[#262B33] w-16 text-center">
              #
            </th>
            {visibleHeader.map((col, idx) => (
              <th
                key={`${col}-${idx}`}
                className="py-1.5 px-2.5 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 border-r border-[#D8D8D8] dark:border-[#262B33] whitespace-nowrap"
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
          {rows.map((row, rIdx) => {
            const trueRowIdx = rowIndices?.[rIdx] ?? pageOffset + rIdx;
            const patchedRow = enrichedOverlay?.patches[trueRowIdx];
            const isDeleted = deletedIndices.has(trueRowIdx);
            const isSelected = selectedIndices.has(trueRowIdx);
            const isRetracted = Boolean(retractedSet?.has(trueRowIdx));
            const rowEdits = cellEdits[trueRowIdx];
            return (
              <tr
                key={trueRowIdx}
                className={
                  isDeleted
                    ? 'bg-rose-50/60 dark:bg-rose-950/25 opacity-65'
                    : isRetracted
                      ? 'bg-rose-50/40 dark:bg-rose-950/20'
                      : isSelected
                        ? 'bg-[#EEF4FA] dark:bg-[#192434]'
                        : 'hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]'
                }
              >
                <td className="py-1.5 px-2 border-r border-[#E5E5E5] dark:border-[#262B33] text-center">
                  <input
                    type="checkbox"
                    disabled={isDeleted}
                    checked={isSelected}
                    onChange={() => onToggleSelectRow(trueRowIdx)}
                    aria-label={`Select record #${trueRowIdx + 1}`}
                    className="accent-[#0F4C81] cursor-pointer disabled:opacity-30"
                  />
                </td>
                <td className="py-1.5 px-2 font-mono text-[11px] text-zinc-400 border-r border-[#E5E5E5] dark:border-[#262B33] text-center tabular-nums whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    <span
                      className={
                        isDeleted
                          ? 'line-through text-rose-600 dark:text-rose-400'
                          : isRetracted
                            ? 'text-rose-700 dark:text-rose-400 font-semibold'
                            : ''
                      }
                    >
                      {trueRowIdx + 1}
                    </span>
                    {patchedRow && !isDeleted && (
                      <span
                        title="Enriched via Open APIs"
                        className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500"
                      />
                    )}
                    {isRetracted && !isDeleted && (
                      <span
                        title="Retracted paper (CrossRef)"
                        className="inline-block h-1.5 w-1.5 rounded-full bg-rose-600"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleDeleteRow(trueRowIdx)}
                      title={isDeleted ? 'Restore this record' : 'Delete this record'}
                      aria-label={
                        isDeleted
                          ? `Restore record #${trueRowIdx + 1}`
                          : `Delete record #${trueRowIdx + 1}`
                      }
                      className={`p-0.5 rounded cursor-pointer ${
                        isDeleted
                          ? 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950/50'
                          : 'text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                      }`}
                    >
                      {isDeleted ? <RotateCcw className="h-3 w-3" /> : <Trash2 className="h-3 w-3" />}
                    </button>
                  </div>
                </td>
                {visibleHeader.map((col, cIdx) => {
                  const enrichedIdx = enrichedColMap[cIdx];
                  const baseIdx = baseColMap[cIdx];
                  const customVal = customValByName.get(col.toLowerCase());
                  const baseVal = baseIdx >= 0 ? (row[baseIdx] ?? '') : '';
                  const enrichedVal =
                    patchedRow && enrichedIdx >= 0 ? (patchedRow[enrichedIdx] ?? '') : '';

                  // Precedence: cellEdits > bulkFill > customColumns (when newly added) > enrichedOverlay > baseRow
                  let computed =
                    customVal !== undefined && baseIdx < 0 && enrichedIdx < 0
                      ? customVal
                      : patchedRow && enrichedIdx >= 0
                        ? enrichedVal
                        : baseIdx >= 0
                          ? baseVal
                          : (customVal ?? '');

                  if (col === 'collection') {
                    computed = collectionHandle.trim();
                  } else {
                    const bulkSpec = bulkFill[col];
                    if (bulkSpec && (!bulkSpec.onlyIfEmpty || !String(computed).trim())) {
                      computed = bulkSpec.value;
                    }
                  }

                  const hasManualEdit = Boolean(rowEdits && Object.prototype.hasOwnProperty.call(rowEdits, col));
                  const val = hasManualEdit ? rowEdits[col] : computed;
                  const isEditingThis =
                    editingCell?.rowIdx === trueRowIdx && editingCell?.col === col;
                  const isReadOnly = READONLY_COLS.has(col) || isDeleted;
                  const isMono =
                    col === 'id' ||
                    col === 'collection' ||
                    col.startsWith('dc.identifier') ||
                    col === 'dc.date.issued' ||
                    col === 'dc.language.iso';

                  return (
                    <td
                      key={`${col}-${cIdx}`}
                      title={isReadOnly ? val : `${val ? `${val}\n` : ''}(Double-click to edit)`}
                      onDoubleClick={() => startEdit(trueRowIdx, col, val)}
                      className={`group py-1.5 px-2.5 border-r border-[#F3F3F3] dark:border-[#1E232B] max-w-[240px] ${
                        isEditingThis ? 'p-0.5' : 'truncate'
                      } ${
                        isDeleted
                          ? 'line-through text-zinc-500 dark:text-zinc-500'
                          : hasManualEdit
                            ? 'bg-[#EAF3FC] dark:bg-[#17283D] text-[#0F4C81] dark:text-blue-200'
                            : isMono
                              ? 'font-mono text-[11px] text-zinc-700 dark:text-zinc-300'
                              : 'text-zinc-800 dark:text-zinc-200'
                      }`}
                    >
                      {isEditingThis ? (
                        <input
                          type="text"
                          autoFocus
                          aria-label={`Edit ${col} for row #${trueRowIdx + 1}`}
                          value={draftVal}
                          onChange={(e) => setDraftVal(e.target.value)}
                          onBlur={commitEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitEdit();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              cancelEdit();
                            }
                          }}
                          className="w-full min-w-[140px] px-1.5 py-0.5 rounded border border-[#0F4C81] dark:border-blue-400 bg-white dark:bg-[#141619] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C81] dark:focus-visible:ring-blue-400"
                        />
                      ) : (
                        <div className="flex items-center justify-between gap-1 min-w-0">
                          <span className="truncate">
                            {val || <span className="text-zinc-300 dark:text-zinc-600">—</span>}
                          </span>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() => startEdit(trueRowIdx, col, val)}
                              aria-label={`Edit ${col} on row #${trueRowIdx + 1}`}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-zinc-400 hover:text-[#0F4C81] dark:hover:text-blue-300 cursor-pointer shrink-0 transition-opacity"
                            >
                              <Pencil className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
