// Kawai MP4, MP5, MP6, MP8 and MP8II stage pianos: the lists of the unit, as its display shows them, and the bytes of a setup and of a sound.
// Read from the operating systems (MP4 2.12, MP5 1.15, MP8 2.15 / MP8II 1.15) and checked by running them: docs/devices/kawai-mp4.md, tests/kawai-mp4-emu.test.js.
// The MP6 (OS 1.13) has the MP5's settings with an amp simulator and drawbars in each internal section: docs/devices/kawai-mp6.md.

/** Every sound by its stored number (bank of 128, then number). 252-259 are parts of the piano sound, on no button. */
export const TONES = [
  'Concert Grand2', 'Studio Grand 2', 'Mellow Grand 2', 'Jazz Grand 2', 'Concert Grand', 'Studio Grand', 'Mellow Grand',
  'Jazz Grand', 'Modern Piano', 'Rock Piano', 'Old Age Piano', 'Honky Tonk', 'Mono Piano', 'Mono Piano 2', 'Mono Piano 3',
  'Mono Piano 4', 'Piano Vari.', 'Piano Vari. 2', 'Piano Vari. 3', 'Piano Vari. 4', 'Piano Oct.', 'Piano Oct. 2', 'Piano & EP',
  'Piano & EP 2', 'New Age Piano', 'New Age Piano2', 'New Age Piano3', 'New Age Piano4', 'Harpsichord', 'Harpsichord2',
  'Harpsi. Octave', 'Harpsi & Clavi', 'Classic EP', 'Classic EP 2', 'Classic EP 3', 'Classic EP 4', 'Modern EP', 'Modern EP 4',
  'Modern EP 2', 'Modern EP 3', "60's EP", "60's EP 2", 'Electric GP 2', 'Electric Grand', 'Dolce EP', 'Legend EP', 'Phase EP',
  'Classic EP 5', 'Crystal EP', 'New Age EP', 'New Age EP2', 'New Age EP3', 'Clavinet', 'Synth Clavinet', 'Clavi & Marim',
  'Clavi Phaser', 'Vibraphone', 'Octave Vibes', 'Celesta', 'Bells', 'Marimba', 'Hard Marimba', 'Xylophone', 'Steel Drums', 'Be More',
  'Jazzer', 'Be 3', 'Be Nice', 'Mellow', 'Drawbar 2', 'Odd Man', 'Hi-Lo', 'Soft Solo', 'Full Organ', 'Jazz Organ 2', 'Hollow',
  'Rock Organ 2', 'Drawbar 3', "Screamin'", 'Drawbar', 'Jazz Organ', 'Rock Organ', 'Perc. Organ 2', 'Perc. Organ', "16' Drawbar",
  "8' Drawbar", "5 1/3' Drawbar", "4' Drawbar", "2 2/3' Drawbar", "2' Drawbar", "1 3/5' Drawbar", "1 1/3' Drawbar", "1' Drawbar",
  "4' percussion", "2 2/3' perc.", 'Key Click', 'Church Organ', 'Full Pipes', 'Full Ensemble', 'Church Organ 2', 'PrincipleChoir',
  'Small Ensemble', 'Small Ens. 2', 'Baroque', 'Chiffy Tibia', "8'&4'Principle", 'Stopped Pipe', 'Principle Pipe', "8' Celeste",
  'Diapason', 'Voice Celeste', 'Baroque Mix', 'Reeds', "8' Reed", 'Reed Pipes', 'Posaune', 'Theater Organ', 'Theater Organ2',
  'Theater Organ3', 'Theater Tibia', 'Elec. Organ', 'Elec. Organ 2', "60's Organ", 'Pump Organ', 'Fr. Accordion', 'TangoAccordion',
  'Harmonica', 'Kenban Harmo.', 'String Pad', 'Warm Strings', 'Warm Strings 2', 'Synth Strings', 'Beautiful Str.', 'String Ens. 2',
  'String Ens.', 'Full Orchestra', 'Small Str. Ens', 'Quartet', 'Str. Bass Ens.', 'Str. Sustain', 'Pizzicato', 'TremoloStrings',
  'Str. Sforzando', 'Orchestra Hit', 'Passionate Vln', 'Classic Violin', 'Passionate Vc', 'Classic Cello', 'Choir', 'Breathy Choir',
  'Pop Aahs', 'Slow Choir', 'Jazz Ensemble', 'Female Scat', 'Pop Ensemble', 'Contemp Ens.', 'Itopia', 'Halo Pad', 'Halo Pad 2',
  'Synth Vocal', 'Exp. Brass', 'Exp. Saxes', 'Tp&Bone&Tenor', 'Flugel & Tenor', 'Brass Section', 'Synth Brass', 'Synth Brass 2',
  'Jump Brass', 'Exp. Trumpet', 'PlungerTrumpet', 'Trumpet Shake', 'Harmon Mute Tp', 'Exp. Trombone', 'Lead Trombone',
  'PlungerTrombon', 'ClosedMuteBone', 'Exp. Alto', 'Lead Alto', 'Soft Alto', 'Lead Soprano', 'Exp. Tenor', 'Ballad Tenor',
  'Growl Tenor', 'Baritone Sax', 'Exp. Flute', 'Ballad Flute', 'Flute Overblow', 'Flute Flutter', 'Oboe', 'Bassoon', 'Jazz Clarinet',
  'Pan Flute', 'New Age Pad', 'New Age Pad 2', 'New Age Pad 3', 'New Age Pad 4', 'Atmosphere', 'Brightness', 'Brightness 2',
  'Goblin', 'Classic Synth', 'Classic Synth2', 'Big Saw', 'Saw Pad', 'Square Lead', 'Lead', 'Pulse Lead', 'Pulse Lead2', 'Caliope',
  'Chiff', 'Ensemble Lead', 'Blow Lead', 'Bright WarmPad', 'Warm Pad', 'Sine Pad', 'Bowed Pad', 'Brass Pad', 'Metallic',
  'Multi Sweep', 'Soundtrack', 'Analog Brass', 'Analog Brass 2', 'Analog Brass 3', 'Analog Brass 4', 'Acc.Bass', 'Acc.Bass&Ride',
  'Electric Bass', 'Electric Bass2', 'Finger Bass', 'FingerSlapBass', 'Pick Bass', 'Fretless Bass', 'Synth Bass', 'Synth Bass 2',
  'Rubber Bass', 'Warm SynthBass', 'Exp. Nylon Gtr', 'Pick Nylon Gtr', 'Exp. Guitar', 'Exp. Guitar 2', 'Rhythm Guitar', 'Overdrive',
  'Distortion', 'Muted Electric', 'Pedal Steel', 'HawaiianGuitar', 'Jazz Guitar', 'Jazz Guitar 2', 'Banjo', 'Mandolin', 'Sitar',
  'Harp', 'DamperNoise', 'StringResonanc', 'Metronome', 'Sin Wave', 'Saw Wave', 'DamperReso.All', 'DamperReso.St', 'KeyOff String',
  'Standard Set', 'Standard Set 2', 'Room Set', 'Analog Set',
];
const spread = (l) => l.flatMap((x) => (Array.isArray(x) ? Array.from({ length: x[1] - x[0] + 1 }, (_, i) => x[0] + i) : x));
/** The stored numbers in the order of the panel: group 1 number 1 first; the MP5 has four (A to D) for each number. */
export const PANEL = {
  mp4: spread([0, 4, 1, 5, 2, 6, [8, 9], 32, 36, 40, [38, 39], 41, 45, 43, [33, 34], 48, 44, [52, 53], 56, 60, [64, 67],
  [80, 81], 83, 82, 79, 69, [71, 72], 76, 96, 109, 28, 128, 132, 134, 131, [164, 167], 148, 156, 159, 192,
  196, 215, 157, 197, [224, 225], [228, 233]]),
  mp5: spread([[4, 7], [0, 3], [8, 36], [38, 39], 37, [40, 41], 43, 42, [44, 81], 83, 82, [84, 132], 134, 133, [135,
  203], [206, 207], [204, 205], [208, 251], [260, 263]]),
};
/** The MP8 and MP8II run the MP5's program, with its sounds and its messages. */
PANEL.mp8 = PANEL.mp8ii = PANEL.mp5;
PANEL.mp6 = spread([[0, 41], 43, 42, [44, 81], 83, 82, [84, 132], 134, 133, [135, 203], [206, 207], [204, 205], [208, 251], [267, 268], [265, 266]]);
export const isFive = (kind) => kind !== 'mp4';
/** The MP4 has the first eight pianos the other way round, and two names of its own. */
const OWN4 = { 0: 'Concert Grand', 1: 'Studio Grand', 2: 'Mellow Grand', 3: 'Jazz Grand', 4: 'Concert Grand2', 5: 'Studio Grand 2', 6: 'Mellow Grand 2', 7: 'Jazz Grand 2', 224: 'AccBass', 225: 'AccBass&Ride' };
const OWN6 = { ...OWN4, 8: 'Pop Piano', 9: 'BrightPopPiano', 10: 'Pop Piano 2', 11: 'Pop Piano 3', 37: 'Modern EP 2', 38: 'Modern EP 3', 39: 'Modern EP 4', 159: 'Synth Vocals', 160: 'Exp Brass', 161: 'Exp Saxes', 168: 'Exp Trumpet', 172: 'Exp Trombone', 176: 'Exp Alto', 180: 'Exp Tenor', 184: 'Exp Flute', 207: 'Pulse Lead 2', 224: 'Acc. Bass', 225: 'Acc. Bass&Ride', 238: 'Exp Guitar', 239: 'Exp Guitar 2', 265: 'Room Set', 266: 'Analog Set', 267: 'Ambience Set', 268: 'Plutinum Set' };
for (let i = 0; i < 12; i++) OWN6[84 + i] = `T.Wheel ${'ABC'[i >> 2]}-${(i & 3) + 1}`;
const OWN = { mp4: OWN4, mp6: OWN6 };
export const toneName = (kind, n) => OWN[kind]?.[n] || TONES[n] || `Sound ${n}`;

