// MARC-8 (ANSEL) -> Unicode (NFC) decoder for legacy ISO 2709 (.mrc) records
// where Leader position 9 is blank (' ') and field bytes are not valid UTF-8.
//
// In MARC-8, combining diacritics (0xE0..0xFE) PRECEDE the base character
// (e.g. 0xE2 + 'a' -> 'a' + U+0301 -> NFC 'á'), whereas Unicode places combining
// marks AFTER the base character.

const MARC8_SPACING_CHARS = new Map([
  [0xa1, '\u0141'], // Ł
  [0xa2, '\u00d8'], // Ø
  [0xa3, '\u0110'], // Đ
  [0xa4, '\u00de'], // Þ
  [0xa5, '\u00c6'], // Æ
  [0xa6, '\u0152'], // Œ
  [0xa7, '\u02b9'], // ʹ (soft sign)
  [0xa8, '\u00b7'], // · (middle dot)
  [0xa9, '\u266d'], // ♭
  [0xaa, '\u00ae'], // ®
  [0xab, '\u00b1'], // ±
  [0xac, '\u01a0'], // Ơ
  [0xad, '\u01af'], // Ư
  [0xae, '\u02bc'], // ʼ (alif)
  [0xb0, '\u02bb'], // ʻ (ayn)
  [0xb1, '\u0142'], // ł
  [0xb2, '\u00f8'], // ø
  [0xb3, '\u0111'], // đ
  [0xb4, '\u00fe'], // þ
  [0xb5, '\u00e6'], // æ
  [0xb6, '\u0153'], // œ
  [0xb7, '\u02ba'], // ʺ (hard sign)
  [0xb8, '\u0131'], // ı (dotless i)
  [0xb9, '\u00a3'], // £
  [0xba, '\u00f0'], // ð
  [0xbc, '\u01a1'], // ơ
  [0xbd, '\u01b0'], // ư
  [0xc0, '\u00b0'], // °
  [0xc1, '\u2113'], // ℓ
  [0xc2, '\u2117'], // ℗ (sound recording copyright)
  [0xc3, '\u00a9'], // ©
  [0xc4, '\u266f'], // ♯
  [0xc5, '\u00bf'], // ¿
  [0xc6, '\u00a1'], // ¡
  [0xc7, '\u00df'], // ß
  [0xc8, '\u20ac'], // €
]);

// ANSEL combining marks (0xE0..0xFE) mapped to Unicode combining code points
const MARC8_COMBINING_MARKS = new Map([
  [0xe0, '\u0309'], // hook above
  [0xe1, '\u0300'], // grave
  [0xe2, '\u0301'], // acute
  [0xe3, '\u0302'], // circumflex
  [0xe4, '\u0303'], // tilde
  [0xe5, '\u0304'], // macron
  [0xe6, '\u0306'], // breve
  [0xe7, '\u0307'], // dot above
  [0xe8, '\u0308'], // diaeresis / umlaut
  [0xe9, '\u030c'], // caron / hacek
  [0xea, '\u030a'], // ring above
  [0xeb, '\ufe20'], // ligature left half
  [0xec, '\ufe21'], // ligature right half
  [0xed, '\u0315'], // comma above right
  [0xee, '\u030b'], // double acute
  [0xef, '\u0310'], // candrabindu
  [0xf0, '\u0327'], // cedilla
  [0xf1, '\u0328'], // ogonek / right hook
  [0xf2, '\u0323'], // dot below
  [0xf3, '\u0324'], // double dot below
  [0xf4, '\u0325'], // ring below
  [0xf5, '\u0333'], // double low line
  [0xf6, '\u0332'], // low line / underscore
  [0xf7, '\u0326'], // comma below
  [0xf8, '\u031c'], // left half ring below
  [0xf9, '\u032e'], // breve below
  [0xfa, '\ufe22'], // double tilde left half
  [0xfb, '\ufe23'], // double tilde right half
  [0xfe, '\u0313'], // high comma centered
]);

/**
 * Heuristic detector: checks whether a non-UTF-8 byte buffer looks like MARC-8 ANSEL
 * (contains ANSEL combining diacritics followed by ASCII letters or ANSEL special letters).
 */
