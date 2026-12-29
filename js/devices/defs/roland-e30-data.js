// Roland E-30 Intelligent Synthesizer (1989): lists, messages and settings of a User Program, from its owner's manual, p. 65-67 and 96-111
// (docs/devices/roland-e30.md). Model 33H. The unit counts memory in whole bytes and sends each as two: its low four bits, then its high four.
import { dt1, rq1, parseDt1, addrToInt, intToAddr } from '../../core/midi/roland.js';

export const MODEL = [0x33], DEV = 0x10, SIZE = 80, COUNT = 48, PACK = 128, BLOCK = 0x2000;
const USER = addrToInt([0, 0x61, 0x7f]), BLOCKS = [1, 2, 3, 4, 5, 6, 7].map((a) => addrToInt([a, 0x40, 0]));
export const BLOCK_NAMES = ['Song 1', 'Song 2', 'Song 3', 'Style card bank 1', 'Style card bank 2', 'Style card bank 3', 'Style card bank 4'];

const list = (s) => s.split('|');
export const TONES = list('Piano|Elec Piano 1|Elec Piano 2|Elec Piano 3|Elec Piano 4|Honky Tonk|Harpsi|Clavi|Elec Organ 1|Elec Organ 2|Elec Organ 3|Elec Organ 4|Elec Organ 5|Elec Organ 6|Elec Organ 7|Synth Organ|'
  + 'Pipe Organ 1|Pipe Organ 2|Pipe Organ 3|Pipe Organ 4|Organ Voice|Choir|Vocal Piano|Accordion|Trumpet 1|Trumpet 2|Trombone 1|Trombone 2|Saxophone 1|Saxophone 2|French Horn|Brass Sect|'
  + 'Brass 1|Brass 2|Brass 3|Brass 4|Brass 5|Brass 6|Brass 5th|Brass Piano|Clarinet 1|Clarinet 2|Flute 1|Flute 2|Piccolo|Recorder|Oboe|Bassoon|Shakuhachi|Breathpipe|Calliope|Bottleblow|Panpipes|Whistle 1|Whistle 2|Harmonica|'
  + 'Strings 1|Strings 2|Strings 3|Slow Strings|Violin 1|Violin 2|Cello 1|Cello 2|Orche Hit 1|Pizzicato|Harp|Celesta|Str Voice 1|Str Voice 2|Str Brass|Str Piano|Guitar 1|Guitar 2|Jazz Guitar 1|Jazz Guitar 2|Elec Guitar|Sitar|Nylon Vox 1|Nylon Vox 2|'
  + 'Acou Bass 1|Acou Bass 2|Fretless|Slap Bass 1|Slap Bass 2|Contrabass|Synth Bass 1|Synth Bass 2|Vibe 1|Vibe 2|Marimba|Xylophone|Glock|Tube Bell|Wind Bell|Synth Mallet|Space Choir|Soundtrack|Jungle Tune|Water Bells|Bird Tweet|Telephone|One Note Jam|Fun Balls|'
  + 'Lead 1|Lead 2|Lead 3|Lead 4|Lead 5|Square Wave|Doctor Solo|Schooldaze|Polysynth 1|Polysynth 2|Fantasy|Heaven|Warm Bell|Digi Breath|Atmosphere 1|Atmosphere 2|Timpani|Melodic Tom|Deep Snare|Elec Perc|Taiko|Taiko Rim|Castenets|Triangle');
