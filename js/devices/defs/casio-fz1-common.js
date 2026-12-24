// Casio FZ-1, FZ-10M, FZ-20M (1987): 16-bit samplers with 64 voices, 8 banks of up to 64 areas, one effect setting. One
// protocol, from Casio's own description of the data and the units' code (NEC V50, 64 KB, one ROM each), checked by running all
// three (tools/casio/fz1_machine.mjs, check_fz1.mjs); docs/devices/casio-fz1.md. casio-fz1.js, -fz10m.js, -fz20m.js are made here.
//
//   F0 44 02 00 7c cmd ... F7       c: the unit's basic channel. All transfers run hand in hand, a word for every message:
//     7F eb ev what mode            to the unit in its REMOTE MODE. what: 0 everything, 1 voice ev, 2 bank eb, 3 effect;
//                                   mode: 0 send it, 1 take it, 2 take it and free nothing. eb, ev 7F: as they are. It says 72
//     70 what bn vn w w w w eb ev   from the side that sends: banks, voices, blocks of wave (16 bits in 4 nibbles, low first)
//     74 <128 nibbles, low first> s 64 bytes, s: minus their sum.    72: go on, 73: again, 71: the end
//     78 en vv                      one effect value, at any time, both ways
//   The data in blocks of 1024 bytes: a bank each (656 bytes; the effect at 3C0 of the first), four voices each (192 bytes every
//   256), 512 words of wave each.
//
// What their code does and the editor allows for:
//   - everything with 0 blocks of wave replaces the banks, the voices' settings and the effect and leaves the waves: the only
//     way to send settings without waves
//   - settings never come without their waves, and a transfer broken off leaves the unit deaf until a key is pressed on it
//   - everything read has the empty voices and banks left out, the areas' voice numbers changed to match
//   - a voice sent over another first moves the waves behind it (up to 5 s for 2 MB): what comes in meanwhile is lost
//   - after a transfer it needs about half a second before it hears the next one
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { parseWav, parseAiff, writeWav, mixToMono, resampleLinear } from '../../core/wav.js';
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { hashBytes, paramIO, clamp, tidy, adsr } from './translate-helpers.js';
import { sleep, waveCard } from './akai-sampler-common.js';

export const BANK = 656, VOICE = 192, EFFECT = 24, BANKS = 8, VOICES = 64, AREAS = 64, BLOCK = 1024, SET = BANKS * BANK + VOICES * VOICE + EFFECT, MAX_WORDS = 0x100000;
const FAMILY = 'casio-fz', NAME = 12, SETTLE = 700, ALL = 0, ONE_VOICE = 1, ONE_BANK = 2, ONE_EFFECT = 3, SEND = 0, TAKE = 1, MERGE = 2;
const u8 = (x) => Uint8Array.from(x);

// ------------------------------------------------------------------ messages
export const frame = (ch, ...x) => u8([0xf0, 0x44, 2, 0, 0x70 | ch, ...x, 0xf7]);
export const isUnit = (b) => b?.[0] === 0xf0 && b[1] === 0x44 && b[2] === 2 && b[3] === 0 && (b[4] & 0xf0) === 0x70 && b.length > 6 && b[b.length - 1] === 0xf7;
const LENGTHS = { 0x70: 16, 0x71: 7, 0x72: 7, 0x73: 7, 0x74: 136, 0x78: 9, 0x7f: 11 };
const cmdOf = (b) => (isUnit(b) && LENGTHS[b[5]] === b.length ? b[5] : null);
export const askMsg = (ch, what, mode, eb = 127, ev = 127) => frame(ch, 0x7f, eb, ev, what, mode);
export const openMsg = (ch, what, bn, vn, wn, eb = 127, ev = 127) => frame(ch, 0x70, what, bn, vn, wn & 15, (wn >> 4) & 15, (wn >> 8) & 15, wn >> 12, eb, ev);
export function openOf(b) { return cmdOf(b) === 0x70 && b[6] < 4 ? { what: b[6], bn: b[7], vn: b[8], wn: b[9] | (b[10] << 4) | (b[11] << 8) | (b[12] << 12), eb: b[13], ev: b[14] } : null; }
export function dataMsg(ch, d, o) { const q = []; for (let i = 0; i < 64; i++) { const v = d[o + i] || 0; q.push(v & 15, v >> 4); } return frame(ch, 0x74, ...q, -q.reduce((a, v) => a + v, 0) & 127); }
/** The 64 bytes of a data message, or null when they do not add up. */
export function dataOf(b) {
  if (cmdOf(b) !== 0x74) return null; let s = b[134]; const d = new Uint8Array(64);
  for (let i = 0; i < 64; i++) { const lo = b[6 + 2 * i], hi = b[7 + 2 * i]; if (lo > 15 || hi > 15) return null; s += lo + hi; d[i] = lo | (hi << 4); }
  return s & 127 ? null : d;
}
const voiceBlocks = (vn) => Math.ceil(vn / 4), setBlocks = (o) => (o.what === ONE_EFFECT ? 1 : Math.max(o.bn + voiceBlocks(o.vn), o.what === ALL ? 1 : 0)), blocksOf = (o) => setBlocks(o) + o.wn;

// ------------------------------------------------------------------ bytes and names
const S8 = (v) => (v > 127 ? v - 256 : v), w16 = (d, o) => d[o] | (d[o + 1] << 8), s16 = (d, o) => (w16(d, o) ^ 0x8000) - 0x8000, w32 = (d, o) => w16(d, o) + w16(d, o + 2) * 65536;
const put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; }, put32 = (d, o, v) => { put16(d, o, v % 65536); put16(d, o + 2, Math.floor(v / 65536)); };
const textAt = (d, o) => String.fromCharCode(...d.subarray(o, o + NAME)).replace(/[^ -~]/g, ' ').trimEnd();
const putText = (d, o, s) => { const t = String(s).padEnd(NAME); for (let i = 0; i < NAME; i++) d[o + i] = t.charCodeAt(i) & 127; d[o + NAME] = d[o + NAME + 1] = 0; return d; };
const CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.-/+#*';
const clean = (s) => [...String(s).toUpperCase().replace(/_/g, ' ')].filter((c) => CHARS.includes(c)).join('').slice(0, NAME).trim();
const V = { wavst: 0, waved: 4, genst: 8, gened: 12, loop: 16, sus: 18, end: 19, loopst: 20, looped: 52, xfade: 84, time: 100, pitch: 116, cutoff: 118, reso: 119, dca: 120, dcf: 138, delay: 156, lfoWave: 158, lfoRise: 159, lfoRate: 160, lfoPitch: 161, lfoAmp: 162, lfoFilter: 163, lfoReso: 164, velReso: 165, kf: 166, vel: 170, high: 174, low: 175, centre: 176, rate: 177, name: 178 };
const B = { count: 0, high: 2, low: 66, maxTouch: 130, minTouch: 194, centre: 258, channel: 322, output: 386, level: 450, voice: 514, name: 642 };
export const voiceName = (d) => textAt(d, V.name), bankName = (d) => textAt(d, B.name);
const NOTES = ['C', '#C', 'D', '#D', 'E', 'F', '#F', 'G', '#G', 'A', '#A', 'B'];
/** As its display writes a key: 60 is C04. */
export const keyName = (n) => { const t = NOTES[n % 12], o = Math.floor(n / 12) - 1; return `${t}${o < 0 ? o : `0${o}`}`; };
const KEYS = Array.from({ length: 128 }, (_, i) => [i, `${keyName(i)} (${i})`]), CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const RATES = [36000, 18000, 9000], plus = (v) => (v > 0 ? `+${v}` : String(v)), n0 = (v) => v.toLocaleString('en');

// ------------------------------------------------------------------ a voice: 192 bytes. Its points count in words of the whole memory
export const range = (d) => [w32(d, V.wavst), w32(d, V.waved)], lengthOf = (d) => Math.max(0, w32(d, V.waved) - w32(d, V.wavst)), isEmpty = (d) => !w16(d, V.loop);
const FINE = 0x1000000, SKIP = 0x80000000;
const POINTS = [V.genst, V.gened, ...Array.from({ length: 8 }, (_, i) => V.loopst + 4 * i), ...Array.from({ length: 8 }, (_, i) => V.looped + 4 * i)];
const flagsOf = (o, v) => (o >= V.loopst && o < V.looped ? v - (v % FINE) : o >= V.looped && v >= SKIP ? SKIP : 0); // what the top byte of a loop point holds
/** A point, counted from the voice's first word. */
const pointAt = (d, o) => { const v = w32(d, o); return clamp(v - flagsOf(o, v) - w32(d, V.wavst), 0, lengthOf(d)); };
const putPoint = (d, o, v) => { const f = flagsOf(o, w32(d, o)); put32(d, o, f + w32(d, V.wavst) + clamp(v, 0, lengthOf(d))); };
/** The voice with its wave standing at `at` (words) and `words` long; its points move with it and stay inside. */
export function moveVoice(d, at, words = lengthOf(d)) {
  const o = u8(d), p = POINTS.map((x) => [x, pointAt(d, x)]); put32(o, V.wavst, at); put32(o, V.waved, at + words); for (const [x, v] of p) putPoint(o, x, v); return o;
}
const loopTime = (d, i) => Math.min(1024, w16(d, V.time + 2 * i));
/** The step an envelope holds, 1-8, or 0: a step past the end counts for none. */
const susOf = (d, o) => (d[o] < (d[o + 1] & 7) ? d[o] + 1 : 0), endOf = (d, o) => Math.min(7, d[o + 1]);
/** Each step's direction as the unit works it out: up only when its level is above the one before. */
function directions(d, o) { for (let i = 0; i < 8; i++) { const r = d[o + 2 + i] & 127, up = !i || d[o + 10 + i] > d[o + 9 + i]; d[o + 2 + i] = Math.max(1, r) | (up ? 0 : 128); } return d; }
const rateShown = (r) => Math.floor(((r & 127) * 99 + 18) / 126), rateByte = (v) => Math.min(127, Math.floor((126 * (v + 1) - 19) / 99)), levelShown = (l) => Math.floor((l * 99 + 252) / 255), levelByte = (v) => Math.min(255, Math.floor((255 * (v + 1) - 253) / 99));
const tuneShown = (t) => (t < 0 ? -1 : 1) * Math.ceil((Math.abs(t) * 100) / 255);

