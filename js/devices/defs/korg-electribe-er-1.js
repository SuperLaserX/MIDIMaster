// Korg ELECTRIBE R, ER-1 (1999): the knobs of the synthesizer section by NRPN, live in both directions. The numbers are from the list of the midi.guide
// project, the way they are sent from the owner's manual; neither gives the layout of the pattern dumps, and no program was read. docs/devices/korg-electribe-er-1.md
import { openTable } from './cc-unknown.js';
import { CENTER } from './cc-live.js';
import { analogTranslator } from './cc-analog-translate.js';

const nr = (key, group, label, n, more) => ({ key, section: 'all', group, label, nrpn: [2, n], ...more }), list = (...t) => ({ options: t.map((x, i) => [i, x]) });
const onoff = (...a) => ({ ...nr(...a), onoff: true, options: [[0, 'Off'], [127, 'On']], control: 'switch' });
const CMID = { ...CENTER, format: (v) => (v > 64 ? `+${v - 64}` : String(Math.max(1, v) - 64)) }, OUT = { generator: false };
export const PART = [
  nr('o.pitch', 'Oscillator', 'Pitch', 2, { def: 40, help: 'The list gives no scale: tune it by ear' }), nr('o.wave', 'Oscillator', 'Wave', 3, { def: 0, options: [[0, 'Sine'], [127, 'Triangle']] }),
  nr('o.type', 'Oscillator', 'Modulation type', 4, { def: 0, ...list('Saw', 'Square', 'Triangle', 'Random', 'Noise decay', 'Decline ramp') }), nr('o.speed', 'Oscillator', 'Modulation speed', 5, { def: 40 }), nr('o.depth', 'Oscillator', 'Modulation depth', 6, CMID),
  nr('a.decay', 'Amplifier', 'Decay', 8, { def: 50 }), nr('a.level', 'Amplifier', 'Level', 7, { def: 100 }), nr('a.pan', 'Amplifier', 'Pan', 1, CMID), nr('a.boost', 'Amplifier', 'Low boost', 0, { def: 0 }),
  nr('a.motion', 'Motion sequence', 'Motion sequence', 9, { def: 0, ...OUT, ...list('Off', 'Smooth', 'Trigger hold') }),
];
export const PATTERN = [
  nr('d.type', 'Delay', 'Type', 107, { def: null, ...list('0', '1', '2'), help: 'Plain, motion sequence or tempo delay. The list does not say which number is which' }), nr('d.depth', 'Delay', 'Depth', 100, { def: 0 }), nr('d.time', 'Delay', 'Time', 101, { def: 64 }),
  onoff('ring1', 'Ring modulator', 'Synth 1 and 2', 102, { def: 0 }), onoff('ring2', 'Ring modulator', 'Synth 4 and audio in', 103, { def: 0 }),
  nr('mute.synth', 'Mute', 'Synth parts', 109, { def: 0, max: 15 }), nr('mute.pcm', 'Mute', 'Drum samples and audio inputs', 110, { def: 0, options: [[0, 'none'], [63, 'all']], help: 'Six parts. The list does not say which bit is which part, so here all or none' }),
];
const part = openTable(PART), pattern = openTable(PATTERN), MUTE = 'mute.synth';
/** The four synth parts share one message: four switches on its bits. */
const mutes = [0, 1, 2, 3].map((b) => ({ key: `mute${b + 1}`, section: 'all', group: 'Mute', label: `Synth ${b + 1}`, options: [[0, 'plays'], [1, 'muted']], control: 'switch', offset: 2 * PATTERN.findIndex((r) => r.key === MUTE), size: 2, generator: false,
  get: (d) => ((pattern.value(d, MUTE) ?? 0) >> b) & 1, set: (d, v) => pattern.set(d, MUTE, ((pattern.value(d, MUTE) ?? 0) & ~(1 << b)) | ((v ? 1 : 0) << b)), send: (_v, ctx, d) => pattern.params.find((p) => p.key === MUTE).send(0, ctx, d) }));
