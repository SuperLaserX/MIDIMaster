// Yamaha HS-8 and its family (Electone HS-4, HS-5, HS-6, HS-7, HS-8: one program): messages and the registration's 67 bytes.
// From its program, checked in an emulator with its own buttons (tests/yamaha-hs8-emu.test.js); docs/devices/yamaha-hs8.md.
//
// F0 43 70 PP cc ... F7. PP 70: every Electone, 72: the HS series, 15H-19H: one model (HS-4 ... HS-8).
//   01 / 02  a section's voice, asked for / announced; the bytes follow in 00 (72 from the unit)
//   10-16 / 20-26  a part of the memory, asked for / announced; the bytes follow in 00, after their number (2 bytes)
//   30 the model; 40 50 the tempo; 70 03 "send the registration"; 72 42 a registration
// Bytes of 40H and more travel as two: 40H | the low 6 bits, 40H | the high 2 bits << 4. The sum is of the bytes before that.
export const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
export const same = (a, b) => a?.length === b?.length && a.every((x, i) => x === b[i]);

export const MODELS = ['HS-4', 'HS-5', 'HS-6', 'HS-7', 'HS-8'], FIRST_ID = 0x15, HS8 = 4;
export const REG = 67, REC = 57, VOICE = 77, USER_VOICES = 4, MEMORIES = 16;
const HEAD = [0xf0, 0x43, 0x70], ALL = 0x70, HS = 0x72;

// ------------------------------------------------------------------ bytes on the wire
export const pack = (d) => [...d].flatMap((v) => (v < 0x40 ? [v] : [0x40 | v & 0x3f, 0x40 | v >> 2 & 0x30]));
export const sumOf = (d) => d.reduce((a, x) => a + x, 0) & 0x7f;
/** The bytes in raw[from .. before the sum], or null when they are cut or the sum is wrong. */
export function unpack(raw, from) {
  const out = [], end = raw.length - 2;
  for (let i = from; i < end; i++) {
    if (raw[i] < 0x40) { out.push(raw[i]); continue; }
    if (i + 1 >= end || !(raw[i + 1] & 0x40) || raw[i + 1] & 0x0f) return null;
    out.push(raw[i] & 0x3f | (raw[++i] & 0x30) << 2);
  }
  return raw.at(-1) === 0xf7 && sumOf(out) === raw[end] ? Uint8Array.from(out) : null;
}
const message = (pp, cc, d) => [...HEAD, pp, cc, ...pack(d), sumOf([...d]), 0xf7];
export const isOwn = (r) => r?.[0] === 0xf0 && r[1] === 0x43 && r[2] === 0x70 && (r[3] === ALL || r[3] === HS || r[3] >= FIRST_ID && r[3] < FIRST_ID + MODELS.length);

export const askModel = () => [...HEAD, ALL, 0x30, 0xf7];
export const isModel = (r) => isOwn(r) && r[3] < ALL && r.length === 6 && r[4] === 0;
export const modelOf = (r) => r[3] - FIRST_ID;

// ------------------------------------------------------------------ the registration
/** The unit sends its registration when a recorder says "record". */
export const askRegistration = () => [...HEAD, ALL, 0x70, 0x03, 0xf7];
export const registration = (d) => message(HS, 0x42, d);
/** (The unit sends one byte more, always 0; it takes both.) */
export function parseRegistration(r) { const d = isOwn(r) && r[4] === 0x42 ? unpack(r, 5) : null; return d?.length === REG || d?.length === REG + 1 ? d.slice(0, REG) : null; }
export const TEMPO = 0x38, KEEP = 0xff;
export const tempo = (bpm) => [...HEAD, ALL, 0x40, 0x50, bpm * 32 & 127, bpm * 32 >> 7, 0xf7];
export const parseTempo = (r) => (isOwn(r) && r.length === 9 && r[4] === 0x40 && r[5] === 0x50 ? (r[7] << 7 | r[6]) >> 5 : null);
/** The registration, then its tempo: the unit does not take that one from the registration message. */
export const setRegistration = (d) => [registration(d), ...(d[TEMPO] === KEEP ? [] : [tempo(clamp(d[TEMPO], 0, 200) + 40)])];

// ------------------------------------------------------------------ the voices of the sections
export const SECTIONS = [ // (area: the unit's number of the place; at: where the emulator finds it)
  { key: 'upperOrch', label: 'Upper Orchestra', area: 1, size: VOICE }, { key: 'lowerOrch', label: 'Lower Orchestra', area: 2, size: VOICE },
  { key: 'upperCombi', label: 'Upper Combination', area: 3, size: REC }, { key: 'lowerCombi', label: 'Lower Combination', area: 4, size: REC },
  { key: 'lead', label: 'Lead', area: 0, size: REC }, { key: 'percussive', label: 'Percussive', area: 7, size: REC },
  { key: 'bass', label: 'Bass', area: 5, size: REC }, { key: 'arpeggio', label: 'Arpeggio Chord', area: 6, size: REC },
];
const off = (v) => [v & 0x7f, v >> 7 & 1 | v >> 8 << 2];
export const askVoice = (area, at, n) => [...HEAD, ALL, 0x01, area << 3, 0, ...off(at), ...off(n), 0xf7];
export const isVoice = (r) => isOwn(r) && r[3] === HS && r[4] === 0;
export const voiceOf = (r) => unpack(r, 5);
/** Bytes of a section's voice, from `at` on: they play at once. (The unit takes no place above FFH here.) */
export const writeVoice = (area, at, d) => {
  if (at + d.length > 0xff) throw new Error('Out of reach.');
  return [[...HEAD, ALL, 0x02, area << 3, 0, ...off(at), ...off(d.length), 0xf7], message(ALL, 0, d)];
};
export const parseWrite = (r) => (isOwn(r) && r[4] === 0x02 && r.length === 12 ? { area: r[5] >> 3, at: r[7] | (r[8] & 1) << 7, n: r[9] | (r[10] & 1) << 7 } : null);

