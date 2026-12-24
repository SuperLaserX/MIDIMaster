// Evolution EVS-1: messages, dumps and value limits, as OS 1.4 has them (docs/devices/evolution-evs1.md).
//
//   F0 00 20 08 01 <op << 4 | channel> ... F7     channel: the unit's SysEx channel less one (set to 0, it takes them all)
//   op 0  page offset hi lo             one byte, live: user sound's name (page 0-19) or data (20-39), the current group's
//                                       parts (40-47) and name (48), group select (50)
//   op 1  type length length [number] data checksum   a dump, both ways; length in half bytes (7 + 7 bits)
//   op 2  type [number]                 asks for one
//   op 3  a panel key: never used (it can restart the unit)
//   op 4  00 / 01                       the unit's no: refused / cut off. A dump that was taken gets no answer.
// Data travels as half bytes, high first; the checksum is the sum of the bytes & 7Fh.

export const SOUND = 138, GROUP = 82, UTILS = 7, TABLE = 128, SOUNDS = 20, GROUPS = 20, PRESETS = 78;
export const TYPE = { sound: 0, sounds: 1, group: 2, groups: 3, table: 4, util: 5, current: 7 };
/** Data bytes of each dump type, and what one item of it is. */
const DUMPS = {
  0: { size: SOUND, numbered: true, object: 'sound' }, 1: { size: SOUND * SOUNDS, item: SOUND, object: 'sound' },
  2: { size: GROUP, numbered: true, object: 'group' }, 3: { size: GROUP * GROUPS, item: GROUP, object: 'group' },
  4: { size: TABLE, object: 'table' }, 5: { size: UTILS, object: 'util' }, 7: { size: GROUP, object: 'current' },
};
export const U = { controller: 0, channel: 1, protect: 2, filter: 3, tune: 4, bend: 5, mode: 6 };
export const SYSEX_BIT = 0x20;

const HEAD = [0xf0, 0x00, 0x20, 0x08, 0x01];
const s8 = (b) => (b & 0x80 ? b - 256 : b);
const lim = (b, lo, hi) => Math.max(lo, Math.min(hi, s8(b))) & 0xff;
const nibble = (ctx) => (ctx?.deviceId ?? 0) & 15;
const message = (ctx, op, ...b) => [...HEAD, op << 4 | nibble(ctx), ...b, 0xf7];

export const isOwn = (raw) => raw?.length > 6 && HEAD.every((b, i) => raw[i] === b) && raw[raw.length - 1] === 0xf7;
export const opOf = (raw) => (isOwn(raw) ? raw[5] >> 4 : -1);
export const statusOf = (raw) => (opOf(raw) === 4 && raw.length === 8 ? raw[6] : null);

export const poke = (page, offset, v, ctx) => message(ctx, 0, page, offset, v >> 4 & 15, v & 15);
export const selectGroup = (n, ctx) => poke(50, 0, n, ctx);
export const request = (type, n, ctx) => message(ctx, 2, type, ...(DUMPS[type].numbered ? [n] : []));
export function dump(type, data, n, ctx) {
  const b = Array.from(data, (x) => x & 0xff);
  const len = b.length * 2;
  return message(ctx, 1, type, len >> 7, len & 127, ...(DUMPS[type].numbered ? [n] : []), ...b.flatMap((x) => [x >> 4, x & 15]), b.reduce((a, x) => a + x, 0) & 127);
}

/** What a dump holds: {type, items: [{object, slot, data}]}; null when it is no whole EVS-1 dump. */
export function decode(raw) {
  if (opOf(raw) !== 1) return null;
  const type = raw[6], t = DUMPS[type];
  if (!t || (raw[7] << 7 | raw[8]) !== t.size * 2) return null;
  const at = t.numbered ? 10 : 9;
  if (raw.length !== at + t.size * 2 + 2) return null;
  const data = new Uint8Array(t.size);
  let sum = 0;
  for (let i = 0; i < t.size; i++) {
    const hi = raw[at + 2 * i], lo = raw[at + 2 * i + 1];
    if (hi > 15 || lo > 15) return null;
    data[i] = hi << 4 | lo;
    sum += data[i];
  }
  if ((sum & 127) !== raw[raw.length - 2]) return null;
  if (!t.item) return { type, items: [{ object: t.object, slot: t.numbered ? raw[9] : 0, data }] };
  return { type, items: Array.from({ length: t.size / t.item }, (_, i) => ({ object: t.object, slot: i, data: data.slice(i * t.item, (i + 1) * t.item) })) };
}
export const requested = (raw) => (opOf(raw) === 2 ? { type: raw[6], slot: DUMPS[raw[6]]?.numbered ? raw[7] : 0 } : null);

