// Roland JD-800: patches, the multi setup, the special setup (a sound per key) and the system settings by SysEx (Roland
// DT1 / RQ1, model 3DH, addresses and sizes of 3 bytes).
//
// Addresses, ranges and value texts come from the unit's OS 1.01, run in an emulator (tools/roland/jd800/): ranges are the
// values its receiver keeps, texts what its LCD shows. docs/devices/roland-jd800.md has the details.
//
// The unit is in SINGLE or MULTI mode; only its buttons change that. The temporary patch exists in SINGLE, the patches of the
// parts, the part settings and the temporary special setup in MULTI: requests for the other mode's areas stay unanswered.

import { named, readText, readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, rq1, dt1Chunks, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { JD800_BLOCKS as FW, JD800_TEXTS as TX, JD800_WAVES } from './roland-jd800-fw.js';
import { dt1Blocks } from './roland-dt1-blocks.js';
import { jdTranslator } from './roland-jd-translate.js';

const MODEL = [0x3d];
const NO_PATCH = 128; // "Patch" of a part before the editor knows which one it is
const R = dt1Blocks({ join: true, model: MODEL, alen: 3, nameLength: 16, wide: 7, blocks: { ...FW, pick: Array.from({ length: 5 }, () => [NO_PATCH, 0, NO_PATCH]) } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adr = (n) => intToAddr(n, 3);
const T = (top, at = 0) => (top << 14) + at;

// ------------------------------------------------------------------ values as the LCD shows them
const NOTE = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const sign = (v) => (v > 0 ? `+${v}` : String(v));
const list = (names) => ({ options: named(names) });
const opt = (...names) => list(names);
const ONOFF = { ...opt('OFF', 'ON'), control: 'switch' };
const FADER = { control: 'fader' };
const S50 = { ...FADER, format: (v) => sign(v - 50) };
const S10 = { ...FADER, format: (v) => sign(v - 10) };
const DB = { format: (v) => `${sign(v - 15)}dB` };
const HZ = { format: (v) => `${((v + 1) / 10).toFixed(1)}Hz` };
const text = (l) => ({ format: (v) => l[v] ?? String(v) });
const FEEDBACK = { format: (v) => `${sign((v - 49) * 2)}%` };
const PAN = { format: (v) => (v < 30 ? `L${30 - v}` : v === 30 ? '0' : `${v - 30}R`) };
const VIA = { ...FADER, format: (v) => (v < 50 ? `LFO2 ${50 - v}` : v === 50 ? '0' : `LFO1 ${v - 50}`), help: 'Up: more of LFO 1. Down: more of LFO 2.' };
const CH = { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) };
const CH_OFF = { options: [...CH.options, [16, 'OFF']] };
const REL = { ...FADER, format: (v) => (v === 101 ? 'REL' : String(v)), help: 'REL: the LFO starts when the key is released.' };
const letters = ['A', 'B', 'C', 'D'];

// ------------------------------------------------------------------ waves
const no3 = (i) => String(i + 1).padStart(3, '0');
const wave = { dynamic: (d, _ctx, p) => {
  const internal = d[p.offset - 1] === 0;
  const options = Array.from({ length: internal ? JD800_WAVES.length : 255 }, (_, i) => [i, internal ? `${no3(i)} ${JD800_WAVES[i]}` : no3(i)]);
  const now = p.get(d);
  if (now >= options.length) options.push([now, `${no3(now)} (no such wave)`]);
  return { options, format: (v) => options.find(([x]) => x === v)?.[1] ?? no3(v) };
} };

// ------------------------------------------------------------------ parameters: [offset, label, card, display]
const nameSpec = (n) => Array.from({ length: n }, (_, i) => [i, `Name ${i + 1}`, 'Name', { hidden: true }]);
const eq = (at) => [
  [at, 'EQ low freq', 'Equalizer', opt('200Hz', '400Hz')], [at + 1, 'EQ low gain', 'Equalizer', DB], [at + 2, 'EQ mid freq', 'Equalizer', list(TX.MID_FREQ)], [at + 3, 'EQ mid Q', 'Equalizer', list(TX.MID_Q)],
  [at + 4, 'EQ mid gain', 'Equalizer', DB], [at + 5, 'EQ high freq', 'Equalizer', opt('4kHz', '8kHz')], [at + 6, 'EQ high gain', 'Equalizer', DB],
];
const eqGraph = (at) => ({ eq: { bands: [{ type: 'lowshelf', freq: at(0), gain: at(1) }, { type: 'peak', freq: at(2), gain: at(4), q: at(3) }, { type: 'highshelf', freq: at(5), gain: at(6) }], range: 15 } });
const ATBEND = { ...list(TX.BEND_AT.map((s) => sign(Number(s)))), help: 'Semitones the pitch moves with full aftertouch.' };
const notAbove = { dynamic: (d, _c, p) => ({ max: d[p.offset + 1] }) };
const notBelow = { dynamic: (d, _c, p) => ({ min: d[p.offset - 1] }) };
// four switches in one byte
const bits = (at, label, group, help) => letters.map((l, i) => [at, `${label} ${l}`, group, { ...ONOFF, key: `c_${at}_${l}`, bits: 1, shift: i, min: 0, max: 1, default: i ? 0 : 1, help }]);

const PATCH_COMMON = [
  ...nameSpec(16),
  [0x10, 'Level', 'Common', FADER], ...bits(0x21, 'Tone', 'Tones that sound', 'The LAYER buttons.'), ...bits(0x22, 'Edit tone', 'Tones the panel edits', 'The ACTIVE buttons: which tones the faders of the JD-800 change. Not heard.'),
  [0x19, 'Bender range down', 'Bend'], [0x1a, 'Bender range up', 'Bend'], [0x1b, 'Aftertouch bend', 'Bend', ATBEND],
  [0x1c, 'Solo', 'Solo and portamento', { ...ONOFF, relayout: true }], [0x1d, 'Solo legato', 'Solo and portamento', ONOFF], [0x1e, 'Portamento', 'Solo and portamento', { ...ONOFF, help: 'Works while Solo is on.' }], [0x1f, 'Portamento mode', 'Solo and portamento', opt('NORMAL', 'LEGATO')], [0x20, 'Portamento time', 'Solo and portamento'],
  ...letters.flatMap((l, i) => [[0x11 + i * 2, `Tone ${l} low`, 'Key ranges', { format: NOTE, input: 'number', ...notAbove }], [0x12 + i * 2, `Tone ${l} high`, 'Key ranges', { format: NOTE, input: 'number', ...notBelow }]]),
  ...eq(0x23),
  [0x2a, 'Key mode', 'MIDI from the keyboard', { ...opt('WHOLE', 'SPLIT', 'DUAL'), help: 'What the JD-800\'s own keys send.' }], [0x2b, 'Split point', 'MIDI from the keyboard', { format: (v) => NOTE(v + 24) }],
  [0x2c, 'Lower channel', 'MIDI from the keyboard', CH], [0x2d, 'Upper channel', 'MIDI from the keyboard', CH], [0x2e, 'Lower program change', 'MIDI from the keyboard', { input: 'number', format: (v) => String(v + 1) }], [0x2f, 'Upper program change', 'MIDI from the keyboard', { input: 'number', format: (v) => String(v + 1) }],
  [0x30, 'Hold mode', 'MIDI from the keyboard', { ...opt('UPPER', 'LOWER', 'BOTH'), help: 'The zone the hold pedal is sent for.' }],
];

// Orders in the unit's own numbering, as its LCD shows them (DS PH SP EN, CH DL RV)
const SEQ_A = ['DPSE', 'DPES', 'DSEP', 'DSPE', 'DEPS', 'DESP', 'PDSE', 'PDES', 'PSED', 'PSDE', 'PEDS', 'PESD', 'SPDE', 'SPED', 'SDEP', 'SDPE', 'SEPD', 'SEDP', 'EPSD', 'EPDS', 'ESDP', 'ESPD', 'EDPS', 'EDSP'].map((s) => [...s].map((c) => ({ D: 'Distortion', P: 'Phaser', S: 'Spectrum', E: 'Enhancer' })[c]).join(' > '));
const SEQ_B = ['Chorus > Delay > Reverb', 'Chorus > Reverb > Delay', 'Delay > Chorus > Reverb', 'Delay > Reverb > Chorus', 'Reverb > Chorus > Delay', 'Reverb > Delay > Chorus'];
/** Delay (7 bytes), chorus (5) and reverb (6), as in a patch and in the system settings (the effects of MULTI). */
const blockB = (at) => [
  [at, 'Delay center tap', 'Delay', text(TX.TAP)], [at + 1, 'Delay center level', 'Delay'], [at + 2, 'Delay left tap', 'Delay', text(TX.TAP)], [at + 3, 'Delay left level', 'Delay'], [at + 4, 'Delay right tap', 'Delay', text(TX.TAP)], [at + 5, 'Delay right level', 'Delay'], [at + 6, 'Delay feedback', 'Delay', FEEDBACK],
  [at + 7, 'Chorus rate', 'Chorus', HZ], [at + 8, 'Chorus depth', 'Chorus'], [at + 9, 'Chorus delay', 'Chorus', text(TX.CHORUS_DELAY)], [at + 10, 'Chorus feedback', 'Chorus', FEEDBACK], [at + 11, 'Chorus level', 'Chorus'],
  [at + 12, 'Reverb type', 'Reverb', list(TX.REVERB)], [at + 13, 'Reverb pre delay', 'Reverb', { format: (v) => `${v}ms` }], [at + 14, 'Reverb early ref level', 'Reverb'], [at + 15, 'Reverb HF damp', 'Reverb', list(TX.HF_DAMP)], [at + 16, 'Reverb time', 'Reverb', text(TX.REVERB_TIME)], [at + 17, 'Reverb level', 'Reverb'],
];
const EFFECTS = [
  [0x00, 'Sequence A', 'Order', { ...list(SEQ_A), help: 'The order of the four effects of block A, which come first.' }], [0x01, 'Sequence B', 'Order', { ...list(SEQ_B), help: 'The order of the three effects of block B.' }],
  [0x09, 'Balance B', 'Order', { format: (v) => `DRY ${100 - v} : EFF ${v}`, help: 'Direct sound against the effects of block B.' }],
  [0x02, 'Distortion', 'Distortion', ONOFF], [0x0a, 'Distortion type', 'Distortion', list(TX.DISTORTION)], [0x0b, 'Distortion drive', 'Distortion'], [0x0c, 'Distortion level', 'Distortion'],
  [0x03, 'Phaser', 'Phaser', ONOFF], [0x0d, 'Phaser manual', 'Phaser', text(TX.MANUAL)], [0x0e, 'Phaser rate', 'Phaser', HZ], [0x0f, 'Phaser depth', 'Phaser'], [0x10, 'Phaser resonance', 'Phaser'], [0x11, 'Phaser mix', 'Phaser'],
  [0x04, 'Spectrum', 'Spectrum', ONOFF], ...Array.from({ length: 6 }, (_, i) => [0x12 + i, `Spectrum band ${i + 1}`, 'Spectrum', { ...FADER, format: (v) => sign(v - 15) }]), [0x18, 'Spectrum width', 'Spectrum', opt('1', '2', '3', '4', '5')],
  [0x05, 'Enhancer', 'Enhancer', ONOFF], [0x19, 'Enhancer sens', 'Enhancer'], [0x1a, 'Enhancer mix', 'Enhancer'],
  [0x07, 'Delay', 'Delay', ONOFF], [0x06, 'Chorus', 'Chorus', ONOFF], [0x08, 'Reverb', 'Reverb', ONOFF], ...blockB(0x1b),
];

const lfo = (n, at) => [
  [at, `LFO${n} rate`, `LFO ${n}`, FADER], [at + 1, `LFO${n} delay`, `LFO ${n}`, REL], [at + 2, `LFO${n} fade`, `LFO ${n}`, { ...S50, help: 'Below 0 the LFO fades out, above 0 it fades in.' }],
  [at + 3, `LFO${n} waveform`, `LFO ${n}`, opt('TRI', 'SAW', 'SQU', 'S/H', 'RND')], [at + 4, `LFO${n} offset`, `LFO ${n}`, opt('+', '0', '-')], [at + 5, `LFO${n} key trigger`, `LFO ${n}`, ONOFF],
];
const lfoSelect = opt('LFO 1', 'LFO 2');
const follow = (l) => ({ ...FADER, format: (v) => l[v] ?? String(v) });
const TONE = [
  [0x0e, 'WG source', 'WG', { ...opt('INT', 'CRD'), relayout: true, help: 'CRD: waves of a WAVEFORM card. Without one the JD-800 keeps INT.' }], [0x0f, 'WG waveform', 'WG', wave],
  [0x11, 'WG pitch coarse', 'WG', { ...FADER, format: (v) => sign(v - 48) }], [0x12, 'WG pitch fine', 'WG', S50], [0x13, 'WG pitch random', 'WG', FADER], [0x14, 'WG key follow', 'WG', follow(TX.PITCH_KF)],
  [0x15, 'WG bender', 'WG', ONOFF], [0x16, 'WG A-touch bend', 'WG', ONOFF], [0x17, 'WG LFO1 depth', 'WG', S50], [0x18, 'WG LFO2 depth', 'WG', S50], [0x19, 'WG lever sens', 'WG', VIA], [0x1a, 'WG A-touch sens', 'WG', VIA],
  [0x00, 'Velocity curve', 'WG', opt('1', '2', '3', '4')], [0x01, 'Hold control', 'WG', { ...ONOFF, help: 'ON: the tone follows the hold pedal.' }],
  [0x1b, 'P-ENV velocity', 'P-ENV', S50], [0x1c, 'P-ENV time velocity', 'P-ENV', S50], [0x1d, 'P-ENV time key follow', 'P-ENV', S10], [0x1e, 'P-ENV level 0', 'P-ENV', S50], [0x1f, 'P-ENV time 1', 'P-ENV', FADER], [0x20, 'P-ENV level 1', 'P-ENV', S50], [0x21, 'P-ENV time 2', 'P-ENV', FADER], [0x22, 'P-ENV time 3', 'P-ENV', FADER], [0x23, 'P-ENV level 2', 'P-ENV', S50],
  [0x24, 'TVF mode', 'TVF', opt('HPF', 'BPF', 'LPF')], [0x25, 'TVF cutoff freq', 'TVF', FADER], [0x26, 'TVF resonance', 'TVF', FADER], [0x27, 'TVF cutoff key follow', 'TVF', follow(TX.CUTOFF_KF)], [0x28, 'TVF A-touch sens', 'TVF', S50], [0x29, 'TVF LFO select', 'TVF', lfoSelect], [0x2a, 'TVF LFO depth', 'TVF', S50], [0x2b, 'TVF ENV depth', 'TVF', S50],
  [0x2c, 'F-ENV velocity', 'F-ENV', S50], [0x2d, 'F-ENV time velocity', 'F-ENV', S50], [0x2e, 'F-ENV time key follow', 'F-ENV', S10], ...['time 1', 'level 1', 'time 2', 'level 2', 'time 3', 'sustain level', 'time 4', 'level 4'].map((l, i) => [0x2f + i, `F-ENV ${l}`, 'F-ENV', FADER]),
  [0x37, 'TVA bias direction', 'TVA', { ...opt('UP', 'LOW', 'U&L'), help: 'Which side of the bias point the bias changes.' }], [0x38, 'TVA bias point', 'TVA', { ...FADER, format: NOTE }], [0x39, 'TVA bias level', 'TVA', S10], [0x3a, 'TVA level', 'TVA', FADER], [0x3b, 'TVA A-touch sens', 'TVA', S50], [0x3c, 'TVA LFO select', 'TVA', lfoSelect], [0x3d, 'TVA LFO depth', 'TVA', S50],
  [0x3e, 'A-ENV velocity', 'A-ENV', S50], [0x3f, 'A-ENV time velocity', 'A-ENV', S50], [0x40, 'A-ENV time key follow', 'A-ENV', S10], ...['time 1', 'level 1', 'time 2', 'level 2', 'time 3', 'sustain level', 'time 4'].map((l, i) => [0x41 + i, `A-ENV ${l}`, 'A-ENV', FADER]),
  ...lfo(1, 0x02), ...lfo(2, 0x08),
];
// lists and switches before the faders in every card, an envelope's stages before its velocity and key follow settings
const rank = ([, label, , x = {}]) => (x.control !== 'fader' ? 0 : /-ENV .*(velocity|key follow)/.test(label) ? 2 : 1);
const CARDS = [...new Set(TONE.map((x) => x[2]))];
TONE.sort((a, b) => CARDS.indexOf(a[2]) - CARDS.indexOf(b[2]) || rank(a) - rank(b));
const EFFECT_MODE = { ...opt('DRY', 'REV', 'CHO+REV', 'DLY+REV'), help: 'The multi effects it goes to (System page).' };
const OUTPUT = { ...opt('MIX', 'DIR'), help: 'DIR: the DIRECT OUT jacks, without effects.' };
const SPECIAL_COMMON = [...eq(0), [7, 'Bender range down', 'Bend'], [8, 'Bender range up', 'Bend'], [9, 'Aftertouch bend', 'Bend', ATBEND]];
const KEY = [...nameSpec(10), [0x0a, 'Mute group', 'Key', { ...opt('OFF', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'), help: 'Keys of one group cut each other off.' }], [0x0b, 'ENV mode', 'Key', opt('SUSTAIN', 'NO SUSTAIN')], [0x0c, 'Pan', 'Key', PAN], [0x0d, 'Effect mode', 'Key', EFFECT_MODE], [0x0e, 'Effect level', 'Key']];
const PATCH_PICK = programList({ object: 'patch', count: 129, label: (v) => (v === NO_PATCH ? 'Not known' : slotLabel(v >> 6, v & 63)), slot: (v) => (v < 128 ? [v >> 6, v & 63] : null) });
const PART = [[2, 'Rx channel', 'Part', CH_OFF], [0, 'Level', 'Part', FADER], [1, 'Pan', 'Part', PAN], [3, 'Output', 'Part', OUTPUT], [4, 'Effect mode', 'Part', EFFECT_MODE], [5, 'Effect level', 'Part', FADER]];
const PART_S = [[1, 'Rx channel', 'Part', CH_OFF], [0, 'Level', 'Part', FADER], [2, 'Output', 'Part', OUTPUT]];
const S5 = { format: (v) => sign(v - 5) };
const SYSTEM = [
  [0, 'Master tune', 'Tune and tone', { format: (v) => `${(440 * 2 ** ((v - 50) / 1200)).toFixed(1)}Hz` }], [1, 'Treble control', 'Tune and tone', S5], [2, 'Mid control', 'Tune and tone', S5], [3, 'Bass control', 'Tune and tone', S5],
  [4, 'Chorus switch', 'Effects on', ONOFF], [5, 'Delay switch', 'Effects on', ONOFF], [6, 'Reverb switch', 'Effects on', ONOFF], ...blockB(7),
];

// ------------------------------------------------------------------ the objects
const SINGLE = T(0); const PARTS_AT = T(0, 0x800); const PART_SIZE = 0x152;
const SPECIAL_TEMP = T(1); const SYSTEM_AT = T(2); const MULTI_AT = T(3); const SPECIAL_INT = T(4); const PATCHES_AT = T(5);
const PATCH_SIZE = 0x180; const SPECIAL_SIZE = 10 + 61 * 88;
const memPatch = (i) => PATCHES_AT + i * PATCH_SIZE;
/** Where a byte of a patch is in the patch of part n: without the 46 bytes of effects. */
const inPart = (n) => (a) => (a < 0x32 ? PARTS_AT + n * PART_SIZE + a : a < 0x60 ? null : PARTS_AT + n * PART_SIZE + a - 0x2e);
const patchTarget = { key: 'single', base: SINGLE };
const partOf = () => (patchTarget.key === 'single' ? -1 : Number(patchTarget.key.slice(1)));
function setPatchTarget(v) { patchTarget.key = v; patchTarget.base = v === 'single' ? SINGLE : inPart(Number(v.slice(1))); }

const patchBuilt = R.build([
  { key: 'c', block: 'common', spec: PATCH_COMMON, address: 0, section: 'common' },
  { key: 'e', block: 'effects', spec: EFFECTS, address: 0x32, section: 'effects' },
  ...[0, 1, 2, 3].map((n) => ({ key: `t${n}`, block: 'tone', spec: TONE, address: 0x60 + n * 72, section: `t${n}` })),
], (a) => (typeof patchTarget.base === 'function' ? patchTarget.base(a) : patchTarget.base + a));
for (const p of patchBuilt.params) if (p.section === 'effects') p.dynamic = () => ({ hidden: partOf() >= 0 }); // a part's patch has none

const PART_KEYS = ['p0', 'p1', 'p2', 'p3', 'p4', 'ps'];
const multiBuilt = R.build([
  ...[0, 1, 2, 3, 4].map((n) => ({ key: `p${n}`, block: 'part', spec: PART, address: MULTI_AT + n * 6, section: `p${n}` })),
  { key: 'ps', block: 'partS', spec: PART_S, address: MULTI_AT + 30, section: 'ps' },
  { key: 'pick', block: 'pick', spec: [0, 1, 2, 3, 4].map((n) => [n, 'Patch', 'Part', { ...PATCH_PICK, help: 'Loads the patch into this part (a program change on its channel). C: the DATA card.' }]), address: -1000, section: 'p0' },
], (a) => (a < 0 ? null : a));
const PICK_AT = multiBuilt.parts[6].offset;
for (const [n, p] of multiBuilt.params.filter((x) => x.label === 'Patch').entries()) {
  p.section = `p${n}`;
  p.send = (v, _ctx, d) => { const ch = d[n * 6 + 2]; return v < NO_PATCH && ch < 16 ? [0xc0 | ch, v] : []; };
}

const KEYS = Array.from({ length: 61 }, (_, i) => 36 + i);
const specialTarget = { key: 'temp', base: SPECIAL_TEMP };
const specialBuilt = R.build([
  { key: 'c', block: 'special', spec: SPECIAL_COMMON, address: 0, section: 'common' },
  ...KEYS.flatMap((k, i) => [{ key: `k${k}`, block: 'key', spec: KEY, address: 10 + i * 88, section: `k${k}` }, { key: `w${k}`, block: 'tone', spec: TONE, address: 26 + i * 88, section: `k${k}` }]),
], (a) => specialTarget.base + a);
const keyAt = (k) => 10 + (k - 36) * 88;
const keyName = (d, k) => readText(d, keyAt(k), 10);
const sysBuilt = R.build([{ key: 's', block: 'system', spec: SYSTEM, address: SYSTEM_AT, section: 'common' }]);

const initPatch = () => { const d = R.defaults(patchBuilt); d.set([...'Init'].map((c) => c.charCodeAt(0)), 0); return d; };
function initMulti() { const d = R.defaults(multiBuilt); for (let n = 0; n < 5; n++) d[n * 6 + 2] = n; return d; }
function initSpecial() {
  const d = R.defaults(specialBuilt);
  for (const k of KEYS) for (const [i, c] of [...NOTE(k)].entries()) d[keyAt(k) + i] = c.charCodeAt(0);
  return d;
}

// ------------------------------------------------------------------ slots: internal I-11..I-88, DATA card C-11..C-88
const BANKS = [[0, 'Internal'], [1, 'DATA card']];
function slotLabel(bank, i) { return `${bank ? 'C' : 'I'}-${(i >> 3) + 1}${(i & 7) + 1}`; }
/** The channel that selects a patch for the copy being edited: 0-15, or 16 when that part receives nothing. */
const patchChannel = (ctx) => { const n = partOf(); return n < 0 ? ctx.channel : ctx.loaded?.has('multi') ? ctx.data.multi[n * 6 + 2] : n; };
const nameAt = async (api, a) => readText(await readBlock(api.g.client, MODEL, api.ctx.deviceId, adr(a), 16), 0, 16);
/** Does the unit answer for this address (is it in the mode that has it)? */
async function answers(api, a) { try { await readBlock(api.g.client, MODEL, api.ctx.deviceId, adr(a), 1, { timeout: 700, retries: 1 }); return true; } catch (err) { if (err?.cancelled) throw err; return false; } } // (closed meanwhile: no answer is missing)
const SILENT = 'The JD-800 does not answer. Check Rx exclusive (ON-1) and Unit number on its MIDI pages, and the device ID here.';
const targetAt = () => (partOf() < 0 ? SINGLE : PARTS_AT + partOf() * PART_SIZE);
/** Edit a copy the unit has in its mode now: SINGLE's patch, or part 1's in MULTI. */
async function matchMode(api) {
  if (await answers(api, targetAt())) return;
  const was = patchTarget.key;
  setPatchTarget(was === 'single' ? 'p0' : 'single');
  if (await answers(api, targetAt())) return;
  setPatchTarget(was);
  throw new Error(SILENT);
}
async function needMulti(api, a) {
  if (await answers(api, a)) return;
  throw new Error(await answers(api, SYSTEM_AT) ? 'The JD-800 is in SINGLE mode: press MULTI on it.' : SILENT);
}
const select = (ctx, bank, i) => { const ch = patchChannel(ctx); return ch > 15 ? null : [0xc0 | ch, bank * 64 + i]; };
const patchData = (api) => R.fetchParts(api, patchBuilt, patchTarget.base);
/** A card patch: its addresses do not exist, so it is selected and the temporary copy read. A marker name shows whether it came. */
async function fetchCard(api, i) {
  await matchMode(api);
  const pc = select(api.ctx, 1, i);
  if (!pc) throw new Error('This part receives on no channel (MIDI channels page), so it cannot load a card patch.');
  const name = targetAt();
  const before = await readBlock(api.g.client, MODEL, api.ctx.deviceId, adr(name), 16);
  const marker = [...'?Card patch?    '].map((c) => c.charCodeAt(0));
  api.send(dt1(MODEL, api.ctx.deviceId, adr(name), marker));
  api.send(pc);
  await sleep(api.g?.demo ? 0 : 400);
  const d = await patchData(api);
  if (!marker.every((c, k) => d[k] === c)) return d;
  api.send(dt1(MODEL, api.ctx.deviceId, adr(name), Array.from(before)));
  throw new Error('The JD-800 loaded no card patch: is a DATA card in it, and Rx program change ON?');
}
/** The multi setup, and which stored patch each part plays (by its name). */
async function fetchMulti(api) {
  await needMulti(api, MULTI_AT);
  const d = await R.fetchParts(api, multiBuilt);
  const names = api.ctx.names?.patch;
  for (let n = 0; n < 5; n++) {
    const now = (await nameAt(api, PARTS_AT + n * PART_SIZE)).trim();
    for (let v = 0; v < 128; v++) if (names?.get(`${v >> 6}:${v & 63}`)?.trim() === now) { d[PICK_AT + n] = v; break; }
  }
  return d;
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
/** mode: 'single' | 'multi' as the unit; 'both' (demo): answers for either, as there are no buttons to press. */
function simulate({ mode = 'both' } = {}) {
  const mem = new Uint8Array(T(8));
  const put = (built, base, d) => { for (const p of built.parts) { const a = typeof base === 'function' ? base(p.address) : base + p.address; if (a !== null && a >= 0) mem.set(d.subarray(p.offset, p.offset + p.size), a); } };
  const demo = (i) => {
    const d = initPatch(); const set = (s, l, v) => writeParam(d, patchBuilt.params.find((p) => p.section === s && p.label === l), v);
    TR.setName(d, i ? `Demo ${JD800_WAVES[(i * 7) % 108]}` : 'Init');
    set('t0', 'WG waveform', i ? (i * 7) % 108 : 0);
    if (i % 3 === 1) { set('common', 'Tone B', 1); set('t1', 'WG waveform', (i * 5) % 108); set('t1', 'WG pitch fine', 56); }
    if (i % 2) { set('t0', 'TVF cutoff freq', 60); set('effects', 'Chorus', 1); }
    if (i % 4 === 2) { set('effects', 'Reverb', 1); set('t0', 'A-ENV time 1', 60); set('t0', 'A-ENV time 4', 70); }
    return d;
  };
  const special = initSpecial();
  KEYS.forEach((k, i) => { const w = 46 + i; TR.setKeyName(special, k, JD800_WAVES[w % 108]); writeParam(special, specialBuilt.params.find((p) => p.section === `k${k}` && p.label === 'WG waveform'), w % 108); });
  for (let i = 0; i < 64; i++) mem.set(demo(i), memPatch(i));
  put(sysBuilt, 0, R.defaults(sysBuilt)); put(multiBuilt, 0, initMulti()); mem[MULTI_AT + 31] = 9;
  mem.set(special, SPECIAL_INT); mem.set(special, SPECIAL_TEMP);
  const loadPart = (n, i) => put(patchBuilt, inPart(n), mem.slice(memPatch(i), memPatch(i + 1)));
  mem.copyWithin(SINGLE, memPatch(0), memPatch(1)); for (let n = 0; n < 5; n++) loadPart(n, n);
  const inMode = (a) => {
    if (a >= T(7)) return false;
    if (a < PATCH_SIZE) return mode !== 'multi';
    if (a < T(2) || (a >= MULTI_AT && a < SPECIAL_INT)) return mode !== 'single' && (a >= T(3) ? a < MULTI_AT + 34 : a >= T(1) ? a < T(1) + SPECIAL_SIZE : a >= PARTS_AT && a < PARTS_AT + 5 * PART_SIZE);
    if (a < T(3)) return a < SYSTEM_AT + sysBuilt.size;
    return a < T(4) + SPECIAL_SIZE || (a >= PATCHES_AT && a < memPatch(64));
  };
  return {
    mem,
    handle(d) {
      if ((d[0] & 0xf0) === 0xc0) {
        const ch = d[0] & 15;
        if (d[1] > 63) return []; // no card
        if (mode !== 'multi' && ch === 0) mem.copyWithin(SINGLE, memPatch(d[1]), memPatch(d[1] + 1));
        if (mode !== 'single') for (let n = 0; n < 5; n++) if (mem[MULTI_AT + n * 6 + 2] === ch) loadPart(n, d[1]);
        return [];
      }
      if (d[0] === 0xf0 && d[1] === 0x7e) return []; // no identity reply
      if (d[0] !== 0xf0 || d[1] !== 0x41 || d[3] !== MODEL[0]) return null;
      const a = addrToInt(Array.from(d.slice(5, 8)));
      if (d[4] === 0x12) { const p = parseDt1(d, MODEL, 3); if (p?.ok) p.data.forEach((b, i) => { if (inMode(a + i)) mem[a + i] = b; }); return []; }
      if (d[4] !== 0x11) return [];
      const size = addrToInt(Array.from(d.slice(8, 11))); const out = [];
      for (let i = 0; i < size; i++) {
        if (!inMode(a + i)) continue;
        let n = 1; while (n < 256 && i + n < size && inMode(a + i + n)) n++;
        out.push(dt1(MODEL, d[2], adr(a + i), Array.from(mem.slice(a + i, a + i + n)))); i += n - 1;
      }
      return out;
    },
  };
}

// ------------------------------------------------------------------ the display
/** 07 00 00: two lines of 22 characters, write only; nothing is stored. The OS takes no more than 44. */
const showText = {
  label: 'Show a text', title: 'Show two lines of text on the JD-800\'s display. Nothing is stored',
  run: async (api) => {
    const r = await api.form('Show a text', [{ key: 'a', label: 'Line 1', type: 'text', value: '' }, { key: 'b', label: 'Line 2', type: 'text', value: '' }], 'Send', 'Up to 22 characters a line. It stays until the JD-800 shows something else.');
    if (!r) return;
    const line = (s) => String(s ?? '').replace(/[^\x20-\x7d]/g, ' ').slice(0, 22).padEnd(22);
    if ((r.a + r.b).trim()) api.send(dt1(MODEL, api.ctx.deviceId, adr(T(7)), Array.from(line(r.a) + line(r.b), (c) => c.charCodeAt(0))));
  },
};

// ------------------------------------------------------------------ messages and files
const hex = (l) => Array.from(l, (b) => b.toString(16).padStart(2, '0')).join(' ');
const parse = (raw) => parseDt1(raw, MODEL, 3);
function describe(raw) {
  const p = parse(raw);
  if (p) return `JD-800 DT1 ${hex(p.addr)} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}`;
  if (raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11) return `JD-800 RQ1 ${hex(raw.slice(5, 8))} size ${addrToInt(Array.from(raw.slice(8, 11)))}`;
  return null;
}
/** What an address holds: {object, base, key, label, end}. */
function place(a) {
  if (a < PATCH_SIZE) return { object: 'patch', base: SINGLE, key: 'tp', label: 'Temporary patch (SINGLE)', end: PATCH_SIZE };
  if (a >= PARTS_AT && a < PARTS_AT + 5 * PART_SIZE) { const n = Math.floor((a - PARTS_AT) / PART_SIZE); return { object: 'patch', base: inPart(n), key: `pp${n}`, label: `Patch of part ${n + 1}`, end: PARTS_AT + (n + 1) * PART_SIZE }; }
  if (a >= SPECIAL_TEMP && a < SPECIAL_TEMP + SPECIAL_SIZE) return { object: 'special', base: SPECIAL_TEMP, key: 'ts', label: 'Temporary special setup', end: SPECIAL_TEMP + SPECIAL_SIZE };
  if (a >= SYSTEM_AT && a < SYSTEM_AT + sysBuilt.size) return { object: 'system', base: SYSTEM_AT, key: 'sys', label: 'System', end: SYSTEM_AT + sysBuilt.size };
  if (a >= MULTI_AT && a < MULTI_AT + 34) return { object: 'multi', base: undefined, key: 'mul', label: 'Multi setup', end: MULTI_AT + 34 };
  if (a >= SPECIAL_INT && a < SPECIAL_INT + SPECIAL_SIZE) return { object: 'special', base: SPECIAL_INT, key: 'is', label: 'Internal special setup', end: SPECIAL_INT + SPECIAL_SIZE };
  if (a >= PATCHES_AT && a < memPatch(64)) { const i = Math.floor((a - PATCHES_AT) / PATCH_SIZE); return { object: 'patch', base: memPatch(i), key: `i${i}`, label: `Internal patch ${slotLabel(0, i)}`, end: memPatch(i + 1) }; }
  return null;
}
/** The unit cuts a dump every 256 bytes, across the patches: the same data with a message per patch at most. */
function perObject(m) {
  const p = parse(m);
  if (!p?.ok) return [m];
  const out = [];
  for (let i = 0; i < p.data.length;) {
    const a = addrToInt(p.addr) + i;
    const n = Math.min(p.data.length - i, (place(a)?.end ?? Infinity) - a);
    out.push(n === p.data.length ? m : Uint8Array.from(dt1(MODEL, p.dev, adr(a), Array.from(p.data.slice(i, i + n)))));
    i += n;
  }
  return out;
}
const fromSyx = (built, object) => { const f = R.fromSyx(built, (a) => { const w = place(a); return w?.object === object ? w.base : null; }); return (msgs) => f(msgs.flatMap(perObject)); };
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs.flatMap(perObject)) {
    const p = parse(m);
    const a = p?.ok ? addrToInt(p.addr) : 0;
    const w = (p?.ok && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const item = items.get(w.key);
    item.msgs.push(m);
    const first = typeof w.base === 'function' ? w.base(0) : w.base;
    if (w.object === 'patch' && a === first && p.data.length >= 16) item.name = readText(p.data, 0, 16);
  }
  return [...items.values()];
}

const TR = {
  ...jdTranslator({ patch: patchBuilt.params, multi: multiBuilt.params, special: specialBuilt.params, waves: JD800_WAVES, family: 'roland-jd800', model: 'roland-jd800', unit: 'JD-800', keys: [36, 96], cutoffKf: TX.CUTOFF_KF.map(Number) }),
  setKeyName: (d, k, s) => { const t = String(s).padEnd(10).slice(0, 10); for (let i = 0; i < 10; i++) d[keyAt(k) + i] = t.charCodeAt(i); },
};

// ------------------------------------------------------------------ pages
const byLabel = (ps) => (l) => ps.find((p) => p.label === l)?.key;
const four = (k) => (ps) => { const key = byLabel(ps); return key(`${k}-ENV time 1`) ? { times: [1, 2, 3, 4].map((i) => key(`${k}-ENV time ${i}`)), levels: [key(`${k}-ENV level 1`), key(`${k}-ENV level 2`), key(`${k}-ENV sustain level`), k === 'F' ? key('F-ENV level 4') : 0], start: 0, sustain: 2 } : false; };
const pitchEnv = (ps) => { const key = byLabel(ps); return key('P-ENV time 1') ? { times: [1, 2, 3].map((i) => key(`P-ENV time ${i}`)), levels: [key('P-ENV level 1'), 0, key('P-ENV level 2')], start: key('P-ENV level 0'), sustain: 1, bipolar: true } : false; };
const TONE_CARDS = { 'P-ENV': { envelope: pitchEnv }, 'F-ENV': { envelope: four('F') }, 'A-ENV': { envelope: four('A') } };
const TARGETS = [['single', 'SINGLE'], ...[0, 1, 2, 3, 4].map((n) => [`p${n}`, `MULTI part ${n + 1}`])];
const send = (built, base) => ({ label: 'Send to JD-800', title: 'Replaces what the JD-800 is playing now, not a memory', build: (data, ctx) => R.writeParts(built, data, ctx.deviceId, base?.()) });
const kitColumns = ['WG waveform', 'WG pitch coarse', 'TVA level', 'Pan', 'Mute group', 'ENV mode', 'Effect mode', 'Effect level'];
const keyParams = new Map(specialBuilt.params.map((p) => [`${p.section}|${p.label}`, p]));

export default {
  unitSetup: [
    { name: 'Rx exclusive', value: 'ON-1', where: 'MIDI button, page "Rx exclusive"', need: 'everything this editor reads and sends.', required: true, more: 'ON-1 from the factory: only messages for its own unit number. ON-2 takes any unit number. The JD-800 always answers with the number it was asked with.' },
    { name: 'Unit number', value: '17', where: 'MIDI button, page "Unit number"', need: 'every SysEx message: it must match the device ID on this page.', required: true, more: 'Unit number 17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'SINGLE or MULTI', value: 'the one you edit', where: 'SINGLE and MULTI buttons', need: 'editing what is playing.', more: 'SINGLE plays one patch, MULTI the parts and the special setup. MIDI cannot switch it. The memories and system settings work in both.' },
    { name: 'Rx program change', value: 'ON', where: 'MIDI button, page "Rx program change"', need: 'selecting patches from here.' },
    { name: 'Tx edit data', value: 'ON', where: 'MIDI button, page "Tx edit data"', need: 'seeing here what you change on the faders.', more: 'The JD-800 sends the changes of the tones only, not those of Common and Effects: use Get from device for them.' },
  ],
  coverage: 'Edits the JD-800\'s patches, multi setup, special setup and system settings (OS 1.01). Reads and writes the 64 internal patches and the internal special setup. Patches of a DATA card can be played and read, not stored. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  identity: false,
  minGap: 20,
  speedTest: { target: { object: 'system', label: 'System settings' } },
  describe,
  recognise: (raw) => !!parse(raw)?.ok,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0],
  isRequest: (raw) => raw?.[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11,
  simulate,
  libraryItems,
  fullDump: ['System', { request: 'Internal patches', entry: 'Internal patches' }, 'Internal special setup', { request: 'Temporary patch (SINGLE)', silentOk: true }, { request: 'Multi setup', silentOk: true }, { request: 'Patches of the parts (MULTI)', silentOk: true }, { request: 'Temporary special setup (MULTI)', silentOk: true }],
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: sysBuilt.size, autoLoad: true,
      init: () => R.defaults(sysBuilt), fetch: (api) => R.fetchParts(api, sysBuilt), params: sysBuilt.params, receive: R.receiver(sysBuilt), cols: 3,
      sections: [{ key: 'common', label: 'System' }], actions: [showText],
      groupInfo: { Delay: { note: 'Delay, chorus and reverb here are the effects of MULTI mode. A patch in SINGLE has its own.' } },
      note: 'Changes are stored in the JD-800 at once. The MIDI settings, key transpose and Ext control are only on the unit.',
      sendAll: { label: 'Send to JD-800', build: (data, ctx) => R.writeParts(sysBuilt, data, ctx.deviceId) },
      toSyx: (data, ctx) => R.writeParts(sysBuilt, data, ctx.deviceId).flat(), fromSyx: fromSyx(sysBuilt, 'system'),
    },
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: patchBuilt.size, autoLoad: true,
      setName: TR.setName, toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
      init: initPatch, params: patchBuilt.params, receive: R.receiver(patchBuilt),
      fetch: async (api) => { await matchMode(api); return patchData(api); },
      sections: [{ key: 'common', label: 'Common' }, { key: 'effects', label: 'Effects' }, ...letters.map((l, n) => ({ key: `t${n}`, label: `Tone ${l}` }))], cols: 3,
      groupInfo: { ...TONE_CARDS, Equalizer: eqGraph((i) => `c_${0x23 + i}`), 'Tones the panel edits': { note: 'Which tones the JD-800\'s own faders change.' } },
      name: R.nameOf, nameField: R.nameField(patchBuilt),
      target: { label: 'Edit', title: 'The patch of SINGLE mode, or the patch a part plays in MULTI mode', options: () => TARGETS, value: () => patchTarget.key, set: setPatchTarget },
      note: () => (partOf() < 0 ? 'Edits the patch being played in SINGLE mode. Store keeps it in a memory.' : 'Edits the patch this part plays in MULTI mode. It has no effects of its own there: a patch stored from here gets them switched off.'),
      sendAll: send(patchBuilt, () => patchTarget.base), toSyx: (data, ctx) => R.writeParts(patchBuilt, data, ctx.deviceId, SINGLE).flat(), fromSyx: fromSyx(patchBuilt, 'patch'),
      slots: {
        label: 'Patches', banks: BANKS, count: 64, slotLabel, name: R.nameOf,
        recall: (bank, i, ctx) => select(ctx, bank, i),
        fetch: (api, bank, i) => (bank ? fetchCard(api, i) : R.fetchParts(api, patchBuilt, memPatch(i))),
        fetchName: (api, bank, i) => { if (bank) throw new Error('The names of card patches cannot be read; Edit loads one.'); return nameAt(api, memPatch(i)); },
        scannable: (bank) => bank === 0, autoNames: [0],
        store: (_bank, i, ctx, data) => R.writeParts(patchBuilt, data, ctx.deviceId, memPatch(i)), writable: (bank) => bank === 0,
        note: (bank, ctx) => { const ch = patchChannel(ctx); return `${ch > 15 ? 'This part receives on no channel, so Play does nothing.' : `Play selects the patch on channel ${ch + 1}.`}${bank ? ' Store on the card with WRITE on the JD-800.' : ' Store writes the editor\'s data into that memory.'}`; },
      },
    },
    {
      key: 'multi', page: 'Multi', icon: '▦', label: 'Multi setup', size: multiBuilt.size, namesFrom: ['patch'],
      toCommon: (d) => TR.multiToCommon(d), fromCommon: (c, base) => TR.multiFromCommon(c, base),
      init: initMulti, fetch: fetchMulti, params: multiBuilt.params, receive: R.receiver(multiBuilt),
      sections: PART_KEYS.map((key, i) => ({ key, label: i === 5 ? 'Special part' : `Part ${i + 1}` })), sectionLabel: 'Part', cols: 3,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 6, section: (i) => PART_KEYS[i], partLabel: (i) => (i === 5 ? 'Special part' : `Part ${i + 1}`), on: (i, d) => d[i * 6 + (i === 5 ? 1 : 2)] < 16,
        columns: [{ label: 'Channel', params: ['Rx channel'], role: 'channel' }, { label: 'Patch', params: ['Patch'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output'] }, { label: 'Effect mode', params: ['Effect mode'] }, { label: 'Effect level', params: ['Effect level'] }],
        note: 'The parts play in MULTI mode. The special part plays the special setup, a sound per key.',
      },
      note: 'For MULTI mode. Changes are stored in the JD-800 at once. The effects of the parts are on the System page.',
      sendAll: { memory: true, label: 'Send to JD-800', title: 'The channels, levels and effects of the parts, not their patches', build: (data, ctx) => R.writeParts(multiBuilt, data, ctx.deviceId) },
      toSyx: (data, ctx) => R.writeParts(multiBuilt, data, ctx.deviceId).flat(), fromSyx: fromSyx(multiBuilt, 'multi'),
    },
    {
      key: 'special', page: 'Special setup', icon: '▤', label: 'Special setup', size: specialBuilt.size,
      toCommon: (d) => TR.specialToCommon(d), fromCommon: (c, base) => TR.specialFromCommon(c, base),
      init: initSpecial, params: specialBuilt.params, receive: R.receiver(specialBuilt),
      fetch: async (api) => { if (specialTarget.key === 'temp') await needMulti(api, SPECIAL_TEMP); return R.fetchParts(api, specialBuilt, specialTarget.base); },
      sections: [{ key: 'kit', label: 'All keys' }, { key: 'common', label: 'Common' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `${NOTE(k)} (${k})` }))], sectionLabel: 'Key', cols: 3,
      groupInfo: { ...TONE_CARDS, Equalizer: eqGraph((i) => `c_${i}`) },
      nameField: KEYS.map((k, i) => {
        const keys = specialBuilt.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
        return { ...byteName({ at: 10 + i * 88, length: 10 }), chars: charRange(32, 125), keys, label: `Name of ${NOTE(k)}`, section: `k${k}`, card: 'Name', help: 'Letters, digits, space and ASCII punctuation except ~', send: (d, ctx, before) => paramChanges(specialBuilt, keys, d, ctx, before) };
      }),
      kit: {
        label: 'Keys', section: 'kit',
        maps: (d) => [{ key: 'keys', label: 'Special setup', kit: { label: 'Special setup', notes: KEYS.map((note) => ({ note, label: keyName(d, note).trim() || NOTE(note) })) } }],
        columns: kitColumns.map((key) => ({ key, label: key.replace(/^(WG|TVA) /, '').replace(/^./, (c) => c.toUpperCase()) })),
        param: (_map, col, note) => keyParams.get(`k${note}|${col}`),
        channel: (_map, g) => { const c = g.loadedKeys?.has('multi') ? g.objectData.multi[31] : 9; return c < 16 ? c : null; },
        playTitle: 'Clicking a name plays its key on the special part\'s channel (MULTI mode)',
      },
      target: {
        label: 'Edit', title: 'The special setup being played in MULTI mode, or the stored one', options: () => [['temp', 'Being played (MULTI)'], ['int', 'Stored in the memory']], value: () => specialTarget.key,
        set: (v) => { specialTarget.key = v; specialTarget.base = v === 'temp' ? SPECIAL_TEMP : SPECIAL_INT; },
      },
      note: () => (specialTarget.key === 'temp' ? 'A sound for each of 61 keys, played by the special part in MULTI mode. Store keeps it in the memory.' : 'Edits the stored special setup: every change is stored at once.'),
      sendAll: send(specialBuilt, () => specialTarget.base), toSyx: (data, ctx) => R.writeParts(specialBuilt, data, ctx.deviceId, SPECIAL_TEMP).flat(), fromSyx: fromSyx(specialBuilt, 'special'),
      slots: {
        label: 'Special setup', banks: [[0, 'Internal']], count: 1, slotLabel: () => 'Internal', names: () => [''], scannable: () => false,
        fetch: (api) => R.fetchParts(api, specialBuilt, SPECIAL_INT), store: (_b, _i, ctx, data) => R.writeParts(specialBuilt, data, ctx.deviceId, SPECIAL_INT), writable: () => true,
        note: () => 'The JD-800 keeps one special setup. It has no name.',
      },
    },
  ],
  requests: [
    { label: 'System', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(SYSTEM_AT), sysBuilt.size) },
    { label: 'Internal patches', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(PATCHES_AT), 64 * PATCH_SIZE) },
    { label: 'Internal special setup', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(SPECIAL_INT), SPECIAL_SIZE) },
    { label: 'Temporary patch (SINGLE)', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(SINGLE), PATCH_SIZE) },
    { label: 'Multi setup', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(MULTI_AT), 34) },
    { label: 'Patches of the parts (MULTI)', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(PARTS_AT), 5 * PART_SIZE) },
    { label: 'Temporary special setup (MULTI)', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(SPECIAL_TEMP), SPECIAL_SIZE) },
  ],
};

export const _test = { R, T, MODEL, patchBuilt, multiBuilt, sysBuilt, specialBuilt, initPatch, initMulti, initSpecial, memPatch, inPart, setPatchTarget, specialTarget, simulate, place, perObject, readParam, dt1Chunks, PICK_AT, NO_PATCH };
