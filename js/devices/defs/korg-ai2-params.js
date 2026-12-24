// Korg X5 family: every parameter of programs, combinations, the multi, drum kits and global settings, with the unit's own
// change numbers (`no`: message 41; `item`: message 53) and display texts.

import { programList } from '../generic/program-list.js';
import { charRange } from '../generic/namefield.js';
import { noteName } from '../../core/music.js';
import { SIZE, text } from './korg-ai2-codec.js';
import * as F from './korg-ai2-fx.js';
import { MULTISOUNDS, DRUM_SOUNDS, G_PROGRAMS, EFFECTS } from './korg-ai2-data.js';

export const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const named = (...t) => t.map((x, i) => [i, x]);
export const signed = (v) => (v > 0 ? `+${v}` : String(v));
export const three = (v) => String(v).padStart(3, '0');

export const PROGRAM_FX = 135;
export const COMBI_FX = 11;
export const OSC2 = 47; // oscillator 2's bytes after oscillator 1's
export const OSC2_NO = 67; // and its change numbers
/** Values of a part's program after OFF; pans of three parts of the demo unit. */
export const PROGRAMS = 236;
export const DEMO_PAN = [10, 15, 20];
/** Timbres and tracks: 12 bytes each. */
export const LAYOUT = {
  combi: { at: 40, parts: 8, name: 'Timbre', fx: COMBI_FX, fxNo: 136, step: 8 },
  multi: { at: 29, parts: 16, name: 'Track', fx: 0, fxNo: 144, step: 16 },
};
export const partAt = (L, t) => L.at + 12 * t;
export const BEND_AT = 221;

// ------------------------------------------------------------------ value names
export const panText = (v) => (v < 0 ? 'OFF' : v === 15 ? 'CNT' : v < 15 ? `A${15 - v}` : v === 31 ? 'PRG' : `B${v - 15}`);
const PAN = list(32, (i) => [i - 1, panText(i - 1)]);
const PART_PAN = list(33, (i) => [i - 1, panText(i - 1)]);
const SEND = list(11, (i) => [i, i === 10 ? 'PRG' : String(i)]);
export const OFF_ON = named('OFF', 'ON');
export const DIS_ENA = named('DIS', 'ENA');
const WAVES = named('TRI', 'SAW\u2191', 'SAW\u2193', 'SQR1', 'RAND', 'SQR2');
const TRACK_MODE = named('OFF', 'LOW', 'HIGH', 'ALL');
export const SCALES = ['Equal Temp', 'Equal Temp2', 'Pure Major', 'Pure Minor', 'Arabic', 'Pythagorean', 'Werkmeister', 'Kirnberger', 'Slendro', 'Pelog', 'User Scale'];
export const NOTES12 = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const gLabel = (n) => `G${String(n + 1).padStart(2, '0')}`;
export const aLabel = (n) => `A${String(n).padStart(2, '0')}`;
/** A part's program: 0 OFF, 1-100 bank A, 101-236 bank G (the unit's own numbers). */
export const partProgram = (v) => (!v ? 'OFF' : v <= 100 ? aLabel(v - 1) : `${gLabel(v - 101)} ${G_PROGRAMS[v - 101]}`);

/** What a unit can play: the first `sounds` multisounds and `drums` drum sounds; names: multisounds it writes in another way. */
export const FULL = { sounds: 430, drums: 215 };
export const kitNames = named('Drum Kit 1', 'Drum Kit 2').concat(list(8, (i) => [8 + i, `ROM D.Kit${i + 1}`]));

/** Characters of a name: the display's. */
const chars = charRange(32, 125);
export const nameField = (more = {}) => ({
  length: 10, chars, help: '10 characters: letters, digits and signs', keys: list(10, (i) => `name${i + 1}`),
  get: (d) => text(d), set: (d, t) => { for (let i = 0; i < 10; i++) d[i] = t.charCodeAt(i) || 32; return d; }, ...more,
});
export const nameKeys = (section) => list(10, (i) => ({ key: `name${i + 1}`, label: `Name ${i + 1}`, group: 'Name', section, offset: i, min: 0, max: 255, hidden: true, name: true, generator: false }));
/** A byte no page of the unit shows, kept as it came. */
export const kept = (section, offset, more = {}) => ({ key: `kept${offset}${more.shift ?? ''}`, label: `Byte ${offset}`, group: 'Kept', section, offset, min: 0, max: more.bits ? 2 ** more.bits - 1 : 255, hidden: true, readOnly: true, generator: false, ...more });

