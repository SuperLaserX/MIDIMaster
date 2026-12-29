// Nord Modular G2: the messages of its USB interface, as its OS 1.62 takes and sends them (read there and tried in our
// emulator; docs/devices/clavia-nord-modular-g2.md). No screen, no unit.
//
// To the unit      length (2 bytes, everything), message, CRC-16. Message: 1, 28 + slot (4: performance and settings; 30 + slot
//                  for a value, which gets no answer), version of the slot, commands. Commands with a version other than the slot's are passed over.
// From the unit    up to 15 bytes in one packet of the interrupt pipe (length and 2 in the first byte); a longer one is announced
//                  there (1, length) and follows on the bulk pipe.
import { crc16, NAME_LEN, cleanName } from './clavia-g2-format.js';

export const VENDOR = 0x0ffc, PRODUCT = 0x0002, INTERFACE = 0;
export const ANY = 0x53; // a version the unit does not compare
export const PERF = 4; // in place of a slot

export const frame = (m) => { const n = m.length + 4, c = crc16(m); return Uint8Array.from([n >> 8, n & 255, ...m, c >> 8, c & 255]); };
/** Puts the packets of the two pipes together again, in the order the unit announced them. */
export class Packets {
  constructor(on) { this.on = on; this.clear(); }
  clear() { this.queue = []; this.data = []; }
  interrupt(p) { const t = p[0] & 15; if (t === 2) this.queue.push({ m: Array.from(p.slice(1, 1 + (p[0] >> 4))) }); else if (t === 1) this.queue.push({ n: p[1] << 8 | p[2] }); else return; this.flush(); }
  bulk(p) { if (!p.length) return; for (const x of p) this.data.push(x); this.flush(); }
  flush() {
    while (this.queue.length) {
      const q = this.queue[0]; let m = q.m; if (!m) { if (this.data.length < q.n) return; m = this.data.splice(0, q.n); } this.queue.shift();
      if (m.length > 2 && crc16(m, 0, m.length - 2) === (m.at(-2) << 8 | m.at(-1))) this.on(m.slice(0, -2)); else { this.data = this.queue.length ? this.data : []; this.on(null); }
    }
    if (this.data.length > 200000) this.data = [];
  }
}
export const name16 = (t) => { const s = cleanName(t), o = [...s].map((c) => c.charCodeAt(0)); if (o.length < NAME_LEN) o.push(0); return o; };
/** A name inside a message: [text, where it ends]. */
export const nameAt = (d, at) => { let i = at, s = ''; while (i < at + NAME_LEN && d[i]) s += String.fromCharCode(d[i++]); return [s, i < at + NAME_LEN ? i + 1 : i]; };

const to = (slot, version, ...m) => [1, 0x28 | slot, version, ...m], perf = (...m) => to(PERF, ANY, ...m);
export const ask = {
  start: () => perf(0x7d, 0), stop: () => perf(0x7d, 1), text: (slot) => to(slot, ANY, 0x6e), version: (slot) => perf(0x35, slot), patch: (slot) => to(slot, ANY, 0x3c), patchName: (slot) => to(slot, ANY, 0x28),
  perf: () => perf(0x10), globals: () => perf(0x5e), settings: () => perf(0x02), voices: () => perf(0x04), load: (slot, area) => to(slot, ANY, 0x71, area),
  names: (type, bank, place) => perf(0x14, type, bank, place), item: (type, bank, place) => perf(0x17, type, bank, place),
};
export const edit = {
  /** Commands for the patch in a slot. */
  slot: (slot, version, ...commands) => to(slot, version, ...commands.flat()),
  perf: (...commands) => perf(...commands.flat()),
  upload: (slot, name, bytes) => to(slot, ANY, 0x37, 0, 0, 0, ...name16(name), ...bytes),
  performance: (name, bytes) => perf(0x1a, 0x29, ...name16(name), ...bytes),
  value: (slot, version, t, value, variation) => [1, 0x30 | slot, version, 0x40, t.area, t.module, t.param, value, variation], // no answer
  clock: (what, value) => perf(0x3f, 0xff, what, value), // 0 running, 1 tempo, 2 knobs work on the global pages
  focus: (slot) => perf(0x09, slot),
  settings: (bytes) => perf(...bytes),
  /** A knob of the global pages, or nothing on it (t null). */
  global: (k, t) => (t ? perf(0x1c, t.area << 2 | t.slot << 4 | (t.led ? 0x40 : 0), t.module, t.param, k >> 8, k & 255) : perf(0x1d, k >> 8, k & 255)),
  perfName: (name) => perf(0x29, ...name16(name)), mode: (performance) => perf(0x3e, performance ? 1 : 0, 1),
  load: (slot, bank, place) => perf(0x0a, slot, bank, place), store: (slot, bank, place) => perf(0x0b, slot, bank, place), clear: (type, bank, place) => perf(0x0c, type, bank, place, 0),
  /** A patch or performance straight into the memory; `body`: what a file holds after its text head. */
  item: (type, bank, place, name, body) => { const n = body.length + 1; return perf(0x19, type, bank, place, ...name16(name), n >> 8, n & 255, 0x17, 0, ...body); },
};
/** Why a message may not go out, or ''. Only what is named here ever goes: the unit has commands that erase banks, restore defaults and format. */
const KNOWN = { system: [0x7d, 0x35, 0x10, 0x5e, 0x02, 0x04, 0x14, 0x17, 0x1a, 0x3f, 0x09, 0x03, 0x0a, 0x0b, 0x0c, 0x19, 0x07, 0x0f, 0x11, 0x3e, 0x1c, 0x1d, 0x29], slot: [0x3c, 0x28, 0x6e, 0x71, 0x37, 0x40, 0x21, 0x27, 0x6f, 0x69, 0x30, 0x31, 0x32, 0x33, 0x34, 0x2a, 0x2b, 0x42, 0x50, 0x51, 0x54, 0x22, 0x23, 0x25, 0x26, 0x43, 0x4d, 0x6a] };
export function refused(m) {
  if (m[0] !== 1 || !(m[1] & 0x20) || (m[1] & 7) > PERF) return 'not a message for the G2'; const c = m[3];
  return KNOWN[(m[1] & 7) === PERF ? 'system' : 'slot'].includes(c) ? '' : `command ${c?.toString(16)} is not used here`;
}

