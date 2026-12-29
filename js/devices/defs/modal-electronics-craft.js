// Modal CRAFTsynth 2.0 and SKULPT: the small models; their manuals give the values of every list. See modal-electronics-common.js.
import { TYPED, modal, row, onoff, lfo, envelopes, slots, spreadRow, FROM63, LFO1, LFO2 } from './modal-electronics-common.js';
import { steps, CENTER, chan } from './cc-live.js';

const MORPH = { help: '0 low pass, 64 band pass, 127 high pass' };
const delay = [
  row('fx.dist', 'fx', 'Distortion', 'Distortion', 12), row('fx.delay', 'fx', 'Delay', 'Delay', 13), row('fx.time', 'fx', 'Delay', 'Time', 14, { def: 64, help: 'With MIDI sync: 8 steps of note lengths' }), row('fx.feedback', 'fx', 'Delay', 'Feedback', 15, { def: 40, help: 'Up to 90%' }), onoff('fx.sync', 'fx', 'Delay', 'MIDI sync', 55),
];
const filter = [row('flt.cutoff', 'flt', 'Filter', 'Cutoff', 34, { def: 127 }), row('flt.reso', 'flt', 'Filter', 'Resonance', 35), row('flt.morph', 'flt', 'Filter', 'Morph', 33, MORPH)];
const tune = [row('osc2.tune', 'osc', 'Oscillator 2', 'Tune', 30, { ...CENTER, help: 'Up to 4 octaves each way, at useful intervals' }), row('osc2.fine', 'osc', 'Oscillator 2', 'Fine', 31, { ...CENTER, help: 'Up to 1 semitone each way' })];
const RATE1 = { rate: { help: 'Without MIDI sync 0.02 to 32 Hz. With it: from 0 in steps of 8, 1/16, 1/8, 3/16, 1/4, 3/8, 1/2, 3/4, 1, 3/2, 2, 3, 4, 6, 8, 12, 16' } };
const RATE2 = { rate: { def: 40, help: 'Without MIDI sync up to 63 free, from 64 in steps of 8 the note: 1/8, 1/4, 1/2, 1, 1.5, 2, 2.5, 3 times. With it: 1/16, 1/8, 1/4, 1/2, 1, 5/4, 2, 4 in a beat' } };
const octave = row('voice.octave', 'voice', 'Voice', 'Octave', 40, { def: 43, ...TYPED, help: 'From -2 to +4' }), glide = row('voice.glide', 'voice', 'Voice', 'Glide', 5, { ...CENTER, help: 'Above the middle always, below it only from a held note' }), volume = row('perf.volume', 'voice', 'Performance', 'Headphone volume', 7, { def: 100, live: true });

