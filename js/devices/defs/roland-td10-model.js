// Roland TD-10 (1997): its addresses, settings and first values, from the MIDI implementation and parameter pages of its owner's manual (V1.00, 1 May 1997).
// Messages: roland-td-early-model.js; docs/devices/roland-td-10.md. No DOM.
//   00 bp xx xx  trigger bank b, input p     00 01/02 cc  chain cc, name / steps     00 03-07  setup
//   01 kk pp xx  kit kk: 00 the kit, 01-0C the inputs     04 gg nn xx  percussion group gg, note nn
import * as D from './roland-td10-data.js';
import { tdModel, instruments, wideRuns, nameText, upTo, options, ONOFF, centre, from1, tenths, one, noteText, NOTES, CHANNELS, MASTER_TUNE, triggerRows, wide, putWide } from './roland-td-early-model.js';

export { D, wide, putWide };
export const KITS = 50, GROUPS = 4, BANKS = 4, CHAINS = 16, STEPS = 32, OFF = 599, LOW = 0x16, HIGH = 0x5d, NAME = 8;
export const PADS = ['KICK', 'SNARE', 'TOM 1', 'TOM 2', 'TOM 3', 'TOM 4', 'HI-HAT', 'CRASH 1', 'CRASH 2', 'RIDE', 'AUX 1', 'AUX 2'];
export const COMMON = 0x25, PAD = 0x37, RIM = 0x0f, PERC = 14, TRIG = 0x11, padAt = (p) => COMMON + p * PAD, percAt = (note) => (note - LOW) * PERC;
export const I = instruments(D.INSTS, D.GROUPS, OFF);

// ---------------------------------------------------------------- which instrument goes where (the table on page 136)
/** The input an electronic instrument belongs to, else null: only that one can play it, on head and rim together. */
export function homeOf(n) {
  const label = n < OFF ? D.GROUPS[I.groupOf(n)][0] : ''; if (!/^(ELEC|TR808|TR909) /.test(label)) return null;
  return label.endsWith('KICK') ? 0 : label.endsWith('SNARE') ? 1 : 2 + n - D.GROUPS[I.groupOf(n)][1];
}
const K = (rows) => rows.map((r) => r && { label: r[0], ...(typeof r[1] === 'string' ? { options: options(r[1]) } : r[1] ?? { min: 0, max: 127 }) });
const HEADS = 'Clear|Coated|PinStripe', X = null;
/** The six settings that go with the group of an instrument, for the inputs 1-6. */
const VEDIT = {
  'V-KICK': K([['Head type', HEADS], ['Shell depth', 'Normal|Deep'], ['Muffling', 'OFF|Tape 1|Tape 2|Blanket|Weight'], X, X, X]),
  'V-SNARE': K([['Head type', HEADS], ['Shell depth', { min: 0, max: 38, format: (v) => `${(1 + v / 2).toFixed(1)}"`, parse: (t) => Math.round((parseFloat(t) - 1) * 2) }], ['Muffling', 'OFF|Tape 1|Tape 2|Doughnuts 1|Doughnuts 2'], ['Shell material', 'Wood|Steel|Brass'], ['Strainer', 'OFF|Loose|Medium|Tight'], X]),
  'V-TOM': K([['Head type', HEADS], ['Shell depth', 'Normal|Deep'], ['Muffling', 'OFF|Tape 1|Tape 2|Felt 1|Felt 2'], X, X, X]),
  ELEC: K([['Attack'], ['Decay time'], ['Noise'], ['Tone'], ['Bend'], ['Balance']]),
  'TR808 KICK': K([X, ['Decay time'], ['Tune'], ['Tone'], X, X]),
  'TR808 SNARE': K([X, X, ['Tune'], ['Tone'], ['Snappy'], X]),
  'TR808 TOM': K([X, ['Decay time'], ['Tune'], X, X, X]),
  'TR909 KICK': K([['Attack'], ['Decay time'], ['Tune'], X, X, X]),
};
VEDIT['TR909 SNARE'] = VEDIT['TR808 SNARE']; VEDIT['TR909 TOM'] = VEDIT['TR808 TOM'];
const VFIRST = { 'V-KICK': [1, 0, 0, 0, 0, 0], 'V-SNARE': [1, 9, 0, 0, 2, 0], 'V-TOM': [1, 0, 0, 0, 0, 0] };
const kindOf = (n) => { const g = n < OFF ? D.GROUPS[I.groupOf(n)][0] : ''; return g.startsWith('ELEC') ? 'ELEC' : VEDIT[g] ? g : null; };
/** What the six bytes of an input mean now: by its head, else by its rim. */
export const editOf = (d, p) => (p > 5 ? null : kindOf(wide(d, padAt(p))) ?? kindOf(wide(d, padAt(p) + RIM)));
/** Puts an instrument on the head or the rim. An electronic one takes both; the settings of another kind start anew. */
function setInst(p, rim) {
  return (d, n) => {
    const at = padAt(p), before = editOf(d, p), was = wide(d, at);
    putWide(d, at + (rim ? RIM : 0), n);
    if (!rim && homeOf(n) !== null) putWide(d, at + RIM, n); else if (!rim && homeOf(was) !== null) putWide(d, at + RIM, OFF);
    const kind = editOf(d, p); if (kind && kind !== before) d.set(VFIRST[kind] ?? [64, 64, 64, 64, 64, 64], at + 0x31);
  };
}
const allowed = (p, rim) => (d) => { const head = wide(d, padAt(p)); return rim && homeOf(head) !== null ? (n) => n === head : (n) => { const home = homeOf(n); return home === null || (!rim && home === p); }; };

