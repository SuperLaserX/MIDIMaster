// Roland GR-30 guitar synthesizer (docs/devices/roland-gr-30.md), from its owner's manual; the shared part is roland-gr3x.js.
// Patch data here: the 80 bytes of the patch, then the 193 bytes of its arpeggio pattern (number of steps, then six strings for each step).

import { clamp } from './translate-helpers.js';
import * as S from './roland-gr3x.js';
import { TONES } from './roland-gr30-data.js';

const { G, HELP, knob, pick, around, onOff, wide, byString, upTo } = S, SIZE = 80, STEPS = 32, SYSTEM = 34, CELLS = SIZE + 1;
const some = (name, n) => upTo(n).map((i) => `${name} ${i + 1}`);
export const REVERBS = ['Off', ...some('Room', 3), ...some('Hall', 2), 'Plate', ...some('Delay', 6), ...some('Pan delay', 6)], CHORUSES = ['Off', ...some('Chorus', 9), ...some('Flanger', 8), ...some('Short delay', 6), ...some('Special', 2)];
const PEDAL = ['Volume', 'Volume of the 1st tone', 'Volume of the 2nd tone', 'Balance', 'Brightness', 'Wah', 'Pitch', 'Modulation', 'Pan, tones together', 'Pan, tones opposite', 'Reverb send', 'Arpeggio tempo 1', 'Arpeggio tempo 2', 'Arpeggio tempo 3', 'Tempo and pitch', ...S.ccs(1, 32), ...S.ccs(64, 95)];
const GLIDES = S.glides(['a fourth', 'a fourth, slower', 'a fifth', 'an octave', 'an octave, slower', 'an octave, slower both ways', 'two octaves', 'two octaves, very slow', 'an octave at once']);
const RHYTHMS = ['1/4', '1/8', '1/8, light shuffle', '1/8, heavy shuffle', '1/8 triplet', '1/16', '1/16, light shuffle', '1/16, heavy shuffle', '1/16 triplet'], DURATIONS = [30, 40, 50, 60, 70, 80, 90, 100, 120].map((n) => `${n} %`).concat('Full');
const PAN = 0x30, LAST = 0x72, SWITCH = 0x32;

