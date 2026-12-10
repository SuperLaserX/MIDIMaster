// Standard MIDI File reader, enough to pull out SysEx: patch sets are often shipped as .mid files
// that send their dumps (F0 ... F7 events, sometimes split with F7 continuation events).

const u32 = (b, p) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];
const u16 = (b, p) => (b[p] << 8) | b[p + 1];

function varLen(b, p) {
  let v = 0;
  for (let i = 0; i < 4; i++) {
    const x = b[p++];
    v = (v << 7) | (x & 0x7f);
    if (!(x & 0x80)) break;
  }
  return [v, p];
}

export const isSmf = (bytes) => bytes.length > 14 && bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64;

/** Every complete SysEx message in a Standard MIDI File, in track order. */
export function smfSysex(bytes) {
  if (!isSmf(bytes)) return [];
  const tracks = u16(bytes, 10);
  let p = 8 + u32(bytes, 4);
  const out = [];
  for (let t = 0; t < tracks && p + 8 <= bytes.length; t++) {
    const len = u32(bytes, p + 4);
    const isTrack = bytes[p] === 0x4d && bytes[p + 1] === 0x54 && bytes[p + 2] === 0x72 && bytes[p + 3] === 0x6b;
    const end = Math.min(bytes.length, p + 8 + len);
    if (isTrack) {
      let q = p + 8;
      let status = 0;
      let pending = null; // a SysEx being continued by F7 events
      while (q < end) {
        [, q] = varLen(bytes, q); // delta time
        let s = bytes[q];
        if (s & 0x80) q++; else s = status;
        if (s === 0xf0 || s === 0xf7) {
          let n;
          [n, q] = varLen(bytes, q);
          const data = bytes.subarray(q, q + n);
          q += n;
          if (s === 0xf0) pending = [0xf0, ...data];
          else if (pending) pending.push(...data);
          else if (data[0] === 0xf0) pending = [...data]; // "escape" event holding a whole message
          if (pending && pending[pending.length - 1] === 0xf7) { out.push(Uint8Array.from(pending)); pending = null; }
        } else if (s === 0xff) {
          q++;
          let n;
          [n, q] = varLen(bytes, q);
          q += n;
        } else {
          status = s;
          const hi = s & 0xf0;
          q += hi === 0xc0 || hi === 0xd0 ? 1 : 2;
        }
      }
    }
    p = end;
  }
  return out;
}

/** The SysEx messages in a file's bytes: a Standard MIDI File or raw SysEx (.syx). */
export function sysexMessages(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return isSmf(b) ? smfSysex(b) : splitRaw(b);
}

// A message without its F7 (some units send none, e.g. the Prophet-5 MIDI kit's OS 10.5) ends at the next F0, as a
// status byte ends SysEx on the cable: it is kept with an F7 added. One cut off by the end of the file is dropped.
function splitRaw(b) {
  const out = [];
  let start = -1;
  for (let i = 0; i < b.length; i++) {
    if (b[i] === 0xf0) {
      if (start >= 0 && i - start > 1) { const m = new Uint8Array(i - start + 1); m.set(b.subarray(start, i)); m[i - start] = 0xf7; out.push(m); }
      start = i;
    } else if (b[i] === 0xf7 && start >= 0) { out.push(b.slice(start, i + 1)); start = -1; }
  }
  return out;
}

/** Where the data starts when `m` is F0 <MIDI-file length> <data...> F7 with a matching length; else 0. */
function lengthPrefix(m) {
  let v = 0;
  for (let p = 1; p < Math.min(5, m.length); p++) {
    v = (v << 7) | (m[p] & 0x7f);
    if (!(m[p] & 0x80)) return v === m.length - (p + 1) ? p + 1 : 0;
  }
  return 0;
}

/**
 * Messages cut out of a MIDI file as if it were raw SysEx carry each event's length after F0, in
 * place of the manufacturer ID (a 19-byte message reads as maker 13h, a 48-byte one as 30h...).
 * Removes those lengths when every message has one that matches its size, and accept(message)
 * (e.g. "a definition reads it") then holds for more messages than before; without accept, when
 * there are at least 3 messages. Returns the same array when nothing changes.
 */
export function repairSmfLengths(msgs, accept = null) {
  if (!msgs.length) return msgs;
  const cut = msgs.map(lengthPrefix);
  if (cut.some((c) => !c)) return msgs;
  const fixed = msgs.map((m, i) => { const out = new Uint8Array(m.length - cut[i] + 1); out[0] = 0xf0; out.set(m.subarray(cut[i]), 1); return out; });
  if (accept) return fixed.filter(accept).length > msgs.filter(accept).length ? fixed : msgs;
  return msgs.length >= 3 ? fixed : msgs;
}

/**
 * The note events of a Standard MIDI File, in time order: [{ time (seconds), channel, note, on, velocity }] (a note-on
 * with velocity 0 is an off). Tempo changes in any track apply to all (format 1); SMPTE divisions count frames.
 */