// ---------------------------------------------------------------- values
const PAN = { ...centre(0, 30, 15), format: (v) => (v === 15 ? 'CENTER' : v < 15 ? `L${15 - v}` : `R${v - 15}`), parse: (t) => { const m = /^\s*([LR])\s*(\d+)/i.exec(t); return m ? 15 + (/l/i.test(m[1]) ? -1 : 1) * Number(m[2]) : 15; } };
const LEVEL = { min: 0, max: 127 }, GAIN = { ...centre(49, 79, 64), unit: 'dB' }, DECAY = centre(33, 95, 64);
const PITCH = { nibbles: 4, signed: true, min: -480, max: 480, format: (v) => (v > 0 ? `+${v}` : String(v)), parse: (t) => Math.round(Number(t)), help: 'In steps of 10 cents: 10 is a semitone. The tuning of the head on a V sound' };
const HZ = '20 Hz|25 Hz|31.5 Hz|40 Hz|50 Hz|63 Hz|80 Hz|100 Hz|125 Hz|160 Hz|200 Hz|250 Hz|315 Hz|400 Hz|500 Hz|630 Hz|800 Hz|1 kHz|1.25 kHz|1.6 kHz|2 kHz|2.5 kHz|3.15 kHz|4 kHz|5 kHz|6.3 kHz|8 kHz|10 kHz|12.5 kHz|16 kHz|20 kHz'.split('|');
const FREQ = (lo = 0, hi = 30) => ({ options: upTo(hi - lo + 1).map((i) => [lo + i, HZ[lo + i]]) }), Q = { options: upTo(21).map((v) => [v, v ? `${v}.0` : '0.5']) };
const MS = (list) => ({ control: 'list', options: list.map((v, i) => [i, `${v} ms`]) });
const ATTACK = MS([...upTo(5).map((i) => (0.05 + i / 100).toFixed(2)), ...upTo(9).map((i) => (0.1 + i / 10).toFixed(1)), ...upTo(9).map((i) => i + 1), ...upTo(9).map((i) => 10 + 5 * i)]);
const RELEASE = MS([0.05, 0.07, 0.1, 0.5, 1, 5, 10, 17, 25, 50, 75, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1200, 1500, 2000]);
const RATIO = { control: 'list', options: upTo(19).map((v) => [v, v === 18 ? 'inf:1' : `${v < 9 ? v + 1 : (v - 8) * 10}:1`]) };
export const PATTERN_LIST = [[0, 'OFF'], ...upTo(100).map((i) => [i + 1, i < 50 ? `${i + 1} ${D.PATTERNS[i]}` : `${i + 1} User`])];

