// Novation Circuit Mono Station: every setting of a sound that the maker's MIDI parameter list gives. The unit does not tell its values, and
// its SysEx is not described. Its program was not opened: fromDocs. See docs/devices/novation-circuit-mono-station.md.

import { liveTable, names, num, ONOFF, CENTER, CENTER8, chan } from './cc-live.js';
import { monoTranslator } from './novation-circuit-mono-station-translate.js';

const N = 'Circuit Mono Station', MID = { ...CENTER, max: 127 }, WIDE = { ...CENTER8, max: 255 };
const FADER = { control: 'fader' };
/** Oscillator 2 has a channel of its own; everything else goes to the channel of oscillator 1. */
const osc2 = (ctx) => ctx?.settings?.circuitMono?.osc2 ?? 1;
const RATES = ['64 beats', '48 beats', '42 beats', '36 beats', '32 beats', '30 beats', '28 beats', '24 beats', '21 2/3 beats', '20 beats', '18 2/3 beats', '18 beats', '16 beats', '13 1/3 beats', '12 beats', '10 2/3 beats', '8 beats', '6 beats', '5 1/3 beats', '4 beats', '3 beats', '2 2/3 beats',
  '2nd', '4th dotted', '1 1/3 beats', '4th', '8th dotted', '4th triplet', '8th', '16th dotted', '8th triplet', '16th', '16th triplet', '32nd', '32nd triplet'];
const TO = ['oscillator 1 pitch', 'oscillator 1 pulse width', 'oscillator 2 pitch', 'oscillator 2 pulse width', 'amp', 'filter frequency', 'distortion', 'Aux CV'];
const FROM = [['Envelope', 'env', [[12, 44], 41, [13, 45], 33, null, [14, 46], 103, 104]], ['LFO', 'lfo', [[28, 60], 73, [3, 35], 34, 78, [17, 49], 108, 109]],
  ['Mod sequencer', 'seq', [[15, 47], 118, [19, 51], 38, 119, [31, 63], 111, 116]], ['Velocity', 'vel', [115, 107, 9, 36, 112, 113, 105, 89]]];