export const u99 = (offset) => ({ offset, min: 0, max: 99 });
export const s99 = (offset) => ({ offset, min: -99, max: 99, signed: true, format: signed });
export const range = (offset, max) => ({ offset, min: -max, max, signed: true, format: signed });
const key = (offset) => ({ offset, min: 0, max: 127, format: noteName });

// ------------------------------------------------------------------ effects
const TYPES = EFFECTS.map((x, i) => [i, `${String(i).padStart(2, '0')} ${x}`]);
/** The effects at `at`, from change number `no` on; third: the unit has Paralel3 with its levels. */
/** third3: with Paralel3. The 03R/W has none, and (turned) in its effect 2 the plates and the spring keep EQ High before EQ Low. */
export function fxParams(at, no, third3 = true, turned = !third3) {
  const lead = third3 ? 11 : 7; // the numbers before effect 1's own
  const out = [];
  for (const e of [0, 1]) {
    const p = F.place(at, e);
    const group = `Effect ${e + 1}`;
    const own = { group, section: 'effects', fx: true };
    const first = no + lead + 2 + 9 * e; // the number of the first value of this effect
    const none = (d) => !d[p.type];
    out.push(
      { key: `fx${e + 1}type`, label: 'Type', ...own, offset: p.type, min: 0, max: 47, options: TYPES, relayout: true, no: no + e, whole: true, help: 'Symphonic Ens. and a second modulation effect do not go together: the list leaves out what does not fit', dynamic: (d) => ({ options: TYPES.filter(([t]) => t === d[p.type] || F.fits(t, d[at + 1 - e])) }), get: (d) => d[p.type], set: (d, v) => { if (d[p.type] !== v) F.setType(d, at, e, v); } },
      { key: `fx${e + 1}on`, label: 'Switch', ...own, offset: at + 8, shift: p.on, bits: 2, min: 0, max: 1, options: OFF_ON, no: no + 2 + e, get: (d) => ((d[at + 8] >> p.on) & 3 ? 1 : 0), set: (d, v) => { d[at + 8] = (d[at + 8] & ~(3 << p.on)) | (v ? 3 << p.on : 0); } },
      ...[0, 1].map((half) => ({
        key: `fx${e + 1}balance${half ? 2 : ''}`, label: half ? 'DRY:EFF 2' : 'DRY:EFF', ...own, offset: p.balance + half, min: 0, max: 100, format: F.balanceText, no: first + 7 + half,
        set: (d, v) => { d[p.balance + half] = v; if (!half && !F.halves(d[p.type])) d[p.balance + 1] = v; }, get: (d) => d[p.balance + half],
        dynamic: (d) => { const h = F.halves(d[p.type]); return none(d) || (half && !h?.[1]) ? { hidden: true } : h ? { label: `${h[half]} DRY:EFF` } : {}; },
      })),
      ...list(7, (i) => {
        const row = (d) => { const r = F.ROWS[d[p.type]]?.[i]; return r && turned && e && F.PLATES.includes(d[p.type]) && r.at > 14 ? { ...r, at: 31 - r.at } : r; };
        return {
          key: `fx${e + 1}v${i + 1}`, label: `Value ${i + 1}`, ...own, offset: p.rows + 9 + i, min: -99, max: 500, no: first + i, value: true,
          get: (d) => { const r = row(d); return r ? F.readRow(d, p.rows, r) : 0; }, set: (d, v) => { const r = row(d); if (r) F.writeRow(d, p.rows, r, Math.max(r.min, Math.min(r.max, v))); },
          dynamic: (d) => { const r = row(d); return r ? { label: r.label, min: r.min, max: r.max, format: r.format, options: r.options, signed: r.signed } : { hidden: true }; },
        };
      }),
      { key: `fx${e + 1}source`, label: 'Modulation Source', ...own, offset: p.source, min: 0, max: 6, options: named(...F.SOURCES), no: first - (e ? 0 : 2), dynamic: (d) => (none(d) ? { hidden: true } : {}) },
      { key: `fx${e + 1}intensity`, label: 'Modulation Intensity', ...own, ...range(p.intensity, 15), no: first - (e ? 0 : 1), dynamic: (d) => (none(d) ? { hidden: true } : {}) },
    );
  }
  const own = { group: 'Placement and outputs', section: 'effects', fx: true };
  const third = (d) => ((d[at + 8] >> 4) & 3) === 3;
  out.push(
    { key: 'fxplacement', label: 'Placement', ...own, help: third3 ? 'Outputs 3 and 4 have a pan each; in Paralel3 levels to left and right' : 'Outputs 3 and 4 have a pan each', offset: at + 8, shift: 4, bits: 2, min: 0, max: third3 ? 3 : 2, options: named(...F.PLACEMENTS.slice(0, third3 ? 4 : 3)), relayout: true, no: no + lead - 1, whole: true, get: (d) => (d[at + 8] >> 4) & 3, set: (d, v) => F.setPlacement(d, at, v) },
    ...[0, 1].map((o) => ({
      key: `fxout${o + 3}`, label: `Output ${o + 3} Pan`, ...own, offset: at + 6 + o, min: 0, max: 101, control: 'list', options: [0, ...list(101, (i) => 101 - i)].map((v) => [v, F.outPan(v)]), no: no + 4 + o,
      message: (v) => (v ? 102 - v : 0), dynamic: (d) => (third(d) ? { hidden: true } : {}),
    })),
    ...(third3 ? [0, 1, 2, 3] : []).map((k) => ({
      key: `fxlevel${k}`, label: `Output ${k < 2 ? 3 : 4} to ${k % 2 ? 'R' : 'L'}`, ...own, offset: at + 6 + (k >> 1), shift: k % 2 ? 0 : 4, bits: 4, min: 0, max: 9, no: no + 6 + k, dynamic: (d) => (third(d) ? {} : { hidden: true }),
    })),
    kept('effects', at + 8, { shift: 6, bits: 2 }),
  );
  // effect 2's numbers follow effect 1's eleven: source, intensity, seven values, two balances
  for (const p of out) {
    const m = /^fx2(source|intensity|balance2?|v(\d))$/.exec(p.key);
    if (m) p.no = no + lead + 11 + (m[1] === 'source' ? 0 : m[1] === 'intensity' ? 1 : m[2] ? 1 + Number(m[2]) : m[1] === 'balance' ? 9 : 10);
  }
  return out;
}
const FX_LAYOUT_NOTE = 'A new type starts from its own values.';
export const FX_GROUPS = { 'Effect 1': { note: FX_LAYOUT_NOTE }, 'Effect 2': { note: FX_LAYOUT_NOTE } };

