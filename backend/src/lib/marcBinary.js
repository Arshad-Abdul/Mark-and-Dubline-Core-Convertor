const FIELD_TERMINATOR = 0x1e;
const RECORD_TERMINATOR = 0x1d;
const SUBFIELD_DELIMITER = '\x1f';

const FIELD_TERMINATOR_CHAR = '\x1e';
const RECORD_TERMINATOR_CHAR = '\x1d';

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });

function decodeBytes(buf, preferUtf8) {
  if (preferUtf8) {
    try {
      return utf8FatalDecoder.decode(buf);
    } catch {
      return buf.toString('latin1');
    }
  }
  // Many real-world exports contain valid UTF-8 even when leader[9] was left blank.
  try {
    return utf8FatalDecoder.decode(buf);
  } catch {
    return buf.toString('latin1');
  }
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
    if (!recordLength || recordLength < 25 || offset + recordLength > buf.length) break;

    const recordBuf = buf.subarray(offset, offset + recordLength);
    records.push(parseOneRecord(recordBuf));
    offset += recordLength;
  }

  return records;
}

function parseOneRecord(recordBuf) {
  const leader = recordBuf.subarray(0, 24).toString('ascii');
  const preferUtf8 = leader[9] === 'a';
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

    const fieldData = decodeBytes(dataBuf.subarray(start, end), preferUtf8);

    if (fieldData.includes(SUBFIELD_DELIMITER)) {
      const ind1 = fieldData[0] ?? ' ';
      const ind2 = fieldData[1] ?? ' ';
      const subfields = fieldData
        .slice(2)
        .split(SUBFIELD_DELIMITER)
        .filter((part) => part.length > 0)
        .map((part) => ({ code: part[0], value: part.slice(1) }));
      fields.push({ tag, ind1, ind2, subfields });
    } else {
      fields.push({ tag, value: fieldData });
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
      fieldText = `${field.value}${FIELD_TERMINATOR_CHAR}`;
    } else {
      const ind1 = field.ind1 ?? ' ';
      const ind2 = field.ind2 ?? ' ';
      const subfieldsText = (field.subfields || [])
        .map((sf) => `${SUBFIELD_DELIMITER}${sf.code}${sf.value ?? ''}`)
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

  const leaderTemplate = (record.leader || ' '.repeat(24)).padEnd(24, ' ').slice(0, 24);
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
