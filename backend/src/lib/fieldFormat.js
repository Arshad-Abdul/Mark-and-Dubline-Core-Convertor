const CONTROL_TAGS = new Set(['LDR', '001', '002', '003', '004', '005', '006', '007', '008', '009']);
const FIXED_BLANK_TAGS = new Set(['LDR', '006', '007', '008']);

export function isControlTag(tag) {
  return CONTROL_TAGS.has(tag);
}

// Renders the portion of a field that follows the tag, e.g. `10$aTitle :$bSubtitle /`
// for data fields, or the raw value for control fields / LDR.
// Escapes literal '$' inside subfield values to MarcEdit's `{dollar}` token.
export function formatFieldContent(field) {
  if (isControlTag(field.tag)) {
    return field.value ?? '';
  }
  const ind1 = field.ind1 === ' ' || !field.ind1 ? '\\' : field.ind1;
  const ind2 = field.ind2 === ' ' || !field.ind2 ? '\\' : field.ind2;
  const subfields = (field.subfields || [])
    .map((sf) => `$${sf.code}${String(sf.value ?? '').replace(/\$/g, '{dollar}')}`)
    .join('');
  return `${ind1}${ind2}${subfields}`;
}

function unescapeMnemonic(val) {
  return String(val || '').replace(/\{dollar\}/g, '$');
}

// Parses the portion of a field that follows the tag back into a field object.
// Converts MarcEdit `\` blank placeholders in fixed fields (006/007/008) to spaces,
// handles `{dollar}` escapes, and handles literal currency `$` (e.g. `$c$49.99`).
export function parseFieldContent(tag, content) {
  if (isControlTag(tag)) {
    const normalized = FIXED_BLANK_TAGS.has(tag) ? String(content ?? '').replace(/\\/g, ' ') : content;
    return { tag, value: normalized };
  }
  const rawInd1 = content[0] ?? ' ';
  const rawInd2 = content[1] ?? ' ';
  const ind1 = rawInd1 === '\\' ? ' ' : rawInd1;
  const ind2 = rawInd2 === '\\' ? ' ' : rawInd2;
  const rest = content.slice(2);
  const subfields = [];

  if (rest.length > 0) {
    let current = null;
    for (let i = 0; i < rest.length; i += 1) {
      const ch = rest[i];
      const next = rest[i + 1];

      // Allow literal currency like `$c$49.99` or `$c$5` right at the start of a subfield,
      // while NEVER swallowing real empty-to-next subfield boundaries like `$a$eauthor.` or `$a$b$c2026.`
      const isCurrencyLiteral =
        current &&
        current.value.length === 0 &&
        /[0-9]/.test(next) &&
        (current.code === 'c' || /^[0-9.,]/.test(rest[i + 2] || ''));

      const isSubfieldStart =
        ch === '$' &&
        next !== undefined &&
        /[0-9A-Za-z]/.test(next) &&
        !isCurrencyLiteral;

      if (isSubfieldStart) {
        if (current) {
          current.value = unescapeMnemonic(current.value);
          subfields.push(current);
        }
        current = { code: next, value: '' };
        i += 1; // consumed subfield code
      } else if (current) {
        current.value += ch;
      }
    }

    if (current) {
      current.value = unescapeMnemonic(current.value);
      subfields.push(current);
    }
  }

  return { tag, ind1, ind2, subfields };
}