const osc = (i, o) => ({
  rows: [['wave', 'Waveform', { cc: o[0], options: names('Sine', 'Triangle', 'Saw', 'Pulse'), def: 2 }], ['range', 'Range', { cc: o[1], options: names("16'", "8'", "4'", "2'"), def: 1 }],
    ['octave', 'Keyboard octave', { cc: o[2], options: Array.from({ length: 12 }, (_, k) => [58 + k, k > 6 ? `+${k - 6}` : String(k - 6)]), def: 64 }],
    ['coarse', 'Coarse', { cc8: o[3], ...WIDE, help: 'One octave down to one octave up over the whole range' }], ['fine', 'Fine', { cc8: o[4], ...CENTER8, max: 200, def: 100, format: (v) => (v > 100 ? `+${v - 100}` : String(v - 100)), parse: (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(t); return m ? Number(m[1]) + 100 : null; }, unit: 'ct' }],
    ['width', 'Pulse width', { cc: o[5], ...MID }], ['glide', 'Glide', { cc: o[6], format: (v) => (v ? String(v) : 'Off') }]]
    .map(([k, label, x]) => ({ key: `osc${i}.${k}`, section: 'osc', group: `Oscillator ${i}`, label, ...x, ...(i === 2 ? { ch: osc2 } : {}) })),
}).rows;
export const ROWS = [
  ...osc(1, [80, 70, 117, [27, 59], [26, 58], 39, 5]), ...osc(2, [81, 75, 76, [30, 62], [29, 61], 79, 37]),
  { key: 'osc.sync', section: 'osc', group: 'Both oscillators', label: 'Oscillator sync', cc: 110, ...ONOFF },
  ...[['osc1', 'Oscillator 1', [20, 52], 255], ['osc2', 'Oscillator 2', [21, 53]], ['sub', 'Sub oscillator', [22, 54]], ['noise', 'Noise', [23, 55]], ['audio', 'Audio in', [25, 57]], ['ring', 'Ring mod', [24, 56]]].map(([k, label, cc8, def = 0]) => ({ key: `mix.${k}`, section: 'mix', group: 'Mixer', label, cc8, def, ...FADER })),
  { key: 'mix.master', section: 'mix', group: 'Mixer', label: 'Master', cc: 7, def: 100, ...FADER },
  { key: 'flt.freq', section: 'mix', group: 'Filter', label: 'Frequency', cc8: [16, 48], def: 255 }, { key: 'flt.reso', section: 'mix', group: 'Filter', label: 'Resonance', cc: 71 }, { key: 'flt.drive', section: 'mix', group: 'Filter', label: 'Overdrive', cc: 114 },
  { key: 'flt.shape', section: 'mix', group: 'Filter', label: 'Shape', cc: 84, options: names('Low pass', 'Band pass', 'High pass') },
  { key: 'flt.slope', section: 'mix', group: 'Filter', label: 'Slope', cc: 40, options: names('12 dB', '24 dB'), def: 1, help: 'The maker\'s list gives 0 and 1 without names: this order is not checked' },
  { key: 'flt.bypass', section: 'mix', group: 'Filter', label: 'Bypass', cc: 83, options: names('Off', 'Noise', 'Oscillator 2', 'Noise and oscillator 2') },
  { key: 'flt.track', section: 'mix', group: 'Filter', label: 'Key tracking', cc: 69, options: names('0%', '15%', '30%', '45%', '60%', '75%', '90%', '100%'), def: 7 },
  { key: 'dist.level', section: 'mix', group: 'Distortion', label: 'Level', cc: 94 }, { key: 'dist.type', section: 'mix', group: 'Distortion', label: 'Type', cc: 95, options: names('Type I', 'Type II', 'Type III') },
  ...[['attack', 'Attack', 90, 2], ['decay', 'Decay', 91, 90], ['sustain', 'Sustain', 92, 127], ['release', 'Release', 93, 40]].map(([k, label, cc, def]) => ({ key: `env.${k}`, section: 'env', group: 'Envelope', label, cc, def, ...FADER })),
  { key: 'lfo.wave', section: 'env', group: 'LFO', label: 'Waveform', cc: 88, options: names('Triangle', 'Descending saw', 'Square', 'Sample and hold') }, { key: 'lfo.rate', section: 'env', group: 'LFO', label: 'Rate', cc8: [18, 50], def: 68 },
  { key: 'lfo.clock', section: 'env', group: 'LFO', label: 'Clock sync', cc: 86, ...ONOFF }, { key: 'lfo.sync', section: 'env', group: 'LFO', label: 'Sync rate', cc: 87, options: names(...RATES) }, { key: 'lfo.key', section: 'env', group: 'LFO', label: 'Key sync', cc: 43, ...ONOFF },
  ...FROM.flatMap(([from, k, ccs]) => ccs.map((c, i) => ({ key: `${k}.${i}`, section: 'mod', group: `${from} to`, label: TO[i][0].toUpperCase() + TO[i].slice(1), ...(c === null ? { cc: 42, options: num(2), def: 1, help: 'The amp takes 0 or 1 from the envelope' } : Array.isArray(c) ? { cc8: c, ...WIDE } : { cc: c, ...MID }) }))),
  { key: 'mod.selected', section: 'mod', group: 'Panel', label: 'Selected routing', cc: 102, options: FROM.flatMap(([from]) => TO.map((t) => `${from} to ${t}`)).map((t, i) => [i, t]), def: 13, help: 'What the Depth knob of the unit changes' },
];
const T = liveTable(ROWS);
/** The sound that the page starts from: one saw, open filter, the values of the maker's list. */
export const initSound = () => T.set(T.init(), 'env.sustain', 100);
const TR = monoTranslator(T, initSound);

