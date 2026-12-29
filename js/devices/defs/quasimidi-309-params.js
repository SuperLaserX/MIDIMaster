// Quasimidi Rave-O-Lution 309, OS 2.0E: every value and the text the unit shows for it, read from its display in an
// emulator (tools/quasimidi/sweep309.mjs); addresses: docs/devices/quasimidi-raveolution.md.
import { FORMAT_309, protocol } from './quasimidi-common.js';
import * as L from './quasimidi-309-data.js';
import { byteName } from '../generic/namefield.js';

export const S = protocol(0x25, (h, m) => (h >= 0x50 && h <= 0x63) || h === 4 || h === 0x77 || (h >= 0x15 && h <= 0x24 && m > 1 && m < 0x65)); // these go as half bytes
export const FORMAT = FORMAT_309;
export const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const PARTS = ['Kick', 'Snare', 'Hihat', 'Perc', 'Bass'];
export const TYPES = [...PARTS, 'Ext'];

/** The expansion boards of the open unit, from its identity answer: { drum, synth, io }; null while they are not known. */
const boards = new WeakMap();
const unitKey = (ctx) => ctx?.loaded ?? ctx?.loadedKeys;
export const boardsOf = (ctx) => boards.get(unitKey(ctx)) ?? null;
export const setBoards = (ctx, b) => { const k = unitKey(ctx); if (k && b) boards.set(k, b); };
export const readBoards = (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[4] === 2 && raw[5] === 0x3f && raw[6] === 0x25 ? { drum: !!raw[7], synth: !!raw[8], io: !!raw[9], version: String.fromCharCode(...raw.slice(10, 14)) } : null);
const without = (ctx, board) => { const b = boardsOf(ctx); return !!b && !b[board]; };

const OFF_ON = [[0, 'OFF'], [1, 'ON']];
const two = (n) => String(n).padStart(2, '0');
const list = (names) => names.map((x, i) => [i, `${i} ${x}`]);
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
export const panText = (v) => (v <= 3 ? 'OUT2' : v < 64 ? `L${64 - v}` : v === 64 ? 'Centre' : v < 125 ? `R${v - 64}` : v === 125 ? 'OUT1' : v === 126 ? 'OUT3' : 'OUT4');
const pan = { min: 3, max: 127, format: panText, help: 'The ends send the part to one output only: OUT1, OUT2, and OUT3 and OUT4 with the In/Out module', dynamic: (_d, ctx) => ({ max: without(ctx, 'io') ? 125 : 127 }) };
const g = (group, ps) => ps.map((p) => ({ group, ...p }));

// ------------------------------------------------------------------ sounds: 32 bytes, and the kind of part here
export const RAW = 32, SOUND = 33, KIND = 32, EXT = 5;
const WAVES = [L.WAVES_KICK, L.WAVES_SNARE, L.WAVES_HIHAT, null, L.WAVES_BASS], PLAIN = [26, 25, 7, 10, 28];
/** What a sound plays, as its page 1 shows it. */
export const waveName = (d) => (d[KIND] === 3 ? `Percussion set ${d[2]}` : d[KIND] === EXT ? (d[2] ? L.WAVES_BASS[d[2] - 1] ?? '' : 'Input') : WAVES[d[KIND]]?.[d[2]] ?? '');
const FEET = ["32'", "16'", "8'", "4'", "2'"];
/** The Tune page of the Bass part: an octave, and up to half an octave away from it. */
export const footText = (v) => { const k = Math.floor((v + 15) / 32), r = Math.floor((v - 32 * k) * 3.125); return `${FEET[k]}${r ? ` ${r > 0 ? '+' : ''}${r}%` : ''}`; };
export const LFO_WAVES = ['Sine', 'Saw up', 'Saw down', 'Square', 'Random'];
export const RATES = { 121: '1/16', 122: '1/8', 123: '1/4', 124: '1/2', 125: '1/1', 126: '1/0', 127: '1/64' };
/** Controllers that move a sound's value, as the unit takes and sends them. */
export const CC = { 1: 0x16, 5: 0x1b, 7: 0x07, 10: 0x04, 11: 0x03, 12: 0x02, 14: 0x08, 15: 0x0a, 16: 0x0b, 17: 0x0c, 18: 0x0d, 19: 0x0e, 20: 0x0f, 21: 0x10, 22: 0x11, 23: 0x12, 24: 0x13, 25: 0x1d, 26: 0x16, 27: 0x14, 28: 0x15, 29: 0x17, 30: 0x18, 31: 0x19, 91: 0x05, 93: 0x06 };
const TRACK = [[1, 'INT'], [2, 'EXT'], [3, 'I+E']];
const SETS = (ctx) => range(without(ctx, 'drum') ? 10 : 20, (i) => [i, `Set ${i}`]);

