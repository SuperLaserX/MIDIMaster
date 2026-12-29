// What the numbers in an ELZ_1 memory mean (system 7.0): every type of every part with its values. The names and ranges are the manuals', the order and
// the steps were read from the system (docs/devices/sonicware-elz-1.md). A value: { label, min, max, def, ...what a parameter takes }.
export const WAVES = 5, WAVE_LENGTH = 32;
const upTo = (n) => Array.from({ length: n }, (_, i) => i), ms = (v) => `${v} ms`, cents = (v) => `${v > 0 ? '+' : ''}${v} cents`, signed = (v) => (v > 0 ? `+${v}` : String(v)), percent = (v) => `${v}%`;
const n = (label, min, max, def, more = {}) => ({ label, min, max, def, ...more }), list = (label, names, def = 0, more = {}) => ({ label, options: names.map((x, i) => (Array.isArray(x) ? x : [i, x])), def, control: 'list', ...more });
const typed = (text, factor) => { const m = /-?\d+(?:[.,]\d+)?/.exec(String(text)); return m ? Math.round(Number(m[0].replace(',', '.')) * factor) : null; };
export const SHAPES = ['Sine', 'Square', 'Triangle', 'Sawtooth', 'Rev.Sawtooth'], LFO_SHAPES = [...SHAPES, 'Random', 'Log', 'Rev.Log'];
export const SYNC = ['1/1', '1/2', '1/4.', '1/4', '1/8.', '1/2(3)', '1/8', '1/16.', '1/4(3)', '1/16', '1/32'], SYNC_LIST = [[-1, 'Off'], ...SYNC.map((x, i) => [i, x])];
const amount = (label, def = 50) => n(label, 0, 100, def), sync = () => list('BPM sync', SYNC_LIST, -1), rate = (def = 30) => n('Rate', 0, 100, def), time = (label, max, def) => n(label, 0, max, def, { format: ms });
const duty = () => n('Duty', 3, 10, 10, { format: (v) => `${v * 5}%`, parse: (t) => typed(t, 0.2), help: 'The first half of the wave, as a part of its cycle' }), color = () => list('Color', ['Classic', 'Modern']), detune = () => n('Detune', -16, 16, 0, { format: cents });
const slot = (i) => ({ label: `Wave ${i + 1}`, min: i, max: i, def: i, fixed: true }), ratio = (label = 'Ratio') => n(label, 5, 320, 10, { control: 'knob', format: (v) => (v / 10).toFixed(1), parse: (t) => typed(t, 10) });
const place = (label, max, def) => n(label, 0, max * 100, def, { control: 'knob', format: (v) => (v / 100).toFixed(2), parse: (t) => typed(t, 100) }), data = () => list('Wave data', ['WAVEDATA1', 'WAVEDATA2', 'WAVEDATA3'], 0, { help: 'The recording it plays. It stays on the ELZ_1: the memory holds only its number' }), dig = () => n('Dig', 10, 1000, 100, { help: 'How much of the recording is taken' }), octave = () => n('Harmony', 0, 100, 0, { help: 'Level of the same sound an octave higher' });
const type = (name, values = [], more = {}) => ({ name, values, ...more });
const FM = upTo(4).flatMap((k) => [ratio(), n('Level', 0, 127, k ? 0 : 127), n('Feedback', -127, 127, 0, { format: signed }), n('Detune', -64, 64, 0, { format: cents })]);
const FM_TARGETS = ['Pitch', ...upTo(4).flatMap((k) => ['ratio', 'level', 'feedback', 'detune'].map((x) => `Operator ${k + 1} ${x}`))];
const NOISE = () => list('Noise', ['White', 'Pink']), CUT = (label) => n(label, 1, 100, 50);
const osc = {
  0: type('Low-bit osc', [list('Bits', ['8 bit', '4 bit', '2 bit']), list('Wave', SHAPES), duty()], { targets: ['Bits', 'Wave', 'Duty', 'Pitch'] }),
  1: type('Standard osc', [list('Wave', SHAPES, 3), duty()], { targets: ['Wave', 'Duty', 'Pitch'] }),
  2: type('Custom osc', [list('Osc 1', SHAPES), list('Osc 2', SHAPES, 1), n('Period', 1, 128, 2, { control: 'knob', format: (v) => (v / 2).toFixed(1), parse: (t) => typed(t, 2), help: 'After how many cycles the two waves have changed over and back' }), duty()], { targets: ['Osc 1 and 2', 'Period', 'Duty', 'Pitch'] }),
  3: type('8bit wavemem', [{ ...slot(0), min: 2, max: 2, def: 2 }, detune(), color()], { waves: 1, targets: ['Pitch'] }),
  4: type('8bit wavemem (Morph)', [slot(0), slot(1), list('Third wave', [[2, 'On'], [-1, 'None']], 2), n('Time', 50, 4000, 500, { format: ms }), color(), detune()], { waves: 3, targets: ['Pitch'] }),
  5: type('8bit wavemem (FM mode)', [{ ...slot(0), max: 0 }, detune(), ratio('FM ratio'), n('FM level', 1, 100, 30), color()], { targets: ['Pitch', 'Detune', 'FM ratio', 'FM level'] }),
  11: type('8bit wavemem (Warp)', [{ ...slot(1), label: 'Wave 1' }, slot(2), n('X-fade', -100, 100, 0, { format: signed, help: 'From wave 1 to wave 2' }), detune(), color()], { waves: 2, targets: ['Pitch', 'X-fade'] }),
  12: type('8bit wavemem (ADSAR)', [...upTo(5).map(slot), detune(), color()], { waves: 5, targets: ['Pitch'] }),
  13: type('8bit wavemem (Time)', [slot(0), slot(1), slot(2), time('Time 1 to 2', 5000, 500), time('Time 2 to 3', 5000, 500), detune(), color()], { waves: 3, targets: ['Pitch'] }),
  6: type('DNA explorer', [{ ...place('Explore', 2389, 0), help: 'The place in the recording' }, dig(), octave(), n('Gain', 1, 100, 50), data(), color()], { sample: true, targets: ['Pitch', 'Explore', 'Dig', 'Harmony', 'Gain'] }),
  7: type('SiGRINDER', [n('Resolution', 1, 100, 1), dig(), octave(), list('Bit crush', ['Off', 'Normal', 'Heavy', 'Destruction']), place('Start', 2389, 0), { ...place('End', 2390, 238901) }, n('Time', 100, 10000, 1000, { format: ms }), n('Gain', 1, 100, 50), data(), color(), list('Position', ['Up / down', 'Random'])], { sample: true, targets: ['Pitch', 'Resolution', 'Dig', 'Harmony', 'Bit crush', 'Start', 'End', 'Time', 'Gain'] }),
  8: type('FM synth', [...FM, n('Algorithm', 0, 30, 0, { control: 'list', options: upTo(31).map((i) => [i, String(i + 1).padStart(2, '0')]) })], { targets: FM_TARGETS }),
  9: type('Masked noise', [NOISE(), list('Mask', SHAPES), n('Mask level', 1, 100, 50)], { targets: ['Noise', 'Mask', 'Mask level', 'Pitch'] }),
  10: type('Sand flute', [NOISE(), list('Filter', ['Off', 'BPF', 'PEQ', 'Notch'], 1), CUT('Band width'), ...upTo(5).map((i) => CUT(`x${i + 1} band level`))], { targets: ['Noise', 'Filter', 'Band width', ...upTo(5).map((i) => `x${i + 1} band level`), 'All band levels', 'Pitch'] }),
};
const assign = { label: 'Moves', control: 'list', def: 0, assign: true }, delayed = () => time('Delay', 2000, 0), depth = () => n('Depth', 0, 100, 30);
const mod = { 0: type('Off'),
  1: type('LFO', [assign, delayed(), list('Wave', LFO_SHAPES), n('Rate', 1, 100, 30), depth(), n('Count', 0, 50, 0, { format: (v) => (v ? String(v) : 'Infinite') }), list('Wave length', ['1', '7/8', '6/8', '5/8', '4/8', '3/8', '2/8', '1/8'], 0, { help: 'How much of the wave is used' }), list('Phase', ['0', '180']), list('Tail', ['Origin', 'Hold'], 1, { help: 'After the last cycle: back to the start, or stay' })]),
  2: type('Envelope', [assign, delayed(), list('Invert', ['Off', 'On'], 0, { control: 'switch' }), depth(), time('Attack', 5000, 0), time('Decay', 5000, 500), n('Sustain', 0, 100, 0, { format: percent }), time('Release', 5000, 50)]) };
