// Roland RD-88 (2020): stage piano. A scene of three zones (Upper 1, Upper 2, Lower), each with a tone, an equalizer, a multi-effect and a
// MIDI zone; an insert effect, chorus, reverb and string resonance; the system settings. Built from Roland's MIDI Implementation 1.12 and
// the shared ZEN-Core modules: the unit's own program is encrypted, nothing here was checked against it, nor on a unit.
// The document gives no address for the inside of a tone: a zone chooses a tone, its own settings stay on the unit.
// What is assumed: docs/devices/roland-rd88.md

import { addrToInt, dt1, intToAddr, parseDt1, rq1 } from '../../core/midi/roland.js';
import { noteName } from '../../core/music.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { zencore, nameOf, setName, NAME_LENGTH } from './zencore-layout.js';
import { sceneBlocks, writeObject, changeObject } from './zencore-scene.js';
import { zencoreSim } from './zencore-sim.js';
import { PRESETS } from './zencore-presets.js';
import { ccName } from './roland-rdgx.js';
import { RD88 } from './roland-rd88-data.js';

const N = 'RD-88', MODEL = [0, 0, 0, 0x64], IDENTITY = [0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x64, 3, 0, 0, 0, 1, 0, 1, 0xf7]; // as the document prints it
const at = (aa, bb = 0, cc = 0, dd = 0) => ((aa * 128 + bb) * 128 + cc) * 128 + dd, BB = at(0, 1);
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), num = (n, w = 4) => String(n).padStart(w, '0');
const TEMP = at(1), SETUP = at(2), USER = at(0x10), SCENES = 400, sceneAddr = (i) => USER + i * BB, SCENE_BANK = 85;
export const ZONES = ['Upper 1', 'Upper 2', 'Lower'];
const zoneKey = (i) => ['upper1', 'upper2', 'lower'][i], NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const Z = zencore({ model: MODEL, mfxTypes: 90, chorusTypes: 9, reverbTypes: 7 });
const B = sceneBlocks(Z, RD88);

// ------------------------------------------------------------------ tones, by bank select and program change
/** The banks of the document (it prints PR-B as "RR-B"). names: the same bank and number of tones in other ZEN-Core units. */
export const GROUPS = [
  ['SN PR-A', 90, 65, 9], ['SN PR-B', 89, 64, 15], ['RD-88', 71, 71, 38], ['PR-A', 87, 92, 239, 'PR-A'], ['PR-B', 87, 64, 459, 'PR-B'], ['PR-C', 87, 68, 128, 'PR-C'],
  ['PR-D', 87, 69, 1109, 'PR-D'], ['PR-E', 87, 78, 896, 'XV-5080'], ['COMMON', 87, 85, 837, 'COMMON'], ['USER', 71, 7, 128], ['EXZ001', 101, 64, 11],
].map(([name, msb, lsb, count, from], index) => ({ name, msb, lsb, count, index, lsbs: Math.ceil(count / 128), names: from ? PRESETS[from].split('|') : null }));
export const toneAt = (b, o = 0) => { const g = GROUPS.find((x) => x.msb === b[o] && b[o + 1] >= x.lsb && b[o + 1] < x.lsb + x.lsbs), i = g && (b[o + 1] - g.lsb) * 128 + b[o + 2]; return g && i < g.count ? { group: g, i } : null; };
export const toneBytes = (g, i) => [g.msb, g.lsb + (i >> 7), i & 127];
const lists = GROUPS.map((g) => range(g.count, (i) => [i, `${num(i + 1)}${g.names?.[i] ? ` ${g.names[i]}` : ''}`]));
const NAMED = 'Names are those of the same bank in other ZEN-Core instruments. Not proven for the RD-88.', NUMBERS = 'The names are in the Sound List of the RD-88.';
/** Two lists for three bytes, which go out together. */
function tonePicker(o, prefix, section) {
  const more = { section, group: 'Tone', offset: o, sendBytes: [o, 3], relayout: true, generator: false }, other = (d) => 1000 + d[o] * 128 + d[o + 1], bankOf = (d) => toneAt(d, o)?.group.index ?? other(d), banks = GROUPS.map((g) => [g.index, g.name]);
  return [
    { ...more, key: `${prefix}tone_bank`, label: 'Tone bank', size: 2, options: banks, default: 2, bank: true, get: bankOf,
      set: (d, v) => { if (v !== bankOf(d) && GROUPS[v]) d.set(toneBytes(GROUPS[v], 0), o); }, dynamic: (d) => (toneAt(d, o) ? {} : { options: [...banks, [other(d), `Bank ${d[o]} / ${d[o + 1]}`]] }) },
    { ...more, key: `${prefix}tone`, label: 'Tone', size: 3, min: 0, max: 1108, default: 0, program: true, options: lists[2], get: (d) => toneAt(d, o)?.i ?? d[o + 2],
      set: (d, v) => { const x = toneAt(d, o); if (x) d.set(toneBytes(x.group, Math.min(v, x.group.count - 1)), o); else d[o + 2] = v & 127; },
      dynamic: (d) => { const x = toneAt(d, o); return x ? { options: lists[x.group.index], help: x.group.names ? NAMED : NUMBERS } : { options: range(128, (i) => [i, num(i + 1)]) }; } },
  ];
}

