// Yamaha SY35 and SY22: two vector synthesizers with one voice format (2 AWM and 2 FM elements mixed by a joystick) and the same bulks. Every value is
// from the OS of the SY35 V1.00 (docs/devices/yamaha-sy35.md); what the SY22 has of its own: yamaha-sy22.js, docs/devices/yamaha-sy22.md.
//
// SysEx (yamaha-sy35-bulk.js): the voice being edited (AE) and the whole memory (VM: 64 voices and 16 multis in one
// message), each on request or sent to it. There is no parameter change: each change sends the voice (592 bytes, 0.19 s),
// which the SY35 takes at once in any mode and shows as its own edited voice. One voice or multi is written into the
// memory by reading it all, changing that place and sending it back. The settings do not go over MIDI.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { charRange } from '../generic/namefield.js';
import * as B from './yamaha-sy35-bulk.js';
import { sy35Presets } from './yamaha-sy35-presets.js';
import { withFirmware } from './firmware-presets.js';
import { SHAPES } from './yamaha-tg33-vector-data.js';
import { KINDS, readVector, vectorWrites } from './yamaha-sy35-vector.js';
import { sy35Translator } from './yamaha-sy35-translate.js';

const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;

/** One unit. F: its tables (as yamaha-sy35-fw.js), U: its name, own: its presets are held here, names: else the names of its presets. */
export function vectorSynth({ F, U, id, coverage, own = true, names: listed = null, empty = null, more = null }) {
const T = F.TEXTS;
const opts = (list, from = 0, to = list.length - 1) => list.slice(from, to + 1).map((t, i) => [from + i, t]);
const signed = (list, lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => [(lo + i) & 0xff, list[(lo + i) & 0xff]]);
const numbered = (list) => list.map((t, i) => [i, `${String(i).padStart(3, '0')} ${t}`]);
const ON_OFF = [[0, 'off'], [1, 'on']];
const LFO_WAVES = [[0, 'Saw down'], [1, 'Triangle'], [2, 'Square'], [3, 'S/H'], [4, 'Saw up']]; // drawn on the LFO page
// A value of 0-99 is kept as one of 100 bytes out of 128; the others show as the step next to them. A list offers what the
// SY35's keys reach, and the byte that is there. Delay rates climb with the byte, levels fall.
const LEVEL_BYTES = F.STORED.map((v) => 127 - v);
const RATE_BYTES = F.STORED;
const steps = (texts, bytes, more) => ({
  bits: 7, options: opts(texts),
  dynamic(d, ctx) { const now = d[this.offset] & 0x7f; return { ...more?.(d, ctx), options: this.options.filter(([v]) => v === now || bytes.includes(v)) }; },
});
const LFO_RATE = T.delayRate.map((t) => String(99 - Number(t)));

// ------------------------------------------------------------------ voice
const NAMES = ['A', 'B', 'C', 'D'];
const BASE = [0x10, 0x24, 0x46, 0x5a];
const DRUMS = 127; // the AWM drum set: its keys keep their own pitch, pan, LFO and envelope
const four = (d) => (d[0x0a] & 0x80) !== 0;
const narrow = (d) => (d[0x0b] & 4) !== 0;
const NARROW_HELP = ` A wave of this voice takes 2 semitones at most (the ${U} shows "!").`;
const P = (offset, label, extra = {}) => ({ offset, label, ...extra });
const C = (offset, label, extra = {}) => P(offset, label, { section: 'common', ...extra });

const COMMON = [
  C(0x0a, 'Configuration', { shift: 7, bits: 1, options: [[0, 'A-B'], [1, 'A-B-C-D']], group: 'Voice', relayout: true, help: 'Two elements (A AWM, B FM) or four (C AWM, D FM too).' }),
  C(0x01, 'Effect Type', { bits: 4, options: opts(F.EFFECTS), group: 'Voice Effect' }),
  C(0x01, 'Depth', { shift: 4, bits: 3, min: 0, max: 7, group: 'Voice Effect', help: 'Dep: how much effect; 0 is none.' }),
  C(0x0a, 'Range', { bits: 4, min: 0, max: 12, group: 'Pitch Bend', help: 'Pitch bend range in semitones.', dynamic: (d) => (narrow(d) ? { max: 2, help: `Pitch bend range in semitones.${NARROW_HELP}` } : {}) }),
  C(0x0b, 'Wheel AM', { bits: 1, options: ON_OFF, group: 'Wheel' }),
  C(0x0b, 'Wheel PM', { shift: 1, bits: 1, options: ON_OFF, group: 'Wheel' }),
  C(0x0b, 'After Touch AM', { shift: 4, bits: 1, options: ON_OFF, group: 'After Touch' }),
  C(0x0b, 'After Touch PM', { shift: 5, bits: 1, options: ON_OFF, group: 'After Touch' }),
  C(0x0b, 'After Touch Level', { shift: 6, bits: 1, options: ON_OFF, group: 'After Touch', help: 'Lev.' }),
  C(0x0c, 'After Touch Pitch', { options: F.AT_PITCH, group: 'After Touch', help: 'Pit: pitch change by after touch, in semitones.', dynamic: (d) => (narrow(d) ? { options: F.AT_PITCH.filter(([, t]) => Math.abs(Number(t)) <= 2), help: `Pit: pitch change by after touch, in semitones.${NARROW_HELP}` } : {}) }),
  C(0x0d, 'EG Delay Rate', { ...steps(T.delayRate, RATE_BYTES), group: 'Envelope', help: 'Rate on the DELAY page: one for every element whose delay is on.' }),
  C(0x0e, 'Attack Rate', { options: signed(T.ar, -63, 63), group: 'Envelope', help: `AR on the ENVELOPE page: added to every element's attack rate. The ${U}'s keys stop where an element's rate ends ("!").` }),
  C(0x0f, 'Release Rate', { options: signed(T.rr, -63, 63), group: 'Envelope', help: 'RR on the ENVELOPE page: added to every element\'s release rate.' }),
  C(0x0b, 'Two semitones at most', { shift: 2, bits: 1, options: [[0, 'no'], [1, 'yes']], readOnly: true, group: 'Pitch Bend', help: 'Set by the wave of element A or C: pitch bend and after touch pitch then reach 2 semitones (the "!" after Range).' }),
  // nothing on the SY35 shows or changes these
  C(0x00, 'Voice mark', { readOnly: true, hidden: true, group: 'Reserved' }), C(0x0b, 'Reserved 0B bit 3', { shift: 3, bits: 1, readOnly: true, hidden: true, group: 'Reserved' }),
  C(0x0b, 'Reserved 0B bit 7', { shift: 7, bits: 1, readOnly: true, hidden: true, group: 'Reserved' }), C(0x0a, 'Reserved 0A', { shift: 4, bits: 3, readOnly: true, hidden: true, group: 'Reserved' }),
  C(0x01, 'Reserved 01', { shift: 7, bits: 1, readOnly: true, hidden: true, group: 'Reserved' }),
  C(0x1aa, 'Reserved 1AA', { readOnly: true, hidden: true, group: 'Reserved' }), C(0x1ab, 'Check byte', { readOnly: true, hidden: true, group: 'Reserved' }),
];

const row = (table, keys, i) => { const n = keys.length; return keys.map((k, j) => [k, parseInt(table.substr((i * n + j) * 2, 2), 16)]); };
const EG_AT = [11, 25]; // the envelope in an element's block: AWM, FM (its carrier)
const EG_KEYS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const loadEnvelope = (d, el, table, i) => { const at = BASE[el] + EG_AT[el & 1]; for (const [k, v] of row(table, EG_KEYS, i)) d[at + k] = v; };
const egType = (d, el) => (d[BASE[el] + 8] >> 4) & 7;

/** A wave change: the element takes the wave's own settings (LFO, detune; an FM wave its modulator too) and, with EG type
 *  PRESET, its envelope; an AWM wave also sets whether pitch bend is held to 2 semitones. As the SY35 does it. */
function waveLoads(d, el, w) {
  const fm = el & 1;
  for (const [rel, v] of row(fm ? F.WAVE_FM : F.WAVE_AWM, fm ? F.FM_KEYS : F.AWM_KEYS, w)) d[BASE[el] + rel] = v;
  if (egType(d, el) === 1) loadEnvelope(d, el, fm ? F.PRESET_FM : F.PRESET_AWM, w);
  if (fm) return;
  const held = F.NARROW_WAVES.includes(d[BASE[0]]) || (four(d) && F.NARROW_WAVES.includes(d[BASE[2]]));
  d[0x0b] = (d[0x0b] & 0x73) | (held ? 4 : 0);
  if (!held) return;
  if ((d[0x0a] & 15) > 2) d[0x0a] = (d[0x0a] & 0xf0) | 2;
  const s = (d[0x0c] << 24) >> 24;
  d[0x0c] = Math.max(-2, Math.min(2, s)) & 0xff;
}
/** An EG type change loads its envelope (PRESET the wave's own); an FM element also drops its modulator's delay. */
function egTypeLoads(d, el, t) {
  const fm = el & 1;
  if (t === 1) loadEnvelope(d, el, fm ? F.PRESET_FM : F.PRESET_AWM, d[BASE[el]]);
  else if (t > 1) loadEnvelope(d, el, F.EG_TYPES, t - 2);
  if (t && fm) d[BASE[el] + 14] &= 0x3f;
}
// the D1R byte's top bits: which of IL, AL, D1L, D2L is the highest level, the first on a tie (a lower byte is a higher level)
function setMax(d, eg) {
  let best = 0;
  for (let i = 1; i < 4; i++) if ((d[eg + 5 + i] & 0x7f) < (d[eg + 5 + best] & 0x7f)) best = i;
  d[eg + 2] = (d[eg + 2] & 0x3f) | (best << 6);
}

function element(el) {
  const fm = el & 1, b = BASE[el], sec = `el${NAMES[el]}`;
  const drums = (d) => (!fm && d[b] === DRUMS ? { readOnly: true, help: `The drum set has its own: the ${U} shows "Cannot Edit!".` } : {});
  const noDrums = { dynamic: drums };
  const E = (rel, label, extra = {}) => P(b + rel, label, { section: sec, el, ...extra });
  const N = (rel, label, extra = {}) => E(rel, label, { ...noDrums, ...extra });
  // any change of the envelope makes its type USER
  const EG = (rel, label, extra = {}) => N(rel, label, { group: 'Envelope', ...extra, after: (d, v) => { d[b + 8] &= 0x8f; extra.after?.(d, v); } });
  const at = EG_AT[fm];
  const maxBits = (d) => setMax(d, b + at);
  // the pages with a rate and a level write both again: the level as the step it shows
  const withLevel = (rel) => (d) => { d[b + rel] = LEVEL_BYTES[Number(T.egLevel[d[b + rel] & 0x7f])]; maxBits(d); };
  // any change on the LFO page writes both depths again, with the switches that go with them (off at 0)
  const LFO = (rel, label, extra) => N(rel, label, {
    group: 'LFO', ...extra,
    after: (d) => { const am = d[b + 6] & 15, pm = d[b + 7] & 31; d[b + 6] = am && am | (fm ? 0x20 : 0x10); d[b + 7] = pm && pm | (fm ? 0x60 : 0x20); },
  });
  const rate = (rel, label, help, after) => EG(rel, label, { bits: 6, options: opts(T.egRate), help, after });
  const level = (rel, label, help) => EG(rel, label, { ...steps(T.egLevel, LEVEL_BYTES, drums), help, after: maxBits });
  const hiddenHelp = `In the voice's data; no ${U} page shows it. It comes with the wave.`;
  const own = (rel, label, extra = {}) => E(rel, label, { readOnly: true, group: 'Comes with the wave', help: hiddenHelp, ...extra });
  return [
    E(0, 'Wave', { options: numbered(fm ? F.FM_WAVES : F.AWM_WAVES), group: 'Wave', relayout: true, help: `Selecting one loads its ${fm ? 'modulator, ' : ''}LFO and, with EG Type PRESET, its envelope, as on the ${U}.`, after: (d, w) => waveLoads(d, el, w) }),
    N(1, 'Shift', { options: signed(T.shift, -12, 12), group: 'Freq.', help: 'Frequency shift in semitones.' }),
    E(2, 'Velocity', { bits: 4, options: [6, 7, 8, 9, 10, 0, 1, 2, 3, 4, 5].map((v) => [v, T.velocity[v]]), group: 'Sensitivity', help: `Sense on the VELOCITY page, where the ${U} draws its curve.` }),
    E(2, 'After Touch', { shift: 4, bits: 3, options: [5, 6, 7, 0, 1, 2, 3].map((v) => [v, T.after[v]]), group: 'Sensitivity', help: 'Sense on the AFTER page.' }),
    LFO(3, 'LFO Wave', { shift: 5, bits: 3, options: LFO_WAVES, help: 'The LFO page draws the wave; the names are the shapes it draws.' }),
    LFO(3, 'Speed', { bits: 5, min: 0, max: 31, help: 'Spd.' }),
    LFO(4, 'Delay', { ...steps(T.delayRate, RATE_BYTES, drums), help: 'Dly.' }),
    LFO(5, 'Rate', { ...steps(LFO_RATE, RATE_BYTES, drums), help: 'Rate: how fast the LFO comes in after the delay.' }),
    LFO(6, 'AM', { bits: 4, min: 0, max: 15, help: 'Amplitude modulation depth.' }),
    LFO(7, 'PM', { bits: 5, min: 0, max: 31, help: 'Pitch modulation depth.' }),
    N(8, 'Pan', { bits: 3, options: [4, 3, 2, 1, 0].map((v) => [v, T.pan[v]]), group: 'Pan', help: 'As the PAN page draws it, left to right.' }),
    ...(fm ? [E(11, 'Tone Level', { ...steps(T.toneLevel, LEVEL_BYTES), group: 'Tone', help: 'Lev (TONE page): the modulator\'s level.' }), E(9, 'Feedback', { bits: 3, min: 0, max: 7, group: 'Tone', help: 'FB (TONE page).' })] : []),
    E(fm ? 23 : 9, 'Level', { ...steps(T.level, LEVEL_BYTES), group: 'Volume', help: 'Level on the VOLUME page.' }),
    N(8, 'EG Type', { shift: 4, bits: 3, options: opts(T.egType), group: 'Envelope', help: 'PRESET is the wave\'s own envelope; PIANO to ORGAN load theirs. Any change below makes it USER.', after: (d, t) => egTypeLoads(d, el, t) }),
    EG(at, 'Level Scaling', { shift: 4, bits: 4, options: opts(T.levType), help: `Lev Type on the SCALING page, where the ${U} draws its curve.` }),
    EG(at, 'Rate Scaling', { bits: 4, options: opts(T.rateType, 0, 7), help: 'Rate Type on the SCALING page.' }),
    // an FM element's delay switches both operators
    EG(at + 1, 'Delay', { shift: 7, bits: 1, options: ON_OFF, help: 'On: this element waits for the EG Delay Rate (Common).', after: fm ? (d, v) => { d[b + 14] = (d[b + 14] & 0x7f) | (v << 7); } : undefined }),
    level(at + 5, 'IL', 'Initial level.'),
    level(at + 6, 'AL', 'Attack level.'), rate(at + 1, 'AR', 'Attack rate.', withLevel(at + 6)),
    level(at + 7, 'D1L', 'Decay 1 level.'), rate(at + 2, 'D1R', 'Decay 1 rate.', withLevel(at + 7)),
    level(at + 8, 'D2L', 'Decay 2 level.'), rate(at + 3, 'D2R', 'Decay 2 rate.', withLevel(at + 8)),
    rate(at + 4, 'RR', 'Release rate.'),
    ...(fm
      ? [own(9, 'Connection', { shift: 4, bits: 1 }), own(10, 'Modulator Multi / Wave'),
        ...['DT1 / DT2', 'Scaling', 'AR', 'D1R', 'D2R', 'RR', 'IL', 'AL', 'D1L', 'D2L'].map((n, i) => own(12 + i, `Modulator ${n}`)),
        own(22, 'Carrier Multi / Wave'), own(24, 'Carrier DT1 / DT2')]
      : [own(10, 'Detune')]),
  ];
}

// the vectors: edited on the Vector page (yamaha-tg33-vector.js), their steps hidden here
const STEP_TIME = opts(T.vecTime), STEP_XY = opts(T.vecXY, 0, 62);
const VR = (k, extra = {}) => P(KINDS[k].rate, `${KINDS[k].label} Rate`, { section: 'vector', bits: 4, options: opts(T.vecRate), group: `${KINDS[k].label} vector`, help: `Vector Rate: the time unit of the ${k} vector's steps.`, ...extra });
const VECTOR = ['level', 'detune'].flatMap((k) => [VR(k), ...Array.from({ length: 50 }, (_, i) => {
  const at = KINDS[k].first + 3 * i, name = `${KINDS[k].label} ${i + 1}`, x = { section: 'vector', group: `${KINDS[k].label} vector`, hidden: true };
  return [
    P(at, `${name} Time`, { ...x, options: STEP_TIME, vectorStep: { kind: k, i, field: 'time' }, ...(i === 49 ? { readOnly: true } : {}) }), // step 50 always ends it
    P(at + 1, `${name} X`, { ...x, bits: 6, options: STEP_XY, vectorStep: { kind: k, i, field: 'x' } }),
    P(at + 2, `${name} Y`, { ...x, bits: 6, options: STEP_XY, vectorStep: { kind: k, i, field: 'y' } }),
  ];
}).flat()]);

function keyed(list) {
  const seen = new Map();
  return list.map((p) => {
    const base = `v${p.offset.toString(16)}${p.shift ? `_${p.shift}` : ''}`, n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return { key: n ? `${base}_${n}` : base, group: 'Other', ...p };
  });
}
const VOICE = keyed([...COMMON, ...[0, 1, 2, 3].flatMap(element), ...VECTOR]);

// ------------------------------------------------------------------ multi
const BANKS = [[0, 'Preset'], [1, 'Internal'], [2, 'Card']];
const PRESET = 0, INTERNAL = 1;
const place = (i) => `${(i >> 3) + 1}${(i & 7) + 1}`;
const voiceSlot = (b, i) => `${'PIC'[b]}${place(i)}`;
const firmware = own ? sy35Presets(F) : null;
const ascii = (d, at) => String.fromCharCode(...d.subarray(at, at + 8)).replace(/[^\x20-\x7e]/g, ' ');
const voiceName = (d) => ascii(d, 2);
const multiName = voiceName;
const presetVoice = (i) => B.voiceIn(firmware.tables(), i);
const presetMulti = (i) => B.multiIn(firmware.tables(), i);
const presetVoices = () => listed?.voices ?? Array.from({ length: 64 }, (_, i) => voiceName(presetVoice(i)).trim());
const presetMultis = () => listed?.multis ?? Array.from({ length: 16 }, (_, i) => multiName(presetMulti(i)).trim());
/** The 64 places of a bank as options: number and name. */
const voiceOptions = (bank, names, presets = bank === PRESET ? presetVoices() : null) => Array.from({ length: 64 }, (_, i) => {
  const name = bank === PRESET ? presets[i] : bank === INTERNAL ? names?.get?.(`${INTERNAL}:${i}`) : null;
  return [i, `${voiceSlot(bank, i)}${name ? ` ${name.trim()}` : ''}`];
});
// the octaves the SY35 draws as small signs of its own are -2 and -1
const NOTES = T.note.map((t) => t.trim().replace('\\01', '-2').replace('\\02', '-1'));

function part(n) {
  const R = (at, label, extra = {}) => P(at, label, { section: `p${n}`, part: n, group: `Part ${n + 1}`, ...extra });
  return [
    R(0x0a + n, 'Receive Channel', { bits: 5, options: opts(T.partCh, 0, 16), help: 'MIDI Rcv.ch; off: the part is silent.' }),
    R(0x22 + n, 'Bank', { shift: 6, bits: 2, options: BANKS }),
    R(0x22 + n, 'Voice', { bits: 6, options: voiceOptions(PRESET), dynamic: (d, ctx) => ({ options: voiceOptions(d[0x22 + n] >> 6, ctx?.names?.voice) }), help: `Internal names come from the ${U} once its memory is read.` }),
    R(0x2a + n, 'Volume', steps(T.partLevel, RATE_BYTES)),
    R(0x32 + n, 'Detune', { options: signed(T.partDetune, -16, 16) }),
    R(0x3a + n, 'Note Shift', { options: signed(T.partShift, -24, 24) }),
    R(0x12 + 2 * n, 'Low Note', { bits: 7, options: opts(NOTES), help: 'Low on the NOTE LIMIT page.' }),
    R(0x13 + 2 * n, 'High Note', { bits: 7, options: opts(NOTES), help: 'High on the NOTE LIMIT page.' }),
  ];
}
const MR = (offset, label) => P(offset, label, { section: 'common', group: 'Reserved', readOnly: true, hidden: true });
const MULTI = keyed([
  P(0x42, 'Effect Type', { section: 'common', bits: 4, options: opts(F.EFFECTS), group: 'Effect' }),
  P(0x42, 'Depth', { section: 'common', shift: 4, bits: 3, min: 0, max: 7, group: 'Effect', help: 'Dep: how much effect; 0 is none.' }),
  ...Array.from({ length: 8 }, (_, n) => part(n)).flat(),
  MR(0x00, 'Multi mark'), MR(0x01, 'Reserved 01'), MR(0x43, 'Check byte'),
]);

const fromInit = (s) => B.checked(hex(s));
const initVoice = () => fromInit(F.INIT_VOICE);
const initMulti = () => fromInit(F.INIT_MULTI);

const NAME = {
  length: 8, get: (d) => ascii(d, 2).trimEnd(),
  set: (d, t) => { const s = String(t ?? '').padEnd(8).slice(0, 8); for (let i = 0; i < 8; i++) d[2 + i] = s.charCodeAt(i); return d; },
  chars: charRange(32, 126),
  help: `Eight characters: letters, digits, space and the ASCII signs (32-126), as the ${U} takes them`,
};

// ------------------------------------------------------------------ the memory
const MEMORY_WAIT = 32000; // the SY35 takes 20 s to send its memory
const EMPTY = empty ?? `The ${U} cannot send a preset voice: it answers with nothing in it. Open presets from the list here, or select an internal voice on the ${U}.`;
const whole = (d, ctx) => B.voiceMessage(d, dev(ctx));
const readable = (raw) => {
  const r = B.decode(raw);
  if (!r?.voice) throw new Error(`The ${U} sent no voice.`);
  if (!r.ok) throw new Error('The voice did not arrive whole. Read it again.');
  if (B.isEmptyVoice(r.voice)) throw new Error(EMPTY);
  return r.voice;
};

/** The SY35's whole memory, read now and kept for the session (g.sy35Memory). */
async function readMemory(api) {
  const g = api.g;
  const reply = await g.client.request(Uint8Array.from(B.request('VM', dev(api.ctx))), { match: (_m, r) => B.kind(r) === 'VM', timeout: MEMORY_WAIT });
  const r = B.decode(reply.raw ?? reply);
  if (!r?.memory || !r.ok) throw new Error('The memory did not arrive whole. Read it again.');
  g.sy35Memory = r.memory;
  return r.memory;
}
const kept = async (api) => api.g.sy35Memory || readMemory(api);
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** One voice or multi into the memory: all of it is read, that place changed, all sent back and read again to check. */
async function storeAt(api, kind, i, d) {
  const g = api.g, at = kind === 'voice' ? i * B.VOICE_SIZE : B.multiAt(i);
  const where = kind === 'voice' ? voiceSlot(INTERNAL, i) : `I${place(i)}`;
  const busy = (t) => g.setBusy?.(1, t);
  try {
    busy(`Reading the ${U}'s memory for ${where} (20 s)`);
    const mem = Uint8Array.from(await readMemory(api));
    mem.set(B.checked(d), at);
    busy(`Writing ${where} (13 s)`);
    await g.client.send(Uint8Array.from(B.memoryMessage(mem, dev(api.ctx))), { gapAfter: 400 });
    if (!g.demo) await pause(13000);
    busy(`Checking ${where} (20 s)`);
    const now = await readMemory(api);
    if (now.some((v, k) => v !== mem[k])) throw new Error(`The ${U} did not take ${where}. Is MEM.PROTECT INT off (SETUP)?`);
    g.setSlotName?.(kind, INTERNAL, i, NAME.get(d));
  } finally { g.setBusy?.(0); }
  return where;
}
const storeAction = (kind) => ({
  label: 'Store…', title: `Write this ${kind} into the ${U}'s internal memory. Its whole memory is read, changed at that place, sent back and checked: about a minute.`,
  run: async (api) => {
    const names = api.g.slotNames?.[kind], count = kind === 'voice' ? 64 : 16;
    const r = await api.form(`Store the ${kind}`, [{
      key: 'i', label: 'Internal place', type: 'select', value: '0',
      options: Array.from({ length: count }, (_, i) => ({ value: String(i), label: `I${place(i)} ${names?.get?.(`${INTERNAL}:${i}`) ?? ''}`.trim() })),
    }], 'Store', `Replaces what is there. MEM.PROTECT INT must be off (SETUP). Do not use the ${U} meanwhile: about a minute.`);
    if (!r) return;
    api.toast(`Stored in ${await storeAt(api, kind, Number(r.i), Uint8Array.from(api.data))}.`, 'good');
  },
});

const scan = (kind) => async (api, bank, onName) => {
  if (bank !== INTERNAL) return;
  const mem = await readMemory(api);
  // one read (20 s) names both lists
  const names = { voice: Array.from({ length: 64 }, (_, i) => voiceName(B.voiceIn(mem, i))), multi: Array.from({ length: 16 }, (_, i) => multiName(B.multiIn(mem, i))) };
  names[kind].forEach((name, i) => onName(i, name));
  const other = kind === 'voice' ? 'multi' : 'voice';
  names[other].forEach((name, i) => api.g.setSlotName?.(other, INTERNAL, i, name));
};
const VOICE_SLOTS = {
  label: 'Voices', banks: own ? [[INTERNAL, 'Internal'], [PRESET, 'Preset']] : [[INTERNAL, 'Internal']], count: 64, slotLabel: voiceSlot, autoNames: [INTERNAL],
  names: (bank) => (bank === PRESET ? presetVoices() : null), name: voiceName, scanBank: scan('voice'),
  fetch: async (api, bank, i) => {
    const d = bank === PRESET ? presetVoice(i) : B.voiceIn(await kept(api), i);
    if (d[0] !== 0xa5) throw new Error(`${voiceSlot(bank, i)} holds no voice (the ${U} shows NO DATA!).`);
    api.send(whole(d, api.ctx), 'voice:whole');
    return Uint8Array.from(d);
  },
  recall: (_b, i, ctx) => [0xc0 | chOf(ctx), i],
  note: (bank) => (bank === PRESET ? `Edit opens a preset here and sends it to the ${U} as its edited voice.` : `Edit opens a voice of the memory (read once, about 20 s) and sends it to the ${U} as its edited voice.`)
    + ` Play sends a program change (PROG.CHANGE common): the ${U} takes it from the bank selected there, and not while it is editing.`,
};
const MULTI_SLOTS = {
  label: 'Multis', banks: own ? [[INTERNAL, 'Internal'], [PRESET, 'Preset']] : [[INTERNAL, 'Internal']], count: 16, slotLabel: voiceSlot, names: (bank) => (bank === PRESET ? presetMultis() : null), name: multiName,
  scanBank: scan('multi'),
  fetch: async (api, bank, i) => (bank === PRESET ? presetMulti(i) : Uint8Array.from(B.multiIn(await kept(api), i))),
  recall: (_b, i, ctx) => [0xc0 | chOf(ctx), 64 + i],
  note: () => `The ${U} has no message for a single multi: Edit opens one here, Store writes it. Play sends program change 65-80 (PROG.CHANGE common).`,
};

// ------------------------------------------------------------------ demo mode: an SY35 in memory
function simulate() {
  const mem = new Uint8Array(B.MEMORY_SIZE);
  for (let i = 0; i < 16; i++) { const m = initMulti(); NAME.set(m, `Demo ${place(i)}`); mem.set(B.checked(m), B.multiAt(i)); }
  for (let i = 0; i < 64; i++) {
    const d = initVoice();
    NAME.set(d, `Demo ${place(i)}`);
    // the voices after the vector shapes: other waves, with the settings the SY35 loads with them
    if (i >= SHAPES.length) [(i * 7) % F.AWM_WAVES.length, (i * 11) % F.FM_WAVES.length].forEach((w, el) => { d[BASE[el]] = w; waveLoads(d, el, w); });
    if (i < SHAPES.length) { const s = SHAPES[i].vec(); for (const [o, v] of vectorWrites(d, 'level', s.steps, s.loop)) d[o] = v; }
    mem.set(B.checked(d), i * B.VOICE_SIZE);
  }
  const st = { mem, edit: B.voiceIn(mem, 0), editing: false, multi: -1, protect: false, exclusive: true };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { // program change common: a voice of the bank, then the multis; not while editing
        if (st.editing) return null;
        if (b[1] < 64) { st.edit = B.voiceIn(st.mem, b[1]); st.multi = -1; } else if (b[1] < 80) st.multi = b[1] - 64;
        return null;
      }
      if (!st.exclusive) return null;
      const k = B.kind(b);
      if (k === 'request') return b[13] === 0x45 ? [B.voiceMessage(st.edit)] : [B.memoryMessage(st.mem)];
      const r = B.decode(b);
      if (!r?.ok) return null;
      if (r.voice) { st.edit = r.voice; st.editing = true; st.multi = -1; }
      if (r.memory && !st.protect) st.mem = r.memory;
      return null;
    },
  };
}