const curve = (label) => n(label, -10, 10, 0, { format: signed, help: 'Above 0 the line bends one way, below 0 the other' }), level = (label, def) => n(label, 0, 100, def, { format: percent });
const A = () => time('Attack', 5000, 2), D = () => time('Decay', 5000, 500), S = () => level('Sustain', 80), RA = () => time('Release attack', 5000, 50), RL = () => level('Release attack level', 50), R = () => time('Release', 5000, 50);
const env = { 0: type('ADSR', [A(), D(), S(), R()]), 1: type('ADSR (curve)', [A(), curve('Attack curve'), D(), curve('Decay curve'), S(), R(), curve('Release curve')]), 2: type('ADS-RA-R', [A(), D(), S(), RA(), RL(), R()]),
  3: type('ADS-RA-R (curve)', [A(), curve('Attack curve'), D(), curve('Decay curve'), S(), RA(), RL(), curve('Release attack curve'), R(), curve('Release curve')]) };
const F = () => n('Frequency', 1, 50, 50), Q = () => n('Q', 1, 100, 10), W = () => n('Band width', 1, 20, 10), db = (label) => n(label, -24, 24, 0, { format: (v) => `${signed(v)} dB` });
const filter = { 0: type('Off'), 1: type('LPF-6', [F(), db('Pre gain')]), 2: type('LPF-12', [F(), Q(), db('Pre gain')]), 3: type('HPF-6', [{ ...F(), def: 1 }, db('Pre gain')]), 4: type('HPF-12', [{ ...F(), def: 1 }, Q(), db('Pre gain')]), 5: type('BPF', [{ ...F(), def: 25 }, W(), db('Pre gain')]),
  6: type('PEQ', [{ ...F(), def: 25 }, W(), db('Gain'), db('Pre gain')]), 7: type('Lo EQ', [{ ...F(), def: 10 }, Q(), db('Gain'), db('Pre gain')]), 8: type('Hi EQ', [{ ...F(), def: 40 }, Q(), db('Gain'), db('Pre gain')]), 9: type('Notch', [{ ...F(), def: 25 }, W(), db('Pre gain')]) };