export const place = (n) => `${(n >> 3) + 1}${(n & 7) + 1}`;
export const tonePlace = (n) => `${n < 64 ? 'A' : 'B'}${place(n & 63)}`;
const STYLE_NAMES = { 1: 'ROCK 1|ROCK 2|DISCO 1|DISCO 2|FUNK 1|FUNK 2|BALLAD|S. ROCK', 2: '8 BEAT 1|8 BEAT 2|16 BEAT 1|16 BEAT 2|REGGAE|BOOGIE|ROCK|DIXIE', 3: 'SWING|B. BAND|SHUFF.|COUNTRY|WALTZ 1|WALTZ 2|POLKA|MARCH', 4: 'BAROQ.|BOSSAN|RHUMBA|CHACHA|SALSA|TANGO|SAMBA|FUSION', C: 'Card 1|Card 2|Card 3|Card 4|Card 5|Card 6|Card 7|Card 8', E: 'Swing 2|8BEAT 3|16BEAT 3|DISCO 3|WALTZ 4|2BEAT|LATIN B|SLROCK 2' };
/** [the byte of a program, text]: bank in bits 5-3, number in bits 2-0. */
export const STYLES = [['1', 0], ['2', 1], ['3', 2], ['4', 3], ['C', 4], ['E', 6]].flatMap(([k, b]) => list(STYLE_NAMES[k]).map((n, i) => [b * 8 + i, `${k}${i + 1} ${n}`]));
export const styleName = (v) => STYLES.find(([x]) => x === v)?.[1].slice(3) ?? '?';
/** The program change of a style on the Style Program Change channel. */
export const styleChange = (v, variation) => (v >> 3) * 16 + (v & 7) + (variation ? 8 : 0);
export const EFFECTS = Object.entries({ 76: 'Laughing', 77: 'Screaming', 78: 'Punch', 79: 'Heartbeat', 80: 'Footsteps 1', 81: 'Footsteps 2', 82: 'Applause', 83: 'Creaking', 84: 'Door', 85: 'Scratch', 86: 'Windchime', 87: 'Engine', 88: 'Car Skid', 89: 'Car Pass', 91: 'Siren', 92: 'Train', 93: 'Jet', 94: 'Helicopter', 95: 'Starship', 96: 'Pistol', 97: 'Machine Gun', 98: 'Laser Gun', 99: 'Explosion', 100: 'Dog', 102: 'Birds', 103: 'Rain', 104: 'Thunder', 105: 'Wind', 106: 'Waves', 107: 'Stream', 109: 'Storm', 110: 'War', 111: 'Thriller', 112: 'Wonderland' }).map(([n, t]) => [Number(n), t]);
export const REVERBS = ['Room 1', 'Room 2', 'Hall 1', 'Hall 2', 'Plate 1', 'Plate 2', 'Delay 1', 'Delay 2'];
export const FOOT = ['Sustain', 'Fill-in to original / variation', 'Break mute', 'Intro / Ending', 'Style start / stop', 'Fade out', 'Punch in', 'Arranger loop execute'];

// ------------------------------------------------------------------ messages
export const nibbles = (d) => Array.from(d).flatMap((b) => [b & 15, b >> 4]);
export const whole = (n) => Array.from({ length: n.length >> 1 }, (_, i) => (n[2 * i] & 15) | ((n[2 * i + 1] & 15) << 4));
export const askProgram = (n) => rq1(MODEL, DEV, intToAddr(USER + n * SIZE, 3), SIZE);
export const buildProgram = (n, d) => dt1(MODEL, DEV, intToAddr(USER + n * SIZE, 3), nibbles(d));
export const askBlock = (b) => rq1(MODEL, DEV, intToAddr(BLOCKS[b], 3), BLOCK);
export const buildBlock = (b, d) => Array.from({ length: Math.ceil(d.length / PACK) }, (_, i) => dt1(MODEL, DEV, intToAddr(BLOCKS[b] + i * PACK, 3), nibbles(d.slice(i * PACK, (i + 1) * PACK))));
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && (raw[4] === 0x11 || raw[4] === 0x12);
export const isRequest = (raw) => isOwn(raw) && raw[4] === 0x11;
/** { at, data } in whole bytes; `at` counts from the first User Program (area 'user') or from the start of a song or card bank (area 0-6). */
export function parse(raw) {
  if (!isOwn(raw) || raw[4] !== 0x12) return null;
  const m = parseDt1(raw, MODEL, 3); if (!m?.ok || !m.data.length || m.data.length % 2 || m.data.some((v) => v > 15)) return null;
  const a = addrToInt(m.addr), data = whole(m.data), b = BLOCKS.findIndex((s) => a >= s && a + data.length <= s + BLOCK);
  return b >= 0 ? { area: b, at: a - BLOCKS[b], data } : a >= USER && a + data.length <= USER + COUNT * SIZE ? { area: 'user', at: a - USER, data } : null;
}
/** All that dump messages hold: whole programs by number, and which bytes of the songs and card banks came. */
export function gather(msgs) {
  const user = new Map(), blocks = new Map();
  const bytes = new Map(); // an answer may cut the memory anywhere
  for (const raw of msgs) { const m = parse(raw); if (!m) continue; if (m.area === 'user') m.data.forEach((v, i) => bytes.set(m.at + i, v)); else { if (!blocks.has(m.area)) blocks.set(m.area, { got: 0, msgs: [] }); const b = blocks.get(m.area); b.got += m.data.length; b.msgs.push(raw); } }
  for (let n = 0; n < COUNT; n++) { const d = Array.from({ length: SIZE }, (_, i) => bytes.get(n * SIZE + i)); if (d.every((v) => v !== undefined)) user.set(n, Uint8Array.from(d)); }
  return { user, blocks };
}