function simulate() {
  const st = { sound: T.init() }, rx = T.receiver();
  return { state: st, handle(m) { const o = rx(m, st.sound, { channel: 0 }) ?? rx(m, st.sound, { channel: 1, settings: { circuitMono: { osc2: 1 } } }); if (o) st.sound = o; return m[0] === 0xf0 && m[1] !== 0x7e && m[1] !== 0x7f ? null : []; } };
}
const pick = (v, ctx) => Math.max(0, Math.min(14, Number(v) || 0));

export default {
  coverage: `Edits every setting of a ${N} sound that the maker's MIDI list gives, live. Built from that list, not checked with the unit's own program or on hardware. MIDI cannot read a sound: the page starts from Init. Left out: the envelope trigger and the category, whose controllers in the list would change other settings; patterns, sessions and stored patches have no published format.`,
  fromDocs: true, deviceId: false, identity: false,
  unitSetup: [
    { name: 'MIDI CC RX', value: 'On', where: 'Hold Shift while you switch the unit on: third pad of the bottom row. {play} Play leaves', need: 'everything this editor sends.', required: true, more: 'It is on when the unit leaves the factory. Switch off at the power switch, so that the unit keeps it.' },
    { name: 'MIDI channel', value: 'Osc 1: 1, Osc 2: 2', where: 'Hold Shift while you switch the unit on, press Osc 1 or Osc 2, then a pad of the top rows', need: 'everything this editor sends.', more: 'Other channels: choose that of Osc 1 in the editor, and use Channel of oscillator 2.' },
  ],
  minGap: 2, recognise: () => false, isOwn: () => false,
  simulate, requests: [],
  objects: [{
    key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: T.size, autoLoad: false, fetchOnOpen: false, init: initSound, params: T.params, cols: 3, name: () => '',
    sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'mix', label: 'Mixer and filter' }, { key: 'env', label: 'Envelope and LFO' }, { key: 'mod', label: 'Modulation matrix' }],
    layout: T.groups.map((group) => ({ group })),
    note: 'MIDI cannot read a sound, so the page starts from Init: a change sends that setting alone. Save sounds on the unit, or in the Head Library.',
    sendAll: { label: `Send to the ${N}`, title: 'Send every setting (heard at once, stored only when you save the patch on the unit)', memory: false, build: (d, ctx) => T.all(d, ctx) },
    receive: T.receiver(),
    actions: [
      { label: 'Init', title: 'Start from one plain saw (not sent until you change something or press Send)', run: (api) => api.setData(initSound()) },
      { label: 'Channel of oscillator 2', title: 'The channel that the unit uses for oscillator 2, when it is not 2', run: async (api) => {
        const f = await api.form('Channel of oscillator 2', [{ key: 'osc2', label: 'MIDI channel', type: 'select', value: String(osc2(api.ctx)), options: Array.from({ length: 15 }, (_, i) => ({ value: String(i), label: String(i + 1) })) }], 'Use', 'Oscillator 1 uses the channel selected for this device.');
        if (f) api.g.host.device.update({ circuitMono: { osc2: pick(f.osc2) } });
      } },
      { label: 'Select a patch...', title: 'Selects a stored patch on the unit. The page does not follow', run: async (api) => {
        const f = await api.form('Select a patch', [{ key: 'n', label: 'Patch', type: 'select', value: '0', options: Array.from({ length: 64 }, (_, i) => ({ value: String(i), label: String(i + 1) })) }], 'Select', 'The unit loads the patch. The editor cannot read it.');
        if (f) api.send([0xc0 | chan(api.ctx), Math.max(0, Math.min(63, Number(f.n) || 0))]);
      } },
    ],
    generator: true, toCommon: TR.toCommon, fromCommon: TR.fromCommon,
  }],
  midiNotes: ['Oscillator 1 receives on channel 1 and oscillator 2 on channel 2.', 'A program change 0-63 on the channel of oscillator 1 selects a patch; on channel 16 it selects a session.'],
  _test: { T },
};
