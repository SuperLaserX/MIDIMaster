// Roland VT-4 (operating system 1.03): the values of its memories, with the names of the OS. The names of the types of an effect
// and of their four parameters are from Roland's MIDI Implementation 1.02, the texts of the settings from the Owner's Manual; numbers
// (Hz, ms, dB) come from the OS (docs/devices/roland-vt4.md).
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const texts = (...t) => t.map((x, i) => [i, x]), OFF_ON = texts('OFF', 'ON');
/** The frequencies of the equalizer. */
const FREQ = [30, 31, 32, 34, 35, 37, 38, 40, 41, 43, 45, 47, 49, 51, 53, 56, 58, 61, 63, 66, 69, 72, 76, 79, 83, 86, 90, 94, 99, 103, 108, 113, 118, 124, 129, 135, 142, 148, 155, 162, 170, 178, 186, 195, 204, 214, 224, 234, 246, 257, 269, 282, 296, 310, 324, 340, 356, 373, 391, 409, 429, 449, 471, 493, 517, 541, 567, 594, 623, 653, 684, 717, 751, 787, 825, 865, 906, 950, 995, 1043, 1093, 1146, 1201, 1259, 1320, 1383, 1450, 1519, 1593, 1669, 1750, 1834, 1922, 2015, 2112, 2214, 2320, 2432, 2550, 2672, 2801, 2936, 3078, 3226, 3382, 3545, 3716, 3896, 4083, 4281, 4487, 4704, 4931, 5168, 5418, 5679, 5954, 6241, 6542, 6858, 7189, 7536, 7900, 8281, 8681, 9100, 9539, 10000];
const Q = '0.1 0.104 0.108 0.112 0.116 0.121 0.126 0.131 0.136 0.141 0.147 0.152 0.158 0.165 0.171 0.178 0.185 0.193 0.201 0.209 0.217 0.226 0.235 0.245 0.255 0.265 0.276 0.288 0.299 0.312 0.324 0.338 0.352 0.366 0.382 0.397 0.414 0.431 0.449 0.468 0.487 0.508 0.529 0.551 0.574 0.598 0.623 0.649 0.676 0.705 0.734 0.765 0.797 0.831 0.866 0.902 0.94 0.98 1.02 1.06 1.11 1.16 1.2 1.26 1.31 1.36 1.42 1.48 1.54 1.61 1.68 1.75 1.82 1.9 1.98 2.07 2.15 2.24 2.34 2.44 2.54 2.65 2.76 2.88 3 3.13 3.26 3.4 3.55 3.7 3.85 4.02 4.19 4.37 4.55 4.74 4.95 5.16 5.38 5.6 5.84 6.09 6.35 6.62 6.9 7.2 7.5 7.82 8.15 8.5 8.86 9.24 9.63 10 10.5 10.9 11.4 11.9 12.4 12.9 13.4 14 14.6 15.2 15.9 16.6 17.3 18'.split(' ');
export const TABLES = { FREQ, Q };
const hz = (f) => (f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(f < 10000 ? 2 : 1)} kHz`), db = (x) => `${x > 0 ? '+' : ''}${x.toFixed(1)} dB`;
/** The curve of most levels in the OS: 0 to 1, half of the way is a quarter of the level. */
export const curve = (v) => (10 ** (v / 255) - 1) / 9;
const centre = (v) => (v === 128 ? '0' : v > 128 ? `+${v - 128}` : `${v - 128}`);

// ------------------------------------------------------------------ the memories: [offset, bytes, key, label, group, highest value or list, first value, help, more]
export const G = { fx: 'Effects', faders: 'Panel settings', robot: 'ROBOT', feedback: 'Feedback', h1: 'HARMONY 1', h2: 'HARMONY 2', h3: 'HARMONY 3', fxOne: 'Effect', eq: 'EQUALIZER', lowShelf: 'LOW SHELF', lowMid: 'LOW MID', highMid: 'HIGH MID', highShelf: 'HIGH SHELF' };
/** The five effects with 8 stored variations each: [object, name on the unit, address in use, address stored, controller for the variation, ID in the patch]. */
export const EFFECTS = [
  ['robot', 'ROBOT', 0x20, 0x21, 79, 4], ['harmony', 'HARMONY', 0x30, 0x31, 82, 5], ['vocoder', 'VOCODER', 0x60, 0x61, 81, 6], ['megaphone', 'MEGAPHONE', 0x40, 0x41, 80, 7], ['reverb', 'REVERB', 0x50, 0x51, 83, 8],
];
export const PATCH = [
  [0, 1, 'robot', 'ROBOT switch', G.fx, { options: texts('OFF', 'ON', 'KEY') }, 0, 'KEY: notes set the pitch of the robot voice.'],
  [1, 1, 'harmony', 'HARMONY switch', G.fx, { options: OFF_ON }, 0, 'Switches the harmony on.'],
  [2, 1, 'vocoder', 'VOCODER switch', G.fx, { options: OFF_ON }, 0, 'Switches the vocoder on.'],
  [3, 1, 'megaphone', 'MEGAPHONE switch', G.fx, { options: OFF_ON }, 0, 'Switches the megaphone on.'],
  ...EFFECTS.map(([key, name, , , , at]) => [at, 1, `${key}Type`, `${name} variation`, G.fx, 7, 0, `One of the 8 stored variations. The ${name[0]}${name.slice(1).toLowerCase()} page edits them.`, { variation: key }]),
  [9, 2, 'pitch', 'Pitch', G.faders, 255, 128, 'Pitch of the voice. 0: no change.', { format: centre, fader: true }],
  [11, 2, 'formant', 'Formant', G.faders, 255, 128, 'Character of the voice, from deep to thin. 0: no change.', { format: centre, fader: true, cc: 54 }],
  [13, 2, 'balance', 'Balance', G.faders, 255, 255, 'From the direct voice (0) to the effect (255).', { fader: true, cc: 56 }],
  [15, 2, 'reverbLevel', 'Reverb', G.faders, 255, 128, 'Amount of reverb. With the type Dub echo it also makes the echo time longer.', { fader: true, cc: 57 }],
  [17, 2, 'autoPitch', 'Auto pitch', G.faders, 255, 0, 'How strongly the pitch goes to the notes of the key.', { cc: 55 }],
  [19, 1, 'key', 'Key', G.faders, { options: NOTES.map((x, i) => [i, x]) }, 0, 'Key for Auto pitch and the harmony.', { cc: 48, raw: true }],
  [20, 2, 'level', 'Global level', G.faders, 255, 128, 'Level of the scene. The panel has no control for it.'],
];
export const PATCH_SIZE = 0x27, PATCH_NAME = 0x16;
export const ROBOT = [
  [0, 1, 'octave', 'OCTAVE', G.robot, { options: texts('2 octaves down', '1 octave down', 'No change', '1 octave up') }, 2, 'Octave of the robot voice.'],
  [1, 1, 'fdbSwitch', 'FDB SWITCH', G.feedback, { options: OFF_ON }, 0, 'Switches the feedback on.'],
  [2, 2, 'fdbResonance', 'FDB RESONANCE', G.feedback, 255, 200, 'How long the feedback rings.'], [4, 2, 'fdbLevel', 'FDB LEVEL', G.feedback, 255, 200, 'Level of the feedback.'],
];
export const ROBOT_SIZE = 0x18; // 07-16 are for a name, but the OS reads them as 0 and ignores a write: no message holds the name of a robot variation
const INTERVALS = texts('-1 octave', '-7', '-6', '-5', '-3', '0', '+3', '+5', '+6', '+7', '+1 octave');
export const HARMONY = upTo(3).flatMap((i) => [
  [6 + i, 1, `key${i + 1}`, 'KEY', G[`h${i + 1}`], { options: INTERVALS }, i ? 5 : 7, 'Interval to your voice in the key of the scene. +3: a third above.'],
  [2 * i, 2, `level${i + 1}`, 'LEVEL', G[`h${i + 1}`], 255, i ? 0 : 200, 'Level of this harmony voice.'],
  [9 + 2 * i, 2, `gender${i + 1}`, 'GENDER', G[`h${i + 1}`], 255, 128, 'Character of this voice, from deep to thin. 0: no change.', { format: centre }],
]);
export const HARMONY_SIZE = 0x24, HARMONY_NAME = 0x13;

// ------------------------------------------------------------------ megaphone, vocoder, reverb: a type and four parameters. The MIDI value of a type is its number in the OS less 1, so 7Fh is "none".
const NOTE_VALUES = ['1/64.', '1/32', '1/16T', '1/32.', '1/16', '1/8T', '1/16.', '1/8', '1/4T', '1/8.', '1/4', '1/2T', '1/4.', '1/2', '1/1T', '1/2.', '1/1'];
const p = (label, help, more) => ({ label, help, ...more }), none = p('', '', { unused: true });
const pick = (label, help, list) => p(label, help, { list });
const cut = (what) => p('Low Cut', `Takes the lows out of the ${what}, below 20 Hz to 800 Hz.`, { format: (v) => hz(20 + 780 * curve(v)) }), high = (from) => p('High Cut', `Takes the highs out. 0: from ${from}. 255: from 630 Hz.`);
const ECHOES = pick('Mode', 'One of four patterns of the echoes between left and right.', ['Pattern 1', 'Pattern 2', 'Pattern 3', 'Pattern 4']);
const hall = [p('Pre Delay', 'Time before the reverb starts.', { format: (v) => `${v} ms` }), p('Feedback', 'How much of the reverb goes back into it.'), cut('reverb'), high('12.5 kHz')];
const level = p('Effect Level', 'Level of the vocoder voice.'), color = p('OSC Color', 'Color of the sound that carries the voice.'), release = p('Release', 'How long the vocoder holds a sound: 2 ms at 0, 0.8 s at 128, 20 s at 255.');
export const TYPES = {
  megaphone: {
    title: 'Megaphone',
    1: ['Megaphone', [p('Clip Gain', 'Distortion of the megaphone.', { format: (v) => db(-30 + 60 * v / 255) }), p('Direct Level', 'Level of the voice without the effect.'), p('Volume', 'Level of the effect.'), none]],
    2: ['Radio', [p('Drive', 'Distortion of the radio.'), p('Sampling Rate', 'A low rate takes the highs out. 0: up to 13.9 kHz. 255: up to 2 kHz.'), p('Low Cut', 'Takes the lows out, below 10 Hz to 5.6 kHz.'), p('High Cut', 'Takes the highs out, above 10 Hz to 5.6 kHz.')]],
    3: ['BBD Chorus', [pick('Mode', 'One of three chorus modes.', ['Mode 1', 'Mode 2', 'Mode 3']), p('Depth', 'Depth of the chorus.'), p('Effect Level', 'Level of the chorus.'), p('Noise Level', 'Level of the noise of an old chorus.')]],
    4: ['Strobo', [p('Wave Shape', 'Shape of the strobe movement.'), p('Rate', 'Speed of the strobe: 250 ms at 0, 55 ms at 255.'), p('Depth', 'Depth of the strobe.'), p('Level', 'Level of the effect.')]],
  },
  vocoder: {
    title: 'Vocoder',
    1: ['Vintage', [p('Release', 'How long the vocoder holds a sound.'), p('Tone', 'Tone of the vocoder.'), p('Consonant', 'Level of consonants such as s and t.'), level]],
    2: ['Advanced', [release, p('Tone', 'Moves the bands down or up. 0: no change.', { format: centre }), color, level]],
    3: ['Talk Box', [release, p('Formant Depth', 'Strength of a fixed tone curve over the 34 bands.'), color, level]],
    4: ['Spell Toy', [p('Release', 'How long the vocoder holds a sound.', { format: (v) => `${(10 * 10 ** (v / 255)).toFixed(1)} ms` }), p('Tone', 'Limit of the highs.', { format: (v) => hz(8000 - 7000 * curve(v)) }), color, level]],
  },
  reverb: {
    title: 'Reverb',
    1: ['Reverb', hall], 2: ['Echo', hall], 5: ['Deep reverb', hall], 6: ['VT reverb', hall],
    3: ['Delay', [ECHOES, pick('Sync Note', 'Time between the echoes, from the tempo. T: triplet. Dot: dotted note.', NOTE_VALUES), cut('echoes'), high('12.5 kHz')]],
    4: ['Dub echo', [ECHOES, p('Feedback', 'How many times the echo repeats.'), cut('echoes'), high('8 kHz')]],
  },
};
export const THRU = 0x7f, FX_SIZE = 0x1d, FX_NAME = 0x0c, FX_AT = [1, 3, 5, 7];
export const typeOf = (kind, d) => TYPES[kind][(d[0] + 1) & 0x7f];

const freq = { options: FREQ.map((f, i) => [i, hz(f)]) }, q = { options: Q.map((x, i) => [i, x]) }, gain = [40, 20, 'Cuts or raises the level.', { format: (v) => `${v > 20 ? '+' : ''}${v - 20} dB` }];
export const EQUALIZER = [
  [0, 1, 'on', 'EQUALIZER', G.eq, { options: OFF_ON }, 0, 'Switches the equalizer on.'],
  [1, 1, 'lowF', 'FREQUENCY', G.lowShelf, freq, 0, 'The band works below this frequency.', { knob: true }], [2, 1, 'lowG', 'GAIN', G.lowShelf, ...gain],
  [3, 1, 'lowMidF', 'FREQUENCY', G.lowMid, freq, 0, 'Middle of the band.', { knob: true }], [4, 1, 'lowMidQ', 'Q', G.lowMid, q, 0, 'A higher value makes the band narrower.', { knob: true }], [5, 1, 'lowMidG', 'GAIN', G.lowMid, ...gain],
  [6, 1, 'highMidF', 'FREQUENCY', G.highMid, freq, 0, 'Middle of the band.', { knob: true }], [7, 1, 'highMidQ', 'Q', G.highMid, q, 0, 'A higher value makes the band narrower.', { knob: true }], [8, 1, 'highMidG', 'GAIN', G.highMid, ...gain],
  [9, 1, 'highF', 'FREQUENCY', G.highShelf, freq, 0, 'The band works above this frequency.', { knob: true }], [10, 1, 'highG', 'GAIN', G.highShelf, ...gain],
];
/** EQ_ON2: the OS has the switch at a second address by mistake. A whole message that holds another value there would change it. */
export const EQ_SIZE = 0x21, EQ_NAME = 0x10, EQ_ON2 = 0x0b;
export const SYSTEM = [
  [0, 1, 'channel', 'MIDI channel', 'MIDI', { options: [...upTo(16).map((i) => [i + 1, String(i + 1)]), [17, 'All (OMNI)']] }, 17, 'Channel for sending and receiving.'],
  [8, 1, 'midiInMode', 'MIDI IN MODE', 'MIDI', { options: OFF_ON }, 0, 'Robot voice when the MIDI notes stop. OFF: it holds. ON: it stops.'],
  [1, 1, 'gate', 'GATE LEVEL', 'Microphone', { options: texts('OFF', '-51', '-45', '-36') }, 1, 'Closes the input below this level.'],
  [2, 1, 'lowCut', 'LOW CUT', 'Microphone', { options: texts('OFF', '50', '100', '200') }, 1, 'Takes rumble out of the input, below this frequency in Hz.'],
  [3, 1, 'enhancer', 'ENHANCER', 'Microphone', { options: texts('OFF', '1', '2', '3') }, 0, 'Makes the voice clearer.'],
  [4, 1, 'formantDepth', 'FORMANT DEPTH', 'Voice', { options: texts('0', '1', '2', '3') }, 3, 'Range of the FORMANT slider.'],
  [6, 1, 'carrier', 'EXTERNAL CARRIER', 'Voice', { options: OFF_ON }, 0, 'ON: the sound at the USB channels TO CARRIER (5-6) is the carrier of the vocoder.'],
  [9, 1, 'routing', 'PITCH & FORMANT ROUTING', 'Voice', { options: OFF_ON }, 0, 'ON: pitch and formants are always converted. OFF: not always.'],
  [5, 1, 'monitor', 'MONITOR MODE', 'Output', { options: OFF_ON }, 0, 'ON: the VOLUME knob changes only the PHONES jack. The LINE OUT level is fixed.'],
  [7, 1, 'usbMix', 'USB MIXING', 'Output', 20, 20, 'Balance of the USB sound and the microphone. The manual calls it Playback level.'],
  [10, 1, 'mute', 'MUTE MODE', 'Output', { options: OFF_ON }, 0, 'What the BYPASS button does. OFF: it turns the effects off. ON: it mutes the sound.'], [11, 1, 'cue', 'CUE MODE', 'Output', { options: OFF_ON }, 0, 'ON: opens one more level in the output section. Roland does not describe it, and what you hear from it is not known. On the unit: power on with ROBOT held, KEY at F#.'],
];
export const SYSTEM_SIZE = 16;
