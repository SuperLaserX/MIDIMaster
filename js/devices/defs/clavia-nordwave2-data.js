// Nord Wave 2, OS 1.24: the settings that have a control change, from the parameter table of its program, and the words and numbers that its display
// shows for each value (docs/devices/clavia-nordwave2.md). Values are settings of the unit; ccOf / valueOf are its own conversion.
export const ATTACK = '0.5 ms|0.6 ms|0.7 ms|0.9 ms|1.1 ms|1.3 ms|1.5 ms|1.8 ms|2.1 ms|2.5 ms|3.0 ms|3.5 ms|4.0 ms|4.7 ms|5.5 ms|6.3 ms|7.3 ms|8.4 ms|9.7 ms|11 ms|13 ms|14 ms|16 ms|19 ms|21 ms|24 ms|27 ms|31 ms|34 ms|39 ms|43 ms|49 ms|54 ms|61 ms|68 ms|75 ms|84 ms|93 ms|103 ms|114 ms|126 ms|139 ms|153 ms|169 ms|186 ms|204 ms|224 ms|246 ms|269 ms|295 ms|322 ms|352 ms|384 ms|419 ms|456 ms|496 ms|540 ms|586 ms|636 ms|690 ms|748 ms|810 ms|876 ms|947 ms|1.02 s|1.10 s|1.19 s|1.28 s|1.38 s|1.49 s|1.60 s|1.72 s|1.85 s|1.99 s|2.13 s|2.28 s|2.45 s|2.62 s|2.81 s|3.00 s|3.21 s|3.43 s|3.66 s|3.91 s|4.17 s|4.45 s|4.74 s|5.05 s|5.37 s|5.72 s|6.08 s|6.47 s|6.87 s|7.30 s|7.75 s|8.22 s|8.72 s|9.25 s|9.80 s|10 s|11 s|12 s|12 s|13 s|14 s|15 s|15 s|16 s|17 s|18 s|19 s|20 s|21 s|22 s|24 s|25 s|26 s|27 s|29 s|30 s|32 s|34 s|35 s|37 s|39 s|41 s|43 s|45 s'.split('|');
export const DECAY = '3.0 ms|3.5 ms|4.0 ms|4.6 ms|5.3 ms|6.0 ms|6.9 ms|7.9 ms|9.0 ms|10 ms|12 ms|13 ms|15 ms|17 ms|19 ms|21 ms|23 ms|26 ms|29 ms|33 ms|36 ms|41 ms|45 ms|50 ms|55 ms|61 ms|68 ms|75 ms|82 ms|91 ms|100 ms|110 ms|120 ms|132 ms|144 ms|158 ms|173 ms|188 ms|206 ms|224 ms|244 ms|265 ms|288 ms|313 ms|340 ms|368 ms|399 ms|432 ms|467 ms|505 ms|545 ms|588 ms|634 ms|683 ms|736 ms|792 ms|851 ms|915 ms|983 ms|1.05 s|1.13 s|1.21 s|1.30 s|1.39 s|1.49 s|1.59 s|1.70 s|1.82 s|1.94 s|2.07 s|2.21 s|2.36 s|2.51 s|2.67 s|2.85 s|3.03 s|3.22 s|3.42 s|3.64 s|3.86 s|4.10 s|4.35 s|4.61 s|4.89 s|5.18 s|5.49 s|5.81 s|6.15 s|6.50 s|6.88 s|7.27 s|7.68 s|8.11 s|8.57 s|9.04 s|9.54 s|10 s|11 s|11 s|12 s|12 s|13 s|14 s|14 s|15 s|16 s|17 s|18 s|19 s|20 s|20 s|22 s|23 s|24 s|25 s|26 s|27 s|29 s|30 s|31 s|33 s|34 s|36 s|38 s|39 s|41 s|43 s|45 s'.split('|');
export const CUTOFF = '14 Hz|15 Hz|15 Hz|16 Hz|17 Hz|18 Hz|19 Hz|21 Hz|22 Hz|23 Hz|24 Hz|26 Hz|27 Hz|29 Hz|31 Hz|33 Hz|35 Hz|37 Hz|39 Hz|41 Hz|44 Hz|46 Hz|49 Hz|52 Hz|55 Hz|58 Hz|62 Hz|65 Hz|69 Hz|73 Hz|78 Hz|82 Hz|87 Hz|92 Hz|98 Hz|104 Hz|110 Hz|117 Hz|123 Hz|131 Hz|139 Hz|147 Hz|156 Hz|165 Hz|175 Hz|185 Hz|196 Hz|208 Hz|220 Hz|233 Hz|247 Hz|262 Hz|277 Hz|294 Hz|311 Hz|330 Hz|349 Hz|370 Hz|392 Hz|415 Hz|440 Hz|466 Hz|494 Hz|523 Hz|554 Hz|587 Hz|622 Hz|659 Hz|698 Hz|740 Hz|784 Hz|831 Hz|880 Hz|932 Hz|988 Hz|1.0 kHz|1.1 kHz|1.2 kHz|1.2 kHz|1.3 kHz|1.4 kHz|1.5 kHz|1.6 kHz|1.7 kHz|1.8 kHz|1.9 kHz|2.0 kHz|2.1 kHz|2.2 kHz|2.3 kHz|2.5 kHz|2.6 kHz|2.8 kHz|3.0 kHz|3.1 kHz|3.3 kHz|3.5 kHz|3.7 kHz|4.0 kHz|4.2 kHz|4.4 kHz|4.7 kHz|5.0 kHz|5.3 kHz|5.6 kHz|5.9 kHz|6.3 kHz|6.6 kHz|7.0 kHz|7.5 kHz|7.9 kHz|8.4 kHz|8.9 kHz|9.4 kHz|10 kHz|11 kHz|11 kHz|12 kHz|13 kHz|14 kHz|16 kHz|18 kHz|19 kHz|21 kHz|24 kHz|26 kHz|29 kHz|32 kHz'.split('|');
export const LFO_RATE = '0.03 Hz|0.03 Hz|0.03 Hz|0.04 Hz|0.04 Hz|0.04 Hz|0.05 Hz|0.05 Hz|0.05 Hz|0.06 Hz|0.06 Hz|0.07 Hz|0.07 Hz|0.08 Hz|0.09 Hz|0.09 Hz|0.10 Hz|0.11 Hz|0.12 Hz|0.13 Hz|0.14 Hz|0.15 Hz|0.16 Hz|0.17 Hz|0.19 Hz|0.20 Hz|0.22 Hz|0.24 Hz|0.26 Hz|0.28 Hz|0.30 Hz|0.32 Hz|0.35 Hz|0.38 Hz|0.41 Hz|0.44 Hz|0.47 Hz|0.51 Hz|0.55 Hz|0.60 Hz|0.64 Hz|0.70 Hz|0.75 Hz|0.81 Hz|0.88 Hz|0.95 Hz|1.0 Hz|1.1 Hz|1.2 Hz|1.3 Hz|1.4 Hz|1.5 Hz|1.6 Hz|1.8 Hz|1.9 Hz|2.0 Hz|2.2 Hz|2.4 Hz|2.6 Hz|2.8 Hz|3.0 Hz|3.2 Hz|3.5 Hz|3.8 Hz|4.1 Hz|4.4 Hz|4.8 Hz|5.2 Hz|5.6 Hz|6.0 Hz|6.5 Hz|7.0 Hz|7.6 Hz|8.2 Hz|8.8 Hz|9.5 Hz|10 Hz|11 Hz|12 Hz|13 Hz|14 Hz|15 Hz|16 Hz|18 Hz|19 Hz|21 Hz|22 Hz|24 Hz|26 Hz|28 Hz|30 Hz|33 Hz|35 Hz|38 Hz|41 Hz|45 Hz|48 Hz|52 Hz|56 Hz|61 Hz|65 Hz|71 Hz|76 Hz|82 Hz|89 Hz|96 Hz|104 Hz|112 Hz|121 Hz|131 Hz|141 Hz|153 Hz|165 Hz|178 Hz|192 Hz|208 Hz|224 Hz|242 Hz|262 Hz|283 Hz|305 Hz|330 Hz|356 Hz|385 Hz|415 Hz|449 Hz|484 Hz|523 Hz'.split('|');
export const EQ_FREQ = '200 Hz|205 Hz|211 Hz|216 Hz|222 Hz|228 Hz|234 Hz|241 Hz|247 Hz|254 Hz|261 Hz|268 Hz|275 Hz|283 Hz|291 Hz|299 Hz|307 Hz|315 Hz|324 Hz|332 Hz|341 Hz|351 Hz|360 Hz|370 Hz|380 Hz|391 Hz|401 Hz|412 Hz|423 Hz|435 Hz|447 Hz|459 Hz|471 Hz|484 Hz|497 Hz|511 Hz|525 Hz|539 Hz|554 Hz|569 Hz|584 Hz|600 Hz|617 Hz|633 Hz|651 Hz|668 Hz|686 Hz|705 Hz|724 Hz|744 Hz|764 Hz|785 Hz|806 Hz|828 Hz|851 Hz|874 Hz|898 Hz|922 Hz|947 Hz|973 Hz|1.0 kHz|1.0 kHz|1.1 kHz|1.1 kHz|1.1 kHz|1.2 kHz|1.2 kHz|1.3 kHz|1.3 kHz|1.4 kHz|1.4 kHz|1.5 kHz|1.5 kHz|1.6 kHz|1.6 kHz|1.7 kHz|1.7 kHz|1.8 kHz|1.9 kHz|1.9 kHz|2.0 kHz|2.1 kHz|2.1 kHz|2.2 kHz|2.3 kHz|2.4 kHz|2.5 kHz|2.5 kHz|2.6 kHz|2.7 kHz|2.8 kHz|2.9 kHz|3.0 kHz|3.1 kHz|3.2 kHz|3.4 kHz|3.5 kHz|3.6 kHz|3.7 kHz|3.9 kHz|4.0 kHz|4.1 kHz|4.3 kHz|4.4 kHz|4.6 kHz|4.8 kHz|4.9 kHz|5.1 kHz|5.3 kHz|5.5 kHz|5.7 kHz|5.9 kHz|6.1 kHz|6.3 kHz|6.5 kHz|6.7 kHz|7.0 kHz|7.2 kHz|7.5 kHz|7.7 kHz|8.0 kHz'.split('|');
/** Arpeggiator rate in quarter notes a minute; the last five are only called Fast 1 to 5. */
export const ARP_BPM = [16, 16, 18, 20, 24, 26, 28, 30, 34, 36, 38, 42, 44, 46, 48, 50, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 78, 80, 82, 84, 86, 86, 88, 90, 92, 94, 94, 96, 98, 100, 100, 102, 104, 106, 108, 108, 110, 112, 114, 116, 118, 120, 122, 124, 126, 128, 130, 132, 134, 138, 140, 142, 146, 148, 152, 154, 158, 162, 166, 170, 174, 178, 182, 186, 190, 196, 200, 204, 210, 216, 220, 226, 232, 238, 244, 252, 258, 266, 274, 282, 290, 298, 308, 318, 328, 338, 350, 362, 376, 392, 410, 428, 450, 472, 494, 520, 546, 574, 602, 632, 662, 696, 728, 762, 798, 834, 872, 910, 950, 990];
/** Delay tempo in beats a minute. */
export const DELAY_BPM = [40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 63, 66, 69, 72, 76, 80, 82, 84, 86, 88, 90, 92, 94, 96, 98, 100, 102, 104, 106, 108, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 142, 144, 146, 148, 150, 152, 154, 156, 158, 160, 164, 168, 172, 176, 180, 184, 188, 192, 196, 200, 208, 216, 224, 232, 240, 252, 264, 276, 304, 320, 336, 352, 368, 384, 400, 416, 432, 448, 464, 480, 504, 528, 552, 576, 608, 640, 720, 800, 880, 960, 1040, 1120, 1200, 1280, 1360, 1440, 1520, 1600, 1760, 1920, 2000, 2160, 2320, 2480, 2720, 3000];
/** Divisions of the Master Clock; each knob spreads its list evenly over 0 to 127. */
const STRAIGHT = ['4/1', '4/1T', '2/1', '2/1T', '1/1', '1/1T', '1/2', '1/2T', '1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32', '1/32T', '1/64'];
export const CLOCK = {
  arp: STRAIGHT.slice(6, 15), lfo: STRAIGHT, fx: STRAIGHT.slice(0, 15),
  delay: ['1/2', '1/4D', '1/2T', '1/4S', '1/4', '1/8D', '1/4T', '1/8S', '1/8', '1/16D', '1/8T', '1/16S', '1/16', '1/16T', '1/32', '1/32T', '1/64'],
};
export const division = (list, v) => list[Math.floor((v * list.length) / 128)];

