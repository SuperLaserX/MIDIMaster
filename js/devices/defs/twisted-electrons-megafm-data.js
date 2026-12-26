// Twisted Electrons MEGAfm (two YM2612 chips): its presets and messages, from its open-source firmware (5.0, 5.1 and
// 5.3 run in an emulator, tools/twisted/megafm.mjs); docs/devices/twisted-electrons-megafm.md.
//
// SOUND: the editor's object for the sound playing, 108 bytes: the unit's own edit buffer (51 bytes, each a full
// 8-bit fader), then the modes, the sequence and the LFO links. A stored preset is 79 packed bytes that keep fewer
// bits of most faders; toRaw / fromRaw convert.

export const MAKER = [0x00, 0x21, 0x44];
export const HEAD = [0xf0, ...MAKER];
export const CMD = { load: 0x5b, dump: 0x5c, seqLoad: 0x5d, seqDump: 0x5e };
export const SOUND_SIZE = 108;
export const AT = { voice: 51, arp: 52, shape: 53, loop: 56, retrig: 59, env: 62, octave: 66, glide: 67, fine: 68, volume: 69, steps: 70, seq: 71, links: 87 };
export const REST = 255;
/** The operators in panel order: where their faders sit in the edit buffer (`rs`: the rate scaling, crossed for 2 and 3). */
export const OPS = [{ at: 0, rs: 3 }, { at: 18, rs: 12 }, { at: 9, rs: 21 }, { at: 27, rs: 30 }];
/** One operator's faders: NRPN digit, offset from `at`, how far a stored preset shifts it. */
export const OP_FIELDS = [
  ['detune', 0, 0, 5], ['mult', 1, 1, 4], ['level', 2, 2, 1], ['attack', 3, 4, 3], ['decay', 4, 5, 3],
  ['sustain', 5, 7, 4], ['sustainRate', 6, 6, 3], ['release', 7, 8, 4],
].map(([key, nrpn, off, shift]) => ({ key, nrpn, off, shift }));
/** The bits a stored preset drops, by edit buffer place. */
export const SHIFTS = [...Array(4)].flatMap(() => [5, 4, 1, 6, 3, 3, 3, 4, 4]).concat([0, 0, 0, 0, 0, 0, 5, 5, 0, 0, 0, 0, 0, 0, 0]);
/** The other faders and knobs: edit buffer place -> NRPN. */
export const KNOB_NRPN = [[36, 222], [37, 225], [38, 223], [39, 226], [40, 224], [41, 227], [42, 231], [43, 230], [46, 302], [47, 303], [48, 501], [49, 502], [50, 228]];
/** The places an LFO can move, in the order the unit's dump lists them. */
export const LINK_TARGETS = Array.from({ length: 51 }, (_, i) => i).filter((i) => ![3, 12, 21, 30, 44, 45].includes(i));
const RAW_LINKS = Array.from({ length: 51 }, (_, i) => i).filter((i) => ![3, 12, 21, 30].includes(i)); // a preset stores 44 and 45 too
export const linkAt = (lfo, target) => ({ at: AT.links + lfo * 7 + (target >> 3), bit: target & 7 });
export const linked = (d, lfo, target) => { const l = linkAt(lfo, target); return (d[l.at] >> l.bit) & 1; };
export function setLink(d, lfo, target, on) { const l = linkAt(lfo, target); if (on) d[l.at] |= 1 << l.bit; else d[l.at] &= ~(1 << l.bit); }

export const BANKS = ['Square', 'Triangle', 'Saw', 'Random', 'Retrig', 'Loop']; // the button that selects each bank
export const PER_BANK = 100;
export const PRESET_BYTES = 79;
export const HALF = 50; // presets in one panel dump
export const HALF_BYTES = HALF * PRESET_BYTES;
export const HALF_DUMP_SIZE = 3 + 2 * HALF_BYTES;

