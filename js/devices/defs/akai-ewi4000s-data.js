// Akai EWI4000s (OS 2.3 and 2.4): its sound, its settings and its messages. docs/devices/akai-ewi4000s.md.
//
//   F0 47 64 <channel, or 7F> <command> ... F7
//   40 nn  asks for sound nn -> 00 nn <199 bytes>; 00 nn alone is an empty place     00 nn <199 bytes>  stores a sound
//   60     asks for the sound playing -> 20 00 <199 bytes>                           20 00 <199 bytes>  replaces it, not stored
//   10 nn  plays sound nn     41 -> 01 00 <84 bytes> the program of each key         78 40 00 -> 38 40 00 <256 or 264 bytes> the settings
//   One value: NRPN, CC 99 = group, CC 98 = number, CC 6 = value; group 120 = a setting
// Command 01 is only read here: the unit stores 84 wrong bytes and stops answering when it is sent. 11 stores the sound playing.
// 30, 31 and 32 take an OS: nothing here builds or sends them.

export const HEAD = [0xf0, 0x47, 0x64];
export const SOUND_SIZE = 199, NAME_AT = 6, NAME_LENGTH = 32, SOUNDS = 100, KEYS = 84, FIRST_KEY = 24;
export const CMD = { stored: 0x00, keys: 0x01, play: 0x10, buffer: 0x20, settings: 0x38, askStored: 0x40, askKeys: 0x41, askBuffer: 0x60, askPage: 0x78 };
const START = [0x45, 0x34, 0x6b, 0x09, 0x26, 0x06]; // two marks, the size less 92, 9; where the groups start; the format

/** The groups of a sound, in their order: [NRPN group, values]. */
export const GROUPS = [[0x40, 18], [0x41, 18], [0x48, 12], [0x49, 12], [0x4a, 12], [0x4b, 12], [0x4f, 3], [0x50, 3], [0x51, 10], [0x58, 3], [0x70, 9], [0x71, 5], [0x72, 5]];
const AT = new Map(); { let at = NAME_AT + NAME_LENGTH; for (const [g, n] of GROUPS) { AT.set(g, at + 3); at += 3 + n; } }
/** The byte of value `n` of a group. */
export const place = (group, n) => AT.get(group) + n;

