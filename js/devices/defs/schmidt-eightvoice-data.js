// Schmidt Eightvoice: the settings of a single preset. Each is an NRPN of one byte (0-255) or, for the first eight, 0-511; several
// switches share a number. Numbers and bits: the user manual 1.0, p. 89-97; the oscillators 2-4, the second filter, the Dual Filters and
// Glide are cut there and come from the list of the midi.guide project (facts only). See docs/devices/schmidt-eightvoice.md.

const both = { format: (v) => (v > 128 ? `+${v - 128}` : String(v - 128)), parse: (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(t); return m ? Number(m[1]) + 128 : null; }, def: 128 };
/** A value to both sides of 128, in a unit; top: the shown number at both ends. */
const side = (top, unit, digits = 1) => ({ def: 128, format: (v) => { const x = v >= 128 ? ((v - 128) / 127) * top : ((v - 128) / 128) * top; return `${x > 0 ? '+' : ''}${x.toFixed(digits).replace(/^-0(\.0+)?$/, '0$1')} ${unit}`; }, parse: (t) => { const m = /([+-]?\d+(?:[.,]\d+)?)/.exec(t); if (!m) return null; const x = Number(m[1].replace(',', '.')); return 128 + Math.round((x / top) * (x < 0 ? 128 : 127)); } });
const wide = { max: 511 }, ONOFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const names = (...t) => ({ options: t.map((x, i) => [i, x]) });

const ROWS = [];
let section = '', group = '';
const at = (s, g) => { section = s; group = g; };
/** The whole number. */
const V = (n, key, label, more = {}) => ROWS.push({ n, key, section, group, label, max: 255, ...more });
/** Bits of it. shift, bits: a run of bits. */
const B = (n, shift, bits, key, label, more = ONOFF) => ROWS.push({ n, key, section, group, label, shift, bits, ...more });
/** Bits that are not next to each other: the options carry the bits themselves. */
const M = (n, mask, key, label, options, more = {}) => ROWS.push({ n, key, section, group, label, mask, options, ...more });
/** Ranges of the number: [lowest, sent, text]. */
const R = (n, key, label, ranges, more = {}) => ROWS.push({ n, key, section, group, label, max: 255, ranges, ...more });

const KEYS = { options: [[0, 'Off'], [2, '1/4'], [3, '1/2']] }, FEET = names("32'", "16'", "8'", "4'"), SUB = names('Off', "64'", "32'", "16'", "8'"), OSCS = names('Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillator 4');
const FINE = { options: [[1, 'Off'], [0, 'On']], control: 'switch' }, SEMI = Array.from({ length: 15 }, (_, i) => [2 * i + 2, `${i > 7 ? '+' : ''}${i - 7}`]);
const help = (t) => ({ help: t });
export const WAVES = { 1: names(null, 'Square', 'Pulse width', 'Noise', 'Multi PWM', 'Sawtooth', 'Multi PWM and pulse width', 'Sawtooth and pulse width').options.slice(1), 2: [[4, 'Square'], [6, 'Pulse width'], [1, 'Sawtooth'], [3, 'Sawtooth and pulse width'], [0, 'Noise'], [2, 'Oscillator 3 to the ring modulator']], 3: [[3, 'Square'], [4, 'Sawtooth'], [6, 'Sawtooth and pulse width'], [0, 'Noise'], [1, 'Pulse width, ring: oscillator 2 and sub'], [9, 'Pulse width, ring: PWM of oscillator 2'], [20, 'Sawtooth, ring: PWM of oscillator 2'], [36, 'Sawtooth, ring: oscillator 2, inverted sub']] };

