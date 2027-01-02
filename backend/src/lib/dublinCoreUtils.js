import ExcelJS from 'exceljs';
import { MAX_XLSX_RECORDS } from './httpUtils.js';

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
  const raw = String(language).trim();
  if (!raw) return '';
  const parts = raw
    .split(/[;,|]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const mapped = [];
  const seen = new Set();
  for (const part of parts) {
    const clean = part.toLowerCase();
    const iso = /^[a-z]{2,3}$/.test(clean) ? clean : LANGUAGE_ISO[clean] || part;
    if (iso && !seen.has(iso.toLowerCase())) {
      seen.add(iso.toLowerCase());
      mapped.push(iso);
    }
  }
  return mapped.join('||');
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
  // Split on semicolons, commas, pipes, OR whitespace between multiple ISSNs (e.g. Scopus "12345678 87654321")
  const rawStr = String(value).replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const parts = rawStr
    .split(/[;,|\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const seen = new Set();
  const formatted = [];

  for (const stripped of parts) {
    // Reject non-ISSN label tokens like "Print", "Online", "ISSN:", "eISSN"
    const token = stripped.replace(/^[^0-9]+|[^0-9Xx]+$/g, '');
    if (!token) continue;

    let result = '';
    const hyphenMatch = token.match(/^([0-9]{4}-[0-9]{3}[0-9Xx])$/);
    if (hyphenMatch) {
      result = hyphenMatch[1].toUpperCase();
    } else if (/^[0-9]{4,7}[0-9Xx]$/.test(token)) {
      const padded = token.toUpperCase().padStart(8, '0');
      result = `${padded.slice(0, 4)}-${padded.slice(4)}`;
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
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^(?:the|an|a)\s+/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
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
  const n = mappedRows.length;
  // Disjoint Set Union (Union-Find) guarantees transitive duplicate chains (A<->B on Title, B<->C on DOI)
  // are always merged into one unified cluster regardless of row order.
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
    if (ra === rb) return;
    if (ra < rb) parent[rb] = ra;
    else parent[ra] = rb;
  };

  const seenDoi = new Map();
  const seenId = new Map();
  const seenTitleYear = new Map();
  const seenTitle = new Map();
  const edgeMeta = new Map(); // idx -> { firstIndex, reason, key, title }

  mappedRows.forEach((mapped, idx) => {
    const doiRaw = String(mapped['dc.identifier.doi'] || '').trim();
    const doi = normalizeDoiForDedup(doiRaw);
    const accRaw = idKey ? String(mapped[idKey] || '').trim() : '';
    const accId = accRaw.toLowerCase();
    const titleRaw = String(mapped['dc.title'] || '').trim();
    const titleKey = normalizeTitleForDedup(titleRaw);
    const year = String(mapped['dc.date.issued'] || '').trim().slice(0, 4);
    const titleYearKey = titleKey.length >= 8 && year ? `${titleKey}::${year}` : '';

    const matches = [];
    const check = (map, key, reason, displayKey) => {
      if (!key) return;
      if (map.has(key)) {
        matches.push({ firstIndex: map.get(key), reason, key: displayKey });
      } else {
        map.set(key, idx);
      }
    };

    if (mode === 'smart' || mode === 'doi') check(seenDoi, doi, 'DOI', doiRaw);
    if (mode === 'smart' || mode === 'id') check(seenId, accId, idLabel, accRaw);
    if (mode === 'title-year') {
      check(seenTitleYear, titleYearKey, 'Title + Year', `${titleRaw.slice(0, 70)} (${year})`);
    }
    if ((mode === 'smart' || mode === 'title') && titleKey.length >= 12) {
      check(seenTitle, titleKey, 'Title', titleRaw.slice(0, 80));
    }

    if (matches.length > 0) {
      for (const m of matches) union(m.firstIndex, idx);
      edgeMeta.set(idx, {
        firstIndex: matches[0].firstIndex,
        reason: matches[0].reason,
        key: matches[0].key,
        title: titleRaw.slice(0, 120) || `(Row ${idx + 1})`,
      });
    }
  });

  const groupsByRoot = new Map();
  for (let i = 0; i < n; i += 1) {
    const r = find(i);
    if (!groupsByRoot.has(r)) groupsByRoot.set(r, []);
    groupsByRoot.get(r).push(i);
  }

  const clusterMap = new Map();
  const flatDuplicates = [];
  const uniqueFirstIndices = [];
  const reasonCounts = {};

  for (const [root, members] of groupsByRoot.entries()) {
    uniqueFirstIndices.push(root);
    if (members.length < 2) continue;
    const firstMatched = members.find((m) => edgeMeta.has(m)) ?? members[1];
    const rootMeta = edgeMeta.get(firstMatched) || { reason: 'Duplicate', key: '' };
    for (let k = 1; k < members.length; k += 1) {
      const mIdx = members[k];
      const meta = edgeMeta.get(mIdx) || {
        firstIndex: root,
        reason: rootMeta.reason,
        key: rootMeta.key,
        title: String(mappedRows[mIdx]?.['dc.title'] || '').trim().slice(0, 120) || `(Row ${mIdx + 1})`,
      };
      reasonCounts[meta.reason] = (reasonCounts[meta.reason] || 0) + 1;
      flatDuplicates.push({
        rowIndex: mIdx,
        firstIndex: root,
        reason: meta.reason,
        key: meta.key,
        title: meta.title,
      });
    }
    clusterMap.set(root, {
      reason: rootMeta.reason,
      key: rootMeta.key,
      memberIndices: members,
    });
  }

  uniqueFirstIndices.sort((a, b) => a - b);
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

export function parseJsonSafe(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
}

export function extractYear4(raw) {
  const m = String(raw || '').match(/\b(1[5-9]\d{2}|20\d{2}|2100)\b/);
  return m ? parseInt(m[1], 10) : null;
}

export function matchesYearRange(yearRaw, yearFrom, yearTo) {
  const yFrom =
    yearFrom !== undefined && yearFrom !== null && String(yearFrom).trim() !== ''
      ? parseInt(String(yearFrom).trim(), 10)
      : null;
  const yTo =
    yearTo !== undefined && yearTo !== null && String(yearTo).trim() !== ''
      ? parseInt(String(yearTo).trim(), 10)
      : null;
  if ((yFrom === null || Number.isNaN(yFrom)) && (yTo === null || Number.isNaN(yTo))) {
    return true;
  }
  const yr = extractYear4(yearRaw);
  if (yr === null) return false;
  if (yFrom !== null && !Number.isNaN(yFrom) && yr < yFrom) return false;
  if (yTo !== null && !Number.isNaN(yTo) && yr > yTo) return false;
  return true;
}

/**
 * Validates a full Dublin Core grid (header + rows) for common DSpace import errors
 * and metadata quality gaps (missing title/author/DOI/abstract, invalid year, oversized >32K,
 * and CrossRef retracted papers).
 */
export function validateDublinCoreGrid(
  header,
  rows,
  { deletedIndices = null, retractedIndices = null, maxIssues = 250 } = {},
) {
  const parsedDel = parseJsonSafe(deletedIndices, []);
  const deletedSet =
    deletedIndices instanceof Set
      ? deletedIndices
      : new Set(Array.isArray(parsedDel) ? parsedDel.map(Number) : []);
  const parsedRet = parseJsonSafe(retractedIndices, []);
  const retractedSet =
    retractedIndices instanceof Set
      ? retractedIndices
      : new Set(Array.isArray(parsedRet) ? parsedRet.map(Number) : []);

  const idxTitle = header.indexOf('dc.title');
  const idxAuthor = header.indexOf('dc.contributor.author');
  const idxYear = header.indexOf('dc.date.issued');
  const idxDoi = header.indexOf('dc.identifier.doi');
  const idxAbs = header.indexOf('dc.description.abstract');
  const idxRetract = header.indexOf('retraction_status');

  const summary = {
    totalActive: 0,
    cleanRows: 0,
    missingTitle: 0,
    missingAuthor: 0,
    invalidYear: 0,
    missingDoi: 0,
    missingAbstract: 0,
    oversizedField: 0,
    retracted: 0,
    totalIssues: 0,
  };

  const errorIssues = [];
  const warningIssues = [];
  const infoIssues = [];
  const flaggedByKindSets = {
    all: new Set(),
    missingTitle: new Set(),
    missingAuthor: new Set(),
    invalidYear: new Set(),
    missingDoi: new Set(),
    missingAbstract: new Set(),
    oversizedField: new Set(),
    retracted: new Set(),
  };
  const pushIssue = (rowIndex, kind, severity, field, message, titlePreview) => {
    summary.totalIssues += 1;
    flaggedByKindSets.all.add(rowIndex);
    if (flaggedByKindSets[kind]) flaggedByKindSets[kind].add(rowIndex);
    const bucket =
      severity === 'error' ? errorIssues : severity === 'warning' ? warningIssues : infoIssues;
    if (bucket.length < maxIssues) {
      bucket.push({
        rowIndex,
        kind,
        severity,
        field,
        message,
        title: titlePreview,
      });
    }
  };

  for (let i = 0; i < rows.length; i += 1) {
    if (deletedSet.has(i)) continue;
    summary.totalActive += 1;
    const row = rows[i] || [];
    const title = idxTitle >= 0 ? String(row[idxTitle] || '').trim() : '';
    const titlePreview = title.slice(0, 120) || `(Row #${i + 1})`;
    let hasIssue = false;

    if (idxTitle >= 0 && !title) {
      summary.missingTitle += 1;
      hasIssue = true;
      pushIssue(i, 'missingTitle', 'error', 'dc.title', 'Missing title (required by DSpace).', titlePreview);
    }

    if (idxAuthor >= 0 && !String(row[idxAuthor] || '').trim()) {
      summary.missingAuthor += 1;
      hasIssue = true;
      pushIssue(i, 'missingAuthor', 'warning', 'dc.contributor.author', 'Missing author(s).', titlePreview);
    }

    if (idxYear >= 0) {
      const rawYear = String(row[idxYear] || '').trim();
      if (!rawYear || extractYear4(rawYear) === null) {
        summary.invalidYear += 1;
        hasIssue = true;
        pushIssue(
          i,
          'invalidYear',
          'warning',
          'dc.date.issued',
          rawYear ? `Invalid publication year "${rawYear.slice(0, 30)}".` : 'Missing publication year.',
          titlePreview,
        );
      }
    }

    if (idxDoi >= 0 && !String(row[idxDoi] || '').trim()) {
      summary.missingDoi += 1;
      hasIssue = true;
      pushIssue(i, 'missingDoi', 'info', 'dc.identifier.doi', 'Missing DOI.', titlePreview);
    }

    if (idxAbs >= 0 && String(row[idxAbs] || '').trim().length < 30) {
      summary.missingAbstract += 1;
      hasIssue = true;
      pushIssue(
        i,
        'missingAbstract',
        'info',
        'dc.description.abstract',
        'Missing or very short abstract (< 30 chars).',
        titlePreview,
      );
    }

    const isRetracted =
      retractedSet.has(i) ||
      (idxRetract >= 0 && /retract/i.test(String(row[idxRetract] || '')));
    if (isRetracted) {
      summary.retracted += 1;
      hasIssue = true;
      pushIssue(
        i,
        'retracted',
        'error',
        'retraction_status',
        'Flagged as Retracted by CrossRef — verify or delete before DSpace upload.',
        titlePreview,
      );
    }

    for (let c = 0; c < header.length; c += 1) {
      const val = String(row[c] ?? '');
      if (val.length > 32767) {
        summary.oversizedField += 1;
        hasIssue = true;
        pushIssue(
          i,
          'oversizedField',
          'error',
          header[c],
          `Cell length (${val.length.toLocaleString()} chars) exceeds Excel's 32,767-char cell limit.`,
          titlePreview,
        );
        break;
      }
    }

    if (!hasIssue) summary.cleanRows += 1;
  }

  // Prioritize critical errors (retracted, missingTitle, oversizedField) ahead of warnings & info notices
  const issues = [...errorIssues, ...warningIssues, ...infoIssues].slice(0, maxIssues);
  const flaggedByKind = {};
  for (const [k, set] of Object.entries(flaggedByKindSets)) {
    flaggedByKind[k] = Array.from(set);
  }

  return {
    summary,
    issues,
    flaggedByKind,
    truncated: summary.totalIssues > maxIssues,
  };
}

/**
 * Applies user-driven grid edits, bulk column fills, custom constant columns,
 * column selection, deleted-row filtering, and optional search/year subset filtering
 * identically across Preview, CSV/XLSX Export, Enriched Export, and MARC21 handoff.
 */
export function applyDublinCoreUserTransforms(
  baseHeader,
  baseRows,
  {
    collectionHandle,
    customColumns = null,
    bulkFill = null,
    cellEdits = null,
    includeColumns = null,
    deletedIndices = null,
    searchQuery = '',
    yearFrom = '',
    yearTo = '',
    filterRows = false,
    applyColumnFilter = false,
  } = {},
) {
  let header = [...baseHeader];
  let rows = baseRows.map((r) => [...r]);

  // 1. Ensure collection handle is synced if provided explicitly
  if (collectionHandle !== undefined) {
    const colIdx = header.indexOf('collection');
    if (colIdx >= 0) {
      const cleanHandle = String(collectionHandle || '').trim();
      for (const r of rows) r[colIdx] = cleanHandle;
    }
  }

  // 2. Append custom constant columns (e.g. dc.contributor.department = CSE)
  // Guard reserved columns ('id', 'collection') and match existing columns case-insensitively to prevent preview/export drift
  const parsedCustom = parseJsonSafe(customColumns, []);
  if (Array.isArray(parsedCustom) && parsedCustom.length > 0) {
    for (const item of parsedCustom) {
      const colName = String(item?.name || '').trim();
      if (!colName || !/^[a-zA-Z0-9_.-]{1,80}$/.test(colName)) continue;
      const lower = colName.toLowerCase();
      if (lower === 'id' || lower === 'collection') continue;
      const val = stripLineBreaks(item?.value ?? '');
      let colIdx = header.findIndex((h) => h.toLowerCase() === lower);
      if (colIdx === -1) {
        header.push(colName);
        colIdx = header.length - 1;
        for (const r of rows) r.push(val);
      } else {
        for (const r of rows) r[colIdx] = val;
      }
    }
  }

  // 3. Apply bulk column fill ({ [colName]: { value, onlyIfEmpty } })
  const parsedBulk = parseJsonSafe(bulkFill, {});
  if (parsedBulk && typeof parsedBulk === 'object' && !Array.isArray(parsedBulk)) {
    for (const [colName, spec] of Object.entries(parsedBulk)) {
      const colIdx = header.indexOf(colName);
      if (colIdx < 0) continue;
      const fillVal = stripLineBreaks(typeof spec === 'string' ? spec : spec?.value ?? '');
      const onlyIfEmpty = typeof spec === 'object' && spec !== null ? Boolean(spec.onlyIfEmpty) : false;
      for (const r of rows) {
        const cur = String(r[colIdx] ?? '').trim();
        if (!onlyIfEmpty || !cur) {
          r[colIdx] = fillVal;
        }
      }
    }
  }

  // 4. Apply inline cell edits ({ [rowIdx]: { [colName]: value } })
  const parsedEdits = parseJsonSafe(cellEdits, {});
  if (parsedEdits && typeof parsedEdits === 'object' && !Array.isArray(parsedEdits)) {
    for (const [rowKey, colMap] of Object.entries(parsedEdits)) {
      const rIdx = parseInt(rowKey, 10);
      if (!Number.isInteger(rIdx) || rIdx < 0 || rIdx >= rows.length) continue;
      if (!colMap || typeof colMap !== 'object') continue;
      for (const [colName, newVal] of Object.entries(colMap)) {
        const colIdx = header.indexOf(colName);
        if (colIdx >= 0) {
          rows[rIdx][colIdx] = stripLineBreaks(newVal ?? '');
        }
      }
    }
  }

  const allHeader = [...header];
  const allRows = rows;

  // 5. Filter rows (deleted + optional searchQuery + yearFrom/yearTo)
  const parsedDel = parseJsonSafe(deletedIndices, []);
  const deletedSet =
    deletedIndices instanceof Set
      ? deletedIndices
      : new Set(Array.isArray(parsedDel) ? parsedDel.map(Number) : []);

  const q = String(searchQuery || '').trim().toLowerCase();
  const yearIdx = header.indexOf('dc.date.issued');
  const idColIdx = header[0] === 'id' ? 0 : -1;
  const hasYearFilter =
    Boolean(String(yearFrom || '').trim()) || Boolean(String(yearTo || '').trim());

  let keptIndices = rows.map((_, idx) => idx);
  if (filterRows) {
    keptIndices = keptIndices.filter((idx) => {
      if (deletedSet.has(idx)) return false;
      const r = rows[idx];
      if (hasYearFilter && yearIdx >= 0 && !matchesYearRange(r[yearIdx], yearFrom, yearTo)) {
        return false;
      }
      if (q) {
        const matched = r.some((cell, cIdx) => cIdx !== idColIdx && String(cell ?? '').toLowerCase().includes(q));
        if (!matched) return false;
      }
      return true;
    });
  }

  let outRows = keptIndices.map((idx) => rows[idx]);

  // 6. Optional output column selection & custom column order (preserves exact order of includeColumns)
  const parsedInclude = parseJsonSafe(includeColumns, null);
  if (applyColumnFilter && Array.isArray(parsedInclude) && parsedInclude.length > 0) {
    const headerIdx = new Map(header.map((col, idx) => [col, idx]));
    const seenIdx = new Set();
    const keepColIndices = [];
    for (const rawCol of parsedInclude) {
      const idx = headerIdx.get(String(rawCol));
      if (idx !== undefined && !seenIdx.has(idx)) {
        seenIdx.add(idx);
        keepColIndices.push(idx);
      }
    }
    if (keepColIndices.length > 0) {
      header = keepColIndices.map((idx) => header[idx]);
      outRows = outRows.map((r) => keepColIndices.map((idx) => r[idx] ?? ''));
    }
  }

  return {
    allHeader,
    allRows,
    header,
    rows: outRows,
    rowIndices: keptIndices,
  };
}

/**
 * Generates a formatted, text-safe Excel (.xlsx) workbook from Dublin Core rows
 * so DOIs, ISSNs, ISBNs, and years never turn into scientific notation or dates in Excel.
 */
export async function buildDublinCoreXlsxBuffer(header, rows, sheetName = 'Dublin Core') {
  if (rows.length > MAX_XLSX_RECORDS) {
    const err = new Error(
      `Excel (.xlsx) export is limited to ${MAX_XLSX_RECORDS.toLocaleString()} records on this server (file has ${rows.length.toLocaleString()}). Export as CSV for larger datasets.`,
    );
    err.status = 413;
    throw err;
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MARC Workbench';
  workbook.created = new Date();
  const safeName =
    String(sheetName || 'Dublin Core')
      .replace(/[*?:\\/[\]]/g, '')
      .slice(0, 31) || 'Dublin Core';
  const sheet = workbook.addWorksheet(safeName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headerRow = sheet.addRow(header);
  headerRow.font = { bold: true, color: { argb: 'FF0F4C81' }, size: 10 };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEEF4FA' },
  };
  headerRow.alignment = { vertical: 'middle' };

  const colWidths = header.map((h) => Math.max(12, Math.min(48, String(h).length + 3)));

  for (const r of rows) {
    const safeCells = header.map((_, cIdx) => {
      const s = String(r[cIdx] ?? '');
      const clipped = s.length > 32760 ? `${s.slice(0, 32757)}...` : s;
      if (clipped.length + 2 > colWidths[cIdx]) {
        colWidths[cIdx] = Math.min(52, clipped.length + 2);
      }
      return clipped;
    });
    const xlRow = sheet.addRow(safeCells);
    xlRow.eachCell({ includeEmpty: false }, (cell) => {
      cell.numFmt = '@';
    });
  }

  sheet.columns = header.map((_, idx) => ({ width: colWidths[idx] }));
  const buf = await workbook.xlsx.writeBuffer();
  return Buffer.from(buf);
}