// ---------------------------------------------------------------- effects: thirty types of eleven kinds, four settings each
const RAW = (range, help = '') => ({ min: 0, max: 127, help: `Stored as 0-127. The TD-10 shows ${range}; its manual does not say which number is which${help}` });
const TIME = (max, min = 0) => RAW(`${min}-${max} ms`), CUT = RAW('500 Hz to 20 kHz'), FULL = { min: 0, max: 127 };
const SPREAD = { min: 0, max: 15 }, NOTES_ = '1/16|1/8 triplet|1/16 dotted|1/8|1/4 triplet|1/8 dotted|1/4|1/2 triplet|1/4 dotted|1/2';
const SHORT = NOTES_.split('|'), SHIFT = { control: 'list', options: upTo(21).map((v) => [v, v === 10 ? '0' : v < 10 ? `L ${SHORT[9 - v]}` : `R ${SHORT[v - 11]}`]), help: 'How much later the left or right side repeats' };
const DAMP = RAW('500 Hz to 20 kHz'), SHIFT_MS = RAW('L1200 to R1200 ms');
const reverb = [['Time', RAW('0.1-25 s')], ['Pre-delay', TIME(200)], ['High cut', CUT], ['Spread', SPREAD]];
const gate = [['Gate time', TIME(400, 10)], ['Pre-delay', TIME(200)], ['High cut', CUT], ['Density', FULL]];
const swirl = [['Rate', RAW('0.1-10 Hz')], ['Depth', FULL], ['Delay time', TIME(500)], ['Delay feedback', FULL]];
const KINDS = [
  ['Hall Reverb', 3, reverb], ['Room Reverb', 3, reverb], ['Plate Reverb', 3, reverb], ['Gate Reverb', 3, gate], ['Non Linear', 2, gate],
  ['Delay', 2, [['Time', TIME(1200)], ['Shift', SHIFT_MS], ['Feedback', FULL], ['High damp', DAMP]]],
  ['Beat Delay', 2, [['Time', { options: options(NOTES_) }], ['Shift', SHIFT], ['Feedback', FULL], ['High damp', DAMP]]],
  ['Chorus > Delay', 2, swirl], ['Flanger > Delay', 2, swirl], ['Phaser > Delay', 2, swirl],
  ['Pitch Shift Delay', 2, [['Pitch', RAW('-12 to +12')], ['Time', TIME(500)], ['Feedback', FULL], ['High cut', CUT]]],
  ['3D-Delay', 2, [['Time', TIME(1200)], ['Shift', SHIFT_MS], ['Feedback', FULL], ['Speaker angle', { min: 0, max: 90 }]]],
  ['Flying 3D-Delay', 2, [['Time', TIME(1200, 10)], ['Feedback', FULL], ['Rotation', RAW('-150 to +150')], ['High gain', { min: 0, max: 10 }]]],
];
export const EFFECTS = KINDS.flatMap(([name, count, rows]) => upTo(count).map((i) => ({ name: `${name} ${i + 1}`, rows, count })));
const fxRow = (i) => (d) => { const [label, more] = EFFECTS[d[0x1f]]?.rows[i] ?? ['Setting', FULL]; return { label, help: '', ...more }; };
/** Another effect: its lists and short ranges start inside them. */
function setEffect(d, t) {
  if (d[0x1f] === t) return; d[0x1f] = t;
  EFFECTS[t].rows.forEach(([, m], i) => { const max = m.options ? m.options.length - 1 : m.max; if (d[0x20 + i] > max) d[0x20 + i] = m.options ? 10 % (max + 1) : max; });
}

