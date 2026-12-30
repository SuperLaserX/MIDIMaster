// Viscount Legend One: its programs and files (docs/devices/viscount-legend-one.md), read from its operating system 1.06 and checked by running it.
//
// A program is 652 bytes: in a .LOP file behind a header of 16 bytes, and 396 times in a .LOB file (a backup), which then has the general settings
// (96 bytes) and the calibration of the wheels and pedals (kept as it is). Places here are the offsets in a program.

export const PROGRAM = 652, SETTINGS = 96, COUNT = 396, PER = 4, NAME = 20;
const CALIBRATION = 6 * 88, LOP = 16, LOB = 60, BACKUP = LOB + COUNT * PROGRAM + SETTINGS + CALIBRATION, OLD = 640, VERSION = 6;
const upTo = (n) => Array.from({ length: n }, (_, i) => i), hex = (s) => s.match(/../g).map((x) => parseInt(x, 16));
/** "0*3 40 1": bytes in hex, a repeated one with its count. */
const packed = (s) => s.split(' ').flatMap((x) => { const [v, n] = x.split('*'); return Array(Number(n ?? 1)).fill(parseInt(v, 16)); });

// ------------------------------------------------------------------ names, as on the display
export const ORGANS = ['BC 1938', 'C3 1955', 'B3 1967', 'BC 1936', 'B3 1956', 'A100 1961', 'Baroque Pipe', 'Romantic Pipe', 'Symph Pipe', 'Farf Organ', 'Vx Organ'];
export const BASSES = ['T.Wheel Bass', 'Baroque Bass', 'Romantic Bass', 'Symph Bass', 'Farf Bass', 'Vx Bass', 'Organ Bass', 'Acoustic Bass', 'Finger Bass', 'Fretless Bass', 'Picked Bass', 'Slap Bass', 'Rhod Bass', 'Dark Pk Bass', 'Synth Bass 1', 'Synth Bass 2', 'Synth Bass 3', 'Synth Bass 4', 'Synth Bass 5', 'Synth Bass 6', 'Fat Bass', 'DX Bass'];
/** The values that controllers 35 and 117 have for them. */
export const ORGAN_CC = [0, 1, 2, 3, 4, 5, 16, 17, 18, 48, 49], BASS_CC = [0, 16, 17, 18, 48, 49, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95];
/** Byte 615 and 616 of a program: what kind of organ or bass it is. */
export const organKind = (v) => (v < 6 ? 0 : v < 9 ? 1 : 2), bassKind = (v) => (v < 1 ? 0 : v < 4 ? 1 : 2);
export const TIMBRES = [
  ['Piano', ['American Grd', 'JP Stage', 'German Grd', 'Concert Grd', 'Piano&Warm', 'Piano&Strings', 'Piano&Choir', 'Piano&Pad1', 'Piano&Pad2', 'House Piano', 'E.Grand1', 'E.Grand2', 'Digital \'80', 'Harpsichord']],
  ['E.Piano', ['Rhod MK I', 'Rhod MK II', 'Wurl 140B', 'DX Tines', 'DX Memories', 'Full Tines', 'Crystal EP', 'Clavinet AC', 'Clavinet AD', 'Clavinet BC', 'Clavinet BD', 'Old Clavi', 'Velo Duck']],
  ['Synth', ['Super Brass', 'SynBrass \'82', 'SynBrass \'84', 'OB Brass', 'OB Smooth', 'PWM Brass', 'Fat Brass', 'Triangle Lead', 'Mr Duke', 'Mr Lyle', 'Mr Jan', 'Lucky Man', 'Saw Lead', 'Easy Lead', 'Gullead', 'Fat Duck', 'Super Lead', 'The Comp', 'Smooth Arp', 'Digipluck']],
  ['Strings', ['Hybrid Strings', 'Str Ensemble', 'Octa Strings', 'Med Ensemble', 'Dyna Strings', 'Trio Concert', 'Pizzicato', 'Analog Strings', 'Str Machine1', 'Str Machine2', 'PWM Strings', 'PWM Decay', 'Mello Strings', 'Mello Flute', 'Choir Oohs', 'Soft Aahs', 'Choir Aahs', 'Gregorian', 'Boys Aahs', 'Gospel Aahs', 'Gospel Uuhs', 'Gospel Dooh', 'Gospel Baah', 'Soul Uuhs', 'Soul Mmh']],
  ['Pad', ['Warm Pad', 'Reso Pad', 'Square Pad', 'Poly Pad', 'Sweep Pad', 'Decay Pad', 'DSS Pad', 'DSS Octa Pad', 'DSS Smooth', 'LFO Pad', 'Slow ResoPad', 'Odd Pad', 'Analog Pad', 'Fantabells']],
  ['Others', ['Big Band', 'Brass Band', 'Brass Falls', 'Soul Horns', 'Vintage Horns', 'Brass Section', 'Soft Horns', 'Sax Section', 'Symph Brass', 'Mellow Horns', 'French Horns', 'Nylon Guitar', 'Ac. Guitar', 'Steel Guitar', '12 Strings', 'Jazz Guitar', 'Clean Guitar', 'Neck Pickup', 'Muted Guitar', 'Vibes', 'Marimba', 'Wood Bells', 'Xylophone', 'Celesta', 'Steel Drum', 'Glockenspiel', 'Bells', 'Digibells', 'Cyber Bells', 'Space Bells', 'Accordion', 'Bandoneon', 'Musette']],
];
/** All sounds in one list, as the Head Library has them: category and number of each. */
export const SOUNDS = TIMBRES.flatMap(([category, l], c) => l.map((name, i) => ({ category, name, c, i })));
/** What Control 1 and 2 are, with the values that they start with. */
const DAMPER = ['Damper Reso', 64], CHORUS = ['Chorus Send', 0], RATE = ['Chorus Rate', 26], RELEASE = ['Release Noise', 64];
export function controlsOf(c, i) {
  if (c === 0) return i < 4 ? [DAMPER, ['String Reso', 64]] : i < 9 ? [DAMPER, ['Layer Level', 64]] : i < 13 ? [CHORUS, RATE] : [CHORUS, RELEASE];
  if (c === 1) return i < 3 ? [['Attack Noise', 64], RELEASE] : i < 7 ? [CHORUS, RATE] : [CHORUS, RELEASE];
  return [CHORUS, c === 2 && i > 6 && i < 17 ? ['Portamento Time', 24] : RATE];
}
/** The effects, by the value of their controller: name and presets. From number 7 on the unit calls them "Others". */
export const EFFECTS = [
  ['Tremolo', ['Stage Tremolo', 'Opto Tremolo', '1960s Tremolo', 'Light Tremolo', 'Wide Tremolo', 'Stereo Pan', 'Slicer Tremolo', 'Psych Tremolo', 'Suite Tremolo', 'Wurly Tremolo', '1970s Vibrato', 'Modern VB-Z', '1960s Vibrato', 'Light Vibrato', 'Ghost Vibrato', 'Baloon Vibrato']],
  ['Chorus', ['Stage Chorus', '1970s Chorus', 'St.Slow Chorus', 'Stereo Chorus', 'Modern CH-Z', 'Light Chorus', 'Wide Chorus', 'Dream Chorus']],
  ['Flanger', ['Stage Flanger', 'Stress-me I', 'Stress-me II', 'Gentle Flanger', 'Color Flanger', 'Dyn Flanger']],
  ['Phaser', ['Stage Phaser', 'PH90', 'Modern Phaser', 'Deep Phaser', 'PH Deluxe', 'Spread Phaser']],
  ['Wah', ['Cry Wah [C]', 'Gun Wah [C]', 'UK Wah [C]', 'Drop Wah [C]', 'AutoWah-1 [A]', 'AutoWah-2 [A]', 'AutoWah-3 [A]', 'AutoWah-4 [A]', 'StageT-Wah [T]', 'Q-Wah [T]', 'LT-Wah [T]']],
  ['Amp', ['Suit76', 'Wr200', 'Sweet', 'Vintage', '\'59 Clean', 'Twin', 'Small', 'Twin Punch', 'Lo-Fi', 'Punch Stack', 'Fuzz Drive', 'Bass Stack', 'Sub Bass', 'British', 'Combo', 'Rotary Pre', 'Screamer', 'Low Fuzz', 'Gentle', 'Tube Drive', 'Hi Fuzz', 'Warm Drive', 'Nightmare', 'Groove']],
  ['Delay', ['Short Tail', 'Long Tail', 'Neverending', 'Ping Pong', 'One Shot', 'Double Shot']],
  ['Ring Mod', ['Classic', 'Soft', 'Waving', 'Wake Up', 'Overdrive', 'Electro', 'Pulsing']],
  ['PEQ3', ['Custom', 'Mid Boost', 'Mid Scoop', 'More Mids', 'Bass Eq', 'Ultra Bass']],
  ['PEQ5', ['Custom', 'Bright Eq', 'Dark Eq', 'Ac.Guitar Eq', 'Piano Eq', 'Funky Eq']],
  ['GEQ5', ['Custom', 'V-Mid', 'Hi Smooth', 'Bass Cut', 'Huge Bass', 'Light Eq']],
  ['Comp', ['Generic', 'Gentle', 'Acoustic', 'Precise', 'LeadGtr', 'Punchy', 'Loud', 'Brute', 'Piano']],
  ['Simple Rotary', ['Clean', 'Jazz', 'Blues', 'Rock', 'Horn Mic', 'Basic', 'Fat Drum']],
];
/** What a preset sets: bytes 5 to 7 of the effect, and with Amp and the equalizers bytes 9 to 22. The unit does the same when a preset is chosen. */
const STARTS = [
  '394c00 335900 2a3700 1e2800 413300 751b00 724700 7f6500 394200 4d4e00 1f1f01 373401 2a3501 1e2801 552c01 255901',
  '464c00 424801 7a3002 7f5a03 6f7600 4e1f00 721f01 7b3500',
  '4c1704 5e2205 7f0d05 5f3905 7f1105 7f1104',
  '4c0d00 201200 1d1c02 611a00 340802 622c00',
  '2a3200 724000 3a4000 0c4000 4c2e01 6d3501 0e2b01 352d01 404002 404002 6d5f02',
  '40400000407f0b04004000404040400040 40400000407f0c04004000404040400040 40400000407f02040140045a4040400040 40400000407f13040540025f4040400040 40400000407f0404025e03504040400040 40400000407f0103035503504040400040 40400000407f08040250027f4040400040 40400000407f0904037f037f4040400040 40400000407f0f04024002644040400040 40400000407f0504027f046d4040400040 40400000407f06030350047f4040400040 40400000407f0e010600047f4040400040 40400000407f0704047f04404040400040 40420000406519040846011a504f420040 403f0000407f18040725017f3c423f0040 4040000040461b040a400040404040016c 6c5001016c3715040a400040414250014d 4d4301014d5314040a400040534a430120 20420101204917040a4000402653420132 324f0101321315040a400040424c4f0153 535f0101530619040a40004049455f0137 373e0101372817040a4000405b673e0137 37590101372615040a4000403d1559015d 5d3101015d5a14040a4000403d5131bd86',
  '324c01 3d3901 384c01 371e02 3f5901 5d6801',
  '404630 206410 533d10 516730 434d30 537010 593a10',
  '5e4c000037255e4c024a5b005033235104 5e4c000037255e4c024a5b005033235104 2351000050332351045c6100101b5f4802 5f480000101b5f48023e56005521444407 4444000055214444072754005f2c324209 324200005f2c3242095654300446460140',
  '463f04043a2c463f03564f053a5c064f64 463f04043a2c463f03564f053a5c064f64 353c04044924353c05444c033161072469 332d04043315332d035249003659025e75 4c30040430104c3002444209516501566f 343b0404182a343b035352035b69074a76',
  '464e04043446514e3b044f403d352c0404 464e04043446514e3b044f403d352c0404 403504044f403d352c040404544d7a045b 044d04040404544d7a045b534304040439 530404045b53430404043945342f390000 452f04043945342f390000043a2c463f03',
  '694c00 644900 6e4b00 615a00 555600 684b00 6c5300 5e6e00 754600',
  '0b0000 000000 130000 6c0000 390000 1c0000 200000',
].map((s) => s.split(' ').map(hex));
export const REVERBS = ['Small Room', 'Large Room', 'Small Hall', 'Medium Hall', 'Large Hall', 'Stage 1', 'Stage 2', 'Medium Plate', 'Large Plate', 'Spring 1', 'Spring 2', 'Tape 1', 'Tape 2', 'Sky Shimmer', 'Star Shimmer', 'Sea Shimmer'];
export const HZ = [40, 42, 45, 47, 50, 53, 56, 60, 63, 67, 71, 75, 80, 85, 90, 95, 100, 106, 112, 118, 125, 132, 140, 150, 160, 170, 180, 190, 200, 212, 224, 236, 250, 265, 280, 300, 315, 335, 355, 375, 400, 425, 450, 475, 500, 530, 560, 600, 630, 670, 710, 750, 800, 850, 900, 950, 1000, 1060, 1120, 1180, 1250, 1320, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 2120, 2240, 2360, 2500, 2650, 2800, 3000, 3150, 3350, 3550, 3750, 4000, 4250, 4500, 4750, 5000, 5300, 5600, 6000, 6300, 6700, 7100, 7500, 8000, 8500, 9000, 9500, 10000, 10600, 11200, 11800, 12500, 13200, 14000, 15000, 16000], HZ_FIRST = 16;
/** The delay times in milliseconds. */
export const TIMES = [1500, 1430, 1360, 1300, 1250, 1200, 1150, 1110, 1070, 1030, 1000, 950, 910, 870, 830, 790, 750, 730, 710, 700, 680, 670, 650, 640, 625, 610, 600, 590, 580, 565, 555, 545, 540, 535, 530, 525, 520, 516, 512, 508, 504, 500, 496, 492, 488, 484, 480, 476, 472, 468, 465, 462, 458, 455, 451, 448, 444, 441, 438, 435, 432, 429, 423, 417, 411, 405, 400, 395, 390, 385, 380, 375, 366, 357, 349, 341, 333, 326, 319, 313, 306, 300, 288, 278, 268, 259, 250, 238, 227, 217, 197, 188, 179, 170, 163, 156, 150, 144, 139, 134, 129, 125, 119, 114, 109, 104, 99, 94, 83, 75, 68, 63, 58, 54, 50, 47, 44, 42, 39, 38, 34, 31, 30, 28, 26, 24, 22, 20];

