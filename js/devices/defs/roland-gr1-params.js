// Roland GR-1 guitar synthesizer: its three kinds of data and the SysEx messages that carry them. Read from the control program (v1.04) and
// checked by running it: docs/devices/roland-gr1.md, tests/roland-gr1-emu.test.js.
//
//   F0 41 dev 54 12 aa bb cc <bytes as two nibbles, high first> cs F7        model 54h, DT1 only: the unit answers no request
//   address in bytes (aa bb cc without its spare bits, halved): 0000 system (30 bytes), 2000 + 80h x n patch n (64 bytes, at + 40h 4 more),
//   4000 the song of the recorder (3B00h bytes, 64 in a message, in order)

const upTo = (n) => Array.from({ length: n }, (_, i) => i), signed = (v) => (v > 0 ? `+${v}` : String(v)), listOf = (names) => names.map((n, i) => [i, n]);
export const MODEL = 0x54, DEVICE = 16, PATCHES = 64, PATCH_SIZE = 68, SYSTEM_SIZE = 30, SONG_SIZE = 0x3b00;
const PART1 = 64, AT_PATCH = 0x2000, AT_SONG = 0x4000;

// ------------------------------------------------------------------ messages
const HEAD = 8;
/** One message: data bytes at a byte address. */
export function dt1(at, d, dev = DEVICE) {
  const a = at * 2, body = [(a >> 14) & 127, (a >> 7) & 127, a & 127]; for (const x of d) body.push(x >> 4, x & 15);
  return [0xf0, 0x41, dev & 31, MODEL, 0x12, ...body, (128 - (body.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7];
}
/** {at, data, dev} of a whole message of this unit, else null. */
export function parse(raw) {
  const n = raw?.length ?? 0; if (n < HEAD + 4 || n % 2 || raw[0] !== 0xf0 || raw[1] !== 0x41 || raw[2] > 31 || raw[3] !== MODEL || raw[4] !== 0x12 || raw[n - 1] !== 0xf7) return null;
  let sum = 0; for (let i = 5; i < n - 1; i++) sum += raw[i]; if (sum & 127) return null;
  const data = new Uint8Array((n - HEAD - 2) / 2); for (const i of upTo(data.length)) { const [a, b] = [raw[HEAD + 2 * i], raw[HEAD + 1 + 2 * i]]; if (a > 15 || b > 15) return null; data[i] = (a << 4) | b; }
  return { at: ((raw[5] << 14) | (raw[6] << 7) | raw[7]) >> 1, data, dev: raw[2] };
}
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL;
export const patchMessages = (d, n, dev) => { const c = legalPatch(d), at = AT_PATCH + 128 * n; return [dt1(at, c.slice(0, PART1), dev), dt1(at + 64, c.slice(PART1), dev)]; };
export const systemMessages = (d, dev) => [dt1(0, legalSystem(d), dev)];
export const songMessages = (d, dev) => { const c = legalSong(d); return upTo(SONG_SIZE / 64).map((i) => dt1(AT_SONG + 64 * i, c.slice(64 * i, 64 * i + 64), dev)); };

/** The system, or the end of the song: the display then shows COMPLETE for almost a second, and the unit ignores what comes meanwhile. */
export const isLast = (raw) => isOwn(raw) && ((raw[5] << 14) | (raw[6] << 7) | raw[7]) >> 1 === (raw.length === HEAD + 2 + 2 * SYSTEM_SIZE ? 0 : AT_SONG + SONG_SIZE - 64);

/** Puts messages together: add(raw) returns 'patch', 'system', 'song' when one is whole, 'part' while one is not, null for other messages. */
export class Collector {
  constructor() { this.patches = new Map(); this.half = new Map(); this.system = null; this.song = null; this.building = null; this.next = 0; this.count = 0; }
  add(raw) {
    const m = parse(raw); if (!m) return null; const { at, data } = m; this.count++;
    if (at === 0 && data.length === SYSTEM_SIZE) { this.system = legalSystem(data); return 'system'; }
    if (at >= AT_PATCH && at < AT_PATCH + 128 * PATCHES) {
      const n = (at - AT_PATCH) >> 7, o = (at - AT_PATCH) & 127;
      if (o === 0 && data.length === PART1) { this.half.set(n, data); return 'part'; }
      if (o !== 64 || data.length !== PATCH_SIZE - PART1 || !this.half.has(n)) return null;
      this.patches.set(n, legalPatch([...this.half.get(n), ...data])); this.half.delete(n); return 'patch';
    }
    if (at === AT_SONG) { this.building = new Uint8Array(SONG_SIZE); this.next = 0; }
    if (at < AT_SONG || !this.building || at - AT_SONG !== this.next || this.next + data.length > SONG_SIZE) return null;
    this.building.set(data, this.next); this.next += data.length; if (this.next < SONG_SIZE) return 'part';
    const whole = this.building; this.building = null; if (!isSong(whole)) return null; this.song = whole; return 'song';
  }
}
export const collect = (msgs) => { const c = new Collector(); for (const m of msgs || []) c.add(m); return c; };
/** A place as the display shows it: group 1-2, bank 1-8, number 1-4. */
export const placeLabel = (n) => `${1 + (n >> 5)}${1 + ((n >> 2) & 7)}${1 + (n & 3)}`;

// ------------------------------------------------------------------ lists
/** The internal tones, by number (the owner's manual, "Original Tone List"). 200-399 are on the expansion board, whose names the unit keeps. */
export const TONES = ['A PIANO1', 'A PIANO2', 'HONKYTNK', 'E PIANO1', 'E PIANO2', 'E GRAND', 'POP EPNO', 'RHODES 1', 'OVERTONE', 'APNO+VIB', 'AC P+VOX', 'CLAV 1', 'CLAV 2', 'VIBES 1', 'VIBES 2', 'MARIMBA',
  'ORGAN 1', 'ORGAN 2', 'ROCK ORG', 'JAZZORG1', 'JAZZORG2', 'CHEESO', 'PIPE ORG', 'STEELGT1', 'NYLN GTR', '12ST GTR', 'GTRHARM1', 'GTRHARM2', 'DISTGTR1', 'DISTGTR2', 'FUNK GTR', 'GTR LEAD', 'FEEDBCK1',
  'FEEDBCK2', 'ONLYFDBK', 'PDLSTEEL', 'BANJO', 'E SITAR1', 'E SITAR2', 'ACOU BS1', 'ACOU BS2', 'E BASS 1', 'PICK BS1', 'PICK BS2', 'PICK BS3', 'PICK BS4', 'SLAP BS1', 'SLAP BS2', 'DTUNSLAP', 'FRTLESS1',
  'FRTLESS2', 'MINI BS1', 'MINI BS2', 'OCT BS1', 'OCT BS2', 'RESOBASS', 'PDL BASS', 'DLY BASS', 'BS+DRUMS', 'STRINGS1', 'SLW STRG', 'OCT STRG', 'BOWDSTRG', 'TREM STR', 'BRT STRG', 'DRK STRG', 'JP STR 1',
  'JP PAD', 'OCTJPSTR', 'JP STR 2', 'HYBDSTR1', 'HYBDSTR2', 'HYBDSTR3', 'VIOLIN', 'CELLO', 'CNTRA BS', 'FIDDLE', 'WIRESTRG', 'HARP', 'SYN HARP', 'SYN VOX1', 'SYN VOX2', 'DBL VOX', 'VOXLEAD1', 'HAUNTVOX',
  'CHIFFPAD', 'BREATH', 'WIND VOX', 'INVRSION', 'SYN HARM', 'ECHO VOX', 'SCAT VOX', 'DLY SCAT', 'NYLNSCAT', 'PLUK-DOO', 'BRS SEC1', 'BRS SEC2', 'BRS SEC3', 'OCT BRS', 'BRS FALL', 'SYN BRS1', 'SYN BRS2',
  'SYN BRS3', 'BRS BLST', 'RICH BRS', 'TRUMPET1', 'TROMBONE', 'TUBA', 'BRITE TP', 'MUTE TP1', 'ALTO+TP', 'TP+TRBN', 'TRBN+SAX', 'FRNCH HN', 'FLUGEL', 'DTUN HRN', 'VELO HRN', 'DUAL HRN', 'PULSEHRN',
  'SYN HRN1', 'BRTH HRN', 'FLGL+TP', 'FLGL+FLT', 'ALTOSAX1', 'TENORSAX', 'SOP SAX', 'ALTOGRWL', 'TENRGRWL', 'ALTO+TNR', 'PICCOLO', 'FLUTE', 'OBOE', 'CLARINET', 'CHIF FLT', 'MUTE+FLT', 'VIBE+FLT',
  'OCARINA', 'CALLIOPE', 'BTL BLOW', 'BLOWPIPE', 'HRMONICA', 'WHISTLE', 'GR300 1', 'PLN LEAD', 'POLY SYN', 'TWEETY', 'SOFT PAD', 'METALPAD', 'SQRLEAD1', 'SYNLEAD1', 'SYNLEAD2', 'SYNLEAD3', 'SYNLEAD4',
  'SYNLEAD5', '5TH LEAD', 'SAW LEAD', 'SAW PAD', 'PULSEPAD', 'TECHNO', 'OMINOUS', 'HARP PAD', 'INVISIBL', 'ATMSPHRE', 'DIGIPLUK', 'PLUKSWP1', 'PLUKSWP2', 'SWEEPPAD', 'OCT PAD', 'HLLW PAD', 'CHOIRPAD',
  'DIGI BOW', 'DIGI VOX', 'SOUNDTRK', 'BOWEDGLS', 'HEAVEN', 'AMBIENCE', 'FANTA BL', 'TINKBELL', 'SYN BELL', 'SPRKBELL', 'FANTASIA', 'FANTAPAD', 'STEELDRM', 'SIDE STK', 'HANDCLAP', 'TIGHT SN', 'TOM',
  'CLOSEHAT', 'OPEN HAT', 'RIDE CYM', 'COWBELL', 'KICK 1', 'CRSH CYM', 'SYN TOMS', 'KIK+SNAR', 'GUNSHOT', 'TALKING', 'MILENEUM', 'SPACEVOX', 'DROPBOMB'];
export const TONE_COUNT = 400;
const TONE_LIST = upTo(TONE_COUNT).map((i) => [i, `${String(i).padStart(2, '0')} ${TONES[i] ?? 'Expansion board'}`]);
export const REVERBS = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Panning delay'];
export const CHORUSES = ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback chorus', 'Flanger', 'Short delay', 'Short delay (feedback)'];
const PEDAL = ['Cutoff', '1st / 2nd balance', 'Modulation', 'Bender', 'Group up', 'Local off', 'Controller 16'];
const QUANTIZE = ['Off', '1/24', '1/16', '1/12', '1/8', '1/6', '1/4', '1/3', '1/2'];
export const DRUMS = ['Bass Drum 1', 'Bass Drum 2', 'Snare Drum 1', 'Snare Drum 2', 'Closed Hi-hat', 'Open Hi-hat', 'Pedal Hi-hat', 'High Tom 1', 'High Tom 2', 'Mid Tom 1', 'Mid Tom 2', 'Low Tom 1', 'Low Tom 2', 'Crash Cymbal 1',
  'Crash Cymbal 2', 'Ride Cymbal 1', 'Ride Bell', 'Chinese Cymbal', 'Splash Cymbal', 'Side Stick', 'Hand Clap', 'Tambourine', 'Cowbell', 'Mute Conga', 'High Conga', 'Low Conga', 'High Timbale', 'Low Timbale', 'High Agogo', 'Low Agogo',
  'Cabasa', 'Wood Block'];

// ------------------------------------------------------------------ how a value lies in the bytes
const OFF_ON = listOf(['Off', 'On']);
const byte = (offset, min, max, more = {}) => ({ offset, min, max, get: (d) => Math.max(min, Math.min(max, d[offset])), ...more });
const choice = (offset, names, more = {}) => ({ offset, options: listOf(names), get: (d) => (d[offset] < names.length ? d[offset] : 0), ...more });
const onOff = (offset, more = {}) => ({ offset, options: OFF_ON, control: 'switch', get: (d) => (d[offset] ? 1 : 0), ...more });
const bits = (offset, shift, width) => { const m = (1 << width) - 1; return { offset, min: 0, max: m, get: (d) => (d[offset] >> shift) & m, set: (d, v) => { d[offset] = (d[offset] & ~(m << shift)) | ((v & m) << shift); } }; };
const bit = (offset, k) => ({ ...bits(offset, k, 1), min: undefined, max: undefined, options: OFF_ON, control: 'switch' });
/** A byte with 64 as zero. */
const around = (offset, min, max, more = {}) => ({ offset, min, max, format: signed, get: (d) => Math.max(min, Math.min(max, d[offset] - 64)), set: (d, v) => { d[offset] = v + 64; }, ...more });
const pan = (offset, more = {}) => byte(offset, 0, 127, { format: (v) => (v === 0 ? 'Random' : v < 64 ? `L${64 - v}` : v > 64 ? `R${v - 64}` : 'Centre'), ...more });
const word = (offset, max, more = {}) => ({ offset, min: 0, max, get: (d) => Math.min(max, d[offset] | (d[offset + 1] << 8)), set: (d, v) => { d[offset] = v & 255; d[offset + 1] = v >> 8; }, ...more });
const tone = (offset, more = {}) => { const { min: _a, max: _b, ...w } = word(offset, TONE_COUNT - 1); return { ...w, options: TONE_LIST, ...more }; };
const STRINGS = upTo(6), string = (i) => `String ${i + 1}`;
/** Writes every parameter's own value back: what the unit's panel could not set is brought into range. The program jumps through tables with
 *  some of these bytes and stops when one is out of range, so nothing goes out without this. */
function legal(d, size, params, masks = []) {
  const c = new Uint8Array(size); c.set(Array.from(d).slice(0, size)); for (const [o, m] of masks) c[o] &= m;
  for (const p of params) { const v = p.get(c); if (p.set) p.set(c, v); else c[p.offset] = v; } return c;
}

// ------------------------------------------------------------------ a patch: 64 bytes, then the two tone numbers
export const NAME_LENGTH = 8, CHARS = upTo(64).map((i) => String.fromCharCode(32 + i)).join('');
/** The name lies from its right end to its left. */
export const nameOf = (d) => upTo(NAME_LENGTH).map((i) => String.fromCharCode(32 + (d[NAME_LENGTH - 1 - i] & 63))).join('').trimEnd();
export function putName(d, name) { const s = [...String(name ?? '').toUpperCase()].map((c) => (CHARS.includes(c) ? c : ' ')).join('').slice(0, NAME_LENGTH).padEnd(NAME_LENGTH); for (const i of upTo(NAME_LENGTH)) d[NAME_LENGTH - 1 - i] = s.charCodeAt(i) - 32; return d; }
const P = { play: 8, mix: 9, threshold: 10, flags: 11, level: 12, balance: 13, tone: [14, 24], shift: [34, 40], pc: 46, reverb: 52, chorus: 56, modes: 62, number: [64, 66] };
const G = { patch: 'Patch', modes: 'Tones on each string', reverb: 'Reverb', chorus: 'Chorus', pc: 'Program changes sent' };
export const TONE_GROUPS = ['1st tone', '2nd tone'], SHIFT_GROUPS = ['1st tone: note shift', '2nd tone: note shift'];
export const PATCH_LAYOUT = [G.patch, ...TONE_GROUPS, G.modes, ...SHIFT_GROUPS, G.reverb, G.chorus, G.pc];
export const STRING_MODES = ['1st + 2nd', '1st', '2nd', 'Mute'];
const mode = (i) => { const o = P.modes + (i >> 2), s = (i & 3) * 2; return { offset: o, options: listOf(STRING_MODES), get: (d) => (d[o] >> s) & 3, set: (d, v) => { d[o] = (d[o] & ~(3 << s)) | (v << s); if (i > 3) d[o] = (d[o] & 15) * 17; } }; };
const EDITS = [['detune', 'Detune', 50], ['vibratoRateChange', 'Vibrato rate change', 7], ['pan', 'Pan'], ['attack', 'Envelope attack', 50], ['decay', 'Envelope decay', 50], ['release', 'Envelope release', 50], ['cutoff', 'Filter cutoff', 50],
  ['resonance', 'Filter resonance', 50], ['vibratoDepth', 'Vibrato depth', 50], ['vibratoRate', 'Vibrato rate', 50]];
const cc = (key, label, group, offset) => ({ key, label, group, ...byte(offset, 0, 127) });
export const PATCH_PARAMS = [
  { key: 'level', label: 'Level', group: G.patch, ...byte(P.level, 0, 127), control: 'fader' },
  { key: 'balance', label: '1st / 2nd balance', group: G.patch, ...around(P.balance, -64, 63) },
  { key: 'reverbOn', label: 'Reverb', group: G.patch, ...bit(P.mix, 4) }, { key: 'chorusOn', label: 'Chorus', group: G.patch, ...bit(P.mix, 5) },
  { key: 'combination', label: 'Combination', group: G.patch, offset: P.mix, options: listOf(['Layer', 'Velocity switch', 'Velocity mix']), get: (d) => Math.min(2, d[P.mix] & 3), set: (d, v) => { d[P.mix] = (d[P.mix] & 0x30) | v; }, relayout: true, help: 'How the 1st and 2nd tones share a string' },
  { key: 'threshold', label: 'Velocity threshold', group: G.patch, ...byte(P.threshold, 0, 127), dynamic: (d) => ({ hidden: !(d[P.mix] & 3) }) },
  { key: 'chromatic', label: 'Chromatic', group: G.patch, ...bit(P.play, 7), help: 'Pitch moves in semitones, without bends' },
  { key: 'sensitivity', label: 'Picking sensitivity', group: G.patch, ...bits(P.play, 4, 3) }, { key: 'dynamics', label: 'Dynamics', group: G.patch, ...bits(P.play, 0, 3) },
  { key: 'fat', label: 'FAT at the start', group: G.patch, ...bit(P.flags, 0) }, { key: 'effects2', label: '2nd tone effects', group: G.patch, ...bit(P.flags, 1), help: 'Reverb and chorus on the 2nd tone' }, { key: 'hold2', label: '2nd tone hold', group: G.patch, ...bit(P.flags, 2), help: 'The hold pedal acts on the 2nd tone' },
  ...TONE_GROUPS.flatMap((group, t) => [
    { key: `tone${t + 1}`, label: 'Tone', group, ...tone(P.number[t]), help: '200 and up need the expansion board' },
    ...EDITS.map(([key, label, range], i) => ({ key: `${key}${t + 1}`, label, group, ...(range ? around(P.tone[t] + i, -range, range) : pan(P.tone[t] + i)) })),
  ]),
  ...STRINGS.map((i) => ({ key: `mode${i + 1}`, label: string(i), group: G.modes, ...mode(i) })),
  ...SHIFT_GROUPS.flatMap((group, t) => STRINGS.map((i) => ({ key: `shift${t + 1}.${i + 1}`, label: string(i), group, ...around(P.shift[t] + i, t ? -36 : -24, t ? 24 : 12), help: 'Semitones' }))),
  { key: 'reverbType', label: 'Type', group: G.reverb, ...choice(P.reverb, REVERBS) }, cc('reverbLevel', 'Level', G.reverb, P.reverb + 1), cc('reverbTime', 'Time', G.reverb, P.reverb + 2), cc('reverbFeedback', 'Delay feedback', G.reverb, P.reverb + 3),
  { key: 'chorusType', label: 'Type', group: G.chorus, ...choice(P.chorus, CHORUSES) }, cc('chorusLevel', 'Level', G.chorus, P.chorus + 1), cc('chorusFeedback', 'Feedback', G.chorus, P.chorus + 2), cc('chorusRate', 'Rate', G.chorus, P.chorus + 3), cc('chorusDepth', 'Depth', G.chorus, P.chorus + 4), cc('chorusToReverb', 'Send to reverb', G.chorus, P.chorus + 5),
  ...STRINGS.map((i) => ({ key: `pc${i + 1}`, label: string(i), group: G.pc, ...byte(P.pc + i, 0, 127, { format: (v) => String(v + 1) }), help: 'Sent from MIDI OUT when the patch is chosen' })),
];
export const legalPatch = (d) => legal(d, PATCH_SIZE, PATCH_PARAMS, [...upTo(NAME_LENGTH).map((i) => [i, 63]), [P.play, 0xf7], [P.mix, 0x33], [P.flags, 7]]);
/** Our own start: both tones at their middle values, every string with the 1st tone. */
export function initPatch() {
  const d = new Uint8Array(PATCH_SIZE); putName(d, 'Init'); d.fill(64, P.balance, P.pc);
  d.set([0x36, 0x30, 0, 6, 127], P.play); d.set([0, 40, 64, 0, 0, 64, 0, 2, 8, 0, 0x55, 0x55], P.reverb); d[P.number[1]] = 59; return d;
}

// ------------------------------------------------------------------ the system
const S = { tune: 'Tuning and patches', sens: 'Pickup sensitivity', midi: 'MIDI', pedals: 'Pedals', a: 'Pitch shift A', b: 'Pitch shift B' };
export const SYSTEM_LAYOUT = Object.values(S);
const shiftPedal = (k, group, o) => [
  { key: `${k}.range`, label: 'Range', group, ...around(o, -24, 12), help: 'Semitones' }, { key: `${k}.raise`, label: 'Raise time', group, ...byte(o + 1, 1, 63) }, { key: `${k}.return`, label: 'Return time', group, ...byte(o + 2, 1, 63) },
  { key: `${k}.latch`, label: 'Pedal latch', group, ...onOff(o + 3) },
];
export const SYSTEM_PARAMS = [
  { key: 'tune', label: 'Master tune', group: S.tune, ...byte(0, 0, 127, { format: (v) => `${(440 + (v - 64) / 5).toFixed(1)} Hz` }) },
  { key: 'song', label: 'Song', group: S.tune, ...choice(1, ['Internal', 'Card']) }, { key: 'change', label: 'Patch change type', group: S.tune, ...choice(2, ['1', '2']) },
  ...STRINGS.map((i) => ({ key: `sens${i + 1}`, label: string(i), group: S.sens, offset: 3 + i, min: 0, max: 7, get: (d) => (d[3 + i] >> 4) & 7, set: (d, v) => { d[3 + i] = v << 4; } })),
  { key: 'channel', label: 'Basic channel', group: S.midi, ...choice(10, [...upTo(11).map((i) => String(i + 1)), 'Off']), help: 'Mono mode uses this channel and the five after it' },
  { key: 'midiMode', label: 'Mode', group: S.midi, ...choice(11, ['Mono', 'Poly']) }, { key: 'bend', label: 'Bend range', group: S.midi, ...byte(12, 0, 24), help: 'Of what MIDI OUT sends' }, { key: 'local', label: 'Local', group: S.midi, ...onOff(13) },
  { key: 'octave', label: 'Octave shift', group: S.midi, ...choice(9, ['Normal', 'Down']) }, { key: 'device', label: 'Device ID', group: S.midi, ...choice(14, upTo(32).map((i) => String(i + 1))) },
  { key: 'dump', label: 'Bulk dump of', group: S.midi, ...choice(29, ['All patches', ...upTo(PATCHES).map(placeLabel)]), control: 'list', help: 'The choice on the BLK DUMP page' },
  { key: 'expression', label: 'Expression pedal', group: S.pedals, ...choice(15, PEDAL) }, { key: 'playReset', label: 'Play / stop: back to the start', group: S.pedals, ...onOff(24) },
  { key: 'fatType', label: 'FAT / MOD type', group: S.pedals, ...choice(25, ['FAT', 'MOD']) }, { key: 'fatLatch', label: 'FAT / MOD latch', group: S.pedals, ...onOff(26) },
  { key: 'holdType', label: 'Hold type', group: S.pedals, ...choice(27, ['1', '2', '3']) }, { key: 'holdLatch', label: 'Hold latch', group: S.pedals, ...onOff(28) },
  ...shiftPedal('a', S.a, 16), ...shiftPedal('b', S.b, 20),
];
export const legalSystem = (d) => legal(d, SYSTEM_SIZE, SYSTEM_PARAMS);
export function initSystem() { const d = new Uint8Array(SYSTEM_SIZE); d.set([64, 0, 0, ...STRINGS.map(() => 0x30), 0, 10, 0, 12, 1, DEVICE, 0, 52, 32, 18, 0, 76, 8, 8]); return d; }

// ------------------------------------------------------------------ the song of the recorder: its settings first, then the recording
const HEADER = [...'GR1 SONG     '].map((c) => c.charCodeAt(0)).concat(0, 1, 0x56), BLOCKS = 0x56;
export const isSong = (d) => d?.length >= SONG_SIZE && HEADER.every((b, i) => d[i] === b);
const N = { song: 'Song', reserve: 'Voices reserved', pedals: 'Tones by pedal', parts: ['Part 1', 'Part 2', 'Part 3'], drums: 'Drum part', dl: 'Drum levels', dp: 'Drum pan', dr: 'Drum reverb' };
export const SONG_LAYOUT = [N.song, ...N.parts, N.drums, N.reserve, N.pedals, N.dl, N.dp, N.dr];
const VOICES = 24, RESERVE = [[0x127, 6], [0x128, 6], [0x129, 1], [0x12a, 1], [0x12b, 1], [0x126, 1]];
export const reserved = (d, not) => RESERVE.reduce((s, [o, k]) => s + (o === not ? 0 : d[o] * k), 0);
const CHANNELS = [...upTo(16).map((i) => String(i + 1)), 'Off'];
const reserve = (key, label, [offset, k]) => {
  const base = { key, label, group: N.reserve, offset };
  return k > 1 ? { ...base, options: [[0, '0'], [1, '6'], [2, '12']], get: (d) => Math.min(2, d[offset]) } : { ...base, ...byte(offset, 0, VOICES), dynamic: (d) => ({ max: Math.max(d[offset], VOICES - reserved(d, offset)) }) };
};
export const SONG_PARAMS = [
  { key: 'tempo', label: 'Tempo', group: N.song, ...word(0x12, 250), min: 20, get: (d) => Math.max(20, Math.min(250, d[0x12] | (d[0x13] << 8))) },
  { key: 'beats', label: 'Beats in a bar', group: N.song, ...byte(0x15, 1, 16) }, { key: 'beatUnit', label: 'Beat unit', group: N.song, ...choice(0x14, ['1/2', '1/4', '1/8', '1/16']) },
  { key: 'quantize', label: 'Quantize', group: N.song, ...choice(0x16, QUANTIZE) }, { key: 'offset', label: 'Data offset', group: N.song, offset: 0x17, signed: true, min: -48, max: 48, format: signed, get: (d) => Math.max(-48, Math.min(48, (d[0x17] << 24) >> 24)), set: (d, v) => { d[0x17] = v & 255; } },
  { key: 'velocity', label: 'Tap velocity', group: N.song, ...byte(0x18, 1, 127) }, { key: 'merge', label: 'Merge recording', group: N.song, ...onOff(0x1a) }, { key: 'click', label: 'Metronome', group: N.song, ...onOff(0x1b) },
  { key: 'countIn', label: 'Count-in', group: N.song, ...choice(0x1c, ['None', '1 bar', '2 bars', '4 bars']) }, { key: 'recordBend', label: 'Record bends', group: N.song, ...onOff(0x1d) }, { key: 'repeat', label: 'Repeat play', group: N.song, ...onOff(0x1c4) },
  { key: 'loop', label: 'Loop recording', group: N.song, ...choice(0x1c5, ['Off', ...upTo(8).map((i) => `${i + 1} bar${i ? 's' : ''}`)]) },
  ...N.parts.flatMap((group, i) => [
    { key: `part${i + 1}.tone`, label: 'Tone', group, ...tone(0x11e + 2 * i) }, { key: `part${i + 1}.channel`, label: 'Channel', group, ...choice(0x12c + i, CHANNELS) }, { key: `part${i + 1}.level`, label: 'Level', group, ...byte(0x130 + i, 0, 127), control: 'fader' },
    { key: `part${i + 1}.pan`, label: 'Pan', group, ...pan(0x134 + i) }, { key: `part${i + 1}.reverb`, label: 'Reverb', group, ...byte(0x138 + i, 0, 127) }, { key: `part${i + 1}.chorus`, label: 'Chorus', group, ...byte(0x13c + i, 0, 127) }, { key: `part${i + 1}.bend`, label: 'Bend range', group, ...byte(0x140 + i, 0, 24) },
  ]),
  { key: 'drums.channel', label: 'Channel', group: N.drums, ...choice(0x12f, CHANNELS) },
  ...[['guitar1', 'Guitar, 1st tone'], ['guitar2', 'Guitar, 2nd tone'], ['part1', 'Part 1'], ['part2', 'Part 2'], ['part3', 'Part 3'], ['drums', 'Drum part']].map(([k, label], i) => reserve(`reserve.${k}`, label, RESERVE[i])),
  ...['1', '2', '3', '4', 'Down', 'Up'].map((n, i) => ({ key: `pedal${i + 1}`, label: `Pedal ${n}`, group: N.pedals, ...tone(0x1e + 2 * i) })),
  ...DRUMS.map((label, i) => ({ key: `drum${i}.level`, label, group: N.dl, ...byte(0x144 + i, 0, 127) })), ...DRUMS.map((label, i) => ({ key: `drum${i}.pan`, label, group: N.dp, ...pan(0x164 + i) })), ...DRUMS.map((label, i) => ({ key: `drum${i}.reverb`, label, group: N.dr, ...byte(0x184 + i, 0, 127) })),
];
export const legalSong = (d) => legal(d, SONG_SIZE, SONG_PARAMS);
/** An empty song, as the unit itself makes one: no notes, every block of the recorder free. */
export function initSong() {
  const d = new Uint8Array(SONG_SIZE); d.set([...HEADER, 0x30, 0, 120, 0, 1, 4, 0, 0, 100, 0, 0, 1, 2]);
  d[0x122] = 59; d.set([3, 1, 1, 3, 3, 3, 1, 2, 3, 9], 0x126); d.fill(100, 0x130, 0x134); d.fill(64, 0x134, 0x13c); d.fill(12, 0x140, 0x143); d.fill(127, 0x144, 0x164); d.fill(64, 0x164, 0x184); d.fill(40, 0x184, 0x1a4);
  d.set([BLOCKS, 255, 255], 0x200); d[0x35c] = 255; for (const i of upTo(BLOCKS - 1)) { d[0x35d + i] = i; d[0x3b2 + i] = i + 1; } d.fill(255, 0x407, 0x4b4); d.fill(255, 0x50a, 0x3aca); return d;
}