export function looksLikeMarc8(buf) {
  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i];
    if (MARC8_COMBINING_MARKS.has(b) && i + 1 < buf.length) {
      const next = buf[i + 1];
      if ((next >= 0x41 && next <= 0x5a) || (next >= 0x61 && next <= 0x7a) || MARC8_COMBINING_MARKS.has(next)) {
        return true;
      }
    }
    if (MARC8_SPACING_CHARS.has(b)) {
      return true;
    }
  }
  return false;
}

const MARC8_GREEK = new Map([
  [0x61, 'α'],
  [0x62, 'β'],
  [0x63, 'γ'],
]);
const MARC8_SUBSCRIPT = new Map([
  [0x30, '₀'], [0x31, '₁'], [0x32, '₂'], [0x33, '₃'], [0x34, '₄'],
  [0x35, '₅'], [0x36, '₆'], [0x37, '₇'], [0x38, '₈'], [0x39, '₉'],
  [0x28, '₍'], [0x29, '₎'], [0x2b, '₊'], [0x2d, '₋'],
]);
const MARC8_SUPERSCRIPT = new Map([
  [0x30, '⁰'], [0x31, '¹'], [0x32, '²'], [0x33, '³'], [0x34, '⁴'],
  [0x35, '⁵'], [0x36, '⁶'], [0x37, '⁷'], [0x38, '⁸'], [0x39, '⁹'],
  [0x28, '⁽'], [0x29, '⁾'], [0x2b, '⁺'], [0x2d, '⁻'],
]);

/**
 * Decodes a MARC-8 (ANSEL + basic ISO 2022 escape sequences) byte buffer into composed Unicode (NFC).
 */
export function decodeMarc8(buf) {
  let out = '';
  let pendingCombining = '';
  let g0Set = 'ascii'; // 'ascii' | 'greek' | 'sub' | 'sup'

  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i];

    // Handle ISO 2022 escape sequences (ESC + charset selector, e.g. 0x1B 0x67 Greek, 0x1B 0x62 sub, 0x1B 0x70 sup, 0x1B 0x73 ASCII)
    if (b === 0x1b && i + 1 < buf.length) {
      const next = buf[i + 1];
      if (next === 0x67) {
        g0Set = 'greek';
        i += 1;
        continue;
      }
      if (next === 0x62) {
        g0Set = 'sub';
        i += 1;
        continue;
      }
      if (next === 0x70) {
        g0Set = 'sup';
        i += 1;
        continue;
      }
      if (next === 0x73) {
        g0Set = 'ascii';
        i += 1;
        continue;
      }
      // Multi-byte ISO 2022 G0/G1 designator: ESC ( X, ESC ) X, ESC $ 1 (skip sequence cleanly so raw ESC never leaks)
      if ((next === 0x28 || next === 0x29 || next === 0x24) && i + 2 < buf.length) {
        const third = buf[i + 2];
        if (next === 0x28 && third === 0x42) g0Set = 'ascii';
        if (next === 0x24 && (third === 0x28 || third === 0x29) && i + 3 < buf.length) {
          i += 3;
        } else {
          i += 2;
        }
        continue;
      }
      continue;
    }

    const comb = MARC8_COMBINING_MARKS.get(b);
    if (comb !== undefined) {
      pendingCombining += comb;
      continue;
    }

    let base;
    if (b < 0x80) {
      if (g0Set === 'greek' && MARC8_GREEK.has(b)) base = MARC8_GREEK.get(b);
      else if (g0Set === 'sub' && MARC8_SUBSCRIPT.has(b)) base = MARC8_SUBSCRIPT.get(b);
      else if (g0Set === 'sup' && MARC8_SUPERSCRIPT.has(b)) base = MARC8_SUPERSCRIPT.get(b);
      else base = String.fromCharCode(b);
    } else if (MARC8_SPACING_CHARS.has(b)) {
      base = MARC8_SPACING_CHARS.get(b);
    } else {
      // Fallback for extended Latin-1 bytes outside standard ANSEL
      base = String.fromCharCode(b);
    }

    if (pendingCombining) {
      out += base + pendingCombining;
      pendingCombining = '';
    } else {
      out += base;
    }
  }

  if (pendingCombining) {
    out += pendingCombining;
  }

  return out.normalize('NFC');
}