// ---------------------------------------------------------------- the kit
const k = (at, label, group, more = LEVEL, section = 'kit') => one(`k${at}`, label, at, group, section, more);
const SIDE = { 9: ['Level', LEVEL], 10: ['Note', { options: NOTES, help: 'The note it sends and is played by' }], 11: ['Ambience send', LEVEL], 12: ['Effect send', LEVEL], 13: ['Pattern', { control: 'list', options: PATTERN_LIST, help: 'A hit plays this pattern' }], 14: ['Gate time', { ...tenths(1, 80, 's'), help: 'How long the note it sends lasts' }] };
export const sideGroup = (p, rim) => `${PADS[p]} ${rim ? 'rim' : 'head'}`;
const EQ_TYPE = { options: options('Peaking|Low shelf|High shelf') };
const padParams = upTo(12).flatMap((p) => {
  const at = padAt(p), section = `p${p}`, g = (t) => `${PADS[p]} ${t}`, x = (i, label, group, more) => one(`p${p}.${i}`, label, at + i, g(group), section, more);
  return [
    ...[0, 1].flatMap((rim) => { const o = at + (rim ? RIM : 0), key = `p${p}.${rim ? 'r' : 'h'}`, group = sideGroup(p, rim);
      return [...I.voice(key, o, group, section, { set: setInst(p, rim), allowed: allowed(p, rim) }), one(`${key}.4`, 'Pitch', o + 4, group, section, PITCH), one(`${key}.8`, 'Decay', o + 8, group, section, DECAY), ...Object.entries(SIDE).map(([i, [label, more]]) => one(`${key}.${i}`, label, o + Number(i), group, section, more))]; }),
    x(0x1e, 'Pan', 'output', PAN), x(0x1f, 'Output', 'output', { options: options('MASTER|DIR 1|DIR 2|DIR 3') }),
    ...(p < 6 ? [
      ...(p < 2 ? [x(0x2f, 'Mic type', 'drum', { options: options(p ? 'Condenser|Dynamic|Lo-Fi' : 'Condenser|Dynamic 1|Dynamic 2') })] : []),
      x(0x30, 'Mic position', 'drum', { options: options('Outside|Standard|Inside') }),
      ...upTo(6).map((i) => x(0x31 + i, 'Setting', 'drum', { min: 0, max: 127, dynamic: (d) => { const row = VEDIT[editOf(d, p)]?.[i]; return row ? { ...row } : { hidden: true }; } })),
    ] : []),
    x(0x20, 'Compressor', 'compressor', { options: ONOFF }), x(0x21, 'Threshold', 'compressor', { min: 0, max: 100, format: (v) => (v ? `${v - 100}dB` : '-inf'), parse: (t) => (/inf/i.test(t) ? 0 : Math.round(parseFloat(t)) + 100) }), x(0x22, 'Ratio', 'compressor', RATIO), x(0x23, 'Attack', 'compressor', ATTACK), x(0x24, 'Release', 'compressor', RELEASE), x(0x25, 'Output level', 'compressor', { ...centre(0, 72, 60), unit: 'dB' }),
    x(0x26, 'Equalizer', 'equalizer', { options: ONOFF }),
    ...[['Low', 0x2b], ['High', 0x27]].flatMap(([n, o]) => [x(o, `${n} type`, 'equalizer', EQ_TYPE), x(o + 1, `${n} frequency`, 'equalizer', FREQ()), x(o + 2, `${n} gain`, 'equalizer', GAIN), x(o + 3, `${n} Q`, 'equalizer', Q)]),
  ];
});
const SW = { options: ONOFF };
export const KIT_PARAMS = [
  k(0x08, 'Percussion group', 'Kit', { ...from1(4), help: 'The sounds that only notes over MIDI play' }), k(0x24, 'Sticks or brushes', 'Kit', { options: options('Sticks|Brushes'), help: 'Which of the two sets of trigger settings is used' }), k(0x0a, 'Drums volume', 'Kit'), k(0x0b, 'Percussion volume', 'Kit'),
  k(0x19, 'Compressors', 'Kit', { ...SW, help: 'All of the kit. Each pad has a switch too' }), k(0x1a, 'Equalizers', 'Kit', { ...SW, help: 'All of the kit. Each pad has a switch too' }),
  k(0x17, 'Ambience', 'Ambience', SW), k(0x1b, 'Studio', 'Ambience', { options: options('Beach|Living Room|Bath Room|Studio|Garage|Locker Room|Theater|Cave|Gymnasium|Dome Stadium') }), k(0x1c, 'Room size', 'Ambience', { options: options('Tiny|Small|Medium|Large|Huge') }), k(0x1d, 'Wall type', 'Ambience', { options: options('Wood|Plaster|Glass') }), k(0x1e, 'Mic position', 'Ambience', { options: options('Low|High') }),
  ...['Drums send', 'Percussion send', 'Parts send'].map((t, i) => k(0x0c + i, t, 'Ambience')), ...['MASTER', 'DIR 1', 'DIR 2', 'DIR 3'].map((t, i) => k(0x12 + i, `Level ${t}`, 'Ambience', { ...LEVEL, help: `How much of the room goes to ${t}` })),
  k(0x18, 'Effect', 'Effect', SW), one('k31', 'Type', 0x1f, 'Effect', 'kit', { options: EFFECTS.map((e, i) => [i, e.name]), get: (d) => d[0x1f], set: setEffect, relayout: true }), ...upTo(4).map((i) => k(0x20 + i, `Setting ${i + 1}`, 'Effect', { min: 0, max: 127, dynamic: fxRow(i) })),
  ...['Drums send', 'Percussion send', 'Parts send'].map((t, i) => k(0x0f + i, `${t} to effect`, 'Effect')), k(0x16, 'Effect level', 'Effect'),
  ...padParams,
];
const KIT_KEYS = new Map(KIT_PARAMS.map((p) => [p.key, p]));
export const SOUNDS = upTo(24).map((i) => { const pad = i >> 1, rim = i & 1; return { pad, rim, at: padAt(pad) + (rim ? RIM : 0), label: `${PADS[pad]}${rim ? ' RIM' : ''}` }; });
/** A setting of a sound by its byte ('group': its group); pan and output, which both sides share, for the head. */
export const soundParam = (s, at) => { const x = SOUNDS[s]; return x ? KIT_KEYS.get(at === '30' || at === '31' ? (x.rim ? '' : `p${x.pad}.${at}`) : `p${x.pad}.${x.rim ? 'r' : 'h'}.${at}`) ?? null : null; };

