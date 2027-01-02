import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CopyPlus,
  GripVertical,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { fetchBookCoverApi, searchAuthorityApi } from '../api';
import type { AuthoritySuggestion } from '../api';
import { arrayMove, copyToClipboard, generateId, REORDER_MIME } from '../utils';
import { MARC_CONTROL_TAGS, renderMarcLine } from '../utils/marcHighlight';
import { getMarcTagLabel } from '../constants/marcTags';
import {
  applyLeaderMaterialPreset,
  LDR_BIB_LEVEL_OPTIONS,
  LDR_CATALOGING_FORM_OPTIONS,
  LDR_ENCODING_LEVEL_OPTIONS,
  LDR_ENCODING_OPTIONS,
  LDR_MATERIAL_PRESETS,
  LDR_RECORD_STATUS_OPTIONS,
  LDR_TYPE_OPTIONS,
  parseLeaderFields,
  patchLeaderPosition,
} from '../constants/marcLeader';
import {
  autoBuild008FromRecordFields,
  MARC_008_CONFERENCE_OPTIONS,
  MARC_008_FORM_OPTIONS,
  MARC_008_LITERARY_FORM_OPTIONS,
  MARC_008_NATURE_OPTIONS,
  MARC_008_PUB_STATUS_OPTIONS,
  MARC_008_SOURCE_OPTIONS,
  MARC_COUNTRY_OPTIONS,
  MARC_LANGUAGE_OPTIONS,
  parse008Fields,
  patch008Range,
} from '../constants/marc008';
import HoverTip from './HoverTip';

interface MarcBreakerViewProps {
  recordIndex: number;
  mrkText: string;
  isManuallyEdited: boolean;
  isActive?: boolean;
  onSaveEdit: (recordIndex: number, nextMrk: string) => void;
  onRevertEdit: (recordIndex: number) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onEnrichRecord?: () => void;
  isEnriching?: boolean;
  onDeleteRecord?: () => void;
  onApplyLeaderToAll?: (leader: string) => void;
  onApply008ToAll?: (val008: string) => void;
}

interface EditableSubfield {
  id: string;
  code: string;
  value: string;
}

interface EditableField {
  id: string;
  tag: string;
  isControl: boolean;
  value: string;
  ind1: string;
  ind2: string;
  subfields: EditableSubfield[];
}

interface ParsedRecord {
  leader: string;
  fields: EditableField[];
}

const CONTROL_TAGS = MARC_CONTROL_TAGS;

function unescapeDollar(val: string): string {
  return val.replace(/\{dollar\}/g, '$');
}

function escapeDollar(val: string): string {
  return val.replace(/\$/g, '{dollar}');
}

function parseSubfieldsFromContent(rest: string): EditableSubfield[] {
  const result: EditableSubfield[] = [];
  let current: EditableSubfield | null = null;

  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    const next = rest[i + 1];
    // Preserve currency literals like `$c$49.99` / `$c$5`, while NEVER swallowing empty-to-next subfields (`$a$eauthor.`)
    const isCurrencyLiteral =
      current &&
      current.value.length === 0 &&
      next !== undefined &&
      /[0-9]/.test(next) &&
      (current.code === 'c' || /^[0-9.,]/.test(rest[i + 2] || ''));
    const isStart =
      ch === '$' &&
      next !== undefined &&
      /[0-9A-Za-z]/.test(next) &&
      !isCurrencyLiteral;

    if (isStart) {
      if (current) {
        current.value = unescapeDollar(current.value);
        result.push(current);
      }
      current = { id: generateId(), code: next, value: '' };
      i += 1;
    } else if (current) {
      current.value += ch;
    }
  }
  if (current) {
    current.value = unescapeDollar(current.value);
    result.push(current);
  }
  return result;
}

function parseMrkToStructured(mrkText: string): ParsedRecord {
  let leader = '';
  const fields: EditableField[] = [];
  const lines = (mrkText || '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;
    const match = line.match(/^=(\S{3})(?:\s\s?(.*))?$/);
    if (!match) continue;
    const tag = match[1];
    const content = match[2] ?? '';

    if (tag === 'LDR') {
      leader = content;
      continue;
    }

    if (CONTROL_TAGS.has(tag)) {
      fields.push({
        id: generateId(),
        tag,
        isControl: true,
        value: content,
        ind1: '\\',
        ind2: '\\',
        subfields: [],
      });
    } else {
      const ind1 = content[0] === ' ' || !content[0] ? '\\' : content[0];
      const ind2 = content[1] === ' ' || !content[1] ? '\\' : content[1];
      const subfields = parseSubfieldsFromContent(content.slice(2));
      fields.push({
        id: generateId(),
        tag,
        isControl: false,
        value: '',
        ind1,
        ind2,
        subfields: subfields.length > 0 ? subfields : [{ id: generateId(), code: 'a', value: '' }],
      });
    }
  }

  return { leader, fields };
}

function serializeStructuredToMrk(rec: ParsedRecord): string {
  const lines = [`=LDR  ${rec.leader}`];
  for (const f of rec.fields) {
    const cleanTag = (f.tag || '999').trim().padStart(3, '0').slice(0, 3);
    if (CONTROL_TAGS.has(cleanTag) || f.isControl) {
      lines.push(`=${cleanTag}  ${f.value}`);
    } else {
      const i1 = !f.ind1 || f.ind1 === ' ' ? '\\' : f.ind1[0];
      const i2 = !f.ind2 || f.ind2 === ' ' ? '\\' : f.ind2[0];
      const sfs = f.subfields
        .filter((sf) => sf.code && /^[0-9A-Za-z]$/.test(sf.code))
        .map((sf) => `$${sf.code}${escapeDollar(sf.value)}`)
        .join('');
      lines.push(`=${cleanTag}  ${i1}${i2}${sfs}`);
    }
  }
  return lines.join('\n');
}

