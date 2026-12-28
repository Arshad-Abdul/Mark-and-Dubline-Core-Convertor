import { loadTabularRecords } from './tabularLoader.js';
import { isControlTag } from './fieldFormat.js';
import { applyMarcOperations } from './marcOperations.js';
import { expectedNonFilingIndicator } from './validate.js';
import { assertRecordLimit, MAX_RECORDS } from './httpUtils.js';

const AUTO_MAP_RULES = [
  { match: /^(control\s*#?|control\s*number|record\s*id|bib\s*id|001)$/i, tag: '001', ind1: ' ', ind2: ' ', subfield: '', splitDelimiter: '' },
  { match: /^(isbn|isbn[-_\s]?13|isbn[-_\s]?10|eisbn|020)$/i, tag: '020', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: ';' },
  { match: /^(issn|eissn|022)$/i, tag: '022', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: ';' },
  { match: /^(doi|digital\s*object\s*identifier)$/i, tag: '024', ind1: '7', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(lc\s*call|call\s*number|call\s*no\.?|class\s*no\.?|050)$/i, tag: '050', ind1: ' ', ind2: '4', subfield: 'a', splitDelimiter: '' },
  { match: /^(ddc|dewey|dewey\s*decimal|082)$/i, tag: '082', ind1: '0', ind2: '4', subfield: 'a', splitDelimiter: '' },
  { match: /^(author|main\s*author|primary\s*author|creator|authors?|100)$/i, tag: '100', ind1: '1', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(co-?authors?|additional\s*authors?|editors?|contributors?|700)$/i, tag: '700', ind1: '1', ind2: ' ', subfield: 'a', splitDelimiter: ';' },
  { match: /^(title|book\s*title|main\s*title|document\s*title|245)$/i, tag: '245', ind1: '1', ind2: '0', subfield: 'a', splitDelimiter: '' },
  { match: /^(subtitle|sub[-_\s]?title|remainder\s*of\s*title)$/i, tag: '245', ind1: '1', ind2: '0', subfield: 'b', splitDelimiter: '' },
  { match: /^(edition|ed\.?|250)$/i, tag: '250', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(place|city|pub(lication)?\s*place|264\$?a)$/i, tag: '264', ind1: ' ', ind2: '1', subfield: 'a', splitDelimiter: '' },
  { match: /^(publisher|imprint|press|264\$?b|260\$?b)$/i, tag: '264', ind1: ' ', ind2: '1', subfield: 'b', splitDelimiter: '' },
  { match: /^(year|pub(lication)?\s*year|date|copyright|264\$?c)$/i, tag: '264', ind1: ' ', ind2: '1', subfield: 'c', splitDelimiter: '' },
  { match: /^(pages?|extent|pagination|physical\s*desc(ription)?|300)$/i, tag: '300', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(series|series\s*title|collection|490)$/i, tag: '490', ind1: '0', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(note|notes|general\s*note|500)$/i, tag: '500', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(abstract|description|summary|synopsis|520)$/i, tag: '520', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(subjects?|keywords?|topics?|category|genre|disciplines?|650)$/i, tag: '650', ind1: ' ', ind2: '0', subfield: 'a', splitDelimiter: ';' },
  { match: /^(url|e-?book\s*url|link|web\s*link|access\s*url|doi\s*link|856)$/i, tag: '856', ind1: '4', ind2: '0', subfield: 'u', splitDelimiter: '' },
  { match: /^(price|cost|list\s*price)$/i, tag: '020', ind1: ' ', ind2: ' ', subfield: 'c', splitDelimiter: '' },
  { match: /^(language|lang|041)$/i, tag: '041', ind1: '0', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(branch|home\s*branch|library|952\$?a)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(location|shelving\s*location|shelf|952\$?c)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'c', splitDelimiter: '' },
  { match: /^(barcode|accession\s*no\.?|accession\s*number|acc\.?\s*no\.?|952\$?p)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'p', splitDelimiter: '' },
  { match: /^(item\s*type|material\s*type|itype|952\$?y|942\$?c)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'y', splitDelimiter: '' },
];

function guessColumnMapping(columnName) {
  const clean = String(columnName || '').trim();
  // Direct MARC header like "245$a" or "020$a" or "001"
  const direct = clean.match(/^([0-9A-Za-z]{3})(?:\$([0-9A-Za-z]))?$/);
  if (direct) {
    const [, tag, sf] = direct;
    return {
      sourceColumn: columnName,
      tag,
      ind1: ' ',
      ind2: ' ',
      subfield: isControlTag(tag) ? '' : sf || 'a',
      splitDelimiter: '',
      enabled: true,
    };
  }

  for (const rule of AUTO_MAP_RULES) {
    if (rule.match.test(clean)) {
      return {
        sourceColumn: columnName,
        tag: rule.tag,
        ind1: rule.ind1,
        ind2: rule.ind2,
        subfield: rule.subfield,
        splitDelimiter: rule.splitDelimiter,
        enabled: true,
      };
    }
  }

  return {
    sourceColumn: columnName,
    tag: '',
    ind1: ' ',
    ind2: ' ',
    subfield: 'a',
    splitDelimiter: '',
    enabled: false,
  };
}

function normalizeInd(ind) {
  const s = String(ind ?? ' ');
  if (!s || s === '\\' || s === '_') return ' ';
  return s[0];
}

function sortFields(fields) {
  return [...fields].sort((a, b) => {
    const na = parseInt(a.tag, 10);
    const nb = parseInt(b.tag, 10);
    return (Number.isNaN(na) ? 999 : na) - (Number.isNaN(nb) ? 999 : nb);
  });
}

/**
 * Reads an arbitrary Excel/CSV spreadsheet and returns its detected headers,
 * sample values, row count, and smart auto-mapped MARC21 rules.
 */
export async function inspectDelimitedForMarc(buffer, filename = '') {
  const rows = await loadTabularRecords(buffer, filename);
  if (!rows || rows.length === 0) {
    const err = new Error('No data rows found in the uploaded spreadsheet.');
    err.status = 400;
    throw err;
  }
  assertRecordLimit(rows.length, { max: MAX_RECORDS });

  const columns = Object.keys(rows[0] || {});
  const mappings = columns.map((col) => {
    const guessed = guessColumnMapping(col);
    const samples = [];
    for (const r of rows.slice(0, 5)) {
      const val = String(r[col] ?? '').trim();
      if (val && !samples.includes(val)) samples.push(val.slice(0, 80));
      if (samples.length >= 2) break;
    }
    return { ...guessed, samples };
  });

  return {
    recordCount: rows.length,
    columns,
    mappings,
    sampleRows: rows.slice(0, 5),
  };
}

/**
 * Builds canonical MARC21 records from any Excel/CSV spreadsheet using user-defined
 * (or auto-guessed) column-to-MARC mappings. Groups same-tag single-value columns
 * (e.g. 264$a + 264$b + 264$c, 952$a + 952$c + 952$p + 952$y) cleanly into one field,
 * and splits repeatable delimited columns (e.g. subjects separated by ';') into repeated fields.
 */
export async function buildMarcFromDelimitedMapping(
  buffer,
  filename,
  {
    mappings = [],
    generateLeader = true,
    generate008 = true,
    generateRda = true,
    fix245Indicators = true,
    kohaItemType942c = '',
    previewLimit = 0,
  } = {},
) {
  const rows = await loadTabularRecords(buffer, filename);
  if (!rows || rows.length === 0) {
    const err = new Error('No data rows found in the uploaded spreadsheet.');
    err.status = 400;
    throw err;
  }
  assertRecordLimit(rows.length, { max: MAX_RECORDS });

  const activeMappings = (Array.isArray(mappings) ? mappings : []).filter(
    (m) => m && m.enabled !== false && /^[0-9A-Za-z]{3}$/.test(String(m.tag || '').trim()),
  );

  if (activeMappings.length === 0) {
    const err = new Error('Map at least one column to a 3-digit MARC tag (e.g. 245$a) before converting.');
    err.status = 400;
    throw err;
  }

  const slice = previewLimit > 0 ? rows.slice(0, previewLimit) : rows;
  const builtRecords = slice.map((row) => {
    const fields = [];
    // Group non-split columns sharing the same tag into a single MARC field (e.g. 264$a+$b+$c, 952$a+$b+$c+$p+$y)
    const groupedByTag = new Map();

    for (const m of activeMappings) {
      const rawVal = String(row[m.sourceColumn] ?? '').trim();
      if (!rawVal) continue;

      const tag = String(m.tag).trim();
      const ind1 = normalizeInd(m.ind1);
      const ind2 = normalizeInd(m.ind2);
      const subCode = String(m.subfield || 'a').trim().replace(/^\$/, '')[0] || 'a';
      const delim = String(m.splitDelimiter || '');

      if (isControlTag(tag)) {
        fields.push({ tag, value: rawVal });
        continue;
      }

      if (delim) {
        const parts = rawVal
          .split(delim)
          .map((p) => p.trim())
          .filter(Boolean);
        for (const part of parts) {
          fields.push({
            tag,
            ind1,
            ind2,
            subfields: [{ code: subCode, value: part }],
          });
        }
        continue;
      }

      // Special case: if 100 has ';' or '|' multiple authors, put 1st in 100 and rest in 700!
      if (tag === '100' && subCode === 'a' && /[;|]/.test(rawVal)) {
        const authors = rawVal
          .split(/[;|]/)
          .map((p) => p.trim())
          .filter(Boolean);
        if (authors.length > 0) {
          fields.push({ tag: '100', ind1: ind1 === ' ' ? '1' : ind1, ind2, subfields: [{ code: 'a', value: authors[0] }] });
          for (const extra of authors.slice(1)) {
            fields.push({ tag: '700', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: extra }] });
          }
          continue;
        }
      }

      if (!groupedByTag.has(tag)) {
        groupedByTag.set(tag, { tag, ind1, ind2, subfields: [] });
      }
      const group = groupedByTag.get(tag);
      group.subfields.push({ code: subCode, value: rawVal });
    }

    for (const groupedField of groupedByTag.values()) {
      // Auto-populate 952$b holding branch from 952$a if user only mapped home branch
      if (groupedField.tag === '952') {
        const hasA = groupedField.subfields.find((s) => s.code === 'a');
        const hasB = groupedField.subfields.some((s) => s.code === 'b');
        if (hasA && !hasB) {
          groupedField.subfields.splice(1, 0, { code: 'b', value: hasA.value });
        }
      }
      if (groupedField.tag === '245' && fix245Indicators) {
        const titleA = groupedField.subfields.find((s) => s.code === 'a')?.value || '';
        groupedField.ind2 = expectedNonFilingIndicator(titleA);
      }
      fields.push(groupedField);
    }

    if (kohaItemType942c && String(kohaItemType942c).trim()) {
      const has942 = fields.some((f) => f.tag === '942');
      if (!has942) {
        fields.push({
          tag: '942',
          ind1: ' ',
          ind2: ' ',
          subfields: [{ code: 'c', value: String(kohaItemType942c).trim() }],
        });
      }
    }

    return {
      leader: generateLeader ? '00000nam a2200000 i 4500' : '',
      fields: sortFields(fields),
    };
  });

  const postOps = [];
  if (generateLeader) postOps.push({ type: 'normalizeLeader' });
  if (generate008) postOps.push({ type: 'generate008' });
  if (generateRda) postOps.push({ type: 'generateRda' });
  if (fix245Indicators) postOps.push({ type: 'fixIndicators' });

  const finalRecords = postOps.length > 0 ? applyMarcOperations(builtRecords, postOps, {}).records : builtRecords;
  return { records: finalRecords, totalRecords: rows.length };
}