// ------------------------------------------------------------------ program
export const isDrums = (d) => d[10] === 2;
/** A sound number as a list: the unit's own, and one it does not have when the data holds it. */
function soundOptions(V, d, at) {
  if (V.soundsFor) return V.soundsFor(d, at);
  const v = (d[at] | (d[at + 1] << 8)) & 0xffff;
  const have = V.soundOptions;
  return v < V.sounds ? have : [...have, [v, `${three(v)} ${MULTISOUNDS[v] ?? '?'} (not on this unit)`]];
}
const SWITCHES = [['AT', 'attack'], ['DT', 'decay'], ['ST', 'slope'], ['RT', 'release']];
const switches = (offset, no, group, by) => SWITCHES.map(([l, what], k) => ({
  label: `${l} Switch`, group, offset, no: no + k, min: -1, max: 1, options: [[-1, '-'], [0, '0'], [1, '+']], help: `${by}: how the EG time setting changes the ${what} time`,
  get: (d) => ((d[offset] >> k) & 1 ? ((d[offset] >> (k + 4)) & 1 ? -1 : 1) : 0), set: (d, v) => { d[offset] = (d[offset] & ~(0x11 << k)) | (v ? (v < 0 ? 0x11 : 1) << k : 0); },
}));

/** Where a unit keeps an oscillator: osc2, osc2No: the second's bytes and numbers after the first's; up: bytes from Color on, later than
 *  the X5's; less: change numbers from VDF on, lower than the X5's; pan: its options; sends: it has them; waves: of the MGs. */
