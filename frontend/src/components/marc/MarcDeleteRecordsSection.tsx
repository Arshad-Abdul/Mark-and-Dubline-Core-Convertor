import { useState } from 'react';
import { ChevronDown, ChevronRight, Trash2 } from 'lucide-react';
import type { MarcOperation } from '../../types';
import { generateId } from '../../utils';
import HoverTip from '../HoverTip';

const INPUT_CLS =
  'w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

const SELECT_CLS =
  'w-full rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400';

type DeleteRecordCondition = 'missingTag' | 'hasTag' | 'contains' | 'notContains';

interface MarcDeleteRecordsSectionProps {
  isOpen: boolean;
  onToggle: () => void;
  onAddOperation: (op: MarcOperation) => void;
}

export default function MarcDeleteRecordsSection({
  isOpen,
  onToggle,
  onAddOperation,
}: MarcDeleteRecordsSectionProps) {
  const [condition, setCondition] = useState<DeleteRecordCondition>('missingTag');
  const [tag, setTag] = useState('856');
  const [subfield, setSubfield] = useState('');
  const [matchText, setMatchText] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);

  const needsText = condition === 'contains' || condition === 'notContains';
  const cleanTag = tag.trim() || (needsText ? '*' : '');
  const cleanSub = subfield.trim().replace(/^\$/, '');

  const isLdrTag = cleanTag.toUpperCase() === 'LDR';
  const isDisabled =
    isLdrTag ||
    (!needsText && !/^[0-9A-Za-z]{3}$/.test(cleanTag)) ||
    (needsText && (!matchText.trim() || (cleanTag !== '*' && !/^[0-9A-Za-z]{3}$/.test(cleanTag)))) ||
    (cleanSub !== '' && !/^[0-9A-Za-z]$/.test(cleanSub));

  const handleQueue = () => {
    if (isDisabled) return;
    const scope = `${cleanTag}${cleanSub ? `$${cleanSub}` : ''}`;
    const label =
      condition === 'missingTag'
        ? `Delete records missing =${scope}`
        : condition === 'hasTag'
          ? `Delete records having =${scope}`
          : condition === 'contains'
            ? `Delete records where ${scope} contains "${matchText.trim().slice(0, 18)}"`
            : `Delete records where ${scope} lacks "${matchText.trim().slice(0, 18)}"`;

    onAddOperation({
      id: generateId(),
      enabled: true,
      type: 'deleteRecords',
      condition,
      tag: cleanTag,
      subfield: cleanSub || undefined,
      matchText: needsText ? matchText.trim() : undefined,
      useRegex: needsText ? useRegex : false,
      caseSensitive: needsText ? caseSensitive : false,
      label,
    });
    if (needsText) setMatchText('');
  };

  return (
    <div>
      <HoverTip
        side="left"
        block
        heading="Delete Whole Records (Bulk Rule)"
        text="Remove entire titles from the file based on a condition — e.g. delete all records missing an eBook URL (856) or containing unwanted text. Reversible anytime by unchecking or removing the rule."
      >
        <button
          type="button"
          onClick={onToggle}
          className="w-full px-3 py-2 flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200 hover:bg-[#F3F3F3] dark:hover:bg-[#1E222A] cursor-pointer"
        >
          <span>Delete Records (Bulk)</span>
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>
      </HoverTip>

      {isOpen && (
        <div className="px-3 pb-3 pt-1 flex flex-col gap-2">
          <HoverTip
            side="left"
            block
            text="Choose the rule for deciding which complete records to drop from the exported file."
          >
            <div className="w-full">
              <label htmlFor="delrec-cond" className="block text-[11px] text-zinc-500 mb-0.5">
                Remove whole records when…
              </label>
              <select
                id="delrec-cond"
                value={condition}
                onChange={(e) => setCondition(e.target.value as DeleteRecordCondition)}
                className={SELECT_CLS}
              >
                <option value="missingTag">Missing tag / subfield</option>
                <option value="hasTag">Has tag / subfield</option>
                <option value="contains">Contains text / regex</option>
                <option value="notContains">Does not contain text / regex</option>
              </select>
            </div>
          </HoverTip>

          <div className="grid grid-cols-2 gap-1.5">
            <HoverTip
              side="left"
              block
              text={
                needsText
                  ? "3-digit MARC tag to inspect (e.g. 245 for title, 856 for link), or enter * to search every field."
                  : "3-digit MARC tag to check (e.g. 856 for URL, 020 for ISBN, 952 for Koha holdings)."
              }
            >
              <div className="w-full">
                <label htmlFor="delrec-tag" className="block text-[11px] text-zinc-500 mb-0.5">
                  Tag{needsText ? ' (* = anywhere)' : ''}
                </label>
                <input
                  id="delrec-tag"
                  type="text"
                  maxLength={3}
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  placeholder={needsText ? '* or 245' : '856'}
                  className={INPUT_CLS}
                />
              </div>
            </HoverTip>
            <HoverTip
              side="left"
              block
              text="Optional single-character subfield letter (e.g. u for 856$u URL, a for 020$a ISBN). Leave blank to check the whole tag."
            >
              <div className="w-full">
                <label htmlFor="delrec-sub" className="block text-[11px] text-zinc-500 mb-0.5">
                  Subfield $ (opt)
                </label>
                <input
                  id="delrec-sub"
                  type="text"
                  maxLength={2}
                  value={subfield}
                  onChange={(e) => setSubfield(e.target.value)}
                  placeholder="any"
                  className={INPUT_CLS}
                />
              </div>
            </HoverTip>
          </div>

          {needsText && (
            <>
              <div>
                <label htmlFor="delrec-text" className="block text-[11px] text-zinc-500 mb-0.5">
                  Match text
                </label>
                <input
                  id="delrec-text"
                  type="text"
                  value={matchText}
                  onChange={(e) => setMatchText(e.target.value)}
                  placeholder="e.g. erratum or Oxford"
                  className={INPUT_CLS}
                />
              </div>
              <div className="flex items-center gap-3 text-[11px] text-zinc-600 dark:text-zinc-400">
                <HoverTip
                  side="left"
                  text="Treat the search text as a Regular Expression pattern (e.g. ^202[0-3] to match years 2020–2023)."
                >
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useRegex}
                      onChange={(e) => setUseRegex(e.target.checked)}
                      className="accent-[#0F4C81]"
                    />
                    <span>Regex</span>
                  </label>
                </HoverTip>
                <HoverTip
                  side="left"
                  text="Only match exact uppercase/lowercase spelling (e.g. 'Oxford' won't match 'oxford')."
                >
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={caseSensitive}
                      onChange={(e) => setCaseSensitive(e.target.checked)}
                      className="accent-[#0F4C81]"
                    />
                    <span>Match case</span>
                  </label>
                </HoverTip>
              </div>
            </>
          )}

          <HoverTip
            side="left"
            block
            text="Adds this deletion rule to your pipeline and updates the preview immediately. Original file is untouched until you export."
          >
            <button
              type="button"
              disabled={isDisabled}
              onClick={handleQueue}
              className="w-full inline-flex items-center justify-center gap-1 py-1.5 rounded bg-rose-700 hover:bg-rose-800 dark:bg-rose-700 dark:hover:bg-rose-600 text-white font-medium disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Queue Delete Records Rule</span>
            </button>
          </HoverTip>
        </div>
      )}
    </div>
  );
}
