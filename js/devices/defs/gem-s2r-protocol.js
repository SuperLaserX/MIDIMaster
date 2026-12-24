// Generalmusic S2 / S3 Turbo and S2R (MIOS 2.0): messages. Read from the receiver in the operating system and checked by running it
// (docs/devices/gem-s2r.md, tests/gem-s2r-emu.test.js).
//
//   F0 2F gn cc id ... sum F7     g: group (0 files by path, 2 live data, 5 files by kind), n: device number, cc: command, id: comes back in the
//                                 answer; sum: 2F and all bytes up to it exclusive-or give 0
// Data travels in groups of eight bytes: seven bytes shifted right by one, then their lowest bits. The unit answers 7C (wait), then 7F (done),
// 7D (end, or refused) or 7B (error). Each packet it sends waits for our 7F: `answer` below.

export const MAKER = 0x2f, FILES = 0x00, LIVE = 0x20, KINDS = 0x50;
export const CMD = { request: 2, set: 4, setEcho: 3, command: 5, select: 2, fileRequest: 0x0b, header: 0x0c, packet: 0x0d, folder: 4, error: 0x7b, wait: 0x7c, end: 0x7d, ack: 0x7f };
/** Kinds of file: the ones the editor reads. */
export const KIND = { sound: 0, soundMap: 2, effect1: 3, effect2: 4, general: 5, song: 6, performance: 7 };

const HEADER = 7; // class, sub, item, mode, length, 7F, 0
const clean = (n) => (n ?? 0) & 15;
export const frame = (group, n, ...body) => { const m = [group | clean(n), ...body]; return [0xf0, MAKER, ...m, m.reduce((a, v) => a ^ v, MAKER), 0xf7]; };
const short = (group, n, cmd) => [0xf0, MAKER, group | clean(n), cmd, 0, 0xf7];

export function pack(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 7) { let low = 0; for (let k = 0; k < 7; k++) { const v = bytes[i + k] ?? 0; out.push(v >> 1); low |= (v & 1) << k; } out.push(low); }
  return out;
}
export function unpack(m) {
  const out = [];
  for (let i = 0; i + 7 < m.length; i += 8) for (let k = 0; k < 7; k++) out.push(((m[i + k] << 1) | ((m[i + 7] >> k) & 1)) & 255);
  return out;
}

// ------------------------------------------------------------------ live data: objects of the edit memory
const live = (n, cmd, cls, sub, item, mode, data) => { const raw = [cls, sub, item, mode, data.length, 0x7f, 0, ...data]; return frame(LIVE, n, cmd, 0, Math.ceil(raw.length / 7), ...pack(raw)); };
export const askLive = (n, cls, sub, item = 0, mode = 0) => live(n, CMD.request, cls, sub, item, mode, []);
export const setLive = (n, cls, sub, item, data) => live(n, CMD.set, cls, sub, item, 0, Array.from(data));
export const command = (n, cls, sub, item, mode) => live(n, CMD.command, cls, sub, item, mode, []);

const checked = (m) => m[0] === 0xf0 && m[1] === MAKER && m.at(-1) === 0xf7 && m.length > 7 && m.slice(1, -1).reduce((a, v) => a ^ v, 0) === 0;
/** A live message: {n, cmd, cls, sub, item, mode, data}; null for anything else or a damaged one. */
export function parseLive(raw) {
  const m = Array.from(raw);
  if (!checked(m) || (m[2] & 0xf0) !== LIVE || ![CMD.request, CMD.set, CMD.setEcho, CMD.command].includes(m[3]) || m.length !== 8 + 8 * m[5]) return null;
  const [cls, sub, item, mode, length, , , ...data] = unpack(m.slice(6, -2));
  return { n: m[2] & 15, cmd: m[3], cls, sub, item, mode, data: data.slice(0, length) };
}

// ------------------------------------------------------------------ files by kind
const text = (s, n) => Array.from({ length: n }, (_, i) => (s.charCodeAt(i) || 32) & 127);
const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const PACKET = 105;
/** The number of a bank or performance (0-9: "1" to "9", "0") as the digit its name ends with. */
export const digit = (i) => 0x30 + ((i + 1) % 10);
export const fromDigit = (c) => (c - 0x30 + 9) % 10;

