// Casio CTK / WK / AT keyboards: the DSP types, their settings and the built-in DSPs, from the MIDI Implementation (parts VII and VIII)
// and the DSP lists of the CTK-6000 and CTK-7000 user's guides (the two lists are the same).

/** A setting with few choices: [the value the unit sends, its text, the lowest value it takes for it]. */
const steps = (names, sent, from) => names.map((t, i) => [sent[i], t, from[i]]);
const SIX = [[0, 0x19, 0x33, 0x4c, 0x66, 0x7f], [0, 0x15, 0x2a, 0x40, 0x55, 0x6a]], FOUR = [[0, 0x2a, 0x55, 0x7f], [0, 0x20, 0x40, 0x60]], THREE = [[0, 0x40, 0x7f], [0, 0x2a, 0x55]], TWO = [[0, 0x7f], [0, 0x40]];
export const STEPS = {
  six: steps(['0', '1', '2', '3', '4', '5'], ...SIX), four: steps(['0', '1', '2', '3'], ...FOUR),
  wave1: steps(['Off', 'Sine', 'Triangle', 'Random'], ...FOUR), wave2: steps(['Sine', 'Triangle', 'Random'], ...THREE), wave3: steps(['Sine', 'Triangle'], ...TWO),
  chorus: steps(['Mono', 'Stereo', 'Tri'], ...THREE), delay: steps(['By time', 'By time and ratios'], ...TWO), ring: steps(['Ring', 'Ring and input', 'Ring and input, chorus'], ...THREE),
  brake: steps(['Rotate', 'Stop'], ...TWO), speed: steps(['Slow', 'Fast'], ...TWO),
  reflection: steps(['1', '2', '3', '4', '5', '6', '7', '8'], [0, 0x12, 0x24, 0x36, 0x49, 0x5b, 0x6d, 0x7f], [0, 0x10, 0x20, 0x30, 0x40, 0x50, 0x60, 0x70]),
};
const W = (t) => ['LFO waveform', t], SINGLE = [
  [0x01, 'Wah', 'Resonance', 'Manual', 'LFO rate', 'LFO depth', W('wave1')],
  [0x02, 'Compressor', 'Attack', 'Release', 'Level', 'Threshold'],
  [0x03, 'Distortion', 'Gain', 'Level'],
  [0x04, 'Enhancer', 'Low frequency', 'Low phase', 'High frequency', 'High phase'],
  [0x05, 'Auto Pan', 'LFO rate', 'LFO depth', W('wave3')],
  [0x06, 'Tremolo', 'LFO rate', 'LFO depth', W('wave3')],
  [0x07, 'Phaser', 'Resonance', 'LFO rate', 'LFO depth', W('wave2')],
  [0x08, 'Flanger', 'LFO rate', 'LFO depth', W('wave2'), 'Feedback'],
  [0x09, 'Chorus', 'LFO rate', 'LFO depth', W('wave3'), 'Feedback', ['Type', 'chorus']],
  [0x0a, 'Delay', 'Time', 'Feedback', 'Ratio left', 'Ratio right', ['Wet level', 'six'], ['Type', 'delay']],
  [0x0b, 'Reflection', ['Pattern', 'reflection'], 'Feedback'],
  [0x0c, 'Rotary', ['Overdrive gain', 'four'], 'Overdrive level', ['Speed', 'speed'], ['Brake', 'brake'], 'Fall acceleration', 'Rise acceleration', 'Slow rate', 'Fast rate'],
  [0x0d, 'Ring Modulator', 'Oscillator frequency', 'LFO rate', 'LFO depth', ['Output', 'ring']],
  [0x0e, 'Lo-Fi', 'Wow and flutter rate', 'Wow and flutter depth', ['Noise 1 level', 'six'], ['Noise 2 level', 'six'], ['Noise 2 density', 'six'], ['Bit', 'four']],
];
const HALF = {
  Wah: [W('wave1'), 'LFO rate', 'LFO depth'], Compressor: ['Threshold', 'Level'], Distortion: ['Gain', 'Level'], Chorus: [W('wave3'), 'LFO rate', 'LFO depth'], Flanger: [W('wave2'), 'LFO rate', 'LFO depth'],
  Reflection: ['Feedback'], Tremolo: [W('wave3'), 'LFO rate', 'LFO depth'], 'Auto Pan': [W('wave3'), 'LFO rate', 'LFO depth'],
};
const DUAL = [
  [0x41, 'Wah', ['Compressor', 'Distortion', 'Chorus', 'Flanger', 'Reflection', 'Tremolo', 'Auto Pan']], [0x48, 'Compressor', ['Wah', 'Distortion', 'Chorus', 'Flanger', 'Reflection', 'Tremolo', 'Auto Pan']],
  [0x50, 'Distortion', ['Wah', 'Compressor', null, 'Chorus', 'Flanger', 'Reflection', 'Tremolo', 'Auto Pan']], [0x5d, 'Chorus', ['Reflection', null, 'Auto Pan']], [0x65, 'Flanger', ['Reflection', null, 'Auto Pan']],
  [0x6a, 'Reflection', ['Distortion', 'Chorus', null, null, null, 'Auto Pan']], [0x72, 'Tremolo', ['Distortion', 'Chorus', 'Flanger', 'Reflection']],
];
const named = (part) => HALF[part].map((x) => (Array.isArray(x) ? [`${part}: ${x[0]}`, x[1]] : `${part}: ${x}`));
/** Every type in the order of its number (1 to 46): { id: the number in the messages, name, values: [label | [label, STEPS key]] }. */
export const TYPES = [
  ...SINGLE.map(([id, name, ...values]) => ({ id, name, values })),
  ...DUAL.flatMap(([id, a, l]) => l.flatMap((b, i) => (b ? [{ id: id + i, name: `${a} - ${b}`, values: [...named(a), ...named(b)] }] : []))),
];
/** The built-in DSPs 1 to 100: name and type number. */
export const PRESETS = ('Comp 1:2|Comp 2:2|Enhance1:4|Enhance2:4|Phaser 1:7|Phaser 2:7|Phaser 3:7|Chorus 1:9|Chorus 2:9|Chorus 3:9|Chorus 4:9|Chorus 5:9|CmpCho 1:24|CmpCho 2:24|RefCho:41|Flanger1:8|Flanger2:8|Flanger3:8|Flanger4:8|CmpFln:25'
  + '|Delay 1:10|Delay 2:10|Delay 3:10|Delay 4:10|Delay 5:10|Reflect1:11|Reflect2:11|Reflect3:11|CmpRef:26|ChoRef 1:36|ChoRef 2:36|ChoRef 3:36|FlnRef 1:38|FlnRef 2:38|FlnRef 3:38|Tremolo:6|CmpTrm:27|TrmRef:46|TrmCho 1:44|TrmCho 2:44'
  + '|TrmFln 1:45|TrmFln 2:45|TrmDst 1:43|TrmDst 2:43|AutoPan:5|CmpPan:28|ChoPan 1:37|ChoPan 2:37|FlnPan 1:39|FlnPan 2:39|RefPan 1:42|RefPan 2:42|Rotary 1:12|Rotary 2:12|Rotary 3:12|Rotary 4:12|Rotary 5:12|Wah 1:1|Wah 2:1|Wah 3:1'
  + '|Wah 4:1|CmpWah:22|WahCho 1:17|WahCho 2:17|WahFln 1:18|WahFln 2:18|WahDst 1:16|WahDst 2:16|WahTrm 1:20|WahTrm 2:20|WahPan 1:21|WahPan 2:21|WahRef 1:19|WahRef 2:19|WahCmp 1:15|WahCmp 2:15|Dist 1:3|Dist 2:3|Dist 3:3|DstCmp:30'
  + '|CmpDst:23|DstTrm 1:34|DstTrm 2:34|DstPan 1:35|DstPan 2:35|DstCho 1:31|DstCho 2:31|DstFln 1:32|DstFln 2:32|DstFln 3:32|DstWah 1:29|DstWah 2:29|DstWah 3:29|DstWah 4:29|DstRef:33|RefDst:40|Lo-Fi:14|RingMod1:13|RingMod2:13|RingMod3:13').split('|').map((x) => { const i = x.lastIndexOf(':'); return { name: x.slice(0, i), type: Number(x.slice(i + 1)) }; });
/** Parts 1 to 32 as the document assigns them: A01 to A16, B01 to B16. */
export const PARTS = ['Upper 1', 'Upper 2', 'Lower', 'Auto harmonize', 'System upper 1', 'System upper 2', 'System lower', 'Metronome', 'Percussion', 'Drums', 'Bass', 'Chord 1', 'Chord 2', 'Chord 3', 'Chord 4', 'Chord 5'];
export const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