// ------------------------------------------------------------------ labels and cards: [card, label, more] by the name in the document
const signed = (v) => (v > 0 ? `+${v}` : String(v)), typed = (text) => { const m = /[-+]?\d+/.exec(text); return m ? Number(m[0]) : null; };
/** A number with a word for one of its values. off: the stored value of the word; shift: stored - shown. */
const word = (name, off, shift = 0, text = (v) => String(v)) => ({ options: undefined, control: 'number', format: (v) => (v === off ? name : text(v - shift)), parse: (t) => (t.trim().toLowerCase() === name.toLowerCase() ? off : typed(t) === null ? null : typed(t) + shift) });
const orOff = word('OFF', 0, 1), KEY = { format: (v) => noteName(v) }, SEMI = { help: 'In semitones.' }, CENT = { help: 'In cents.' }, BPM = { control: 'number', default: 120, help: 'Beats per minute.' }, REAL = { ...word('REAL', 0), help: 'REAL: by the force of the keys. A number: always this velocity.' };
const TUNE = { default: 0, format: (v) => `${(440 * 2 ** (v / 12000)).toFixed(1)} Hz`, parse: (t) => { const hz = parseFloat(t); return hz > 0 ? Math.round(12000 * Math.log2(hz / 440)) : null; }, help: 'The pitch of A4, in steps of 0.1 cent.' };
const each = (names, from, to) => Object.fromEntries(names.map((n) => [from(n), to(n)])), EIGHT = range(8, (i) => i + 1), FOUR = [1, 2, 3, 4], TWO = [1, 2];
const FROM = (what) => ({ help: `SCENE: ${what} of this scene. SYS: those of the System page.` }), SCALE_NOTES = (pre) => each(NOTES, (n) => `${pre}Scale Tune for ${n}`, (n) => ['Scale tuning', n, { help: 'In cents. For the type CUSTOM.' }]);
const touch = { 'Keyboard Velocity': ['Key touch', 'Velocity', REAL], 'Keyboard Velocity Curve': ['Key touch', 'Key touch', { default: 2 }], 'Keyboard Velocity Curve Offset': ['Key touch', 'Touch offset'], 'Keyboard Velocity Delay Sens': ['Key touch', 'Velocity delay'], 'Keyboard Velocity Key Follow': ['Key touch', 'Velocity key follow'], 'Keyboard Off Position': ['Key touch', 'Note off position'] };
const jobs = { ...each(TWO, (n) => `Wheel(${n}) Function`, (n) => ['Wheels', `Wheel ${n}`]), ...each(EIGHT, (n) => `Assignable Knob(${n}) Function`, (n) => ['Assignable knobs', `Knob ${n}`]), ...each(TWO, (n) => `FC(${n}) Function`, (n) => ['Pedals', `Pedal FC${n}`]) };
const LOOK = {
  'Scene Common': {
    'Scene Level': ['Scene', 'Level'], 'Scene Tempo': ['Scene', 'Tempo', BPM], 'Chorus Source': ['Scene', 'Chorus from', FROM('the settings')], 'Reverb Source': ['Scene', 'Reverb from', FROM('the settings')],
    'Keyboard Source': ['Key touch', 'Key touch from', FROM('the settings')], ...touch, ...jobs, ...each(TWO, (n) => `Wheel(${n}) Source`, (n) => ['Wheels', `Wheel ${n} from`, FROM('the function')]), 'Assignable Knob Source': ['Assignable knobs', 'Knobs from', FROM('the functions')], 'FC Source': ['Pedals', 'Pedals from', FROM('the functions')],
    ...each(FOUR, (n) => `Control Source(${n})`, (n) => ['Control sources', `Source ${n}`]), ...each([1, 2, 3], (n) => `Voice Reserve Layer(${n})`, (n) => ['Voice reserve', ZONES[n - 1], { help: 'The document does not say what one step is.' }]),
  },
  'Scene Tone': {
    'Part Level (CC#7)': ['Tone', 'Level'], 'Part Pan (CC#10)': ['Tone', 'Pan', { default: 64 }], 'Part Output Assign': ['Tone', 'Output', { help: 'IFX: through the insert effect. SYM-RESO: through the string resonance.' }], 'Part Chorus Send Level (CC#93)': ['Tone', 'Chorus send'], 'Part Reverb Send Level (CC#91)': ['Tone', 'Reverb send'],
    'Follow Tone MFX': ['Tone', 'Follow tone MFX', { help: 'ON: a tone brings its own multi-effect. Read the scene again after you choose a tone.' }], 'Tone Color Type': ['Tone color', 'Type'], 'Tone Color Level': ['Tone color', 'Level'],
    'Part Mono/Poly': ['Playing', 'Voices'], 'Part Legato Switch': ['Playing', 'Legato'], 'Unison Switch': ['Playing', 'Unison'], 'Part Portamento Switch (CC#65)': ['Playing', 'Portamento'], 'Part Portamento Time (CC#5)': ['Playing', 'Portamento time', word('TONE', 128)],
    'Part Bend Range': ['Playing', 'Bend range', SEMI], 'Bend Mode': ['Playing', 'Bend mode', { help: 'C+L is the text of the unit. Its document does not explain it.' }], 'Part Velocity Sens Offset': ['Playing', 'Velocity sensitivity'], 'Part Velocity Curve Type': ['Playing', 'Velocity curve'],
    'Part Coarse Tune (RPN#2)': ['Tuning', 'Coarse tune', SEMI], 'Part Fine Tune (RPN#1)': ['Tuning', 'Fine tune', CENT],
    ...each([['Cutoff Offset', 74, 'Cutoff'], ['Resonance Offset', 71, 'Resonance'], ['Attack Time Offset', 73, 'Attack'], ['Decay Time Offset', 75, 'Decay'], ['Release Time Offset', 72, 'Release'], ['Vibrato Rate', 76, 'Vibrato rate'], ['Vibrato Depth', 77, 'Vibrato depth'], ['Vibrato Delay', 78, 'Vibrato delay']], ([s, cc]) => `Part ${s} (CC#${cc})`, ([, , l]) => ['Tone offsets', l, { help: 'Added to the setting of the tone.' }]),
    'Part Scale Tune Source': ['Scale tuning', 'Scale from', FROM('the scale')], 'Part Scale Tune Type': ['Scale tuning', 'Type'], 'Part Scale Tune Key': ['Scale tuning', 'Key'], ...SCALE_NOTES('Part '), 'Receive Channel': ['MIDI in', 'Receive channel', { control: 'list', options: range(16, (i) => [i + 1, String(i + 1)]) }],
  },
  'Scene Zone': {
    'Keyboard Switch': ['Keys', 'Zone'], 'Keyboard Range Lower': ['Keys', 'Lowest key', KEY], 'Keyboard Range Upper': ['Keys', 'Highest key', { ...KEY, default: 127 }], 'Velocity Range Lower': ['Keys', 'Lowest velocity'], 'Velocity Range Upper': ['Keys', 'Highest velocity', { default: 127 }], 'Velocity Max': ['Keys', 'Velocity limit', { default: 127 }],
    ...each(TWO, (n) => `Control Wheel(${n})`, (n) => ['Controllers', `Wheel ${n}`]), 'Control Damper': ['Controllers', 'Damper pedal'], ...each(TWO, (n) => `Control FC(${n})`, (n) => ['Controllers', `Pedal FC${n}`]), ...each(EIGHT, (n) => `Control Knob(${n})`, (n) => ['Controllers', `Knob ${n}`]),
    'External Control Volume Knob': ['Zone out', 'Volume knob', { help: 'The ZONE LEVEL knob sends to the external instrument.' }], 'Tx Mode': ['Zone out', 'Plays', { options: [[0, 'ON'], [1, 'INT'], [2, 'EXT']], help: 'INT: the tone of the RD-88. EXT: the external instrument. ON: both.' }], 'External MIDI Port': ['Zone out', 'Port'],
    'External Zone Tx Channel': ['Zone out', 'Channel', { control: 'list', options: range(16, (i) => [i + 1, String(i + 1)]) }], 'External Bank MSB (CC#0)': ['Zone out', 'Bank MSB', orOff], 'External Bank LSB (CC#32)': ['Zone out', 'Bank LSB', orOff], 'External Program Change (PC)': ['Zone out', 'Program Change Sent', { control: 'list', program: true }],
    'External Volume (CC#7)': ['Sent values', 'Volume', orOff], 'External Pan (CC#10)': ['Sent values', 'Pan', { ...word('OFF', 0, 65, (v) => (v < 0 ? `L${-v}` : v ? `${v}R` : '0')), parse: (t) => { const n = typed(t); return /^\s*off\s*$/i.test(t) ? 0 : n === null ? null : (/l/i.test(t) ? -Math.abs(n) : n) + 65; } }],
    'External Coarse Tune (RPN#2)': ['Sent values', 'Coarse tune', { ...word('OFF', 15, 64, signed), ...SEMI }], 'External Fine Tune (RPN#1)': ['Sent values', 'Fine tune', { ...word('OFF', 13, 64, signed), ...CENT }], 'External Mono/Poly (CC#126/127)': ['Sent values', 'Voices'],
    'External Portamento Sw (CC#65)': ['Sent values', 'Portamento', { help: 'OFF: nothing is sent. P-OFF and P-ON: the switch is sent.' }], 'External Portamento Time (CC#5)': ['Sent values', 'Portamento time', orOff],
    ...each([['Cutoff', 74], ['Resonance', 71], ['Attack Time', 73], ['Decay Time', 75], ['Release Time', 72]], ([s, cc]) => `External ${s} Offset (CC#${cc})`, ([s, cc]) => ['Sent values', s.replace(' Time', ' time'), { ...orOff, help: `Controller ${cc}. 64 is no change.` }]),
    'External Bend Range (RPN#0)': ['Sent values', 'Bend range', { ...orOff, ...SEMI }], 'External Modulation Depth (RPN#5)': ['Sent values', 'Modulation depth', orOff], 'External Chorus Send (CC#93)': ['Sent values', 'Chorus send', orOff], 'External Reverb Send (CC#91)': ['Sent values', 'Reverb send', orOff],
    ...Object.fromEntries(TWO.flatMap((n) => [[`External CC ${n} Number`, ['Sent controllers', `Controller ${n}`, { control: 'list', options: [[0, 'OFF'], ...range(128, (i) => [i + 1, ccName(i)])] }]], [`External CC ${n} Value`, ['Sent controllers', `Value ${n}`]]])),
  },
  'Sympathetic Resonance': {
    'SymReso Switch': ['String resonance', 'Resonance'], 'SymReso Part': ['String resonance', 'Works on', { options: [[0, 'OFF'], [1, 'UPPER1'], [2, 'UPPER2'], [3, 'LOWER']] }], 'SymReso Depth': ['String resonance', 'Depth'], Level: ['String resonance', 'Level'], 'Cabinet Resonance': ['String resonance', 'Cabinet resonance'], 'Aliquot Level': ['String resonance', 'Aliquot level', { help: 'The strings without dampers.' }],
    'AtkIn LPF': ['Input filter', 'Low-pass'], 'AtkIn HPF': ['Input filter', 'High-pass'], 'AtkInPkg Freq': ['Input filter', 'Peak frequency'], 'AtkInPkg Gain': ['Input filter', 'Peak gain'], 'AtkInPkg Q': ['Input filter', 'Peak Q'], 'Rev HF Damp': ['Damping', 'High damping', { help: 'The document prints no range for it.' }], 'Rev LF Damp': ['Damping', 'Low damping'],
  },
  'System Common': {
    'Master Tune': ['Tuning', 'Master tune', TUNE], 'Master Key Shift': ['Tuning', 'Master key shift', SEMI], 'System Tempo': ['Tempo', 'Tempo', BPM], 'Tempo Source': ['Tempo', 'Tempo from', { help: 'SCENE: each scene has its own tempo. SYS: this one.' }],
    'Scene Control Channel': ['MIDI', 'Control channel', { default: 16, help: 'A bank select and program change on this channel choose a scene.' }], 'Receive Program Change': ['MIDI', 'Receive program change', { default: 1 }], 'Receive Bank Select': ['MIDI', 'Receive bank select', { default: 1 }], 'Remote Keyboard': ['MIDI', 'Remote keyboard', { help: 'The document does not explain it.' }], 'Local Switch': ['MIDI', 'Local control', { default: 1, help: 'OFF: the keys do not play the sounds of the RD-88.' }],
    'Control Source Select': ['Control sources', 'Sources from', { help: 'SYS: these four. SCENE: those of the scene.' }], ...each(FOUR, (n) => `System Control Source(${n})`, (n) => ['Control sources', `Source ${n}`]),
    'Scale Tune Type': ['Scale tuning', 'Type', { default: 1 }], 'Scale Tune Key': ['Scale tuning', 'Key'], ...SCALE_NOTES(''),
  },
  'System Control': { 'Transmit Program Change': ['MIDI out', 'Send program change'], 'Transmit Bank Select': ['MIDI out', 'Send bank select'], ...touch, ...jobs, 'Damper Polarity': ['Pedals', 'Damper polarity'], ...each(TWO, (n) => `FC(${n}) Polarity`, (n) => ['Pedals', `FC${n} polarity`]) },
};
const eqLabels = (s) => s.replace(/^EQ /, '').replace(/Mid(\d)/, 'Mid $1').replace(/(Gain|Frequency|Switch)$/, (x) => x.toLowerCase()).replace(/^switch$/, 'Switch');
/** The rows of a block with their cards and labels; a value without an entry keeps the name of the document. */
const looked = (struct, prefix, section) => (off) => B.rowParams(struct, off, { prefix, section, group: 'Other' }).map((p, i) => { const [group, label, more] = LOOK[struct][RD88[struct][1][i][3]] ?? []; return group ? { ...p, group, label, ...more } : p; });
const START = { Low: 7, Mid: 17, Mid1: 12, Mid2: 17, Mid3: 20, High: 23 }; // our start: 100 Hz, 1 kHz (315 Hz, 1 kHz, 2 kHz), 4 kHz
const eqRows = (struct, prefix, section, group) => (off) => B.rowParams(struct, off, { prefix, section, group }).map((p) => ({ ...p, label: eqLabels(p.label), ...(/Frequency$/.test(p.label) ? { default: START[p.label.split(' ')[1]] } : /Q$/.test(p.label) ? { default: 1 } : {}) }));
const compRows = (off) => B.rowParams('Comp', off, { prefix: 'mcomp_', section: 'master', group: 'Master compressor' }).map((p) => {
  const [, band, text] = /^(Low|Mid|High) (.*)$/.exec(p.label) ?? [], more = { 'Output Gain': { default: 64 }, 'Attack Time': { default: 10 }, 'Release Time': { default: 9 } }[text] ?? {};
  return band ? { ...p, group: `Compressor: ${band.toLowerCase()} band`, label: text[0] + text.slice(1).toLowerCase(), ...more } : { ...p, label: { 'Split Freq Low': 'Low / mid split', 'Split Freq Hi': 'Mid / high split' }[p.label] ?? p.label, ...({ 'Split Freq Low': { default: 11 }, 'Split Freq Hi': { default: 21 } }[p.label] ?? {}) };
});
const eqGraph = (prefix, bands) => { const k = (s) => `${prefix}eq_${s}`; return { range: 24, bands: bands.map((b, i) => ({ type: i === 0 ? 'lowshelf' : i === bands.length - 1 ? 'highshelf' : 'peak', freq: k(`${b}_frequency`), gain: k(`${b}_gain`), ...(i && i < bands.length - 1 ? { q: k(`${b}_q`) } : {}) })) }; };
/** The document reserves the bytes 4-15 of a multi-effect, which other units use for its controllers. */
const own = (L) => { L.params = L.params.filter((p) => !/ control$/.test(p.group)); for (const p of L.params) if (p.key === 'cho_type') p.label = 'Chorus type'; else if (/^(in)?rev_type$/.test(p.key)) p.label = 'Reverb type'; L.byKey = new Map(L.params.map((p) => [p.key, p])); return L; };