const tone = (n, group, o) => [
  { ...S.toneOf(n, group, o, TONES) }, around(`attack${n}`, 'Attack', group, o + 2), around(`release${n}`, 'Release', group, o + 3), around(`bright${n}`, 'Brightness', group, o + 4), ...S.transposes(`trans${n}_`, G[`trans${n}`], o + 5),
];
const sends = (d, i) => !!(d[SWITCH] & (1 << i)), sent = (key, group, o, from) => byString(key, group, o, (k, l, g, at, i) => ({ ...knob(k, l, g, at, 0, 127, { format: (v) => String(v + from) }), dynamic: (d) => (sends(d, i) ? {} : { hidden: true }) }));
const cell = (step, i) => CELLS + 6 * step + i;
export const PARAMS = [
  ...tone(1, G.tone1, 0x08), ...tone(2, G.tone2, 0x13),
  knob('level', 'Patch level', G.mix, 0, 0, 100), around('balance', 'Balance 1st / 2nd', G.mix, 1, { help: '-50: only the 1st tone. +50: only the 2nd' }),
  ...byString('layer', G.layer, 2, (k, l, g, o) => pick(k, l, g, o, S.LAYERS, { help: HELP.layer })),
  pick('feel', 'Play feel', G.play, 0x2f, S.FEELS, { help: HELP.feel }), pick('chromatic', 'Chromatic', G.play, 0x31, S.CHROMATICS, { help: HELP.chromatic }),
  { ...pick('panMode', 'Pan mode', G.pan, PAN, ['Tones opposite', ...S.PANS]), relayout: true, get: (d) => Math.max(0, d[PAN] - LAST), set: (d, v) => { d[PAN] = v ? LAST + v : d[PAN] > LAST ? 64 : d[PAN]; } },
  { key: 'pan', label: 'Pan', group: G.pan, offset: PAN, min: -50, max: 50, format: (v) => (v > 0 ? `+${v}` : String(v)), get: (d) => (d[PAN] > LAST ? 0 : d[PAN] - 64), set: (d, v) => { if (d[PAN] <= LAST) d[PAN] = v + 64; }, dynamic: (d) => (d[PAN] > LAST ? { hidden: true } : {}) },
  pick('wah', 'Pedal 1: wah', G.pedals, 0x2b, S.WAHS, { help: HELP.wah }), pick('glide', 'Pedal 2: glide', G.pedals, 0x2a, GLIDES, { help: HELP.glide }),
  pick('hold', 'Pedal 3: hold', G.pedals, 0x2c, S.HOLDS, { help: HELP.hold }), pick('holdArp', 'Pedal 3 with arpeggio', G.pedals, 0x2d, S.ARP_HOLDS, { help: HELP.arpHold }), pick('exp', 'EXP pedal', G.pedals, 0x2e, PEDAL, { control: 'list' }),
  pick('reverbType', 'Type', G.reverb, 0x1e, REVERBS), knob('reverbSend', 'Level', G.reverb, 0x1f, 0, 100), knob('reverbTime', 'Time', G.reverb, 0x20, 0, 100), pick('choType', 'Type', G.chorus, 0x21, CHORUSES),
  onOff('haOn', 'Arpeggio / harmony', G.arp, 0x22), pick('haType', 'Select', G.arp, 0x23, [...S.ARPEGGIOS, ...S.HARMONIES]),
  pick('harmStyle', 'Interval', G.harmony, 0x29, S.STYLES), pick('harmKey', 'Key', G.harmony, 0x28, S.KEYS), onOff('harmRemote', 'Key by MIDI', G.harmony, 0x4d, { help: HELP.remote }),
  { ...knob('arpTempo', 'Tempo', 'Arpeggio timing', 0x26, 49, 250), ...wide(0x26), get: (d) => (d[0x26] | (d[0x27] << 7)) + 49, set: (d, v) => { d[0x26] = (v - 49) & 127; d[0x27] = (v - 49) >> 7; }, format: (v) => (v < 50 ? 'Sync' : String(v)), help: 'Sync follows the MIDI clock' },
  pick('arpRhythm', 'Rhythm', 'Arpeggio timing', 0x24, RHYTHMS), pick('arpDuration', 'Note length', 'Arpeggio timing', 0x25, DURATIONS),
  knob('arpSteps', 'Steps in use', G.pattern, SIZE, 0, STEPS),
  ...S.STRINGS.flatMap((i) => [
    ...upTo(STEPS).map((n) => ({ key: `s${n + 1}_${i + 1}`, label: `Step ${n + 1} string ${i + 1}`, group: G.pattern, offset: cell(n, i), min: 0, max: 15, get: (d) => d[cell(n, i)] & 15, set: (d, v) => { d[cell(n, i)] = (d[cell(n, i)] & 16) | v; }, format: (v) => (v ? String(v) : '-') })),
    ...upTo(STEPS).map((n) => ({ key: `s${n + 1}_${i + 1}tie`, label: `Step ${n + 1} tie ${i + 1}`, group: G.pattern, offset: cell(n, i), options: [[0, 'Off'], [1, 'Tie']], get: (d) => (d[cell(n, i)] >> 4) & 1, set: (d, v) => { d[cell(n, i)] = (d[cell(n, i)] & 15) | (v << 4); } })),
  ]),
  ...S.STRINGS.map((i) => ({ key: `progOn${i + 1}`, label: `String ${i + 1}`, group: 'Strings that send', offset: SWITCH, options: [[0, 'Off'], [1, 'On']], relayout: true, get: (d) => (d[SWITCH] >> i) & 1, set: (d, v) => { d[SWITCH] = (d[SWITCH] & ~(1 << i)) | (v << i); }, help: 'Program change and bank select' })),
  ...sent('prog', G.prog, 0x33, 1), ...sent('msb', G.cc0, 0x41, 0), ...sent('lsb', G.cc32, 0x3a, 0), ...S.transposes('midiTrans', G.midiTrans, 0x47),
];
const SECTIONS = [
  { key: 'tones', label: 'Tones', groups: [G.tone1, G.tone2, G.mix, G.layer, G.trans1, G.trans2] }, { key: 'play', label: 'Playing', groups: [G.play, G.pan, G.pedals] }, { key: 'fx', label: 'Effects', groups: [G.reverb, G.chorus] },
  { key: 'arp', label: 'Arpeggio', groups: [G.arp, 'Arpeggio timing', G.harmony, G.pattern] }, { key: 'midi', label: 'MIDI out', groups: ['Strings that send', G.prog, G.cc0, G.cc32, G.midiTrans] },
];
for (const p of PARAMS) p.section = SECTIONS.find((s) => s.groups.includes(p.group)).key;

