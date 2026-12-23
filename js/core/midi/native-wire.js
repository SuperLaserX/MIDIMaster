// What native MIDI's page side (native.js) and local side (server/midi/) share: the binary form of a MIDI message on
// the local server's WebSocket, and the rules for what may be sent.
//
// Binary frame: [1] [id length, 2 bytes, big endian] [id, UTF-8] [time, float64, big endian] [MIDI bytes]
// time: the host's clock in ms (page to host: when it is due, 0 = now; host to page: when it came).

export const MAX_MESSAGE = 4 << 20; // one MIDI message (SysEx) at most
const KIND = 1;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function encodeMidi(id, time, data) {
  const name = enc.encode(id);
  const out = new Uint8Array(3 + name.length + 8 + data.length);
  const view = new DataView(out.buffer);
  out[0] = KIND;
  view.setUint16(1, name.length);
  out.set(name, 3);
  view.setFloat64(3 + name.length, time);
  out.set(data, 11 + name.length);
  return out;
}

/** {id, time, data}, or null when the bytes are not such a frame. */
export function decodeMidi(bytes) {
  if (bytes.length < 11 || bytes[0] !== KIND) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = view.getUint16(1);
  if (bytes.length < 11 + n) return null;
  return { id: dec.decode(bytes.subarray(3, 3 + n)), time: view.getFloat64(3 + n), data: bytes.slice(11 + n) };
}

/** Data bytes after a status byte (SysEx apart), or -1 for one that may not be sent. */
function dataBytes(st) {
  if (st < 0x80) return -1;
  if (st < 0xc0 || (st >= 0xe0 && st < 0xf0)) return 2;
  if (st < 0xe0) return 1;
  if (st === 0xf1 || st === 0xf3) return 1;
  if (st === 0xf2) return 2;
  if (st === 0xf6 || (st >= 0xf8 && st !== 0xf9 && st !== 0xfd)) return 0;
  return -1;
}

/**
 * The single messages in `data`, checked as Web MIDI's send() does (it takes several in one call and refuses anything
 * incomplete): each starts with its status byte, a SysEx ends with F7. Throws a TypeError otherwise.
 */
export function splitMessages(data) {
  const out = [];
  let i = 0;
  while (i < data.length) {
    const st = data[i];
    if (st === 0xf0) {
      let k = i + 1;
      while (k < data.length && (data[k] < 0x80 || data[k] >= 0xf8)) k++; // real-time bytes may be inside
      if (data[k] !== 0xf7) throw new TypeError(k < data.length ? `A SysEx message holds the status byte ${data[k].toString(16)}.` : 'A SysEx message has no F7 at its end.');
      out.push(data.slice(i, k + 1));
      i = k + 1;
      continue;
    }
    const n = dataBytes(st);
    if (n < 0) throw new TypeError(`Not a MIDI message: it starts with ${st.toString(16)}.`);
    if (i + n >= data.length) throw new TypeError('A MIDI message is incomplete.');
    for (let k = 1; k <= n; k++) if (data[i + k] >= 0x80) throw new TypeError('A MIDI message is incomplete.');
    out.push(data.slice(i, i + n + 1));
    i += n + 1;
  }
  return out;
}
