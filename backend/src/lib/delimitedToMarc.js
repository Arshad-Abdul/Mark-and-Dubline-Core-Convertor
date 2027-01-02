import { loadTabularRecords } from './tabularLoader.js';
import { isControlTag } from './fieldFormat.js';
import { applyMarcOperations } from './marcOperations.js';
import { sortKoha952Subfields } from './kohaHoldings.js';
import { expectedNonFilingIndicator } from './validate.js';
import { parseDeletedIndices } from './dublinCoreToMarc.js';
import { deduplicateMarcItems, detectMarcDuplicates } from './marcDedup.js';
import { matchesYearRange, parseJsonSafe } from './dublinCoreUtils.js';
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
  { match: /^(branch|home\s*branch|permanent\s*location|library|952\$?a)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'a', splitDelimiter: '' },
  { match: /^(holding\s*branch|current\s*location|952\$?b)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'b', splitDelimiter: '' },
  { match: /^(location|shelving\s*location|shelf|952\$?c)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'c', splitDelimiter: '' },
  { match: /^(date\s*acquired|accession\s*date|acq\.?\s*date|952\$?d)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'd', splitDelimiter: '' },
  { match: /^(item\s*call\s*(no\.?|number)|full\s*call\s*(no\.?|number)|952\$?o)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'o', splitDelimiter: '' },
  { match: /^(barcode|accession\s*no\.?|accession\s*number|acc\.?\s*no\.?|952\$?p)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'p', splitDelimiter: '' },
  { match: /^(copy\s*(no\.?|number)|952\$?t)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 't', splitDelimiter: '' },
  { match: /^(item\s*type|material\s*type|itype|952\$?y|942\$?c)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'y', splitDelimiter: '' },
  { match: /^(public\s*note|item\s*note|copy\s*note|952\$?z)$/i, tag: '952', ind1: ' ', ind2: ' ', subfield: 'z', splitDelimiter: '' },
];