export default function MarcBreakerView({
  recordIndex,
  mrkText,
  isManuallyEdited,
  isActive = true,
  onSaveEdit,
  onRevertEdit,
  onDirtyChange,
  onEnrichRecord,
  isEnriching = false,
  onDeleteRecord,
  onApplyLeaderToAll,
  onApply008ToAll,
}: MarcBreakerViewProps) {
  const [editorMode, setEditorMode] = useState<'structured' | 'raw'>('structured');
  const [structured, setStructured] = useState<ParsedRecord>(() => parseMrkToStructured(mrkText));
  const [syncedMrk, setSyncedMrk] = useState(mrkText);
  const [structuredDirty, setStructuredDirty] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [expandedFieldId, setExpandedFieldId] = useState<string | null>(null);

  const [rawEditing, setRawEditing] = useState(false);
  const [rawDraft, setRawDraft] = useState(mrkText);
  const [copied, setCopied] = useState(false);

  // Sync smoothly when parent updates mrkText (Save, Revert, Enrich, Batch Op) WITHOUT unmounting editorMode/helpers/scroll
  if (mrkText !== syncedMrk) {
    setSyncedMrk(mrkText);
    setStructured(parseMrkToStructured(mrkText));
    setRawDraft(mrkText);
    setStructuredDirty(false);
    setRawEditing(false);
    setValidationError(null);
  }

  const isDirty = structuredDirty || (rawEditing && rawDraft !== mrkText);

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isDirty, onDirtyChange]);

  // Compute occurrence count & index for each field tag (e.g. 100 #1, 100 #2, 700 #1, 700 #2)
  const occurrenceMeta = useMemo(() => {
    const totals = new Map<string, number>();
    for (const f of structured.fields) {
      totals.set(f.tag, (totals.get(f.tag) || 0) + 1);
    }
    const seen = new Map<string, number>();
    return structured.fields.map((f) => {
      const idx = (seen.get(f.tag) || 0) + 1;
      seen.set(f.tag, idx);
      return { occ: idx, total: totals.get(f.tag) || 1 };
    });
  }, [structured.fields]);

  // Extract first ISBN from 020$a for optional OpenLibrary Book Cover thumbnail
  const recordIsbn = useMemo(() => {
    for (const f of structured.fields) {
      if (f.tag !== '020' || f.isControl) continue;
      const val = f.subfields.find((s) => s.code === 'a')?.value || '';
      const m = val.match(/(97[89][\d-]{10,14}|\d[\d-]{8,12}[\dXx])/);
      if (m) return m[1].replace(/[^0-9Xx]/g, '').toUpperCase();
    }
    return '';
  }, [structured.fields]);

  const [showCover, setShowCover] = useState(true);
  const [coverResult, setCoverResult] = useState<{
    isbn: string;
    url: string;
    source: string;
  } | null>(null);
  const [loadedCoverUrl, setLoadedCoverUrl] = useState('');

  useEffect(() => {
    if (!recordIsbn) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchBookCoverApi(recordIsbn, controller.signal).then((res) => {
        if (!controller.signal.aborted && res.found && res.url) {
          setCoverResult({ isbn: recordIsbn, url: res.url, source: res.source });
        }
      });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [recordIsbn]);

  const activeCover = coverResult && coverResult.isbn === recordIsbn ? coverResult : null;
  const coverVisible = Boolean(activeCover && loadedCoverUrl === activeCover.url);

  // Inline Authority & Linked Data Lookup (LCNAF/LCSH + VIAF + OCLC FAST + Wikidata)
  const [authFieldId, setAuthFieldId] = useState<string | null>(null);
  const [authKind, setAuthKind] = useState<'author' | 'subject' | 'wikidata'>('subject');
  const [authQuery, setAuthQuery] = useState('');
  const [authResults, setAuthResults] = useState<AuthoritySuggestion[]>([]);
  const [authLoading, setAuthLoading] = useState(false);
  const authAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      authAbortRef.current?.abort();
    };
  }, []);

  const runAuthoritySearch = useCallback(
    async (queryText: string, kind: 'author' | 'subject' | 'wikidata') => {
      authAbortRef.current?.abort();
      if (queryText.trim().length < 2) {
        setAuthResults([]);
        return;
      }
      const controller = new AbortController();
      authAbortRef.current = controller;
      setAuthLoading(true);
      try {
        const hits = await searchAuthorityApi(queryText.trim(), kind, controller.signal);
        if (!controller.signal.aborted) setAuthResults(hits);
      } catch {
        if (!controller.signal.aborted) setAuthResults([]);
      } finally {
        if (!controller.signal.aborted) setAuthLoading(false);
      }
    },
    [],
  );

  const openAuthorityForField = (field: EditableField) => {
    if (authFieldId === field.id) {
      setAuthFieldId(null);
      return;
    }
    const kind: 'author' | 'subject' = field.tag === '100' || field.tag === '700' ? 'author' : 'subject';
    const initialQ = (field.subfields.find((s) => s.code === 'a')?.value || '')
      .replace(/[,.;:/\s]+$/, '')
      .trim();
    setAuthFieldId(field.id);
    setAuthKind(kind);
    setAuthQuery(initialQ);
    setAuthResults([]);
    if (initialQ.length >= 2) {
      runAuthoritySearch(initialQ, kind);
    }
  };

  const applyAuthoritySuggestion = (fieldId: string, hit: AuthoritySuggestion) => {
    mutateStructured((prev) => ({
      ...prev,
      fields: prev.fields.map((f) => {
        if (f.id !== fieldId) return f;
        const nextSfs = f.subfields.map((s) => ({ ...s }));
        if (hit.scheme === 'wikidata') {
          const idx1 = nextSfs.findIndex((s) => s.code === '1');
          if (idx1 >= 0) nextSfs[idx1].value = hit.uri;
          else nextSfs.push({ id: generateId(), code: '1', value: hit.uri });
          return { ...f, subfields: nextSfs };
        }
        const idxA = nextSfs.findIndex((s) => s.code === 'a');
        if (f.tag === '100' || f.tag === '700') {
          const hasSubD = nextSfs.some((s) => s.code === 'd' && s.value.trim());
          // Avoid duplicating birth/death dates when $d already exists on this author field
          const cleanName = hasSubD
            ? hit.label.replace(/,?\s*\d{4}-(?:\d{4})?\.?$/, '').trim() || hit.label
            : hit.label;
          if (idxA >= 0) nextSfs[idxA].value = cleanName;
          else nextSfs.unshift({ id: generateId(), code: 'a', value: cleanName });
        } else if ((f.tag === '650' || f.tag === '651') && hit.label.includes('--')) {
          // Split LC `--` subdivisions cleanly into $a and $x (replacing stale subdivisions instead of duplicating them)
          const parts = hit.label.split('--').map((p) => p.trim()).filter(Boolean);
          const keptMeta = nextSfs.filter((s) => !['a', 'x', 'z', 'y', 'v'].includes(s.code));
          const rebuilt = [
            { id: generateId(), code: 'a', value: parts[0] },
            ...parts.slice(1).map((p) => ({ id: generateId(), code: 'x', value: p })),
            ...keptMeta,
          ];
          nextSfs.length = 0;
          nextSfs.push(...rebuilt);
        } else {
          if (idxA >= 0) nextSfs[idxA].value = hit.label;
          else nextSfs.unshift({ id: generateId(), code: 'a', value: hit.label });
        }

        let nextInd2 = f.ind2;
        let finalSfs = nextSfs;
        if (hit.scheme === 'fast' && (f.tag === '650' || f.tag === '651')) {
          nextInd2 = '7';
          const idx2 = finalSfs.findIndex((s) => s.code === '2');
          if (idx2 >= 0) finalSfs[idx2].value = 'fast';
          else finalSfs.push({ id: generateId(), code: '2', value: 'fast' });
        } else if (hit.scheme === 'lcsh' && (f.tag === '650' || f.tag === '651')) {
          nextInd2 = '0';
          // Remove stale `$2fast` when switching from FAST back to LCSH
          finalSfs = finalSfs.filter(
            (s) => !(s.code === '2' && s.value.trim().toLowerCase() === 'fast'),
          );
        }

        const uriVal = hit.fastCode || hit.uri;
        if (uriVal) {
          const idx0 = finalSfs.findIndex((s) => s.code === '0');
          if (idx0 >= 0) finalSfs[idx0].value = uriVal;
          else finalSfs.push({ id: generateId(), code: '0', value: uriVal });
        }
        return { ...f, ind2: nextInd2, subfields: finalSfs };
      }),
    }));
    setAuthFieldId(null);
  };

  const mutateStructured = (updater: (prev: ParsedRecord) => ParsedRecord) => {
    setStructured((prev) => updater(prev));
    setStructuredDirty(true);
    setValidationError(null);
  };

  const handleApplyStructured = useCallback(() => {
    const invalid = structured.fields.find(
      (f) => !/^[0-9A-Za-z]{3}$/.test(f.tag.trim()) || f.tag.trim().toUpperCase() === 'LDR',
    );
    if (invalid) {
      setValidationError(
        invalid.tag.trim().toUpperCase() === 'LDR'
          ? 'Use the dedicated =LDR row at the top of Breaker to edit the Record Leader instead of a data field tag.'
          : `Invalid MARC tag "${invalid.tag || '(empty)'}". Every field tag must be exactly 3 letters/digits (e.g. 100, 700, 856).`,
      );
      setExpandedFieldId(invalid.id);
      return;
    }
    const invalidSubField = structured.fields.find(
      (f) => !f.isControl && f.subfields.some((sf) => !/^[0-9A-Za-z]$/.test(sf.code.trim())),
    );
    if (invalidSubField) {
      setValidationError(
        `Invalid or empty subfield code in =${invalidSubField.tag}. Every subfield code must be a single letter or digit (e.g. a, b, e, u).`,
      );
      setExpandedFieldId(invalidSubField.id);
      return;
    }
    const serialized = serializeStructuredToMrk(structured);
    setValidationError(null);
    setStructuredDirty(false);
    setExpandedFieldId(null);
    onSaveEdit(recordIndex, serialized);
  }, [onSaveEdit, recordIndex, structured]);

  const handleApplyRaw = useCallback(() => {
    const rawLines = rawDraft.split(/\r?\n/);
    const hasMarcLine = rawLines.some((l) => /^=[0-9A-Za-z]{3}(?:\s|$)/.test(l.trimEnd()));
    if (!hasMarcLine) {
      setValidationError(
        'Raw MARC text must include at least one valid field line starting with =TAG (e.g. =LDR or =245).',
      );
      return;
    }
    const ldrCount = rawLines.filter((l) => /^=LDR(?:\s|$)/.test(l.trimEnd())).length;
    if (ldrCount > 1) {
      setValidationError(
        `Raw Breaker edits 1 record at a time (found ${ldrCount} =LDR headers). Keep only 1 record here, or use "+ New" / Copy-Cataloging to add extra records.`,
      );
      return;
    }
    setValidationError(null);
    onSaveEdit(recordIndex, rawDraft);
    setStructuredDirty(false);
    setRawEditing(false);
  }, [onSaveEdit, rawDraft, recordIndex]);

  const handleCancelStructured = () => {
    setStructured(parseMrkToStructured(mrkText));
    setStructuredDirty(false);
    setValidationError(null);
    setExpandedFieldId(null);
  };

  // Keyboard shortcuts: Ctrl+S applies active edits; Escape collapses expanded field editor
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if ((editorMode === 'structured' || !rawEditing) && structuredDirty) {
          e.preventDefault();
          handleApplyStructured();
        } else if (editorMode === 'raw' && rawEditing) {
          e.preventDefault();
          handleApplyRaw();
        }
      } else if (e.key === 'Escape' && expandedFieldId) {
        setExpandedFieldId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editorMode, expandedFieldId, handleApplyRaw, handleApplyStructured, isActive, rawEditing, structuredDirty]);

  const handleUpdateField = (fieldId: string, patch: Partial<EditableField>) => {
    mutateStructured((prev) => ({
      ...prev,
      fields: prev.fields.map((f) => {
        if (f.id !== fieldId) return f;
        const nextTag = patch.tag !== undefined ? patch.tag : f.tag;
        const nextIsControl = CONTROL_TAGS.has(nextTag);
        const preservedControlValue =
          nextIsControl && !f.isControl && patch.value === undefined
            ? f.subfields
                .map((sf) => sf.value)
                .filter(Boolean)
                .join(' ')
                .trim()
            : patch.value !== undefined
              ? patch.value
              : f.value;
        return {
          ...f,
          ...patch,
          isControl: nextIsControl,
          value: preservedControlValue,
          subfields: nextIsControl
            ? []
            : f.subfields.length === 0
              ? [{ id: generateId(), code: 'a', value: f.value }]
              : f.subfields,
        };
      }),
    }));
  };

  const handleAddSubfieldToField = (fieldId: string) => {
    const newSf: EditableSubfield = { id: generateId(), code: 'e', value: '' };
    mutateStructured((prev) => ({
      ...prev,
      fields: prev.fields.map((f) =>
        f.id === fieldId ? { ...f, subfields: [...f.subfields, newSf] } : f,
      ),
    }));
    setExpandedFieldId(fieldId);
  };

  const handleUpdateSubfield = (fieldId: string, sfId: string, patch: Partial<EditableSubfield>) => {
    mutateStructured((prev) => ({
      ...prev,
      fields: prev.fields.map((f) =>
        f.id === fieldId
          ? { ...f, subfields: f.subfields.map((sf) => (sf.id === sfId ? { ...sf, ...patch } : sf)) }
          : f,
      ),
    }));
  };

  const handleDeleteSubfield = (fieldId: string, sfId: string) => {
    mutateStructured((prev) => ({
      ...prev,
      fields: prev.fields.map((f) => {
        if (f.id !== fieldId) return f;
        const remaining = f.subfields.filter((sf) => sf.id !== sfId);
        // Never leave a variable datafield with 0 subfields (invalid empty datafield like `=650  \0`)
        if (remaining.length === 0) {
          return { ...f, subfields: [{ id: generateId(), code: 'a', value: '' }] };
        }
        return { ...f, subfields: remaining };
      }),
    }));
  };

  const [armedFieldIdx, setArmedFieldIdx] = useState<number | null>(null);
  const [dragFieldIdx, setDragFieldIdx] = useState<number | null>(null);
  const [overFieldIdx, setOverFieldIdx] = useState<number | null>(null);
  const [armedSf, setArmedSf] = useState<{ fieldId: string; idx: number } | null>(null);
  const [dragSf, setDragSf] = useState<{ fieldId: string; idx: number } | null>(null);
  const [overSfIdx, setOverSfIdx] = useState<number | null>(null);

  useEffect(() => {
    if (armedFieldIdx === null && armedSf === null) return;
    const reset = () => {
      setArmedFieldIdx(null);
      setArmedSf(null);
    };
    window.addEventListener('mouseup', reset);
    return () => window.removeEventListener('mouseup', reset);
  }, [armedFieldIdx, armedSf]);
  const [showLdrHelper, setShowLdrHelper] = useState(false);
  const [open008FieldId, setOpen008FieldId] = useState<string | null>(null);

  const leaderInfo = useMemo(() => parseLeaderFields(structured.leader), [structured.leader]);
  const has008Field = useMemo(
    () => structured.fields.some((f) => f.tag === '008'),
    [structured.fields],
  );

  const handleCreateAuto008 = () => {
    const built = autoBuild008FromRecordFields(structured.leader, structured.fields);
    const newId = generateId();
    mutateStructured((prev) => {
      const nextField: EditableField = {
        id: newId,
        tag: '008',
        isControl: true,
        value: built,
        ind1: '\\',
        ind2: '\\',
        subfields: [],
      };
      // Insert in standard control-field position (after 001..007)
      let insertAt = 0;
      while (insertAt < prev.fields.length && parseInt(prev.fields[insertAt].tag, 10) < 8) {
        insertAt += 1;
      }
      const nextFields = [...prev.fields];
      nextFields.splice(insertAt, 0, nextField);
      return { ...prev, fields: nextFields };
    });
    setOpen008FieldId(newId);
  };

  const hasOutOfOrderTags = useMemo(() => {
    const tagNum = (t: string) => {
      const n = parseInt(t.trim(), 10);
      return Number.isNaN(n) ? 999 : n;
    };
    for (let i = 1; i < structured.fields.length; i += 1) {
      if (tagNum(structured.fields[i].tag) < tagNum(structured.fields[i - 1].tag)) {
        return true;
      }
    }
    return false;
  }, [structured.fields]);

  const handleSortTags = () => {
    const tagNum = (t: string) => {
      const n = parseInt(t.trim(), 10);
      return Number.isNaN(n) ? 999 : n;
    };
    const sorted = [...structured.fields].sort((a, b) => tagNum(a.tag) - tagNum(b.tag));
    const changed = sorted.some((f, i) => f !== structured.fields[i]);
    if (!changed) return;
    mutateStructured((prev) => ({ ...prev, fields: sorted }));
  };

  const handleReorderField = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= structured.fields.length ||
      toIdx >= structured.fields.length
    ) {
      return;
    }
    mutateStructured((prev) => ({
      ...prev,
      fields: arrayMove(prev.fields, fromIdx, toIdx),
    }));
  };

  const handleReorderSubfield = (fieldId: string, fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    mutateStructured((prev) => ({
      ...prev,
      fields: prev.fields.map((f) =>
        f.id === fieldId ? { ...f, subfields: arrayMove(f.subfields, fromIdx, toIdx) } : f,
      ),
    }));
  };

  const handleMoveSubfield = (fieldId: string, sfIdx: number, direction: -1 | 1) => {
    handleReorderSubfield(fieldId, sfIdx, sfIdx + direction);
  };

  const handleDuplicateField = (fieldIdx: number) => {
    const source = structured.fields[fieldIdx];
    if (!source) return;
    const clone: EditableField = {
      ...source,
      id: generateId(),
      subfields: source.subfields.map((sf) => ({ ...sf, id: generateId() })),
    };
    mutateStructured((prev) => {
      const next = [...prev.fields];
      next.splice(fieldIdx + 1, 0, clone);
      return { ...prev, fields: next };
    });
    setExpandedFieldId(clone.id);
  };

  const handleDeleteField = (fieldId: string) => {
    mutateStructured((prev) => ({
      ...prev,
      fields: prev.fields.filter((f) => f.id !== fieldId),
    }));
    if (expandedFieldId === fieldId) setExpandedFieldId(null);
  };

  const handleAddNewField = () => {
    const newField: EditableField = {
      id: generateId(),
      tag: '700',
      isControl: false,
      value: '',
      ind1: '1',
      ind2: '\\',
      subfields: [
        { id: generateId(), code: 'a', value: '' },
        { id: generateId(), code: 'e', value: 'author.' },
      ],
    };
    mutateStructured((prev) => ({
      ...prev,
      fields: [...prev.fields, newField],
    }));
    setExpandedFieldId(newField.id);
  };

  const handleCopy = async () => {
    const textToCopy =
      editorMode === 'raw' && rawEditing
        ? rawDraft
        : structuredDirty
          ? serializeStructuredToMrk(structured)
          : mrkText;
    const ok = await copyToClipboard(textToCopy);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  const liveRawText = structuredDirty ? serializeStructuredToMrk(structured) : mrkText;
  const rawLines = liveRawText ? liveRawText.split('\n') : [];

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#141619]">
      {/* Record editor sub-bar */}
      <div className="px-3 py-1.5 border-b border-[#E5E5E5] dark:border-[#262B33] bg-[#F8F8F8] dark:bg-[#191C21] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded border border-[#CECECE] dark:border-[#323842] bg-[#EFEFEF] dark:bg-[#141619] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                if (rawEditing) {
                  const hasValidLine = rawDraft
                    .split(/\r?\n/)
                    .some((l) => /^=[0-9A-Za-z]{3}(?:\s|$)/.test(l.trimEnd()));
                  if (!hasValidLine) {
                    setValidationError(
                      'Raw MARC text has no valid =TAG lines. Fix it or click Cancel before switching to Structured mode.',
                    );
                    return;
                  }
                  setStructured(parseMrkToStructured(rawDraft));
                  setStructuredDirty(rawDraft !== mrkText);
                  setValidationError(null);
                }
                setEditorMode('structured');
                setRawEditing(false);
              }}
              className={`px-2 py-0.5 rounded cursor-pointer ${
                editorMode === 'structured'
                  ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100 font-medium'
                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              Structured
            </button>
            <button
              type="button"
              onClick={() => {
                setEditorMode('raw');
                setRawDraft(structuredDirty ? serializeStructuredToMrk(structured) : mrkText);
              }}
              className={`px-2 py-0.5 rounded cursor-pointer ${
                editorMode === 'raw'
                  ? 'bg-white dark:bg-[#252A33] text-zinc-900 dark:text-zinc-100 font-medium'
                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              Raw .mrk
            </button>
          </div>

          <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            Record #{recordIndex + 1} · {structured.fields.length}{' '}
            {structured.fields.length === 1 ? 'field' : 'fields'}
            {isManuallyEdited && (
              <span className="text-[#B45309] dark:text-[#FBBF24] font-medium"> · edited</span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {editorMode === 'structured' && structured.fields.length > 1 && (
            <HoverTip
              side="bottom"
              heading="Sort Fields by MARC Tag (001→999)"
              text={
                hasOutOfOrderTags
                  ? 'One or more tags are out of numerical order (e.g. 700 before 245). Click to sort 001→999 while keeping repeatable tags (#1, #2) in their relative order.'
                  : 'Fields are already in standard numeric 001→999 order. You can still drag any row using its ⋮⋮ grip handle.'
              }
            >
              <button
                type="button"
                disabled={!hasOutOfOrderTags}
                onClick={handleSortTags}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                  hasOutOfOrderTags
                    ? 'border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/60'
                    : 'border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-600 dark:text-zinc-300'
                }`}
              >
                <ArrowUpDown className="h-3 w-3" />
                <span>Sort Tags</span>
              </button>
            </HoverTip>
          )}

          {coverVisible && (
            <HoverTip
              side="bottom"
              text={
                showCover
                  ? `Hide ${activeCover?.source || 'book'} cover preview.`
                  : `Show ${activeCover?.source || 'book'} cover preview for this ISBN.`
              }
            >
              <button
                type="button"
                onClick={() => setShowCover((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                  showCover
                    ? 'border-[#0F4C81] dark:border-blue-500 bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-300'
                    : 'border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-600 dark:text-zinc-300'
                }`}
              >
                <ImageIcon className="h-3 w-3" />
                <span>Cover</span>
              </button>
            </HoverTip>
          )}

          {onEnrichRecord && (
            <HoverTip
              side="bottom"
              heading="Enrich via Free Open APIs"
              text="Looks up this book's ISBN or DOI across Library of Congress SRU, Harvard LibraryCloud, OpenLibrary, Google Books, DOAB, CrossRef & DataCite to fill missing 050/082 call numbers, 264 publisher, 300 pages, 505 TOC, 506/540 Open Access license, 520 abstract & 650 subjects."
            >
              <button
                type="button"
                disabled={isEnriching}
                onClick={onEnrichRecord}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] hover:text-[#0F4C81] dark:hover:text-blue-300 disabled:opacity-45 cursor-pointer"
              >
                {isEnriching ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <BookOpenCheck className="h-3 w-3" />
                )}
                <span>{isEnriching ? 'Enriching…' : 'Enrich ISBN/DOI'}</span>
              </button>
            </HoverTip>
          )}

          {onDeleteRecord && (
            <HoverTip
              side="bottom"
              heading="Delete Entire Record"
              text="Removes this whole title from the exported file. Completely reversible — restore it anytime from the Deleted tab or Undo."
            >
              <button
                type="button"
                onClick={onDeleteRecord}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-rose-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete Record</span>
              </button>
            </HoverTip>
          )}

          <HoverTip
            side="bottom"
            text="Copy this record's formatted .mrk text to your clipboard."
          >
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:bg-[#F3F3F3] dark:hover:bg-[#282D36] cursor-pointer"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy .mrk'}</span>
            </button>
          </HoverTip>

          {isManuallyEdited && !structuredDirty && !rawEditing && (
            <button
              type="button"
              onClick={() => onRevertEdit(recordIndex)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:text-rose-600 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Revert</span>
            </button>
          )}

          {(editorMode === 'structured' || !rawEditing) && structuredDirty && (
            <>
              <button
                type="button"
                onClick={handleCancelStructured}
                className="px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={handleApplyStructured}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-[#0F4C81] dark:bg-blue-600 text-white hover:bg-[#0B3B66] dark:hover:bg-blue-500 cursor-pointer"
              >
                <Save className="h-3 w-3" />
                <span>Apply Changes</span>
              </button>
            </>
          )}

          {editorMode === 'raw' && !rawEditing && (
            <button
              type="button"
              onClick={() => {
                setRawDraft(liveRawText);
                setRawEditing(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-[#0F4C81] dark:bg-blue-600 text-white hover:bg-[#0B3B66] dark:hover:bg-blue-500 cursor-pointer"
            >
              <Pencil className="h-3 w-3" />
              <span>Edit Raw</span>
            </button>
          )}

          {editorMode === 'raw' && rawEditing && (
            <>
              <button
                type="button"
                onClick={() => setRawEditing(false)}
                className="px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyRaw}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-[#0F4C81] dark:bg-blue-600 text-white hover:bg-[#0B3B66] dark:hover:bg-blue-500 cursor-pointer"
              >
                <Save className="h-3 w-3" />
                <span>Apply Raw</span>
              </button>
            </>
          )}
        </div>
      </div>

      {validationError && (
        <div
          role="alert"
          className="px-3 py-1.5 border-b border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-[11px] text-rose-800 dark:text-rose-200 flex items-center gap-1.5 shrink-0"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      {/* MODE 1: STRUCTURED FIELD & SUBFIELD EDITOR */}
      {editorMode === 'structured' ? (
        <div className="flex-1 overflow-auto divide-y divide-[#EFEFEF] dark:divide-[#22272F] text-xs">
          {/* Hidden preload probe so cover strip NEVER shows a blank white box if image fails */}
          {activeCover && !coverVisible && (
            <img
              src={activeCover.url}
              alt=""
              aria-hidden="true"
              onLoad={(e) => {
                if (e.currentTarget.naturalWidth > 1) {
                  setLoadedCoverUrl(activeCover.url);
                } else {
                  setCoverResult(null);
                }
              }}
              onError={() => setCoverResult(null)}
              className="hidden"
            />
          )}

          {/* Multi-source Book Cover Strip (OpenLibrary Covers -> Google Books Jackets) */}
          {activeCover && coverVisible && showCover && (
            <div className="px-3 py-2 bg-[#F8FAFC] dark:bg-[#161920] flex items-center gap-3">
              <img
                src={activeCover.url}
                alt={`Cover for ISBN ${recordIsbn}`}
                className="h-16 w-12 object-cover rounded border border-[#D8D8D8] dark:border-[#323842] bg-white shrink-0"
              />
              <div className="min-w-0 text-[11px] text-zinc-600 dark:text-zinc-400">
                <div className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                  {activeCover.source} Preview
                </div>
                <div className="font-mono text-[11px]">ISBN: {recordIsbn}</div>
                <div className="text-[11px] text-zinc-500">
                  Visual edition check · click <strong>Cover</strong> above to toggle
                </div>
              </div>
            </div>
          )}

          {/* Leader row (always locked at top per ISO 2709) + Interactive LDR Helper */}
          <div className="bg-[#FAFAFA] dark:bg-[#171A20]">
            <div className="px-3 py-2 flex flex-wrap sm:flex-nowrap items-center gap-2">
              <span className="w-4 shrink-0" aria-hidden="true" />
              <span
                title={getMarcTagLabel('LDR')}
                className="font-mono text-xs font-semibold text-[#0D6E6E] dark:text-[#5EEAD4] w-16 shrink-0 cursor-help"
              >
                =LDR
              </span>
              <input
                type="text"
                aria-label="MARC Leader"
                value={structured.leader}
                onChange={(e) => mutateStructured((prev) => ({ ...prev, leader: e.target.value }))}
                className="flex-1 min-w-[200px] font-mono text-xs px-2 py-1 rounded border border-[#D8D8D8] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81] dark:focus:border-blue-400"
              />
              <span
                className={`font-mono text-[11px] shrink-0 tabular-nums ${
                  structured.leader.length === 24
                    ? 'text-zinc-400'
                    : 'text-amber-700 dark:text-amber-400 font-semibold'
                }`}
              >
                {structured.leader.length}/24
              </span>
              <HoverTip
                side="left"
                heading="MARC21 Leader (LDR) Visual Helper & Presets"
                text="Decode and edit Leader positions (Material Type, Bibliographic Level, UTF-8 flag, RDA/AACR2) or apply 1-click presets (Book/eBook, Journal, Thesis, Dataset/Software, Video, Map) without memorizing 24-character offsets."
              >
                <button
                  type="button"
                  onClick={() => setShowLdrHelper((v) => !v)}
                  aria-expanded={showLdrHelper}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium shrink-0 cursor-pointer ${
                    showLdrHelper
                      ? 'border-[#0F4C81] dark:border-blue-500 bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-200'
                      : !leaderInfo.isUtf8
                        ? 'border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                        : 'border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81]'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span className="font-mono text-[11px]">
                    {leaderInfo.matchedPreset
                      ? `${leaderInfo.typeCode}${leaderInfo.bibLevel}`
                      : 'LDR'}
                    {!leaderInfo.isUtf8 ? ' · MARC-8!' : ' · UTF-8'}
                  </span>
                  {showLdrHelper ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              </HoverTip>
              {!has008Field && (
                <HoverTip
                  side="left"
                  text="This record has no =008 fixed field (required by Koha for Year, Language & Online facets). Click to auto-generate a valid 40-char =008 and open the 008 Helper."
                >
                  <button
                    type="button"
                    onClick={handleCreateAuto008}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-[11px] font-mono font-semibold shrink-0 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>008</span>
                  </button>
                </HoverTip>
              )}
            </div>

            {showLdrHelper && (
              <div className="px-3 pb-3 pt-1.5 border-t border-[#E5E5E5] dark:border-[#262B33] bg-[#F4F8FC] dark:bg-[#141A22] flex flex-col gap-2.5 text-[11px]">
                {/* Quick Material Presets */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[11px] uppercase tracking-wider text-[#0F4C81] dark:text-blue-300">
                      1-Click Material Presets (Sets UTF-8 Pos 09 = &lsquo;a&rsquo; &amp; RDA Pos 18 = &lsquo;i&rsquo;)
                    </span>
                    <select
                      aria-label="All MARC21 Leader material presets"
                      value={leaderInfo.matchedPreset?.id || ''}
                      onChange={(e) => {
                        const preset = LDR_MATERIAL_PRESETS.find((p) => p.id === e.target.value);
                        if (!preset) return;
                        mutateStructured((prev) => ({
                          ...prev,
                          leader: applyLeaderMaterialPreset(prev.leader, preset),
                        }));
                      }}
                      className="px-2 py-0.5 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#181B20] text-[11px] text-zinc-800 dark:text-zinc-200"
                    >
                      <option value="">All 15 Material Presets…</option>
                      {LDR_MATERIAL_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.shortLabel} — {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {LDR_MATERIAL_PRESETS.slice(0, 8).map((p) => {
                      const active = leaderInfo.matchedPreset?.id === p.id && leaderInfo.isUtf8;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          title={`${p.label}: ${p.useCase}`}
                          onClick={() =>
                            mutateStructured((prev) => ({
                              ...prev,
                              leader: applyLeaderMaterialPreset(prev.leader, p),
                            }))
                          }
                          className={`px-2 py-0.5 rounded border text-[11px] cursor-pointer transition-colors ${
                            active
                              ? 'border-[#0F4C81] dark:border-blue-500 bg-[#0F4C81] dark:bg-blue-600 text-white font-semibold'
                              : 'border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#1B1E23] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81]'
                          }`}
                        >
                          {p.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Individual Position Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-mono text-zinc-500">Pos 05 · Record Status</span>
                    <select
                      aria-label="Leader position 05 record status"
                      value={leaderInfo.status}
                      onChange={(e) =>
                        mutateStructured((prev) => ({
                          ...prev,
                          leader: patchLeaderPosition(prev.leader, 5, e.target.value),
                        }))
                      }
                      className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                    >
                      {!LDR_RECORD_STATUS_OPTIONS.some((o) => o.code === leaderInfo.status) && (
                        <option value={leaderInfo.status}>{leaderInfo.status} — Custom</option>
                      )}
                      {LDR_RECORD_STATUS_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-mono text-zinc-500">Pos 06 · Type of Record</span>
                    <select
                      aria-label="Leader position 06 type of record"
                      value={leaderInfo.typeCode}
                      onChange={(e) =>
                        mutateStructured((prev) => ({
                          ...prev,
                          leader: patchLeaderPosition(prev.leader, 6, e.target.value),
                        }))
                      }
                      className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                    >
                      {!LDR_TYPE_OPTIONS.some((o) => o.code === leaderInfo.typeCode) && (
                        <option value={leaderInfo.typeCode}>{leaderInfo.typeCode} — Custom</option>
                      )}
                      {LDR_TYPE_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-mono text-zinc-500">Pos 07 · Bibliographic Level</span>
                    <select
                      aria-label="Leader position 07 bibliographic level"
                      value={leaderInfo.bibLevel}
                      onChange={(e) =>
                        mutateStructured((prev) => ({
                          ...prev,
                          leader: patchLeaderPosition(prev.leader, 7, e.target.value),
                        }))
                      }
                      className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                    >
                      {!LDR_BIB_LEVEL_OPTIONS.some((o) => o.code === leaderInfo.bibLevel) && (
                        <option value={leaderInfo.bibLevel}>{leaderInfo.bibLevel} — Custom</option>
                      )}
                      {LDR_BIB_LEVEL_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-mono text-zinc-500">Pos 09 · Character Coding</span>
                    <select
                      aria-label="Leader position 09 character coding"
                      value={leaderInfo.encoding}
                      onChange={(e) =>
                        mutateStructured((prev) => ({
                          ...prev,
                          leader: patchLeaderPosition(prev.leader, 9, e.target.value),
                        }))
                      }
                      className={`px-2 py-1 rounded border text-[11px] ${
                        !leaderInfo.isUtf8
                          ? 'border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                          : 'border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100'
                      }`}
                    >
                      {!LDR_ENCODING_OPTIONS.some((o) => o.code === leaderInfo.encoding) && (
                        <option value={leaderInfo.encoding}>{leaderInfo.encoding} — Custom</option>
                      )}
                      {LDR_ENCODING_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-mono text-zinc-500">Pos 17 · Encoding Level</span>
                    <select
                      aria-label="Leader position 17 encoding level"
                      value={leaderInfo.encodingLevel}
                      onChange={(e) =>
                        mutateStructured((prev) => ({
                          ...prev,
                          leader: patchLeaderPosition(prev.leader, 17, e.target.value),
                        }))
                      }
                      className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                    >
                      {!LDR_ENCODING_LEVEL_OPTIONS.some((o) => o.code === leaderInfo.encodingLevel) && (
                        <option value={leaderInfo.encodingLevel}>
                          {leaderInfo.encodingLevel} — Custom
                        </option>
                      )}
                      {LDR_ENCODING_LEVEL_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-mono text-zinc-500">Pos 18 · Cataloging Form</span>
                    <select
                      aria-label="Leader position 18 descriptive cataloging form"
                      value={leaderInfo.catalogingForm}
                      onChange={(e) =>
                        mutateStructured((prev) => ({
                          ...prev,
                          leader: patchLeaderPosition(prev.leader, 18, e.target.value),
                        }))
                      }
                      className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                    >
                      {!LDR_CATALOGING_FORM_OPTIONS.some((o) => o.code === leaderInfo.catalogingForm) && (
                        <option value={leaderInfo.catalogingForm}>
                          {leaderInfo.catalogingForm} — Custom
                        </option>
                      )}
                      {LDR_CATALOGING_FORM_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Live Byte Offset & Koha UTF-8 Hint */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#DDE6F0] dark:border-[#242C38] text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>
                    Pos 00–04 (<code className="font-mono">{leaderInfo.lengthStr}</code>) &amp; Pos 12–16 (
                    <code className="font-mono">{leaderInfo.baseAddressStr}</code>):{' '}
                    {leaderInfo.isPlaceholderLength
                      ? 'Text placeholders — exact byte lengths auto-compute on .mrc export.'
                      : 'Stored ISO 2709 byte offsets — automatically recalculated on .mrc export.'}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!leaderInfo.isUtf8 && (
                      <button
                        type="button"
                        onClick={() =>
                          mutateStructured((prev) => ({
                            ...prev,
                            leader: patchLeaderPosition(prev.leader, 9, 'a'),
                          }))
                        }
                        className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-medium text-[11px] cursor-pointer"
                      >
                        Fix UTF-8 (Pos 09 = a)
                      </button>
                    )}
                    {onApplyLeaderToAll && (
                      <HoverTip
                        side="left"
                        text="Applies these exact Leader positions (Material Type, Status, UTF-8, RDA) as a Batch Rule across ALL records in this file — preserving every record's own byte offsets."
                      >
                        <button
                          type="button"
                          onClick={() => onApplyLeaderToAll(structured.leader)}
                          className="px-2 py-0.5 rounded border border-[#0F4C81] dark:border-blue-500 bg-white dark:bg-[#1B1E23] text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white font-medium text-[11px] cursor-pointer"
                        >
                          Apply this LDR to All Records →
                        </button>
                      </HoverTip>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Variable & Control field occurrences */}
          {structured.fields.map((field, idx) => {
            const { occ, total } = occurrenceMeta[idx] || { occ: 1, total: 1 };
            const isExpanded = expandedFieldId === field.id;
            const isDuplicate100 = field.tag === '100' && occ > 1;
            const isBeingDragged = dragFieldIdx === idx;
            const showDropBefore =
              overFieldIdx === idx && dragFieldIdx !== null && dragFieldIdx > idx;
            const showDropAfter =
              overFieldIdx === idx && dragFieldIdx !== null && dragFieldIdx < idx;

            return (
              <div
                key={field.id}
                draggable={armedFieldIdx === idx}
                onDragStart={(e) => {
                  if (armedFieldIdx !== idx) {
                    e.preventDefault();
                    return;
                  }
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData(REORDER_MIME, `field:${idx}`);
                  setDragFieldIdx(idx);
                }}
                onDragOver={(e) => {
                  if (dragFieldIdx === null) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  if (overFieldIdx !== idx) setOverFieldIdx(idx);
                }}
                onDrop={(e) => {
                  if (dragFieldIdx === null) return;
                  e.preventDefault();
                  e.stopPropagation();
                  handleReorderField(dragFieldIdx, idx);
                  setDragFieldIdx(null);
                  setOverFieldIdx(null);
                  setArmedFieldIdx(null);
                }}
                onDragEnd={() => {
                  setDragFieldIdx(null);
                  setOverFieldIdx(null);
                  setArmedFieldIdx(null);
                }}
                className={`relative ${
                  isBeingDragged ? 'opacity-45' : ''
                } ${
                  showDropBefore
                    ? 'border-t-2 border-t-[#0F4C81] dark:border-t-blue-400'
                    : showDropAfter
                      ? 'border-b-2 border-b-[#0F4C81] dark:border-b-blue-400'
                      : ''
                } ${
                  isExpanded
                    ? 'bg-[#F5F8FC] dark:bg-[#19202B]'
                    : 'hover:bg-[#FAFAFA] dark:hover:bg-[#181C22]'
                }`}
              >
                {/* Compact Field Occurrence Row */}
                <div className="px-3 py-1.5 flex flex-wrap sm:flex-nowrap items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onMouseDown={() => setArmedFieldIdx(idx)}
                      onMouseUp={() => setArmedFieldIdx(null)}
                      onKeyDown={(e) => {
                        if (e.altKey && e.key === 'ArrowUp' && idx > 0) {
                          e.preventDefault();
                          e.stopPropagation();
                          handleReorderField(idx, idx - 1);
                        } else if (
                          e.altKey &&
                          e.key === 'ArrowDown' &&
                          idx < structured.fields.length - 1
                        ) {
                          e.preventDefault();
                          e.stopPropagation();
                          handleReorderField(idx, idx + 1);
                        }
                      }}
                      title="Drag to reorder field (or Alt+↑ / Alt+↓)"
                      aria-label={`Drag to reorder =${field.tag}${total > 1 ? ` #${occ}` : ''}`}
                      className="mt-0.5 p-0.5 rounded text-zinc-300 dark:text-zinc-600 hover:text-zinc-600 dark:hover:text-zinc-300 cursor-grab active:cursor-grabbing shrink-0"
                    >
                      <GripVertical className="h-3.5 w-3.5" />
                    </button>

                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedFieldId(isExpanded ? null : field.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setExpandedFieldId(isExpanded ? null : field.id);
                        }
                      }}
                      className="flex items-start gap-2 min-w-0 flex-1 cursor-pointer font-mono text-xs leading-[1.55] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#0F4C81] rounded"
                    >
                      <span
                        title={`=${field.tag}: ${getMarcTagLabel(field.tag)}`}
                        className="w-16 shrink-0 flex items-center gap-1"
                      >
                        <span
                          className={`font-semibold ${
                            field.isControl
                              ? 'text-[#0D6E6E] dark:text-[#5EEAD4]'
                              : 'text-[#0F4C81] dark:text-[#7DD3FC]'
                          }`}
                        >
                          ={field.tag}
                        </span>
                        {total > 1 && (
                          <span
                            title={`Occurrence ${occ} of ${total} for tag ${field.tag}`}
                            className={`text-[11px] px-1 rounded tabular-nums ${
                              isDuplicate100
                                ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-semibold'
                                : 'bg-[#EBEBEB] dark:bg-[#252A33] text-zinc-600 dark:text-zinc-400'
                            }`}
                          >
                            #{occ}
                          </span>
                        )}
                      </span>

                      {!field.isControl && (
                        <span className="text-[#B45309] dark:text-[#FBBF24] font-medium w-6 shrink-0">
                          {field.ind1 || '\\'}
                          {field.ind2 || '\\'}
                        </span>
                      )}

                      <div className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                        {field.isControl ? (
                          <span className="text-zinc-700 dark:text-zinc-300">{field.value}</span>
                        ) : (
                          field.subfields.map((sf) => (
                            <span key={sf.id} className="mr-1">
                              <span className="text-[#B91C1C] dark:text-[#F87171] font-semibold">
                                ${sf.code}
                              </span>
                              <span className="text-zinc-900 dark:text-zinc-100">{sf.value}</span>
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Per-occurrence quick actions */}
                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    {field.tag === '008' && (() => {
                      const info008 = parse008Fields(field.value);
                      const is008Open = open008FieldId === field.id;
                      return (
                        <HoverTip
                          side="left"
                          heading="MARC21 =008 Fixed Field Visual Helper"
                          text="Visually edit 40-char 008 positions (Pub Year, Country, Print/Online Form, Language, Thesis/Conference/Fiction) or auto-fill from 264/856/041 without breaking character alignment."
                        >
                          <button
                            type="button"
                            onClick={() => setOpen008FieldId(is008Open ? null : field.id)}
                            aria-expanded={is008Open}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[11px] font-mono font-medium cursor-pointer ${
                              is008Open
                                ? 'border-[#0F4C81] dark:border-blue-500 bg-[#0F4C81] text-white'
                                : !info008.isValidLength
                                  ? 'border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 font-semibold'
                                  : 'border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[#0F4C81] dark:text-blue-300 hover:border-[#0F4C81]'
                            }`}
                          >
                            <SlidersHorizontal className="h-2.5 w-2.5" />
                            <span>{info008.summaryPill}</span>
                          </button>
                        </HoverTip>
                      );
                    })()}

                    {!field.isControl &&
                      (field.tag === '100' ||
                        field.tag === '700' ||
                        field.tag === '650' ||
                        field.tag === '651') && (
                        <HoverTip
                          side="left"
                          heading={
                            field.tag === '100' || field.tag === '700'
                              ? 'Verify Author Authority (LCNAF / VIAF / Wikidata)'
                              : 'Verify Subject Authority (LCSH / OCLC FAST / Wikidata)'
                          }
                          text={
                            field.tag === '100' || field.tag === '700'
                              ? 'Look up the authorized personal/corporate name in Library of Congress (LCNAF), VIAF, or Wikidata and attach official $0 / $1 URIs in 1 click.'
                              : 'Look up verified Library of Congress (LCSH), Koha-ready OCLC FAST ($2fast), or Wikidata headings and attach official $0 / $1 URIs in 1 click.'
                          }
                        >
                          <button
                            type="button"
                            onClick={() => openAuthorityForField(field)}
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] font-mono font-medium rounded border cursor-pointer ${
                              authFieldId === field.id
                                ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                                : 'border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-[#0F4C81] dark:text-blue-300 hover:border-[#0F4C81]'
                            }`}
                          >
                            <Search className="h-2.5 w-2.5" />
                            <span>Auth</span>
                          </button>
                        </HoverTip>
                      )}

                    {isDuplicate100 && (
                      <button
                        type="button"
                        onClick={() => handleUpdateField(field.id, { tag: '700' })}
                        title="100 is non-repeatable in MARC21 — change this occurrence to 700"
                        className="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 cursor-pointer"
                      >
                        → 700
                      </button>
                    )}

                    {!field.isControl && (
                      <button
                        type="button"
                        onClick={() => handleAddSubfieldToField(field.id)}
                        title={`Add subfield to =${field.tag}${total > 1 ? ` #${occ}` : ''}`}
                        className="px-1.5 py-0.5 text-[11px] font-mono font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] hover:text-[#0F4C81] dark:hover:text-blue-300 cursor-pointer"
                      >
                        + $
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedFieldId(isExpanded ? null : field.id)}
                      title={isExpanded ? 'Collapse editor' : 'Edit field & subfields'}
                      className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-[#EAEAEA] dark:hover:bg-[#252A33] cursor-pointer"
                    >
                      {isExpanded ? <X className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDuplicateField(idx)}
                      title="Duplicate this field occurrence"
                      className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-[#EAEAEA] dark:hover:bg-[#252A33] cursor-pointer"
                    >
                      <CopyPlus className="h-3 w-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteField(field.id)}
                      title={`Delete =${field.tag}${total > 1 ? ` #${occ}` : ''}`}
                      className="p-1 rounded text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Interactive 40-Char =008 Visual Fixed-Field Helper Drawer */}
                {field.tag === '008' && open008FieldId === field.id && (() => {
                  const info008 = parse008Fields(field.value);
                  return (
                    <div className="mx-3 mb-2 p-2.5 rounded border border-[#0F4C81]/35 dark:border-blue-500/35 bg-[#F4F8FC] dark:bg-[#141A22] flex flex-col gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[11px] uppercase tracking-wider text-[#0F4C81] dark:text-blue-300">
                          =008 Fixed-Length Data Elements ({info008.rawLength}/40 chars)
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const rebuilt = autoBuild008FromRecordFields(
                                structured.leader,
                                structured.fields,
                              );
                              handleUpdateField(field.id, { value: rebuilt });
                            }}
                            className="px-2 py-0.5 rounded bg-[#0F4C81] hover:bg-[#0B3B66] dark:bg-blue-600 text-white font-medium text-[11px] cursor-pointer"
                          >
                            Auto-Fill 008 from Record
                          </button>
                          {onApply008ToAll && (
                            <HoverTip
                              side="left"
                              text="Queues a Batch 008 rule applying this record's Country (15–17), Form (23), Language (35–37) & Nature (24) across ALL records while preserving each record's own publication year."
                            >
                              <button
                                type="button"
                                onClick={() => onApply008ToAll(info008.raw40)}
                                className="px-2 py-0.5 rounded border border-[#0F4C81] dark:border-blue-500 bg-white dark:bg-[#1B1E23] text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white font-medium text-[11px] cursor-pointer"
                              >
                                Apply Country/Form/Lang to All →
                              </button>
                            </HoverTip>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 06 · Pub Date Status</span>
                          <select
                            aria-label="008 position 06 publication status"
                            value={info008.pubStatus}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(field.value, 6, e.target.value, 1),
                              })
                            }
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                          >
                            {!MARC_008_PUB_STATUS_OPTIONS.some((o) => o.code === info008.pubStatus) && (
                              <option value={info008.pubStatus}>{info008.pubStatus} — Custom</option>
                            )}
                            {MARC_008_PUB_STATUS_OPTIONS.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 07–10 · Date 1 (Pub Year)</span>
                          <input
                            type="text"
                            aria-label="008 position 07-10 date 1"
                            maxLength={4}
                            value={info008.date1.trim()}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(
                                  field.value,
                                  7,
                                  e.target.value.replace(/[^0-9u ]/gi, ''),
                                  4,
                                ),
                              })
                            }
                            placeholder="e.g. 2025"
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                          />
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 11–14 · Date 2 (End / 9999)</span>
                          <input
                            type="text"
                            aria-label="008 position 11-14 date 2"
                            maxLength={4}
                            value={info008.date2.trim()}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(
                                  field.value,
                                  11,
                                  e.target.value.replace(/[^0-9u ]/gi, ''),
                                  4,
                                ),
                              })
                            }
                            placeholder="blank or 9999"
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] font-mono text-[11px] text-zinc-900 dark:text-zinc-100"
                          />
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 15–17 · Country / Place</span>
                          <select
                            aria-label="008 position 15-17 country"
                            value={info008.country}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(field.value, 15, e.target.value, 3),
                              })
                            }
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                          >
                            {!MARC_COUNTRY_OPTIONS.some((o) => o.code === info008.country) && (
                              <option value={info008.country}>
                                {info008.country.trim() || '(blank)'} — Custom
                              </option>
                            )}
                            {MARC_COUNTRY_OPTIONS.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 23 · Form of Item</span>
                          <select
                            aria-label="008 position 23 form of item"
                            value={info008.formOfItem}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(field.value, 23, e.target.value, 1),
                              })
                            }
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                          >
                            {!MARC_008_FORM_OPTIONS.some((o) => o.code === info008.formOfItem) && (
                              <option value={info008.formOfItem}>{info008.formOfItem} — Custom</option>
                            )}
                            {MARC_008_FORM_OPTIONS.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 35–37 · Language (Koha)</span>
                          <select
                            aria-label="008 position 35-37 language"
                            value={info008.language}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(field.value, 35, e.target.value, 3),
                              })
                            }
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                          >
                            {!MARC_LANGUAGE_OPTIONS.some((o) => o.code === info008.language) && (
                              <option value={info008.language}>
                                {info008.language.trim() || '(blank)'} — Custom
                              </option>
                            )}
                            {MARC_LANGUAGE_OPTIONS.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 24 · Nature (Thesis/Ref)</span>
                          <select
                            aria-label="008 position 24 nature of contents"
                            value={info008.natureOfContents}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(field.value, 24, e.target.value, 1),
                              })
                            }
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                          >
                            {!MARC_008_NATURE_OPTIONS.some((o) => o.code === info008.natureOfContents) && (
                              <option value={info008.natureOfContents}>
                                {info008.natureOfContents} — Custom
                              </option>
                            )}
                            {MARC_008_NATURE_OPTIONS.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 29 · Conference</span>
                          <select
                            aria-label="008 position 29 conference"
                            value={info008.conference}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(field.value, 29, e.target.value, 1),
                              })
                            }
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                          >
                            {!MARC_008_CONFERENCE_OPTIONS.some((o) => o.code === info008.conference) && (
                              <option value={info008.conference}>{info008.conference} — Custom</option>
                            )}
                            {MARC_008_CONFERENCE_OPTIONS.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 33 · Literary Form</span>
                          <select
                            aria-label="008 position 33 literary form"
                            value={info008.literaryForm}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(field.value, 33, e.target.value, 1),
                              })
                            }
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                          >
                            {!MARC_008_LITERARY_FORM_OPTIONS.some((o) => o.code === info008.literaryForm) && (
                              <option value={info008.literaryForm}>{info008.literaryForm} — Custom</option>
                            )}
                            {MARC_008_LITERARY_FORM_OPTIONS.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[11px] font-mono text-zinc-500">Pos 39 · Cataloging Source</span>
                          <select
                            aria-label="008 position 39 cataloging source"
                            value={info008.catalogingSource}
                            onChange={(e) =>
                              handleUpdateField(field.id, {
                                value: patch008Range(field.value, 39, e.target.value, 1),
                              })
                            }
                            className="px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-[11px] text-zinc-900 dark:text-zinc-100"
                          >
                            {!MARC_008_SOURCE_OPTIONS.some((o) => o.code === info008.catalogingSource) && (
                              <option value={info008.catalogingSource}>
                                {info008.catalogingSource} — Custom
                              </option>
                            )}
                            {MARC_008_SOURCE_OPTIONS.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="px-2 py-1 rounded bg-white dark:bg-[#181B20] border border-[#DDE6F0] dark:border-[#242C38] font-mono text-[11px] text-zinc-700 dark:text-zinc-300 overflow-x-auto whitespace-pre">
                        =008  {info008.raw40}
                      </div>
                    </div>
                  );
                })()}

                {/* Inline Authority & Linked Data Lookup Drawer (LCNAF / LCSH / VIAF / OCLC FAST / Wikidata) */}
                {authFieldId === field.id && (
                  <div className="mx-3 mb-2 p-2.5 rounded border border-[#0F4C81]/40 dark:border-blue-500/40 bg-[#F4F8FC] dark:bg-[#161D28] flex flex-col gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label="Authority source type"
                        value={authKind}
                        onChange={(e) => {
                          const nextK = e.target.value as 'author' | 'subject' | 'wikidata';
                          setAuthKind(nextK);
                          // Wikidata does not use LC `--` subdivisions (e.g. "Political science--Anthropological aspects")
                          const cleanedQuery =
                            nextK === 'wikidata' && authQuery.includes('--')
                              ? authQuery.split('--')[0].trim()
                              : authQuery;
                          if (cleanedQuery !== authQuery) setAuthQuery(cleanedQuery);
                          runAuthoritySearch(cleanedQuery, nextK);
                        }}
                        className="rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-1.5 py-1 text-[11px] font-medium text-zinc-800 dark:text-zinc-200"
                      >
                        <option value="author">Author (LCNAF + VIAF + Wikidata)</option>
                        <option value="subject">Subject (LCSH + OCLC FAST + Wikidata)</option>
                        <option value="wikidata">Wikidata ($1 Linked Data URI)</option>
                      </select>
                      <input
                        type="text"
                        value={authQuery}
                        onChange={(e) => setAuthQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') runAuthoritySearch(authQuery, authKind);
                        }}
                        placeholder="Type author or subject heading…"
                        className="flex-1 min-w-[160px] rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81]"
                      />
                      <button
                        type="button"
                        disabled={authLoading || authQuery.trim().length < 2}
                        onClick={() => runAuthoritySearch(authQuery, authKind)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F4C81] dark:bg-blue-600 text-white text-[11px] font-medium disabled:opacity-45 cursor-pointer"
                      >
                        {authLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />}
                        <span>Search</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthFieldId(null)}
                        aria-label="Close authority lookup"
                        className="p-1 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {authLoading ? (
                      <div className="text-[11px] text-zinc-500 flex items-center gap-1.5 py-1">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>Querying LCNAF/LCSH, VIAF, OCLC FAST &amp; Wikidata…</span>
                      </div>
                    ) : authResults.length > 0 ? (
                      <ul className="divide-y divide-[#E5E5E5] dark:divide-[#262B33] rounded border border-[#D8D8D8] dark:border-[#323842] bg-white dark:bg-[#141619] max-h-44 overflow-y-auto">
                        {authResults.map((hit, hIdx) => (
                          <li
                            key={`${hit.source}-${hit.uri}-${hIdx}`}
                            className="px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-[#F7F9FB] dark:hover:bg-[#1A2029]"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-1 py-0.5 rounded bg-[#E8EEF5] dark:bg-[#1E293B] text-[#0F4C81] dark:text-blue-300 font-mono text-[11px] font-semibold shrink-0">
                                  {hit.source}
                                </span>
                                <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                  {hit.label}
                                </span>
                              </div>
                              {(hit.description || hit.uri) && (
                                <div className="font-mono text-[11px] text-zinc-500 truncate mt-0.5">
                                  {hit.description ? `${hit.description} · ` : ''}
                                  {hit.fastCode || hit.uri}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => applyAuthoritySuggestion(field.id, hit)}
                              className="px-2 py-0.5 rounded border border-[#0F4C81] dark:border-blue-500 text-[#0F4C81] dark:text-blue-300 hover:bg-[#0F4C81] hover:text-white text-[11px] font-medium cursor-pointer shrink-0"
                            >
                              {hit.scheme === 'wikidata' ? '+ $1 URI' : 'Apply'}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="text-[11px] text-zinc-500">
                        No authority matches for <strong>{authQuery || 'this query'}</strong> — try a single author name (e.g. <em>Last, First</em>) or shorter subject heading and click <strong>Search</strong>.
                      </div>
                    )}
                  </div>
                )}

                {/* Expanded Inline Field & Subfield Editor */}
                {isExpanded && (
                  <div className="px-4 pb-3 pt-2 border-t border-[#E0E7F0] dark:border-[#263040] flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1 text-[11px] text-zinc-500">
                        <span>Tag</span>
                        <input
                          type="text"
                          maxLength={3}
                          value={field.tag}
                          onChange={(e) => handleUpdateField(field.id, { tag: e.target.value })}
                          className="w-14 font-mono text-xs px-1.5 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100"
                        />
                      </label>

                      {!field.isControl && (
                        <>
                          <label className="flex items-center gap-1 text-[11px] text-zinc-500">
                            <span>Ind1</span>
                            <input
                              type="text"
                              maxLength={1}
                              value={field.ind1}
                              onChange={(e) => handleUpdateField(field.id, { ind1: e.target.value })}
                              className="w-9 font-mono text-xs text-center px-1 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100"
                            />
                          </label>
                          <label className="flex items-center gap-1 text-[11px] text-zinc-500">
                            <span>Ind2</span>
                            <input
                              type="text"
                              maxLength={1}
                              value={field.ind2}
                              onChange={(e) => handleUpdateField(field.id, { ind2: e.target.value })}
                              className="w-9 font-mono text-xs text-center px-1 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100"
                            />
                          </label>
                        </>
                      )}

                      {total > 1 && (
                        <span className="text-[11px] font-mono text-zinc-500 ml-auto">
                          Editing occurrence #{occ} of {total}
                        </span>
                      )}
                    </div>

                    {field.isControl ? (
                      <input
                        type="text"
                        value={field.value}
                        onChange={(e) => handleUpdateField(field.id, { value: e.target.value })}
                        className="w-full font-mono text-xs px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100"
                      />
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        {field.subfields.map((sf, sfIdx) => {
                          const isSfDragged =
                            dragSf?.fieldId === field.id && dragSf.idx === sfIdx;
                          const sfDropBefore =
                            dragSf?.fieldId === field.id &&
                            overSfIdx === sfIdx &&
                            dragSf.idx > sfIdx;
                          const sfDropAfter =
                            dragSf?.fieldId === field.id &&
                            overSfIdx === sfIdx &&
                            dragSf.idx < sfIdx;
                          return (
                          <div
                            key={sf.id}
                            draggable={armedSf?.fieldId === field.id && armedSf.idx === sfIdx}
                            onDragStart={(e) => {
                              if (armedSf?.fieldId !== field.id || armedSf.idx !== sfIdx) {
                                e.preventDefault();
                                return;
                              }
                              e.stopPropagation();
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData(REORDER_MIME, `sf:${field.id}:${sfIdx}`);
                              setDragSf({ fieldId: field.id, idx: sfIdx });
                            }}
                            onDragOver={(e) => {
                              if (dragSf?.fieldId !== field.id) return;
                              e.preventDefault();
                              e.stopPropagation();
                              e.dataTransfer.dropEffect = 'move';
                              if (overSfIdx !== sfIdx) setOverSfIdx(sfIdx);
                            }}
                            onDrop={(e) => {
                              if (dragSf?.fieldId !== field.id) return;
                              e.preventDefault();
                              e.stopPropagation();
                              handleReorderSubfield(field.id, dragSf.idx, sfIdx);
                              setDragSf(null);
                              setOverSfIdx(null);
                              setArmedSf(null);
                            }}
                            onDragEnd={(e) => {
                              e.stopPropagation();
                              setDragSf(null);
                              setOverSfIdx(null);
                              setArmedSf(null);
                            }}
                            className={`flex items-center gap-1.5 rounded ${
                              isSfDragged ? 'opacity-45' : ''
                            } ${
                              sfDropBefore
                                ? 'border-t-2 border-t-[#0F4C81] dark:border-t-blue-400 pt-0.5'
                                : sfDropAfter
                                  ? 'border-b-2 border-b-[#0F4C81] dark:border-b-blue-400 pb-0.5'
                                  : ''
                            }`}
                          >
                            <button
                              type="button"
                              onMouseDown={() => setArmedSf({ fieldId: field.id, idx: sfIdx })}
                              onMouseUp={() => setArmedSf(null)}
                              onKeyDown={(e) => {
                                if (e.altKey && e.key === 'ArrowUp' && sfIdx > 0) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleReorderSubfield(field.id, sfIdx, sfIdx - 1);
                                } else if (
                                  e.altKey &&
                                  e.key === 'ArrowDown' &&
                                  sfIdx < field.subfields.length - 1
                                ) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleReorderSubfield(field.id, sfIdx, sfIdx + 1);
                                }
                              }}
                              title="Drag to reorder subfield (or Alt+↑ / Alt+↓)"
                              aria-label={`Drag to reorder subfield $${sf.code}`}
                              className="p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-grab active:cursor-grabbing shrink-0"
                            >
                              <GripVertical className="h-3 w-3" />
                            </button>

                            <div className="inline-flex items-center rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] px-1.5 shrink-0">
                              <span className="font-mono text-xs font-semibold text-[#B91C1C] dark:text-[#F87171]">
                                $
                              </span>
                              <input
                                type="text"
                                maxLength={1}
                                aria-label="Subfield code"
                                value={sf.code}
                                onChange={(e) =>
                                  handleUpdateSubfield(field.id, sf.id, { code: e.target.value })
                                }
                                className="w-5 font-mono text-xs py-1 bg-transparent text-zinc-900 dark:text-zinc-100 focus:outline-none text-center"
                              />
                            </div>

                            <input
                              type="text"
                              aria-label={`Subfield $${sf.code} value`}
                              value={sf.value}
                              onChange={(e) =>
                                handleUpdateSubfield(field.id, sf.id, { value: e.target.value })
                              }
                              placeholder="Subfield value…"
                              className="flex-1 min-w-0 font-mono text-xs px-2 py-1 rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F4C81]"
                            />

                            <button
                              type="button"
                              disabled={sfIdx === 0}
                              onClick={() => handleMoveSubfield(field.id, sfIdx, -1)}
                              title="Move subfield up"
                              className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-25 cursor-pointer"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={sfIdx === field.subfields.length - 1}
                              onClick={() => handleMoveSubfield(field.id, sfIdx, 1)}
                              title="Move subfield down"
                              className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-25 cursor-pointer"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSubfield(field.id, sf.id)}
                              title={`Remove $${sf.code}`}
                              className="p-1 text-zinc-400 hover:text-rose-600 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                          );
                        })}

                        <div className="pt-1 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => handleAddSubfieldToField(field.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-700 dark:text-zinc-300 hover:border-[#0F4C81] cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Add Subfield to ={field.tag}{total > 1 ? ` #${occ}` : ''}</span>
                          </button>

                          {structuredDirty && (
                            <button
                              type="button"
                              onClick={handleApplyStructured}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-[#0F4C81] dark:bg-blue-600 text-white hover:bg-[#0B3B66] cursor-pointer"
                            >
                              <Save className="h-3 w-3" />
                              <span>Apply Record Changes</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Add new field bar */}
          <div className="px-3 py-2.5 bg-[#FAFAFA] dark:bg-[#171A20] flex items-center justify-between">
            <button
              type="button"
              onClick={handleAddNewField}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-[#CECECE] dark:border-[#323842] bg-white dark:bg-[#20242B] text-zinc-800 dark:text-zinc-200 hover:border-[#0F4C81] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Field to Record</span>
            </button>

            {structuredDirty && (
              <span className="text-[11px] text-amber-700 dark:text-amber-400">
                Unsaved edits — click Apply Changes to update preview &amp; diff
              </span>
            )}
          </div>
        </div>
      ) : rawEditing ? (
        /* MODE 2A: RAW TEXTAREA EDITOR */
        <textarea
          value={rawDraft}
          onChange={(e) => setRawDraft(e.target.value)}
          spellCheck={false}
          aria-label={`Edit MARC record ${recordIndex + 1} raw text`}
          className="flex-1 w-full p-4 font-mono text-xs leading-[1.65] bg-white dark:bg-[#141619] text-zinc-900 dark:text-zinc-100 resize-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F4C81] dark:focus-visible:ring-blue-400"
        />
      ) : (
        /* MODE 2B: SYNTAX-HIGHLIGHTED RAW VIEWER */
        <div className="flex-1 overflow-auto font-mono text-xs leading-[1.65]">
          <table className="w-full border-collapse">
            <tbody>
              {rawLines.map((line, i) => (
                <tr key={i} className="hover:bg-[#F5F7FA] dark:hover:bg-[#1B1F26]">
                  <td className="select-none w-11 text-right pr-3 pl-2 py-0.5 text-[11px] text-zinc-400 dark:text-zinc-600 border-r border-[#EBEBEB] dark:border-[#232830] align-top tabular-nums">
                    {i + 1}
                  </td>
                  <td className="pl-3 pr-4 py-0.5 whitespace-pre-wrap break-words align-top">
                    {renderMarcLine(line)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
