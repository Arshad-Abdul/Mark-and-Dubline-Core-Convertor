import type { PreviewResult } from '../../types';

interface MarcTableViewProps {
  preview: PreviewResult;
  includeLabels: boolean;
  activeIndex: number;
  onSelectRow: (rowIndex: number) => void;
}

export default function MarcTableView({
  preview,
  includeLabels,
  activeIndex,
  onSelectRow,
}: MarcTableViewProps) {
  if (preview.recordCount === 0 || preview.rows.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
        No active records to display in Table view. Restore deleted records or adjust your filters.
      </div>
    );
  }
  return (
    <div className="h-full overflow-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 bg-[#F3F3F3] dark:bg-[#1B1E23] border-b border-[#D8D8D8] dark:border-[#262B33]">
          <tr>
            <th className="py-1.5 px-2.5 font-mono text-[11px] font-semibold text-zinc-500 border-r border-[#D8D8D8] dark:border-[#262B33] w-10 text-center">
              #
            </th>
            {preview.header.map((col, idx) => (
              <th
                key={idx}
                className="py-1.5 px-2.5 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 border-r border-[#D8D8D8] dark:border-[#262B33] whitespace-nowrap"
              >
                {col}
              </th>
            ))}
          </tr>
          {includeLabels && preview.labelRow && (
            <tr className="bg-[#FAFAFA] dark:bg-[#171A20]">
              <th className="py-1 px-2 border-r border-b border-[#E5E5E5] dark:border-[#262B33]" />
              {preview.labelRow.map((lbl, idx) => (
                <th
                  key={idx}
                  className="py-1 px-2.5 font-normal italic text-[11px] text-zinc-500 border-r border-b border-[#E5E5E5] dark:border-[#262B33] whitespace-nowrap"
                >
                  {idx === 0 && lbl.startsWith('↳') ? 'Record Leader' : lbl}
                </th>
              ))}
            </tr>
          )}
        </thead>
        <tbody className="divide-y divide-[#EFEFEF] dark:divide-[#22272F]">
          {preview.rows.map((row, rIdx) => (
            <tr
              key={rIdx}
              onClick={() => onSelectRow(rIdx)}
              className={`cursor-pointer transition-colors ${
                rIdx === activeIndex
                  ? 'bg-[#E8EEF5] dark:bg-[#1E293B]'
                  : 'hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]'
              }`}
            >
              <td className="py-1.5 px-2 font-mono text-[11px] text-zinc-400 border-r border-[#E5E5E5] dark:border-[#262B33] text-center tabular-nums">
                {rIdx + 1}
              </td>
              {row.map((cell, cIdx) => (
                <td
                  key={cIdx}
                  title={cell}
                  className="py-1.5 px-2.5 border-r border-[#F3F3F3] dark:border-[#1E232B] max-w-[230px] truncate text-zinc-800 dark:text-zinc-200"
                >
                  {cell || <span className="text-zinc-300 dark:text-zinc-600">—</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
