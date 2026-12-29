// Roland GR-20 guitar synthesizer: its three kinds of data and the SysEx messages that carry them. Read from its OS 2.00 and checked by
// running it: docs/devices/roland-gr20.md, tests/roland-gr20-emu.test.js.
//
//   F0 41 10 00 72 12 aa bb cc dd <7-bit bytes> cs F7      DT1; RQ1 is the same with 11 and a size of four bytes. The device ID is always 10h.
//   00 00 00 00   system, 16 bytes
//   00 01 00 00   patch link: 11 banks (Bank Select MSB 0-10) of 128 programs, two bytes each: the patch that a Program Change selects
//   01 00 nn 00   user patch nn (0-98), 16 bytes: one of the 469 presets and what the panel changes on it
// The OS ignores a value out of its range, but it does not check a preset above 468 or a link above 567 (it then reads past its tables):
// legalPatch and legalLink keep both in range, and everything that is sent goes through them.

const upTo = (n) => Array.from({ length: n }, (_, i) => i), listOf = (names) => names.map((n, i) => [i, n]);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const DEVICE = 0x10, USERS = 99, PATCH_SIZE = 16, SYSTEM_SIZE = 16, PROGRAMS = 128, LINK_SIZE = 256, LINK_BANKS = 11, PAGE = 128;

