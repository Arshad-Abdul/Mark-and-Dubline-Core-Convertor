import { isControlTag } from './fieldFormat.js';
import { decodeMarc8, looksLikeMarc8 } from './marc8.js';

const FIELD_TERMINATOR = 0x1e;
const RECORD_TERMINATOR = 0x1d;
const SUBFIELD_DELIMITER = '\x1f';

const FIELD_TERMINATOR_CHAR = '\x1e';
const RECORD_TERMINATOR_CHAR = '\x1d';

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });

function decodeBytes(buf, isUtf8Leader) {
  // Always prefer strict UTF-8 (handles modern UTF-8 exports even when leader[9] was left blank).
  try {
    return utf8FatalDecoder.decode(buf);
  } catch {
    // Non-UTF-8 bytes: if leader[9] is blank (MARC-8) or ANSEL markers are present, decode MARC-8 -> NFC Unicode.
    if (!isUtf8Leader || looksLikeMarc8(buf)) {
      return decodeMarc8(buf);
    }
    return buf.toString('latin1');
  }
}

const DEFAULT_ISO2709_LEADER = '00000nam a2200000 i 4500';

function sanitizeAsciiLeader(raw) {
  const cleaned = String(raw || '')
    .replace(/\\/g, ' ')
    .replace(/[^\x20-\x7e]/g, ' ');
  if (!cleaned.trim()) return DEFAULT_ISO2709_LEADER;
  const chars = cleaned.padEnd(24, ' ').slice(0, 24).split('');
  // Ensure mandatory ISO 2709 structural positions so Koha/MarcEdit/pymarc never reject binary .mrc
  if (chars.slice(5, 9).join('').trim() === '') {
    chars[5] = 'n';
    chars[6] = 'a';
    chars[7] = 'm';
    chars[8] = ' ';
  }
  if (chars[10] !== '2') chars[10] = '2';
  if (chars[11] !== '2') chars[11] = '2';
  if (chars.slice(20, 24).join('') !== '4500') {
    chars[20] = '4';
    chars[21] = '5';
    chars[22] = '0';
    chars[23] = '0';
  }
  return chars.join('');
}

function stripIsoControlDelimiters(val) {
  return String(val ?? '').replace(/[\x1d\x1e\x1f]/g, ' ');
}

// Parses a buffer containing one or more ISO 2709 MARC21 records (.mrc) into
// the canonical record shape: { leader, fields: [{ tag, value }|{ tag, ind1, ind2, subfields }] }
export function parseMarcBinary(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const records = [];
  let offset = 0;

  while (offset < buf.length) {
    // Skip stray leading/inter-record whitespace or newlines
    while (offset < buf.length && (buf[offset] === 0x0a || buf[offset] === 0x0d || buf[offset] === 0x20)) {
      offset += 1;
    }
    if (offset + 24 > buf.length) break;

    const recordLengthStr = buf.subarray(offset, offset + 5).toString('ascii');
    const recordLength = parseInt(recordLengthStr, 10);
    const lengthValid =
      !Number.isNaN(recordLength) &&
      recordLength >= 25 &&
      offset + recordLength <= buf.length &&
      buf[offset + recordLength - 1] === RECORD_TERMINATOR;

    if (lengthValid) {
      const recordBuf = buf.subarray(offset, offset + recordLength);
      records.push(parseOneRecord(recordBuf));
      offset += recordLength;
      continue;
    }

    // Resilient recovery: scan forward to the next 0x1D record terminator instead of
    // silently dropping the rest of the file when one record has a mismatched length prefix.
    const nextTerminator = buf.indexOf(RECORD_TERMINATOR, offset);
    if (nextTerminator === -1) break;
    const recoveredLen = nextTerminator - offset + 1;
    if (recoveredLen >= 25) {
      const recovered = parseOneRecord(buf.subarray(offset, nextTerminator + 1));
      if (recovered.fields.length > 0) {
        records.push(recovered);
      }
    }
    offset = nextTerminator + 1;
  }

  return records;
}

