// Akai S1000 and S1100 (1988 / 1990): 16-bit samplers, programs of keygroups with four samples each. One protocol, read
// from their own code (S1000 2.21 and 4.40, S1100 4.30, S1100EX 1.36; NEC V50 and V53) and checked by running it (tools/akai/s1000_machine.mjs,
// check_s1000.mjs); docs/devices/akai-s1000.md. akai-s1000.js, akai-s1100.js and akai-s1100ex.js are made here.
//
//   F0 47 cc op 48 [item: low 7 bits, high 7] [each byte as its low and its high nibble] F7     cc: the exclusive channel, 0-127
//     00 -> 01 version and free memory    02 -> 03 names of programs    04 -> 05 names of samples    10 <-> 11 MIDI settings (6 bytes)
//     06 pp -> 07 a program's 150 bytes   08 pp kk -> 09 a keygroup's   0A ss -> 0B a sample's       0E <-> 0F drum inputs (162)
//     07, 09, 0B, 0F, 11 are also what it takes; 12 pp / 14 ss delete a program / sample; 16 00 done, 16 01 refused
//   F0 7E cc 02 nn {40 words of 3 bytes} xx F7                             the wave: Sample Dump Standard packets, 7F taken, 7E again, 7D stop
//
// What its code does and the editor allows for:
//   - 07 on a program it has must name as many keygroups as it has; with the item's high byte set it makes a new one, whose
//     keygroups are empty until 09 fills them, and which takes the place of any of its name. 09 past the last adds one
//   - it lists programs by their program number, those of one number in the order they came. A number changed counts from the
//     next program made or deleted
//   - deleting a keygroup (13), writing part of a sample (0D) and restart (1C) are never sent: 13 and 0D do harm in 4.40
//   - 0B on a sample it has must name its length and takes all else as sent: what only the unit knows must be its own
//   - an S1100 does not hear the answers to its packets and waits 0.2 s for each. The standard's own request, its header left
//     unanswered for 2 s, has both models send without stopping: samples are read so
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { parseWav, parseAiff, writeWav, mixToMono, resampleLinear } from '../../core/wav.js';
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { hashBytes, paramIO, clamp, tidy, adsr } from './translate-helpers.js';
import { ask, sleep, wireMs } from './akai-sampler-common.js';
import { demoScreen } from './akai-s1100-screen.js';

