// Ensoniq EPS-16 PLUS: what its settings have of their own, from its OS disk; the shared part is ensoniq-sampler-params.js.
import { samplerParams } from './ensoniq-sampler-params.js';

const put = (l, changes) => l.map((p) => (changes[p.key] ? { ...p, ...(typeof changes[p.key] === 'function' ? changes[p.key](p) : changes[p.key]) } : p));
const choices = (options) => ({ options, min: 0, max: options.length - 1 });
const OUTS = 'BUS1 JUST REVERB|BUS2 MORE REVERB|BUS3 ALSO REVERB|AUX1|ROTATE';
const P = samplerParams({
  mods: 'LFO|RANDM|ENV1|ENV2|PR+VL|VEL|VEL 1|VEL 2|KBD|PITCH|WHEEL|PEDAL|XCTRL|PRESS|WL+PR|OFF', outs: OUTS, clickOuts: 'BUS1|BUS2|BUS3|AUX1',
  lfos: 'TRIANGL|SIN/TRI|SINWAVE|POS/TRI|POS/SIN|SWTOOTH|SQUARE',
  pitches: [21, 108], // its display knows no key outside A0 to C8
  wave: (l, { list, outside }) => put(l, {
    ...Object.fromEntries([1, 2, 3].flatMap((e) => [[`env${e}mode`, choices(list('NORMAL|CYCLE|REPEAT'))], [`env${e}scale`, { min: 0 }]])),
    lfoMode: { ...choices(list('RESET OFF|RESET ON|HUMANIZE')), label: 'LFO mode', raw: undefined, dynamic: undefined }, lfoRate: { label: 'Speed' }, root: (p) => { const o = p.options.filter(([k]) => k >= 21 && k <= 108); return { options: o, min: 21, max: 108, dynamic: (d) => outside(d[p.offset], o) }; },
    lfoDepthMod: { label: 'LFO mod' }, lfoDepthAmt: { label: 'LFO mod amount' }, noiseRate: { label: 'Random freq', group: 'Random' }, noiseAmt: { label: 'Random amt', group: 'Random' },
  }),
  layer: (l) => l.filter((p) => p.key !== 'stereo'), // the wavesamples here are mono
  instrument: (l) => put(l, { octave: { label: 'Trns oct' }, semi: { label: 'Trns semi' } }),
  system: (l, { make, list, ON }) => {
    const S = make('System', 'system', 13), M = make('MIDI', 'midi', 13), more = (key, ...p) => { const k = l.findIndex((q) => q.key === key) + 1; l = [...l.slice(0, k), ...p, ...l.slice(k)]; };
    l = l.filter((p) => !['foot', 'enterKey'].includes(p.key));
    more('pedal', S.list('sustainSw', 'Sustain ft sw', 0x0d, 0, list('SUSTAIN|PATCH SL')), S.list('auxSw', 'Aux ft sw', 0x0e, 0, list('OFF|START/STOP|PATCH SEL')));
    more('loopFind', S.list('fxBus2', 'FX send bus2', 4, 0, ON), S.list('fxBus3', 'FX send bus3', 0x10, 0, ON));
    more('inMode', M.list('controllers', 'MIDI controllers', 0x11, 0, ON));
    return l;
  },
});
export default P;