const OFF_ON = ['Off', 'On'];
/** cc, key, label, group, first value, choices or [lowest, highest, how it is shown], start value, more. */
const layer = (g, rows) => rows.map(([cc, key, label, what, start, more]) => ({ cc, key, label, group: g, ...(typeof what[0] === 'string' ? { options: what, lo: 0, hi: what.length - 1 } : { lo: what[0], hi: what[1], show: what[2] ?? 'ten' }), start, ...more }));
const K = [0, 127], BI = [-60, 60, 'sixth'], DB = [-60, 60, 'db'];
export const LAYER = [
  ...layer('Oscillator', [
    [38, 'oscCtrl', 'Osc Ctrl', K, 0, { help: 'What it changes depends on the waveform' }], [37, 'semi', 'Semitones', [-24, 24, 'signed'], 0], [36, 'fine', 'Fine Tune', [-50, 50, 'signed'], 0, { help: 'In cents' }],
    [39, 'unison', 'Unison', ['Off', '1', '2', '3'], 0], [40, 'skip', 'Skip Attack', ['Normal', 'Skip Attack'], 0, { help: 'For samples' }], [41, 'raw', 'Raw Sample', OFF_ON, 0, { help: 'The sample without its own filter and envelope settings' }],
  ]),
  ...layer('Osc Mod Envelope', [
    [44, 'modDest', 'Destination', ['Off', 'Osc Ctrl', 'Osc Pitch'], 0], [45, 'modAmt', 'Amount', BI, 0], [42, 'modAtk', 'Attack', [0, 127, 'attack'], 0], [43, 'modDec', 'Decay', [0, 127, 'decay'], 59, { release: true }],
    [46, 'modAr', 'Mode', ['Attack + Decay', 'Attack + Release'], 0, { relayout: true, help: 'AR on the unit. The manual gives the numbers of AR and Velocity the other way round' }], [47, 'modVel', 'Velocity', OFF_ON, 0],
  ]),
  ...layer('Voice', [
    [49, 'voice', 'Voice Mode', ['Poly', 'Legato', 'Mono'], 0], [48, 'glide', 'Glide', K, 0], [28, 'octave', 'Octave Shift', [-6, 6, 'signed'], 0], [26, 'stick', 'Pitch Stick', OFF_ON, 1], [27, 'hold', 'KB Hold for this layer', OFF_ON, 1],
  ]),
  ...layer('Vibrato', [
    [51, 'vibrato', 'Vibrato', ['Off', 'Delay 1', 'Delay 2', 'Delay 3', 'Wheel', 'After Touch'], 0], [30, 'vibRate', 'Rate', [0, 60, 'vibrato'], 35], [29, 'vibAmt', 'Depth', [0, 50, 'fifth'], 25, { help: 'For Delay and After Touch' }],
  ]),
  ...layer('Filter', [
    [58, 'filter', 'Filter', OFF_ON, 1], [65, 'fltType', 'Type', ['LP12', 'LP24', 'Mini Moog', 'LP+HP', 'BP24', 'HP24'], 1], [59, 'cutoff', 'Frequency', [0, 127, 'cutoff'], 127], [60, 'reso', 'Resonance', K, 0, { help: 'With LP+HP: the frequency of the high-pass filter' }],
    [61, 'fltDrive', 'Drive', ['None', '1', '2', 'Full'], 0], [63, 'fltTrack', 'KB Track', ['Off', '1/3', '2/3', '1'], 0],
  ]),
  ...layer('Filter Envelope', [
    [62, 'fltAmt', 'Amount', K, 0], [52, 'fltAtk', 'Attack', [0, 127, 'attack'], 0], [53, 'fltDec', 'Decay', [0, 127, 'decay'], 64], [54, 'fltSus', 'Sustain', [0, 127, 'percent'], 127], [55, 'fltRel', 'Release', [0, 127, 'decay'], 0],
    [56, 'fltVel', 'Velocity', OFF_ON, 0], [57, 'fltInv', 'Invert', OFF_ON, 0],
  ]),
  ...layer('Amp Envelope', [
    [82, 'ampAtk', 'Attack', [0, 127, 'attack'], 0], [83, 'ampDec', 'Decay', [0, 127, 'decay'], 64], [84, 'ampSus', 'Sustain', [0, 127, 'percent'], 127], [85, 'ampRel', 'Release', [0, 127, 'decay'], 0],
    [81, 'ampFast', 'Transient', ['Normal', 'Fast'], 0], [86, 'ampVel', 'Velocity', ['Off', '1', '2', '3'], 0],
  ]),
  ...layer('LFO', [
    [109, 'lfoDest', 'Destination', ['Off', 'Osc Ctrl', 'Osc Pitch', 'Filter'], 0], [80, 'lfoWave', 'Waveform', ['Triangle', 'Saw', 'Neg Saw', 'Square', 'S/H'], 0], [79, 'lfoRate', 'Rate', [0, 127, 'lfo'], 0, { clock: 'lfoSync' }], [110, 'lfoSync', 'Master Clock', OFF_ON, 0, { relayout: true }], [78, 'lfoAmt', 'Amount', K, 0],
  ]),
  ...layer('Arpeggiator / Gate', [
    [77, 'arp', 'Run', OFF_ON, 0], [72, 'arpMode', 'Mode', ['Arpeggio', 'Poly', 'Gate'], 0, { relayout: true }], [75, 'arpDir', 'Direction', ['Up', 'Down', 'Up/Down', 'Random'], 0, { arpOnly: true }], [69, 'zigzag', 'Zig-Zag', OFF_ON, 0, { arpOnly: true }], [76, 'arpRange', 'Range', [0, 127, 'range'], 0],
    [74, 'arpRate', 'Rate', [0, 127, 'arp'], 54, { clock: 'arpSync' }], [68, 'arpSync', 'Master Clock', OFF_ON, 0, { relayout: true }], [71, 'arpKb', 'KB Sync', OFF_ON, 0], [73, 'pattern', 'Pattern', OFF_ON, 0, { help: 'Which pattern plays is chosen on the unit' }],
  ]),
  ...layer('Effects', [
    [91, 'fx', 'Effect', OFF_ON, 0], [87, 'fxType', 'Type', ['Tremolo', 'Pan', 'Ring Mod', 'Phaser', 'Chorus', 'Ensemble', 'Vibe'], 0], [90, 'fxRate', 'Rate', K, 64, { clock: 'fxSync' }], [88, 'fxSync', 'Master Clock', OFF_ON, 0, { relayout: true }], [89, 'fxAmt', 'Amount', K, 64],
  ]),
  ...layer('EQ / Drive', [
    [105, 'eq', 'EQ / Drive', OFF_ON, 0], [101, 'eqDrive', 'Drive', K, 0], [106, 'eqType', 'EQ Type', ['Treble / Bass', 'Frequency / Gain'], 0, { relayout: true }],
    [104, 'treble', 'Treble', DB, 0, { eq: 0 }], [102, 'bass', 'Bass', DB, 0, { eq: 0 }], [107, 'eqFreq', 'Frequency', [-60, 60, 'eqfreq'], 0, { eq: 1 }], [103, 'eqGain', 'Gain', DB, 0, { eq: 1 }],
  ]),
  ...layer('Delay', [
    [97, 'delay', 'Delay', OFF_ON, 0], [94, 'dlyRate', 'Tempo', [0, 127, 'delay'], 64, { clock: 'dlySync' }], [92, 'dlySync', 'Master Clock', OFF_ON, 0, { relayout: true }], [93, 'dlyMix', 'Dry / Wet', K, 64], [95, 'dlyFbk', 'Feedback', K, 64], [96, 'dlyMode', 'Mode', ['Normal', 'Analog'], 0], [98, 'pingPong', 'Ping Pong', OFF_ON, 0],
    [99, 'dlyFilter', 'Feedback Filter', ['Bypass', 'LP', 'HP', 'BP'], 0], [108, 'dlyFx', 'Feedback Effect', ['None', 'Vibe', 'Chorus', 'Ensemble'], 0], [100, 'dlyDeep', 'Effect Depth', ['Normal', 'Deep'], 0],
  ]),
  ...layer('Reverb', [[116, 'reverb', 'Reverb', OFF_ON, 0], [115, 'rvbType', 'Type', ['Booth', 'Room', 'Stage', 'Hall', 'Cathedral'], 2], [113, 'rvbMix', 'Dry / Wet', K, 64], [117, 'rvbColor', 'Color', ['Normal', 'Dark', 'Bright'], 0], [118, 'chorale', 'Chorale', OFF_ON, 0]]),
];
export const PROGRAM = [
  ...layer('Layers', ['A', 'B', 'C', 'D'].flatMap((l, i) => [[12 + i, `level${l}`, `Level ${l}`, K, 127], [16 + i, `pan${l}`, `Pan ${l}`, BI, 0]])),
  ...layer('Whole program', [
    [3, 'level', 'Program Level', K, 95], [21, 'transOn', 'Transpose', OFF_ON, 0], [22, 'trans', 'Transpose Amount', [-6, 6, 'signed'], 1, { help: 'In semitones' }], [24, 'octaves', 'Octave Shift', [-6, 6, 'signed'], 0],
    [20, 'bend', 'Pitch Stick Range', ['±1 semitone', '±2 semitones', '±3 semitones', '±4 semitones', '±5 semitones', '±7 semitones', '±10 semitones', '±12 semitones', '+2 / -12 semitones', '+2 / -24 semitones'], 1], [23, 'kbHold', 'KB Hold', OFF_ON, 0],
  ]),
];