const MODES = ['Phase Modulation', 'Window Sync', 'Ring Modulation', 'Triangle Wavefolder', 'De-Rez', 'Rise-Over-Run Phaseshaper', 'Glitchy Sine Waveshaper', 'Window Amp Sync', 'Frequency Modulation', 'Hard Sync', 'Min Modulation', 'Sine Wavefolder', 'Bit-Crush', 'Scrunch Phaseshaper', 'Lo-Fi Phaseshaper', 'Vocalized Sync'];
const SWEEP = { shape: { format: (v) => `${v} ${v < 33 ? 'Sine-Tri' : v < 65 ? 'Tri-Saw' : v < 97 ? 'Saw-Square' : 'Square-S&H'}`, parse: (t) => { const m = /(\d+)/.exec(t); return m ? Number(m[1]) : null; }, help: '0 sine, 32 triangle, 64 sawtooth, 96 square, 127 sample and hold' }, depth: { ...FROM63, def: 127 } };
export const craftsynth2 = modal({
  id: 'modal-electronics-craftsynth-2', name: 'CRAFTsynth 2.0', patches: 64, never: [],
  coverage: 'Edits every setting of a CRAFTsynth 2.0 patch that has a controller, live and both ways: oscillators, filter, envelopes, LFOs, effects, the eight mod slots. The wave banks, the depth of the mod envelope and the notes of the arpeggiator have none. The destinations and scales are numbers: the manual gives no list with values.',
  where: 'Hold PRESET and SHIFT for 3 seconds, then press + or -', more: 'The lit pad is the channel, 1 to 8. For 9 to 16 all pads are lit but one.',
  rows: [
    row('osc1.wave', 'osc', 'Oscillator 1', 'Wave', 16, { help: 'Moves through the 5 waves of the bank' }), row('osc2.wave', 'osc', 'Oscillator 2', 'Wave', 17, { help: 'Moves through the 5 waves of the bank' }), ...tune,
    row('osc.mix', 'osc', 'Both oscillators', 'Mix', 18, { ...CENTER, def: 0, help: 'Left oscillator 1, right oscillator 2' }), row('osc.amount', 'osc', 'Both oscillators', 'OSC-MOD', 19), row('osc.mode', 'osc', 'Both oscillators', 'Mod-Mode', 41, steps(...MODES.map((t, i) => [i * 8, t]))), spreadRow('osc', 'Both oscillators'),
    ...filter, ...envelopes({ big: false, mid: FROM63, mod: false }), ...lfo(1, LFO1, { ...RATE1, ...SWEEP }), ...lfo(2, LFO2, { ...RATE2, ...SWEEP }),
    ...slots({ dest: 101, mid: FROM63, max: 36, fixed: ['LFO1', 'LFO2', 'Mod envelope', 'Note', 'Velocity', 'Mod wheel', 'Expression', 'Aftertouch'], dests: '36 destinations. The manual does not say which number is which' }), ...delay,
    onoff('arp.on', 'arp', 'ARP-SEQ', 'ARP-SEQ', 58), row('voice.scale', 'voice', 'Pads', 'Scale', 73, { max: 7, options: Array.from({ length: 8 }, (_, i) => [i, String(i)]) }), row('voice.root', 'voice', 'Pads', 'Root note', 79, { def: 60, ...TYPED, help: 'A note number' }), glide, octave, volume,
  ],
  labels: { arp: 'Arpeggiator' }, traits: { engine: 'craft' },
});