// ------------------------------------------------------------------ names
export const nameOf = (d, at) => String.fromCharCode(...d.subarray(at, at + 10)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export function setName(d, at, text) {
  const s = [...String(text ?? '')].filter((c) => c >= ' ' && c <= '~').join('').padEnd(10);
  for (let i = 0; i < 10; i++) d[at + i] = s.charCodeAt(i);
  return d;
}

// ------------------------------------------------------------------ limits
// The unit checks nothing it is sent. A wrong algorithm or an envelope without an end sends it into its own code, and a
// wrong value in the current group or the utilities makes it clear its whole memory at the next power-up (OS 0619h). So
// everything that goes out passes through these.
export const D = 10; // the sound's data after its name
export function tidySound(data) {
  const d = Uint8Array.from(data);
  const b = (o, hi) => { if (d[D + o] > hi) d[D + o] = hi; };
  b(0x6a, 27);
  for (let e = 0; e < 4; e++) {
    const at = 16 * e;
    if (![0, 1, 2, 3, 4, 5].some((i) => d[D + at + 2 * i + 1] & 0x80)) d[D + at + 11] |= 0x80;
    for (const o of [12, 14]) if (d[D + at + o] > 15) d[D + at + o] = 0;
  }
  for (const l of [0x40, 0x47]) {
    b(l, 8); b(l + 1, 127); b(l + 2, 127);
    for (const o of [l + 3, l + 5]) if (d[D + o] > 15) d[D + o] = 0;
  }
  for (let k = 0; k < 4; k++) if (d[D + 0x4e + k] > 15) d[D + 0x4e + k] = 0;
  return d;
}
export function tidyGroup(data) {
  const d = Uint8Array.from(data);
  for (let p = 0; p < 8; p++) {
    d[p] = Math.min(99, d[p]);
    d[8 + p] = Math.min(16, d[8 + p]);
    d[16 + p] = Math.min(99, d[16 + p]);
    d[24 + p] = lim(d[24 + p], -7, 7);
    d[32 + p] &= 0x3f;
    d[40 + p] = lim(d[40 + p], -12, 12);
    d[48 + p] = lim(d[48 + p], -19, 19);
    d[56 + p] = Math.max(24, Math.min(102, d[56 + p]));
    d[64 + p] = Math.max(d[56 + p], Math.min(102, d[64 + p]));
  }
  return d;
}
export function tidyUtil(data) {
  const d = Uint8Array.from(data);
  d[U.controller] = Math.min(121, d[U.controller]);
  d[U.channel] = Math.min(16, d[U.channel]);
  d[U.protect] = d[U.protect] ? 0xff : 0;
  d[U.filter] = d[U.filter] & 0x3f | SYSEX_BIT; // without it the unit hears no editor any more
  d[U.tune] = lim(d[U.tune], -19, 19);
  d[U.bend] = Math.min(12, d[U.bend]);
  d[U.mode] = Math.min(4, d[U.mode]);
  return d;
}
/** 0-99 a sound, 80h up a group. */
export const tidyTable = (data) => Uint8Array.from(data, (v) => (v & 0x80 ? 0x80 | (v & 0x7f) % GROUPS : v % 100));
export const TIDY = { sound: tidySound, group: tidyGroup, current: tidyGroup, util: tidyUtil, table: tidyTable };

// ------------------------------------------------------------------ pace
/**
 * Time the unit needs after a message (ms), measured in the emulator with sixteen notes held: its sound engine takes most
 * of the processor then, and its input buffer holds 256 bytes.
 */
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 30;
  const op = opOf(b);
  if (op === 0) return b[6] === 50 || (b[6] >= 20 && b[6] < 40 && b[7] === 0x6a) ? 30 : 10;
  return op === 1 ? 160 : 0;
}

// ------------------------------------------------------------------ demo mode: a unit in memory, answering as OS 1.4 does
export function simulator({ sounds, presets, groups }) {
  const st = {
    sounds: sounds.map((d) => Uint8Array.from(d)), presets: presets.map((d) => Uint8Array.from(d)), groups: groups.map((d) => Uint8Array.from(d)),
    current: Uint8Array.from(groups[0]), group: 0, table: Uint8Array.from({ length: TABLE }, (_, i) => i % 100), util: Uint8Array.from([6, 0, 0xff, 0x3f, 0, 1, 0]),
  };
  const join = (list) => Uint8Array.from(list.flatMap((d) => [...d]));
  const answer = (type, n, ctx) => {
    switch (type) {
      case 0: return n < SOUNDS + PRESETS ? dump(0, n < SOUNDS ? st.sounds[n] : st.presets[n - SOUNDS], n, ctx) : null;
      case 1: return dump(1, join(st.sounds), 0, ctx);
      case 2: return n < GROUPS ? dump(2, st.groups[n], n, ctx) : null;
      case 3: return dump(3, join(st.groups), 0, ctx);
      case 4: return dump(4, st.table, 0, ctx);
      case 5: return dump(5, st.util, 0, ctx);
      case 7: return dump(7, st.current, 0, ctx);
      default: return null;
    }
  };
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw);
      if ((b[0] & 0xf0) === 0xc0) { for (let p = 0; p < 8; p++) if (st.current[8 + p] === (b[0] & 15) + 1) st.current[p] = b[1] % 100; return []; }
      if (!isOwn(b)) return null;
      const own = st.util[U.channel];
      if (own && (b[5] & 15) + 1 !== own) return [];
      const ctx = { deviceId: own ? own - 1 : 0 };
      const op = b[5] >> 4;
      if (op === 2) { const a = answer(b[6], b[7], ctx); return a ? [a] : []; }
      if (op === 0) {
        const [page, at, v] = [b[6], b[7], b[8] << 4 | b[9]];
        if (page < 20) { if (at < 10) st.sounds[page][at] = v; } else if (page < 40) st.sounds[page - 20][D + at] = v;
        else if (page < 48) { if (at < 9) st.current[at * 8 + page - 40] = v; } else if (page === 48) { if (at < 10) st.current[72 + at] = v; } else if (page === 50 && v < GROUPS) { st.group = v; st.current = Uint8Array.from(st.groups[v]); }
        return [];
      }
      if (op === 1) {
        const d = decode(b);
        if (!d || (st.util[U.protect] && d.type !== 5) || d.type > 5) return [message(ctx, 4, 0)];
        for (const x of d.items) {
          if (x.object === 'sound') { if (x.slot < SOUNDS) st.sounds[x.slot] = x.data; } else if (x.object === 'group') { if (x.slot < GROUPS) st.groups[x.slot] = x.data; } else st[x.object] = x.data;
        }
      }
      return [];
    },
  };
}
