import { formatFieldContent, isControlTag, parseFieldContent } from './fieldFormat.js';
import {
  analyzeKohaHoldings,
  extractBarcodeSourceField,
  extractPriceFrom020c,
  extractUrlFrom856u,
  formatSequentialBarcode,
  sortKoha952Subfields,
} from './kohaHoldings.js';
import { deduplicateMarcItems, detectMarcDuplicates } from './marcDedup.js';
import { parseMarcMnemonic, writeMarcMnemonic } from './marcMnemonic.js';
import { expectedNonFilingIndicator, getRecordLanguage } from './validate.js';

function cloneRecord(record) {
  return {
    leader: record.leader || '',
    fields: (record.fields || []).map((f) =>
      f.value !== undefined
        ? { tag: f.tag, value: f.value }
        : {
            tag: f.tag,
            ind1: f.ind1 ?? ' ',
            ind2: f.ind2 ?? ' ',
            subfields: (f.subfields || []).map((sf) => ({ code: sf.code, value: sf.value })),
          },
    ),
  };
}

function sortFieldsByTag(fields) {
  return [...fields].sort((a, b) => {
    const na = parseInt(a.tag, 10);
    const nb = parseInt(b.tag, 10);
    const ka = Number.isNaN(na) ? 999 : na;
    const kb = Number.isNaN(nb) ? 999 : nb;
    return ka - kb;
  });
}

// Static ReDoS safety check: detects nested quantifiers (including nested groups & braced counts),
// quantified alternations, backreferences, and excessive chained wildcards before compiling user regexes.
function isPotentiallyUnsafeRegex(pattern) {
  if (/(\*\*|\+\+|\?\?|\*\+|\+\*)/.test(pattern)) return true;
  // Backreferences (\1..\9) can cause exponential backtracking
  if (/\\[1-9]/.test(pattern)) return true;
  // More than 2 unbounded .* or .+ wildcards in one expression
  const wildcards = pattern.match(/\.\s*[*+]/g);
  if (wildcards && wildcards.length > 2) return true;

  // Track parenthesis nesting: reject any group containing a quantifier or alternation `|`
  // when that group (or an enclosing group) is itself quantified (+, *, ?, {m,n})
  const stack = [];
  let inCharClass = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (inCharClass) {
      if (ch === ']') inCharClass = false;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      continue;
    }
    if (ch === '(') {
      stack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (ch === '|') {
      if (stack.length > 0) stack[stack.length - 1].hasAlternation = true;
      continue;
    }
    if (ch === '+' || ch === '*' || ch === '{') {
      if (ch === '{') {
        const closeBrace = pattern.indexOf('}', i);
        if (closeBrace === -1 || !/^\{\d+(?:,\d*)?\}$/.test(pattern.slice(i, closeBrace + 1))) {
          continue;
        }
        i = closeBrace;
      }
      if (stack.length > 0) stack[stack.length - 1].hasQuantifier = true;
      continue;
    }
    if (ch === ')') {
      const top = stack.pop();
      if (!top) continue;
      const next = pattern[i + 1];
      const groupQuantified =
        next === '+' ||
        next === '*' ||
        (next === '{' && /^\{\d+(?:,\d*)?\}/.test(pattern.slice(i + 1)));
      if (groupQuantified && (top.hasQuantifier || top.hasAlternation)) {
        return true;
      }
      if (stack.length > 0) {
        if (top.hasQuantifier || groupQuantified) stack[stack.length - 1].hasQuantifier = true;
        if (top.hasAlternation) stack[stack.length - 1].hasAlternation = true;
      }
    }
  }
  return false;
}

function compileMatcher(pattern, { useRegex = false, caseSensitive = false } = {}) {
  if (!pattern) return null;
  const flags = caseSensitive ? 'g' : 'gi';
  if (useRegex) {
    const str = String(pattern);
    if (str.length > 200) {
      const err = new Error('Regular expression exceeds the 200-character safety limit.');
      err.status = 400;
      throw err;
    }
    if (isPotentiallyUnsafeRegex(str)) {
      const err = new Error(
        `Unsafe nested quantifier or backtracking pattern in regular expression "${str.slice(0, 60)}". Simplify nested quantifiers, quantified alternations, or wildcards.`,
      );
      err.status = 400;
      throw err;
    }
    try {
      return new RegExp(str, flags);
    } catch (e) {
      const err = new Error(`Invalid regular expression "${str}": ${e.message}`);
      err.status = 400;
      throw err;
    }
  }
  const escaped = String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(escaped, flags);
}

function isOnlineRecord(record) {
  const fields = record.fields || [];
  for (const f of fields) {
    if (f.tag === '007' && typeof f.value === 'string' && f.value.toLowerCase().startsWith('cr')) {
      return true;
    }
    if (f.tag === '856') {
      const hasUrl = (f.subfields || []).some((sf) => sf.code === 'u' && sf.value);
      if (hasUrl) return true;
    }
    if (f.tag === '300') {
      const extent = (f.subfields || []).map((sf) => sf.value).join(' ');
      if (/online\s+resource|electronic/i.test(extent)) return true;
    }
  }
  return false;
}

function extractCallNumber(record, source = 'auto') {
  const tagsToTry =
    source === '050' ? ['050'] : source === '082' ? ['082'] : source === 'none' ? [] : ['050', '082', '090'];
  for (const tag of tagsToTry) {
    const field = (record.fields || []).find((f) => f.tag === tag && Array.isArray(f.subfields));
    if (!field) continue;
    const a = field.subfields.find((sf) => sf.code === 'a')?.value?.trim() || '';
    const b = field.subfields.find((sf) => sf.code === 'b')?.value?.trim() || '';
    const combined = [a, b].filter(Boolean).join(' ').trim();
    if (combined) return combined;
  }
  return '';
}

function normalizeTag(tag) {
  const clean = String(tag || '').trim();
  if (!/^[0-9A-Za-z]{3}$/.test(clean)) {
    const err = new Error(`Invalid 3-character MARC tag: "${tag}".`);
    err.status = 400;
    throw err;
  }
  return clean;
}

function normalizeIndicator(ind) {
  const s = String(ind ?? ' ');
  if (!s || s === '\\' || s === '_') return ' ';
  return s[0];
}

function normalizeSubfieldCode(code) {
  const clean = String(code || '').trim().replace(/^\$/, '');
  if (!/^[0-9A-Za-z]$/.test(clean)) {
    const err = new Error(`Invalid subfield code: "${code}". Use a single letter or digit (e.g. a, e, u).`);
    err.status = 400;
    throw err;
  }
  return clean;
}

/**
 * Evaluates whether a specific field occurrence matches occurrence selector
 * (all | first | afterFirst | last | nth) plus optional indicator and content conditions.
 */
function matchesFieldTarget(field, occIndex, occTotal, op, compiledWhereRegex) {
  const occurrence = op.occurrence || 'all';
  if (occurrence === 'first' && occIndex !== 0) return false;
  if (occurrence === 'afterFirst' && occIndex === 0) return false;
  if (occurrence === 'last' && occIndex !== occTotal - 1) return false;
  if (occurrence === 'nth') {
    const targetN = Math.max(1, parseInt(op.occurrenceNumber || '1', 10) || 1);
    if (occIndex !== targetN - 1) return false;
  }

  // Optional indicator filters
  if (op.ind1Filter !== undefined && op.ind1Filter !== '') {
    const expected1 = normalizeIndicator(op.ind1Filter);
    const actual1 = normalizeIndicator(field.ind1);
    if (actual1 !== expected1) return false;
  }
  if (op.ind2Filter !== undefined && op.ind2Filter !== '') {
    const expected2 = normalizeIndicator(op.ind2Filter);
    const actual2 = normalizeIndicator(field.ind2);
    if (actual2 !== expected2) return false;
  }

  // Optional content / subfield presence condition
  const whereOp = op.whereOperator || '';
  if (!whereOp) return true;

  const subFilter = String(op.whereSubfield || '').trim().replace(/^\$/, '');
  const subfields = Array.isArray(field.subfields) ? field.subfields : [];

  if (whereOp === 'missingSubfield') {
    if (!subFilter) return false;
    return !subfields.some((sf) => sf.code === subFilter && String(sf.value ?? '').trim() !== '');
  }
  if (whereOp === 'hasSubfield') {
    if (!subFilter) return false;
    return subfields.some((sf) => sf.code === subFilter && String(sf.value ?? '').trim() !== '');
  }

  // Text / Regex comparison
  let haystack = '';
  if (subFilter && Array.isArray(field.subfields)) {
    haystack = subfields
      .filter((sf) => sf.code === subFilter)
      .map((sf) => sf.value ?? '')
      .join(' ');
  } else {
    haystack = formatFieldContent(field);
  }

  if (whereOp === 'contains' || whereOp === 'regex') {
    if (!compiledWhereRegex) return false;
    compiledWhereRegex.lastIndex = 0;
    return compiledWhereRegex.test(haystack);
  }
  if (whereOp === 'notContains') {
    if (!compiledWhereRegex) return false;
    compiledWhereRegex.lastIndex = 0;
    return !compiledWhereRegex.test(haystack);
  }

  return true;
}

function buildWhereRegex(op) {
  const whereOp = op.whereOperator || '';
  if (!op.whereValue) return null;
  if (whereOp === 'regex') {
    return compileMatcher(op.whereValue, { useRegex: true, caseSensitive: Boolean(op.whereCaseSensitive) });
  }
  if (whereOp === 'contains' || whereOp === 'notContains') {
    return compileMatcher(op.whereValue, { useRegex: false, caseSensitive: Boolean(op.whereCaseSensitive) });
  }
  return null;
}

