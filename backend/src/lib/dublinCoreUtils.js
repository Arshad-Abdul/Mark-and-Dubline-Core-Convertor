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

/**
 * Detects duplicate papers across mapped Dublin Core objects using DOI,
 * Accession ID (Scopus EID / WoS UT), or normalized Title.
 * Returns { duplicates, uniqueIndices } so callers can both report duplicates
 * in preview and optionally strip them on DSpace export.
 */
export function detectDublinCoreDuplicates(mappedRows, { idKey = '', idLabel = 'ID' } = {}) {
  const seenDoi = new Map();
  const seenId = new Map();
  const seenTitle = new Map();
  const duplicates = [];
  const uniqueIndices = [];

  mappedRows.forEach((mapped, idx) => {
    const doi = String(mapped['dc.identifier.doi'] || '').trim().toLowerCase();
    const accId = idKey ? String(mapped[idKey] || '').trim().toLowerCase() : '';
    const titleRaw = String(mapped['dc.title'] || '').trim();
    const titleKey = titleRaw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

    let match = null;
    if (doi && seenDoi.has(doi)) {
      match = { firstIndex: seenDoi.get(doi), reason: 'DOI', key: mapped['dc.identifier.doi'] };
    } else if (accId && seenId.has(accId)) {
      match = { firstIndex: seenId.get(accId), reason: idLabel, key: mapped[idKey] };
    } else if (titleKey.length >= 12 && seenTitle.has(titleKey)) {
      match = { firstIndex: seenTitle.get(titleKey), reason: 'Title', key: titleRaw.slice(0, 80) };
    }

    if (match) {
      duplicates.push({
        rowIndex: idx,
        firstIndex: match.firstIndex,
        reason: match.reason,
        key: match.key,
        title: titleRaw.slice(0, 120) || `(Row ${idx + 1})`,
      });
    } else {
      uniqueIndices.push(idx);
      if (doi) seenDoi.set(doi, idx);
      if (accId) seenId.set(accId, idx);
      if (titleKey.length >= 12) seenTitle.set(titleKey, idx);
    }
  });

  return { duplicates, uniqueIndices };
}
