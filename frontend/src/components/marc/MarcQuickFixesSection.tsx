import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { MARC_DEDUP_STRATEGY_OPTIONS, MARC_MATCH_BY_OPTIONS } from '../../constants/dedupOptions';
import type { MarcDedupMatchBy, MarcDedupStrategy, MarcOperation } from '../../types';
import { generateId } from '../../utils';
import HoverTip from '../HoverTip';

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
  const [dedupBy, setDedupBy] = useState<MarcDedupMatchBy>('smart');
  const [dedupStrategy, setDedupStrategy] = useState<MarcDedupStrategy>('merge952');

  const hasQuickOp = (
    type:
      | 'fixIndicators'
      | 'generateRda'
      | 'normalizeLeader'
      | 'fixRepeatable100'
      | 'normalizeIsbn'
      | 'generate008'
      | 'sortFields',
  ) => operations.some((op) => op.type === type && op.enabled !== false);

  return (
    <div>
      <HoverTip
        side="left"
        block
        heading="Quick Fixes & RDA / Dedup"
        text="One-click MARC21 standard repairs: fix duplicate authors, title indicators, RDA media tags, UTF-8 Leader, ISBN-13, 008 fixed fields, and remove duplicate records."
      >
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
      </HoverTip>

      {isOpen && (
        <div className="px-3 pb-3 pt-1 flex flex-col gap-1.5">
          <HoverTip
            side="left"
            block
            heading="Fix multiple 100 → 700"
            text="MARC21 only allows one 100 (Main Author) per book. This keeps the first 100 tag and automatically changes all extra 100 tags into 700 (Co-Author / Added Entry) so Koha won't reject the record."
          >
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
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Fix multiple 100 → 700
              </div>
              <div className="text-[11px] text-zinc-500">
                Keeps 1st 100 (Main Entry); converts 2nd+ 100 authors to 700.
              </div>
            </button>
          </HoverTip>

          <HoverTip
            side="left"
            block
            heading="Fix 245 non-filing indicators"
            text="Tells the library catalog to ignore leading articles when sorting alphabetically (e.g. 'The Oxford Handbook' sets Ind2 = 4 so it sorts under 'O', not 'T')."
          >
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
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Fix 245 non-filing indicators
              </div>
              <div className="text-[11px] text-zinc-500">
                Sets 2nd indicator for The (4), An (3), A (2), etc.
              </div>
            </button>
          </HoverTip>

          <HoverTip
            side="left"
            block
            heading="Generate RDA 336 / 337 / 338"
            text="Adds missing modern RDA format tags: 336 (Content: text), 337 (Media: computer/unmediated), and 338 (Carrier: online resource/volume) by checking whether each book has an eBook URL."
          >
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
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Generate RDA 336 / 337 / 338
              </div>
              <div className="text-[11px] text-zinc-500">
                Auto-detects online resource vs print per record.
              </div>
            </button>
          </HoverTip>

          <HoverTip
            side="left"
            block
            heading="Normalize Leader & UTF-8"
            text="Ensures every record's =LDR header is exactly 24 characters long and sets position 9 to 'a' (UTF-8) so accented characters and non-English scripts never turn garbled on import."
          >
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
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Normalize Leader &amp; UTF-8
              </div>
              <div className="text-[11px] text-zinc-500">
                Pads Leader to 24 bytes and sets UTF-8 flag (pos 9 = a).
              </div>
            </button>
          </HoverTip>

          <HoverTip
            side="left"
            block
            heading="Normalize ISBN-10 → ISBN-13"
            text="Removes dashes/spaces from ISBNs in 020$a and converts older 10-digit ISBNs into valid 13-digit ISBNs (978...) with recalculated check digits for clean catalog matching."
          >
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
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Normalize ISBN-10 → ISBN-13
              </div>
              <div className="text-[11px] text-zinc-500">
                Converts 10-digit ISBNs to ISBN-13 &amp; cleans hyphens in 020$a.
              </div>
            </button>
          </HoverTip>

          <HoverTip
            side="left"
            block
            heading="Generate / Repair 008 Fixed Field"
            text="Creates or fixes the 40-character =008 field (required by Koha for year & language search facets) using the publication year from 264/260 and detecting eBook vs print automatically."
          >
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
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Generate / Repair 008 Fixed Field
              </div>
              <div className="text-[11px] text-zinc-500">
                Builds valid 40-char 008 from pub year (264/260), online status &amp; lang.
              </div>
            </button>
          </HoverTip>

          <HoverTip
            side="left"
            block
            heading="Sort Fields by Tag (001→999)"
            text="Sorts every record's fields numerically from 001 to 999 (e.g. moving out-of-order 700 below 650) while preserving the exact relative order of repeatable tags (650 #1/#2, 856 #1/#2, 952 #1/#2)."
          >
            <button
              type="button"
              disabled={hasQuickOp('sortFields')}
              onClick={() =>
                onAddOperation({
                  id: generateId(),
                  enabled: true,
                  type: 'sortFields',
                  label: 'Sort Fields by Tag (001→999)',
                })
              }
              className="w-full text-left px-2.5 py-1.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] hover:border-[#0F4C81] disabled:opacity-45 cursor-pointer disabled:cursor-default"
            >
              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                Sort Fields by Tag (001→999)
              </div>
              <div className="text-[11px] text-zinc-500">
                Standard numeric tag order across all records (keeps #1/#2 order).
              </div>
            </button>
          </HoverTip>

          <HoverTip
            side="left"
            block
            heading="Smart Deduplicate & Merge 952 Holdings"
            text="Matches duplicate MARC records by Smart (ISBN-10/13 + DOI + Title), ISBN (020), Control # (001), DOI (024), Title (245), or Barcode (952$p) and applies your chosen strategy — including merging multiple copies' 952 holdings into 1 Koha biblio."
          >
            <div className="w-full pt-2 mt-1 border-t border-[#EBEBEB] dark:border-[#262B33] flex flex-col gap-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Deduplicate / Merge Holdings
              </div>
              <select
                aria-label="Deduplicate key"
                value={dedupBy}
                onChange={(e) => setDedupBy(e.target.value as MarcDedupMatchBy)}
                className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-[11px] text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
              >
                {MARC_MATCH_BY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Match: {opt.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Deduplicate strategy"
                value={dedupStrategy}
                onChange={(e) => setDedupStrategy(e.target.value as MarcDedupStrategy)}
                className="w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-[11px] text-zinc-800 dark:text-zinc-200"
              >
                {MARC_DEDUP_STRATEGY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const mShort =
                    dedupBy === 'smart'
                      ? 'Smart'
                      : dedupBy === '952p'
                        ? '952$p'
                        : `=${dedupBy}`;
                  const sShort =
                    dedupStrategy === 'merge952'
                      ? 'Merge 952'
                      : dedupStrategy === 'merge'
                        ? 'Merge Best + 952'
                        : dedupStrategy === 'richest'
                          ? 'Keep Richest'
                          : dedupStrategy === 'last'
                            ? 'Keep Last'
                            : 'Keep First';
                  onAddOperation({
                    id: generateId(),
                    enabled: true,
                    type: 'deduplicate',
                    by: dedupBy,
                    strategy: dedupStrategy,
                    label: `Deduplicate (${mShort} · ${sShort})`,
                  });
                }}
                className="w-full py-1 rounded bg-[#1F2328] dark:bg-blue-600 text-white font-medium hover:bg-black dark:hover:bg-blue-500 cursor-pointer"
              >
                + Queue Deduplicate Rule
              </button>
            </div>
          </HoverTip>
        </div>
      )}
    </div>
  );
}
