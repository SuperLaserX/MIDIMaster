// The K5000's effects as its own pages show them: types with the values the unit sets when one is chosen, and the name and
// range of each value. Made from the display (tools/kawai/k5000_machine.mjs); the unit's spellings are kept.
//
// [name, [five defaults], [[number of the value 1-5, label, kind, lowest, highest]...]]; kinds: kawai-k5000-params.js fxView

/** Reverb types 0-10. */
export const REVERBS = [
  ['Hall1', [15, 15, 15, 30, 24], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'REV. Time', 'sec', 3, 50], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Hall2', [60, 60, 15, 50, 4], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'REV. Time', 'sec', 3, 50], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Hall3', [30, 30, 30, 60, 24], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'REV. Time', 'sec', 3, 50], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Room1', [15, 15, 6, 5, 14], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'REV. Time', 'sec', 3, 30], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Room2', [20, 20, 10, 30, 4], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'REV. Time', 'sec', 3, 30], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Room3', [35, 35, 15, 40, 39], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'REV. Time', 'sec', 3, 30], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Plate1', [30, 30, 10, 5, 4], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'REV. Time', 'sec', 3, 50], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Plate2', [20, 20, 20, 30, 19], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'REV. Time', 'sec', 3, 50], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Plate3', [30, 30, 30, 40, 39], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'REV. Time', 'sec', 3, 50], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Reverse', [100, 100, 9, 0, 19], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'Feedback', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
  ['Long Delay', [60, 60, 99, 30, 19], [[1, 'DRY/WET 1', 'dw', 0, 100], [2, 'DRY/WET 2', 'dw', 0, 100], [3, 'Feedback', 'plus1', 0, 99], [4, 'Delay Time', 'ms200', 0, 127], [5, 'HI FREQ. Damp', 'plus1', 0, 99]]],
];
/** Effect types 11-47. */
export const EFFECTS = [
  ['Early REF.1', [70, 0, 5, 9, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Slope', 'plus1', 0, 99], [3, 'Predly Time', 'ms1', 0, 100], [4, 'Feedback', 'plus1', 0, 99]]],
  ['Eerly REF.2', [40, 18, 35, 49, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Slope', 'plus1', 0, 99], [3, 'Predly Time', 'ms1', 0, 100], [4, 'Feedback', 'plus1', 0, 99]]],
  ['TAP DLY1', [100, 60, 89, 65, 49], [[1, 'Delay Level', 'same', 0, 100], [2, 'DLY Time 1', 'TABLE', 0, 127], [3, 'Tap Level', 'plus1', 0, 99], [4, 'DLY Time 2', 'TABLE', 0, 127], [5, 'Feedback', 'plus1', 0, 99]]],
  ['TAP DLY2', [100, 60, 79, 80, 54], [[1, 'Delay Level', 'same', 0, 100], [2, 'DLY Time 1', 'TABLE', 0, 127], [3, 'Tap Level', 'plus1', 0, 99], [4, 'DLY Time 2', 'TABLE', 0, 127], [5, 'Feedback', 'plus1', 0, 99]]],
  ['Single DLY', [25, 0, 50, 49, 0], [[1, 'Delay Level', 'same', 0, 100], [2, 'D.Time Fine', 'ms1', 0, 9], [3, 'D.Time CRS', 'ms10', 0, 127], [4, 'Feedback', 'plus1', 0, 99]]],
  ['Dual DLY', [35, 60, 59, 76, 32], [[1, 'Delay Level', 'same', 0, 100], [2, 'DLY Time L', 'TABLE', 0, 127], [3, 'Feedback L', 'plus1', 0, 99], [4, 'DLY Time R', 'TABLE', 0, 127], [5, 'Feedback R', 'plus1', 0, 99]]],
  ['Stereo DLY', [40, 80, 54, 0, 0], [[1, 'Delay Level', 'same', 0, 100], [2, 'Delay Time', 'TABLE', 0, 127], [3, 'Feedback', 'plus1', 0, 99]]],
  ['Cross DLY', [50, 70, 59, 0, 0], [[1, 'Delay Level', 'same', 0, 100], [2, 'Delay Time', 'TABLE', 0, 127], [3, 'Feedback', 'plus1', 0, 99]]],
  ['Auto Pan', [76, 14, 90, 32, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100], [5, 'Wave', 'wave', 0, 1]]],
  ['Auto Pan & D', [76, 14, 90, 75, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Wave', 'wave', 0, 1]]],
  ['Chorus1', [50, 6, 74, 28, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100], [5, 'Wave', 'wave', 0, 1]]],
  ['Chorus2', [50, 6, 74, 28, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100], [5, 'Wave', 'wave', 0, 1]]],
  ['Chorus1 & D', [100, 6, 74, 75, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Wave', 'wave', 0, 1]]],
  ['Chorus2 & D', [100, 6, 74, 75, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Wave', 'wave', 0, 1]]],
  ['Flanger1', [48, 9, 53, 0, 45], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100], [5, 'Feedback', 'plus1', 0, 99]]],
  ['Flanger2', [50, 6, 74, 0, 49], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100], [5, 'Feedback', 'plus1', 0, 99]]],
  ['Flanger1 & D', [48, 9, 53, 50, 45], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Feedback', 'plus1', 0, 99]]],
  ['Flanger2 & D', [50, 6, 74, 30, 49], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Feedback', 'plus1', 0, 99]]],
  ['Ensemble', [65, 74, 40, 0, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Depth', 'plus1', 0, 99], [3, 'Predly Time', 'ms1', 0, 100]]],
  ['Ensemble & D', [65, 74, 100, 0, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Depth', 'plus1', 0, 99], [3, 'Delay Time', 'ms2', 0, 100]]],
  ['Celeste', [50, 6, 74, 80, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100]]],
  ['Celsete & D', [50, 6, 74, 50, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Delay Time', 'ms2', 0, 100]]],
  ['Tremolo', [70, 53, 48, 0, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100], [5, 'Wave', 'wave', 0, 1]]],
  ['Tremolo & D', [70, 53, 48, 85, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Wave', 'wave', 0, 1]]],
  ['Phaser1', [90, 5, 92, 0, 79], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100], [5, 'Feedback', 'plus1', 0, 99]]],
  ['Phaser2', [40, 4, 74, 80, 79], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Predly Time', 'ms1', 0, 100], [5, 'Feedback', 'plus1', 0, 99]]],
  ['Phaser1 & D', [70, 6, 74, 100, 79], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Feedback', 'plus1', 0, 99]]],
  ['Phaser2 & D', [20, 7, 99, 80, 49], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Speed', 'same', 1, 100], [3, 'Depth', 'plus1', 0, 99], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Feedback', 'plus1', 0, 99]]],
  ['Rotary', [85, 8, 71, 4, 1], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Slow Speed', 'same', 1, 20], [3, 'Fast Speed', 'same', 20, 100], [4, 'Acceleration', 'plus1', 0, 9], [5, 'Slow/Fast', 'slow', 0, 1]]],
  ['Auto Wah', [100, 59, 29, 79, 49], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Sense', 'plus1', 0, 99], [3, 'FREQ. Bottom', 'plus1', 0, 99], [4, 'FREQ. Top', 'plus1', 0, 99], [5, 'Resonance', 'plus1', 0, 99]]],
  ['Bandpass', [100, 49, 49, 0, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'Center FREQ.', 'plus1', 0, 99], [3, 'Band Width', 'plus1', 0, 99]]],
  ['Exciter', [100, 12, 12, 49, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'EQ Low', 'db', 0, 24], [3, 'EQ High', 'db', 0, 24], [4, 'Intensity', 'plus1', 0, 99]]],
  ['Enhancer', [100, 12, 12, 49, 0], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'EQ Low', 'db', 0, 24], [3, 'EQ High', 'db', 0, 24], [4, 'Intensity', 'plus1', 0, 99]]],
  ['Overdrive', [100, 12, 12, 49, 49], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'EQ Low', 'db', 0, 24], [3, 'EQ High', 'db', 0, 24], [4, 'Output Level', 'plus1', 0, 99], [5, 'Drive', 'plus1', 0, 99]]],
  ['Distortion', [100, 12, 12, 49, 49], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'EQ Low', 'db', 0, 24], [3, 'EQ High', 'db', 0, 24], [4, 'Output Level', 'plus1', 0, 99], [5, 'Drive', 'plus1', 0, 99]]],
  ['Over. & D', [100, 12, 12, 75, 49], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'EQ Low', 'db', 0, 24], [3, 'EQ High', 'db', 0, 24], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Drive', 'plus1', 0, 99]]],
  ['DIST. & D', [100, 12, 12, 75, 49], [[1, 'DRY/WET', 'dw', 0, 100], [2, 'EQ Low', 'db', 0, 24], [3, 'EQ High', 'db', 0, 24], [4, 'Delay Time', 'ms2', 0, 100], [5, 'Drive', 'plus1', 0, 99]]],
];