export function newVoice(words = 0, name = '', rate = 0) {
  const d = new Uint8Array(VOICE); put32(d, V.waved, words); put32(d, V.gened, words); put16(d, V.loop, 0x1d7); d[V.sus] = d[V.end] = 8; for (let i = 0; i < 8; i++) { put32(d, V.looped + 4 * i, words); put16(d, V.time + 2 * i, 1); }
  d[V.cutoff] = 127; for (const o of [V.dca, V.dcf]) { d[o] = o === V.dca ? 1 : 7; d[o + 1] = o === V.dca ? 2 : 0; d.fill(64, o + 2, o + 10); d.fill(0, o + 10, o + 18); }
  d[V.dca + 2] = 127; d[V.dca + 4] = 80; d[V.dca + 10] = d[V.dca + 11] = 255; directions(d, V.dca); directions(d, V.dcf); d[V.lfoRise] = 127; d[V.high] = 127; d[V.centre] = 60; d[V.rate] = rate; return putText(d, V.name, name);
}
const EMPTY = new Uint8Array(VOICE);

const LFO_WAVES = ['SIN', 'SAW UP', 'SAW DOWN', 'TRIANGLE', 'SQUARE', 'RANDOM'].map((t, i) => [i, t]), ONOFF = [[0, 'OFF'], [1, 'ON']];
const DCA = 'DCA envelope', DCF = 'DCF envelope';
function envelope(k, group, o, extra) {
  const what = k === 'a' ? 'loudness' : 'filter', step = (i) => (d) => ({ hidden: i > endOf(d, o) });
  return [
    ...extra,
    { key: `${k}End`, label: 'End step', options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]), relayout: true, get: (d) => endOf(d, o), set: (d, v) => { d[o + 1] = v; if (d[o] >= v) d[o] = 7; }, help: 'The last step (END): it runs when the key is let go, always to level 0' },
    { key: `${k}Sus`, label: 'Sustain step', options: Array.from({ length: 8 }, (_, i) => [i, i ? String(i) : 'None']), dynamic: (d) => ({ options: Array.from({ length: endOf(d, o) + 1 }, (_, i) => [i, i ? String(i) : 'None']) }), get: (d) => susOf(d, o), set: (d, v) => { d[o] = v ? v - 1 : 7; }, help: 'The step held while the key is down (SUS). None: it runs to its end' },
    { key: `${k}RateKf`, label: 'Rate key follow', min: -16, max: 15, format: plus, get: (d) => Math.trunc(S8(d[V.kf + (k === 'a' ? 1 : 3)]) / 8), set: (d, v) => { d[V.kf + (k === 'a' ? 1 : 3)] = (v * 8) & 255; }, help: 'RATE KF: how much faster, or slower, keys above the original key run through it' },
    { key: `${k}LevelKf`, label: 'Level key follow', min: -16, max: 15, format: plus, get: (d) => Math.trunc(S8(d[V.kf + (k === 'a' ? 0 : 2)]) / 8), set: (d, v) => { d[V.kf + (k === 'a' ? 0 : 2)] = (v * 8) & 255; }, help: 'LEVEL KF: how much higher, or lower, its levels are for keys above the original key' },
    ...Array.from({ length: 8 }, (_, i) => ({ key: `${k}R${i + 1}`, label: `Rate ${i + 1}`, min: 0, max: 99, dynamic: step(i), get: (d) => rateShown(d[o + 2 + i]), set: (d, v) => { d[o + 2 + i] = (d[o + 2 + i] & 128) | rateByte(v); }, help: `How fast step ${i + 1} goes: 99 is the fastest` })),
    ...Array.from({ length: 8 }, (_, i) => ({ key: `${k}L${i + 1}`, label: `Level ${i + 1}`, min: 0, max: 99, dynamic: (d) => ({ hidden: i >= endOf(d, o) }), get: (d) => levelShown(d[o + 10 + i]), set: (d, v) => { d[o + 10 + i] = levelByte(v); directions(d, o); }, help: `The ${what} level step ${i + 1} goes to` })),
  ].map((p) => ({ section: 'env', group: /^.[RL]\d$/.test(p.key) ? group : k === 'a' ? 'DCA' : 'DCF', offset: o, size: 1, ...p }));
}
const amount = (key, label, offset, help, o) => ({ key, label, offset, size: 1, min: 0, max: 127, help, get: (d) => Math.min(127, d[offset]), set: (d, v) => { d[offset] = v; }, ...o });
const signed = (key, label, offset, help) => ({ key, label, offset, size: 1, min: -128, max: 127, format: plus, help, get: (d) => S8(d[offset]), set: (d, v) => { d[offset] = v & 255; } });
const put = (section, group, ...l) => l.map((p) => ({ section, group, size: 1, ...p }));
const lengthDyn = (d) => ({ max: lengthOf(d) });
const words = (key, label, o, help, more) => ({ key, label, offset: o, min: 0, max: MAX_WORDS, control: 'number', input: 'number', generator: false, format: (v) => `${v >> 10} / ${v & 1023}`, help, dynamic: lengthDyn, get: (d) => pointAt(d, o), set: (d, v) => putPoint(d, o, v), ...more });
const memRead = (d) => { const v = w16(d, V.loop); return !v ? 0 : v === 0x13 ? 0x13 : v & 0x2000 ? 0x2014 : v & 0x1000 ? 0x101d : 0x1d7; };
const loopParams = (i) => {
  const st = V.loopst + 4 * i, ed = V.looped + 4 * i, n = i + 1, t = V.time + 2 * i;
  return [
    words(`ls${n}`, 'Start', st, 'START, in words from the sample\'s first. Beside it as the unit shows it: COARSE / FINE'), { key: `lf${n}`, label: 'Ex fine', offset: st + 3, min: 0, max: 255, generator: false, help: 'EX FINE: 1/256 words added to the start, to tune a short loop', get: (d) => d[st + 3], set: (d, v) => { d[st + 3] = v; } },
    words(`le${n}`, 'End', ed, 'END, in words from the sample\'s first'), { key: `lx${n}`, label: 'Crossfade', offset: V.xfade + 2 * i, min: 0, max: 1023, control: 'number', generator: false, help: 'CROS TIME: 0 is none', get: (d) => Math.min(1023, w16(d, V.xfade + 2 * i)), set: (d, v) => put16(d, V.xfade + 2 * i, v) },
    { key: `lt${n}`, label: 'Time', offset: t, min: 0, max: 1024, control: 'number', generator: false, format: (v) => (v === 0 ? 'SUS' : v === 1024 ? 'END' : ''), help: 'LOOP TIME, in steps of 16 ms. 0 is SUS: held while the key is down; 1024 is END: the last loop, until the sound has died away', get: (d) => loopTime(d, i), set: (d, v) => { put16(d, t, v); d[V.sus] = v === 0 ? i : d[V.sus] === i ? 8 : d[V.sus]; d[V.end] = v === 1024 ? i : d[V.end] === i ? 8 : d[V.end]; } },
    { key: `ln${n}`, label: 'Next', offset: ed + 3, options: [[0, 'TRACE'], [1, 'SKIP']], generator: false, help: 'To the next loop: TRACE plays what lies between, SKIP jumps', get: (d) => d[ed + 3] >> 7, set: (d, v) => { d[ed + 3] = (d[ed + 3] & 127) | (v << 7); } },
  ].map((p) => ({ section: 'wave', group: 'Loops', size: 1, ...p }));
};
export const VOICE_PARAMS = [
  ...envelope('a', DCA, V.dca, []), ...envelope('f', DCF, V.dcf, [amount('cutoff', 'Cutoff', V.cutoff, 'CUTOFF FREQ: 127 is open. The envelope adds to it'), amount('reso', 'Resonance', V.reso, 'RESONANCE')]),
  ...put('wave', 'Sample', { key: 'mem', label: 'Memory read', offset: V.loop, options: [[0x1d7, 'FWD'], [0x101d, 'REV'], [0x2014, 'CUE'], [0x13, 'FWD (synthesized)'], [0, 'No sound']], generator: false, help: 'MEM READ: forwards, backwards, or cue. An empty voice has no sound', get: memRead, set: (d, v) => { if (v !== memRead(d)) put16(d, V.loop, v); }, dynamic: (d) => { const now = memRead(d); return { options: [[0x1d7, 'FWD'], [0x101d, 'REV'], [0x2014, 'CUE'], ...(now === 0x13 ? [[0x13, 'FWD (synthesized)']] : []), ...(now ? [] : [[0, 'No sound']])] }; } },
    words('start', 'Start', V.genst, 'TRUNCATE, START: the word it starts at. Beside it as the unit shows it: COARSE / FINE', { set: (d, v) => { putPoint(d, V.genst, v); if (pointAt(d, V.gened) < v) putPoint(d, V.gened, v); } }), words('stop', 'End', V.gened, 'TRUNCATE, END: the word after its last', { set: (d, v) => { putPoint(d, V.gened, v); if (pointAt(d, V.genst) > v) putPoint(d, V.genst, v); } }),
    { key: 'rate', label: 'Sampling rate', offset: V.rate, options: RATES.map((r, i) => [i, `${r / 1000} kHz`]), generator: false, help: 'Set when it was sampled: another one changes its pitch', get: (d) => Math.min(2, d[V.rate]), set: (d, v) => { d[V.rate] = v; } }),
  ...Array.from({ length: 8 }, (_, i) => loopParams(i)).flat(),
  ...put('mod', 'LFO', { key: 'lfoWave', label: 'Wave', offset: V.lfoWave, options: LFO_WAVES, get: (d) => Math.min(5, d[V.lfoWave] & 7), set: (d, v) => { d[V.lfoWave] = (d[V.lfoWave] & 128) | v; } }, { key: 'lfoSync', label: 'LFO sync', offset: V.lfoWave, options: ONOFF, get: (d) => d[V.lfoWave] >> 7, set: (d, v) => { d[V.lfoWave] = (d[V.lfoWave] & 127) | (v << 7); }, help: 'ON: all notes share one vibrato' },
    { key: 'lfoDelay', label: 'Delay', offset: V.delay, min: 0, max: 127, get: (d) => Math.min(127, w16(d, V.delay) >> 4), set: (d, v) => { put16(d, V.delay, 16 * v); d[V.lfoRise] = v ? 17 - (v >> 3) : 127; }, help: 'Before it comes in, in steps of about 32 ms' }, amount('lfoRate', 'Rate', V.lfoRate),
    amount('lfoPitch', 'OSC depth', V.lfoPitch, 'Vibrato'), amount('lfoAmp', 'DCA depth', V.lfoAmp, 'Tremolo'), amount('lfoFilter', 'DCF depth', V.lfoFilter, 'Moves the filter'), amount('lfoReso', 'Resonance depth', V.lfoReso, 'Moves the resonance. The unit plays it but has no page for it')),
  ...put('mod', 'Velocity', signed('velAmp', 'DCA level', V.vel, 'How much playing harder makes it louder'), signed('velAmpRate', 'DCA rate', V.vel + 1, 'How much playing harder speeds up the DCA envelope'), signed('velFilter', 'DCF level', V.vel + 2, 'How much playing harder opens the filter'), signed('velFilterRate', 'DCF rate', V.vel + 3, 'How much playing harder speeds up the DCF envelope'), amount('velReso', 'Resonance', V.velReso, 'How much playing harder adds resonance')),
  ...put('mod', 'Tune and keys', { key: 'tune', label: 'Tune', offset: V.pitch, min: -100, max: 100, format: plus, help: 'In hundredths of a semitone', get: (d) => clamp(tuneShown(s16(d, V.pitch)), -100, 100), set: (d, v) => put16(d, V.pitch, Math.trunc((v * 255) / 100)) },
    ...[['centre', 'Original key', V.centre, 'The key that plays it as it was sampled'], ['low', 'Lowest key', V.low, 'What an area starts from when this voice is put in it'], ['high', 'Highest key', V.high, 'What an area starts from when this voice is put in it']].map(([key, label, offset, help]) => ({ key, label, offset, options: KEYS, control: 'list', generator: false, help, get: (d) => d[offset] & 127, set: (d, v) => { d[offset] = v; } }))),
].map((p) => ({ ...p, sendKey: 'all' }));
const stepRows = (k) => ['Rate', 'Level'].map((label) => ({ label, keys: Array.from({ length: 8 }, (_, i) => `${k}${label[0]}${i + 1}`) }));
const envSpec = (k, o) => (_ps, d) => { const end = endOf(d, o), sus = susOf(d, o), n = Array.from({ length: end + 1 }, (_, i) => i + 1); return { rates: n.map((i) => `${k}R${i}`), levels: n.map((i) => (i > end ? 0 : `${k}L${i}`)), start: 0, ...(sus ? { sustain: sus - 1 } : {}) }; };