export const askFile = (n, kind, bank = 0, program = 0, name = '') => frame(KINDS, n, CMD.fileRequest, 0, kind, digit(bank), digit(program), ...text(name, 11), 0);
export const selectPerformance = (n, bank, program) => frame(KINDS, n, CMD.select, 0, digit(bank), digit(program));
/** A whole file: {kind, bank, program, name, folder, content} as the messages that write it. name, folder: 11 characters, the last a digit. */
export function buildFile(n, { kind, bank, program, name, folder, content }) {
  const out = [frame(KINDS, n, CMD.header, 0, kind, digit(bank), digit(program), ...text(name, 11), 0, ...pack([0, 0, 0, 0, ...u32(content.length), 0, 0, 0, 0, 0, 0]), ...text(folder, 11), 0)];
  for (let i = 0; i < content.length; i += PACKET) { const g = pack(content.slice(i, i + PACKET)); out.push(frame(KINDS, n, CMD.packet, 0, g.length / 8, ...g)); }
  return [...out, short(KINDS, n, CMD.end)];
}
export const stepOf = (raw) => (raw[0] === 0xf0 && raw[1] === MAKER ? { group: raw[2] & 0xf0, n: raw[2] & 15, cmd: raw[3] } : null);
/** The files in a list of messages; `whole` is false when packets are missing. */
export function readFiles(msgs) {
  const out = [];
  for (const raw of msgs) {
    const m = Array.from(raw), s = stepOf(m); if (!s || s.group !== KINDS) continue;
    if (s.cmd === CMD.header && m.length >= 49 && checked(m)) {
      const info = unpack(m.slice(20, 36));
      out.push({ kind: m[5], bank: fromDigit(m[6]), program: fromDigit(m[7]), name: String.fromCharCode(...m.slice(8, 19)), folder: String.fromCharCode(...m.slice(36, 47)), size: ((info[4] << 24) | (info[5] << 16) | (info[6] << 8) | info[7]) >>> 0, bytes: [], msgs: [m] });
    } else if (s.cmd === CMD.packet && out.length && checked(m) && m.length === 8 + 8 * m[5]) { const f = out.at(-1); f.bytes.push(...unpack(m.slice(6, -2))); f.msgs.push(m); }
  }
  return out.map(({ bytes, ...f }) => ({ ...f, whole: bytes.length >= f.size && bytes.length <= f.size + 7, content: bytes.slice(0, f.size) }));
}

// ------------------------------------------------------------------ folders
export const askFolder = (n, name, path) => frame(FILES, n, CMD.folder, 0, ...text(name, 11), ...text(path, path.length), 0);
/** The name in one entry of a folder's list, or null. */
export const folderEntry = (raw) => { const s = stepOf(raw); return s && s.group === FILES && s.cmd === 1 && raw.length > 17 ? String.fromCharCode(...Array.from(raw).slice(5, 16)) : null; };

// ------------------------------------------------------------------ what the unit waits for
/** Our word for a packet of the unit, or null. Without it the unit shows "MIDI TIMEOUT ERROR" after four seconds. */
export function answer(raw) {
  const s = stepOf(raw); if (!s || raw.length < 8) return null;
  const packet = s.group === LIVE ? s.cmd === CMD.set || s.cmd === CMD.setEcho : s.group === KINDS ? s.cmd === CMD.header || s.cmd === CMD.packet : s.group === FILES && s.cmd <= 1;
  return packet ? short(s.group, s.n, CMD.ack) : null;
}
/** Is it the last word of a transfer: done, refused or an error? */
export const isEnd = (raw, group) => { const s = stepOf(raw); return !!s && s.group === group && (s.cmd === CMD.end || s.cmd === CMD.error); };
export const isError = (raw) => stepOf(raw)?.cmd === CMD.error;
export const rechannel = (m, n) => { const s = stepOf(m), out = Array.from(m); if (!s) return out; out[2] = s.group | clean(n); if (out.length > 6) out[out.length - 2] ^= m[2] ^ out[2]; return out; };