// ------------------------------------------------------------------ the parts of the memory
export const PARTS = {
  registrations: { no: 1, size: MEMORIES * REG + 3, label: 'Registration memories', text: 'the 16 registration memories' },
  voices: { no: 6, size: USER_VOICES * VOICE, label: 'User voices', text: 'the 4 user voices' },
  chords: { no: 2, size: 0x5f1, label: 'Chord and registration sequences', text: 'the chord and registration sequences' },
  patterns: { no: 4, size: 0x1441, label: 'User rhythm patterns', text: 'the user rhythm patterns' },
  melody: { no: 3, size: null, label: 'F.M.P. recording', text: 'the F.M.P. recording' },
};
export const askPart = (key) => [...HEAD, ALL, 0x10 + PARTS[key].no, 0xf7];
export const announce = (key) => [...HEAD, ALL, 0x20 + PARTS[key].no, 0xf7];
export const partMessage = (key, d) => message(ALL, 0, key === 'melody' ? [...d] : [d.length & 255, d.length >> 8, ...d]);
/** The F.M.P. recording: five pieces, each after its own length; the others: one length, then the bytes. */
const LARGEST_MELODY = 0x4203 + 10;
function isMelody(d) {
  let at = 0, n = 0;
  while (at + 2 <= d.length) { at += 2 + (d[at] | d[at + 1] << 8); n++; }
  return n === 5 && at === d.length && d.length <= LARGEST_MELODY;
}
export const writePart = (key, d) => [announce(key), partMessage(key, d)];
export const partAnnounced = (r) => (isOwn(r) && r.length === 6 && r[4] >= 0x21 && r[4] <= 0x26 ? Object.keys(PARTS).find((k) => PARTS[k].no === r[4] - 0x20) ?? (r[4] === 0x25 ? 'patterns' : null) : null);
export const partAsked = (r) => (isOwn(r) && r.length === 6 && r[4] >= 0x11 && r[4] <= 0x16 ? Object.keys(PARTS).find((k) => PARTS[k].no === r[4] - 0x10) ?? null : null);
/** A part of the memory in a message: known by its length, which it begins with. null: none, or damaged. */
export function parsePart(r) {
  if (!isOwn(r) || r[4] !== 0 || r.length < 20) return null;
  const d = unpack(r, 5);
  if (!d) return null;
  if (isMelody(d)) return { key: 'melody', data: d };
  if ((d[0] | d[1] << 8) !== d.length - 2) return null;
  const n = d.length - 2, key = Object.keys(PARTS).find((k) => PARTS[k].size === n) ?? null;
  return key ? { key, data: d.slice(2) } : null;
}
/** The parts in a message: one, or all of them (the dump a recorder gets, 10: the whole memory from the user voices on, then the F.M.P.). */
const WHOLE = 0x2033, IN_WHOLE = { voices: 0, registrations: 0x177, patterns: 0x601, chords: 0x1a42 };
export function partsOf(r) {
  const one = parsePart(r);
  if (one) return [one];
  if (!isOwn(r) || r[4] !== 0 || r.length < WHOLE) return [];
  const d = unpack(r, 5), melody = d?.subarray(2 + WHOLE);
  if (!d || (d[0] | d[1] << 8) !== WHOLE || !isMelody(melody)) return [];
  return [...Object.entries(IN_WHOLE).map(([key, at]) => ({ key, data: d.slice(2 + at, 2 + at + PARTS[key].size) })), { key: 'melody', data: melody.slice() }];
}

// ------------------------------------------------------------------ what never goes out
/** Why a message is not sent, or null. */
export function refuse(raw) {
  const r = [...raw];
  if (r.includes(0xff)) return 'A reset (FF) is not sent: it breaks off what the unit does.';
  if (r[0] !== 0xf0 || r[1] !== 0x43 || r[2] !== 0x70) return null;
  if (r.at(-1) !== 0xf7) return 'This message is cut short. It is not sent.';
  if (r[3] === 0) return 'Messages of the test mode are not sent.';
  if (!isOwn(r)) return 'This is data of another Electone. It is not sent.';
  if ((r[4] === 0x42 && !parseRegistration(r)) || (r[4] === 0 && r.length > 6 && !unpack(r, 5))) return 'This data is damaged. It is not sent.';
  return null;
}
