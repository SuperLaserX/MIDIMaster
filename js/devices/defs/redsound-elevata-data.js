// The settings of the Red Sound eleVAta: a sound (63 bytes, and the 8 of its channel and voices), a multi (88), the global
// settings (24). Names and values as its display has them (OS 1.13); redsound-elevata-memory.js has the bytes' story.
import { PROG, EXT, PARTS, FIRST, MULTIS, PROGS, voicesOf } from './redsound-elevata-memory.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const list = (...names) => names.map((n, i) => [i, n]);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
export const G = { osc: 'Oscillators', o1: 'Oscillator 1', o2: 'Oscillator 2', mix: 'Mixer', filter: 'Filter', l1: 'LFO 1', l2: 'LFO 2', e1: 'Envelope 1', e2: 'Envelope 2', porta: 'Portamento', amp: 'Level and Pan', matrix: 'Controllers', keys: 'Voices and Keys', panel: 'Panel' };
export const SOURCES = list('Envelope 1', 'Envelope 2', 'LFO 1', 'LFO 2'), LFOS = list('LFO 1', 'LFO 2');
export const WAVES = list('Ramp', 'Triangle', 'Square', 'Sine', 'Pulse', 'Sample & hold', 'Random');
export const RATES = list('1/8 beat', '1/6 beat', '1/4 beat', '1/3 beat', '1/2 beat', '2/3 beat', '3/4 beat', '1 beat', '2 beats', '3 beats', '1 bar', '1.5 bars', '2 bars', '3 bars', '4 bars', '8 bars');
export const OSC = list('Normal', 'Formant', 'Sine', 'Noise 1 (pink)', 'Noise 2 (white)', 'Noise 3 (blue)', 'Input 1', 'Input 2');
export const DEST = list('Filter frequency', 'Filter env mod', 'Filter freq mod', 'Resonance', 'Osc mix', 'Mix mod', 'Ring mod', 'Osc 1 pitch', 'Osc 2 pitch', 'Pitch mod', 'Osc 1 pulse width', 'Osc 2 pulse width', 'PW mod', 'Pan', 'Pan mod', 'Tremolo');
const TRACK = list('-50%', '-25%', 'Off', '25%', '50%', '100%', '150%'), TYPE = list('Off', 'Low', 'Band', 'High');
const PORTA = list('Off', 'Type 1', 'Type 2', 'Pre 1 (+2)', 'Pre 2 (-2)', 'Pre 3 (+5)', 'Pre 4 (-5)', 'Pre 5 (+12)', 'Pre 6 (-12)');
const AUDITION = list('ARP3', 'LOW', 'MID', 'HIGH', 'BAS1', 'BAS2', 'BAS3', 'CHD1', 'CHD2', 'BLK1', 'BLK2', 'KICK', 'SNAR', 'ARP1', 'ARP2');
const WIZARD = list('All, 100%', 'All, 50%', 'Filter, 100%', 'Filter, 50%', 'Oscillators, 100%', 'Oscillators, 50%', 'Envelopes, 100%', 'Envelopes, 50%');
const OUT = list('Outputs 1-2', 'Outputs 3-4', 'Outputs 5-6');
const ONOFF = list('Off', 'On');
export const CHANNELS = upTo(16).map((i) => [i, String(i + 1)]);

// the display's detune numbers: 0 in the middle, finer near it
const TUNE = [181, 175, 169, 164, 158, 153, 147, 142, 137, 132, 126, 121, 117, 112, 107, 103, 98, 94, 90, 85, 82, 78, 74, 70, 66, 63, 59, 56, 53, 50, 46, 43, 41, 38, 35, 32, 30, 28, 25, 23, 21, 19, 17, 15, 14, 12, 10, 9, 8, 7, 5, 4, 3, 3, 2, 1, 1];
export const detune = (v) => (v < TUNE.length ? -TUNE[v] : v > 127 - TUNE.length ? TUNE[127 - v] : 0);
/** The byte whose detune is nearest to `cents` (181 on the display is two semitones). */
export const detuneFor = (cents) => { const want = (cents * 181) / 200; let best = 64; for (let v = 0; v < 128; v++) if (Math.abs(detune(v) - want) < Math.abs(detune(best) - want)) best = v; return best; };
export const pan = (v) => (v < 60 ? `L ${60 - v}` : v > 68 ? `R ${v - 68}` : 'Mid');
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTES = upTo(128).map((v) => [v, `${NOTE[v % 12]}${Math.floor(v / 12) - 2}`]);