// ------------------------------------------------------------------ messages
/** One NRPN on a channel (0-15), as four CCs. */
export const nrpn = (n, v, channel = 0) => {
  const s = 0xb0 | (channel & 15);
  return [[s, 99, (n >> 7) & 0x7f], [s, 98, n & 0x7f], [s, 6, (v >> 7) & 0x7f], [s, 38, v & 0x7f]];
};
const entry = (n, v) => [(n >> 7) & 0x7f, n & 0x7f, (v >> 7) & 0x7f, v & 0x7f];
const seqBytes = (d) => { const n = Math.max(1, Math.min(16, d[AT.steps])); return [n, ...Array.from({ length: n }, (_, i) => [d[AT.seq + i] >> 7, d[AT.seq + i] & 0x7f]).flat()]; };

/** Every value of the sound as [NRPN, value] in the order the unit's own dump sends them (the global ones left out). */
export function soundEntries(d) {
  const out = [];
  for (let i = 0; i < 3; i++) out.push([100 + i, d[AT.shape + i]]);
  for (let i = 0; i < 3; i++) out.push([103 + i, d[AT.loop + i]]);
  for (let i = 0; i < 3; i++) out.push([106 + i, d[AT.retrig + i]]);
  out.push([220, d[AT.fine]], [221, d[AT.glide] << 4]);
  out.push([208, d[AT.voice]], [209, d[AT.octave]]);
  for (const [at, n] of KNOB_NRPN) out.push([n, d[at]]);
  out.push([229, d[AT.volume]], [300, d[AT.arp]]);
  for (let l = 0; l < 3; l++) for (const t of LINK_TARGETS) out.push([1000 + l, (t << 1) | linked(d, l, t)]);
  OPS.forEach((op, o) => {
    for (const f of OP_FIELDS) out.push([2000 + 1000 * o + f.nrpn, d[op.at + f.off]]);
    out.push([2008 + 1000 * o, d[AT.env + o]], [2009 + 1000 * o, d[op.rs]]);
  });
  return out;
}
/** The value one NRPN stands for, written into the sound. Returns false when it is not one of the sound's. */
export function applyEntry(d, n, v) {
  const b = v & 0xff, on = v > 0 ? 1 : 0;
  if (n >= 100 && n <= 102) { if (b > 8) return false; d[AT.shape + n - 100] = b; return true; }
  if (n >= 103 && n <= 105) { d[AT.loop + n - 103] = on; return true; }
  if (n >= 106 && n <= 108) { d[AT.retrig + n - 106] = on; return true; }
  if (n === 220) { d[AT.fine] = b; return true; }
  if (n === 221) { d[AT.glide] = b >> 4; return true; }
  if (n === 208) { if (b > 5) return false; d[AT.voice] = b; return true; }
  if (n === 209) { if (b > 3) return false; d[AT.octave] = b; return true; }
  if (n === 229) { d[AT.volume] = b & 0xfe; return true; }
  if (n === 300) { if (b > 7) return false; d[AT.arp] = b; return true; }
  if (n === 304) {
    const step = v >> 8;
    if (step > 15) return false;
    const len = d[AT.steps];
    if (step > 0) d[AT.seq + step] = b;
    if (step >= len) { for (let i = len; i < step; i++) d[AT.seq + i] = d[AT.seq + len - 1]; d[AT.steps] = step + 1; }
    return true;
  }
  if (n >= 1000 && n <= 1002) { if ((b >> 1) > 50) return false; setLink(d, n - 1000, b >> 1, b & 1); return true; }
  const k = KNOB_NRPN.find(([, x]) => x === n);
  if (k) { d[k[0]] = b; return true; }
  const o = Math.floor(n / 1000) - 2, x = n % 1000;
  if (o < 0 || o > 3 || x > 9) return false;
  if (x === 8) { if (b > 2) return false; d[AT.env + o] = b; return true; }
  if (x === 9) { d[OPS[o].rs] = b; return true; }
  d[OPS[o].at + OP_FIELDS[x].off] = b;
  return true;
}
/** A whole sound to the unit's edit buffer (5B); `place` 0-599 rides along in an entry the unit ignores. */
export function loadMessage(d, place = null) {
  const out = [...HEAD, CMD.load, ...seqBytes(d)];
  for (const [n, v] of soundEntries(d)) out.push(...entry(n, v));
  if (Number.isInteger(place)) out.push(...entry(PLACE_NRPN, place));
  return Uint8Array.from([...out, 0xf7]);
}
export const PLACE_NRPN = 16000; // no such NRPN on the unit: it passes over it
export const seqMessage = (d) => Uint8Array.from([...HEAD, CMD.seqLoad, ...seqBytes(d), 0xf7]);