function pwm(n, center) {
  at(`osc${n}`, `PWM LFO ${n}`);
  V(center, `o${n}.pw`, 'Center', { def: 0 }); V(center + 2, `o${n}.pwDepth`, 'LFO depth'); V(center + 1, `o${n}.pwRate`, 'LFO rate', help('0.025 to 20 Hz. One-shot: 20 s to 25 ms'));
}
function pitchMods(n) {
  const i = n - 1;
  at(`osc${n}`, `Vibrato and noise ${n}`);
  V(206 + i, `o${n}.vibWave`, 'Vibrato wave', { max: 3, ...names('Sine', 'Square', 'Random', 'Sine and random') }); V(198 + i, `o${n}.vibDepth`, 'Vibrato depth'); V(202 + i, `o${n}.vibRate`, 'Vibrato rate', help('0.1 to 75 Hz, random waves 0.2 to 150 Hz')); V([152, 175, 179, 192][i], `o${n}.noise`, 'Noise modulation');
  at(`osc${n}`, `Pitch envelope ${n}`);
  B(218 + i, 6, 2, `o${n}.envDest`, 'Destination', { options: [[0, 'Pitch'], [2, 'Vibrato depth'], [3, 'Noise depth']] }); M(218 + i, 5, `o${n}.envMode`, 'Mode', [[0, 'Decay, exponential'], [4, 'Decay, linear'], [1, 'Attack and decay']]);
  V(210 + i, `o${n}.envDepth`, 'Depth', side(15, 'semitones')); V(214 + i, `o${n}.envTime`, 'Time', help('12 ms to 6.1 s. Attack and decay: 7.5 ms to 3.8 s')); B(218 + i, 3, 1, `o${n}.envQuant`, 'Quantize'); B(218 + i, 1, 1, `o${n}.envVel`, 'Velocity');
}

// ---- oscillators
at('osc1', 'Oscillator 1');
B(150, 0, 3, 'o1.wave', 'Wave', { options: WAVES[1], def: 5 }); B(151, 0, 2, 'o1.octave', 'Octave', { ...FEET, def: 2 }); B(151, 4, 3, 'o1.sub', 'Sub oscillator', SUB); V(153, 'o1.semi', 'Semitone', { options: SEMI, control: 'list', def: 16 }); V(149, 'o1.detune', 'Detune', { detune: 150, def: 128 }); B(150, 5, 1, 'o1.fine', 'Fine', { ...FINE, def: 1, relayout: true }); B(150, 6, 2, 'o1.keys', 'Keyboard scale of the detune', KEYS);
pwm(1, 155);
at('osc1', 'Multi PWM');
B(170, 0, 2, 'mp.mode', 'Mode', names('1', '2', '3', 'Oscillator 4 to the ring modulator')); B(170, 3, 2, 'mp.diffuse', 'LFO diffuse', { options: [[0, 'Off'], [2, 'Slow'], [3, 'Fast']] }); B(171, 2, 3, 'mp.lfoMode', 'LFO mode', { options: [[0, 'LFO'], [1, 'Decay'], [5, 'Attack and decay'], [2, 'Step']] }); B(171, 5, 3, 'mp.keys', 'Keyboard scale of the LFO', { options: [[0, 'Off'], [6, '1/4'], [7, '1/2']] });
V(164, 'mp.width', 'Width center', { def: 128 }); V(167, 'mp.widthDepth', 'Width LFO depth', both); V(166, 'mp.widthRate', 'Width LFO rate', help('0.025 to 20 Hz')); B(171, 1, 1, 'mp.widthVel', 'Width LFO by velocity');
V(165, 'mp.space', 'Space center', { def: 128 }); V(169, 'mp.spaceDepth', 'Space LFO depth', both); V(168, 'mp.spaceRate', 'Space LFO rate', help('0.025 to 20 Hz. Decay: 20 s to 25 ms. Attack and decay: 40 s to 50 ms')); B(171, 0, 1, 'mp.spaceVel', 'Space LFO by velocity');
pitchMods(1);

at('osc2', 'Oscillator 2');
B(173, 0, 3, 'o2.wave', 'Wave', { options: WAVES[2], def: 1 }); B(174, 0, 2, 'o2.octave', 'Octave', { ...FEET, def: 2 }); V(176, 'o2.semi', 'Semitone', { options: SEMI, control: 'list', def: 16 }); V(172, 'o2.detune', 'Detune', { detune: 173, def: 128 }); B(173, 5, 1, 'o2.fine', 'Fine', { ...FINE, def: 1, relayout: true }); B(173, 6, 2, 'o2.keys', 'Keyboard scale of the detune', KEYS);
pwm(2, 158); pitchMods(2);

