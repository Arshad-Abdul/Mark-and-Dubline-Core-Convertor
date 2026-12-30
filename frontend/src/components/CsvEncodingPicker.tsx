import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { CsvEncoding } from '../types';
import { CSV_ENCODING_OPTIONS, getCsvEncodingMeta } from '../constants/csvEncoding';
import HoverTip from './HoverTip';

interface CsvEncodingPickerProps {
  idPrefix: string;
  value: CsvEncoding;
  onChange: (encoding: CsvEncoding) => void;
  recommendedId: CsvEncoding;
  recommendedContext: string;
}

export default function CsvEncodingPicker({
  idPrefix,
  value,
  onChange,
  recommendedId,
  recommendedContext,
}: CsvEncodingPickerProps) {
  const [showGuide, setShowGuide] = useState(false);
  const selected = getCsvEncodingMeta(value);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <HoverTip
          side="left"
          heading="CSV Character Encoding"
          text="Controls how accents and special symbols are saved in the CSV file. Use UTF-8 with BOM for Microsoft Excel, or UTF-8 without BOM for DSpace / Linux / Python."
        >
          <label
            htmlFor={`${idPrefix}-csv-encoding`}
            className="font-medium text-zinc-800 dark:text-zinc-200 cursor-help"
          >
            CSV Character Encoding
          </label>
        </HoverTip>
        <HoverTip
          side="left"
          text="Expand a side-by-side comparison of all 4 CSV encodings (UTF-8 BOM, UTF-8, Windows-1252, ASCII) and click any option to select it."
        >
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-0.5 text-[11px] text-[#0F4C81] dark:text-blue-400 hover:underline cursor-pointer"
          >
            {showGuide ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            <span>Which to choose?</span>
          </button>
        </HoverTip>
      </div>

      <select
        id={`${idPrefix}-csv-encoding`}
        value={value}
        onChange={(e) => onChange(e.target.value as CsvEncoding)}
        className="w-full rounded border border-[#D4D4D4] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1.5 text-[11px] font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
      >
        {CSV_ENCODING_OPTIONS.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
            {opt.id === recommendedId ? ` (${recommendedContext} default)` : ''}
          </option>
        ))}
      </select>

      <div className="px-2.5 py-1.5 rounded border border-[#E5E5E5] dark:border-[#2B3038] bg-white dark:bg-[#141619] text-[11px] leading-snug">
        <div className="text-zinc-800 dark:text-zinc-200">
          <span className="font-semibold">Best for:</span> {selected.bestFor}
        </div>
        <div className="text-zinc-500 dark:text-zinc-400 mt-0.5">{selected.description}</div>
      </div>

      {showGuide && (
        <div className="rounded border border-[#DCDCDC] dark:border-[#2E343E] bg-white dark:bg-[#141619] divide-y divide-[#EFEFEF] dark:divide-[#22272F] text-[11px]">
          {CSV_ENCODING_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`w-full text-left px-2.5 py-1.5 cursor-pointer transition-colors ${
                opt.id === value
                  ? 'bg-[#E8EEF5] dark:bg-[#1E293B]'
                  : 'hover:bg-[#F7F9FB] dark:hover:bg-[#1A1E26]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                  {opt.label}
                </span>
                {opt.id === recommendedId && (
                  <span className="text-[10px] font-medium text-[#0F4C81] dark:text-blue-300">
                    Recommended
                  </span>
                )}
              </div>
              <div className="text-zinc-600 dark:text-zinc-300">{opt.bestFor}</div>
              <div className="text-zinc-500 dark:text-zinc-400 text-[10px] mt-0.5">
                {opt.description}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