// ---------------------------------------------------------------- percussion group
const NOTE_RANGE = upTo(HIGH - LOW + 1).map((i) => LOW + i);
export const PERC_PARAMS = NOTE_RANGE.flatMap((note) => {
  const at = percAt(note), group = `Note ${noteText(note)}`, x = (i, label, more = LEVEL) => one(`n${note}.${i}`, label, at + i, group, 'notes', more);
  return [...I.voice(`n${note}`, at, group, 'notes', { allowed: () => (n) => homeOf(n) === null }), x(8, 'Level'), x(9, 'Pan', PAN), x(4, 'Pitch', PITCH), x(10, 'Decay', DECAY), x(11, 'Ambience send'), x(12, 'Effect send'), x(13, 'Output', { options: options('MASTER|PHONES ONLY') })];
});
const PERC_KEYS = new Map(PERC_PARAMS.map((p) => [p.key, p]));
export const percParam = (note, at) => PERC_KEYS.get(`n${note}.${at}`) ?? null;

// ---------------------------------------------------------------- trigger bank, chain, setup
const ROWS = triggerRows('OFF|30|40|50|60|70|80');
export const TRIG_PARAMS = PADS.flatMap((name, p) => {
  const at = p * TRIG, x = (i, label, group, more) => one(`t${p}.${i}`, label, at + i, group, `t${p}`, more);
  return [
    x(0, 'Trigger type', name, { options: options('PD5|PD7|PD9|10A|10B|12A|12B|P1|P2|KD7|K1|K2|KIK|SNR|TOM|FLR'), help: 'The pad connected here' }),
    ...(p === 1 ? [x(1, 'Head tension', name, { options: options('Loose|Normal|Tight'), help: 'Of a mesh head' }), x(2, 'Rim sensitivity', name, { options: options('OFF|1|2|3|4|5|6|7|8|9|10|11|12|13|14|15') })] : []),
    ...['with sticks', 'with brushes'].flatMap((how, b) => ROWS.map(([label, more], i) => x(3 + 7 * b + i, label, `${name} ${how}`, more))),
  ];
});
export const CHAIN_END = 50;
export const CHAIN_PARAMS = upTo(STEPS).map((i) => one(`c${i}`, `Step ${i + 1}`, NAME + i, 'Steps', 'steps', { control: 'list', options: [...upTo(KITS).map((n) => [n, String(n + 1)]), [CHAIN_END, 'END']] }));
const SETUP = [[3, 13], [4, 50], [5, 6], [6, 8], [7, 4]];
export const AT = Object.fromEntries(SETUP.map(([a], i) => [a, SETUP.slice(0, i).reduce((t, [, n]) => t + n, 0)]));
const s = (at, label, section, group, more) => one(`s${at}`, label, at, group, section, more), MIDI = AT[3], CTL = AT[5], EQ = AT[6];
const ZONE = { options: options('OFF|Modulation (1)|General 1 (16)|General 2 (17)') };
export const SETUP_PARAMS = [
  s(AT[7], 'Master tune', 'play', 'Playing', MASTER_TUNE), s(CTL + 3, 'Mix in output', 'play', 'Playing', { options: options('Master|Phones only') }), s(CTL + 2, 'Display contrast', 'play', 'Playing', from1(16)),
  s(CTL + 4, 'Preview dynamics', 'play', 'Preview button', { ...SW, help: 'ON: a harder press sounds louder' }), s(CTL + 5, 'Preview velocity', 'play', 'Preview button', { min: 1, max: 127 }),
  s(CTL, 'Foot switch', 'play', 'Switches', { options: options('KIT SELECT|PATTERN SELECT|PATTERN PLAY'), help: 'PATTERN PLAY: next pattern, start and stop. Else one number down and up' }), s(CTL + 1, 'Pad switch', 'play', 'Switches', { options: options('OFF|KIT SELECT|PATTERN SELECT|KIT SELECT (2)|PATTERN SELECT (2)'), help: 'Pads on AUX 1 and AUX 2 as switches: AUX 2 one up; with (2), AUX 1 one down' }),
  s(EQ + 7, 'Equalizer', 'eq', 'Master equalizer', SW), s(EQ, 'Low frequency', 'eq', 'Master equalizer', FREQ(0, 14)), s(EQ + 1, 'Low gain', 'eq', 'Master equalizer', GAIN), s(EQ + 2, 'Mid frequency', 'eq', 'Master equalizer', FREQ(7, 23)), s(EQ + 3, 'Mid gain', 'eq', 'Master equalizer', GAIN), s(EQ + 4, 'Mid Q', 'eq', 'Master equalizer', Q), s(EQ + 5, 'High frequency', 'eq', 'Master equalizer', FREQ(14, 30)), s(EQ + 6, 'High gain', 'eq', 'Master equalizer', GAIN),
  ...['All drums', 'Part 1', 'Part 2', 'Bass'].map((t, i) => s(MIDI + i, `Channel ${t}`, 'midi', 'MIDI channels', { options: CHANNELS })),
  s(MIDI + 9, 'Local control', 'midi', 'MIDI', { ...SW, help: 'OFF: the pads only send MIDI' }), s(MIDI + 10, 'Soft thru', 'midi', 'MIDI', { ...SW, help: 'MIDI IN goes on to MIDI OUT. Slows the pads a little' }), s(MIDI + 11, 'Note chase', 'midi', 'MIDI', { ...SW, help: 'The display follows the pad you hit' }),
  s(MIDI + 6, 'Pedal CC', 'midi', 'Controllers', { options: options('OFF|Modulation (1)|Foot (4)|General 1 (16)|General 2 (17)'), help: 'The controller of the hi-hat pedal' }), s(MIDI + 12, 'Pedal data thin', 'midi', 'Controllers', { options: options('OFF|1|2'), help: 'Fewer messages from the hi-hat pedal' }), s(MIDI + 4, 'Snare zone CC', 'midi', 'Controllers', { ...ZONE, help: 'The controller of the place of a hit' }), s(MIDI + 5, 'Ride zone CC', 'midi', 'Controllers', { ...ZONE, help: 'The controller of the place of a hit' }),
  s(MIDI + 7, 'Receive program change', 'pc', 'Program change', SW), s(MIDI + 8, 'Send program change', 'pc', 'Program change', SW),
  ...upTo(KITS).map((i) => s(AT[4] + i, `Kit ${i + 1}`, 'pc', 'Program change of each kit', { control: 'list', ...from1(128) })),
];