/** A sysex of the MEGAfm: {kind: 'load' | 'dump' | 'seq' | 'half', ...} or null. */
export function parse(raw) {
  if (isHalf(raw)) return { kind: 'half' };
  if (!raw || raw.length < 7 || raw[0] !== 0xf0 || raw[raw.length - 1] !== 0xf7 || HEAD.some((x, i) => raw[i] !== x)) return null;
  const cmd = raw[4], n = raw[5], at = 6 + 2 * n;
  if (n > 16 || raw.length < at + 1) return null;
  const seq = Array.from({ length: n }, (_, i) => ((raw[6 + 2 * i] << 7) | raw[7 + 2 * i]) & 0xff);
  if (cmd === CMD.seqLoad || cmd === CMD.seqDump) return raw.length === at + 1 ? { kind: 'seq', cmd, seq } : null;
  if ((cmd !== CMD.load && cmd !== CMD.dump) || (raw.length - 1 - at) % 4) return null;
  const entries = [];
  let place = null;
  for (let i = at; i < raw.length - 1; i += 4) {
    const e = [(raw[i] << 7) | raw[i + 1], (raw[i + 2] << 7) | raw[i + 3]];
    if (e[0] === PLACE_NRPN) place = e[1] < 600 ? e[1] : null; else entries.push(e);
  }
  return { kind: cmd === CMD.load ? 'load' : 'dump', cmd, seq, entries, place };
}
export function putSeq(d, seq) { if (!seq.length) return; d[AT.steps] = seq.length; seq.forEach((v, i) => { d[AT.seq + i] = v; }); }
/** The sound a parsed 5B / 5C holds. */
export function soundOf(m, base = initSound()) {
  const d = Uint8Array.from(base);
  putSeq(d, m.seq);
  for (const [n, v] of m.entries) applyEntry(d, n, v);
  return d;
}

// ------------------------------------------------------------------ the stored preset (79 bytes)
const shapeOf = (kind, sqInv, sawInv) => [sqInv ? 1 : 0, 2, sawInv ? 4 : 3, 5][kind];
const kindOf = (shape) => (shape <= 1 ? 0 : shape === 2 ? 1 : shape <= 4 ? 2 : 3);
/** The volume byte (1-128) of a stored preset; the unit loads another preset over an invalid one. */
export const volumeOk = (raw) => raw[77] > 0 && raw[77] <= 128;