const itemsOf = (m, i) => {
  const r = B.decode(m);
  if (r?.voice) return [{ key: String(i), label: 'Voice', name: voiceName(r.voice), object: 'voice', data: r.voice, msgs: [m] }];
  if (!r?.memory) return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }];
  return [
    ...Array.from({ length: 64 }, (_, k) => { const v = B.voiceIn(r.memory, k); return { key: `${i}:${k}`, label: `Voice ${voiceSlot(INTERNAL, k)}`, name: voiceName(v), object: 'voice', data: v, msgs: [B.voiceMessage(v)] }; }),
    // a multi has no message of its own: it is opened here and stored from its page
    ...Array.from({ length: 16 }, (_, k) => { const v = B.multiIn(r.memory, k); return { key: `${i}:m${k}`, label: `Multi I${place(k)}`, name: multiName(v), object: 'multi', data: v, msgs: [] }; }),
  ];
};

const VECTOR_UNIT = {
  name: `${U}`, kinds: KINDS, readVector, vectorWrites, bank: INTERNAL, slot: (i) => voiceSlot(INTERNAL, i), memory: (g) => g.sy35Memory, seconds: 20, whole: true,
  preset: { title: `The voice the ${U} is playing or editing (not a preset: open those on the Voice page)`, label: `Read the voice of the ${U}` },
};
const EXCLUSIVE = { name: 'EXCLUSIVE', value: 'on', where: 'Edit/Utility key, MIDI: EXCLUSIVE page', need: 'everything this editor reads and sends.', required: true, more: `${own ? 'It is off from the factory. ' : ''}BASIC Rcv.CH on the same MIDI pages must be the device number set here, or omni.` };