export const DRUMS = 162, PACK = 40;
const TEXT = 12, NOTHING = () => [];
const PLAY = ['As sample', 'Loop in release', 'Loop until release', 'No loops', 'Play to end'];
export const SETUP = [{ name: 'MIDI via SCSI', value: 'Off', where: 'MIDI page, F7 (SCSI)', need: 'Reading: when it is on, the answers leave by SCSI.', required: true, more: 'Off after switching on.' }];
// ------------------------------------------------------------------ names, bytes
export const CHARS = '0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZ#+-.'; // in its own order
export const S8 = (v) => (v > 127 ? v - 256 : v), w16 = (d, o) => d[o] | (d[o + 1] << 8), s16 = (d, o) => (w16(d, o) ^ 0x8000) - 0x8000, w32 = (d, o) => w16(d, o) + w16(d, o + 2) * 65536;
export const put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; }, put32 = (d, o, v) => { put16(d, o, v); put16(d, o + 2, Math.floor(v / 65536)); };
export const nameAt = (d, o = 3) => Array.from(d.subarray(o, o + TEXT), (c) => CHARS[c] ?? ' ').join('').trimEnd();
export const putName = (d, name, o = 3) => { const s = String(name).toUpperCase().padEnd(TEXT); for (let i = 0; i < TEXT; i++) d[o + i] = Math.max(0, CHARS.indexOf(s[i]) < 0 ? 10 : CHARS.indexOf(s[i])); return d; };
export const clean = (s) => [...String(s).toUpperCase().replace(/_/g, ' ')].filter((c) => CHARS.includes(c)).join('').slice(0, TEXT).trim();
/** `name` as none of `others` has it: the unit keeps one program, or sample, of a name. */
export function uniqueName(name, others) {
  const has = new Set(others.map((x) => x.trimEnd())); const from = name.trimEnd() || 'NEW'; let s = from;
  for (let i = 2; has.has(s); i++) { const t = `.${i}`; s = from.replace(/\.\d+$/, '').slice(0, TEXT - t.length).trimEnd() + t; }
  return s;
}
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`; // its C_3 is note 60
export const keys = (from = 24, to = 127) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, `${noteName(from + i)} (${from + i})`]);
export const plus = (v) => (v > 0 ? `+${v}` : String(v)), OFFON = [[0, 'Off'], [1, 'On']];
export const channels = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
export const panText = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'Mid');
/** A tuning word, 256 to a semitone, as semitones and cents from -50 to 49. */
export const tuneOf = (v) => { const st = clamp(Math.round(v / 256), -50, 50); return [st || 0, clamp(Math.round((v - 256 * st) / 2.56), -50, 49) || 0]; };
export const tuneWord = (st, ct) => clamp(256 * st + Math.round(ct * 2.56), -12800, 12800);

// ------------------------------------------------------------------ messages
export const ask1 = (ch, op, ...args) => Uint8Array.from([0xf0, 0x47, ch, op, 0x48, ...args, 0xf7]);
const item = (n) => [n & 127, n >> 7];
const msg = (ch, op, args, d) => Uint8Array.from([0xf0, 0x47, ch, op, 0x48, ...args, ...[...d].flatMap((v) => [v & 15, v >> 4]), 0xf7]);
export const isUnit = (b) => b?.[0] === 0xf0 && b[1] === 0x47 && b[2] < 128 && b[4] === 0x48 && b.length > 5 && b[b.length - 1] === 0xf7;
const isOp = (b, op) => isUnit(b) && b[3] === op;
/** What the units of a family share; F tells what is their own: rec (bytes of a record), misc, limits, tables and hooks. The S1000 family is at the end of this file, the S3000 family in akai-s3000-common.js. */
export function family(F) {
  const { rec: REC, misc: MISC, name: FAMILY, maxKeygroups: MAX_KG, maxPrograms: MAX_PROGRAMS, maxSamples: MAX_SAMPLES, loops: LOOPS } = F, NEW = F.newItem ?? [0, 1]; // past every program and sample: a new one
  const DATA = { 7: [2, REC], 9: [3, REC], 11: [2, REC], 15: [0, DRUMS], 17: [0, MISC] };
  /** The bytes a data message carries, or null. */
  function valuesOf(b, op) {
    const [args, n] = DATA[op]; if (!isOp(b, op) || b.length !== 6 + args + 2 * n) return null;
    const p = b.subarray(5 + args, -1); return p.some((v) => v > 15) ? null : Uint8Array.from({ length: n }, (_, i) => p[2 * i] | (p[2 * i + 1] << 4));
  }
  const headOf = (b) => valuesOf(b, 7), keygroupOf = (b) => valuesOf(b, 9), sampleOf = (b) => valuesOf(b, 11), drumsOf = (b) => valuesOf(b, 15), miscOf = (b) => valuesOf(b, 17);
  const itemOf = (b) => b[5] | (b[6] << 7);
  const headMsg = (d, n, ch = 0) => msg(ch, 7, n === null ? NEW : item(n), d.subarray(0, REC));
  const keygroupMsg = (k, n, i, ch = 0) => msg(ch, 9, [...item(n), i], k);
  const sampleMsg = (d, n, ch = 0) => msg(ch, 11, n === null ? NEW : item(n), d.subarray(0, REC));
  const drumsMsg = (d, ch = 0) => msg(ch, 15, [], d), miscMsg = (d, ch = 0) => msg(ch, 17, [], d);
  /** Version and memory, or null. */
  function statusOf(b) {
    if (!isOp(b, 1) || b.length < 21) return null; const u = (o, n) => { let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 128 + b[o + i]; return v; };
    return { ...F.version(b[6], String(b[5]).padStart(2, '0')), blocks: u(7, 2), freeBlocks: u(9, 2), words: u(11, 4), freeWords: u(15, 4), ch: b[19] };
  }
  /** The names of its programs (op 3) or samples (op 5), or null. */
  function namesOf(b, op) {
    if (!isOp(b, op)) return null; const n = b[5] | (b[6] << 7); if (b.length !== 8 + n * TEXT) return null;
    return Array.from({ length: n }, (_, i) => nameAt(b, 7 + i * TEXT));
  }

  // ------------------------------------------------------------------ a program: its own 150 bytes, then 150 a keygroup
  const base = (i) => REC * (i + 1), count = (d) => Math.floor(d.length / REC) - 1;
  const ZONE = 34, ZLEN = 24, zoneAt = (z) => ZONE + ZLEN * z;
  function newKeygroup(sample = '') {
    const k = new Uint8Array(REC); k.set(F.keygroup0); for (let z = 0; z < 4; z++) { k.fill(10, zoneAt(z), zoneAt(z) + TEXT); k.fill(255, zoneAt(z) + 20, zoneAt(z) + 24); }
    putName(k, sample, ZONE); k[ZONE + 13] = 127; return k;
  }
  function newHead(name = 'NEW') { const d = new Uint8Array(REC); d.set(F.head0); return putName(d, name); }
  function newProgram(name = 'NEW', sample = '') { return joinProgram(newHead(name), [newKeygroup(sample)]); }
  function joinProgram(head, kgs) { const d = new Uint8Array(REC * (1 + kgs.length)); d.set(head); kgs.forEach((k, i) => d.set(k, base(i))); d[42] = kgs.length; return d; }
  const keygroupAt = (d, i) => d.slice(base(i), base(i) + REC);
  /** A program's bytes as the unit takes them: what marks each record, and the count. */
  function fixProgram(d) { const o = Uint8Array.from(d); o[0] = 1; o[42] = count(o); for (let i = 0; i < count(o); i++) { o[base(i)] = 2; o[base(i) + 31] = clamp(o[base(i) + 31], 1, 4); } return o; }
  /** What the unit keeps for itself in a program: pointers. */
  const isPointer = (i) => (i < REC ? i === 1 || i === 2 : ((k) => k === 1 || k === 2 || k === 32 || k === 33 || (k >= ZONE && k < zoneAt(4) && (k - ZONE) % ZLEN > 19))(i % REC));
  const sameProgram = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i] || isPointer(i));
  const programMsgs = (d, n, ch = 0) => { const o = fixProgram(d); return [headMsg(o, n, ch), ...Array.from({ length: count(o) }, (_, i) => keygroupMsg(keygroupAt(o, i), n ?? 0, i, ch))]; };
  /** The programs in a list of messages: each 07 with the keygroups that follow it. */
  function programsOf(msgs) {
    const out = []; let at = null;
    for (const m of msgs) {
      const h = headOf(m), k = h ? null : keygroupOf(m);
      if (h) { at = { n: itemOf(m), head: h, kgs: [], msgs: [m] }; out.push(at); } else if (k && at && at.kgs.length < at.head[42]) { at.kgs.push(k); at.msgs.push(m); } else if (!k) at = null;
    }
    return out.filter((p) => p.kgs.length).map((p) => ({ n: p.n, data: fixProgram(joinProgram(p.head, p.kgs)), msgs: p.msgs }));
  }

  /** The settings of a program's own bytes. b: where they start; suffix, section: for the list of all programs. */
  function headParams(kind, { b = 0, suffix = '', section = 'common', sendKey = 'head', only = null } = {}) {
    const has = (d) => d.length >= b + REC && d[b] === 1;
    const P = (group, key, label, at, o = {}) => ({
      key: key + suffix, section, group, label, offset: b + at, size: 1, sendKey, ...o, signed: undefined,
      get: (d) => (!has(d) ? o.options?.[0][0] ?? o.min : o.get ? o.get(d) : o.signed ? S8(d[b + at]) : d[b + at]), set: (d, v) => { if (has(d)) { if (o.set) o.set(d, v); else d[b + at] = v & 255; } },
      dynamic: (d, ctx) => (!has(d) ? { hidden: true } : o.dyn?.(d, ctx) || {}),
    });
    const amount = (group, key, label, at, help, o) => P(group, key, label, at, { min: 0, max: 99, help, ...o }), both = (group, key, label, at, help, o) => P(group, key, label, at, { min: -50, max: 50, signed: true, format: plus, help, ...o });
    const tune = (part) => ({ get: (d) => tuneOf(s16(d, b + 65))[part], set: (d, v) => { const t = tuneOf(s16(d, b + 65)); t[part] = v; put16(d, b + 65, tuneWord(...t)); } });
    const once = { generator: false };
    const l = F.headTable({ P, amount, both, tune, once, b, kind }); return only ? l.filter((p) => only.includes(p.key.slice(0, suffix ? -suffix.length : undefined))) : l;
  }

  function keygroupParams(i, cur) {
    const b = base(i), S = i + 1, has = (d) => d.length >= b + REC, listOf = (d) => ['', ...samplesFor(d, cur.cat?.samples || [])];
    const P = (group, key, label, at, o = {}) => ({
      key: `${key}${S}`, section: `kg${S}`, group, label, offset: b + at, size: 1, sendKey: `kg${S}`, kg: i, ...o, signed: undefined,
      get: (d) => (!has(d) ? o.options?.[0][0] ?? o.min : o.get ? o.get(d) : o.signed ? S8(d[b + at]) : d[b + at]), set: (d, v) => { if (has(d)) { if (o.set) o.set(d, v); else d[b + at] = v & 255; } },
      dynamic: (d) => (!has(d) ? { hidden: true } : o.dyn?.(d) || {}),
    });
    const amount = (group, key, label, at, help, o) => P(group, key, label, at, { min: 0, max: 99, help, ...o }), both = (group, key, label, at, help, o) => P(group, key, label, at, { min: -50, max: 50, signed: true, format: plus, help, ...o });
    const tune = (at, part) => ({ get: (d) => tuneOf(s16(d, b + at))[part], set: (d, v) => { const t = tuneOf(s16(d, b + at)); t[part] = v; put16(d, b + at, tuneWord(...t)); } });
    const env = (group, k, at) => ['Attack', 'Decay', 'Sustain', 'Release'].map((n, j) => amount(group, k + n, n, at + j));
    const once = { generator: false };
    const zone = (z) => {
      const o = zoneAt(z), G = `Sample ${z + 1}`, Z = `z${z + 1}`;
      return [
        P(G, `${Z}Sample`, 'Sample', o, { whole: true,
          options: [[0, 'None']], control: 'list', help: 'Programs find a sample by its name: a sample renamed must be chosen again', ...once,
          get: (d) => Math.max(0, listOf(d).indexOf(nameAt(d, b + o))), set: (d, v) => { const l = listOf(d); if (l[v] === undefined) return; putName(d, l[v], b + o); d[b + 31] = Math.max(d[b + 31], z + 1); },
          dyn: (d) => ({ options: listOf(d).map((n, k) => [k, !k ? 'None' : cur.cat && !cur.cat.samples.includes(n) ? `${n} (not in the unit)` : n]) }),
        }),
        P(G, `${Z}Low`, 'Low velocity', o + 12, { min: 0, max: 127, ...once }), P(G, `${Z}High`, 'High velocity', o + 13, { min: 0, max: 127, ...once }),
        P(G, `${Z}Trans`, 'Transpose', o + 14, { bytes: 2, min: -50, max: 50, format: (v) => `${plus(v)} st`, ...tune(o + 14, 0) }), P(G, `${Z}Fine`, 'Fine', o + 14, { bytes: 2, min: -50, max: 49, format: (v) => `${plus(v)} ct`, ...tune(o + 14, 1) }),
        both(G, `${Z}Loud`, 'Loudness', o + 16), both(G, `${Z}Filter`, 'Filter', o + 17), both(G, `${Z}Pan`, 'Pan', o + 18, undefined, { format: panText }),
        P(G, `${Z}Play`, 'Playback', o + 19, { options: PLAY.map((t, k) => [k, t]), help: 'As sample: as the sample\'s own settings say', ...once }),
        P(G, `${Z}Pitch`, 'Pitch', 132 + z, { options: [[0, 'Track'], [1, 'Constant']], help: 'Constant: every key plays the same pitch', ...once }),
        P(G, `${Z}Out`, F.zoneOut ? 'Individual output' : 'Output offset', 136 + z, { ...(F.zoneOut ?? { min: 0, max: 7, format: plus, help: 'Added to the program\'s mono output' }), ...once }),
        P(G, `${Z}Start`, 'Velocity > start', 140 + 2 * z, { bytes: 2, min: -9999, max: 9999, control: 'number', input: 'number', help: 'Words by which velocity moves the start of the sample', get: (d) => s16(d, b + 140 + 2 * z), set: (d, v) => put16(d, b + 140 + 2 * z, v), ...once }),
      ];
    };
    return F.keygroupTable({ P, amount, both, tune, env, once, zones: () => [0, 1, 2, 3].flatMap(zone) });
  }
  /** The unit's samples, then names a program uses that the unit has not. */
  function samplesFor(d, known) { const l = [...known], has = new Set(l); for (let i = 0; i < count(d); i++) for (let z = 0; z < 4; z++) { const n = nameAt(d, base(i) + zoneAt(z)); if (n && !has.has(n)) { has.add(n); l.push(n); } } return l; }

  // ------------------------------------------------------------------ a sample's settings: 150 bytes; then its words, 16 bits, low byte first
  const H = { rate: 138, address: 22, length: 26, start: 30, end: 34, loops: 38, partner: 136 };
  const wordsOf = (d) => (d.length - REC) >> 1, wavePart = (d) => d.subarray(REC);
  const loopAt = (i) => H.loops + 12 * i;
  const points = (d) => ({ length: w32(d, H.length), start: w32(d, H.start), end: w32(d, H.end) });
  /** Loop i: its last word, its length with a fraction in 1/1024, and how long it goes on (0 off, 9999 while the key is down). */
  const loopOf = (d, i = 0) => { const o = loopAt(i); return { at: w32(d, o), fine: w16(d, o + 4) >> 6, len: w32(d, o + 6), dwell: w16(d, o + 10) }; };
  const MIN = 128, MAX_WORDS = 0x1fffff, LOWEST = 6000, HIGHEST = 65535;
  /** How far a loop can reach: the unit reads it in blocks of 64 words. */
  const loopRoom = (d, at) => Math.max(1, Math.min(at & ~63, (w32(d, H.length) - 1) & ~63));
  function setLoop(d, i, l) {
    const n = w32(d, H.length), o = loopAt(i), v = { ...loopOf(d, i), ...l }, at = clamp(v.at, Math.min(64, n - 1), Math.max(0, n - 1)); put32(d, o, at); put16(d, o + 4, (clamp(v.fine, 0, 1023) << 6) & 0xffff); put32(d, o + 6, clamp(v.len, 1, loopRoom(d, at))); put16(d, o + 10, clamp(v.dwell, 0, 9999)); return countLoops(d);
  }
  /** As the unit counts them when it takes the settings. */
  function countLoops(d) { let n = 0, first = 0; for (let i = LOOPS - 1; i >= 0; i--) if (w16(d, loopAt(i) + 10)) { n++; first = i; } d[16] = n; d[17] = first; return d; }
  function setPoints(d, p, moved = 'end') {
    const n = w32(d, H.length), top = Math.max(0, n - 1); let { start, end } = { ...points(d), ...p };
    if (moved === 'start') { start = clamp(start, 0, Math.max(0, top - MIN)); end = clamp(end, Math.min(top, start + MIN), top); } else { end = clamp(end, Math.min(top, MIN), top); start = clamp(start, 0, Math.max(0, end - MIN)); }
    put32(d, H.start, start); put32(d, H.end, end);
  }
  /** Settings the unit can live with. */
  function fixHeader(d) {
    const o = Uint8Array.from(d); o[0] = 3; o[15] = 128; o[1] = o[1] ? 1 : 0; o[2] = clamp(o[2], 24, 127); o[19] = Math.min(o[19], 3); put16(o, H.rate, clamp(w16(o, H.rate), LOWEST, HIGHEST)); put16(o, 20, clamp(s16(o, 20), -12800, 12800));
    setPoints(o, {}); for (let i = 0; i < LOOPS; i++) { const l = loopOf(o, i); if (l.dwell || l.at >= w32(o, H.length)) setLoop(o, i, l); } return countLoops(o);
  }
  function newHeader(words, rate = 44100, name = 'NEW') {
    const d = new Uint8Array(REC); d.set([3, 1, 60]); putName(d, name); d[15] = 128; d[19] = 2; d[24] = 1; put32(d, H.length, words); put32(d, H.end, Math.max(0, words - 1)); d.fill(255, H.partner, H.partner + 2); put16(d, H.rate, rate); return d;
  }
  const joined = (h, w) => { const d = new Uint8Array(REC + w.length); d.set(h.subarray(0, REC)); d.set(w, REC); return d; };
  const initWave = (words = 1000, name = 'NEW') => joined(newHeader(words, 44100, name), new Uint8Array(2 * words));
  const toInt16 = (d) => Int16Array.from({ length: wordsOf(d) }, (_, i) => s16(d, REC + 2 * i));
  /** A recording (floats) as a sample. loop: {start, end} (its last word) or null. */
  function fromFloats(f, rate, name, loop = null) {
    const words = Math.min(f.length, MAX_WORDS), d = initWave(words, name); put16(d, H.rate, clamp(rate, LOWEST, HIGHEST)); d[1] = rate > 25000 ? 1 : 0;
    for (let i = 0; i < words; i++) put16(d, REC + 2 * i, clamp(f[i] * 32767, -32768, 32767));
    if (loop && loop.end > loop.start) { d[19] = 0; setLoop(d, 0, { at: loop.end, len: loop.end - loop.start + 1, fine: 0, dwell: 9999 }); }
    return d;
  }
  const fact = (group, key, label, get, help) => ({ key, label, help, group, readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(get(d))]] }) });
  const facts = (group) => [
    fact(group, 'words', 'Length', (d) => `${points(d).length.toLocaleString('en')} words, 16 bit`), fact(group, 'rateShown', 'Sampling rate', (d) => `${w16(d, H.rate).toLocaleString('en')} Hz`),
    fact(group, 'time', 'Lasts', (d) => `${(points(d).length / Math.max(1, w16(d, H.rate))).toFixed(2)} s`, 'At its original pitch'),
  ];
  const dwellText = (v) => (v === 0 ? 'Off' : v === 9999 ? 'Hold' : `${v} ms`);
  function sampleParams() {
    const num = { control: 'number', input: 'number', generator: false };
    const point = (key, label, help) => ({ group: 'Points', key, label, offset: H[key], size: 1, min: 0, max: MAX_WORDS, ...num, help, get: (d) => points(d)[key], set: (d, v) => setPoints(d, { [key]: v }, key), dynamic: (d) => { const p = points(d), top = Math.max(0, p.length - 1); return key === 'start' ? { min: 0, max: Math.max(0, p.end - MIN) } : { min: Math.min(top, p.start + MIN), max: top }; } });
    const loop = (i) => {
      const G = `Loop ${i + 1}`, L = (key, label, o) => ({ group: G, key: `${key}${i + 1}`, label, offset: loopAt(i), size: 1, get: (d) => loopOf(d, i)[key], set: (d, v) => setLoop(d, i, { [key]: v }), ...o });
      const off = (more) => (d) => { const l = loopOf(d, i); return { hidden: !l.dwell, ...more?.(d, l) }; };
      return [
        L('dwell', 'Time', { min: 0, max: 9999, ...num, format: dwellText, help: 'How long it goes round before the sample goes on. 0: off, 9999: as long as the key is held', set: (d, v) => { const l = loopOf(d, i), n = w32(d, H.length); setLoop(d, i, { ...(v && !l.dwell && (!l.at || !l.len) ? { at: n - 1, len: Math.min(n, 1000) } : {}), dwell: v }); } }),
        L('at', 'Loop end', { min: 0, max: MAX_WORDS, ...num, help: 'Its last word', dynamic: off((d) => ({ min: Math.min(64, w32(d, H.length) - 1), max: Math.max(0, w32(d, H.length) - 1) })) }),
        L('len', 'Loop length', { min: 1, max: MAX_WORDS, ...num, help: 'In words, back from its end', dynamic: off((d, l) => ({ min: 1, max: loopRoom(d, l.at) })) }),
        L('fine', 'Length, fine', { min: 0, max: 1023, format: (v) => `.${String(Math.floor((v * 1000) / 1024)).padStart(3, '0')}`, help: 'Parts of a word added to the length, to tune short loops', generator: false, dynamic: off() }),
      ];
    };
    return [
      { group: 'Sample', key: 'pitch', label: 'Original pitch', offset: 2, size: 1, options: keys(), control: 'list', help: 'The key that plays it as it was recorded' },
      { group: 'Sample', key: 'trans', label: 'Transpose', offset: 20, size: 1, min: -50, max: 50, format: (v) => `${plus(v)} st`, get: (d) => tuneOf(s16(d, 20))[0], set: (d, v) => put16(d, 20, tuneWord(v, tuneOf(s16(d, 20))[1])) },
      { group: 'Sample', key: 'fineTune', label: 'Fine', offset: 20, size: 1, min: -50, max: 49, format: (v) => `${plus(v)} ct`, get: (d) => tuneOf(s16(d, 20))[1], set: (d, v) => put16(d, 20, tuneWord(tuneOf(s16(d, 20))[0], v)) },
      { group: 'Sample', key: 'play', label: 'Playback', offset: 19, size: 1, options: [[0, 'Loop in release'], [1, 'Loop until release'], [2, 'No looping'], [3, 'Play to sample end']], help: 'A keygroup can choose otherwise', get: (d) => Math.min(d[19], 3) },
      { group: 'Sample', key: 'holdTune', label: 'Hold loop tune', offset: 140, size: 1, min: -50, max: 50, format: (v) => `${plus(v)} ct`, help: 'Pitch of the loop held while the key is down', get: (d) => S8(d[140]), set: (d, v) => { d[140] = v & 255; } },
      point('start', 'Start', 'The word it starts at, at least 128 before End'), point('end', 'End', 'Its last word'),
      ...Array.from({ length: LOOPS }, (_, i) => loop(i)).flat(),
      ...facts('Recording'),
      { group: 'Recording', key: 'bandwidth', label: 'Bandwidth', offset: 1, size: 1, options: [[0, '10 kHz'], [1, '20 kHz']], help: 'What it was recorded with', get: (d) => (d[1] ? 1 : 0) },
      { group: 'Recording', key: 'rate', label: 'Rate', offset: H.rate, size: 1, min: LOWEST, max: HIGHEST, ...num, format: (v) => `${v} Hz`, help: 'Changes the pitch it plays at', get: (d) => w16(d, H.rate), set: (d, v) => put16(d, H.rate, v) },
      fact('Recording', 'partner', 'Stereo partner', (d) => (w16(d, H.partner) === 0xffff ? 'None' : 'Yes'), 'The unit joins two samples whose names end in -L and -R'),
    ].map((p) => ({ set: (d, v) => { d[p.offset] = v; }, get: (d) => d[p.offset], ...p, sendKey: 'all' }));
  }
  /** The wave as a picture. marks: [[word, 'Start'], ...]. */
  function waveCard(d, marks = []) {
    const NS = 'http://www.w3.org/2000/svg', el = (tag, o) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(o)) e.setAttribute(k, v); return e; };
    const W = 512, Q = 96, words = wordsOf(d), step = Math.max(1, words) / W; let path = '';
    const svg = el('svg', { viewBox: `0 0 ${W} ${Q}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `The wave${marks.map(([v, t]) => `, ${t} at ${v}`).join('')}` }); svg.style.cssText = 'display:block;width:100%;height:96px';
    for (let x = 0; x < W; x++) {
      let lo = 0, hi = 0; const a = Math.floor(x * step), e = Math.min(words, Math.max(a + 1, Math.floor((x + 1) * step))), by = Math.max(1, Math.floor((e - a) / 400));
      for (let i = a; i < e; i += by) { const v = s16(d, REC + 2 * i); if (v < lo) lo = v; if (v > hi) hi = v; }
      path += `M${x + 0.5} ${(Q / 2 - (hi * Q) / 65536 - 0.4).toFixed(1)}V${(Q / 2 - (lo * Q) / 65536 + 0.4).toFixed(1)}`;
    }
    svg.append(el('path', { d: path, stroke: 'currentColor', fill: 'none', opacity: marks.length ? 0.6 : 1 }));
    for (const [v] of marks) svg.append(el('path', { d: `M${(v / step).toFixed(1)} 0V${Q}`, stroke: 'var(--accent, #3b82f6)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', fill: 'none' }));
    const box = document.createElement('div'); box.append(svg);
    if (marks.length) { const row = document.createElement('div'); row.style.cssText = 'font-size:12px;margin:4px 0 6px'; row.className = 'muted'; row.textContent = marks.map(([v, t]) => `${t} ${v.toLocaleString('en')}`).join(' · '); box.append(row); }
    return box;
  }
  const marksOf = (d) => { const p = points(d), out = [[p.start, 'Start'], [p.end, 'End']]; for (let i = 0; i < LOOPS; i++) { const l = loopOf(d, i); if (l.dwell) out.push([Math.max(0, l.at - l.len + 1), `Loop ${i + 1}`], [l.at, `Loop ${i + 1} end`]); } return out.sort((a, b) => a[0] - b[0]); };
  const peakOf = (d) => { let p = 0; for (let i = 0, n = wordsOf(d); i < n; i++) p = Math.max(p, Math.abs(s16(d, REC + 2 * i))); return Math.round((p * 100) / 32768); };

  // ------------------------------------------------------------------ the wave in packets of the Sample Dump Standard
  const isSds = (b, kind) => b?.[0] === 0xf0 && b[1] === 0x7e && b[3] === kind && b[b.length - 1] === 0xf7;
  const isPacket = (b) => isSds(b, 2) && b.length === 127;
  const isAnswer = (b) => b?.length === 6 && b[0] === 0xf0 && b[1] === 0x7e && b[3] >= 0x7c;
  const isDumpHead = (b) => isSds(b, 1) && b.length === 21;
  const dumpAsk = (n, ch = 0) => Uint8Array.from([0xf0, 0x7e, ch, 3, ...item(n), 0xf7]);
  const answer = (kind, nn, ch = 0) => Uint8Array.from([0xf0, 0x7e, ch, kind, nn & 127, 0xf7]);
  /** Packet k of a sample's words. */
  function packet(d, k, ch = 0) {
    const b = new Uint8Array(127), n = wordsOf(d); b.set([0xf0, 0x7e, ch, 2, k & 127]); let x = 0x7e ^ ch ^ 2 ^ (k & 127);
    for (let i = 0, o = 5; i < PACK; i++, o += 3) { const j = k * PACK + i, v = (j < n ? s16(d, REC + 2 * j) : 0) + 32768; b[o] = v >> 9; b[o + 1] = (v >> 2) & 127; b[o + 2] = (v & 3) << 5; x ^= b[o] ^ b[o + 1] ^ b[o + 2]; }
    b[125] = x & 127; b[126] = 0xf7; return b;
  }
  /** The 40 words of a packet, or null when it does not add up. */
  function packetWords(b) { if (!isPacket(b)) return null; let x = 0; for (let i = 1; i < 125; i++) x ^= b[i]; if ((x & 127) !== b[125]) return null; return Array.from({ length: PACK }, (_, i) => ((b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5)) - 32768); }
  const packsOf = (words) => Math.ceil(words / PACK);
  const waveMsgs = (d, n = null, ch = 0) => [sampleMsg(Uint8Array.from(d.subarray(0, REC)), n, ch), ...Array.from({ length: packsOf(wordsOf(d)) }, (_, k) => packet(d, k, ch))];
  /** The samples in a list of messages: settings, whole when all their packets follow. */
  function samplesOf(msgs) {
    const out = [];
    for (let i = 0; i < msgs.length; i++) {
      const h = sampleOf(msgs[i]); if (!h) continue; const n = itemOf(msgs[i]), words = w32(h, H.length), packs = packsOf(words), from = i; let j = i + 1; if (msgs[j] && isDumpHead(msgs[j])) j++;
      const w = new Uint8Array(2 * words); let k = 0; for (; k < packs && msgs[j + k]?.[4] === (k & 127); k++) { const p = packetWords(msgs[j + k]); if (!p) break; p.forEach((v, q) => { if (k * PACK + q < words) put16(w, 2 * (k * PACK + q), v); }); }
      const whole = words > 0 && k === packs; if (whole) i = j + packs - 1; out.push({ n, head: h, data: whole ? joined(fixHeader(h), w) : null, msgs: msgs.slice(from, whole ? j + packs : from + 1) });
    }
    return out;
  }

  // ------------------------------------------------------------------ talking to it
  const states = new WeakMap();
  function stateOf(x) { const key = x?.loadedKeys ?? x?.loaded ?? x ?? states; if (!states.has(key)) states.set(key, { ch: null, info: null, program: null, kgs: 0, head: null, before: null }); return states.get(key); }
  const SLOW = 2500, ASKS = 16;
  async function busy(api, f) { try { return await f(); } finally { api.g.setBusy?.(0); } }

  /** Everything that talks to the unit. cur: what the pages show (shared by them). */
  function talk(model, kind, cur) {
    const chOf = (api) => stateOf(api.g).ch ?? 0, silent = (what) => new Error(`The ${model} does not send ${what}. Is it recording, or using its disk?`);
    /** The version and free memory, on the channel known, else asked on every channel at once: the unit answers on its own. */
    async function status(api) {
      const g = api.g, st = stateOf(g), known = (b) => !!statusOf(b); cur.g = g; let r = st.ch === null ? null : await ask(api, ask1(st.ch, 0), known, 400);
      if (!r) {
        const all = Uint8Array.from(Array.from({ length: 128 }, (_, ch) => [...ask1(ch, 0)]).flat());
        const burst = async () => { for (let i = 0; i < 128; i++) { const b = all.slice(6 * i, 6 * i + 6); if (g.client.sendAt) g.client.sendAt(b, performance.now()); else await g.client.send(b); } };
        r = await ask({ g: { transport: g.transport, client: { send: burst } } }, all, known, 700);
      }
      if (!r) throw new Error(`The ${model} does not answer. Connect its MIDI IN and MIDI OUT, and let it finish recording or using its disk.`);
      const s = statusOf(r); st.ch = s.ch; st.info = s; const other = F.other(s, kind); if (other && !st.told) { st.told = true; api.toast?.(`This is an ${other} (version ${s.version}): use its own editor for all of its settings.`, 'warn', 9000); }
      return s;
    }
    const get = async (api, ok, op, ...args) => { const r = await ask(api, ask1(chOf(api), op, ...args), ok, SLOW); return r; };
    /** Send data and wait for its word on it. */
    async function put(api, m, ms = 5000) { const r = await ask(api, m, (b) => isOp(b, 0x16), ms); if (!r) throw new Error(`The ${model} did not answer. Nothing more was sent.`); return r[5] === 0; }
    async function catalog(api) {
      await status(api); const p = await get(api, (b) => !!namesOf(b, 3), 2), s = p && (await get(api, (b) => !!namesOf(b, 5), 4)); if (!s) throw silent('its names');
      cur.cat = { programs: namesOf(p, 3), samples: namesOf(s, 5) }; return cur.cat;
    }
    const head = async (api, n) => { const r = await get(api, (b) => !!headOf(b) && itemOf(b) === n, 6, ...item(n)); if (!r) throw silent(`program ${n + 1}`); return headOf(r); };
    const keygroup = async (api, n, i) => { const r = await get(api, (b) => !!keygroupOf(b) && itemOf(b) === n && b[7] === i, 8, ...item(n), i); if (!r) throw silent(`keygroup ${i + 1} of program ${n + 1}`); return keygroupOf(r); };
    async function program(api, n) { const h = await head(api, n), kgs = []; for (let i = 0; i < h[42]; i++) { if (h[42] > 5) api.g.setBusy?.(1, `Reading keygroup ${i + 1} of ${h[42]}`); kgs.push(await keygroup(api, n, i)); } return joinProgram(h, kgs); }
    const sample = async (api, n) => { const r = await get(api, (b) => !!sampleOf(b) && itemOf(b) === n, 10, ...item(n)); if (!r) throw silent(`sample ${n + 1}`); return sampleOf(r); };
    const full = () => new Error(`The ${model} has no room for this program. Nothing was changed.`);
    /** Write a program over number n, or (null) as a new one, and see that it is there. */
    async function writeProgram(api, given, n) {
      const d = fixProgram(given), ch = chOf(api), st = stateOf(api.g), kgs = count(d); if (kgs < 1 || kgs > MAX_KG) throw new Error(`A program has 1 to ${MAX_KG} keygroups.`);
      const free = (await status(api)).freeBlocks, old = n === null ? null : await head(api, n); if (n === null && (cur.cat?.programs.length ?? 0) >= MAX_PROGRAMS) throw new Error(`The ${model} holds no more than ${MAX_PROGRAMS} programs.`);
      if (kgs + 1 - (old ? old[42] + 1 : 0) > free) throw full();
      let at = n;
      if (old) { const h = Uint8Array.from(d.subarray(0, REC)); h[42] = old[42]; if (!(await put(api, headMsg(h, n, ch)))) throw full(); } // its name and settings, with the keygroups it has
      if (!old || kgs < old[42]) { if (old && F.leavesHole?.(st.info)) { if (!(await put(api, ask1(ch, 0x12, ...item(n)), 4000))) throw full(); } if (!(await put(api, headMsg(d, null, ch)))) throw full(); at = (await catalog(api)).programs.indexOf(nameAt(d)); if (at < 0) throw new Error(`The ${model} did not take the program.`); }
      for (let i = 0; i < kgs; i++) { if (kgs > 3) api.g.setBusy?.(1, `Sending keygroup ${i + 1} of ${kgs}`); if (!(await put(api, keygroupMsg(keygroupAt(d, i), at, i, ch)))) throw new Error(`The ${model} did not take keygroup ${i + 1}: its memory is full.`); }
      const back = await head(api, at); if (back[42] !== kgs || nameAt(back) !== nameAt(d)) throw new Error(`The ${model} holds another program than was sent. Read it again.`);
      await catalog(api); cur.program = at; st.program = nameAt(d); st.kgs = kgs; return at;
    }
    /** The XL family sends each packet only once the one before is answered (or after 3 s of silence); what is lost is filled by readWave. */
    async function packetsAsked(api, n, title, packs, store) {
      const g = api.g, ch = chOf(api), via = { g: { transport: g.transport, client: { send: async (b) => { if (g.client.sendAt) g.client.sendAt(b, performance.now()); else await g.client.send(b); } } } }, t0 = performance.now(); let shown = 0, kind = 0x7f;
      g.setBusy?.(1, title); if (!(await ask(api, dumpAsk(n, ch), isDumpHead, 3500))) throw silent('the sample');
      for (let k = 0, tries = 0; k < packs;) {
        if (g.stoppedSince?.(t0)) { await g.client.send(answer(0x7d, k - 1, ch)); await sleep(300); throw new Error('Stopped.'); }
        if (performance.now() - shown > 400) { shown = performance.now(); g.setBusy?.(1, `${title}: ${Math.floor((100 * k) / packs)}%`); }
        const r = await ask(via, answer(kind, Math.max(0, k - 1), ch), isPacket, 1500), ahead = r && packetWords(r) ? (r[4] - k + 128) & 127 : -1;
        if (ahead < 0 || ahead > 63) { if (++tries > 20) { await g.client.send(answer(0x7d, k & 127, ch)); await sleep(300); throw new Error('Too much of the sample was lost on the way. Try again with nothing else on its MIDI IN.'); } kind = ahead < 0 && k ? 0x7e : 0x7f; continue; } // garbled or lost: that one again; an old one again: go on
        store(r, k + ahead); k += ahead + 1; tries = 0; kind = 0x7f;
      }
      await via.g.client.send(answer(0x7f, packs - 1, ch)); await sleep(300); // an S2000 hears nothing for a moment then
    }
    /** Read the wave of sample n. */
    async function readWave(api, n, title) {
      const g = api.g, h = await sample(api, n), words = w32(h, H.length), packs = packsOf(words), d = joined(h, new Uint8Array(2 * words)), have = new Uint8Array(packs), ch = chOf(api);
      const store = (b, k) => { const p = packetWords(b); if (!p || k >= packs) return false; p.forEach((v, q) => { if (k * PACK + q < words) put16(d, REC + 2 * (k * PACK + q), v); }); have[k] = 1; return true; };
      if (F.handshake) await packetsAsked(api, n, title, packs, store); else await new Promise((done, fail) => {
        let k = -1, timer = null, shown = 0; const off = g.transport.on('sysex', (b) => {
          if (!isPacket(b) && !isDumpHead(b)) return; arm(isDumpHead(b) ? 4500 : 1200); if (!isPacket(b)) return;
          k += ((b[4] - (k & 127) + 128) & 127) || (k < 0 ? 0 : 128); if (k < 0) k = 0; store(b, k); // packets lost leave a gap, filled below
          if (performance.now() - shown > 400) { shown = performance.now(); g.setBusy?.(1, `${title}: ${clamp((100 * k) / packs, 0, 99)}%`); } if (k >= packs - 1) end();
        });
        const end = () => { clearTimeout(timer); off?.(); done(); }, arm = (ms) => { clearTimeout(timer); timer = setTimeout(end, ms); }; arm(3500); g.setBusy?.(1, title); Promise.resolve(g.client.send(dumpAsk(n, ch))).catch((e) => { clearTimeout(timer); off?.(); fail(e); });
      });
      if (!have.some(Boolean)) throw silent('the sample');
      const u28 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127, (v >> 21) & 127];
      for (let k = 0, tries = 0; k < packs; k++) if (!have[k]) { // that packet again
        if (++tries > 200) throw new Error('Too much of the sample was lost on the way. Try again with nothing else on its MIDI IN.');
        const m = ask1(ch, 12, ...item(n), ...u28(k * PACK), ...u28(Math.min(PACK, words - k * PACK)), 1, 0), r = await ask(api, m, isPacket, 1500); if (r) { await g.client.send(answer(0x7f, r[4], ch)); await sleep(260); } if (!r || !store(r, k)) k--;
      }
      return d;
    }
    /** Put a sample into the unit, over sample n or (null) as a new one, called `name`. */
    async function putSample(api, given, n, name) {
      const g = api.g, st = stateOf(g), ch = chOf(api), d = joined(fixHeader(given), wavePart(given)), words = wordsOf(d), packs = packsOf(words), c = await catalog(api), info = await status(api);
      if (words < MIN || w32(d, H.length) !== words) throw new Error(`This is no sample for the ${model}: it needs at least ${MIN} words.`);
      const old = n === null ? null : c.samples[n], called = uniqueName(clean(name) || 'NEW', c.samples.filter((_, i) => i !== n)); putName(d, called); d.fill(255, H.partner, H.partner + 2);
      if (n === null && c.samples.length >= MAX_SAMPLES) throw new Error(`The ${model} holds no more than ${MAX_SAMPLES} samples.`);
      if (info.freeWords + (old === null ? 0 : w32(await sample(api, n), H.length)) < words) throw new Error(`The ${model} has room for ${info.freeWords.toLocaleString('en')} words more; this sample has ${words.toLocaleString('en')}.`);
      if (old !== null && old !== called) { if (!(await put(api, ask1(ch, 0x14, ...item(n)), 6000))) throw new Error(`The ${model} did not make room.`); }
      // it says "wait" while it takes out the old one of this name, then "go on"
      const r = await ask(api, sampleMsg(d, null, ch), (b) => isOp(b, 0x16) || (isAnswer(b) && b[3] !== 0x7c), 15000);
      if (!r || !isAnswer(r) || r[3] !== 0x7f) throw new Error(`The ${model} has no room for ${words.toLocaleString('en')} words.${old === null ? '' : ' The sample it replaced is gone: use Put back.'}`);
      const via = { g: { transport: g.transport, client: { send: async (b) => { if (g.client.sendAt) g.client.sendAt(b, performance.now()); else await g.client.send(b); } } } }, t0 = performance.now(); let shown = 0, bad = null;
      for (let k = 0, tries = 0; k < packs && !bad; k++) {
        if (g.stoppedSince?.(t0)) { bad = 'Stopped.'; break; }
        if (performance.now() - shown > 400) { shown = performance.now(); g.setBusy?.(1, `Sending the sample: ${Math.floor((100 * k) / packs)}%`); }
        const a = await ask(via, packet(d, k, ch), (b) => isAnswer(b) && b[3] !== 0x7c && b[4] === (k & 127), 3000);
        if (a?.[3] === 0x7f) { tries = 0; continue; } if (a?.[3] === 0x7e && ++tries < 5) { k--; continue; } bad = `The ${model} stopped taking the sample. Send it again.`;
      }
      if (bad) { await g.client.send(answer(0x7d, 0, ch)); await sleep(400); const at = (await catalog(api)).samples.indexOf(called); if (at >= 0) await put(api, ask1(ch, 0x14, ...item(at)), 6000); await catalog(api); throw new Error(`${bad}${old === null ? '' : ' The sample it replaced is gone: use Put back.'}`); }
      const at = (await catalog(api)).samples.indexOf(called), back = at < 0 ? null : await sample(api, at); if (!back || w32(back, H.length) !== words) throw new Error(`The ${model} did not take the whole sample. Send it again.`);
      cur.sample = at; st.head = back; return at;
    }
    const other = async (api, op, reply, what) => { if (stateOf(api.g).ch === null) await status(api); const r = await get(api, (b) => !!reply(b), op); if (!r) throw silent(what); return reply(r); };
    const ready = async (api) => { if (stateOf(api.g).ch === null) await status(api); };
    return { ready, status, catalog, head, keygroup, program, sample, writeProgram, readWave, putSample, put, drums: (api) => other(api, 14, drumsOf, 'its drum settings'), misc: (api) => other(api, 16, miscOf, 'its MIDI settings') };
  }

  // ------------------------------------------------------------------ the drum inputs (two ME-35T units of 8) and the MIDI settings
  const UNITS = [0, 87], inputAt = (u, i) => (u ? 90 : 15) + 9 * i;
  function initDrums() { const d = new Uint8Array(DRUMS); d[0] = 1; d[88] = 1; putName(d, 'DRUM INPUTS'); for (const u of [0, 1]) for (let i = 0; i < 8; i++) d.set([0, 60, 50, 25, 2, 4, 10, 10, 0], inputAt(u, i)); return d; }
  const drumParams = () => UNITS.flatMap((b, u) => [
    { group: `Unit ${u + 1}`, key: `on${u}`, label: 'Operation', offset: b, size: 1, options: OFFON, get: (d) => (d[b] ? 1 : 0) },
    { group: `Unit ${u + 1}`, key: `excl${u}`, label: 'Exclusive channel', offset: b + 1, size: 1, options: channels, control: 'list', help: 'As set on the ME-35T' },
    { group: `Unit ${u + 1}`, key: `thru${u}`, label: 'MIDI thru', offset: b + 2, size: 1, options: OFFON, get: (d) => (d[b + 2] ? 1 : 0) },
    ...Array.from({ length: 8 }, (_, i) => {
      const o = inputAt(u, i), I = (key, label, at, x) => ({ group: `Unit ${u + 1} inputs`, key: `${key}${u}${i}`, label, offset: o + at, size: 1, ...x }), num = { control: 'number' };
      return [
        I('ch', 'MIDI channel', 0, { options: channels, control: 'list' }), I('note', 'Note', 1, { options: keys(), control: 'list' }), I('sens', 'Sensitivity', 2, { min: 0, max: 127, ...num }), I('trig', 'Trigger level', 3, { min: 0, max: 127, ...num, help: 'Softer hits are ignored' }),
        I('curve', 'Velocity curve', 4, { options: Array.from({ length: 8 }, (_x, k) => [k, String(k + 1)]) }), I('capture', 'Capture', 5, { min: 0, max: 20, ...num, format: (v) => `${v} ms`, help: 'How long a hit is measured' }),
        I('recover', 'Recover', 6, { min: 0, max: 20, ...num, format: (v) => `${v} ms`, help: 'How soon the next hit counts' }), I('time', 'On time', 7, { min: 0, max: 999, ...num, format: (v) => `${v} ms`, help: 'How long the note is held', get: (d) => w16(d, o + 7), set: (d, v) => put16(d, o + 7, v) }),
      ];
    }).flat(),
  ]).map((p) => ({ set: (d, v) => { d[p.offset] = v; }, ...p, sendKey: 'all' }));
  const initMisc = () => Uint8Array.from({ length: MISC }, (_, i) => F.misc0[i] ?? 0);

  // ------------------------------------------------------------------ the shared synth model
  function translators(id, kind, params) {
    const own = params.filter((p) => p.section === 'common' || p.section === 'kg1'), { get } = paramIO(own), u = (d, k) => get(d, k) / 99, two = (d, k) => get(d, k) / 50;
    const program = {
      toCommon: (d) => ({
        model: COMMON_MODEL, kind: 'patch', name: nameAt(d), voice: { mode: d[17] ? 'poly' : 'mono', octave: S8(d[21]) }, osc: [{ wave: 'sample:akai-s1000', coarse: get(d, 'trans') + get(d, 'kTrans1') + get(d, 'z1Trans1'), fine: clamp(get(d, 'fine') + get(d, 'kFine1') + get(d, 'z1Fine1'), -100, 100) }], mix: { balance: -1 },
        pitch: { lfo1: u(d, 'lfoDepth'), env: two(d, 'envPitch1') }, filter: { type: 'lpf', cutoff: u(d, 'cutoff1'), resonance: 0, keyFollow: get(d, 'keyFilter1') / 12, envDepth: two(d, 'envFilter1'), env: adsr(u(d, 'modAttack1'), u(d, 'modDecay1'), u(d, 'modSustain1'), u(d, 'modRelease1')) },
        amp: { level: u(d, 'loudness'), env: adsr(u(d, 'ampAttack1'), u(d, 'ampDecay1'), u(d, 'ampSustain1'), u(d, 'ampRelease1')) }, lfo: [{ wave: 'sine', rate: u(d, 'lfoRate'), fade: u(d, 'lfoDelay') }], velocity: { on: true, depths: { amp: two(d, 'velLoud'), filter: two(d, 'velFilter1') } },
        extra: { family: FAMILY, model: id, program: toBase64(d), match: hashBytes(Uint8Array.from(d).filter((_, i) => i > 14 && !isPointer(i))) },
      }),
      fromCommon(c, from) {
        const r = emptyReport(), x = c.extra;
        if (x?.family === FAMILY && x.program) {
          const d = fromBase64(x.program); r.mapped.push('the whole program with its keygroups'); r.approximated.push('its samples by name: send them too');
          if (x.model !== id) { if (kind) { d[56] = d[56] ? 7 : 0; d[70] = 1; } else { if (d[56] > 0 && d[56] < 7) r.approximated.push('the level sent to the effects, as On'); d[56] = d[56] ? 1 : 0; if (d[70] !== 1) r.dropped.push('the mono output scale'); d[70] = 0; } }
          return { data: fixProgram(d), report: r };
        }
        const d = fixProgram(from?.length >= 2 * REC ? from : newProgram()), o = (c.osc || []).find(Boolean) || {}, e = c.amp?.env || {}, f = c.filter || {}, z = c.velocity?.on === false ? {} : c.velocity?.depths || {}; if (c.name) putName(d, clean(c.name) || 'NEW');
        const put = (set, k, val, what, m = 99, lo = 0) => { if (Number.isFinite(val)) set(d, k, clamp(val * m, lo, m), what); }, common = paramIO(params.filter((p) => p.section === 'common'), r).set;
        put(common, 'loudness', c.amp?.level, 'level'); put(common, 'lfoDepth', Math.abs(c.pitch?.lfo1 ?? NaN), 'vibrato depth'); put(common, 'lfoRate', c.lfo?.[0]?.rate, 'LFO rate'); put(common, 'lfoDelay', c.lfo?.[0]?.fade, 'LFO delay'); put(common, 'velLoud', z.amp, 'velocity to loudness', 50, -50);
        if (Number.isFinite(o.coarse) || Number.isFinite(o.fine)) { put16(d, 65, tuneWord(clamp((Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0), -50, 50), clamp(Number(o.fine) || 0, -50, 50))); d[21] = 0; for (let i = 0; i < count(d); i++) { put16(d, base(i) + 5, 0); put16(d, base(i) + ZONE + 14, 0); } r.mapped.push('tuning'); }
        if (c.voice?.mode === 'mono') { d[17] = 0; r.mapped.push('mono, as a polyphony of 1'); } else if (c.voice?.mode === 'poly' && !d[17]) d[17] = 15;
        for (let i = 1; i <= count(d); i++) {
          const { set } = paramIO(params.filter((p) => p.section === `kg${i}`), i === 1 ? r : emptyReport()), v = (k, ...a) => put(set, `${k}${i}`, ...a);
          for (const k of ['Attack', 'Decay', 'Sustain', 'Release']) { v(`amp${k}`, e[k.toLowerCase()], `amp ${k.toLowerCase()}`); v(`mod${k}`, f.env?.[k.toLowerCase()], `filter ${k.toLowerCase()}`); }
          v('cutoff', f.cutoff, 'filter cutoff'); v('keyFilter', Number.isFinite(f.keyFollow) ? f.keyFollow / 2 : NaN, 'filter key follow', 24, -24); v('envFilter', f.envDepth, 'filter envelope amount', 50, -50); v('velFilter', z.filter, 'velocity to filter', 50, -50); v('envPitch', c.pitch?.env, 'envelope to pitch', 50, -50);
        }
        r.dropped.push('the waves: it plays the samples of the program it starts from'); if (f.resonance) r.dropped.push('resonance');
        if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects'); return { data: d, report: tidy(r) };
      },
    };
    const wave = {
      toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: nameAt(d), extra: { family: `${FAMILY}-wave`, model: id, wave: toBase64(d), match: hashBytes(wavePart(d)) } }),
      fromCommon(c, from) {
        const r = emptyReport(); const w = c?.extra?.wave && fromBase64(c.extra.wave), rec = c?.extra?.family === `${FAMILY}-wave` ? REC : F.waves[c?.extra?.family];
        if (w && rec) { r.mapped.push('the whole sample with its settings'); if (rec === REC) return { data: w, report: r }; const h = new Uint8Array(REC); h.set(w.subarray(0, loopAt(LOOPS))); h.set(w.subarray(H.partner, 141), H.partner); return { data: joined(fixHeader(h), w.subarray(rec)), report: r }; }
        r.dropped.push('samples of another model (they do not translate)'); return { data: Uint8Array.from(from?.length > REC ? from : initWave()), report: r };
      },
    };
    return { program, wave };
  }

  // ------------------------------------------------------------------ demo mode: answers as their OS does
  function demoWave(n) {
    const words = [9000, 6000, 5000, 8000][n], f = Float32Array.from({ length: words }, (_, i) => { const e = Math.min(1, i / 60) * Math.exp(-i / [6000, 1500, 900, 2500][n]), t = i / 100; return 0.9 * e * [0.6 * Math.sin(2 * Math.PI * t) + 0.4 * Math.sin(4 * Math.PI * t + i / 4000), Math.sin(2 * Math.PI * t * (1 + 3 * Math.exp(-i / 400))), Math.sin(i * i * 12.9898), Math.sin(i * i * 7.17) * Math.sin(i / 3)][n]; });
    return fromFloats(f, 44100, ['BASS C2', 'KICK', 'SNARE', 'HAT'][n], n ? null : { start: 8000, end: 8599 });
  }
  function simulator(kind) {
    const st = { misc: initMisc(), drums: initDrums(), programs: [], samples: [0, 1, 2, 3].map(demoWave), taking: null, ...F.unit(kind) };
    const bass = newProgram('BASS', 'BASS C2'), kit = joinProgram(newHead('KIT'), ['KICK', 'SNARE', 'HAT'].map((n, i) => { const k = newKeygroup(n); k[3] = [24, 48, 60][i]; k[4] = [47, 59, 127][i]; k[132] = 1; return k; })); kit[15] = 1; kit[16] = 9; st.programs.push(bass, kit);
    const kgs = () => st.programs.reduce((a, p) => a + 1 + count(p), 0), free = () => st.blocks - kgs() - st.samples.length, freeWords = () => st.words - st.samples.reduce((a, s) => a + wordsOf(s), 0), sort = () => { st.programs = st.programs.map((p, i) => [p, i]).sort((a, b) => a[0][15] - b[0][15] || a[1] - b[1]).map((x) => x[0]); };
    const ok = (yes, ch) => [ask1(ch, 0x16, yes ? 0 : 1)], u = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 128 ** i) & 127), names = (l) => [...item(l.length), ...l.flatMap((d) => [...d.subarray(3, 3 + TEXT)])];
    return {
      state: st,
      handle(b) {
        const ch = st.misc[5], t = st.taking;
        if (t && isPacket(b)) {
          const p = packetWords(b); if (!p || b[4] !== (t.k & 127)) return [answer(0x7e, b[4], ch)]; p.forEach((v, q) => { if (t.k * PACK + q < wordsOf(t.d)) put16(t.d, REC + 2 * (t.k * PACK + q), v); }); if (++t.k >= packsOf(wordsOf(t.d))) st.taking = null; return [answer(0x7f, b[4], ch)];
        }
        if (!t && st.giving && isAnswer(b) && b[2] === ch) { const t = st.giving; if (b[3] === 0x7d) st.giving = null; if (b[3] === 0x7e && t.k) t.k--; if (b[3] < 0x7e) return []; if (t.k >= packsOf(wordsOf(t.d))) { st.giving = null; return []; } return [packet(t.d, t.k++, ch)]; }
        if (isAnswer(b)) { if (b[3] === 0x7d) st.taking = null; return []; }
        if (b[1] === 0x7e && b[2] === ch && b[3] === 3) { const d = st.samples[b[4] | (b[5] << 7)]; if (!d) return []; const n = wordsOf(d), l = loopOf(d); return [Uint8Array.from([0xf0, 0x7e, ch, 1, b[4], b[5], 16, ...u(Math.round(1e9 / w16(d, H.rate)), 3), ...u(n, 3), ...u(Math.max(0, l.at - l.len), 3), ...u(l.at, 3), 0, 0xf7]), ...(F.handshake ? (st.giving = { d, k: 0 }, []) : Array.from({ length: packsOf(n) }, (_, k) => packet(d, k, ch)))]; }
        if (!isUnit(b) || b[2] !== ch || t) return [];
        const op = b[3], n = itemOf(b), P = st.programs, Z = st.samples;
        if (op === 0) return [ask1(ch, 1, ...st.version, ...u(st.blocks, 2), ...u(free(), 2), ...u(st.words, 4), ...u(freeWords(), 4), ch)];
        if (op === 2) return [ask1(ch, 3, ...names(P))]; if (op === 4) return [ask1(ch, 5, ...names(Z))]; if (op === 14) return [drumsMsg(st.drums, ch)]; if (op === 16) return [miscMsg(st.misc, ch)];
        if (op === 6) return P[n] ? [headMsg(P[n], n, ch)] : ok(false, ch); if (op === 8) return P[n] && b[7] < count(P[n]) ? [keygroupMsg(keygroupAt(P[n], b[7]), n, b[7], ch)] : ok(false, ch); if (op === 10) return Z[n] ? [sampleMsg(Z[n], n, ch)] : ok(false, ch);
        if (op === 12) { const d = Z[n], at = b[7] | (b[8] << 7) | (b[9] << 14) | (b[10] << 21); return d ? [packet(joined(d, d.subarray(REC + 2 * at)), 0, ch)] : ok(false, ch); }
        if (op === 15) { const d = drumsOf(b); if (d) st.drums = d; return ok(d, ch); } if (op === 17) { const d = miscOf(b); if (d) st.misc = d; return ok(d, st.misc[5]); }
        if (op === 7) {
          const h = headOf(b); if (!h) return ok(false, ch); const old = b[6] && !F.newItem ? null : P[n]; if (old) { if (h[42] !== count(old)) return ok(false, ch); old.set(h); return ok(true, ch); }
          const same = P.findIndex((p) => nameAt(p) === nameAt(h)), back = same < 0 ? 0 : count(P[same]) + 1; if (h[42] < 1 || h[42] > MAX_KG || h[42] + 1 > free() + back) return ok(false, ch); if (same >= 0) P.splice(same, 1);
          P.push(joinProgram(h, Array.from({ length: h[42] }, () => Uint8Array.from({ length: REC }, (_, i) => (i ? 0 : 2))))); sort(); return ok(true, ch);
        }
        if (op === 9) { const k = keygroupOf(b), p = P[n]; if (!k || !p) return ok(false, ch); if (b[7] < count(p)) p.set(k, base(b[7])); else { if (count(p) >= MAX_KG || free() < 1) return ok(false, ch); P[n] = joinProgram(p, [...Array.from({ length: count(p) }, (_, i) => keygroupAt(p, i)), k]); } return ok(true, ch); }
        if (op === 11) {
          const h = sampleOf(b); if (!h) return ok(false, ch); const old = b[6] && !F.newItem ? null : Z[n]; if (old) { if (w32(h, H.length) !== wordsOf(old)) return ok(false, ch); old.set(countLoops(h)); return ok(true, ch); }
          const words = w32(h, H.length), same = Z.findIndex((s) => nameAt(s) === nameAt(h)); if (words > freeWords() + (same < 0 ? 0 : wordsOf(Z[same])) || (same < 0 && free() < 1)) return ok(false, ch); const out = []; if (same >= 0) Z.splice(same, 1); if (same >= 0 || F.waits) out.push(answer(0x7c, 0, ch));
          const d = joined(countLoops(h), new Uint8Array(2 * words)); Z.push(d); st.taking = { d, k: 0 }; return [...out, answer(0x7f, 0, ch)];
        }
        if (op === 0x12) { if (!P[n]) return ok(false, ch); P.splice(n, 1); if (!P.length) P.push(newProgram('TEST PROGRAM', nameAt(Z[0] || newHeader(1)))); sort(); return ok(true, ch); }
        if (op === 0x14) { if (!Z[n]) return ok(false, ch); Z.splice(n, 1); return ok(true, ch); }
        return F.answers?.(st, b, ch, { count, base }) ?? st.screen?.handle(b, ch) ?? [];
      },
    };
  }

  // ------------------------------------------------------------------ the definition of either model
  function makeDef({ id, model, kind, pages }) {
    const cur = { program: 0, sample: 0, cat: null, kgs: null, g: null }, T = talk(model, kind, cur), params = headParams(kind).concat(Array.from({ length: MAX_KG }, (_, i) => keygroupParams(i, cur)).flat()), tr = translators(id, kind, params); if (F.translator) tr.program = F.translator(id, params, { count, base, fixProgram, joinProgram, newProgram, isPointer });
    const forget = (...l) => { for (const k of l) cur.g?.loadedKeys?.delete(k); }, chan = (ctx) => stateOf(ctx).ch ?? 0;
    const listOf = (what) => () => { const l = cur.cat?.[what]; return l?.length ? l.map((n, i) => [i, `${i + 1} ${n}`]) : [[0, '1']]; };
    const programTarget = { label: 'Program', title: `The program of the ${model} edited here`, options: listOf('programs'), value: () => cur.program, set: (v) => { cur.program = Number(v); } };
    const sampleTarget = { label: 'Sample', title: `The sample of the ${model} edited here`, options: listOf('samples'), value: () => cur.sample, set: (v) => { cur.sample = Number(v); forget('sample', 'wave'); } };
    const others = (what, at) => (cur.cat?.[what] || []).filter((_, i) => i !== at);
    const own = (d, ctx) => { const st = stateOf(ctx); return st.program !== null && nameAt(d) === st.program && count(d) === st.kgs; }; // the page holds the unit's program, not one from the library
    const nameBox = (what, get, set, send) => ({ length: TEXT, upper: true, chars: CHARS, help: `12 characters: capitals, digits, # + - and a full stop. The ${model} keeps one ${what} of a name`, get, set, send });
    const note = (t) => `${t} The ${model} forgets everything when it is switched off: save to its disk or in the Branch Library.`;
    const took = (d, ctx, at) => { const st = stateOf(ctx); st.program = nameAt(d); st.kgs = count(d); if (cur.cat) cur.cat.programs[at] = nameAt(d); cur.program = at; forget('programs'); };

    const change = (api, d, n, done) => busy(api, async () => { await T.writeProgram(api, d, n); forget('programs'); api.setData?.(fixProgram(d)); api.refresh?.(); api.toast(done, 'good', 4000); });
    const needOwn = (api) => { if (own(api.data, api.ctx ?? api.g)) return true; api.toast(`This program is not in the ${model} yet: use Send or Add as new first.`, 'warn', 6000); return false; };
    const kgLabel = (d, i) => `Keygroup ${i + 1}: ${noteName(d[base(i) + 3])} to ${noteName(d[base(i) + 4])}, ${nameAt(d, base(i) + ZONE) || 'no sample'}`, kgOptions = (d) => Array.from({ length: count(d) }, (_, i) => ({ value: String(i), label: kgLabel(d, i) }));
    async function addKeygroup(api) {
      if (!needOwn(api)) return; const d = Uint8Array.from(api.data), n = count(d); if (n >= MAX_KG) { api.toast(`A program has at most ${MAX_KG} keygroups.`, 'warn', 5000); return; }
      const r = await api.form('Add keygroup', [{ key: 'from', label: 'Copy of', type: 'select', value: String(n - 1), options: [...kgOptions(d), { value: 'new', label: 'None: a plain one' }] }], 'Add'); if (!r) return;
      await change(api, joinProgram(d.subarray(0, REC), [...Array.from({ length: n }, (_, i) => keygroupAt(d, i)), r.from === 'new' ? newKeygroup(cur.cat?.samples[0]) : keygroupAt(d, Number(r.from))]), cur.program, `Keygroup ${n + 1} added.`);
    }
    async function deleteKeygroup(api) {
      if (!needOwn(api)) return; const d = Uint8Array.from(api.data), n = count(d); if (n < 2) { api.toast('A program has at least one keygroup.', 'warn', 4000); return; }
      const r = await api.form('Delete keygroup', [{ key: 'n', label: 'Keygroup', type: 'select', value: String(n - 1), options: kgOptions(d) }], 'Delete', 'The program is sent again without it.'); if (!r) return;
      await change(api, joinProgram(d.subarray(0, REC), Array.from({ length: n }, (_, i) => keygroupAt(d, i)).filter((_, i) => i !== Number(r.n))), cur.program, `Keygroup ${Number(r.n) + 1} deleted.`);
    }
    const addProgram = async (api) => { const c = await T.catalog(api), d = fixProgram(api.data); putName(d, uniqueName(nameAt(d), c.programs)); await change(api, d, null, `"${nameAt(d)}" added.`); };
    async function deleteProgram(api) {
      const c = await T.catalog(api), n = Math.min(cur.program, c.programs.length - 1); if (!(await api.confirm('Delete program', `Deletes program ${n + 1}, "${c.programs[n]}", from the ${model}. Its samples stay.${c.programs.length < 2 ? ' It is the last one: the unit puts its test program there.' : ''}`, 'Delete'))) return;
      await busy(api, async () => { if (!(await T.put(api, ask1(chan(api.g), 0x12, ...item(n)), 4000))) throw new Error(`The ${model} did not delete it.`); await T.catalog(api); cur.program = Math.min(n, cur.cat.programs.length - 1); forget('programs'); const d = await T.program(api, cur.program); took(d, api.g, cur.program); api.setData?.(d); api.refresh?.(); api.toast(`"${c.programs[n]}" deleted.`, 'good', 4000); });
    }
    /** What goes out to put d over the program chosen. One with fewer keygroups is made anew: as number 128 first, which is last in its list, then under its own number. */
    /** An OS that leaves an empty program behind when one is replaced by its name: made under another name, then the old one deleted. */
    const aside = (h, n, ch) => [headMsg(putName(Uint8Array.from(h), 'NEW PROGRAM.'), null, ch), ask1(ch, 0x12, ...item(n))];
    function sendOver(d, ctx) {
      const st = stateOf(ctx), ch = chan(ctx), o = putName(fixProgram(d), uniqueName(nameAt(d), others('programs', cur.program))); if (!cur.cat || !st.kgs) throw new Error(`Read a program from the ${model} first.`);
      const n = count(o), first = Uint8Array.from(o.subarray(0, REC)), old = cur.kgs?.[cur.program] ?? st.kgs; first[42] = old; let at = cur.program; const out = [headMsg(first, at, ch)];
      if (n < old) { const h = Uint8Array.from(o.subarray(0, REC)); h[15] = 127; at = cur.cat.programs.length - 1; cur.cat.programs.splice(cur.program, 1); cur.cat.programs.push(nameAt(o)); out.push(...(F.leavesHole?.(st.info) ? (out.pop(), aside(h, cur.program, ch)) : [headMsg(h, null, ch)]), headMsg(o, at, ch)); }
      for (let i = 0; i < n; i++) out.push(keygroupMsg(keygroupAt(o, i), at, i, ch)); took(o, ctx, at); return out;
    }

    const program = {
      key: 'program', page: 'Program', icon: '▤', label: 'Program', autoLoad: true, init: () => newProgram(), params, cols: 3, target: programTarget,
      sections: [{ key: 'common', label: 'Program' }, ...Array.from({ length: MAX_KG }, (_, i) => ({ key: `kg${i + 1}`, label: `Keygroup ${i + 1}` }))],
      name: (d) => nameAt(d),
      nameField: nameBox('program', (d) => nameAt(d), (d, t) => putName(Uint8Array.from(d), uniqueName(t, others('programs', cur.program))), (d, ctx, before) => { if (!own(before, ctx)) return null; took(d, ctx, cur.program); return headMsg(fixProgram(d), cur.program, chan(ctx)); }),
      fetch: (api) => busy(api, async () => { const c = await T.catalog(api); if (!c.programs.length) throw new Error(`The ${model} holds no program.`); cur.program = Math.min(cur.program, c.programs.length - 1); const d = await T.program(api, cur.program), st = stateOf(api.g); st.program = nameAt(d); st.kgs = count(d); return d; }),
      warning: () => { const d = cur.g?.objectData?.program, there = cur.g?.loadedKeys?.has('program'); return d && there && !own(d, cur.g) ? `This program is not in the ${model}: Send puts it over the one chosen, Add as new keeps both.` : !there ? `No program was read from the ${model} yet: changes are not sent.` : null; },
      note: note('Changes are heard with the next note.'),
      sendParam: (p, v, d, ctx) => { if (!own(d, ctx)) return []; const part = F.part?.(p, d, cur.program, chan(ctx), cur.g && stateOf(cur.g).info); if (part) { if (p.kg === undefined) forget('programs'); return part; } if (p.kg === undefined) { forget('programs'); return headMsg(fixProgram(d), cur.program, chan(ctx)); } return p.kg < count(d) ? keygroupMsg(keygroupAt(fixProgram(d), p.kg), cur.program, p.kg, chan(ctx)) : []; },
      sendAll: { label: 'Send', title: `Send this program to the ${model}, over the one chosen`, question: () => (cur.cat?.programs[cur.program] ? `Replaces program ${cur.program + 1}, "${cur.cat.programs[cur.program]}", in the ${model}.` : ''), build: sendOver },
      actions: [
        { label: 'Add as new', title: `Send this program to the ${model} beside the others`, run: addProgram }, { label: 'Add keygroup', title: 'One more keygroup, a copy or a plain one', run: addKeygroup }, { label: 'Delete keygroup', title: 'Take a keygroup out of the program', run: deleteKeygroup },
        { label: 'Delete program', title: `Delete the program chosen from the ${model}`, run: deleteProgram },
        { label: 'Play this one', title: 'Select its program number, as a program change does', run: (api) => busy(api, async () => { if (!needOwn(api)) return; const y = await T.misc(api); y[3] = api.data[15] & 127; if (!(await T.put(api, miscMsg(y, chan(api.g))))) throw new Error(`The ${model} did not take it.`); const z = F.afterMisc?.(null, chan(api.g), stateOf(api.g).info); if (z) await T.put(api, z); forget('midi'); }) },
      ],
      toSyx: (d) => programMsgs(d, cur.program), fromSyx: (l) => programsOf(l)[0]?.data ?? null,
      generator: { send: 'params', parts: [{ key: 'env', label: 'Envelope 1', groups: ['Envelope 1 (loudness)'] }, { key: 'env2', label: 'Envelope 2', groups: ['Envelope 2'] }, { key: 'filter', label: 'Filter', groups: ['Filter'] }, { key: 'lfo', label: 'LFO', groups: ['LFO', 'Pan modulation'] }, { key: 'out', label: 'Loudness and pitch', groups: ['Output', 'Pitch', 'Keys'] }, { key: 'sample', label: 'Samples: tuning, filter, loudness, pan', groups: ['Sample 1', 'Sample 2', 'Sample 3', 'Sample 4'] }] },
      ...tr.program,
    };

      const programs = {
      key: 'programs', page: 'All programs', icon: '⇶', label: 'All programs', mainlib: false, generator: false, init: () => new Uint8Array(REC), cols: 3, name: () => '',
      sections: [{ key: 'all', label: 'All programs' }, ...Array.from({ length: MAX_PROGRAMS }, (_, i) => ({ key: `p${i + 1}`, label: `Program ${i + 1}` }))],
      params: Array.from({ length: MAX_PROGRAMS }, (_, i) => headParams(kind, { b: REC * i, suffix: `_${i + 1}`, section: `p${i + 1}`, sendKey: `p${i + 1}`, only: F.list }).map((p) => ({ ...p, at: i }))).flat(),
      fetch: (api) => busy(api, async () => { const c = await T.catalog(api), d = new Uint8Array(REC * Math.max(1, c.programs.length)); cur.kgs = []; for (let i = 0; i < c.programs.length; i++) { api.g.setBusy?.(1, `Reading program ${i + 1} of ${c.programs.length}`); const h = await T.head(api, i); cur.kgs[i] = h[42]; d.set(h, REC * i); } return d; }),
      multi: { tab: 'all', label: 'Programs', count: (d) => (d[0] === 1 ? d.length / REC : 0), section: (i) => `p${i + 1}`, partLabel: (i) => `${i + 1} ${cur.cat?.programs[i] ?? ''}`, columns: [{ label: 'Number', params: ['Program number'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Keys', params: ['Low key', 'High key'] }, { label: 'Level', params: ['Stereo level'] }, { label: 'Pan', params: ['Stereo pan'] }, { label: 'Output', params: ['Mono output', 'Individual output'] }], channels, note: 'Programs that share the program number selected play together, each on its own channel and keys.' },
      note: 'A program number changed here moves the program in the unit\'s list when a program is next added or deleted.',
      sendParam: (p, v, d, ctx) => { const h = d.subarray(REC * p.at, REC * (p.at + 1)); if (!h.length || h[0] !== 1) return []; if (p.at === cur.program) forget('program'); return headMsg(h, p.at, chan(ctx)); },
    };

    const shownWave = (g, d) => { const w = g?.loadedKeys?.has?.('wave') ? g.objectData.wave : null; return w && nameAt(w) === nameAt(d) && wordsOf(w) === w32(d, H.length) ? w : null; };
    /** Settings of a sample as this unit may have them: where it lies in memory, its length and its partner are the unit's. */
    const headerOut = (d, ctx) => { const st = stateOf(ctx), o = fixHeader(d.subarray(0, REC)); if (!st.head || w32(st.head, H.length) !== w32(o, H.length)) return []; for (const [a, n] of [[H.address, 8], [H.partner, 2]]) o.set(st.head.subarray(a, a + n), a); return sampleMsg(o, cur.sample, chan(ctx)); };
    const readSample = async (api) => { const c = await T.catalog(api); if (!c.samples.length) throw new Error(`The ${model} holds no sample.`); cur.sample = Math.min(cur.sample, c.samples.length - 1); };
    const sample = {
      key: 'sample', page: 'Sample', icon: '♪', label: 'Sample settings', size: REC, mainlib: false, init: () => newHeader(1000), params: sampleParams(), cols: 4, target: sampleTarget, name: (d) => nameAt(d),
      nameField: nameBox('sample', (d) => nameAt(d), (d, t) => putName(Uint8Array.from(d), uniqueName(t, others('samples', cur.sample))), (d, ctx) => { const m = headerOut(d, ctx); if (m.length && cur.cat) cur.cat.samples[cur.sample] = nameAt(d); return m.length ? m : null; }),
      fetch: async (api) => { await readSample(api); const d = await T.sample(api, cur.sample); stateOf(api.g).head = Uint8Array.from(d); return d; },
      groupInfo: { Points: { wide: true, envelope: false, draw: ({ data, g }) => { const w = shownWave(g, data); if (w) return waveCard(w, marksOf(data)); const e = document.createElement('p'); e.className = 'muted'; e.textContent = 'Read the sample (Wave page) to see it here with its points and loops.'; return e; } } },
      note: note('Changes are heard with the next note. Programs find a sample by its name: after a rename choose it again in them. Read it again after working with samples on the unit.'),
      sendParam: (p, v, d, ctx) => headerOut(d, ctx),
      warning: (ctx) => { const st = stateOf(ctx), d = cur.g?.objectData?.sample; return st.head && (!d || w32(st.head, H.length) === w32(d, H.length)) ? '' : `Read the sample from the ${model} first: until then nothing here is sent.`; },
    };
    const deleteSample = async (api) => {
      const c = await T.catalog(api), n = Math.min(cur.sample, c.samples.length - 1); if (n < 0 || !(await api.confirm('Delete sample', `Deletes sample ${n + 1}, "${c.samples[n]}", from the ${model}. Programs that play it fall silent.`, 'Delete'))) return;
      await busy(api, async () => { if (!(await T.put(api, ask1(chan(api.g), 0x14, ...item(n)), 6000))) throw new Error(`The ${model} did not delete it.`); await T.catalog(api); cur.sample = Math.max(0, Math.min(n, cur.cat.samples.length - 1)); forget('sample', 'wave'); if (cur.cat.samples.length) { const d = await T.sample(api, cur.sample); stateOf(api.g).head = Uint8Array.from(d); api.setData?.(d); } api.refresh?.(); api.toast(`"${c.samples[n]}" deleted.`, 'good', 4000); });
    };
    sample.actions = [{ label: 'Delete sample', title: `Delete the sample chosen from the ${model}`, run: deleteSample }];
    const minutes = (words) => { const s = Math.ceil((packsOf(words) * 48) / 1000); return s < 100 ? `${s} s` : `${Math.round(s / 60)} minutes`; };
    const sendSample = async (api) => {
      const d = Uint8Array.from(api.data), c = await T.catalog(api);
      const r = await api.form('Send sample', [
        { key: 'to', label: 'To', type: 'select', value: 'new', options: [{ value: 'new', label: 'A new sample' }, ...c.samples.map((n, i) => ({ value: String(i), label: `Over ${i + 1} ${n}` }))] },
        { key: 'name', label: 'Name', value: nameAt(d), maxlength: TEXT },
        { key: 'copy', label: 'When replacing', type: 'select', value: 'yes', options: [{ value: 'yes', label: 'Read the old one first, for Put back' }, { value: 'no', label: 'Do not keep the old one' }] },
      ], 'Send', `Takes about ${minutes(wordsOf(d))}. Do not use the ${model} meanwhile.`);
      if (!r) return; const n = r.to === 'new' ? null : Number(r.to), st = stateOf(api.g);
      await busy(api, async () => {
        if (n !== null) st.before = r.copy === 'no' ? null : { name: c.samples[n], data: await T.readWave(api, n, `Reading "${c.samples[n]}" first`) };
        forget('sample'); const at = await T.putSample(api, d, n, r.name), x = Uint8Array.from(d); putName(x, cur.cat.samples[at]); api.setData?.(x); api.refresh?.(); api.toast(`"${cur.cat.samples[at]}" is in the ${model}, every packet taken.`, 'good', 6000);
      });
    };
    const putBack = async (api) => {
      const b = stateOf(api.g).before; if (!b) { api.toast(`No sample of the ${model} was replaced since it was connected.`, 'info', 4000); return; }
      const c = await T.catalog(api), there = c.samples.indexOf(b.name); if (!(await api.confirm('Put sample back', `Puts "${b.name}" back${there >= 0 ? `, over the sample of that name in the ${model}` : ''}.`, 'Put back'))) return;
      await busy(api, async () => { await T.putSample(api, b.data, there >= 0 ? there : null, b.name); forget('sample', 'wave'); api.toast(`"${b.name}" is back.`, 'good', 5000); });
    };
    const importWav = async (api) => {
      const [file] = await pickFiles('.wav,.aif,.aiff,audio/wav'); if (!file) return;
      const buf = await file.arrayBuffer(), w = /\.aiff?$/i.test(file.name) ? parseAiff(buf) : parseWav(buf), stereo = w.channels.length > 1, at = (x) => `${(w.frames / w.sampleRate).toFixed(2)} s, ${Math.round((w.frames * x) / w.sampleRate).toLocaleString('en')} words, sent in ${minutes((w.frames * x) / w.sampleRate)}`;
      const rates = [...new Set([w.sampleRate, 48000, 44100, 32000, 22050, 16000, 11025])].filter((x) => x <= 48000 && x >= LOWEST && x <= w.sampleRate); if (!rates.length) rates.push(clamp(w.sampleRate, LOWEST, 48000));
      const r = await api.form(`Import ${file.name}`, [{ key: 'rate', label: 'Sampling rate', type: 'select', value: String(rates[0]), options: rates.map((x) => ({ value: String(x), label: `${x} Hz: ${at(x)}` })) }, ...(stereo ? [{ key: 'side', label: 'Channel', type: 'select', value: 'mix', options: [{ value: 'mix', label: 'Both, mixed to mono' }, { value: 'L', label: 'Left, named -L' }, { value: 'R', label: 'Right, named -R' }] }] : [])], 'Import'); if (!r) return;
      const rate = Number(r.rate), side = r.side === 'L' || r.side === 'R' ? r.side : '', f = resampleLinear(side ? w.channels[side === 'L' ? 0 : 1] : mixToMono(w.channels), w.sampleRate, rate), k = rate / w.sampleRate, loop = w.loop ? { start: Math.round(w.loop.start * k), end: Math.min(f.length, Math.round((w.loop.end + 1) * k)) - 1 } : null;
      if (f.length < MIN) { api.toast(`Too short: the ${model} needs at least ${MIN} words.`, 'warn', 5000); return; } const name = clean(file.name.replace(/\.[^.]*$/, '')) || 'NEW';
      api.setData?.(fromFloats(f, rate, side ? `${name.slice(0, TEXT - 2).trimEnd()}-${side}` : name, loop)); api.refresh?.(); api.toast(`Imported. Send sample puts it into the ${model}.`, 'good', 5000);
    };
    const exportWav = (api) => { const d = Uint8Array.from(api.data), l = Array.from({ length: LOOPS }, (_, i) => loopOf(d, i)).find((x) => x.dwell); downloadBlob(writeWav([toInt16(d)], w16(d, H.rate), l && d[19] < 2 ? { start: Math.max(0, l.at - l.len + 1), end: l.at } : null), `${safeFileName(nameAt(d) || 'sample')}.wav`, 'audio/wav'); };
    const wave = {
      key: 'wave', page: 'Wave', icon: '∿', label: 'Sample', autoLoad: false, fetchOnOpen: false, init: () => initWave(), notLive: true, target: sampleTarget, cols: 4, name: (d) => nameAt(d),
      nameField: { length: TEXT, upper: true, chars: CHARS, help: '12 characters: capitals, digits, # + - and a full stop', get: (d) => nameAt(d), set: (d, t) => putName(Uint8Array.from(d), t) },
      fetch: (api) => busy(api, async () => { await readSample(api); return T.readWave(api, cur.sample, `Reading "${cur.cat.samples[cur.sample]}"`); }),
      params: [...facts('Sample'), fact('Sample', 'peak', 'Peak', (d) => `${peakOf(d)}%`, 'The loudest point; 100% is as loud as it stores')],
      groupInfo: { Sample: { wide: true, envelope: false, draw: ({ data }) => waveCard(data, marksOf(data)) } },
      note: 'A sample with its settings. About 900 words a second each way: a second of 44.1 kHz takes 50 s.',
      actions: [
        { label: 'Send sample', title: `Send this sample to the ${model}: new, or over one it holds`, run: sendSample }, { label: 'Put back', title: 'Send the sample that was there before the last send from here', run: putBack },
        { label: 'Import WAV', title: 'Load a WAV or AIFF file into this page', run: importWav }, { label: 'Save as WAV', title: 'Save this sample as a WAV file, with its first loop', run: exportWav },
      ],
      toSyx: (d) => waveMsgs(d), fromSyx: (l) => samplesOf(l).find((x) => x.data)?.data ?? null,
      ...tr.wave,
    };
    const drums = {
      key: 'drums', page: 'Drum inputs', icon: '◉', label: 'Drum input settings', size: DRUMS, mainlib: false, init: initDrums, params: drumParams(), cols: 3, name: (d) => nameAt(d),
      nameField: { length: TEXT, upper: true, chars: CHARS, help: '12 characters: capitals, digits, # + - and a full stop', get: (d) => nameAt(d), set: (d, t) => putName(Uint8Array.from(d), t), send: (d, ctx) => drumsMsg(d, chan(ctx)) },
      layout: [0, 1].flatMap((u) => [{ group: `Unit ${u + 1}` }, { group: `Unit ${u + 1} inputs`, wide: true, rows: Array.from({ length: 8 }, (_, i) => ({ label: `Input ${i + 1}`, keys: ['ch', 'note', 'sens', 'trig', 'curve', 'capture', 'recover', 'time'].map((k) => `${k}${u}${i}`) })) }]),
      fetch: async (api) => { cur.g = api.g; return T.drums(api); }, note: `For one or two ME-35T audio trigger units: the ${model} passes these on to them over MIDI.`,
      sendParam: (p, v, d, ctx) => drumsMsg(d, chan(ctx)), sendAll: { label: 'Send', title: 'Send these settings', build: (d, ctx) => drumsMsg(d, chan(ctx)) }, toSyx: (d) => drumsMsg(d), fromSyx: (l) => l.map(drumsOf).find(Boolean) ?? null,
    };
    const miscOut = (d, ctx) => { const st = stateOf(ctx), m = miscMsg(d, st.ch ?? 0); st.ch = d[5] & 127; return m; };
    const midi = {
      key: 'midi', page: 'MIDI', icon: '⚙', label: 'MIDI settings', size: MISC, mainlib: false, init: initMisc, params: F.miscTable(), cols: 3, name: () => '', fetch: async (api) => { cur.g = api.g; return T.misc(api); },
      sendParam: (p, v, d, ctx) => { const m = miscOut(d, ctx), z = F.afterMisc?.(p, d[5], cur.g && stateOf(cur.g).info); return z ? [m, z] : m; }, sendAll: { label: 'Send', title: 'Send these settings', build: (d, ctx) => { const m = miscOut(d, ctx), z = F.afterMisc?.(null, d[5], cur.g && stateOf(cur.g).info); return z ? [m, z] : m; } }, toSyx: (d) => miscMsg(d), fromSyx: (l) => l.map(miscOf).find(Boolean) ?? null, ...F.midi?.({ model, T, chan, busy }),
    };

    const more = F.more?.({ model, kind, cur, T, chan, busy, forget, own, stateOf }) ?? { objects: [], dump: NOTHING };
    const describe = (b) => {
      if (isPacket(b)) return `${model}: part ${b[4] + 1} of a sample`; if (isDumpHead(b)) return `${model}: a sample follows`; if (isAnswer(b)) return `${model}: ${['wait', 'stop', 'send that again', 'go on'][b[3] - 0x7c]}`; if (!isUnit(b)) return null;
      const d = headOf(b) || sampleOf(b), n = itemOf(b) + 1, s = statusOf(b); if (s) return `${model}: version ${s.version}, ${s.freeWords.toLocaleString('en')} words free`;
      const own = more.describe?.(b); if (own) return own;
      return `${model}: ${{ 0: 'ask for its version', 2: 'ask for the names of programs', 3: 'names of programs', 4: 'ask for the names of samples', 5: 'names of samples', 6: `ask for program ${n}`, 7: `program${d ? ` "${nameAt(d)}"` : ''}`, 8: `ask for a keygroup of program ${n}`, 9: `keygroup ${b[7] + 1} of a program`, 10: `ask for the settings of sample ${n}`, 11: `settings of a sample${d ? ` "${nameAt(d)}"` : ''}`, 12: `ask for part of sample ${n}`, 14: 'ask for the drum input settings', 15: 'drum input settings', 16: 'ask for the MIDI settings', 17: 'MIDI settings', 18: `delete program ${n}`, 20: `delete sample ${n}`, 22: b[5] ? 'refused' : 'done' }[b[3]] ?? 'panel or other message'}`;
    };
    function libraryItems(msgs) {
      const out = []; programsOf(msgs).forEach((p, i) => out.push({ key: `p${i}`, label: `Program ${p.n > 127 ? '' : p.n + 1}`.trim(), name: nameAt(p.data), object: 'program', data: p.data, msgs: p.msgs }));
      samplesOf(msgs).forEach((s, i) => out.push(s.data ? { key: `w${i}`, label: 'Sample', name: nameAt(s.data), object: 'wave', data: s.data, msgs: s.msgs } : { key: `h${i}`, label: 'Settings of a sample', name: nameAt(s.head), object: 'sample', data: fixHeader(s.head), msgs: s.msgs }));
      msgs.forEach((m, i) => { const y = miscOf(m), t = drumsOf(m); if (y) out.push({ key: `y${i}`, label: 'MIDI settings', name: '', object: 'midi', data: y, msgs: [m] }); else if (t) out.push({ key: `t${i}`, label: 'Drum input settings', name: nameAt(t), object: 'drums', data: t, msgs: [m] }); });
      return out.concat(more.items?.(msgs) ?? []);
    }
    /** Reads of what the unit holds; before its names are read, of as much as it can hold. A step that finds nothing to ask is over at once. */
    function dumpSteps() {
      const P = cur.cat?.programs, S = cur.cat?.samples, there = (l, i) => !cur.cat || i < cur.cat[l].length, out = [];
      const step = (label, group, index, live, bytes, op, seconds, expect = 1) => out.push({ label, entry: group, group, index, seconds, expect, silentOk: true, accept: (b) => isOp(b, op), bytes: (ctx) => (live() ? bytes(chan(ctx)) : []), get timeout() { return live() ? SLOW : 1; } });
      for (let i = 0; i < (P ? P.length : MAX_PROGRAMS); i++) {
        step(`Program ${i + 1}${P?.[i] ? ` ${P[i]}` : ''}`, 'Programs', i, () => there('programs', i), (ch) => ask1(ch, 6, ...item(i)), 7, 0.2, (got) => { if (!got.length) return false; (cur.kgs ??= [])[i] = headOf(got[0])?.[42] ?? 0; return true; });
        for (let k = 0; k < (cur.kgs?.[i] ? cur.kgs[i] + ASKS : MAX_KG); k += ASKS) { // as many as its input buffer holds
          const n = () => clamp((cur.kgs?.[i] ?? 0) - k, 0, ASKS);
          step(`Program ${i + 1}, keygroups from ${k + 1}`, 'Programs', i, () => there('programs', i) && n() > 0, (ch) => Array.from({ length: n() }, (_, j) => ask1(ch, 8, ...item(i), k + j)), 9, k ? 0 : 0.4, (got) => got.length >= n());
        }
      }
      for (let i = 0; i < (S ? S.length : MAX_SAMPLES); i++) step(`Settings of sample ${i + 1}${S?.[i] ? ` ${S[i]}` : ''}`, 'Sample settings', i, () => there('samples', i), (ch) => ask1(ch, 10, ...item(i)), 11, 0.2);
      return out;
    }
    const def = {
      coverage: F.coverage(model, kind),
      sysex: { manufacturer: [0x47] }, sds: false, // samples go through the Wave page: the standard's messages alone make an S1000 sample without its settings
      minGap: 5, gapAfter: (b, ctx) => {
        if (!isUnit(b)) return 0; const st = stateOf(ctx); if (b[3] === 7) st.sending = headOf(b)?.[42] ?? 0;
        return b[3] === 11 && F.sampleMs ? wireMs(b.length) + F.sampleMs : [7, 9, 11].includes(b[3]) ? wireMs(b.length) + F.workMs(kind, b[3] === 9 ? Math.max(st.sending || 0, st.kgs || 0) : 0) : F.partMs && b[3] > 0x27 && b[3] < 0x2b ? wireMs(b.length) + F.partMs : F.partMs && b[3] === 0x2e ? wireMs(b.length) + 60 : b[3] > 14 ? wireMs(b.length) + 20 : 0;
      },
      unitSetup: SETUP, deviceId: false, identity: false,
      recognise: (b) => [headOf, keygroupOf, sampleOf, drumsOf, miscOf, ...(more.readers || [])].some((f) => f(b)), isOwn: (b) => isUnit(b) || isPacket(b) || isDumpHead(b) || isAnswer(b), isRequest: (b) => isUnit(b) && [0, 2, 4, 6, 8, 10, 12, 14, 16, 0x27, 0x29, 0x2d].includes(b[3]),
      describe, simulate: () => simulator(kind), libraryItems,
      // a sample's settings are taken as sent, its place in memory with them, and its packets need answers: both go through the pages
      skipOnSend: (b) => (!cur.cat && (headOf(b) || keygroupOf(b)) ? 'part(s) of programs: open the Program page first, so that they find their place' : sampleOf(b) || isPacket(b) || isDumpHead(b) ? 'part(s) of samples: open them on the Wave or Sample page' : isUnit(b) && [1, 3, 5, 13, 18, 19, 20, 22, 28].includes(b[3]) ? 'message(s) that hold no settings' : null),
      // a program from a file is made anew, last in the unit's list; its keygroups follow it there
      rewriteOnSend: (b, ctx) => {
        const h = headOf(b), k = h ? null : keygroupOf(b), y = miscOf(b), t = drumsOf(b), ch = chan(ctx), c = (cur.sending ??= { at: 0, number: 0 });
        if (h) { const l = cur.cat ? cur.cat.programs : [], same = l.indexOf(nameAt(h)); if (same >= 0) l.splice(same, 1); l.push(nameAt(h)); c.at = l.length - 1; const first = Uint8Array.from(h); first[0] = 1; first[15] = 127; const last = Uint8Array.from(first); last[15] = h[15]; forget('program', 'programs'); return [...(same >= 0 && F.leavesHole?.(cur.g && stateOf(cur.g).info) ? aside(first, same, ch) : [headMsg(first, null, ch)]), headMsg(last, c.at, ch)]; }
        if (k) { k[0] = 2; return [keygroupMsg(k, c.at, b[7], ch)]; } const z = more.rewrite?.(b, ch); if (z) return z; return y ? [miscOut(((o) => { o[5] = ch; return o; })(Uint8Array.from(y)), ctx)] : t ? [drumsMsg(t, ch)] : null;
      },
      awaitOnSend: (b) => (isOp(b, 0x12) || headOf(b) || keygroupOf(b) || miscOf(b) || drumsOf(b) || more.readers?.some((f) => f(b)) ? { answer: (r) => isOp(r, 0x16), ok: (r) => isOp(r, 0x16) && r[5] === 0, timeout: 1500 } : null),
      sendQuestion: (l) => { const n = programsOf(l).length; return n && cur.cat ? `Adds ${n} program(s) to the ${model}; those of the same name are replaced.` : null; },
      get fullDump() {
        return [
          { label: 'MIDI settings', bytes: (ctx) => ask1(chan(ctx), 16), accept: (b) => !!miscOf(b), expect: 1, timeout: 900, seconds: 0.1 }, { label: 'Drum input settings', bytes: (ctx) => ask1(chan(ctx), 14), accept: (b) => !!drumsOf(b), expect: 1, timeout: 1200, seconds: 0.2 },
          { label: 'Names of programs', bytes: (ctx) => ask1(chan(ctx), 2), accept: () => false, end: (b) => { const l = namesOf(b, 3); if (l) { cur.cat = { programs: l, samples: cur.cat?.samples || [] }; cur.kgs = null; } return !!l; }, timeout: SLOW, seconds: 0.3, silentOk: true },
          { label: 'Names of samples', bytes: (ctx) => ask1(chan(ctx), 4), accept: () => false, end: (b) => { const l = namesOf(b, 5); if (l) cur.cat = { programs: cur.cat?.programs || [], samples: l }; return !!l; }, timeout: SLOW, seconds: 0.3, silentOk: true }, ...dumpSteps(), ...more.dump(),
        ];
      },
      objects: [program, programs, sample, wave, ...more.objects, drums, midi], ...(pages ? { pages: pages({ cur, T, chan, stateOf }) } : {}),
      midiNotes: ['Notes, velocity, release velocity, pitch bend, program change (the number each program has), pressure, modulation wheel, volume, sustain, sostenuto and soft pedals.'],
    };
    def._test = { simulator: () => simulator(kind), stateOf, cur, talk: T }; return def;
  }
  return { REC, MISC, MAX_KG, valuesOf, headOf, headMsg, keygroupMsg, sampleMsg, drumsMsg, statusOf, namesOf, base, newKeygroup, newHead, newProgram, joinProgram, keygroupAt, fixProgram, sameProgram, programMsgs, programsOf, wordsOf, points, loopOf, setLoop, setPoints, fixHeader, newHeader, joined, initWave, toInt16, fromFloats, waveCard, isPacket, dumpAsk, packet, packetWords, waveMsgs, samplesOf, stateOf, initDrums, initMisc, simulator, makeDef, keygroupOf, sampleOf, drumsOf, miscOf, miscMsg, count, wavePart };
}

// ------------------------------------------------------------------ the S1000 family
const EFFECT = ['Off', '14%', '29%', '43%', '57%', '71%', '86%', 'Max'];
const MONO = [[255, 'Off'], ...Array.from({ length: 8 }, (_, i) => [i, String(i + 1)])];
const headTable = ({ P, amount, both, tune, once, b, kind: s1100 }) => [
  P('MIDI response', 'number', 'Program number', 15, { options: Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]), control: 'list', help: 'The program change that chooses it. Programs that share a number play together', ...once }),
  P('MIDI response', 'channel', 'MIDI channel', 16, { options: [...channels, [255, 'Omni']], control: 'list', ...once }),
  P('MIDI response', 'low', 'Low key', 19, { options: keys(), control: 'list', ...once }), P('MIDI response', 'high', 'High key', 20, { options: keys(), control: 'list', ...once }),
  P('MIDI response', 'octave', 'Octave shift', 21, { min: -2, max: 2, signed: true, format: plus, ...once }),
  P('MIDI response', 'poly', 'Polyphony', 17, { min: 0, max: 15, format: (v) => String(v + 1), parse: (t) => Math.round(Number(t)) - 1, ...once }), P('MIDI response', 'priority', 'Priority', 18, { options: [[0, 'Low'], [1, 'Normal'], [2, 'High'], [3, 'Hold']], help: 'Which programs give up voices first', ...once }),
  P('MIDI response', 'reassign', 'Reassignment', 61, { options: [[0, 'Oldest'], [1, 'Quietest']], help: 'The note that gives up its voice', ...once }),
  amount('Output', 'loudness', 'Loudness', 25), both('Output', 'velLoud', 'Velocity > loudness', 26), both('Output', 'keyLoud', 'Key > loudness', 27), both('Output', 'pressLoud', 'Pressure > loudness', 28),
  amount('Output', 'level', 'Stereo level', 23, 'Level at the left and right outputs', once), both('Output', 'pan', 'Stereo pan', 24, undefined, { format: panText }),
  P('Output', 'mono', 'Mono output', 22, { options: MONO, help: 'The single output it also plays through', ...once }),
  P('Output', 'effect', 'Effects output', 56, { options: (s1100 ? EFFECT : ['Off', 'On']).map((t, i) => [i, t]), help: s1100 ? 'Level sent to the effects' : 'Whether it goes to the effects output', get: (d) => (s1100 ? Math.min(d[b + 56], 7) : d[b + 56] ? 1 : 0), ...once }),
  ...(s1100 ? [P('Output', 'monoScale', 'Mono output scale', 70, { options: [[0, '-6 dB'], [1, '+0 dB'], [2, '+12 dB']], ...once })] : []),
  amount('Pan modulation', 'panRate', 'Speed', 29), amount('Pan modulation', 'panDepth', 'Depth', 30), amount('Pan modulation', 'panDelay', 'Delay', 31), both('Pan modulation', 'keyPan', 'Key > pan', 32), both('Pan modulation', 'wheelPan', 'Mod wheel > pan', 57),
  P('Pitch', 'trans', 'Transpose', 65, { min: -50, max: 50, format: (v) => `${plus(v)} st`, ...tune(0) }), P('Pitch', 'fine', 'Fine', 65, { min: -50, max: 49, format: (v) => `${plus(v)} ct`, ...tune(1) }),
  P('Pitch', 'bend', 'Bend wheel', 39, { min: 0, max: 12, format: (v) => `${v} st`, ...once }), P('Pitch', 'pressPitch', 'Pressure > pitch', 40, { min: -12, max: 12, signed: true, format: (v) => `${plus(v)} st` }),
  amount('LFO', 'lfoRate', 'Speed', 33), amount('LFO', 'lfoDepth', 'Depth', 34, 'Vibrato'), amount('LFO', 'lfoDelay', 'Delay', 35),
  both('LFO', 'keyRate', 'Key > speed', 67), both('LFO', 'keyDepth', 'Key > depth', 68), both('LFO', 'keyDelay', 'Key > delay', 69),
  amount('LFO', 'lfoWheel', 'Mod wheel', 36, 'Depth the modulation wheel adds'), amount('LFO', 'lfoPress', 'Pressure', 37, 'Depth key pressure adds'), amount('LFO', 'lfoVel', 'Velocity', 38, 'Depth that playing harder adds'),
  P('LFO', 'desync', 'Desync', 59, { options: OFFON, help: 'Each note has a vibrato of its own' }),
  amount('Soft pedal', 'softLoud', 'Loudness reduction', 62, undefined, once), amount('Soft pedal', 'softAttack', 'Attack stretch', 63, undefined, once), amount('Soft pedal', 'softFilter', 'Filter close', 64, undefined, once),
  P('Keygroups', 'keygroups', 'Keygroups', 42, { readOnly: true, options: Array.from({ length: 256 }, (_, i) => [i, String(i)]), set: () => {}, ...once }),
  P('Keygroups', 'xfade', 'Keygroup crossfade', 41, { options: OFFON, help: 'Keygroups that share keys fade into one another', ...once }), P('Keygroups', 'coherent', 'Sample coherence', 58, { options: OFFON, help: 'All samples of a note start at the same moment', ...once }),
  ...NOTES.map((n, i) => P('Temperament', `temper${i}`, n, 44 + i, { min: -25, max: 25, signed: true, format: (v) => `${plus(v)} ct`, ...once })),
];
const keygroupTable = ({ P, amount, both, tune, env, once, zones }) => [
  P('Keys', 'kLow', 'Low key', 3, { options: keys(), control: 'list', ...once }), P('Keys', 'kHigh', 'High key', 4, { options: keys(), control: 'list', ...once }),
  P('Keys', 'kTrans', 'Transpose', 5, { min: -50, max: 50, format: (v) => `${plus(v)} st`, ...tune(5, 0) }), P('Keys', 'kFine', 'Fine', 5, { min: -50, max: 49, format: (v) => `${plus(v)} ct`, ...tune(5, 1) }), both('Keys', 'beat', 'Beat', 130, 'Detune by a fixed beat, the same on every key'),
  P('Keys', 'zXfade', 'Velocity crossfade', 30, { options: OFFON, help: 'Samples whose velocities overlap fade into one another', ...once }),
  ...zones(),
  amount('Filter', 'cutoff', 'Frequency', 7), P('Filter', 'keyFilter', 'Key follow', 8, { min: -24, max: 24, signed: true, format: plus, help: '+12: an octave for each octave' }), both('Filter', 'velFilter', 'Velocity > frequency', 9), both('Filter', 'pressFilter', 'Pressure > frequency', 10), both('Filter', 'envFilter', 'Envelope 2 > frequency', 11),
  ...env('Envelope 1 (loudness)', 'amp', 12), P('Envelope 1 (loudness)', 'hold', 'Attack hold', 131, { options: OFFON, help: 'The attack is played to its end when the key is let go early' }),
  both('Envelope 1 (loudness)', 'velAttack', 'Velocity > attack', 16), both('Envelope 1 (loudness)', 'velRelease', 'Velocity > release', 17), both('Envelope 1 (loudness)', 'offRelease', 'Release velocity > release', 18), both('Envelope 1 (loudness)', 'keyDecay', 'Key > decay, release', 19), both('Envelope 1 (loudness)', 'velLoudness', 'Velocity > loudness offset', 148),
  ...env('Envelope 2', 'mod', 20), both('Envelope 2', 'velAttackB', 'Velocity > attack', 24), both('Envelope 2', 'velReleaseB', 'Velocity > release', 25), both('Envelope 2', 'offReleaseB', 'Release velocity > release', 26), both('Envelope 2', 'keyDecayB', 'Key > decay, release', 27), both('Envelope 2', 'velMod', 'Velocity > envelope', 28), both('Envelope 2', 'envPitch', 'Envelope > pitch', 29),
];
const miscTable = () => {
  const p = (group, key, label, offset, o) => ({ group, key, label, offset, size: 1, sendKey: 'all', ...o }), flag = { options: OFFON, get: undefined };
  const F = (group, key, label, offset, help) => ({ ...p(group, key, label, offset, { ...flag, help }), get: (d) => (d[offset] ? 1 : 0), set: (d, v) => { d[offset] = v; } });
  return [
    F('Program select', 'pc', 'Program change', 2, 'Whether program changes choose the program number that plays'), p('Program select', 'pcCh', 'Channel', 0, { options: channels, control: 'list', dynamic: (d) => ({ hidden: !!d[1] }) }), F('Program select', 'pcOmni', 'Omni', 1, 'On: program changes on every channel count'),
    p('Program select', 'selected', 'Program number', 3, { options: Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]), control: 'list', help: 'The programs of this number play' }),
    F('Play', 'omni', 'Omni', 4, 'On: every program hears every channel'), p('Exclusive', 'excl', 'Exclusive channel', 5, { options: Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]), control: 'list', help: 'The editor follows it' }),
  ];
};
const S1000 = family({
  name: 'akai-s1000', rec: 150, misc: 6, maxKeygroups: 99, maxPrograms: 100, maxSamples: 250, loops: 8, headTable, keygroupTable, miscTable, misc0: [0, 1, 1],
  head0: Object.assign(Array(71).fill(0), [1, 150, 0, 30, 15, 29, 30, 10, 26, 28, 25, 17, 28, 11, 23, 0, 0, 15, 1, 24, 127, 0, 255, 99, 0, 80, 20, 0, 0, 50, 0, 0, 0, 50, 0, 0, 30, 0, 0, 2, 0, 0, 1, 1], { 59: 1, 62: 10, 63: 10, 64: 10, 70: 1 }), // as its own first program
  waves: { 'akai-s3000-wave': 192 }, keygroup0: [2, 0, 0, 24, 127, 0, 0, 99, 12, 0, 0, 0, 0, 30, 99, 45, 0, 0, 0, 0, 0, 50, 99, 45, 0, 0, 0, 0, 0, 0, 1, 4, 255, 255],
  list: ['number', 'channel', 'low', 'high', 'octave', 'poly', 'priority', 'loudness', 'level', 'pan', 'mono', 'effect'],
  version: (major, minor) => ({ s1100: major >= 5, major, version: `${major >= 5 ? major - 5 : major}.${minor}` }),
  other: (s, s1100) => (s.major > 9 ? 'S3000, CD3000 or a later model' : s.s1100 === s1100 ? null : s.s1100 ? 'S1100' : 'S1000'),
  /** ms it works on 150 bytes it was sent. A keygroup takes longer in a large program: 89 (of 5) to 371 (of 99), the S1100 19 more. */
  workMs: (s1100, kgs = 0) => (s1100 ? 130 : 110) + 0.03 * kgs * kgs,
  unit: (s1100) => ({ blocks: 434, words: 0x200000, screen: s1100 ? demoScreen() : null, version: s1100 ? [30, 9] : [40, 4] }),
  coverage: (model, s1100) => `Edits every value the ${model} sends over MIDI: programs with their keygroups, sample settings with 8 loops, drum input and MIDI settings; reads, sends and deletes programs and samples, WAV files too.${s1100 ? ' Its effects are set through its own screen, shown on the Screen page.' : ''} Checked against its own OS running in an emulator, not yet on a real ${model}.`,
});
export const { REC, MISC, MAX_KG, valuesOf, headOf, headMsg, keygroupMsg, sampleMsg, drumsMsg, statusOf, namesOf, base, newKeygroup, newHead, newProgram, joinProgram, keygroupAt, fixProgram, sameProgram, programMsgs, programsOf, wordsOf, points, loopOf, setLoop, setPoints, fixHeader, newHeader, joined, initWave, toInt16, fromFloats, waveCard, isPacket, dumpAsk, packet, packetWords, waveMsgs, samplesOf, stateOf, initDrums, initMisc, simulator, makeDef, keygroupOf, sampleOf, drumsOf, miscOf, miscMsg, count, wavePart } = S1000;