// ------------------------------------------------------------------ a bank: 656 bytes
export const areasOf = (d) => Math.min(AREAS, w16(d, 0));
export function newBank(name = '') { return putText(new Uint8Array(BANK), B.name, name); }
/** Area i of a bank playing voice n, with the keys that voice has. */
export function setArea(d, i, n, v) {
  const o = v && !isEmpty(v) ? [v[V.high], v[V.low], v[V.centre]] : [127, 0, 60];
  d[B.high + i] = o[0]; d[B.low + i] = o[1]; d[B.centre + i] = o[2]; d[B.maxTouch + i] = 127; d[B.minTouch + i] = 1; d[B.channel + i] = 0; d[B.output + i] = 255; d[B.level + i] = 0; put16(d, B.voice + 2 * i, n); return d;
}
function dropArea(d, i) { const o = u8(d), n = areasOf(d); for (const [at, w] of [[B.high, 1], [B.low, 1], [B.maxTouch, 1], [B.minTouch, 1], [B.centre, 1], [B.channel, 1], [B.output, 1], [B.level, 1], [B.voice, 2]]) o.copyWithin(at + i * w, at + (i + 1) * w, at + n * w); put16(o, 0, n - 1); return o; }
function bankParams(voicesNow) {
  const one = (i) => {
    const on = (d) => i < areasOf(d), A = (group, key, label, at, o) => ({ section: `area${i + 1}`, group, key: `${key}${i + 1}`, label, offset: at + i, size: 1, get: (d) => d[at + i], set: (d, v) => { d[at + i] = v; }, dynamic: (d) => ({ hidden: !on(d) }), ...o });
    const key = (k, label, at, help) => A('Keys', k, label, at, { options: KEYS, control: 'list', help, get: (d) => d[at + i] & 127 }), touch = (k, label, at, help) => A('Keys', k, label, at, { min: 1, max: 127, help, get: (d) => clamp(d[at + i], 1, 127) });
    return [
      A('Voice', 'voice', 'Voice', B.voice + i, { options: Array.from({ length: VOICES }, (_, k) => [k, String(k + 1)]), control: 'list', get: (d) => w16(d, B.voice + 2 * i) & 63, set: (d, v) => put16(d, B.voice + 2 * i, v), dynamic: (d) => (on(d) ? { options: voicesNow() } : { hidden: true }) }),
      A('Voice', 'level', 'Area level', B.level, { min: 0, max: 127, help: '127 is the loudest', get: (d) => 127 - (d[B.level + i] & 127), set: (d, v) => { d[B.level + i] = 127 - v; } }), A('Voice', 'channel', 'MIDI channel', B.channel, { options: CHANNELS, control: 'list', help: 'Heard when RECEIVE is AREA on the unit; with BASIC every area hears the basic channel', get: (d) => d[B.channel + i] & 15 }),
      key('centre', 'Original', B.centre, 'The key that plays it as it was sampled'), key('low', 'Lowest', B.low), key('high', 'Highest', B.high), touch('min', 'Min touch', B.minTouch, 'The softest velocity that plays it'), touch('max', 'Max touch', B.maxTouch, 'The hardest velocity that plays it'),
      ...Array.from({ length: 8 }, (_, k) => A('Outputs', `out${k + 1}_`, `Output ${k + 1}`, B.output, { options: ONOFF, help: 'Which of the eight sound generators, each with an output of its own, may play it', get: (d) => (d[B.output + i] >> k) & 1, set: (d, v) => { d[B.output + i] = (d[B.output + i] & ~(1 << k)) | (v << k); } })),
    ];
  };
  return [{ section: 'common', group: 'Bank', key: 'areas', label: 'Areas', offset: 0, size: 1, options: Array.from({ length: AREAS + 1 }, (_, i) => [i, i ? String(i) : '0: empty bank']), control: 'list', relayout: true, help: 'Each area plays one voice over a range of keys and velocities. New ones start with voice 1', get: areasOf, set: (d, v) => { for (let i = areasOf(d); i < v; i++) setArea(d, i, 0, null); put16(d, 0, v); } }, ...Array.from({ length: AREAS }, (_, i) => one(i)).flat()].map((p) => ({ ...p, generator: false, sendKey: 'all' }));
}

// ------------------------------------------------------------------ the effect settings: 24 bytes
const fx = (group, key, label, offset, help) => ({ group, key, label, offset, size: 1, min: 0, max: 127, help, get: (d) => Math.min(127, d[offset]), set: (d, v) => { d[offset] = v; } });
const source = (group, k, o) => [fx(group, `${k}Pitch`, 'LFO OSC', o, 'Vibrato it adds'), fx(group, `${k}Amp`, 'LFO DCA', o + 1, 'Tremolo it adds'), fx(group, `${k}Filter`, 'LFO DCF', o + 2, 'How much more the LFO moves the filter'), fx(group, `${k}LfoReso`, 'LFO resonance', o + 3, 'How much more the LFO moves the resonance. The unit plays it but has no page for it'), fx(group, `${k}Level`, 'DCA level', o + 4, 'Loudness it controls'), fx(group, `${k}Cutoff`, 'DCF level', o + 5, 'How far it opens the filter'), fx(group, `${k}Reso`, 'Resonance', o + 6, 'Resonance it adds. The unit plays it but has no page for it')];
export const EFFECT_PARAMS = [{ ...fx('Bend range', 'bend', 'Bend range', 0, 'In semitones'), max: 12, get: (d) => Math.min(12, d[0] >> 3), set: (d, v) => { d[0] = 8 * v; } }, ...source('Mod wheel', 'wheel', 3), ...source('After touch', 'touch', 17), ...source('Foot VR', 'foot', 10)];
export const initEffect = () => u8([16, 127, 0, 64, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 32, 0, 0, 0, 0, 0, 0]);
export const effectMsg = (d, o, ch = 0) => frame(ch, 0x78, o, d[o] & 127);
export const effectOf = (b) => (cmdOf(b) === 0x78 && b[6] < EFFECT ? [b[6], b[7]] : null);

// ------------------------------------------------------------------ the memory: 8 banks, 64 voices, the effect; then its waves, when they are known
const bankAt = (i) => i * BANK, voiceAt = (i) => BANKS * BANK + i * VOICE, FX = SET - EFFECT;
export const bankIn = (m, i) => m.subarray(bankAt(i), bankAt(i) + BANK), voiceIn = (m, i) => m.subarray(voiceAt(i), voiceAt(i) + VOICE), effectIn = (m) => m.subarray(FX, SET), wavesIn = (m) => m.subarray(SET);
const voicesIn = (m) => Array.from({ length: VOICES }, (_, i) => voiceIn(m, i)), full = (m) => voicesIn(m).map((v, i) => [i, v]).filter(([, v]) => !isEmpty(v));
/** The words the waves take, up to the end of the last. */
export const wordsUsed = (m) => full(m).reduce((a, [, v]) => Math.max(a, w32(v, V.waved)), 0);
export const hasWaves = (m) => (m.length - SET) >> 1 >= wordsUsed(m);
export function newMemory(waves = new Uint8Array(0)) { const m = new Uint8Array(SET + waves.length); m.set(initEffect(), FX); m.set(waves, SET); return m; }
const lastOf = (n, f) => { while (n && !f(n - 1)) n--; return n; };
/** The blocks of everything: what the unit takes, gaps kept. waves: with them, else settings alone. */
export function blocksFrom(m, waves) {
  const bn = lastOf(BANKS, (i) => areasOf(bankIn(m, i))), vn = lastOf(VOICES, (i) => !isEmpty(voiceIn(m, i))), wn = waves ? Math.ceil(wordsUsed(m) / 512) : 0, o = { what: ALL, bn: Math.max(1, bn), vn, wn, eb: 127, ev: 127 }, d = new Uint8Array(blocksOf(o) * BLOCK);
  for (let i = 0; i < o.bn; i++) d.set(bankIn(m, i), i * BLOCK); d.set(effectIn(m), 0x3c0); for (let i = 0; i < vn; i++) d.set(voiceIn(m, i), (o.bn + (i >> 2)) * BLOCK + (i & 3) * 256); if (wn) d.set(wavesIn(m).subarray(0, wn * BLOCK), setBlocks(o) * BLOCK); return { ...o, data: d };
}
/** The memory of a transfer of everything, with its waves when all of them came. */
export function memoryFrom(t) {
  const n = setBlocks(t), whole = t.data.length >= blocksOf(t) * BLOCK, m = newMemory(whole ? t.data.subarray(n * BLOCK, (n + t.wn) * BLOCK) : undefined);
  for (let i = 0; i < Math.min(BANKS, t.bn); i++) m.set(t.data.subarray(i * BLOCK, i * BLOCK + BANK), bankAt(i)); m.set(t.data.subarray(0x3c0, 0x3c0 + EFFECT), FX);
  for (let i = 0; i < Math.min(VOICES, t.vn); i++) { const o = (t.bn + (i >> 2)) * BLOCK + (i & 3) * 256; m.set(t.data.subarray(o, o + VOICE), voiceAt(i)); } return m;
}
/** What voice n replaced by one of `length` words does to the memory; merge: nothing is freed. */
export function replaceIn(m, n, voice, wave, merge) {
  const old = voiceIn(m, n), [a, b] = range(old), known = hasWaves(m), shared = full(m).some(([i, v]) => i !== n && w32(v, V.wavst) === a && w32(v, V.waved) === b), cut = !merge && !isEmpty(old) && !shared ? b - a : 0, o = u8(m.subarray(0, SET)); o.set(EMPTY, voiceAt(n));
  if (cut) for (const [i, v] of full(o)) if (w32(v, V.wavst) >= b) o.set(moveVoice(v, w32(v, V.wavst) - cut), voiceAt(i));
  const at = wordsUsed(o), len = lengthOf(voice); o.set(moveVoice(voice, at), voiceAt(n)); if (!known) return o;
  const w = wavesIn(m), out = new Uint8Array(SET + 2 * (at + len)); out.set(o); let q = SET;
  for (const k of cut ? [w.subarray(0, 2 * a), w.subarray(2 * b)] : [w]) { const p = k.subarray(0, SET + 2 * at - q); out.set(p, q); q += p.length; }
  out.set(wave.subarray(0, 2 * len), SET + 2 * at); return out;
}
/** Waves of other voices that run into voice n's without being the same: the unit then loses count when it frees it. */
const overlaps = (m, n) => { const [a, b] = range(voiceIn(m, n)); return !isEmpty(voiceIn(m, n)) && full(m).some(([i, v]) => { const [c, d] = range(v); return i !== n && c < b && d > a && !(c === a && d === b); }); };

