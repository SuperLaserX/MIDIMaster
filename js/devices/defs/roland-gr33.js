// Roland GR-33 guitar synthesizer (docs/devices/roland-gr-33.md), from its owner's manual; the shared part is roland-gr3x.js. Its multi-effect
// has the 40 types of the JV-1080 with the same settings, so their names and texts come from roland-jv-efx.js.

import { byteName } from '../generic/namefield.js';
import { clamp } from './translate-helpers.js';
import { efxFirst, efxLook } from './roland-jv-efx.js';
import { JV1080_EFX } from './roland-jv1080-fw.js';
import * as S from './roland-gr3x.js';
import { TONES, PRESETS } from './roland-gr33-data.js';

const { G, HELP, knob, pick, around, onOff, wide, byString, upTo } = S, FX = 0x6b, SLOTS = upTo(12), SIZE = 128, SYSTEM = 36, REVERB_TYPES = ['Room 1', 'Room 2', 'Stage 1', 'Stage 2', 'Hall 1', 'Hall 2', 'Delay', 'Pan delay'], isDelay = (d) => d[0x60] > 5;
const PEDAL = ['Volume', 'Volume of the 1st tone', 'Volume of the 2nd tone', 'Balance', 'Tone parameter', 'Multi-effect parameter', 'Brightness', 'Wah', 'Pitch', 'Modulation', 'Pan, tones together', 'Pan, tones opposite', 'Chorus send', 'Reverb send', 'Arpeggio tempo 1', 'Arpeggio tempo 2', 'Arpeggio tempo 3', 'Tempo and pitch', ...S.ccs(1, 31), ...S.ccs(64, 95)];
const GLIDES = S.glides(['a fourth', 'a fourth, slower', 'a fifth', 'an octave', 'an octave, slower', 'an octave, slower both ways', 'an octave at once']);
const numbered = (name, n) => upTo(n).map((i) => `${name} ${i + 1}`);
const PATTERNS = [...numbered('Arpeggio', 10), ...numbered('Riff', 14), 'Waltz', 'Tango', ...numbered('Orient', 4), 'Shamisen', ...numbered('Techno', 4), ...numbered('Drum', 3), ...numbered('Bass', 3), ...numbered('Bossa', 3), ...numbered('Pop', 5), 'Finale'];
const DAMP = [200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000].map((n) => `${n} Hz`).concat('Bypass');
/** The setting of each type that the expression pedal moves (marked # in the manual). */
const PEDAL_SLOT = [10, 0, 0, 1, 10, 1, 4, 4, 6, 7, 1, 3, 1, 3, 3, 4, 5, 5, 3, 8, 0, 1, 1, 2, 5, 0, 0, 0, 0, 0, 0, 3, 3, 3, 1, 1, 5, 1, 1, 5];
/** The JV-1080 also takes note lengths (116-125) for these delay times and the step rate; the GR-33 does not. */
const SHORTER = { 15: [4], 18: [0, 1, 2], 19: [0, 1, 2, 3] };
export function fxLook(type, slot) { const x = efxLook(type, slot); return SHORTER[type]?.includes(slot) ? { ...x, max: 115, ...(x.options ? { options: x.options.filter(([v]) => v <= 115) } : {}) } : x; }
const fxValues = (type, from) => SLOTS.map((i) => { const x = fxLook(type, i); return x.hidden ? 0 : clamp(from[i], x.min, x.max); });
const freshFx = (d) => { d.set(fxValues(d[FX], efxFirst(d[FX])), FX + 1); return d; };

const tone = (n, group, o) => [
  { ...S.toneOf(n, group, o, TONES) }, around(`attack${n}`, 'Attack', group, o + 2), around(`release${n}`, 'Release', group, o + 3), around(`bright${n}`, 'Brightness', group, o + 4), ...S.transposes(`trans${n}_`, G[`trans${n}`], o + 5),
];
const sendPair = (key, group, value, on, from) => byString(key, group, value, (k, l, g, o) => ({ ...knob(k, l, g, o, 0, 127, { format: (v) => String(v + from) }), dynamic: (d) => (d[on + o - value] ? {} : { hidden: true }) }))
  .flatMap((p, i) => [onOff(`${key}On${i + 1}`, `String ${i + 1} sends`, group, on + i, { relayout: true, ...(key === 'prog' ? {} : { like: `progOn${i + 1}` }) }), p]);