// ------------------------------------------------------------------ the scene
const toneRows = (i) => (off) => { const s = zoneKey(i), pre = `${s}_`; return [...tonePicker(off, pre, s), ...looked('Scene Tone', pre, s)(off).slice(3)]; };
const zoneRows = (i) => (off) => looked('Scene Zone', `${zoneKey(i)}_`, zoneKey(i))(off).map((p) => (/^(Zone out|Sent)/.test(p.group) ? { ...p, section: `out${i + 1}` } : p));
const SCENE = own(B.layout('scene', [
  { struct: 'Scene Common', addr: 0, params: looked('Scene Common', '', 'common') },
  ...ZONES.map((_, i) => ({ struct: 'Scene Tone', part: i, addr: at(0, 0, 0x10 + i), params: toneRows(i) })),
  ...ZONES.map((z, i) => ({ struct: 'Scene EQ', part: i, addr: at(0, 0, 0x20 + i), params: eqRows('Scene EQ', `${zoneKey(i)}_`, zoneKey(i), `Equalizer ${z}`) })),
  ...ZONES.map((z, i) => ({ fx: 'mfx', part: i, addr: at(0, 0, 0x30 + 2 * i), prefix: `mfx${i + 1}_`, section: `mfx${i + 1}`, group: `MFX ${z}` })),
  ...ZONES.map((_, i) => ({ struct: 'Scene Zone', part: i, addr: at(0, 0, 0x40 + i), params: zoneRows(i) })),
  { fx: 'mfx', key: 'ifx', addr: at(0, 0, 0x50), prefix: 'ifx_', section: 'ifx', group: 'Insert effect' },
  { fx: 'chorus', key: 'cho', addr: at(0, 0, 0x52), prefix: 'cho_', section: 'fx', group: 'Chorus' },
  { fx: 'reverb', key: 'rev', addr: at(0, 0, 0x53), prefix: 'rev_', section: 'fx', group: 'Reverb' },
  { struct: 'Sympathetic Resonance', addr: at(0, 0, 0x54), params: looked('Sympathetic Resonance', 'reso_', 'resonance') },
]));
const TONES = SCENE.blocks.filter((b) => b.key === 'Scene Tone');
const plain = (k) => ({ ...SCENE.p(k), dynamic: undefined }), get = (d, k) => readParam(d, plain(k)), set = (d, k, v) => writeParam(d, plain(k), v);
/** Our own start: one zone on the keyboard, all offsets in the middle. */
export function sceneInit() {
  const d = SCENE.init(); setName(d, 'INIT SCENE');
  for (const [k, v] of Object.entries({ scene_level: 127, scene_tempo: 120, keyboard_velocity_curve: 2, wheel_1_function: 97, wheel_2_function: 1, reso_level: 127, reso_atkin_lpf: 32, reso_rev_hf_damp: 32, ifx_switch: 0 })) set(d, k, v);
  ZONES.forEach((_, i) => {
    const s = `${zoneKey(i)}_`;
    for (const [k, v] of Object.entries({ part_level: 100, part_mono_poly: 2, part_legato_switch: 2, part_bend_range: 25, part_portamento_switch: 2, part_portamento_time: 128, bend_mode: 2, unison_switch: 2, part_scale_tune_source: 1, part_scale_tune_type: 1, receive_channel: i + 1, tone_color_level: 64, keyboard_switch: i ? 0 : 1, external_zone_tx_channel: i + 1 })) set(d, s + k, v);
    for (const p of SCENE.params) if (p.section === zoneKey(i) && p.group === 'Controllers') writeParam(d, p, 1);
    d.set(toneBytes(GROUPS[2], i), TONES[i].off); set(d, `mfx${i + 1}_switch`, 1);
  });
  return d;
}

