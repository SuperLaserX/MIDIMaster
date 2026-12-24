// Hammond GM-1000 (Suzuki BH-1000): its one setup, the messages that change it and its panel's bulk dump. All of it from
// its system ROM 2.10 run in an emulator (docs/devices/hammond-gm1000.md).
//
// Data: parts  16 x PART bytes, part 1 first (FIELDS)     system  SYSTEM bytes (SYS)
//       drums  2 maps x 5 settings x 128 keys, KIT (FFh) = the kit's own value, which the unit never tells
import { TONES, KITS } from './hammond-gm1000-data.js';

export const HEAD = [0xf0, 0x55, 0x10, 0x42, 0x12];
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** The x of 40 1x for parts 1-16. */
export const BLOCK = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 10, 11, 12, 13, 14, 15];
export const PART = 26, SYSTEM = 11, KIT = 0xff, MAP = 5 * 128;
export const F = { bank: 0, tone: 1, channel: 2, type: 3, volume: 4, reverb: 5, chorus: 6, pan: 7, expression: 8, modulation: 9, keyShift: 10, fine: 11, bend: 12, nrpn: 13, bankSelect: 14, sound: 15, tuneHi: 23, tuneLo: 24, coarse: 25 };
export const S = { volume: 0, keyShift: 1, pan: 2, reverb: 3, character: 4, lpf: 5, reverbLevel: 6, reverbTime: 7, chorus: 8, chorusLevel: 9, chorusRate: 10 };
/** The controllers behind part settings: they have no SysEx form. */
export const CONTROLS = [[7, F.volume], [0x5b, F.reverb], [0x5d, F.chorus], [0x0a, F.pan], [0x0b, F.expression], [1, F.modulation]];
/** The NRPN numbers of the eight sound settings, in the order of 40 1x 30-37. */
const NRPN = [0x08, 0x09, 0x20, 0x21, 0x63, 0x64, 0x66, 0x0a];
export const DRUM = [1, 2, 4, 5, 6]; // the t of 41 mt kk: pitch, level, pan, reverb, chorus
export const KEYS = [27, 108];
export const drumAt = (map, t, key) => map * MAP + t * 128 + key;
const SYS_AT = new Map([[0x04, S.volume], [0x05, S.keyShift], [0x06, S.pan]]);
const FX_AT = new Map([[0x30, S.reverb], [0x31, S.character], [0x32, S.lpf], [0x33, S.reverbLevel], [0x34, S.reverbTime], [0x38, S.chorus], [0x3a, S.chorusLevel], [0x3d, S.chorusRate]]);
/** What choosing a reverb sets with it (pre-LPF, time), and a chorus (its rate; the last four have none). */
export const REVERB_SETS = [[5, 55], [4, 55], [3, 55], [5, 67], [3, 42], [2, 32], [1, 7], [6, 87]];
export const CHORUS_RATES = [1, 2, 3, 37];

export const set = (a, b, c, ...v) => { const x = [a, b, c, ...v]; return [...HEAD, ...x, (128 - (x.reduce((s, y) => s + y, 0) & 127)) & 127, 0xf7]; };
export const isOwn = (m) => m?.[0] === 0xf0 && m[1] === 0x55 && m[2] === 0x10 && m[3] === 0x42 && m[4] === 0x12 && m.length >= 10;
const parse = (m) => (m?.[0] === 0xf0 && (m[1] === 0x55 || m[1] === 0x41) && m[2] === 0x10 && m[3] === 0x42 && m[4] === 0x12 && m.length >= 10 ? { a: m[5], b: m[6], c: m[7], v: Array.from(m.slice(8, -2)) } : null);

// ------------------------------------------------------------------ the setup after power-up with ALL MUTE held
export const initParts = () => Uint8Array.from(upTo(16).flatMap((i) => { const p = new Array(PART).fill(0x40); return Object.assign(p, { [F.bank]: 0, [F.tone]: 0, [F.channel]: i, [F.type]: i === 9 ? 1 : 0, [F.volume]: 100, [F.reverb]: 40, [F.chorus]: 0, [F.expression]: 127, [F.modulation]: 0, [F.fine]: 128, [F.bend]: 2, [F.nrpn]: 0, [F.bankSelect]: 1, [F.tuneLo]: 0 }); }));
export const initSystem = () => Uint8Array.from([127, 64, 64, 4, 4, 3, 64, 42, 1, 64, 2]);
export const initDrums = () => new Uint8Array(2 * MAP).fill(KIT);
export const at = (i, f) => i * PART + f;