at('osc3', 'Oscillator 3');
V(180, 'o3.wave', 'Wave', { options: WAVES[3], def: 4 }); B(181, 0, 2, 'o3.octave', 'Octave', { ...FEET, def: 2 }); B(182, 0, 3, 'o3.sub', 'Sub oscillator', SUB); V(178, 'o3.semi', 'Semitone', { options: SEMI, control: 'list', def: 16 }); V(177, 'o3.detune', 'Detune', { detune: 181, def: 128 }); B(181, 5, 1, 'o3.fine', 'Fine', { ...FINE, def: 1, relayout: true }); B(181, 6, 2, 'o3.keys', 'Keyboard scale of the detune', KEYS); B(182, 7, 1, 'o3.sync', 'Sync'); V(184, 'o3.fm', 'FM from oscillator 2');
at('osc3', 'Additional pitch modulation');
B(182, 6, 1, 'o3.add', 'On'); V(7, 'o3.main', 'Main pitch', { ...wide, help: 'Up to 4 octaves' }); V(185, 'o3.pitchFine', 'Fine pitch', side(50, 'cents')); V(186, 'o3.vel', 'Velocity', side(16, 'semitones')); V(187, 'o3.lfoDepth', 'LFO depth'); V(188, 'o3.lfoRate', 'LFO rate', help('0.025 to 20 Hz. Attack and decay: 20 s to 25 ms')); B(183, 3, 2, 'o3.lfoMode', 'LFO mode', { options: [[0, 'LFO'], [1, 'Attack'], [3, 'Decay']] }); B(183, 5, 1, 'o3.lfoVel', 'LFO depth by velocity'); B(183, 1, 1, 'o3.toLevel', 'Pitch to level', { ...ONOFF, help: 'The modulation also moves the level of oscillator 3' });
pwm(3, 161); pitchMods(3);

at('osc4', 'Oscillator 4');
V(193, 'o4.preset', 'Wave presets A and B', { options: Array.from({ length: 39 }, (_, x) => [x, String(x)]), control: 'list', help: 'One number for both, 0 to 38. The documents do not say which presets a number means' }); B(194, 0, 2, 'o4.octave', 'Octave', { ...names('Low', 'Mid', 'High'), def: 1 }); B(194, 2, 1, 'o4.mode', 'Mode', { options: [[0, 'Ring modulation'], [1, 'Clean']], def: 1 }); V(8, 'o4.tune', 'Main tune', { ...wide, def: 256, help: 'Two octaves' }); V(189, 'o4.fine', 'Fine tune', help('Up to 1 semitone')); V(190, 'o4.vel', 'Velocity', side(30, 'semitones')); V(191, 'o4.keys', 'Keyboard scale', { ...side(100, '%', 0), def: 255 });
at('osc4', 'A / B mix');
V(196, 'o4.mix', 'A / B mix'); B(195, 5, 3, 'o4.mixMode', 'Movement', { options: [[0, 'Off'], [4, 'A to B'], [5, 'A to B to A'], [7, 'LFO']] }); V(197, 'o4.mixRate', 'Rate', help('LFO: 100 to 0.125 Hz. A to B: 5 ms to 4 s. A to B to A: 10 ms to 8 s')); B(195, 4, 1, 'o4.mixVel', 'Velocity'); B(195, 3, 1, 'o4.swap', 'Swap A and B');
pitchMods(4);

at('oscs', 'All PWM LFOs');
M(154, 72, 'pwm.mode', 'LFO mode', [[0, 'Triangle'], [64, 'Sine'], [8, 'One-shot']]); B(154, 4, 2, 'pwm.keys', 'Keyboard scale', KEYS); B(154, 7, 1, 'pwm.limit', 'Limit the maximum'); B(154, 2, 1, 'pwm.vel', 'LFO depth by velocity'); B(154, 0, 1, 'pwm.assign', 'LFO rate 1 for 2 and 3');
at('oscs', 'All oscillators');
B(222, 7, 1, 'all.vib', 'One vibrato for all oscillators', FINE); B(223, 7, 1, 'all.env', 'One pitch envelope for all oscillators', FINE); V(73, 'all.fine', 'Fine tune', side(50, 'cents')); V(74, 'all.transpose', 'Transpose (semitones)', { options: Array.from({ length: 25 }, (_, i) => [(i + 244) & 255, `${i > 12 ? '+' : ''}${i - 12}`]), control: 'list', def: 0 }); V(72, 'all.unison', 'Detune of Unison');