const SYSTEM = own(B.layout('system', [
  { struct: 'System Common', addr: 0, params: looked('System Common', 'sys_', 'system') }, { struct: 'System Control', addr: at(0, 0, 1), params: looked('System Control', 'ctl_', 'control') },
  { fx: 'chorus', key: 'cho', addr: at(0, 0, 2), prefix: 'cho_', section: 'fx', group: 'Chorus' }, { fx: 'reverb', key: 'rev', addr: at(0, 0, 3), prefix: 'rev_', section: 'fx', group: 'Reverb' },
  { struct: 'EQ', addr: at(0, 0, 4), params: eqRows('EQ', 'meq_', 'master', 'Master equalizer') }, { struct: 'Comp', addr: at(0, 0, 5), params: compRows },
  { fx: 'reverb', key: 'inrev', addr: at(0, 0, 6), prefix: 'inrev_', section: 'input', group: 'Input reverb' }, { struct: 'EQ', part: 1, addr: at(0, 0, 7), params: eqRows('EQ', 'ineq_', 'input', 'Input equalizer') },
]));

// ------------------------------------------------------------------ messages
const read = (api, L, base) => Z.read(api.g.client, api.ctx.deviceId, L, base);
const COMMON = { size: SCENE.blocks[0].size, blocks: [SCENE.blocks[0]], requests: [SCENE.requests[0]] }; // the unit answers whole blocks only
const live = (L, base) => ({
  size: L.size, params: L.params, needs: 'sysex', fetch: (api) => read(api, L, base), receive: (raw, data) => { const d = Uint8Array.from(data); return Z.place(L, base, raw, d) ? d : null; },
  sendParam: (p, v, data, ctx) => changeObject(Z, ctx.deviceId, L, base, p, data), toSyx: (data, ctx) => Z.write(ctx?.deviceId ?? 0x10, L, base, data),
});
const sceneOf = (a) => { if (a >= TEMP && a < TEMP + BB) return { base: TEMP, i: null }; const i = Math.floor((a - USER) / BB); return i >= 0 && i < SCENES ? { base: sceneAddr(i), i } : null; };
const sceneText = (i) => `Scene ${num(i + 1, 3)}`;

