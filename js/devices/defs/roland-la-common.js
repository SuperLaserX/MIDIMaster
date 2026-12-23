// Roland LA family: MT-32, CM-32L and D-110, one editor (model 16h, 3-byte addresses). Ranges and texts come from the units' own
// OSs, run in an emulator (docs/devices/roland-d110.md, tests/roland-la-*-emu.test.js).
//
// Three levels: a tone (the sound, 246 bytes), a timbre (tone + key shift, bender ...; the MT-32 calls it a patch) and the eight
// parts plus rhythm part. Every part has its own copy of its tone: the temporary tones, which the tone page edits.
//   03 00 00  parts (8 x 16)       03 01 00  rhythm part       03 01 10  rhythm setup, 85 keys x 4
//   04 00 00  temporary tones      05 00 00  timbres, 128 x 8  06 00 00  D-110 patches, 64 x 128
//   08 00 00  internal tones, 64 x 256                         10 00 00  system
// The unit answers and takes all of these; the D-110 keeps 03 01 10, 05, 06, 08 and 10 at power off, the others keep nothing.

import * as FW from './roland-la-fw.js';
import { laTranslator } from './roland-la-translate.js';
import { dt1, rq1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';

export const MODEL = [0x16];
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
export const AT = { parts: A('03 00 00'), rhythmPart: A('03 01 00'), rhythm: A('03 01 10'), tone: A('04 00 00'), timbres: A('05 00 00'), patches: A('06 00 00'), tones: A('08 00 00'), system: A('10 00 00'), store: A('40 00 00') };
export const TONE = 246, TIMBRE = 8, SETUP = 128, KEY0 = 24, KEYS = 85, RHYTHM = KEYS * 4;
const PARTS = [0, 1, 2, 3, 4, 5, 6, 7];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`; // 60 = C4, 0 = C-1: as the D-110 shows them
const two = (n) => String(n).padStart(2, '0');
const three = (n) => String(n).padStart(3, '0');
const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]);
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (l) => Array.from(l, (b) => b.toString(16).padStart(2, '0')).join(' ');

// names: 10 characters of ASCII
export const readText = (d, at, n = 10) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^ -~]/g, ' ').replace(/ +$/, '');
export const writeText = (d, at, s, n = 10) => { for (let i = 0; i < n; i++) { const c = s.charCodeAt(i); d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };

// ------------------------------------------------------------------ the tone: partials at 14 + 58 k
/** Structures 1-13: partial 1, partial 2 (S synthesizer, P PCM), ring modulation, how the pair sounds. */
export const STRUCTURES = [['S', 'S', 0], ['S', 'S', 1], ['P', 'S', 0], ['P', 'S', 1], ['S', 'P', 1], ['P', 'P', 0], ['P', 'P', 1], ['S', 'S', 0, 'stereo'], ['P', 'P', 0, 'stereo'], ['S', 'S', 2], ['P', 'S', 2], ['S', 'P', 2], ['P', 'P', 2]];
const structureText = ([a, b, ring, stereo], i) => `${two(i + 1)} ${ring === 2 ? `${a} x ${b}` : ring ? `${a} + ${a} x ${b}` : `${a} + ${b}`}${stereo ? ' stereo' : ''}`;
export const isPcm = (d, k) => (STRUCTURES[d?.[10 + (k >> 1)]] || STRUCTURES[0])[k & 1] === 'P';
export const partialAt = (k) => 14 + 58 * k;
const BIAS = Array.from({ length: 128 }, (_, v) => { const n = 33 + (v & 63); return `${v < 64 ? '<' : '>'}${noteName(n)}`; });
const T100 = { max: 100 };
const S50 = { max: 100, format: (v) => signed(v - 50), parse: (t) => Number(t) + 50, default: 50 };
const S7 = { max: 14, format: (v) => signed(v - 7), parse: (t) => Number(t) + 7, default: 7 };
// [offset, label, card, display]; labels are the D-10's long names of the same settings
const PARTIAL = [
  [0, 'WG Pitch Coarse', 'Pitch', { max: 96, options: Array.from({ length: 97 }, (_, i) => [i, noteName(i + 24)]), default: 36 }], [1, 'WG Pitch Fine', 'Pitch', S50],
  [2, 'WG Pitch Keyfollow', 'Pitch', { options: list(FW.KEYFOLLOW), default: 11 }], [3, 'WG Bender Switch', 'Pitch', { options: list(['OFF', 'ON']), default: 1 }],
  [4, 'WG Waveform', 'Wave', 'wave'], [5, 'WG PCM Wave', 'Wave', 'pcm'], [6, 'WG Pulse Width', 'Wave', T100], [7, 'WG PW Velocity', 'Wave', S7],
  [8, 'P-ENV Depth', 'P-ENV', { max: 10 }], [9, 'P-ENV Velocity', 'P-ENV', { max: 3 }], [10, 'P-ENV Time Keyfollow', 'P-ENV', { max: 4 }],
  ...[1, 2, 3, 4].map((n) => [10 + n, `P-ENV Time ${n}`, 'P-ENV', T100]),
  [15, 'P-ENV Level 0', 'P-ENV', S50], [16, 'P-ENV Level 1', 'P-ENV', S50], [17, 'P-ENV Level 2', 'P-ENV', S50], [18, 'P-ENV Sustain Level', 'P-ENV', S50], [19, 'P-ENV End Level', 'P-ENV', S50],
  [20, 'LFO Rate', 'LFO', T100], [21, 'LFO Depth', 'LFO', T100], [22, 'WG Modulation', 'LFO', { ...T100, help: 'How much the modulation lever adds to the LFO.' }],
  [23, 'TVF Cutoff Freq', 'TVF', { max: 100, default: 100 }], [24, 'TVF Resonance', 'TVF', { max: 30 }], [25, 'TVF Freq Keyfollow', 'TVF', { options: list(FW.KEYFOLLOW.slice(0, 15)), default: 3 }],
  [26, 'TVF Bias Point', 'TVF', { options: list(BIAS), default: 64, help: 'Below (<) or above (>) this key the cutoff changes by the bias level.' }], [27, 'TVF Bias Level', 'TVF', S7],
  [28, 'TVF ENV Depth', 'TVF ENV', T100], [29, 'TVF ENV Velocity', 'TVF ENV', T100], [30, 'TVF ENV Depth Keyfollow', 'TVF ENV', { max: 4 }], [31, 'TVF ENV Time Keyfollow', 'TVF ENV', { max: 4 }],
  ...[1, 2, 3, 4, 5].map((n) => [31 + n, `TVF ENV Time ${n}`, 'TVF ENV', T100]), ...[1, 2, 3].map((n) => [36 + n, `TVF ENV Level ${n}`, 'TVF ENV', { max: 100, default: 100 }]), [40, 'TVF ENV Sustain Level', 'TVF ENV', { max: 100, default: 100 }],
  [41, 'TVA Level', 'TVA', { max: 100, default: 100 }], [42, 'TVA Velocity', 'TVA', S50],
  [43, 'TVA Bias Point 1', 'TVA', { options: list(BIAS), default: 64 }], [44, 'TVA Bias Level 1', 'TVA', { max: 12, format: (v) => String(v - 12), parse: (t) => Number(t) + 12, default: 12 }],
  [45, 'TVA Bias Point 2', 'TVA', { options: list(BIAS), default: 64 }], [46, 'TVA Bias Level 2', 'TVA', { max: 12, format: (v) => String(v - 12), parse: (t) => Number(t) + 12, default: 12 }],
  [47, 'TVA ENV Time Keyfollow', 'TVA ENV', { max: 4 }], [48, 'TVA ENV Time 1 Velocity', 'TVA ENV', { max: 4 }],
  ...[1, 2, 3, 4, 5].map((n) => [48 + n, `TVA ENV Time ${n}`, 'TVA ENV', T100]), ...[1, 2, 3].map((n) => [53 + n, `TVA ENV Level ${n}`, 'TVA ENV', { max: 100, default: 100 }]), [57, 'TVA ENV Sustain Level', 'TVA ENV', { max: 100, default: 100 }],
];
const SYNTH_ONLY = (off) => off === 4 || off === 6 || off === 7 || (off >= 23 && off <= 40);

export const envelope = (prefix, times, start = 0, bipolar = false) => (ps) => {
  const key = (l) => ps.find((p) => p.label === `${prefix} ${l}`)?.key;
  const t = Array.from({ length: times }, (_, i) => key(`Time ${i + 1}`));
  const l = [...(times === 5 ? ['Level 1', 'Level 2', 'Level 3'] : ['Level 1', 'Level 2']), 'Sustain Level'].map(key);
  if (bipolar) l.push(key('End Level'));
  if ([...t, ...l].some((x) => !x)) return false;
  return { times: t, levels: bipolar ? l : [...l, 0], start: bipolar ? key('Level 0') : start, sustain: times - 2, bipolar };
};
const ENVELOPES = { 'P-ENV': { envelope: envelope('P-ENV', 4, 0, true) }, 'TVF ENV': { envelope: envelope('TVF ENV', 5) }, 'TVA ENV': { envelope: envelope('TVA ENV', 5) } };

// ------------------------------------------------------------------ MIDI helpers
const devOf = (ctx) => ctx?.deviceId ?? 0x10;
const CHUNK = 240;
/** Data as DT1 messages of up to 240 bytes from `at`. */
export const write = (dev, at, data) => { const out = []; for (let i = 0; i < data.length; i += CHUNK) out.push(dt1(MODEL, dev, intToAddr(at + i, 3), Array.from(data.slice(i, i + CHUNK)))); return out; };
const request = (dev, at, n) => rq1(MODEL, dev, intToAddr(at, 3), n);
const read = (api, at, n) => readBlock(api.g.client, MODEL, devOf(api.ctx), intToAddr(at, 3), n, { timeout: 2500, quiet: 800 });
const parse = (raw) => { const p = parseDt1(raw, MODEL, 3); return p?.ok ? p : null; };
const isLa = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0];

/** cfg: see roland-mt32.js, roland-cm32l.js, roland-d110.js */
export function la(cfg) {
  const { model, id, d110 = false } = cfg;
  const own = !!d110; // keeps its memories at power off
  const waveCount = cfg.waves.length;
  const target = { part: 0 }; // the part whose tone and timbre the pages edit
  const toneBase = (p = target.part) => AT.tone + p * TONE;
  const partBase = (p = target.part) => AT.parts + p * 16;
  const words = d110 ? { timbre: 'Timbre', timbres: 'Timbres' } : { timbre: 'Patch', timbres: 'Patches' };
  const GROUPS = ['a', 'b', 'i', 'r'];
  const presetName = (g, i, names) => (g === 2 ? names?.[i] || '' : cfg.names[g][i] ?? '');
  const internal = (ctx) => Array.from({ length: 64 }, (_, i) => ctx?.names?.patch?.get?.(`0:${i}`) || '');
  const toneLabel = (n, ctx) => `${GROUPS[n >> 6]}${two((n & 63) + 1)} ${presetName(n >> 6, n & 63, internal(ctx))}`.trimEnd();
  const rCount = cfg.names[3].length; // rhythm sounds of the unit
  const toneNumbers = [...Array(192).keys(), ...Array.from({ length: rCount }, (_, i) => 192 + i)];
  const toneOptions = (ctx) => toneNumbers.map((n) => [n, toneLabel(n, ctx)]);
  const OUTPUT = d110 ? list(['MIX (0)', 'MIX', '1', '2', '3', '4', '5', '6']) : list(['OFF', 'ON']);
  const outputLabel = d110 ? 'Output Assign' : 'Reverb Switch';
  const PAN = Array.from({ length: 15 }, (_, v) => [v, v < 7 ? `${7 - v}>` : v > 7 ? `<${v - 7}` : '><']);
  const assignTop = 3;

  // -------------------------------------------------------- parameters
  const make = (o) => ({ min: 0, default: 0, ...o, ...(o.options ? { min: o.options[0][0], max: o.options.at(-1)[0] } : {}) });
  const sendBytes = (base, from, n) => (_v, ctx, data) => write(devOf(ctx), base() + from, data.slice(from, from + n));
  const toneParams = [];
  const structure = (off, label) => toneParams.push(make({
    key: off === 10 ? 'structure12' : 'structure34', offset: off, label, group: 'Tone', section: 'common', options: list(STRUCTURES.map(structureText)), relayout: true,
    help: 'S: synthesizer partial, P: PCM partial, x: ring modulation. A PCM partial has no filter.', send: sendBytes(toneBase, off, 1),
  }));
  structure(10, 'Structure 1&2'); structure(11, 'Structure 3&4');
  toneParams.push(make({ key: 'envmode', offset: 13, label: 'ENV Mode', group: 'Tone', section: 'common', options: list(['NORMAL', 'NO SUSTAIN']), help: 'NO SUSTAIN: the envelopes run through while the key is held.', send: sendBytes(toneBase, 13, 1) }));
  for (let k = 0; k < 4; k++) toneParams.push(make({ key: `on${k + 1}`, offset: 12, shift: k, bits: 1, label: `Partial ${k + 1}`, group: 'Partials', section: 'common', options: list(['Muted', 'On']), default: k ? 0 : 1, send: sendBytes(toneBase, 12, 1) }));
  for (let k = 0; k < 4; k++) for (const [off, label, group, show] of PARTIAL) {
    const at = partialAt(k) + off;
    const base = { key: `p${k + 1}_${off}`, offset: at, label, group, section: `p${k + 1}` };
    if (show === 'wave') {
      toneParams.push(make({ ...base, shift: 0, bits: 1, options: list(['SQU', 'SAW']), send: sendBytes(toneBase, at, 1), dynamic: (d) => ({ hidden: isPcm(d, k) }) }));
    } else if (show === 'pcm') {
      toneParams.push(make({
        ...base, offset: at - 1, size: 2, options: list(cfg.waves), get: (d) => ((d[at - 1] >> 1) * 128 + d[at]) % waveCount, set: (d, v) => { d[at - 1] = (d[at - 1] & 1) | ((v >> 7) << 1); d[at] = v & 127; },
        send: sendBytes(toneBase, at - 1, 2), dynamic: (d) => ({ hidden: !isPcm(d, k) }), ...(d110 ? {} : { help: `The ${model} has no names for its waves: the name is a preset sound that plays the wave.` }),
      }));
    } else toneParams.push(make({ ...base, ...show, send: sendBytes(toneBase, at, 1), ...(SYNTH_ONLY(off) ? { dynamic: (d) => ({ hidden: isPcm(d, k) }) } : {}) }));
  }
  const pOf = (section, label) => { const p = toneParams.find((x) => x.section === section && x.label === label); if (!p) throw new Error(`${model}: ${section} ${label}`); return p; };

  /** The first seven bytes of a timbre / part: [offset, label, display]. */
  const timbreFields = (ctxNames) => [
    [0, 'Tone', { size: 2, options: toneOptions(null), get: (d, at) => d[at] * 64 + d[at + 1], set: (d, v, at) => { d[at] = v >> 6; d[at + 1] = v & 63; }, dynamic: ctxNames }],
    [2, 'Key Shift', { max: 48, format: (v) => signed(v - 24), parse: (t) => Number(t) + 24, default: 24 }], [3, 'Fine Tune', { max: 100, format: (v) => signed(v - 50), parse: (t) => Number(t) + 50, default: 50 }],
    [4, 'Bender Range', { max: 24, default: 12 }], [5, 'Assign Mode', { options: list(['1', '2', '3', '4'].slice(0, assignTop + 1)), help: 'What a new note does while the same key still sounds or all partials are in use. 1 POLY 1, 2 POLY 2, 3 POLY 3, 4 POLY 4.' }], [6, outputLabel, { options: OUTPUT, default: 1 }],
  ];
  const fieldParam = (f, at, extra) => {
    const [off, label, o] = f;
    const p = make({ offset: at + off, label, ...o, ...extra });
    if (o.get) { p.get = (d) => o.get(d, at + off); p.set = (d, v) => o.set(d, v, at + off); }
    return p;
  };
  const nameList = (_d, ctx) => ({ options: toneOptions(ctx) });
  const timbreParams = timbreFields(nameList).map((f) => fieldParam(f, 0, { key: `t${f[0]}`, group: words.timbre, section: 'common', send: (_v, ctx, d) => { mirror(ctx, d); return write(devOf(ctx), partBase() + f[0], d.slice(f[0], f[0] + (f[2].size || 1))); } }));
  /** The parts page holds the same bytes: kept equal. */
  function mirror(ctx, d) { const s = ctx?.loaded?.has?.('performance') ? ctx.data.performance : null; if (s) s.set(d.subarray(0, 7), 31 + 12 * target.part); }

  // the parts, as a D-110 patch is stored: name 10, reverb 3, partial reserve 9, channels 9, 8 x 12, rhythm level
  const sysAt = (o) => (o < 10 ? AT.system + 0x17 + o : AT.system + 1 + o - 10);
  const setupParams = [];
  const REVERB = d110 ? list(['1', '2', '3', '4', '5', '6', '7', '8', 'OFF']) : list(['Room', 'Hall', 'Plate', 'Tap delay']);
  const sysParam = (o) => setupParams.push(make({ section: 'common', send: (_v, ctx, d) => write(devOf(ctx), sysAt(o.offset), d.slice(o.offset, o.offset + 1)), ...o }));
  sysParam({ key: 'rtype', offset: 10, label: 'Reverb Type', group: 'Reverb', options: REVERB });
  sysParam({ key: 'rtime', offset: 11, label: 'Reverb Time', group: 'Reverb', max: 7, format: (v) => String(v + 1), parse: (t) => Number(t) - 1, default: 4 });
  sysParam({ key: 'rlevel', offset: 12, label: 'Reverb Level', group: 'Reverb', max: 7, default: 3 });
  const CHANNELS = [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'OFF']];
  for (let p = 0; p < 9; p++) {
    const section = p < 8 ? `part${p}` : 'rhythm';
    const at = 31 + 12 * p;
    const live = (off, n) => (_v, ctx, d) => write(devOf(ctx), p < 8 ? AT.parts + 16 * p + off : AT.rhythmPart + 8, d.slice(p < 8 ? at + off : 127, (p < 8 ? at + off : 127) + n));
    if (p < 8) for (const f of timbreFields(nameList)) setupParams.push(fieldParam(f, at, { key: `part${p}_${f[0]}`, group: 'Sound', section, send: live(f[0], f[2].size || 1) }));
    setupParams.push(make({ key: `part${p}_8`, offset: p < 8 ? at + 8 : 127, label: 'Output Level', group: 'Part', section, max: 100, default: 100, send: live(8, 1) }));
    if (p < 8) {
      setupParams.push(make({ key: `part${p}_9`, offset: at + 9, label: 'Pan', group: 'Part', section, options: PAN, default: 7, send: live(9, 1) }));
      if (cfg.keyRange) for (const [o, l, v] of [[10, 'Key Range Low', 0], [11, 'Key Range High', 127]]) setupParams.push(make({ key: `part${p}_${o}`, offset: at + o, label: l, group: 'Part', section, options: Array.from({ length: 128 }, (_, n) => [n, noteName(n)]), default: v, send: live(o, 1) }));
    }
    setupParams.push(make({ key: `chan${p}`, offset: 22 + p, label: 'MIDI Channel', group: 'Part', section, options: CHANNELS, default: p < 8 ? p + 1 : 9, send: (_v, ctx, d) => write(devOf(ctx), sysAt(22 + p), d.slice(22 + p, 23 + p)) }));
    setupParams.push(make({
      key: `reserve${p}`, offset: 13 + p, label: 'Partial Reserve', group: 'Part', section, max: 32, default: [4, 4, 4, 4, 4, 4, 4, 0, 4][p], help: 'Partials (voices) kept free for this part. The nine reserves add up to 32 at most.',
      dynamic: (d) => ({ max: 32 - d.subarray(13, 22).reduce((a, b) => a + b, 0) + d[13 + p] }),
      send: (_v, ctx, d) => write(devOf(ctx), sysAt(13), d.slice(13, 22)), // the unit takes all nine together only
    }));
  }

  const rhythmParams = [];
  const rhythmTone = (n, ctx) => (n < 64 ? toneLabel(128 + n, ctx) : n === 127 ? 'OFF' : toneLabel(128 + n, ctx));
  const rhythmNumbers = [...Array.from({ length: 64 + rCount }, (_, i) => i).filter((n) => n !== 127), 127];
  for (let i = 0; i < KEYS; i++) {
    const o = i * 4, section = `k${KEY0 + i}`;
    const live = (off) => (_v, ctx, d) => write(devOf(ctx), AT.rhythm + o + off, d.slice(o + off, o + off + 1));
    rhythmParams.push(make({ key: `k${i}_0`, offset: o, label: 'Tone', group: 'Key', section, options: rhythmNumbers.map((n) => [n, rhythmTone(n)]), default: 127, dynamic: (_d, ctx) => ({ options: rhythmNumbers.map((n) => [n, rhythmTone(n, ctx)]) }), send: live(0) }));
    rhythmParams.push(make({ key: `k${i}_1`, offset: o + 1, label: 'Output Level', group: 'Key', section, max: 100, default: 100, send: live(1) }));
    rhythmParams.push(make({ key: `k${i}_2`, offset: o + 2, label: 'Pan', group: 'Key', section, options: PAN, default: 7, send: live(2) }));
    rhythmParams.push(make({ key: `k${i}_3`, offset: o + 3, label: outputLabel, group: 'Key', section, options: OUTPUT, default: 1, send: live(3) }));
  }

  const systemParams = [make({ key: 'tune', offset: 0, label: 'Master Tune', group: 'System', section: 'common', options: FW.TUNE.map((t, i) => [i, `${t} Hz`]), default: 64, control: 'list', send: (_v, ctx, d) => write(devOf(ctx), AT.system, d.slice(0, 1)) })];
  if (!d110) systemParams.push(make({ key: 'volume', offset: 1, label: 'Master Volume', group: 'System', section: 'common', max: 100, default: 100, send: (_v, ctx, d) => write(devOf(ctx), AT.system + 0x16, d.slice(1, 2)) }));

  // -------------------------------------------------------- whole objects
  const blank = (size, params) => { const d = new Uint8Array(size); for (const p of params) writeParam(d, p, p.default ?? p.min ?? 0); return d; };
  const initTone = () => writeText(blank(TONE, toneParams), 0, 'Init Tone');
  const initTimbre = () => blank(TIMBRE, timbreParams);
  const initSetup = () => { const d = blank(SETUP, setupParams); return writeText(d, 0, d110 ? 'Init Patch' : ''); };
  const initRhythm = () => blank(RHYTHM, rhythmParams);
  const initSystem = () => blank(systemParams.length, systemParams);
  /** The highest value each byte of a tone may hold; P-ENV velocity above 3 is 0 on an MT-32. */
  const top = new Uint8Array(TONE).fill(127); top[10] = top[11] = 12; top[12] = 15; top[13] = 1;
  for (let k = 0; k < 4; k++) for (const [off, , , o] of PARTIAL) top[partialAt(k) + off] = o === 'pcm' ? 127 : o === 'wave' ? (waveCount > 128 ? 3 : 1) : o.options ? o.options.length - 1 : o.max;
  const cleanTone = (d) => Uint8Array.from(d.subarray(0, TONE), (v, i) => (i > 13 && (i - 14) % 58 === 9 && v > 3 ? 0 : i > 13 && (i - 14) % 58 === 4 && waveCount <= 128 ? v & 1 : Math.min(v, top[i])));
  const cleanBy = (params, size, keep = 0) => (d) => { const out = new Uint8Array(size); out.set(d.subarray(0, keep)); for (const p of params) writeParam(out, p, readParam(d, p)); return out; };
  const cleanSetup = cleanBy(setupParams, SETUP, 10);
  const cleanRhythm = cleanBy(rhythmParams, RHYTHM);

  const writeTone = (ctx, d, at = toneBase()) => write(devOf(ctx), at, cleanTone(d));
  const writeSetup = (ctx, d) => {
    const dev = devOf(ctx);
    const s = [...write(dev, AT.system + 1, d.slice(10, 31))];
    if (d110) s.push(...write(dev, AT.system + 0x17, d.slice(0, 10)));
    for (const p of PARTS) s.push(...write(dev, AT.parts + p * 16, d.slice(31 + 12 * p, 31 + 12 * p + (cfg.keyRange ? 12 : 10))));
    s.push(...write(dev, AT.rhythmPart + 8, d.slice(127, 128)));
    return s;
  };
  const setupFrom = (get) => { const d = new Uint8Array(SETUP); for (let o = 0; o < 31; o++) d[o] = o < 10 && !d110 ? 32 : get(sysAt(o)) ?? 0; for (const p of PARTS) for (let i = 0; i < 12; i++) d[31 + 12 * p + i] = get(AT.parts + p * 16 + i) ?? 0; d[127] = get(AT.rhythmPart + 8) ?? 0; if (!cfg.keyRange) for (const p of PARTS) d[31 + 12 * p + 11] = 0; return d; };
  const readSetup = async (api) => {
    const sys = await read(api, AT.system, d110 ? 33 : 23);
    const parts = await read(api, AT.parts, 144);
    return setupFrom((a) => (a >= AT.system ? sys[a - AT.system] : parts[a - AT.parts]));
  };
  const writeRhythm = (ctx, d) => write(devOf(ctx), AT.rhythm, cleanRhythm(d));
  const writeSystem = (ctx, d) => [...write(devOf(ctx), AT.system, d.slice(0, 1)), ...(d110 ? [] : write(devOf(ctx), AT.system + 0x16, d.slice(1, 2)))];

  // -------------------------------------------------------- memories
  const partTone = (ctx, n) => write(devOf(ctx), partBase(), [n >> 6, n & 63]);
  const selectTone = async (api, n) => {
    api.send(partTone(api.ctx, n));
    for (const [key, at] of [['timbre', 0], ['performance', 31 + 12 * target.part]]) { const d = api.ctx?.loaded?.has?.(key) ? api.ctx.data[key] : null; if (d) { d[at] = n >> 6; d[at + 1] = n & 63; } }
    await sleep(api.g?.demo ? 0 : 60);
  };
  const TONE_BANKS = [[0, 'Internal'], [1, 'Preset a'], [2, 'Preset b'], [3, 'Rhythm sounds']];
  const groupOf = (bank) => [2, 0, 1, 3][bank];
  const targetPicker = { label: 'Edit', title: 'The part whose tone and timbre you edit', options: () => PARTS.map((p) => [String(p), `Part ${p + 1}`]), value: () => String(target.part), set: (v) => { target.part = Number(v); } };
  const toneNote = `Each part plays its own copy of a tone; you edit the copy of the part chosen under Edit. ${own ? 'Store keeps it as an internal tone.' : `Store keeps it as an internal tone until the ${model} is switched off.`}`;
  const toneSlots = {
    label: 'Tones', banks: TONE_BANKS, count: (b) => (b === 3 ? rCount : 64), slotLabel: (b, i) => `${GROUPS[groupOf(b)]}${two(i + 1)}`, name: (d) => readText(d, 0),
    names: (b) => (b ? cfg.names[groupOf(b)] : null),
    recall: (b, i, ctx) => partTone(ctx, groupOf(b) * 64 + i),
    play: (api, b, i) => selectTone(api, groupOf(b) * 64 + i),
    fetch: async (api, b, i) => { await selectTone(api, groupOf(b) * 64 + i); return cleanTone(b ? await read(api, toneBase(), TONE) : await read(api, AT.tones + i * 256, TONE)); },
    fetchName: async (api, _b, i) => readText(await read(api, AT.tones + i * 256, 10), 0),
    store: (_b, i, ctx, d) => write(devOf(ctx), AT.tones + i * 256, cleanTone(d)),
    writable: (b) => b === 0, autoNames: [0],
    note: (b) => `Play and Edit put the tone on part ${target.part + 1}.${b ? '' : own ? '' : ` Internal tones are lost when the ${model} is switched off.`}`,
  };
  const timbreName = (d, ctx) => toneLabel(d[0] * 64 + d[1], ctx);
  const timbreSlots = {
    label: words.timbres, banks: [[0, words.timbres]], count: 128, slotLabel: (_b, i) => (d110 ? `${i < 64 ? 'A' : 'B'}${((i & 63) >> 3) + 1}${(i & 7) + 1}` : `${GROUPS[i >> 6].toUpperCase()}${((i & 63) >> 3) + 1}${(i & 7) + 1}`),
    name: (d) => timbreName(d),
    recall: () => null,
    play: async (api, _b, i) => { const d = await read(api, AT.timbres + i * TIMBRE, TIMBRE); api.send(write(devOf(api.ctx), partBase(), d.slice(0, 7))); mirror(api.ctx, d); },
    fetch: async (api, _b, i) => { const d = await read(api, AT.timbres + i * TIMBRE, TIMBRE); api.send(write(devOf(api.ctx), partBase(), d.slice(0, 7))); mirror(api.ctx, d); d[7] = 0; return d; },
    scanBank: async (api, _b, onName) => { const d = await read(api, AT.timbres, 1024); for (let i = 0; i < 128; i++) onName(i, timbreName(d.subarray(i * TIMBRE), api.ctx)); },
    store: (_b, i, ctx, d) => write(devOf(ctx), AT.timbres + i * TIMBRE, [...d.slice(0, 7), 0]),
    writable: () => true, autoNames: [0],
    note: () => `Program change 1-128 on a part's channel selects these. Play and Edit put one on part ${target.part + 1}.${own ? '' : ` Changes are lost when the ${model} is switched off.`}`,
  };
  const patchSlots = {
    label: 'Patches', banks: [[0, 'Internal']], count: 64, slotLabel: (_b, i) => `I-${(i >> 3) + 1}${(i & 7) + 1}`, name: (d) => readText(d, 0),
    recall: () => null,
    play: async (api, _b, i) => { api.send(writeSetup(api.ctx, cleanSetup(await read(api, AT.patches + i * SETUP, SETUP)))); },
    fetch: async (api, _b, i) => { const d = cleanSetup(await read(api, AT.patches + i * SETUP, SETUP)); api.send(writeSetup(api.ctx, d)); return d; },
    fetchName: async (api, _b, i) => readText(await read(api, AT.patches + i * SETUP, 10), 0),
    store: (_b, i, ctx, d) => write(devOf(ctx), AT.patches + i * SETUP, cleanSetup(d)),
    writable: () => true, autoNames: [0],
    note: () => 'Play and Edit send the whole patch to the temporary patch. The number on the display does not change.',
  };

  // -------------------------------------------------------- SysEx in: the bytes of all messages by address
  const imageOf = (msgs) => { const m = new Map(); for (const raw of msgs) { const p = parse(raw); if (!p) continue; const a = addrToInt(p.addr); p.data.forEach((v, i) => m.set(a + i, v)); } return m; };
  const block = (img, at, n) => { const d = new Uint8Array(n); for (let i = 0; i < n; i++) { const v = img.get(at + i); if (v === undefined) return null; d[i] = v; } return d; };
  const toneBlock = (img, at) => block(img, at, TONE);
  function setupBlock(img) { return PARTS.every((p) => block(img, AT.parts + p * 16, 10)) && block(img, AT.system + 1, 21) ? cleanSetup(setupFrom((a) => img.get(a))) : null; }
  const sources = {
    patch: (img) => { for (const p of PARTS) { const d = toneBlock(img, AT.tone + p * TONE); if (d) return cleanTone(d); } for (let i = 0; i < 64; i++) { const d = toneBlock(img, AT.tones + i * 256); if (d) return cleanTone(d); } return null; },
    performance: (img) => { const d = setupBlock(img); if (d || !d110) return d; for (let i = 0; i < 64; i++) { const x = block(img, AT.patches + i * SETUP, SETUP); if (x) return cleanSetup(x); } return null; },
    rhythm: (img) => { const d = block(img, AT.rhythm, RHYTHM); return d && cleanRhythm(d); },
    system: (img) => { const a = block(img, AT.system, 1); const v = d110 ? new Uint8Array(0) : block(img, AT.system + 0x16, 1); return a && v ? Uint8Array.from([...a, ...v]) : null; },
    timbre: (img) => { for (let i = 0; i < 128; i++) { const d = block(img, AT.timbres + i * TIMBRE, TIMBRE); if (d) return d; } return null; },
  };
  const fromSyx = (key) => (msgs) => sources[key](imageOf(msgs));
  /** A live change on the unit's panel is not sent; a DT1 from another source updates the object it falls in. */
  const receiver = (spans) => (raw, data, ctx) => {
    const p = parse(raw); if (!p) return null;
    const a = addrToInt(p.addr); let hit = false; const out = Uint8Array.from(data);
    for (const [at, n, off] of spans(ctx)) p.data.forEach((v, i) => { const k = a + i - at; if (k >= 0 && k < n) { out[off + k] = v; hit = true; } });
    return hit ? out : null;
  };

  const bankItem = (key, label, object, name, msgs) => ({ key, label, object, name, msgs });
  /** A dump as its objects: every tone, patch, the rhythm setup; blank internal tones are left out. */
  function libraryItems(msgs) {
    const img = imageOf(msgs);
    const dev = msgs.map(parse).find(Boolean)?.dev ?? 0x10;
    const items = [];
    const used = new Set();
    const take = (at, n) => { for (let i = 0; i < n; i++) used.add(at + i); };
    const s = sources.system(img);
    if (s) { items.push(bankItem('sys', 'System', 'system', '', writeSystem({ deviceId: dev }, s))); take(AT.system, 1); if (!d110) take(AT.system + 0x16, 1); }
    const setup = setupBlock(img);
    if (setup) { items.push(bankItem('setup', d110 ? 'Temporary patch' : 'Parts', 'performance', d110 ? readText(setup, 0) : '', writeSetup({ deviceId: dev }, setup))); take(AT.parts, 144); take(AT.system + 1, 32); }
    for (const p of PARTS) { const at = AT.tone + p * TONE, d = toneBlock(img, at); if (d) { items.push(bankItem(`tt${p}`, `Tone of part ${p + 1}`, 'patch', readText(d, 0), write(dev, at, d))); take(at, TONE); } }
    for (let i = 0; i < 64; i++) {
      const at = AT.tones + i * 256, d = toneBlock(img, at); if (!d) continue;
      take(at, 256);
      if (readText(d, 0).trim() || !d.every((v) => v === 0 || v === 32 || v === 127)) items.push(bankItem(`i${i}`, `Internal tone i${two(i + 1)}`, 'patch', readText(d, 0), write(dev, at, d)));
    }
    if (d110) for (let i = 0; i < 64; i++) { const at = AT.patches + i * SETUP, d = block(img, at, SETUP); if (d) { items.push(bankItem(`p${i}`, `Patch ${patchSlots.slotLabel(0, i)}`, 'performance', readText(d, 0), write(dev, at, d))); take(at, SETUP); } }
    const t = [...img.keys()].filter((a) => a >= AT.timbres && a < AT.timbres + 1024).sort((x, y) => x - y);
    if (t.length) { items.push(bankItem('timbres', `${words.timbre} memory`, null, '', write(dev, t[0], t.map((a) => img.get(a))))); take(AT.timbres, 1024); }
    const r = block(img, AT.rhythm, RHYTHM);
    if (r) { items.push(bankItem('rhythm', 'Rhythm setup', 'rhythm', '', write(dev, AT.rhythm, r))); take(AT.rhythm, RHYTHM); }
    const rest = msgs.filter((m) => { const p = parse(m); return !p || p.data.some((_, i) => !used.has(addrToInt(p.addr) + i)); });
    if (rest.length) items.push(bankItem('other', `Other ${model} messages`, null, '', rest));
    return items;
  }

  function describe(raw) {
    if (!isLa(raw)) return null;
    const p = parseDt1(raw, MODEL, 3);
    const where = (a) => (a >= AT.store ? 'command' : a >= AT.system ? 'system' : a >= AT.tones ? `internal tone ${two(((a - AT.tones) >> 8) + 1)}` : a >= AT.patches ? 'patch memory' : a >= AT.timbres ? `${words.timbre.toLowerCase()} memory` : a >= AT.tone ? `tone of part ${Math.min(8, Math.floor((a - AT.tone) / TONE) + 1)}` : a >= AT.rhythm ? 'rhythm setup' : 'parts');
    if (p) return `${model} DT1 ${hex(p.addr)} ${where(addrToInt(p.addr))} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}`;
    if (raw[4] === 0x11) return `${model} RQ1 ${hex(raw.slice(5, 8))} ${where(addrToInt(Array.from(raw.slice(5, 8))))} size ${addrToInt(Array.from(raw.slice(8, 11)))}`;
    return null;
  }

  // -------------------------------------------------------- requests
  const whole = (at, size) => (got) => got.reduce((n, m) => { const p = parse(m); const a = p ? addrToInt(p.addr) : -1; return n + (a >= at && a < at + size ? p.data.length : 0); }, 0) >= size;
  const requestOf = (label, at, size) => ({ label, bytes: (ctx) => request(devOf(ctx), at, size), expect: whole(at, size), accept: (m) => { const p = parse(m); const a = p ? addrToInt(p.addr) : -1; return a >= at && a < at + size; }, quiet: 1000, timeout: 3000 });
  const requests = [
    requestOf('System', AT.system, d110 ? 33 : 23), requestOf('Internal tones', AT.tones, 64 * 256), requestOf(`${words.timbre} memory`, AT.timbres, 1024),
    ...(d110 ? [requestOf('Patch memory', AT.patches, 64 * SETUP)] : []), requestOf('Rhythm setup', AT.rhythm, RHYTHM), requestOf(d110 ? 'Temporary patch (parts)' : 'Parts', AT.parts, 144), requestOf('Tones of the parts', AT.tone, 8 * TONE),
  ];

  const TR = laTranslator({ cfg, toneParams, pOf, initTone, cleanTone, cleanSetup, cleanRhythm, rhythmParams, setupParams, toneLabel, readText, writeText, STRUCTURES, isPcm, partialAt, PARTS, KEY0, KEYS });
  const nameField = (at, what) => ({ length: 10, help: 'Up to 10 characters: letters, digits, signs and space', get: (d) => readText(d, at), set: (d, s) => writeText(d, at, s), send: (d, ctx) => write(devOf(ctx), what(), d.slice(at, at + 10)) });
  const sendAll = (build, title) => ({ label: `Send to the ${model}`, title, build });
  const partSections = [{ key: 'common', label: 'Reverb' }, ...PARTS.map((p) => ({ key: `part${p}`, label: `Part ${p + 1}` })), { key: 'rhythm', label: 'Rhythm part' }];

  const def = {
    coverage: cfg.coverage,
    unitSetup: cfg.unitSetup,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    identity: false, // no identity reply
    ...(cfg.deviceId === false ? { deviceId: false } : {}),
    minGap: 40,
    speedTest: { target: { object: 'patch', label: 'Tone of the part' } },
    deviceIds: cfg.deviceIds || [],
    describe,
    recognise: (raw) => !!parse(raw),
    prefer: (msgs) => cfg.prefer(imageOf(msgs)),
    isOwn: isLa,
    isRequest: (raw) => isLa(raw) && raw[4] === 0x11,
    libraryItems,
    requests, fullDump: requests.map((r) => r.label),
    objects: [
      {
        key: 'patch', page: 'Tone', icon: '◆', label: 'Tone', size: TONE, autoLoad: true, init: initTone, params: toneParams,
        fetch: async (api) => cleanTone(await read(api, toneBase(), TONE)), receive: receiver(() => [[toneBase(), TONE, 0]]),
        sections: [{ key: 'common', label: 'Common' }, ...[1, 2, 3, 4].map((k) => ({ key: `p${k}`, label: `Partial ${k}` }))], cols: 3, groupInfo: ENVELOPES,
        name: (d) => readText(d, 0), setName: (d, s) => writeText(d, 0, s), nameField: nameField(0, () => toneBase()),
        toCommon: TR.toneToCommon, fromCommon: TR.toneFromCommon, target: targetPicker, note: toneNote,
        actions: [{ label: 'Init', title: 'Start from a plain tone (not sent until you change something or press Send)', run: (api) => { api.setData(initTone()); } }],
        generator: { shorter: 'time' },
        sendAll: sendAll((d, ctx) => writeTone(ctx, d), 'Send the whole tone to the part (not stored)'),
        toSyx: (d, ctx) => writeTone(ctx, d, AT.tone).flat(), fromSyx: fromSyx('patch'), slots: toneSlots,
      },
      {
        key: 'timbre', page: words.timbre, icon: '◇', label: words.timbre, size: TIMBRE, mainlib: false, init: initTimbre, params: timbreParams, autoLoad: true,
        fetch: async (api) => { const d = await read(api, partBase(), TIMBRE); d[7] = 0; return d; }, receive: receiver(() => [[partBase(), 7, 0]]), cols: 3, target: targetPicker,
        note: `A ${words.timbre.toLowerCase()} is a tone with its pitch, bender and ${d110 ? 'output' : 'reverb'} settings. You edit the one of the part chosen under Edit.`,
        sendAll: sendAll((d, ctx) => write(devOf(ctx), partBase(), d.slice(0, 7)), 'Send it to the part (not stored)'),
        toSyx: (d, ctx) => write(devOf(ctx), AT.timbres, d).flat(), fromSyx: fromSyx('timbre'), slots: timbreSlots,
      },
      {
        key: 'performance', page: d110 ? 'Patch' : 'Parts', icon: '▦', label: d110 ? 'Patch' : 'Parts', size: SETUP, autoLoad: true, init: initSetup, params: setupParams, fetch: readSetup,
        receive: receiver(() => [[AT.system + 1, 21, 10], ...(d110 ? [[AT.system + 0x17, 10, 0]] : []), ...PARTS.map((p) => [AT.parts + p * 16, cfg.keyRange ? 12 : 10, 31 + 12 * p]), [AT.rhythmPart + 8, 1, 127]]),
        sections: partSections, sectionLabel: 'Part', cols: 3,
        multi: {
          page: 'MIDI channels', label: 'Parts', count: 9, section: (i) => (i < 8 ? `part${i}` : 'rhythm'), partLabel: (i) => (i < 8 ? `Part ${i + 1}` : 'Rhythm part'),
          columns: [{ label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Level', params: ['Output Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reserve', params: ['Partial Reserve'] }],
          on: (i, d) => d[22 + i] < 16, channels: CHANNELS.slice(0, 16),
          note: `A program change on a part's channel selects one of the 128 ${words.timbres.toLowerCase()}.`,
        },
        ...(d110 ? { name: (d) => readText(d, 0), setName: (d, s) => writeText(d, 0, s), nameField: nameField(0, () => AT.system + 0x17), slots: patchSlots } : {}),
        toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon,
        note: `The eight parts and the rhythm part as they play now. Choosing a tone here replaces the edited tone of that part.${d110 ? ' Store keeps the patch.' : ''}`,
        sendAll: sendAll((d, ctx) => writeSetup(ctx, d), 'Send reverb, channels and all parts (not stored)'),
        toSyx: (d, ctx) => writeSetup(ctx, d).flat(), fromSyx: fromSyx('performance'),
      },
      {
        key: 'rhythm', page: 'Rhythm setup', icon: '▤', label: 'Rhythm setup', size: RHYTHM, init: initRhythm, params: rhythmParams, fetch: async (api) => cleanRhythm(await read(api, AT.rhythm, RHYTHM)), receive: receiver(() => [[AT.rhythm, RHYTHM, 0]]),
        sections: Array.from({ length: KEYS }, (_, i) => ({ key: `k${KEY0 + i}`, label: `${noteName(KEY0 + i)} (${KEY0 + i})` })), sectionLabel: 'Key', cols: 4, maxTabs: 0,
        toCommon: TR.rhythmToCommon, fromCommon: TR.rhythmFromCommon,
        note: own ? 'The tone each key of the rhythm part plays. There is one setup; changes are kept.' : `The tone each key of the rhythm part plays. Changes are lost when the ${model} is switched off.`,
        sendAll: sendAll((d, ctx) => writeRhythm(ctx, d), `Replaces the rhythm setup of the ${model}`), toSyx: (d, ctx) => writeRhythm(ctx, d).flat(), fromSyx: fromSyx('rhythm'),
      },
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', size: systemParams.length, autoLoad: true, init: initSystem, params: systemParams, cols: 3,
        fetch: async (api) => { const a = await read(api, AT.system, 23); return d110 ? a.slice(0, 1) : Uint8Array.from([a[0], a[0x16]]); },
        receive: receiver(() => [[AT.system, 1, 0], ...(d110 ? [] : [[AT.system + 0x16, 1, 1]])]), note: cfg.systemNote,
        actions: [{ label: 'Show a text', title: `Show up to ${cfg.lcd} characters on the unit's display`, run: async (api) => { const r = await api.form('Show a text', [{ key: 'text', label: 'Text', type: 'text', value: '' }], 'Send', `Up to ${cfg.lcd} characters. ${d110 ? 'EXIT on the D-110 clears it.' : 'It stays until the display changes.'}`); if (r) api.send(display(api.ctx, r.text)); } }].slice(cfg.lcd ? 0 : 1),
        sendAll: sendAll((d, ctx) => writeSystem(ctx, d), 'Send the system settings'), toSyx: (d, ctx) => writeSystem(ctx, d).flat(), fromSyx: fromSyx('system'),
      },
    ],
    simulate: () => simulator(),
  };
  const display = (ctx, text) => dt1(MODEL, devOf(ctx), [0x20, 0, 0], Array.from(writeText(new Uint8Array(cfg.lcd || 0), 0, String(text ?? ''), cfg.lcd)));

  // -------------------------------------------------------- demo unit
  function simulator() {
    const mem = new Map();
    const put = (at, d) => d.forEach((v, i) => mem.set(at + i, v));
    const get = (at, n) => Uint8Array.from({ length: n }, (_, i) => mem.get(at + i) ?? 0);
    const demoTone = (name, g = 0, i = 0) => { const d = initTone(); writeText(d, 0, name); d[partialAt(0) + 4] = i & 1; d[partialAt(0) + 23] = 40 + ((i * 7 + g * 13) % 60); d[partialAt(0) + 49] = (i * 5) % 40; d[partialAt(0) + 53] = 20 + (i % 30); return d; };
    const tone = (g, i) => (g === 2 ? get(AT.tones + i * 256, TONE) : demoTone(cfg.names[g][i] ?? 'OFF', g, i));
    for (let i = 0; i < 64; i++) put(AT.tones + i * 256, [...demoTone(i < 8 ? `Demo ${i + 1}` : '', 2, i), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < 128; i++) put(AT.timbres + i * 8, [i >> 6, i & 63, 24, 50, 12, 0, 1, 0]);
    const setup = initSetup();
    if (d110) writeText(setup, 0, 'Demo Patch');
    PARTS.forEach((p) => { setup[31 + 12 * p] = p & 1; setup[32 + 12 * p] = p * 7; });
    const loadPart = (p) => put(AT.tone + p * TONE, tone(mem.get(AT.parts + p * 16) ?? 0, mem.get(AT.parts + p * 16 + 1) ?? 0));
    put(AT.system, new Uint8Array(33)); mem.set(AT.system, 64); if (!d110) mem.set(AT.system + 0x16, 100);
    for (let a = AT.parts; a < AT.rhythm; a++) mem.set(a, 0);
    if (d110) for (let i = 0; i < 64; i++) put(AT.patches + i * SETUP, writeText(Uint8Array.from(setup), 0, `Demo ${two(i + 1)}`));
    const rhythm = initRhythm(); for (let i = 12; i < 12 + Math.min(40, rCount); i++) rhythm[i * 4] = 64 + i - 12;
    put(AT.rhythm, rhythm);
    const apply = (raw) => {
      const p = parse(raw); if (!p) return;
      const a = addrToInt(p.addr);
      p.data.forEach((v, i) => { if (mem.has(a + i)) mem.set(a + i, v); });
      for (const q of PARTS) if (a <= AT.parts + q * 16 + 1 && a + p.data.length > AT.parts + q * 16) loadPart(q);
    };
    writeSetup({ deviceId: 0x10 }, setup).forEach(apply);
    PARTS.forEach(loadPart);
    return {
      mem,
      handle(b) {
        if ((b[0] & 0xf0) === 0xc0) { for (const p of PARTS) if (mem.get(AT.system + 0x0d + p) === (b[0] & 15)) { put(AT.parts + p * 16, get(AT.timbres + b[1] * 8, 7)); loadPart(p); } return []; }
        if (!isLa(b)) return b[0] === 0xf0 ? [] : null;
        if (b[4] === 0x12) { apply(b); return []; }
        if (b[4] !== 0x11) return [];
        const at = addrToInt(Array.from(b.slice(5, 8))), size = addrToInt(Array.from(b.slice(8, 11)));
        if (!mem.has(at)) return [];
        const out = [];
        for (let i = 0; i < size && mem.has(at + i); i += 256) { let n = 0; while (n < 256 && i + n < size && mem.has(at + i + n)) n++; out.push(dt1(MODEL, b[2], intToAddr(at + i, 3), Array.from(get(at + i, n)))); }
        return out;
      },
    };
  }
  def._test = { target, toneParams, setupParams, rhythmParams, systemParams, timbreParams, initTone, initSetup, initRhythm, cleanTone, cleanSetup, cleanRhythm, writeTone, writeSetup, writeRhythm, TR, pOf, imageOf, top };
  return def;
}