function parseOneRecord(recordBuf) {
  const leader = recordBuf.subarray(0, 24).toString('ascii');
  const isUtf8Leader = leader[9] === 'a';
  const baseAddress = parseInt(leader.slice(12, 17), 10);

  if (Number.isNaN(baseAddress) || baseAddress < 25 || baseAddress > recordBuf.length) {
    return { leader, fields: [] };
  }

  const directoryBuf = recordBuf.subarray(24, baseAddress - 1);
  const dataBuf = recordBuf.subarray(baseAddress);

  const fields = [];
  for (let i = 0; i + 12 <= directoryBuf.length; i += 12) {
    const entry = directoryBuf.subarray(i, i + 12).toString('ascii');
    const tag = entry.slice(0, 3);
    const length = parseInt(entry.slice(3, 7), 10);
    const start = parseInt(entry.slice(7, 12), 10);

    if (Number.isNaN(length) || Number.isNaN(start) || start < 0 || start >= dataBuf.length) {
      continue;
    }

    let end = Math.min(start + length, dataBuf.length);
    if (end > start && dataBuf[end - 1] === FIELD_TERMINATOR) {
      end -= 1;
    }

    const fieldData = decodeBytes(dataBuf.subarray(start, end), isUtf8Leader);

    if (isControlTag(tag)) {
      fields.push({ tag, value: fieldData });
    } else if (fieldData.includes(SUBFIELD_DELIMITER)) {
      const ind1 = fieldData[0] ?? ' ';
      const ind2 = fieldData[1] ?? ' ';
      const subfields = fieldData
        .slice(2)
        .split(SUBFIELD_DELIMITER)
        .filter((part) => part.length > 0)
        .map((part) => ({ code: part[0], value: part.slice(1) }));
      fields.push({ tag, ind1, ind2, subfields });
    } else {
      const ind1 = fieldData[0] ?? ' ';
      const ind2 = fieldData[1] ?? ' ';
      const body = fieldData.slice(2);
      fields.push({
        tag,
        ind1,
        ind2,
        subfields: body ? [{ code: 'a', value: body }] : [],
      });
    }
  }

  return { leader, fields };
}

// Serializes canonical records back into an ISO 2709 binary buffer (UTF-8 encoded).
export function writeMarcBinary(records) {
  const buffers = records.map((rec, idx) => writeOneRecord(rec, idx));
  return Buffer.concat(buffers);
}

function writeOneRecord(record, index) {
  let directory = '';
  const dataBuffers = [];
  let position = 0;
  let hasNonAscii = false;

  for (const field of record.fields || []) {
    let fieldText;
    if (field.value !== undefined) {
      fieldText = `${stripIsoControlDelimiters(field.value)}${FIELD_TERMINATOR_CHAR}`;
    } else {
      const ind1 = field.ind1 && String(field.ind1).length > 0 ? String(field.ind1)[0] : ' ';
      const ind2 = field.ind2 && String(field.ind2).length > 0 ? String(field.ind2)[0] : ' ';
      const subfieldsText = (field.subfields || [])
        .map((sf) => `${SUBFIELD_DELIMITER}${sf.code}${stripIsoControlDelimiters(sf.value)}`)
        .join('');
      fieldText = `${ind1}${ind2}${subfieldsText}${FIELD_TERMINATOR_CHAR}`;
    }

    const fieldBuf = Buffer.from(fieldText, 'utf-8');
    if (fieldBuf.length !== fieldText.length) {
      hasNonAscii = true;
    }

    if (fieldBuf.length > 9999) {
      const err = new Error(
        `Record ${index + 1} field ${field.tag} is ${fieldBuf.length} bytes, exceeding the ISO 2709 binary MARC limit of 9,999 bytes per field. Export as .mrk or MARCXML (.xml) instead.`,
      );
      err.status = 400;
      throw err;
    }

    if (position > 99999) {
      const err = new Error(
        `Record ${index + 1} exceeds the ISO 2709 binary MARC maximum record length of 99,999 bytes. Export as .mrk or MARCXML (.xml) instead.`,
      );
      err.status = 400;
      throw err;
    }

    const tagStr = String(field.tag || '000').padStart(3, '0').slice(0, 3);
    directory += `${tagStr}${String(fieldBuf.length).padStart(4, '0')}${String(position).padStart(5, '0')}`;
    dataBuffers.push(fieldBuf);
    position += fieldBuf.length;
  }

  directory += FIELD_TERMINATOR_CHAR;
  const directoryBuf = Buffer.from(directory, 'ascii');
  const recordTerminatorBuf = Buffer.from([RECORD_TERMINATOR]);
  const dataBuf = Buffer.concat([...dataBuffers, recordTerminatorBuf]);

  const baseAddress = 24 + directoryBuf.length;
  const totalLength = baseAddress + dataBuf.length;

  if (baseAddress > 99999 || totalLength > 99999) {
    const err = new Error(
      `Record ${index + 1} is ${totalLength} bytes, exceeding the ISO 2709 binary MARC limit of 99,999 bytes. Export as .mrk or MARCXML (.xml) instead.`,
    );
    err.status = 400;
    throw err;
  }

  const leaderTemplate = sanitizeAsciiLeader(record.leader);
  const encodingByte = hasNonAscii ? 'a' : leaderTemplate[9];
  const leader =
    String(totalLength).padStart(5, '0') +
    leaderTemplate.slice(5, 9) +
    encodingByte +
    leaderTemplate.slice(10, 12) +
    String(baseAddress).padStart(5, '0') +
    leaderTemplate.slice(17, 24);

  return Buffer.concat([Buffer.from(leader, 'ascii'), directoryBuf, dataBuf]);
}
