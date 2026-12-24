// Casio CZ-5000 (1985): the CZ-101's phase-distortion tone with 8 voices of two lines (16 of one), 32 presets, 32 memories,
// tone mix, key split, a mode of up to 8 one-voice channels (M.MODE) and an 8-track sequencer.
//
// The external program ROM holds the MIDI code and was read and run in parts (tools/casio/cz5000_parts.mjs); the processors'
// own ROMs are not available, so the unit as a whole was never run. docs/devices/casio-cz5000.md says what rests on what.
//
// - SysEx (receiver 0x7ADB): `F0 44 00 00 7n`, n the receive channel, then
//     10 pp 7n 31 F7          asks for tone pp, as on the CZ-101; answered in NORMAL mode only
//     20 pp <256 nibbles> F7  stores tone pp (memories, or 60 the tone being edited); nothing is answered with PROTECT on
//     14 61 (7n 31 ...) F7    asks for the sequence memory: one `7n 31` for each block of 128 bytes
//     24 61 <nibbles> F7      stores it, but the unit first clears its memory for about 97 ms without reading MIDI: the
//                             sender has to stop inside the message, which a MIDI port here cannot do. Not sent.
//     40 / 41 bend range, transpose; 43 / 44 glide note, time; 45 modulation depth; 46 v ch level; 47 glide on a channel
//   pp: 00-1F presets, 20-3F memories, 60 the tone being edited. The CZ-101's command 19 (status) does not exist here.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { TONE_SIZE, TONE_PARAMS, TONE_SECTIONS, TONE_LAYOUT, TONE_GROUPINFO, LINES, BY_KEY, fixDirections, initTone, toneToCommon, toneFromCommon } from './casio-cz-tone.js';
import { EDIT, requestTone, storeTone, decodeTone, isToneReply, isToneStore, isAck, setting, transposeByte } from './casio-cz101.js';

/** The preset tones, from the owner's manual (p. 11). */
export const PRESET_NAMES = [
  'BRASS ENS.1', 'STRING ENS.1', 'JAZZ ORGAN', 'WHISTLE', 'FAT BASS', 'VIBRAPHONE', 'SYNTH.DRUMS', 'HUMAN VOICE',
  'SYNTH.BRASS', 'STRING ENS.2', 'ELEC.PIANO', 'FLUTE', 'SYNTH.BASS', 'CRISPY XYLOPHONE', 'STEEL DRUM', 'FAIRY TALE',
  'BRASS ENS.2', 'SYNTH.STRINGS', 'ACCORDION', 'BLUES HARMONICA', 'ELEC.GUITAR', 'SYNTH.GLOCKENSPIEL', 'SYNTH.PERCUSSION', 'CARILLON',
  'TRUMPET', 'VIOLIN', 'FANTASTIC ORGAN', 'DOUBLE REED', 'METALLIC SOUND', 'CARIMBA', 'CONGA', 'TYPHOON SOUND',
];
export const COUNT = 32;
export const BANKS = [[0x20, 'Memory'], [0x00, 'Preset']];
export const placeLabel = (i) => `${'ABCD'[(i >> 3) & 3]}-${(i & 7) + 1}`;
export const toneLabel = (pp) => (pp === EDIT ? 'edit buffer' : pp < 0x20 ? `Preset ${placeLabel(pp)} ${PRESET_NAMES[pp]}` : `Memory ${placeLabel(pp - 0x20)}`);
const PROGRAMS = [0x20, 0x00].flatMap((b) => Array.from({ length: COUNT }, (_, i) => [b + i, toneLabel(b + i)]));

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const head = (ch) => [0xf0, 0x44, 0x00, 0x00, 0x70 | (ch & 15)];
const nibblesOf = (d) => Array.from(d).flatMap((x) => [x & 15, x >> 4]);
const isCz = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x44 && raw[2] === 0 && raw[3] === 0 && (raw[4] & 0xf0) === 0x70;
const pc = (ch, pp) => [0xc0 | (ch & 15), pp];
const cc = (ch, n, v) => [0xb0 | (ch & 15), n, v];
/** A setting of one channel (46 level, 47 glide): it carries the channel, whatever the receive channel is. */
const partSetting = (ch, ...bytes) => [...head(ch), ...bytes, 0xf7];