// ------------------------------------------------------------------ kits and tones
export const kitOf = (pc) => (pc === 25 ? 25 : pc < 64 && KITS.some(([k]) => k === (pc & 0x78)) ? pc & 0x78 : 0);
/** The bank that sounds: the bank itself, else the next lower one the program has. */
export const bankOf = (bank, pc) => { let b = 0; for (const [x] of TONES[pc] ?? []) if (x <= bank) b = x; return b; };
export const toneName = (bank, pc) => TONES[pc]?.find(([b]) => b === bankOf(bank, pc))?.[1] ?? '';
export const kitName = (pc) => KITS.find(([k]) => k === kitOf(pc))[1];
/** JAZZ has the drum settings of STANDARD: between these two only the part changes that is told to, and the map's changes stay. */
export const settingsOf = (pc) => { const k = kitOf(pc); return k === 32 ? 0 : k; };

// ------------------------------------------------------------------ messages
export const partSet = (i, c, ...v) => set(0x40, 0x10 | BLOCK[i], c, ...v);
export const systemMessage = (f, v) => { for (const [c, x] of SYS_AT) if (x === f) return set(0x40, 0, c, v); for (const [c, x] of FX_AT) if (x === f) return set(0x40, 1, c, v); return null; };
export const drumMessage = (map, t, key, v) => set(0x41, (map << 4) | DRUM[t], key, v);
/** One setting of a part as messages; ch: the channel the part listens to while they are sent. */
export function partMessages(d, i, f, ch) {
  const v = d[at(i, f)], cc = (n, x) => [0xb0 | ch, n, x], rpn = (n, hi, lo) => [cc(101, 0), cc(100, n), cc(6, hi), ...(lo === undefined ? [] : [cc(38, lo)]), cc(101, 127), cc(100, 127)];
  const control = CONTROLS.find((x) => x[1] === f);
  if (control) return [cc(control[0], v)];
  switch (f) {
    case F.channel: return [partSet(i, 0x02, v)];
    case F.type: return [partSet(i, 0x15, v)];
    case F.keyShift: return [partSet(i, 0x16, v)];
    case F.fine: return [partSet(i, 0x17, v >> 4, v & 15)];
    case F.nrpn: return [partSet(i, 0x0a, v)];
    case F.bankSelect: return [partSet(i, 0x23, v)];
    case F.bend: return rpn(0, v);
    case F.tuneHi: case F.tuneLo: return rpn(1, d[at(i, F.tuneHi)], d[at(i, F.tuneLo)]);
    case F.coarse: return rpn(2, v);
    case F.bank: case F.tone: {
      const pc = [0xc0 | ch, d[at(i, F.tone)]];
      if (d[at(i, F.type)]) return [pc];
      const off = !d[at(i, F.bankSelect)]; // with RX.BANKSEL off a bank is not taken
      return [...(off ? [partSet(i, 0x23, 1)] : []), cc(0, d[at(i, F.bank)]), pc, ...(off ? [partSet(i, 0x23, 0)] : [])];
    }
    default: return f >= F.sound && f < F.sound + 8 ? [partSet(i, 0x30 + f - F.sound, v)] : [];
  }
}
const bySysex = (f) => [F.channel, F.type, F.keyShift, F.fine, F.nrpn, F.bankSelect].includes(f) || (f >= F.sound && f < F.sound + 8);
/** One setting of a part alone: a part that shares its channel gets a free one while its controllers are sent. */
export function alone(d, i, f) {
  const ch = d[at(i, F.channel)], used = new Set(upTo(16).map((x) => d[at(x, F.channel)]));
  if (bySysex(f) || upTo(16).every((x) => x === i || d[at(x, F.channel)] !== ch)) return partMessages(d, i, f, ch);
  const free = upTo(16).find((c) => !used.has(c)); // 16 parts, one channel used twice: there is one
  return [partSet(i, 0x02, free), ...partMessages(d, i, f, free), partSet(i, 0x02, ch)];
}
/** All parts: each on a channel of its own first, its channel last. */
export const partsMessages = (d) => [
  ...upTo(16).map((i) => partSet(i, 0x02, i)),
  ...upTo(16).flatMap((i) => [F.type, F.tone, F.bankSelect, F.nrpn, F.keyShift, F.fine, ...upTo(8).map((k) => F.sound + k), ...CONTROLS.map((x) => x[1]), F.bend, F.tuneHi, F.coarse].flatMap((f) => partMessages(d, i, f, i))),
  ...upTo(16).map((i) => partSet(i, 0x02, d[at(i, F.channel)])),
];
export const systemMessages = (d) => [S.volume, S.keyShift, S.pan, S.reverb, S.character, S.lpf, S.reverbLevel, S.reverbTime, S.chorus, S.chorusLevel, ...(d[S.chorus] < 4 ? [S.chorusRate] : [])].map((f) => systemMessage(f, d[f]));
/** Another kit and back: only a change of kit puts the kit's own values back. It moves all parts of the map. */
export function reloadKit(parts, map) {
  const on = upTo(16).filter((x) => parts[at(x, F.type)] === map + 1), i = on[0], kit = parts[at(i, F.tone)];
  if (!on.length) return null;
  const other = Uint8Array.from(parts); other[at(i, F.tone)] = settingsOf(kit) ? 0 : 8;
  return [...alone(other, i, F.tone), ...alone(parts, i, F.tone), ...on.filter((x) => parts[at(x, F.tone)] !== kit).flatMap((x) => alone(parts, x, F.tone))];
}
export const drumEdits = (d, map) => upTo(5).flatMap((t) => upTo(128).filter((k) => k >= KEYS[0] && k <= KEYS[1] && d[drumAt(map, t, k)] !== KIT).map((k) => drumMessage(map, t, k, d[drumAt(map, t, k)])));
export const drumsMessages = (d, parts, maps = [0, 1]) => maps.flatMap((m) => [...(reloadKit(parts, m) ?? []), ...drumEdits(d, m)]);