const X5_FORM = { osc2: OSC2, osc2No: OSC2_NO, up: 0, less: 0, pan: PAN, sends: true, waves: WAVES, color: 'Color', fx: [PROGRAM_FX, 155, true], spare: [[41, 3, 4], [85, 2, 2], [85, 6, 2]], end: [134] };
function oscParams(o, V, G) {
  const b = o ? G.osc2 : 0;
  const c = b + G.up;
  const snd = o ? 15 : 12;
  const hidden = (d) => !!o && d[10] !== 1;
  const inKit = 'The drum kit sets this for each drum';
  const rows = [
    { label: 'Multisound', group: 'Oscillator', offset: snd, size: 2, littleEndian: true, no: 24, min: 0, max: 429, message: (v, d) => (isDrums(d) && !o && v > 7 ? v - 6 : v), received: (v, d) => (isDrums(d) && !o && v > 1 ? v + 6 : v), ...G.sound, dynamic: (d) => (isDrums(d) && !o ? { label: 'Drum Kit', options: G.kitsFor?.(d) ?? kitNames } : { options: soundOptions(V, d, snd) }) },
    { label: 'Level', group: 'Oscillator', no: 25, ...u99(65 + b) },
    { label: 'Octave', group: 'Oscillator', no: 26, offset: snd + 2, signed: true, min: -2, max: 1, options: [[-2, "32'"], [-1, "16'"], [0, "8'"], [1, "4'"]] },
    ...(o ? [{ label: 'Interval', group: 'Oscillator', no: 88, common: true, ...range(18, 12) }, { label: 'Detune', group: 'Oscillator', no: 89, common: true, ...range(19, 50) }, { label: 'Delay', group: 'Oscillator', no: 90, common: true, help: 'How long after oscillator 1 it starts', ...u99(20) }] : []),
    { label: 'Pitch EG Intensity', group: 'Oscillator', no: 27, ...s99(40 + b) },
    { label: 'Pan', group: 'Output', no: 28, offset: 86 + c, signed: true, min: G.pan[0][0], max: G.pan.at(-1)[0], options: G.pan, drums: inKit },
    ...(!G.sends ? [] : [{ label: 'Send C', group: 'Output', no: 29, offset: 82 + b, shift: 4, bits: 4, min: 0, max: 9, drums: inKit }, { label: 'Send D', group: 'Output', no: 30, offset: 82 + b, bits: 4, min: 0, max: 9, drums: inKit }]),
    { label: 'Waveform', group: 'Pitch MG', no: 78, offset: 41 + b, bits: 3, min: 0, max: G.waves.length - 1, options: G.waves }, { label: 'Frequency', group: 'Pitch MG', no: 79, ...u99(42 + b) }, { label: 'Intensity', group: 'Pitch MG', no: 80, ...u99(45 + b) },
    { label: 'Delay', group: 'Pitch MG', no: 81, ...u99(43 + b) }, { label: 'Fade In', group: 'Pitch MG', no: 82, ...u99(44 + b) }, { label: 'Key Sync', group: 'Pitch MG', no: 83, offset: 41 + b, shift: 7, bits: 1, options: OFF_ON },
    { label: 'Frequency by Keyboard', group: 'Pitch MG', no: 84, ...s99(46 + b) }, { label: 'Frequency by Aftertouch + Joystick', group: 'Pitch MG', no: 85, offset: 49 + b, min: 0, max: 9 },
    { label: 'Intensity by Aftertouch', group: 'Pitch MG', no: 86, ...u99(47 + b) }, { label: 'Intensity by Joystick Up', group: 'Pitch MG', no: 87, ...u99(48 + b) },
    { label: 'Cutoff', group: 'VDF', no: 31, ...u99(50 + b) }, { label: 'EG Intensity', group: 'VDF', no: 32, ...u99(53 + b) }, { label: `${G.color} Intensity`, group: 'VDF', no: 33, ...u99(83 + c) }, { label: `${G.color} by Velocity`, group: 'VDF', no: 34, ...s99(84 + c) },
    { label: 'Attack Time', group: 'VDF EG', no: 35, ...u99(57 + b) }, { label: 'Attack Level', group: 'VDF EG', no: 36, ...s99(58 + b) }, { label: 'Decay Time', group: 'VDF EG', no: 37, ...u99(59 + b) }, { label: 'Break Point', group: 'VDF EG', no: 38, ...s99(60 + b) },
    { label: 'Slope Time', group: 'VDF EG', no: 39, ...u99(61 + b) }, { label: 'Sustain Level', group: 'VDF EG', no: 40, ...s99(62 + b) }, { label: 'Release Time', group: 'VDF EG', no: 41, ...u99(63 + b) }, { label: 'Release Level', group: 'VDF EG', no: 42, ...s99(64 + b) },
    { label: 'EG Intensity', group: 'VDF by velocity', no: 43, ...s99(56 + b) }, { label: 'EG Time', group: 'VDF by velocity', no: 44, ...u99(55 + b) }, ...switches(79 + b, 45, 'VDF by velocity', 'Velocity'),
    { label: 'Key', group: 'VDF by keyboard', no: 49, ...key(51 + b) }, { label: 'Mode', group: 'VDF by keyboard', no: 50, offset: 85 + c, bits: 2, options: TRACK_MODE, help: 'Which keys, from the key set here, change the filter' },
    { label: 'Intensity', group: 'VDF by keyboard', no: 51, ...s99(52 + b) }, { label: 'EG Time', group: 'VDF by keyboard', no: 52, ...u99(54 + b) }, ...switches(78 + b, 53, 'VDF by keyboard', 'Keyboard'),
    ...[['Attack Time', 71], ['Attack Level', 72], ['Decay Time', 73], ['Break Point', 74], ['Slope Time', 75], ['Sustain Level', 76], ['Release Time', 77]].map(([label, at], i) => ({ label, group: 'VDA EG', no: 57 + i, ...u99(at + b) })),
    { label: 'Amplitude', group: 'VDA by velocity', no: 64, ...s99(68 + b) }, { label: 'EG Time', group: 'VDA by velocity', no: 65, ...u99(70 + b) }, ...switches(81 + b, 66, 'VDA by velocity', 'Velocity'),
    { label: 'Key', group: 'VDA by keyboard', no: 70, ...key(66 + b) }, { label: 'Mode', group: 'VDA by keyboard', no: 71, offset: 85 + c, shift: 4, bits: 2, options: TRACK_MODE, help: 'Which keys, from the key set here, change the level' },
    { label: 'Amplitude', group: 'VDA by keyboard', no: 72, ...s99(67 + b) }, { label: 'EG Time', group: 'VDA by keyboard', no: 73, ...u99(69 + b) }, ...switches(80 + b, 74, 'VDA by keyboard', 'Keyboard'),
  ];
  const number = (n) => (n > 30 ? n - G.less : n);
  return rows.map(({ common, drums, ...p }, i) => ({
    key: `o${o + 1}p${i}`, section: `osc${o + 1}`, ...p, no: number(p.no) + (common || !o ? 0 : G.osc2No),
    dynamic: (d, ctx) => (hidden(d) ? { hidden: true } : drums && isDrums(d) ? { hidden: true } : p.dynamic?.(d, ctx) ?? {}),
  }));
}
const common = (G) => [
  { key: 'mode', label: 'OSC Mode', group: 'Oscillators', no: 0, whole: true, relayout: true, offset: 10, min: 0, max: 2, options: named('SINGLE', 'DOUBLE', 'DRUMS'), get: (d) => d[10],
    set: (d, v) => { if (v === 2 && d[10] !== 2) d[12] = d[13] = 0; d[10] = v; } }, // the unit goes to Drum Kit 1 too
  { key: 'assign', label: 'Assign', group: 'Oscillators', no: 1, offset: 11, bits: 1, options: named('POLY', 'MONO') }, { key: 'hold', label: 'Hold', group: 'Oscillators', no: 2, offset: 11, shift: 1, bits: 1, options: OFF_ON },
  ...[['Start Level', s99], ['Attack Time', u99], ['Attack Level', s99], ['Decay Time', u99], ['Release Time', u99], ['Release Level', s99]].map(([label, f], i) => ({ key: `peg${i}`, label, group: 'Pitch EG', no: 3 + i, ...f(21 + i) })),
  { key: 'pegvel', label: 'Level by Velocity', group: 'Pitch EG', no: 9, ...s99(28) }, { key: 'pegtime', label: 'Time by Velocity', group: 'Pitch EG', no: 10, ...s99(27) },
  { key: 'fmgwave', label: 'Waveform', group: 'VDF MG', no: 11, offset: 29, bits: 3, min: 0, max: G.waves.length - 1, options: G.waves }, { key: 'fmgfreq', label: 'Frequency', group: 'VDF MG', no: 12, ...u99(30) }, { key: 'fmgint', label: 'Intensity', group: 'VDF MG', no: 13, ...u99(32) },
  { key: 'fmgdelay', label: 'Delay', group: 'VDF MG', no: 14, ...u99(31) }, { key: 'fmgosc', label: 'Oscillator', group: 'VDF MG', no: 15, offset: 29, shift: 5, bits: 2, options: named('OFF', 'OSC1', 'OSC2', 'BOTH') }, { key: 'fmgsync', label: 'Key Sync', group: 'VDF MG', no: 16, offset: 29, shift: 7, bits: 1, options: OFF_ON },
  { key: 'aftbend', label: 'Pitch Bend', group: 'Aftertouch', no: 17, ...range(33, 12) }, { key: 'aftfc', label: 'VDF Cutoff', group: 'Aftertouch', no: 18, ...s99(34) }, { key: 'aftmg', label: 'VDF MG Intensity', group: 'Aftertouch', no: 19, ...u99(35) }, { key: 'aftamp', label: 'Amplitude', group: 'Aftertouch', no: 20, ...s99(36) },
  { key: 'joymg', label: 'Down: VDF MG Intensity', group: 'Joystick', no: 21, ...u99(39) }, { key: 'joybend', label: 'Left/Right: Pitch Bend', group: 'Joystick', no: 22, ...range(37, 12) }, { key: 'joyfc', label: 'Left/Right: VDF Cutoff', group: 'Joystick', no: 23, ...s99(38) },
].map((p) => ({ section: 'common', ...p }));