const inPan = (d) => (d[0x0e] < 2 ? {} : { hidden: true });
export const PARAMS = [
  ...tone(1, G.tone1, 0x42), ...tone(2, G.tone2, 0x4e),
  knob('level', 'Patch level', G.mix, 0x0c, 0, 100), around('balance', 'Balance 1st / 2nd', G.mix, 0x59, { help: '-50: only the 1st tone. +50: only the 2nd' }),
  ...byString('layer', G.layer, 0x5a, (k, l, g, o) => pick(k, l, g, o, S.LAYERS, { help: HELP.layer })),
  pick('feel', 'Play feel', G.play, 0x0d, S.FEELS, { help: HELP.feel }), pick('chromatic', 'Chromatic', G.play, 0x10, S.CHROMATICS, { help: HELP.chromatic }),
  pick('panMode', 'Pan mode', G.pan, 0x0e, ['Tones together', 'Tones opposite', ...S.PANS], { relayout: true }), around('pan', 'Pan', G.pan, 0x0f, { dynamic: inPan }),
  pick('wah', 'Pedal 1: wah', G.pedals, 0x11, S.WAHS, { help: HELP.wah }), pick('glide', 'Pedal 2: glide', G.pedals, 0x12, GLIDES, { help: HELP.glide }),
  pick('hold', 'Pedal 3: hold', G.pedals, 0x13, S.HOLDS, { help: HELP.hold }), pick('holdArp', 'Pedal 3 with arpeggio', G.pedals, 0x14, S.ARP_HOLDS, { help: HELP.arpHold }),
  pick('ctrl', 'CTRL pedal', G.pedals, 0x15, ['Harmony / arpeggio control', 'Multi-effect bypass']), pick('exp', 'EXP pedal', G.pedals, 0x16, PEDAL, { control: 'list' }),
  pick('fxOn', 'Used by', G.mfx, 0x6a, ['Off', '1st tone', '2nd tone', 'Both tones']),
  pick('fxType', 'Type', G.mfx, FX, JV1080_EFX.map((t) => t[0]), { relayout: true, sent: 13, fresh: freshFx, after: (d) => { freshFx(d); return null; }, help: 'A new type starts with its own first values' }),
  ...SLOTS.map((i) => ({ ...knob(`mfx${i + 1}`, `Parameter ${i + 1}`, G.mfx, FX + 1 + i, 0, 127), dynamic: (d) => { const x = fxLook(d[FX], i); return PEDAL_SLOT[d[FX]] === i ? { ...x, help: 'The EXP pedal moves this at "Multi-effect parameter"' } : x; } })),
  pick('reverbType', 'Type', G.reverb, 0x60, REVERB_TYPES, { relayout: true }), knob('reverbSend', 'Send level', G.reverb, 0x61, 0, 127), knob('reverbTime', 'Time', G.reverb, 0x62, 0, 127),
  pick('reverbDamp', 'HF damp', G.reverb, 0x63, DAMP), knob('delayFeedback', 'Delay feedback', G.reverb, 0x64, 0, 127, { dynamic: (d) => (isDelay(d) ? {} : { hidden: true }) }),
  knob('choSend', 'Send level', G.chorus, 0x65, 0, 127), knob('choRate', 'Rate', G.chorus, 0x66, 0, 127), knob('choDepth', 'Depth', G.chorus, 0x67, 0, 127), knob('choDelay', 'Pre-delay', G.chorus, 0x68, 0, 127), knob('choFeedback', 'Feedback', G.chorus, 0x69, 0, 127),
  onOff('haOn', 'Harmony / arpeggio', G.arp, 0x78), pick('haType', 'Select', G.arp, 0x79, [...S.HARMONIES, ...S.ARPEGGIOS], { relayout: true }),
  pick('harmStyle', 'Interval', G.harmony, 0x7a, S.STYLES), pick('harmKey', 'Key', G.harmony, 0x7b, S.KEYS), onOff('harmRemote', 'Key by MIDI', G.harmony, 0x7c, { help: HELP.remote }),
  knob('arpTempo', 'Tempo', G.pattern, 0, 50, 250, { ...wide(0x7d) }), pick('arpPattern', 'Pattern', G.pattern, 0x7f, PATTERNS),
  ...sendPair('prog', G.prog, 0x17, 0x1d, 1), ...sendPair('msb', G.cc0, 0x23, 0x29, 0), ...sendPair('lsb', G.cc32, 0x2f, 0x35, 0), ...S.transposes('midiTrans', G.midiTrans, 0x3b),
];
const SECTIONS = [
  { key: 'tones', label: 'Tones', groups: [G.tone1, G.tone2, G.mix, G.layer, G.trans1, G.trans2] }, { key: 'play', label: 'Playing', groups: [G.play, G.pan, G.pedals] },
  { key: 'fx', label: 'Effects', groups: [G.mfx, G.reverb, G.chorus] }, { key: 'arp', label: 'Arpeggio', groups: [G.arp, G.pattern, G.harmony] }, { key: 'midi', label: 'MIDI out', groups: [G.prog, G.cc0, G.cc32, G.midiTrans] },
];
for (const p of PARAMS) p.section = SECTIONS.find((s) => s.groups.includes(p.group)).key;