/** A stored preset as the unit loads it. */
export function fromRaw(raw) {
  const d = new Uint8Array(SOUND_SIZE);
  let v4 = 15;
  const sqInv = [], sawInv = [], env = [];
  for (let i = 0; i < 4; i++) {
    const p = i * 6, o = i * 9;
    d[o] = ((raw[p] >> 4) & 7) << 5; d[o + 1] = (raw[p] & 15) << 4;
    d[o + 2] = (raw[p + 1] << 1) & 0xff;
    d[o + 3] = (raw[p + 2] >> 6) << 6; d[o + 4] = (raw[p + 2] & 31) << 3;
    d[o + 5] = (raw[p + 3] & 31) << 3;
    d[o + 6] = (raw[p + 4] & 31) << 3;
    d[o + 7] = (raw[p + 5] >> 4) << 4; d[o + 8] = (raw[p + 5] & 15) << 4;
    env[i] = (raw[p + 2] >> 5) & 1 ? 1 + (raw[p] >> 7) : 0;
    if (i < 3) { sawInv[i] = (raw[p + 3] >> 5) & 1; sqInv[i] = (raw[p + 3] >> 6) & 1; }
    if (i < 2) d[AT.octave] |= (raw[p + 3] >> 7) << i;
    if (!((raw[p + 4] >> 5) & 1)) v4 &= ~(1 << i);
  }
  [0, 2, 1, 3].forEach((slot, o) => { d[AT.env + o] = env[slot]; });
  for (let i = 36; i < 51; i++) d[i] = (raw[24 + i - 36] << SHIFTS[i]) & 0xff;
  d[AT.voice] = Math.min(5, raw[39] & 7);
  d[AT.arp] = v4 === 15 || d[AT.voice] === 3 ? (raw[39] >> 3) & 7 : 0;
  const kinds = [raw[39] >> 6, raw[40] & 3, (raw[40] >> 2) & 3];
  for (let i = 0; i < 3; i++) {
    d[AT.shape + i] = shapeOf(kinds[i], sqInv[i], sawInv[i]);
    d[AT.retrig + i] = (raw[40] >> (4 + i)) & 1;
  }
  d[AT.loop] = raw[40] >> 7; d[AT.loop + 1] = raw[41] & 1; d[AT.loop + 2] = (raw[41] >> 1) & 1;
  let bit = 2;
  for (let l = 0; l < 3; l++) for (const t of RAW_LINKS) { if ((raw[41 + (bit >> 3)] >> (bit & 7)) & 1) setLink(d, l, t, 1); bit++; }
  for (let i = 0; i < 16; i++) d[AT.seq + i] = raw[59 + i];
  d[AT.steps] = (raw[75] & 15) + 1; d[AT.glide] = raw[75] >> 4;
  d[AT.fine] = raw[76];
  d[AT.volume] = volumeOk(raw) ? (128 - raw[77]) << 1 : 0;
  return d;
}

/** The sound as the unit stores it, over `base` (the bits no control sets are kept). */
export function toRaw(d, base = null) {
  const raw = base ? Uint8Array.from(base) : new Uint8Array(PRESET_BYTES);
  const envOf = [d[AT.env], d[AT.env + 2], d[AT.env + 1], d[AT.env + 3]];
  for (let i = 0; i < 4; i++) {
    const p = i * 6, o = i * 9;
    const bounce = envOf[i] ? envOf[i] - 1 : raw[p] >> 7;
    raw[p] = (bounce << 7) | ((d[o] >> 5) << 4) | (d[o + 1] >> 4);
    raw[p + 1] = d[o + 2] >> 1;
    raw[p + 2] = ((d[o + 3] >> 6) << 6) | ((envOf[i] ? 1 : 0) << 5) | (d[o + 4] >> 3);
    let x = d[o + 5] >> 3;
    if (i < 3) {
      const s = d[AT.shape + i];
      const saw = kindOf(s) === 2 ? s - 3 : (raw[p + 3] >> 5) & 1;
      const square = kindOf(s) === 0 ? s : (raw[p + 3] >> 6) & 1;
      x |= (saw << 5) | (square << 6);
      if (i < 2) x |= ((d[AT.octave] >> i) & 1) << 7;
    }
    raw[p + 3] = x;
    raw[p + 4] = 0x20 | (d[o + 6] >> 3);
    raw[p + 5] = ((d[o + 7] >> 4) << 4) | (d[o + 8] >> 4);
  }
  for (let i = 36; i < 51; i++) raw[24 + i - 36] = d[i] >> SHIFTS[i];
  const k = [0, 1, 2].map((i) => kindOf(d[AT.shape + i]));
  raw[39] = d[AT.voice] | (d[AT.arp] << 3) | (k[0] << 6);
  raw[40] = k[1] | (k[2] << 2) | (d[AT.retrig] << 4) | (d[AT.retrig + 1] << 5) | (d[AT.retrig + 2] << 6) | (d[AT.loop] << 7);
  raw[41] = (raw[41] & 0xfc) | d[AT.loop + 1] | (d[AT.loop + 2] << 1);
  let bit = 2;
  for (let l = 0; l < 3; l++) for (const t of RAW_LINKS) {
    const m = 1 << (bit & 7), at = 41 + (bit >> 3);
    raw[at] = linked(d, l, t) ? raw[at] | m : raw[at] & ~m;
    bit++;
  }
  for (let i = 0; i < 16; i++) raw[59 + i] = d[AT.seq + i];
  raw[75] = ((Math.max(1, Math.min(16, d[AT.steps])) - 1) & 15) | (d[AT.glide] << 4);
  raw[76] = d[AT.fine];
  raw[77] = 128 - (d[AT.volume] >> 1);
  return raw;
}
/** The sound as it comes back after it is stored: the fader bits a preset does not keep are gone. */
export function asStored(d) {
  const s = fromRaw(toRaw(d));
  for (let i = 0; i < 3; i++) if (d[AT.shape + i] > 5) s[AT.shape + i] = d[AT.shape + i]; // the random length is the unit's
  return s;
}