// ---- filters
const MIDISYNC = { options: ['Internal (Rate control)', ...['/32', '/16', '/16 dotted', '/8', '/8 dotted', '/4', '/4 dotted', '/2', '/2 dotted', '/1', '/1 dotted', '*2', '*2 dotted'].map((x) => `MIDI clock ${x}`)].map((x, i) => [i, x]), control: 'list' };
const IN = { options: [[2, 'Oscillator 1'], [1, 'Oscillator 2'], [3, 'Oscillator 3'], [0, 'Oscillator 4']] };
for (const n of [1, 2]) {
  const i = n - 1, s = `vcf${n}`, k = `f${n}`, e = 40 + 4 * i, two = `d2${n}`;
  at(s, `VCF ${n}`);
  V(3 + i, `${k}.cutoff`, 'Cutoff', { ...wide, def: 511 }); V(75 + 2 * i, `${k}.reso`, 'Resonance'); V(76 + 2 * i, `${k}.mode`, 'Filter mode', help('Low pass at 0, band pass at 128, high pass at 255')); V(90 + i, `${k}.keys`, 'Key follow', side(216, '%', 0)); V(88 + i, `${k}.vel`, 'Velocity', both); V(1 + i, `${k}.env`, 'Envelope depth', { ...wide, def: 256, format: (v) => (v > 256 ? `+${v - 256}` : String(v - 256)), parse: (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(t); return m ? Number(m[1]) + 256 : null; } });
  at(s, `Inputs of VCF ${n}`);
  B(79, 4 * i, 2, `${k}.a`, 'Input A', { ...IN, def: 2 }); V(82 + 2 * i, `${k}.aLevel`, 'Level A', { def: n === 1 ? 255 : 0 }); B(79, 4 * i + 2, 2, `${k}.b`, 'Input B', { ...IN, def: 1 }); V(83 + 2 * i, `${k}.bLevel`, 'Level B'); V(96 + i, `${k}.dual`, 'Level of Dual Filter 1');
  B(81, 2 * i, 2, `${k}.bMod`, 'Level B by', names('Off', 'Decay', 'Attack', 'LFO')); V(86 + i, `${k}.bTime`, 'Time of level B', help('12.5 ms to 25 s. LFO: 40 to 0.02 Hz')); B(81, 4 + i, 1, `${k}.bVel`, 'Level B by velocity'); B(81, 6 + i, 1, `${k}.bCut`, 'Input B moves the cutoff');
  at(s, `Envelope VCF ${n}`);
  V(69 + i, `${k}.delay`, 'Trigger delay', help('0 to 2.5 s')); V(e, `${k}.attack`, 'Attack', help('1 ms to 10 s')); V(e + 1, `${k}.decay`, 'Decay 1', { def: 128, help: '2 ms to 20 s, with Decay 2 on 1 ms to 5 s' }); V(e + 2, `${k}.sustain`, 'Sustain', { def: 255 }); V(62 + i, `${k}.decay2`, 'Decay 2', help('2 ms to 21 s')); B(61, 7 - i, 1, two, 'Decay 2 in use'); V(e + 3, `${k}.release`, 'Release', { def: 64, help: '2 ms to 20 s' });
  V(66 + i, `${k}.velDepth`, 'Velocity depth', both); B(64 + i, 0, 3, `${k}.velDest`, 'Velocity to', { options: [[0, 'Off'], [1, 'Depth'], [2, 'Attack'], [4, 'Decay']] }); B(60, 3 - i, 1, `${k}.retrig`, 'Re-trigger'); if (n === 2) V(68, 'f2.repeat', 'Trigger repeat rate', help('200 to 0.4 Hz'));
  at(s, `LFO VCF ${n}`);
  V(103 + i, `${k}.lfoDepth`, 'Depth', both); V(105 + i, `${k}.lfoRate`, 'Rate', { def: 128, help: '0.01 to 25 Hz, square 0.08 to 200 Hz, sample and hold 0.04 to 100 Hz' }); V(107 + i, `${k}.lfoTime`, 'Time', help('Fade: 60 ms to 10 s. Clock: 60 to 0.15 Hz')); B(101 + i, 0, 2, `${k}.lfoWave`, 'Wave', names('Sine', 'Triangle', 'Sample and hold', 'Square'));
  M(101 + i, 52, `${k}.lfoRamp`, 'Ramp', [[0, 'Off'], [48, 'Fade in'], [16, 'Fade out'], [4, 'Clock'], ...(n === 2 ? [[36, 'Clock, follows LFO VCF 1']] : [])]); B(31, 4 * i, 4, `${k}.lfoSync`, 'MIDI sync', MIDISYNC); B(100, 2 - 2 * i, 2, `${k}.lfoFrom`, 'Cutoff takes the LFO of', { options: [[0, `VCF ${n}`], [1, `VCF ${3 - n}`], [3, 'VCF 1 and 2']] }); B(101 + i, 3, 1, `${k}.lfoVel`, 'Depth by velocity'); B(101 + i, 7, 1, `${k}.lfoReset`, 'Key reset');
}