// ---------------------------------------------------------------- objects
export const M = tdModel({
  name: 'TD-10', model: [0x00, 0x0a],
  bulk: (key, n) => ({ kit: [[0x41, n, 0, 0], [0, 1, 0, 0]], perc: [[0x44, n, LOW, 0], [0, 0, 0x48, 0]], setupAll: [[0x40, 0, 0, 0], [1, 0, 0, 0]] })[key] ?? null,
  objects: {
    kit: { count: KITS, word: 'kit', runs: [[0, NAME], ...wideRuns(KIT_PARAMS)], blocks: (n) => [[[1, n, 0], COMMON], ...upTo(12).map((p) => [[1, n, p + 1], PAD])] },
    perc: { count: GROUPS, word: 'percussion group', runs: wideRuns(PERC_PARAMS), blocks: (n) => NOTE_RANGE.map((note) => [[4, n, note], PERC]) },
    trig: { count: BANKS, word: 'trigger bank', blocks: (n) => upTo(12).map((p) => [[0, 0, 16 * n + p], TRIG]) },
    chain: { count: CHAINS, word: 'kit chain', runs: [[0, NAME], [NAME, STEPS]], blocks: (n) => [[[0, 1, n], NAME], [[0, 2, n], STEPS]] },
    setup: { count: 1, word: 'setup', runs: wideRuns(SETUP_PARAMS), blocks: () => SETUP.map(([a, len]) => [[0, a, 0], len]) },
  },
});
export const name = nameText(0, NAME);