/** A plain sound: operator 4 alone, every other operator silent. */
export function initSound() {
  const d = new Uint8Array(SOUND_SIZE);
  for (const [o, op] of OPS.entries()) {
    d[op.at] = 3 << 5; d[op.at + 1] = 1 << 4; d[op.at + 2] = o === 3 ? 254 : 0;
    d[op.at + 7] = 15 << 4; d[op.at + 8] = 4 << 4;
  }
  d[42] = 7 << 5;
  d[AT.fine] = 128; d[AT.volume] = 0; d[AT.steps] = 1; d[AT.seq] = 127;
  for (let i = 1; i < 16; i++) d[AT.seq + i] = 127;
  for (let i = 0; i < 3; i++) d[AT.shape + i] = 2;
  return d;
}

// ------------------------------------------------------------------ half a bank (the panel's dump)
export const isHalf = (raw) => !!raw && raw.length === HALF_DUMP_SIZE && raw[0] === 0xf0 && raw[1] === 0x64 && raw[raw.length - 1] === 0xf7;
export function decodeHalf(raw) {
  if (!isHalf(raw)) throw new Error('Not a MEGAfm half bank (F0 64, 7900 data bytes, F7).');
  const out = new Uint8Array(HALF_BYTES);
  for (let i = 0; i < HALF_BYTES; i++) {
    const lo = raw[2 + 2 * i], hi = raw[3 + 2 * i];
    if (lo > 0x7f || hi > 1) throw new Error(`Byte ${i} of the half bank is not a pair the MEGAfm sends (${lo}, ${hi}).`);
    out[i] = lo | (hi << 7);
  }
  return out;
}
export function encodeHalf(mem) {
  if (mem?.length !== HALF_BYTES) throw new Error(`A half bank has ${HALF_BYTES} bytes.`);
  const bad = halfProblems(mem);
  if (bad.length) throw new Error(`Not sent: ${bad.join('; ')}.`);
  const out = new Uint8Array(HALF_DUMP_SIZE);
  out[0] = 0xf0; out[1] = 0x64; out[HALF_DUMP_SIZE - 1] = 0xf7;
  for (let i = 0; i < HALF_BYTES; i++) { out[2 + 2 * i] = mem[i] & 0x7f; out[3 + 2 * i] = mem[i] >> 7; }
  return out;
}
export const rawAt = (mem, i) => mem.subarray(i * PRESET_BYTES, (i + 1) * PRESET_BYTES);
/** A preset with an invalid volume stops the unit when it loads: such a half bank is never sent. */
export function halfProblems(mem) {
  const bad = [];
  for (let i = 0; i < HALF; i++) if (!volumeOk(rawAt(mem, i))) bad.push(i);
  return bad.length ? [`preset${bad.length > 1 ? 's' : ''} ${bad.slice(0, 5).map((i) => String(i).padStart(2, '0')).join(', ')}${bad.length > 5 ? ' ...' : ''} of this half ha${bad.length > 1 ? 've' : 's'} a volume the MEGAfm cannot load`] : [];
}
export function initHalf() {
  const mem = new Uint8Array(HALF_BYTES);
  const raw = toRaw(initSound());
  for (let i = 0; i < HALF; i++) mem.set(raw, i * PRESET_BYTES);
  return mem;
}