// ------------------------------------------------------------------ a sample: a voice that starts at word 0, then its wave
export const waveOf = (d) => d.subarray(VOICE), sampleWords = (d) => (d.length - VOICE) >> 1;
export function makeSample(v, wave) { const n = Math.min(lengthOf(v), wave.length >> 1), d = new Uint8Array(VOICE + 2 * n); d.set(moveVoice(v, 0, n)); d.set(wave.subarray(0, 2 * n), VOICE); return d; }
export const sampleIn = (m, i) => { const v = voiceIn(m, i), [a, b] = range(v); return makeSample(v, wavesIn(m).subarray(2 * a, 2 * b)); };
const sampleFrom = (t) => (t.data.length < blocksOf(t) * BLOCK || t.what !== ONE_VOICE ? null : makeSample(t.data.subarray(0, VOICE), t.data.subarray(BLOCK)));
export const initSample = (n = 512) => makeSample(newVoice(n, ''), new Uint8Array(2 * n));
const wordAt16 = (w, i) => ((w[2 * i] | (w[2 * i + 1] << 8)) ^ 0x8000) - 0x8000, putWord16 = (w, i, v) => { w[2 * i] = v & 255; w[2 * i + 1] = (v >> 8) & 255; };
export const toInt16 = (d) => Int16Array.from({ length: sampleWords(d) }, (_, i) => wordAt16(waveOf(d), i));
export function fromFloats(f, rate, name, loop = null) {
  const n = Math.min(f.length, MAX_WORDS), w = new Uint8Array(2 * n), v = newVoice(n, name, Math.max(0, RATES.indexOf(rate))); for (let i = 0; i < n; i++) putWord16(w, i, clamp(f[i] * 32767, -32768, 32767));
  if (loop && loop.end > loop.start) { putPoint(v, V.loopst, loop.start); putPoint(v, V.looped, loop.end + 1); put16(v, V.time, 0); v[V.sus] = 0; } return makeSample(v, w);
}
/** The picture of a wave, 16-bit words, in at most 4096 points. */
function picture(w, n, marks) {
  const k = Math.max(1, Math.ceil(n / 2048)), p = Math.max(1, Math.ceil(n / k)), d = new Uint8Array(4 * p), set = (i, v) => { const x = (v + 32768) >> 4; d[2 * i] = (x & 31) << 2; d[2 * i + 1] = x >> 5; };
  for (let i = 0; i < p; i++) { let lo = i * k < n ? 32767 : 0, hi = i * k < n ? -32768 : 0; for (let j = i * k; j < Math.min(n, (i + 1) * k); j++) { const v = wordAt16(w, j); if (v < lo) lo = v; if (v > hi) hi = v; } set(2 * i, lo); set(2 * i + 1, hi); }
  return waveCard(d, 2 * p, marks.map(([v, t]) => [(2 * v) / k, t]));
}
const marksOf = (d) => [[pointAt(d, V.genst), 'Start'], [pointAt(d, V.gened), 'End'], ...Array.from({ length: 8 }, (_, i) => i).filter((i) => (loopTime(d, i) === 0 || loopTime(d, i) === 1024) && pointAt(d, V.looped + 4 * i) > pointAt(d, V.loopst + 4 * i)).slice(0, 1).map((i) => [pointAt(d, V.loopst + 4 * i), `Loop ${i + 1}`])];

// ------------------------------------------------------------------ talking to it
const states = new WeakMap();
export function stateOf(x) { const key = x?.loadedKeys ?? x?.loaded ?? x ?? states; if (!states.has(key)) states.set(key, { ch: null, ranges: null, dirty: false, before: null }); return states.get(key); }
/** The unit's messages as they come, for one transfer. */
function session(api) {
  const tr = api.g.transport, q = []; let wake = null; if (!tr?.on) throw new Error('No MIDI input is open.');
  const off = tr.on('sysex', (raw) => { const c = cmdOf(raw); if (c && c !== 0x7f && c !== 0x78) { q.push(u8(raw)); wake?.(); } });
  return {
    send: async (b) => { q.length = 0; const c = api.g.client; if (c.sendAt) c.sendAt(b); else await c.send(b); }, // each waits for the unit's word: no pause of ours is needed
    next: (ms) => new Promise((ok) => { const got = () => { clearTimeout(t); wake = null; ok(q.shift() ?? null); }, t = setTimeout(got, ms); wake = got; if (q.length) got(); }),
    close: () => off?.(),
  };
}
const eta = (s) => (s < 90 ? `${Math.ceil(s)} s` : `${Math.round(s / 60)} min`), PER_BLOCK = 0.84; // seconds
function talk(model, cur) {
  const stuck = `If the ${model} shows an error, press any key on it.`;
  const deaf = () => new Error(`The ${model} does not answer. Put it on DATA DUMP, SELECT DEVICE, DUMP DEV = MIDI with the cursor on REMOTE MODE. ${stuck}`);
  async function run(api, f) { cur.auto = false; const s = session(api); try { return await f(s); } finally { s.close(); api.g.setBusy?.(0); } }
  /** Read; settingsOnly(open): stop after the settings when that is true. */
  const read = (api, what, { eb, ev, title = 'Reading', settingsOnly = null } = {}) => run(api, async (s) => {
    const st = stateOf(api.g); let m = null;
    for (const ch of new Set([...(st.ch === null ? [] : [st.ch]), ...Array(16).keys()])) { await s.send(askMsg(ch, what, SEND, eb, ev)); m = await s.next(400); if (m) { st.ch = ch; break; } }
    if (!m) throw deaf(); while (m && !openOf(m)) m = await s.next(3000);
    const t = openOf(m); if (!t) throw new Error(`The ${model} did not start sending. ${stuck}`);
    const ch = st.ch, total = blocksOf(t), stop = settingsOnly?.(t) ? setBlocks(t) : 0, d = new Uint8Array((stop || total) * BLOCK); let at = 0, bad = 0, shown = 0; m = null;
    for (;;) {
      await s.send(frame(ch, bad ? 0x73 : 0x72)); m = await s.next(4000); if (!m) throw new Error(`The ${model} stopped sending. ${stuck}`);
      if (cmdOf(m) === 0x71) break; const x = dataOf(m); if (!x) { if (++bad > 5) throw new Error(`The data of the ${model} arrives damaged. ${stuck}`); continue; } bad = 0;
      if (at < d.length) d.set(x, at); at += 64; if (Date.now() - shown > 400) { shown = Date.now(); api.g.setBusy?.(1, `${title}: ${Math.floor((100 * at) / d.length)}%, ${eta(((d.length - at) / BLOCK) * PER_BLOCK)} left`); }
      if (stop && at >= d.length) { await s.send(frame(ch, 0x71)); await s.next(1500); return { ...t, data: d, stopped: true }; }
    }
    if (at < d.length) throw new Error(`The ${model} broke off: ${n0(at)} of ${n0(d.length)} bytes came. ${stuck}`); await sleep(SETTLE); return { ...t, data: d };
  });
  /** Send blocks (from blocksFrom, or a voice's). */
  const write = (api, t, mode, title) => run(api, async (s) => {
    const ch = stateOf(api.g).ch ?? 0, fail = (why) => new Error(`${why} ${stuck}`); await s.send(askMsg(ch, t.what, mode, t.eb, t.ev)); let m = await s.next(1500); if (cmdOf(m) !== 0x72) throw deaf(); await sleep(1000);
    m = null; for (let i = 0; i < 10 && cmdOf(m) !== 0x72; i++) { api.g.setBusy?.(1, `${title}: making room`); await s.send(openMsg(ch, t.what, t.bn, t.vn, t.wn, t.eb, t.ev)); m = await s.next(2000); }
    if (cmdOf(m) !== 0x72) throw fail(`The ${model} did not get ready to take it.`); await sleep(300); let shown = 0;
    for (let at = 0, bad = 0; at < t.data.length;) {
      await s.send(dataMsg(ch, t.data, at)); m = await s.next(at < 2 * BLOCK ? 15000 : 5000); const c = cmdOf(m);
      if (c === 0x72) { at += 64; bad = 0; } else if (c === 0x73 && ++bad < 6) continue; else throw fail(`The ${model} stopped taking data after ${n0(at)} of ${n0(t.data.length)} bytes${t.wn && at >= setBlocks(t) * BLOCK ? ': it may have no room for this wave' : ''}. What was sent so far is not complete: send it again.`);
      if (Date.now() - shown > 400) { shown = Date.now(); api.g.setBusy?.(1, `${title}: ${Math.floor((100 * at) / t.data.length)}%, ${eta(((t.data.length - at) / BLOCK) * PER_BLOCK)} left`); }
    }
    await s.send(frame(ch, 0x71)); await sleep(SETTLE);
  });
  return { read, write };
}