const osc = (level) => [64, 64, 64, 64, 0, level ? 127 : 0, 0, 0, 0, 20, 0, 64, 0, 127, 64, 64, 0, level], filter = (mode, cutoff) => [mode, cutoff, 20, 64, 64, 20, 0, 64, 0, 64, 0, 64];
/** A plain sound of ours: one sawtooth, an open low pass, no effects. */
const PLAIN = [osc(110), osc(0), filter(0, 100), filter(4, 124), filter(4, 124), filter(4, 124), [0, 127, 0], [0, 64, 0], [2, 0, 40, 0, 0, 0, 0, 0, 127, 0], [0, 110, 0], [20, 80, 94, 40, 48, 94, 64, 20, 127], [30, 40, 64, 0, 127], [127, 0, 64, 24, 64]];
export function initSound(name = 'Init') {
  const d = new Uint8Array(SOUND_SIZE); d.set(START);
  GROUPS.forEach(([g, n], i) => d.set([g, n, 0, ...PLAIN[i]], AT.get(g) - 3));
  return setName(d, name);
}
/** A sound as this OS keeps it: its marks, its format and each group where it belongs. */
export const isSound = (b) => b?.length === SOUND_SIZE && START.every((x, i) => b[i] === x) && GROUPS.every(([g, n]) => b[AT.get(g) - 3] === g && b[AT.get(g) - 2] === n && b[AT.get(g) - 1] === 0) && Array.from(b).every((x) => x < 128);
/** The bytes to send: the marks put right, seven bits. */
export function safe(d) {
  const o = Uint8Array.from(d.subarray(0, SOUND_SIZE), (x) => x & 0x7f); o.set(START);
  for (const [g, n] of GROUPS) o.set([g, n, 0], AT.get(g) - 3);
  return o;
}
export const name = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH)).map((c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text) {
  const t = String(text ?? '').replace(/[^\x20-\x7e]/g, '').slice(0, NAME_LENGTH).padEnd(NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) d[NAME_AT + i] = t.charCodeAt(i);
  return d;
}

// ------------------------------------------------------------------ the settings
/** What both OS versions keep, in the order of 2.4 (its NRPN numbers in group 120). */
export const S = { level: 0, reverb: 1, soundLevel: 2, soundReverb: 3, soundDelay: 4, soundChorus: 5, tuning: 6, keyDelay: 7, channel: 8, velocity: 9, spare: 10, octMode: 11, holdMode: 12, glide: 13, fingering: 14, octCC: 15, octData: 16, octLatch: 17, holdCC: 18, holdData: 19, holdLatch: 20, upCC: 21, downCC: 22, switchCC: 23, glideCC: 24, receive: 25, transpose: 26, transposeOn: 27, program: 28, breath: 29, bite: 30, bends: 31, keyProgram: 32 };
export const SETTINGS = 33, VERSION_AT = SETTINGS, SETTINGS_SIZE = SETTINGS + 1;
/** The numbers of 2.3, by the numbers of 2.4: the key program mode sat before the fingering; the receive mode was not there. */
const OLD = Array.from({ length: SETTINGS }, (_, n) => (n === 32 ? 14 : n === 25 ? -1 : n > 25 ? n : n >= 14 ? n + 1 : n));
const START_SETTINGS = [30, 21, 30, 21, 0, 0, 40, 7, 1, 120, 1, 1, 1, 1, 0, 69, 127, 1, 64, 127, 0, 48, 49, 65, 5, 1, 67, 0, 0, 0x2c, 0x40, 0x25, 5];
/** The settings of 2.4 after a factory reset; the last byte is the OS: 4 or 3. */
export const initSettings = () => Uint8Array.from([...START_SETTINGS, 4]);
/** 2.3 has four fingerings and one list for the key programs (off, octave, all); here both are kept as 2.4 numbers them. */
const FINGERS = [0, 1, 4, 5];
const from3 = (n, v) => (n === S.fingering ? FINGERS[v] ?? 0 : n === S.keyProgram ? 4 | (v ? 1 : 0) | (v === 2 ? 2 : 0) : v);
const to3 = (n, v) => (n === S.fingering ? Math.max(0, FINGERS.indexOf(v)) : n === S.keyProgram ? (v & 1 ? (v & 2 ? 2 : 1) : 0) : v);
/** A setting as the unit wants it: [NRPN number, value]; null when this OS does not have it. */
export function settingOut(d, n) { const old = d[VERSION_AT] === 3, at = old ? OLD[n] : n; return at < 0 ? null : [at, (old ? to3(n, d[n]) : d[n]) & 127]; }
const BLOCK = { 4: [0x45, 0x34, 2, 4, 5, 0x78, 33, 0], 3: [0x45, 0x34, 2, 3, 5, 0x78, 32, 0] };
/** Settings from the page that the unit sends; null when it is not one of the two forms known. */
export function settingsIn(page) {
  for (const v of [4, 3]) if (BLOCK[v].every((x, i) => page[i] === x)) {
    const d = initSettings(); d[VERSION_AT] = v;
    for (let n = 0; n < SETTINGS; n++) { const at = v === 3 ? OLD[n] : n; if (at >= 0) d[n] = v === 3 ? from3(n, page[8 + at]) : page[8 + at]; }
    return d;
  }
  return null;
}
/** The page as the unit sends it (256 bytes; the older units have 264). */
export function settingsPage(d, size = 256) {
  const v = d[VERSION_AT] === 3 ? 3 : 4, out = new Uint8Array(size).fill(127); out.set(BLOCK[v]);
  for (let n = 0; n < SETTINGS; n++) { const o = settingOut(d, n); if (o) out[8 + o[0]] = o[1]; }
  return out;
}

// ------------------------------------------------------------------ messages
const u8 = (m) => Uint8Array.from(m);
export const message = (command, ...body) => u8([...HEAD, 0x7f, command, ...body, 0xf7]);
export const askStored = (n) => message(CMD.askStored, n), askBuffer = () => message(CMD.askBuffer), askKeys = () => message(CMD.askKeys), askSettings = () => message(CMD.askPage, 0x40, 0);
export const storeMessage = (n, d) => message(CMD.stored, n, ...safe(d)), bufferMessage = (d) => message(CMD.buffer, 0, ...safe(d)), playMessage = (n) => message(CMD.play, n);
export const settingsMessage = (d) => message(CMD.settings, 0x40, 0, ...settingsPage(d));
export const nrpn = (channel, group, n, value) => [[0xb0 | channel, 99, group], [0xb0 | channel, 98, n], [0xb0 | channel, 6, value & 127]].map(u8);

/** What a message is: { kind, ... }; null when it is not a whole message of the unit that this editor knows. */
export function parse(raw) {
  if (!raw || raw.length < 6 || HEAD.some((x, i) => raw[i] !== x) || raw[raw.length - 1] !== 0xf7) return null;
  const command = raw[4], b = raw.slice(5, raw.length - 1);
  switch (command) {
    case CMD.stored: if (b[0] >= SOUNDS) return null; return b.length === 1 ? { kind: 'empty', n: b[0] } : b.length === 1 + SOUND_SIZE ? { kind: 'stored', n: b[0], data: u8(b.slice(1)) } : null;
    case CMD.buffer: return b[0] !== 0 ? null : b.length === 1 ? { kind: 'no sound' } : b.length === 1 + SOUND_SIZE ? { kind: 'buffer', data: u8(b.slice(1)) } : null;
    case CMD.keys: return b.length === 1 + KEYS ? { kind: 'keys', data: u8(b.slice(1)) } : null;
    case CMD.settings: return b[0] === 0x40 && b[1] === 0 && (b.length === 258 || b.length === 266) ? { kind: 'settings', page: u8(b.slice(2)) } : null;
    case CMD.askStored: return b.length === 1 ? { kind: 'ask', what: 'stored', n: b[0] } : null;
    case CMD.askBuffer: return b.length ? null : { kind: 'ask', what: 'buffer' };
    case CMD.askKeys: return b.length ? null : { kind: 'ask', what: 'keys' };
    case CMD.askPage: return b.length === 2 && b[0] === 0x40 && b[1] === 0 ? { kind: 'ask', what: 'settings' } : null;
    case CMD.play: return b.length === 1 && b[0] < SOUNDS ? { kind: 'play', n: b[0] } : null;
    default: return null;
  }
}
/** What may go to the unit: sounds, requests, "play". Not the key programs (see above), not a dump of the settings (it does nothing), not an OS. */
export function maySend(raw) {
  if (raw[0] !== 0xf0) return true;
  if (raw[1] === 0x7e) return raw.length === 6 && raw[3] === 6 && raw[4] === 1;
  const m = parse(raw);
  return !!m && (['ask', 'play'].includes(m.kind) || (['stored', 'buffer'].includes(m.kind) && isSound(m.data)));
}
/** A sound's number as the display shows it: 01 to 99, then 00. */
export const shown = (n) => String((n + 1) % 100).padStart(2, '0');