const Y = { tune: 'Tuning', midi: 'MIDI', panel: 'Panel and effects' };
export const SYSTEM_PARAMS = [
  knob('tune', 'Master tune', Y.tune, 0, 0, 255, { ...wide(0), format: (v) => `${(427.2 + v / 10).toFixed(1)} Hz` }), pick('guitar', 'Guitar in use', Y.tune, 9, upTo(4).map((i) => `Guitar ${i + 1}`)),
  pick('channel', 'Channel', Y.midi, 2, S.CHANNELS, { help: HELP.mode }), pick('bend', 'Bend range', Y.midi, 3, S.BENDS), onOff('bankSend', 'Send bank select', Y.midi, 4), onOff('bendReq', 'Send bend range', Y.midi, 5), onOff('volSend', 'Send volume (CC 7)', Y.midi, 6),
  onOff('bypass', 'Bypass the effects', Y.panel, 7), pick('display', 'Patch numbers', Y.panel, 8, ['Group, bank, number', 'Decimal']), ...S.senses(10),
];

// ------------------------------------------------------------------ start values: our own
function start(tone1 = 0, tone2 = 290, more = {}) {
  const d = new Uint8Array(SIZE + 1 + 6 * STEPS); d[0] = 100; d[1] = 64; d.fill(1, 2, 8);
  for (const [o, t] of [[0x08, tone1], [0x13, tone2]]) { d.set([t & 127, t >> 7, 64, 64, 64], o); d.fill(64, o + 5, o + 11); }
  d.set([4, 40, 50, 0, 0, 0, 1, 7, 71, 0, 0, 7, 9], 0x1e); d[PAN] = 64; d.fill(64, 0x47, 0x4d); d[SIZE] = 8; for (const n of upTo(8)) d[cell(n, 5 - (n % 6))] = 12;
  for (const [o, v] of Object.entries(more)) d[o] = v; return d;
}
export const initPatch = () => start();
export const initSystem = () => { const d = new Uint8Array(SYSTEM); d[1] = 1; d[3] = 6; d[4] = 1; d.fill(4, 10); return d; };
const DEMO = [[0, 10, 3], [56, 290, 3], [93, 0, 1], [148, 168, 3], [258, 271, 3], [346, 316, 4]];
const demo = () => upTo(S.PATCHES).map((i) => { const [a, b, layer] = DEMO[i % DEMO.length], d = start(a, b, { 0x1e: i % 19, 0x1f: 20 + (i % 60), 0x21: i % 26, 0x22: i % 5 === 2 ? 1 : 0, 0x24: i % 9 }); d.fill(layer, 2, 8); return d; });

