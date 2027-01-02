import { formatFieldContent, parseFieldContent } from './fieldFormat.js';

const LINE_RE = /^=(LDR|[0-9A-Za-z]{3})(?:\s\s?(.*))?$/;
const PRESERVE_TRAILING_SPACES_TAGS = new Set(['LDR', '006', '007', '008']);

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
export function parseMarcMnemonic(text, { singleRecord = false } = {}) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r\n|\r|\n/);

  const tokens = [];
  let hasLeaderLines = false;

  for (const rawLine of lines) {
    if (rawLine.trim().length === 0) {
      tokens.push({ type: 'blank' });
      continue;
    }

    const line = rawLine.replace(/\r+$/, '');
    const match = line.match(LINE_RE);
    if (!match) continue;

    const tag = match[1];
    const rawContent = match[2] ?? '';
    const content = PRESERVE_TRAILING_SPACES_TAGS.has(tag) ? rawContent : rawContent.trimEnd();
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
      if (!hasLeaderLines && !singleRecord) flush();
      continue;
    }

    if (tok.tag === 'LDR') {
      if (!singleRecord || !current) {
        flush();
        // Convert MarcEdit `\` blank placeholders in Leader to spaces
        current = {
          leader: String(tok.content || '').replace(/\\/g, ' '),
          fields: [],
          _hasExplicitLeader: true,
        };
      }
      continue;
    }

    if (!current) current = { leader: '', fields: [], _hasExplicitLeader: false };
    current.fields.push(parseFieldContent(tok.tag, tok.content));
  }

  flush();

  if (singleRecord) {
    return records.map((r) => ({ leader: r.leader, fields: r.fields }));
  }

  // Safety check:
  // - Leaderless blocks: split if multiple 245 or 001 exist.
  // - Explicit `=LDR` blocks: ONLY split partial-leader files where a true record-boundary
  //   tag reset occurs (e.g. a later 001/245 after a >245 field like 952/264), never shredding
  //   a single record with adjacent duplicate 245 or 001 tags!
  const expanded = [];
  for (const rec of records) {
    const hasExplicit = Boolean(rec._hasExplicitLeader);
    const cleanRec = { leader: rec.leader, fields: rec.fields };
    let count245 = 0;
    let count001 = 0;
    let seenPost245 = false;
    let hasBoundaryReset = false;
    for (const f of cleanRec.fields) {
      const n = parseInt(f.tag, 10);
      if (f.tag === '245') {
        if (count245 > 0 && seenPost245) hasBoundaryReset = true;
        count245 += 1;
      } else if (f.tag === '001') {
        if (count001 > 0 && seenPost245) hasBoundaryReset = true;
        count001 += 1;
      } else if (!Number.isNaN(n) && n > 245) {
        seenPost245 = true;
      }
    }
    const shouldExpand = hasExplicit
      ? hasBoundaryReset && (count245 > 1 || count001 > 1)
      : count245 > 1 || count001 > 1;
    if (shouldExpand) {
      expanded.push(...splitMergedLeaderlessRecord(cleanRec));
    } else {
      expanded.push(cleanRec);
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