const NUMBERS = 'The display shows the note number: C3 is 60.';

const p = (key, group, label, offset, more) => ({ key, group, label, offset, size: 1, ...more });
const full = (more) => ({ min: 0, max: 127, bits: 7, ...more });
const centre = (more) => full({ min: -64, max: 63, bias: 64, format: plus, ...more });
const sw = (shift, more) => ({ shift, bits: 1, options: ONOFF, control: 'switch', ...more });
const sel = (shift, bits, options, more) => ({ shift, bits, options, ...more });

const osc = (n) => {
  const g = n ? G.o2 : G.o1, i = n + 1;
  return [
    p(`src${i}`, g, 'Source', 0x21, sel(n ? 5 : 2, 3, OSC)),
    p(`wave${i}`, g, 'Waveform', 0x1a + n, full({ help: 'A sawtooth at 0, turning into a square at 127.' })),
    p(`waveMod${i}`, g, 'Waveform Mod', 0x1c + n, centre()), p(`waveSrc${i}`, g, 'Waveform Mod Source', 0x1e, sel(3 * n, 3, SOURCES)),
    p(`pitch${i}`, g, 'Pitch', 0x10 + n, centre({ help: 'Semitones.' })), p(`detune${i}`, g, 'Detune', 0x1f + n, full({ format: (v) => plus(detune(v)), help: 'Two semitones each way. Free and Ratio modes only.' })),
    p(`pitchMod${i}`, g, 'Pitch Mod', 0x12 + n, centre()), p(`pitchSrc${i}`, g, 'Pitch Mod Source', 0x14, sel(3 * n, 3, SOURCES)),
    p(`pw${i}`, g, 'Pulse Width', 0x15 + n, full({ help: 'For waveforms from 64 up: thin at 0, a square at 127.' })),
    p(`pwMod${i}`, g, 'Pulse Width Mod', 0x17 + n, centre()), p(`pwSrc${i}`, g, 'Pulse Width Mod Source', 0x19, sel(3 * n, 3, SOURCES)),
  ];
};
const lfo = (n) => {
  const g = n ? G.l2 : G.l1, i = n + 1;
  return [
    p(`lfoWave${i}`, g, 'Waveform', 4 + n, sel(0, 3, WAVES)),
    p(`lfoSync${i}`, g, 'MIDI Clock', n, sw(7, { relayout: true })),
    p(`lfoSpeed${i}`, g, 'Speed', n, full({ dynamic: (d) => ({ hidden: d[n] > 127 }) })),
    p(`lfoRate${i}`, g, 'Clock Rate', 4 + n, sel(4, 4, RATES, { dynamic: (d) => ({ hidden: d[n] < 128 }) })),
    p(`lfoDelay${i}`, g, 'Delay', 2 + n, full({ help: 'How long the LFO takes to come in.' })), p(`lfoSlow${i}`, g, 'Slow', 2 + n, sw(7)), p(`lfoKey${i}`, g, 'Key Sync', 4 + n, sw(3)),
  ];
};
const env = (n) => {
  const g = n ? G.e2 : G.e1, i = n + 1;
  return [
    p(`a${i}`, g, 'Attack', 6 + n, full()), p(`d${i}`, g, 'Decay', 8 + n, full()), p(`s${i}`, g, 'Sustain', 0x0a + n, full()), p(`r${i}`, g, 'Release', 0x0c + n, full()),
    p(`hold${i}`, g, 'Hold', 0x0f, { shift: 4 * n, bits: 4, min: 0, max: 15 }), p(`vel${i}`, g, 'Velocity', 0x0e, { shift: 4 * n, bits: 4, min: 0, max: 15 }),
    p(`curve${i}`, g, 'Attack Curve', 6 + n, sel(7, 1, list('Linear', 'Exponential'))),
  ];
};
const ctl = (key, label, offset) => [
  p(`${key}Dest`, G.matrix, `${label} To`, offset, sel(4, 4, DEST)), p(`${key}Amt`, G.matrix, `${label} Amount`, offset, { shift: 0, bits: 4, bias: 7, min: -7, max: 7, format: plus }),
];
/** Channel, output, voices, level ... : the 8 bytes a program and each part of a multi have. */
const partOf = (at, id, group, more) => [
  p(`out${id}`, group, 'Output', at, sel(4, 2, OUT, more)),
  p(`poly${id}`, group, 'Polyphony', at + 1, { min: 0, max: 16, format: (v) => (v ? String(v) : 'Off'), ...more }),
  p(`transpose${id}`, group, 'Transpose', at + 4, centre({ help: 'Semitones.', ...more })), p(`low${id}`, group, 'Lowest Note', at + 5, sel(0, 7, NOTES, { help: NUMBERS, ...more })), p(`high${id}`, group, 'Highest Note', at + 6, sel(0, 7, NOTES, { help: NUMBERS, ...more })),
];
const levelOf = (at, id, group) => [p(`level${id}`, group, 'Level', at + 2, full()), p(`pan${id}`, group, 'Pan', at + 3, full({ format: pan }))];