function stripCopySuffix(clean) {
  return clean
    .replace(/\s*(?:_\d+|\(\d+\)|#\d+|\b(?:copy|item)\s*#?\d+|\s+\d+)$/i, '')
    .trim();
}

function guessColumnMapping(columnName) {
  const clean = String(columnName || '').trim();
  // Direct MARC header MUST be 3 numeric digits (e.g. "245$a", "952$p_2", "952#2$p", "952 p", "001")
  // or explicit "LDR" — NEVER match 3-letter words like "DOI", "URL", "DDC", "Qty", "Vol", "Pub"!
  const direct = clean.match(
    /^(\d{3})(?:#(\d+))?(?:(?:\$([0-9A-Za-z]))|(?:\s+([0-9A-Za-z])))?(?:\s*(?:_\d+|\(\d+\)|(?:copy|item)\s*#?\d+))?$/i,
  );
  if (direct) {
    const [, tag, , dollarSf, spaceSf] = direct;
    const sf = dollarSf || spaceSf || '';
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

  const normalized = stripCopySuffix(clean);
  for (const candidate of normalized && normalized !== clean ? [clean, normalized] : [clean]) {
    for (const rule of AUTO_MAP_RULES) {
      if (rule.match.test(candidate)) {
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
    leaderMaterial = 'am',
    generate008 = true,
    defaultLanguage = 'eng',
    defaultCountry = 'auto',
    generateRda = true,
    fix245Indicators = true,
    kohaItemType942c = '',
    defaultKoha952 = null,
    cellEdits = null,
    deduplicate = false,
    dedupMatchBy = 'smart',
    dedupStrategy = 'merge952',
    deletedIndices = null,
    previewLimit = 0,
    previewOffset = 0,
    searchQuery = '',
    yearFrom = '',
    yearTo = '',
  } = {},
) {
  const rawRows = await loadTabularRecords(buffer, filename);
  if (!rawRows || rawRows.length === 0) {
    const err = new Error('No data rows found in the uploaded spreadsheet.');
    err.status = 400;
    throw err;
  }
  assertRecordLimit(rawRows.length, { max: MAX_RECORDS });

  // Apply optional per-row inline cell edits ({ [rowIdx]: { [sourceColumn]: newVal } })
  const parsedEdits = parseJsonSafe(cellEdits, {});
  const rows =
    parsedEdits && typeof parsedEdits === 'object' && Object.keys(parsedEdits).length > 0
      ? rawRows.map((row, idx) => {
          const patch = parsedEdits[String(idx)];
          if (!patch || typeof patch !== 'object') return row;
          return { ...row, ...patch };
        })
      : rawRows;

  const activeMappings = (Array.isArray(mappings) ? mappings : []).filter(
    (m) => m && m.enabled !== false && /^[0-9A-Za-z]{3}$/.test(String(m.tag || '').trim()),
  );

  if (activeMappings.length === 0) {
    const err = new Error('Map at least one column to a 3-digit MARC tag (e.g. 245$a) before converting.');
    err.status = 400;
    throw err;
  }

  // Group non-split, non-control columns into per-tag occurrence blocks AT THE COLUMN LEVEL
  // so repeated item blocks (e.g. 952$a..$z followed by 952$a_2..$z_2, or Barcode 1 / Barcode 2)
  // always emit separate MARC fields even if a row leaves some subfields blank in Item #2.
  const controlMappings = [];
  const splitMappings = [];
  const groupedColsByTag = new Map(); // tag -> Array<{ ind1, ind2, seenCodes: Set<string>, cols: Array<{ m, subCode }> }>

  for (const m of activeMappings) {
    const tag = String(m.tag).trim();
    const ind1 = normalizeInd(m.ind1);
    const ind2 = normalizeInd(m.ind2);
    const subCode = String(m.subfield || 'a').trim().replace(/^\$/, '')[0] || 'a';
    const delim = String(m.splitDelimiter || '');

    if (isControlTag(tag)) {
      controlMappings.push({ m, tag });
      continue;
    }
    if (delim) {
      splitMappings.push({ m, tag, ind1, ind2, subCode, delim });
      continue;
    }

    if (!groupedColsByTag.has(tag)) groupedColsByTag.set(tag, []);
    const groups = groupedColsByTag.get(tag);

    const explicitMatch = String(m.sourceColumn || '').trim().match(/^[0-9A-Za-z]{3}#(\d+)/);
    let targetGroup;
    if (explicitMatch) {
      const idx = Math.max(0, parseInt(explicitMatch[1], 10) - 1);
      while (groups.length <= idx) {
        groups.push({ ind1, ind2, seenCodes: new Set(), cols: [] });
      }
      targetGroup = groups[idx];
    } else {
      const lastGroup = groups[groups.length - 1];
      if (!lastGroup || lastGroup.seenCodes.has(subCode)) {
        targetGroup = { ind1, ind2, seenCodes: new Set(), cols: [] };
        groups.push(targetGroup);
      } else {
        targetGroup = lastGroup;
      }
    }

    targetGroup.seenCodes.add(subCode);
    // Preserve non-blank indicators supplied on subsequent columns of the same tag group
    if (targetGroup.ind1 === ' ' && ind1 !== ' ') targetGroup.ind1 = ind1;
    if (targetGroup.ind2 === ' ' && ind2 !== ' ') targetGroup.ind2 = ind2;
    targetGroup.cols.push({ m, subCode });
  }

  // Helper that turns any spreadsheet row into a lightweight canonical MARC record
  const buildRawRecordForRow = (row) => {
    const fields = [];

    // 1. Control fields (001-009)
    for (const { m, tag } of controlMappings) {
      const rawVal = String(row[m.sourceColumn] ?? '').trim();
      if (rawVal) fields.push({ tag, value: rawVal });
    }

    // Check if a holdings tag (952/852) has 1 base group + 1 delimited split column (e.g. multiple barcodes in one cell separated by ;)
    const splitByTag = new Map();
    for (const sm of splitMappings) {
      if (!splitByTag.has(sm.tag)) splitByTag.set(sm.tag, []);
      splitByTag.get(sm.tag).push(sm);
    }
    const consumedSplitTags = new Set();

    // 2. Grouped data field occurrence blocks (e.g. 245, 264, 952 #1, 952 #2, 650 #1, 650 #2)
    for (const [tag, groups] of groupedColsByTag.entries()) {
      const tagSplits = splitByTag.get(tag) || [];
      const mergeSplitIntoHoldings =
        (tag === '952' || tag === '852') && groups.length === 1 && tagSplits.length === 1;
      // Combine ISBN (020$a split by ';') with Price (020$c grouped) into unified =020 fields instead of emitting two separate =020s!
      const mergeSplitInto020 = tag === '020' && groups.length === 1 && tagSplits.length === 1;

      for (const group of groups) {
        const subfields = [];
        let handledMulti100 = false;

        for (const { m, subCode } of group.cols) {
          const rawVal = String(row[m.sourceColumn] ?? '').trim();
          if (!rawVal) continue;

          // Special case: if 100$a has ';' or '|' multiple authors, put 1st in 100 and rest in 700
          if (tag === '100' && subCode === 'a' && /[;|]/.test(rawVal)) {
            const authors = rawVal
              .split(/[;|]/)
              .map((p) => p.trim())
              .filter(Boolean);
            if (authors.length > 0) {
              subfields.push({ code: 'a', value: authors[0] });
              for (const extra of authors.slice(1)) {
                fields.push({
                  tag: '700',
                  ind1: '1',
                  ind2: ' ',
                  subfields: [{ code: 'a', value: extra }],
                });
              }
              handledMulti100 = true;
              continue;
            }
          }

          subfields.push({ code: subCode, value: rawVal });
        }

        if (mergeSplitIntoHoldings || mergeSplitInto020) {
          const sm = tagSplits[0];
          const splitRaw = String(row[sm.m.sourceColumn] ?? '').trim();
          const parts = splitRaw
            ? splitRaw
                .split(sm.delim)
                .map((p) => p.trim())
                .filter(Boolean)
            : [];

          if (parts.length > 0) {
            consumedSplitTags.add(tag);
            parts.forEach((part, partIdx) => {
              let itemSubfields;
              if (mergeSplitInto020) {
                // Attach $c Price (and other grouped 020 subfields) to the first ISBN cleanly
                itemSubfields = [
                  { code: sm.subCode, value: part },
                  ...(partIdx === 0 ? subfields.map((s) => ({ ...s })) : []),
                ];
              } else {
                itemSubfields = [
                  ...subfields.map((s) => ({ ...s })),
                  { code: sm.subCode, value: part },
                ];
              }
              if (tag === '952') {
                const hasA = itemSubfields.find((s) => s.code === 'a');
                const hasB = itemSubfields.some((s) => s.code === 'b');
                if (hasA && !hasB) {
                  itemSubfields.push({ code: 'b', value: hasA.value });
                }
                itemSubfields = sortKoha952Subfields(itemSubfields);
              }
              fields.push({ tag, ind1: group.ind1, ind2: group.ind2, subfields: itemSubfields });
            });
            continue;
          }
        }

        if (subfields.length === 0) continue;

        let finalSubfields = subfields;
        // Auto-populate 952$b holding branch from 952$a if user only mapped home branch & sort subfields
        if (tag === '952') {
          const hasA = finalSubfields.find((s) => s.code === 'a');
          const hasB = finalSubfields.some((s) => s.code === 'b');
          if (hasA && !hasB) {
            finalSubfields = [...finalSubfields, { code: 'b', value: hasA.value }];
          }
          finalSubfields = sortKoha952Subfields(finalSubfields);
        }

        // MARC21 validity: 024 Ind1='7' requires $2 source code (e.g. $2doi)
        if (tag === '024' && group.ind1 === '7' && !finalSubfields.some((s) => s.code === '2')) {
          finalSubfields = [...finalSubfields, { code: '2', value: 'doi' }];
        }

        let ind1 = group.ind1;
        let ind2 = group.ind2;
        if (handledMulti100 && tag === '100' && ind1 === ' ') ind1 = '1';
        if (tag === '245' && fix245Indicators) {
          const titleA = finalSubfields.find((s) => s.code === 'a')?.value || '';
          ind2 = expectedNonFilingIndicator(titleA);
        }

        fields.push({ tag, ind1, ind2, subfields: finalSubfields });
      }
    }

    // 3. Delimiter-split repeatable columns (e.g. subjects separated by ';')
    for (const sm of splitMappings) {
      if (consumedSplitTags.has(sm.tag)) continue;
      const rawVal = String(row[sm.m.sourceColumn] ?? '').trim();
      if (!rawVal) continue;
      const parts = rawVal
        .split(sm.delim)
        .map((p) => p.trim())
        .filter(Boolean);
      parts.forEach((part, partIdx) => {
        // Never emit invalid repeated 100 main entries when user sets Split by on 100$a -> put 2nd+ in 700
        const effTag = sm.tag === '100' && partIdx > 0 ? '700' : sm.tag;
        const sfs = [{ code: sm.subCode, value: part }];
        if (effTag === '024' && sm.ind1 === '7') sfs.push({ code: '2', value: 'doi' });
        fields.push({
          tag: effTag,
          ind1: sm.ind1,
          ind2: sm.ind2,
          subfields: sfs,
        });
      });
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

    const cleanMat = /^[a-z]{2}$/i.test(String(leaderMaterial || '').trim())
      ? String(leaderMaterial).trim().toLowerCase()
      : 'am';
    return {
      leader: generateLeader ? `00000n${cleanMat} a2200000 i 4500` : '',
      fields: sortFields(fields),
    };
  };

  // Build lightweight records for fast duplicate detection across the full sheet
  const allRawItems = rows.map((row, idx) => ({ rec: buildRawRecordForRow(row), origIdx: idx, row }));
  const dupInfo = detectMarcDuplicates(
    allRawItems.map((it) => it.rec),
    { matchBy: dedupMatchBy },
  );

  // Optional smart deduplication / 952 holdings consolidation BEFORE preview slice or export
  const workingItems = deduplicate
    ? deduplicateMarcItems(allRawItems, {
        by: dedupMatchBy,
        strategy: dedupStrategy,
      }).items
    : allRawItems;

  // Map duplicate group items' rowIndex to the surviving working list index when deduplicate is ON
  // while preserving each member's unique `origIndex` for React keys, row labels & CSV audit reports.
  if (deduplicate && Array.isArray(dupInfo.duplicateGroups)) {
    const workingIdxByOrig = new Map(workingItems.map((it, wIdx) => [it.origIdx, wIdx]));
    for (const grp of dupInfo.duplicateGroups) {
      const survivorItem = grp.items.find((it) => workingIdxByOrig.has(it.origIndex ?? it.rowIndex));
      const survivorWorkingIdx = survivorItem
        ? workingIdxByOrig.get(survivorItem.origIndex ?? survivorItem.rowIndex)
        : 0;
      for (const it of grp.items) {
        const orig = it.origIndex ?? it.rowIndex;
        it.origIndex = orig;
        const mapped = workingIdxByOrig.get(orig);
        it.droppedByDedup = mapped === undefined;
        it.rowIndex = mapped !== undefined ? mapped : survivorWorkingIdx;
      }
      grp.recommendedKeepIndex = survivorWorkingIdx;
    }
  }

  const q = String(searchQuery || '').trim().toLowerCase();
  const hasYearFilter =
    Boolean(String(yearFrom || '').trim()) || Boolean(String(yearTo || '').trim());

  const extractRecordYear = (rec, row) => {
    for (const f of rec.fields || []) {
      if ((f.tag === '264' || f.tag === '260') && Array.isArray(f.subfields)) {
        const cVal = f.subfields.find((s) => s.code === 'c')?.value || '';
        if (cVal) return cVal;
      }
      if (f.tag === '008' && typeof f.value === 'string' && f.value.length >= 11) {
        return f.value.slice(7, 11);
      }
    }
    for (const [k, v] of Object.entries(row || {})) {
      if (/year|date|pub/i.test(k) && String(v || '').trim()) return String(v);
    }
    return '';
  };

  const matchesFilters = ({ row, rec }) => {
    if (hasYearFilter && !matchesYearRange(extractRecordYear(rec, row), yearFrom, yearTo)) {
      return false;
    }
    if (!q) return true;
    return (
      Object.values(row || {}).some((v) => String(v ?? '').toLowerCase().includes(q)) ||
      (rec.fields || []).some((f) =>
        (f.subfields || []).some((s) => String(s.value || '').toLowerCase().includes(q)),
      )
    );
  };

  const deletedSet = parseDeletedIndices(deletedIndices);
  let filteredItems;
  let activeFilteredRecords = 0;
  if (previewLimit > 0) {
    filteredItems = q || hasYearFilter ? workingItems.filter(matchesFilters) : workingItems;
    const workingIdxTmp = new Map(workingItems.map((it, i) => [it, i]));
    activeFilteredRecords = filteredItems.filter((it) => !deletedSet.has(workingIdxTmp.get(it))).length;
  } else {
    filteredItems = workingItems.filter((item, idx) => {
      if (deletedSet.has(idx)) return false;
      if (q || hasYearFilter) return matchesFilters(item);
      return true;
    });
    activeFilteredRecords = filteredItems.length;
    if (filteredItems.length === 0) {
      const err = new Error(
        'No records remain to export (all records were deleted or filtered out). Restore records or clear filters before exporting.',
      );
      err.status = 400;
      throw err;
    }
  }

  const safeOffset = previewLimit > 0 ? Math.max(0, Math.min(filteredItems.length, previewOffset || 0)) : 0;
  const sliceItems =
    previewLimit > 0 ? filteredItems.slice(safeOffset, safeOffset + previewLimit) : filteredItems;

  // Use working index (0..workingItems.length-1) so deletion matches active working list cleanly
  const workingIndexByItem = new Map(workingItems.map((it, idx) => [it, idx]));
  const rowIndices = sliceItems.map((it) => workingIndexByItem.get(it) ?? it.origIdx);
  const builtRecords = sliceItems.map((it) => it.rec);
  const mappedColNames = activeMappings.map((m) => m.sourceColumn);
  const previewRowData =
    previewLimit > 0
      ? sliceItems.map((it) => {
          const vals = {};
          for (const col of mappedColNames) {
            vals[col] = String(it.row?.[col] ?? '');
          }
          return {
            index: workingIndexByItem.get(it) ?? it.origIdx,
            origIndex: it.origIdx,
            values: vals,
          };
        })
      : [];

  const postOps = [];
  if (generateLeader) postOps.push({ type: 'normalizeLeader' });
  if (generate008) {
    const cleanLang = /^[a-z]{3}$/i.test(String(defaultLanguage || '').trim())
      ? String(defaultLanguage).trim().toLowerCase()
      : 'eng';
    const rawCountry = String(defaultCountry || 'auto');
    const isAutoCountry = rawCountry.trim().toLowerCase() === 'auto' || rawCountry.trim() === '';
    postOps.push({
      type: 'set008',
      mode: 'missingOnly',
      pubStatus: 'auto',
      date1Mode: 'auto',
      date2Mode: 'auto',
      countryMode: isAutoCountry ? 'auto' : 'fixed',
      countryCode: isAutoCountry ? 'xx ' : rawCountry,
      formMode: 'auto',
      languageMode: 'auto',
      defaultLanguage: cleanLang,
    });
  }
  if (generateRda) postOps.push({ type: 'generateRda' });
  if (fix245Indicators) postOps.push({ type: 'fixIndicators' });

  // Optional Default Koha 952 holdings builder (using library defaults + upgraded barcode/subfield options)
  const koha952Cfg = parseJsonSafe(defaultKoha952, null);
  if (koha952Cfg && typeof koha952Cfg === 'object' && koha952Cfg.enabled) {
    const actionMode = ['add', 'fillMissing', 'overwrite'].includes(koha952Cfg.actionMode)
      ? koha952Cfg.actionMode
      : 'add';
    const homeBranch = String(koha952Cfg.homeBranch || '').trim();
    const holdingBranch =
      actionMode === 'add'
        ? String(koha952Cfg.holdingBranch || homeBranch).trim()
        : String(koha952Cfg.holdingBranch || '').trim();
    const location = String(koha952Cfg.location || '').trim();
    const itemType = String(koha952Cfg.itemType || '').trim();
    const barcodePrefix = String(koha952Cfg.barcodePrefix || '').trim();
    const barcodeSuffix = String(koha952Cfg.barcodeSuffix || '').trim();
    const barcodeMode = koha952Cfg.barcodeMode || (barcodePrefix ? 'sequential' : 'none');
    const barcodeStep = Math.max(1, parseInt(String(koha952Cfg.barcodeStep || '1'), 10) || 1);
    const parsedBaseStart = parseInt(String(koha952Cfg.barcodeStart ?? '1'), 10);
    const baseStart = Number.isNaN(parsedBaseStart) ? 1 : Math.max(0, parsedBaseStart);
    const copiesPerRecord = Math.min(50, Math.max(1, parseInt(String(koha952Cfg.copiesPerRecord || '1'), 10) || 1));
    const onlyIfMissing = koha952Cfg.onlyIfMissing !== false;

    // Count exact prior barcode consumptions across surviving (and filter-matched) items before this page
    // so Page 2+ preview barcodes match export 1:1 even when search/year filters or onlyIfMissing are active!
    let effectiveStart = baseStart;
    if (previewLimit > 0 && (barcodeMode === 'sequential' || barcodeMode === 'perRecordCopy') && sliceItems.length > 0) {
      const workingIdxByItem = new Map(workingItems.map((it, idx) => [it, idx]));
      const priorItems = filteredItems.slice(0, safeOffset);
      let consumedPrior = 0;
      for (const priorItem of priorItems) {
        const wi = workingIdxByItem.get(priorItem);
        if (wi !== undefined && deletedSet.has(wi)) continue;
        const f952s = (priorItem?.rec?.fields || []).filter((f) => f.tag === '952');
        if (actionMode === 'add') {
          if (onlyIfMissing && f952s.length > 0) continue;
          consumedPrior += barcodeMode === 'sequential' ? copiesPerRecord : 1;
        } else {
          if (f952s.length === 0) continue;
          if (barcodeMode === 'perRecordCopy') {
            const needsAny =
              actionMode === 'overwrite' ||
              f952s.some((f) => !f.subfields?.some((s) => s.code === 'p' && String(s.value || '').trim()));
            if (needsAny) consumedPrior += 1;
          } else {
            for (const f of f952s) {
              const hasP = f.subfields?.some((s) => s.code === 'p' && String(s.value || '').trim());
              if (actionMode === 'overwrite' || !hasP) consumedPrior += 1;
            }
          }
        }
      }
      effectiveStart = baseStart + consumedPrior * barcodeStep;
    }
    const extraSubfields = Array.isArray(koha952Cfg.extraSubfields) ? koha952Cfg.extraSubfields : [];

    if (
      homeBranch ||
      holdingBranch ||
      location ||
      itemType ||
      barcodeMode !== 'none' ||
      extraSubfields.length > 0
    ) {
      postOps.push({
        type: 'koha952',
        actionMode,
        homeBranch,
        holdingBranch,
        location,
        itemType,
        callNumberSource: koha952Cfg.callNumberSource || 'auto',
        barcodeMode,
        barcodePrefix,
        barcodeSuffix,
        barcodeStart: effectiveStart,
        barcodeStep,
        barcodePadDigits:
          koha952Cfg.barcodePadDigits !== undefined
            ? koha952Cfg.barcodePadDigits
            : koha952Cfg.barcodeMode
              ? 0
              : 5,
        barcodeCopySeparator: koha952Cfg.barcodeCopySeparator || '-C',
        barcodeFixedValue: koha952Cfg.barcodeFixedValue || '',
        barcodeSourceField: koha952Cfg.barcodeSourceField || '001',
        barcodeList: koha952Cfg.barcodeList || '',
        copiesPerRecord,
        autoCopyNumber: Boolean(koha952Cfg.autoCopyNumber),
        autoPriceFrom020c: Boolean(koha952Cfg.autoPriceFrom020c),
        autoUrlFrom856u: Boolean(koha952Cfg.autoUrlFrom856u),
        extraSubfields,
        onlyIfMissing,
      });
    }
  }

  const finalRecords = postOps.length > 0 ? applyMarcOperations(builtRecords, postOps, {}).records : builtRecords;
  return {
    records: finalRecords,
    rowIndices,
    previewRowData,
    totalRecords: workingItems.length,
    originalRecords: rows.length,
    filteredRecords: filteredItems.length,
    activeFilteredRecords,
    offset: safeOffset,
    limit: previewLimit || workingItems.length,
    duplicateCount: dupInfo.duplicateCount,
    duplicateReasons: dupInfo.duplicateReasons,
    duplicateGroups: dupInfo.duplicateGroups,
    truncatedGroups: dupInfo.truncatedGroups,
  };
}
