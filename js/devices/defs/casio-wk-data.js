// Casio WK-3300 / 3800 / 8000, PX-410R / 575R: lists of the MIDI Implementation (parts VII and VIII).

export const CHORUS = ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback Chorus', 'Flanger 1', 'Short Delay', 'Short Delay FB', 'Soft Chorus', 'Bright Chorus', 'Deep Chorus', 'Flanger 2', 'Flanger 3', 'Flanger 4', 'Short Delay Modulation', 'Short Delay Modulation FB'];
export const REVERB = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate 1', 'Delay', 'Panning Delay', 'Plate 2', 'Plate 3', 'Large Room 1', 'Large Room 2', 'Stadium 1', 'Stadium 2', 'Long Delay', 'Long Panning Delay'];
export const EQ = ['Standard', 'Bass +', 'Treble +', 'Loudness', 'Mellow', 'Bright', 'Rock', 'Dance', 'Jazz', 'Classic'];

/** Settings with few choices: [the value the unit sends, its text, the lowest value it takes for it]. */
const steps = (names, sent, from = sent) => names.map((t, i) => [sent[i], t, from[i]]), eighths = [0, 16, 32, 48, 64, 80, 96, 112];
export const STEPS = {
  l: steps(['200 Hz', '400 Hz', '800 Hz'], [0, 0x40, 0x7f], [0, 0x2b, 0x56]), h: steps(['6 kHz', '8 kHz', '10 kHz'], [0, 0x40, 0x7f], [0, 0x2b, 0x56]),
  m: steps(['1 kHz', '1.3 kHz', '1.6 kHz', '2 kHz', '3 kHz', '4 kHz', '6 kHz', '8 kHz'], eighths), t: steps(['0', '1', '2', '3', '4', '5', '6', '7'], eighths),
  s: steps(['Slow', 'Fast'], [0, 0x7f], [0, 0x40]), b: steps(['Rotate', 'Stop'], [0, 0x7f], [0, 0x40]),
  // -12 to +12 in steps of 5; the middle one covers 8 values
  g: Array.from({ length: 25 }, (_, i) => { const v = i < 13 ? 5 * i : 5 * i + 3; return [v, i === 12 ? '0' : i < 12 ? String(i - 12) : `+${i - 12}`, v]; }),
};

