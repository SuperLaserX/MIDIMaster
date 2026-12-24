// Roland JD-990: patches, performances, rhythm sets and the system settings by SysEx (Roland DT1 / RQ1, model 57H, addresses
// and sizes of 4 bytes).
//
// Addresses, ranges and value texts come from the unit's OS 1.05 (the same in 1.00), run in an emulator (tools/roland/jd990/):
// ranges are the values its receiver keeps, texts what its LCD shows. docs/devices/roland-jd990.md has the details.
//
// The unit is in Patch, Performance or Rhythm mode. A request for a temporary area is answered in every mode, but what is sent
// to it is kept only in the mode that uses it, so the editor switches the mode (the first system byte) where it must. Writing the
// mode loads the sounds from memory again, also when it stays the same.

import { named, readText, readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, rq1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { h, dialog } from '../../core/ui/dom.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { JD990_BLOCKS as FW, JD990_TEXTS as TX, JD990_PATCHES, JD990_PERFORMANCES, JD990_RHYTHMS, JD990_NEW_WAVES } from './roland-jd990-fw.js';
import { JD800_WAVES } from './roland-jd800-fw.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';
import { boardName } from './roland-jv-family.js';
import { dt1Blocks } from './roland-dt1-blocks.js';
import { jdTranslator, lfoList } from './roland-jd-translate.js';

const MODEL = [0x57];
export const JD990_WAVES = [...JD800_WAVES, ...JD990_NEW_WAVES];
const cfg = { model: MODEL, nameLength: 16, wide: 7, blocks: FW };
const R = dt1Blocks({ ...cfg, join: true }); // the OS takes 256 data bytes a message, across a patch's blocks
const RK = dt1Blocks(cfg); // but a rhythm set in messages of one block: one that runs past the common block loses that block
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adr = (n) => intToAddr(n, 4);
/** Address of a top byte, a number and an offset. */
const T = (top, n = 0, at = 0) => (top << 21) + (n << 14) + at;

// ------------------------------------------------------------------ values as the LCD shows them
const NOTE = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const sign = (v) => (v > 0 ? `+${v}` : String(v));
const list = (names) => ({ options: named(names) });
const opt = (...names) => list(names);
const ONOFF = { ...opt('OFF', 'ON'), control: 'switch' };
const from = (mid, unit = '') => ({ format: (v) => sign(v - mid) + unit });
const S50 = from(50);
const S10 = from(10);
const DB = from(15, 'dB');
const HZ = { format: (v) => `${((v + 1) / 10).toFixed(1)}Hz` };
const text = (l) => ({ format: (v) => l[v] ?? String(v) });
const FEEDBACK = { format: (v) => `${sign((v - 49) * 2)}%` };
const panText = (v) => (v < 50 ? `L${50 - v}` : v === 50 ? '0' : v <= 100 ? `${v - 50}R` : ['RND', 'ALT-L', 'ALT-R'][v - 101]);
const PAN = { format: panText };
const TONE_PAN = { format: panText, help: 'RND: a random place for every note. ALT-L, ALT-R: left and right in turn.' };
const CH = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const REL = { format: (v) => (v === 101 ? 'REL' : String(v)), help: 'REL: the LFO starts when the key is released.' };
const letters = ['A', 'B', 'C', 'D'];
const SOURCE = opt('MOD', 'AFTER', 'EXP', 'BREATH', 'P.BEND', 'FOOT');

// ------------------------------------------------------------------ waves
/** The SR-JV80 board in the unit cannot be read by SysEx: the user picks it (Expansion board on the Patch page). */
const boardOf = (ctx) => ctx?.settings?.jd990Board || 0;
const waveNames = (source, ctx) => (source === 0 ? JD990_WAVES : source === 2 ? SRJV80_BOARDS[boardOf(ctx)]?.waves || null : null);
const wave = { dynamic: (d, ctx, p) => {
  const names = waveNames(d[p.offset - 1], ctx);
  const options = Array.from({ length: Math.min(256, names?.length || 256) }, (_, i) => [i, names ? `${i + 1} ${names[i]}` : String(i + 1)]);
  const now = p.get(d);
  if (now >= options.length) options.push([now, `${now + 1} (no such wave)`]);
  return { options, format: (v) => options.find(([x]) => x === v)?.[1] ?? String(v + 1) };
} };
async function chooseBoard(api) {
  const ids = Object.keys(SRJV80_BOARDS).map(Number).filter((id) => SRJV80_BOARDS[id].waves);
  const sel = h('select', [[0, 'None / not listed'], ...ids.map((id) => [id, boardName(id)])].map(([v, l]) => h('option', { value: v, selected: v === boardOf(api.ctx) }, l)));
  const ok = await dialog('Expansion board', h('div.col', h('label.field', 'Board in the JD-990', sel), h('p.small', 'Shows the wave names of the board where the source is EXP. The JD-990 cannot report which board it has.')), [{ label: 'Cancel', value: false }, { label: 'OK', value: true, primary: true }]);
  if (!ok) return;
  api.g.host.device.update({ jd990Board: Number(sel.value) });
  api.refresh();
}

// ------------------------------------------------------------------ parameters: [offset, label, card, display]
const nameSpec = (n) => Array.from({ length: n }, (_, i) => [i, `Name ${i + 1}`, 'Name', { hidden: true }]);
const eq = (at) => [
  [at, 'EQ low freq', 'Equalizer', opt('200Hz', '400Hz')], [at + 1, 'EQ low gain', 'Equalizer', DB], [at + 2, 'EQ mid freq', 'Equalizer', list(TX.MID_FREQ)], [at + 3, 'EQ mid Q', 'Equalizer', opt('0.5', '1.0', '2.0', '4.0', '9.0')],
  [at + 4, 'EQ mid gain', 'Equalizer', DB], [at + 5, 'EQ high freq', 'Equalizer', opt('4kHz', '8kHz')], [at + 6, 'EQ high gain', 'Equalizer', DB],
];
const eqGraph = (at) => ({ eq: { bands: [{ type: 'lowshelf', freq: at(0), gain: at(1) }, { type: 'peak', freq: at(2), gain: at(4), q: at(3) }, { type: 'highshelf', freq: at(5), gain: at(6) }], range: 15 } });
const notAbove = (k) => ({ dynamic: (d, _c, p) => ({ max: d[p.offset + k] }) });
const notBelow = (k) => ({ dynamic: (d, _c, p) => ({ min: d[p.offset - k] }) });
// four switches in one byte
const bits = (at, label, group, help) => letters.map((l, i) => [at, `${label} ${l}`, group, { ...ONOFF, key: `c_${at}_${l}`, bits: 1, shift: i, min: 0, max: 1, default: i ? 0 : 1, help }]);
const RANGE = { ...opt('ALL', 'LOW', 'HIGH'), help: 'LOW: sounds below the point, HIGH: from the point up.' };
// How two tones run, as the LCD draws it
const STRUCTURES = ['W1 F1 A1 / W2 F2 A2', 'W1 + W2, F1 F2 A2', 'W1 A1 R W2, F1 F2 A2', 'W1 A1 R W2 + W2, F1 F2 A2', 'W1 F1 A1 R (W2 F2), A2', 'W1 F1 A1 R (W2 F2) + W2 F2, A2'];
const structure = (a, b) => ({ options: STRUCTURES.map((s, i) => [i, `${i + 1}: ${s.replace(/([WFA])1/g, `$1${a}`).replace(/([WFA])2/g, `$1${b}`)}`]), help: 'How the two tones run: W wave, F filter, A amplifier, R ring modulator.' });
const TAP = text(TX.TAP);
const REVERB_TIME = { dynamic: (d, _c, p) => (d[p.offset - 4] < 6 ? { format: (v) => TX.REVERB_TIME[v] } : { format: (v) => `${(v + 1) * 5}ms` }) };
/** Chorus (5 bytes), delay (11) and reverb (6), as in a patch, a performance and a rhythm set. */
const blockB = (at) => [
  [at, 'Chorus rate', 'Chorus', HZ], [at + 1, 'Chorus depth', 'Chorus'], [at + 2, 'Chorus delay', 'Chorus', text(TX.CHORUS_DELAY)], [at + 3, 'Chorus feedback', 'Chorus', FEEDBACK], [at + 4, 'Chorus level', 'Chorus'],
  [at + 5, 'Delay mode', 'Delay', { ...opt('NORMAL', 'MIDI TEMPO', 'MANUAL TEMPO'), help: 'MIDI TEMPO follows MIDI clock, MANUAL TEMPO the Man. SW key on the unit\'s delay page.' }],
  [at + 6, 'Delay center tap', 'Delay', TAP], [at + 8, 'Delay center level', 'Delay'], [at + 9, 'Delay left tap', 'Delay', TAP], [at + 11, 'Delay left level', 'Delay'], [at + 12, 'Delay right tap', 'Delay', TAP], [at + 14, 'Delay right level', 'Delay'], [at + 15, 'Delay feedback', 'Delay', FEEDBACK],
  [at + 16, 'Reverb type', 'Reverb', { ...list(TX.REVERB), relayout: true }], [at + 17, 'Reverb pre delay', 'Reverb', { format: (v) => `${v}ms` }], [at + 18, 'Reverb early ref level', 'Reverb'], [at + 19, 'Reverb HF damp', 'Reverb', list(TX.HF_DAMP)], [at + 20, 'Reverb time', 'Reverb', REVERB_TIME], [at + 21, 'Reverb level', 'Reverb'],
];
const fxControl = (at, dest) => [1, 2].flatMap((n) => { const o = at + (n - 1) * 3; return [[o, `Ctrl ${n} source`, 'Effects control', SOURCE], [o + 1, `Ctrl ${n} destination`, 'Effects control', list(dest)], [o + 2, `Ctrl ${n} depth`, 'Effects control', S50]]; });

const PATCH_COMMON = [
  ...nameSpec(16),
  [0x10, 'Level', 'General'], [0x11, 'Pan', 'General', PAN], [0x12, 'Analog feel', 'General', { help: 'Small random changes of pitch, as an analog synth has.' }], [0x13, 'Voice priority', 'General', opt('LAST', 'LOUDEST')], [0x75, 'Octave', 'General', { ...opt('-1', '0', '+1'), help: 'The Oct. setting of the Play page.' }],
  ...bits(0x18, 'Tone', 'Tones that sound', 'The TONE switches.'), ...bits(0x19, 'Edit tone', 'Tones the panel edits', 'Which tones the JD-990\'s own keys change. Not heard.'),
  [0x14, 'Bender range down', 'Bend and control'], [0x15, 'Bender range up', 'Bend and control'], [0x16, 'Tone control source 1', 'Bend and control', SOURCE], [0x17, 'Tone control source 2', 'Bend and control', SOURCE],
  [0x1e, 'Solo', 'Solo and portamento', ONOFF], [0x1f, 'Solo legato', 'Solo and portamento', ONOFF], [0x20, 'Sync master', 'Solo and portamento', { ...opt('OFF', 'TONE A', 'TONE B', 'TONE C', 'TONE D'), help: 'Tones with Sync slave ON restart with this one\'s wave.' }],
  [0x1a, 'Portamento', 'Solo and portamento', ONOFF], [0x1b, 'Portamento mode', 'Solo and portamento', opt('NORMAL', 'LEGATO')], [0x1c, 'Portamento type', 'Solo and portamento', opt('TIME', 'RATE')], [0x1d, 'Portamento time', 'Solo and portamento'],
  [0x28, 'Tones A & B', 'Structure', structure('A', 'B')], [0x29, 'Tones C & D', 'Structure', structure('C', 'D')],
  ...letters.flatMap((l, i) => [[0x2a + i, `Tone ${l} low`, 'Key ranges', { format: NOTE, input: 'number', ...notAbove(4) }], [0x2e + i, `Tone ${l} high`, 'Key ranges', { format: NOTE, input: 'number', ...notBelow(4) }]]),
  ...letters.flatMap((l, i) => [[0x32 + i, `Tone ${l} range`, 'Velocity ranges', RANGE], [0x36 + i, `Tone ${l} point`, 'Velocity ranges'], [0x3a + i, `Tone ${l} fade`, 'Velocity ranges']]),
  ...eq(0x21),
];
const NAMES_A = { D: 'Distortion', P: 'Phaser', S: 'Spectrum', E: 'Enhancer' };
// the 24 and 6 orders in the unit's own numbering
const SEQ_A = ['DPSE', 'DPES', 'DSEP', 'DSPE', 'DEPS', 'DESP', 'PDSE', 'PDES', 'PSED', 'PSDE', 'PEDS', 'PESD', 'SPDE', 'SPED', 'SDEP', 'SDPE', 'SEPD', 'SEDP', 'EPSD', 'EPDS', 'ESDP', 'ESPD', 'EDPS', 'EDSP'].map((s) => [...s].map((c) => NAMES_A[c]).join(' > '));
const SEQ_B = ['Chorus > Delay > Reverb', 'Chorus > Reverb > Delay', 'Delay > Chorus > Reverb', 'Delay > Reverb > Chorus', 'Reverb > Chorus > Delay', 'Reverb > Delay > Chorus'];
const BANDS = ['250Hz', '500Hz', '1kHz', '2kHz', '4kHz', '8kHz'];
const EFFECTS = [
  [0x3e, 'Balance B', 'Balance and order', { format: (v) => `${100 - v} : ${v}`, help: 'Dry sound and group A against group B.' }], [0x45, 'Sequence A', 'Balance and order', { ...list(SEQ_A), help: 'The order of the four effects of group A, which come first.' }], [0x5b, 'Sequence B', 'Balance and order', { ...list(SEQ_B), help: 'The order of the three effects of group B.' }],
  ...fxControl(0x3f, TX.FX_DEST),
  [0x46, 'Distortion', 'Distortion', ONOFF], [0x4a, 'Distortion type', 'Distortion', list(TX.DISTORTION)], [0x4b, 'Distortion drive', 'Distortion'], [0x4c, 'Distortion level', 'Distortion'],
  [0x47, 'Phaser', 'Phaser', ONOFF], [0x4d, 'Phaser manual', 'Phaser', text(TX.MANUAL)], [0x4e, 'Phaser rate', 'Phaser', HZ], [0x4f, 'Phaser depth', 'Phaser'], [0x50, 'Phaser resonance', 'Phaser'], [0x51, 'Phaser mix', 'Phaser'],
  [0x48, 'Spectrum', 'Spectrum', ONOFF], ...BANDS.map((f, i) => [0x52 + i, `Spectrum ${f}`, 'Spectrum', from(15)]), [0x58, 'Spectrum width', 'Spectrum', opt('1', '2', '3', '4', '5')],
  [0x49, 'Enhancer', 'Enhancer', ONOFF], [0x59, 'Enhancer sens', 'Enhancer'], [0x5a, 'Enhancer mix', 'Enhancer'],
  [0x5c, 'Chorus', 'Chorus', ONOFF], [0x5d, 'Delay', 'Delay', ONOFF], [0x5e, 'Reverb', 'Reverb', ONOFF], ...blockB(0x5f),
];

const FORMS = ['TRI', 'SIN', 'SAW', 'SQU', 'TRP', 'S&H', 'RND', 'CHS'];
const lfo = (n, at) => [
  [at, `LFO${n} waveform`, `LFO ${n}`, opt(...FORMS)], [at + 4, `LFO${n} offset`, `LFO ${n}`, opt('+', '0', '-')], [at + 5, `LFO${n} key trigger`, `LFO ${n}`, ONOFF],
  [at + 1, `LFO${n} rate`, `LFO ${n}`], [at + 2, `LFO${n} delay`, `LFO ${n}`, REL], [at + 3, `LFO${n} fade`, `LFO ${n}`, { ...S50, help: 'Below 0 the LFO fades out, above 0 it fades in.' }],
  [at + 6, `WG LFO${n} depth`, `LFO ${n}`, S50], [at + 7, `TVF LFO${n} depth`, `LFO ${n}`, S50], [at + 8, `TVA LFO${n} depth`, `LFO ${n}`, S50],
];
const control = (n, at) => [1, 2, 3, 4].flatMap((i) => [[at + (i - 1) * 2, `Control ${n} destination ${i}`, `Control ${n}`, list(TX.DEST)], [at + (i - 1) * 2 + 1, `Control ${n} depth ${i}`, `Control ${n}`, S50]]);
const stages = (k, at, names) => names.map(([l, x], i) => [at + i, `${k}-ENV ${l}`, `${k}-ENV`, x || {}]);
const after = (k, at) => [[at, `${k}-ENV velocity`, `${k}-ENV`, S50], [at + 1, `${k}-ENV time velocity`, `${k}-ENV`, S50], [at + 2, `${k}-ENV time key follow`, `${k}-ENV`, S10]];
const TONE_DELAY = { dynamic: (d, _c, p) => (d[p.offset - 1] === 4 ? { format: (v) => `${v * 2}%` } : { format: (v) => TX.TONE_DELAY[v] }) };
const toneSpec = (at, sync = true) => [
  [0x00, 'WG source', 'WG', { ...opt('INT', 'CARD', 'EXP'), relayout: true, help: 'INT: internal waves, CARD: a PCM card, EXP: an SR-JV80 expansion board.' }], [0x01, 'WG waveform', 'WG', wave],
  [0x03, 'WG FXM color', 'WG', { ...opt('1', '2', '3', '4', '5', '6', '7', '8'), help: 'FXM: the wave\'s pitch is modulated fast, for harsh and metallic sounds.' }], ...(sync ? [[0x05, 'WG sync slave', 'WG', { ...ONOFF, help: 'Restarts with the wave of the sync master (Common).' }]] : []),
  [0x06, 'Tone delay mode', 'WG', { ...opt('NORMAL', 'HOLD', 'K-OFF N', 'K-OFF D', 'PLAYMATE'), relayout: true, help: 'When the tone starts. PLAYMATE: the delay follows the time between the last two notes.' }], [0x04, 'WG FXM depth', 'WG', { format: (v) => (v ? String(v) : 'OFF') }], [0x07, 'Tone delay time', 'WG', TONE_DELAY],
  [0x0d, 'WG bender', 'Pitch', ONOFF], [0x08, 'WG pitch coarse', 'Pitch', from(48)], [0x09, 'WG pitch fine', 'Pitch', S50], [0x0a, 'WG pitch random', 'Pitch'], [0x0b, 'WG key follow', 'Pitch', text(TX.PITCH_KF)],
  ...stages('P', 0x11, [['level 0', S50], ['time 1'], ['level 1', S50], ['time 2'], ['sustain level', S50], ['time 3'], ['level 3', S50]]), [0x0c, 'P-ENV depth', 'P-ENV', from(12)], ...after('P', 0x0e),
  [0x18, 'TVF mode', 'TVF', opt('HPF', 'BPF', 'LPF')], [0x19, 'TVF cutoff freq', 'TVF'], [0x1a, 'TVF resonance', 'TVF'], [0x1b, 'TVF cutoff key follow', 'TVF', text(TX.CUTOFF_KF)], [0x1c, 'TVF ENV depth', 'TVF', S50],
  ...stages('F', 0x20, [['time 1'], ['level 1'], ['time 2'], ['level 2'], ['time 3'], ['sustain level'], ['time 4'], ['level 4']]), ...after('F', 0x1d),
  [0x29, 'TVA bias direction', 'TVA', { ...opt('UPPER', 'LOWER', 'UP&LOW'), help: 'Which side of the bias point the bias changes.' }], [0x28, 'TVA level', 'TVA'], [0x2c, 'TVA pan', 'TVA', TONE_PAN], [0x2d, 'TVA pan key follow', 'TVA', text(TX.PAN_KF)], [0x2a, 'TVA bias point', 'TVA', { format: NOTE }], [0x2b, 'TVA bias level', 'TVA', S10],
  ...stages('A', 0x31, [['time 1'], ['level 1'], ['time 2'], ['level 2'], ['time 3'], ['sustain level'], ['time 4']]), ...after('A', 0x2e),
  ...lfo(1, 0x3a), ...lfo(2, 0x43), ...control(1, 0x4c), ...control(2, 0x54),
  [0x38, 'Velocity curve', 'Velocity and hold', opt('1', '2', '3', '4', '5', '6', '7')], [0x39, 'Hold control', 'Velocity and hold', { ...ONOFF, help: 'ON: the tone follows the hold pedal.' }],
].map(([o, ...x]) => [o + at, ...x]);

const RHYTHM_COMMON = [
  ...nameSpec(16), [0x10, 'Level', 'General'], [0x11, 'Pan', 'General', PAN], [0x12, 'Analog feel', 'General'],
  [0x13, 'Bender range down', 'Bend and control'], [0x14, 'Bender range up', 'Bend and control'], [0x15, 'Tone control source 1', 'Bend and control', SOURCE], [0x16, 'Tone control source 2', 'Bend and control', SOURCE],
  ...eq(0x17).map((x) => (x[1] === 'EQ mid freq' ? [x[0], x[1], x[2], list(TX.MID_FREQ.slice(0, 16))] : x)), ...fxControl(0x1e, TX.FX_DEST_RHYTHM), ...blockB(0x24),
];
const KEY = [
  ...nameSpec(10), [0x0b, 'Mute group', 'Key', { ...opt('OFF', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), help: 'Keys of one group cut each other off.' }], [0x0a, 'Envelope mode', 'Key', opt('SUSTAIN', 'NO-SUS')],
  [0x0c, 'FX mode', 'Key', { ...list(TX.FX_MODE_KEY), help: 'The effects and the output it goes to. DIR: the DIRECT OUT jacks.' }], [0x0d, 'FX send level', 'Key'], ...toneSpec(14, false),
];

// Slots: bank select 80 = internal and card, 81 = the presets; the second of each pair from program 65 on
const BANKS = [['I', 'Internal'], ['C', 'DATA card'], ['A', 'Preset A'], ['B', 'Preset B']];
const bankLabels = BANKS.map(([, l], i) => [i, l]);
/** As the unit shows it: I11 to I88 for the 64 patches of a bank. */
const patchLabel = (bank, i) => `${BANKS[bank][0]}${(i >> 3) + 1}${(i & 7) + 1}`;
const presetNames = (bank) => (bank < 2 ? null : JD990_PATCHES.slice((bank - 2) * 64, (bank - 1) * 64));
const perfNames = (bank) => (bank < 2 ? null : JD990_PERFORMANCES.slice((bank - 2) * 16, (bank - 1) * 16));
const PATCH_PICK = programList({ object: 'patch', count: 256, label: (v) => `${patchLabel(v >> 6, v & 63)}${v >= 128 ? ` ${JD990_PATCHES[v - 128]}` : ''}`, slot: (v) => (v < 128 ? [v >> 6, v & 63] : null) });
const RHYTHM_SETS = [[0, 'Internal'], [64, 'DATA card'], [128, `Preset ${JD990_RHYTHMS[0]}`], [192, `Preset ${JD990_RHYTHMS[1]}`]];
const RHYTHM_PICK = { options: RHYTHM_SETS };

const RESERVE = 0x11;
const PERF_COMMON = [
  ...nameSpec(16), [0x10, 'Available sync part', 'General', { ...opt('NONE', 'PART1', 'PART2', 'PART3', 'PART4', 'PART5', 'PART6', 'PART7'), help: 'The part whose patch may use Sync master and Sync slave.' }],
  ...Array.from({ length: 8 }, (_, i) => [RESERVE + i, `Part ${i + 1} voices`, 'Voice reserve', { dynamic: (d) => ({ max: Math.max(0, 24 - d.slice(RESERVE, RESERVE + 8).reduce((s, x) => s + x, 0) + d[RESERVE + i]) }) }]),
  ...blockB(0x19),
];
const PART = (rhythm) => [
  [0, 'Rx switch', 'Part', ONOFF], [1, 'Rx channel', 'Part', { options: CH }],
  [2, 'Patch', 'Part', rhythm ? { ...RHYTHM_PICK, help: 'The rhythm set this part plays.' } : { ...PATCH_PICK, help: 'I: internal, C: DATA card, A and B: presets.' }],
  [4, 'Level', 'Part'], [5, 'Pan', 'Part', PAN], [6, 'Pitch coarse', 'Part', from(48)], [7, 'Pitch fine', 'Part', S50],
  // the rhythm set has these per key; the unit shows --- for its part
  ...(rhythm ? [] : [[8, 'Output', 'Part', { ...opt('MIX', 'D-1', 'D-2', 'D-3'), help: 'D: a pair of DIRECT OUT jacks, without effects.' }], [9, 'FX send mode', 'Part', { ...opt('DRY', 'REV', 'C+R', 'D+R'), help: 'The effects of the performance it goes to: reverb, chorus and reverb, delay and reverb.' }], [10, 'FX send level', 'Part']]),
];
const CTRL_HOLD = { ...ONOFF, help: 'Peak hold: the controller keeps its highest value.' };
const MODES = ['Patch', 'Performance', 'Rhythm'];
const PREVIEW_NOTE = { format: (v) => (v ? NOTE(v + 20) : 'OFF') };
const SYSTEM = [
  [0x00, 'Mode', 'Mode', { ...list(MODES), help: 'Changing it loads the sounds from memory again: what is not stored is lost.' }], [0x06, 'Power-up mode', 'Mode', opt('LASTSET', 'DEFAULT')], [0x05, 'Patch remain', 'Mode', { ...ONOFF, help: 'ON: notes still sound when the patch changes.' }],
  [0x01, 'Master tune', 'Tune and display', { format: (v) => `${(440 * 2 ** ((v - 50) / 1200)).toFixed(1)}Hz` }], [0x02, 'LCD contrast', 'Tune and display', { format: (v) => String(v + 1) }], [0x03, 'Character style', 'Tune and display', opt('TYPE1', 'TYPE2')],
  [0x0e, 'Group A switch', 'Effects on', ONOFF], [0x0b, 'Chorus switch', 'Effects on', ONOFF], [0x0c, 'Delay switch', 'Effects on', ONOFF], [0x0d, 'Reverb switch', 'Effects on', ONOFF],
  [0x0f, 'Patch Rx channel', 'MIDI channels', { options: [...CH, [16, 'PART']], help: 'PART: the channel of part 1 of the performance.' }], [0x10, 'Rhythm set Rx channel', 'MIDI channels', { options: [...CH, [16, 'PATCH'], [17, 'PART8']] }], [0x11, 'Performance control channel', 'MIDI channels', { options: [...CH, [16, 'OFF']], help: 'Program changes on it select performances.' }],
  ...[['Rx program change', 0x12], ['Rx volume', 0x13], ['Rx pitch bend', 0x14], ['Rx aftertouch', 0x15], ['Rx modulation', 0x16], ['Rx breath', 0x17], ['Rx expression', 0x18], ['Rx foot', 0x19]].map(([l, at]) => [at, l, 'MIDI receive', ONOFF]),
  [0x07, 'Tone control 1 hold', 'Peak hold', CTRL_HOLD], [0x08, 'Tone control 2 hold', 'Peak hold', CTRL_HOLD], [0x09, 'Effects control 1 hold', 'Peak hold', CTRL_HOLD], [0x0a, 'Effects control 2 hold', 'Peak hold', CTRL_HOLD],
  [0x1a, 'Treble', 'Mix out EQ', from(5)], [0x1b, 'Mid', 'Mix out EQ', from(5)], [0x1c, 'Bass', 'Mix out EQ', from(5)], [0x04, 'Rhythm output', 'Mix out EQ', { ...opt('KEY-OUT', 'ALL-MIX'), help: 'ALL-MIX: every key of the rhythm set goes to MIX OUT.' }],
  [0x1d, 'Preview mode', 'Preview', opt('SINGLE', 'CHORD')], ...[1, 2, 3, 4].flatMap((n, i) => [[0x1e + i, `Preview note ${n}`, 'Preview', PREVIEW_NOTE], [0x22 + i, `Preview velocity ${n}`, 'Preview']]),
];

// ------------------------------------------------------------------ the objects
const PATCH_SIZE = 486; const PERF_SIZE = 144; const RHYTHM_SIZE = 58 + 61 * 106;
const SYSTEM_AT = T(0); const PERF_AT = T(1); const partBase = (n) => T(2, n); const PATCH_AT = T(3); const RHYTHM_AT = T(4);
const partAt = (n) => PERF_AT + 0x30 + n * 12;
const memPerf = (bank, i) => T(bank ? 9 : 5, i); const memPatch = (bank, i) => T(bank ? 10 : 6, i); const memRhythm = (bank) => T(bank ? 11 : 7);

const patchTarget = { key: 'patch', base: PATCH_AT, chosen: false };
const partOf = () => (patchTarget.key === 'patch' ? -1 : Number(patchTarget.key.slice(1)));
const setPatchTarget = (v, chosen = false) => Object.assign(patchTarget, { key: v, base: v === 'patch' ? PATCH_AT : partBase(Number(v.slice(1))), chosen });
const patchBuilt = R.build([
  { key: 'c', block: 'common', spec: [...PATCH_COMMON, ...EFFECTS], address: 0, section: 'common' },
  ...[0, 1, 2, 3].map((n) => ({ key: `t${n}`, block: 'tone', spec: toneSpec(0), address: 0x76 + n * 92, section: `t${n}` })),
], (a) => patchTarget.base + a);
const FX_CARDS = new Set(EFFECTS.map((x) => x[2]));
const toEffects = (built) => { for (const p of built.params) if (p.section === 'common' && FX_CARDS.has(p.group)) p.section = 'effects'; };
toEffects(patchBuilt);

const perfBuilt = R.build([
  { key: 'c', block: 'perf', spec: PERF_COMMON, address: PERF_AT, section: 'common' },
  ...Array.from({ length: 8 }, (_, n) => ({ key: `p${n}`, block: 'part', spec: PART(n === 7), address: partAt(n), section: `p${n}` })),
]);
toEffects(perfBuilt);

const KEYS = Array.from({ length: 61 }, (_, i) => 36 + i);
const keyAt = (k) => 58 + (k - 36) * 106;
const rhythmTarget = { key: 'temp', base: RHYTHM_AT };
const rhythmBuilt = RK.build([
  { key: 'c', block: 'special', spec: RHYTHM_COMMON, address: 0, section: 'common' },
  ...KEYS.map((k) => ({ key: `k${k}`, block: 'key', spec: KEY, address: keyAt(k), section: `k${k}` })),
], (a) => rhythmTarget.base + a);
toEffects(rhythmBuilt);
const keyName = (d, k) => readText(d, keyAt(k), 10);
const sysBuilt = R.build([{ key: 's', block: 'system', spec: SYSTEM, address: SYSTEM_AT, section: 'common' }]);

const putName = (d, at, n, s) => { const t = String(s ?? '').padEnd(n).slice(0, n); for (let i = 0; i < n; i++) d[at + i] = t.charCodeAt(i); return d; };
const initPatch = () => putName(R.defaults(patchBuilt), 0, 16, 'Init');
function initPerf() { const d = putName(R.defaults(perfBuilt), 0, 16, 'Init'); for (let n = 0; n < 8; n++) d[0x31 + n * 12] = n === 7 ? 9 : n; return d; }
function initRhythm() { const d = putName(R.defaults(rhythmBuilt), 0, 16, 'Init'); for (const k of KEYS) putName(d, keyAt(k), 10, NOTE(k)); return d; }

// ------------------------------------------------------------------ modes and selecting
const sysData = (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system : null);
const perfData = (ctx) => (ctx?.loaded?.has('performance') ? ctx.data.performance : null);
const partChannel = (ctx, n) => { const d = perfData(ctx); return d ? d[0x31 + n * 12] : null; };
/** The channel that selects patches, rhythm sets and performances (null: none does). */
function patchChannel(ctx) { const c = sysData(ctx)?.[0x0f]; return c === undefined ? ctx.channel : c < 16 ? c : partChannel(ctx, 0) ?? ctx.channel; }
function rhythmChannel(ctx) { const c = sysData(ctx)?.[0x10]; return c === undefined || c === 16 ? patchChannel(ctx) : c < 16 ? c : partChannel(ctx, 7) ?? 9; }
function controlChannel(ctx) { const c = sysData(ctx)?.[0x11]; return c === undefined ? ctx.channel : c < 16 ? c : null; }
const setMode = (ctx, mode) => { const s = sysData(ctx); if (s) s[0] = mode; return dt1(MODEL, ctx.deviceId, adr(SYSTEM_AT), [mode]); };
const readMode = async (api) => (await readBlock(api.g.client, MODEL, api.ctx.deviceId, adr(SYSTEM_AT), 1))[0];
/** Switch the mode when it differs (writing the same one again would load the sounds anew). */
async function ensureMode(api, mode) {
  if (await readMode(api) === mode) return;
  api.send(setMode(api.ctx, mode));
  await sleep(api.g?.demo ? 0 : 300);
  if (await readMode(api) !== mode) throw new Error(`The JD-990 did not switch to ${MODES[mode]} mode.`);
}
const select = (ch, bank, i) => [[0xb0 | ch, 0, bank > 1 ? 81 : 80], [0xc0 | ch, i + (bank & 1 ? 64 : 0)]];
const readName = async (api, a) => readText(await readBlock(api.g.client, MODEL, api.ctx.deviceId, adr(a), 16), 0, 16);
/** The name in a memory; a card slot without a card never answers. */
const memName = async (api, bank, a) => { try { return await readName(api, a); } catch (e) { throw bank ? new Error('No answer from the DATA card: is one in the JD-990?') : e; } };
/**
 * OS 1.00 to 1.02 leave out the start of the buffer when they send the patch of a part (02 nn), and send the first bytes of
 * their memory instead, which begin with this text. Writing there is right. 1.04 and 1.05 have it corrected.
 */
const OLD_OS = 'This is Super JD';
const partsUnreadable = async (api) => (await readName(api, partBase(0))) === OLD_OS;
const partNumber = async (api, n) => { const [hi, lo] = await readBlock(api.g.client, MODEL, api.ctx.deviceId, adr(partAt(n) + 2), 2); return hi * 128 + lo; };
/** The patch being edited; on those versions a part's stored patch in its place. */
async function fetchEdited(api) {
  const n = partOf();
  if (n < 0 || !(await partsUnreadable(api))) return R.fetchParts(api, patchBuilt);
  const v = await partNumber(api, n);
  if (v >= 128) throw new Error(`OS 1.00 to 1.02 cannot send the patch of a part. Part ${n + 1} plays ${patchLabel(v >> 6, v & 63)} ${JD990_PATCHES[v - 128]}: edit it in Patch mode (Edit, above).`);
  await memName(api, v >> 6, memPatch(v >> 6, v & 63));
  api.toast?.(`OS 1.00 to 1.02 cannot send the patch of a part: this is ${patchLabel(v >> 6, v & 63)} as stored.`);
  return R.fetchParts(api, patchBuilt, memPatch(v >> 6, v & 63));
}
const partPatch = (ctx, n, v) => dt1(MODEL, ctx.deviceId, adr(partAt(n) + 2), [v >> 7, v & 127]);
/** Messages that play a patch: in the mode's patch, or in the part being edited. */
function patchSelect(ctx, bank, i) {
  const n = partOf();
  if (n < 0) return [setMode(ctx, 0), ...select(patchChannel(ctx), bank, i)];
  const v = bank * 64 + i; const d = perfData(ctx);
  if (d) writeParam(d, perfBuilt.params.find((p) => p.section === `p${n}` && p.label === 'Patch'), v);
  return [partPatch(ctx, n, v)];
}
const rhythmSelect = (ctx, bank) => [setMode(ctx, 2), ...select(rhythmChannel(ctx), bank, 0)];
const CHECK = 'Check Rx program change and the channels on the System page.';
/** Play a memory and make sure the temporary area holds it, by its name. */
async function selectAndCheck(api, kind, bank, i) {
  const { ctx } = api;
  const [msgs, at, stored, label] = kind === 'patch' ? [() => patchSelect(ctx, bank, i), () => patchTarget.base, () => presetNames(bank)?.[i] ?? memName(api, bank, memPatch(bank, i)), patchLabel(bank, i)]
    : kind === 'performance' ? [() => [setMode(ctx, 1), ...select(controlChannel(ctx), bank, i)], () => PERF_AT, () => perfNames(bank)?.[i] ?? memName(api, bank, memPerf(bank, i)), `${BANKS[bank][1]} ${i + 1}`]
      : [() => rhythmSelect(ctx, bank), () => RHYTHM_AT, () => (bank > 1 ? JD990_RHYTHMS[bank - 2] : memName(api, bank, memRhythm(bank))), BANKS[bank][1]];
  if (kind === 'performance' && controlChannel(ctx) === null) throw new Error('The performance control channel is OFF (System page), so performances cannot be selected over MIDI.');
  if (kind === 'patch' && partOf() >= 0) await ensureMode(api, 1);
  const want = (await stored()).trim();
  api.send(msgs());
  await sleep(api.g?.demo ? 0 : 500);
  const part = kind === 'patch' ? partOf() : -1;
  if (part >= 0 && await partsUnreadable(api)) { if (await partNumber(api, part) === bank * 64 + i) return; } else if ((await readName(api, at())).trim() === want) return;
  throw new Error(`The JD-990 did not select ${label}. ${CHECK}`);
}
/** Follow the unit when it comes to what is being edited, or switch it where the user chose. */
async function matchMode(api) {
  const mode = await readMode(api);
  if (patchTarget.chosen || mode === 2) await ensureMode(api, partOf() < 0 ? 0 : 1);
  else if (mode === 1 && partOf() < 0) setPatchTarget('p0');
  else if (mode === 0 && partOf() >= 0) setPatchTarget('patch');
  patchTarget.chosen = false;
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate({ card = false } = {}) {
  const areas = new Map(); // first address -> bytes
  const at = (a) => { const k = a & ~0x3fff; const d = areas.get(k); return d && a - k < d.length ? [d, a - k] : null; };
  const demo = (i, name) => {
    const d = initPatch(); const set = (s, l, v) => writeParam(d, patchBuilt.params.find((p) => p.section === s && p.label === l), v);
    TR.setName(d, name ?? (i ? `Demo ${JD990_WAVES[(i * 7) % 195]}` : 'Init'));
    set('t0', 'WG waveform', i ? (i * 7) % 195 : 0);
    if (i % 3 === 1) { set('common', 'Tone B', 1); set('t1', 'WG waveform', (i * 5) % 195); set('t1', 'WG pitch fine', 56); set('t0', 'TVA pan', 30); set('t1', 'TVA pan', 70); }
    if (i % 2) { set('t0', 'TVF cutoff freq', 60); set('effects', 'Chorus', 1); }
    if (i % 4 === 2) { set('effects', 'Reverb', 1); set('t0', 'A-ENV time 1', 60); set('t0', 'A-ENV time 4', 70); }
    return d;
  };
  const demoKit = (name, k0) => {
    const d = putName(initRhythm(), 0, 16, name);
    KEYS.forEach((k, i) => { const w = 156 + ((i + k0) % 31); putName(d, keyAt(k), 10, JD990_WAVES[w]); writeParam(d, rhythmBuilt.params.find((p) => p.section === `k${k}` && p.label === 'WG waveform'), w); });
    return d;
  };
  const demoPerf = (i, name) => { const d = putName(initPerf(), 0, 16, name); d[0x33] = i; d[0x3f] = i + 1; return d; };
  const put = (a, d) => areas.set(a, Uint8Array.from(d));
  put(SYSTEM_AT, R.defaults(sysBuilt));
  for (const b of card ? [0, 1] : [0]) {
    for (let i = 0; i < 64; i++) put(memPatch(b, i), demo(i + b * 64));
    for (let i = 0; i < 16; i++) put(memPerf(b, i), demoPerf(i, i ? `Demo Perform ${i + 1}` : 'Init'));
    put(memRhythm(b), demoKit('Demo Drum Set', b));
  }
  const patchOf = (v) => (v >= 128 ? demo(v, JD990_PATCHES[v - 128]) : areas.get(memPatch(v >> 6, v & 63)));
  const kitOf = (v) => (v >= 128 ? demoKit(JD990_RHYTHMS[(v >> 6) - 2], v >> 6) : areas.get(memRhythm(v >> 6)));
  const sys = areas.get(SYSTEM_AT);
  const last = [0, 0, 0]; // the patch, performance and rhythm set selected
  const loadPart = (n) => { const d = areas.get(PERF_AT); const v = (d[partAt(n) - PERF_AT + 2] << 7) | d[partAt(n) - PERF_AT + 3]; const src = n === 7 ? kitOf(v) : patchOf(v); if (src) put(n === 7 ? RHYTHM_AT : partBase(n), src); };
  const load = () => {
    if (sys[0] === 0) put(PATCH_AT, patchOf(last[0]));
    else if (sys[0] === 2) put(RHYTHM_AT, kitOf(last[2]));
    else { const v = last[1]; put(PERF_AT, v >= 128 ? demoPerf(v & 15, JD990_PERFORMANCES[(v & 15) + (v & 64 ? 16 : 0)]) : areas.get(memPerf(v >> 6, v & 63))); for (let n = 0; n < 8; n++) loadPart(n); }
  };
  for (const mode of [1, 2, 0]) { sys[0] = mode; load(); }
  const bank = new Uint8Array(16).fill(80);
  // what is sent to a temporary area stays only in its mode
  const writable = (a) => { const top = a >> 21; return top === 1 || top === 2 ? sys[0] === 1 : top === 3 ? sys[0] === 0 : top === 4 ? sys[0] !== 0 : true; };
  return {
    areas,
    handle(d) {
      const ch = d[0] & 15;
      if ((d[0] & 0xf0) === 0xb0) { if (d[1] === 0) bank[ch] = d[2]; return []; }
      if ((d[0] & 0xf0) === 0xc0) {
        const v = d[1] + (bank[ch] === 81 ? 128 : 0);
        if (!sys[0x12]) return [];
        const pch = sys[0x0f] < 16 ? sys[0x0f] : areas.get(PERF_AT)[0x31];
        if (sys[0] === 0) { if (ch === pch && patchOf(v)) { last[0] = v; load(); } } else if (sys[0] === 2) { if (ch === (sys[0x10] < 16 ? sys[0x10] : pch) && !(v & 63) && kitOf(v)) { last[2] = v; load(); } } else if (ch === sys[0x11]) { if ((v & 63) < 16 && (v >= 128 || areas.has(memPerf(v >> 6, v & 63)))) { last[1] = v; load(); } } else {
          const p = areas.get(PERF_AT);
          for (let n = 0; n < 8; n++) if (p[0x30 + n * 12] && p[0x31 + n * 12] === ch && (n === 7 ? kitOf(v) : patchOf(v))) { p[0x32 + n * 12] = v >> 7; p[0x33 + n * 12] = v & 127; loadPart(n); }
        }
        return [];
      }
      if (d[0] === 0xf0 && d[1] === 0x7e) return []; // no identity reply
      if (d[0] !== 0xf0 || d[1] !== 0x41 || d[3] !== MODEL[0]) return null;
      const a = addrToInt(Array.from(d.slice(5, 9)));
      if (d[4] === 0x12) {
        const p = parseDt1(d, MODEL, 4);
        if (!p?.ok || !writable(a)) return [];
        const parts = new Set();
        p.data.forEach((b, i) => { const x = at(a + i); if (!x) return; x[0][x[1]] = b; const o = a + i - PERF_AT; if (o >= 0x30 && o < PERF_SIZE && [2, 3].includes((o - 0x30) % 12)) parts.add(Math.floor((o - 0x30) / 12)); });
        for (const n of parts) loadPart(n);
        if (a === SYSTEM_AT) load();
        return [];
      }
      if (d[4] !== 0x11) return [];
      const x = at(a); if (!x) return [];
      const [mem, start] = x; const end = Math.min(mem.length, start + addrToInt(Array.from(d.slice(9, 13)))); const out = [];
      // the first block by itself, then 256 bytes at a time; the stored rhythm sets a key at a time
      const top = a >> 21; const kit = top === 7 || top === 11; const first = { 1: 0x30, 5: 0x30, 9: 0x30, 2: 0x76, 3: 0x76, 6: 0x76, 10: 0x76, 4: 58, 7: 58, 11: 58 }[top] ?? 0;
      for (let i = start; i < end;) { const n = Math.min(end - i, i < first ? first - i : kit ? 106 - ((i - 58) % 106) : 256); out.push(dt1(MODEL, d[2], adr(a - start + i), Array.from(mem.slice(i, i + n)))); i += n; }
      return out;
    },
  };
}

// ------------------------------------------------------------------ messages and files
const hex = (l) => Array.from(l, (b) => b.toString(16).padStart(2, '0')).join(' ');
const parse = (raw) => parseDt1(raw, MODEL, 4);
function describe(raw) {
  const p = parse(raw);
  if (p) return `JD-990 DT1 ${hex(p.addr)} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}`;
  if (raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11) return `JD-990 RQ1 ${hex(raw.slice(5, 9))} size ${addrToInt(Array.from(raw.slice(9, 13)))}`;
  return null;
}
/** What an address holds: {object, base, key, label}. */
function place(a) {
  const top = a >> 21; const n = (a >> 14) & 127; const at = a & 0x3fff;
  const w = (object, size, key, label) => (at < size ? { object, base: a - at, key, label } : null);
  if (top === 0 && !n) return w('system', 38, 'sys', 'System');
  if (top === 1 && !n) return w('performance', PERF_SIZE, 'tperf', 'Temporary performance');
  if (top === 2 && n < 7) return w('patch', PATCH_SIZE, `tp${n}`, `Patch of part ${n + 1}`);
  if (top === 3 && !n) return w('patch', PATCH_SIZE, 'tpatch', 'Temporary patch');
  if (top === 4 && !n) return w('rhythm', RHYTHM_SIZE, 'trhythm', 'Temporary rhythm set');
  const card = top > 8 ? 'DATA card' : 'Internal';
  if ((top === 5 || top === 9) && n < 16) return w('performance', PERF_SIZE, `${top}:${n}`, `${card} performance ${n + 1}`);
  if ((top === 6 || top === 10) && n < 64) return w('patch', PATCH_SIZE, `${top}:${n}`, `${card} patch ${patchLabel(top > 8 ? 1 : 0, n)}`);
  if ((top === 7 || top === 11) && !n) return w('rhythm', RHYTHM_SIZE, `${top}`, `${card} rhythm set`);
  return null;
}
const fromSyx = (built, object) => R.fromSyx(built, (a) => { const w = place(a); return w?.object === object ? w.base : null; });
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parse(m);
    const a = p?.ok ? addrToInt(p.addr) : 0;
    const w = (p?.ok && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const item = items.get(w.key);
    item.msgs.push(m);
    if (w.object && w.object !== 'system' && a === w.base && p.data.length >= 16) item.name = readText(p.data, 0, 16);
  }
  return [...items.values()];
}

const TR = jdTranslator({
  patch: patchBuilt.params, multi: perfBuilt.params, special: rhythmBuilt.params, waves: JD990_WAVES, family: 'roland-jd990', model: 'roland-jd990', unit: 'JD-990', keys: [36, 96], cutoffKf: TX.CUTOFF_KF.map(Number),
  jd990: true, wavePrefix: 'jd990-wave', parts: ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6'], rhythmPart: 'p7', multiName: 'performance', specialName: 'rhythm set',
  lfoFeats: lfoList(['triangle', 'sine', 'saw', 'square', 'trapezoid', 'sample-hold', 'random', 'chaos'], FORMS),
});

// ------------------------------------------------------------------ pages
const byLabel = (ps) => (l) => ps.find((p) => p.label === l)?.key;
const four = (k) => (ps) => { const key = byLabel(ps); return key(`${k}-ENV time 1`) ? { times: [1, 2, 3, 4].map((i) => key(`${k}-ENV time ${i}`)), levels: [key(`${k}-ENV level 1`), key(`${k}-ENV level 2`), key(`${k}-ENV sustain level`), k === 'F' ? key('F-ENV level 4') : 0], start: 0, sustain: 2 } : false; };
const pitchEnv = (ps) => { const key = byLabel(ps); return key('P-ENV time 1') ? { times: [1, 2, 3].map((i) => key(`P-ENV time ${i}`)), levels: [key('P-ENV level 1'), key('P-ENV sustain level'), key('P-ENV level 3')], start: key('P-ENV level 0'), sustain: 1, bipolar: true } : false; };
const control12 = (n) => ({ note: `What tone control source ${n} (Common) changes, up to four things.` });
const TONE_CARDS = { 'P-ENV': { envelope: pitchEnv }, 'F-ENV': { envelope: four('F') }, 'A-ENV': { envelope: four('A') }, 'Control 1': control12(1), 'Control 2': control12(2) };
const TARGETS = [['patch', 'Patch mode'], ...Array.from({ length: 7 }, (_, n) => [`p${n}`, `Performance part ${n + 1}`])];
const SEND_TITLE = 'Replaces what the JD-990 is playing now, not a memory';
const PARTS = Array.from({ length: 8 }, (_, n) => ({ key: `p${n}`, label: n === 7 ? 'Part 8 (rhythm)' : `Part ${n + 1}` }));
const FULL = 'Patches are packed as differences from the presets. If 64 very different ones do not fit, the JD-990 stops: switch it off and on.';
const storeNote = (bank) => (bank > 1 ? ' Presets cannot be changed.' : bank === 1 ? ' Store writes to the DATA card.' : ' Store writes the editor\'s data into that memory.');
const kitColumns = ['WG waveform', 'WG pitch coarse', 'TVA level', 'TVA pan', 'Mute group', 'Envelope mode', 'FX mode', 'FX send level'];
const keyParams = new Map(rhythmBuilt.params.map((p) => [`${p.section}|${p.label}`, p]));
const nameKeys = (built, section) => built.params.filter((p) => p.section === section && p.group === 'Name').map((p) => p.key);
const HELP = 'Letters, digits, space and ASCII punctuation except ~';
const rhythmNameField = [['common', 0, 16, null], ...KEYS.map((k) => [`k${k}`, keyAt(k), 10, k])].map(([section, at, length, k]) => {
  const keys = nameKeys(rhythmBuilt, section);
  return { ...byteName({ at, length }), chars: charRange(32, 125), keys, label: k === null ? 'Name' : `Name of ${NOTE(k)}`, section, card: 'Name', help: HELP, send: (d, ctx, before) => paramChanges(rhythmBuilt, keys, d, ctx, before) };
});
const setTarget = (v) => { rhythmTarget.key = v; rhythmTarget.base = v === 'temp' ? RHYTHM_AT : memRhythm(0); };

export default {
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON-1', where: 'SYSTEM, page "Rx MIDI"', need: 'everything this editor reads and sends.', required: true, more: 'ON-1 from the factory: only messages for its own device ID. ON-2 takes any device ID.' },
    { name: 'Device ID', value: '17', where: 'SYSTEM, page "MIDI"', need: 'every SysEx message: it must match the device ID on this page.', required: true, more: 'Device ID 17 on the unit is 10 (hex) here. For another number set the device ID on this page to it.' },
    { name: 'Rx Program Change', value: 'ON', where: 'SYSTEM, page "Rx MIDI", or the System page here', need: 'playing stored sounds and reading the presets.' },
    { name: 'DATA card', value: 'not protected', where: 'the switch on the card', need: 'storing on a card.' },
  ],
  coverage: 'Edits the JD-990\'s patches, performances, rhythm sets and system settings (OS 1.00 to 1.05). Reads and writes the internal memory and a DATA card; the presets load into the editor. Wave names of an SR-JV80 board show after you select the board. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  identity: false,
  minGap: 30,
  gapAfter: (b) => (b[0] === 0xf0 && b[1] === 0x41 && b[3] === MODEL[0] && b[4] === 0x12 && !(b[5] | b[6] | b[7] | b[8]) ? 300 : 0), // a mode change
  speedTest: { target: { object: 'system', label: 'System settings' } },
  describe,
  recognise: (raw) => !!parse(raw)?.ok,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0],
  isRequest: (raw) => raw?.[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11,
  simulate,
  libraryItems,
  fullDump: ['System', { request: 'Internal patches', entry: 'Internal patches' }, { request: 'Internal performances', entry: 'Internal performances' }, 'Internal rhythm set', { request: 'DATA card patches', entry: 'DATA card patches', silentOk: true }, { request: 'DATA card performances', entry: 'DATA card performances', silentOk: true }, { request: 'DATA card rhythm set', silentOk: true }],
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: sysBuilt.size, autoLoad: true,
      init: () => R.defaults(sysBuilt), fetch: (api) => R.fetchParts(api, sysBuilt), params: sysBuilt.params, receive: R.receiver(sysBuilt), cols: 3,
      sections: [{ key: 'common', label: 'System' }],
      note: 'Changes are stored in the JD-990 at once. Device ID, Rx Exclusive, Stack and the write protection are only on the unit.',
      // without the mode: writing it loads the sounds again
      sendAll: { label: 'Send to JD-990', title: 'All settings except the mode', build: (data, ctx) => [dt1(MODEL, ctx.deviceId, adr(SYSTEM_AT + 1), Array.from(data.slice(1)))] },
      toSyx: (data, ctx) => R.writeParts(sysBuilt, data, ctx.deviceId).flat(), fromSyx: fromSyx(sysBuilt, 'system'),
    },
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: patchBuilt.size, autoLoad: true,
      setName: TR.setName, toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
      init: initPatch, params: patchBuilt.params, receive: R.receiver(patchBuilt),
      fetch: async (api) => { await matchMode(api); return fetchEdited(api); },
      sections: [{ key: 'common', label: 'Common' }, { key: 'effects', label: 'Effects' }, ...letters.map((l, n) => ({ key: `t${n}`, label: `Tone ${l}` }))], cols: 3,
      groupInfo: { ...TONE_CARDS, Equalizer: eqGraph((i) => `c_${0x21 + i}`) },
      name: R.nameOf, nameField: R.nameField(patchBuilt),
      target: { label: 'Edit', title: 'The patch of Patch mode, or the patch a part of the performance plays. Get from device switches the mode', options: () => TARGETS, value: () => patchTarget.key, set: (v) => setPatchTarget(v, true) },
      note: () => (partOf() < 0 ? 'Edits the patch being played in Patch mode; in another mode the JD-990 ignores the changes. Store keeps it in a memory.' : 'Edits the patch this part plays, in Performance mode. Store it as a patch: a performance keeps only the patch number.'),
      actions: [{ label: 'Expansion board', title: 'Select the SR-JV80 board in the unit, for its wave names', run: chooseBoard }],
      // the mode first: outside it the unit ignores the patch, and loading it again is harmless as all of it is replaced
      sendAll: { label: 'Send to JD-990', title: SEND_TITLE, build: (data, ctx) => [...(partOf() < 0 ? [setMode(ctx, 0)] : []), ...R.writeParts(patchBuilt, data, ctx.deviceId, patchTarget.base)] },
      toSyx: (data, ctx) => R.writeParts(patchBuilt, data, ctx.deviceId, PATCH_AT).flat(), fromSyx: fromSyx(patchBuilt, 'patch'),
      slots: {
        label: 'Patches', banks: bankLabels, count: 64, slotLabel: patchLabel, name: R.nameOf, names: presetNames,
        recall: (bank, i, ctx) => patchSelect(ctx, bank, i), play: (api, bank, i) => selectAndCheck(api, 'patch', bank, i),
        fetch: async (api, bank, i) => { if (bank < 2) { await memName(api, bank, memPatch(bank, i)); return R.fetchParts(api, patchBuilt, memPatch(bank, i)); } await selectAndCheck(api, 'patch', bank, i); return fetchEdited(api); },
        fetchName: (api, bank, i) => memName(api, bank, memPatch(bank, i)), scannable: (bank) => bank < 2, autoNames: [0],
        store: (bank, i, ctx, data) => R.writeParts(patchBuilt, data, ctx.deviceId, memPatch(bank, i)), writable: (bank) => bank < 2,
        note: (bank, ctx) => `${partOf() < 0 ? `Play selects the patch on channel ${patchChannel(ctx) + 1}, in Patch mode.` : `Play puts the patch in part ${partOf() + 1}.`}${storeNote(bank)}${bank === 0 ? ` ${FULL}` : ''}`,
      },
    },
    {
      key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: perfBuilt.size, namesFrom: ['patch'],
      setName: TR.setName, toCommon: (d) => TR.multiToCommon(d), fromCommon: (c, base) => TR.multiFromCommon(c, base),
      init: initPerf, params: perfBuilt.params, receive: R.receiver(perfBuilt),
      fetch: async (api) => { await ensureMode(api, 1); return R.fetchParts(api, perfBuilt); },
      sections: [{ key: 'common', label: 'Common' }, { key: 'effects', label: 'Effects' }, ...PARTS], sectionLabel: 'Part', cols: 3,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 8, section: (i) => `p${i}`, partLabel: (i) => PARTS[i].label, on: (i, d) => !!d[0x30 + i * 12],
        columns: [{ label: 'Receive', params: ['Rx switch'], role: 'on' }, { label: 'Channel', params: ['Rx channel'], role: 'channel' }, { label: 'Patch', params: ['Patch'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output'] }, { label: 'FX mode', params: ['FX send mode'] }, { label: 'FX level', params: ['FX send level'] }],
        note: 'The parts play in Performance mode; reading them switches the JD-990 to it. Store the performance to keep changes.',
        drumPart: (i) => i === 7, drumLabel: 'Rhythm set',
        drumKits: () => RHYTHM_SETS.map(([v, label]) => ({ label, group: 'Rhythm sets', values: { Patch: v } })),
        setDrumKit: (_i, kit, d, ctx) => { writeParam(d, perfBuilt.params.find((p) => p.section === 'p7' && p.label === 'Patch'), kit.values.Patch); return partPatch(ctx, 7, kit.values.Patch); },
      },
      groupInfo: { 'Voice reserve': { note: 'The eight parts share 24 voices.' } },
      name: R.nameOf, nameField: R.nameField(perfBuilt),
      note: 'Edits the performance being played; reading it switches the JD-990 to Performance mode. To edit the patch of a part, select the part under Edit on the Patch page.',
      sendAll: { label: 'Send to JD-990', title: SEND_TITLE, build: (data, ctx) => [setMode(ctx, 1), ...R.writeParts(perfBuilt, data, ctx.deviceId)] },
      toSyx: (data, ctx) => R.writeParts(perfBuilt, data, ctx.deviceId).flat(), fromSyx: fromSyx(perfBuilt, 'performance'),
      slots: {
        label: 'Performances', banks: bankLabels, count: 16, slotLabel: (bank, i) => `${BANKS[bank][0]}-${String(i + 1).padStart(2, '0')}`, name: R.nameOf, names: perfNames,
        recall: (bank, i, ctx) => (controlChannel(ctx) === null ? null : [setMode(ctx, 1), ...select(controlChannel(ctx), bank, i)]), play: (api, bank, i) => selectAndCheck(api, 'performance', bank, i),
        fetch: async (api, bank, i) => { if (bank < 2) { await memName(api, bank, memPerf(bank, i)); return R.fetchParts(api, perfBuilt, memPerf(bank, i)); } await selectAndCheck(api, 'performance', bank, i); return R.fetchParts(api, perfBuilt); },
        fetchName: (api, bank, i) => memName(api, bank, memPerf(bank, i)), scannable: (bank) => bank < 2, autoNames: [0],
        store: (bank, i, ctx, data) => R.writeParts(perfBuilt, data, ctx.deviceId, memPerf(bank, i)), writable: (bank) => bank < 2,
        note: (bank, ctx) => `${controlChannel(ctx) === null ? 'The control channel is OFF (System page): performances cannot be selected over MIDI.' : `Play selects the performance on the control channel (${controlChannel(ctx) + 1}).`}${storeNote(bank)}`,
      },
    },
    {
      key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', size: rhythmBuilt.size,
      setName: TR.setName, toCommon: (d) => TR.specialToCommon(d), fromCommon: (c, base) => TR.specialFromCommon(c, base),
      init: initRhythm, params: rhythmBuilt.params, receive: R.receiver(rhythmBuilt),
      fetch: async (api) => { if (rhythmTarget.key === 'temp' && await readMode(api) === 0) await ensureMode(api, 2); return R.fetchParts(api, rhythmBuilt, rhythmTarget.base); },
      sections: [{ key: 'kit', label: 'All keys' }, { key: 'common', label: 'Common' }, { key: 'effects', label: 'Effects' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `${NOTE(k)} (${k})` }))], sectionLabel: 'Key', cols: 3,
      groupInfo: { ...TONE_CARDS, Equalizer: eqGraph((i) => `c_${0x17 + i}`) },
      name: R.nameOf, nameField: rhythmNameField,
      kit: {
        label: 'Keys', section: 'kit',
        maps: (d) => [{ key: 'keys', label: 'Rhythm set', kit: { label: 'Rhythm set', notes: KEYS.map((note) => ({ note, label: keyName(d, note).trim() || NOTE(note) })) } }],
        columns: kitColumns.map((key) => ({ key, label: key.replace(/^(WG|TVA) /, '').replace(/^./, (c) => c.toUpperCase()) })),
        param: (_map, col, note) => keyParams.get(`k${note}|${col}`),
        channel: (_map, g) => (sysData(g.ctx)?.[0] === 1 ? partChannel(g.ctx, 7) ?? 9 : rhythmChannel(g.ctx)),
        playTitle: 'Clicking a name plays its key on the rhythm channel',
      },
      target: { label: 'Edit', title: 'The rhythm set being played, or the one in the internal memory', options: () => [['temp', 'Being played'], ['int', 'Internal rhythm set (memory)']], value: () => rhythmTarget.key, set: setTarget },
      note: () => (rhythmTarget.key === 'temp' ? 'A sound for each of 61 keys: the set of Rhythm mode, or of part 8 in Performance mode. Reading it in Patch mode switches to Rhythm mode. Store keeps it in a memory.' : 'Edits the internal rhythm set in the memory: every change is stored at once.'),
      sendAll: { label: 'Send to JD-990', title: SEND_TITLE, build: (data, ctx) => [...(rhythmTarget.key !== 'temp' || sysData(ctx)?.[0] === 1 ? [] : [setMode(ctx, 2)]), ...RK.writeParts(rhythmBuilt, data, ctx.deviceId, rhythmTarget.base)] },
      toSyx: (data, ctx) => RK.writeParts(rhythmBuilt, data, ctx.deviceId, RHYTHM_AT).flat(), fromSyx: fromSyx(rhythmBuilt, 'rhythm'),
      slots: {
        label: 'Rhythm sets', banks: bankLabels, count: 1, slotLabel: (bank) => BANKS[bank][1], name: R.nameOf, names: (bank) => (bank > 1 ? [JD990_RHYTHMS[bank - 2]] : null),
        recall: (bank, _i, ctx) => rhythmSelect(ctx, bank), play: (api, bank) => selectAndCheck(api, 'rhythm', bank, 0),
        fetch: async (api, bank) => { if (bank < 2) { await memName(api, bank, memRhythm(bank)); return R.fetchParts(api, rhythmBuilt, memRhythm(bank)); } await selectAndCheck(api, 'rhythm', bank, 0); setTarget('temp'); return R.fetchParts(api, rhythmBuilt, RHYTHM_AT); },
        fetchName: (api, bank) => memName(api, bank, memRhythm(bank)), scannable: (bank) => bank < 2, autoNames: [0],
        store: (bank, _i, ctx, data) => RK.writeParts(rhythmBuilt, data, ctx.deviceId, memRhythm(bank)), writable: (bank) => bank < 2,
        note: (bank, ctx) => `Play selects the set in Rhythm mode, on channel ${rhythmChannel(ctx) + 1}.${storeNote(bank)}`,
      },
    },
  ],
  requests: [
    { label: 'System', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(SYSTEM_AT), 38) },
    { label: 'Temporary patch', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(PATCH_AT), PATCH_SIZE) },
    { label: 'Temporary performance', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(PERF_AT), PERF_SIZE) },
    { label: 'Temporary rhythm set', bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(RHYTHM_AT), RHYTHM_SIZE) },
    ...[0, 1].flatMap((b) => [
      { label: `${BANKS[b][1]} patches`, bytes: (ctx) => Array.from({ length: 64 }, (_, i) => rq1(MODEL, ctx.deviceId, adr(memPatch(b, i)), PATCH_SIZE)) },
      { label: `${BANKS[b][1]} performances`, bytes: (ctx) => Array.from({ length: 16 }, (_, i) => rq1(MODEL, ctx.deviceId, adr(memPerf(b, i)), PERF_SIZE)) },
      { label: `${BANKS[b][1]} rhythm set`, bytes: (ctx) => rq1(MODEL, ctx.deviceId, adr(memRhythm(b)), RHYTHM_SIZE) },
    ]),
  ],
};

export const _test = { R, RK, T, MODEL, patchBuilt, perfBuilt, sysBuilt, rhythmBuilt, initPatch, initPerf, initRhythm, memPatch, memPerf, memRhythm, partBase, setPatchTarget, setTarget, simulate, place, readParam, SEQ_A, SEQ_B, panText, NOTE };