export function smfNotes(bytes) {
  if (!isSmf(bytes)) return [];
  const tracks = u16(bytes, 10);
  const division = u16(bytes, 12);
  const smpte = division & 0x8000;
  const tickSeconds = smpte ? 1 / ((256 - (division >> 8)) * (division & 0xff)) : null;
  let p = 8 + u32(bytes, 4);
  const raw = []; // [tick, order, kind, a, b, c]
  const tempos = [];
  let order = 0;
  for (let t = 0; t < tracks && p + 8 <= bytes.length; t++) {
    const len = u32(bytes, p + 4);
    const isTrack = bytes[p] === 0x4d && bytes[p + 1] === 0x54 && bytes[p + 2] === 0x72 && bytes[p + 3] === 0x6b;
    const end = Math.min(bytes.length, p + 8 + len);
    if (isTrack) {
      let q = p + 8;
      let status = 0;
      let tick = 0;
      while (q < end) {
        let dt;
        [dt, q] = varLen(bytes, q);
        tick += dt;
        let s = bytes[q];
        if (s & 0x80) q++; else s = status;
        if (s === 0xf0 || s === 0xf7) { let n; [n, q] = varLen(bytes, q); q += n; continue; }
        if (s === 0xff) {
          const type = bytes[q++];
          let n;
          [n, q] = varLen(bytes, q);
          if (type === 0x51 && n === 3) tempos.push([tick, (bytes[q] << 16) | (bytes[q + 1] << 8) | bytes[q + 2]]);
          q += n;
          continue;
        }
        status = s;
        const hi = s & 0xf0;
        const a = bytes[q], b = bytes[q + 1];
        q += hi === 0xc0 || hi === 0xd0 ? 1 : 2;
        if (hi === 0x90 || hi === 0x80) raw.push({ tick, order: order++, channel: s & 15, note: a, on: hi === 0x90 && b > 0, velocity: b });
      }
    }
    p = end;
  }
  tempos.sort((x, y) => x[0] - y[0]);
  const seconds = (tick) => {
    if (tickSeconds) return tick * tickSeconds;
    let at = 0, us = 500000, s = 0;
    for (const [t, v] of tempos) { if (t >= tick) break; s += ((t - at) * us) / division / 1e6; at = t; us = v; }
    return s + ((tick - at) * us) / division / 1e6;
  };
  return raw.sort((x, y) => x.tick - y.tick || x.order - y.order).map((e) => ({ time: seconds(e.tick), channel: e.channel, note: e.note, on: e.on, velocity: e.velocity }));
}

const vlq = (v) => { const out = [v & 0x7f]; while ((v >>= 7)) out.unshift((v & 0x7f) | 0x80); return out; };
/**
 * A Standard MIDI File from tracks of timed events: { ppq, tempo (microseconds a quarter), tracks: [{ name, events:
 * [{ tick, bytes }], end (the End of Track tick, optional) }] }. One track gives format 0, more format 1 (the tempo in
 * the first track).
 */
export function writeSmf({ ppq = 96, tempo = 500000, tracks }) {
  const chunk = (id, body) => [...id.split('').map((c) => c.charCodeAt(0)), (body.length >>> 24) & 255, (body.length >> 16) & 255, (body.length >> 8) & 255, body.length & 255, ...body];
  const out = chunk('MThd', [0, tracks.length > 1 ? 1 : 0, 0, tracks.length, (ppq >> 8) & 255, ppq & 255]);
  tracks.forEach((tr, k) => {
    const body = [];
    if (tr.name) { const n = [...tr.name].map((c) => c.charCodeAt(0) & 0x7f); body.push(0, 0xff, 0x03, ...vlq(n.length), ...n); }
    if (k === 0) body.push(0, 0xff, 0x51, 0x03, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255);
    let at = 0;
    for (const e of [...tr.events].sort((a, b) => a.tick - b.tick)) { body.push(...vlq(e.tick - at), ...e.bytes); at = e.tick; }
    body.push(...vlq(Math.max(0, (tr.end ?? at) - at)), 0xff, 0x2f, 0x00); // End of Track (at tr.end when given)
    out.push(...chunk('MTrk', body));
  });
  return Uint8Array.from(out);
}

/** The first tempo of a Standard MIDI File (microseconds a quarter), or null. */
export function smfTempo(bytes) {
  if (!isSmf(bytes)) return null;
  let p = 8 + u32(bytes, 4);
  for (let t = 0; t < u16(bytes, 10) && p + 8 <= bytes.length; t++) {
    const end = Math.min(bytes.length, p + 8 + u32(bytes, p + 4));
    for (let q = p + 8; q + 5 < end; q++) if (bytes[q] === 0xff && bytes[q + 1] === 0x51 && bytes[q + 2] === 0x03) return (bytes[q + 3] << 16) | (bytes[q + 4] << 8) | bytes[q + 5];
    p = end;
  }
  return null;
}