/** The settings of a sound that starts at byte `at`; kindOf(d): the kind of part. pre: put before each key. */
export function soundParams(at, kindOf, pre = '') {
  const synth = (d) => kindOf(d) >= 4, bass = (d) => ({ hidden: !synth(d) }), noLfo = (d, ctx) => !synth(d) && without(ctx, 'drum');
  const rest = (d, ctx) => ({ hidden: kindOf(d) === 3 && without(ctx, 'drum') });
  const o = (x) => at + x;
  return [
    ...g('Instrument', [
      { key: 'wave', label: 'Instrument', offset: o(2), options: list(L.WAVES_BASS), dynamic: (d, ctx) => {
        const k = kindOf(d);
        if (k === 3) return { label: 'Percussion set', options: SETS(ctx) };
        if (k === EXT) return { label: 'Wave', options: [[0, 'Input'], ...L.WAVES_BASS.map((x, i) => [i + 1, `${i + 1} ${x}`])], help: 'Input: the audio input of the In/Out module. A wave needs the synth expansion' };
        const n = without(ctx, k === 4 ? 'synth' : 'drum') ? PLAIN[k] : WAVES[k].length;
        return { label: k === 4 ? 'Wave' : 'Instrument', options: list(WAVES[k]).slice(0, n), help: `The ones from ${PLAIN[k]} up need the ${k === 4 ? 'synth' : 'drum'} expansion` };
      } },
      { key: 'level', label: 'Level', offset: o(3) },
      { key: 'tune', label: 'Tune', offset: o(8), dynamic: (d) => (synth(d) ? { format: footText } : { format: signed, hidden: kindOf(d) === 3 }) },
      { key: 'glide', label: 'Glide', offset: o(0x1b), dynamic: bass },
      { key: 'accent', label: 'Accent', offset: o(0x1d), help: 'How much the velocity changes level and tone. It works most at 64' },
      { key: 'hold', label: 'Hold pedal', offset: o(0x1e), options: OFF_ON, dynamic: bass },
    ]),
    ...g('Filter', [
      { key: 'fType', label: 'Type', offset: o(9), options: [[0, 'LP24'], [1, 'LP12'], [2, 'HP12']], dynamic: (d, ctx) => ({ hidden: !synth(d) || without(ctx, 'synth') }), help: 'Needs the synth expansion' },
      { key: 'drive', label: 'Drive', offset: o(0x0a), format: (v) => String(v - 27) }, { key: 'cutoff', label: 'Cutoff', offset: o(0x0b) }, { key: 'q', label: 'Resonance', offset: o(0x0c) },
      { key: 'fEnv', label: 'Envelope amount', offset: o(0x12), help: 'EnvMod on the unit' }, { key: 'fVel', label: 'Velocity amount', offset: o(0x13), help: 'DynMod on the unit' },
    ]),
    ...g('Envelope', [
      { key: 'eA', label: 'Attack', offset: o(0x0d) }, { key: 'eD', label: 'Decay', offset: o(0x0e) }, { key: 'eS', label: 'Sustain', offset: o(0x0f), dynamic: rest }, { key: 'eR', label: 'Release', offset: o(0x10), dynamic: rest },
      { key: 'gate', label: 'Level follows the key', offset: o(0x11), options: OFF_ON, dynamic: rest, help: 'VCAGate on the unit. ON: the envelope moves the filter only' },
    ]),
    ...g('LFO', [
      { key: 'lWave', label: 'Wave', offset: o(0x14), options: LFO_WAVES.map((x, i) => [i, x]) }, { key: 'lRate', label: 'Rate', offset: o(0x15), format: (v) => RATES[v] ?? String(v), help: 'The values from 121 up follow the tempo' }, { key: 'lDepth', label: 'Depth', offset: o(0x16) },
      { key: 'lPitch', label: 'To pitch', offset: o(0x17), dynamic: (d, ctx) => ({ hidden: kindOf(d) === 3 || noLfo(d, ctx) }) }, { key: 'lCut', label: 'To filter', offset: o(0x18) }, { key: 'lAmp', label: 'To level', offset: o(0x19) },
    ].map((p) => ({ dynamic: (d, ctx) => ({ hidden: noLfo(d, ctx) }), ...p }))),
    ...g('Mix', [
      { key: 'mix', label: 'Mix level', offset: o(7) }, { key: 'pan', label: 'Pan', offset: o(4), ...pan }, { key: 'fx1', label: 'FX1 send', offset: o(5) }, { key: 'fx2', label: 'FX2 send', offset: o(6) },
      { key: 'track', label: 'Sequencer plays', offset: o(0), bits: 2, options: TRACK, dynamic: (d) => (kindOf(d) === EXT ? { label: 'Trigger', bits: 3, options: ['Off', ...PARTS, 'MIDI', 'Loop track 2'].map((x, i) => [i, x]), help: 'What opens the envelope of the input' } : {}), help: 'TrckMode on the unit: its own sound, MIDI OUT or both' },
    ]),
  ].map((p) => ({ ...p, key: pre + p.key }));
}
export const SOUND_PARAMS = soundParams(0, (d) => d[KIND]);

