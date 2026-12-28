import type { TagInfo } from '../types';

interface Props {
  tags: TagInfo[];
  selected: Set<string>;
  onChange: (selected: Set<string>) => void;
}

export default function TagFilter({ tags, selected, onChange }: Props) {
  if (tags.length === 0) return null;

  const allSelected = selected.size === tags.length;

  const toggle = (tag: string) => {
    const next = new Set(selected);
    if (next.has(tag)) next.delete(tag);
    else next.add(tag);
    onChange(next);
  };

  return (
    <div className="p-4">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          Select which MARC tags to include in the export ({selected.size} of {tags.length} selected):
        </p>
        <button
          type="button"
          onClick={() => onChange(allSelected ? new Set() : new Set(tags.map((t) => t.tag)))}
          className="text-xs text-[#1B365D] dark:text-blue-400 font-medium hover:underline cursor-pointer shrink-0 ml-3"
        >
          {allSelected ? 'Deselect all' : 'Select all'}
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5 max-h-72 overflow-y-auto">
        {tags.map(({ tag, count }) => {
          const isChecked = selected.has(tag);
          return (
            <label
              key={tag}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[#1B365D] dark:focus-within:ring-blue-400
                ${isChecked
                  ? 'border-[#1B365D] dark:border-blue-500 bg-[#1B365D]/6 dark:bg-blue-950/40 text-[#1B365D] dark:text-blue-200 font-medium'
                  : 'border-[#E4E2DA] dark:border-[#2C313B] bg-[#FBFAF7] dark:bg-[#14171C] text-zinc-500 dark:text-zinc-400 hover:border-[#C5C1B4]'}`}
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={isChecked}
                onChange={() => toggle(tag)}
              />
              <span className="font-mono font-semibold">{tag}</span>
              <span className="text-[10px] opacity-70">×{count}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
