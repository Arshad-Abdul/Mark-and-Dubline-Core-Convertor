import { formatFieldContent, parseFieldContent } from './fieldFormat.js';

const LINE_RE = /^=(LDR|[0-9A-Za-z]{3})(?:\s\s?(.*))?$/;

/**
 * Fallback splitter for leaderless `.mrk` files that have neither `=LDR` lines
 * nor blank lines separating records (e.g., contiguous Excel-to-MRK exports).
 * Only invoked when a leaderless block contains multiple `245` or `001` fields.
 */
function splitMergedLeaderlessRecord(record) {
  const out = [];
  let current = { leader: record.leader || '', fields: [] };
  let has245 = false;
  let has001 = false;
  let prevTagNum = -1;

  for (const field of record.fields) {
    const tagNum = parseInt(field.tag, 10);
    const numeric = Number.isNaN(tagNum) ? 999 : tagNum;

    const shouldSplit =
      current.fields.length > 0 &&
      ((field.tag === '245' && has245) ||
        (field.tag === '001' && has001) ||
        (has245 && numeric < prevTagNum && numeric <= 245));

    if (shouldSplit) {
      out.push(current);
      current = { leader: record.leader || '', fields: [] };
      has245 = false;
      has001 = false;
      prevTagNum = -1;
    }

    current.fields.push(field);
    if (field.tag === '245') has245 = true;
    if (field.tag === '001') has001 = true;
    prevTagNum = numeric;
  }

  if (current.fields.length > 0) out.push(current);
  return out;
}

// Parses .mrk (MARC mnemonic / breaker) text into canonical records.
// Supports all real-world `.mrk` exports:
// 1. Standard records delimited by `=LDR` (including empty `=LDR  ` lines)
// 2. Leaderless records delimited by blank lines (e.g., Excel/delimited exports)
// 3. Leaderless records concatenated with no blank lines (split via non-repeatable 245/001 & tag reset)
export function parseMarcMnemonic(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r\n|\r|\n/);

  const tokens = [];
  let hasLeaderLines = false;

  for (const rawLine of lines) {
    if (rawLine.trim().length === 0) {
      tokens.push({ type: 'blank' });
      continue;
    }

    const line = rawLine.trimEnd();
    const match = line.match(LINE_RE);
    if (!match) continue;

    const tag = match[1];
    const content = match[2] ?? '';
    if (tag === 'LDR') hasLeaderLines = true;
    tokens.push({ type: 'field', tag, content });
  }

  const records = [];
  let current = null;

  const flush = () => {
    if (current && (current.fields.length > 0 || current.leader)) {
      records.push(current);
    }
    current = null;
  };

  for (const tok of tokens) {
    if (tok.type === 'blank') {
      if (!hasLeaderLines) flush();
      continue;
    }

    if (tok.tag === 'LDR') {
      flush();
      // Convert MarcEdit `\` blank placeholders in Leader to spaces
      current = { leader: String(tok.content || '').replace(/\\/g, ' '), fields: [] };
      continue;
    }

    if (!current) current = { leader: '', fields: [] };
    current.fields.push(parseFieldContent(tok.tag, tok.content));
  }

  flush();

  // Safety check for both leaderless AND partial-leader `.mrk` files:
  // if any block still contains multiple distinct 245 or 001 records merged together,
  // split cleanly on record boundaries.
  const expanded = [];
  for (const rec of records) {
    let count245 = 0;
    let count001 = 0;
    for (const f of rec.fields) {
      if (f.tag === '245') count245 += 1;
      if (f.tag === '001') count001 += 1;
    }
    if (count245 > 1 || count001 > 1) {
      expanded.push(...splitMergedLeaderlessRecord(rec));
    } else {
      expanded.push(rec);
    }
  }

  return expanded;
}

// Serializes canonical records into .mrk text.
export function writeMarcMnemonic(records) {
  const blocks = records.map((record) => {
    const lines = [`=LDR  ${record.leader || ''}`];
    for (const field of record.fields) {
      lines.push(`=${field.tag}  ${formatFieldContent(field)}`);
    }
    return lines.join('\n');
  });
  return blocks.join('\n\n') + '\n';
}
