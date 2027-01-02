import type { ReactNode } from 'react';

export const MARC_CONTROL_TAGS = new Set([
  'LDR',
  '001',
  '002',
  '003',
  '004',
  '005',
  '006',
  '007',
  '008',
  '009',
]);

function renderSubfieldsColored(tag: string, rest: string): ReactNode {
  const tokens: { isCode: boolean; text: string }[] = [];
  let i = 0;
  let buffer = '';
  let currentCode = '';

  while (i < rest.length) {
    const ch = rest[i];
    const next = rest[i + 1];
    const isPriceSubfield =
      (currentCode === 'c' && (tag === '020' || tag === '022' || tag === '024')) ||
      (tag === '365' && currentCode === 'b') ||
      (tag === '952' && (currentCode === 'g' || currentCode === 'v'));
    const looksLikePriceAmount =
      next !== undefined &&
      /^[0-9]/.test(next) &&
      /^\d+(?:,\d{3})*(?:\.\d{1,2})?(?:[\s).,;/-]|$)/.test(rest.slice(i + 1));
    const isCurrencyLiteral =
      ch === '$' &&
      isPriceSubfield &&
      looksLikePriceAmount &&
      (buffer.length === 0 ||
        /(?:^|[\s(])(?:US|CA|AU|NZ|HK|SG|USD|CAD|AUD)?\s*$/i.test(buffer));

    if (ch === '$' && next !== undefined && /[0-9A-Za-z]/.test(next) && !isCurrencyLiteral) {
      if (buffer) {
        tokens.push({ isCode: false, text: buffer });
        buffer = '';
      }
      currentCode = next;
      tokens.push({ isCode: true, text: `$${next}` });
      i += 2;
    } else {
      buffer += ch;
      i += 1;
    }
  }
  if (buffer) tokens.push({ isCode: false, text: buffer });

  let subfieldCount = 0;
  return tokens.map((tok, idx) => {
    if (tok.isCode) {
      const isSubsequent = subfieldCount > 0;
      subfieldCount += 1;
      return (
        <span
          key={idx}
          className={`text-[#B91C1C] dark:text-[#F87171] font-semibold${isSubsequent ? ' ml-1' : ''}`}
        >
          {tok.text}
        </span>
      );
    }
    return (
      <span key={idx} className="text-zinc-900 dark:text-zinc-100">
        {tok.text}
      </span>
    );
  });
}

export function renderMarcLine(line: string): ReactNode {
  const match = line.match(/^(=(\S{3}))(\s{1,2})(.*)$/);
  if (!match) return <span className="text-zinc-600 dark:text-zinc-400">{line}</span>;

  const [, fullTag, tag, sep, content] = match;
  if (MARC_CONTROL_TAGS.has(tag)) {
    return (
      <>
        <span className="text-[#0D6E6E] dark:text-[#5EEAD4] font-semibold">{fullTag}</span>
        <span>{sep}</span>
        <span className="text-zinc-700 dark:text-zinc-300">{content}</span>
      </>
    );
  }

  return (
    <>
      <span className="text-[#0F4C81] dark:text-[#7DD3FC] font-semibold">{fullTag}</span>
      <span>{sep}</span>
      <span className="text-[#B45309] dark:text-[#FBBF24] font-medium">{content.slice(0, 2)}</span>
      {renderSubfieldsColored(tag, content.slice(2))}
    </>
  );
}