/** A setting from a control change, and the control change of a setting, as the program of the unit calculates them. */
export const valueOf = (r, cc) => r.lo + ((cc * (r.hi - r.lo + 1)) >> 7);
export const ccOf = (r, v) => Math.ceil(((v - r.lo) * 127) / (r.hi - r.lo));

const signed = (v) => (v > 0 ? `+${v}` : String(v)), seconds = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(Math.floor(ms / 10) / 100).toFixed(2)} s`);
export const SHOW = {
  ten: (v) => ((v * 10) / 127).toFixed(1), sixth: (v) => (v / 6).toFixed(1), fifth: (v) => (v / 5).toFixed(1), signed: (v) => signed(v), db: (v) => `${v < 0 ? '-' : v ? '+' : ''}${Math.abs(v) >> 2}.${'0258'[Math.abs(v) & 3]} dB`, percent: (v) => `${(v * 101) >> 7}%`,
  vibrato: (v) => `${((v + 20) / 10).toFixed(1)} Hz`, range: (v) => (v > 95 ? '4.0' : `${(v >> 5) + 1}.${(v & 31) >> 3}`), attack: (v) => ATTACK[v], decay: (v) => DECAY[v], cutoff: (v) => CUTOFF[v], lfo: (v) => LFO_RATE[v], eqfreq: (v) => EQ_FREQ[v + 60],
  arp: (v) => (v < 123 ? `${ARP_BPM[v]} bpm` : `Fast ${v - 122}`), delay: (v) => seconds(60000 / DELAY_BPM[v]),
};
