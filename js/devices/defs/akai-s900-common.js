// Akai S900 and S950 (1986 / 1988): 12-bit samplers with 8 voices, programs of keygroups. One protocol, read from their own
// code (S900 1.2a, S950 1.0a, 1.2a and 1.2b, NEC V30) and checked by running it (tools/akai/s900_machine.mjs, check_s900.mjs);
// docs/devices/akai-s900.md. akai-s900.js and akai-s950.js are made here.
//
//   F0 47 ch op 40 nn 00 [each byte as its low 7 bits, then bit 7] xx F7     xx: the XOR of them all
//     00 ask for the drum settings (answer 07)    01 the MIDI settings (08)    02 program nn (09)
//     03 the names of all programs and samples (0B: 'P' or 'S', number, 10 characters; no pairs, no xx)
//     04 the settings of sample nn (0A);   07, 08, 09, 0A are also what it takes, without an answer
//   F0 7E 00 nn 00 F7                                      ask for the wave of sample nn, whole
//   F0 7E 01 nn 00 0C <period 3> <length 3> <loop start 3> <loop end 3> type {number, 60 words, xx} F7     one long message
//     each way, the Sample Dump Standard's forerunner: F0 7E 7F F7 after the header and each packet, 7E: again, 7D: no.
//
// What its code does and the editor allows for:
//   - an nn past the last program or sample means the last one: the names are read first
//   - a program written takes the place of nn and of any other with its name, past the last it is new; it is then the one
//     that plays. One that does not fit is dropped without a word: read back
//   - more than 28 keygroups do not fit its receive buffer
//   - programs find their samples by name
//   - a wave that arrives is called by its number ("05") and takes the place of any other sample of that name. While the
//     unit moves its memory over a wave replaced, it loses what comes in: a short wave goes first and takes the loss
//   - an S900 stops with DIVIDE ERROR at sampling rates from 7 to under 8 kHz
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { parseWav, parseAiff, writeWav, mixToMono, resampleLinear } from '../../core/wav.js';
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { hashBytes, paramIO, clamp, tidy, adsr } from './translate-helpers.js';
import { ask, sleep, wireMs, wordAt, putWord, peakOf, waveCard } from './akai-sampler-common.js';

export const HEAD = 38, KG = 70, HEADER = 60, SYSTEM = 40, DRUMS = 262, MAX_KG = 28, PACK = 60, MAX_WORDS = 0x1fffff;
const FAMILY = 'akai-s900', ACK_GAP = 45; // ms; a packet takes 39 ms on the cable

// ------------------------------------------------------------------ messages
const xor = (l) => l.reduce((a, b) => a ^ b, 0);
export const ask1 = (ch, op, n = 0) => Uint8Array.from([0xf0, 0x47, ch, op, 0x40, n, 0, 0xf7]);
const msg = (ch, op, n, d) => { const p = [...d].flatMap((v) => [v & 127, v >> 7]); return Uint8Array.from([0xf0, 0x47, ch, op, 0x40, n, 0, ...p, xor(p), 0xf7]); };
export const isUnit = (b) => b?.[0] === 0xf0 && b[1] === 0x47 && b[2] < 16 && b[4] === 0x40 && b[6] === 0 && b[b.length - 1] === 0xf7 && (b[3] < 5 ? b.length === 8 : b[3] > 6 && b[3] < 12);
export const isWave = (b) => b?.[0] === 0xf0 && b[1] === 0x7e && b[2] === 1 && b[4] === 0 && b.length > 20 && (b.length - 20) % (2 * PACK + 2) === 0;
const isAnswer = (b) => b?.length === 4 && b[1] === 0x7e && b[2] >= 0x7d;
const isWaveAsk = (b) => b?.length === 6 && b[1] === 0x7e && b[2] === 0;
function valuesOf(b, op) {
  if (!isUnit(b) || b[3] !== op || !(b.length & 1)) return null;
  const p = b.subarray(7, -2);
  if (xor([...p]) !== b[b.length - 2] || p.some((v, i) => i & 1 && v > 1)) return null;
  return Uint8Array.from({ length: p.length >> 1 }, (_, i) => p[2 * i] | (p[2 * i + 1] << 7));
}
const sized = (d, n) => (d?.length === n ? d : null);
export const drumsOf = (b) => sized(valuesOf(b, 7), DRUMS);
export const systemOf = (b) => sized(valuesOf(b, 8), SYSTEM);
export const headerOf = (b) => sized(valuesOf(b, 10), HEADER);
export const programOf = (b) => { const d = valuesOf(b, 9); return d && d.length >= HEAD + KG && (d.length - HEAD) % KG === 0 ? d : null; };
const text = (l) => String.fromCharCode(...l).replace(/[^ -~]/g, ' ').trimEnd();
/** The names of all programs and samples, or null. */
export function catalogOf(b) {
  if (!isUnit(b) || b[3] !== 11 || (b.length - 9) % 12 || xor([...b.subarray(7, -1)])) return null;
  const c = { programs: [], samples: [] };
  for (let i = 7; i + 12 <= b.length - 2; i += 12) { const l = b[i] === 0x50 ? c.programs : b[i] === 0x53 ? c.samples : null; if (!l) return null; l[b[i + 1]] = text(b.subarray(i + 2, i + 12)); }
  return c;
}
export const drumsMsg = (d, ch = 0) => msg(ch, 7, 0, fixDrums(d));
export const systemMsg = (d, ch = 0) => msg(ch, 8, 0, d);