/** A new part type: the unit chooses instrument 1 but keeps the bank, so a sound part gets both. The first part on a drum map
 *  gets the kit the map had, which the editor cannot know: it loads STANDARD and sends the map's changes. */
export function typeMessages(d, i, drums) {
  const type = d[at(i, F.type)], first = upTo(16).every((x) => x === i || d[at(x, F.type)] !== type);
  return [...alone(d, i, F.type), ...(type && first ? drumsMessages(drums ?? initDrums(), d, [type - 1]) : alone(d, i, F.tone))];
}

// ------------------------------------------------------------------ files: controllers travel inside a SysEx of our own
// F0 7D 47 4D part, then (status >> 4) d1 d2 for each message, F7. A .syx file holds no controllers; the editor takes them
// out again before anything is sent (tidySend).
const WRAP = [0xf0, 0x7d, 0x47, 0x4d];
export const isWrap = (m) => WRAP.every((x, i) => m?.[i] === x) && m.length > 6;
const wrap = (part, list) => [...WRAP, part, ...list.flatMap((m) => [m[0] >> 4, m[1], m[2] ?? 0]), 0xf7];
export const wrapShorts = (shorts) => upTo(16).map((i) => [i, shorts.filter((m) => (m[0] & 15) === i && [0xb0, 0xc0].includes(m[0] & 0xf0))]).filter((x) => x[1].length).map(([i, l]) => wrap(i, l));
export const packed = (msgs) => [...msgs.filter((m) => m[0] === 0xf0), ...wrapShorts(msgs)];