/** The settings a sound of the MP6 has beside the common ones: piano, epiano (key-off noise), organ (key click), wheel (drawbars) or none. */
export const family6 = (n) => (n < 27 ? 'piano' : (n > 31 && n < 36) || n === 40 || n === 41 ? 'epiano' : n > 63 && n < 84 ? 'organ' : n > 83 && n < 96 ? 'wheel' : null);

export const REVERBS = ['Hall 1', 'Hall 2', 'Stage 1', 'Stage 2', 'Room 1', 'Room 2', 'Plate'];
/** In the order of their stored numbers. The MP5 shows its last two as 11 and 14 of its list. */
export const EFFECTS = ['Chorus', 'Flanger', 'Celeste', 'Ensemble', 'Delay 1', 'Delay 2', 'Delay 3', 'Delay 4', 'AutoPan 1', 'AutoPan 2', 'Tremolo 1', 'Tremolo 2', 'Phaser 1', 'Phaser 2', 'Rotary 1', 'Rotary 2', 'Auto Wah', 'Pedal Wah', 'Enhancer', 'Overdrive', 'AutoPan 3', 'Tremolo 3', 'Tremolo 4'];
export const EFFECT_ORDER = { mp4: spread([[0, 19]]), mp5: spread([[0, 9], 20, 10, 11, 21, [12, 19]]) };
EFFECT_ORDER.mp8 = EFFECT_ORDER.mp8ii = EFFECT_ORDER.mp5; EFFECT_ORDER.mp6 = spread([[0, 9], 20, 10, 11, 21, 22, [12, 19]]);
/** What the rate knob does for each effect type. */
export const RATE_NAME = (t) => (t >= 4 && t <= 7 ? 'Delay time' : t === 16 || t === 17 ? 'Sense' : t === 18 ? 'Intensity' : t === 19 ? 'Drive' : 'Rate');
export const VOICINGS = ['Normal', 'Mellow 1', 'Mellow 2', 'Dynamic', 'Bright 1', 'Bright 2'];
export const SWITCHES = ['Panel lock', 'Touch curve', 'Rotary speed', 'EQ bypass', 'Wheel lock', 'FSW lock', 'EXP lock', 'External sequencer'];
/** The metronome of the MP6: ten time signatures, then its drum patterns. */
export const PATTERNS = ['1/4', '2/4', '3/4', '4/4', '5/4', '3/8', '6/8', '7/8', '9/8', '12/8', 'Funk Shuffle 1', 'Funk Shuffle 2', 'Hip Hop 1', 'Hip Hop 2', 'Hip Hop 3', 'Hip Hop 4', '16 Shuffle 1', '16 Shuffle 2', '16 Shuffle 3', 'Funky Beat 1', 'Funky Beat 2', 'Funky Beat 3', 'Funk 1', 'Funk 2', 'Funk 3', 'Jazz Funk', '16 Beat 1', '16 Beat 2', '16 Beat 3', '16 Beat 4', 'Ride Beat 4', 'Rim Beat', 'Roll Beat', 'Light Ride 1', 'Dixie Rock', 'Surdo Samba', 'Latin Groove', 'Light Samba', 'Songo', 'Samba', 'Merenge', 'Funky Beat 4', '16 Beat 5', 'Disco 1', 'Disco 2', 'Techno 1', 'Techno 2', 'Techno 3', 'Heavy Techno', 'Ballad 1', 'Ballad 2', 'Ballad 3', 'Ballad 4', 'Ballad 5', 'Light Ride 2', 'Electro Pop 1', 'Electro Pop 2', '16 Shuffle 4', 'Slow Jam', 'Triplet50sBallad', 'TripletR&BBallad', '8 Beat 1', '8 Beat 2', 'Smooth Beat', 'Pop 1', 'Pop 2', 'Ride Beat 1', 'Ride Beat 2', 'Ride Beat 3', 'Slip Beat', 'Jazz Rock', '8 Beat 3', 'Rock Beat 1', 'Rock Beat 2', 'Rock Beat 3', 'Rock Beat 4', 'Blues/Rock', 'Heavy Beat', 'Hard Rock', 'Surf Rock', 'R&B', 'Motown 1', '8th Fast Shuffle', 'Motown 2', 'Country 2 Beat', 'Triplet Rock 1', 'Triplet Rock 2', 'Bembe', 'Rock Shuffle 1', 'Rock Shuffle 2', 'Boogie', 'Triplet 1', 'Triplet 2', 'Reggae', 'Gospel Ballad', 'Waltz', 'H.H. Swing', 'Ride Swing', 'Fast 4 Beat', 'Afro Cuban', 'Jazz Waltz 1', 'Jazz Waltz 2', '5/4 Swing', 'H.H. Bossa Nova', 'Ride Bossa Nova', 'Beguine', 'Mambo', 'Cha Cha', 'Tango', 'Habanera'];
/** The middle frequencies of the MP6's equalizer, stored as 55 and up. */
export const MID_HZ = [355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1120, 1250, 1400, 1600, 1800, 2000, 2240, 2500];
export const STRETCH = ['Off', 'On', 'Piano', 'On, wide', 'Piano, wide'];
export const TEMPERAMENTS = ['Equal', 'Pure major', 'Pure minor', 'Pythagorean', 'Meantone', 'Werckmeister', 'Kirnberger', 'User'];
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** As the unit counts: 60 is C3. */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;