const TARGET = names('Cutoff', 'Space'), QUANT = [[0, 0, 'Square'], [64, 64, 'Mix 1'], [128, 128, 'Mix 2'], [192, 192, 'Mix 3'], [224, 240, 'Ramp']], REPEATS = [[0, 0, '1'], [32, 32, '2'], [64, 64, '3'], [96, 96, '4'], [128, 128, '5'], [160, 160, '6'], [192, 192, '7'], [200, 224, '8'], [240, 255, 'Continuous']];
for (const n of [1, 2]) {
  const i = n - 1, s = `dual${n}`, k = `d${n}`, base = n === 1 ? 118 : 124, ramp = { n: 130, bit: i };
  at(s, `Dual Filter ${n}`);
  V(5 + i, `${k}.cutoff`, 'Cutoff', { ...wide, def: 511 }); V(base, `${k}.space`, 'Space', both); B(131, 3 * i, 3, `${k}.reso`, 'Resonance', { min: 0, max: 7 }); B(132 + i, 0, 2, `${k}.mode`, 'Filter mode A / B', names('LP / LP', 'LP / HP', 'BP / BP', 'HP / HP')); V(base + 1, `${k}.keys`, 'Key follow', side(100, '%', 0)); V(base + 2, `${k}.vel`, 'Velocity', both); B(132 + i, 5, 1, `${k}.velDest`, 'Velocity to', TARGET);
  at(s, `Inputs of Dual Filter ${n}`);
  B(80, 4 * i, 2, `${k}.a`, 'Input A', OSCS); V(92 + 2 * i, `${k}.aLevel`, 'Level A'); B(80, 4 * i + 2, 2, `${k}.b`, 'Input B', { ...OSCS, def: 1 }); V(93 + 2 * i, `${k}.bLevel`, 'Level B'); B(109, 6 + i, 1, `${k}.mix`, 'Mix A and B'); B(132 + i, 3, 1, `${k}.bCut`, 'Filter modulation, B to A');
  at(s, `Envelope and ramp ${n}`);
  B(130, i, 1, `${k}.type`, 'Works as', { ...names('Envelope', 'Ramp generator'), relayout: true }); V(base + 3, `${k}.env`, 'Depth', both); B(132 + i, 6, 1, `${k}.envDest`, 'To', TARGET); B(132 + i, 7, 1, `${k}.envVel`, 'Depth by velocity'); V(140 + i, `${k}.delay`, 'Trigger delay', help('Off to 2.8 s'));
  V(142 + i, `${k}.ramp`, 'Ramp type', { options: Array.from({ length: 32 }, (_, x) => [x, `Ramp ${x + 1}`]), control: 'list', max: 31, ramp, help: 'For the ramp generator' }); V(134 + i, `${k}.attack`, 'Attack', { ramp, asRamp: { label: 'Clock rate', help: 'The range depends on the ramp type' }, help: '1 ms to 21 s' }); V(136 + i, `${k}.decay`, 'Decay', { ramp, def: 128, asRamp: { label: 'Quantize', ranges: QUANT }, help: '10 ms to 25 s' }); V(138 + i, `${k}.release`, 'Release', { ramp, def: 64, asRamp: { label: 'Repeats', ranges: REPEATS }, help: '10 ms to 25 s' });
  at(s, `LFO of Dual Filter ${n}`);
  V(base + 4, `${k}.lfoDepth`, 'Depth', both); V(base + 5, `${k}.lfoRate`, 'Rate', { def: 128, help: '0.01 to 23 Hz' }); B(100, 4 + 2 * i, 2, `${k}.lfoFrom`, 'Takes the LFO of', { options: n === 1 ? [[0, 'Dual Filter 1'], [2, 'VCF 1'], [3, 'VCF 2']] : [[1, 'Dual Filter 2'], [3, 'Dual Filter 1'], [2, 'VCF 1']], def: i }); B(132 + i, 4, 1, `${k}.lfoDest`, 'To', TARGET);
}
at('dual2', 'Settings taken from Dual Filter 1');
B(130, 2, 1, 'd2.assign', 'Assign Dual Filter 1 to 2'); ['Cutoff', 'Space', 'Key follow', 'Velocity', 'Envelope depth', 'LFO depth'].forEach((x, i) => B(117, i, 1, `d2.same${i}`, x));

