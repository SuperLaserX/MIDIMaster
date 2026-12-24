// Generalmusic WK2 HD / WK2000 HD / WK1: messages (docs/devices/gem-wk2.md). The units take controllers and a few short SysEx messages; the only thing
// they send whole is a dump of all performances, started on their panel. Nothing over MIDI is kept by the unit.
//
//   F0 2F 30 01 00 00 00 13 pp vv F7        effects: pp 0 reverb type, 1 reverb level, 2 reverb time, 5 effect type, 6 effect level, 7 / 8 its settings
//   F0 2F 00 03 "PFM     PRF" 00 cs F7      a dump follows; 01: its header; 02: n, groups, 8 bytes a group, cs

export const MAKER = 0x2f;
export const RECORD = 0x200, PERFORMANCES = 64;
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const TITLE = text('PFM     PRF');

// ------------------------------------------------------------------ dump
const pack = (b) => [...b.map((v) => v >> 1), b.reduce((x, v, i) => x | ((v & 1) << i), 0)];
const unpack = (g) => g.slice(0, 7).map((v, i) => (v << 1) | ((g[7] >> i) & 1));
const closed = (m) => [0xf0, ...m, m.reduce((x, v) => x ^ v, 0), 0xf7];
export function parseDump(raw) {
  const m = Array.from(raw); if (m[0] !== 0xf0 || m[1] !== MAKER || m[2] !== 0 || m[m.length - 1] !== 0xf7 || ![1, 2, 3].includes(m[3]) || m.length < 8) return null;
  const good = m.slice(1, -1).reduce((x, v) => x ^ v, 0) === 0;
  if (m[3] === 2) return m.length === 8 + 8 * m[5] ? { kind: 'packet', n: m[4], groups: m[5], good, data: Array.from({ length: m[5] }, (_, g) => unpack(m.slice(6 + 8 * g, 14 + 8 * g))).flat() } : null;
  const title = TITLE.every((c, i) => m[4 + i] === c); return title ? { kind: m[3] === 1 ? 'header' : 'start', good } : null;
}
/** The bytes of each dump in the messages, damaged or cut ones left out: { data, msgs }. */
export function readDumps(msgs) {
  const out = []; let now = null;
  for (const m of msgs) {
    const p = parseDump(m); if (!p) continue;
    if (p.kind === 'header') { out.push(now = { data: [], msgs: [m], next: 0, good: p.good }); continue; }
    if (p.kind !== 'packet' || !now) continue;
    if (p.n !== now.next || !p.good) now.good = false; now.next = (p.n + 1) & 127; now.data.push(...p.data); now.msgs.push(m);
  }
  return out.filter((d) => d.good && d.data.length >= RECORD);
}
export function buildDump(data) {
  const all = Array.from(data); while (all.length % 7) all.push(0);
  const groups = Array.from({ length: all.length / 7 }, (_, i) => pack(all.slice(7 * i, 7 * i + 7))), n = data.length;
  const out = [closed([MAKER, 0, 3, ...TITLE, 0]), closed([MAKER, 0, 1, ...TITLE, 0, ...pack([0, n & 255, n >> 8, 0, 0, 0, 0]), ...pack([0, 0, 0, 0, 0, 0, 0]), 0])];
  for (let i = 0; i < groups.length; i += 15) { const g = groups.slice(i, i + 15); out.push(closed([MAKER, 0, 2, (i / 15) & 127, g.length, ...g.flat()])); }
  return out;
}

// ------------------------------------------------------------------ live messages. ch: 0-15
export const cc = (ch, n, v) => [0xb0 | (ch & 15), n, v & 127];
export const nrpn = (ch, msb, lsb, v) => [cc(ch, 99, msb), cc(ch, 98, lsb), cc(ch, 6, v)];
export const rpn = (ch, n, v) => [cc(ch, 101, 0), cc(ch, 100, n), cc(ch, 6, v), cc(ch, 101, 127), cc(ch, 100, 127)];
export const select = (ch, bank, program) => [cc(ch, 0, bank), cc(ch, 32, 0), [0xc0 | (ch & 15), program & 127]];
const live = (...body) => [0xf0, MAKER, 0x30, 1, 0, 0, 0, ...body, 0xf7];
export const effect = (what, v) => live(0x13, what, v & 127);
export const FX = { reverbType: 0, reverbLevel: 1, reverbTime: 2, type: 5, level: 6, first: 7, second: 8 };
export const tune = (v) => live(7, 0, v & 127);
export const transpose = (v) => live(9, 2, Math.max(0, Math.min(48, v)));
/** The unit's own effect message leaves out Ensemble 1; this one, for GS instruments, sets it. */
export const ENSEMBLE_1 = [0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x01, 0x38, 0x02, 0x05, 0xf7];
export const isLive = (raw) => raw[0] === 0xf0 && raw[1] === MAKER && raw[2] === 0x30 && raw[3] === 1;

/** Reads what a unit sends when a performance or a style is chosen: take(raw) returns { channel, what, value } for each complete setting. */
export function listener() {
  const at = Array.from({ length: 16 }, () => ({ bank: 0, rpn: null })), KEYS = { 7: 'volume', 10: 'pan', 91: 'reverb', 93: 'effect' };
  return (raw) => {
    const c = raw[0] & 15, s = at[c], type = raw[0] & 0xf0;
    if (type === 0xc0) return { channel: c, what: 'sound', value: raw[1], bank: s.bank };
    if (type !== 0xb0) return null;
    const [, n, v] = raw;
    if (n === 0) s.bank = v & 15; else if (n === 101) s.msb = v; else if (n === 100) s.rpn = s.msb === 0 && v < 3 ? v : null; else if (n === 99 || n === 98) s.rpn = null;
    else if (n === 6 && (s.rpn === 0 || s.rpn === 2)) return { channel: c, what: s.rpn ? 'coarse' : 'bend', value: v }; // 1, fine tuning: the unit always sends the centre
    else if (KEYS[n]) return { channel: c, what: KEYS[n], value: v };
    return null;
  };
}
