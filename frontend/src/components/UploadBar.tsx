import { useCallback, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import { formatFileSize } from '../utils';

interface UploadBarProps {
  accept: string;
  multiple?: boolean;
  files: File[];
  title: string;
  subtitle: string;
  recordCount?: number | null;
  sourceNote?: string;
  onSelectFiles: (files: File[]) => void;
  onRemoveFile?: (index: number) => void;
  onClearAll?: () => void;
}

export default function UploadBar({
  accept,
  multiple = false,
  files,
  title,
  subtitle,
  recordCount,
  sourceNote,
  onSelectFiles,
  onRemoveFile,
  onClearAll,
}: UploadBarProps) {
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = () => inputRef.current?.click();

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPicker();
    }
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);
      const dropped = e.dataTransfer.files;
      if (dropped && dropped.length > 0) {
        onSelectFiles(multiple ? Array.from(dropped) : [dropped[0]]);
      }
    },
    [multiple, onSelectFiles],
  );

  const hasFiles = files.length > 0;
  const singleFile = files.length === 1 ? files[0] : null;

  return (
    <div className="flex flex-col gap-2">
      <div
        role="button"
        tabIndex={0}
        aria-label={hasFiles ? 'Replace or add catalog file' : title}
        onKeyDown={handleKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={openPicker}
        className={`group flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border px-4 py-3.5 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B365D] dark:focus-visible:ring-blue-400
          ${isDragging
            ? 'border-[#1B365D] dark:border-blue-400 bg-[#1B365D]/5 dark:bg-blue-950/30'
            : hasFiles
              ? 'border-[#DCD9D0] dark:border-[#2C313B] bg-white dark:bg-[#181B21] hover:border-[#B9B4A7] dark:hover:border-[#3E4554]'
              : 'border-dashed border-[#C7C3B7] dark:border-[#343A46] bg-[#FBFAF7] dark:bg-[#15181E] hover:border-[#1B365D] dark:hover:border-blue-400 hover:bg-white dark:hover:bg-[#181B21]'}`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple={multiple}
          accept={accept}
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onSelectFiles(multiple ? Array.from(e.target.files) : [e.target.files[0]]);
            }
            e.target.value = '';
          }}
        />

        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border
              ${hasFiles
                ? 'border-[#1B365D]/20 dark:border-blue-500/30 bg-[#1B365D]/5 dark:bg-blue-950/40 text-[#1B365D] dark:text-blue-300'
                : 'border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#1D2129] text-zinc-500 dark:text-zinc-400 group-hover:text-[#1B365D] dark:group-hover:text-blue-300'}`}
          >
            {hasFiles ? <FileText className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
          </div>

          <div className="min-w-0">
            {singleFile ? (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                    {singleFile.name}
                  </span>
                  <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    {formatFileSize(singleFile.size)}
                  </span>
                  {typeof recordCount === 'number' && (
                    <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-200 bg-[#EFECE4] dark:bg-[#252A34] px-1.5 py-0.5 rounded">
                      {recordCount.toLocaleString()} {recordCount === 1 ? 'record' : 'records'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {sourceNote || (multiple ? 'Drop more files for batch export, or click to add.' : 'Drop or browse another file to replace.')}
                </p>
              </>
            ) : hasFiles ? (
              <>
                <p className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
                  {files.length} files selected for batch conversion
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Click or drop more files to append to this batch.
                </p>
              </>
            ) : (
              <>
                <p className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">{title}</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{subtitle}</p>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
          {hasFiles && onClearAll && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClearAll();
              }}
              className="rounded-md px-2.5 py-1.5 text-xs font-medium text-zinc-500 hover:text-rose-700 dark:text-zinc-400 dark:hover:text-rose-400 transition-colors cursor-pointer"
            >
              Clear
            </button>
          )}
          <span className="rounded-md border border-[#D4D0C5] dark:border-[#343A46] bg-white dark:bg-[#20242D] px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 group-hover:border-[#1B365D] dark:group-hover:border-blue-400 transition-colors">
            {hasFiles ? (multiple ? 'Add files' : 'Replace') : 'Choose file'}
          </span>
        </div>
      </div>

      {multiple && files.length > 1 && onRemoveFile && (
        <ul className="flex flex-wrap gap-1.5">
          {files.map((f, index) => (
            <li
              key={`${f.name}-${f.size}-${index}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E2DA] dark:border-[#2C313B] bg-white dark:bg-[#181B21] px-2.5 py-1 text-xs"
            >
              <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate max-w-[200px]">
                {f.name}
              </span>
              <span className="font-mono text-[11px] text-zinc-400">{formatFileSize(f.size)}</span>
              <button
                type="button"
                onClick={() => onRemoveFile(index)}
                aria-label={`Remove ${f.name}`}
                className="text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer p-0.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