const WAVES = { shape: steps([0, 'Sine'], [15, 'Sine, inverted'], [32, 'Triangle'], [48, 'Triangle, inverted'], [64, 'Ramp up'], [80, 'Ramp down'], [96, 'Square'], [121, 'Square, inverted']) };
const wave1 = (v) => (v < 22 ? 'Sine' : v < 43 ? 'Triangle' : v < 64 ? 'Saw' : `Pulse ${Math.round(50 - ((v - 64) / 63) * 45)}%`), wave2 = (v) => (v < 22 ? 'Sine' : v < 43 ? 'Triangle' : v < 64 ? 'Saw' : v < 86 ? 'Square' : 'Noise');
const shown = (f) => ({ format: (v) => `${v} ${f(v)}`, parse: (t) => { const m = /(\d+)/.exec(t); return m ? Number(m[1]) : null; } });
const TRANSPOSE = { min: 0, max: 120, def: 48, format: (v) => { const t = Math.round(v / 2) - 24; return t > 0 ? `+${t}` : String(t); }, parse: (t) => { const m = /[+-]?\d+/.exec(t); return m ? (Number(m[0]) + 24) * 2 : null; } };
export const skulpt = modal({
  id: 'modal-electronics-skulpt', name: 'SKULPT', patches: 128, never: [121],
  coverage: 'Edits every setting of a SKULPT patch that has a controller, live and both ways: oscillators, filter, envelopes, LFOs, effects, the eight mod slots, arpeggiator, and the length of the sequence. The mod sources and destinations are numbers: the manual gives no list with values, and it prints the same controllers for both, so the destinations use those of the published list (111 to 118). Notes and animations of a sequence have no controller.',
  where: 'Switch on with PRESET held: the pad that flashes is the channel. Press another pad', more: 'The controller that many programs use to reset (121) makes a random patch here. The editor never sends it.',
  rows: [
    row('osc1.wave', 'osc', 'Oscillator 1', 'Wave', 16, shown(wave1)), row('osc2.wave', 'osc', 'Oscillator 2', 'Wave', 17, shown(wave2)), ...tune,
    row('osc.mix', 'osc', 'Both oscillators', 'Mix', 18, { ...CENTER, def: 0, help: 'Left oscillator 1, right oscillator 2' }), row('osc.amount', 'osc', 'Both oscillators', 'FM', 19, CENTER), onoff('osc.ring', 'osc', 'Both oscillators', 'Ring mod', 53), spreadRow('osc', 'Both oscillators'),
    ...filter, ...envelopes({ big: false, mid: FROM63, amp: {} }), ...lfo(1, LFO1, { ...RATE1, ...WAVES }), ...lfo(2, LFO2, { ...RATE2, ...WAVES }),
    ...slots({ source: 101, dest: 111, mid: FROM63, max: 36, sources: { max: 7, help: 'In the manual: LFO1, LFO2, MOD-EG, Note, Velo, Aftt, ModW, Ext' }, dests: '37 destinations. The manual does not say which number is which' }),
    row('src.velo', 'mod', 'Depth of the sources', 'Velocity', 62, { ...FROM63, def: 127 }), row('src.note', 'mod', 'Depth of the sources', 'Note', 63, { ...FROM63, def: 127 }), row('src.touch', 'mod', 'Depth of the sources', 'Aftertouch', 65, { ...FROM63, def: 127 }), row('src.ext', 'mod', 'Depth of the sources', 'Ext', 66, { ...FROM63, def: 127 }), row('src.wheel', 'mod', 'Depth of the sources', 'Mod wheel', 96, { ...FROM63, def: 127 }), ...delay,
    onoff('arp.on', 'arp', 'Arpeggiator', 'Arpeggiator', 58), row('arp.division', 'arp', 'Arpeggiator', 'Division', 61, { ...steps([0, '1/32'], [16, '1/24'], [32, '1/16'], [48, '1/12'], [64, '1/8'], [80, '1/6'], [96, '1/4'], [112, '1/2']), def: 64 }), row('arp.octave', 'arp', 'Arpeggiator', 'Octaves', 59, steps([0, '1'], [32, '2'], [64, '3'], [96, '4'])), row('arp.direction', 'arp', 'Arpeggiator', 'Direction', 60, steps([0, 'Forwards'], [21, 'Backwards'], [42, 'Pendulum'], [63, 'Note forwards'], [84, 'Note backwards'], [105, 'Note pendulum'])), row('arp.swing', 'arp', 'Arpeggiator', 'Swing', 78, CENTER),
    row('seq.length', 'arp', 'Sequencer', 'Length', 67, { ...steps([0, '1 bar'], [32, '2 bars'], [64, '4 bars'], [96, '8 bars']), live: true }), onoff('seq.hold', 'arp', 'Sequencer', 'Hold step', 70, { live: true }), row('seq.loop', 'arp', 'Sequencer', 'Loop', 71, { options: [[0, 'Off'], [127, 'On']], stepped: true, control: 'switch', live: true, help: 'On sets the start of the loop, Off its end' }),
    ...[1, 2, 3, 4].map((i) => row(`seq.anim${i}`, 'arp', 'Sequencer', `Animation ${i}`, 79 + i, { live: true, control: 'cc', help: 'The number of the controller that this lane moves' })),
    row('voice.mode', 'voice', 'Voice', 'Voice mode', 9, { ...steps([0, 'Mono'], [43, 'Duo'], [86, 'Poly']), def: 86 }), glide, octave, onoff('voice.chord', 'voice', 'Voice', 'Chord', 21), volume, row('perf.transpose', 'voice', 'Performance', 'Transpose', 75, { ...TRANSPOSE, live: true }),
  ],
  actions: [{ label: 'Load a sequence...', title: 'Loads one of the 64 stored sequences', run: async (api) => {
    const f = await api.form('Load a sequence', [{ key: 'n', label: 'Sequence', type: 'select', value: '0', options: Array.from({ length: 64 }, (_, i) => ({ value: String(i), label: String(i + 1) })) }], 'Load', 'What you have not saved of the sequence that plays is lost.');
    if (f) api.send([0xb0 | chan(api.ctx), 0, Math.max(0, Math.min(63, Number(f.n) || 0))]);
  } }],
  traits: { engine: 'skulpt' },
});
