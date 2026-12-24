// Texts and value lists of the Akai S5000 / S6000, as OS 2.14 shows them on its screen.
export const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`; // its C 3 is note 60
export const LOWEST = 21; // A-1: the lowest key it knows
export const KEYS = Array.from({ length: 128 - LOWEST }, (_, i) => [i + LOWEST, `${noteName(i + LOWEST)} (${i + LOWEST})`]);
export const list = (l, from = 0) => l.map((t, i) => [i + from, t]);
export const OFFON = list(['OFF', 'ON']);
export const plus = (v) => (v > 0 ? `+${v}` : String(v));
export const PAN = (v) => (v === 64 ? 'MID' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const PAIRS = Array.from({ length: 8 }, (_, i) => `${2 * i + 1}/${2 * i + 2}`), OUTS = [...PAIRS, ...Array.from({ length: 16 }, (_, i) => String(i + 1))];
export const ZONE_OUT = list(['MULTI', ...OUTS]), PART_OUT = list(OUTS);
export const PLAYBACK = ['NO LOOPING', 'ONE SHOT', 'LOOP IN REL', 'LOOP UNTIL REL', 'LIR -> RETRIG', 'PLAY -> RETRIG'], ZONE_PLAY = list([...PLAYBACK, 'AS SAMPLE']);
export const FX_SEND = list(['OFF', 'FX1', 'FX2', 'RV3', 'RV4']);
export const FILTERS = list(['2-POLE LP', '4-POLE LP', '2-POLE LP+', '2-POLE BP', '4-POLE BP', '2-POLE BP+', '1-POLE HP', '2-POLE HP', '1-POLE HP+', 'LO<>HI', 'LO<>BAND', 'BAND<>HI', 'NOTCH 1', 'NOTCH 2', 'NOTCH 3', 'WIDE NOTCH', 'BI-NOTCH', 'PEAK 1', 'PEAK 2', 'PEAK 3', 'WIDE PEAK', 'BI-PEAK', 'PHASER 1', 'PHASER 2', 'BI-PHASE', 'VOWELISER']);
export const ATTEN = list([0, 6, 12, 18, 24, 30].map((v) => `${v} dB`));
export const KG_LEVEL = list(Array.from({ length: 11 }, (_, i) => `${plus(6 * i - 30)} dB`));
export const LFO_WAVE = list(['SINE', 'TRIANGLE', 'SQUARE', 'SQUARE +', 'SQUARE -', 'SAW BI', 'SAW UP', 'SAW DOWN', 'RANDOM']);
export const DIVISION = list([...[8, 6, 4, 3, 2].map((n) => `${n} cycles/beat`), '1 cycle /beat', ...Array.from({ length: 63 }, (_, i) => `${i + 2} beats/cycle`)]);
export const SCALES = list(['USER', 'EVEN-TEMPERED', 'ORCHESTRAL', 'WERKMEISTER', '1/5 MEANTONE', '1/4 MEANTONE', 'JUST', 'ARABIAN']);
export const CH32 = Array.from({ length: 32 }, (_, i) => [i, `${(i % 16) + 1}${i < 16 ? 'A' : 'B'}`]);
export const NUMBER = Array.from({ length: 129 }, (_, i) => [i, i ? String(i) : 'OFF']);
export const GROUPS = Array.from({ length: 33 }, (_, i) => [i, i ? String(i) : 'OFF']);
// a > in front: the source as it was when the note began (the unit draws a note there)
export const SOURCES = ['NO SOURCE', 'MODWHEEL', 'BEND', "AFT'TOUCH", 'EXTERNAL', 'VELOCITY', 'KEYBOARD', 'LFO1', 'LFO2', 'AMP ENV', 'FILT ENV', 'AUX ENV', '> MODWHEEL', '> BEND', '> EXTERNAL'];
export const SRC = { velocity: 5, key: 6, lfo1: 7, lfo2: 8, ampEnv: 9, filtEnv: 10, auxEnv: 11 };