// ---------------------------------------------------------------- first values: our own, not the unit's
export const PAD_NOTES = [36, 35, 38, 40, 48, 50, 45, 47, 43, 58, 41, 39, 46, 26, 49, 55, 57, 52, 51, 53, 31, 32, 33, 34];
const FIRST = [[0, OFF], [83, 84], [183, 183], [184, 184], [185, 185], [186, 186], [315, 315], [339, 339], [340, 340], [373, 374], [405, 405], [408, 408]];
function sound(d, at, inst) { putWide(d, at, inst); d[at + 8] = 64; }
export function firstKit() {
  const d = name.put(new Uint8Array(M.objects.kit.size), 'New Kit');
  d.set([0, 0, 110, 110, 127, 127, 127, 127, 127, 127, 100, 0, 0, 0, 100, 1, 0, 0, 0, 3, 2, 0, 1, 3, 40, 10, 100, 8, 0], 8);
  SOUNDS.forEach((x, i) => { sound(d, x.at, FIRST[x.pad][x.rim]); d.set([x.rim ? 90 : 100, PAD_NOTES[i], 40, 0, 0, 1], x.at + 9); });
  PADS.forEach((_, p) => { const at = padAt(p); d.set([15, 0, 0, 80, 3, 10, 9, 60, 0, 2, 26, 64, 1, 1, 7, 64, 1, 0, 1], at + 0x1e); if (p < 6) d.set(VFIRST[editOf(d, p)], at + 0x31); });
  return d;
}
export function firstPerc() { const d = new Uint8Array(M.objects.perc.size); for (const n of NOTE_RANGE) { const at = percAt(n); putWide(d, at, n >= 60 && n < 90 ? 405 + n - 60 : OFF); d.set([100, 15, 64, 40, 0, 0], at + 8); } return d; }
export function firstTrig() { const d = new Uint8Array(M.objects.trig.size); PADS.forEach((_, p) => { const at = p * TRIG; d[at] = p ? 1 : 9; d[at + 1] = p === 1 ? 1 : 0; for (const b of [3, 10]) d.set([7, 3, 0, 10, 2, 2, 0], at + b); }); return d; }
export function firstChain() { const d = name.put(new Uint8Array(NAME + STEPS), 'Chain'); return d.fill(CHAIN_END, NAME); }
export function firstSetup() {
  const d = new Uint8Array(M.objects.setup.size);
  d.set([9, 0, 1, 2, 2, 3, 2, 1, 1, 1, 0, 1, 0], MIDI); d.set(upTo(KITS), AT[4]); d.set([0, 0, 8, 0, 1, 100], CTL); d.set([7, 64, 17, 64, 1, 23, 64, 0], EQ); putWide(d, AT[7], 247);
  return d;
}
/** Instruments a General MIDI drum note stands for. */
export const forNote = (note) => ([35, 36].includes(note) ? I.first['V-KICK'] : [37, 38, 39, 40].includes(note) ? I.first['V-SNARE'] : [41, 43, 45, 47, 48, 50].includes(note) ? I.first['V-TOM'] : [42, 44, 46].includes(note) ? I.first['HI-HAT'] : [49, 52, 55, 57].includes(note) ? I.first.CRASH : [51, 53, 59].includes(note) ? I.first.RIDE : I.first.PERCUSSION);