// ------------------------------------------------------------------ programs
const EMPTY = packed('0 2 0*2 40 39 4c 0*2 4 2c 3a 3f 46 3 4f 56 5 5c 3a 6 64 4f 0 3 1 0 40 3f 40 0*2 4 2c 3a 3f 46 3 4f 56 5 5c 3a 6 64 4f 0 5 6 0 40 32 4c 1 0 4 2c 3a 3f 46 3 4f 56 5 5c 3a 6 64 4f 2 0*2 6e 64 40*4 0 7f 40 1 0 40 2 1 0*5 64 32 40*2 0*2 3b 0 29 2 40 0*2 1 5 58 40*4 4c 34 0 26 0*2 2 0*2 3 1 8 0*2 15 0*3 1 65 3f 40 50 3c*2 28 50 40*2 6 40*3 0*5 2 1*3 0 1*3 2 0 7f 1*21 b 0 7f 1*7 0 1*10 40 1 40 0*2 3b 2 0*5 65 1 d 40 1*3 0*5 65 1 e 40 1*3 0*5 65 1 f 40 1*3 0 36 0*5 6e 40*8 64 40*3 0*3 3 0*3 64 40*8 64 0 1a 40 0*3 1 0*6 64*7 0*2 1*4 0 1 0*2 40*39 0*4 40*3 1 0*6 64*7 0*2 1*4 0 1 0*2 40*39 0*4 40*3 1 0*6 64*7 0*2 1*4 0 1 0*2 40*39 0*4 40*3 1 0*6 64*7 0*2 1*4 0 1 0*2 40*39 0*4 40*3 0 7f 0 7f 0 7f 0 7f 0 7f 0 7f 0 7f 0 7f 0 7f 0 7f 1 0*3 2*3 0*2 7f*3 0*5 7f*2 39 7f 0*6 7f 0*3 42 0 40 0*4 40*3 7f*3');
const FACTORY = packed('42 40*2 2 64 0 20 2 43 2 60 2 11 1*3 0 2 1*3 0*6 40*2 1 40*2 1 40*2 1 40*2 1 40*2 1 0*3 6*2 0 64 0*2 1 0*5 1 0*4 4b 48 4a 4c 49 5c 5e 3 6 4b 48 4a 4c 49 5c 5e 3 6 4b 48 0*14');
export const FX = { ifx1: 20, ifx2: 43, mfx: 66 }, SOUND_AT = [268, 288], ZONE_AT = [232, 244, 256];
export const nameOf = (d) => String.fromCharCode(...d.slice(0, NAME)).replace(/[^ -~]/g, ' ').trimEnd();
export function putName(d, name) { const s = String(name ?? '').normalize('NFD').replace(/[^ -~]/g, '').slice(0, NAME).padEnd(NAME); for (let i = 0; i < NAME; i++) d[i] = s.charCodeAt(i); return d; }
export const initProgram = () => putName(Uint8Array.from([...Array(NAME).fill(32), ...EMPTY]), 'Empty');
export const initSettings = () => Uint8Array.from(FACTORY);