const Y = { tune: 'Tuning and output', midi: 'MIDI', panel: 'Panel' };
export const SYSTEM_PARAMS = [
  knob('tune', 'Master tune', Y.tune, 2, 0, 126, { format: (v) => `${(427.4 + v / 5).toFixed(1)} Hz` }), pick('output', 'Output', Y.tune, 0, ['Line', 'Guitar amp']), onOff('ampSim', 'Guitar amp simulator', Y.tune, 3), pick('guitar', 'Guitar in use', Y.tune, 1, S.upTo(4).map((i) => `Guitar ${i + 1}`)),
  pick('channel', 'Basic channel', Y.midi, 6, S.CHANNELS, { help: HELP.mode }), pick('bend', 'Bend range', Y.midi, 4, S.BENDS), onOff('thin', 'Thin bend data', Y.midi, 5), onOff('bendReq', 'Send bend range', Y.midi, 10), onOff('volSend', 'Send volume (CC 7)', Y.midi, 11),
  pick('buttons', 'S1 / S2 buttons', Y.panel, 7, ['Normal', 'Select patches']), pick('dial', 'Dial', Y.panel, 8, ['Patch and value', 'Value only']), pick('display', 'Patch numbers', Y.panel, 9, ['Group, bank, number', 'Decimal']), ...S.senses(12),
];

// ------------------------------------------------------------------ start values: our own
const NAME = byteName({ length: 12 });
function start(tone1 = 0, tone2 = 304, more = {}) {
  const d = new Uint8Array(SIZE); NAME.set(d, 'Init'); d.set([100, 0, 0, 64, 0, 0, 7, 0, 0, 0, 0], 0x0c); d.fill(64, 0x3b, 0x41);
  for (const [o, t] of [[0x42, tone1], [0x4e, tone2]]) { d.set([t & 127, t >> 7, 64, 64, 64], o); d.fill(64, o + 5, o + 11); }
  d[0x59] = 64; d.fill(1, 0x5a, 0x60); d.set([4, 40, 64, 17, 0, 0, 40, 40, 20, 0], 0x60); freshFx(d); d[0x7d] = 120; d[0x7a] = 7;
  for (const [o, v] of Object.entries(more)) d[o] = v; return d;
}
export const initPatch = () => start();
export const initSystem = () => { const d = new Uint8Array(SYSTEM); d[2] = 63; d[4] = 6; d[8] = 0; d.fill(4, 12); return d; };
const DEMO = [['Two Pianos', 0, 6, 3], ['Steel Strings', 63, 303, 3], ['Slow Air', 332, 296, 3], ['Low Line', 112, 104, 1], ['Horn Players', 172, 177, 3], ['Bell Tower', 35, 41, 4]];
const demo = () => upTo(S.PATCHES).map((i) => { const [name, a, b, layer] = DEMO[i % DEMO.length], d = start(a, b, { 0x60: i % 8, 0x61: 20 + (i % 60) }); d.fill(layer, 0x5a, 0x60); if (i % 4 === 1) { d[0x6a] = 3; d[FX] = (i * 3) % 40; freshFx(d); } return NAME.set(d, `${name.slice(0, 9)}${i < DEMO.length ? '' : ` ${1 + Math.floor(i / DEMO.length)}`}`); });