const amount = (e) => clamp((typeof e.level === 'number' ? e.level : 0.4) * 100, 0, 100), KIND = { pan: 13, delay: 7, hall: 4, room: 1 };
const MODE = 'EDIT TARGET', by = new Map(PARAMS.map((p) => [p.key, p]));
const built = S.guitarSynth({
  id: 'roland-gr-30', model: 0x07, blocks: [[1, 2, SIZE], [3, 4, 1 + 6 * STEPS]], systemSize: SYSTEM,
  params: PARAMS, systemParams: SYSTEM_PARAMS, sections: SECTIONS.map(({ key, label }) => ({ key, label })), layout: SECTIONS.flatMap((s) => s.groups), systemLayout: [Y.tune, Y.midi, Y.panel, ...upTo(4).map((g) => `Pickup sensitivity, guitar ${g + 1}`)],
  groupInfo: { [G.pattern]: { note: 'How hard each string plays at each step, 1 to 15. "-": the string is silent. Tie holds the note into the next step.', steps: { lanes: Object.fromEntries(S.STRINGS.flatMap((i) => [[`string ${i + 1}`, `String ${i + 1}`], [`tie ${i + 1}`, `Tie ${i + 1}`]])), end: 'arpSteps', height: 40 } } },
  initPatch, initSystem, demo, tones: TONES, presets: null, write: `turn PARAMETER SELECT to WRITE PATCH?, then press [+] and [-] together`, initTitle: 'A plain piano patch',
  /** The unit keeps no patch names: a patch is called by its first tone that plays. */
  name: (d) => { const used = S.STRINGS.map((i) => d[2 + i]), second = used.every((v) => v === 0 || v === 2) && used.includes(2); return TONES[clamp(by.get(second ? 'tone2' : 'tone1').get(d), 0, TONES.length - 1)]; },
  note: 'The unit has no patch names. Here a patch shows the name of its tone.',
  generator: { exclude: [G.pattern] },
  groups: [[1, 'Piano'], [27, 'Mallet'], [32, 'Organ'], [51, 'Guitar'], [93, 'Bass'], [130, 'Pipes'], [148, 'Brass'], [159, 'Reed'], [178, 'Brass'], [192, 'Synth Brass'], [204, 'Synth Lead'], [247, 'Synth Pad'], [268, 'Vocal'], [285, 'Strings'], [314, 'Synth Pad'], [347, 'Bell'], [357, 'Percussion'], [367, 'Drums'], [375, 'Percussion'], [376, 'Sound Effects']],
  effects: {
    read: (d, { get }) => { const t = get(d, 'reverbType'), c = get(d, 'choType'); return { ...(t ? { [t >= 7 ? 'delay' : 'reverb']: { type: REVERBS[t], level: get(d, 'reverbSend') / 100 } } : {}), ...(c ? { chorus: { type: CHORUSES[c], level: 0.5 } } : {}) }; },
    write: (d, { set }, fx, r) => {
      const main = fx.reverb?.type ? fx.reverb : fx.delay?.type ? fx.delay : null, same = REVERBS.indexOf(main?.type); set(d, 'reverbSend', main ? amount(main) : 0, 'Reverb');
      set(d, 'reverbType', !main ? 0 : same > 0 ? same : KIND[S.reverbKind(main === fx.delay && !/pan/i.test(main.type) ? 'delay' : main.type)], 'Reverb type');
      const cho = fx.chorus?.type, at = CHORUSES.indexOf(cho); set(d, 'choType', !cho || fx.chorus.level === 0 ? 0 : at > 0 ? at : /flang/i.test(cho) ? 10 : 1, 'Chorus');
      if (fx.reverb?.type && fx.delay?.type) r.dropped.push('Delay: the unit has a reverb or a delay, not both');
    },
  },
  identity: null,
  coverage: 'Edits the patches with their arpeggio patterns and the system, stores the 128 user patches, reads and selects the presets.',
  unitSetup: [
    { name: 'CHANNEL', value: 'The MIDI channel selected here', where: `Turn ${MODE} to MIDI and PARAMETER SELECT to C (CHANNEL), then press [+] / [-].`, need: 'patch selection.', required: true, more: 'Mono 1-11 uses six channels from this one up, one for each string. Poly 1-16 uses one channel. Reading and editing work with any setting.' },
  ],
  panelDump: 'Hold pedal 3 at power on (display: ALL), then press [EDIT/PLAY]',
});
export default built.def;
export const _test = { M: built.M, cell };
