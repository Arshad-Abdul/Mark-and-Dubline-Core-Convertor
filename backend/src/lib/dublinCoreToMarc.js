import { applyMarcOperations } from './marcOperations.js';
import { writeMarcMnemonic } from './marcMnemonic.js';

/**
 * Parses an optional JSON array or JS array/Set of 0-based deleted row indices.
 */
export function parseDeletedIndices(raw) {
  if (!raw) return new Set();
  let arr = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return new Set();
    try {
      arr = JSON.parse(trimmed);
    } catch {
      return new Set();
    }
  }
  if (arr instanceof Set) arr = [...arr];
  if (!Array.isArray(arr)) return new Set();
  const out = new Set();
  for (const item of arr) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 0) out.add(n);
  }
  return out;
}

/**
 * Safely parses optional enrichedHeader and patches JSON from multipart FormData.
 */
export function parseEnrichedOverlay(rawHeader, rawPatches) {
  let enrichedHeader = [];
  if (rawHeader) {
    try {
      const parsed = typeof rawHeader === 'string' ? JSON.parse(rawHeader) : rawHeader;
      if (Array.isArray(parsed)) {
        enrichedHeader = parsed.map((h) => String(h));
      }
    } catch {
      enrichedHeader = [];
    }
  }

  let patches = {};
  if (rawPatches) {
    try {
      const parsed = typeof rawPatches === 'string' ? JSON.parse(rawPatches) : rawPatches;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        patches = parsed;
      }
    } catch {
      patches = {};
    }
  }

  return { enrichedHeader, patches };
}

/**
 * Applies accumulated enrichment patches and optional deletedIndices onto a base Dublin Core grid.
 */
export function applyEnrichedPatchesToGrid(
  baseHeader,
  baseRows,
  { enrichedHeader = [], patches = {}, collectionHandle = '', deletedIndices = null } = {},
) {
  const finalHeader =
    Array.isArray(enrichedHeader) && enrichedHeader.length >= baseHeader.length
      ? enrichedHeader.map((h) => String(h))
      : [...baseHeader];
  const colIndexMap = baseHeader.map((h) => finalHeader.indexOf(h));
  const collectionColIdx = finalHeader.indexOf('collection');
  const deletedSet = parseDeletedIndices(deletedIndices);

  const mergedRows = [];
  for (let rowIdx = 0; rowIdx < baseRows.length; rowIdx += 1) {
    if (deletedSet.has(rowIdx)) continue;
    const baseRow = baseRows[rowIdx];
    const patchRow = patches[String(rowIdx)];
    if (Array.isArray(patchRow)) {
      const out = patchRow.map((v) => String(v ?? ''));
      while (out.length < finalHeader.length) out.push('');
      const sized = out.slice(0, finalHeader.length);
      if (collectionColIdx >= 0) {
        sized[collectionColIdx] = String(collectionHandle || '').trim();
      }
      mergedRows.push(sized);
    } else {
      const out = new Array(finalHeader.length).fill('');
      for (let i = 0; i < baseRow.length; i += 1) {
        const targetIdx = colIndexMap[i];
        if (targetIdx >= 0) out[targetIdx] = String(baseRow[i] ?? '');
      }
      if (collectionColIdx >= 0) {
        out[collectionColIdx] = String(collectionHandle || '').trim();
      }
      mergedRows.push(out);
    }
  }

  if (mergedRows.length === 0) {
    const err = new Error(
      'No records remain to export (all records were deleted). Restore at least one record before exporting.',
    );
    err.status = 400;
    throw err;
  }

  return { header: finalHeader, rows: mergedRows };
}

