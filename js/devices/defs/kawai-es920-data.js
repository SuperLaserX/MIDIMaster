// Kawai ES920: its lists, the bytes of a registration, and the files of its USB memory. Read from its program (1.25) and checked by
// running it (tools/kawai/es920_machine.py). See docs/devices/kawai-es920.md.

export const SIZE = 236, COUNT = 28, SETTINGS = 0xc50, STATE = 0xb64;
/** The sounds in the unit's order: name, bank MSB, bank LSB, program. */
export const SOUNDS = [
  ['SK ConcertGrand', 121, 0, 0], ['EX ConcertGrand', 95, 27, 0], ['Jazz Grand', 121, 1, 0], ['Mellow Grand', 121, 2, 0], ['Pop Grand', 95, 28, 0], ['SK-5 GrandPiano', 95, 30, 0], ['Upright Piano', 95, 25, 0], ['Pop Grand 2', 95, 31, 0],
  ['Modern Piano', 121, 0, 1], ['Rock Piano', 121, 1, 1], ['Classic E.Piano', 121, 0, 4], ['Classic E.P. 2', 95, 5, 4], ['Classic E.P. 3', 121, 1, 4], ["60's E.Piano", 121, 3, 4], ["60's E.Piano 2", 95, 7, 4], ['Modern E.Piano', 121, 0, 5],
  ['Jazz Organ', 121, 0, 17], ['Drawbar Organ', 121, 0, 16], ['Ballad Organ', 95, 5, 16], ['Principal Oct.', 95, 24, 19], ['Church Organ', 121, 0, 19], ['Harpsichord', 121, 0, 6], ['Vibraphone', 121, 0, 11], ['Clavi', 121, 0, 7], ['Marimba', 121, 0, 12],
  ['String Ensemble', 121, 0, 48], ['Slow Strings', 95, 1, 44], ['Synth. Strings', 95, 8, 48], ['Mellow Strings', 95, 1, 48], ['Choir', 95, 53, 53], ['Pop Ensemble', 95, 7, 53], ['Fantasy', 95, 5, 89], ['Fantasy 2', 121, 0, 88],
  ['Electric Bass', 121, 0, 33], ['Electric Bass 2', 95, 4, 33], ['Electric Bass 3', 95, 5, 33], ['Wood Bass', 121, 0, 32], ['W.Bass & Cymbal', 95, 1, 32],
];
export const NAMES = SOUNDS.map((s) => s[0]);
export const MODES = ['Single', 'Dual', 'Split', 'Four hands'];
export const REVERBS = ['Room', 'Lounge', 'Small Hall', 'Concert Hall', 'Live Hall', 'Cathedral'];
const five = [5, 5, 1, 5], delay = [4, 5, 5, 2], D = ['Dry/wet', 'Time', 'Feedback', 'High damp'], C = ['Dry/wet', 'Speed', 'Feedback', 'Depth'], T = ['Dry/wet', 'Speed'];
/** The effects in the unit's order: name, its two type bytes in a message, its settings, the values it starts with. */
export const EFFECTS = [
  ['Mono Delay', 6, 0, D, delay], ['Ping Delay', 46, 0, D, delay], ['Triple Delay', 30, 0, D, delay], ['Chorus', 0, 0, C, five], ['Classic Cho.', 32, 0, ['Mono/stereo', 'Speed'], [8, 5, 1, 5]], ['Ensemble', 0, 8, T, five],
  ['Tremolo', 0, 43, T, five], ['Classic Trm.', 0, 40, T, five], ['Vibrato Trm.', 0, 42, T, five], ['Auto Pan', 0, 53, T, five], ['Classic Pan', 0, 50, T, five], ['Phaser', 0, 20, C, [10, 5, 1, 5]], ['Classic Pha', 0, 21, C, [10, 5, 5, 10]],
  ['Compressor', 0, 81, ['Gain', 'Ratio', 'Threshold', 'Attack'], [31, 95, 63, 63]], ['Rotary1', 11, 0, ['Accel. speed', 'Rotary speed', 'Lower slow speed', 'Upper slow speed'], [5, 4, 2, 2]], ['Rotary2', 0, 113, ['Accel. speed', 'Rotary speed', 'Vibrato/chorus', 'Spread'], [5, 4, 5, 5]],
].map(([name, a, b, settings, start]) => ({ name, bytes: [a, b], settings, start }));
export const COMPRESSOR = 13, ROTARY2 = 15, VIBRATO = ['V-1', 'V-2', 'V-3', 'C-1', 'C-2', 'C-3'];
export const AMPS = ['S.Case I', 'S.Case II', 'L.Cabinet'], AMP_BYTES = [[0, 2], [0, 1], [4, 0]];
export const TOUCH = ['Heavy4', 'Heavy3', 'Heavy2', 'Heavy1', 'Normal', 'Light1', 'Light2', 'Light3', 'Light4', 'Off', 'User1', 'User2'], TOUCH_RAW = [2, 5, 7, 9, 1, 8, 6, 4, 0, 3, 64, 65];
export const VOICING = ['Normal', 'Mellow1', 'Mellow2', 'Dynamic', 'Bright1', 'Bright2', 'User1', 'User2', 'User3', 'User4'];
export const TEMPERAMENTS = ['Equal', 'Pure Major', 'Pure minor', 'Pythagorean', 'Meantone', 'Werckmeister', 'Kirnberger', 'User'], KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const TONES = ['Flat', 'Brilliance', 'Bass Boost', 'Bass Cut', 'Mid Boost', 'Loudness', 'Bright', 'Mellow', 'User EQ'];
export const FREQUENCIES = [200, 224, 250, 280, 315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1120, 1250, 1400, 1600, 1800, 2000, 2240, 2500, 2800, 3150, 3500, 4000, 4500, 5000, 5600, 6300, 7100, 8000];
export const BEATS = ['1/4', '2/4', '3/4', '4/4', '5/4', '3/8', '6/8', '7/8', '9/8', '12/8'];
export const STYLES = `FnkShuffle1|FnkShuffle2|HipHop1|HipHop2|HipHop3|HipHop4|16Shuffle1|16Shuffle2|16Shuffle3|FunkyBeat1|FunkyBeat2|FunkyBeat3|Funk1|Funk2|Funk3|JazzFunk|16Beat1|16Beat2|16Beat3|16Beat4|RimBeat|RollBeat|LightRide1|DixieRock|SurdoSamba|LatinGroove|LightSamba|Songo|Samba|Merenge|FunkyBeat4|16Beat5|Disco1|Disco2|Techno1|Techno2|Techno3|HeavyTechno|Ballad1|Ballad2|Ballad3|Ballad4|Ballad5|LightRide2|ElectroPop1|ElectroPop2|16Shuffle4|SlowJam|SlowRock|R&B Ballad|50'sTriplet|R&BTriplet|8Beat1|8Beat2|SmoothBeat|Pop1|Pop2|RideBeat|SlipBeat|JazzRock|8Beat3|RockBeat1|RockBeat2|RockBeat3|RockBeat4|Blues/Rock|HeavyBeat|HardRock|SurfRock|R&B|Motown1|FastShuffle|Motown2|GsplShuffle|Ragtime|Cntry2Beat|TrpltRock1|TrpltRock2|Bembe|RockShuffle|Boogie|Triplet1|Triplet2|Reggae|GsplBallad|Waltz|H.H.Swing|RideSwing|Fast4Beat|AfroCuban|JazzWaltz1|JazzWaltz2|5/4Swing|H.H.Bossa|RideBossa|Beguine|Mambo|ChaCha|Tango|Habanera`.split('|');
export const PLACES = Array.from({ length: COUNT }, (_, i) => `${(i >> 2) + 1}-${(i & 3) + 1}`);