const gain = () => [amount('Gain'), amount('Tone'), amount('Level')], crusher = () => [amount('Balance'), list('Bit crush', ['Off', '8 bit', '4 bit', '2 bit']), n('Frequency', 1, 100, 100), n('Fine', 0, 20, 0)];
const chorus = () => [rate(), amount('Depth'), amount('Mix'), sync()], vibrato = () => [rate(), amount('Depth', 20), sync()], phaser = () => [rate(), list('Stages', ['4', '8']), list('Invert', ['Off', 'On'], 0, { control: 'switch' }), amount('Mix')], tremolo = () => [list('Wave', LFO_SHAPES), rate(), amount('Depth'), sync()], flanger = () => [rate(), amount('Depth'), amount('Mix'), n('Feedback', -100, 100, 0, { format: signed })], ring = () => [list('Wave', LFO_SHAPES), rate(), amount('Depth'), amount('Mix')], wah = () => [list('Filter', ['LPF', 'HPF', 'BPF', 'BRF']), amount('Sens'), amount('Depth'), amount('Q', 20)];
const drive = { 0: type('Off'), 1: type('Overdrive', gain()), 2: type('Distortion', gain()), 3: type('Fuzz', gain()), 4: type('Chorus', chorus()), 5: type('Vibrato', vibrato()), 6: type('Phaser', phaser()), 7: type('Tremolo', tremolo()), 8: type('Flanger', flanger()), 9: type('Ring modulator', ring()), 10: type('Auto wah', wah()), 11: type('Crusher', crusher()) };
const modfx = { 0: type('Off'), 1: type('Stereo chorus', chorus()), 2: type('Vibrato', vibrato()), 3: type('Phaser', phaser()), 4: type('Tremolo', tremolo()), 5: type('Flanger', flanger()), 6: type('Auto pan', tremolo()), 7: type('Ring modulator', ring()), 8: type('Auto wah', wah()) };
const echo = (max) => [n('Time', 1, max, Math.min(max, 400), { format: ms }), sync(), amount('Feedback', 30), amount('Mix', 30)], byte = (label, def) => n(label, 0, 127, def), mix = () => [amount('Mix', 30)];
const delay = { 0: type('Off'), 1: type('Delay', echo(2000)), 2: type('Tape echo', echo(2000)), 3: type('Reverse delay', echo(1000)), 4: type('Pingpong delay', echo(2000)), 5: type('Reverb', [byte('Mix', 30), byte('Decay', 60)]) };
const reverb = { 0: type('Off'), 1: type('Room', mix()), 2: type('Hall', mix()), 3: type('Plate', mix()), 4: type('Custom reverb', [amount('Predelay', 0), amount('Decay'), amount('Hi damp'), amount('Mix', 30)]), 5: type('Arena', mix()), 9: type('Tunnel', mix()), 10: type('Infinity', mix()),
  6: type('Vinyl record', [byte('Band width', 64), byte('Noise', 20), byte('Flutter', 20), byte('Saturation', 20)]), 7: type('Cassette tape', [byte('Cutoff', 100), byte('Noise', 20), byte('Flutter', 20), byte('Gain', 64)]), 8: type('Crusher', crusher()) };
