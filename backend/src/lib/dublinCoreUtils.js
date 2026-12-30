// Shared Dublin Core normalization helpers used by Scopus and Web of Science converters.

export const LANGUAGE_ISO = {
  english: 'en', french: 'fr', german: 'de', spanish: 'es',
  portuguese: 'pt', italian: 'it', dutch: 'nl', russian: 'ru',
  chinese: 'zh', japanese: 'ja', korean: 'ko', arabic: 'ar',
  hindi: 'hi', turkish: 'tr', polish: 'pl', swedish: 'sv',
  danish: 'da', norwegian: 'no', finnish: 'fi', czech: 'cs',
  hungarian: 'hu', greek: 'el', romanian: 'ro', ukrainian: 'uk',
  hebrew: 'he', indonesian: 'id', malay: 'ms', thai: 'th',
  vietnamese: 'vi', persian: 'fa', bengali: 'bn',
};

export function toIso(language) {
  if (!language) return '';
  const clean = String(language).trim().toLowerCase();
  if (/^[a-z]{2,3}$/.test(clean)) return clean;
  return LANGUAGE_ISO[clean] || String(language).trim();
}

export function buildLookup(row) {
  const map = new Map();
  for (const [k, v] of Object.entries(row || {})) {
    map.set(k.trim().toLowerCase(), v == null ? '' : String(v).trim());
  }
  return (...names) => {
    for (const name of names) {
      const val = map.get(name.toLowerCase());
      if (val) return val;
    }
    return '';
  };
}

// DSpace uses || as the multi-value delimiter — ; is treated as literal text.
export function multiJoin(values) {
  const seen = new Set();
  const out = [];
  for (const raw of values) {
    for (const part of String(raw || '').split(';')) {
      const item = part.trim();
      if (!item) continue;
      const key = item.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    }
  }
  return out.join('||');
}

