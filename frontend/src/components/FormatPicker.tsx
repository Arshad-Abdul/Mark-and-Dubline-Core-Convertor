import { FORMATS } from '../types';
import type { MarcFormat } from '../types';

interface Props {
  value: MarcFormat;
  onChange: (format: MarcFormat) => void;
  disabledFormat?: MarcFormat | null;
}

export default function FormatPicker({ value, onChange, disabledFormat }: Props) {
  return (
    <div role="radiogroup" aria-label="Output format" className="flex flex-col gap-1.5">
      {FORMATS.map((format) => {
        const isDisabled = format.id === disabledFormat;
        const isSelected = format.id === value && !isDisabled;
        return (
          <button
            key={format.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            disabled={isDisabled}
            onClick={() => onChange(format.id)}
            className={`flex items-center justify-between rounded-md border px-3 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B365D] dark:focus-visible:ring-blue-400
              ${isSelected
                ? 'border-[#1B365D] dark:border-blue-500 bg-[#1B365D]/5 dark:bg-blue-950/35 text-[#1B365D] dark:text-blue-200'
                : 'border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#181B21] hover:border-[#C5C1B4] dark:hover:border-[#3F4654] text-zinc-800 dark:text-zinc-200'}
              ${isDisabled ? 'opacity-45 cursor-not-allowed bg-[#F3F1EB] dark:bg-[#13161B]' : 'cursor-pointer'}`}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold leading-tight">{format.label}</div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                {isDisabled ? 'Current input format' : format.description}
              </div>
            </div>
            <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 bg-[#F3F1EB] dark:bg-[#232731] px-1.5 py-0.5 rounded shrink-0 ml-2">
              {format.extension}
            </span>
          </button>
        );
      })}
    </div>
  );
}
