import { analyzeKohaHoldings } from './kohaHoldings.js';

// Detailed and summary MARC21 validation checks.
// Returns warnings without throwing so conversion can always proceed.

const ENGLISH_PREFIXES = [
  { prefix: 'the ', count: '4' },
  { prefix: 'an ', count: '3' },
  { prefix: 'a ', count: '2' },
];

const FRENCH_PREFIXES = [
  { prefix: "l'", count: '2' },
  { prefix: 'le ', count: '3' },
  { prefix: 'la ', count: '3' },
  { prefix: 'les ', count: '4' },
  { prefix: 'un ', count: '3' },
  { prefix: 'une ', count: '4' },
];

const GERMAN_PREFIXES = [
  { prefix: 'der ', count: '4' },
  { prefix: 'die ', count: '4' },
  { prefix: 'das ', count: '4' },
  { prefix: 'ein ', count: '4' },
  { prefix: 'eine ', count: '5' },
];

const SPANISH_PREFIXES = [
  { prefix: 'el ', count: '3' },
  { prefix: 'la ', count: '3' },
  { prefix: 'los ', count: '4' },
  { prefix: 'las ', count: '4' },
  { prefix: 'un ', count: '3' },
  { prefix: 'una ', count: '4' },
];

const NON_ARTICLE_ENGLISH_STARTS = ['a priori', 'a posteriori', 'a capella', 'a cappella'];

/**
 * Extracts the 3-letter MARC language code from 008 (pos 35-37) or 041$a.
 */
export function getRecordLanguage(record) {
  const fields = record?.fields || [];
  const f008 = fields.find((f) => f.tag === '008' && typeof f.value === 'string');
  if (f008 && f008.value.length >= 38) {
    const code = f008.value.slice(35, 38).trim().toLowerCase();
    if (/^[a-z]{3}$/.test(code) && code !== 'und' && code !== 'zxx' && code !== 'mul') {
      return code;
    }
  }
  const f041 = fields.find((f) => f.tag === '041' && Array.isArray(f.subfields));
  if (f041) {
    const subA = f041.subfields.find((sf) => sf.code === 'a')?.value?.trim().toLowerCase() || '';
    const code = subA.slice(0, 3);
    if (/^[a-z]{3}$/.test(code)) return code;
  }
  return '';
}

export function expectedNonFilingIndicator(titleA, languageCode = '') {
  if (!titleA) return '0';
  const lower = String(titleA).trimStart().toLowerCase();
  const lang = String(languageCode || '').trim().toLowerCase();

  let table = null;
  if (!lang || lang === 'eng') {
    if (NON_ARTICLE_ENGLISH_STARTS.some((phrase) => lower.startsWith(phrase))) return '0';
    table = ENGLISH_PREFIXES;
  } else if (lang === 'fre' || lang === 'fra') {
    table = FRENCH_PREFIXES;
  } else if (lang === 'ger' || lang === 'deu') {
    table = GERMAN_PREFIXES;
  } else if (lang === 'spa') {
    table = SPANISH_PREFIXES;
  } else {
    return '0';
  }

  for (const { prefix, count } of table) {
    if (lower.startsWith(prefix)) return count;
  }
  return '0';
}

