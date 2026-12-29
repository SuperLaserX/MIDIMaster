// Roland LA family: MT-32, CM-32L, D-110, D-10 and GR-50, one editor (model 16h, 3-byte addresses). Ranges and texts come from the units' own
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
const readBytes = (api, at, n) => readBlock(api.g.client, MODEL, devOf(api.ctx), intToAddr(at, 3), n, { timeout: 2500, quiet: 800 });
const parse = (raw) => { const p = parseDt1(raw, MODEL, 3); return p?.ok ? p : null; };
const isLa = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0];

/** cfg: see roland-mt32.js, roland-cm32l.js, roland-d110.js, roland-d10.js, roland-gr50.js. cfg.extend: what a unit has beyond the
 *  others. cfg.places: the names of the temporary tones where they are not those of eight parts (GR-50); the unit then has its own
 *  parts and system (ext.objects) and loads tones itself (ext.selectTone, ext.toneChanged). cfg.rhythmFirst: tone group 2 is r, 3 is i.
 *  cfg.power: the unit never sends (MT-100); what it holds at power on: {tune, parts: [[tone, pan]], rhythm: [[key, sound, pan]]},
 *  and where they differ (RA-50): parts with [tone, pan, level, bender range], system (reverb and reserves), rhythmLevel, emptyKey (the four bytes of a key without a sound); program(channel, set):
 *  what else a program change sets (set(part, offset, value)).
 *  Everything the editor sends is followed in a copy of the unit's memory (`simulator`), and the pages read that. */