// ------------------------------------------------------------------ the sequence memory
// 14 KB: eight track headers of 13 bytes (flags, POLY, pointers to the start, the place reached and the end, counters),
// then the tracks' events. The unit sends it up to the end of track 8 in blocks of 128 bytes.
export const SEQ_SIZE = 0x3800;
const BLOCK = 128, SEQ_BLOCKS = SEQ_SIZE / BLOCK, SEQ_AT = 0x8800, HEAD = 13, EVENTS = 8 * HEAD;
export const requestSequence = (ch) => [...head(ch), 0x14, 0x61, ...Array.from({ length: SEQ_BLOCKS }, () => [0x70 | (ch & 15), 0x31]).flat(), 0xf7];
/** The unit's answer: `30`, a block, then `7n 32` and a block for each further one. */
export function isSequenceReply(raw) {
  if (!isCz(raw) || raw[5] !== 0x30 || raw[raw.length - 1] !== 0xf7) return false;
  const n = (raw.length - 5) / (2 * BLOCK + 2); // 30 + 256 for the first block, 7n 32 + 256 for the others, F7
  if (!Number.isInteger(n) || n < 1 || n > SEQ_BLOCKS) return false;
  for (let k = 1; k < n; k++) if ((raw[4 + k * 258] & 0xf0) !== 0x70 || raw[5 + k * 258] !== 0x32) return false;
  return true;
}
const isLongSequence = (raw) => raw?.length > 263 && isSequenceReply(raw);
export const isSequenceStore = (raw) => isCz(raw) && raw[5] === 0x24 && raw[6] === 0x61 && raw.length > 8 && (raw.length - 8) % (2 * BLOCK) === 0 && raw.length <= 8 + 2 * SEQ_SIZE && raw[raw.length - 1] === 0xf7;
/** The 14 KB of a sequence message; what the unit left out is FF, as in its own memory. */
export function decodeSequence(raw) {
  const reply = isSequenceReply(raw);
  if (!reply && !isSequenceStore(raw)) throw new Error('Not a CZ-5000 sequence message.');
  const d = new Uint8Array(SEQ_SIZE).fill(0xff);
  const n = reply ? (raw.length - 5) / 258 : (raw.length - 8) / 256;
  for (let k = 0; k < n; k++) { const at = reply ? 6 + k * 258 : 7 + k * 256; for (let i = 0; i < BLOCK; i++) d[k * BLOCK + i] = raw[at + 2 * i] | (raw[at + 2 * i + 1] << 4); }
  return d;
}
const word = (d, o) => d[o] | (d[o + 1] << 8);
/** {recorded, poly, bytes, end} of a track (0-7). */
export function trackInfo(d, t) {
  const o = t * HEAD;
  const [start, end] = [word(d, o + 3), word(d, o + 7)];
  const bytes = end >= start && start >= SEQ_AT + EVENTS && end < SEQ_AT + SEQ_SIZE ? end - start : 0;
  return { recorded: !!(d[o] & 4), poly: d[o + 1], bytes, end: bytes || end >= SEQ_AT ? end - SEQ_AT : 0 };
}
const usedBlocks = (d) => { const last = trackInfo(d, 7).end; let at = d.length - 1; while (at > 0 && d[at] === 0xff) at--; return Math.max(1, Math.min(SEQ_BLOCKS, Math.ceil(Math.max(at + 1, last > 0 && last < SEQ_SIZE ? last + 1 : 0) / BLOCK))); };
export const storeSequence = (ch, d) => [...head(ch), 0x24, 0x61, ...nibblesOf(d.subarray(0, usedBlocks(d) * BLOCK)), 0xf7];
/** Eight empty tracks: each points at an end mark. */
export function initSequence() {
  const d = new Uint8Array(SEQ_SIZE).fill(0xff);
  for (let t = 0; t < 8; t++) { const at = SEQ_AT + EVENTS + t; d.set([0, 1, 0, at & 255, at >> 8, at & 255, at >> 8, at & 255, at >> 8, 0, 0, 0, 0], t * HEAD); }
  return d;
}
const SEQ_PARAMS = Array.from({ length: 8 }, (_, t) => {
  const base = { group: `Track ${t + 1}`, section: 'tracks', offset: t * HEAD, size: 1, readOnly: true, set: () => {} };
  const empty = (d) => !trackInfo(d, t).recorded;
  return [
    { ...base, key: `rec${t}`, label: 'Recorded', options: [[0, 'No'], [1, 'Yes']], get: (d) => (trackInfo(d, t).recorded ? 1 : 0) },
    { ...base, key: `poly${t}`, label: 'POLY', min: 0, max: 255, get: (d) => trackInfo(d, t).poly, dynamic: (d) => ({ hidden: empty(d) }) },
    { ...base, key: `bytes${t}`, label: 'Bytes', min: 0, max: SEQ_SIZE, get: (d) => trackInfo(d, t).bytes, dynamic: (d) => ({ hidden: empty(d) }) },
  ];
}).flat();
const SEQ_FAMILY = 'casio-cz5000-sequence';
const sequenceName = (d) => { const n = Array.from({ length: 8 }, (_, t) => trackInfo(d, t)).filter((x) => x.recorded).length; return n ? `Sequence, ${n} track${n > 1 ? 's' : ''}` : 'Empty sequence'; };
const seqToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: sequenceName(d), extra: { family: SEQ_FAMILY, model: SEQ_FAMILY, memory: toBase64(d), match: hashBytes(d) } });
function seqFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === SEQ_FAMILY && c.extra.memory) { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.memory), report: r }; }
  r.dropped.push('the sequence of another model (they do not translate)');
  return { data: Uint8Array.from(base?.length ? base : initSequence()), report: r };
}