export const SOUND_PARAMS = [
  p('oscMode', G.osc, 'Mode', 0x21, sel(0, 2, list('Free', 'Ratio', 'Sync 1', 'Sync 2'), { help: 'Ratio: oscillator 2 keeps its distance to oscillator 1. Sync 1 and 2: oscillator 2 restarts with every, or every second, cycle of oscillator 1.' })),
  p('oscKey', G.osc, 'Key Sync', 0x14, sw(7)),
  ...osc(0), ...osc(1),
  p('mix', G.mix, 'Osc Mix', 0x22, full({ help: '0 is oscillator 1 alone, 127 oscillator 2 alone.' })), p('mixMod', G.mix, 'Mix Mod', 0x23, centre()), p('mixSrc', G.mix, 'Mix Mod Source', 0x26, sel(0, 4, SOURCES)),
  p('ring', G.mix, 'Ring Mod', 0x24, full()), p('ringMod', G.mix, 'Ring Mod Depth', 0x25, centre({ help: 'How far its source moves the ring modulation.' })), p('ringSrc', G.mix, 'Ring Mod Source', 0x26, sel(4, 4, SOURCES)),
  p('type', G.filter, 'Type', 0x2d, sel(6, 2, TYPE)), p('freq', G.filter, 'Frequency', 0x27, full()), p('res', G.filter, 'Resonance', 0x2a, full()), p('track', G.filter, 'Key Tracking', 0x2d, sel(0, 3, TRACK)),
  p('envMod', G.filter, 'Env Mod', 0x29, centre()), p('envSrc', G.filter, 'Env Mod Source', 0x29, sel(7, 1, list('Envelope 2', 'Envelope 1'))),
  p('freqMod', G.filter, 'Freq Mod', 0x28, centre()), p('freqSrc', G.filter, 'Freq Mod Source', 0x2c, sel(0, 4, LFOS)),
  p('resMod', G.filter, 'Resonance Mod', 0x2b, centre()), p('resSrc', G.filter, 'Resonance Mod Source', 0x2c, sel(4, 4, SOURCES)),
  ...lfo(0), ...lfo(1), ...env(0), ...env(1),
  p('portaType', G.porta, 'Type', 0x34, sel(4, 4, PORTA, { help: 'Type 1 glides from the last note, type 2 from the note its voice had. Pre 1-6 glide in from a fixed distance, in semitones.' })),
  p('porta', G.porta, 'Portamento', 0x33, full()), p('glide', G.porta, 'Auto Glide', 0x33, sw(7, { help: 'Tied notes glide and do not start the envelopes again.' })),
  ...levelOf(PROG, '', G.amp),
  p('trem', G.amp, 'Tremolo', 0x30, centre()), p('tremSrc', G.amp, 'Tremolo Source', 0x31, sel(0, 4, LFOS)), p('panMod', G.amp, 'Pan Mod', 0x2f, centre()), p('panSrc', G.amp, 'Pan Mod Source', 0x31, sel(4, 4, SOURCES)),
  ...ctl('wheel', 'Mod Wheel', 0x36), ...ctl('touch', 'Aftertouch', 0x35), ...ctl('breath', 'Breath', 0x37), ...ctl('joyX', 'Joystick X', 0x38), ...ctl('joyY', 'Joystick Y', 0x39), ...ctl('extX', 'External X', 0x3a), ...ctl('extY', 'External Y', 0x3b),
  p('bend', G.keys, 'Bend Range', 0x32, { shift: 0, bits: 4, min: 0, max: 12, help: 'Semitones.' }), p('sustain', G.keys, 'Sustain Pedal', 0x32, sw(7)),
  ...partOf(PROG, '', G.keys, { readOnly: true }),
  p('audition', G.panel, 'Audition Notes', 0x3e, sel(0, 4, AUDITION, { help: 'What the AUDITION button plays, by its name on the display.' })),
  p('showOsc', G.panel, 'Oscillator Knobs', 0x3c, sel(0, 1, list('Oscillator 1', 'Oscillator 2'), { generator: false })), p('showLfo', G.panel, 'LFO Knobs', 0x3d, sel(1, 1, LFOS, { generator: false })), p('showEnv', G.panel, 'Envelope Knobs', 0x3d, sel(0, 1, SOURCES.slice(0, 2), { generator: false })),
];

