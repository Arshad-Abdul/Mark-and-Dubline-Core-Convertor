interface Props {
  header: string[];
  labelRow: string[] | null;
  rows: string[][];
}

export default function PreviewTable({ header, labelRow, rows }: Props) {
  return (
    <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 bg-[#F3F1EB] dark:bg-[#1E222B] border-b border-[#E4E2DA] dark:border-[#2C313B]">
          <tr>
            <th className="py-2.5 px-3 font-mono text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 border-r border-[#E4E2DA] dark:border-[#2C313B] w-10 text-center">
              #
            </th>
            {header.map((col, i) => (
              <th
                key={i}
                className="py-2.5 px-3 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 border-r border-[#E4E2DA] dark:border-[#2C313B] whitespace-nowrap"
              >
                {col}
              </th>
            ))}
          </tr>
          {labelRow && (
            <tr className="bg-[#F9F8F4] dark:bg-[#191C23]">
              <th className="py-1.5 px-3 border-r border-b border-[#E4E2DA] dark:border-[#2C313B]" />
              {labelRow.map((label, i) => (
                <th
                  key={i}
                  className="py-1.5 px-3 font-normal italic text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap border-r border-b border-[#E4E2DA] dark:border-[#2C313B]"
                >
                  {i === 0 ? '' : label}
                </th>
              ))}
            </tr>
          )}
        </thead>
        <tbody className="divide-y divide-[#ECEAE2] dark:divide-[#242832]">
          {rows.map((row, rIdx) => (
            <tr
              key={rIdx}
              className="hover:bg-[#F9F8F4] dark:hover:bg-[#1D212A] transition-colors"
            >
              <td className="py-2 px-2.5 font-mono text-[11px] text-zinc-400 border-r border-[#ECEAE2] dark:border-[#242832] text-center bg-[#FBFAF7] dark:bg-[#15181E]">
                {rIdx + 1}
              </td>
              {row.map((cell, cIdx) => (
                <td
                  key={cIdx}
                  title={cell}
                  className="py-2 px-3 border-r border-[#F0EEE8] dark:border-[#222630] max-w-[230px] truncate text-zinc-800 dark:text-zinc-200"
                >
                  {cell ? cell : <span className="text-zinc-300 dark:text-zinc-600">—</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