// ------------------------------------------------------------------ the settings that MIDI can set
// The unit reports none of them: the page is the editor's own copy.
export const PLAY_SIZE = 12 + 8 * 3;
const B = { mono: 0, channels: 1, solo: 2, key: 3, tune: 4, bend: 5, glideNote: 6, glideTime: 7, depth: 8, portTime: 9, local: 10 };
const partAt = (i, k) => 12 + 3 * i + k; // k: 0 tone, 1 level, 2 slide
export function initPlay() { const d = new Uint8Array(PLAY_SIZE); d.set([0, 8, 0, 5, 64, 3, 24, 15, 25, 25, 1, 0]); for (let i = 0; i < 8; i++) d.set([i, 15, 0], partAt(i, 0)); return d; }
const KEYS = ['G', 'Ab', 'A', 'Bb', 'B', 'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#'];
const onOff = [[0, 'Off'], [1, 'On']];
const common = { section: 'common', size: 1 };
const inMono = (i) => (d) => ({ hidden: !d[B.mono] || i >= d[B.channels] });
export const PLAY_PARAMS = [
  { ...common, key: 'mono', label: 'MIDI mode on the unit', group: 'Mode', offset: B.mono, options: [[0, 'P.MODE'], [1, 'M.MODE']], relayout: true, help: 'Select what the unit\'s MIDI page shows: only its panel can switch it. P.MODE: one tone on one channel. M.MODE: up to eight channels, one note each.' },
  { ...common, key: 'channels', label: 'Channels', group: 'Mode', offset: B.channels, min: 1, max: 8, relayout: true, dynamic: (d) => ({ hidden: !d[B.mono] }), help: 'CC 126. How many channels play, from the receive channel up.' },
  { ...common, key: 'solo', label: 'Solo', group: 'Mode', offset: B.solo, options: onOff, control: 'switch', dynamic: (d) => ({ hidden: !!d[B.mono] }), help: 'CC 126 / 127: one note at a time.' },
  { ...common, key: 'key', label: 'Key Transpose', group: 'Pitch', offset: B.key, options: KEYS.map((n, i) => [i, i === 5 ? 'C (0)' : `${n} (${i > 5 ? '+' : ''}${i - 5})`]) },
  { ...common, key: 'tune', label: 'Master Tune', group: 'Pitch', offset: B.tune, min: 0, max: 127, bias: 0, format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), help: 'CC 6.' },
  { ...common, key: 'bend', label: 'Bend Range', group: 'Pitch', offset: B.bend, min: 0, max: 12, help: 'Semitones.' },
  { ...common, key: 'glideNote', label: 'Glide Note', group: 'Glide and Portamento', offset: B.glideNote, min: 0, max: 48, format: (v) => (v > 24 ? `+${v - 24}` : String(v - 24)), help: 'Semitones from the key played: where a glide starts.' },
  { ...common, key: 'glideTime', label: 'Glide Time', group: 'Glide and Portamento', offset: B.glideTime, min: 0, max: 99 },
  { ...common, key: 'portTime', label: 'Portamento Time', group: 'Glide and Portamento', offset: B.portTime, min: 0, max: 99, help: 'CC 5.' },
  { ...common, key: 'depth', label: 'Modulation Depth', group: 'Play', offset: B.depth, min: 0, max: 99, help: 'The vibrato with the wheel all the way up.' },
  { ...common, key: 'local', label: 'Keyboard (Local)', group: 'Play', offset: B.local, options: onOff, control: 'switch', help: 'CC 122. Off: the keyboard plays MIDI only.' },
  ...Array.from({ length: 8 }, (_, i) => [
    { key: `tone${i}`, label: 'Tone', offset: partAt(i, 0), options: PROGRAMS, help: i ? undefined : 'In P.MODE: the tone selected.' },
    { key: `level${i}`, label: 'Level', offset: partAt(i, 1), min: 0, max: 15, dynamic: inMono(i), help: 'Works in M.MODE.' },
    { key: `slide${i}`, label: 'Portamento / Glide', offset: partAt(i, 2), options: [[0, 'Off'], [1, 'Portamento'], [2, 'Glide']], help: 'On the unit one switches the other off.' },
    { key: `ch${i}`, label: 'Channel', offset: 0, readOnly: true, options: Array.from({ length: 24 }, (_, c) => [c, c < 16 ? String(c + 1) : 'None']), get: () => i, set: () => {},
      dynamic: (d, ctx) => { const c = chOf(ctx) + i; return { options: [[i, c < 16 ? String(c + 1) : 'None (past 16)']] }; }, help: 'Follows the receive channel, which only the panel sets.' },
  ].map((p) => ({ size: 1, section: `p${i + 1}`, group: `Part ${i + 1}`, part: i, ...(i ? { dynamic: inMono(i) } : {}), ...p,
    ...(p.key.startsWith('ch') && i ? { dynamic: (d, ctx) => ({ ...p.dynamic(d, ctx), ...inMono(i)(d) }) } : {}) }))).flat(),
];
const partsOf = (d, ch) => Array.from({ length: d[B.mono] ? d[B.channels] : 1 }, (_, i) => i).filter((i) => ch + i < 16);
const slideMsgs = (d, i, ch) => { const v = d[partAt(i, 2)]; const c = ch + i; const off = [cc(c, 65, 0), partSetting(ch, 0x47, c)]; return v === 1 ? [off[1], cc(c, 65, 127)] : v === 2 ? [off[0], partSetting(ch, 0x47, 0x40 | c)] : off; };
const levelMsg = (d, i, ch) => partSetting(ch, 0x46, d[partAt(i, 1)], ch + i);
const partMsgs = (d, i, ch) => [pc(ch + i, d[partAt(i, 0)]), ...(d[B.mono] ? [levelMsg(d, i, ch)] : []), ...slideMsgs(d, i, ch)];
export function playMessage(p, d, ctx) {
  const ch = chOf(ctx);
  const i = p.part;
  if (i != null) {
    if (!partsOf(d, ch).includes(i)) return null;
    if (p.key.startsWith('tone')) return pc(ch + i, d[partAt(i, 0)]);
    if (p.key.startsWith('level')) return d[B.mono] ? levelMsg(d, i, ch) : null;
    return slideMsgs(d, i, ch);
  }
  switch (p.key) {
    case 'channels': return d[B.mono] ? cc(ch, 126, d[B.channels]) : null;
    case 'solo': return d[B.mono] ? null : d[B.solo] ? cc(ch, 126, 1) : cc(ch, 127, 0);
    case 'key': return setting(ch, 0x41, transposeByte(d[B.key]));
    case 'tune': return cc(ch, 6, d[B.tune]);
    case 'bend': return setting(ch, 0x40, d[B.bend]);
    case 'glideNote': return setting(ch, 0x43, d[B.glideNote] >= 24 ? d[B.glideNote] - 24 : 0x40 | (24 - d[B.glideNote]));
    case 'glideTime': return setting(ch, 0x44, d[B.glideTime]);
    case 'depth': return setting(ch, 0x45, d[B.depth]);
    case 'portTime': return cc(ch, 5, d[B.portTime]);
    case 'local': return cc(ch, 122, d[B.local] ? 127 : 0);
    default: return null; // the MIDI mode: the panel's
  }
}
export const allSettings = (d, ctx) => [...PLAY_PARAMS.filter((p) => p.part == null).map((p) => playMessage(p, d, ctx)).filter(Boolean), ...partsOf(d, chOf(ctx)).flatMap((i) => partMsgs(d, i, chOf(ctx)))];

