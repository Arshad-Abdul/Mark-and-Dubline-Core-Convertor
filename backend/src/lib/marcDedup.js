/**
 * Shared Pro-Grade MARC21 Deduplication, Richness Scoring & 952 Holdings Merge Engine.
 * Used by MARC21 Workbench (preview, /api/marc/duplicates, batch deduplicate, /join)
 * AND Excel/CSV -> MARC (inspect, preview, convert).
 */

export const ALLOWED_MARC_MATCH_BY = ['smart', '020', '001', '024', '245', '952p'];
export const ALLOWED_MARC_DEDUP_STRATEGIES = ['first', 'last', 'richest', 'merge', 'merge952'];

const SINGLE_MERGE_TAGS = new Set([
  '010', '022', '050', '082', '100', '250', '264', '300', '490', '505', '506', '520', '540',
]);
const REPEATABLE_MERGE_TAGS = new Set(['020', '024', '035', '650', '651', '700', '856']);
const HOLDINGS_TAGS = new Set(['952', '852']);

/**
 * Normalizes any ISBN-10 or ISBN-13 (with hyphens/qualifiers) into canonical 13-digit ISBN-13
 * so ISBN-10 and ISBN-13 of the exact same edition match as duplicates!
 */
export function isbnToIsbn13Key(raw) {
  const match = String(raw || '').match(/(97[89][\d-]{10,15}|\d[\d-]{8,13}[\dXx])/);
  if (!match) return '';
  const digits = match[1].replace(/[^0-9Xx]/g, '').toUpperCase();
  if (digits.length === 13 && /^\d{13}$/.test(digits)) {
    return digits;
  }
  if (digits.length === 10 && /^\d{9}[\dX]$/.test(digits)) {
    const core12 = `978${digits.slice(0, 9)}`;
    let sum = 0;
    for (let i = 0; i < 12; i += 1) {
      sum += parseInt(core12[i], 10) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    return `${core12}${check}`;
  }
  return digits.length >= 9 ? digits : '';
}

function normalizeMarcTitleKey(raw) {
  return String(raw || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^(?:the|an|a)\s+/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function cleanDoiValue(raw) {
  const m = String(raw || '').trim().match(/(10\.\d{4,}\/[^\s?#]+)/i);
  return m ? m[1].replace(/[.),;]+$/, '').toLowerCase() : '';
}

function getSubfieldValues(fields, tag, code) {
  const out = [];
  for (const f of fields || []) {
    if (f.tag !== tag || !Array.isArray(f.subfields)) continue;
    for (const s of f.subfields) {
      if (s.code === code && String(s.value || '').trim()) {
        out.push(String(s.value).trim());
      }
    }
  }
  return out;
}

export function extractMarcDedupKeys(rec) {
  const fields = rec?.fields || [];
  const f001 = fields.find((f) => f.tag === '001');
  const control001 = String(f001?.value || '').trim();

  const isbns = [];
  const seenIsbn = new Set();
  for (const raw of getSubfieldValues(fields, '020', 'a')) {
    const norm = isbnToIsbn13Key(raw);
    if (norm && !seenIsbn.has(norm)) {
      seenIsbn.add(norm);
      isbns.push(norm);
    }
  }

  const dois = [];
  const seenDoi = new Set();
  for (const f of fields) {
    if (!Array.isArray(f.subfields)) continue;
    if (f.tag === '024' || f.tag === '856' || f.tag === '952') {
      for (const s of f.subfields) {
        if ((f.tag === '024' && s.code === 'a') || s.code === 'u') {
          const d = cleanDoiValue(s.value);
          if (d && !seenDoi.has(d)) {
            seenDoi.add(d);
            dois.push(d);
          }
        }
      }
    }
  }

  const f245 = fields.find((f) => f.tag === '245' && Array.isArray(f.subfields));
  const titleA = f245?.subfields?.find((s) => s.code === 'a')?.value || '';
  const titleB = f245?.subfields?.find((s) => s.code === 'b')?.value || '';
  const titleRaw = [titleA, titleB]
    .filter(Boolean)
    .join(' ')
    .replace(/\s*[:/=;,]\s*$/, '')
    .trim();
  const titleKey = normalizeMarcTitleKey(titleRaw);

  const barcodes952 = [];
  const seenBar = new Set();
  for (const raw of getSubfieldValues(fields, '952', 'p')) {
    const key = raw.toLowerCase();
    if (key && !seenBar.has(key)) {
      seenBar.add(key);
      barcodes952.push(raw);
    }
  }

  const yearMatch =
    (fields.find((f) => f.tag === '264' || f.tag === '260')?.subfields?.find((s) => s.code === 'c')?.value || '').match(
      /\b(1[789]\d{2}|20\d{2})\b/,
    ) || (fields.find((f) => f.tag === '008')?.value || '').slice(7, 11).match(/^(1[789]\d{2}|20\d{2})$/);
  const year = yearMatch ? yearMatch[1] : '';

  return {
    control001,
    isbns,
    dois,
    titleRaw,
    titleKey,
    barcodes952,
    year,
  };
}

export function scoreMarcRecord(rec) {
  const fields = rec?.fields || [];
  const fieldCount = fields.length;
  const holdingsCount = fields.filter((f) => HOLDINGS_TAGS.has(f.tag)).length;
  const hasAbstract = fields.some(
    (f) => f.tag === '520' && (f.subfields || []).some((s) => String(s.value || '').trim().length >= 30),
  );
  const hasCallNo = fields.some((f) => f.tag === '050' || f.tag === '082');
  const hasSubjects = fields.some((f) => f.tag === '650' || f.tag === '651');
  const hasAuthor = fields.some((f) => f.tag === '100' || f.tag === '700');
  const hasPub = fields.some((f) => f.tag === '264' || f.tag === '260');
  const hasPages = fields.some((f) => f.tag === '300');
  const hasId = fields.some((f) => f.tag === '020' || f.tag === '024');

  const score =
    fieldCount +
    (hasAbstract ? 5 : 0) +
    (hasCallNo ? 3 : 0) +
    (hasSubjects ? 3 : 0) +
    (hasAuthor ? 2 : 0) +
    (hasPub ? 2 : 0) +
    (hasPages ? 1 : 0) +
    (hasId ? 2 : 0) +
    holdingsCount;

  return {
    score,
    fieldCount,
    holdingsCount,
    hasAbstract,
    hasCallNo,
    hasSubjects,
  };
}

function cloneField(f) {
  return f.value !== undefined
    ? { ...f }
    : { ...f, subfields: (f.subfields || []).map((s) => ({ ...s })) };
}

function fieldSignature(f) {
  if (f.value !== undefined) return `${f.tag}:${String(f.value).trim().toLowerCase()}`;
  const sfs = (f.subfields || [])
    .map((s) => `${s.code}=${String(s.value || '').trim().toLowerCase()}`)
    .join('|');
  return `${f.tag}:${sfs}`;
}

function sortFieldsByTag(fields) {
  return [...fields].sort((a, b) => {
    const na = parseInt(a.tag, 10);
    const nb = parseInt(b.tag, 10);
    return (Number.isNaN(na) ? 999 : na) - (Number.isNaN(nb) ? 999 : nb);
  });
}

/**
 * Merges bibliographic fields and/or Koha 952/852 holdings from duplicate MARC records
 * into the winning primary record (deduplicating barcodes and identical subfields).
 */
export function mergeMarcRecords(
  primaryRec,
  duplicateRecs,
  { mergeFields = true, mergeHoldings = true } = {},
) {
  const fields = (primaryRec.fields || []).map(cloneField);
  const existingTags = new Set(fields.map((f) => f.tag));
  const existingSigs = new Set(fields.map(fieldSignature));
  const existingBarcodes = new Set(
    getSubfieldValues(fields, '952', 'p').map((b) => b.toLowerCase()),
  );
  let changed = false;

  for (const dup of duplicateRecs) {
    if (!dup || dup === primaryRec) continue;
    for (const f of dup.fields || []) {
      if (mergeHoldings && HOLDINGS_TAGS.has(f.tag) && Array.isArray(f.subfields)) {
        const bar = (f.subfields.find((s) => s.code === 'p')?.value || '').trim().toLowerCase();
        // Skip colliding barcoded copies; keep legitimate unbarcoded multi-copy holdings when merging 952s
        if (bar && existingBarcodes.has(bar)) continue;
        fields.push(cloneField(f));
        existingSigs.add(fieldSignature(f));
        if (bar) existingBarcodes.add(bar);
        changed = true;
        continue;
      }

      if (!mergeFields) continue;

      if (SINGLE_MERGE_TAGS.has(f.tag)) {
        if (f.tag === '264' && existingTags.has('260')) continue;
        if (!existingTags.has(f.tag)) {
          fields.push(cloneField(f));
          existingTags.add(f.tag);
          existingSigs.add(fieldSignature(f));
          changed = true;
        }
      } else if (REPEATABLE_MERGE_TAGS.has(f.tag)) {
        const sig = fieldSignature(f);
        if (!existingSigs.has(sig)) {
          fields.push(cloneField(f));
          existingSigs.add(sig);
          changed = true;
        }
      }
    }
  }

  return {
    record: {
      leader: primaryRec.leader || '',
      fields: changed ? sortFieldsByTag(fields) : fields,
    },
    changed,
  };
}

function clusterMarcRecords(records, { matchBy = 'smart' } = {}) {
  const mode = ALLOWED_MARC_MATCH_BY.includes(matchBy) ? matchBy : 'smart';
  const n = records.length;
  // Disjoint Set Union (Union-Find) guarantees transitive duplicate chains (A<->B on Title, B<->C on ISBN)
  // are always merged into one unified cluster regardless of record order.
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x) => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let curr = x;
    while (parent[curr] !== r) {
      const next = parent[curr];
      parent[curr] = r;
      curr = next;
    }
    return r;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return false;
    // Keep smaller index as canonical root
    if (ra < rb) parent[rb] = ra;
    else parent[ra] = rb;
    return true;
  };

  const seen001 = new Map();
  const seenIsbn = new Map();
  const seenDoi = new Map();
  const seenTitle = new Map();
  const seenBarcode = new Map();

  // Track first matching reason & key per root for UI display
  const edgeMeta = new Map(); // idx -> { reason, key }

  records.forEach((rec, idx) => {
    const keys = extractMarcDedupKeys(rec);
    const recordMatches = [];

    const checkAndRegister = (map, rawKey, reason, displayKey) => {
      if (!rawKey) return;
      if (map.has(rawKey)) {
        const prevIdx = map.get(rawKey);
        recordMatches.push({ prevIdx, reason, key: displayKey });
      } else {
        map.set(rawKey, idx);
      }
    };

    if (mode === '001' && keys.control001) {
      checkAndRegister(seen001, keys.control001.toLowerCase(), 'Control # (001)', keys.control001);
    } else if (mode === '020') {
      for (const isbn of keys.isbns) {
        checkAndRegister(seenIsbn, isbn, 'ISBN (020)', isbn);
      }
    } else if (mode === '024') {
      for (const doi of keys.dois) {
        checkAndRegister(seenDoi, doi, 'DOI (024)', doi);
      }
    } else if (mode === '245') {
      if (keys.titleKey.length >= 6) {
        checkAndRegister(seenTitle, keys.titleKey, 'Title (245)', keys.titleRaw.slice(0, 80));
      }
    } else if (mode === '952p') {
      for (const bar of keys.barcodes952) {
        checkAndRegister(seenBarcode, bar.toLowerCase(), 'Barcode (952$p)', bar);
      }
    } else if (mode === 'smart') {
      for (const isbn of keys.isbns) {
        checkAndRegister(seenIsbn, isbn, 'ISBN (020)', isbn);
      }
      for (const doi of keys.dois) {
        checkAndRegister(seenDoi, doi, 'DOI (024)', doi);
      }
      if (keys.titleKey.length >= 12) {
        checkAndRegister(seenTitle, keys.titleKey, 'Title (245)', keys.titleRaw.slice(0, 80));
      }
    }

    if (recordMatches.length > 0) {
      const primaryMatch = recordMatches[0];
      for (const m of recordMatches) {
        union(m.prevIdx, idx);
      }
      edgeMeta.set(idx, { reason: primaryMatch.reason, key: primaryMatch.key });
    }
  });

  const groupsByRoot = new Map();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    if (!groupsByRoot.has(root)) groupsByRoot.set(root, []);
    groupsByRoot.get(root).push(i);
  }

  const clusterMap = new Map();
  const reasonCounts = {};
  let duplicateCount = 0;

  for (const [root, members] of groupsByRoot.entries()) {
    if (members.length < 2) continue;
    const firstMatchedIdx = members.find((m) => edgeMeta.has(m)) ?? members[1];
    const meta = edgeMeta.get(firstMatchedIdx) || { reason: 'Duplicate', key: '' };
    const extraCopies = members.length - 1;
    duplicateCount += extraCopies;
    // Count reasons per duplicate member accurately
    for (let k = 1; k < members.length; k += 1) {
      const mReason = edgeMeta.get(members[k])?.reason || meta.reason;
      reasonCounts[mReason] = (reasonCounts[mReason] || 0) + 1;
    }
    clusterMap.set(root, {
      reason: meta.reason,
      key: meta.key,
      memberIndices: members,
    });
  }

  return { clusterMap, reasonCounts, duplicateCount };
}

/**
 * Detects grouped duplicate clusters across MARC records with richness badges & recommended keep.
 */
export function detectMarcDuplicates(
  records,
  { matchBy = 'smart', origIndices = null, maxGroups = 250 } = {},
) {
  const { clusterMap, reasonCounts, duplicateCount } = clusterMarcRecords(records, { matchBy });
  const duplicateGroups = [];
  let grpNum = 0;

  for (const [, cluster] of clusterMap.entries()) {
    if (duplicateGroups.length >= maxGroups) break;
    const items = cluster.memberIndices.map((idx) => {
      const rec = records[idx];
      const keys = extractMarcDedupKeys(rec);
      const s = scoreMarcRecord(rec);
      const origIndex = Array.isArray(origIndices) && origIndices[idx] !== undefined ? origIndices[idx] : idx;
      const author = getSubfieldValues(rec?.fields || [], '100', 'a')[0] || '';
      return {
        rowIndex: idx,
        origIndex,
        title: keys.titleRaw.slice(0, 140) || `(Record #${idx + 1})`,
        year: keys.year,
        identifier: keys.isbns[0] || keys.dois[0] || keys.control001 || keys.barcodes952[0] || '',
        authorPreview: author,
        filledFields: s.fieldCount,
        totalFields: s.fieldCount,
        holdingsCount: s.holdingsCount,
        hasAbstract: s.hasAbstract,
        hasCallNo: s.hasCallNo,
        hasSubjects: s.hasSubjects,
        hasDoi: keys.dois.length > 0,
        score: s.score,
        recommended: false,
      };
    });

    let best = items[0];
    for (const it of items) {
      if (it.score > best.score) best = it;
    }
    best.recommended = true;

    duplicateGroups.push({
      groupId: `marc-grp-${grpNum}`,
      reason: cluster.reason,
      key: cluster.key,
      recommendedKeepIndex: best.rowIndex,
      items,
    });
    grpNum += 1;
  }

  return {
    duplicateCount,
    duplicateReasons: reasonCounts,
    duplicateGroups,
    truncatedGroups: clusterMap.size > maxGroups,
  };
}

/**
 * Deduplicates an array of `{ rec, origIdx }` MARC items using configurable
 * `by` ('001' | '020' | '024' | '245' | '952p' | 'smart') and
 * `strategy` ('first' | 'last' | 'richest' | 'merge' | 'merge952').
 */
export function deduplicateMarcItems(items, { by = '001', strategy = 'first' } = {}) {
  const safeBy = ALLOWED_MARC_MATCH_BY.includes(by) ? by : '001';
  const safeStrategy = ALLOWED_MARC_DEDUP_STRATEGIES.includes(strategy) ? strategy : 'first';
  const records = items.map((it) => it.rec);
  const { clusterMap } = clusterMarcRecords(records, { matchBy: safeBy });

  if (clusterMap.size === 0) {
    return { items, duplicatesRemoved: 0, mergedCount: 0, modifiedOrigIndices: [] };
  }

  const dropSet = new Set();
  const replacementByIdx = new Map();
  const modifiedOrigIndices = [];
  let mergedCount = 0;

  for (const [, cluster] of clusterMap.entries()) {
    const members = cluster.memberIndices;
    let keepIdx = members[0];

    if (safeStrategy === 'last') {
      keepIdx = members[members.length - 1];
    } else if (
      safeStrategy === 'richest' ||
      safeStrategy === 'merge' ||
      safeStrategy === 'merge952'
    ) {
      let bestScore = -1;
      for (const idx of members) {
        const s = scoreMarcRecord(records[idx]).score;
        if (s > bestScore) {
          bestScore = s;
          keepIdx = idx;
        }
      }
    }

    if (safeStrategy === 'merge' || safeStrategy === 'merge952') {
      const merged = mergeMarcRecords(
        records[keepIdx],
        members.map((idx) => records[idx]),
        {
          mergeFields: safeStrategy === 'merge',
          mergeHoldings: true,
        },
      );
      if (merged.changed) {
        replacementByIdx.set(keepIdx, { ...items[keepIdx], rec: merged.record });
        modifiedOrigIndices.push(items[keepIdx].origIdx);
        mergedCount += 1;
      }
    }

    for (const idx of members) {
      if (idx !== keepIdx) dropSet.add(idx);
    }
  }

  const nextItems = [];
  for (let i = 0; i < items.length; i += 1) {
    if (dropSet.has(i)) continue;
    nextItems.push(replacementByIdx.has(i) ? replacementByIdx.get(i) : items[i]);
  }

  return {
    items: nextItems,
    duplicatesRemoved: dropSet.size,
    mergedCount,
    modifiedOrigIndices,
  };
}