function splitMulti(val) {
  return String(val || '')
    .split('||')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Converts a DSpace Dublin Core grid (Scopus, WoS, or BibTeX/RIS — raw or enriched)
 * into clean, Koha/RDA-ready canonical MARC21 records so users can edit them in MARC21 Workbench.
 */
export function dublinCoreGridToMarcRecords(header, rows) {
  const idxOf = (col) => header.indexOf(col);
  const getVal = (row, col) => {
    const idx = idxOf(col);
    return idx >= 0 ? String(row[idx] ?? '').trim() : '';
  };

  const rawRecords = rows.map((row) => {
    const fields = [];
    const controlId =
      getVal(row, 'dc.identifier.scopus') ||
      getVal(row, 'dc.identifier.wos') ||
      getVal(row, 'dc.identifier.other');
    if (controlId) {
      fields.push({ tag: '001', value: controlId });
    }

    for (const isbn of splitMulti(getVal(row, 'dc.identifier.isbn'))) {
      fields.push({ tag: '020', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: isbn }] });
    }

    for (const issn of splitMulti(getVal(row, 'dc.identifier.issn'))) {
      fields.push({ tag: '022', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: issn }] });
    }

    const doi = getVal(row, 'dc.identifier.doi').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').trim();
    if (doi) {
      fields.push({
        tag: '024',
        ind1: '7',
        ind2: ' ',
        subfields: [
          { code: 'a', value: doi },
          { code: '2', value: 'doi' },
        ],
      });
    }

    const lang = getVal(row, 'dc.language.iso');
    if (lang) {
      fields.push({ tag: '041', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: lang }] });
    }

    const authors = splitMulti(getVal(row, 'dc.contributor.author'));
    if (authors.length > 0) {
      fields.push({
        tag: '100',
        ind1: '1',
        ind2: ' ',
        subfields: [
          { code: 'a', value: authors[0] },
          { code: 'e', value: 'author.' },
        ],
      });
      for (const co of authors.slice(1)) {
        fields.push({
          tag: '700',
          ind1: '1',
          ind2: ' ',
          subfields: [
            { code: 'a', value: co },
            { code: 'e', value: 'author.' },
          ],
        });
      }
    }

    const title = getVal(row, 'dc.title');
    if (title) {
      fields.push({
        tag: '245',
        ind1: authors.length > 0 ? '1' : '0',
        ind2: '0',
        subfields: [{ code: 'a', value: title }],
      });
    }

    const publisher = getVal(row, 'dc.publisher');
    const year = getVal(row, 'dc.date.issued');
    if (publisher || year) {
      const sfs = [];
      if (publisher) sfs.push({ code: 'b', value: year ? `${publisher},` : publisher });
      if (year) sfs.push({ code: 'c', value: `${year}.` });
      fields.push({ tag: '264', ind1: ' ', ind2: '1', subfields: sfs });
    }

    const rights = getVal(row, 'dc.rights');
    if (rights) {
      fields.push({ tag: '506', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: rights }] });
    }

    const abstract = getVal(row, 'dc.description.abstract');
    if (abstract) {
      fields.push({ tag: '520', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: abstract }] });
    }

    const rightsUri = getVal(row, 'dc.rights.uri');
    if (rightsUri) {
      fields.push({ tag: '540', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: rightsUri }] });
    }

    const funding = getVal(row, 'dc.description.sponsorship');
    if (funding) {
      fields.push({ tag: '536', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: funding }] });
    }

    for (const subj of splitMulti(getVal(row, 'dc.subject'))) {
      fields.push({ tag: '650', ind1: ' ', ind2: '0', subfields: [{ code: 'a', value: subj }] });
    }

    const docType = getVal(row, 'dc.type');
    if (docType) {
      fields.push({ tag: '655', ind1: ' ', ind2: '7', subfields: [{ code: 'a', value: docType }] });
    }

    const source = getVal(row, 'dc.source') || getVal(row, 'dc.relation.ispartof');
    if (source) {
      fields.push({ tag: '773', ind1: '0', ind2: ' ', subfields: [{ code: 't', value: source }] });
    }

    const seenUrls = new Set();
    const pushUrl = (url, note = '') => {
      const clean = String(url || '').trim();
      if (!clean || seenUrls.has(clean)) return;
      seenUrls.add(clean);
      const sfs = [{ code: 'u', value: clean }];
      if (note) sfs.push({ code: 'z', value: note });
      fields.push({ tag: '856', ind1: '4', ind2: '0', subfields: sfs });
    };

    const oaPdf = getVal(row, 'oa_pdf_url');
    if (oaPdf) pushUrl(oaPdf, 'Open Access PDF');
    for (const uri of splitMulti(getVal(row, 'dc.identifier.uri'))) {
      pushUrl(uri);
    }
    if (doi) pushUrl(`https://doi.org/${doi}`, 'Publisher DOI link');

    fields.sort((a, b) => {
      const na = parseInt(a.tag, 10);
      const nb = parseInt(b.tag, 10);
      return (Number.isNaN(na) ? 999 : na) - (Number.isNaN(nb) ? 999 : nb);
    });
    return { leader: '00000nam a2200000 i 4500', fields };
  });

  if (rawRecords.length === 0) return [];
  return applyMarcOperations(rawRecords, [
    { type: 'normalizeLeader' },
    { type: 'generate008' },
    { type: 'fixIndicators' },
    { type: 'generateRda' },
  ]).records;
}

/**
 * Formats a page of canonical MARC records into individual preview cards (with true 0-based index)
 * so UI views can render per-record checkboxes and Delete/Restore buttons cleanly.
 */
export function summarizeMarcRecordsForPreview(records, rowIndices = null) {
  return records.map((rec, idx) => {
    const fields = rec.fields || [];
    const getSf = (tag, code) =>
      fields.find((f) => f.tag === tag)?.subfields?.find((s) => s.code === code)?.value?.trim() || '';
    const title = getSf('245', 'a') || '(Untitled record)';
    const identifier = getSf('020', 'a') || getSf('024', 'a') || getSf('022', 'a') || '';
    const trueIndex =
      Array.isArray(rowIndices) && Number.isInteger(rowIndices[idx]) ? rowIndices[idx] : idx;
    return {
      index: trueIndex,
      title,
      identifier,
      mrk: writeMarcMnemonic([rec]).trimEnd(),
    };
  });
}