export const PROGRAM_SECTIONS = [{ key: 'common', label: 'Common' }, { key: 'osc1', label: 'OSC 1' }, { key: 'osc2', label: 'OSC 2' }, { key: 'effects', label: 'Effects' }];
const spareBits = (G, section, b) => G.spare.map(([at, shift, bits]) => kept(section, at + b, bits ? { shift, bits } : {}));
export function programParams(V, form = {}) {
  const G = { ...X5_FORM, ...form };
  return [
    ...nameKeys('common'), ...common(G), kept('common', 11, { shift: 2, bits: 6 }), kept('common', 29, { shift: 3, bits: 2 }), ...oscParams(0, V, G), ...spareBits(G, 'osc1', 0), ...oscParams(1, V, G), ...spareBits(G, 'osc2', G.osc2),
    ...G.end.map((at) => kept('common', at)), ...fxParams(...G.fx),
  ];
}
/** Envelope graphs of a program's cards, for its keys. */
export function programGroups(params) {
  const at = (section, group, label) => params.find((p) => p.section === section && p.group === group && p.label === label).key;
  const eg = (group, bipolar) => (ps) => {
    const section = ps[0]?.section;
    if (!section) return false;
    const k = (l) => at(section, group, l);
    return { times: ['Attack Time', 'Decay Time', 'Slope Time', 'Release Time'].map(k), levels: [k('Attack Level'), k('Break Point'), k('Sustain Level'), bipolar ? k('Release Level') : 0], start: 0, sustain: 2, ...(bipolar ? { bipolar } : {}) };
  };
  return {
    'Pitch EG': { envelope: { times: ['peg1', 'peg3', 'peg4'], levels: ['peg2', 0, 'peg5'], start: 'peg0', sustain: 1, bipolar: true } }, 'VDF EG': { envelope: eg('VDF EG', true) }, 'VDA EG': { envelope: eg('VDA EG', false) }, ...FX_GROUPS,
  };
}