/** The DSP types by number: name, then its values: place (0 to 7 on the panel, 8 to 23 inside), kind (a STEPS key, c: around 0), label. */
const TABLE = {
  0: ['Auto Pan', '0 Rate|1 Depth'],
  1: ['Tremolo', '0 Rate|1 Depth'],
  2: ['2-Band EQ', '0l Low frequency|1g Low gain|2h High frequency|3g High gain'],
  3: ['3-Band EQ', '0l Low frequency|1g Low gain|2m Mid frequency|3g Mid gain|4h High frequency|5g High gain'],
  4: ['LFO Wah', '0 Input level|1 Resonance|2 Manual|3 LFO rate|4 LFO depth'],
  5: ['Auto Wah', '0 Input level|1 Resonance|2 Manual|3c Depth|8 Sensitivity'],
  6: ['Compressor', '0 Depth|1 Attack|2 Release|3 Level|8 Threshold'],
  7: ['Limiter', '0 Limit|1 Attack|2 Release|3 Level'],
  8: ['Distortion', '0 Gain|1 Low|2 High|3 Level'],
  9: ['Stereo Phaser', '0 Resonance|1c Manual|2 Rate|3 Depth|4 Wet level'],
  10: ['Phaser', '0 Resonance|1c Manual|2 Rate|3 Depth|4 Wet level'],
  11: ['Rotary', '0 Speed|1b Brake|2 Fall acceleration|3 Rise acceleration|4 Slow rate|5 Fast rate'],
  12: ['Overdrive Rotary', '0 Overdrive gain|1 Overdrive level|2s Speed|3b Brake|4 Fall acceleration|5 Rise acceleration|6 Slow rate|7 Fast rate'],
  13: ['Enhancer', '0 Low frequency|1 Low gain|2 High frequency|3 High gain'],
  14: ['Ring Modulator', '0 Oscillator frequency|1 LFO rate|2 LFO depth|3 Wet level|4 Dry level'],
  15: ['Lo-Fi', '0 Noise 1 level|1 Noise 1 density|2 Noise 2 level|3 Noise 2 density|4 Tone|5 Resonance|6c Bass|7 Level'],
  16: ['1-Phase Chorus', '0 LFO rate|1 LFO depth|2c Feedback|3 Wet level'],
  17: ['Sin 2-Phase Chorus', '0 LFO rate|1 LFO depth|2c Feedback|3 Wet level'],
  18: ['3-Phase Chorus', '0 Rate 1|1 Depth 1|2 Rate 2|3 Depth 2|4 Wet level'],
  19: ['Tri 2-Phase Chorus', '0 LFO rate|1 LFO depth|2c Feedback|3 Wet level'],
  20: ['Stereo Delay 1', '0 Delay time|1 Wet level|2 Feedback|3 High damp|4 Ratio left|5 Ratio right'],
  21: ['Stereo Delay 2', '0 Delay time|1 Wet level|2 Feedback|3 High damp|4 Ratio left|5 Ratio right'],
  22: ['3-Tap Delay', '0 Delay time|1 Wet level|2 Feedback|3 High damp|4 Ratio left|5 Ratio center|6 Ratio right'],
  23: ['Gate Reverb', '0 LPF|1 HPF|2 Feedback|3 High damp|4 Diffusion|5 Wet level|6 Dry level'],
  24: ['Reverse Gate Reverb', '0 LPF|1 HPF|2 Feedback|3 High damp|4 Diffusion|5 Wet level|6 Dry level'],
  25: ['Reflection', '0t Type|1 Wet level|2 Feedback|3 Tone'],
  26: ['Flanger', '0 LFO rate|1 LFO depth|2c Feedback|3 Wet level'],
  27: ['Reverb', '0 Tone|1 Time|2 High damp|3 ER level|4 Wet level'],
  28: ['2-Tap Delay', '0 Delay time|1 Wet level|2 Feedback|3 High damp|4 Ratio left|5 Ratio right'],
  29: ['Acoustic Resonance', '0l Low frequency|1g Low gain|2m Low-Mid frequency|3g Low-Mid gain|4m Mid-High frequency|5g Mid-High gain|6h High frequency|7g High gain'],
  32: ['Multi 00: Chorus, Delay', '0 Chorus: Rate|1 Chorus: Depth|2c Chorus: Feedback|3 Chorus: Wet level|4 Delay: Time|5 Delay: Wet level|6 Delay: Feedback|7 Delay: High damp'],
  33: ['Multi 01: Chorus, Delay', '0 Chorus: Fast rate|1 Chorus: Fast depth|2 Chorus: Slow rate|3 Chorus: Slow depth|4 Chorus: Wet level|5 Delay: Time|6 Delay: Wet level|7 Delay: Feedback|11 Delay: High damp|12 Delay: Ratio left|13 Delay: Ratio center|14 Delay: Ratio right'],
  34: ['Multi 02: Phaser, Chorus', '0 Phaser: Resonance|1c Phaser: Manual|2 Phaser: Rate|3 Phaser: Depth|4 Chorus: Rate 1|5 Chorus: Depth 1|6 Chorus: Rate 2|7 Chorus: Depth 2|11 Phaser: Wet level'],
  35: ['Multi 03: Flanger, Delay', '0 Flanger: LFO rate|1 Flanger: LFO depth|2c Flanger: Feedback|3 Flanger: Wet level|4 Delay: Time|5 Delay: Wet level|6 Delay: Feedback|7 Delay: High damp|14 Delay: Ratio left|15 Delay: Ratio right'],
  36: ['Multi 04: Phaser, Delay', '0 Phaser: Resonance|1c Phaser: Manual|2 Phaser: Rate|3 Phaser: Depth|4 Phaser: Wet level|5 Delay: Time|6 Delay: Wet level|7 Delay: Feedback|13 Delay: High damp|14 Delay: Ratio left|15 Delay: Ratio right'],
  37: ['Multi 05: Enhancer, Chorus', '0 Enhancer: Low frequency|1 Enhancer: Low gain|2 Enhancer: High frequency|3 Enhancer: High gain|4 Chorus: LFO rate|5 Chorus: LFO depth|6c Chorus: Feedback|7 Chorus: Wet level'],
  38: ['Multi 06: Enhancer, Delay', '0 Enhancer: Low frequency|1 Enhancer: Low gain|2 Enhancer: High frequency|3 Enhancer: High gain|4 Delay: Time|5 Delay: Wet level|6 Delay: Feedback|7 Delay: High damp'],
  39: ['Multi 07: Enhancer, Flanger', '0 Enhancer: Low frequency|1 Enhancer: Low gain|2 Enhancer: High frequency|3 Enhancer: High gain|4 Flanger: LFO rate|5 Flanger: LFO depth|6c Flanger: Feedback|7 Flanger: Wet level|14 Flanger: Delay time left|15 Flanger: Delay time right'],
  40: ['Multi 08: Chorus, Flanger', '0 Chorus: LFO rate|1 Chorus: LFO depth|2c Chorus: Feedback|3 Chorus: Wet level|4 Flanger: LFO rate|5 Flanger: LFO depth|6c Flanger: Feedback|7 Flanger: Wet level'],
  41: ['Multi 09: Chorus, Tremolo', '0 Chorus: LFO rate|1 Chorus: LFO depth|2c Chorus: Feedback|3 Chorus: Wet level|4 Tremolo: Rate|5 Tremolo: Depth'],
  42: ['Multi 10: Phaser, Auto Pan', '0 Phaser: Resonance|1c Phaser: Manual|2 Phaser: Rate|3 Phaser: Depth|4 Phaser: Wet level|5 Auto Pan: Rate|6 Auto Pan: Depth'],
  43: ['Multi 11: Compressor, Lo-Fi', '0 Compressor: Depth|1 Compressor: Attack|2 Compressor: Level|3 Lo-Fi: Noise 1|4 Lo-Fi: Noise 2|5 Lo-Fi: Tone|6 Lo-Fi: Resonance|7c Lo-Fi: Bass|9 Compressor: Release|10 Lo-Fi: Noise 1 density|11 Lo-Fi: Noise 2 density|12 Lo-Fi: Level'],
  44: ['Multi 12: Ring, Chorus, Delay', '0 Ring: Oscillator frequency|1 Ring: LFO rate|2 Ring: LFO depth|3 Ring: Wet level|4 Ring: Dry level|5 Chorus: LFO depth|6 Delay: Time|7 Delay: Wet level|8 Chorus: LFO rate|9c Chorus: Feedback|10 Chorus: Wet level|17 Delay: Feedback|18 Delay: High damp|19 Delay: Ratio left|20 Delay: Ratio right'],
  45: ['Multi 13: Ring, Distortion', '0 Ring: Oscillator frequency|1 Ring: LFO rate|2 Ring: LFO depth|3 Ring: Wet level|4 Ring: Dry level|5 Distortion: Gain|6 Distortion: Tone|7 Distortion: Level'],
  46: ['Multi 14: Lo-Fi, Reflection', '0 Lo-Fi: Noise 1|1 Lo-Fi: Noise 2|2 Lo-Fi: Tone|3 Lo-Fi: Resonance|4t Reflection: Type|5 Reflection: Wet level|6 Reflection: Feedback|7 Reflection: Tone|8 Lo-Fi: Noise 1 density|9 Lo-Fi: Noise 2 density|10c Lo-Fi: Bass|11 Lo-Fi: Level'],
  47: ['Multi 15: Distortion, Lo-Fi', '0 Distortion: Gain|1 Distortion: Low|2 Distortion: Tone|3 Distortion: Level|4 Lo-Fi: Noise 1|5 Lo-Fi: Noise 2|6 Lo-Fi: Tone|7 Lo-Fi: Resonance|20 Lo-Fi: Noise 1 density|21 Lo-Fi: Noise 2 density|22c Lo-Fi: Bass|23 Lo-Fi: Level'],
  48: ['Multi 16: Overdrive, Rotary, Reflection', '0 Overdrive: Gain|1 Overdrive: Level|2s Rotary: Speed|3 Rotary: Slow rate|4 Rotary: Fast rate|5 Reflection: Wet level|6 Reflection: Feedback|7 Reflection: Tone|17 Rotary: Fall acceleration|18 Rotary: Rise acceleration|19b Rotary: Brake|20t Reflection: Type'],
  49: ['Multi 17: Rotary, Reflection', '0 Rotary: Speed|1b Rotary: Brake|2 Rotary: Slow rate|3 Rotary: Fast rate|4 Reflection: Wet level|5 Reflection: Feedback|6 Reflection: Tone|18 Rotary: Fall acceleration|19 Rotary: Rise acceleration|20t Reflection: Type'],
  50: ['Multi 18: Compressor, Enhancer, Delay', '0 Compressor: Depth|1 Compressor: Attack|2 Compressor: Level|3 Enhancer: Low gain|4 Enhancer: High gain|5 Delay: Time|6 Delay: Wet level|7 Delay: Feedback|14 Enhancer: Low frequency|15 Enhancer: High frequency|18 Delay: High damp|19 Delay: Ratio left|20 Delay: Ratio right'],
  51: ['Multi 19: Compressor, Delay', '0 Compressor: Depth|1 Compressor: Attack|2 Compressor: Release|3 Compressor: Level|4 Delay: Time|5 Delay: Wet level|6 Delay: Feedback|7 Delay: High damp|11 Delay: Ratio left|12 Delay: Ratio right'],
  52: ['Multi 20: Phaser, Chorus, Auto Pan', '0 Phaser: Resonance|1c Phaser: Manual|2 Phaser: Rate|3 Phaser: Depth|4 Chorus: LFO rate|5 Chorus: LFO depth|6 Auto Pan: Rate|7 Auto Pan: Depth'],
  53: ['Multi 21: Wah, Chorus, Delay', '0 Wah: Resonance|1 Wah: Manual|2c Wah: Depth|3 Chorus: LFO rate|4 Chorus: LFO depth|5 Delay: Time|6 Delay: Wet level|7 Delay: Feedback|18 Delay: High damp|19 Delay: Ratio left|20 Delay: Ratio right'],
  54: ['Multi 22: Wah, Chorus, Delay', '0 Wah: Resonance|1 Wah: Manual|2 Wah: LFO rate|3 Wah: LFO depth|4 Chorus: LFO depth|5 Delay: Time|6 Delay: Wet level|7 Delay: Feedback|17 Delay: High damp|18 Delay: Ratio left|19 Delay: Ratio right'],
  55: ['Multi 23: Compressor, Chorus, Reflection', '0 Compressor: Depth|1 Compressor: Attack|2 Compressor: Level|3 Chorus: LFO rate|4 Chorus: LFO depth|5 Reflection: Wet level|6 Reflection: Feedback|7 Reflection: Tone'],
  56: ['Multi 24: Distortion, Chorus, Delay', '0 Distortion: Gain|1 Distortion: Low|2 Distortion: High|3 Distortion: Level|4 Chorus: LFO depth|5 Delay: Time|6 Delay: Wet level|7 Delay: Feedback|17 Delay: High damp|18 Delay: Ratio left|19 Delay: Ratio right'],
  57: ['Multi 25: Compressor, Distortion, Delay', '0 Compressor: Depth|1 Distortion: Gain|2 Distortion: Low|3 Distortion: High|4 Distortion: Level|5 Delay: Time|6 Delay: Wet level|7 Delay: Feedback|9 Compressor: Attack|10 Compressor: Release|11 Compressor: Level|15 Delay: High damp|16 Delay: Ratio left|17 Delay: Ratio right'],
  58: ['Multi 26: Wah, Distortion, Delay', '0 Wah: Manual|1c Wah: Depth|2 Distortion: Gain|3 Distortion: Tone|4 Distortion: Level|5 Delay: Time|6 Delay: Wet level|7 Delay: Feedback|12 Wah: Resonance|17 Delay: High damp|18 Delay: Ratio left|19 Delay: Ratio right'],
  59: ['Multi 27: Wah, Distortion, Delay', '0 Wah: Manual|1 Wah: LFO rate|2 Wah: LFO depth|3 Distortion: Gain|4 Distortion: Level|5 Delay: Time|6 Delay: Wet level|7 Delay: Feedback|10 Wah: Resonance|16 Delay: High damp|17 Delay: Ratio left|18 Delay: Ratio right'],
  60: ['Multi 28: Distortion, Delay', '0 Distortion: Gain|1 Distortion: Low|2 Distortion: Tone|3 Distortion: Level|4 Delay: Time|5 Delay: Wet level|6 Delay: Feedback|7 Delay: High damp|20 Delay: Ratio left|21 Delay: Ratio center|22 Delay: Ratio right'],
  61: ['Multi 29: Distortion, Phaser', '0 Distortion: Gain|1 Distortion: Low|2 Distortion: Tone|3 Distortion: Level|4 Phaser: Resonance|5c Phaser: Manual|6 Phaser: Rate|7 Phaser: Depth|20 Phaser: Input level|23 Phaser: Wet level'],
  62: ['Multi 30: Distortion, Chorus', '0 Distortion: Gain|1 Distortion: Low|2 Distortion: Tone|3 Distortion: Level|4 Chorus: LFO rate|5 Chorus: LFO depth|6c Chorus: Feedback|7 Chorus: Wet level'],
  63: ['Multi 31: Distortion, Flanger', '0 Distortion: Gain|1 Distortion: Low|2 Distortion: Tone|3 Distortion: Level|4 Flanger: LFO rate|5 Flanger: LFO depth|6c Flanger: Feedback|7 Flanger: Wet level'],};
export const TYPES = new Map(Object.entries(TABLE).map(([id, [name, l]]) => [Number(id), { id: Number(id), name, values: new Map(l.split('|').map((x) => { const [, at, kind, label] = x.match(/^(\d+)([a-z]?) (.+)$/); return [Number(at), { kind, label }]; })) }]));