/** A plain sound of a kind of part, ours: an open filter, a short envelope. */
export function initSound(type = 4) {
  const d = new Uint8Array(SOUND);
  d.set([1, 0, 0, 110, 64, 0, 0, 100, 64, 0, 27, 127, 0, 0, type > 3 ? 90 : 64, type > 3 ? 100 : 0, 10, 0, 0, 0, 0, 40, 0, 40, 0, 0, 0, 0, 0x1a, 64, 1, 0]);
  if (type === EXT) d[0] = 0;
  d[KIND] = type;
  return d;
}
/** Keeps every value where the unit can show it. */
export function cleanSound(d) {
  const o = Uint8Array.from(d), k = o[KIND] = Math.min(4, o[KIND] ?? 4);
  if (!(o[0] & 3)) o[0] |= 1;
  o[2] = Math.min(o[2], k === 3 ? 19 : WAVES[k].length - 1);
  for (const [at, max] of [[0x09, 2], [0x11, 1], [0x14, 4], [0x1e, 1]]) o[at] = Math.min(o[at], max);
  o[4] = Math.max(3, o[4]);
  return o;
}

// ------------------------------------------------------------------ parts: what the unit plays now
export const ROW = 8, MULTI = 5 * ROW;
export const partAt = (i) => ROW * i;
/** The user sounds of a part, by number and by what they play. now: { value, name } of the part's sound. */
export function soundChoices(type, ctx, now = null) {
  const mine = ctx?.names?.sound;
  return range(type < 4 && without(ctx, 'drum') ? 64 : 128, (n) => [n, `${two(n)} ${mine?.get?.(`${type}:${n}`) ?? (now?.value === n ? now.name : '')}`.trim()]);
}
export const MULTI_PARAMS = PARTS.flatMap((label, i) => {
  const at = partAt(i);
  return [
    { key: `s${i}`, label: 'Sound', offset: at + 1, options: soundChoices(i), dynamic: (d, ctx) => ({ options: soundChoices(i, ctx, { value: d[at + 1], name: waveName(Uint8Array.from([...d.slice(at, at + ROW), ...Array(24).fill(0), i])) }) }), role: 'patch' },
    { key: `l${i}`, label: 'Level', offset: at + 7 }, { key: `a${i}`, label: 'Pan', offset: at + 4, ...pan }, { key: `x${i}`, label: 'FX1 send', offset: at + 5 }, { key: `y${i}`, label: 'FX2 send', offset: at + 6 },
    { key: `q${i}`, label: 'Sequencer plays', offset: at, bits: 2, options: TRACK },
  ].map((p) => ({ section: `p${i}`, group: label, ...p }));
});
export function initMulti() { const d = new Uint8Array(MULTI); for (let i = 0; i < 5; i++) d.set(initSound(i).slice(0, ROW), partAt(i)); return d; }