// ------------------------------------------------------------------ names, bytes
const S8 = (v) => (v > 127 ? v - 256 : v), w16 = (d, o) => d[o] | (d[o + 1] << 8), s16 = (d, o) => (w16(d, o) ^ 0x8000) - 0x8000, w32 = (d, o) => w16(d, o) + w16(d, o + 2) * 65536;
const put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; }, put32 = (d, o, v) => { put16(d, o, v); put16(d, o + 2, Math.floor(v / 65536)); };
export const nameAt = (d, o = 0) => text(d.subarray(o, o + 10));
export const putName = (d, name, o = 0) => { const s = String(name).padEnd(10); for (let i = 0; i < 10; i++) d[o + i] = s.charCodeAt(i) & 127; return d; };
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +-';
const clean = (s) => [...String(s).toUpperCase().replace(/_/g, ' ')].filter((c) => CHARS.includes(c)).join('').slice(0, 10).trim();
/** `name` as none of `others` has it: the unit keeps one program, or sample, of a name. */
export function uniqueName(name, others) {
  const has = new Set(others.map((x) => x.trimEnd())); let s = name.trimEnd() || 'NEW';
  for (let i = 2; has.has(s); i++) { const t = `-${i}`; s = (name.trimEnd() || 'NEW').slice(0, 10 - t.length) + t; }
  return s;
}
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`; // its C3 is note 60
const keys = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, `${noteName(from + i)} (${from + i})`]);
const plus = (v) => (v > 0 ? `+${v}` : String(v)), sixteenths = (v) => (v ? `${plus(v)} (${plus(v * 6.25)} ct)` : '0'), two = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ a program: 38 bytes, then 70 a keygroup
export const base = (i) => HEAD + KG * i, count = (d) => Math.floor((d.length - HEAD) / KG);
const K = { high: 0, low: 1, threshold: 2, attack: 3, decay: 4, sustain: 5, release: 6, velFilter: 7, keyFilter: 8, velAttack: 9, velRelease: 10, velLoud: 11, warpVel: 12, warp: 13, warpTime: 14, lfoDelay: 15, lfoRate: 16, lfoDepth: 17, flags: 18, output: 19, channel: 20, lfoPress: 21, lfoWheel: 22, vcfAmount: 23, soft: 24, vcf: 34, softTune: 42, softFilter: 44, softLoud: 45, loud: 46, loudTune: 64, loudFilter: 66, loudLoud: 67, next: 68 };
const DEFAULT_KG = [0x7f, 0x18, 0x80, 0, 0x50, 0x63, 0x1e, 10, 50, 0, 0, 30, 0, 0, 99, 64, 64, 0, 4, 255, 0, 0, 50, 0]; // as its own first program
const S950_KG = [20, 20, 20, 20, 64, 0]; // its filter envelope, and two bytes it does not read
export function newKeygroup(s950, sample = 'TONE') {
  const k = new Uint8Array(KG); k.set(DEFAULT_KG); if (s950) k[K.lfoRate] = 42; putName(k, sample, K.soft); k.fill(32, 34, 40); if (s950) k.set(S950_KG, 34);
  k[K.softFilter] = 99; k.fill(32, K.loud, K.loud + 16); k[K.loudFilter] = 99; return k;
}
export function newProgram(s950, name = 'NEW', sample = 'TONE') { const d = new Uint8Array(HEAD + KG); putName(d, name); d.fill(32, 10, 16); d[22] = 255; if (s950) d[27] = 255; d.set(newKeygroup(s950, sample), HEAD); return chain(d); }
/** The count and the chain through the keygroups: the unit follows them wherever they lead, the last must end it. */
export function chain(d) { const n = count(d); d[23] = n; for (let i = 0; i < n; i++) put16(d, base(i) + K.next, i < n - 1 ? 1 : 0); return d; }
export const programMsg = (d, n, ch = 0) => msg(ch, 9, n, chain(Uint8Array.from(d)));
/** Two programs alike but for what the unit keeps for itself (pointers). */
export function sameProgram(a, b) {
  if (a?.length !== b?.length) return false;
  return a.every((v, i) => v === b[i] || (i < HEAD ? i === 18 || i === 19 || i === 23 : [40, 41, 62, 63, 68, 69].includes((i - HEAD) % KG)));
}
const tuneOf = (v) => { const st = Math.floor((v + 8) / 16); return [st, v - 16 * st]; };

// what the lists of samples show: the unit's, then names a program uses that the unit has not
const samplesFor = (d, known) => {
  const l = [...known]; for (let i = 0; i < count(d); i++) for (const o of [...(d[base(i) + K.threshold] ? [K.soft] : []), ...(d[base(i) + K.threshold] < 128 ? [K.loud] : [])]) { const n = nameAt(d, base(i) + o); if (n && !l.includes(n)) l.push(n); }
  return l;
};
function programParams(s950, cur) {
  const list = (d) => ['', ...samplesFor(d, cur.cat?.samples || [])];
  const one = (i) => {
    const b = base(i), has = (d) => d.length >= b + KG, S = i + 1;
    const P = (group, key, label, at, o = {}) => ({
      key: `${key}${S}`, section: `kg${S}`, group, label, offset: b + at, size: 1, sendKey: 'all', ...o,
      get: (d) => (!has(d) ? o.options?.[0][0] ?? 0 : o.get ? o.get(d, b) : o.signed ? S8(d[b + at]) : d[b + at]), signed: undefined,
      set: (d, v) => { if (has(d)) { if (o.set) o.set(d, v, b); else d[b + at] = v & 255; } },
      dynamic: (d, ctx) => (!has(d) || o.hide?.(d, b) ? { hidden: true } : o.dyn?.(d, ctx, b) || {}),
    });
    const amount = (group, key, label, at, help, o) => P(group, key, label, at, { min: 0, max: 99, help, ...o }), both = (group, key, label, at, help, o) => P(group, key, label, at, { min: -50, max: 50, signed: true, format: plus, help, ...o });
    const flag = (group, key, label, bit, help, o) => P(group, key, label, K.flags, { options: [[0, 'Off'], [1, 'On']], help, get: (d) => (d[b + K.flags] >> bit) & 1, set: (d, v) => { d[b + K.flags] = (d[b + K.flags] & ~(1 << bit)) | (v << bit); }, ...o });
    const noLoud = (d) => d[b + K.threshold] === 128, noSoft = (d) => d[b + K.threshold] === 0;
    const side = (group, pre, word, at, hide) => {
      const sample = P(group, `${pre}Sample`, `${word} sample`, at.name, {
        options: [[0, 'None']], control: 'list', generator: false, hide, help: 'Programs find a sample by its name: a sample renamed must be chosen again',
        get: (d) => Math.max(0, list(d).indexOf(nameAt(d, b + at.name))), set: (d, v) => { const l = list(d); if (l[v] !== undefined) putName(d, l[v], b + at.name); },
        dyn: (d) => ({ options: list(d).map((n, k) => [k, !k ? 'None' : cur.cat && !cur.cat.samples.includes(n) ? `${n} (not in the unit)` : n]) }),
      });
      const tune = (part) => ({ hide, get: (d) => tuneOf(s16(d, b + at.tune))[part], set: (d, v) => { const t = tuneOf(s16(d, b + at.tune)); t[part] = v; put16(d, b + at.tune, 16 * t[0] + t[1]); } });
      return [
        sample, P(group, `${pre}Trans`, 'Transpose', at.tune, { min: -50, max: 50, format: (v) => `${plus(v)} st`, help: 'In semitones', ...tune(0) }),
        P(group, `${pre}Fine`, 'Fine', at.tune, { min: -8, max: 7, format: sixteenths, help: 'In 1/16 semitones, as the unit shows it', ...tune(1) }),
        amount(group, `${pre}Filter`, 'Filter', at.filter, 'Low-pass filter: 99 is open', { hide }), both(group, `${pre}Loud`, 'Loudness', at.loud, 'Louder or softer than the sample', { hide }),
      ];
    };
    return [
      P('Keys', 'low', 'Low key', K.low, { options: keys(24, 127), control: 'list', generator: false }), P('Keys', 'high', 'High key', K.high, { options: keys(24, 127), control: 'list', generator: false }),
      P('Keys', 'threshold', 'Velocity switch', K.threshold, { min: 0, max: 128, format: (v) => (v === 128 ? '128: soft only' : v === 0 ? '0: loud only' : String(v)), generator: false, help: 'Notes from this velocity up play the loud sample, those below it the soft one. 128: no loud sample' }),
      ...(s950 ? [] : [flag('Keys', 'velXfade', 'Velocity crossfade', 1, 'Fades from the soft to the loud sample', { generator: false })]),
      ...side('Soft sample', 'soft', 'Soft', { name: K.soft, tune: K.softTune, filter: K.softFilter, loud: K.softLoud }, noSoft),
      ...side('Loud sample', 'loud', 'Loud', { name: K.loud, tune: K.loudTune, filter: K.loudFilter, loud: K.loudLoud }, noLoud),
      amount('Envelope', 'attack', 'Attack', K.attack), amount('Envelope', 'decay', 'Decay', K.decay), amount('Envelope', 'sustain', 'Sustain', K.sustain), amount('Envelope', 'release', 'Release', K.release),
      ...(s950 ? [amount('Filter', 'fAttack', 'Attack', 34), amount('Filter', 'fDecay', 'Decay', 35), amount('Filter', 'fSustain', 'Sustain', 36), amount('Filter', 'fRelease', 'Release', 37), both('Filter', 'fAmount', 'Amount', K.vcfAmount, 'How far this envelope opens the filter, or closes it')] : []),
      amount('Filter', 'keyFilter', 'Key follow', K.keyFilter, 'How much higher keys open the filter. At 50 the tone stays even'),
      amount('Velocity', 'velLoud', 'Loudness', K.velLoud, 'How much playing harder makes it louder'), amount('Velocity', 'velFilter', 'Filter', K.velFilter, 'How much playing harder opens the filter'), amount('Velocity', 'velAttack', 'Attack', K.velAttack, 'How much playing harder changes the attack'),
      both('Velocity', 'velRelease', 'Release', K.velRelease, 'How much velocity changes the release'), ...(s950 ? [flag('Velocity', 'relVel', 'Release velocity', 4, 'Release follows how fast the key is let go')] : []),
      amount('Warp', 'warpVel', 'Velocity', K.warpVel, 'How much velocity bends the start of the note'), both('Warp', 'warp', 'Offset', K.warp, 'The pitch a note starts from'), amount('Warp', 'warpTime', 'Time', K.warpTime, 'How long it takes to reach its pitch'),
      amount('LFO', 'lfoDepth', 'Depth', K.lfoDepth, 'Vibrato'), amount('LFO', 'lfoRate', 'Rate', K.lfoRate), amount('LFO', 'lfoDelay', 'Delay', K.lfoDelay), flag('LFO', 'desync', 'Desync', 2, 'Each note has a vibrato of its own'),
      amount('LFO', 'lfoPress', 'By pressure', K.lfoPress, 'Depth that key pressure adds'), amount('LFO', 'lfoWheel', 'By mod wheel', K.lfoWheel, 'Depth that the modulation wheel adds'),
      P('Output', 'output', 'Output', K.output, { options: [[255, 'All'], ...Array.from({ length: 8 }, (_, k) => [k, `${k + 1}`]), [8, 'Left'], [9, 'Right']], generator: false, help: 'All: any free voice. 1-8: that voice and its own output' }),
      P('Output', 'channel', 'MIDI channel', K.channel, { options: Array.from({ length: 16 }, (_, k) => [k, `Basic +${k}`]), control: 'list', generator: false, help: 'Counted from the unit\'s basic channel; past channel 16 the keygroup is silent. With Omni on it is ignored', dyn: (_d, ctx) => { const y = stateOf(ctx).system; return y && !(y[27] & 0x80) ? { options: Array.from({ length: 16 }, (_, k) => [k, (y[27] & 15) + k > 15 ? `Silent (basic +${k})` : `${(y[27] & 15) + k + 1} (basic +${k})`]) } : {}; } }),
      flag('Output', 'fixed', 'Constant pitch', 0, 'Every key plays the same pitch', { generator: false }), flag('Output', 'oneShot', 'One shot', 3, 'Plays to its end when the key is let go', { generator: false }),
    ];
  };
  return [
    { section: 'common', group: 'Program', key: 'keyLoud', label: 'Key loudness', offset: 16, size: 1, min: -50, max: 50, format: plus, help: 'How much louder, or softer, higher keys are', get: (d) => s16(d, 16), set: (d, v) => put16(d, 16, v) },
    { section: 'common', group: 'Program', key: 'xfade', label: 'Positional crossfade', offset: 21, size: 1, options: [[0, 'Off'], [255, 'On']], help: 'Keygroups that share keys fade into one another', get: (d) => (d[21] & 128 ? 255 : 0), set: (d, v) => { d[21] = v; } },
    ...(s950 ? [{ section: 'common', group: 'Program', key: 'number', label: 'MIDI program', offset: 26, size: 1, options: Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]), control: 'list', generator: false, help: 'The program change that chooses it', get: (d) => d[26] & 127, set: (d, v) => { d[26] = v; } }] : []),
    { section: 'common', group: 'Program', key: 'keygroups', label: 'Keygroups', offset: 23, size: 1, readOnly: true, generator: false, options: Array.from({ length: 100 }, (_, i) => [i, String(i)]), get: count, set: () => {} },
  ].map((p) => ({ ...p, sendKey: 'all' })).concat(Array.from({ length: MAX_KG }, (_, i) => one(i)).flat());
}

// ------------------------------------------------------------------ a sample's settings: 60 bytes
const H = { length: 16, rate: 20, pitch: 22, loud: 24, mode: 26, end: 28, start: 32, loop: 36, xfaded: 42, dir: 43 };
const ONE = 0x4f, LOOP = 0x4c, ALT = 0x41, NEAR = 100, MIN_LOOP = 5;
export const points = (d) => ({ length: w32(d, H.length), start: w32(d, H.start), end: w32(d, H.end), loop: w32(d, H.loop) });
export function setPoints(d, p, moved = 'end') {
  const n = w32(d, H.length); let { start, end, loop } = { ...points(d), ...p };
  if (moved === 'start') { start = clamp(start, 0, Math.max(0, n - NEAR)); end = clamp(end, Math.min(n, start + NEAR), n); } else { end = clamp(end, Math.min(n, NEAR), n); start = clamp(start, 0, Math.max(0, end - NEAR)); }
  put32(d, H.start, start); put32(d, H.end, end); put32(d, H.loop, clamp(loop, MIN_LOOP, Math.max(MIN_LOOP, end)));
}
/** Where a point can stand, the others staying where they are. */
function pointRange(d, key) {
  const { length: n, start, end } = points(d);
  return key === 'start' ? { min: 0, max: Math.max(0, end - NEAR) } : key === 'end' ? { min: Math.min(n, start + NEAR), max: n } : { min: MIN_LOOP, max: Math.max(MIN_LOOP, end) };
}
const LOWEST = 8000, rateLimit = (s950) => (s950 ? 48000 : 40000); // the unit's own highest; it takes up to 50000
/** Settings the unit can live with: points inside the sample, a rate that does not stop it. */
export function fixHeader(d) {
  const o = Uint8Array.from(d); put16(o, H.rate, clamp(w16(o, H.rate), LOWEST, 50000)); put16(o, H.pitch, clamp(w16(o, H.pitch), 24 * 16 - 8, 96 * 16 + 7)); put16(o, H.loud, clamp(s16(o, H.loud), -50, 50));
  if (![ONE, LOOP, ALT].includes(o[H.mode])) o[H.mode] = ONE; if (![0x4e, 0x52].includes(o[H.dir])) o[H.dir] = 0x4e;
  setPoints(o, {}); return o;
}
export const headerMsg = (d, n, ch = 0) => msg(ch, 10, n, fixHeader(d));
export function newHeader(words, rate = 32000, name = 'NEW') { const d = new Uint8Array(HEADER); putName(d, name); d.fill(32, 10, 16); put32(d, H.length, words); put16(d, H.rate, rate); put16(d, H.pitch, 960); d[H.mode] = ONE; d[H.dir] = 0x4e; put32(d, H.end, words); put32(d, H.loop, Math.min(words, 2000)); return d; }
function sampleParams() {
  const point = (key, label, help) => ({ group: 'Points', key, label, offset: H[key], size: 1, min: 0, max: MAX_WORDS, control: 'number', input: 'number', generator: false, help, get: (d) => points(d)[key], set: (d, v) => setPoints(d, { [key]: v }, key), dynamic: (d) => ({ ...pointRange(d, key), hidden: key === 'loop' && d[H.mode] === ONE }) });
  return [
    { group: 'Points', key: 'mode', label: 'Replay mode', offset: H.mode, size: 1, options: [[ONE, 'One shot'], [LOOP, 'Looping'], [ALT, 'Alternating']], get: (d) => ([LOOP, ALT].includes(d[H.mode]) ? d[H.mode] : ONE), set: (d, v) => { d[H.mode] = v; setPoints(d, {}); } },
    point('start', 'Start', 'The word it starts at, at least 100 before End'), point('end', 'End', 'Where it stops, or loops'), point('loop', 'Loop length', 'The last words before End, played over and over: at least 5'),
    { group: 'Points', key: 'dir', label: 'Direction', offset: H.dir, size: 1, options: [[0x4e, 'Normal'], [0x52, 'Reverse']] },
    { group: 'Pitch and level', key: 'pitch', label: 'Nominal pitch', offset: H.pitch, size: 1, options: keys(24, 96), control: 'list', help: 'The key that plays it at its sampling rate', get: (d) => clamp(tuneOf(w16(d, H.pitch))[0], 24, 96), set: (d, v) => put16(d, H.pitch, 16 * v + tuneOf(w16(d, H.pitch))[1]) },
    { group: 'Pitch and level', key: 'fine', label: 'Fine pitch', offset: H.pitch, size: 1, min: -8, max: 7, format: sixteenths, help: 'In 1/16 semitones, as the unit shows it', get: (d) => tuneOf(w16(d, H.pitch))[1], set: (d, v) => put16(d, H.pitch, 16 * tuneOf(w16(d, H.pitch))[0] + v) },
    { group: 'Pitch and level', key: 'loudness', label: 'Loudness', offset: H.loud, size: 1, min: -50, max: 50, format: plus, get: (d) => s16(d, H.loud), set: (d, v) => put16(d, H.loud, v) },
    ...facts('Recording'),
    { group: 'Recording', key: 'xfaded', label: 'Velocity crossfade', offset: H.xfaded, size: 1, readOnly: true, options: [[0, ''], [1, 'Yes']], help: 'Two samples joined on the unit, the soft one and the loud one', get: (d) => (d[H.xfaded] ? 1 : 0), set: () => {}, dynamic: (d) => ({ hidden: !d[H.xfaded] }) },
  ].map((p) => ({ ...p, sendKey: 'all' }));
}
const fact = (group, key, label, get, help) => ({ key, label, help, group, readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(get(d))]] }) });
const facts = (group) => [
  fact(group, 'words', 'Length', (d) => `${points(d).length.toLocaleString('en')} words, 12 bit`), fact(group, 'rate', 'Sampling rate', (d) => `${w16(d, H.rate).toLocaleString('en')} Hz`),
  fact(group, 'time', 'Lasts', (d) => `${(points(d).length / Math.max(1, w16(d, H.rate))).toFixed(2)} s`, 'At its nominal pitch'),
];

// ------------------------------------------------------------------ a sample whole: its 60 bytes of settings, then the words
const u21 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127], at21 = (b, o) => b[o] | (b[o + 1] << 7) | (b[o + 2] << 14);
export const wordsOf = (d) => (d.length - HEADER) >> 1, wavePart = (d) => d.subarray(HEADER);
const joined = (h, w) => { const d = new Uint8Array(HEADER + w.length); d.set(h); d.set(w, HEADER); return d; };
/** With an even number of words, as the unit keeps them. */
export function evenWords(d) { if (!(wordsOf(d) & 1)) return d; const o = new Uint8Array(d.length + 2), n = wordsOf(d) + 1; o.set(d); putWord(wavePart(o), n - 1, 2048); put32(o, H.length, n); return o; }
export function waveMsg(d, n) {
  const words = wordsOf(d), w = wavePart(d), p = points(d), loops = d[H.mode] !== ONE, b = [0xf0, 0x7e, 1, n, 0, 12, ...u21(Math.round(1e9 / clamp(w16(d, H.rate), LOWEST, 50000))), ...u21(words), ...u21(loops ? Math.max(0, p.end - p.loop) : p.end), ...u21(p.end), d[H.mode] === ALT ? 1 : 0];
  for (let i = 0, k = 0; i < words; i += PACK, k++) {
    let x = 0; b.push(k & 127);
    for (let j = i; j < i + PACK; j++) { const lo = j < words ? w[2 * j] : 0, hi = j < words ? w[2 * j + 1] : 64; b.push(hi, lo); x ^= hi ^ lo; }
    b.push(x);
  }
  b.push(0xf7); return Uint8Array.from(b);
}
/** The sample of a dump, its settings as far as the dump tells them; null when a packet does not add up. */
export function waveOf(b) {
  if (!isWave(b)) return null;
  const words = at21(b, 9), packs = (b.length - 20) / (2 * PACK + 2); if (words < 1 || words > packs * PACK) return null;
  const w = new Uint8Array(2 * words);
  for (let k = 0; k < packs; k++) {
    const o = 19 + k * (2 * PACK + 2); let x = 0; if (b[o] !== (k & 127)) return null;
    for (let j = 0; j < PACK; j++) { const hi = b[o + 1 + 2 * j], lo = b[o + 2 + 2 * j], i = k * PACK + j; x ^= hi ^ lo; if (i < words) { w[2 * i] = lo; w[2 * i + 1] = hi; } }
    if (x !== b[o + 1 + 2 * PACK]) return null;
  }
  const h = newHeader(words, Math.floor(1e9 / Math.max(1, at21(b, 6))), two(b[3])), from = at21(b, 12), to = at21(b, 15);
  if (to - from >= MIN_LOOP && to <= words) { h[H.mode] = b[18] ? ALT : LOOP; setPoints(h, { end: to, loop: to - from }); }
  return joined(h, w);
}
export function initWave(words = 600) { const d = joined(newHeader(words), new Uint8Array(2 * words)), w = wavePart(d); for (let i = 0; i < words; i++) putWord(w, i, 2048); return d; }
/** A recording (floats) as a sample of 12 bits. loop: {start, end} (its last word) or null. */
export function fromFloats(f, rate, name, loop = null) {
  const words = Math.min(f.length, MAX_WORDS), d = joined(newHeader(words, rate, name), new Uint8Array(2 * words)), w = wavePart(d);
  for (let i = 0; i < words; i++) putWord(w, i, clamp(2048 + f[i] * 2047, 0, 4095));
  if (loop && loop.end - loop.start + 1 >= MIN_LOOP) { d[H.mode] = LOOP; setPoints(d, { end: loop.end + 1, loop: loop.end - loop.start + 1 }); }
  return d;
}
export const toInt16 = (d) => Int16Array.from({ length: wordsOf(d) }, (_, i) => (wordAt(wavePart(d), i) - 2048) << 4);

// ------------------------------------------------------------------ talking to it
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  if (!states.has(key)) states.set(key, { ch: null, system: null, program: null, before: null });
  return states.get(key);
}
const SHORT = 2000, NEW_GAP = 400; // ms; a new name costs the unit up to 100 ms with 99 of them, and what comes in meanwhile is lost
async function busy(api, f) { try { return await f(); } finally { api.g.setBusy?.(0); } }

/** Everything that talks to the unit. cur: what the pages show (shared by them). */
function talk(model, s950, cur) {
  const get = (api, op, n, reply, bytes) => ask(api, ask1(stateOf(api.g).ch ?? 0, op, n), (b) => isUnit(b) && b[3] === reply, wireMs(bytes) + SHORT);
  const lost = (what) => new Error(`The ${model} sent ${what} that does not add up. Read it again.`);
  /** The MIDI settings, on the channel known, else on each of the sixteen. */
  async function system(api) {
    const st = stateOf(api.g);
    for (const ch of new Set([...(st.ch === null ? [] : [st.ch]), ...Array(16).keys()])) {
      const r = await ask(api, ask1(ch, 1), (b) => isUnit(b) && b[3] === 8, wireMs(89) + 250); if (!r) continue;
      const d = systemOf(r); if (!d) throw lost('settings'); st.ch = ch; st.system = d; return Uint8Array.from(d);
    }
    throw new Error(`The ${model} does not answer. Connect its MIDI IN and MIDI OUT, let it finish recording or using the disk, and set Control by MIDI on its MIDI page 05.`);
  }
  async function catalog(api) {
    const st = stateOf(api.g); cur.g = api.g; if (st.ch === null) await system(api);
    let r = await get(api, 3, 0, 11, 1300); if (!r) { await system(api); r = await get(api, 3, 0, 11, 1300); }
    const c = r && catalogOf(r); if (!c) throw r ? lost('names') : new Error(`The ${model} does not send its names.`);
    cur.cat = c; cur.held = new Set(c.programs); return c;
  }
  const program = async (api, n) => { const r = await get(api, 2, n, 9, 4600), d = r && programOf(r); if (!d) throw r ? lost('a program') : new Error(`The ${model} does not send program ${n + 1}.`); return d; };
  const header = async (api, n) => { const r = await get(api, 4, n, 10, 130), d = r && headerOf(r); if (!d) throw r ? lost('settings') : new Error(`The ${model} does not send sample ${n + 1}.`); return d; };
  const drums = async (api) => { if (stateOf(api.g).ch === null) await system(api); const r = await get(api, 0, 0, 7, 540), d = r && drumsOf(r); if (!d) throw r ? lost('drum settings') : new Error(`The ${model} does not send its drum settings.`); return d; };
  /** Write program n (past the last: a new one) and see that it is there. */
  async function writeProgram(api, d, n) {
    if (count(d) > MAX_KG) throw new Error(`This program has ${count(d)} keygroups. Over MIDI the ${model} takes ${MAX_KG}.`);
    const m = programMsg(d, n, stateOf(api.g).ch ?? 0); await api.g.client.send(m); await sleep(wireMs(m.length) + NEW_GAP);
    const c = await catalog(api), at = c.programs.indexOf(nameAt(d)), back = at < 0 ? null : await program(api, at);
    if (!sameProgram(back, d)) throw new Error(`The ${model} did not take the program: its memory is full. ${s950 ? '' : 'It holds 66 programs, keygroups and samples together. '}Nothing was changed.`);
    cur.program = at; stateOf(api.g).program = nameAt(d); return at;
  }
  /** Read the wave of sample n: the answers to its packets go out by the clock. */
  async function readWave(api, n, title) {
    const g = api.g, h = await header(api, n), packs = Math.ceil(points(h).length / PACK), GO = Uint8Array.from([0xf0, 0x7e, 0x7f, 0xf7]), total = (packs + 1) * ACK_GAP;
    let got = null, over = false, t0 = performance.now();
    const answers = () => { // two to spare, which it ignores after the end
      t0 = performance.now() + 60;
      if (g.client.sendAt) for (let i = 0; i < packs + 3; i++) g.client.sendAt(GO, t0 + i * ACK_GAP); // timed by the MIDI port: a background tab does not slow them
      else (async () => { await sleep(60); for (let i = 0; i < packs + 3 && !over; i++) { await g.client.send(GO); await sleep(ACK_GAP); } })().catch(() => {});
    };
    const via = { g: { transport: g.transport, client: { send: async (b) => { await g.client.send(b); answers(); } } } };
    const tick = setInterval(() => { g.setBusy?.(1, `${title}: ${clamp((100 * (performance.now() - t0)) / total, 0, 99)}%`); }, 500);
    try { got = await ask(via, Uint8Array.from([0xf0, 0x7e, 0, n, 0, 0xf7]), (b) => isWave(b) && b[3] === n, total + 4000); } finally { over = true; clearInterval(tick); }
    const d = got && waveOf(got);
    if (!d || wordsOf(d) !== points(h).length) { if (!got) await g.client.send(Uint8Array.from([0xf0, 0x7e, 0x7d, 0xf7])); throw new Error(got ? 'The sample arrived with errors. Read it again.' : `The ${model} did not send the whole sample. Try again with nothing else on its MIDI IN.`); }
    return joined(h, wavePart(d));
  }
  /** Send a wave: 'ok', 'full' or 'bad'. */
  async function sendWave(api, d, n) {
    const m = waveMsg(d, n), packs = (m.length - 20) / (2 * PACK + 2), t0 = performance.now(); let ok = 0, bad = 0, no = false;
    const tick = setInterval(() => { api.g.setBusy?.(1, `Sending the sample: ${clamp((100 * (performance.now() - t0)) / wireMs(m.length), 0, 99)}%`); }, 500);
    try { await ask(api, m, (b) => { if (!isAnswer(b)) return false; if (b[2] === 0x7f) ok++; else if (b[2] === 0x7e) bad++; else no = true; return ok + bad > packs || no; }, 4000); } finally { clearInterval(tick); }
    return no ? 'full' : !bad && ok === packs + 1 ? 'ok' : 'bad';
  }
  /** Put sample d into the unit, over sample n or (null) as a new one, called `name`. */
  async function putSample(api, given, n, name) {
    const d = evenWords(given);
    const g = api.g, c = await catalog(api), at = n ?? c.samples.length, words = wordsOf(d), st = stateOf(g);
    if (words < NEAR || wavePart(d).some((v) => v > 127)) throw new Error(`This is no sample for the ${model}: it needs at least ${NEAR} words.`);
    if (at > 99) throw new Error(`The ${model} holds no more samples.`);
    const same = c.samples.findIndex((s, i) => i !== at && s === two(at)); // it would go when the wave arrives under that name
    if (same >= 0) throw new Error(`Sample ${same + 1} is called "${two(at)}", the name the ${model} gives this one while it arrives. Rename it first.`);
    let r = 'bad';
    for (let go = 0; go < 2 && r === 'bad'; go++) {
      if (n !== null || go) { // while the memory moves up, what comes in is lost: a short wave takes that loss
        g.setBusy?.(1, 'Making room'); const old = points(await header(api, at)).length;
        await g.client.send(waveMsg(initWave(clamp(old, 8 * PACK, 60 * PACK)), at)); await sleep(wireMs(60 * 122) + 500);
        for (let i = 0; i < 12 && !(await get(api, 3, 0, 11, 1300)); i++) await sleep(1000); // it waits 10 s for a packet cut short
      }
      r = await sendWave(api, d, at);
    }
    if (r === 'full') throw new Error(`The ${model} has no room for ${words.toLocaleString('en')} words.${n === null ? '' : ' The sample it replaced is gone: use Put back.'}`);
    const now = await header(api, at); if (r !== 'ok' || points(now).length !== words) throw new Error(`The ${model} did not take the whole sample. Send it again.`);
    const h = fixHeader(d.subarray(0, HEADER)); h.set(now.subarray(H.length, H.length + 4), H.length); h[H.xfaded] = 0; putName(h, uniqueName(clean(name) || 'NEW', c.samples.filter((_, i) => i !== at)));
    await g.client.send(headerMsg(h, at, st.ch ?? 0)); const back = await header(api, at);
    if ([0, 10, H.rate, H.end, H.start, H.loop].some((o) => back[o] !== h[o]) || nameAt(back) !== nameAt(h)) throw new Error(`The ${model} has the sample but not its settings. Set them on the Sample page.`);
    await catalog(api); cur.sample = at; return at;
  }
  return { system, catalog, program, header, drums, writeProgram, readWave, sendWave, putSample };
}

// ------------------------------------------------------------------ the drum inputs: 22 bytes, then 30 an input
const DI = 22, DN = 30;
/** What the panel works out from the gain and the threshold. */
function fixDrums(d) { const o = Uint8Array.from(d); for (let i = 0; i < 8; i++) { const b = DI + DN * i; o[b + 18] = (o[b + 3] * 171) >> 8; o[b + 5] = 3 * o[b + 4] + 8; } return o; }
export function initDrums(s950) { const d = new Uint8Array(DRUMS); for (let i = 0; i < 8; i++) d.set(s950 ? [i, 0, 60, 50, 20, 68, 0, 0, 255, 25, 2, 0, 12, 0, 120, 0, 80, 0, 33] : [i, 0, 60, 50, 20, 68, 0, 0, 0, 0, 0, 0, 12, 0, 120, 0, 80, 0, 33], DI + DN * i); return d; }
const drumParams = (s950) => [
  ...(s950 ? [] : [{ group: 'Trigger board', key: 'on', label: 'Drum inputs', offset: 0, size: 1, options: [[0, 'Off'], [1, 'On']], get: (d) => (d[0] ? 1 : 0) }, { group: 'Trigger board', key: 'sensitivity', label: 'Sensitivity', offset: 1, size: 1, options: [[0, 'Low'], [1, 'High']], get: (d) => (d[1] ? 1 : 0) }].map((p) => ({ ...p, set: (d, v) => { d[p.offset] = v; } }))),
  ...Array.from({ length: 8 }, (_, i) => {
    const b = DI + DN * i, at = { group: 'Inputs', size: 1 }, ms = (key, label, o, min, max, help) => ({ ...at, key: `${key}${i}`, label, offset: b + o, min, max, control: 'number', format: (v) => `${v} ms`, help, get: (d) => Math.round(w16(d, b + o) / 4), set: (d, v) => put16(d, b + o, 4 * v) });
    return [
      { ...at, key: `ch${i}`, label: 'MIDI channel', offset: b + 1, options: Array.from({ length: 16 }, (_x, k) => [k, String(k + 1)]), control: 'list' }, { ...at, key: `note${i}`, label: 'Pitch', offset: b + 2, options: keys(24, 127), control: 'list', help: 'The note a hit plays' },
      { ...at, key: `gain${i}`, label: 'Gain', offset: b + 3, min: s950 ? 0 : 1, max: 99, set: (d, v) => { d[b + 3] = v; d[b + 18] = (v * 171) >> 8; }, get: (d) => d[b + 3] },
      ...(s950 ? [{ ...at, key: `threshold${i}`, label: 'Threshold', offset: b + 9, min: 0, max: 99, help: 'Softer hits are ignored' }, { ...at, key: `curve${i}`, label: 'Velocity curve', offset: b + 10, options: Array.from({ length: 8 }, (_x, k) => [k, String(k + 1)]) }] : [{ ...at, key: `threshold${i}`, label: 'Threshold', offset: b + 4, min: 1, max: 40, help: 'Softer hits are ignored', get: (d) => d[b + 4], set: (d, v) => { d[b + 4] = v; d[b + 5] = 3 * v + 8; } }]),
      ms('capture', 'Capture time', 12, s950 ? 0 : 1, 20, 'How long a hit is measured'), ms('ontime', 'On time', 14, 1, s950 ? 4000 : 9999, 'How long the note is held'), ms('recovery', 'Recovery', 16, 1, s950 ? 63 : 99, 'How soon the next hit counts'),
    ];
  }).flat(),
].map((p) => ({ ...p, sendKey: 'all' }));

// ------------------------------------------------------------------ the MIDI settings: 40 bytes
export const initSystem = () => Uint8Array.from([0x44, 0x45, 0x46, 0x41, 0x55, 0x4c, 0x54, 0x20, 0x50, 0x52, 32, 32, 32, 32, 32, 32, 0, 0, 0, 0, 1, 0, 60, 0, 64, 0, 0, 128, 0, 1, 255, 0, 80, 70, 28, 7, 192, 3, 0, 0]);
const systemParams = () => {
  const p = (group, key, label, offset, o) => ({ group, key, label, offset, size: 1, sendKey: 'all', ...o }), onOff = [[0, 'Off'], [255, 'On']], flagOf = (o) => (d) => (d[o] ? 255 : 0);
  return [
    p('Receive', 'channel', 'Basic channel', 27, { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), control: 'list', get: (d) => d[27] & 15, set: (d, v) => { d[27] = (d[27] & 0xf0) | v; } }),
    p('Receive', 'omni', 'Omni', 27, { options: [[0, 'Off'], [128, 'On']], help: 'On: every keygroup hears every channel', get: (d) => d[27] & 128, set: (d, v) => { d[27] = (d[27] & 127) | v; } }),
    p('Receive', 'pc', 'Program change', 30, { options: onOff, get: flagOf(30) }), p('Receive', 'loudness', 'Loudness', 28, { options: onOff, help: 'Whether MIDI volume (CC 7) is heard', get: flagOf(28) }),
    p('Receive', 'wheel', 'Pitch wheel', 35, { min: 0, max: 12, format: (v) => `${v} st`, help: 'How far the pitch wheel bends, in semitones' }),
    p('Playback key', 'testCh', 'Channel', 20, { options: Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]), control: 'list', help: 'TEST on the unit: the note its playback key plays' }), p('Playback key', 'testKey', 'Key', 22, { options: keys(24, 127), control: 'list' }), p('Playback key', 'testVel', 'Velocity', 24, { min: 1, max: 127 }),
    p('RS232', 'control', 'Control by', 29, { readOnly: true, options: [[1, 'MIDI'], [2, 'RS232']], help: 'Set on the unit only: with RS232 it no longer hears MIDI' }),
    p('RS232', 'baud', 'Baud rate', 36, { min: 30, max: 5760, control: 'number', input: 'number', format: (v) => String(v * 10), parse: (t) => Math.round(Number(t) / 10), get: (d) => w16(d, 36), set: (d, v) => put16(d, 36, v) }),
  ];
};

// ------------------------------------------------------------------ the shared synth model
function translators(id, s950, params) {
  const own = params.filter((p) => /1$/.test(p.key) && p.section === 'kg1'), { get } = paramIO(own), u = (d, k) => get(d, `${k}1`) / 99;
  const program = {
    toCommon: (d) => ({
      model: COMMON_MODEL, kind: 'patch', name: nameAt(d), voice: { mode: 'poly' }, osc: [{ wave: 'sample:akai-s900', coarse: get(d, 'softTrans1'), fine: get(d, 'softFine1') * 6.25 }], mix: { balance: -1 }, pitch: { lfo1: u(d, 'lfoDepth') },
      filter: { type: 'lpf', cutoff: u(d, d[HEAD + K.threshold] ? 'softFilter' : 'loudFilter'), resonance: 0, keyFollow: (get(d, 'keyFilter1') / 50), envDepth: s950 ? get(d, 'fAmount1') / 50 : 0, ...(s950 ? { env: adsr(u(d, 'fAttack'), u(d, 'fDecay'), u(d, 'fSustain'), u(d, 'fRelease')) } : {}) },
      amp: { level: 0.8, env: adsr(u(d, 'attack'), u(d, 'decay'), u(d, 'sustain'), u(d, 'release')) }, lfo: [{ wave: 'sine', rate: u(d, 'lfoRate'), fade: u(d, 'lfoDelay') }], velocity: { on: true, depths: { amp: u(d, 'velLoud'), filter: u(d, 'velFilter') } },
      extra: { family: FAMILY, model: id, program: toBase64(d), match: hashBytes(Uint8Array.from(d).filter((_, i) => i > 9 && i !== 18 && i !== 19 && (i < HEAD || ![40, 41, 62, 63].includes((i - HEAD) % KG)))) },
    }),
    fromCommon(c, from) {
      const r = emptyReport(), x = c.extra;
      if (x?.family === FAMILY && x.program) {
        const d = fromBase64(x.program); r.mapped.push('the whole program with its keygroups');
        if ((x.model === 'akai-s950') !== s950) { // the bytes only one of them uses
          for (let i = 0; i < count(d); i++) { const b = base(i); if (s950) { d.set(S950_KG, b + 34); d[b + K.vcfAmount] = 0; d[b + K.flags] &= ~16; } else { d.fill(32, b + 34, b + 40); d[b + K.vcfAmount] = 0; d[b + K.flags] &= ~16; } }
          if (s950) d[27] = 255; else { d[27] = 0; d[26] = 0; r.dropped.push('the filter envelope and release velocity (the S900 has none)'); }
        }
        r.approximated.push('its samples by name: send them too'); return { data: chain(d), report: r };
      }
      const d = Uint8Array.from(from?.length >= HEAD + KG ? from : newProgram(s950)), n = Math.min(count(d), MAX_KG), o = (c.osc || []).find(Boolean) || {}, e = c.amp?.env || {}, f = c.filter || {}, z = c.velocity?.on === false ? {} : c.velocity?.depths || {};
      if (c.name) putName(d, clean(c.name) || 'NEW');
      for (let i = 1; i <= n; i++) {
        const { set } = paramIO(params.filter((p) => p.section === `kg${i}`), i === 1 ? r : emptyReport()), v = (k, val, what, m = 99) => { if (Number.isFinite(val)) set(d, `${k}${i}`, clamp(val * m, m === 99 ? 0 : -50, m), what); };
        for (const k of ['attack', 'decay', 'sustain', 'release']) v(k, e[k], `amp ${k}`);
        v('softFilter', f.cutoff, 'filter cutoff'); v('loudFilter', f.cutoff); v('keyFilter', Number.isFinite(f.keyFollow) ? Math.min(1, Math.abs(f.keyFollow) / 1.98) : NaN, 'filter key follow');
        if (s950) { v('fAmount', f.envDepth, 'filter envelope amount', 50); for (const k of ['Attack', 'Decay', 'Sustain', 'Release']) v(`f${k}`, f.env?.[k.toLowerCase()], `filter ${k.toLowerCase()}`); }
        v('lfoDepth', Math.abs(c.pitch?.lfo1 ?? NaN), 'vibrato depth'); v('lfoRate', c.lfo?.[0]?.rate, 'LFO rate'); v('lfoDelay', c.lfo?.[0]?.fade, 'LFO delay'); v('velLoud', Math.abs(z.amp ?? NaN), 'velocity to loudness'); v('velFilter', Math.abs(z.filter ?? NaN), 'velocity to filter');
        for (const [w, at] of [['soft', K.softTune], ['loud', K.loudTune]]) if (Number.isFinite(o.coarse) || Number.isFinite(o.fine)) put16(d, base(i - 1) + at, 16 * clamp((Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0), -50, 50) + clamp((Number(o.fine) || 0) / 6.25, -8, 7) );
      }
      r.mapped.push('tuning'); r.dropped.push('the waves: it plays the samples of the program it starts from');
      if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono'); if (f.resonance) r.dropped.push('resonance'); if (f.envDepth && !s950) r.dropped.push('the filter envelope');
      if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects');
      return { data: chain(d), report: tidy(r) };
    },
  };
  const wave = {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: nameAt(d), extra: { family: `${FAMILY}-wave`, model: id, wave: toBase64(d), match: hashBytes(wavePart(d)) } }),
    fromCommon(c, from) {
      const r = emptyReport();
      if (c?.extra?.family === `${FAMILY}-wave` && c.extra.wave) { r.mapped.push('the whole sample with its settings'); return { data: fromBase64(c.extra.wave), report: r }; }
      r.dropped.push('samples of another model (they do not translate)'); return { data: Uint8Array.from(from?.length > HEADER ? from : initWave()), report: r };
    },
  };
  return { program, wave };
}

// ------------------------------------------------------------------ demo mode: answers as their OS does
function demoWave(n) {
  const words = [12000, 7000, 5000][n], d = joined(newHeader(words, 32000, ['BASS C2', 'KICK', 'SNARE'][n]), new Uint8Array(2 * words)), w = wavePart(d);
  for (let i = 0; i < words; i++) { const e = Math.min(1, i / 60) * Math.exp(-i / [7000, 1800, 900][n]), t = i / 60; putWord(w, i, clamp(2048 + 1800 * e * [0.6 * Math.sin(2 * Math.PI * t) + 0.4 * Math.sin(4 * Math.PI * t + i / 4000), Math.sin(2 * Math.PI * t * (1 + 3 * Math.exp(-i / 400))), Math.sin(i * i * 12.9898)][n], 0, 4095)); }
  if (!n) { d[H.mode] = LOOP; setPoints(d, { end: 11940, loop: 600 }); } return d;
}
function simulator(s950) {
  const st = { system: initSystem(), drums: initDrums(s950), programs: [], samples: [0, 1, 2].map(demoWave), sending: null, taking: null, slots: s950 ? 200 : 66, words: s950 ? 1000000 : 500000 };
  const bass = newProgram(s950, 'BASS', 'BASS C2'), kit = new Uint8Array(HEAD + 2 * KG); kit.set(newProgram(s950, 'KIT', 'KICK')); kit.set(newKeygroup(s950, 'SNARE'), HEAD + KG); kit.set([47, 24], HEAD); kit.set([127, 48], HEAD + KG); for (const i of [0, 1]) kit[base(i) + K.flags] |= 9;
  st.programs.push(bass, chain(kit)); if (s950) st.programs.forEach((p, i) => { p[26] = i; });
  const link = () => { for (const p of st.programs) for (let i = 0; i < count(p); i++) for (const [n, q] of [[K.soft, 40], [K.loud, 62]]) { const at = st.samples.findIndex((s) => nameAt(s) === nameAt(p, base(i) + n)); put16(p, base(i) + q, at < 0 ? 0 : 0x9000 + HEADER * at); } }; link();
  const used = () => st.samples.length + st.programs.reduce((a, p) => a + 1 + count(p), 0), clip = (l, n) => Math.min(n, l.length - 1);
  const hears = (ch) => st.system[27] & 128 || ch === (st.system[27] & 15), answer = (op, d) => [msg(st.system[16] & 15, op, 0, d)], GO = Uint8Array.from([0xf0, 0x7e, 0x7f, 0xf7]);
  function place(l, d, n) { // over n and any of its name, else last
    const name = nameAt(d); if (n < l.length) l[n] = d; else l.push(d);
    for (let i = l.length - 1; i >= 0; i--) if (l[i] !== d && nameAt(l[i]) === name) l.splice(i, 1);
  }
  return {
    state: st,
    handle(b) {
      if (isAnswer(b)) { const s = st.sending; if (!s) return []; if (b[2] !== 0x7f) { st.sending = null; return []; } if (--s.left) return []; st.sending = null; return [s.msg]; }
      if (isWaveAsk(b)) { if (!st.samples.length) return []; const d = st.samples[clip(st.samples, b[3])]; st.sending = { left: Math.ceil(wordsOf(d) / PACK) + 1, msg: waveMsg(d, b[3]) }; return []; }
      if (isWave(b)) {
        const got = waveOf(b), d = got && evenWords(got), packs = (b.length - 20) / 122; if (!d) return [...Array(packs).fill(GO), Uint8Array.from([0xf0, 0x7e, 0x7e, 0xf7])];
        const old = st.samples[b[3]]; if (st.samples.reduce((a, s) => a + wordsOf(s), 0) - (old ? wordsOf(old) : 0) + wordsOf(d) > st.words || (!old && used() >= st.slots)) return [Uint8Array.from([0xf0, 0x7e, 0x7d, 0xf7])];
        put32(d, H.end, wordsOf(got)); put16(d, H.rate, Math.ceil(1e9 / at21(b, 6)) - 1); if (d[H.mode] === ONE) put32(d, H.loop, Math.min(wordsOf(d), 2000)); place(st.samples, d, b[3]); link(); return Array(packs + 1).fill(GO);
      }
      if (!isUnit(b) || !hears(b[2])) return [];
      if (b[3] === 0) return answer(7, st.drums); if (b[3] === 1) return answer(8, st.system);
      if (b[3] === 2 && st.programs.length) return answer(9, st.programs[clip(st.programs, b[5])]);
      if (b[3] === 3) { const l = [[0x50, st.programs], [0x53, st.samples]].flatMap(([c, x]) => x.flatMap((d, i) => [c, i, ...putName(new Uint8Array(10), nameAt(d))])); return [Uint8Array.from([0xf0, 0x47, st.system[16] & 15, 11, 0x40, 0, 0, ...l, xor(l), 0xf7])]; }
      if (b[3] === 4 && st.samples.length) return answer(10, st.samples[clip(st.samples, b[5])].subarray(0, HEADER));
      if (b[3] === 7) { const d = drumsOf(b); if (d) st.drums = d; }
      if (b[3] === 8) { const d = systemOf(b); if (d) st.system = d; }
      if (b[3] === 9) { const d = programOf(b); if (d) { const old = st.programs[b[5]]; if (used() - (old ? 1 + count(old) : 0) + 1 + count(d) <= st.slots && count(d) <= MAX_KG) { place(st.programs, d, b[5]); link(); } } }
      if (b[3] === 10 && st.samples.length) { const d = headerOf(b), s = st.samples[clip(st.samples, b[5])]; if (d) { put32(d, H.loop, Math.min(w32(d, H.loop), w32(d, H.end))); s.set(d); link(); } }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition of either model
export function makeDef({ id, model, s950 }) {
  const cur = { program: 0, sample: 0, cat: null, held: new Set(), g: null }, T = talk(model, s950, cur), params = programParams(s950, cur), tr = translators(id, s950, params);
  const forget = (...l) => { for (const k of l) cur.g?.loadedKeys?.delete(k); };
  const listOf = (what) => () => { const l = cur.cat?.[what]; return l?.length ? l.map((n, i) => [i, `${i + 1} ${n}`]) : [[0, '1']]; };
  const programTarget = { label: 'Program', title: `The program of the ${model} edited here`, options: listOf('programs'), value: () => cur.program, set: (v) => { cur.program = Number(v); } };
  const sampleTarget = { label: 'Sample', title: `The sample of the ${model} edited here`, options: listOf('samples'), value: () => cur.sample, set: (v) => { cur.sample = Number(v); forget('sample', 'wave'); } };
  const others = (what, at) => (cur.cat?.[what] || []).filter((_, i) => i !== at);
  const own = (d, ctx) => stateOf(ctx).program !== null && nameAt(d) === stateOf(ctx).program; // the page holds the unit's program, not one from the library
  const nameBox = (what, get, set, send) => ({ length: 10, upper: true, chars: CHARS, help: `10 characters: capitals, digits, + and -. The ${model} keeps one ${what} of a name`, get, set, send });
  const note = (t) => `${t} The ${model} forgets everything when it is switched off: save to its disk or in the Branch Library.`;

  async function change(api, d, n, done) { await busy(api, async () => { const was = cur.program; try { await T.writeProgram(api, d, n); } catch (e) { cur.program = was; throw e; } api.setData?.(d); api.refresh?.(); }); api.toast(done, 'good', 4000); }
  const needOwn = (api) => { if (own(api.data, api.ctx ?? api.g)) return true; api.toast(`This program is not in the ${model} yet: use Send or Add as new first.`, 'warn', 6000); return false; };
  async function addKeygroup(api) {
    if (!needOwn(api)) return; const d = Uint8Array.from(api.data), n = count(d); if (n >= MAX_KG) { api.toast(`Over MIDI the ${model} takes ${MAX_KG} keygroups.`, 'warn', 5000); return; }
    const r = await api.form('Add keygroup', [{ key: 'from', label: 'Copy of', type: 'select', value: String(n - 1), options: [...Array.from({ length: n }, (_, i) => ({ value: String(i), label: `Keygroup ${i + 1}: ${nameAt(d, base(i) + K.soft) || nameAt(d, base(i) + K.loud) || 'no sample'}` })), { value: 'new', label: 'None: a plain one' }] }], 'Add'); if (!r) return;
    const o = new Uint8Array(d.length + KG); o.set(d); o.set(r.from === 'new' ? newKeygroup(s950, cur.cat?.samples[0]) : d.subarray(base(Number(r.from)), base(Number(r.from)) + KG), d.length); await change(api, chain(o), cur.program, `Keygroup ${n + 1} added.`);
  }
  async function deleteKeygroup(api) {
    if (!needOwn(api)) return; const d = api.data, n = count(d); if (n < 2) { api.toast('A program has at least one keygroup.', 'warn', 4000); return; }
    const r = await api.form('Delete keygroup', [{ key: 'n', label: 'Keygroup', type: 'select', value: String(n - 1), options: Array.from({ length: n }, (_, i) => ({ value: String(i), label: `${i + 1}: ${nameAt(d, base(i) + K.soft) || nameAt(d, base(i) + K.loud) || 'no sample'}` })) }], 'Delete'); if (!r) return;
    const i = Number(r.n); await change(api, chain(Uint8Array.from([...d.subarray(0, base(i)), ...d.subarray(base(i) + KG)])), cur.program, `Keygroup ${i + 1} deleted.`);
  }
  async function addProgram(api) { const c = await T.catalog(api), d = chain(Uint8Array.from(api.data)); putName(d, uniqueName(nameAt(d), c.programs)); await change(api, d, c.programs.length, `"${nameAt(d)}" added.`); }

  const program = {
    key: 'program', page: 'Program', icon: '▤', label: 'Program', autoLoad: true, init: () => newProgram(s950), params, cols: 3, target: programTarget,
    sections: [{ key: 'common', label: 'Program' }, ...Array.from({ length: MAX_KG }, (_, i) => ({ key: `kg${i + 1}`, label: `Keygroup ${i + 1}` }))],
    groupInfo: { Points: { wide: true } },
    name: (d) => nameAt(d),
    nameField: nameBox('program', (d) => nameAt(d), (d, t) => putName(Uint8Array.from(d), uniqueName(t, others('programs', cur.program))), (d, ctx, before) => {
      if (!own(before, ctx) || count(d) > MAX_KG) return null; stateOf(ctx).program = nameAt(d); if (cur.cat) cur.cat.programs[cur.program] = nameAt(d); return programMsg(d, cur.program, stateOf(ctx).ch ?? 0);
    }),
    fetch: async (api) => { const c = await T.catalog(api); if (!c.programs.length) throw new Error(`The ${model} holds no program.`); cur.program = Math.min(cur.program, c.programs.length - 1); const d = await T.program(api, cur.program); stateOf(api.g).program = nameAt(d); return d; },
    warning: () => { const d = cur.g?.objectData?.program; return d && count(d) > MAX_KG ? `This program has ${count(d)} keygroups. Over MIDI the ${model} takes ${MAX_KG}: change it on the unit.` : d && cur.g.loadedKeys?.has('program') && !own(d, cur.g) ? `This program is not in the ${model}: Send puts it over the one chosen, Add as new keeps both.` : !cur.g?.loadedKeys?.has('program') ? `No program was read from the ${model} yet: changes are not sent.` : null; },
    note: note('Changes are heard at once: the program edited becomes the one that plays.'),
    sendParam: (p, v, d, ctx) => (own(d, ctx) && count(d) <= MAX_KG ? programMsg(d, cur.program, stateOf(ctx).ch ?? 0) : []),
    sendAll: {
      label: 'Send', title: `Send this program to the ${model}, over the one chosen`,
      question: () => (cur.cat?.programs[cur.program] ? `Replaces program ${cur.program + 1}, "${cur.cat.programs[cur.program]}", in the ${model}.` : ''),
      build: (d, ctx) => { if (count(d) > MAX_KG) throw new Error(`This program has ${count(d)} keygroups. Over MIDI the ${model} takes ${MAX_KG}.`); const st = stateOf(ctx), o = putName(Uint8Array.from(d), uniqueName(nameAt(d), others('programs', cur.program))); st.program = nameAt(o); if (cur.cat) cur.cat.programs[cur.program] = nameAt(o); return programMsg(o, cur.program, st.ch ?? 0); },
    },
    actions: [
      { label: 'Add as new', title: `Send this program to the ${model} beside the others`, run: addProgram }, { label: 'Add keygroup', title: 'One more keygroup, a copy or a plain one', run: addKeygroup }, { label: 'Delete keygroup', title: 'Take a keygroup out of the program', run: deleteKeygroup },
      { label: 'Play this one', title: 'Make this the program the unit plays: it is sent again', run: async (api) => { if (needOwn(api)) await T.writeProgram(api, Uint8Array.from(api.data), cur.program); } },
    ],
    multi: { page: 'MIDI channels', label: 'Keygroups', count: (d) => Math.min(count(d), MAX_KG), section: (i) => `kg${i + 1}`, partLabel: (i) => `Keygroup ${i + 1}`, columns: [{ label: 'Sample', params: ['Soft sample', 'Loud sample'] }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Keys', params: ['Low key', 'High key'] }, { label: 'Output', params: ['Output'] }], note: 'Each keygroup hears the basic channel (MIDI page) or one counted up from it, none past 16. With Omni on, all hear every channel.' },
    toSyx: (d) => programMsg(d, cur.program), fromSyx: (l) => l.map(programOf).find(Boolean) ?? null,
    generator: { send: 'all', parts: [{ key: 'env', label: 'Envelope', groups: ['Envelope'] }, { key: 'filter', label: 'Filter', groups: ['Filter'] }, { key: 'vel', label: 'Velocity', groups: ['Velocity'] }, { key: 'lfo', label: 'LFO and warp', groups: ['LFO', 'Warp'] }, { key: 'sample', label: 'Samples: tuning, filter, loudness', groups: ['Soft sample', 'Loud sample'] }] },
    ...tr.program,
  };

  const shownWave = (g, d) => { const w = g?.loadedKeys?.has?.('wave') ? g.objectData.wave : null; return w && nameAt(w) === nameAt(d) && wordsOf(w) === points(d).length ? w : null; };
  const marksOf = (d) => { const p = points(d); return [[p.start, 'Start'], [p.end, 'End'], ...(d[H.mode] === ONE ? [] : [[Math.max(0, p.end - p.loop), 'Loop']])]; };
  const headerOut = (d, ctx) => headerMsg(d, cur.sample, stateOf(ctx).ch ?? 0), readSample = async (api) => { const c = await T.catalog(api); if (!c.samples.length) throw new Error(`The ${model} holds no sample.`); cur.sample = Math.min(cur.sample, c.samples.length - 1); };
  const sample = {
    key: 'sample', page: 'Sample', icon: '♪', label: 'Sample settings', size: HEADER, mainlib: false, init: () => newHeader(600), params: sampleParams(), cols: 3, target: sampleTarget, name: (d) => nameAt(d),
    nameField: nameBox('sample', (d) => nameAt(d), (d, t) => putName(Uint8Array.from(d), uniqueName(t, others('samples', cur.sample))), (d, ctx) => { if (cur.cat) cur.cat.samples[cur.sample] = nameAt(d); return headerOut(d, ctx); }),
    fetch: async (api) => { await readSample(api); return T.header(api, cur.sample); },
    groupInfo: { Points: { wide: true, envelope: false, draw: ({ data, g }) => { const w = shownWave(g, data); if (w) return waveCard(wavePart(w), wordsOf(w), marksOf(data)); const e = document.createElement('p'); e.className = 'muted'; e.textContent = 'Read the sample (Wave page) to see it here with its points.'; return e; } } },
    note: note('Changes are heard with the next note. Programs find a sample by its name: after a rename choose it again in them.'),
    sendParam: (p, v, d, ctx) => headerOut(d, ctx),
  };
  const sendSample = async (api) => {
    const d = Uint8Array.from(api.data), c = await T.catalog(api), secs = Math.ceil(wireMs(wordsOf(d) * 2.04) / 1000);
    const r = await api.form('Send sample', [
      { key: 'to', label: 'To', type: 'select', value: 'new', options: [{ value: 'new', label: 'A new sample' }, ...c.samples.map((n, i) => ({ value: String(i), label: `Over ${i + 1} ${n}` }))] },
      { key: 'name', label: 'Name', value: nameAt(d), maxlength: 10 },
      { key: 'copy', label: 'When replacing', type: 'select', value: 'yes', options: [{ value: 'yes', label: 'Read the old one first, for Put back' }, { value: 'no', label: 'Do not keep the old one' }] },
    ], 'Send', `Takes about ${secs} s. Do not play or touch the ${model} meanwhile.`);
    if (!r) return; const n = r.to === 'new' ? null : Number(r.to), st = stateOf(api.g);
    await busy(api, async () => {
      if (n !== null) st.before = r.copy === 'no' ? null : { n, name: c.samples[n], data: await T.readWave(api, n, `Reading "${c.samples[n]}" first`) };
      const at = await T.putSample(api, d, n, r.name); forget('sample'); const x = Uint8Array.from(d); putName(x, cur.cat.samples[at]); api.setData?.(x); api.refresh?.(); api.toast(`"${cur.cat.samples[at]}" is in the ${model}, every packet taken.`, 'good', 6000);
    });
  };
  const putBack = async (api) => {
    const b = stateOf(api.g).before; if (!b) { api.toast(`No sample of the ${model} was replaced since it was connected.`, 'info', 4000); return; }
    const c = await T.catalog(api), there = b.n < c.samples.length; if (!(await api.confirm('Put sample back', `Puts "${b.name}" back${there ? ` over sample ${b.n + 1}, "${c.samples[b.n]}"` : ''}.`, 'Put back'))) return;
    await busy(api, async () => { await T.putSample(api, b.data, there ? b.n : null, b.name); forget('sample', 'wave'); api.toast(`"${b.name}" is back.`, 'good', 5000); });
  };
  const importWav = async (api) => {
    const [file] = await pickFiles('.wav,.aif,.aiff,audio/wav'); if (!file) return;
    const buf = await file.arrayBuffer(), w = /\.aiff?$/i.test(file.name) ? parseAiff(buf) : parseWav(buf), max = rateLimit(s950), at = (x) => `${(w.frames / w.sampleRate).toFixed(2)} s, ${Math.round((w.frames * x) / w.sampleRate).toLocaleString('en')} words, sent in ${Math.ceil(((w.frames * x) / w.sampleRate / PACK) * 0.03904)} s`;
    const rates = [...new Set([w.sampleRate, 48000, 44100, 40000, 32000, 24000, 16000, 10000])].filter((x) => x <= max && x >= LOWEST && x <= w.sampleRate); if (!rates.length) rates.push(clamp(w.sampleRate, LOWEST, max));
    const r = await api.form(`Import ${file.name}`, [{ key: 'rate', label: 'Sampling rate', type: 'select', value: String(rates[0]), options: rates.map((x) => ({ value: String(x), label: `${x} Hz: ${at(x)}` })) }], 'Import', w.channels.length > 1 ? 'Stereo is mixed to mono.' : null); if (!r) return;
    const rate = Number(r.rate), f = resampleLinear(mixToMono(w.channels), w.sampleRate, rate), k = rate / w.sampleRate, loop = w.loop ? { start: Math.round(w.loop.start * k), end: Math.min(f.length, Math.round((w.loop.end + 1) * k)) - 1 } : null;
    api.setData?.(fromFloats(f, rate, clean(file.name.replace(/\.[^.]*$/, '')) || 'NEW', loop)); api.refresh?.(); api.toast(`Imported. Send sample puts it into the ${model}.`, 'good', 5000);
  };
  const exportWav = (api) => { const d = Uint8Array.from(api.data), p = points(d); downloadBlob(writeWav([toInt16(d)], w16(d, H.rate), d[H.mode] === ONE ? null : { start: p.end - p.loop, end: p.end - 1 }), `${safeFileName(nameAt(d) || 'sample')}.wav`, 'audio/wav'); };
  const wave = {
    key: 'wave', page: 'Wave', icon: '∿', label: 'Sample', autoLoad: false, fetchOnOpen: false, init: () => initWave(), notLive: true, target: sampleTarget, cols: 4, name: (d) => nameAt(d),
    nameField: { length: 10, upper: true, chars: CHARS, help: '10 characters: capitals, digits, + and -', get: (d) => nameAt(d), set: (d, t) => putName(Uint8Array.from(d), t) },
    fetch: (api) => busy(api, async () => { await readSample(api); return T.readWave(api, cur.sample, `Reading "${cur.cat.samples[cur.sample]}"`); }),
    params: [...facts('Sample'), fact('Sample', 'peak', 'Peak', (d) => `${peakOf(wavePart(d))}%`, 'The loudest point; 100% is as loud as it stores')],
    groupInfo: { Sample: { wide: true, envelope: false, draw: ({ data }) => waveCard(wavePart(data), wordsOf(data), data[H.mode] === ONE ? [] : marksOf(data).slice(1)) } },
    note: 'A sample with its settings. About 1,500 words a second each way.',
    actions: [
      { label: 'Send sample', title: `Send this sample to the ${model}: new, or over one it holds`, run: sendSample }, { label: 'Put back', title: 'Send the sample that was there before the last send from here', run: putBack },
      { label: 'Import WAV', title: 'Load a WAV or AIFF file into this page', run: importWav }, { label: 'Save as WAV', title: 'Save this sample as a WAV file, with its loop', run: exportWav },
    ],
    toSyx: (d) => [headerMsg(d, cur.sample), waveMsg(d, cur.sample)],
    fromSyx: (l) => { const w = l.map(waveOf).find(Boolean); if (!w) return null; const h = l.map(headerOf).find((x) => x && points(x).length === wordsOf(w)); return h ? joined(fixHeader(h), wavePart(w)) : w; },
    ...tr.wave,
  };
  const drums = {
    key: 'drums', page: s950 ? 'Audio triggers' : 'Drum inputs', icon: '◉', label: s950 ? 'Audio trigger settings' : 'Drum settings', size: DRUMS, mainlib: false, init: () => initDrums(s950), params: drumParams(s950), cols: 1, name: () => '',
    layout: [...(s950 ? [] : [{ group: 'Trigger board' }]), { group: 'Inputs', wide: true, rows: Array.from({ length: 8 }, (_, i) => ({ label: `Input ${i + 1}`, keys: ['ch', 'note', 'gain', 'threshold', ...(s950 ? ['curve'] : []), 'capture', 'ontime', 'recovery'].map((k) => k + i) })) }],
    fetch: async (api) => { cur.g = api.g; return T.drums(api); },
    warning: () => { const d = cur.g?.objectData?.drums; return !s950 && d && cur.g.loadedKeys?.has('drums') && !d[DI + 2] && !d[DI + DN + 2] ? 'This S900 reports no drum trigger board.' : null; },
    note: s950 ? 'For the ME35T audio trigger unit: the S950 passes these on to it.' : 'For an S900 with the drum trigger board. Without it these do nothing.',
    sendParam: (p, v, d, ctx) => drumsMsg(d, stateOf(ctx).ch ?? 0), sendAll: { label: 'Send', title: 'Send these settings', build: (d, ctx) => drumsMsg(d, stateOf(ctx).ch ?? 0) },
    toSyx: (d) => drumsMsg(d), fromSyx: (l) => l.map(drumsOf).find(Boolean) ?? null,
  };
  /** The settings as this unit may have them: what the editor must not change stays the unit's. */
  const systemOut = (d, ctx) => { const st = stateOf(ctx), o = Uint8Array.from(d); o[29] = 1; if (st.system) for (const i of [16, 38, 39]) o[i] = st.system[i]; const m = systemMsg(o, st.ch ?? 0); if (!(o[27] & 128)) st.ch = o[27] & 15; st.system = o; return m; };
  const midi = {
    key: 'midi', page: 'MIDI', icon: '⚙', label: 'MIDI settings', size: SYSTEM, mainlib: false, init: initSystem, params: systemParams(), cols: 3, name: () => '',
    fetch: async (api) => { cur.g = api.g; return T.system(api); }, note: `Master tuning is set on the ${model} only: MIDI does not carry it.`,
    sendParam: (p, v, d, ctx) => systemOut(d, ctx), sendAll: { label: 'Send', title: 'Send these settings', build: systemOut }, toSyx: (d) => systemMsg(d), fromSyx: (l) => l.map(systemOf).find(Boolean) ?? null,
  };

  const describe = (b) => {
    if (isWave(b)) return `${model}: sample ${b[3] + 1}, ${at21(b, 9).toLocaleString('en')} words`; if (isWaveAsk(b)) return `${model}: ask for sample ${b[3] + 1}`; if (isAnswer(b)) return `${model}: ${{ 0x7f: 'go on', 0x7e: 'send that again', 0x7d: 'stop' }[b[2]] ?? 'answer'}`;
    if (!isUnit(b)) return null; const d = b[3] === 9 ? programOf(b) : b[3] === 10 ? headerOf(b) : null;
    return `${model}: ${{ 0: 'ask for the drum settings', 1: 'ask for the MIDI settings', 2: `ask for program ${b[5] + 1}`, 3: 'ask for the names', 4: `ask for the settings of sample ${b[5] + 1}`, 7: 'drum settings', 8: 'MIDI settings', 9: `program${d ? ` "${nameAt(d)}"` : ''}`, 10: `settings of a sample${d ? ` "${nameAt(d)}"` : ''}`, 11: 'names of programs and samples' }[b[3]]}`;
  };
  function libraryItems(msgs) {
    const out = [], headers = msgs.map(headerOf).filter(Boolean);
    msgs.forEach((m, i) => {
      const p = programOf(m), h = headerOf(m), w = isWave(m) ? waveOf(m) : null, y = systemOf(m), t = drumsOf(m);
      if (p) out.push({ key: `p${i}`, label: `Program ${m[5] + 1}`, name: nameAt(p), object: 'program', data: p, msgs: [m] });
      else if (w) { const own1 = headers.find((x) => points(x).length === wordsOf(w)), d = own1 ? joined(fixHeader(own1), wavePart(w)) : w; out.push({ key: `w${i}`, label: 'Sample', name: nameAt(d), object: 'wave', data: d, msgs: [m] }); }
      else if (h) out.push({ key: `h${i}`, label: 'Settings of a sample', name: nameAt(h), object: 'sample', data: h, msgs: [m] });
      else if (y) out.push({ key: `y${i}`, label: 'MIDI settings', name: '', object: 'midi', data: y, msgs: [m] }); else if (t) out.push({ key: `t${i}`, label: s950 ? 'Audio trigger settings' : 'Drum settings', name: '', object: 'drums', data: t, msgs: [m] });
    });
    return out;
  }
  const chan = (ctx) => stateOf(ctx).ch ?? 0, SLOTS = 99;
  /** A step for each program and sample the unit is known to hold; before its names are read, for as many as it can hold. */
  const each = (what, label, entry, op, reply, seconds) => Array.from({ length: cur.cat ? cur.cat[what].length : s950 ? SLOTS : 33 }, (_, i) => ({
    label: `${label} ${i + 1}${cur.cat?.[what][i] ? ` ${cur.cat[what][i]}` : ''}`, entry, group: entry, index: i, seconds, expect: 1, silentOk: true, accept: (b) => isUnit(b) && b[3] === reply,
    bytes: (ctx) => (cur.cat && i >= cur.cat[what].length ? [] : ask1(chan(ctx), op, i)), get timeout() { return cur.cat && i >= cur.cat[what].length ? 1 : 2500; },
  }));
  const def = {
    coverage: `Edits every value the ${model} sends over MIDI: programs with their keygroups, sample settings, ${s950 ? 'audio trigger' : 'drum input'} and MIDI settings; reads and sends samples, WAV files too. Checked against its own OS running in an emulator, not yet on a real ${model}.`,
    sysex: { manufacturer: [0x47] },
    sds: false, // its dump is a forerunner of the Sample Dump Standard, with other messages
    minGap: 5,
    gapAfter(b) { // until the unit is ready for more
      if (!isUnit(b) || b[3] < 7) return 0; const d = programOf(b), known = !d || cur.held.has(nameAt(d)); if (d) cur.held.add(nameAt(d)); return wireMs(b.length) + (known ? 30 : NEW_GAP);
    },
    unitSetup: [{ name: 'Control by', value: 'MIDI (1)', where: 'MIDI page 05', need: 'Anything over MIDI: with RS232 the unit does not hear it.' }],
    recognise: (b) => !!(programOf(b) || headerOf(b) || systemOf(b) || drumsOf(b)) || isWave(b),
    isOwn: (b) => isUnit(b) || isWave(b) || isAnswer(b), isRequest: (b) => (isUnit(b) && b[3] < 5) || isWaveAsk(b),
    describe, simulate: () => simulator(s950), libraryItems,
    // raw messages that could take a sample's place or point past its end go through the pages, which look first
    skipOnSend: (b) => (isWave(b) ? 'sample(s): open them on the Wave page and send them from there' : headerOf(b) ? 'settings of samples: open them on the Sample page' : catalogOf(b) ? 'list(s) of names' : null),
    rewriteOnSend: (b, ctx) => { const d = programOf(b), y = d ? null : systemOf(b); return d ? [programMsg(d, b[5], chan(ctx))] : y ? [systemOut(y, ctx)] : null; },
    sendQuestion: (l) => { const n = l.filter((b) => programOf(b)); return n.length ? `Programs go to the numbers they had, over what the ${model} holds there or under the same name (${n.length}).` : null; },
    get fullDump() {
      return [
        { label: 'MIDI settings', bytes: (ctx) => ask1(chan(ctx), 1), accept: (b) => !!systemOf(b), expect: 1, timeout: 900, seconds: 0.1 },
        { label: s950 ? 'Audio trigger settings' : 'Drum settings', bytes: (ctx) => ask1(chan(ctx), 0), accept: (b) => !!drumsOf(b), expect: 1, timeout: 1200, seconds: 0.2 },
        { label: 'Names', bytes: (ctx) => ask1(chan(ctx), 3), accept: () => false, end: (b) => { const c = catalogOf(b); if (c) cur.cat = c; return !!c; }, timeout: 1500, seconds: 0.4, silentOk: true },
        ...each('programs', 'Program', 'Programs', 2, 9, 0.3), ...each('samples', 'Settings of sample', 'Sample settings', 4, 10, 0.1),
      ];
    },
    /** The unit numbers every program and sample 0 in its answers: give each its own number, to go back where it was. */
    afterFullDump: ({ results }) => { for (const r of results) if (r.step?.index !== undefined) for (const m of r.messages || []) m[5] = r.step.index; },
    objects: [program, sample, wave, drums, midi],
    midiNotes: [`Notes, velocity, pitch bend, ${s950 ? 'program change (the number each program has)' : 'program change (programs in their order)'}, pressure, modulation wheel, sustain pedal, volume.`],
  };
  def._test = { simulator: () => simulator(s950), stateOf, cur, talk: T };
  return def;
}
