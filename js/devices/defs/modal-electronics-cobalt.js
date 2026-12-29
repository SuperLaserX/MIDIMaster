// Modal Cobalt8 (Cobalt8M, Cobalt8X) and Cobalt5S: the virtual analogue models. See modal-electronics-common.js.
import { TYPED, modal, bigCommon, row, lfo, onoff, LFO1, LFO2 } from './modal-electronics-common.js';
import { CENTER } from './cc-live.js';

const SCREEN = 'The screen of the unit shows the name', SHAPE = { shape: { ...TYPED, help: `Sine, Tri, Sqr, Ramp up, Ramp down, S+H, Slewed S+H. ${SCREEN}` } };
const osc = (n, tune, a, b, alg, count) => [
  row(`osc${n}.alg`, 'osc', `Oscillator ${n}`, 'Algorithm', alg, { ...TYPED, help: `${count} algorithms, the first is VA Sweep. ${SCREEN}` }), row(`osc${n}.a`, 'osc', `Oscillator ${n}`, 'Param A', a, { help: 'VA Sweep: sine, triangle, saw, square, pulse' }), row(`osc${n}.b`, 'osc', `Oscillator ${n}`, 'Param B', b, { help: 'VA Sweep: spread, from 64 in intervals' }),
  row(`osc${n}.tune`, 'osc', `Oscillator ${n}`, 'Tune', tune, { ...CENTER, help: 'Up to 2 octaves each way, at useful intervals' }), row(`osc${n}.fine`, 'osc', `Oscillator ${n}`, 'Fine', tune + 1, { ...CENTER, help: 'Up to 100 cents each way' }),
];
const oscs = (count) => [...osc(1, 14, 16, 19, 62, count), ...osc(2, 30, 17, 20, 63, count), row('osc.mix', 'osc', 'Both oscillators', 'Mix', 18, { ...CENTER, def: 0, help: 'Left oscillator 1, right oscillator 2' })];
const filters = ['Resonant Low Pass', 'Balanced Low Pass', 'Balanced High Pass', 'Balanced Phase'];
const text = (name, rest) => `Edits every setting of a ${name} patch that has a controller, live and both ways: oscillators, filter, envelopes, LFOs, the eight mod slots, arpeggiator. ${rest} have none. Algorithms, LFO shapes, sources and destinations are numbers: the manual gives no list with values. The names of the filter and envelope types are spread evenly over their values, as on the maker's other models.`;
const SETUP = { where: 'Page/Param: Settings - MIDI, Channel', more: 'DIN In Filters on the same page must let CC through, as they do from the factory.' };

export const cobalt8 = modal({
  id: 'modal-electronics-cobalt8', name: 'Cobalt8', patches: 500, banked: true, never: [69, 72], ...SETUP, coverage: text('Cobalt8', 'The three effects, drift, width and the fixed mod routes'),
  rows: [...oscs(34), ...lfo(1, LFO1, SHAPE), ...lfo(2, LFO2, SHAPE), ...lfo(3, { rate: 3, depth: 13, shape: 21 }, SHAPE), ...bigCommon({ fx3: true, dests: 55, sources: 'LFO1, LFO2, LFO3, EG, Note, Velo, Expr, AftT, X+, X-, Y+, Y-', filters })],
  traits: { engine: 'cobalt' },
});
export const cobalt5s = modal({
  id: 'modal-electronics-cobalt5s', name: 'Cobalt5S', patches: 300, banked: true, never: [69, 72], ...SETUP, coverage: text('Cobalt5S', 'The chorus and the delay, drift and the fixed mod routes'),
  rows: [...oscs(40), ...lfo(1, { ...LFO1, sync: 0 }, SHAPE), ...lfo(2, { ...LFO2, sync: 0 }, SHAPE), onoff('lfo.sync', 'lfo', 'Both LFOs', 'MIDI sync', 52), ...bigCommon({ fx3: false, dests: 41, sources: 'LFO1, LFO2, EG, Note, Velo, AftT, X+, X-, Y+, Y-, Z', filters })],
  traits: { engine: 'cobalt' },
});