// ------------------------------------------------------------------ patterns: 5 tracks of 8 bytes; the last byte is the groove
export const PATTERN = 40, T = 8;
export const GROOVES = ['0%', '12%', '25%', '37%', '50%', '62%', '75%', '87%', '100%'];
export const EXP_MOTIFS = 38;
const motifText = (b, n) => (b === 1 && !n ? 'None' : `${['USR', 'ROM', 'EXP'][b]} ${two(n)}`);
const motifChoices = (ctx) => [0, 1, 2].filter((b) => b < 2 || !without(ctx, 'drum')).flatMap((b) => range(b < 2 ? 100 : EXP_MOTIFS, (n) => [b << 7 | n, b || ctx?.names?.motif?.get?.(`0:${n}`) !== '-' ? motifText(b, n) : `${motifText(b, n)} (empty)`]));
export const PATTERN_PARAMS = [
  ...PARTS.flatMap((label, i) => {
    const at = T * i;
    return [
      { key: `o${i}`, label: 'Motif', offset: at, bytes: [at, at + 2], get: (d) => (d[at] & 3) << 7 | d[at + 2], set: (d, v) => { d[at] = v >> 7; d[at + 2] = v & 127; }, options: motifChoices(null), dynamic: (_d, ctx) => ({ options: motifChoices(ctx) }), help: 'EXP motifs come with the drum expansion' },
      { key: `s${i}`, label: 'Sound', offset: at + 1, options: soundChoices(i), dynamic: (_d, ctx) => ({ options: soundChoices(i, ctx) }) },
      { key: `l${i}`, label: 'Level', offset: at + 3 }, { key: `a${i}`, label: 'Pan', offset: at + 4, ...pan }, { key: `x${i}`, label: 'FX1 send', offset: at + 5 }, { key: `y${i}`, label: 'FX2 send', offset: at + 6 },
    ].map((p) => ({ section: `p${i}`, group: label, ...p }));
  }),
  { key: 'groove', label: 'Groove', section: 'groove', group: 'Whole pattern', offset: 4 * T + 7, shift: 1, bits: 4, max: 8, options: GROOVES.map((x, v) => [v, x]), help: 'Shuffle of the whole pattern' },
];
export function initPattern() { const d = new Uint8Array(PATTERN); for (let i = 0; i < 5; i++) d.set([1, 0, 0, 100, 64, 0, 0, 0], T * i); return d; }

// ------------------------------------------------------------------ percussion sets: 12 instruments of 6 bytes
export const SET = 72, SET_COUNT = 20, KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const percList = list(L.PERC);
export const SET_PARAMS = KEYS.flatMap((_, i) => {
  const at = 6 * i;
  return [
    { key: `i${i}`, label: 'Instrument', offset: at, options: percList, dynamic: (_d, ctx) => (without(ctx, 'drum') ? { options: percList.slice(0, 128) } : {}), help: 'The ones from 128 up need the drum expansion' },
    { key: `t${i}`, label: 'Tune', offset: at + 5, format: signed }, { key: `l${i}`, label: 'Level', offset: at + 1 }, { key: `a${i}`, label: 'Pan', offset: at + 2, ...pan }, { key: `x${i}`, label: 'FX1 send', offset: at + 3 }, { key: `y${i}`, label: 'FX2 send', offset: at + 4 },
  ].map((p) => ({ section: 'set', group: 'Percussion set', ...p }));
});
export function initSet() { const d = new Uint8Array(SET); for (let i = 0; i < 12; i++) d.set([i, 100, 64, 0, 0, 64], 6 * i); return d; }