export function formatIssn(value) {
  if (!value) return '';
  const parts = String(value)
    .split(/[;,|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const seen = new Set();
  const formatted = [];

  for (const rawPart of parts) {
    // Strip parenthetical qualifiers like "(print)" or "(electronic)"
    const stripped = rawPart.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    let result = stripped;

    const hyphenMatch = stripped.match(/\b([0-9]{4}-[0-9]{3}[0-9Xx])\b/);
    if (hyphenMatch) {
      result = hyphenMatch[1].toUpperCase();
    } else {
      const clean = stripped.replace(/[^0-9Xx]/g, '').toUpperCase();
      if (clean.length >= 5 && clean.length <= 8) {
        const padded = clean.padStart(8, '0');
        result = `${padded.slice(0, 4)}-${padded.slice(4)}`;
      }
    }

    if (result && !seen.has(result)) {
      seen.add(result);
      formatted.push(result);
    }
  }

  return formatted.join('||');
}

export function normalizeDoi(rawDoi) {
  if (!rawDoi) return '';
  return String(rawDoi)
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim();
}

export function stripLineBreaks(val) {
  return String(val || '').replace(/[\r\n]+/g, ' ');
}

export const ALLOWED_DC_MATCH_BY = ['smart', 'doi', 'id', 'title-year', 'title'];
export const ALLOWED_DC_DEDUP_STRATEGIES = ['richest', 'merge', 'first', 'last'];

const MULTI_VALUE_DC_KEYS = new Set([
  'dc.subject',
  'dc.identifier.issn',
  'dc.identifier.isbn',
  'dc.identifier.uri',
]);

export function normalizeTitleForDedup(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/^(?:the|an|a)\s+/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function scoreDublinCoreRow(mapped) {
  const entries = Object.entries(mapped || {}).filter(
    ([k]) => k !== 'dc.description.provenance',
  );
  let filledFields = 0;
  for (const [, v] of entries) {
    if (String(v || '').trim()) filledFields += 1;
  }
  const hasAbstract = String(mapped?.['dc.description.abstract'] || '').trim().length >= 30;
  const hasDoi = Boolean(String(mapped?.['dc.identifier.doi'] || '').trim());
  const hasSubjects = Boolean(String(mapped?.['dc.subject'] || '').trim());
  const hasAuthors = Boolean(String(mapped?.['dc.contributor.author'] || '').trim());
  const hasIssn = Boolean(String(mapped?.['dc.identifier.issn'] || '').trim());
  const hasPublisher = Boolean(String(mapped?.['dc.publisher'] || '').trim());
  const hasSource = Boolean(String(mapped?.['dc.source'] || '').trim());
  const hasRights = Boolean(String(mapped?.['dc.rights'] || '').trim());

  const score =
    filledFields +
    (hasAbstract ? 4 : 0) +
    (hasDoi ? 3 : 0) +
    (hasSubjects ? 2 : 0) +
    (hasAuthors ? 2 : 0) +
    (hasIssn ? 1 : 0) +
    (hasPublisher ? 1 : 0) +
    (hasSource ? 1 : 0) +
    (hasRights ? 1 : 0);

  return {
    score,
    filledFields,
    totalFields: entries.length,
    hasAbstract,
    hasDoi,
    hasSubjects,
  };
}

function summarizeAuthorsPreview(raw) {
  const parts = String(raw || '')
    .split('||')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  return parts.length === 1 ? parts[0] : `${parts[0]} +${parts.length - 1}`;
}

function normalizeDoiForDedup(raw) {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/[.,;]+$/, '')
    .trim()
    .toLowerCase();
}

function buildClusterInfo(mappedRows, { idKey = '', idLabel = 'ID', matchBy = 'smart' } = {}) {
  const mode = ALLOWED_DC_MATCH_BY.includes(matchBy) ? matchBy : 'smart';
  const seenDoi = new Map();
  const seenId = new Map();
  const seenTitleYear = new Map();
  const seenTitle = new Map();

  // Map primaryIndex -> { reason, key, memberIndices: number[] }
  const clusterMap = new Map();
  const flatDuplicates = [];
  const uniqueFirstIndices = [];
  const reasonCounts = {};

  mappedRows.forEach((mapped, idx) => {
    const doiRaw = String(mapped['dc.identifier.doi'] || '').trim();
    const doi = normalizeDoiForDedup(doiRaw);
    const accRaw = idKey ? String(mapped[idKey] || '').trim() : '';
    const accId = accRaw.toLowerCase();
    const titleRaw = String(mapped['dc.title'] || '').trim();
    const titleKey = normalizeTitleForDedup(titleRaw);
    const year = String(mapped['dc.date.issued'] || '').trim().slice(0, 4);
    const titleYearKey = titleKey.length >= 8 && year ? `${titleKey}::${year}` : '';

    let match = null;
    if ((mode === 'smart' || mode === 'doi') && doi && seenDoi.has(doi)) {
      match = { firstIndex: seenDoi.get(doi), reason: 'DOI', key: doiRaw };
    } else if ((mode === 'smart' || mode === 'id') && accId && seenId.has(accId)) {
      match = { firstIndex: seenId.get(accId), reason: idLabel, key: accRaw };
    } else if (mode === 'title-year' && titleYearKey && seenTitleYear.has(titleYearKey)) {
      match = {
        firstIndex: seenTitleYear.get(titleYearKey),
        reason: 'Title + Year',
        key: `${titleRaw.slice(0, 70)} (${year})`,
      };
    } else if ((mode === 'smart' || mode === 'title') && titleKey.length >= 12 && seenTitle.has(titleKey)) {
      match = { firstIndex: seenTitle.get(titleKey), reason: 'Title', key: titleRaw.slice(0, 80) };
    }

    if (match) {
      reasonCounts[match.reason] = (reasonCounts[match.reason] || 0) + 1;
      flatDuplicates.push({
        rowIndex: idx,
        firstIndex: match.firstIndex,
        reason: match.reason,
        key: match.key,
        title: titleRaw.slice(0, 120) || `(Row ${idx + 1})`,
      });
      if (!clusterMap.has(match.firstIndex)) {
        clusterMap.set(match.firstIndex, {
          reason: match.reason,
          key: match.key,
          memberIndices: [match.firstIndex],
        });
      }
      clusterMap.get(match.firstIndex).memberIndices.push(idx);
    } else {
      uniqueFirstIndices.push(idx);
      if ((mode === 'smart' || mode === 'doi') && doi) seenDoi.set(doi, idx);
      if ((mode === 'smart' || mode === 'id') && accId) seenId.set(accId, idx);
      if (mode === 'title-year' && titleYearKey) seenTitleYear.set(titleYearKey, idx);
      if ((mode === 'smart' || mode === 'title') && titleKey.length >= 12) seenTitle.set(titleKey, idx);
    }
  });

  return { clusterMap, flatDuplicates, uniqueFirstIndices, reasonCounts };
}

/**
 * Detects duplicate papers across mapped Dublin Core objects using configurable matchBy
 * ('smart' | 'doi' | 'id' | 'title-year' | 'title').
 * Returns backward-compatible { duplicates, uniqueIndices } PLUS grouped duplicate clusters
 * (`duplicateGroups`) with per-row completeness scores and `duplicateReasons` totals.
 */
export function detectDublinCoreDuplicates(
  mappedRows,
  { idKey = '', idLabel = 'ID', matchBy = 'smart', maxGroups = 250 } = {},
) {
  const { clusterMap, flatDuplicates, uniqueFirstIndices, reasonCounts } = buildClusterInfo(
    mappedRows,
    { idKey, idLabel, matchBy },
  );

  const duplicateGroups = [];
  let grpNum = 0;
  for (const [, cluster] of clusterMap.entries()) {
    if (duplicateGroups.length >= maxGroups) break;
    const scoredItems = cluster.memberIndices.map((rowIdx) => {
      const m = mappedRows[rowIdx] || {};
      const s = scoreDublinCoreRow(m);
      return {
        rowIndex: rowIdx,
        title: String(m['dc.title'] || '').trim().slice(0, 140) || `(Row ${rowIdx + 1})`,
        year: String(m['dc.date.issued'] || '').trim().slice(0, 4),
        doi: String(m['dc.identifier.doi'] || '').trim(),
        identifier:
          String(m['dc.identifier.doi'] || '').trim() ||
          (idKey ? String(m[idKey] || '').trim() : '') ||
          String(m['dc.identifier.issn'] || '').trim(),
        authorPreview: summarizeAuthorsPreview(m['dc.contributor.author']),
        filledFields: s.filledFields,
        totalFields: s.totalFields,
        hasAbstract: s.hasAbstract,
        hasDoi: s.hasDoi,
        hasSubjects: s.hasSubjects,
        score: s.score,
        recommended: false,
      };
    });

    // Highest completeness score wins; ties preserve earliest row
    let bestItem = scoredItems[0];
    for (const item of scoredItems) {
      if (item.score > bestItem.score) bestItem = item;
    }
    bestItem.recommended = true;

    duplicateGroups.push({
      groupId: `dc-grp-${grpNum}`,
      reason: cluster.reason,
      key: cluster.key,
      recommendedKeepIndex: bestItem.rowIndex,
      items: scoredItems,
    });
    grpNum += 1;
  }

  return {
    duplicates: flatDuplicates,
    uniqueIndices: uniqueFirstIndices,
    duplicateCount: flatDuplicates.length,
    duplicateReasons: reasonCounts,
    duplicateGroups,
    truncatedGroups: clusterMap.size > maxGroups,
  };
}

function mergeDublinCoreCluster(primaryRow, memberRows) {
  const merged = { ...primaryRow };
  for (const other of memberRows) {
    if (!other || other === primaryRow) continue;
    for (const [k, rawVal] of Object.entries(other)) {
      const val = String(rawVal || '').trim();
      if (!val) continue;
      const cur = String(merged[k] || '').trim();
      if (!cur) {
        merged[k] = val;
      } else if (MULTI_VALUE_DC_KEYS.has(k)) {
        // Non-destructively union ||-delimited values
        const existing = cur.split('||').map((s) => s.trim()).filter(Boolean);
        const seen = new Set(existing.map((s) => s.toLowerCase()));
        for (const part of val.split('||').map((s) => s.trim()).filter(Boolean)) {
          if (!seen.has(part.toLowerCase())) {
            seen.add(part.toLowerCase());
            existing.push(part);
          }
        }
        merged[k] = existing.join('||');
      } else if (k === 'dc.description.abstract' && val.length > cur.length + 40) {
        // Keep the substantially fuller abstract when merging
        merged[k] = val;
      }
    }
  }
  return merged;
}

/**
 * Applies smart deduplication to mapped Dublin Core rows using configurable
 * matchBy ('smart' | 'doi' | 'id' | 'title-year' | 'title') and
 * strategy ('richest' | 'merge' | 'first' | 'last').
 */
export function applyDublinCoreDeduplication(
  mappedRows,
  { idKey = '', idLabel = 'ID', matchBy = 'smart', strategy = 'richest' } = {},
) {
  const safeStrategy = ALLOWED_DC_DEDUP_STRATEGIES.includes(strategy) ? strategy : 'richest';
  const { clusterMap } = buildClusterInfo(mappedRows, { idKey, idLabel, matchBy });

  if (clusterMap.size === 0) {
    return {
      rows: mappedRows,
      keptIndices: mappedRows.map((_, i) => i),
      removedCount: 0,
      mergedCount: 0,
    };
  }

  // Map every clustered index to its cluster leader & determine which index survives
  const memberToDrop = new Set();
  const replacementByIdx = new Map();
  let mergedCount = 0;

  for (const [, cluster] of clusterMap.entries()) {
    const members = cluster.memberIndices;
    let keepIdx = members[0];

    if (safeStrategy === 'last') {
      keepIdx = members[members.length - 1];
    } else if (safeStrategy === 'richest' || safeStrategy === 'merge') {
      let bestScore = -1;
      for (const idx of members) {
        const s = scoreDublinCoreRow(mappedRows[idx]).score;
        if (s > bestScore) {
          bestScore = s;
          keepIdx = idx;
        }
      }
    }

    if (safeStrategy === 'merge') {
      const mergedRow = mergeDublinCoreCluster(
        mappedRows[keepIdx],
        members.map((idx) => mappedRows[idx]),
      );
      replacementByIdx.set(keepIdx, mergedRow);
      mergedCount += 1;
    }

    for (const idx of members) {
      if (idx !== keepIdx) memberToDrop.add(idx);
    }
  }

  const rows = [];
  const keptIndices = [];
  for (let i = 0; i < mappedRows.length; i += 1) {
    if (memberToDrop.has(i)) continue;
    rows.push(replacementByIdx.has(i) ? replacementByIdx.get(i) : mappedRows[i]);
    keptIndices.push(i);
  }

  return {
    rows,
    keptIndices,
    removedCount: memberToDrop.size,
    mergedCount,
  };
}