// ------------------------------------------------------------------ the bytes
export const SETUP = 432, SOUND = 52, SETUP6 = 528, SOUND6 = 76, setupSize = (kind) => (kind === 'mp6' ? SETUP6 : SETUP), soundSize = (kind) => (kind === 'mp6' ? SOUND6 : SOUND), NAME_AT = 2, NAME_LENGTH = 14, ZONES = 4;
/** First byte of zone z: its internal and its external section, and of the settings both sections have. */
export const INT = (z, kind) => 84 + (kind === 'mp6' ? 67 : 43) * z, EXT = (z, kind) => (kind === 'mp6' ? 352 : 256) + 44 * z, BOTH = { int: 6, ext: 9 };
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(NAME_AT, NAME_AT + NAME_LENGTH))).replace(/[^ -~]/g, ' ').trimEnd();
export function putName(d, name) { const s = String(name ?? '').replace(/[^ -~]/g, ' ').slice(0, NAME_LENGTH).padEnd(NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) d[NAME_AT + i] = s.charCodeAt(i); return d; }

const both = (volume) => [0, 0, 127, 0, 64, 10, 0, 0, 64, 0, 1, 1, 1, 1, 1, 1, volume, 64, 40, 40, 2, 127, 64, 64, 64, 64, 64, 64, 64, 64, 64, 100, 127, 127];
/** Our own start: zone 1 plays the first piano with a hall, the others are off. */
export function initSetup(kind) {
  const five = isFive(kind), d = new Uint8Array(setupSize(kind)); putName(d, 'Init'); d[1] = 120; d.fill(1, 17, 21); d.fill(1, 21, 25); d[25] = 1; d.fill(64, 30, 34); d.set([0, 64, 0, 64], 34);
  for (let z = 0; z < ZONES; z++) d.set([10, 70, 76, 77], 38 + 4 * z);
  d.set([66, 11, 0, 64], 54); d.fill(64, 63, 75); d[75] = 127; d.fill(127, 76, 84); if (five) d.set([127, 1], 76);
  for (let z = 0; z < ZONES; z++) {
    d.set([0, five ? 4 : 0, 0, ...(five ? [127, 5, 5] : [1, 127, 127]), ...both(100), ...(five ? [0, 64, 5] : [127, 127, 127])], INT(z, kind));
    if (kind === 'mp6') { d.set([0, 100, 40, 64, 64, 127, 127, 127, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 40], INT(z, kind) + 48); } // amp simulator off, three drawbars
    d.set([z, 0, 0, 0, 1, 1, 1, 1, 1, ...both(100), 1], EXT(z, kind));
  }
  if (kind === 'mp6') d.set([10, 3, 0], 78); // the metronome
  d[INT(0) + BOTH.int] = 1; return d;
}
export function initSound(kind = 'mp5') { const n = soundSize(kind), d = new Uint8Array(n); d.set([2, 0, 64, 10, 70, 76, 77, 127]); d.set(initSetup(kind).slice(INT(0), INT(1, kind)), 8); d[n - 1] = 127; return d; }