// ------------------------------------------------------------------ arpeggiator and effects: in a multi, and in the global settings for Program mode
const arp = (at, section) => {
  const g = 'Arpeggiator', s = (key, label, offset, more) => ({ ...p(key, g, label, offset, more), section });
  return [
    s('arpOn', 'Arpeggiator', at, sw(7)), s('arpMode', 'Mode', at + 3, sel(5, 3, list('Up', 'Down', 'Up/down 1', 'Up/down 2', 'As played', 'Random', 'Gate'))), s('arpOct', 'Octaves', at + 2, sel(6, 2, [[0, '1'], [1, '2'], [2, '3']])),
    s('arpSync', 'MIDI Clock', at + 1, sw(7, { relayout: true, set: (d, v) => { d[at + 1] = v ? 0x80 | Math.min(15, (d[at + 1] & 127) >> 3) : (d[at + 1] & 15) << 3; } })),
    s('arpRate', 'Rate', at + 1, full({ dynamic: (d) => ({ hidden: d[at + 1] > 127 }) })), s('arpClock', 'Clock Rate', at + 1, sel(0, 4, RATES, { dynamic: (d) => ({ hidden: d[at + 1] < 128 }) })),
    s('arpWidth', 'Gate Length', at + 4, full()), s('arpLatch', 'Latch', at + 2, sw(5)), s('arpReset', 'Reset After', at + 3, { shift: 0, bits: 5, min: 0, max: 16, format: (v) => (v ? String(v) : 'Off') }),
  ];
};
const fx = (at, section) => {
  const s = (key, label, offset, more) => ({ ...p(key, 'Effect', label, offset, more), section });
  return [s('fx', 'Effect', at, { relayout: true, options: list('Off', 'Chorus', 'Flanger') }), s('fxDepth', 'Depth', at + 1, full()), s('fxRate', 'Rate', at + 2, full()), s('fxMod', 'Modulation', at + 3, full()), s('fxBack', 'Feedback', at + 4, full())];
};

const PROGRAMS = upTo(2 * PROGS).map((v) => [v, v < PROGS ? `PROG* ${v + 1}` : `PROG ${v - PROGS + 1} (factory)`]);
export const MULTI_PARAMS = [
  ...upTo(PARTS).flatMap((n) => {
    const at = n * EXT, g = `Part ${n + 1}`;
    const [out, voices, tr, low, high] = partOf(at, n + 1, g, {});
    const poly = { ...voices, relayout: true, help: 'Sixteen in all over the eight parts, fifteen while the effect is on.', dynamic: (d) => ({ max: Math.max(d[at + 1], voicesOf(d) - upTo(PARTS).reduce((sum, k) => sum + (k === n ? 0 : d[k * EXT + 1]), 0)) }) };
    return [
      p(`prog${n + 1}`, g, 'Program', 0x40 + n, { options: PROGRAMS }),
      p(`ch${n + 1}`, g, 'MIDI Channel', at, sel(0, 4, CHANNELS)), poly, ...levelOf(at, n + 1, g), out, tr, low, high,
    ].map((x) => ({ ...x, section: `p${n + 1}` }));
  }),
  ...arp(0x48, 'common').flatMap((x) => (x.key === 'arpOn' ? [x, { ...p('arpCh', 'Arpeggiator', 'MIDI Channel', 0x48, sel(0, 4, CHANNELS)), section: 'common' }] : [x])),
  ...fx(0x4e, 'common'),
];
export const GLOBAL_PARAMS = [
  p('mode', 'Global', 'Start In', 0, { options: list('Program mode', 'Multi mode') }),
  p('prog', 'Global', 'Program', 2, { options: PROGRAMS }), p('multi', 'Global', 'Multi', 1, { options: upTo(FIRST + MULTIS).map((v) => [v, `MULT ${v + 1}${v < FIRST ? ' (factory)' : ''}`]) }),
  p('master', 'Global', 'MIDI Channel', 3, { options: CHANNELS, help: 'Program mode plays on it. In Multi mode program changes on it choose a multi.' }),
  p('wizard', 'Global', 'Sound Wizard', 5, { options: WIZARD, help: 'What the SOUND WIZARD button changes, and how much.' }),
  ...arp(8), ...fx(0x0e),
];