// ------------------------------------------------------------------ combinations and the multi
/** [label, group, byte, number / parts or null (no change number), kind] */
function partRows(kind) {
  const multi = kind === 'multi';
  const no = multi ? { level: 1, pan: 2, sendC: 3, sendD: 4, transpose: 5, detune: 6, program: 8 } : { level: 1, channel: 2, top: 3, bottom: 4, velTop: 5, velBottom: 6, transpose: 7, detune: 8, program: 9, damper: 10, after: 11, control: 12, pan: 13, sendC: 14, sendD: 15 };
  return [
    ['Channel', 'Part', { off: 11, bits: 4, options: list(16, (i) => [i, `Ch ${i + 1}`]) }, no.channel],
    ['Level', 'Part', { off: 1, min: 0, max: 127 }, no.level],
    ['Pan', 'Part', { off: 4, signed: true, min: -1, max: 31, options: PART_PAN }, no.pan],
    ['Send C', 'Part', { off: 5, shift: 4, bits: 4, options: SEND }, no.sendC], ['Send D', 'Part', { off: 5, bits: 4, options: SEND }, no.sendD],
    ['Transpose', 'Pitch', { off: 2, signed: true, min: -24, max: 24, format: signed }, no.transpose], ['Detune', 'Pitch', { off: 3, signed: true, min: -50, max: 50, format: signed }, no.detune],
    ['Key Bottom', 'Key and velocity', { off: 7, min: 0, max: 127, format: noteName, pair: [6, 1] }, no.bottom], ['Key Top', 'Key and velocity', { off: 6, min: 0, max: 127, format: noteName, pair: [7, -1] }, no.top],
    ['Velocity Bottom', 'Key and velocity', { off: 9, min: 1, max: 127, pair: [8, 1] }, no.velBottom], ['Velocity Top', 'Key and velocity', { off: 8, min: 1, max: 127, pair: [9, -1] }, no.velTop],
    ['Program Change', 'MIDI filter', { off: 10, bits: 1, options: DIS_ENA }, no.program], ['Damper', 'MIDI filter', { off: 10, shift: 1, bits: 1, options: DIS_ENA }, no.damper],
    ['Aftertouch', 'MIDI filter', { off: 10, shift: 2, bits: 1, options: DIS_ENA }, no.after], ['Control Change', 'MIDI filter', { off: 10, shift: 3, bits: 1, options: DIS_ENA }, no.control],
  ];
}
const programsOf = programList({ object: 'program', values: list(237, (v) => v), label: partProgram, slot: (v) => (v >= 1 && v <= 100 ? [0, v - 1] : null) });
export const readProgram = (d, a) => ((d[a + 11] & 0x10) ? 0 : 1 + ((d[a + 10] & 0x80) ? 100 : 0) + d[a]);
export function writeProgram(d, a, v) {
  d[a] = !v ? 0 : v > 100 ? v - 101 : v - 1;
  d[a + 10] = (d[a + 10] & 0x3f) | (v > 100 ? 0x80 : 0);
  d[a + 11] = (d[a + 11] & ~0x10) | (v ? 0 : 0x10);
}
function partParams(kind) {
  const L = LAYOUT[kind];
  const rows = partRows(kind);
  return list(L.parts, (t) => {
    const a = partAt(L, t);
    const section = `t${t}`;
    return [
      { key: `t${t}program`, label: 'Program', group: 'Part', section, part: t, offset: a, min: 0, max: 236, no: t, relayout: true, generator: false, ...programsOf, get: (d) => readProgram(d, a), set: (d, v) => writeProgram(d, a, v) },
      ...rows.map(([label, group, { off, pair, ...how }, block], i) => ({
        key: `t${t}p${i}`, label, group, section, part: t, offset: a + off, ...how, ...(block === undefined ? {} : { no: block * L.step + t }),
        // the unit moves the other end along when they would cross
        ...(pair ? { get: (d) => d[a + off], set: (d, v) => { d[a + off] = v; if ((d[a + pair[0]] - v) * pair[1] < 0) d[a + pair[0]] = v; } } : {}),
      })),
      ...(kind === 'multi' ? [{ key: `t${t}bend`, label: 'Bend Range', group: 'Pitch', section, part: t, no: 7 * L.step + t, ...range(BEND_AT + t, 12) }] : []),
      kept(section, a + 10, { shift: 4, bits: 2 }), kept(section, a + 11, { shift: 5, bits: 3 }),
    ];
  }).flat();
}
export const partSections = (L) => [{ key: 'parts', label: 'MIDI channels' }, ...list(L.parts, (t) => ({ key: `t${t}`, label: `${L.name} ${t + 1}` })), { key: 'effects', label: 'Effects' }];
export const COMBI_PARAMS = [...nameKeys('t0'), kept('t0', 10), ...partParams('combi'), ...fxParams(COMBI_FX, 136)];
export const MULTI_PARAMS = [...partParams('multi'), ...fxParams(0, 144)];