// ------------------------------------------------------------------ the shared format of the Head Library
const FAMILY = 'roland-rd88-scene';
const TR = {
  toCommon(d) {
    const fx = (k, type) => (get(d, `${k}_switch`) && get(d, `${k}_type`) ? { type, level: get(d, `${k}_level`) / 127 } : null), chorus = fx('cho', 'Chorus'), reverb = fx('rev', 'Hall');
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', tempo: get(d, 'scene_tempo'),
      parts: ZONES.map((_, i) => { const s = `${zoneKey(i)}_`, g = (k) => get(d, s + k), x = toneAt(d, TONES[i].off); return {
        on: !!g('keyboard_switch'), channel: g('receive_channel') - 1, program: { bank: d[TONES[i].off] * 128 + d[TONES[i].off + 1], number: d[TONES[i].off + 2] }, name: x?.group.names?.[x.i], level: g('part_level') / 127, pan: Math.max(-1, Math.min(1, (g('part_pan') - 64) / 63)), transpose: g('part_coarse_tune'), fine: g('part_fine_tune'),
        low: g('keyboard_range_lower'), high: g('keyboard_range_upper'), velLow: g('velocity_range_lower'), velHigh: g('velocity_range_upper'), rhythm: false }; }),
      effects: { ...(chorus ? { chorus } : {}), ...(reverb ? { reverb } : {}) },
      extra: { family: FAMILY, model: 'roland-rd88', scene: toBase64(d), match: hashBytes(d.subarray(NAME_LENGTH)) },
    };
  },
  fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.scene) { const b = fromBase64(c.extra.scene); if (b.length === d.length) { r.mapped.push('the whole scene (same model)'); return { data: b, report: r }; } }
    const all = (c.parts || []).filter(Boolean), melodic = all.filter((p) => !p.rhythm), used = melodic.slice(0, 3);
    if (all.length > melodic.length) r.dropped.push('Drum parts: the RD-88 has none');
    if (melodic.length > 3) r.dropped.push(`${melodic.length - 3} part(s) beyond the three zones`);
    ZONES.forEach((name, i) => {
      const s = `${zoneKey(i)}_`, p = used[i], put = (k, v) => set(d, s + k, v);
      put('keyboard_switch', p && p.on !== false ? 1 : 0);
      if (!p) return;
      if (typeof p.channel === 'number') put('receive_channel', (p.channel & 15) + 1);
      if (typeof p.level === 'number') put('part_level', p.level * 127);
      if (typeof p.pan === 'number') put('part_pan', 64 + p.pan * 63);
      if (typeof p.transpose === 'number') put('part_coarse_tune', p.transpose);
      if (typeof p.fine === 'number') put('part_fine_tune', p.fine);
      for (const [from, to] of [['low', 'keyboard_range_lower'], ['high', 'keyboard_range_upper'], ['velLow', 'velocity_range_lower'], ['velHigh', 'velocity_range_upper']]) if (typeof p[from] === 'number') put(to, p[from]);
      r.mapped.push(name);
    });
    if (typeof c.tempo === 'number') { set(d, 'scene_tempo', Math.max(20, Math.min(250, Math.round(c.tempo)))); r.mapped.push('Tempo'); }
    if (used.length) r.approximated.push('Tones left to choose: another instrument\'s program numbers do not apply here');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    for (const [k, pre] of [['chorus', 'cho_'], ['reverb', 'rev_']]) if (c.effects?.[k]?.level > 0) { set(d, `${pre}switch`, 1); set(d, `${pre}level`, c.effects[k].level * 127); r.mapped.push(k === 'chorus' ? 'Chorus level' : 'Reverb level'); }
    if (c.effects?.delay?.level > 0) r.dropped.push('Delay');
    return { data: d, report: tidy(r) };
  },
};

