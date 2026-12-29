// Peavey DPM SX (sampling front end, program 2.02): its messages. All of them were tried in the unit's own program, run in an emulator
// (docs/devices/peavey-sx.md).
//   F0 00 00 1B 02 03 dd cmd ... F7    dd: the unit's number, or 7F for any SX. Numbers of several bytes: 7 bits each, lowest first.
// The settings object holds the 16 bytes of command 0C, then the unit's number and the memory:
//   0 pre-trigger (pages of 128 words), 1-3 sample period in ns, 4-7 words to record, 8-10 words of a part, 11 trigger (bits 0-1 notes,
//   2-3 controllers), 12 note, 13 controller, 14 threshold (dB below full), 15 part, 16 number, 17-20 installed memory in words
import { rateFromPeriod } from '../../core/midi/sds.js';

export const HEAD = [0xf0, 0, 0, 0x1b, 2, 3], ANY = 0x7f, SIZE = 21, NUMBER = 16, MEMORY = 17, PART = 0x1fffff, PAGE = 128;
/** The periods that the unit takes: 48 to 12 kHz. */
export const PERIOD = [20833, 83332];
export const get7 = (b, at, n) => { let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 128 + b[at + i]; return v; };
export const put7 = (b, at, n, v) => { for (let i = 0; i < n; i++) { b[at + i] = v % 128; v = Math.floor(v / 128); } return b; };
const to7 = (v, n) => put7([], 0, n, v), msg = (cmd, ...l) => Uint8Array.from([...HEAD, ANY, cmd, ...l, 0xf7]);
export const M = {
  arm: () => msg(1), start: () => msg(2), stop: () => msg(3), status: () => msg(4, 0x7f), number: (n) => msg(4, n), clips: () => msg(0x0d), level: () => msg(0x0f), part: (n) => msg(0x0b, n),
  all: (d) => msg(0x0c, ...d.slice(0, 16)),
  /** One setting, by the place of its first byte in the object. */
  one: (d, at) => ({ 0: () => msg(5, d[0]), 1: () => msg(6, ...d.slice(1, 4)), 4: () => msg(7, ...d.slice(4, 8)), 8: () => msg(8, ...d.slice(8, 11)), 11: () => msg(9, ...d.slice(11, 14)), 14: () => msg(0x0a, d[14]), 15: () => msg(0x0b, d[15]), 16: () => msg(4, d[16]) })[at](),
};
export const PLACES = [0, 1, 4, 8, 11, 14, 15];
const LENGTH = { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1, 6: 3, 7: 4, 8: 3, 9: 3, 0x0a: 1, 0x0b: 1, 0x0c: 16, 0x0d: 0, 0x0e: 1, 0x0f: 0, 0x41: 16, 0x42: 2, 0x43: 2 };
const PLACE = { 5: 0, 6: 1, 7: 4, 8: 8, 9: 11, 0x0a: 14, 0x0b: 15 };
export const isOwn = (raw) => raw[0] === 0xf0 && HEAD.every((x, i) => raw[i] === x);
/** -> { kind, ... } of a message that the unit knows, or null. */
export function parse(raw) {
  if (!isOwn(raw)) return null; const cmd = raw[7], b = raw.slice(8, -1), dev = raw[6]; if (b.length !== LENGTH[cmd]) return null;
  if (cmd <= 3) return { kind: ['', 'arm', 'start', 'stop'][cmd] };
  if (cmd === 4) return b[0] < 16 ? { kind: 'number', n: b[0] } : { kind: 'askStatus' };
  if (cmd in PLACE) return { kind: 'one', at: PLACE[cmd], data: b };
  if (cmd === 0x0c) return { kind: 'all', data: b }; if (cmd === 0x0d) return { kind: 'askClips' }; if (cmd === 0x0e) return { kind: 'time', n: b[0] }; if (cmd === 0x0f) return { kind: 'askLevel' };
  if (cmd === 0x42) return { kind: 'clips', n: get7(b, 0, 2) }; if (cmd === 0x43) return { kind: 'level', peak: b[0], db: b[1] };
  return { kind: 'status', dev, pre: b[0], period: get7(b, 1, 3), memory: get7(b, 4, 4), partWords: get7(b, 8, 3), part: b[15], data: b };
}
/** The state after power on. */
export function init() { const d = new Uint8Array(SIZE); d[0] = 4; put7(d, 1, 3, 20833); put7(d, 4, 4, 524288); put7(d, 8, 3, PART); d.set([3, 0, 0, 30, 0, 0], 11); put7(d, MEMORY, 4, 524288); return d; }
/** The settings in a status answer. The unit does not report the length: `length` is what the editor knows of it. */
export function fromStatus(m, length = m.memory) { const d = new Uint8Array(SIZE), b = m.data; d.set(b.slice(0, 4)); put7(d, 4, 4, Math.min(length, m.memory)); d.set(b.slice(8), 8); d[NUMBER] = m.dev; d.set(b.slice(4, 8), MEMORY); return d; }
/** Without the length, which a status does not have. */
export const statusOut = (d) => PLACES.filter((at) => at !== 4).map((at) => M.one(d, at));
export const rateOf = (period) => rateFromPeriod(period);
export const lengthOf = (d) => get7(d, 4, 4), memoryOf = (d) => get7(d, MEMORY, 4), periodOf = (d) => get7(d, 1, 3);