const START = '01000000240000000a40370000404140fe02ffff01020305000300000000000005054040000000000500ffff05050005050505000500000000000000000000000000000000040000000000000000000910000000000000ffffffffffffffffff6a000000000101010401080000010000020037060201002437400000ffffffffffffffff780003050000010100ffffff01010101010101010101010101010101ffffffffffffffffffffffffffffffffffffffff0401050505050500000000000205010505ffffffffffffff000000000000000000000000000000000000000000ffffffffffffffffffffff';
/** A plain registration: one piano, the settings of a new unit, a small hall, effect and amp simulator off. */
export function init() { const d = Uint8Array.from(START.match(/../g), (x) => parseInt(x, 16)); d[0x19] = 3; d.set(EFFECTS[3].start, 0x1a); return d; }
/** Made of the sounds that play: a registration has no name. */
export function nameOf(d) { const n = (o) => NAMES[d[o]] ?? '?'; return [n(2), `${n(2)} + ${n(3)}`, `${n(4)} / ${n(2)}`, `${n(5)} / ${n(6)}`][d[1] & 3]; }

// ------------------------------------------------------------------ files
const HEAD = [0x68, 0x4b, 0x4d], WHO = 'ES920', VERSION = 'V1.25 ';
const ours = (b, kind) => b.length > 16 && HEAD.every((v, i) => b[i] === v) && b[3] === 0x30 + kind && [...`${WHO}V`].every((c, i) => b[5 + i] === c.charCodeAt(0));
/** Where registration i (1-1, 1-2 ...) lies in a file of all: number 1 of the seven banks first. */
const inFile = (i) => 32 + ((i & 3) * 7 + (i >> 2)) * SIZE;
/** One registration (.KM6), all 28 (.KM3) or the startup setting (.KM1) as { kind, list }; anything else null. */
export function readFile(b) {
  if (ours(b, 6) && b.length >= 32 + SIZE) return { kind: 6, list: [b.slice(32, 32 + SIZE)] };
  if (ours(b, 3) && b.length >= 32 + COUNT * SIZE) return { kind: 3, list: Array.from({ length: COUNT }, (_, i) => b.slice(inFile(i), inFile(i) + SIZE)) };
  if (ours(b, 1) && b.length >= 16 + SETTINGS) return { kind: 1, list: [b.slice(16 + STATE, 16 + SETTINGS)] };
  return null;
}
/** place: the number of the registration (1 to 28) that a .KM6 file names; 0 with all of them. */
export function writeFile(kind, list, place = 1) {
  const o = new Uint8Array(32 + list.length * SIZE); o.set([...HEAD, 0x30 + kind, 0xff, ...[...WHO, ...VERSION].map((c) => c.charCodeAt(0))]); o[16] = kind === 6 ? place : 0; list.forEach((d, i) => o.set(d, kind === 3 ? inFile(i) : 32)); return o;
}