// ------------------------------------------------------------------ pages
const TYPES = { note: 'Type names are those of other ZEN-Core instruments with the same type numbers. Not proven for the RD-88.' };
const cards = (...groups) => groups.map((group) => ({ group })), wide = (...groups) => groups.map((group) => ({ group, wide: true }));
const sceneObject = {
  ...live(SCENE, TEMP), key: 'scene', page: 'Scene', icon: '▦', label: 'Scene', cols: 3, autoLoad: true, init: sceneInit,
  sections: [{ key: 'common', label: 'Scene' }, ...ZONES.map((label, i) => ({ key: zoneKey(i), label })), ...ZONES.map((z, i) => ({ key: `mfx${i + 1}`, label: `MFX ${z}` })), { key: 'ifx', label: 'Insert effect' }, { key: 'fx', label: 'Chorus and reverb' }, { key: 'resonance', label: 'Resonance' }, ...ZONES.map((z, i) => ({ key: `out${i + 1}`, label: `MIDI ${z}` }))],
  layout: [
    ...cards('Scene', 'Key touch', 'Wheels', 'Pedals', 'Assignable knobs', 'Control sources', 'Voice reserve', 'Tone', 'Tone color', 'Keys', 'Playing', 'Tuning', 'Tone offsets', 'Controllers'), ...wide(...ZONES.map((z) => `Equalizer ${z}`)), ...cards('Scale tuning', 'MIDI in'),
    ...wide(...ZONES.map((z) => `MFX ${z}`), 'Insert effect'), ...cards('Chorus', 'Reverb', 'String resonance', 'Input filter', 'Damping', 'Zone out', 'Sent values', 'Sent controllers'),
  ],
  groupInfo: {
    ...Object.fromEntries(ZONES.map((z, i) => [`Equalizer ${z}`, { eq: eqGraph(`${zoneKey(i)}_`, ['low', 'mid', 'high']) }])), ...Object.fromEntries([...ZONES.map((z) => `MFX ${z}`), 'Insert effect', 'Chorus', 'Reverb'].map((g) => [g, TYPES])),
    Tone: { note: 'The inside of a tone cannot be read over MIDI: edit it on the unit.' }, 'Zone out': { note: 'What this zone sends to an external instrument.' }, 'Sent values': { note: 'Sent when the scene is selected. OFF: not sent.' },
  },
  name: nameOf, setName: (d, s) => setName(d, s),
  nameField: { length: NAME_LENGTH, help: 'Printable ASCII', get: nameOf, set: (d, s) => { setName(d, s); return d; }, send: (d, ctx) => [Z.nameMessage(ctx.deviceId, TEMP, d)] },
  sendAll: { label: `Send to the ${N}`, title: 'Write the whole scene into the one being played', memory: false, build: (d, ctx) => writeObject(Z, ctx.deviceId, SCENE, TEMP, d) },
  fromSyx: (msgs) => { const r = Z.fromSyx({ ...SCENE, init: sceneInit }, msgs, (a) => sceneOf(a)?.base ?? null); return r?.complete ? r.data : null; },
  toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
  note: `The scene being played. To keep it, write it on the ${N} or store it here in a user scene.`,
  multi: {
    page: 'MIDI channels', label: 'Zones', count: 3, section: zoneKey, partLabel: (i) => ZONES[i],
    columns: [{ label: 'On', params: ['Zone'], role: 'on' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' }, { label: 'Tone', params: ['Tone bank', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }],
    note: 'The channels belong to the scene. Program changes on the control channel (System page) choose a scene.',
  },
  slots: {
    label: 'Scenes', banks: [[0, 'Scenes']], count: () => SCENES, slotLabel: (b, i) => num(i + 1, 3), needs: 'sysex', name: nameOf,
    recall: (b, i, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(SETUP), [SCENE_BANK, i >> 7, i & 127]),
    fetch: (api, b, i) => read(api, SCENE, sceneAddr(i)), fetchName: async (api, b, i) => nameOf(await read(api, COMMON, sceneAddr(i))),
    store: (b, i, ctx, d) => writeObject(Z, ctx.deviceId, SCENE, sceneAddr(i), d),
    storeQuestion: (b, i, ctx, d) => { const old = String(ctx?.names?.scene?.get?.(`${b}:${i}`) ?? '').trim(); return `Store "${nameOf(d)}" as ${sceneText(i)}?${old ? ` It holds "${old}".` : ''} Storing over MIDI is not proven on an ${N}: read the scene back afterwards. Do not switch the unit off while it writes.`; },
    note: () => 'Play calls the scene up. Edit reads it into the editor without playing it.',
  },
};
const systemObject = {
  ...live(SYSTEM, 0), key: 'system', page: 'System', icon: '⚙', label: 'System', cols: 3, init: SYSTEM.init, mainlib: false,
  sections: [{ key: 'system', label: 'System' }, { key: 'control', label: 'Keyboard and controls' }, { key: 'fx', label: 'Chorus and reverb' }, { key: 'master', label: 'Master' }, { key: 'input', label: 'Audio input' }],
  layout: [...cards('Tuning', 'Tempo', 'MIDI', 'Control sources', 'Scale tuning', 'MIDI out', 'Key touch', 'Wheels', 'Pedals', 'Assignable knobs', 'Chorus', 'Reverb'), ...wide('Master equalizer'), ...cards('Master compressor', 'Compressor: low band', 'Compressor: mid band', 'Compressor: high band'), ...wide('Input equalizer'), ...cards('Input reverb')],
  groupInfo: {
    'Master equalizer': { eq: eqGraph('meq_', ['low', 'mid1', 'mid2', 'mid3', 'high']) }, 'Input equalizer': { eq: eqGraph('ineq_', ['low', 'mid1', 'mid2', 'mid3', 'high']) },
    Chorus: { note: `Used by scenes with Chorus from: SYS. ${TYPES.note}` }, Reverb: { note: `Used by scenes with Reverb from: SYS. ${TYPES.note}` }, 'Input reverb': TYPES,
  },
  sendAll: { label: `Send to the ${N}`, question: () => `Replace the system settings of the ${N}?`, build: (d, ctx) => writeObject(Z, ctx.deviceId, SYSTEM, 0, d) },
  fromSyx: (msgs) => { const r = Z.fromSyx(SYSTEM, msgs, (a) => (a < TEMP ? 0 : null)); return r?.complete ? r.data : null; },
  note: `The settings that all scenes share. Whether the ${N} keeps changes made over MIDI after power-off is not documented.`,
};

// ------------------------------------------------------------------ complete dump: the system, the scene that plays, 400 scenes
const AREAS = [{ label: 'System', base: 0, L: SYSTEM, object: 'system' }, { label: 'Scene being played', base: TEMP, L: SCENE, object: 'scene' }, ...range(SCENES, (i) => ({ label: sceneText(i), base: sceneAddr(i), L: SCENE, object: 'scene', entry: 'Scenes', group: 'Scenes' }))];
const areaOf = (a) => { const s = sceneOf(a); return s ? AREAS[s.i === null ? 1 : 2 + s.i] : a < TEMP ? AREAS[0] : null; };
const inside = (s, raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok) return null; const a = addrToInt(p.addr) - s.base, b = a >= 0 && s.L.blocks.find((x) => a >= x.addr && a + p.data.length <= x.addr + x.size); return b ? [b.off + a - b.addr, p.data.length] : null; };
const covered = (s, got) => { const seen = new Map(); for (const m of got) { const x = inside(s, m); if (x) seen.set(x[0], Math.max(x[1], seen.get(x[0]) ?? 0)); } return [...seen.values()].reduce((a, n) => a + n, 0); };
const asks = (s, dev) => s.L.requests.map(([a, size]) => rq1(MODEL, dev, intToAddr(s.base + a), size));
const requests = AREAS.map((s) => ({ label: s.label, seconds: 1, ...(s.entry ? { entry: s.entry, group: s.group } : {}), bytes: (ctx) => asks(s, ctx.deviceId), accept: (raw) => !!inside(s, raw), expect: (got) => covered(s, got) >= s.L.size, timeout: 4000, quiet: 1000, retry: 2 }));
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
const hex = (a) => intToAddr(a).map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) { const p = parseDt1(m, MODEL), s = p?.ok && areaOf(addrToInt(p.addr)); if (s) items.set(s, [...(items.get(s) ?? []), m]); }
  return [...items].map(([s, list]) => {
    const o = s.object === 'scene' ? sceneObject : systemObject, data = o.fromSyx(list);
    return data ? { key: s.label, object: s.object, label: s.label, name: o.name ? o.name(data) : '', data, msgs: list } : { key: s.label, object: null, label: `${s.label} (incomplete)`, name: '', msgs: list };
  });
}
function describe(raw) {
  if (!isOwn(raw)) return null;
  const p = parseDt1(raw, MODEL), name = (a) => areaOf(a)?.label ?? (a === SETUP ? 'Choose a scene' : 'Other data');
  if (p) { const a = addrToInt(p.addr); return `${N} DT1 ${hex(a)} (${p.data.length} bytes): ${name(a)}${p.ok ? '' : ', checksum error'}`; }
  if (raw[7] === 0x11 && raw.length === 18) { const b = Array.from(raw.slice(8, 16)), a = addrToInt(b.slice(0, 4)); return `${N} RQ1 ${hex(a)} size ${addrToInt(b.slice(4))}: ${name(a)}`; }
  return null;
}

