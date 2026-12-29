// Modal Argon8 (Argon8M, Argon8X): the wavetable model. See modal-electronics-common.js.
import { TYPED, modal, bigCommon, row, lfo, evenly, LFO1, LFO2, spreadRow } from './modal-electronics-common.js';
import { CENTER } from './cc-live.js';

const SCREEN = 'The screen of the unit shows the name', SHAPE = { shape: { help: 'Sweeps through sine, sawtooth, square and sample & hold' } };
const osc = (n, tune, shape, bank, mod, banks) => [
  row(`osc${n}.bank`, 'osc', `Oscillator ${n}`, 'Wave bank', bank, { ...TYPED, help: `${banks}. ${SCREEN}` }), row(`osc${n}.wave`, 'osc', `Oscillator ${n}`, 'Wave', shape, { def: 127, help: 'Moves through the 5 waves of the bank' }), row(`osc${n}.mod`, 'osc', `Oscillator ${n}`, 'Wave modifier', mod, { ...TYPED, help: `32 modifiers. ${SCREEN}` }),
  row(`osc${n}.tune`, 'osc', `Oscillator ${n}`, 'Tune', tune, { ...CENTER, help: 'Up to 2 octaves each way, at useful intervals' }), row(`osc${n}.fine`, 'osc', `Oscillator ${n}`, 'Fine', tune + 1, { ...CENTER, help: 'Up to 100 cents each way' }),
];
export default modal({
  id: 'modal-electronics-argon8', name: 'Argon8', patches: 500, banked: true, never: [69, 72],
  coverage: "Edits every setting of an Argon8 patch that has a controller, live and both ways: oscillators, filter, envelopes, LFOs, the eight mod slots, arpeggiator. The three effects, drift, width, vintage and the fixed mod routes have none. Banks, wave modifiers, sources and destinations are numbers: the manual gives no list with values. The names of filter, envelope, delay and oscillator modes are spread evenly over their values, as on the maker's other models.",
  where: 'Page/Param: Settings - MIDI, Channel', more: 'DIN In Filters on the same page must let CC through, as they do from the factory.',
  rows: [
    ...osc(1, 14, 16, 62, 3, '36 banks'), ...osc(2, 30, 17, 63, 13, '40 banks, the last 4 are pulse width and noise'),
    row('osc.mix', 'osc', 'Both oscillators', 'Mix', 18, { ...CENTER, def: 0, help: 'Left oscillator 1, right oscillator 2' }), row('osc.amount', 'osc', 'Both oscillators', 'OscMod', 19), row('osc.mode', 'osc', 'Both oscillators', 'OscMod mode', 21, evenly('Phase Modulation', 'Ring Modulation', 'Amp Modulation', 'Hard Sync', 'Wind Sync', 'Shaper', 'Inverter', 'Sync RM')), spreadRow('osc', 'Both oscillators'),
    ...lfo(1, LFO1, SHAPE), ...lfo(2, LFO2, SHAPE), row('fx.dist', 'fx', 'Effects', 'Distortion', 12, { help: 'With the ladder and Sallen-Key filters it is the drive of the filter' }),
    ...bigCommon({ fx3: true, dests: 52, sources: 'LFO1, LFO2, EG, Note, Velo, Expr, AftT, X+, X-, Y+, Y-', filters: ['Standard', 'Standard Notch', 'Classic', 'Classic Notch', 'Ladder', 'Ladder Hybrid', 'Ladder Phaser', 'Sallen-Key'] }),
  ],
  traits: { engine: 'wave' },
});