// ------------------------------------------------------------------ song settings: tempo, pads, effects, the two Ext parts
export const COMMON = 63, N = 8, X = N + COMMON, SONG = X + 2 * RAW; // here: 8 characters of name, the settings, two sounds
export const FX1 = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Pan delay'];
export const FX2 = ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback chorus', 'Flanger', 'Short delay', 'Feedback delay'];
const pattern = range(100, (i) => [i, `P${two(i)}`]);
const pads = [
  ...g('Pads 1 to 8: pattern', range(8, (i) => ({ key: `pad${i + 1}`, label: `Pad ${i + 1}`, offset: N + 0x17 + i, options: pattern }))),
  ...g('Pads 9 to 16: loop track', range(8, (i) => {
    const trk = N + 0x2f + i, bank = N + 0x27 + i, mot = N + 0x1f + i, n = i + 9;
    return [
      { key: `trk${n}`, label: `Pad ${n} track`, offset: trk, options: PARTS.map((x, v) => [v, x]), lineStart: true, relayout: true, keepNext: true },
      { key: `mot${n}`, label: `Pad ${n} motif`, offset: mot, bytes: [bank, mot], get: (d) => (d[bank] & 3) << 7 | d[mot], set: (d, v) => { d[bank] = v >> 7; d[mot] = v & 127; }, options: motifChoices(null), dynamic: (_d, ctx) => ({ options: motifChoices(ctx) }), keepNext: true },
      { key: `snd${n}`, label: `Pad ${n} sound`, offset: N + 0x37 + i, options: soundChoices(4), dynamic: (d, ctx) => ({ options: soundChoices(Math.min(4, d[trk]), ctx) }) },
    ];
  }).flat()),
  ...g('Velocity buttons', range(4, (i) => ({ key: `vel${i + 1}`, label: `Pad ${i + 9} velocity`, offset: N + 3 + i }))),
];
const S1 = (section, ps) => ps.map((p) => ({ section, ...p }));
const ext = (n) => soundParams(X + RAW * (n - 1), () => EXT, `e${n}`).map((p) => ({ ...p, ...p.dynamic?.(null, null), section: `ext${n}`, dynamic: (d, ctx) => { const v = p.dynamic?.(d, ctx) ?? {}; return { ...v, hidden: v.hidden || (without(ctx, 'io') && without(ctx, 'synth')) }; } }));
export const SONG_PARAMS = [
  ...S1('main', [
    { key: 'tempo', label: 'Tempo (BPM)', group: 'Song', offset: N, bytes: [N, N + 1], min: 50, max: 250, control: 'number', get: (d) => d[N] << 1 | (d[N + 1] & 1), set: (d, v) => { d[N] = v >> 1; d[N + 1] = (d[N + 1] & 0x7e) | (v & 1); } },
    { key: 'groove', label: 'Groove', group: 'Song', offset: N + 1, shift: 1, bits: 4, max: 8, options: GROOVES.map((x, v) => [v, x]), help: 'The groove that plays now. A pattern brings its own' },
    { key: 'octave', label: 'Keyboard octave', group: 'Song', offset: N + 8, options: range(5, (i) => [36 + 12 * i, `+${i}`]), help: 'Of the small keyboard on the unit' },
    { key: 'gate', label: 'Gate button', group: 'Song', offset: N + 7, options: range(4, (i) => [i, `Pad ${i + 13}`]), help: 'The length the step recorder writes' },
    { key: 'velo', label: 'Velocity button', group: 'Song', offset: N + 2, options: range(4, (i) => [i, `Pad ${i + 9}`]), help: 'The velocity the step recorder writes' },
  ]),
  ...S1('pads', pads),
  ...S1('fx', [
    ...g('FX1: room and delay', [{ key: 'f1', label: 'Type', offset: N + 9, options: FX1.map((x, i) => [i, x]), relayout: true }, { key: 'f1l', label: 'Level', offset: N + 0x0a }, { key: 'f1t', label: 'Time', offset: N + 0x0b }, { key: 'f1f', label: 'Feedback', offset: N + 0x0c, dynamic: (d) => ({ hidden: d[N + 9] < 6 }) }]),
    ...g('FX2: chorus and delay', [{ key: 'f2', label: 'Type', offset: N + 0x0d, options: FX2.map((x, i) => [i, x]), relayout: true }, { key: 'f2l', label: 'Level', offset: N + 0x0e }, { key: 'f2t', label: 'Time', offset: N + 0x10 }, { key: 'f2f', label: 'Feedback', offset: N + 0x0f },
      ...[['f2r', 'Rate', 0x11], ['f2d', 'Depth', 0x12]].map(([key, label, at]) => ({ key, label, offset: N + at, dynamic: (d) => ({ hidden: d[N + 0x0d] > 5 }) }))]),
    ...g('EQ', [{ key: 'e1g', label: 'Low gain', offset: N + 0x13, format: signed }, { key: 'e1f', label: 'Low frequency', offset: N + 0x14 }, { key: 'e2g', label: 'High gain', offset: N + 0x15, format: signed }, { key: 'e2f', label: 'High frequency', offset: N + 0x16 }]),
  ]),
  ...ext(1), ...ext(2),
];
export function initSong() {
  const d = new Uint8Array(SONG);
  d.set(Array.from('INIT    ', (c) => c.charCodeAt(0)));
  d.set([60, 0, 2, 32, 64, 96, 127, 2, 36, 3, 80, 80, 40, 0, 64, 32, 64, 3, 7, 64, 30, 64, 90, 0, 1, 2, 3, 4, 5, 6, 7, 1, 2, 3, 4, 1, 2, 3, 4, ...Array(8).fill(1), 0, 1, 2, 3, 0, 1, 2, 3, ...Array(8).fill(0)], N);
  for (const i of [0, 1]) { const e = initSound(EXT); e[4] = i ? 125 : 3; d.set(e.slice(0, RAW), X + RAW * i); }
  return d;
}
export const songName = { ...byteName({ length: 8 }), help: 'Up to 8 characters: letters, digits and signs without accents' };