/** The memory as the address map prints it. Every scene is our own start with a number. */
function simulate() {
  const S = zencoreSim(Z, { identity: IDENTITY }), { mem } = S.state, demo = sceneInit();
  S.addObject(SYSTEM, 0, SYSTEM.init()); S.add(SETUP, [SCENE_BANK, 0, 0]);
  setName(demo, 'Demo Scene'); demo.set(toneBytes(GROUPS[8], 0), TONES[0].off); S.addObject(SCENE, TEMP, demo);
  const ensure = (a) => { const s = sceneOf(a); if (s?.i != null && !mem.has(s.base)) { const d = Uint8Array.from(demo); setName(d, `User Scene ${s.i + 1}`); S.addObject(SCENE, s.base, d); } };
  const play = (i) => { if (i >= SCENES) return; ensure(sceneAddr(i)); for (const b of SCENE.blocks) mem.set(TEMP + b.addr, Uint8Array.from(mem.get(sceneAddr(i) + b.addr))); };
  return { state: S.state, handle: (m) => {
    if (m[0] !== 0xf0) return [0xb0, 0xc0].includes(m[0] & 0xf0) ? [] : null;
    const op = isOwn(m) ? m[7] : 0, a = op ? addrToInt(Array.from(m.slice(8, 12))) : null;
    if (op) ensure(a);
    const out = S.handle(m);
    if (op === 0x12 && a === SETUP) { const [b, l, p] = mem.get(SETUP); if (b === SCENE_BANK) play(l * 128 + p); }
    return out;
  } };
}