/** The presets by bank, as the panel and the owner's manual number and name them. */
export const BANKS = [
  ['PIANO', [
    'Grand E.P', 'Rock Piano', 'Piano / Bass', '4-Hand Piano', 'Honky Tonk', 'Piano & Strings', 'Piano & Orchestra', 'Piano & Choir Oohs', 'Piano & Choir Aahs', 'West Coast', 'Ac.Piano', 'Hard Rhodes', 'Rhodes', 'Phaser Rhodes',
    'Touch Sense E.P', 'Soft Rhodes', 'Smooth Rhodes', 'Love E.P', 'E.P / Bass', 'Wide E.P', 'Crystal Piano 1', 'Crystal Piano 2', 'Fantasy Piano', 'Silky E.P Pad', 'Detuned E.P Pad', 'Chorus E.P Pad', 'E.P & Strings',
    'E.P & Choir', 'Great Rhodes', 'GR Ballad', 'Pulse E.P', 'Shattering', 'Dynamic Piano', 'Minor Mood', 'House']],
  ['ORGAN/KB', [
    'Rock Organ 1', 'Rock Organ 2', 'Rock Organ & Pedal Organ', 'Rock Organ & Wood Bass', 'Rock Organ & E.Bass', 'Purple Organ', 'Rock Organ 3', 'Jazz Organ 1', 'Jazz Organ 2', 'Jazz Organ & Pedal Organ',
    'Jazz Organ & Wood Bass', 'Jazz Organ & E.Bass', 'Jazz Organ 3', 'Jazz Organ 4', 'Gospel Organ', '60\'s Organ', 'Glide Organ', 'Cathedral', 'Church Choir', 'Rotary Choir Organ', '3 Tone Stack', 'Organ & Synth Strings',
    'Ice Organ', 'Clavi', 'Retro Clavi', 'Phase Clavi', 'JUNO Clavi', 'JUNO Keys', 'Harpsichord', 'Baroque Piano', 'Harpsichord & Strings', 'New Harpsichord', 'Accordion', 'Asian Trance', 'Bell', 'Twinkle', 'Milky Way',
    'D-50 Stack', 'Dream Bell', 'Drama Stack', 'Staccato Heaven', 'Heaven Choir', 'Hybrid Synth', 'Archimedes']],
  ['BASS/GTR', [
    'Wood Bass', 'Wood Pick Bass', 'Electric Bass', 'Phased Bass', 'Fretless Bass 1', 'Fretless Bass 2', 'Slap Bass', 'Touch Wah Slap Bass', 'FM Bass', 'FM Bass + Low', 'Flat Bass', 'Synth Bass', '2020 Bass', 'Soft Reso Bass',
    '101 Bass', 'TB-303', 'Acid TB', 'Wonder Bass', 'Res Bass 1', 'Res Bass 2', 'Heavy', 'System Bass', 'Love Parade Bass', 'Mix Bass', 'MG Reso Bass', 'Body Bass', 'In Sync', 'Throw up', 'Basstortion', 'Nylon Guitar',
    'Nylon Duet', 'Nylon & Strings', 'Nylon & Choir', 'Ac.Guitar', 'Ac.Guitar Oct', 'Ac.Guitar + Low', '12 Str Guitar', '12 Str & Synth Strings', '12 Str Heaven', 'Guitar & Pad', 'Feedback', 'Whammy', 'OD-Paradise',
    'Small Amp Dist Vib', 'Digital Rock Guitar', 'Orgguitar']],
  ['BRASS', [
    'Trumpet', 'Trumpet Split', 'Mute Trumpet', 'Trombone', 'Trombone Vib', 'Tuba', 'Horn', 'Flugelhorn', 'Tp Section', 'Brass Section', 'NewYork Brass', 'Brass & Sax 1', 'Brass & Sax 2', 'French Horns', '5th French Horns',
    'French Heaven', 'Pat Brass', 'Brassy Saws', 'Poly Brass 1', 'Synth Brass 1', 'Xpensive Synth Brass', 'Synth Brass 2', 'Synth Brass 3', 'Poly Brass 2', 'MG Brass', 'Fat Synth Brass', 'Breathy Brass', 'Lee Brass',
    'Soft D-50 Brass', 'Confident Lead', 'Bright Synth Brass', 'Brass It !', 'Synth Brass Chord', 'Wacky Brass']],
  ['WIND', [
    'Fat Tenor Sax', 'Bright Tenor Sax', 'Moody Sax', 'Alto Sax', 'Alto Sax Vib', 'Soprano Sax', 'Baritone Sax', 'Sax Ensemble', 'Sax Section & Baritone Sax', 'Brass Section & Baritone Sax', 'Sax Section Oct', 'Harmonica',
    'Blues Harp OD', 'Blues Harp Dist', 'Piccolo', 'Flute', 'Attack Flute', 'Piccolo & Glocken', 'Flute & Glocken', 'Piccolo & Flute', 'Flute & Clarinet', 'Growl Flute', 'Synth Flutes', 'Playback Flute', 'Clarinet',
    'Clarinet Duet', 'Oboe', 'Bassoon', 'Oboe & Bassoon', 'Wind Ensemble Cresc.', 'Wind Ensemble']],
  ['STRINGS/ORCH', [
    'Strings', 'Hybrid Strings', 'Dolce Strings', 'Strings & Horns 1', 'Warm Strings', 'Tremolo Strings', 'Strings Oct', 'Strings & Timpani', 'Nashville Strings', 'Good Old Strings Pad', 'Silicon Strings', 'Lo-Bows',
    'Marcato Strings', 'Pizzicato', 'Violin Vib', 'Violin', 'Cello', 'Cello Vib', 'Synth Cello', 'Gang Strings', 'Retro Synth Strings', 'Retro Synth Strings Oct', 'Playback Strings 1', 'Playback Strings 2', 'Moving Strings',
    'Clustered', 'Farewell', 'Wind & Strings', 'Orchestra & Choir', 'Ending Scene', 'Strings & Warm Brass', 'Strings & Bright Brass', 'Strings & Horns 2', 'Synth Brass & Strings']],
  ['SYNTH/LEAD', [
    'Guitar Attack Soft Lead', 'Digi Lead', 'Attack Digi Lead', 'Creamer', 'GR-300 Saw 1', 'Brass Lead', 'Simple Synth Lead', 'Loud Synth Lead', 'Synth Pad & Saws', 'Heavy Saws Lead', 'Saw & Square Lead', 'Poly Pulse',
    'Daft Lead', 'Razor Lead', 'Blister Lead', 'Sharp Attack Lead', 'Square Lead 1', 'Square Lead 2', 'Square Lead 3', 'Reso Lead 1', 'Square Lead 4', 'Basic', 'OB Lead', 'Sine Lead', '70\'s Lead', 'SH-2000', 'Simple Soft Lead',
    'Soft Lead 1', 'Soft Lead 2', 'Reso Lead 2', 'Reso Lead 3', 'Saw Lead 1', 'Saw Lead 2', 'Bright Saw Lead', 'Bright Moving Lead', 'Saw Lead Vib', 'Qwak Lead', 'Flanger Ana Lead', 'Porta Wah', 'Wet Reso Lead', 'GR-300 Saw 2',
    'The Machine', 'Big BPF', 'Haze Lead', 'Vocoder', 'Sweep Reso Lead', 'Heavy Boost Lead', 'Morph', 'Sweep Lead', 'Sync Sweep', 'Vibro Sweep', 'Rotary Lead', 'Step Saws', 'Touch Filter', 'Trade Mark Lead', 'Retro Synth',
    'No Bob No Hope', 'House Of Phase', 'Attack Organ Lead', 'Minor Incid.', 'Heavy Oct Lead', 'Mental Chord', 'House Chord 1', 'House Chord 2', 'Flack', 'Waves', 'Enterprise', 'Chasing VOC', 'Key In Sync', 'Gated',
    'Delay Gate', 'Acid Shuffle', 'Didgeridoo Dance', 'Phobia', 'Deep', 'Atmosphere', 'Big Pipe Noise', 'Sequencer', 'Poly Key', 'Sandy Synth Attack', 'Detune Synth Attack', 'For Synth Arpeggio', 'Reso Synth Attack', 'Trancy',
    'Fat Ana Lead 1', 'Fat Ana Lead 2', 'Wire Key', 'Pulse Key', 'Belly Keys', 'Velo Sense', 'Sugar Key', 'Phobo Tron', 'Sentimental']],
  ['VOICE/PAD', [
    'Jazz Doos', 'Jazz Scat Bop', 'Jazz Scat Doos & Bop', 'Male Aahs', 'Choir Aahs Soft', 'Choir Aahs', 'Female Aahs', 'Choir Oohs', 'Pop Chorus', 'Pop Voice', 'Arpeggio Choir', 'Melancholia', 'Spaced Voxx', 'Voice Pad 909',
    'Choir & Sweep', 'Wide Vox', 'Choir & Pad 1', 'Choir & Pad 2', 'Chorus Vox Pad', 'Heavenly Pad', 'S&H Layer', 'Wide Pad', 'Lost On Mars', 'Miaow Pad', 'JUNO Polaris', 'Darkshine 1', 'Darkshine 2', 'Digi Saw Pad',
    'Analog Drama 1', 'Saws Sweep 1', 'Saws Sweep 2', 'Xpensive Synth Pad', 'Wall of Sand', 'Super Bright Pad 1', 'Super Bright Pad 2', 'Pivotal Pad', 'Pulsify', 'Vintage Orchestra', 'Cosmos Pad', 'Analog Drama 2',
    'Soft Pad Oct', 'Soft Pad', 'Pad / Bass', 'Silky Way', 'JP-8 Haunting', 'Shifted Glass', 'Glass Voices', '2.2 Warm Dream', 'Moving Fine Wine', '2.2 Bright Dream', 'Wine Pad', 'Glassy Pad', 'Darkshine 3', 'Soundtrack Seal',
    'Warm Pad', 'Changes']],
  ['ETHNIC', [
    'Sitar', 'Sitar & Morocco Phrase', 'Sitar+Tampura', 'Sitar & Drone', 'E.Sitar', 'Sitar & Tabla', 'Sitar & Tabla Phrase', 'Sitar Pad', 'Banjo', '5str Banjo', 'Fiddle', 'Flat Mandolin', 'Flat Mandolin Tremolo',
    'Guitar & Morocco Phrase', 'Koto', 'Koto Heaven', 'Shamisen', 'Shamisen Ensemble', 'Synth Shamisen', 'Sanshin', 'Sanshin Soft', 'Kayakeum', 'Erhu', 'Erhu Vib Soft', 'Erhu Vib Hard', 'Erhu & China Phrase', 'Ocarina',
    'Didgeridoo & Ocarina', 'India Flute', 'Andes', 'Pan Pipes', 'Pan Pipes Soft', 'Zampona Soft', 'Zampona Hard', 'Shakuhachi', 'Shakuhachi & Drum Phrase', 'Katmandu', 'Legato Bamboo', 'Culture Flute', 'Peru Lead', 'Mizmar',
    'Mizmar Pad', 'Shanai', 'Dazin Shanai', 'Gamelan Breathy', 'Vox & Sitar & Tabla']],
  ['RHYTHM/PERC', [
    'Vibraphone', 'Glockenspiel', 'Xylophone', 'Marimba', 'Steel Drum', 'Timpani', 'Impact', 'Orchestra Hit', 'Philly Hit', 'Kalimba', 'Agogo Bell', 'Jublag', 'Gamelan Set', 'Kajar', 'Asian Gong', 'Finger Bell', 'Balaphone',
    'Angklung', 'Dragon', 'Vox Set', 'Vox & Perc. Kit', 'Drum & Perc. Kit', 'Drum Kit', 'Machine & Perc. Kit', 'Machine Kit', 'Guiro & Cowbell Pattern', 'Latin Perc. Set', 'Conga Pattern', 'Tabla & Conga Set',
    'Perc. & Morocco Phrase', 'Bell & Morocco Phrase', 'Vox & China Phrase', 'Cuica & Drum Phrase', 'Cuica & Samba Phrase', 'Steel Drum & Samba Phrase', 'Brass & Samba Phrase', 'Tambourine & Tabla Phrase',
    'Synth Pulse & Tabla Phrase', 'Drum Kit Pattern 1', 'Drum Kit Pattern 2', 'Playmate', 'Delay Voice', 'Tribal Drums', 'Street Noise', 'FX Tom Hit', 'Perc. Heaven', 'Analog Snare', '5th Gong', 'Back Noise', 'Oxygen']],
];
export const PRESETS = BANKS.reduce((s, [, l]) => s + l.length, 0);
/** The number of the first preset of each bank. */
export const STARTS = BANKS.map((_, i) => BANKS.slice(0, i).reduce((s, [, l]) => s + l.length, 0));
const NAMES = BANKS.flatMap(([, l]) => l);
export const bankOf = (n) => { let b = 0; while (b < BANKS.length - 1 && n >= STARTS[b + 1]) b++; return b; };
export const presetName = (n) => NAMES[n] ?? `Preset ${n}`;
/** "PIANO 1", "USER 99": the bank and number as on the panel. n: 0-468 presets, 469-567 user patches. */
export const placeLabel = (n) => (n >= PRESETS ? `USER ${n - PRESETS + 1}` : `${BANKS[bankOf(n)][0]} ${n - STARTS[bankOf(n)] + 1}`);

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x41, DEVICE, 0x00, 0x72];
const address = (at) => [(at >> 21) & 127, (at >> 14) & 127, (at >> 7) & 127, at & 127];
const build = (cmd, at, rest) => { const body = [...address(at), ...rest]; return [...HEAD, cmd, ...body, (128 - (body.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7]; };
export const dt1 = (at, data) => build(0x12, at, Array.from(data));
export const rq1 = (at, size) => build(0x11, at, address(size));
/** Addresses as plain numbers (four 7-bit digits). */
export const AT = { system: 0, link: 1 << 14, patch: 1 << 21 };
export const patchAt = (n) => AT.patch + (n << 7);
export const linkAt = (bank, page) => AT.link + ((2 * bank + page) << 7);
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0x00 && raw[4] === 0x72;
export const isRequest = (raw) => isOwn(raw) && raw[5] === 0x11;
/** {at, data} of a whole DT1 of this unit, else null. */
export function parse(raw) {
  const n = raw?.length ?? 0; if (n < 13 || !isOwn(raw) || raw[5] !== 0x12 || raw[n - 1] !== 0xf7) return null;
  let sum = 0; for (let i = 6; i < n - 1; i++) { if (raw[i] > 127) return null; sum += raw[i]; } if (sum & 127) return null;
  return { at: (raw[6] << 21) | (raw[7] << 14) | (raw[8] << 7) | raw[9], data: Uint8Array.from(Array.from(raw).slice(10, n - 2)) };
}
export const patchMessages = (d, n) => [dt1(patchAt(n), legalPatch(d))];
export const systemMessages = (d) => [dt1(AT.system, legalSystem(d))];
/** A bank of the patch link goes as two messages, as the unit sends it. */
export const linkMessages = (d, bank) => { const c = legalLink(d); return [0, 1].map((p) => dt1(linkAt(bank, p), c.slice(p * PAGE, (p + 1) * PAGE))); };

/** What a list of messages holds: whole patches, the system, whole banks of the patch link; `rest` counts the messages that are none of them. */
export function collect(msgs) {
  const c = { patches: new Map(), links: new Map(), system: null, rest: 0 }, half = new Map();
  for (const raw of msgs || []) {
    const m = parse(raw); if (!m) { c.rest++; continue; } const { at, data } = m;
    if (at === AT.system && data.length === SYSTEM_SIZE) c.system = legalSystem(data);
    else if (at >= AT.patch && at < patchAt(USERS) && !(at & 127) && data.length === PATCH_SIZE) c.patches.set((at - AT.patch) >> 7, legalPatch(data));
    else if (at >= AT.link && at < linkAt(LINK_BANKS, 0) && !(at & 127) && data.length === PAGE) half.set((at - AT.link) >> 7, data);
    else c.rest++;
  }
  for (const b of upTo(LINK_BANKS)) { const [lo, hi] = [half.get(2 * b), half.get(2 * b + 1)]; if (lo && hi) c.links.set(b, legalLink([...lo, ...hi])); else c.rest += (lo ? 1 : 0) + (hi ? 1 : 0); }
  return c;
}

// ------------------------------------------------------------------ parameters
const byte = (offset, min, max, more) => ({ offset, min, max, ...more }), choice = (offset, names) => ({ offset, options: listOf(names) });
const G = { sound: 'Sound', tone: 'Tone', fx: 'Effects', play: 'Playing and pedals' };
export const PATCH_LAYOUT = Object.values(G);
const read = (d, o = 0) => ((d[o] & 127) << 7) | (d[o + 1] & 127), write = (d, o, v) => { d[o] = v >> 7; d[o + 1] = v & 127; };
export const presetOf = (d) => Math.min(PRESETS - 1, read(d));
export const setPreset = (d, n) => { write(d, 0, clamp(n, 0, PRESETS - 1)); return d; };
export const nameOf = (d) => presetName(presetOf(d));
const presetList = (b) => BANKS[b][1].map((n, i) => [STARTS[b] + i, `${i + 1} ${n}`]);
const LISTS = BANKS.map((_, b) => presetList(b));
const offset50 = (v) => (v === 50 ? '50 (as the preset)' : String(v));
const around = (offset, key, label, group, help) => ({ key, label, group, ...byte(offset, 0, 99, { format: offset50 }), help });
const SPEED = ['slowest', 'slow', 'fast', 'fastest'], octave = ['slow', 'medium', 'fast', 'fastest'];
const slide = (sign, word) => ['1 semitone', '2 semitones', 'Fourth', 'Fifth', ...octave.map((s) => `Octave, ${s}`)].map((t, i) => `${sign}${i + 1}  ${t} ${word}`);
/** The values in the order of the OS: D8 to D1, U1 to U8, V1 to V4. */
export const GLIDES = [...slide('D', 'down').reverse(), ...slide('U', 'up'), ...SPEED.map((s, i) => `V${i + 1}  Vibrato, ${s}`)];
export const EXP = ['VO  Volume', 'FL  Filter', 'B1  Bend up a fourth', 'B2  Bend up a fifth', 'B3  Bend up an octave', 'B4  Bend down a semitone', 'B5  Bend down a whole tone', 'B6  Bend down an octave', 'EF  Effect depth'];
export const FEELS = ['1', '2', '3', '4', 'ND  No dynamics', 'ST  Strumming'];
export const HOLDS = ['H1  All notes, a new note replaces its string', 'H2  Held notes only', 'H3  Held notes, others play without hold', 'H4  As a piano pedal'];
export const PATCH_PARAMS = [
  { key: 'bank', label: 'Bank', group: G.sound, offset: 0, options: BANKS.map(([n], i) => [i, n]), get: (d) => bankOf(presetOf(d)), set: (d, b) => { const n = presetOf(d), was = bankOf(n); if (was !== b) setPreset(d, STARTS[b] + Math.min(n - STARTS[was], BANKS[b][1].length - 1)); }, relayout: true },
  { key: 'preset', label: 'Preset', group: G.sound, offset: 0, options: LISTS.flat(), get: presetOf, set: setPreset, control: 'list', dynamic: (d) => ({ options: LISTS[bankOf(presetOf(d))] }) },
  { key: 'level', label: 'Level', group: G.sound, ...byte(6, 0, 99), control: 'fader' },
  { key: 'transpose', label: 'Transpose', group: G.sound, ...choice(9, ['-2 octaves', '-1 octave', '0', '+1 octave', '+2 octaves']) },
  around(2, 'attack', 'Attack', G.tone, 'Higher is a slower attack'),
  { ...around(3, 'release', 'Release', G.tone, '0: the sound follows the level of the string'), format: (v) => (v ? offset50(v) : 'E FLW (string level)') },
  around(7, 'frequency', 'Filter frequency', G.tone), around(8, 'resonance', 'Filter resonance', G.tone),
  around(4, 'chorus', 'Chorus', G.fx), { key: 'reverb', label: 'Reverb', group: G.fx, ...byte(5, 0, 99) },
  { key: 'delay', label: 'Delay', group: G.fx, ...byte(14, 0, 99), help: 'Sounds with Reverb at 0. Presets with their own delay use both' },
  { key: 'feel', label: 'Play feel', group: G.play, ...choice(10, FEELS), help: 'How picking strength changes the volume' },
  { key: 'expression', label: 'Expression pedal', group: G.play, ...choice(11, EXP), control: 'list' },
  { key: 'hold', label: 'Hold pedal', group: G.play, ...choice(12, HOLDS), control: 'list' },
  { key: 'glide', label: 'Glide pedal', group: G.play, ...choice(13, GLIDES), control: 'list' },
];
const S = { gk: 'GK sensitivity', play: 'Instrument and output', midi: 'MIDI' };
export const SYSTEM_LAYOUT = Object.values(S);
export const SYSTEM_PARAMS = [
  ...upTo(6).map((i) => ({ key: `sens${i + 1}`, label: `String ${i + 1}`, group: S.gk, ...byte(i, 0, 8, { format: (v) => String(v + 1) }) })),
  { key: 'instrument', label: 'Instrument', group: S.play, ...choice(12, ['GT  Guitar', 'BG  Bass guitar']), help: 'Not in the MIDI manual: OS 2.00 keeps the panel setting here' },
  { key: 'output', label: 'Output', group: S.play, ...choice(6, ['LN  Line', 'GA  Guitar amp']) },
  { key: 'tune', label: 'Master tune', group: S.play, ...byte(10, 0, 127, { format: (v) => `${(427.4 + v / 5).toFixed(1)} Hz` }) },
  { key: 'switch', label: 'HOLD and GLIDE pedals', group: S.play, ...choice(7, ['1  Hold and glide', '2  Patch down and up']) },
  { key: 'channel', label: 'MIDI channel', group: S.midi, ...choice(8, upTo(11).map((i) => String(i + 1))), help: 'Mono mode uses this channel and the five after it' },
  { key: 'mode', label: 'Mode', group: S.midi, ...choice(9, ['MN  Mono', 'PL  Poly']) },
];

const RANGES = {
  patch: [null, null, 99, 99, 99, 99, 99, 99, 99, 4, 5, 8, 3, 19, 99, 0], patchStart: [0, 0, 50, 50, 50, 50, 50, 50, 50, 2, 1, 0, 0, 13, 0, 0],
  system: [8, 8, 8, 8, 8, 8, 1, 1, 10, 1, 127, null, 1, 0, 0, 0], systemStart: [4, 4, 4, 4, 4, 4, 0, 0, 0, 0, 63, 7, 0, 0, 0, 0],
};
const legal = (d, tops, start) => Uint8Array.from(tops, (top, i) => (top === null ? start[i] : clamp(d?.[i] ?? start[i], 0, top)));
export const legalPatch = (d) => setPreset(legal(d, RANGES.patch, RANGES.patchStart), read(d ?? [0, 0]));
export const legalSystem = (d) => legal(d, RANGES.system, RANGES.systemStart);
export const initPatch = () => Uint8Array.from(RANGES.patchStart);
export const initSystem = () => Uint8Array.from(RANGES.systemStart);

// ------------------------------------------------------------------ the patch link: 128 programs of a bank
export const LAST = PRESETS + USERS - 1;
export const linkBankName = (b) => (b ? BANKS[b - 1][0] : 'USER');
export const legalLink = (d) => { const c = new Uint8Array(LINK_SIZE); for (const i of upTo(PROGRAMS)) write(c, 2 * i, Math.min(LAST, read([d?.[2 * i] ?? 0, d?.[2 * i + 1] ?? 0]))); return c; };
export const linked = (d, program) => Math.min(LAST, read(d, 2 * program));
/** Each program selects the patch of its bank with the same number; the first patch answers the programs after the last one, as the unit has it at first. */
export function plainLink(b) { const n = b ? BANKS[b - 1][1].length : USERS, from = b ? STARTS[b - 1] : PRESETS, c = new Uint8Array(LINK_SIZE); for (const i of upTo(PROGRAMS)) write(c, 2 * i, from + (i < n ? i : 0)); return c; }
const FIXED = upTo(PRESETS).map((n) => [n, `${placeLabel(n)} ${NAMES[n]}`]);
const places = (names) => [...upTo(USERS).map((i) => [PRESETS + i, `USER ${i + 1} ${names?.get?.(`0:${i}`) ?? ''}`.trimEnd()]), ...FIXED];
let lastNames = { names: undefined, stamp: '', list: places() };
/** The list is built once for the names known: 128 programs show it. */
function placesFor(names) { const stamp = names?.size ? upTo(USERS).map((i) => names.get(`0:${i}`) ?? '').join('|') : ''; if (stamp !== lastNames.stamp) lastNames = { stamp, list: places(names) }; return lastNames.list; }
export const LINK_SECTIONS = upTo(8).map((i) => ({ key: `p${i}`, label: `Programs ${16 * i + 1} to ${16 * i + 16}` }));
export const LINK_PARAMS = upTo(PROGRAMS).map((i) => ({
  key: `program${i + 1}`, label: `Program ${i + 1}`, section: `p${i >> 4}`, group: `Programs ${(i & ~7) + 1} to ${(i & ~7) + 8}`, offset: 2 * i, options: places(), control: 'list',
  get: (d) => linked(d, i), set: (d, v) => write(d, 2 * i, v), dynamic: (_d, ctx) => ({ options: placesFor(ctx?.names?.patch) }),
}));