export function validateRecordsDetailed(records, { kohaMode = false } = {}) {
  const issues = [];
  const seenControlNumbers = new Map();
  const seenBarcodes = new Map();

  records.forEach((record, index) => {
    const label = `Record ${index + 1}`;
    const fields = record.fields || [];

    if (!record.leader || record.leader.trim().length === 0) {
      issues.push({
        recordIndex: index,
        tag: 'LDR',
        message: `${label}: missing leader.`,
        fixable: 'normalizeLeader',
      });
    } else if (record.leader.length !== 24) {
      issues.push({
        recordIndex: index,
        tag: 'LDR',
        message: `${label}: leader is ${record.leader.length} characters, expected 24.`,
        fixable: 'normalizeLeader',
      });
    } else if (kohaMode && record.leader[9] !== 'a') {
      issues.push({
        recordIndex: index,
        tag: 'LDR',
        message: `${label}: Koha requires UTF-8 flag in Leader pos 9 ('a').`,
        fixable: 'normalizeLeader',
      });
    }

    // Check Non-Repeatable 100 (Main Entry - Personal Name)
    const count100 = fields.filter((f) => f.tag === '100').length;
    if (count100 > 1) {
      issues.push({
        recordIndex: index,
        tag: '100',
        message: `${label}: contains ${count100} occurrences of 100 (non-repeatable in MARC21; extra authors belong in 700).`,
        fixable: 'fixRepeatable100',
      });
    }

    const titleField = fields.find((f) => f.tag === '245');
    if (!titleField) {
      issues.push({
        recordIndex: index,
        tag: '245',
        message: `${label}: no 245 (title) field.`,
        fixable: null,
      });
    } else if (Array.isArray(titleField.subfields)) {
      const subA = titleField.subfields.find((sf) => sf.code === 'a')?.value || '';
      const lang = getRecordLanguage(record);
      const expected = expectedNonFilingIndicator(subA, lang);
      const actual = titleField.ind2 && titleField.ind2 !== ' ' ? titleField.ind2 : '0';
      const startsWithQuoteOrBracket = /^["'‘“«„(\[]/.test(subA.trimStart());
      if (expected !== '0' && actual !== expected) {
        issues.push({
          recordIndex: index,
          tag: '245',
          message: `${label}: 245 second indicator is "${actual}", expected "${expected}" for leading article in "${subA.slice(0, 32)}".`,
          fixable: 'fixIndicators',
        });
      } else if (expected === '0' && /^[1-9]$/.test(actual) && !startsWithQuoteOrBracket) {
        issues.push({
          recordIndex: index,
          tag: '245',
          message: `${label}: 245 second indicator is "${actual}", expected "0" (no leading article in "${subA.slice(0, 32)}").`,
          fixable: 'fixIndicators',
        });
      }
    }

    const controlNumberField = fields.find((f) => f.tag === '001');
    if (controlNumberField) {
      const value = controlNumberField.value;
      if (seenControlNumbers.has(value)) {
        issues.push({
          recordIndex: index,
          tag: '001',
          message: `${label}: duplicate control number "${value}" (also in Record ${seenControlNumbers.get(value) + 1}).`,
          fixable: 'deduplicate',
        });
      } else {
        seenControlNumbers.set(value, index);
      }
    }

    for (const field of fields) {
      if (!/^[0-9A-Za-z]{3}$/.test(field.tag)) {
        issues.push({
          recordIndex: index,
          tag: field.tag || '???',
          message: `${label}: field has an invalid tag "${field.tag}".`,
          fixable: null,
        });
      }
      if (
        !Object.prototype.hasOwnProperty.call(field, 'value') &&
        (!field.subfields || field.subfields.length === 0)
      ) {
        issues.push({
          recordIndex: index,
          tag: field.tag,
          message: `${label}: field ${field.tag} has no data.`,
          fixable: null,
        });
      }
    }

    // Koha Direct MARC Framework checks (optional mode)
    if (kohaMode) {
      const f008 = fields.find((f) => f.tag === '008');
      if (!f008 || typeof f008.value !== 'string' || f008.value.length !== 40) {
        issues.push({
          recordIndex: index,
          tag: '008',
          message: `${label}: Koha recommends a 40-character 008 fixed field.`,
          fixable: 'generate008',
        });
      }

      const f942 = fields.find((f) => f.tag === '942' && Array.isArray(f.subfields));
      const has942c = Boolean(f942?.subfields.some((s) => s.code === 'c' && String(s.value || '').trim()));
      if (!has942c) {
        issues.push({
          recordIndex: index,
          tag: '942',
          message: `${label}: Koha framework missing 942$c (Koha biblio item type).`,
          fixable: null,
        });
      }

      const f952s = fields.filter((f) => f.tag === '952' && Array.isArray(f.subfields));
      if (f952s.length === 0) {
        issues.push({
          recordIndex: index,
          tag: '952',
          message: `${label}: Koha holdings field 952 is missing (use Koha 952 Builder in Batch Tools).`,
          fixable: null,
        });
      } else {
        f952s.forEach((f952, occ) => {
          const codes = new Set(
            f952.subfields.filter((s) => String(s.value || '').trim()).map((s) => s.code),
          );
          const missing = ['a', 'b', 'y'].filter((c) => !codes.has(c));
          if (missing.length > 0) {
            issues.push({
              recordIndex: index,
              tag: '952',
              message: `${label}: Koha 952 #${occ + 1} missing required subfield(s): ${missing.map((c) => `$${c}`).join(', ')}.`,
              fixable: null,
            });
          }
          const barcode = String(f952.subfields.find((s) => s.code === 'p')?.value || '').trim();
          if (barcode) {
            const bKey = barcode.toLowerCase();
            if (seenBarcodes.has(bKey)) {
              issues.push({
                recordIndex: index,
                tag: '952',
                message: `${label}: duplicate Koha barcode 952$p "${barcode}" (already used in Record ${seenBarcodes.get(bKey) + 1}).`,
                fixable: null,
              });
            } else {
              seenBarcodes.set(bKey, index);
            }
          }
        });
      }
    }
  });

  return issues;
}

export function computeKohaReadiness(records) {
  const total = records.length;
  const { summary: holdingsSummary, duplicateBarcodeKeys } = analyzeKohaHoldings(records);
  if (total === 0) {
    return {
      total: 0,
      ready: 0,
      percent: 100,
      missing008: 0,
      missing942c: 0,
      missing952: 0,
      invalid952: 0,
      duplicateBarcodeBibs: 0,
      holdingsSummary,
    };
  }

  let ready = 0;
  let missing008 = 0;
  let missing942c = 0;
  let missing952 = 0;
  let invalid952 = 0;
  let duplicateBarcodeBibs = 0;

  for (const rec of records) {
    const fields = rec.fields || [];
    const hasLdr = rec.leader && rec.leader.length === 24 && rec.leader[9] === 'a';
    const has245 = fields.some((f) => f.tag === '245');
    const has008 = fields.some((f) => f.tag === '008' && typeof f.value === 'string' && f.value.length === 40);
    const has942c = fields.some(
      (f) => f.tag === '942' && Array.isArray(f.subfields) && f.subfields.some((s) => s.code === 'c' && s.value?.trim()),
    );
    const f952s = fields.filter((f) => f.tag === '952' && Array.isArray(f.subfields));
    const hasValid952 =
      f952s.length > 0 &&
      f952s.every((f) => {
        const codes = new Set(f.subfields.filter((s) => String(s.value || '').trim()).map((s) => s.code));
        return codes.has('a') && codes.has('b') && codes.has('y');
      });
    const hasDupBarcode =
      duplicateBarcodeKeys.size > 0 &&
      f952s.some((f) => {
        const p = String(f.subfields.find((s) => s.code === 'p')?.value || '').trim().toLowerCase();
        return Boolean(p && duplicateBarcodeKeys.has(p));
      });

    if (!has008) missing008 += 1;
    if (!has942c) missing942c += 1;
    if (f952s.length === 0) missing952 += 1;
    else if (!hasValid952) invalid952 += 1;
    if (hasDupBarcode) duplicateBarcodeBibs += 1;

    if (hasLdr && has245 && has008 && has942c && hasValid952 && !hasDupBarcode) ready += 1;
  }

  return {
    total,
    ready,
    percent: Math.round((ready / total) * 100),
    missing008,
    missing942c,
    missing952,
    invalid952,
    duplicateBarcodeBibs,
    holdingsSummary,
  };
}

export function validateRecords(records) {
  return validateRecordsDetailed(records).map((item) => item.message);
}