const PLAY_FAMILY = 'casio-cz5000-play';
const playToCommon = (d) => ({
  model: COMMON_MODEL, kind: 'performance', keyMode: d[B.mono] ? 'multi' : 'single',
  parts: Array.from({ length: d[B.mono] ? d[B.channels] : 1 }, (_, i) => ({ on: true, channel: i, program: d[partAt(i, 0)], ...(d[B.mono] ? { level: d[partAt(i, 1)] / 15 } : {}) })),
  extra: { family: PLAY_FAMILY, model: PLAY_FAMILY, play: toBase64(d), match: hashBytes(d) },
});
function playFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === PLAY_FAMILY && c.extra.play) { d.set(fromBase64(c.extra.play).subarray(0, PLAY_SIZE)); r.mapped.push('the channels and settings (same model)'); return { data: d, report: r }; }
  const parts = (c.parts || []).filter((p) => p && p.on !== false);
  d[B.mono] = c.keyMode === 'multi' || parts.length > 2 ? 1 : 0;
  if (d[B.mono]) d[B.channels] = Math.max(1, Math.min(8, parts.length));
  r.mapped.push(d[B.mono] ? 'parts (M.MODE, one note each)' : 'one tone');
  if (d[B.mono]) parts.slice(0, 8).forEach((p, i) => { if (Number.isFinite(p.level)) d[partAt(i, 1)] = Math.max(0, Math.min(15, Math.round(p.level * 15))); });
  if (/split|dual|layer/.test(c.keyMode || '')) r.dropped.push('split / layer (set Tone Mix or Key Split on the unit)');
  if (parts.length > 8) r.dropped.push(`parts 9-${parts.length} (eight channels)`);
  if (parts.length) r.approximated.push('part tones: choose them (program numbers differ between instruments)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
/** The unit's side of the messages, as the program ROM answers them. `state.protect`: the PROTECT switch, `state.normal`: NORMAL mode. */
export function simulate() {
  const st = { ch: 0, protect: false, normal: true, prog: 0, settings: new Map(), tones: new Map(), sequence: initSequence() };
  const seed = (n) => { const d = initTone(); const set = (k, v) => BY_KEY.get(k).set(d, v); set('wave1a', 1 + (n % 8)); set('dcw1R2', 30 + ((n * 7) % 60)); set('dca1R1', 99 - ((n * 5) % 50)); set('line', n % 4); set('detFine', (n * 3) % 20); return d; };
  for (let i = 0; i < 2 * COUNT; i++) st.tones.set(i, seed(i));
  st.tones.set(EDIT, st.tones.get(0).slice());
  { // two short tracks
    const d = st.sequence; const lens = [90, 60, 0, 0, 0, 0, 0, 0]; let at = EVENTS;
    lens.forEach((n, t) => { const [a, e] = [SEQ_AT + at, SEQ_AT + at + n]; d.set([n ? 4 : 0, n ? 4 : 1, 0, a & 255, a >> 8, a & 255, a >> 8, e & 255, e >> 8], t * HEAD); for (let k = 0; k < n; k++) d[at + k] = k % 60; d[at + n] = 0xff; at += n + 1; });
  }
  return {
    state: st,
    handle(b) {
      if (!b.length) return null;
      if ((b[0] & 0xf0) === 0xc0) { if ((b[0] & 15) === st.ch) { st.prog = b[1] & 0x3f; st.tones.set(EDIT, st.tones.get(st.prog).slice()); } return null; }
      if (!isCz(b) || b.length < 8) return null;
      const c = b[5];
      if (c === 0x46 || c === 0x47) { st.settings.set(`${c}:${c === 0x46 ? b[7] : b[6] & 15}`, b[6]); return null; }
      if ((b[4] & 15) !== st.ch) return null;
      if (c === 0x10 && b.length === 10 && st.normal) { const d = st.tones.get(b[6]); return d ? [[...head(st.ch), 0x30, ...nibblesOf(d), 0xf7]] : null; }
      if (c === 0x20 && st.normal && !st.protect && isToneStore(b)) { const { pp, data } = decodeTone(b); if (pp < 0x20 || !st.tones.has(pp)) return null; st.tones.set(pp, data); return [[...head(st.ch), 0x30, 0xf7]]; }
      if (c === 0x14 && b[6] === 0x61 && st.normal) {
        const n = Math.min(usedBlocks(st.sequence), (b.length - 8) >> 1); const out = [...head(st.ch), 0x30];
        for (let k = 0; k < n; k++) out.push(...(k ? [0x70 | st.ch, 0x32] : []), ...nibblesOf(st.sequence.subarray(k * BLOCK, (k + 1) * BLOCK)));
        return [[...out, 0xf7]];
      }
      if (c >= 0x40 && c <= 0x45 && c !== 0x42) st.settings.set(String(c), b[6]);
      return null;
    },
  };
}

// ------------------------------------------------------------------ the editor
const TONES = TONE_PARAMS.map((p) => (p.key === 'line' ? { ...p, help: p.help.replace('8 notes', '16 notes').replace('4 notes', '8 notes') } : p));
const readTone = (api, pp) => api.request(requestTone(chOf(api.ctx), pp), isToneReply, (raw) => decodeTone(raw).data);
async function readSequence(api) {
  const reply = await api.g.client.request(Uint8Array.from(requestSequence(chOf(api.ctx))), { match: (_m, r) => isSequenceReply(r), timeout: 14000 });
  return decodeSequence(reply.raw ?? reply);
}

export default {
  simulate,
  coverage: 'Edits every setting of a tone as you play. Reads all 64 tones and stores the 32 memories. Sets up to eight M.MODE channels, glide, portamento, transpose and bend range. Backs up the sequencer. Checked against the MIDI code in its program ROM and the manual. Not checked on hardware.',
  sysex: { manufacturer: [0x44], deviceIdDefault: 0 },
  deviceId: false, identity: false, // the messages carry the MIDI channel, and an identity request is not answered
  minGap: 20,
  // 256 bytes are taken ahead of the unit's work, a tone is 264: how long the sub CPU needs for one is not known
  gapAfter: (b) => (b[0] !== 0xf0 || b[1] !== 0x44 ? 0 : b[5] === 0x20 ? 150 : b[5] >= 0x40 ? 60 : 0),
  deviceIds: ['casio-cz5000'],
  unitSetup: [
    { name: 'PROTECT', value: 'Off', where: 'PROTECT switch on the back', need: 'sending and storing tones.', required: true, more: 'With it on the unit ignores every tone sent to it, edits too, without a message. Reading works.' },
    { name: 'NORMAL', value: 'On (not Tone Mix, Key Split or the sequencer)', need: 'reading and sending tones.', required: true, more: 'In the other modes the unit answers no request.' },
    { name: 'KBCH / CH', value: 'The channel selected here', where: 'The MIDI page in NORMAL mode, CURSOR and VALUE keys', need: 'everything this editor does.', required: true },
    { name: 'PRG', value: 'ENA', where: 'The MIDI page in NORMAL mode, CURSOR and VALUE keys', need: 'selecting tones from here.' },
    { name: 'P.MODE / M.MODE', value: 'M.MODE', where: 'The MIDI page in NORMAL mode', need: 'a tone for each MIDI channel.', when: 'for several channels' },
  ],
  recognise: (raw) => isToneReply(raw) || isToneStore(raw) || isLongSequence(raw) || isSequenceStore(raw),
  isOwn: (raw) => isCz(raw) && [0x10, 0x14, 0x20, 0x24, 0x30, 0x40, 0x41, 0x43, 0x44, 0x45, 0x46, 0x47].includes(raw[5]),
  isRequest: (raw) => isCz(raw) && (raw[5] === 0x10 || raw[5] === 0x14),
  describe: (raw) => {
    if (!isCz(raw)) return null;
    const ch = ` (channel ${(raw[4] & 15) + 1})`;
    if (isToneReply(raw)) return `CZ tone, the unit's answer${ch}`;
    if (isToneStore(raw)) return `CZ tone for ${toneLabel(raw[6])}${ch}`;
    if (isLongSequence(raw) || isSequenceStore(raw)) return `CZ-5000 ${sequenceName(decodeSequence(raw)).toLowerCase()}${ch}`;
    if (raw[5] === 0x10) return `CZ request: ${toneLabel(raw[6])}${ch}`;
    if (raw[5] === 0x14) return `CZ-5000 request: sequence memory${ch}`;
    if (isAck(raw)) return `CZ acknowledge${ch}`;
    const v = raw[6];
    const text = { 0x40: `bend range ${v}`, 0x41: 'key transpose', 0x43: `glide note ${v & 0x40 ? '-' : '+'}${v & 31}`, 0x44: `glide time ${v}`, 0x45: `modulation depth ${v}`, 0x46: `level ${v}, channel ${(raw[7] & 15) + 1}`, 0x47: `glide ${v & 0x40 ? 'on' : 'off'}, channel ${(v & 15) + 1}` }[raw[5]];
    return text ? `CZ-5000 ${text}${ch}` : null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isLongSequence(m) || isSequenceStore(m)) { const data = decodeSequence(m); return [{ key: String(i), label: 'Sequencer', name: sequenceName(data), object: 'sequence', data, msgs: [m] }]; }
    if (!isToneReply(m) && !isToneStore(m)) return [];
    const { pp, data } = decodeTone(m);
    return [{ key: String(i), label: pp == null || pp === EDIT ? 'Tone' : toneLabel(pp), name: '', object: 'tone', data, msgs: [m] }];
  }),
  // an answer does not say what it holds: a complete dump keeps each as the message that stores it
  afterFullDump: async ({ g, results }) => {
    const ch = chOf(g?.ctx);
    for (const r of results) {
      if (!r.messages?.length) continue;
      if (r.step?.sequence) r.messages = [Uint8Array.from(storeSequence(ch, decodeSequence(r.messages[0])))];
      else if (r.step?.pp != null) r.messages = [Uint8Array.from(storeTone(ch, r.step.pp, decodeTone(r.messages[0]).data))];
      r.count = r.messages.length;
    }
  },
  rewriteOnSend: (raw, ctx) => { if (!isToneReply(raw) && !isToneStore(raw)) return null; const { pp, data } = decodeTone(raw); return [storeTone(chOf(ctx), pp ?? EDIT, data)]; },
  skipOnSend: (raw) => (isToneStore(raw) && raw[6] < 0x20 ? 'presets (they are in ROM)' : isSequenceStore(raw) || isLongSequence(raw) ? 'sequences (the unit needs a pause inside the message)' : null),
  awaitOnSend: (raw) => (isToneStore(raw) ? { answer: isAck, ok: isAck, timeout: 1500 } : null),
  speedTest: { target: { object: 'tone', whole: true, label: 'Tone (edit buffer)' } },
  objects: [
    {
      key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: TONE_SIZE, init: initTone, params: TONES, cols: 3,
      sections: TONE_SECTIONS, layout: TONE_LAYOUT, groupInfo: { ...TONE_GROUPINFO, Vibrato: { note: 'Heard while MODULATION ON/OFF is on, as far as the wheel is up.' } }, name: () => '', autoLoad: true,
      fetch: (api) => readTone(api, EDIT),
      // the unit has no message for one setting: each change sends the tone to the edit buffer
      sendParam: (p, v, data, ctx) => storeTone(chOf(ctx), EDIT, data),
      sendAll: { label: 'Send to edit buffer', build: (data, ctx) => storeTone(chOf(ctx), EDIT, data) },
      toSyx: (data, ctx) => storeTone(chOf(ctx), EDIT, data),
      fromSyx: (msgs) => { for (const m of msgs) if (isToneReply(m) || isToneStore(m)) return decodeTone(m).data; return null; },
      generator: { send: 'all', fix: (d) => { for (const L of LINES) for (const o of [L.dca, L.dcw, L.dco]) fixDirections(d, o); return d; } },
      slots: {
        label: 'Tones', banks: BANKS, count: COUNT, slotLabel: (b, i) => placeLabel(i), names: (b) => (b === 0 ? PRESET_NAMES : null),
        scannable: () => false, // the memories have no names
        fetch: (api, b, i) => readTone(api, b + i),
        store: (b, i, ctx, data) => storeTone(chOf(ctx), b + i, data),
        storeQuestion: (b, i) => `Store the tone into ${toneLabel(b + i)}? This replaces what is there.`,
        recall: (b, i, ctx) => pc(chOf(ctx), b + i),
        writable: (b) => b === 0x20,
        note: (b) => (b === 0 ? 'The presets are in ROM.' : 'Memory tones have no names.'),
      },
      note: 'Changes are lost when another tone is selected: Store keeps them. This editor was not checked on a CZ-5000.',
      toCommon: toneToCommon, fromCommon: toneFromCommon,
    },
    {
      key: 'play', page: 'Play settings', icon: '▦', label: 'Play settings', size: PLAY_SIZE, init: initPlay, params: PLAY_PARAMS, cols: 3, name: () => '',
      sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: 8 }, (_, i) => ({ key: `p${i + 1}`, label: `Part ${i + 1}` }))],
      sendParam: (p, v, data, ctx) => playMessage(p, data, ctx),
      actions: [{ label: 'Send all', title: 'Send every value on this page to the unit', run: (api) => api.send(allSettings(api.data, api.ctx)) }],
      note: 'The unit cannot report these: the values are the editor\'s until you change or send them. Tone Mix, Key Split and Chorus are on its panel only.',
      toCommon: playToCommon, fromCommon: playFromCommon,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: (d) => (d?.[B.mono] ? d[B.channels] : 1), section: (i) => `p${i + 1}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [{ label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'MIDI channel', params: ['Channel'] }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Portamento / Glide', params: ['Portamento / Glide'] }], // the channels follow the receive channel
        mode: { param: 'MIDI mode on the unit', value: 1, note: 'Several channels play only in M.MODE: set it on the unit\'s MIDI page.', button: 'The unit is in M.MODE' },
        note: 'Part 1 is on the receive channel, the others on the next ones, one note each.',
      },
    },
    {
      key: 'sequence', page: 'Sequencer', icon: '♫', label: 'Sequencer', size: SEQ_SIZE, init: initSequence, params: SEQ_PARAMS, cols: 4, name: sequenceName, autoLoad: false, fetchOnOpen: false, notLive: true,
      sections: [{ key: 'tracks', label: 'Tracks' }],
      fetch: readSequence,
      note: 'Backup only, 11 seconds for a full memory. The unit cannot take it back from here: it needs a pause inside the message.',
      toSyx: (data, ctx) => storeSequence(chOf(ctx), data),
      fromSyx: (msgs) => { for (const m of msgs) if (isLongSequence(m) || isSequenceStore(m)) return decodeSequence(m); return null; },
      toCommon: seqToCommon, fromCommon: seqFromCommon,
    },
  ],
  requests: [{ label: 'Tone being edited', bytes: (ctx) => requestTone(chOf(ctx), EDIT) }, { label: 'Sequencer', bytes: (ctx) => requestSequence(chOf(ctx)) }],
  fullDump: [
    ...BANKS.flatMap(([base, bank]) => Array.from({ length: COUNT }, (_, i) => ({
      label: toneLabel(base + i), pp: base + i, bytes: (ctx) => requestTone(chOf(ctx), base + i), expect: 1, timeout: 3000, retry: 1, seconds: 0.25, accept: isToneReply,
      ...(base ? {} : { group: 'Presets', optional: true }), entry: `${bank} tones`,
    }))),
    { label: 'Sequencer', sequence: true, bytes: (ctx) => requestSequence(chOf(ctx)), expect: 1, timeout: 14000, retry: 1, seconds: 4, accept: isSequenceReply, entry: 'Sequencer' },
  ],
};
export const _test = { B, partAt, initPlay, PLAY_PARAMS, SEQ_PARAMS, usedBlocks };