// ---- what the unit says
export const slotOf = (m) => m[1] & 7, isAnswer = (m) => m[0] === 1 && !!(m[1] & 8), isDone = (m) => m[3] === 0x7f, isError = (m) => m[3] === 0x7e;
/** The list of names: { list: [[bank, place, name, category]], more }. */
export function namesIn(m) {
  const out = []; let at = m.indexOf(0x16, 3) + 3, bank = 0, place = -1; if (at < 3) return { list: out, more: false };
  while (at < m.length) {
    const c = m[at]; if (c === 4) return { list: out, more: false, end: true }; if (c === 5) return { list: out, more: true, bank, place };
    if (c === 3) { bank = m[at + 1]; place = m[at + 2]; at += 3; } else if (c === 1) { place = m[at + 1]; at += 2; } else if (c === 2) { place += 2; at++; } else place++;
    const [name, end] = nameAt(m, at); out.push([bank, place, name, m[end]]); at = end + 1;
  }
  return { list: out, more: false };
}
/** A stored item: { type, bank, place, name, body } (the body as in a file), or null for an empty place. */
export function itemIn(m) { if (m[3] !== 0x19) return null; const [name, at] = nameAt(m, 7), n = m[at] << 8 | m[at + 1]; return { type: m[4], bank: m[5], place: m[6], name, body: m.slice(at + 4, at + 3 + n) }; }
/** What a load, store or clear came to: 0D at the end of the answer. 0 loaded, 1 empty, 2 stored, 3 no such place, 4 memory protected, 5 cleared. */
export function resultIn(m) { const i = m.length - 6; return m[i] !== 0x0d || i < 3 ? null : { type: m[i + 1], bank: m[i + 2], place: m[i + 3], code: m[i + 5] }; }
/** Did an item go into the memory? */
export const itemKept = (m) => m[3] === 0x18 && m[4] === 0;
/** Section 29 (the name of the performance) and what follows. */
export function perfIn(m) { const at = m.indexOf(0x29, 3); if (at < 0) return null; const [name, end] = nameAt(m, at + 1); return { name, rest: m.slice(end) }; }

/** News of the unit's own accord: [{ what, slot, ... }]. */
export function news(m) {
  if (m[0] !== 1 || m[1] & 8) return []; const slot = slotOf(m), v = m[2], c = m[3], out = [];
  if (c === 0x40 && slot < 4) return [{ what: 'value', slot, version: v, area: m[4], module: m[5], param: m[6], value: m[7], variation: m[8] }];
  if (c === 0x6a) return [{ what: 'variation', slot, version: v, variation: m[4] }];
  if (c === 0x3f) return [{ what: 'clock', key: ['run', 'tempo', 'global'][m[5]], value: m[6] }];
  if (c === 0x09) return [{ what: 'focus', slot: m[4] }];
  if (c === 0x29) return [{ what: 'perf' }];
  if (c === 0x05) return [{ what: 'voices', list: m.slice(4, 8) }];
  if (c === 0x1f || c === 0x36 || c === 0x38) { for (let i = c === 0x1f ? 5 : 3; i + 2 < m.length && (m[i] === 0x36 || m[i] === 0x38); i += 3) out.push({ what: 'patch', slot: m[i + 1], version: m[i + 2] }); if (c === 0x1f) out.push({ what: 'perf' }); return out; }
  if (slot < 4 && [0x21, 0x22, 0x23, 0x25, 0x26, 0x27, 0x42, 0x43, 0x44, 0x4d, 0x62, 0x60, 0x65, 0x69].includes(c)) return [{ what: 'changed', slot, version: v }];
  return [];
}