/** The number of an effect at byte b, 0 to 12, and the same way back with what goes with it. */
export const effectOf = (d, b) => (d[b + 2] < 7 ? d[b + 2] : 7 + Math.min(5, d[b + 8]));
export function putPreset(d, b, preset) { const s = STARTS[effectOf(d, b)][preset]; d[b + 3] = preset; d.set(s.slice(0, 3), b + 5); d.set(s.slice(3), b + 9); return d; }
/** Another effect: as the unit starts it, and the one that the unit's empty program has there as in that program. "On" and the source stay. */
export function putEffect(d, b, v) {
  const o = initProgram(); if (effectOf(o, b) === v) { d.set(o.subarray(b + 2, b + 23), b + 2); return d; }
  d.fill(0, b + 2, b + 23); d[b + 2] = Math.min(7, v); d[b + 4] = 64; d[b + 8] = v < 7 ? 0 : v - 7; return putPreset(d, b, v > 7 && v < 11 ? 1 : 0);
}
/** The sounds whose cutoff and resonance cannot be changed: the acoustic and electric grand pianos. */
export const fixedFilter = (c, i) => c === 0 && (i < 9 || i === 10 || i === 11);
/** A sound at byte b with the settings that it starts with. */
export function putTimbre(d, b, c, i) { d[b] = c; d[b + 1] = i; const [one, two] = controlsOf(c, i); for (const k of [8, 9, 10, 11, 12, 16]) d[b + k] = 64; d[b + 14] = one[1]; d[b + 15] = two[1]; return d; }