const def = {
  simulate,
  unitSetup: [
    EXCLUSIVE,
    { name: 'MEM.PROTECT INT', value: 'off', where: 'Edit/Utility key, SETUP: MEM.PROTECT page', need: 'Store, and sending a memory dump.', more: `On, the ${U} refuses the memory ("Memory protected").` },
    { name: 'PROG.CHANGE', value: 'common', where: 'Edit/Utility key, MIDI: PROG.CHANGE page', need: 'Play in the voice and multi lists.' },
  ],
  coverage,
  sysex: { manufacturer: [0x43], deviceIdDefault: 0 },
  minGap: 30,
  recognise: (raw) => ['AE', 'VM'].includes(B.kind(raw)),
  isOwn: (raw) => B.kind(raw) !== null,
  isRequest: (raw) => B.kind(raw) === 'request',
  deviceIds: [id],
  pages: [{
    key: 'vector', label: 'Vector', icon: '✛',
    view: (root, g, params) => {
      let v = null;
      import('./yamaha-tg33-vector.js').then((m) => { v = m.vectorView(root, g, params, VECTOR_UNIT); }).catch((err) => g.error(err, 'Vector page'));
      return { destroy: () => v?.destroy?.() };
    },
  }],
  describe: (raw) => ({ AE: `${U} voice`, VM: `${U} memory (64 voices, 16 multis)`, request: `${U} dump request` })[B.kind(raw)] ?? null,
  sendQuestion: (msgs) => (msgs.some((m) => B.kind(m) === 'VM') ? { title: `Replace the ${U}'s memory?`, text: 'This replaces all 64 internal voices and 16 internal multis.', more: 'MEM.PROTECT INT must be off (SETUP). It takes 13 seconds.', ok: 'Replace' } : null),
  libraryItems: (msgs) => msgs.flatMap(itemsOf),
  objects: [
    {
      key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: B.VOICE_SIZE, autoLoad: true, init: initVoice, params: VOICE, name: voiceName, cols: 3,
      sections: [{ key: 'common', label: 'Common' }, { key: 'elA', label: 'A (AWM)' }, { key: 'elB', label: 'B (FM)' }, { key: 'elC', label: 'C (AWM)' }, { key: 'elD', label: 'D (FM)' }, { key: 'vector', label: 'Vector' }],
      groupInfo: { 'Level vector': { note: 'The steps of the level vector: the Vector page.' }, 'Detune vector': { note: 'The steps of the detune vector: the Vector page.' } },
      emptySection: (section, d) => ((section === 'elC' || section === 'elD') && !four(d) ? 'This voice uses elements A and B only (Configuration A-B, Common).' : null),
      request: (ctx) => B.request('AE', dev(ctx)),
      match: (raw) => B.kind(raw) === 'AE',
      decode: readable,
      // no parameter changes: the whole voice, with what the SY35 would change along
      sendParam: (p, v, data, ctx) => { const d = Uint8Array.from(data); writeParam(d, p, v); p.after?.(d, readParam(d, p), ctx); return whole(d, ctx); },
      note: `Each change sends the whole voice (0.2 s): the ${U} shows it as its edited voice. Store keeps it.`,
      sendAll: { label: `Send to ${U}`, ...(own ? {} : { memory: false }), title: `Send the whole voice: the ${U} plays it as its edited voice`, build: whole },
      toSyx: whole,
      fromSyx: (msgs) => { for (const m of msgs) { const r = B.decode(m); if (r?.voice) return r.voice; } return null; },
      nameField: { ...NAME, send: whole },
      slots: VOICE_SLOTS,
      toCommon: (d) => TR.voiceToCommon(d), fromCommon: (c, base) => TR.voiceFromCommon(c, base), setName: (d, name) => NAME.set(d, name),
      actions: [storeAction('voice'), { label: 'Init', title: `The ${U}'s own initial voice, into the editor and the ${U}'s edited voice`, run: async (api) => { const d = initVoice(); api.setData(d); api.send(whole(d, api.ctx), 'voice:whole'); } }],
    },
    {
      key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: B.MULTI_SIZE, init: initMulti, params: MULTI, name: multiName, cols: 3, notLive: true,
      sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: 8 }, (_, n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
      namesFrom: ['voice'],
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 8, section: (n) => `p${n}`, partLabel: (n) => `Part ${n + 1}`,
        columns: [
          { label: 'Channel', params: ['Receive Channel'], role: 'channel' }, { label: 'Voice', params: ['Bank', 'Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' },
          { label: 'Detune', params: ['Detune'] }, { label: 'Note Shift', params: ['Note Shift'], role: 'keyShift' }, { label: 'Low', params: ['Low Note'] }, { label: 'High', params: ['High Note'] },
        ],
        note: `The ${U} takes a multi only with its whole memory: Store on the Multi page writes it.`,
      },
      note: `The ${U} takes no single multi over MIDI: edit it here, then Store writes it into the memory (about a minute).`,
      nameField: NAME,
      slots: MULTI_SLOTS,
      toCommon: (d) => TR.multiToCommon(d), fromCommon: (c, base) => TR.multiFromCommon(c, base), setName: (d, name) => NAME.set(d, name),
      actions: [storeAction('multi'), { label: 'Init', title: `The ${U}'s own initial multi, into the editor`, run: async (api) => api.setData(initMulti()) }],
    },
  ],
  fullDump: [
    { request: 'Voice', expect: 1, gap: 200, retry: 1, accept: (raw) => B.kind(raw) === 'AE' && !B.isEmptyVoice(B.decode(raw).voice), silentOk: true, entry: 'Edited voice' },
    { request: 'Memory (64 voices, 16 multis)', expect: 1, gap: 200, retry: 1, timeout: MEMORY_WAIT, seconds: 20, accept: (raw) => B.kind(raw) === 'VM', entry: 'Internal memory' },
  ],
  requests: [
    { label: 'Voice', bytes: (ctx) => B.request('AE', dev(ctx)) },
    { label: 'Memory (64 voices, 16 multis)', bytes: (ctx) => B.request('VM', dev(ctx)) },
  ],
};

const TR = sy35Translator(VOICE, MULTI, { unit: U, family: id, awm: F.AWM_WAVES, fm: F.FM_WAVES });
if (own) withFirmware(def, firmware, ['voice', 'multi']);
if (more) Object.assign(def, more);

const _test = { BASE, presetVoice, presetMulti, waveLoads, NOTES };
return { def, VOICE, MULTI, voiceSlot, firmware, presetVoices, presetMultis, voiceOptions, initVoice, initMulti, readMemory, storeAt, _test };
}