// ------------------------------------------------------------------ system
export const SYSTEM = 10;
export const SYSTEM_PARAMS = [
  ...g('Tuning', [{ key: 'tune', label: 'Master tune', offset: 9, format: signed }]),
  ...g('MIDI', [
    { key: 'chan', label: 'System channel', offset: 0, options: range(16, (i) => [i, String(i + 1)]), help: 'The Kick part receives here, the other parts on the channels after it. It is also the device number of SysEx messages' },
    { key: 'local', label: 'Local', offset: 1, options: OFF_ON }, { key: 'sync', label: 'Sync', offset: 2, options: [[0, 'Internal'], [1, 'External (MIDI)']] },
    { key: 'rxPc', label: 'Receive program change', offset: 3, options: OFF_ON }, { key: 'rxCc', label: 'Receive controllers', offset: 4, options: OFF_ON },
    { key: 'txPc', label: 'Send program change', offset: 5, options: OFF_ON }, { key: 'txCc', label: 'Send controllers', offset: 6, options: OFF_ON }, { key: 'txClk', label: 'Send clock', offset: 7, options: OFF_ON },
  ]),
  ...g('Panel', [{ key: 'metro', label: 'Metronome', offset: 8, options: OFF_ON, help: 'When a pattern is recorded' }]),
];
export const initSystem = () => Uint8Array.from([0, 1, 0, 1, 1, 1, 1, 1, 1, 64]);