const GROUPS = 'ABCD', patternName = (i) => `${GROUPS[i >> 6]}${String((i & 63) + 1).padStart(2, '0')}`;
export const select = (n, ch) => [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, n >> 7], [0xc0 | ch, n & 127]];
const choose = (blank) => ({ label: 'Select a pattern...', title: 'Selects a stored pattern. All settings are "?" then', run: async (api) => {
  const f = await api.form('Select a pattern', [{ key: 'n', label: 'Pattern', type: 'select', value: '0', options: Array.from({ length: 256 }, (_, i) => ({ value: String(i), label: patternName(i) })) }], 'Select', 'Changes that you have not written on the unit are lost.');
  if (f) { for (const m of select(Math.max(0, Math.min(255, Number(f.n) || 0)), part.channel(api.ctx) & 15)) api.send(m); api.setData(blank()); }
} });
const translate = analogTranslator({ id: 'korg-electribe-er-1', label: 'ER-1', table: part, map: { osc: [{ wave: { key: 'o.wave', list: [[0, 'sine'], [127, 'triangle']] } }], amp: { level: 'a.level', env: [null, 'a.decay'] }, lfo: [{ rate: 'o.speed', wave: { key: 'o.type', list: [[0, 'saw'], [1, 'square'], [2, 'triangle'], [3, 'sample-hold'], [4, 'noise']] } }] } });
const patternPage = pattern.page({ key: 'pattern', page: 'Pattern', icon: '▤', label: 'Pattern', unit: 'ER-1', generator: false, mainlib: false, layout: pattern.live.groups.map((group) => ({ group })), actions: [choose(pattern.init)] });

export default {
  coverage: 'The knobs of the ER-1\'s synthesizer section for the part that is selected on it, the delay, the ring modulators and the mutes, live in both directions. Built from the list of the midi.guide project and the owner\'s manual, not checked with the unit\'s own program or on hardware. The steps of a pattern are edited on the unit: its dumps are only kept as they come.',
  fromDocs: true, deviceId: false, identity: false, recognise: () => false, isOwn: () => false, requests: [],
  credits: { text: 'The NRPN list comes from the midi.guide project. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' },
  unitSetup: [{ name: 'MIDI ch', value: 'the channel on this page (new unit: 10)', where: 'MIDI mode', need: 'everything.', required: true }, { name: 'MIDI Filter "C"', value: 'O', where: 'MIDI mode', need: 'every setting.', required: true, more: 'C lets controllers through, P program changes, E dumps.' }, { name: 'Mode', value: 'Pattern', where: 'mode keys', need: 'every setting.', required: true }],
  panelDump: { text: 'In MIDI mode choose the dump of all data and start it', quiet: 4000, expect: 1 },
  simulate: () => { const a = part.simulate(), b = pattern.simulate(); return { state: { part: a.state, pattern: b.state }, handle: (m) => { a.handle(m); return b.handle(m); } }; },
  objects: [
    part.page({ key: 'part', page: 'Part', icon: '◆', label: 'Part', unit: 'ER-1', note: 'Edits the part whose key is lit on the ER-1. After you press another part key, choose "Set all to ?". The parts with samples and the audio inputs have only some of these knobs.', layout: part.live.groups.map((group) => ({ group })), actions: [choose(part.init)], ...translate }),
    { ...patternPage, params: patternPage.params.flatMap((p) => (p.key === MUTE ? mutes : [p])) },
  ],
  midiNotes: ['Notes that play the parts of a new unit: 36, 38, 40, 41 synth 1 to 4, 43 and 45 audio in, 42 and 46 hi-hat, 49 crash, 39 clap.', 'This editor sends NRPN only: nothing that stores. Write the pattern on the ER-1 to keep it.'],
  _test: { part, pattern, mutes, patternName },
};
