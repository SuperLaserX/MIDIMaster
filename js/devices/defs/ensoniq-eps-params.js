// Ensoniq EPS: what its settings have of their own, from its OS 2.49; the shared part is ensoniq-sampler-params.js.
import { samplerParams } from './ensoniq-sampler-params.js';

const MIDI = 12, SYSTEM = 13; // its pages of the parameter command: the MIDI settings lie where the EPS-16 PLUS has the effects
const PLACES = Array.from({ length: 8 }, (_, i) => `${'-'.repeat(i)}*${'-'.repeat(7 - i)}`), SOLO = Array.from({ length: 8 }, (_, i) => `SOLO OUT ${i + 1}`);
const choices = (options) => ({ options, min: 0, max: options.length - 1, listed: false, signed: false, format: undefined, raw: undefined, dynamic: undefined });
/** The settings named in `changes`, in that order. */
const pick = (l, changes) => Object.entries(changes).map(([key, c]) => { const p = l.find((q) => q.key === key); if (!p) throw new Error(`no setting ${key}`); return { ...p, ...(typeof c === 'function' ? c(p) : c) }; });
const without = (l, keys, changes = {}) => l.filter((p) => !keys.includes(p.key)).map((p) => (changes[p.key] ? { ...p, ...(typeof changes[p.key] === 'function' ? changes[p.key](p) : changes[p.key]) } : p));

/** A set of its own for each unit: the EPS and the rack EPS-M, which has no keys and so no TOUCH. */
export const epsParams = ({ rack = false } = {}) => samplerParams({
  plain: true, mods: 'LFO|RANDM|ENV1|ENV2|PR+VL|VEL|VEL 1|VEL 2|KBD|PITCH|WHEEL|PEDAL|XCTRL|PRESS|WL+PR|OFF', outs: '', clickOuts: '',
  lfos: 'TRIANGL|SIN/TRI|SINWAVE|POS/TRI|POS/SIN|SWTOOTH|SQUARE',
  pitches: [21, 108], // its display knows no key outside A0 to C8
  wave: (l, { list, outside }) => without(l, ['boost', 'out', 'panMod', 'panModAmt', 'fadeCurve', 'lfoDepthAmt', 'lfoRateMod', 'lfoRateAmt'], {
    ...Object.fromEntries([1, 2, 3].flatMap((e) => [[`env${e}mode`, choices(list('NORMAL|CYCLE|REPEAT'))], [`env${e}curve`, choices(list('OFF|ON'))], [`env${e}scale`, { min: 0 }]])),
    root: (p) => { const o = p.options.filter(([k]) => k >= 21 && k <= 108); return { options: o, min: 21, max: 108, dynamic: (d) => outside(d[p.offset], o) }; },
    noiseRate: { label: 'Random freq', group: 'Random' }, noiseAmt: { label: 'Random amt', group: 'Random' },
    cutoff1: { max: 127 }, cutoff2: { max: 127 },
    pan: { ...choices(list([...PLACES, ...SOLO, 'RANDOM PAN', 'KEYBOARD'].join('|'))), offset: 0xd2, help: 'Eight places from left to right, or one of the separate outputs' },
    lfoRate: { label: 'Speed' }, lfoMode: { ...choices(list('RESET OFF|RESET ON|HUMANIZE')), label: 'LFO mode' }, lfoDepthMod: { label: 'LFO mod' },
    waveMod: choices(list('OFF|LOOP|START|BOTH')), waveModRange: choices(list('2 MG|1 MG|512K|256K|128K|64 K|32 K|16 K|8  K|4  K|2  K|1  K|512B|256B|128B|64 B|32 B|16 B|8  B|4  B|2  B|1  B')),
  }),
  layer: (l, { list }) => without(l, ['stereo', 'restrike', 'delay', 'delayVel'], { glide: choices(list('OFF|MONO|PEDAL')), ...Object.fromEntries(['velLo', 'velHi'].map((k) => [k, { group: 'Velocity' }])) }),
  instrument: (l, { list }) => without(l, ['low', 'high', 'octave', 'semi', 'patchMode'], { status: { ...choices(list('BOTH|LOCAL|MIDI')), label: 'Send keys to', help: 'LOCAL: the unit\'s own voices only; MIDI: only sent out' } }),
  track: (l, { list }, t) => pick(l, { [`${t}mix`]: {}, [`${t}pan`]: { ...choices(list(['WAVESAMPLE', ...PLACES, ...SOLO, 'RANDOM PAN', 'KEYBOARD'].join('|'))), help: 'WAVESAMPLE: each wavesample\'s own pan' } }),
  system: (l, { make, list, ON }) => {
    const S = make('System', 'system', SYSTEM), M = make('MIDI', 'midi', MIDI), at = (page, n) => ({ cmd: [page, n] });
    return [
      ...pick(l, { tune: at(SYSTEM, 2), bend: { ...at(SYSTEM, 3), label: 'Globalbend range' }, ...(rack ? { multiCtrl: { ...at(SYSTEM, 4), label: 'Multi cntrlrs', options: [[0, 'ON'], [1, 'OFF']], group: 'System', section: 'system' } } : { touch: at(SYSTEM, 4) }), pedal: at(SYSTEM, 5) }),
      S.list('sustainSw', 'Sustain ft sw', 6, 0, list('SUSTAIN|PATCH SL')), S.list('auxSw', 'Aux ft sw', 7, 0, list('START/STOP|PATCH SEL')),
      ...pick(l, { loopFind: at(SYSTEM, 8), baseChannel: at(MIDI, 0) }), M.list('basePressure', 'Basechan pressure', 2, 0, list('OFF|KEY|CHAN')), ...pick(l, { inMode: at(MIDI, 3) }), M.list('controllers', 'MIDI controllers', 4, 0, ON),
      ...pick(l, {
        sysex: at(MIDI, 5), progChange: at(MIDI, 6), songSelect: at(MIDI, 7), xctrl: at(MIDI, 8),
        clock: {}, tempo: {}, seqLoop: {}, countoff: choices(list('OFF|QUIET|CLICK')), recMode: { label: 'Record mode' }, click: choices(list('OFF|ON')), clickNotes: {}, clickVolume: {}, clickPan: choices(list([...PLACES, ...SOLO].join('|'))),
      }),
    ];
  },
});
export default epsParams();