export function la(cfg) {
  const { model, id, d110 = false, d10 = false } = cfg;
  const places = cfg.places ?? null;
  const big = d110 || d10 || !!places; // named waves, banks A and B, a memory that stays
  const keys = cfg.keys ?? KEYS, rhythmBytes = keys * 4; // the MT-32's rhythm setup ends at key 87
  // A unit that never sends: its memory as known here, per connection (ctx.data).
  const blind = !!cfg.power, copies = new WeakMap(), following = new WeakMap(), held = { ctx: null };
  const copyOf = (ctx) => { if (!blind || !ctx?.data) return null; if (!copies.has(ctx.data)) copies.set(ctx.data, simulator()); return copies.get(ctx.data); };
  const sentAll = async (api) => { while (api.g?.client?.pending) await sleep(4); };
  /** False while a part plays a preset tone, whose settings nobody can ask for. */
  const toneKnown = (ctx, part = target.part) => copyOf(ctx)?.known(part) ?? true;
  // The D-10's OS 1.02 gives the second message of a long answer a wrong address. cfg.readHint(address): why no answer may have come.
  const read = blind ? async (api, at, n) => { await sentAll(api); return copyOf(api.ctx).get(at, n); } : !d10 ? readBytes : async (api, at, n) => {
    const out = new Uint8Array(n);
    try { for (let i = 0; i < n; i += 256) out.set(await readBytes(api, at + i, Math.min(256, n - i)), i); } catch (err) {
      const hint = cfg.readHint?.(at);
      throw hint ? new Error(`${err.message} ${hint}`) : err;
    }
    return out;
  };
  const own = big; // keeps its memories at power off
  const waveCount = cfg.waves.length;
  const target = { part: 0 }; // the part whose tone and timbre the pages edit
  const timbreTarget = places ? { part: 0 } : target;
  const toneBase = (p = target.part) => AT.tone + p * TONE;
  const partBase = (p = timbreTarget.part) => AT.parts + p * 16;
  const words = big ? { timbre: 'Timbre', timbres: 'Timbres' } : { timbre: 'Patch', timbres: 'Patches' };
  const iG = cfg.rhythmFirst ? 3 : 2, rG = 5 - iG; // the numbers of the internal and the rhythm group
  const GROUPS = cfg.rhythmFirst ? ['a', 'b', 'r', 'i'] : ['a', 'b', 'i', 'r'];
  const presetName = (g, i, names) => (g === iG ? names?.[i] || '' : cfg.names[g][i] ?? '');
  const internal = (ctx) => Array.from({ length: 64 }, (_, i) => ctx?.names?.patch?.get?.(`0:${i}`) || '');
  const toneLabel = (n, ctx) => `${GROUPS[n >> 6]}${two((n & 63) + 1)} ${presetName(n >> 6, n & 63, internal(ctx))}`.trimEnd();
  const rCount = cfg.names[rG].length; // rhythm sounds of the unit
  const toneNumbers = [...Array(256).keys()].filter((n) => n >> 6 !== rG || (n & 63) < rCount);
  const toneOptions = (ctx) => toneNumbers.map((n) => [n, toneLabel(n, ctx)]);
  const OUTPUT = d110 ? list(['MIX (0)', 'MIX', '1', '2', '3', '4', '5', '6']) : list(['OFF', 'ON']);
  const reverb = cfg.reverb !== false; // the D-5 has none: those bytes stay 0
  const outputLabel = d110 ? 'Output Assign' : 'Reverb Switch';
  const PAN = Array.from({ length: 15 }, (_, v) => [v, v < 7 ? `${7 - v}>` : v > 7 ? `<${v - 7}` : '><']);

  // -------------------------------------------------------- parameters
  const make = (o) => ({ min: 0, default: 0, ...o, ...(o.options ? { min: o.options[0][0], max: o.options.at(-1)[0] } : {}) });
  // over a preset tone that cannot be read, the first change sends the whole page
  const sendBytes = (base, from, n) => (_v, ctx, data) => (toneKnown(ctx) ? write(devOf(ctx), base() + from, data.slice(from, from + n)) : writeTone(ctx, data));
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
        send: sendBytes(toneBase, at - 1, 2), dynamic: (d) => ({ hidden: !isPcm(d, k) }), ...(big ? {} : { help: `The ${model} has no names for its waves: the name is a preset sound that plays the wave.` }),
      }));
    } else toneParams.push(make({ ...base, ...show, send: sendBytes(toneBase, at, 1), ...(SYNTH_ONLY(off) ? { dynamic: (d) => ({ hidden: isPcm(d, k) }) } : {}) }));
  }
  const pOf = (section, label) => { const p = toneParams.find((x) => x.section === section && x.label === label); if (!p) throw new Error(`${model}: ${section} ${label}`); return p; };

  /** The first seven bytes of a timbre / part: [offset, label, display]. */
  const timbreFields = (ctxNames) => [
    [0, 'Tone', { size: 2, options: toneOptions(null), get: (d, at) => d[at] * 64 + d[at + 1], set: (d, v, at) => { d[at] = v >> 6; d[at + 1] = v & 63; }, dynamic: ctxNames }],
    [2, 'Key Shift', { max: 48, format: (v) => signed(v - 24), parse: (t) => Number(t) + 24, default: 24 }], [3, 'Fine Tune', { max: 100, format: (v) => signed(v - 50), parse: (t) => Number(t) + 50, default: 50 }],
    [4, 'Bender Range', { max: 24, default: 12 }], [5, 'Assign Mode', { options: list(['1', '2', '3', '4']), help: '1 and 2: a repeated key replaces its own note. 3 and 4: it sounds again beside it. When the partials run out, 1 and 3 favour new notes, 2 and 4 held notes.' }], ...(reverb ? [[6, outputLabel, { options: OUTPUT, default: 1 }]] : []),
  ];
  const fieldParam = (f, at, extra) => {
    const [off, label, o] = f;
    const p = make({ offset: at + off, label, ...o, ...extra });
    if (o.get) { p.get = (d) => o.get(d, at + off); p.set = (d, v) => o.set(d, v, at + off); }
    return p;
  };
  const nameList = (_d, ctx) => ({ options: toneOptions(ctx) });
  const timbreParams = timbreFields(nameList).map((f) => fieldParam(f, 0, { key: `t${f[0]}`, group: words.timbre, section: 'common', send: (_v, ctx, d) => { mirror(ctx, d); if (!f[0]) ext?.toneChanged?.(timbreTarget.part, d); return write(devOf(ctx), partBase() + f[0], d.slice(f[0], f[0] + (f[2].size || 1))); } }));
  /** The parts page holds the same bytes: kept equal. */
  function mirror(ctx, d) { if (places) return; const s = ctx?.loaded?.has?.('performance') ? ctx.data.performance : null; if (s) s.set(d.subarray(0, 7), 31 + 12 * target.part); }

  // the parts, as a D-110 patch is stored: name 10, reverb 3, partial reserve 9, channels 9, 8 x 12, rhythm level
  const sysAt = (o) => (o < 10 ? AT.system + 0x17 + o : AT.system + 1 + o - 10);
  const setupParams = [];
  const REVERB = big ? list(['1', '2', '3', '4', '5', '6', '7', '8', 'OFF']) : list(cfg.reverbs ?? ['Room', 'Hall', 'Plate', 'Tap delay']);
  const sysParam = (o) => setupParams.push(make({ section: 'common', send: (_v, ctx, d) => write(devOf(ctx), sysAt(o.offset), d.slice(o.offset, o.offset + 1)), ...o }));
  if (reverb) sysParam({ key: 'rtype', offset: 10, label: 'Reverb Type', group: 'Reverb', options: REVERB, ...(cfg.reverbHelp ? { help: cfg.reverbHelp } : {}) });
  if (reverb) sysParam({ key: 'rtime', offset: 11, label: 'Reverb Time', group: 'Reverb', max: 7, format: (v) => String(v + 1), parse: (t) => Number(t) - 1, default: 4 });
  if (reverb) sysParam({ key: 'rlevel', offset: 12, label: 'Reverb Level', group: 'Reverb', max: 7, default: 3 });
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
    if (cfg.channels !== false) setupParams.push(make({ key: `chan${p}`, offset: 22 + p, label: 'MIDI Channel', group: 'Part', section, options: CHANNELS, default: p < 8 ? p + 1 : 9, send: (_v, ctx, d) => write(devOf(ctx), sysAt(22 + p), d.slice(22 + p, 23 + p)) }));
    setupParams.push(make({
      key: `reserve${p}`, offset: 13 + p, label: 'Partial Reserve', group: 'Part', section, max: 32, default: [4, 4, 4, 4, 4, 4, 4, 0, 4][p], help: 'Partials (voices) kept free for this part. The nine reserves add up to 32 at most.',
      dynamic: (d) => ({ max: 32 - d.subarray(13, 22).reduce((a, b) => a + b, 0) + d[13 + p] }),
      send: (_v, ctx, d) => write(devOf(ctx), sysAt(13), d.slice(13, 22)), // the unit takes all nine together only
    }));
  }

  const rhythmParams = [];
  const rhythmTone = (n, ctx) => (n === 127 ? 'OFF' : toneLabel((n < 64 ? iG : rG) * 64 + (n & 63), ctx));
  const rhythmNumbers = [...Array.from({ length: 64 + rCount }, (_, i) => i).filter((n) => n !== 127 && (n > 63 || !cfg.rhythmFirst)), 127];
  // The GR-50's keys play rhythm sounds only, numbered 0-62 (63: OFF). Here they keep the family's numbers: 64-126, 127.
  const rhythmIn = (d) => (cfg.rhythmFirst ? d.map((v, i) => (i & 3 ? v : v > 62 ? 127 : 64 + v)) : d);
  const rhythmOut = (d) => (cfg.rhythmFirst ? d.map((v, i) => (i & 3 ? v : v > 126 || v < 64 ? 63 : v - 64)) : d);
  for (let i = 0; i < keys; i++) {
    const o = i * 4, section = `k${KEY0 + i}`;
    const live = (off) => (_v, ctx, d) => write(devOf(ctx), AT.rhythm + o + off, rhythmOut(d.slice(o, o + 4)).slice(off, off + 1));
    rhythmParams.push(make({ key: `k${i}_0`, offset: o, label: 'Tone', group: 'Key', section, options: rhythmNumbers.map((n) => [n, rhythmTone(n)]), default: 127, dynamic: (_d, ctx) => ({ options: rhythmNumbers.map((n) => [n, rhythmTone(n, ctx)]) }), send: live(0) }));
    rhythmParams.push(make({ key: `k${i}_1`, offset: o + 1, label: 'Output Level', group: 'Key', section, max: 100, default: 100, send: live(1) }));
    rhythmParams.push(make({ key: `k${i}_2`, offset: o + 2, label: 'Pan', group: 'Key', section, options: PAN, default: 7, send: live(2) }));
    if (reverb) rhythmParams.push(make({ key: `k${i}_3`, offset: o + 3, label: outputLabel, group: 'Key', section, options: OUTPUT, default: 1, send: live(3) }));
  }

  const systemParams = [make({ key: 'tune', offset: 0, label: 'Master Tune', group: 'System', section: 'common', options: FW.TUNE.map((t, i) => [i, `${t} Hz`]), default: 64, control: 'list', send: (_v, ctx, d) => write(devOf(ctx), AT.system, d.slice(0, 1)) })];
  if (!big) systemParams.push(make({ key: 'volume', offset: 1, label: 'Master Volume', group: 'System', section: 'common', max: 100, default: 100, send: (_v, ctx, d) => write(devOf(ctx), AT.system + 0x16, d.slice(1, 2)) }));

  // -------------------------------------------------------- whole objects
  const blank = (size, params) => { const d = new Uint8Array(size); for (const p of params) writeParam(d, p, p.default ?? p.min ?? 0); return d; };
  const initTone = () => writeText(blank(TONE, toneParams), 0, 'Init Tone');
  const initTimbre = () => blank(TIMBRE, timbreParams);
  const initSetup = () => { const d = blank(SETUP, setupParams); if (blind) { cfg.power.parts.forEach(([t, pan, level = 80, bender = 12], p) => { const at = 31 + 12 * p; d[at] = t >> 6; d[at + 1] = t & 63; d[at + 4] = bender; d[at + 8] = level; d[at + 9] = pan; }); d[11] = 5; d.set(cfg.power.system ?? [3, 10, 6, 4, 3, 0, 0, 0, 6], cfg.power.system ? 10 : 13); d[127] = cfg.power.rhythmLevel ?? 80; } return writeText(allKeys(d), 0, d110 ? 'Init Patch' : ''); };
  /** Always 85 keys, so that the units read each other's setups; keys this unit lacks are off. */
  const noKeys = (d) => { for (let i = keys; i < KEYS; i++) d.set([127, 100, 7, 1], i * 4); return d; };
  const initRhythm = () => { const d = noKeys(blank(RHYTHM, rhythmParams)); if (blind && cfg.power.emptyKey) for (let i = 0; i < keys; i++) d.set(cfg.power.emptyKey, i * 4); if (blind) for (const [key, n, pan] of cfg.power.rhythm) d.set([64 + n, 100, pan, 1], (key - KEY0) * 4); return d; };
  const initSystem = () => { const d = blank(systemParams.length, systemParams); if (blind) d[0] = cfg.power.tune; return d; };
  /** The highest value each byte of a tone may hold; P-ENV velocity above 3 is 0 on an MT-32. */
  const top = new Uint8Array(TONE).fill(127); top[10] = top[11] = 12; top[12] = 15; top[13] = 1;
  for (let k = 0; k < 4; k++) for (const [off, , , o] of PARTIAL) top[partialAt(k) + off] = o === 'pcm' ? 127 : o === 'wave' ? (waveCount > 128 ? 3 : 1) : o.options ? o.options.length - 1 : o.max;
  const cleanTone = (d) => Uint8Array.from(d.subarray(0, TONE), (v, i) => (i > 13 && (i - 14) % 58 === 9 && v > 3 ? 0 : i > 13 && (i - 14) % 58 === 4 && waveCount <= 128 ? v & 1 : Math.min(v, top[i])));
  const cleanBy = (params, size, keep = 0) => (d) => { const out = new Uint8Array(size); out.set(d.subarray(0, keep)); for (const p of params) writeParam(out, p, Math.max(p.min, Math.min(p.max, readParam(d, p)))); return out; };
  /** Without key ranges (MT-32, D-10) a part covers all keys, and channels the unit keeps to itself (D-10) are its factory ones: what another unit of the family reads there. */
  const allKeys = (d) => { if (cfg.channels === false) for (let p = 0; p < 9; p++) d[22 + p] = p < 8 ? p : 9; if (!cfg.keyRange) for (const p of PARTS) { d[41 + 12 * p] = 0; d[42 + 12 * p] = 127; } return d; };
  const cleanSetup = (d) => allKeys(cleanBy(setupParams, SETUP, 10)(d));
  const cleanRhythm = (d) => noKeys(cleanBy(rhythmParams, RHYTHM)(cfg.rhythmFirst ? d.map((v, i) => (i & 3 || v > 63 ? v : 127)) : d));

  const writeTone = (ctx, d, at = toneBase()) => write(devOf(ctx), at, cleanTone(d));
  const writeSetup = (ctx, d) => {
    const dev = devOf(ctx);
    const s = [...write(dev, AT.system + 1, d.slice(10, 31))];
    if (d110) s.push(...write(dev, AT.system + 0x17, d.slice(0, 10)));
    for (const p of PARTS) s.push(...write(dev, AT.parts + p * 16, d.slice(31 + 12 * p, 31 + 12 * p + (cfg.keyRange ? 12 : 10))));
    s.push(...write(dev, AT.rhythmPart + 8, d.slice(127, 128)));
    return s;
  };
  const setupFrom = (get) => { const d = new Uint8Array(SETUP); for (let o = 0; o < 31; o++) d[o] = o < 10 && !d110 ? 32 : get(sysAt(o)) ?? 0; for (const p of PARTS) for (let i = 0; i < 12; i++) d[31 + 12 * p + i] = get(AT.parts + p * 16 + i) ?? 0; d[127] = get(AT.rhythmPart + 8) ?? 0; return allKeys(d); };
  const readSetup = async (api) => {
    const sys = await read(api, AT.system, d110 ? 33 : 23);
    const parts = await read(api, AT.parts, 144);
    return setupFrom((a) => (a >= AT.system ? sys[a - AT.system] : parts[a - AT.parts]));
  };
  const writeRhythm = (ctx, d) => write(devOf(ctx), AT.rhythm, rhythmOut(cleanRhythm(d)).slice(0, rhythmBytes));
  const writeSystem = (ctx, d) => [...write(devOf(ctx), AT.system, d.slice(0, 1)), ...(big ? [] : write(devOf(ctx), AT.system + 0x16, d.slice(1, 2)))];

  // -------------------------------------------------------- memories
  const partTone = (ctx, n) => [...write(devOf(ctx), partBase(), [n >> 6, n & 63]), ...(cfg.alsoTone?.(target.part, n) ?? []).flatMap(([at, d]) => write(devOf(ctx), at, d))];
  const selectTone = async (api, n) => {
    if (ext?.selectTone) { await ext.selectTone(api, target.part, n); return; }
    api.send(partTone(api.ctx, n));
    for (const [key, at] of [['timbre', 0], ['performance', 31 + 12 * target.part]]) { const d = api.ctx?.loaded?.has?.(key) ? api.ctx.data[key] : null; if (d) { d[at] = n >> 6; d[at + 1] = n & 63; } }
    await sleep(api.g?.demo ? 0 : 60);
    if (cfg.alsoTone) { const d = await read(api, partBase(), 2); if (d[0] * 64 + d[1] !== n) throw new Error(cfg.partBusy(target.part)); }
  };
  const TONE_BANKS = [[0, 'Internal'], ...(blind ? [] : [[1, 'Preset a'], [2, 'Preset b'], [3, 'Rhythm sounds']])]; // what cannot be read cannot be edited
  const groupOf = (bank) => [iG, 0, 1, rG][bank];
  const placeNames = places ?? PARTS.map((p) => `Part ${p + 1}`);
  const show = (ctx) => { if (blind && ctx?.data) for (const k of ['patch', 'timbre']) if (ctx.data[k]) ctx.data[k] = pageOf(ctx, k); };
  const targetPicker = { label: 'Edit', title: places ? 'The string or part whose tone you edit' : 'The part whose tone and timbre you edit', options: (ctx) => { held.ctx = ctx; return placeNames.map((t, p) => [String(p), t]); }, value: () => String(target.part), set: (v) => { target.part = Number(v); show(held.ctx); } };
  const channelNote = (ctx) => { if (cfg.channels === false) return ''; const d = ctx?.loaded?.has?.('performance') ? ctx.data.performance : null; const c = d?.[22 + target.part]; return c === undefined ? '' : c > 15 ? ` Part ${target.part + 1} has no MIDI channel (MIDI channels page).` : ` Part ${target.part + 1} plays on MIDI channel ${c + 1}.`; };
  const timbrePicker = places ? { ...targetPicker, title: 'The part whose timbre you edit', options: () => [['0', 'Part 1'], ['1', 'Part 2']], value: () => String(timbreTarget.part), set: (v) => { timbreTarget.part = Number(v); } } : targetPicker;
  const toneNote = cfg.toneNote ?? `Each part plays its own copy of a tone; you edit the copy of the part selected under Edit. ${own ? 'Store keeps it as an internal tone.' : `Store keeps it as an internal tone until the ${model} is switched off.`}`;
  const toneSlots = {
    label: 'Tones', banks: TONE_BANKS, count: (b) => (b === 3 ? rCount : 64), slotLabel: (b, i) => `${GROUPS[groupOf(b)]}${two(i + 1)}`, name: (d) => readText(d, 0),
    names: (b) => (b ? cfg.names[groupOf(b)] : null),
    recall: (b, i, ctx) => (places ? null : partTone(ctx, groupOf(b) * 64 + i)),
    play: (api, b, i) => selectTone(api, groupOf(b) * 64 + i),
    fetch: async (api, b, i) => { await selectTone(api, groupOf(b) * 64 + i); return cleanTone(b ? await read(api, toneBase(), TONE) : await read(api, AT.tones + i * 256, TONE)); },
    fetchName: async (api, _b, i) => readText(await read(api, AT.tones + i * 256, 10), 0),
    store: (_b, i, ctx, d) => write(devOf(ctx), AT.tones + i * 256, cleanTone(d)),
    writable: (b) => b === 0, autoNames: [0],
    note: (b) => `Play and Edit put the tone on ${places ? placeNames[target.part].replace(/^[SP]/, (c) => c.toLowerCase()) : `part ${target.part + 1}`}.${b ? '' : own ? '' : ` Internal tones are lost when the ${model} is switched off.`}${blind ? ` Choose a preset tone on the ${words.timbre} page.` : ''}`,
  };
  const timbreName = (d, ctx) => toneLabel(d[0] * 64 + d[1], ctx);
  const timbreSlots = {
    label: words.timbres, banks: [[0, words.timbres]], count: 128, slotLabel: (_b, i) => (big ? `${i < 64 ? 'A' : 'B'}${((i & 63) >> 3) + 1}${(i & 7) + 1}` : String(i + 1)),
    name: (d) => timbreName(d),
    recall: () => null,
    play: async (api, _b, i) => { const d = await read(api, AT.timbres + i * TIMBRE, TIMBRE); api.send(write(devOf(api.ctx), partBase(), d.slice(0, 7))); mirror(api.ctx, d); await ext?.loadTimbre?.(api, timbreTarget.part, i, d); },
    fetch: async (api, _b, i) => { const d = await read(api, AT.timbres + i * TIMBRE, TIMBRE); api.send(write(devOf(api.ctx), partBase(), d.slice(0, 7))); mirror(api.ctx, d); await ext?.loadTimbre?.(api, timbreTarget.part, i, d); d[7] = 0; return d; },
    scanBank: async (api, _b, onName) => { const d = await read(api, AT.timbres, 1024); for (let i = 0; i < 128; i++) onName(i, timbreName(d.subarray(i * TIMBRE), api.ctx)); },
    store: (_b, i, ctx, d) => write(devOf(ctx), AT.timbres + i * TIMBRE, [...d.slice(0, 7), 0]),
    writable: () => true, autoNames: [0],
    note: () => `Program change 1-128 on a part's channel selects these. Play and Edit put one on part ${timbreTarget.part + 1}.${own ? '' : ` Changes are lost when the ${model} is switched off.`}`,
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
  const whole85 = (d) => { const out = new Uint8Array(RHYTHM); out.set(d); return out; };
  const sources = {
    patch: (img) => { for (const p of placeNames.keys()) { const d = toneBlock(img, AT.tone + p * TONE); if (d) return cleanTone(d); } for (let i = 0; i < 64; i++) { const d = toneBlock(img, AT.tones + i * 256); if (d) return cleanTone(d); } return null; },
    performance: (img) => { const d = setupBlock(img); if (d || !big) return d; for (let i = 0; i < 64; i++) { const x = block(img, AT.patches + i * SETUP, SETUP); if (x) return cleanSetup(x); } return null; },
    rhythm: (img) => { const d = block(img, AT.rhythm, rhythmBytes); return d && cleanRhythm(rhythmIn(whole85(d))); },
    system: (img) => { const a = block(img, AT.system, 1); const v = big ? new Uint8Array(0) : block(img, AT.system + 0x16, 1); return a && v ? Uint8Array.from([...a, ...v]) : null; },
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

  const toneTitle = (t) => `Tone of ${t.replace(/^[SP]/, (c) => c.toLowerCase())}`;
  const bankItem = (key, label, object, name, msgs) => ({ key, label, object, name, msgs });
  /** A dump as its objects: every tone, patch, the rhythm setup; blank internal tones are left out. */
  function libraryItems(msgs) {
    const img = imageOf(msgs);
    const dev = msgs.map(parse).find(Boolean)?.dev ?? 0x10;
    const items = [];
    const used = new Set();
    const take = (at, n) => { for (let i = 0; i < n; i++) used.add(at + i); };
    const s = sources.system(img);
    if (s) { items.push(bankItem('sys', 'System', 'system', '', writeSystem({ deviceId: dev }, s))); take(AT.system, 1); if (!big) take(AT.system + 0x16, 1); }
    const setup = setupBlock(img);
    if (setup) { items.push(bankItem('setup', d110 ? 'Temporary patch' : 'Parts', 'performance', d110 ? readText(setup, 0) : '', writeSetup({ deviceId: dev }, setup))); take(AT.parts, 144); take(AT.system + 1, 32); }
    for (const [p, t] of placeNames.entries()) { const at = AT.tone + p * TONE, d = toneBlock(img, at); if (d) { items.push(bankItem(`tt${p}`, toneTitle(t), 'patch', readText(d, 0), write(dev, at, d))); take(at, TONE); } }
    for (let i = 0; i < 64; i++) {
      const at = AT.tones + i * 256, d = toneBlock(img, at); if (!d) continue;
      take(at, 256);
      if (readText(d, 0).trim() || !d.every((v) => v === 0 || v === 32 || v === 127)) items.push(bankItem(`i${i}`, `Internal tone i${two(i + 1)}`, 'patch', readText(d, 0), write(dev, at, d)));
    }
    if (d110) for (let i = 0; i < 64; i++) { const at = AT.patches + i * SETUP, d = block(img, at, SETUP); if (d) { items.push(bankItem(`p${i}`, `Patch ${patchSlots.slotLabel(0, i)}`, 'performance', readText(d, 0), write(dev, at, d))); take(at, SETUP); } }
    const t = [...img.keys()].filter((a) => a >= AT.timbres && a < AT.timbres + 1024).sort((x, y) => x - y);
    if (t.length) { items.push(bankItem('timbres', `${words.timbre} memory`, null, '', write(dev, t[0], t.map((a) => img.get(a))))); take(AT.timbres, 1024); }
    const r = block(img, AT.rhythm, rhythmBytes);
    if (r) { items.push(bankItem('rhythm', 'Rhythm setup', 'rhythm', '', write(dev, AT.rhythm, r))); take(AT.rhythm, RHYTHM); }
    ext?.items?.(img, items, take, dev);
    const rest = msgs.filter((m) => { const p = parse(m); return !p || p.data.some((_, i) => !used.has(addrToInt(p.addr) + i)); });
    if (rest.length) items.push(bankItem('other', `Other ${model} messages`, null, '', rest));
    return items;
  }

  function describe(raw) {
    if (!isLa(raw)) return null;
    const p = parseDt1(raw, MODEL, 3);
    const where = (a) => ext?.where?.(a) ?? (a >= AT.store ? 'command' : a >= AT.system ? 'system' : a >= AT.tones ? `internal tone ${two(((a - AT.tones) >> 8) + 1)}` : a >= AT.patches ? 'patch memory' : a >= AT.timbres ? `${words.timbre.toLowerCase()} memory` : a >= AT.tone ? toneTitle(placeNames[Math.min(placeNames.length, Math.floor((a - AT.tone) / TONE) + 1) - 1]).toLowerCase() : a >= AT.rhythm ? 'rhythm setup' : 'parts');
    if (p) return `${model} DT1 ${hex(p.addr)} ${where(addrToInt(p.addr))} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}`;
    if (raw[4] === 0x11) return `${model} RQ1 ${hex(raw.slice(5, 8))} ${where(addrToInt(Array.from(raw.slice(5, 8))))} size ${addrToInt(Array.from(raw.slice(8, 11)))}`;
    return null;
  }

  // -------------------------------------------------------- a unit that never sends: the pages follow the copy of its memory
  function pageOf(ctx, key) {
    const c = copyOf(ctx);
    if (key === 'patch') return c.known(target.part) ? cleanTone(c.get(toneBase(), TONE)) : initTone();
    if (key === 'timbre') { const d = c.get(partBase(), TIMBRE); d[7] = 0; return d; }
    if (key === 'performance') return setupFrom((a) => c.mem.get(a));
    if (key === 'rhythm') return cleanRhythm(whole85(c.get(AT.rhythm, rhythmBytes)));
    return Uint8Array.from([c.mem.get(AT.system), c.mem.get(AT.system + 0x16)]);
  }
  const allPages = (g) => { for (const k of ['performance', 'timbre', 'patch', 'rhythm', 'system']) g.setObjectData(k, pageOf(g.ctx, k)); };
  /** From now on every message sent also goes into the copy; a program change or another tone then shows on the pages. */
  function follow(g) {
    following.get(g)?.();
    if (!g.loadedKeys?.has('performance')) { copies.delete(g.objectData); allPages(g); }
    let timer = null;
    const apply = () => {
      timer = null;
      if (g.client.pending) { timer = setTimeout(apply, 20); return; }
      const { parts, tones } = copyOf(g.ctx).news();
      if (parts.has(target.part)) g.setObjectData('timbre', pageOf(g.ctx, 'timbre'));
      if (parts.size && g.objectData.performance) { const now = pageOf(g.ctx, 'performance'), d = Uint8Array.from(g.objectData.performance); for (const p of parts) if (p < 8) d.set(now.subarray(31 + 12 * p, 43 + 12 * p), 31 + 12 * p); else d[127] = now[127]; g.setObjectData('performance', d); }
      if (tones.has(target.part)) g.setObjectData('patch', pageOf(g.ctx, 'patch'));
    };
    following.set(g, g.transport.on('traffic', (e) => { if (e.dir !== 'out') return; copyOf(g.ctx).handle(e.data); timer ??= setTimeout(apply, 20); }));
  }
  /** All that was sent since power on, for a unit that was switched off and on again. */
  function everything(ctx) {
    const c = copyOf(ctx), dev = devOf(ctx), out = [...writeSystem(ctx, pageOf(ctx, 'system')), ...write(dev, AT.timbres, c.get(AT.timbres, 1024))];
    for (let i = 0; i < 64; i++) { const d = c.get(AT.tones + i * 256, TONE); if (d.some(Boolean)) out.push(...write(dev, AT.tones + i * 256, d)); }
    out.push(...writeRhythm(ctx, pageOf(ctx, 'rhythm')), ...writeSetup(ctx, pageOf(ctx, 'performance')));
    for (const p of PARTS) if (c.known(p)) out.push(...write(dev, toneBase(p), c.get(toneBase(p), TONE)));
    return out;
  }
  const BLIND = blind ? ` The ${model} cannot send its settings. You see what it holds after switching on, and what you sent since.` : '';
  const blindActions = blind ? [
    { label: 'Send everything', title: `All that you sent before, for example after switching the ${model} off and on`, run: async (api) => { await sentAll(api); api.send(everything(api.ctx)); } },
    { label: `Reset the ${model}…`, title: 'All sounds and settings back to the state after switching on', run: async (api) => {
      if (!(await api.confirm(`Reset the ${model}`, 'Set all tones, patches, parts and system settings back to the state after switching on? The pages here follow.', 'Reset', true))) return;
      api.send([dt1(MODEL, devOf(api.ctx), [0x7f, 0, 0], [0]), ...writeSystem(api.ctx, initSystem())]); // the reset leaves the volume
      await sentAll(api); allPages(api.g);
    } },
  ] : [];

  // -------------------------------------------------------- requests
  const whole = (at, size) => (got) => got.reduce((n, m) => { const p = parse(m); const a = p ? addrToInt(p.addr) : -1; return n + (a >= at && a < at + size ? p.data.length : 0); }, 0) >= size;
  const requestOf = (label, at, size) => ({ label, bytes: (ctx) => request(devOf(ctx), at, size), expect: whole(at, size), accept: (m) => { const p = parse(m); const a = p ? addrToInt(p.addr) : -1; return a >= at && a < at + size; }, quiet: 1000, timeout: 3000 });
  const requests = blind ? [] : places ? [requestOf('Internal tones', AT.tones, 64 * 256), requestOf('Timbre memory', AT.timbres, 1024), requestOf('Rhythm setup', AT.rhythm, rhythmBytes)] : [
    requestOf('System', AT.system, d110 ? 33 : 23), requestOf('Internal tones', AT.tones, 64 * 256), requestOf(`${words.timbre} memory`, AT.timbres, 1024),
    ...(d110 ? [requestOf('Patch memory', AT.patches, 64 * SETUP)] : []), requestOf('Rhythm setup', AT.rhythm, rhythmBytes), requestOf(d110 ? 'Temporary patch (parts)' : 'Parts', AT.parts, 144),
  ];
  // the D-10 takes no message that runs over from one tone into the next, so its tones are asked for one by one
  const partTones = d10 || places ? placeNames.map((t, p) => requestOf(toneTitle(t), AT.tone + p * TONE, TONE)) : [requestOf('Tones of the parts', AT.tone, 8 * TONE)];
  // what one unit has beyond the family (the D-10's patches, rhythm patterns and track)
  const sendAll = (build, title) => ({ label: `Send to the ${model}`, title, build, ...(cfg.statesSend ? { memory: false } : {}) });
  const ext = cfg.extend?.({ model, devOf, write, read, request, requestOf, block, imageOf, bankItem, make, cleanBy, blank, receiver, toneOptions, rhythmTone, cleanRhythm, whole85, sendAll, PARTS, target, timbreTarget, toneBase, signed, PAN, CHANNELS, show: (api) => showText(api) }) ?? null;
  if (!blind) requests.push(...(ext?.requests ?? []), ...partTones); // the tones of the parts come last: a part or patch sent after them would load its stored tone

  const TR = laTranslator({ cfg, toneParams, pOf, initTone, cleanTone, cleanSetup, cleanRhythm, rhythmParams, setupParams, toneLabel, readText, writeText, STRUCTURES, isPcm, partialAt, PARTS, KEY0, KEYS, keys });
  const nameField = (at, what) => ({ length: 10, help: 'Up to 10 characters: letters, digits, signs and space', get: (d) => readText(d, at), set: (d, s) => writeText(d, at, s), send: (d, ctx) => (toneKnown(ctx) ? write(devOf(ctx), what(), d.slice(at, at + 10)) : writeTone(ctx, d)) });
  const partSections = [...(reverb ? [{ key: 'common', label: 'Reverb' }] : []), ...PARTS.map((p) => ({ key: `part${p}`, label: `Part ${p + 1}` })), { key: 'rhythm', label: 'Rhythm part' }];

  const def = {
    coverage: cfg.coverage,
    unitSetup: cfg.unitSetup,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    identity: false, // no identity reply
    ...(cfg.deviceId === false ? { deviceId: false } : {}),
    minGap: 40,
    ...(blind ? {} : { speedTest: { target: { object: 'patch', label: 'Tone of the part' } } }),
    ...(big ? {} : { connectTasks: [{ label: 'Preparing the pages', run: async (api) => {
      if (blind) follow(api.g);
      if (api.g.host.device.value.channel === undefined) api.g.host.setChannel?.((api.ctx.data.performance?.[22] ?? 1) & 15); // part 1 is on channel 2, not 1
    } }] }),
    deviceIds: cfg.deviceIds || [],
    describe,
    recognise: (raw) => { const p = parse(raw); return !!p && (!!places || p.addr[0] < 0x50 || p.addr[0] > 0x52); }, // 50-52: GR-50 patches and the CM-32P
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
        toCommon: TR.toneToCommon, fromCommon: TR.toneFromCommon, target: targetPicker, note: (ctx) => `${toneKnown(ctx) ? '' : `Part ${target.part + 1} plays a preset tone, which the ${model} cannot send. The page shows a plain tone; your first change sends it to the part. `}${toneNote}${channelNote(ctx)}`,
        actions: [{ label: 'Init', title: 'Start from a plain tone (not sent until you change something or press Send)', run: (api) => { api.setData(initTone()); } }],
        generator: { shorter: 'time' },
        sendAll: sendAll((d, ctx) => writeTone(ctx, d), 'Send the whole tone to the part (not stored)'),
        toSyx: (d, ctx) => writeTone(ctx, d, AT.tone).flat(), fromSyx: fromSyx('patch'), slots: toneSlots,
      },
      {
        key: 'timbre', page: words.timbre, icon: '◇', label: words.timbre, size: TIMBRE, mainlib: false, init: initTimbre, params: timbreParams, autoLoad: true,
        fetch: async (api) => { const d = await read(api, partBase(), TIMBRE); d[7] = 0; ext?.timbreRead?.(api, timbreTarget.part, d); return d; }, receive: receiver(() => [[partBase(), 7, 0]]), cols: 3, target: timbrePicker,
        note: (ctx) => `A ${words.timbre.toLowerCase()} is a tone with its pitch, bender and ${d110 ? 'output' : reverb ? 'reverb' : 'voice'} settings. You edit the one of the part selected under Edit.${channelNote(ctx)}${BLIND}`,
        sendAll: sendAll((d, ctx) => { ext?.toneChanged?.(timbreTarget.part, d); return write(devOf(ctx), partBase(), d.slice(0, 7)); }, 'Send it to the part (not stored)'),
        toSyx: (d, ctx) => write(devOf(ctx), AT.timbres, d).flat(), fromSyx: fromSyx('timbre'), slots: timbreSlots,
      },
      {
        key: 'performance', page: d110 ? 'Patch' : 'Parts', icon: '▦', label: d110 ? 'Patch' : 'Parts', size: SETUP, autoLoad: true, init: initSetup, params: setupParams, fetch: readSetup,
        receive: receiver(() => [[AT.system + 1, 21, 10], ...(d110 ? [[AT.system + 0x17, 10, 0]] : []), ...PARTS.map((p) => [AT.parts + p * 16, cfg.keyRange ? 12 : 10, 31 + 12 * p]), [AT.rhythmPart + 8, 1, 127]]),
        sections: partSections, sectionLabel: 'Part', cols: 3,
        ...(cfg.channels === false ? {} : { multi: {
          page: 'MIDI channels', label: 'Parts', count: 9, section: (i) => (i < 8 ? `part${i}` : 'rhythm'), partLabel: (i) => (i < 8 ? `Part ${i + 1}` : 'Rhythm part'),
          columns: [{ label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Level', params: ['Output Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reserve', params: ['Partial Reserve'] }],
          on: (i, d) => d[22 + i] < 16, channels: CHANNELS.slice(0, 16),
          note: `A program change on a part's channel selects one of the 128 ${words.timbres.toLowerCase()}.`,
        } }),
        ...(d110 ? { name: (d) => readText(d, 0), setName: (d, s) => writeText(d, 0, s), nameField: nameField(0, () => AT.system + 0x17), slots: patchSlots } : {}),
        toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon,
        note: `The eight parts and the rhythm part as they play now. Selecting a tone here replaces the edited tone of that part.${d110 ? ' Store keeps the patch.' : ''}${cfg.partsNote ?? ''}${BLIND}`,
        sendAll: sendAll((d, ctx) => writeSetup(ctx, d), reverb ? 'Send reverb, channels and all parts (not stored)' : 'Send all parts (not stored)'),
        toSyx: (d, ctx) => writeSetup(ctx, d).flat(), fromSyx: fromSyx('performance'),
      },
      {
        key: 'rhythm', page: 'Rhythm setup', icon: '▤', label: 'Rhythm setup', size: RHYTHM, init: initRhythm, params: rhythmParams, fetch: async (api) => cleanRhythm(rhythmIn(whole85(await read(api, AT.rhythm, rhythmBytes)))), receive: (raw, data, ctx) => { const d = receiver(() => [[AT.rhythm, rhythmBytes, 0]])(raw, rhythmOut(data), ctx); return d && rhythmIn(d); },
        sections: Array.from({ length: keys }, (_, i) => ({ key: `k${KEY0 + i}`, label: `${noteName(KEY0 + i)} (${KEY0 + i})` })), sectionLabel: 'Key',
        kit: {
          label: 'Rhythm setup',
          maps: (d, ctx) => [{ key: 'setup', label: 'Rhythm setup', kit: { label: '', notes: Array.from({ length: keys }, (_, i) => ({ note: KEY0 + i, label: rhythmTone(d[i * 4], ctx).replace(/^[ir]\d\d /, '') })) } }],
          columns: [{ key: 0, label: 'Tone', help: cfg.rhythmFirst ? 'The rhythm sounds r01-r63' : 'i: internal tones, r: rhythm sounds' }, { key: 1, label: 'Output Level' }, { key: 2, label: 'Pan' }, ...(reverb ? [{ key: 3, label: outputLabel }] : [])],
          param: (_m, col, note) => rhythmParams[(note - KEY0) * (reverb ? 4 : 3) + col] || null,
          channel: (_m, g) => { const c = g.objectData?.performance?.[30] ?? 9; return c > 15 ? null : c; },
        },
        toCommon: TR.rhythmToCommon, fromCommon: TR.rhythmFromCommon,
        note: cfg.rhythmNote ? cfg.rhythmNote : own ? 'The tone each key of the rhythm part plays. There is one setup; changes are kept.' : `The tone each key of the rhythm part plays. Changes are lost when the ${model} is switched off.${BLIND}`,
        sendAll: { ...sendAll((d, ctx) => writeRhythm(ctx, d), `Replaces the rhythm setup of the ${model}`), memory: cfg.rhythmKept ?? (!cfg.rhythmNote && own) }, toSyx: (d, ctx) => writeRhythm(ctx, d).flat(), fromSyx: fromSyx('rhythm'),
      },
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', size: systemParams.length, autoLoad: true, init: initSystem, params: systemParams, cols: 3,
        fetch: async (api) => { const a = await read(api, AT.system, 23); return big ? a.slice(0, 1) : Uint8Array.from([a[0], a[0x16]]); },
        receive: receiver(() => [[AT.system, 1, 0], ...(big ? [] : [[AT.system + 0x16, 1, 1]])]), note: `${cfg.systemNote}${BLIND}`,
        actions: [...blindActions, { label: 'Show a text', title: `Show up to ${cfg.lcd} characters on the unit's display`, run: (api) => showText(api) }].slice(0, cfg.lcd ? undefined : -1),
        sendAll: sendAll((d, ctx) => writeSystem(ctx, d), 'Send the system settings'), toSyx: (d, ctx) => writeSystem(ctx, d).flat(), fromSyx: fromSyx('system'),
      },
    ],
    simulate: () => simulator(),
    ...(ext?.def ?? {}),
  };
  ext?.objects?.(def.objects);
  if (blind) for (const o of def.objects) { delete o.fetch; delete o.receive; delete o.autoLoad; } // no reading; follow() fills the pages
  async function showText(api) { const r = await api.form('Show a text', [{ key: 'text', label: 'Text', type: 'text', value: '' }], 'Send', `Up to ${cfg.lcd} characters. ${d10 ? 'It stays until you select another part or patch on the unit.' : big ? places ? 'It stays until you change the page.' : `EXIT on the ${model} clears it.` : 'It stays until the display changes.'}`); if (r) api.send(display(api.ctx, r.text)); }
  const display = (ctx, text) => dt1(MODEL, devOf(ctx), [0x20, 0, 0], Array.from(writeText(new Uint8Array(cfg.lcd || 0), 0, String(text ?? ''), cfg.lcd)));

  // -------------------------------------------------------- demo unit
  function simulator() {
    const mem = new Map();
    // for cfg.power: the parts whose bytes and tones changed since news(), and the bytes of each part's tone that a preset filled
    let changed = { parts: new Set(), tones: new Set() };
    const unknown = PARTS.map(() => new Set()), rpn = PARTS.map(() => [127, 127]);
    const put = (at, d) => d.forEach((v, i) => mem.set(at + i, v));
    const get = (at, n) => Uint8Array.from({ length: n }, (_, i) => mem.get(at + i) ?? 0);
    const tone = (g, i) => (g === iG ? get(AT.tones + i * 256, TONE) : blind ? initTone() : demoTone(cfg.names[g][i] ?? 'OFF', g, i));
    const demoTone = (name, g = 0, i = 0) => { const d = initTone(); writeText(d, 0, name); d[partialAt(0) + 4] = i & 1; d[partialAt(0) + 23] = 40 + ((i * 7 + g * 13) % 60); d[partialAt(0) + 49] = (i * 5) % 40; d[partialAt(0) + 53] = 20 + (i % 30); return d; };
    const start = () => {
      for (let i = 0; i < 64; i++) put(AT.tones + i * 256, blind ? new Uint8Array(256) : [...demoTone(i < 8 ? `Demo ${i + 1}` : '', 2, i), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      for (let i = 0; i < 128; i++) put(AT.timbres + i * 8, [i >> 6, i & 63, 24, 50, 12, 0, 1, 0]);
      const setup = initSetup();
      if (d110) writeText(setup, 0, 'Demo Patch');
      if (!blind) PARTS.forEach((p) => { setup[31 + 12 * p] = p & 1; setup[32 + 12 * p] = p * 7; });
      const volume = mem.get(AT.system + 0x16) ?? 100;
      put(AT.system, new Uint8Array(blind ? 23 : 33)); mem.set(AT.system, initSystem()[0]); if (!big) mem.set(AT.system + 0x16, volume);
      for (let a = AT.parts; a < AT.rhythm; a++) mem.set(a, 0);
      if (d110) for (let i = 0; i < 64; i++) put(AT.patches + i * SETUP, writeText(Uint8Array.from(setup), 0, `Demo ${two(i + 1)}`));
      const rhythm = initRhythm(); if (!blind) for (let i = 12; i < 12 + Math.min(40, rCount); i++) rhythm[i * 4] = 64 + i - 12;
      put(AT.rhythm, rhythmOut(rhythm).slice(0, rhythmBytes));
      if (places) for (const a of [...mem.keys()]) if (a < AT.rhythm || a >= AT.system) mem.delete(a);
      ext?.sim?.(put, rhythm, { mem, get, tone });
      if (!places) { writeSetup({ deviceId: 0x10 }, setup).forEach(apply); PARTS.forEach(loadPart); }
    };
    const loadPart = (p) => {
      const g = mem.get(AT.parts + p * 16) ?? 0;
      put(AT.tone + p * TONE, tone(g, mem.get(AT.parts + p * 16 + 1) ?? 0));
      changed.tones.add(p); unknown[p].clear(); if (blind && g !== iG) for (let i = 0; i < TONE; i++) unknown[p].add(i);
    };
    const apply = (raw) => {
      const p = parse(raw); if (!p) return;
      const a = addrToInt(p.addr);
      if (blind && a === 0x7f << 14) { start(); return; }
      p.data.forEach((v, i) => { if (mem.has(a + i)) mem.set(a + i, v); });
      if (blind) p.data.forEach((_, i) => { const t = a + i - AT.tone, q = a + i - AT.parts; if (t >= 0 && t < 8 * TONE) unknown[Math.floor(t / TONE)].delete(t % TONE); else if (q >= 0 && q < 144) changed.parts.add(q >> 4); });
      if (!places) for (const q of PARTS) if (a <= AT.parts + q * 16 + 1 && a + p.data.length > AT.parts + q * 16) loadPart(q);
      ext?.simApply?.(a, p.data, mem, loadPart);
    };
    start();
    /** The controllers that change a part's settings: volume, pan, bender range (RPN 0). */
    const controller = (ch, n, v) => {
      if (n === 7 || n === 10) for (let p = 0; p < 9; p++) if (mem.get(AT.system + 0x0d + p) === ch) { mem.set(AT.parts + p * 16 + (n === 7 ? 8 : 9), Math.floor(n === 7 ? (v * 100) / 127 : (v * 2) / 17)); changed.parts.add(p); }
      for (const p of PARTS) if (mem.get(AT.system + 0x0d + p) === ch) {
        if (n === 100 || n === 101) rpn[p][101 - n] = v; else if (n === 6 && !rpn[p][0] && !rpn[p][1]) { mem.set(AT.parts + p * 16 + 4, Math.min(24, v)); changed.parts.add(p); }
      }
    };
    return {
      mem, get, known: (p) => !unknown[p].size, news: () => { const n = changed; changed = { parts: new Set(), tones: new Set() }; return n; },
      handle(b) {
        if (blind && (b[0] & 0xf0) === 0xb0) controller(b[0] & 15, b[1], b[2]);
        if (places && (b[0] & 0xf0) === 0xc0) { ext.simProgram(b, { mem, get, put, tone }); return []; }
        if ((b[0] & 0xf0) === 0xc0) { for (const p of PARTS) if (mem.get(AT.system + 0x0d + p) === (b[0] & 15)) { put(AT.parts + p * 16, get(AT.timbres + b[1] * 8, 7)); changed.parts.add(p); loadPart(p); } if (blind) cfg.power.program?.(b[0] & 15, (p, o, v) => mem.set(AT.parts + p * 16 + o, v)); return []; }
        if (!isLa(b)) return b[0] === 0xf0 ? [] : null;
        if (b[4] === 0x12) { apply(b); return []; }
        if (b[4] !== 0x11 || blind) return [];
        const at = addrToInt(Array.from(b.slice(5, 8))), size = addrToInt(Array.from(b.slice(8, 11)));
        if (!mem.has(at)) return [];
        const out = [];
        for (let i = 0; i < size && mem.has(at + i); i += 256) { let n = 0; while (n < 256 && i + n < size && mem.has(at + i + n)) n++; out.push(dt1(MODEL, b[2], intToAddr(at + i, 3), Array.from(get(at + i, n)))); }
        return out;
      },
    };
  }
  def._test = { copyOf, everything, pageOf, simulator, ext, target, toneParams, setupParams, rhythmParams, systemParams, timbreParams, initTone, initSetup, initRhythm, cleanTone, cleanSetup, cleanRhythm, writeTone, writeSetup, writeRhythm, TR, pOf, imageOf, top };
  return def;
}