// ------------------------------------------------------------------ the settings of a program
/** Parts: name, volume byte, tone byte, MIDI limits byte (low, high, shift), MIDI switch and channel byte, channel from the factory. */
export const PARTS = [
  { key: 'upper', name: 'Upper', vol: 0, tone: 9, keys: 0x1c, midi: 0x3f, ch: 3 }, { key: 'lower', name: 'Lower', vol: 1, tone: 0x0a, keys: 0x1f, midi: 0x40, ch: 2 }, { key: 'mbass', name: 'Manual Bass', vol: 3, tone: 0x0b, keys: 0x2e, midi: 0x45, ch: 1 },
  { key: 'acc1', name: 'Accomp 1', vol: 2, midi: 0x41, ch: 4 }, { key: 'acc2', name: 'Accomp 2', vol: 6, midi: 0x42, ch: 5 }, { key: 'acc3', name: 'Accomp 3', vol: 7, midi: 0x43, ch: 6 }, { key: 'abass', name: 'Accomp Bass', vol: 8, midi: 0x44, ch: 7 },
  { key: 'drums', name: 'Drums', vol: 4, keys: 0x31, midi: 0x46, ch: 9 }, { key: 'effect', name: 'Sound Effects', vol: 5, keys: 0x34, midi: 0x47, ch: 10 }, { key: 'rx', name: 'RX Only', keys: 0x37, midi: 0x48, ch: 8 }, { key: 'arr', name: 'Note to Arranger', keys: 0x3a, midi: 0x49, ch: 0, noShift: true }, { key: 'style', name: 'Style changes', midi: 0x4a, ch: 9 },
];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], keyName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`; // the MIDI pages of the unit: C0 (12) to C9 (120)
export const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const SW = [[0, 'Off'], [1, 'On']], signed = (v) => (v > 0 ? `+${v}` : String(v)), opts = (l) => l.map((n, i) => [i, n]);
const bit = (key, label, offset, shift, o) => ({ key, label, offset, shift, bits: 1, options: SW, control: 'switch', ...o });
const toneOptions = TONES.map((n, i) => [i, `${tonePlace(i)} ${n}`]), S = (section, group, ...l) => l.map((p) => ({ section, group, ...p }));

export const PARAMS = [
  ...S('main', 'Style', { key: 'style', label: 'Style', offset: 0x0c, options: STYLES }, bit('variation', 'Variation', 0x4f, 2), { key: 'tempo', label: 'Tempo', offset: 0x1b, min: 20, max: 250, unit: 'BPM', control: 'number' }, bit('syncStart', 'Sync start', 0x4f, 7), bit('syncStop', 'Sync stop', 0x4f, 6)),
  ...S('main', 'Arranger', bit('advanced', 'Advanced arranger', 0x4f, 3), bit('hold', 'Hold', 0x4f, 4), bit('chordInt', 'Chord intelligence', 0x4e, 0), bit('melodyInt', 'Melody intelligence', 0x4f, 1)),
  ...S('main', 'Reverb', bit('reverb', 'Reverb', 0x4f, 5), { key: 'reverbType', label: 'Reverb type', offset: 0x4d, shift: 3, bits: 3, options: opts(REVERBS) }),
  ...S('main', 'Sound effect pads', ...[0, 1, 2, 3].map((i) => ({ key: `pad${i + 1}`, label: `Pad ${'abcd'[i]}`, offset: 0x0d + i, options: EFFECTS })), bit('padSync', 'Style sync', 0x4e, 7, { help: 'On: the effects follow the tempo' })),
  ...S('main', 'Play', bit('transposeOn', 'Transposer', 0x4f, 0), { key: 'transpose', label: 'Transpose', offset: 0x4b, shift: 3, bits: 5, signed: true, min: -11, max: 11, format: signed, help: 'Semitones' },
    { key: 'bend', label: 'Pitch bend range', offset: 0x4b, shift: 0, bits: 3, options: [1, 2, 3, 4, 5, 6, 7, 12].map((n, i) => [i, `${n} semitone${n > 1 ? 's' : ''}`]) }, { key: 'foot', label: 'Foot switch', offset: 0x3e, shift: 4, bits: 3, options: opts(FOOT) }),
  ...S('main', 'Balance buttons', ...[['balance1', 'Accomp 1', 0], ['balance2', 'Accomp 2', 1], ['balance3', 'Accomp 3', 2], ['balanceB', 'Accomp Bass', 7], ['balanceM', 'Manual Bass', 6]].map(([k, l, s]) => bit(k, l, 0x4c, s))),
  ...S('main', 'MIDI', bit('programs', 'Style and tone changes', 0x4c, 5), bit('realTime', 'Clock, start and stop', 0x4d, 7), bit('volumes', 'Volume (CC 7)', 0x4d, 6), bit('thru', 'Soft thru', 0x4c, 3), bit('velocityOn', 'Receive velocity', 0x1a, 7), { key: 'velocity', label: 'Velocity value', offset: 0x1a, shift: 0, bits: 7, min: 0, max: 127, control: 'number' }),
  ...PARTS.flatMap((p) => [
    ...S(p.key, 'Sound', ...(p.vol === undefined ? [] : [bit(`${p.key}On`, 'On', p.vol, 7), { key: `${p.key}Volume`, label: 'Volume', offset: p.vol, shift: 0, bits: 7, min: 0, max: 100, control: 'fader' }]), ...(p.tone === undefined ? [] : [{ key: `${p.key}Tone`, label: 'Tone', offset: p.tone, shift: 0, bits: 7, options: toneOptions }])),
    ...S(p.key, 'MIDI', bit(`${p.key}Midi`, 'MIDI', p.midi, 7), { key: `${p.key}Channel`, label: 'Channel', offset: p.midi, shift: 0, bits: 4, options: CHANNELS },
      ...(p.keys === undefined ? [] : [{ key: `${p.key}Low`, label: 'Lowest key', offset: p.keys, min: 12, max: 120, format: keyName }, { key: `${p.key}High`, label: 'Highest key', offset: p.keys + 1, min: 12, max: 120, format: keyName }, ...(p.noShift ? [] : [{ key: `${p.key}Shift`, label: 'Note shift', offset: p.keys + 2, signed: true, min: -96, max: 96, format: signed, help: 'Semitones' }])])),
  ]),
];

/** A plain program: Piano, Strings and Acoustic Bass, ROCK 1. The settings are ours, not the unit's. */
export function initProgram() {
  const d = new Uint8Array(SIZE);
  for (const p of PARTS) { if (p.vol !== undefined) d[p.vol] = 0x80 | 90; if (p.keys !== undefined) { d[p.keys] = 12; d[p.keys + 1] = 120; } d[p.midi] = 0x80 | p.ch; }
  d[PARTS[2].vol] = 90; d[0x3b] = 59; d[0x0a] = 56; d[0x0b] = 80; for (let i = 0; i < 4; i++) d[0x0d + i] = 82 + i;
  d[0x1a] = 0x80 | 127; d[0x1b] = 120; d[0x4b] = 1; d[0x4c] = 0xe7; d[0x4d] = 0xc0 | (2 << 3); d[0x4e] = 0x80; d[0x4f] = 0x20;
  return d;
}
export const nameOf = (d) => `${TONES[d[9] & 127]}, ${styleName(d[0x0c] & 63)}`;
/** Channel messages that make a unit sound like the program: tones, volumes and style, on the program's own channels. */
export function listen(d) {
  const out = [];
  for (const p of PARTS) { if (p.vol === undefined || !(d[p.midi] & 128) || p.key.startsWith('a')) continue; const ch = d[p.midi] & 15; if (p.tone !== undefined) out.push([0xc0 | ch, d[p.tone] & 127]); out.push([0xb0 | ch, 7, d[p.vol] & 128 ? Math.round(((d[p.vol] & 127) * 127) / 100) : 0]); }
  if (d[0x4a] & 128) out.push([0xc0 | (d[0x4a] & 15), styleChange(d[0x0c] & 63, d[0x4f] & 4)]);
  return out;
}