// ---- groups, level, voice
const INVERTED = { options: [[0, 'Normal'], [1, 'Inverted']] }, OUT = { options: [[1, 'Off'], [0, 'On']], control: 'switch' };
for (const n of [1, 2]) {
  const i = n - 1; at('mix', `Group ${n}`);
  B(109, 4 * i, 1, `g${n}.vcf`, `VCF ${n}`, { ...OUT, def: 0 }); B(109, 4 * i + 1, 1, `g${n}.vcfInv`, `Phase of VCF ${n}`, INVERTED); V(38 + i, `g${n}.vel`, 'Velocity', both);
  B(114, i, 1, `g${n}.dual`, `Dual Filter ${n}`); V(98 + i, `g${n}.dualLevel`, `Level of Dual Filter ${n}`); B(114, 2 + i, 1, `g${n}.dualInv`, `Phase of Dual Filter ${n}`, INVERTED); V(115 + i, `g${n}.dist`, `Distortion of Dual Filter ${n}`); B(114, 4 + i, 1, `g${n}.distVel`, 'Distortion by velocity');
  B(110, 6 + i, 1, `g${n}.vcf3`, 'VCF 3'); V(111 + i, `g${n}.vcf3Level`, 'Level of VCF 3');
}
at('mix', 'VCF 3'); B(109, 2, 2, 'f3.in', 'Input', OSCS); V(113, 'f3.cutoff', 'Cutoff', { def: 255 });
at('mix', 'Mix of the groups');
B(48, 3, 1, 'mix.mode', 'Mode', { options: [[1, 'Manual'], [0, 'Fade']], def: 1 }); V(49, 'mix.man', 'Group 1 / group 2', both); B(48, 4, 2, 'mix.fade', 'Fade', { options: [[0, '2 to minimum'], [2, '2 to minimum to 2'], [1, '2 to 1'], [3, '2 to 1 to 2']] }); V(50, 'mix.time', 'Fade time', help('5 ms to 4 s, there and back 10 ms to 8 s')); V(51, 'mix.delay', 'Fade delay', help('0 to 4.5 s')); B(48, 2, 1, 'mix.swap', 'Swap 1 and 2');
at('mix', 'Level LFO');
V(58, 'llfo.depth', 'Depth'); V(59, 'llfo.rate', 'Rate'); B(57, 5, 3, 'llfo.dest', 'Group', { options: [[0, 'Off'], [4, 'Group 1'], [2, 'Group 2'], [6, 'Both'], [7, 'Both, group 2 inverted']] }); B(57, 4, 1, 'llfo.reset', 'Re-trigger'); B(57, 3, 1, 'llfo.vel', 'Depth by velocity');
at('mix', 'Panorama');
V(53, 'pan.one', 'Group 1', both); V(54, 'pan.two', 'Group 2', both); B(52, 7, 1, 'pan.spread', 'Voice spread'); V(55, 'pan.depth', 'LFO depth'); V(56, 'pan.rate', 'LFO rate', help('0.025 to 10 Hz. Left to right: 20 s to 40 ms, and back 40 s to 80 ms')); B(52, 2, 2, 'pan.mode', 'LFO mode', names('Triangle', 'Left to right', 'Left to right to left')); M(52, 97, 'pan.dest', 'LFO to', [[0, 'Off'], [1, 'Group 1'], [32, 'Group 2'], [33, 'Both'], [97, 'Both, group 2 inverted']]); B(52, 4, 1, 'pan.vel', 'LFO depth by velocity');
at('amp', 'Master envelope');
V(32, 'amp.volume', 'Sound volume', { def: 200 }); V(33, 'amp.attack', 'Attack', help('From 1 ms. The manual prints 10 ms for the top')); V(34, 'amp.decay', 'Decay', { def: 128, help: '2 ms to 20 s' }); V(35, 'amp.sustain', 'Sustain', { def: 255 }); V(36, 'amp.release', 'Release', { def: 64, help: '2 ms to 20 s' }); V(37, 'amp.releaseLevel', 'Release level'); B(60, 1, 1, 'amp.soft', 'Soft'); B(60, 0, 1, 'amp.retrig', 'Re-trigger');
at('amp', 'Voices');
M(145, 136, 'voice.mode', 'Single mode', [[0, 'Poly'], [128, 'Mono'], [136, 'Unison']]); B(145, 6, 1, 'voice.trig', 'Env Trig', { ...ONOFF, def: 1, help: 'For the Legato mode of Glide: every note starts the envelopes' });
const BEND = [[0, 1, '-12'], ...Array.from({ length: 11 }, (_, i) => [3 + i, 3 + i, String(i - 11)]), [14, 15, 'Off'], ...Array.from({ length: 11 }, (_, i) => [18 + i, 18 + i, `+${i + 1}`]), [29, 30, '+12']];
R(148, 'voice.bend', 'Pitch bend (semitones)', BEND, { max: 31, def: 19 });
at('amp', 'Glide');
const glide = { def: 127, control: 'number', format: (v) => (v < 112 ? `${v} (by interval)` : v < 144 ? 'Off' : `${v} (fixed time)`), parse: (t) => (/off/i.test(t) ? 127 : Number.parseInt(t, 10)), help: '0 to 111: 1.2 s to 12 ms per octave. 112 to 143: Off. 144 to 255: 16 ms to 4 s for every interval' };
B(145, 5, 1, 'glide.mode', 'Mode', { options: [[1, 'Norm'], [0, 'Legato']], def: 1 }); V(147, 'glide.osc', 'Oscillator time', glide); V(146, 'glide.filter', 'Filter time', glide); B(145, 0, 1, 'glide.single', 'Individual assign'); V(71, 'glide.depth', 'Depth', { def: 255, help: '0 to 127: 32 to 1 semitones. 128 to 255: 10 to 100 %' });

export { ROWS };
export const SECTIONS = [['osc1', 'Oscillator 1'], ['osc2', 'Oscillator 2'], ['osc3', 'Oscillator 3'], ['osc4', 'Oscillator 4'], ['oscs', 'All oscillators'], ['vcf1', 'VCF 1'], ['vcf2', 'VCF 2'], ['dual1', 'Dual Filter 1'], ['dual2', 'Dual Filter 2'], ['mix', 'Groups'], ['amp', 'Level and voices']].map(([key, label]) => ({ key, label }));
/** Bits that the unit keeps set. */
export const FIXED = { 110: 1 };