// ------------------------------------------------------------------ the shared synth model
const io = paramIO(VOICE_PARAMS);
/** An ADSR out of an envelope's steps. */
function adsrOf(d, k) {
  const g = (x) => io.get(d, `${k}${x}`), end = g('End'), sus = g('Sus'), L = Array.from({ length: end + 1 }, (_, i) => (i === end ? 0 : g(`L${i + 1}`) / 99)), slow = (a, b) => { let t = 0; for (let i = a; i <= b; i++) t = Math.max(t, 1 - g(`R${i + 1}`) / 99); return t; }, last = sus ? sus - 1 : end;
  let peak = 0; for (let i = 1; i <= last; i++) if (L[i] > L[peak]) peak = i; return { peak: L[peak], env: adsr(slow(0, peak), peak < last ? slow(peak + 1, last) : 0, L[peak] ? (sus ? L[last] : 0) / L[peak] : 0, slow(end, end)) };
}
function putAdsr(d, k, e, r) {
  const set = (x, v) => io.set(d, `${k}${x}`, clamp(v, 0, 99)), rate = (t, or) => 99 * (1 - (Number.isFinite(t) ? t : or)); set('End', 2); set('Sus', 2); set('R1', rate(e.attack, 0)); set('L1', 99); set('R2', rate(e.decay, 0.3)); set('L2', 99 * (e.sustain ?? 1)); set('R3', rate(e.release, 0.2)); r.mapped.push(k === 'a' ? 'amp envelope' : 'filter envelope');
}
const voiceBytes = (d) => moveVoice(d, 0);
function voiceTo(d, id) {
  const g = (k) => io.get(d, k), a = adsrOf(d, 'a'), f = adsrOf(d, 'f'), u = (k) => g(k) / 127;
  return {
    model: COMMON_MODEL, kind: 'patch', name: voiceName(d), voice: { mode: 'poly' }, osc: [{ wave: 'sample:casio-fz', coarse: 0, fine: g('tune') }], mix: { balance: -1 }, pitch: { lfo1: u('lfoPitch') },
    filter: { type: 'lpf', cutoff: u('cutoff'), resonance: u('reso'), envDepth: f.peak, lfo1: u('lfoFilter'), env: f.env }, amp: { level: a.peak, lfo1: u('lfoAmp'), env: a.env }, lfo: [{ wave: ['sine', 'saw', 'saw', 'triangle', 'square', 'sample-hold'][g('lfoWave')], rate: u('lfoRate'), fade: u('lfoDelay') }],
    velocity: { on: true, depths: { amp: Math.max(-1, g('velAmp') / 127), filter: Math.max(-1, g('velFilter') / 127) } }, extra: { family: FAMILY, model: id, voice: toBase64(voiceBytes(d)), match: hashBytes(voiceBytes(d)) },
  };
}
function voiceFrom(c, from) {
  const r = emptyReport(), x = c.extra, base = from?.length === VOICE ? u8(from) : newVoice(), own = lengthOf(base);
  if (x?.family === FAMILY && x.voice) { const v = fromBase64(x.voice); r.mapped.push('every setting of the voice'); if (own && own !== lengthOf(v)) r.approximated.push('its points: this voice has another sample'); return { data: own ? moveVoice(v, w32(base, V.wavst), own) : v, report: r }; }
  const d = base, { set } = paramIO(VOICE_PARAMS, r), v = (k, val, what, m = 127, lo = 0) => { if (Number.isFinite(val)) set(d, k, clamp(val * m, lo, m), what); }, f = c.filter || {}, o = (c.osc || []).find(Boolean) || {}, l = c.lfo?.[0] || {}, z = c.velocity?.on === false ? {} : c.velocity?.depths || {};
  if (c.name) putText(d, V.name, clean(c.name)); if (c.amp?.env) putAdsr(d, 'a', c.amp.env, r); v('cutoff', f.cutoff, 'filter cutoff'); v('reso', f.resonance, 'resonance');
  if (f.env && f.envDepth > 0) { putAdsr(d, 'f', f.env, r); const top = 99 * f.envDepth; io.set(d, 'fL1', top); io.set(d, 'fL2', top * (f.env.sustain ?? 1)); } else { io.set(d, 'fSus', 0); io.set(d, 'fEnd', 0); if (f.envDepth < 0) r.dropped.push('a filter envelope that closes the filter'); }
  v('lfoPitch', Math.abs(c.pitch?.lfo1 ?? NaN), 'vibrato depth'); v('lfoFilter', Math.abs(f.lfo1 ?? NaN), 'LFO to filter'); v('lfoAmp', Math.abs(c.amp?.lfo1 ?? NaN), 'LFO to amp'); v('lfoRate', l.rate, 'LFO rate'); v('lfoDelay', l.fade, 'LFO delay');
  const w = { sine: 0, saw: 1, triangle: 3, square: 4, 'sample-hold': 5 }[l.wave]; if (w !== undefined) set(d, 'lfoWave', w, 'LFO wave'); v('velAmp', z.amp, 'velocity to loudness', 127, -127); v('velFilter', z.filter, 'velocity to filter', 127, -127); if (Number.isFinite(o.fine)) set(d, 'tune', clamp(o.fine, -100, 100), 'fine tuning');
  r.dropped.push('the waves: it plays the sample of the voice it goes into'); if (o.coarse) r.dropped.push('tuning in semitones (set the original key)'); if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects');
  return { data: d, report: tidy(r) };
}
const whole = (kind, key, id, init, nameOf, what) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind, name: nameOf(d), extra: { family: `${FAMILY}-${key}`, model: id, data: toBase64(d), match: hashBytes(d) } }),
  fromCommon(c, from) { const r = emptyReport(); if (c?.extra?.family === `${FAMILY}-${key}` && c.extra.data) { r.mapped.push(`the whole ${what}`); return { data: fromBase64(c.extra.data), report: r }; } r.dropped.push(`${what}s of another model (they do not translate)`); return { data: from ? u8(from) : init(), report: r }; },
});

