// Alesis Strike: the values of a kit and of the trigger setup, each with the place, range and text the unit's own pages use
// (OS 1.50, its routines run one by one: tools/alesis/emu/check_strike.mjs). The effects, their start values and the frequency
// and gate time texts are the DM10's, compared with this OS.
import * as DM from './alesis-dm10-data.js';
import * as D from './alesis-strike-data.js';
import * as F from './alesis-strike-files.js';

const { AT } = F;
export const pp2 = (v) => (v < 0 ? String(v) : String(v).padStart(2, '0'));
const s8 = (b) => (b << 24) >> 24;
const range = (min, max, unit = '') => ({ min, max, ...(unit ? { format: (v) => `${pp2(v)}${unit}` } : { format: pp2 }) });
const n99 = range(0, 99), o = (texts, from = 0) => ({ options: texts.map((t, i) => [i + from, t]) });
const h = (spec, help) => ({ ...spec, help });
const swing = { min: -12, max: 12, format: (v) => (v > 0 ? `+${v}` : String(v)) };
const pan = { min: -50, max: 50, format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${pp2(Math.abs(v))}` : 'MID') };
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${String(n).padStart(3, '0')} ${NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
const NOTES = Array.from({ length: 128 }, (_, n) => [n, noteText(n)]);

// ---------------------------------------------------------------- the instruments
export const NONE = -1;
const PATHS = D.FOLDERS.flatMap(([f, names]) => names.map((n) => `${f}/${n}`)), INDEX = new Map(PATHS.map((p, i) => [p.toLowerCase(), i]));
export const FACTORY = PATHS.length;
export const pathOf = (i) => PATHS[i] ?? '';
export const folderOf = (path) => path.split('/').slice(0, -1).join('/') || 'No folder';
let folders = null;
/** The number of an instrument in the lists; one the lists do not have yet (the user's own) is added. */
export function indexOf(path) {
  if (!path) return NONE;
  const k = path.toLowerCase(); let i = INDEX.get(k);
  if (i === undefined) { i = PATHS.push(path) - 1; INDEX.set(k, i); folders = null; }
  return i;
}
/** [[folder, [[number, name]]]], in the order of the card. */
export function byFolder() {
  if (folders) return folders;
  const m = new Map();
  PATHS.forEach((p, i) => { const f = folderOf(p); if (!m.has(f)) m.set(f, []); m.get(f).push([i, p.split('/').pop()]); });
  const by = (a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1);
  return (folders = [...m].map(([f, l]) => [f, l.sort((a, b) => by(a[1], b[1]))]).sort((a, b) => by(a[0], b[0])));
}
const everything = () => [[NONE, 'NONE'], ...byFolder().flatMap(([f, l]) => l.map(([i, n]) => [i, `${f}: ${n}`]))];

// ---------------------------------------------------------------- the rows: [key, label, group, place, spec]
export const LAYER_ROWS = [
  ['level', 'Level', 'Level', 2, { min: 0, max: 99, format: (v) => (v ? pp2(v) : 'OFF') }],
  ['pan', 'Pan', 'Level', 3, pan],
  ['decay', 'Decay', 'Level', 4, n99],
  ['semi', 'Semi', 'Tone', 7, swing],
  ['fine', 'Fine', 'Tone', 8, range(-50, 50)],
  ['cutoff', 'Cutoff', 'Tone', 9, n99],
  ['ftype', 'Filter', 'Tone', 10, o(['LOPASS', 'HIPASS'])],
  ['vdecay', 'Velocity > Decay', 'Dynamics', 11, h(range(-99, 99), 'Harder hits: a longer (+) or shorter (-) sound')],
  ['vtune', 'Velocity > Pitch', 'Dynamics', 12, h(range(-99, 99), 'Harder hits raise (+) or lower (-) the pitch')],
  ['vfilter', 'Velocity > Filter', 'Dynamics', 13, h(range(-99, 99), 'Harder hits open (+) or close (-) the filter')],
  ['vlevel', 'Velocity > Level', 'Dynamics', 14, h(n99, 'How much louder harder hits are')],
  ['vlo', 'Softest hit', 'Dynamics', 15, h({ min: 0, max: 127, format: pp2, partner: [16, 1] }, 'Softer hits do not play this layer')],
  ['vhi', 'Hardest hit', 'Dynamics', 16, h({ min: 0, max: 127, format: pp2, partner: [15, -1] }, 'Harder hits do not play this layer')],
  ['loop', 'Loop', 'Level', 17, { ...o(['OFF', 'ON']), control: 'switch' }],
].map(([key, label, group, at, spec]) => ({ key, label, group, at, spec }));
export const PAD_ROWS = [
  ['rev', 'Reverb send', 'Sends', 0x2c, n99],
  ['fx1', 'FX1 send', 'Sends', 0x2d, n99],
  ['fx2', 'FX2 send', 'Sends', 0x3d, n99],
  ['eq', 'EQ/Comp', 'Sends', 0x2e, { ...o(['OFF', 'ON']), control: 'switch', help: 'Through the equalizer and compressor' }],
  ['prio', 'Priority', 'Playing', 0x30, h(o(['LOW', 'MEDIUM', 'HIGH']), 'Which sounds stay when too many play at once')],
  ['mute', 'Mute group', 'Playing', 0x31, h(o(['OFF', ...Array.from({ length: 9 }, (_, i) => pp2(i + 1))]), 'Pads of one group cut each other off')],
  ['play', 'Playback', 'Playing', 0x32, h(o(['POLY', 'MONO']), 'MONO: a new hit cuts the last one off')],
  ['chan', 'MIDI chan', 'MIDI', 0x33, h(o(Array.from({ length: 16 }, (_, i) => pp2(i + 1))), 'The channel this pad sends on')],
  ['note', 'MIDI note', 'MIDI', 0x34, { options: NOTES, note: true, help: 'The note this pad sends' }],
  ['gate', 'Gate time', 'MIDI', 0x35, h(o(DM.GATES, -1), 'How long the sent note is held')],
  ['off', 'Note off', 'MIDI', 0x36, h(o(['NOT SENT', 'SENT', 'ALTERNATE']), 'ALTERNATE: one hit starts the note, the next ends it')],
].map(([key, label, group, at, spec]) => ({ key, label, group, at, spec }));

const FX = [0x0c, 0x18]; // the two effects, twelve bytes each
const isOn = (at) => (d) => s8(d[AT + at]) >= 0;
const ms = { min: 0, max: 999, size: 2, format: (v) => `${pp2(v)}ms` }, percent = { min: 0, max: 99, format: (v) => `${v}%` };
/** Which values an effect type shows, as the unit's pages do. */
const shows = (t, k) => { if (t < 0) return false; const pick = t <= 6 ? 'rate depth fb0 level' : t <= 8 ? 'rate depth level' : t <= 12 ? 'time0 level' : t === 14 ? 'time0 fb0 time1 fb1 damp level' : t === 15 ? 'time0 time1 fb0 damp' : 'time0 fb0 damp level'; return pick.split(' ').includes(k); };
const effect = (n) => {
  const a = FX[n], g = `Effect ${n + 1}`, type = (d) => s8(d[AT + a]);
  const row = (key, label, at, spec, says) => [`fx${n}.${key}`, label, g, a + at, spec, (d) => shows(type(d), key), says && ((d) => says(type(d)))];
  return [[`fx${n}.type`, 'Type', g, a, { ...o(DM.EFFECTS, -1), start: [a + 1, DM.EFFECT_START] }],
    row('time0', 'Delay', 2, ms, (t) => (t === 14 || t === 15 ? 'Delay L' : 'Delay')), row('time1', 'Delay R', 4, ms),
    row('rate', 'Rate', 9, n99), row('depth', 'Depth', 8, n99),
    row('fb0', 'Feedback', 6, percent, (t) => (t === 14 ? 'Fdbk L' : 'Feedback')), row('fb1', 'Fdbk R', 7, percent),
    row('damp', 'Damp', 10, range(-99, 99)), row('level', 'Level', 1, n99)];
};
export const KIT_ROWS = [
  ['rev.type', 'Type', 'Reverb', 8, { ...o(DM.REVERBS, -1), start: [9, DM.REVERB_START, 11] }],
  ['rev.size', 'Size', 'Reverb', 9, n99, isOn(8)],
  ['rev.color', 'Color', 'Reverb', 10, n99, isOn(8)],
  ['rev.level', 'Level', 'Reverb', 11, n99, isOn(8)],
  ...effect(0), ...effect(1),
  ['comp.type', 'Type', 'Compressor', 0x24, o(DM.COMPRESSORS, -1)],
  ['comp.threshold', 'Threshold', 'Compressor', 0x25, range(-90, 0, 'dB'), isOn(0x24)],
  ['comp.level', 'Output', 'Compressor', 0x26, range(-24, 24, 'dB'), isOn(0x24)],
  ['eq.on', 'Equalizer', 'Equalizer', 0x2b, o(['OFF', 'ON'], -1)],
  ['eq.lfgain', 'LF gain', 'Equalizer', 0x27, range(-60, 12, 'dB'), isOn(0x2b)],
  ['eq.lffreq', 'LF freq', 'Equalizer', 0x28, o(DM.FREQUENCIES), isOn(0x2b)],
  ['eq.hfgain', 'HF gain', 'Equalizer', 0x29, range(-60, 12, 'dB'), isOn(0x2b)],
  ['eq.hffreq', 'HF freq', 'Equalizer', 0x2a, o(DM.FREQUENCIES), isOn(0x2b)],
].map(([key, label, group, at, spec, when, says]) => ({ key, label, group, at: AT + at, spec, when, says }));

const lowest = (s) => (s.options ? s.options[0][0] : s.min);
export const getAt = (d, at, s) => (s.size === 2 ? d[at] | (d[at + 1] << 8) : lowest(s) < 0 ? s8(d[at]) : d[at]);
export function putAt(d, at, s, v) {
  if (s.start && v >= 0) { const [to, rows, level] = s.start; (rows[v + 1] ?? []).forEach((b, i) => { d[AT + to + i] = b; }); if (level) d[AT + level] = 99; }
  d[at] = v & 255; if (s.size === 2) d[at + 1] = (v >> 8) & 255;
  if (s.partner) { const q = at - (s.partner[1] > 0 ? 15 : 16) + s.partner[0]; if ((d[q] - v) * s.partner[1] < 0) d[q] = v; } // the softest hit stays below the hardest
}
const shapeOf = (s) => ({ ...(s.options ? { options: s.options } : { min: s.min, max: s.max }), ...(s.control ? { control: s.control } : {}), ...(s.format ? { format: s.format } : {}), ...(s.help ? { help: s.help } : {}) });
const relayout = (s) => (s.start || s.partner ? { relayout: true } : {});

/** A kit's values. Nothing goes to the unit: a kit reaches it as a file. */
export function kitParams() {
  const header = KIT_ROWS.map((r) => ({
    key: r.key, label: r.label, group: r.group, section: 'fx', offset: r.at, ...shapeOf(r.spec), ...(/type$|\.on$/.test(r.key) ? { relayout: true } : {}),
    get: (d) => getAt(d, r.at, r.spec), set: (d, v) => putAt(d, r.at, r.spec, v),
    ...(r.when || r.says ? { dynamic: (d) => ({ hidden: r.when ? !r.when(d) : false, ...(r.says ? { label: r.says(d) } : {}) }) } : {}),
  }));
  const padNames = F.PAD_LIST.map(([, t], i) => [i, t]), pad = (d) => (d[0] < F.PADS ? d[0] : 0);
  const pick = { key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: 0, options: padNames, relayout: true, control: 'list', help: 'The pad the rest of this tab shows' };
  const folderIndex = (d, l) => { const t = F.instrumentAt(d, pad(d), l); return t ? byFolder().findIndex(([f]) => f.toLowerCase() === folderOf(t).toLowerCase()) : NONE; };
  const layers = [0, 1].flatMap((l) => {
    const group = `Layer ${'AB'[l]}`, k = `pad.${'ab'[l]}`;
    return [
      { key: `${k}.cat`, label: 'Folder', group, section: 'pad', offset: 0, options: [[NONE, 'NONE'], ...byFolder().map(([f], i) => [i, f])], control: 'list', relayout: true, help: 'The folder of the card; selecting one takes its first instrument',
        get: (d) => { const t = F.instrumentAt(d, pad(d), l); if (t) indexOf(t); return folderIndex(d, l); },
        set: (d, v) => { if (folderIndex(d, l) !== v) F.setInstrument(d, pad(d), l, pathOf(byFolder()[v]?.[1][0][0] ?? NONE)); },
        dynamic: () => ({ options: [[NONE, 'NONE'], ...byFolder().map(([f], i) => [i, f])] }) },
      { key: `${k}.inst`, label: 'Instrument', group, section: 'pad', offset: 0, options: everything(), control: 'list', relayout: true,
        get: (d) => indexOf(F.instrumentAt(d, pad(d), l)), set: (d, v) => F.setInstrument(d, pad(d), l, pathOf(v)),
        dynamic: (d) => { const i = folderIndex(d, l); return { options: i < 0 ? everything() : [[NONE, 'NONE'], ...byFolder()[i][1]] }; } },
      ...LAYER_ROWS.map((r) => { const at = (d) => F.layerAt(pad(d), l) + r.at; return { key: `${k}.${r.key}`, label: r.label, group, section: 'pad', offset: 0, ...shapeOf(r.spec), ...relayout(r.spec), get: (d) => getAt(d, at(d), r.spec), set: (d, v) => putAt(d, at(d), r.spec, v), dynamic: (d) => ({ hidden: !F.hasLayer(d, pad(d), l) }) }; }),
    ];
  });
  const own = PAD_ROWS.map((r) => ({ key: `pad.${r.key}`, label: r.label, group: r.group, section: 'pad', offset: 0, ...shapeOf(r.spec), get: (d) => getAt(d, F.padAt(pad(d)) + r.at, r.spec), set: (d, v) => putAt(d, F.padAt(pad(d)) + r.at, r.spec, v) }));
  const each = F.PAD_LIST.flatMap((_, p) => {
    const one = (key, label, at, r) => ({ key: `p${p}.${key}`, label, group: 'Pads', section: `pad${p}`, offset: at, ...shapeOf(r.spec), ...relayout(r.spec), get: (d) => getAt(d, at, r.spec), set: (d, v) => putAt(d, at, r.spec, v) });
    const L = (key, label, l) => { const r = LAYER_ROWS.find((x) => x.key === key); return one('ab'[l] + key, label, F.layerAt(p, l) + r.at, r); };
    const W = (key, label) => { const r = PAD_ROWS.find((x) => x.key === key); return one(key, label, F.padAt(p) + r.at, r); };
    const I = (l) => ({ key: `p${p}.${'ab'[l]}inst`, label: `Instrument ${'AB'[l]}`, group: 'Pads', section: `pad${p}`, offset: F.layerAt(p, l), options: everything(), control: 'list', relayout: true, get: (d) => indexOf(F.instrumentAt(d, p, l)), set: (d, v) => F.setInstrument(d, p, l, pathOf(v)), dynamic: () => ({ options: everything() }) });
    return [I(0), L('level', 'Level A', 0), L('pan', 'Pan A', 0), L('semi', 'Semi A', 0), I(1), L('level', 'Level B', 1), W('rev', 'Reverb'), W('fx1', 'FX1'), W('fx2', 'FX2'), W('mute', 'Mute group'), W('chan', 'Channel'), W('note', 'Note')];
  });
  return [...header, pick, ...layers, ...own, ...each];
}

// ---------------------------------------------------------------- the trigger setup (200 bytes)
const curves = o(DM.CURVES, 1);
/** One input: [key, label, byte, lowest bit, bits, spec]. */
export const TRIGGER_ROWS = [
  ['type', 'Input type', 0, 0, 1, h(o(['PIEZO', 'SWITCH']), 'What the pad has inside')],
  ['sens', 'Sensitivity', 0, 1, 7, n99],
  ['threshold', 'Threshold', 5, 0, 7, h(range(0, 127), 'Weaker hits do not play')],
  ['curve', 'Curve', 1, 4, 4, h(curves, 'How the strength of a hit becomes loudness')],
  ['retrigger', 'Retrigger', 4, 0, 7, h(n99, 'How long after a hit the pad waits, against double hits')],
  ['send', 'Xtalk send', 2, 4, 3, h(range(0, 7), 'How strongly hits here hold the other pads back')],
  ['receive', 'Xtalk rcv', 2, 0, 3, h(range(0, 7), 'How strongly hits on other pads hold this one back')],
];
export const HAT_ROWS = [
  ['sens', 'Trig sensitivity', 'All pads', 6, 0, 2, o(['LOW', 'MEDIUM', 'HIGH'])],
  ['pedal', 'Pedal curve', 'Hi-hat', 7, 0, 4, h(o(DM.PEDAL_CURVES), 'How the pedal opens and closes the hi-hat')],
  ['velocity', 'Velocity curve', 'Hi-hat', 7, 4, 4, h(curves, 'How the strength of a pedal stroke becomes loudness')],
  ['splash', 'Splash', 'Hi-hat', 12, 0, 7, h(n99, 'How easily a quick pedal stroke makes a splash')],
  ['foot', 'Foot sens', 'Hi-hat', 13, 0, 7, h(n99, 'How dynamic the foot sound is')],
  ['offset', 'Offset', 'Hi-hat', 15, 0, 7, h(n99, 'Where the pedal counts as closed. Too low: no closed sounds')],
];
export const inputAt = (i) => 16 + 8 * i;
const field = (at, low, bits) => ({ get: (d) => (d[at] >> low) & ((1 << bits) - 1), set: (d, v) => { const m = ((1 << bits) - 1) << low; d[at] = (d[at] & ~m) | ((v << low) & m); } });
export const triggerParams = (send) => [
  ...HAT_ROWS.map(([key, label, group, at, low, bits, spec]) => ({ key, label, group, offset: at, ...shapeOf(spec), ...field(at, low, bits), send })),
  ...D.INPUTS.flatMap((_, i) => TRIGGER_ROWS.map(([key, label, at, low, bits, spec]) => ({ key: `t${i}.${key}`, label, group: 'Trigger inputs', offset: inputAt(i) + at, ...shapeOf(spec), ...field(inputAt(i) + at, low, bits), send }))),
];
/** A plain trigger setup of the editor's own. */
export function startTriggers() {
  const d = new Uint8Array(F.TRIGGERS); d[6] = 1; d[7] = 6 << 4; d.set([70, 50, 0x14, 50], 12);
  for (let i = 0; i < 23; i++) d.set([50 << 1, 6 << 4, 0x33, 0, 10, 10], inputAt(i));
  return d;
}