const steps = () => [n('Time', 20, 1000, 125, { format: ms, help: 'With BPM sync Off' }), n('Gate', 10, 90, 50, { format: percent }), sync()], arp = Object.fromEntries(['Off', 'Up', 'Down', 'Up down', 'Down up', 'Up & down', 'Down & up', 'Random', 'Play order'].map((x, i) => [i, type(x, steps())]));
const mono = () => [list('Priority', ['Low', 'High', 'Last'], 2), n('Glide', 0, 100, 0)], voice = { 0: type('Poly'), 1: type('Mono', mono()), 2: type('Legato', mono()), 3: type('Unison', [list('Octave', [[-2, '-2'], [-1, '-1'], [1, '+1'], [2, '+2']], -1)]) };
/** The types in the order the unit's knob has them. */
export const ORDER = { osc: [0, 1, 2, 3, 4, 5, 11, 12, 13, 6, 7, 8, 9, 10], reverb: [0, 1, 2, 3, 4, 5, 9, 10, 6, 7, 8] };
export const TYPES = { osc, mod, m1: mod, m2: mod, m3: mod, m4: mod, env, filter, fmod: mod, drive, modfx, delay, reverb, arp, voice };
export const defaultsOf = (part, t) => (TYPES[part]?.[t]?.values ?? []).map((v) => v.def);
/** What a modulator can move: the values of the engine, or of the filter. */
export const targetsOf = (part, engine, filterType) => (part === 'fmod' ? (filter[filterType]?.values ?? []).map((v) => v.label) : osc[engine]?.targets ?? []);
/** How many waves the memory keeps with its engine. */
export const wavesOf = (d, value) => { const e = new DataView(d.buffer, d.byteOffset).getInt32(32, true), w = osc[e]?.waves ?? 0; return e === 4 && value(d, 'osc', 2) < 0 ? 2 : w; };
/** Plain waves to start from: sine, sawtooth, square, triangle, sine an octave up. */
export function standardWave(i) {
  const f = [(x) => Math.sin(2 * Math.PI * x), (x) => 2 * x - 1, (x) => (x < 0.5 ? 1 : -1), (x) => (x < 0.25 ? 4 * x : x < 0.75 ? 2 - 4 * x : 4 * x - 4), (x) => Math.sin(4 * Math.PI * x)][i % 5];
  return Int8Array.from(upTo(WAVE_LENGTH), (k) => Math.max(-128, Math.min(127, Math.round(127 * f((k + (i % 5 === 1 ? 0.5 : 0)) / WAVE_LENGTH)))));
}
export const STEP_TICKS = 24, STEP_PPQ = [6, 12, 16, 24, 32, 36, 48, 64, 72, 96, 192]; // ticks in a quarter note when a step is 24 ticks, by SYNC
