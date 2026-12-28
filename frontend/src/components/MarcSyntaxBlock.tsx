import { renderMarcLine } from '../utils/marcHighlight';

export default function MarcSyntaxBlock({ text }: { text: string }) {
  const lines = (text || '').split(/\r?\n/);
  return (
    <div className="font-mono text-[12px] leading-[1.6] whitespace-pre-wrap break-words">
      {lines.map((line, idx) => (
        <div key={idx} className={line.trim() === '' ? 'h-3' : undefined}>
          {line.trim() === '' ? null : renderMarcLine(line)}
        </div>
      ))}
    </div>
  );
}
