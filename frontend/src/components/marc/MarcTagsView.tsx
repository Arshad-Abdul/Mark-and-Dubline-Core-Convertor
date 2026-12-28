import type { TagInfo } from '../../types';

interface MarcTagsViewProps {
  tags: TagInfo[];
  selectedTags: Set<string>;
  fileCount: number;
  onChangeSelectedTags: (next: Set<string>) => void;
}

export default function MarcTagsView({
  tags,
  selectedTags,
  fileCount,
  onChangeSelectedTags,
}: MarcTagsViewProps) {
  return (
    <div className="h-full flex flex-col">
      <div className="px-4 py-2 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <span className="text-zinc-600 dark:text-zinc-400">
          {fileCount > 1
            ? `Tag checkboxes apply to Split Active File (${selectedTags.size}/${tags.length}). To strip a tag across all ${fileCount} files, use Batch Tools → Delete Field.`
            : `Check tags to include in export (${selectedTags.size} of ${tags.length} selected)`}
        </span>
        <button
          type="button"
          onClick={() =>
            onChangeSelectedTags(
              selectedTags.size === tags.length ? new Set() : new Set(tags.map((t) => t.tag)),
            )
          }
          className="text-[#0F4C81] dark:text-blue-400 font-medium hover:underline cursor-pointer"
        >
          {selectedTags.size === tags.length ? 'Deselect all' : 'Select all'}
        </button>
      </div>
      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#DCDCDC] dark:border-[#2B3038] text-zinc-600 dark:text-zinc-300">
            <tr>
              <th className="py-1.5 px-4 w-10">Inc</th>
              <th className="py-1.5 px-3 font-mono w-20">Tag</th>
              <th className="py-1.5 px-3">MARC21 Field Name</th>
              <th className="py-1.5 px-4 text-right font-mono w-28">Occurrences</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
            {tags.map(({ tag, count, label }) => {
              const checked = selectedTags.has(tag);
              const toggleTag = () => {
                const next = new Set(selectedTags);
                if (next.has(tag)) next.delete(tag);
                else next.add(tag);
                onChangeSelectedTags(next);
              };
              return (
                <tr
                  key={tag}
                  onClick={toggleTag}
                  className="hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26] cursor-pointer"
                >
                  <td className="py-1.5 px-4">
                    <input
                      type="checkbox"
                      checked={checked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={toggleTag}
                      aria-label={`Include tag ${tag}`}
                      className="accent-[#0F4C81] dark:accent-blue-500 cursor-pointer"
                    />
                  </td>
                  <td className="py-1.5 px-3 font-mono font-semibold text-[#0F4C81] dark:text-blue-300">
                    ={tag}
                  </td>
                  <td className="py-1.5 px-3 text-zinc-700 dark:text-zinc-300">
                    {label || <span className="text-zinc-400">Local / Custom Field</span>}
                  </td>
                  <td className="py-1.5 px-4 text-right font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
                    {count.toLocaleString()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
