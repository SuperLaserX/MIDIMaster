// Sampling rates of the MIDI sample dumps of the Yamaha TG500 and SY99, which look the pitch up in the same table (TG500: EPROM 824C8h,
// SY99: IC111 F4B2Ah; here as their search finds the entries). Two entries are wrong, so 16.7 to 21.9 kHz play up to nearly four semitones low.
import { rateFromPeriod } from '../../core/midi/sds.js';

// The longest period in ns of each step, and the pitch it gives, in 1/1024 octave below 48 kHz.
const PITCH = [[20000, -1], [20408, -30], [20833, 0], [21277, 31], [21739, 62], [22222, 95], [22676, 125], [22727, 128], [23256, 162], [23810, 197], [24390, 232], [25000, 269], [25641, 306], [26316, 345], [27027, 384], [27778, 424], [28571, 466], [29412, 509], [30000, 538], [30303, 553], [31250, 599], [32258, 645], [33333, 694], [34483, 744], [35714, 796], [37037, 849], [38462, 905], [40000, 963], [41667, 1024], [43478, 1086], [45351, 1119], [45455, 1152], [47620, 1533], [60000, 1559], [65535, 1623]];
/** The pitch the unit gives a period, in 1/1024 octave below 48 kHz. (Only 16 bits of the period count.) */
export const pitchOf = (period) => PITCH.find((p) => p[0] >= (period & 0xffff))[1];
/** How the unit plays a rate best: the period to send, and how many cents too high (+) or too low (-) it then is. */
export function periodFor(hz) {
  const own = Math.min(65535, Math.round(1e9 / hz)), want = 1024 * Math.log2(48000 / hz), off = (p) => Math.abs(pitchOf(p) - want);
  const near = PITCH.map(([p], i) => Math.max(i ? PITCH[i - 1][0] + 1 : own, Math.min(p, own))); // (of each step the period nearest to the file's own)
  const period = near.reduce((a, p) => (off(p) < off(a) ? p : a), own);
  return { period, cents: Math.round(((want - pitchOf(period)) * 1200) / 1024) };
}
const STEPS = [48000, 44100, 32000, 24000, 22050, 16000], FAR = 40; // (FAR: cents; a file's own rate is offered when the unit is not further off)
/** The rates for a file of hz, for askNew(). time(words): a text. */
export function ratesOf(hz, time = () => '') {
  return [...new Set([hz, ...STEPS])].map((x) => ({ hz: x, ...periodFor(x) })).filter((r) => Math.abs(r.cents) <= FAR)
    .map((r) => ({ ...r, text: (words) => `${time(words)}${Math.abs(r.cents) > 5 ? `, plays ${Math.abs(r.cents)} cents ${r.cents > 0 ? 'high' : 'low'}` : ''}` }));
}
const three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14);
/** A sample dump header taken apart; null: another message. */
export function headerOf(m) {
  if (m[1] !== 0x7e || m[3] !== 1 || m.length !== 21) return null;
  const start = three(m, 13), end = three(m, 16);
  return { n: m[4] | (m[5] << 7), words: three(m, 10), rate: rateFromPeriod(three(m, 7)), bits: m[6], loop: m[19] === 0x7f ? null : { start, end, ...(m[19] === 1 ? { alternate: true } : {}) } };
}
/** A time for the user. */
export const long = (s) => (s < 1.5 ? 'about a second' : s < 90 ? `about ${Math.round(s)} seconds` : `about ${Math.round(s / 60)} minutes`);