/**
 * Helper to count occurrences of matching tags within a single record.
 */
function countMatchingTag(fields, targetTag) {
  let count = 0;
  for (const f of fields) {
    if (targetTag === '*' || f.tag === targetTag) count += 1;
  }
  return count;
}

function isbn10To13(clean10) {
  const core9 = clean10.slice(0, 9);
  if (!/^\d{9}$/.test(core9)) return null;
  const prefix12 = `978${core9}`;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(prefix12[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${prefix12}${check}`;
}

function normalizeIsbnSubfieldValue(rawVal) {
  const str = String(rawVal ?? '').trim();
  if (!str) return str;
  const match = str.match(/^([0-9][0-9-\s]{8,16}[0-9Xx])(.*)$/);
  if (!match) return str;
  const [, rawIsbn, trailing] = match;
  const digits = rawIsbn.replace(/[^0-9Xx]/g, '').toUpperCase();

  let normalized = null;
  if (digits.length === 10 && /^\d{9}[\dX]$/.test(digits)) {
    normalized = isbn10To13(digits);
  } else if (digits.length === 13 && /^97[89]\d{10}$/.test(digits)) {
    normalized = digits;
  }

  if (!normalized) return str;
  const cleanTrailing = trailing ? (trailing.startsWith(' ') ? trailing : ` ${trailing.trimStart()}`) : '';
  return `${normalized}${cleanTrailing}`;
}

const COUNTRY_PLACE_PATTERNS = [
  [/\b(new\s+delhi|delhi|mumbai|bombay|hyderabad|bengaluru|bangalore|chennai|madras|kolkata|calcutta|pune|jaipur|lucknow|chandigarh|noida|gurgaon|gurugram|ahmedabad|kochi|thiruvananthapuram|varanasi|patna|bhopal|indore|india)\b/i, 'ii '],
  [/\b(new\s+york|ithaca|albany|rochester|syracuse|buffalo|\bny\b)\b/i, 'nyu'],
  [/\b(boston|cambridge,?\s*ma|massachusetts|amherst|\bma\b)\b/i, 'mau'],
  [/\b(chicago|urbana|evanston|illinois|\bil\b)\b/i, 'ilu'],
  [/\b(berkeley|stanford|los\s+angeles|san\s+francisco|san\s+diego|oakland|thousand\s+oaks|california|\bca\b)\b/i, 'cau'],
  [/\b(princeton|hoboken|new\s+brunswick|upper\s+saddle\s+river|new\s+jersey|\bnj\b)\b/i, 'nju'],
  [/\b(philadelphia|pittsburgh|pennsylvania|\bpa\b)\b/i, 'pau'],
  [/\b(washington,?\s*d\.?c\.?)\b/i, 'dcu'],
  [/\b(london|oxford|cambridge|manchester|edinburgh|abingdon|basingstoke|chichester|bristol|glasgow|england|united\s+kingdom|\bu\.?k\.?)\b/i, 'enk'],
  [/\b(berlin|munich|münchen|heidelberg|wiesbaden|frankfurt|stuttgart|hamburg|göttingen|leipzig|germany|deutschland)\b/i, 'gw '],
  [/\b(amsterdam|dordrecht|leiden|rotterdam|utrecht|netherlands|holland)\b/i, 'ne '],
  [/\b(cham|basel|geneva|zurich|zürich|bern|lausanne|switzerland)\b/i, 'sz '],
  [/\b(paris|lyon|marseille|france)\b/i, 'fr '],
  [/\b(singapore)\b/i, 'si '],
  [/\b(tokyo|kyoto|osaka|japan)\b/i, 'ja '],
  [/\b(beijing|shanghai|hong\s+kong|china)\b/i, 'cc '],
  [/\b(toronto|montreal|ottawa|vancouver|waterloo|canada)\b/i, 'xxc'],
  [/\b(sydney|melbourne|canberra|brisbane|australia)\b/i, 'at '],
  [/\b(united\s+states|\bu\.?s\.?a\.?)\b/i, 'xxu'],
];

export function detectCountryCodeFromRecord(record) {
  const fields = record?.fields || [];
  const placeParts = [];
  for (const tag of ['264', '260']) {
    for (const f of fields) {
      if (f.tag !== tag || !Array.isArray(f.subfields)) continue;
      for (const sf of f.subfields) {
        if (sf.code === 'a' && sf.value) placeParts.push(sf.value);
      }
    }
  }
  const combined = placeParts.join(' ');
  if (!combined.trim()) return 'xx ';
  for (const [rx, code] of COUNTRY_PLACE_PATTERNS) {
    if (rx.test(combined)) return code;
  }
  return 'xx ';
}

function padFixed(str, len, fill = ' ') {
  return String(str ?? '').padEnd(len, fill).slice(0, len);
}

function extractPubYearFromRecord(record) {
  const fields = record?.fields || [];
  const f264c = fields.find((f) => f.tag === '264')?.subfields?.find((s) => s.code === 'c')?.value || '';
  const f260c = fields.find((f) => f.tag === '260')?.subfields?.find((s) => s.code === 'c')?.value || '';
  const yearMatch = `${f264c} ${f260c}`.match(/\b(1[789]\d{2}|20\d{2})\b/);
  return yearMatch ? yearMatch[1] : '';
}

function buildGenerated008(record, opts = {}) {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const dateEntered = `${yy}${mm}${dd}`;

  const ldr = String(record?.leader || '');
  const ldrType = ldr[6] || 'a';
  const ldrLevel = ldr[7] || 'm';
  const isSerial = ldrLevel === 's';
  const isThesis = ldrType === 't';

  const autoYear = extractPubYearFromRecord(record);
  let pubType =
    opts.pubStatus && opts.pubStatus !== 'keep' && opts.pubStatus !== 'auto'
      ? String(opts.pubStatus)[0]
      : isSerial
        ? 'c'
        : autoYear
          ? 's'
          : 'n';

  let date1 = autoYear || '    ';
  if (opts.date1Mode === 'fixed' && opts.date1Value) {
    date1 = padFixed(String(opts.date1Value).replace(/[^0-9u ]/gi, ''), 4, ' ');
  }
  if (pubType === 'n' && /\d{4}/.test(date1)) pubType = 's';

  let date2 = isSerial || pubType === 'c' ? '9999' : '    ';
  if (opts.date2Mode === 'fixed' && opts.date2Value !== undefined) {
    date2 = padFixed(String(opts.date2Value).replace(/[^0-9u ]/gi, ''), 4, ' ');
  }

  let country = 'xx ';
  if (opts.countryMode === 'fixed' && opts.countryCode) {
    country = padFixed(String(opts.countryCode).toLowerCase(), 3, ' ');
  } else if (opts.countryMode === 'auto' || opts.autoCountry) {
    country = detectCountryCodeFromRecord(record);
  }

  let formOfItem = isOnlineRecord(record) ? 'o' : ' ';
  if (opts.formMode === 'o' || opts.formMode === ' ') {
    formOfItem = opts.formMode;
  }

  const defaultLang =
    opts.defaultLanguage && /^[a-z]{3}$/i.test(String(opts.defaultLanguage).trim())
      ? String(opts.defaultLanguage).trim().toLowerCase()
      : 'eng';
  let lang = getRecordLanguage(record) || defaultLang;
  if (opts.languageMode === 'fixed' && opts.languageCode) {
    const cleanLang = String(opts.languageCode).trim().toLowerCase();
    if (cleanLang) lang = cleanLang;
  }
  const lang3 = padFixed(lang, 3, ' ');

  const chars = `${dateEntered}${pubType}${date1}${date2}${country}     ${formOfItem}           ${lang3} d`
    .padEnd(40, ' ')
    .slice(0, 40)
    .split('');

  // Pos 24: Nature of contents (e.g. 'm' = Thesis/dissertation, 'b' = Bibliography, 'f' = Handbook)
  if (opts.natureOfContents && opts.natureOfContents !== 'keep') {
    chars[24] = opts.natureOfContents === 'clear' ? ' ' : String(opts.natureOfContents)[0];
  } else if (isThesis) {
    chars[24] = 'm';
  }
  // Pos 29: Conference publication (0/1)
  if (opts.conference === '0' || opts.conference === '1') {
    chars[29] = opts.conference;
  }
  // Pos 33: Literary form (0 = Non-fiction, 1 = Fiction, p = Poetry, d = Drama, e = Essays)
  if (['0', '1', 'p', 'd', 'e'].includes(opts.literaryForm)) {
    chars[33] = opts.literaryForm;
  }
  // Pos 39: Cataloging source ('d' = Other/Local, 'c' = Cooperative, ' ' = National)
  if (opts.catalogingSource && opts.catalogingSource !== 'keep') {
    chars[39] = String(opts.catalogingSource)[0];
  }

  return chars.join('');
}

/**
 * Applies an ordered list of MarcEdit-style batch operations (including occurrence-
 * and condition-targeted subfield edits) and per-record manual `.mrk` edits to
 * canonical MARC21 records, while preserving original record index mapping across deduplication.
 */
export const DELETED_RECORD_SENTINEL = '__DELETED__';

export function applyMarcOperations(records, operations = [], recordEdits = {}) {
  let items = records.map((rec, origIdx) => ({ rec: cloneRecord(rec), origIdx }));
  const stats = {
    originalCount: records.length,
    finalCount: records.length,
    modifiedRecords: 0,
    fieldsAdded: 0,
    fieldsDeleted: 0,
    fieldsModified: 0,
    duplicatesRemoved: 0,
    recordsDeleted: 0,
    manualEditsApplied: 0,
  };

  // Track modified records by original index so deduplication never corrupts stats
  const modifiedOrigSet = new Set();

  // Build list of active batch operations (preserving user order)
  const activeOps = (Array.isArray(operations) ? operations : []).filter(
    (op) => op && op.enabled !== false && op.type,
  );
  const opIndexById = new Map();
  activeOps.forEach((op, idx) => {
    if (op.id) opIndexById.set(String(op.id), idx);
  });

  // Partition manual recordEdits into:
  //   (a) deletions (applied BEFORE ops so deleted records never consume sequential barcodes or win dedup)
  //   (b) manual/enriched .mrk edits scheduled right after the last active op already baked into them
  //       (or stage -1 BEFORE all ops so batch ops queued afterward apply cleanly ON TOP of edited/enriched records!)
  const scheduledEdits = new Map(); // stageIdx (-1 .. activeOps.length - 1) -> Array<{ origIdx, mrkText }>
  const preDeletedOrigSet = new Set();

  if (recordEdits && typeof recordEdits === 'object') {
    for (const [idxStr, rawEntry] of Object.entries(recordEdits)) {
      const targetOrigIdx = parseInt(idxStr, 10);
      if (Number.isNaN(targetOrigIdx) || targetOrigIdx < 0) continue;

      if (rawEntry === DELETED_RECORD_SENTINEL) {
        preDeletedOrigSet.add(targetOrigIdx);
        continue;
      }

      let mrkText = '';
      let appliedOpIds = [];
      if (typeof rawEntry === 'string') {
        mrkText = rawEntry;
      } else if (rawEntry && typeof rawEntry === 'object' && typeof rawEntry.mrk === 'string') {
        if (rawEntry.mrk === DELETED_RECORD_SENTINEL) {
          preDeletedOrigSet.add(targetOrigIdx);
          continue;
        }
        mrkText = rawEntry.mrk;
        if (Array.isArray(rawEntry.appliedOpIds)) {
          appliedOpIds = rawEntry.appliedOpIds.map((id) => String(id));
        }
      } else {
        continue;
      }

      // Find the latest active op index already baked into this edit snapshot
      let stage = -1;
      for (const opId of appliedOpIds) {
        if (opIndexById.has(opId)) {
          const idx = opIndexById.get(opId);
          if (idx > stage) stage = idx;
        }
      }
      if (!scheduledEdits.has(stage)) scheduledEdits.set(stage, []);
      scheduledEdits.get(stage).push({ origIdx: targetOrigIdx, mrkText });
    }
  }

  // Step 0a: Remove manually deleted records before batch rules execute
  if (preDeletedOrigSet.size > 0) {
    const beforeCount = items.length;
    items = items.filter((item) => !preDeletedOrigSet.has(item.origIdx));
    stats.recordsDeleted += beforeCount - items.length;
  }

  const applyEditsAtStage = (stage) => {
    const list = scheduledEdits.get(stage);
    if (!list || list.length === 0) return;
    const byOrigIdx = new Map(items.map((item) => [item.origIdx, item]));
    for (const { origIdx, mrkText } of list) {
      const targetItem = byOrigIdx.get(origIdx);
      if (!targetItem) continue;
      const parsed = parseMarcMnemonic(mrkText, { singleRecord: true });
      if (parsed.length > 0) {
        targetItem.rec = parsed[0];
        modifiedOrigSet.add(targetItem.origIdx);
        stats.manualEditsApplied += 1;
      }
    }
  };

  // Step 0b: Apply pre-batch edits & enrichments (stage -1) so subsequent batch rules apply ON TOP of them
  applyEditsAtStage(-1);

  // 1. Apply ordered batch operations (interleaving any post-op manual edits at their exact capture point)
  for (let opIdx = 0; opIdx < activeOps.length; opIdx += 1) {
    const op = activeOps[opIdx];

    switch (op.type) {
      case 'addField': {
        const tag = normalizeTag(op.tag);
        if (!tag || tag === 'LDR') break;
        const rawStr = String(op.content ?? '');
        const rawContent = isControlTag(tag) ? rawStr : rawStr.trim();
        if (!rawContent.trim()) break;
        const ind1 = normalizeIndicator(op.ind1);
        const ind2 = normalizeIndicator(op.ind2);
        const looksLikeSubfieldPrefixed = /^\$[0-9A-Za-z]/.test(rawContent) && !/^\$\d+(?:\.\d{1,2})?$/.test(rawContent);

        items.forEach(({ rec, origIdx }) => {
          if (op.onlyIfMissing && rec.fields.some((f) => f.tag === tag)) return;
          const field = isControlTag(tag)
            ? parseFieldContent(tag, rawContent)
            : parseFieldContent(
                tag,
                `${ind1 === ' ' ? '\\' : ind1}${ind2 === ' ' ? '\\' : ind2}${looksLikeSubfieldPrefixed ? rawContent : `$a${rawContent}`}`,
              );
          rec.fields = sortFieldsByTag([...rec.fields, field]);
          stats.fieldsAdded += 1;
          modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'deleteField': {
        const tag = normalizeTag(op.tag);
        const matcher = op.matchText
          ? compileMatcher(op.matchText, { useRegex: op.useRegex, caseSensitive: op.caseSensitive })
          : null;
        const whereRegex = buildWhereRegex(op);

        items.forEach(({ rec, origIdx }) => {
          const total = countMatchingTag(rec.fields, tag);
          let occ = 0;
          const beforeLen = rec.fields.length;
          rec.fields = rec.fields.filter((f) => {
            if (f.tag !== tag) return true;
            const currentOcc = occ;
            occ += 1;
            if (!matchesFieldTarget(f, currentOcc, total, op, whereRegex)) return true;
            if (!matcher) return false;
            matcher.lastIndex = 0;
            return !matcher.test(formatFieldContent(f));
          });
          const deleted = beforeLen - rec.fields.length;
          if (deleted > 0) {
            stats.fieldsDeleted += deleted;
            modifiedOrigSet.add(origIdx);
          }
        });
        break;
      }

      case 'addSubfield': {
        const tag = normalizeTag(op.tag);
        if (isControlTag(tag)) {
          const err = new Error(`Control field ${tag} does not support subfields.`);
          err.status = 400;
          throw err;
        }
        const code = normalizeSubfieldCode(op.subfield);
        const val = String(op.value ?? '');
        const position = op.position || 'end';
        const anchor = String(op.anchorSubfield || '').trim().replace(/^\$/, '');
        const whereRegex = buildWhereRegex(op);

        items.forEach(({ rec, origIdx }) => {
          const total = countMatchingTag(rec.fields, tag);
          let occ = 0;
          let recChanged = false;

          for (const field of rec.fields) {
            if (field.tag !== tag || !Array.isArray(field.subfields)) continue;
            const currentOcc = occ;
            occ += 1;
            if (!matchesFieldTarget(field, currentOcc, total, op, whereRegex)) continue;
            if (op.onlyIfMissing && field.subfields.some((sf) => sf.code === code)) continue;

            const newSf = { code, value: val };
            if (position === 'start') {
              field.subfields.unshift(newSf);
            } else if ((position === 'before' || position === 'after') && anchor) {
              const anchorIdx = field.subfields.findIndex((sf) => sf.code === anchor);
              if (anchorIdx === -1) {
                field.subfields.push(newSf);
              } else {
                const insertAt = position === 'before' ? anchorIdx : anchorIdx + 1;
                field.subfields.splice(insertAt, 0, newSf);
              }
            } else {
              field.subfields.push(newSf);
            }
            stats.fieldsModified += 1;
            recChanged = true;
          }

          if (recChanged) modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'deleteSubfield': {
        const tag = normalizeTag(op.tag);
        const code = normalizeSubfieldCode(op.subfield);
        const matcher = op.matchText
          ? compileMatcher(op.matchText, { useRegex: op.useRegex, caseSensitive: op.caseSensitive })
          : null;
        const whereRegex = buildWhereRegex(op);

        items.forEach(({ rec, origIdx }) => {
          const total = countMatchingTag(rec.fields, tag);
          let occ = 0;
          let recChanged = false;
          const nextFields = [];

          for (const field of rec.fields) {
            if (field.tag !== tag || !Array.isArray(field.subfields)) {
              nextFields.push(field);
              continue;
            }
            const currentOcc = occ;
            occ += 1;
            if (!matchesFieldTarget(field, currentOcc, total, op, whereRegex)) {
              nextFields.push(field);
              continue;
            }

            const beforeLen = field.subfields.length;
            field.subfields = field.subfields.filter((sf) => {
              if (sf.code !== code) return true;
              if (!matcher) return false;
              matcher.lastIndex = 0;
              return !matcher.test(String(sf.value ?? ''));
            });

            if (field.subfields.length !== beforeLen) {
              recChanged = true;
              if (field.subfields.length === 0) {
                stats.fieldsDeleted += 1;
                continue; // drop emptied field
              }
              stats.fieldsModified += 1;
            }
            nextFields.push(field);
          }

          if (recChanged) {
            rec.fields = nextFields;
            modifiedOrigSet.add(origIdx);
          }
        });
        break;
      }

      case 'editSubfield': {
        const targetTag = String(op.tag || '*').trim();
        if (targetTag !== '*') normalizeTag(targetTag);
        const targetSub = String(op.subfield || '').trim().replace(/^\$/, '');
        const action = op.action || 'replace';
        const whereRegex = buildWhereRegex(op);

        const findStr = String(op.find ?? '');
        const replaceStr = String(op.replace ?? '');
        const valStr = String(op.value ?? replaceStr);

        if (action === 'replace' && !findStr) break;
        const matcher =
          action === 'replace'
            ? compileMatcher(findStr, { useRegex: op.useRegex, caseSensitive: op.caseSensitive })
            : null;

        items.forEach(({ rec, origIdx }) => {
          const total = countMatchingTag(rec.fields, targetTag);
          let occ = 0;
          let recChanged = false;

          for (const field of rec.fields) {
            if (targetTag !== '*' && field.tag !== targetTag) continue;
            const currentOcc = occ;
            occ += 1;
            if (!matchesFieldTarget(field, currentOcc, total, op, whereRegex)) continue;

            const transformValue = (orig) => {
              const str = String(orig ?? '');
              if (action === 'set') return valStr;
              if (action === 'prepend') return `${valStr}${str}`;
              if (action === 'append') return `${str}${valStr}`;
              if (!matcher) return str;
              return op.useRegex ? str.replace(matcher, replaceStr) : str.replace(matcher, () => replaceStr);
            };

            if (field.value !== undefined) {
              if (!targetSub) {
                const nextVal = transformValue(field.value);
                if (nextVal !== field.value) {
                  field.value = nextVal;
                  stats.fieldsModified += 1;
                  recChanged = true;
                }
              }
            } else if (Array.isArray(field.subfields)) {
              let fieldChanged = false;
              for (const sf of field.subfields) {
                if (targetSub && sf.code !== targetSub) continue;
                const nextVal = transformValue(sf.value);
                if (nextVal !== sf.value) {
                  sf.value = nextVal;
                  fieldChanged = true;
                }
              }
              if (fieldChanged) {
                stats.fieldsModified += 1;
                recChanged = true;
              }
            }
          }
          if (recChanged) modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'editIndicators': {
        const tag = normalizeTag(op.tag);
        if (isControlTag(tag)) break;
        const setInd1 = op.ind1 !== undefined && op.ind1 !== '';
        const setInd2 = op.ind2 !== undefined && op.ind2 !== '';
        if (!setInd1 && !setInd2) break;
        const next1 = setInd1 ? normalizeIndicator(op.ind1) : null;
        const next2 = setInd2 ? normalizeIndicator(op.ind2) : null;
        const whereRegex = buildWhereRegex(op);

        items.forEach(({ rec, origIdx }) => {
          const total = countMatchingTag(rec.fields, tag);
          let occ = 0;
          let recChanged = false;

          for (const field of rec.fields) {
            if (field.tag !== tag || !Array.isArray(field.subfields)) continue;
            const currentOcc = occ;
            occ += 1;
            if (!matchesFieldTarget(field, currentOcc, total, op, whereRegex)) continue;

            let changed = false;
            if (next1 !== null && field.ind1 !== next1) {
              field.ind1 = next1;
              changed = true;
            }
            if (next2 !== null && field.ind2 !== next2) {
              field.ind2 = next2;
              changed = true;
            }
            if (changed) {
              stats.fieldsModified += 1;
              recChanged = true;
            }
          }
          if (recChanged) modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'proxyUrl': {
        const prefix = String(op.prefix || '').trim();
        const publicNote = String(op.publicNote || '').trim();
        if (!prefix && !publicNote) break;
        const whereRegex = buildWhereRegex(op);

        items.forEach(({ rec, origIdx }) => {
          const total = countMatchingTag(rec.fields, '856');
          let occ = 0;
          let recChanged = false;
          for (const field of rec.fields) {
            if (field.tag !== '856' || !Array.isArray(field.subfields)) continue;
            const currentOcc = occ;
            occ += 1;
            if (!matchesFieldTarget(field, currentOcc, total, op, whereRegex)) continue;

            let fieldChanged = false;
            if (prefix) {
              for (const sf of field.subfields) {
                if (sf.code === 'u' && sf.value && !sf.value.startsWith(prefix)) {
                  sf.value = `${prefix}${sf.value}`;
                  fieldChanged = true;
                }
              }
            }
            if (publicNote) {
              const existingZ = field.subfields.find((sf) => sf.code === 'z');
              if (existingZ) {
                if (existingZ.value !== publicNote) {
                  existingZ.value = publicNote;
                  fieldChanged = true;
                }
              } else {
                field.subfields.push({ code: 'z', value: publicNote });
                fieldChanged = true;
              }
            }
            if (fieldChanged) {
              stats.fieldsModified += 1;
              recChanged = true;
            }
          }
          if (recChanged) modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'swapField': {
        const sourceTag = normalizeTag(op.sourceTag);
        const targetTag = normalizeTag(op.targetTag);
        const sourceSub = String(op.sourceSubfield || '').trim().replace(/^\$/, '');
        const targetSub = String(op.targetSubfield || sourceSub || 'a').trim().replace(/^\$/, '');
        const isMove = op.mode === 'move';
        const whereRegex = buildWhereRegex(op);

        items.forEach(({ rec, origIdx }) => {
          const total = countMatchingTag(rec.fields, sourceTag);
          let occ = 0;
          let recChanged = false;
          const addedFields = [];
          const keepFields = [];

          for (const field of rec.fields) {
            if (field.tag !== sourceTag) {
              keepFields.push(field);
              continue;
            }
            const currentOcc = occ;
            occ += 1;
            if (!matchesFieldTarget(field, currentOcc, total, op, whereRegex)) {
              keepFields.push(field);
              continue;
            }

            const targetIsControl = isControlTag(targetTag);

            if (!sourceSub) {
              if (field.value !== undefined) {
                if (targetIsControl) {
                  addedFields.push({ tag: targetTag, value: field.value });
                } else {
                  addedFields.push({
                    tag: targetTag,
                    ind1: ' ',
                    ind2: ' ',
                    subfields: [{ code: targetSub, value: String(field.value) }],
                  });
                }
              } else if (targetIsControl) {
                const flatVal = (field.subfields || [])
                  .map((sf) => sf.value)
                  .filter(Boolean)
                  .join(' ')
                  .trim();
                if (flatVal) addedFields.push({ tag: targetTag, value: flatVal });
              } else {
                addedFields.push({
                  tag: targetTag,
                  ind1: field.ind1,
                  ind2: targetTag === '264' && field.ind2 === ' ' ? '1' : field.ind2,
                  subfields: field.subfields.map((sf) => ({ ...sf })),
                });
              }
              stats.fieldsAdded += 1;
              if (isMove) {
                stats.fieldsDeleted += 1;
              } else {
                keepFields.push(field);
              }
              recChanged = true;
            } else if (Array.isArray(field.subfields)) {
              const matched = field.subfields.filter((sf) => sf.code === sourceSub && sf.value);
              for (const sf of matched) {
                if (targetIsControl) {
                  addedFields.push({ tag: targetTag, value: String(sf.value) });
                } else {
                  addedFields.push({
                    tag: targetTag,
                    ind1: ' ',
                    ind2: ' ',
                    subfields: [{ code: targetSub, value: sf.value }],
                  });
                }
                stats.fieldsAdded += 1;
                recChanged = true;
              }
              if (isMove && matched.length > 0) {
                const remaining = field.subfields.filter((sf) => sf.code !== sourceSub);
                if (remaining.length > 0) {
                  keepFields.push({ ...field, subfields: remaining });
                } else {
                  stats.fieldsDeleted += 1;
                }
              } else {
                keepFields.push(field);
              }
            } else {
              keepFields.push(field);
            }
          }

          if (recChanged) {
            rec.fields = sortFieldsByTag([...keepFields, ...addedFields]);
            modifiedOrigSet.add(origIdx);
          }
        });
        break;
      }

      case 'fixRepeatable100': {
        items.forEach(({ rec, origIdx }) => {
          let seen100 = 0;
          let recChanged = false;
          const nextFields = rec.fields.map((field) => {
            if (field.tag !== '100') return field;
            seen100 += 1;
            if (seen100 === 1) return field;
            recChanged = true;
            stats.fieldsModified += 1;
            return { ...field, tag: '700' };
          });
          if (recChanged) {
            rec.fields = sortFieldsByTag(nextFields);
            modifiedOrigSet.add(origIdx);
          }
        });
        break;
      }

      case 'normalizeIsbn': {
        items.forEach(({ rec, origIdx }) => {
          let recChanged = false;
          for (const field of rec.fields) {
            if (field.tag !== '020' || !Array.isArray(field.subfields)) continue;
            for (const sf of field.subfields) {
              if (sf.code !== 'a') continue;
              const nextVal = normalizeIsbnSubfieldValue(sf.value);
              if (nextVal !== sf.value) {
                sf.value = nextVal;
                stats.fieldsModified += 1;
                recChanged = true;
              }
            }
          }
          if (recChanged) modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'generate008': {
        items.forEach(({ rec, origIdx }) => {
          const existingIdx = rec.fields.findIndex((f) => f.tag === '008');
          if (existingIdx !== -1) {
            const existing = rec.fields[existingIdx];
            if (typeof existing.value === 'string' && existing.value.length === 40) return;
            // Repair malformed/non-40-char 008 field
            rec.fields[existingIdx] = { tag: '008', value: buildGenerated008(rec) };
            stats.fieldsModified += 1;
            modifiedOrigSet.add(origIdx);
            return;
          }
          rec.fields = sortFieldsByTag([...rec.fields, { tag: '008', value: buildGenerated008(rec) }]);
          stats.fieldsAdded += 1;
          modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'koha952': {
        // Action mode: 'add' (new 952 item(s)) | 'fillMissing' (fill blank subfields in existing 952s) | 'overwrite' (replace chosen subfields in existing 952s)
        const actionMode = ['add', 'fillMissing', 'overwrite'].includes(op.actionMode)
          ? op.actionMode
          : 'add';

        const homeBranch = String(op.homeBranch || '').trim();
        // In 'add' mode, default blank $b to $a; in 'fillMissing'/'overwrite' mode, keep blank so existing $b is untouched!
        const holdingBranch =
          actionMode === 'add'
            ? String(op.holdingBranch || homeBranch).trim()
            : String(op.holdingBranch || '').trim();
        const location = String(op.location || '').trim();
        const itemType = String(op.itemType || '').trim();
        const callNumberSource = op.callNumberSource || 'auto';

        // Target scope: backward-compatible with legacy `onlyIfMissing` boolean
        const targetScope = ['all', 'missing952', 'current', 'selected', 'range'].includes(op.targetScope)
          ? op.targetScope
          : op.onlyIfMissing
            ? 'missing952'
            : 'all';
        const targetOrigIndexSet = Array.isArray(op.targetOrigIndices)
          ? new Set(op.targetOrigIndices.map((n) => parseInt(String(n), 10)).filter((n) => !Number.isNaN(n)))
          : null;
        const targetIndexSet = Array.isArray(op.targetIndices)
          ? new Set(op.targetIndices.map((n) => parseInt(String(n), 10)).filter((n) => !Number.isNaN(n)))
          : null;
        const rangeStart = Math.max(1, parseInt(String(op.rangeStart || '1'), 10) || 1);
        const rangeEnd = Math.max(rangeStart, parseInt(String(op.rangeEnd || String(items.length || 1)), 10) || items.length);

        const itemFilter = ['all', 'missingBarcode', 'first'].includes(op.itemFilter)
          ? op.itemFilter
          : 'all';
        const copiesPerRecord = Math.min(50, Math.max(1, parseInt(String(op.copiesPerRecord || '1'), 10) || 1));

        // Barcode engine — 100% backward compatible:
        // If `barcodeMode` omitted & `barcodePrefix` provided -> legacy sequential with 5-digit zero pad.
        const barcodePrefix = String(op.barcodePrefix ?? '').trim();
        const barcodeSuffix = String(op.barcodeSuffix ?? '').trim();
        const legacyBarcode = op.barcodeMode === undefined && Boolean(barcodePrefix);
        const barcodeMode = ['none', 'sequential', 'perRecordCopy', 'fixed', 'fromField', 'list'].includes(
          op.barcodeMode,
        )
          ? op.barcodeMode
          : legacyBarcode
            ? 'sequential'
            : 'none';
        const barcodePadDigits =
          op.barcodePadDigits !== undefined && op.barcodePadDigits !== null && op.barcodePadDigits !== ''
            ? Math.max(0, Math.min(12, parseInt(String(op.barcodePadDigits), 10) || 0))
            : legacyBarcode
              ? 5
              : 0;
        const barcodeStep = Math.max(1, parseInt(String(op.barcodeStep || '1'), 10) || 1);
        const parsedStart = parseInt(String(op.barcodeStart ?? '1'), 10);
        let barcodeCounter = Number.isNaN(parsedStart) ? 1 : Math.max(0, parsedStart);
        const barcodeCopySeparator = String(op.barcodeCopySeparator ?? '-C');
        const barcodeFixedValue = String(op.barcodeFixedValue ?? '').trim();
        const barcodeSourceField = ['001', '020a', '024a'].includes(op.barcodeSourceField)
          ? op.barcodeSourceField
          : '001';
        const barcodeList = Array.isArray(op.barcodeList)
          ? op.barcodeList.map((s) => String(s || '').trim()).filter(Boolean)
          : String(op.barcodeList || '')
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean);
        let barcodeListCursor = 0;

        // Dynamic auto-pull flags & extra custom subfields ($z, $8, $d, $e, $g, $t, $u, etc.)
        const autoCopyNumber = Boolean(op.autoCopyNumber);
        const autoPriceFrom020c = Boolean(op.autoPriceFrom020c);
        const autoUrlFrom856u = Boolean(op.autoUrlFrom856u);
        const extraSubfields = (Array.isArray(op.extraSubfields) ? op.extraSubfields : [])
          .map((sf) => ({
            code: String(sf?.code || '').trim().replace(/^\$/, '').slice(0, 1),
            value: String(sf?.value ?? '').trim(),
          }))
          .filter((sf) => /^[0-9A-Za-z]$/.test(sf.code) && sf.value !== '');

        const hasAnyPayload =
          Boolean(homeBranch) ||
          Boolean(holdingBranch) ||
          Boolean(location) ||
          Boolean(itemType) ||
          callNumberSource !== 'none' ||
          barcodeMode !== 'none' ||
          autoCopyNumber ||
          autoPriceFrom020c ||
          autoUrlFrom856u ||
          extraSubfields.length > 0;
        if (!hasAnyPayload) break;

        const nextBarcodeForItem = (rec, copyIndexInRec, baseRecordBarcode) => {
          if (barcodeMode === 'none') return '';
          if (barcodeMode === 'sequential') {
            const val = formatSequentialBarcode(barcodeCounter, {
              prefix: barcodePrefix,
              suffix: barcodeSuffix,
              padDigits: barcodePadDigits,
            });
            barcodeCounter += barcodeStep;
            return val;
          }
          if (barcodeMode === 'perRecordCopy') {
            return `${baseRecordBarcode}${barcodeCopySeparator}${copyIndexInRec}`;
          }
          if (barcodeMode === 'fixed') {
            return barcodeFixedValue;
          }
          if (barcodeMode === 'fromField') {
            const extracted = extractBarcodeSourceField(rec, barcodeSourceField);
            if (!extracted) return '';
            const suffixPart = copyIndexInRec > 1 ? `${barcodeCopySeparator}${copyIndexInRec}` : '';
            return `${barcodePrefix}${extracted}${barcodeSuffix}${suffixPart}`;
          }
          if (barcodeMode === 'list') {
            if (barcodeListCursor >= barcodeList.length) return '';
            const val = barcodeList[barcodeListCursor];
            barcodeListCursor += 1;
            return val;
          }
          return '';
        };

        const buildItemSubfields = (rec, copyNum, baseRecordBarcode) => {
          const map = new Map(); // code -> value
          const setIfVal = (code, val) => {
            if (val) map.set(code, val);
          };
          setIfVal('a', homeBranch);
          setIfVal('b', holdingBranch);
          setIfVal('c', location);
          if (callNumberSource !== 'none') {
            setIfVal('o', extractCallNumber(rec, callNumberSource));
          }
          const barcodeVal = nextBarcodeForItem(rec, copyNum, baseRecordBarcode);
          setIfVal('p', barcodeVal);
          if (autoCopyNumber) setIfVal('t', String(copyNum));
          if (autoPriceFrom020c) setIfVal('g', extractPriceFrom020c(rec));
          if (autoUrlFrom856u) setIfVal('u', extractUrlFrom856u(rec));
          setIfVal('y', itemType);
          // Apply user-specified extra subfields (overrides auto-pulled $g/$u/$t if user explicitly entered them)
          for (const ex of extraSubfields) {
            setIfVal(ex.code, ex.value);
          }
          return sortKoha952Subfields(
            Array.from(map.entries()).map(([code, value]) => ({ code, value })),
          );
        };

        items.forEach(({ rec, origIdx }, recIdx) => {
          // 1. Check record target scope (prefer stable origIdx over mutable visible recIdx)
          const existing952s = rec.fields.filter((f) => f.tag === '952' && Array.isArray(f.subfields));
          if (targetScope === 'missing952' && existing952s.length > 0) return;
          if (targetScope === 'current' || targetScope === 'selected') {
            if (targetOrigIndexSet) {
              if (!targetOrigIndexSet.has(origIdx)) return;
            } else if (targetIndexSet) {
              if (!targetIndexSet.has(recIdx)) return;
            } else {
              // Empty/missing selection set: never fall through and mutate every record!
              return;
            }
          }
          if (targetScope === 'range' && (recIdx + 1 < rangeStart || recIdx + 1 > rangeEnd)) {
            return;
          }

          if (actionMode === 'add') {
            const baseRecordBarcode =
              barcodeMode === 'perRecordCopy'
                ? formatSequentialBarcode(barcodeCounter, {
                    prefix: barcodePrefix,
                    suffix: barcodeSuffix,
                    padDigits: barcodePadDigits,
                  })
                : '';
            if (barcodeMode === 'perRecordCopy') {
              barcodeCounter += barcodeStep;
            }

            let addedAny = false;
            const startCopy = existing952s.length + 1;
            const newFields = [];
            for (let c = 0; c < copiesPerRecord; c += 1) {
              const subfields = buildItemSubfields(rec, startCopy + c, baseRecordBarcode);
              if (subfields.length > 0) {
                newFields.push({ tag: '952', ind1: ' ', ind2: ' ', subfields });
                stats.fieldsAdded += 1;
                addedAny = true;
              }
            }
            if (addedAny) {
              rec.fields = sortFieldsByTag([...rec.fields, ...newFields]);
              modifiedOrigSet.add(origIdx);
            }
            return;
          }

          // fillMissing or overwrite on existing =952 items in this record
          if (existing952s.length === 0) return;

          const matching952s = existing952s.filter((f, occ) => {
            if (itemFilter === 'first') return occ === 0;
            if (itemFilter === 'missingBarcode') {
              const hasP = f.subfields.some((s) => s.code === 'p' && String(s.value || '').trim() !== '');
              return !hasP;
            }
            return true;
          });
          if (matching952s.length === 0) return;

          const willWriteAnyBarcode =
            barcodeMode !== 'none' &&
            matching952s.some((field) => {
              if (actionMode === 'overwrite') return true;
              return !field.subfields.some((s) => s.code === 'p' && String(s.value || '').trim() !== '');
            });

          const baseRecordBarcode =
            barcodeMode === 'perRecordCopy' && willWriteAnyBarcode
              ? formatSequentialBarcode(barcodeCounter, {
                  prefix: barcodePrefix,
                  suffix: barcodeSuffix,
                  padDigits: barcodePadDigits,
                })
              : '';
          if (barcodeMode === 'perRecordCopy' && willWriteAnyBarcode) {
            barcodeCounter += barcodeStep;
          }

          let recChanged = false;
          matching952s.forEach((field) => {
            const occIndex = existing952s.indexOf(field) + 1;
            const existingCodes = new Set(
              field.subfields
                .filter((s) => String(s.value || '').trim() !== '')
                .map((s) => s.code),
            );

            // Only advance sequential barcode counter if we will actually write $p to this item!
            const willWriteBarcode =
              barcodeMode !== 'none' &&
              (actionMode === 'overwrite' || !existingCodes.has('p'));

            const desired = new Map();
            if (homeBranch) desired.set('a', homeBranch);
            if (holdingBranch) desired.set('b', holdingBranch);
            if (location) desired.set('c', location);
            if (callNumberSource !== 'none') {
              const callNo = extractCallNumber(rec, callNumberSource);
              if (callNo) desired.set('o', callNo);
            }
            if (willWriteBarcode) {
              const bc = nextBarcodeForItem(rec, occIndex, baseRecordBarcode);
              if (bc) desired.set('p', bc);
            }
            if (autoCopyNumber) desired.set('t', String(occIndex));
            if (autoPriceFrom020c) {
              const price = extractPriceFrom020c(rec);
              if (price) desired.set('g', price);
            }
            if (autoUrlFrom856u) {
              const url = extractUrlFrom856u(rec);
              if (url) desired.set('u', url);
            }
            if (itemType) desired.set('y', itemType);
            for (const ex of extraSubfields) {
              desired.set(ex.code, ex.value);
            }

            let fieldChanged = false;
            let nextSubs = [...field.subfields];
            for (const [code, val] of desired.entries()) {
              if (!val) continue;
              const existIdx = nextSubs.findIndex((s) => s.code === code);
              if (existIdx === -1) {
                nextSubs.push({ code, value: val });
                fieldChanged = true;
              } else if (actionMode === 'overwrite' || !String(nextSubs[existIdx].value || '').trim()) {
                if (nextSubs[existIdx].value !== val) {
                  nextSubs[existIdx] = { code, value: val };
                  fieldChanged = true;
                }
              }
            }

            if (fieldChanged) {
              field.subfields = sortKoha952Subfields(nextSubs);
              stats.fieldsModified += 1;
              recChanged = true;
            }
          });

          if (recChanged) modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'fixIndicators': {
        items.forEach(({ rec, origIdx }) => {
          const lang = getRecordLanguage(rec);
          let recChanged = false;
          for (const field of rec.fields) {
            if (field.tag !== '245' || !Array.isArray(field.subfields)) continue;
            const subA = field.subfields.find((sf) => sf.code === 'a')?.value || '';
            const expected = expectedNonFilingIndicator(subA, lang);
            const current = field.ind2 && field.ind2 !== ' ' ? field.ind2 : '0';
            const startsWithQuoteOrBracket = /^["'‘“«„(\[]/.test(subA.trimStart());
            // Match validate.js: do not clobber valid non-filing indicators on quoted/bracketed titles
            if (expected === '0' && /^[1-9]$/.test(current) && startsWithQuoteOrBracket) {
              continue;
            }
            if (current !== expected) {
              field.ind2 = expected;
              stats.fieldsModified += 1;
              recChanged = true;
            }
          }
          if (recChanged) modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'generateRda': {
        items.forEach(({ rec, origIdx }) => {
          const online = op.forceOnline === true ? true : op.forceOnline === false ? false : isOnlineRecord(rec);
          let recChanged = false;
          const toAdd = [];

          if (!rec.fields.some((f) => f.tag === '336')) {
            toAdd.push({
              tag: '336',
              ind1: ' ',
              ind2: ' ',
              subfields: [
                { code: 'a', value: 'text' },
                { code: 'b', value: 'txt' },
                { code: '2', value: 'rdacontent' },
              ],
            });
          }
          if (!rec.fields.some((f) => f.tag === '337')) {
            toAdd.push({
              tag: '337',
              ind1: ' ',
              ind2: ' ',
              subfields: online
                ? [
                    { code: 'a', value: 'computer' },
                    { code: 'b', value: 'c' },
                    { code: '2', value: 'rdamedia' },
                  ]
                : [
                    { code: 'a', value: 'unmediated' },
                    { code: 'b', value: 'n' },
                    { code: '2', value: 'rdamedia' },
                  ],
            });
          }
          if (!rec.fields.some((f) => f.tag === '338')) {
            toAdd.push({
              tag: '338',
              ind1: ' ',
              ind2: ' ',
              subfields: online
                ? [
                    { code: 'a', value: 'online resource' },
                    { code: 'b', value: 'cr' },
                    { code: '2', value: 'rdacarrier' },
                  ]
                : [
                    { code: 'a', value: 'volume' },
                    { code: 'b', value: 'nc' },
                    { code: '2', value: 'rdacarrier' },
                  ],
            });
          }

          if (toAdd.length > 0) {
            rec.fields = sortFieldsByTag([...rec.fields, ...toAdd]);
            stats.fieldsAdded += toAdd.length;
            recChanged = true;
          }
          if (recChanged) modifiedOrigSet.add(origIdx);
        });
        break;
      }

      case 'sortFields': {
        items.forEach(({ rec, origIdx }) => {
          const origFields = rec.fields || [];
          if (origFields.length <= 1) return;
          const sorted = sortFieldsByTag(origFields);
          let changed = false;
          for (let i = 0; i < origFields.length; i += 1) {
            if (sorted[i] !== origFields[i]) {
              changed = true;
              break;
            }
          }
          if (changed) {
            rec.fields = sorted;
            stats.fieldsModified += 1;
            modifiedOrigSet.add(origIdx);
          }
        });
        break;
      }

      case 'normalizeLeader': {
        items.forEach(({ rec, origIdx }) => {
          const orig = rec.leader || '';
          const chars = (orig || '00000nam a2200000 i 4500').padEnd(24, ' ').slice(0, 24).split('');
          // Ensure numeric record length (0-4) and base address (12-16) placeholders are valid digits
          for (let p = 0; p < 5; p += 1) {
            if (!/\d/.test(chars[p])) chars[p] = '0';
          }
          for (let p = 12; p < 17; p += 1) {
            if (!/\d/.test(chars[p])) chars[p] = '0';
          }
          if (chars[5] === ' ') chars[5] = 'n';
          if (chars[6] === ' ') chars[6] = 'a';
          if (chars[7] === ' ') chars[7] = 'm';
          chars[9] = 'a';
          if (chars[10] === ' ') chars[10] = '2';
          if (chars[11] === ' ') chars[11] = '2';
          const hasRda = rec.fields.some(
            (f) =>
              f.tag === '336' ||
              (f.tag === '040' && (f.subfields || []).some((s) => s.code === 'e' && /rda/i.test(s.value))),
          );
          if (hasRda && chars[18] === ' ') chars[18] = 'i';
          chars[20] = '4';
          chars[21] = '5';
          chars[22] = '0';
          chars[23] = '0';

          const nextLeader = chars.join('');
          if (nextLeader !== orig) {
            rec.leader = nextLeader;
            stats.fieldsModified += 1;
            modifiedOrigSet.add(origIdx);
          }
        });
        break;
      }

      case 'setLeader': {
        const targetScope = ['all', 'selected', 'nonUtf8', 'matchType'].includes(op.targetScope)
          ? op.targetScope
          : 'all';
        const targetOrigSet = Array.isArray(op.targetOrigIndices)
          ? new Set(op.targetOrigIndices.map((n) => parseInt(String(n), 10)).filter((n) => !Number.isNaN(n)))
          : null;
        const matchTypeCode = String(op.matchTypeCode || '').trim();
        const matchBibLevel = String(op.matchBibLevel || '').trim();

        const keepOrChar = (val) => {
          if (val === undefined || val === null || val === '' || val === 'keep') return null;
          return String(val)[0];
        };

        const setStatus = keepOrChar(op.status);
        const setType = keepOrChar(op.typeCode);
        const setLevel = keepOrChar(op.bibLevel);
        const setEncoding = op.encoding === ' ' ? ' ' : keepOrChar(op.encoding);
        const setEncLevel = op.encodingLevel === ' ' ? ' ' : keepOrChar(op.encodingLevel);
        const setCatForm = op.catalogingForm === ' ' ? ' ' : keepOrChar(op.catalogingForm);

        items.forEach(({ rec, origIdx }) => {
          const orig = rec.leader || '';
          const padded = (orig || '00000nam a2200000 i 4500').padEnd(24, ' ').slice(0, 24);

          if (targetScope === 'selected' && (!targetOrigSet || !targetOrigSet.has(origIdx))) return;
          if (targetScope === 'nonUtf8' && padded[9] === 'a') return;
          if (targetScope === 'matchType') {
            if (matchTypeCode && padded[6] !== matchTypeCode[0]) return;
            if (matchBibLevel && padded[7] !== matchBibLevel[0]) return;
          }

          const chars = padded.split('');
          for (let p = 0; p < 5; p += 1) {
            if (!/\d/.test(chars[p])) chars[p] = '0';
          }
          for (let p = 12; p < 17; p += 1) {
            if (!/\d/.test(chars[p])) chars[p] = '0';
          }
          if (setStatus !== null) chars[5] = setStatus;
          if (setType !== null) chars[6] = setType;
          if (setLevel !== null) chars[7] = setLevel;
          if (setEncoding !== null) chars[9] = setEncoding;
          if (chars[10] === ' ') chars[10] = '2';
          if (chars[11] === ' ') chars[11] = '2';
          if (setEncLevel !== null) chars[17] = setEncLevel;
          if (setCatForm !== null) chars[18] = setCatForm;
          chars[20] = '4';
          chars[21] = '5';
          chars[22] = '0';
          chars[23] = '0';

          const nextLeader = chars.join('');
          if (nextLeader !== orig) {
            rec.leader = nextLeader;
            stats.fieldsModified += 1;
            modifiedOrigSet.add(origIdx);
          }
        });
        break;
      }

      case 'set008': {
        const mode = ['missingOnly', 'updateExisting', 'rebuildAll'].includes(op.mode)
          ? op.mode
          : 'updateExisting';
        const targetScope = op.targetScope === 'selected' ? 'selected' : 'all';
        const targetOrigSet = Array.isArray(op.targetOrigIndices)
          ? new Set(op.targetOrigIndices.map((n) => parseInt(String(n), 10)).filter((n) => !Number.isNaN(n)))
          : null;

        items.forEach(({ rec, origIdx }) => {
          if (targetScope === 'selected' && (!targetOrigSet || !targetOrigSet.has(origIdx))) return;

          const existingIdx = rec.fields.findIndex((f) => f.tag === '008');
          const existingVal = existingIdx !== -1 && typeof rec.fields[existingIdx].value === 'string'
            ? rec.fields[existingIdx].value
            : '';
          const hasValid40 = existingIdx !== -1 && existingVal.length === 40;

          if (mode === 'missingOnly' && hasValid40) return;

          let nextVal = '';
          if (mode === 'rebuildAll' || !hasValid40) {
            nextVal = buildGenerated008(rec, {
              pubStatus: op.pubStatus,
              date1Mode: op.date1Mode,
              date1Value: op.date1Value,
              date2Mode: op.date2Mode,
              date2Value: op.date2Value,
              countryMode: op.countryMode,
              countryCode: op.countryCode,
              autoCountry: op.countryMode === 'auto',
              formMode: op.formMode,
              languageMode: op.languageMode,
              languageCode: op.languageCode,
              defaultLanguage: op.defaultLanguage,
              natureOfContents: op.natureOfContents,
              conference: op.conference,
              literaryForm: op.literaryForm,
              catalogingSource: op.catalogingSource,
            });
          } else {
            // Patch ONLY chosen positions inside existing valid 40-char 008
            const chars = existingVal.split('');
            const setRange = (start, str) => {
              for (let i = 0; i < str.length && start + i < 40; i += 1) {
                chars[start + i] = str[i];
              }
            };

            const ldrLevel = String(rec.leader || '')[7] || 'm';
            const autoYear = extractPubYearFromRecord(rec);

            if (op.pubStatus && op.pubStatus !== 'keep') {
              chars[6] =
                op.pubStatus === 'auto'
                  ? ldrLevel === 's'
                    ? 'c'
                    : autoYear
                      ? 's'
                      : 'n'
                  : String(op.pubStatus)[0];
            }
            if (op.date1Mode === 'auto' && autoYear) {
              setRange(7, autoYear);
            } else if (op.date1Mode === 'fixed' && op.date1Value) {
              setRange(7, padFixed(String(op.date1Value).replace(/[^0-9u ]/gi, ''), 4, ' '));
            }
            if (op.date2Mode === 'auto') {
              setRange(11, chars[6] === 'c' ? '9999' : '    ');
            } else if (op.date2Mode === 'fixed' && op.date2Value !== undefined) {
              setRange(11, padFixed(String(op.date2Value).replace(/[^0-9u ]/gi, ''), 4, ' '));
            }
            if (op.countryMode === 'auto') {
              setRange(15, detectCountryCodeFromRecord(rec));
            } else if (op.countryMode === 'fixed' && op.countryCode) {
              setRange(15, padFixed(String(op.countryCode).toLowerCase(), 3, ' '));
            }
            if (op.formMode === 'auto') {
              chars[23] = isOnlineRecord(rec) ? 'o' : ' ';
            } else if (op.formMode === 'o' || op.formMode === ' ') {
              chars[23] = op.formMode;
            }
            if (op.natureOfContents && op.natureOfContents !== 'keep') {
              chars[24] = op.natureOfContents === 'clear' ? ' ' : String(op.natureOfContents)[0];
            }
            if (op.conference === '0' || op.conference === '1') {
              chars[29] = op.conference;
            }
            if (['0', '1', 'p', 'd', 'e'].includes(op.literaryForm)) {
              chars[33] = op.literaryForm;
            }
            if (op.languageMode === 'auto') {
              const autoLang = getRecordLanguage(rec) || op.defaultLanguage || 'eng';
              setRange(35, padFixed(autoLang.toLowerCase(), 3, ' '));
            } else if (op.languageMode === 'fixed' && op.languageCode) {
              setRange(35, padFixed(String(op.languageCode).trim().toLowerCase(), 3, ' '));
            }
            if (op.catalogingSource && op.catalogingSource !== 'keep') {
              chars[39] = String(op.catalogingSource)[0];
            }
            nextVal = chars.join('');
          }

          if (existingIdx === -1) {
            rec.fields = sortFieldsByTag([...rec.fields, { tag: '008', value: nextVal }]);
            stats.fieldsAdded += 1;
            modifiedOrigSet.add(origIdx);
          } else if (nextVal !== existingVal) {
            rec.fields[existingIdx] = { tag: '008', value: nextVal };
            stats.fieldsModified += 1;
            modifiedOrigSet.add(origIdx);
          }
        });
        break;
      }

      case 'deduplicate': {
        const by = ['001', '020', '024', '245', '952p', 'smart'].includes(op.by) ? op.by : '001';
        const strategy = ['first', 'last', 'richest', 'merge', 'merge952'].includes(op.strategy)
          ? op.strategy
          : 'first';
        const res = deduplicateMarcItems(items, { by, strategy });
        items = res.items;
        stats.duplicatesRemoved += res.duplicatesRemoved;
        for (const origIdx of res.modifiedOrigIndices) {
          modifiedOrigSet.add(origIdx);
        }
        break;
      }

      case 'deleteRecords': {
        const condition = op.condition || 'missingTag';
        const rawTag = String(op.tag || '*').trim();
        const targetTag = rawTag === '' ? '*' : rawTag;
        if (targetTag !== '*') normalizeTag(targetTag);
        const subFilter = String(op.subfield || '').trim().replace(/^\$/, '');
        const matchText = String(op.matchText || '');

        if ((condition === 'missingTag' || condition === 'hasTag') && targetTag === '*') {
          break;
        }
        if ((condition === 'contains' || condition === 'notContains') && !matchText) {
          break;
        }

        const matcher =
          condition === 'contains' || condition === 'notContains'
            ? compileMatcher(matchText, { useRegex: op.useRegex, caseSensitive: op.caseSensitive })
            : null;

        const kept = [];
        for (const item of items) {
          const fields = item.rec.fields || [];
          let shouldDelete = false;

          if (condition === 'missingTag') {
            const hasMatch = fields.some((f) => {
              if (f.tag !== targetTag) return false;
              if (!subFilter) return true;
              return Array.isArray(f.subfields) && f.subfields.some((s) => s.code === subFilter && String(s.value || '').trim() !== '');
            });
            shouldDelete = !hasMatch;
          } else if (condition === 'hasTag') {
            shouldDelete = fields.some((f) => {
              if (f.tag !== targetTag) return false;
              if (!subFilter) return true;
              return Array.isArray(f.subfields) && f.subfields.some((s) => s.code === subFilter && String(s.value || '').trim() !== '');
            });
          } else if (matcher) {
            let haystack = '';
            if (targetTag === '*') {
              haystack = writeMarcMnemonic([item.rec]);
            } else {
              haystack = fields
                .filter((f) => f.tag === targetTag)
                .map((f) => {
                  if (subFilter && Array.isArray(f.subfields)) {
                    return f.subfields
                      .filter((s) => s.code === subFilter)
                      .map((s) => s.value ?? '')
                      .join(' ');
                  }
                  return formatFieldContent(f);
                })
                .join('\n');
            }
            matcher.lastIndex = 0;
            const matched = matcher.test(haystack);
            shouldDelete = condition === 'contains' ? matched : !matched;
          }

          if (shouldDelete) {
            stats.recordsDeleted += 1;
          } else {
            kept.push(item);
          }
        }
        items = kept;
        break;
      }

      default:
        break;
    }

    // Apply any manual edits that were captured right after this op
    applyEditsAtStage(opIdx);
  }

  const survivingOrigSet = new Set(items.map((it) => it.origIdx));
  let survivingModified = 0;
  for (const oid of modifiedOrigSet) {
    if (survivingOrigSet.has(oid)) survivingModified += 1;
  }

  stats.finalCount = items.length;
  stats.modifiedRecords = survivingModified;

  return {
    records: items.map((it) => it.rec),
    origIndices: items.map((it) => it.origIdx),
    stats,
  };
}

/**
 * Produces compact line-level diffs comparing before vs after `.mrk` representations.
 * When `origIndices` is supplied (e.g. after deduplication), compares each surviving
 * record against its own original record rather than shifting indices.
 */
export function computeRecordDiffs(beforeRecords, afterRecords, limit = 25, origIndices = null) {
  const diffs = [];
  const count = origIndices ? afterRecords.length : Math.min(beforeRecords.length, afterRecords.length);

  for (let i = 0; i < count; i += 1) {
    const beforeIdx = origIndices ? origIndices[i] : i;
    const beforeRec = beforeRecords[beforeIdx];
    const afterRec = afterRecords[i];
    if (!beforeRec || !afterRec) continue;

    const beforeText = writeMarcMnemonic([beforeRec]).trimEnd();
    const afterText = writeMarcMnemonic([afterRec]).trimEnd();
    if (beforeText === afterText) continue;

    const beforeLines = beforeText.split('\n');
    const afterLines = afterText.split('\n');
    const lines = [];

    // True LCS diff handles repeated identical lines accurately (fallback for massive >400-line records)
    const m = beforeLines.length;
    const n = afterLines.length;
    if (m <= 400 && n <= 400) {
      const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
      for (let r = m - 1; r >= 0; r -= 1) {
        for (let c = n - 1; c >= 0; c -= 1) {
          dp[r][c] =
            beforeLines[r] === afterLines[c]
              ? dp[r + 1][c + 1] + 1
              : Math.max(dp[r + 1][c], dp[r][c + 1]);
        }
      }
      let bi = 0;
      let ai = 0;
      while (bi < m && ai < n) {
        if (beforeLines[bi] === afterLines[ai]) {
          lines.push({ kind: 'same', text: beforeLines[bi] });
          bi += 1;
          ai += 1;
        } else if (dp[bi + 1][ai] >= dp[bi][ai + 1]) {
          lines.push({ kind: 'removed', text: beforeLines[bi] });
          bi += 1;
        } else {
          lines.push({ kind: 'added', text: afterLines[ai] });
          ai += 1;
        }
      }
      while (bi < m) {
        lines.push({ kind: 'removed', text: beforeLines[bi] });
        bi += 1;
      }
      while (ai < n) {
        lines.push({ kind: 'added', text: afterLines[ai] });
        ai += 1;
      }
    } else {
      const beforeSet = new Set(beforeLines);
      const afterSet = new Set(afterLines);
      let bi = 0;
      let ai = 0;
      while (bi < m || ai < n) {
        const bLine = beforeLines[bi];
        const aLine = afterLines[ai];
        if (bLine === aLine) {
          lines.push({ kind: 'same', text: bLine });
          bi += 1;
          ai += 1;
        } else if (bLine !== undefined && !afterSet.has(bLine)) {
          lines.push({ kind: 'removed', text: bLine });
          bi += 1;
        } else if (aLine !== undefined && !beforeSet.has(aLine)) {
          lines.push({ kind: 'added', text: aLine });
          ai += 1;
        } else {
          if (bLine !== undefined) {
            lines.push({ kind: 'removed', text: bLine });
            bi += 1;
          }
          if (aLine !== undefined) {
            lines.push({ kind: 'added', text: aLine });
            ai += 1;
          }
        }
      }
    }

    const titleField = (afterRec.fields || []).find((f) => f.tag === '245');
    const title = titleField?.subfields?.find((sf) => sf.code === 'a')?.value || `Record #${i + 1}`;

    diffs.push({
      recordIndex: i,
      title: title.replace(/\s*[:/=;,]\s*$/, '').trim(),
      lines,
    });

    if (diffs.length >= limit) break;
  }

  return diffs;
}

/**
 * Builds lightweight summary metadata for every record so the Record Navigator
 * can list, search, and filter thousands of records (including Has/Missing Tag) instantaneously.
 */
export function buildRecordSummaries(records, detailedWarnings = [], origIndices = null) {
  const warningCounts = new Map();
  for (const w of detailedWarnings) {
    warningCounts.set(w.recordIndex, (warningCounts.get(w.recordIndex) || 0) + 1);
  }
  const { duplicateBarcodeKeys } = analyzeKohaHoldings(records);

  return records.map((rec, index) => {
    const fields = rec.fields || [];
    const f001 = fields.find((f) => f.tag === '001')?.value || '';
    const f245 = fields.find((f) => f.tag === '245');
    const titleA = f245?.subfields?.find((s) => s.code === 'a')?.value || '';
    const titleB = f245?.subfields?.find((s) => s.code === 'b')?.value || '';
    const title = [titleA, titleB]
      .map((s) => s.replace(/\s*[:/=;,]\s*$/, '').trim())
      .filter(Boolean)
      .join(': ')
      .slice(0, 160);

    const f020 = fields.find((f) => f.tag === '020');
    const isbnRaw = f020?.subfields?.find((s) => s.code === 'a')?.value || '';
    const isbnMatch = isbnRaw.match(/(97[89][\d-]{10,14}|\d[\d-]{8,12}[\dXx])/);
    const isbn = isbnMatch ? isbnMatch[1] : '';

    const f264c = fields.find((f) => f.tag === '264')?.subfields?.find((s) => s.code === 'c')?.value || '';
    const f260c = fields.find((f) => f.tag === '260')?.subfields?.find((s) => s.code === 'c')?.value || '';
    const yearMatch = `${f264c} ${f260c}`.match(/\b(1[789]\d{2}|20\d{2})\b/);

    const uniqueTags = [];
    const seenTags = new Set();
    let itemCount = 0;
    let missingBarcodeCount = 0;
    let hasDuplicateBarcode = false;

    for (const f of fields) {
      if (!seenTags.has(f.tag)) {
        seenTags.add(f.tag);
        uniqueTags.push(f.tag);
      }
      if (f.tag === '952' && Array.isArray(f.subfields)) {
        itemCount += 1;
        const pVal = String(f.subfields.find((s) => s.code === 'p')?.value || '').trim();
        if (!pVal) missingBarcodeCount += 1;
        else if (duplicateBarcodeKeys.has(pVal.toLowerCase())) hasDuplicateBarcode = true;
      }
    }

    return {
      index,
      origIndex: origIndices ? origIndices[index] : index,
      title: title || '(Untitled record)',
      controlNumber: f001,
      isbn,
      year: yearMatch ? yearMatch[1] : '',
      fieldCount: fields.length,
      itemCount,
      missingBarcodeCount,
      hasDuplicateBarcode,
      warningCount: warningCounts.get(index) || 0,
      tags: uniqueTags,
    };
  });
}

/**
 * Computes duplicate groups for preview/inspector while preserving manually deleted rows
 * (so Restore / Keep All remain usable in Duplicates tab) and showing resolved groups
 * when an Auto-Dedup batch rule is queued.
 */
export function detectMarcDuplicatesPreservingLifecycle({
  originalRecords,
  currentRecords,
  currentOrigIndices,
  options = {},
  matchBy = 'smart',
}) {
  const ops = Array.isArray(options.operations) ? options.operations : [];
  const edits = options.recordEdits && typeof options.recordEdits === 'object' ? options.recordEdits : {};

  const hasActiveDedupOp = ops.some((op) => op && op.enabled !== false && op.type === 'deduplicate');
  const manuallyDeletedOrigSet = new Set();
  for (const [k, val] of Object.entries(edits)) {
    const isDel =
      val === DELETED_RECORD_SENTINEL ||
      (val && typeof val === 'object' && val.mrk === DELETED_RECORD_SENTINEL);
    if (!isDel) continue;
    const origIdx = parseInt(k, 10);
    if (!Number.isNaN(origIdx) && origIdx >= 0) manuallyDeletedOrigSet.add(origIdx);
  }

  if (!hasActiveDedupOp && manuallyDeletedOrigSet.size === 0) {
    return detectMarcDuplicates(currentRecords, { matchBy, origIndices: currentOrigIndices });
  }

  const nonDedupOps = ops.filter((op) => op && op.type !== 'deduplicate');
  const nonDeletedEdits = {};
  for (const [k, val] of Object.entries(edits)) {
    const origIdx = parseInt(k, 10);
    if (!manuallyDeletedOrigSet.has(origIdx)) {
      nonDeletedEdits[k] = val;
    }
  }

  const preApplied =
    nonDedupOps.length > 0 || Object.keys(nonDeletedEdits).length > 0
      ? applyMarcOperations(originalRecords, nonDedupOps, nonDeletedEdits)
      : {
          records: originalRecords,
          origIndices: originalRecords.map((_, i) => i),
        };

  const dupInfo = detectMarcDuplicates(preApplied.records, {
    matchBy,
    origIndices: preApplied.origIndices,
  });

  const currentRowByOrig = new Map();
  currentOrigIndices.forEach((orig, rowIdx) => {
    currentRowByOrig.set(orig, rowIdx);
  });

  const remappedGroups = dupInfo.duplicateGroups.map((grp) => {
    const survivorRow =
      grp.items.map((it) => currentRowByOrig.get(it.origIndex)).find((r) => r !== undefined) ?? 0;
    const items = grp.items.map((it) => {
      if (currentRowByOrig.has(it.origIndex)) {
        return { ...it, rowIndex: currentRowByOrig.get(it.origIndex), droppedByDedup: false };
      }
      if (manuallyDeletedOrigSet.has(it.origIndex)) {
        return { ...it, droppedByDedup: false };
      }
      return { ...it, rowIndex: survivorRow, droppedByDedup: hasActiveDedupOp };
    });
    return { ...grp, items };
  });

  return { ...dupInfo, duplicateGroups: remappedGroups };
}
