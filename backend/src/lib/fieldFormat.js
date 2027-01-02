const CONTROL_TAGS = new Set(['LDR', '001', '002', '003', '004', '005', '006', '007', '008', '009']);
const FIXED_BLANK_TAGS = new Set(['LDR', '006', '007', '008']);

export function isControlTag(tag) {
  return CONTROL_TAGS.has(tag);
}

// Renders the portion of a field that follows the tag, e.g. `10$aTitle :$bSubtitle /`
// for data fields, or the raw value for control fields / LDR.
// Flattens line breaks (so multi-line abstracts/TOCs never truncate in line-oriented .mrk)
// and escapes literal '$' (and literal mnemonic tokens) to MarcEdit escapes.
function escapeMnemonic(val) {
  return String(val ?? '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\{(dollar|lcub|rcub)\}/g, '{lcub}$1{rcub}')
    .replace(/\$/g, '{dollar}');
}

export function formatFieldContent(field) {
  if (isControlTag(field.tag)) {
    return String(field.value ?? '').replace(/\r\n|\r|\n/g, ' ');
  }
  const ind1 = field.ind1 === ' ' || !field.ind1 ? '\\' : field.ind1;
  const ind2 = field.ind2 === ' ' || !field.ind2 ? '\\' : field.ind2;
  const subfields = (field.subfields || [])
    .map((sf) => `$${sf.code}${escapeMnemonic(sf.value)}`)
    .join('');
  return `${ind1}${ind2}${subfields}`;
}

function unescapeMnemonic(val) {
  return String(val || '')
    .replace(/\{dollar\}/g, '$')
    .replace(/\{lcub\}/g, '{')
    .replace(/\{rcub\}/g, '}');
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

      // Allow literal currency like `$c$49.99`, `$c$5`, or `$cUS $49.99` inside price subfields
      // (020/022/024 $c, 365 $b, 952 $g/$v) without EVER swallowing numeric subfields like
      // 082 $a$223, 100 $a$6880-01, $a$81.1, or $a$012345.
      const isPriceSubfield =
        current &&
        ((current.code === 'c' && (tag === '020' || tag === '022' || tag === '024')) ||
          (tag === '365' && current.code === 'b') ||
          (tag === '952' && (current.code === 'g' || current.code === 'v')));
      const looksLikePriceAmount =
        next !== undefined &&
        /^[0-9]/.test(next) &&
        /^\d+(?:,\d{3})*(?:\.\d{1,2})?(?:[\s).,;/-]|$)/.test(rest.slice(i + 1));
      const isCurrencyLiteral =
        ch === '$' &&
        isPriceSubfield &&
        looksLikePriceAmount &&
        (current.value.length === 0 ||
          /(?:^|[\s(])(?:US|CA|AU|NZ|HK|SG|USD|CAD|AUD)?\s*$/i.test(current.value));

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
