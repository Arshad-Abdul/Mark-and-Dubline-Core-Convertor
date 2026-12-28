import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { MarcOperation } from '../../types';
import { generateId } from '../../utils';

interface MarcQuickFixesSectionProps {
  isOpen: boolean;
  onToggle: () => void;
  operations: MarcOperation[];
  onAddOperation: (op: MarcOperation) => void;
}

export default function MarcQuickFixesSection({
  isOpen,
  onToggle,
  operations,
  onAddOperation,
}: MarcQuickFixesSectionProps) {
  const [dedupBy, setDedupBy] = useState<'001' | '020' | '245'>('001');

  const hasQuickOp = (
    type:
      | 'fixIndicators'
      | 'generateRda'
      | 'normalizeLeader'
      | 'fixRepeatable100'
      | 'normalizeIsbn'
      | 'generate008',
  ) => operations.some((op) => op.type === type && op.enabled !== false);

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
      >
        <span>Quick Fixes &amp; RDA / Dedup</span>
        {isOpen ? (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
        )}
      </button>

      {isOpen && (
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
                label: 'Generate 008 fixed field (if missing/short)',
              })
            }
            className="w-full text-left px-2.5 py-1.5 rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
          >
            <div className="font-medium text-zinc-900 dark:text-zinc-100">
              Generate / Repair 008 Fixed Field
            </div>
            <div className="text-[11px] text-zinc-500">
              Builds valid 40-char 008 from pub year (264/260), online status &amp; lang.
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
  );
}
