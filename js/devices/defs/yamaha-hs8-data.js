// Yamaha HS-4 to HS-8: the names their display and panel show (from the program's texts and the manual). No sound data.
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/** What a dotted button of a voice section can be given: the numbers 0-78 of the unit. */
export const VOICES = [
  'Original voice',
  'Combi. 1', 'Combi. 2', 'Combi. 3', 'Pipe Organ 1', 'Pipe Organ 2', 'Pipe Organ 3', 'Strings 1', 'Strings 2', 'Strings 3', 'Brass 1', 'Brass 2', 'Wood', 'Accordion', 'Synth String', 'Synth Brass', 'Cosmic 1', 'Cosmic 2', 'Cosmic 3', 'Vocal 1', 'Vocal 2',
  'Piano', 'E. Piano 1', 'E. Piano 2', 'Harpsichord', 'Harp', 'A. Guitar', 'E. Guitar', 'J. Guitar', 'S. Guitar', 'D. Guitar', 'Vibraphone', 'Marimba', 'Celesta', 'Banjo', 'Koto', 'Steel Drum', 'Timpani', 'Clavi', 'Chime', 'Wave',
  'Violin', 'Cello', 'Horn', 'Flugel Horn', 'Piccolo', 'Clarinet', 'Saxophone', 'Bassoon', 'Pan Flute', 'Recorder', 'Harmonica', 'Whistle', 'Synth Lead', 'Combi. Bass 1', 'Combi. Bass 2', 'E. Bass 1', 'E. Bass 2', 'Synth Bass 1', 'Synth Bass 2',
  ...seq(4, (i) => `User Voice ${i + 1}`),
  ...seq(5, (i) => ['Upper', 'Lower', 'Pedals'].map((t) => `${t} Preset ${i + 1}`)).flat(),
];
export const MENU_VOICES = 59, USER_1 = 60;
/** The voice number a voice's first byte holds. */
const PANEL = { 1: 'Upper Combi. 1', 2: 'Upper Combi. 2', 3: 'Upper Combi. 3', 4: 'Upper Combi. 4', 5: 'Strings (upper)', 6: 'Brass 1 (upper)', 7: 'Brass 2 (upper)', 8: 'Wood (upper)', 9: 'Vocal (upper)', 10: 'Lower Combi. 1', 11: 'Lower Combi. 2', 12: 'Lower Combi. 3', 13: 'Lower Combi. 4', 14: 'Strings (lower)', 15: 'Brass 1 (lower)', 16: 'Brass 2 (lower)', 17: 'Vocal (lower)', 18: 'Piano', 19: 'Vibraphone', 20: 'Jazz Guitar', 21: 'Guitar', 22: 'Flute', 23: 'Oboe', 24: 'Trumpet', 25: 'Trombone', 26: 'Contra Bass 1', 27: 'Contra Bass 2', 28: 'Elec. Bass', 29: 'Tuba' };
/** ... of the voices 1-59 of the list. */
export const NUMBERS = [30, 31, 32, 34, 35, 36, 37, 38, 118, 39, 40, 41, 42, 43, 44, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 76, 77, 74, 78, 79, 119, 75, 120, 80, 121, 122, 83, 84, 81, 82, 85, 86];
export const voiceNumberText = (n) => PANEL[n] ?? (NUMBERS.includes(n) ? VOICES[NUMBERS.indexOf(n) + 1] : n >= 0x70 && n < 0x74 ? VOICES[n - 0x70 + USER_1] : n >= 0x7b && n < 0x8a ? VOICES[n - 0x7b + 64] : `Voice ${n}`);

/** What a dotted rhythm button can be given. */
const PAIRS = [[2, 'March'], [6, 'Tango'], [8, 'Waltz'], [10, 'Swing'], [12, 'Ballad'], [14, 'Bossanova'], [16, 'Samba'], [18, 'Latin'], [20, 'Salsa'], [22, 'Slow Rock'], [24, '8 Beat 1'], [26, '8 Beat 2'], [28, 'Reggae'], [30, 'Bounce'], [32, 'Disco'], [34, '16 Beat 1'], [36, '16 Beat 2']];
export const RHYTHMS = [[0, 'Original rhythm'], ...PAIRS.flatMap(([n, t]) => [[n, t], [n + 1, `${t}, variation`]]), [4, 'Polka'], [5, 'Country']].sort((a, b) => a[0] - b[0]);
/** The rhythm buttons in the order of the panel; the last seven have a dot. */
export const RHYTHM_BUTTONS = ['March', 'Waltz', 'Swing', 'Samba', 'Latin Rock', 'Bounce', 'Disco', 'Tango', 'Ballad', 'Bossanova', 'Latin', 'Slow Rock', '8 Beat', '16 Beat'];

/** The registration menu. */
export const MENU = ['March', 'Pipe Organ', 'Woodwind Ensemble', 'Jazz Organ', 'Jazz Combo 1', 'Jazz Combo 2', 'Big Band 1', 'Big Band 2', 'Country/Latin', 'String/Vocal Ensemble', 'Pops Ensemble 1', 'Pops Ensemble 2', 'Pops Ensemble 3', 'Contemporary 1', 'Contemporary 2', 'Contemporary 3', 'Contemporary 4', 'Contemporary 5', 'Family Music'];