// ------------------------------------------------------------------ demo mode: answers as their code does
export function demoMemory() {
  const make = (n, name, f, loop) => { const w = new Uint8Array(2 * n), v = newVoice(n, name); for (let i = 0; i < n; i++) putWord16(w, i, clamp(29000 * f(i), -32768, 32767)); if (loop) { putPoint(v, V.loopst, loop[0]); putPoint(v, V.looped, loop[1]); put16(v, V.time, 0); v[V.sus] = 0; } return [v, w]; };
  const l = [make(9000, 'SOFT BASS', (i) => Math.min(1, i / 80) * Math.exp(-i / 9000) * (0.7 * Math.sin((i * Math.PI) / 50) + 0.3 * Math.sin((i * Math.PI) / 25)), [8000, 8900]), make(5000, 'THUMP', (i) => Math.exp(-i / 1300) * Math.sin((i * Math.PI * (1 + 3 * Math.exp(-i / 300))) / 70)), make(4000, 'HISS', (i) => Math.exp(-i / 700) * Math.sin(i * i * 12.9898))];
  const m = newMemory(new Uint8Array(l.reduce((a, [, w]) => a + w.length, 0))); let at = 0; l.forEach(([v, w], i) => { m.set(moveVoice(v, at), voiceAt(i)); m.set(w, SET + 2 * at); at += w.length >> 1; });
  const a = putText(setArea(newBank(), 0, 0, voiceIn(m, 0)), B.name, 'BASS'), b = putText(setArea(setArea(newBank(), 0, 1, null), 1, 2, null), B.name, 'KIT'); put16(a, 0, 1); put16(b, 0, 2); b[B.high] = 47; b[B.low + 1] = 48; b[B.channel + 1] = 1; m.set(a, bankAt(0)); m.set(b, bankAt(1)); return m;
}
/** Everything as the unit sends it: the empty banks and voices left out. */
export function packed(m) {
  const o = newMemory(wavesIn(m)), at = new Map(); full(m).forEach(([i, v], k) => { at.set(i, k); o.set(v, voiceAt(k)); }); o.set(effectIn(m), FX); let k = 0;
  for (let i = 0; i < BANKS; i++) { const b = bankIn(m, i), n = areasOf(b); if (!n) continue; const x = u8(b); for (let j = 0; j < n; j++) { const v = w16(b, B.voice + 2 * j); put16(x, B.voice + 2 * j, at.has(v) ? at.get(v) : v | 0x8000); } o.set(x, bankAt(k++)); } return o;
}
function simulator(limit) {
  const st = { memory: demoMemory(), out: null, in: null, ch: 0, dead: false, limit }, say = (...x) => frame(st.ch, ...x), GO = () => [say(0x72)];
  const fail = () => { st.in = st.out = null; st.dead = true; return [say(0x71)]; };
  return {
    state: st,
    handle(b) {
      const c = cmdOf(b); if (!c || (b[4] & 15) !== st.ch) return []; const e = effectOf(b); if (e) { effectIn(st.memory)[e[0]] = e[1]; return []; } if (st.dead) return [];
      if (c === 0x7f) {
        const [eb, ev, what, mode] = b.subarray(6, 10), m = st.memory; st.in = st.out = null;
        if (mode) { st.in = { what, mode, eb: eb & 7, ev: ev & 63, data: [] }; return GO(); }
        let t; if (what === ALL) { t = blocksFrom(packed(m), true); if (!areasOf(bankIn(packed(m), 0))) t = { ...t, bn: 0, data: t.data }; } else if (what === ONE_VOICE) { const v = sampleIn(m, ev & 63), w = waveOf(v), wn = isEmpty(v) ? 0 : Math.ceil(w.length / BLOCK); t = { what, bn: 0, vn: 1, wn, data: new Uint8Array((1 + wn) * BLOCK) }; t.data.set(v.subarray(0, VOICE)); if (wn) t.data.set(w, BLOCK); } else if (what === ONE_BANK) { t = { what, bn: 1, vn: 0, wn: 0, data: new Uint8Array(BLOCK) }; t.data.set(bankIn(m, eb & 7)); } else { t = { what, bn: 0, vn: 0, wn: 0, data: new Uint8Array(BLOCK) }; t.data.set(effectIn(m), 0x3c0); }
        st.out = { t, at: 0 }; return [say(0x72), openMsg(st.ch, t.what, t.bn, t.vn, t.wn)];
      }
      if (st.out) { const s = st.out; if (c === 0x73) { s.at = Math.max(0, s.at - 64); } else if (c !== 0x72) return fail(); if (s.at >= s.t.data.length) { st.out = null; return [say(0x71)]; } s.at += 64; return [dataMsg(st.ch, s.t.data, s.at - 64)]; }
      const s = st.in; if (!s) return []; if (c === 0x70) { s.t = openOf(b); return GO(); }
      if (c === 0x74) { const d = dataOf(b); if (!d) return [say(0x73)]; if (2 * st.limit < s.data.length - BLOCK * setBlocks(s.t)) { st.in = null; st.dead = true; return []; } s.data.push(...d); return GO(); }
      if (c === 0x71 && s.t) {
        const t = { ...s.t, data: u8(s.data) }; st.in = null; if (t.data.length < blocksOf(t) * BLOCK) { st.dead = true; return []; }
        if (t.what === ALL) { const m = memoryFrom(t); if (t.wn) st.memory = m; else { const o = new Uint8Array(st.memory.length); o.set(m); o.set(wavesIn(st.memory), SET); st.memory = o; } } else if (t.what === ONE_VOICE) { const v = sampleFrom(t); if (v) st.memory = replaceIn(st.memory, s.ev, v.subarray(0, VOICE), waveOf(v), s.mode === MERGE); } else if (t.what === ONE_EFFECT) st.memory.set(t.data.subarray(0x3c0, 0x3c0 + EFFECT), FX);
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ files and libraries: the transfers in a list of messages
export function transfersOf(msgs) {
  const out = []; let t = null;
  const end = () => { if (t) { t.data = u8(t.data); if (t.data.length >= blocksOf(t) * BLOCK) out.push(t); } t = null; }; // a block that does not add up is left out: the transfer is then too short
  for (const b of msgs) { const o = openOf(b), d = dataOf(b); if (o) { end(); t = { ...o, data: [], msgs: [b] }; } else if (d && t && t.data.length < blocksOf(t) * BLOCK) { for (const v of d) t.data.push(v); t.msgs.push(b); } } end(); return out;
}
export function transferMsgs(t, ch = 0) { const l = [openMsg(ch, t.what, t.bn, t.vn, t.wn, t.eb, t.ev)]; for (let i = 0; i < t.data.length; i += 64) l.push(dataMsg(ch, t.data, i)); return l; }
const voiceTransfer = (d, ev = 127) => { const w = waveOf(d), wn = Math.ceil(w.length / BLOCK), o = new Uint8Array((1 + wn) * BLOCK); o.set(d.subarray(0, VOICE)); o.set(w, BLOCK); return { what: ONE_VOICE, bn: 0, vn: 1, wn, eb: 127, ev, data: o }; };
const effectTransfer = (d) => { const o = new Uint8Array(BLOCK); o.set(d, 0x3c0); return { what: ONE_EFFECT, bn: 0, vn: 0, wn: 0, eb: 127, ev: 127, data: o }; };

// ------------------------------------------------------------------ the definition of each model
export function makeDef({ id, model, ram }) {
  const cur = { voice: 0, bank: 0, g: null, auto: false }, T = talk(model, cur), limit = ram[ram.length - 1] * 512; // words
  const memNow = (x) => { const g = x?.objectData ? x : cur.g; return g?.loadedKeys?.has('memory') ? g.objectData.memory : null; };
  const voicesNow = () => { const m = memNow(); return Array.from({ length: VOICES }, (_, i) => { const v = m && voiceIn(m, i); return [i, `${i + 1}${v ? (isEmpty(v) ? ' (empty)' : ` ${voiceName(v) || '(no name)'}`) : ''}`]; }); }, banksNow = () => { const m = memNow(); return Array.from({ length: BANKS }, (_, i) => { const b = m && bankIn(m, i); return [i, `${i + 1}${b ? (areasOf(b) ? ` ${bankName(b) || '(no name)'}` : ' (empty)') : ''}`]; }); };
  const rangesOf = (m) => new Set(full(m).map(([, v]) => range(v).join()));
  /** The page's voice or bank goes into the memory kept here; a voice keeps the wave of its place. */
  function keep(g, key, d) {
    const m = memNow(g); if (!m || !d) return false; const st = stateOf(g);
    if (key === 'bank') m.set(d, bankAt(cur.bank)); else { const old = voiceIn(m, cur.voice); if (isEmpty(old)) return false; const x = range(d).join() === range(old).join() ? u8(d) : moveVoice(d, w32(old, V.wavst), lengthOf(old)); if (isEmpty(x)) put16(x, V.loop, w16(old, V.loop)); m.set(x, voiceAt(cur.voice)); }
    st.dirty = true; return true;
  }
  const kept = (key) => (_p, _v, d, ctx) => { keep({ objectData: ctx?.data ?? cur.g?.objectData, loadedKeys: ctx?.loaded ?? cur.g?.loadedKeys }, key, d); return null; };
  const show = (g, m) => { g.setObjectData('memory', m); g.setObjectData('effect', effectIn(m)); g.setObjectData('voice', voiceIn(m, cur.voice)); g.setObjectData('bank', bankIn(m, cur.bank)); };

  /** Read everything, or the settings alone. */
  async function readMemory(api) {
    const g = cur.g = api.g, st = stateOf(g); if (st.dirty && !(await api.confirm('Read', 'Changes to voices and banks were not sent yet. Reading replaces them.', 'Read'))) throw Object.assign(new Error('cancelled'), { cancelled: true });
    const r = await api.form(`Read the ${model}`, [{ key: 'what', label: 'What', type: 'select', value: 'settings', options: [{ value: 'settings', label: 'Settings of all voices and banks: up to 20 s' }, { value: 'all', label: 'Settings and all samples: about 14 min per MB' }] }], 'Read', `The ${model} always sends the samples along. After the settings the editor breaks off: the ${model} then shows DATA ERROR until you press a key on it.`);
    if (!r) throw Object.assign(new Error('cancelled'), { cancelled: true });
    const t = await T.read(api, ALL, { title: `Reading the ${model}`, settingsOnly: (o) => r.what !== 'all' && o.wn > 24 }), m = memoryFrom(t); st.ranges = rangesOf(m); st.dirty = false; show(g, m);
    if (t.stopped) api.toast(`Settings read. Now press any key on the ${model}: it shows DATA ERROR and hears nothing until then.`, 'warn', 15000); return m;
  }
  const part = async (api, key, get) => { cur.g = api.g; const m = memNow(api.g); return u8(get(m && !api.g.loadedKeys.has(key) ? m : await readMemory(api))); };
  /** Banks, voices and effect go out; the waves stay as they are. */
  async function sendSettings(api) {
    const g = cur.g = api.g, st = stateOf(g), key = api.obj?.key, m = memNow(g); if (!m || !st.ranges) { api.toast(`Read the ${model} first: its settings go out all together, so the others must be known.`, 'warn', 7000); return false; }
    if ((key === 'voice' || key === 'bank') && g.loadedKeys.has(key)) { if (!keep(g, key, api.data) && key === 'voice') { api.toast(`Voice ${cur.voice + 1} is empty: a voice needs a sample. Use the Sample page.`, 'warn', 7000); return false; } }
    if (full(m).some(([, v]) => !st.ranges.has(range(v).join()))) { api.toast(`These voices belong to other samples than the ${model} holds. Send everything from the Memory page, with its samples.`, 'warn', 9000); return false; }
    const t = blocksFrom(m, false); if (!(await api.confirm('Send settings', `Replaces the settings of all voices and banks and the effect settings in the ${model} with those shown here (${eta(blocksOf(t) * PER_BLOCK + 3)}). Its samples stay. Changes made on the ${model} since it was read are lost.`, 'Send'))) return false;
    await T.read(api, ONE_EFFECT, { title: 'Checking the connection' }); await T.write(api, t, TAKE, 'Sending the settings'); st.dirty = false; api.refresh?.(); api.toast(`The ${model} has the settings.`, 'good', 4000); return true;
  }
  async function sendAll(api) {
    const g = cur.g = api.g, st = stateOf(g), m = u8(api.data), used = wordsUsed(m); if (!hasWaves(m)) { api.toast('Only the settings are here, not the samples: use Send settings, or read everything first.', 'warn', 7000); return; }
    if (used > limit) { api.toast(`${n0(used)} words: the ${model} holds at most ${n0(limit)}.`, 'warn', 7000); return; }
    const t = blocksFrom(m, true); if (!(await api.confirm('Send everything', `Erases every voice, bank and sample in the ${model} and puts these there. Takes about ${eta(blocksOf(t) * PER_BLOCK + 3)}.${ram.length > 1 && used > ram[0] * 512 ? ` An ${model} without the memory expansion has no room for it.` : ''}`, 'Send', true))) return;
    await T.read(api, ONE_EFFECT, { title: 'Checking the connection' }); st.ranges = null; await T.write(api, t, TAKE, 'Sending everything'); st.ranges = rangesOf(m); st.dirty = false; show(g, m); api.refresh?.(); api.toast(`Everything is in the ${model}, every block taken.`, 'good', 6000);
  }
  /** Sample d goes into voice n; what was there is read first. */
  async function putSample(api, d, n, name) {
    const g = cur.g = api.g, st = stateOf(g), m = st.ranges ? memNow(g) : null, len = sampleWords(d); if (len < 1) throw new Error('This sample has no words.');
    const old = sampleFrom(await T.read(api, ONE_VOICE, { ev: n, title: `Reading voice ${n + 1} first` })), there = old && !isEmpty(old), mine = m && voiceIn(m, n);
    if (mine && (isEmpty(mine) === !!there || (there && lengthOf(mine) !== lengthOf(old)))) throw new Error(`Voice ${n + 1} of the ${model} is not the one shown here. Read the ${model} again (Memory page): it numbers voices without the empty ones when it sends everything.`);
    if (m && wordsUsed(m) + len - (there ? lengthOf(old) : 0) > limit) throw new Error(`No room: the ${model} holds at most ${n0(limit)} words.`);
    const v = putText(moveVoice(d.subarray(0, VOICE), 0), V.name, clean(name)), merge = !!m && overlaps(m, n), x = makeSample(v, waveOf(d)); st.before = { n, there, data: there ? old : null };
    if (m) st.ranges = null; await T.write(api, voiceTransfer(x, n), merge ? MERGE : TAKE, 'Sending the sample'); cur.voice = n;
    if (m) { const o = replaceIn(m, n, x.subarray(0, VOICE), waveOf(x), merge); st.ranges = rangesOf(o); show(g, o); } return x;
  }
  const targetOf = (key, label, options) => ({ label, title: `The ${label.toLowerCase()} of the ${model} edited here`, options, value: () => cur[key], set: (v) => { cur[key] = Number(v); if (key === 'voice') { cur.g?.loadedKeys?.delete('voice'); cur.g?.loadedKeys?.delete('sample'); } } });
  const nameBox = (what, get, set, key) => ({ length: NAME, upper: true, chars: CHARS, help: `12 characters: capitals, digits, . - / + # and *, as the ${model} types a ${what}'s name`, get, set: (d, t) => { const o = set(u8(d), t); if (key && cur.g) keep(cur.g, key, o); return o; } });
  const pending = (key) => () => { const st = cur.g && stateOf(cur.g); return st?.dirty ? 'Changes to voices and banks are kept here until Send settings.' : cur.g?.loadedKeys?.has(key) && !st?.ranges ? `Nothing was read from the ${model} yet: read it before sending settings.` : null; };
  const settingsAction = { label: 'Send settings', title: `Send the settings of all voices and banks to the ${model}. Its samples stay`, run: sendSettings };
  const shownWave = (g, d) => { const m = memNow(g); if (!m || !hasWaves(m) || !lengthOf(d)) return null; const [a, b] = range(d); return 2 * b <= m.length - SET ? wavesIn(m).subarray(2 * a, 2 * b) : null; };
  const say = (t) => { const e = document.createElement('p'); e.className = 'muted'; e.textContent = t; return e; };

  const table = (head, rows) => { const t = document.createElement('table'); t.className = 'list'; const row = (tag, l) => { const r = document.createElement('tr'); for (const x of l) { const c = document.createElement(tag); c.textContent = x; r.append(c); } t.append(r); }; row('th', head); for (const l of rows) row('td', l); const box = document.createElement('div'); box.className = 'table-wrap'; box.append(t); return box; };
  const voiceTable = (m) => table(['Voice', 'Name', 'Sample', 'In banks'], full(m).map(([i, v]) => [String(i + 1), voiceName(v), `${(lengthOf(v) / RATES[Math.min(2, v[V.rate])]).toFixed(2)} s, ${RATES[Math.min(2, v[V.rate])] / 1000} kHz`, Array.from({ length: BANKS }, (_, b) => b).filter((b) => { const d = bankIn(m, b); return Array.from({ length: areasOf(d) }, (_, k) => w16(d, B.voice + 2 * k)).includes(i); }).map((b) => b + 1).join(', ')]));
  const areaTable = (d) => { const names = voicesNow(); return table(['Area', 'Voice', 'Keys', 'Original', 'Touch', 'MIDI channel'], Array.from({ length: areasOf(d) }, (_, i) => [String(i + 1), names[w16(d, B.voice + 2 * i) & 63][1], `${keyName(d[B.low + i] & 127)} to ${keyName(d[B.high + i] & 127)}`, keyName(d[B.centre + i] & 127), `${d[B.minTouch + i]} to ${d[B.maxTouch + i]}`, String((d[B.channel + i] & 15) + 1)])); };

  const voice = {
    key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: VOICE, init: () => newVoice(), params: VOICE_PARAMS, cols: 3, target: targetOf('voice', 'Voice', voicesNow), notLive: true, fetchOnOpen: false, readNeedsButton: 'a choice in its dialog', name: voiceName,
    sections: [{ key: 'env', label: 'DCA and DCF' }, { key: 'wave', label: 'Truncate and loops' }, { key: 'mod', label: 'LFO, velocity, keys' }],
    layout: [{ group: 'DCA' }, { group: 'DCF' }, { group: DCA, rows: stepRows('a'), wide: true }, { group: DCF, rows: stepRows('f'), wide: true }, { group: 'Sample', wide: true }, { group: 'Loops', wide: true, rows: Array.from({ length: 8 }, (_, i) => ({ label: `Loop ${i + 1}`, keys: ['ls', 'lf', 'le', 'lx', 'lt', 'ln'].map((k) => `${k}${i + 1}`) })) }, { group: 'LFO' }, { group: 'Velocity' }, { group: 'Tune and keys' }],
    groupInfo: { [DCA]: { envelope: envSpec('a', V.dca) }, [DCF]: { envelope: envSpec('f', V.dcf), note: 'With End step 1 the envelope does nothing: the cutoff alone counts.' }, Loops: { note: 'Played one after another, each for its Time. Those after an END loop are not reached.' }, Sample: { envelope: false, draw: ({ data, g }) => { const w = shownWave(g, data); return w ? picture(w, w.length >> 1, marksOf(data)) : say('Read everything (Memory page) to see the sample here with its points.'); } } },
    nameField: nameBox('voice', voiceName, (d, t) => putText(d, V.name, t), 'voice'), fetch: (api) => part(api, 'voice', (m) => voiceIn(m, cur.voice)), warning: pending('voice'),
    note: `The ${model} takes settings all together, about 20 s for a full memory: change what you like on Voice and Bank, then Send settings. It forgets everything when it is switched off: save to its disk or in the Branch Library.`,
    sendParam: kept('voice'), actions: [settingsAction], generator: { send: 'none', parts: [{ key: 'amp', label: 'DCA', groups: ['DCA', DCA] }, { key: 'filter', label: 'DCF', groups: ['DCF', DCF] }, { key: 'lfo', label: 'LFO', groups: ['LFO'] }, { key: 'vel', label: 'Velocity', groups: ['Velocity'] }, { key: 'tune', label: 'Tune', groups: ['Tune and keys'] }] },
    toCommon: (d) => voiceTo(d, id), fromCommon: voiceFrom,
  };
  const bank = {
    key: 'bank', page: 'Bank', icon: '▤', label: 'Bank', size: BANK, init: () => { const d = setArea(newBank(), 0, 0, null); put16(d, 0, 1); return d; }, params: bankParams(voicesNow), cols: 3, target: targetOf('bank', 'Bank', banksNow), notLive: true, fetchOnOpen: false, readNeedsButton: 'a choice in its dialog', name: bankName,
    sections: [{ key: 'common', label: 'Bank' }, ...Array.from({ length: AREAS }, (_, i) => ({ key: `area${i + 1}`, label: `Area ${i + 1}` }))], nameField: nameBox('bank', bankName, (d, t) => putText(d, B.name, t), 'bank'), fetch: (api) => part(api, 'bank', (m) => bankIn(m, cur.bank)), warning: pending('bank'),
    groupInfo: { Bank: { wide: true, envelope: false, draw: ({ data }) => (areasOf(data) ? areaTable(data) : say('This bank is empty.')) } },
    note: `The ${model} takes settings all together: change what you like on Voice and Bank, then Send settings. The bank that plays is chosen on its PLAY page, by program change 1-8 there too.`, sendParam: kept('bank'),
    actions: [settingsAction, { label: 'Delete area', title: 'Take one area out of the bank', run: async (api) => { const n = areasOf(api.data); if (!n) { api.toast('This bank has no areas.', 'info', 3000); return; } const names = voicesNow(), r = await api.form('Delete area', [{ key: 'n', label: 'Area', type: 'select', value: String(n - 1), options: Array.from({ length: n }, (_, i) => ({ value: String(i), label: `${i + 1}: voice ${names[w16(api.data, B.voice + 2 * i) & 63][1]}` })) }], 'Delete'); if (!r) return; const d = dropArea(api.data, Number(r.n)); api.setData(d); keep(api.g, 'bank', d); api.refresh?.(); } }],
    multi: { page: 'MIDI channels', label: 'Areas', count: areasOf, section: (i) => `area${i + 1}`, partLabel: (i) => `Area ${i + 1}`, columns: [{ label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Keys', params: ['Lowest', 'Highest'] }, { label: 'Touch', params: ['Min touch', 'Max touch'] }, { label: 'Level', params: ['Area level'] }], note: 'Set RECEIVE = AREA on the unit (EFFECT/MIDI, MIDI FUNCTION) for the areas to hear their own channels. Changes wait for Send settings on the Bank page.' },
    ...whole('performance', 'bank', id, newBank, bankName, 'bank'),
  };
  const sample = {
    key: 'sample', page: 'Sample', icon: '∿', label: 'Sample', init: () => initSample(), notLive: true, fetchOnOpen: false, target: targetOf('voice', 'Voice', voicesNow), cols: 4, name: voiceName, nameField: nameBox('voice', voiceName, (d, t) => putText(d, V.name, t)),
    fetch: async (api) => { cur.g = api.g; const d = sampleFrom(await T.read(api, ONE_VOICE, { ev: cur.voice, title: `Reading voice ${cur.voice + 1}` })); if (!d || isEmpty(d)) throw new Error(`Voice ${cur.voice + 1} is empty.`); return d; },
    params: [['words', 'Length', (d) => `${n0(sampleWords(d))} words, 16 bit`], ['rate', 'Sampling rate', (d) => `${RATES[Math.min(2, d[V.rate])] / 1000} kHz`], ['time', 'Lasts', (d) => `${(sampleWords(d) / RATES[Math.min(2, d[V.rate])]).toFixed(2)} s`], ['peak', 'Peak', (d) => { let p = 0; const w = waveOf(d); for (let i = 0; i < w.length >> 1; i++) p = Math.max(p, Math.abs(wordAt16(w, i))); return `${Math.round((p * 100) / 32768)}%`; }]].map(([key, label, get]) => ({ group: 'Sample', key, label, readOnly: true, generator: false, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(get(d))]] }) })),
    groupInfo: { Sample: { wide: true, envelope: false, draw: ({ data }) => picture(waveOf(data), sampleWords(data), marksOf(data)) } }, note: 'A voice with its sample and all its settings. 1 second at 36 kHz takes about a minute each way.',
    actions: [
      { label: 'Send sample', title: `Put this sample with its settings into a voice of the ${model}`, run: async (api) => {
        const d = u8(api.data), r = await api.form('Send sample', [{ key: 'to', label: 'To voice', type: 'select', value: String(cur.voice), options: voicesNow().map(([v, label]) => ({ value: String(v), label })) }, { key: 'name', label: 'Name', value: voiceName(d), maxlength: NAME }], 'Send', `Replaces the voice there; the old one is read first, for Put back. Sending takes about ${eta((d.length / BLOCK + 1) * PER_BLOCK + 3)}.`); if (!r) return;
        const x = await putSample(api, d, Number(r.to), r.name); api.setData(x); api.refresh?.(); api.toast(`Voice ${Number(r.to) + 1} of the ${model} has it, every block taken. Put it in an area on the Bank page to play it.`, 'good', 8000);
      } },
      { label: 'Put back', title: 'Send the voice that was there before the last send from here', run: async (api) => { const b = stateOf(api.g).before; if (!b?.there) { api.toast(b ? `Voice ${b.n + 1} was empty before.` : `No voice of the ${model} was replaced since it was connected.`, 'info', 5000); return; } if (!(await api.confirm('Put back', `Puts "${voiceName(b.data)}" back into voice ${b.n + 1}.`, 'Put back'))) return; const x = await putSample(api, b.data, b.n, voiceName(b.data)); api.setData(x); api.refresh?.(); api.toast(`"${voiceName(x)}" is back.`, 'good', 5000); } },
      { label: 'Import WAV', title: 'Load a WAV or AIFF file into this page', run: async (api) => {
        const [file] = await pickFiles('.wav,.aif,.aiff,audio/wav'); if (!file) return; const buf = await file.arrayBuffer(), w = /\.aiff?$/i.test(file.name) ? parseAiff(buf) : parseWav(buf), s = w.frames / w.sampleRate;
        const r = await api.form(`Import ${file.name}`, [{ key: 'rate', label: 'Sampling rate', type: 'select', value: '36000', options: RATES.map((x) => ({ value: String(x), label: `${x / 1000} kHz: ${n0(Math.round(s * x))} words, sent in ${eta(((s * x) / 512) * PER_BLOCK)}` })) }], 'Import', w.channels.length > 1 ? 'Stereo is mixed to mono.' : null); if (!r) return;
        const rate = Number(r.rate), f = resampleLinear(mixToMono(w.channels), w.sampleRate, rate), k = rate / w.sampleRate; if (f.length > limit) { api.toast(`Too long: the ${model} holds at most ${n0(limit)} words.`, 'warn', 6000); return; }
        api.setData(fromFloats(f, rate, clean(file.name.replace(/\.[^.]*$/, '')), w.loop ? { start: Math.round(w.loop.start * k), end: Math.min(f.length, Math.round((w.loop.end + 1) * k)) - 1 } : null)); api.refresh?.(); api.toast(`Imported. Send sample puts it into the ${model}.`, 'good', 5000);
      } },
      { label: 'Save as WAV', title: 'Save this sample as a WAV file, with its held loop', run: (api) => { const d = u8(api.data), i = Array.from({ length: 8 }, (_, k) => k).find((k) => loopTime(d, k) === 0), a = i === undefined ? 0 : pointAt(d, V.loopst + 4 * i), b = i === undefined ? 0 : pointAt(d, V.looped + 4 * i); downloadBlob(writeWav([toInt16(d)], RATES[Math.min(2, d[V.rate])], b > a ? { start: a, end: b - 1 } : null), `${safeFileName(voiceName(d) || 'sample')}.wav`, 'audio/wav'); } },
    ],
    toSyx: (d) => transferMsgs(voiceTransfer(d)), fromSyx: (l) => transfersOf(l).map(sampleFrom).find((d) => d && !isEmpty(d)) ?? null, ...whole('sequence', 'sample', id, () => initSample(), voiceName, 'sample'),
  };
  const effect = {
    key: 'effect', page: 'Effect', icon: '⚙', label: 'Effect settings', size: EFFECT, mainlib: false, autoLoad: true, init: initEffect, params: EFFECT_PARAMS, cols: 4, name: () => '',
    fetch: async (api) => { cur.g = api.g; const t = await T.read(api, ONE_EFFECT, { title: 'Reading the effect settings' }), d = t.data.slice(0x3c0, 0x3c0 + EFFECT), m = memNow(api.g); m?.set(d, FX); return d; },
    note: `The ${model}'s EFFECT/MIDI page. Changes are heard at once. Its MIDI FUNCTION settings, master tune and transpose are set on the unit only.`,
    sendParam: (p, _v, d, ctx) => { memNow(cur.g)?.set(d, FX); return effectMsg(d, p.offset, stateOf(ctx).ch ?? 0); }, sendAll: { label: 'Send', title: 'Send these settings', build: (d, ctx) => { memNow(cur.g)?.set(d, FX); return EFFECT_PARAMS.map((p) => effectMsg(d, p.offset, stateOf(ctx).ch ?? 0)); } },
    receive: (raw, d) => { const e = effectOf(raw); if (!e) return null; const o = u8(d); o[e[0]] = e[1]; return o; }, toSyx: (d) => transferMsgs(effectTransfer(d)), fromSyx: (l) => { const t = transfersOf(l).find((x) => x.what === ONE_EFFECT || x.what === ALL); return t ? t.data.slice(0x3c0, 0x3c0 + EFFECT) : null; },
  };
  const memory = {
    key: 'memory', page: 'Memory', icon: '▦', label: 'Memory', mainlib: false, init: () => newMemory(), notLive: true, fetchOnOpen: false, readNeedsButton: 'a choice in its dialog', cols: 4, name: () => '', fetch: readMemory,
    params: [['banks', 'Banks', (m) => `${Array.from({ length: BANKS }, (_, i) => i).filter((i) => areasOf(bankIn(m, i))).length} of 8`], ['voices', 'Voices', (m) => `${full(m).length} of 64`], ['words', 'Samples', (m) => `${n0(wordsUsed(m))} words, ${(wordsUsed(m) / 36000).toFixed(1)} s at 36 kHz`], ['here', 'Here', (m) => (!full(m).length ? 'Nothing yet' : hasWaves(m) ? 'Settings and samples' : 'Settings only')]].map(([key, label, get]) => ({ group: 'In memory', key, label, readOnly: true, generator: false, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, get(d)]] }) })),
    groupInfo: { 'In memory': { wide: true, envelope: false, draw: ({ data }) => (full(data).length ? voiceTable(data) : say(`Read the ${model} to see its voices.`)) } }, warning: () => { const m = memNow(); return m && cur.g && !stateOf(cur.g).ranges ? `This is not what the ${model} holds: Send everything puts it there.` : pending('memory')(); },
    note: `Everything the ${model} holds. When it sends everything it leaves empty banks and voices out, so their numbers close up.`,
    actions: [settingsAction, { label: 'Send everything', title: `Replace all voices, banks and samples of the ${model}`, run: sendAll }], toSyx: (d) => transferMsgs(blocksFrom(d, hasWaves(d))), fromSyx: (l) => { const t = transfersOf(l).find((x) => x.what === ALL); if (!t) return null; if (cur.g) stateOf(cur.g).ranges = null; return memoryFrom(t); },
  };

  const describe = (b) => {
    const c = cmdOf(b); if (!c) return null; const o = openOf(b), e = effectOf(b), kinds = ['everything', 'a voice', 'a bank', 'the effect settings'];
    return `${model}: ${o ? `${kinds[o.what]} follows (${o.bn} banks, ${o.vn} voices, ${o.wn} KB of samples)` : e ? `effect value ${e[0]} = ${e[1]}` : c === 0x7f ? `${b[9] ? 'get ready to take' : 'send'} ${kinds[b[8] & 3]}${b[8] === 1 && b[7] < 64 ? ` ${b[7] + 1}` : ''}` : { 0x71: 'the end', 0x72: 'go on', 0x73: 'send that again', 0x74: 'data' }[c]}`;
  };
  function libraryItems(msgs) {
    const out = [];
    transfersOf(msgs).forEach((t, i) => {
      const s = t.what === ONE_VOICE ? sampleFrom(t) : null; if (s && !isEmpty(s)) out.push({ key: `s${i}`, label: 'Voice with its sample', name: voiceName(s), object: 'sample', data: s, msgs: t.msgs });
      if (t.what === ONE_EFFECT) out.push({ key: `e${i}`, label: 'Effect settings', name: '', object: 'effect', data: t.data.slice(0x3c0, 0x3c0 + EFFECT), msgs: t.msgs });
      if (t.what === ONE_BANK) out.push({ key: `b${i}`, label: 'Bank', name: bankName(t.data), object: 'bank', data: t.data.slice(0, BANK), msgs: t.msgs });
      if (t.what === ALL) {
        const m = memoryFrom(t); out.push({ key: `m${i}`, label: 'Everything in memory', name: '', object: 'memory', data: m, msgs: t.msgs });
        for (let b = 0; b < BANKS; b++) if (areasOf(bankIn(m, b))) out.push({ key: `m${i}b${b}`, label: `Bank ${b + 1}`, name: bankName(bankIn(m, b)), object: 'bank', data: u8(bankIn(m, b)), msgs: t.msgs });
        for (const [v, d] of full(m)) out.push({ key: `m${i}v${v}`, label: `Voice ${v + 1}`, name: voiceName(d), object: hasWaves(m) ? 'sample' : 'voice', data: hasWaves(m) ? sampleIn(m, v) : u8(d), msgs: t.msgs });
      }
    });
    return out;
  }
  const chan = (ctx) => stateOf(ctx).ch ?? 0;
  const def = {
    coverage: `Edits every value the ${model} sends over MIDI: 64 voices with envelopes and eight loops, 8 banks of 64 areas, effect settings; reads and sends samples, WAV files too. Checked against its own OS running in an emulator, not yet on a real ${model}.`,
    sysex: { manufacturer: [0x44] }, deviceId: false, identity: false, sds: false, // it knows neither
    unitSetup: [
      { name: 'DUMP DEV', value: 'MIDI, then the cursor on REMOTE MODE', where: 'DATA DUMP, SELECT DEVICE', need: 'reading and sending everything but single effect values.', required: true, more: 'Leave it on that page. If it shows DATA ERROR or TIME OUT ERROR, press any key on it.' },
      { name: 'CONTROL', value: 'ENA', where: 'EFFECT/MIDI, MIDI FUNCTION', need: 'anything by SysEx.', required: true, more: 'It is ENA when the unit is switched on. BASIC CH can be any: the editor finds it.' },
      { name: 'RECEIVE', value: 'AREA', where: 'EFFECT/MIDI, MIDI FUNCTION', need: 'areas on MIDI channels of their own.', more: 'With BASIC all hear the basic channel.' },
    ],
    recognise: (b) => { const c = cmdOf(b); return c === 0x70 || c === 0x74; }, isOwn: (b) => cmdOf(b) !== null, isRequest: (b) => cmdOf(b) === 0x7f && !b[9], describe, simulate: () => simulator(limit), libraryItems,
    /** During a complete dump: the word the unit waits for after each message. */
    answer: (raw) => { if (!cur.auto) return null; const c = cmdOf(raw); if (c === 0x71) cur.auto = false; return c === 0x70 ? frame(raw[4] & 15, 0x72) : c === 0x74 ? frame(raw[4] & 15, dataOf(raw) ? 0x72 : 0x73) : null; },
    skipOnSend: (b) => (cmdOf(b) !== null && cmdOf(b) !== 0x78 ? 'message(s) of a dump: open it on the Memory or Sample page and send it from there' : null),
    fullDump: [{ label: 'Everything in memory', entry: 'Memory', seconds: ram[0] * PER_BLOCK, timeout: 3000, quiet: 5000, expect: () => false, bytes: (ctx) => { cur.auto = true; return askMsg(chan(ctx), ALL, SEND); }, accept: (b) => !!openOf(b) || !!dataOf(b), end: (b) => cmdOf(b) === 0x71 }],
    fullDumpPace: 'The unit sends its samples along: about 14 minutes per MB.',
    objects: [voice, bank, sample, effect, memory],
    midiNotes: ['Notes, velocity, pitch bend, modulation wheel, foot controller, after touch. Program change 1-8 chooses the bank while the unit is on its PLAY page.'],
  };
  def._test = { cur, talk: T, simulator: () => simulator(limit), stateOf }; return def;
}