export const _test = { Z, MODEL, SCENE, SYSTEM, TONES, GROUPS, LOOK, AREAS, requests, TEMP, SETUP, sceneAddr, sceneOf, get, set, TR, RD88 };
export default {
  identity: { family: IDENTITY.slice(6, 8), model: IDENTITY.slice(8, 10) }, sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 20, defaultChannel: 0,
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM: MIDI: MIDI RX', need: 'everything this editor reads and sends.', required: true },
    { name: 'Rx PC, Rx Bank', value: 'ON', where: 'SYSTEM: MIDI: MIDI RX', need: 'program changes that select scenes and tones.' },
  ],
  coverage: 'Edits the scene that plays: three zones, equalizers, effects, resonance and MIDI zones, and the system settings. Reads and stores all 400 scenes. Built from Roland\'s MIDI document alone: the operating system is encrypted. Not checked on hardware. The inside of a tone has no address.',
  midiNotes: [
    'Bank select 85 with 0 to 3 and a program change on the control channel select a scene.', 'On the channel of a zone, bank select and program change select its tone.',
    'Tones of the banks SN PR-A, SN PR-B, RD-88 and EXZ001 show as numbers: their names are only in the Sound List.', 'Effect type names and most tone names come from other ZEN-Core instruments with the same numbers. They are not proven for the RD-88.',
  ],
  speedTest: { only: true, read: { dump: 'scene' } }, // requests only
  describe, recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn, isRequest: (raw) => isOwn(raw) && raw[7] === 0x11,
  simulate, requests, fullDump: requests.map((r) => r.label), libraryItems,
  objects: [sceneObject, systemObject],
};