const amount = (e, max = 127) => clamp((typeof e.level === 'number' ? e.level : 0.4) * max, 0, max), KIND = { pan: 7, delay: 6, hall: 4, room: 0 };
const OPEN = 'press [SYSTEM], then [PARAMETER] until BULK LOAD shows';
const built = S.guitarSynth({
  id: 'roland-gr-33', model: 0x30, blocks: [[1, 2, SIZE]], systemSize: SYSTEM, least: 3,
  /** Bytes that are no start of a parameter: a name, a tone number, the effect settings and the tempo go from their first byte. */
  inside: (base, a) => base > 0 && ((a > 0 && a < 12) || a === 0x43 || a === 0x4f || (a > FX + 1 && a < 0x78) || a === 0x7e),
  params: PARAMS, systemParams: SYSTEM_PARAMS, sections: SECTIONS.map(({ key, label }) => ({ key, label })), layout: SECTIONS.flatMap((s) => s.groups), systemLayout: [Y.tune, Y.midi, Y.panel, ...upTo(4).map((g) => `Pickup sensitivity, guitar ${g + 1}`)],
  initPatch, initSystem, demo, tones: TONES, presets: PRESETS, gate: 'BULK LOAD', open: OPEN, write: '[WRITE]', initTitle: 'A plain piano patch',
  /** The effect settings in the range of their type. */
  settle: (d) => { d.set(fxValues(d[FX], d.slice(FX + 1, FX + 13)), FX + 1); return d; },
  name: (d) => NAME.get(d), setName: (d, text) => NAME.set(d, text), nameField: { ...NAME, help: 'Up to 12 characters' },
  generator: true,
  groups: [[1, 'Piano'], [7, 'Electric piano'], [18, 'Organ'], [35, 'Bell'], [45, 'Mallet'], [49, 'Ethnic'], [57, 'Guitar'], [89, 'Plucked'], [104, 'Bass'], [136, 'Flute'], [143, 'Reed'], [173, 'Brass'], [204, 'Synth Lead'], [247, 'Synth'], [275, 'Hit'], [285, 'Vocal'], [303, 'Strings'], [323, 'Synth Pad'], [350, 'Sound Effects'], [372, 'Combination'], [379, 'Drums']],
  effects: {
    read: (d, { get }) => ({ ...(get(d, 'reverbSend') ? { [isDelay(d) ? 'delay' : 'reverb']: { type: REVERB_TYPES[d[0x60]], level: get(d, 'reverbSend') / 127 } } : {}), ...(get(d, 'choSend') ? { chorus: { type: 'Chorus', level: get(d, 'choSend') / 127 } } : {}) }),
    write: (d, { set }, fx, r) => {
      const main = fx.reverb?.type ? fx.reverb : fx.delay?.type ? fx.delay : null; set(d, 'reverbSend', main ? amount(main) : 0, 'Reverb'); set(d, 'choSend', fx.chorus?.type ? amount(fx.chorus) : 0, 'Chorus');
      if (main) { set(d, 'reverbType', Math.max(REVERB_TYPES.indexOf(main.type), 0) || KIND[S.reverbKind(main === fx.delay && !/pan/i.test(main.type) ? 'delay' : main.type)], 'Reverb type'); if (isDelay(d)) set(d, 'delayFeedback', 40); }
      if (fx.reverb?.type && fx.delay?.type) r.dropped.push('Delay: the unit has a reverb or a delay, not both');
    },
  },
  identity: [0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x30, 1, 0, 0, 0, 0, 0, 0, 0xf7],
  coverage: 'Edits the patches and the system, stores the 128 user patches and selects the presets. The unit takes and sends data only while it shows BULK LOAD.',
  unitSetup: [
    { name: 'BULK LOAD', value: 'Shown on the display', where: 'Press [SYSTEM], then [PARAMETER] until BULK LOAD shows.', need: 'reading, editing, sending and storing.', required: true, more: 'Press [PLAY] to play again. After one patch was stored, also press [WRITE] on the unit to keep it.' },
    { name: 'BASIC CHANNEL', value: 'The MIDI channel selected here', where: 'Press [SYSTEM], then [PARAMETER] until BASIC CHANNEL shows.', need: 'patch selection.', required: true, more: 'Mono 1-11 uses six channels from this one up, one for each string. Poly 1-16 uses one channel.' },
  ],
  panelDump: 'Press [SYSTEM], [PARAMETER] to BULK DUMP, turn [VALUE] to All, then press [WRITE]',
});
export default built.def;
export const _test = { M: built.M, fxLook, PEDAL_SLOT };