// ------------------------------------------------------------------ drum kits
export const KIT_COUNT = 60;
export const KIT_KEYS = [12, 115];
export const kitAt = (i) => 7 * i;
export const ASSIGNS = ['---', 'EX1', 'EX2', 'EX3', 'EX4', 'EX5', 'EX6', 'SLF'];
/** [label, item of message 53, place, help]; a pan of OFF is 31 in the record and -1 in the message. */
const KIT_ROWS = [
  ['Drum Sound', 1, { off: 0, min: 0, max: 215 }], ['Key', 2, { off: 1, min: 12, max: 115 }, 'Each key plays one drum'],
  ['Tune', 3, { off: 3, signed: true, min: -120, max: 120, format: signed }], ['Level', 4, { off: 4, signed: true, min: -99, max: 99, format: signed }], ['Decay', 5, { off: 5, signed: true, min: -99, max: 99, format: signed }],
  ['Pan', 6, { off: 2, bits: 5, options: list(32, (i) => [i, i === 31 ? 'OFF' : panText(i)]), message: (v) => (v === 31 ? -1 : v) }], ['Assign', 7, { off: 2, shift: 5, bits: 3, options: named(...ASSIGNS) }, 'EX1-EX6: drums of one group cut each other off; SLF: a drum cuts itself off'],
  ['Send C', 8, { off: 6, shift: 4, bits: 4, min: 0, max: 9 }], ['Send D', 9, { off: 6, bits: 4, min: 0, max: 9 }],
];
export const KIT_COLUMNS = KIT_ROWS.map(([label, , , help]) => ({ key: label, label, ...(label === 'Drum Sound' ? { dims: true } : {}), ...(help ? { help } : {}) }));
export const drumName = (v) => (v ? DRUM_SOUNDS[v - 1] ?? '?' : 'No Assign');
function kitParams(V) {
  const have = [[0, 'No Assign'], ...list(V.drums, (i) => [i + 1, `${three(i)} ${DRUM_SOUNDS[i]}`])];
  return list(KIT_COUNT, (i) => KIT_ROWS.map(([label, item, { off, ...how }]) => ({
    key: `k${i}i${item}`, label, group: `#${String(i).padStart(2, '0')}`, section: 'keys', index: i, item, column: label, offset: kitAt(i) + off, ...how,
    ...(item === 1 ? { options: have, relayout: true, dynamic: (d) => (d[kitAt(i)] > V.drums ? { options: [...have, [d[kitAt(i)], `${three(d[kitAt(i)] - 1)} ${drumName(d[kitAt(i)])} (not on this unit)`]] } : {}) } : {}),
    // a key that another drum has is not offered, as on the unit
    ...(item === 2 ? { control: 'list', relayout: true, options: keyOptions(null, i), dynamic: (d) => ({ options: keyOptions(d, i) }) } : {}),
  }))).flat();
}
function keyOptions(d, i) {
  const taken = new Set(d ? list(KIT_COUNT, (k) => (k === i ? -1 : d[kitAt(k) + 1])) : []);
  return list(KIT_KEYS[1] - KIT_KEYS[0] + 1, (k) => KIT_KEYS[0] + k).filter((k) => !taken.has(k)).map((k) => [k, noteName(k)]);
}