// ------------------------------------------------------------------ files
const u32 = (b, i) => b[i] + b[i + 1] * 256 + b[i + 2] * 65536 + b[i + 3] * 16777216, starts = (b, m) => m.every((v, i) => b[i] === v), le = (...v) => v.flatMap((x) => [x & 255, (x >> 8) & 255, (x >> 16) & 255, 0]);
const ONE = [0x58, 0x52, 0x57, 0x5a], ALL = [0xbc, 0xeb, 0xb0, 0xdf];
/** A program of an older version (up to 5: 640 bytes) as the unit itself changes it when it loads one. */
export function update(old, version) {
  const o = Uint8Array.from(old), d = initProgram();
  if (version < 2) for (const i of [0xb7, 0xcf]) if (o[i] > 9) o[i]++;
  if (version < 3) { o[0x84] = (o[0x84] >> 1) + 32; o[0x85] = (o[0x85] >> 1) + 32; o[0x270] = 0; o[0x271] = 0x42; o[0x276] = 64; }
  if (version < 4) o[0x7c] = 64;
  if (version < 5) { o[0x6d] = 64; o[0x6e] = 2; o[0x272] = 1; }
  for (const [to, from, n] of [[0, 0, 43], [43, 45, 23], [66, 70, 23], [89, 95, 16], [105, 626, 1], [108, 111, 29], [137, 143, 97], [234, 240, 1], [235, 241, 11], [246, 252, 1], [247, 253, 11], [258, 264, 1], [259, 265, 329], [608, 594, 32], [641, 630, 1]]) d.set(o.subarray(from, from + n), to);
  for (const i of [234, 246, 258]) d[i]++;
  return d;
}
const programAt = (b, at, version) => (version < VERSION ? update(b.subarray(at, at + OLD), version) : b.slice(at, at + PROGRAM));
/** What is in a file of the unit, or null: { program }, or { programs, settings, rest } from a backup. */
export function readFile(b) {
  if (starts(b, ONE)) { const v = u32(b, 4), n = v < VERSION ? OLD : PROGRAM; return v <= VERSION && b.length === LOP + n ? { program: programAt(b, LOP, v) } : null; }
  if (!starts(b, ALL)) return null; const [file, v, s, c] = [4, 8, 12, 20].map((i) => u32(b, i)), n = v < VERSION ? OLD : PROGRAM, end = LOB + COUNT * n;
  if (file > VERSION || v > VERSION || b.length < end) return null; const programs = upTo(COUNT).map((i) => programAt(b, LOB + i * n, v)), now = s === 3 && c === 2 && b.length === end + SETTINGS + CALIBRATION;
  return { programs, ...(now ? { settings: b.slice(end, end + SETTINGS), rest: { head: b.slice(0, LOB), calibration: b.slice(end + SETTINGS) } } : {}) };
}
export const writeProgram = (d) => Uint8Array.from([...ONE, ...le(VERSION, 0, 0), ...d]);
/** A backup again. Its calibration belongs to one unit, so there is no backup without an opened one. */
export function writeBackup({ programs, settings, rest }) {
  const b = new Uint8Array(BACKUP); b.set(rest.head); b.set(le(VERSION, VERSION, 3), 4); programs.forEach((d, i) => b.set(d, LOB + i * PROGRAM)); b.set(settings, BACKUP - CALIBRATION - SETTINGS); b.set(rest.calibration, BACKUP - CALIBRATION); return b;
}
export const placeName = (n) => `${String(Math.floor(n / PER) + 1).padStart(2, '0')}-${(n % PER) + 1}`;