// ------------------------------------------------------------------ messages
//   F0 40 ch 20 00 mm <432> F7       the setup that plays; mm: 0D MP4, 0E MP5; the MP6 has 0E with 528 bytes
//   F0 40 ch 21 00 mm <all> F7       all setups (MP4 64, MP5 256) or all 256 sounds of the MP5
//   F0 40 ch 22|23 00 0E 01 <length: 4 bytes of 7 bits> F7, 02 <up to 120 bytes> F7 ..., 7B F7      the same in parts (MP5, Dump Mode Divide)
export const MAKER = 0x40, MODEL = { mp4: 0x0d, mp5: 0x0e, mp6: 0x0e, mp8: 0x0e, mp8ii: 0x0e }, COUNT = { mp4: 64, mp5: 256, mp6: 256, mp8: 256, mp8ii: 256 };
const PART = 120;
const ONE6 = SETUP6 + 7;
/** The MP5 family and the MP6 share a model number: the length tells whose setup it is. The MP6 has the single setup only. */
export const isOwn = (kind, raw) => raw?.[0] === 0xf0 && raw[1] === MAKER && raw[2] < 16 && raw[3] >= 0x20 && raw[3] <= 0x23 && raw[4] === 0 && raw[5] === MODEL[kind] && (kind === 'mp6') === (raw[3] === 0x20 && raw.length === ONE6);
export const buildSetup = (kind, d, ch = 0) => [0xf0, MAKER, ch, 0x20, 0, MODEL[kind], ...d, 0xf7];
/** All sounds or all setups. The MP5 takes them in parts, the MP4 only as one message. */
export function buildAll(kind, list, ch = 0) {
  const data = list.flatMap((d) => Array.from(d)), head = (f) => [0xf0, MAKER, ch, f, 0, MODEL[kind]]; if (kind === 'mp4') return [[...head(0x21), ...data, 0xf7]];
  const n = data.length, out = [[...head(0x23), 1, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127, 0xf7]];
  for (let i = 0; i < n; i += PART) out.push([...head(0x23), 2, ...data.slice(i, i + PART), 0xf7]); return [...out, [...head(0x23), 0x7b, 0xf7]];
}
const LENGTHS = (kind) => (kind === 'mp6' ? { [SETUP6]: 'setup' } : { [SETUP]: 'setup', [COUNT[kind] * SETUP]: 'setups', ...(isFive(kind) ? { [256 * SOUND]: 'sounds' } : {}) });
/** {what: 'setup' | 'setups' | 'sounds', list: [bytes ...]} of a whole dump, else null. */
function whole(kind, one, data) {
  const what = LENGTHS(kind)[data.length]; if (!what || one !== (what === 'setup') || data.some((x) => x > 127)) return null; const size = what === 'sounds' ? SOUND : setupSize(kind);
  if (what === 'sounds' ? data[0] !== 2 : data[0] > (kind === 'mp6' ? 2 : 1)) return null; return { what, list: Array.from({ length: data.length / size }, (_, i) => data.slice(i * size, (i + 1) * size)) };
}
/** Puts the parts together: take(raw) gives a whole dump when its last byte is in, 'part' for a part, null for anything else. */
export function collector(kind) {
  let parts = null, want = 0, one = false;
  return (raw) => {
    if (!isOwn(kind, raw)) return null; const f = raw[3]; if (f < 0x22) return whole(kind, f === 0x20, Uint8Array.from(raw.slice(6, -1)));
    if (raw[6] === 1 && raw.length === 12) { parts = []; one = f === 0x22; want = raw.slice(7, 11).reduce((a, x) => a * 128 + x, 0); return 'part'; }
    if (raw[6] === 2 && parts) { for (let i = 7; i < raw.length - 1; i++) parts.push(raw[i]); return 'part'; }
    if (raw[6] === 0x7b && parts) { const data = Uint8Array.from(parts); parts = null; return data.length === want ? whole(kind, one, data) : null; } return null;
  };
}
export const dumpsOf = (kind, msgs) => { const take = collector(kind); return msgs.map((m) => take(m)).filter((x) => x && x !== 'part'); };