// ------------------------------------------------------------------ taking messages in, as the unit does
/** A setup that messages change. On `touched`: which of parts, system and drums something was set in. */
export function memory() {
  const m = { parts: initParts(), system: initSystem(), drums: initDrums(), touched: new Set(), kits: [0, 0], pick: upTo(16).map(() => null) };
  const p = (i, f, v) => { m.parts[at(i, f)] = v; m.touched.add('parts'); };
  const kit = (map, pc) => {
    if (settingsOf(m.kits[map]) === settingsOf(pc)) return;
    m.drums.fill(KIT, map * MAP, (map + 1) * MAP);
    m.kits[map] = kitOf(pc);
    upTo(16).forEach((x) => { if (m.parts[at(x, F.type)] === map + 1) p(x, F.tone, m.kits[map]); });
  };
  m.reset = () => { m.parts = initParts(); upTo(16).forEach((i) => { m.parts[at(i, F.nrpn)] = 1; }); m.system = initSystem(); m.drums = initDrums(); m.kits = [0, 0]; };
  m.sysex = (raw, gate = true) => {
    const x = parse(raw);
    if (!x) return false;
    const { a, b, c } = x, v = x.v[0];
    if (a === 0x40 && b === 0 && c === 0x7f) { m.reset(); return true; }
    if (a === 0x40 && b < 2) {
      const f = (b ? FX_AT : SYS_AT).get(c), s = m.system;
      if (f === undefined || ([S.reverb, S.character, S.lpf, S.chorus].includes(f) && v > 7) || (f === S.keyShift && (v < 0x28 || v > 0x58)) || (f === S.chorusRate && (v > 37 || (gate && s[S.chorus] > 3)))) return false;
      s[f] = v; m.touched.add('system');
      if (f === S.reverb) s[S.character] = v;
      if (f === S.reverb || f === S.character) [s[S.lpf], s[S.reverbTime]] = REVERB_SETS[v];
      if (f === S.chorus && v < 4) s[S.chorusRate] = CHORUS_RATES[v];
      return true;
    }
    if (a === 0x40 && b >> 4 === 1) {
      const i = BLOCK.indexOf(b & 15);
      if (c === 0x02) { if (v > 15) return false; p(i, F.channel, v); } else if (c === 0x0a) p(i, F.nrpn, v & 0x10 ? 0 : v & 1); // a dump has its flags here: bit 4 is OFF
      else if (c === 0x15) {
        if (v > 2) return false;
        if (m.parts[at(i, F.type)] !== v) { p(i, F.type, v); p(i, F.tone, v ? m.kits[v - 1] : 0); }
      } else if (c === 0x16) { if (v < 0x28 || v > 0x58) return false; p(i, F.keyShift, v); } else if (c === 0x17) p(i, F.fine, Math.max(8, Math.min(248, ((v & 15) << 4) | (x.v[1] & 15))));
      else if (c === 0x23) p(i, F.bankSelect, v ? 1 : 0); else if (c >= 0x30 && c < 0x38) p(i, F.sound + c - 0x30, v); else return false;
      return true;
    }
    if (a === 0x41 && b < 0x20) {
      const t = DRUM.indexOf(b & 15);
      if (t < 0 || c < KEYS[0] || c > KEYS[1]) return false;
      m.drums[drumAt(b >> 4, t, c)] = v; m.touched.add('drums');
      return true;
    }
    return false;
  };
  /** A controller or program change for part i. gate: RX.NRPN and RX.BANKSEL count, as in the unit; a dump tells everything. */
  m.channel = (i, s, a, b, gate = true) => {
    const g = (f) => m.parts[at(i, f)];
    if (s === 0xc0) { const map = g(F.type) - 1; if (map >= 0) { p(i, F.tone, kitOf(a)); if (gate) kit(map, a); } else { p(i, F.bank, m.bankIn?.[i] ?? g(F.bank)); p(i, F.tone, a); } return; }
    if (s !== 0xb0) return;
    const control = CONTROLS.find((x) => x[0] === a);
    if (control) { p(i, control[1], b); return; }
    if (a === 0) { if (!gate || g(F.bankSelect)) (m.bankIn ??= {})[i] = b; } else if (a === 101 || a === 99) m.pick[i] = { nrpn: a === 99, hi: b, lo: m.pick[i]?.lo }; else if (a === 100 || a === 98) m.pick[i] = { nrpn: a === 98, hi: m.pick[i]?.hi, lo: b };
    else if ((a === 6 || a === 38) && m.pick[i]) {
      const { nrpn, hi, lo } = m.pick[i];
      if (!nrpn) { if (hi === 0 && a === 6 && lo === 0) p(i, F.bend, Math.min(24, b)); if (hi === 0 && lo === 1) p(i, a === 6 ? F.tuneHi : F.tuneLo, b); if (hi === 0 && a === 6 && lo === 2) p(i, F.coarse, b); } else if (a === 6 && hi === 1 && (!gate || g(F.nrpn)) && NRPN.includes(lo)) p(i, F.sound + NRPN.indexOf(lo), b);
    }
  };
  /** A message of a dump or a file: its controllers come on the channel with the part's number. */
  m.dump = (raw) => {
    if (raw[0] !== 0xf0) { m.channel(raw[0] & 15, raw[0] & 0xf0, raw[1], raw[2], false); return; }
    if (isWrap(raw)) for (let k = 5; k + 3 < raw.length; k += 3) m.channel(raw[4] & 15, raw[k] << 4, raw[k + 1], raw[k + 2], false); else m.sysex(raw, false);
  };
  return m;
}
/** The setup in a dump or file: part types and kits come before the drum edits whatever the order. */
export function read(msgs) {
  const m = memory(), late = [];
  for (const x of msgs) { const s = parse(x); if (s?.a === 0x41) late.push(x); else if (!(s && s.a === 0x40 && s.b === 0 && s.c === 0x7f)) m.dump(x); }
  late.forEach(m.dump);
  upTo(16).forEach((i) => { if (m.parts[at(i, F.type)]) m.parts[at(i, F.bank)] = 0; }); // a drum part keeps the bank of the sound it had
  return m;
}
/** What the unit sends for ALL PARAMETER; drum settings only where they differ from the kit. */
export function bulkDump({ parts, system, drums }) {
  const g = (i, f) => parts[at(i, f)], each = (fn) => upTo(16).map(fn);
  return [
    set(0x40, 0, 0x7f, 0), ...[S.volume, S.pan, S.keyShift].map((f) => systemMessage(f, system[f])),
    ...each((i) => partSet(i, 0x15, g(i, F.type))), ...each((i) => partSet(i, 0x23, g(i, F.bankSelect))), ...each((i) => partSet(i, 0x16, g(i, F.keyShift))), ...each((i) => partSet(i, 0x17, g(i, F.fine) >> 4, g(i, F.fine) & 15)),
    ...each((i) => [0xb0 | i, 0, g(i, F.bank)]), ...each((i) => [0xc0 | i, g(i, F.tone)]), ...CONTROLS.flatMap(([n, f]) => each((i) => [0xb0 | i, n, g(i, f)])),
    ...upTo(16).flatMap((i) => [[101, 0], [100, 0], [6, g(i, F.bend)], [100, 2], [6, g(i, F.coarse)], [100, 1], [6, g(i, F.tuneHi)], [38, g(i, F.tuneLo)], ...NRPN.flatMap((n, k) => [[99, 1], [98, n], [6, g(i, F.sound + k)]])].map(([a, b]) => [0xb0 | i, a, b])),
    ...[S.reverb, S.character, S.lpf, S.reverbLevel, S.reverbTime, S.chorus, S.chorusLevel, S.chorusRate].map((f) => systemMessage(f, system[f])),
    ...each((i) => partSet(i, 0x0a, g(i, F.nrpn) ? 1 : 0x11)),
    ...[0, 1].flatMap((map) => drumEdits(drums, map)),
    ...each((i) => partSet(i, 0x02, g(i, F.channel))),
  ];
}
export function describe(raw) {
  if (isWrap(raw)) return `GM-1000 part ${raw[4] + 1}: tone and controllers`;
  if (!isOwn(raw)) return null;
  const x = parse(raw);
  if (x.a === 0x41) return `GM-1000 drum map ${(x.b >> 4) + 1}, key ${x.c}: ${['pitch', 'level', '', 'pan', 'reverb', 'chorus'][(x.b & 15) - 1] ?? ''} ${x.v[0]}`;
  if (x.a !== 0x40) return null;
  return x.b === 0 && x.c === 0x7f ? 'GM-1000 reset' : x.b < 2 ? 'GM-1000 effects and master' : x.b >> 4 === 1 ? `GM-1000 part ${BLOCK.indexOf(x.b & 15) + 1}` : null;
}