// ------------------------------------------------------------------ global
export const tuneText = (v) => `${signed(v)} [${(440 * 2 ** (v / 1200)).toFixed(2)} Hz]`;
export const GLOBAL_PARAMS = [
  { key: 'tune', label: 'Master Tune', group: 'Pitch', offset: 0, min: -50, max: 50, signed: true, format: tuneText }, { key: 'transpose', label: 'Transpose', group: 'Pitch', ...range(1, 12) },
  ...[2, 3, 4].map((o) => kept('global', o)),
  { key: 'velcurve', label: 'Velocity Curve', group: 'Curves', offset: 19, options: list(8, (i) => [i, String(i + 1)]) }, { key: 'aftcurve', label: 'Aftertouch Curve', group: 'Curves', offset: 20, options: list(8, (i) => [i, String(i + 1)]) },
  { key: 'scale', label: 'Scale Type', group: 'Scale', offset: 5, options: named(...SCALES) }, { key: 'scalekey', label: 'Scale Key', group: 'Scale', offset: 6, options: named(...NOTES12) },
  { key: 'subscale', label: 'Sub Scale Type', group: 'Scale', offset: 21, options: named(...SCALES), help: 'Played while MIDI controller 4 is at 64-127' }, { key: 'subkey', label: 'Sub Scale Key', group: 'Scale', offset: 22, options: named(...NOTES12) },
  ...NOTES12.map((n, i) => ({ key: `user${i}`, label: n, group: 'User Scale', ...s99(7 + i) })),
  ...[23, 24, 25, 26, 27].map((o) => kept('global', o)),
].map((p) => ({ section: 'global', ...p }));
export const GLOBAL_SECTIONS = [{ key: 'global', label: 'Global' }];

/** The multi of a unit that takes its tracks as single changes only: what has no change number is fixed, and track n plays channel n. */
const CHANGED_MULTI = MULTI_PARAMS.map((p) => (p.part === undefined || p.no !== undefined ? p : p.label === 'Channel' ? { ...p, readOnly: true, generator: false, help: 'Fixed: each track plays the channel of its number' } : { ...p, hidden: true, readOnly: true, generator: false }));

/** The parameters of a unit with these sounds; tracks: it gives and takes the tracks of its multi whole. */
export function series(have = FULL, tracks = true) {
  const V = { ...have, soundOptions: list(have.sounds, (i) => [i, `${three(i)} ${have.names?.[i] ?? MULTISOUNDS[i]}`]) };
  return { V, tracks, PROGRAM_PARAMS: programParams(V), COMBI_PARAMS, MULTI_PARAMS: tracks ? MULTI_PARAMS : CHANGED_MULTI, KIT_PARAMS: kitParams(V), GLOBAL_PARAMS };
}
export { SIZE };