// ------------------------------------------------------------------ the settings
/**
 * The unit's own settings, one byte each. `n`: the NRPN that sets it, `cc`: the place in the tool mode's list (read on
 * channel 16), `set`: the CC that writes it there (only for those without an NRPN).
 */
export const SETTINGS = [
  { key: 'brightness', n: 200, max: 15, def: 10 },
  { key: 'thru', n: 201, max: 1, def: 0 },
  { key: 'feedback', n: 11, max: 1, def: 0 },
  { key: 'pickup', n: 202, max: 1, def: 0 },
  { key: 'stereo', n: 203, max: 1, def: 0 },
  { key: 'mpe', n: 204, max: 1, def: 0 },
  { key: 'fatSpread', n: 205, max: 1, def: 0 },
  { key: 'ignoreVol', n: 206, max: 1, def: 0 },
  { key: 'fatMode', n: 207, max: 1, def: 0 },
  { key: 'priority', n: 232, max: 2, def: 0 },
  { key: 'lfoClock1', n: 109, max: 1, def: 0 }, { key: 'lfoClock2', n: 110, max: 1, def: 0 }, { key: 'lfoClock3', n: 111, max: 1, def: 0 },
  { key: 'lfoVel', n: 112, max: 1, def: 0 }, { key: 'lfoMod', n: 113, max: 1, def: 0 }, { key: 'lfoAt', n: 114, max: 1, def: 0 },
  { key: 'arpClock', n: 301, max: 1, def: 0 }, { key: 'vibClock', n: 500, max: 1, def: 0 },
  { key: 'channel', cc: 15, min: 1, max: 16, def: 1 },
  { key: 'bendUp', cc: 16, min: 1, max: 48, def: 2 }, { key: 'bendDown', cc: 17, min: 1, max: 48, def: 2 },
  { key: 'fatTuning', cc: 14, max: 1, def: 0 }, { key: 'wideModes', cc: 20, max: 1, def: 0 },
].map((s, at) => ({ min: 0, ...s, at }));
export const SETTING = new Map(SETTINGS.map((s) => [s.key, s]));
export const SETTINGS_SIZE = SETTINGS.length + 2; // then the firmware version (tens and units as two numbers), 0 = not read
export const VERSION_AT = SETTINGS.length;
export function initSettings() { const d = new Uint8Array(SETTINGS_SIZE); for (const s of SETTINGS) d[s.at] = s.def; return d; }
/** The settings a 5C dump carries, written into d. */
export function applySettings(d, entries) {
  for (const [n, v] of entries) { const s = SETTINGS.find((x) => x.n === n); if (s) d[s.at] = Math.min(s.max, n === 200 || n === 232 ? v & 0xff : v > 0 ? 1 : 0); }
  return d;
}
/** The tool mode: CC 19 = 82 twice on channel 16; the unit answers with note-offs on channel 16. */
export const HANDSHAKE = [[0xbf, 19, 82], [0xbf, 19, 82]];
export const TOOL_ITEMS = 21;
