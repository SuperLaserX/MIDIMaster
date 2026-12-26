// Lexicon 300 (software 3.00) and 300L (3.5L): records, texts and messages, read from their EPROMs and run in an emulator.
// A setup is 36 bytes: name, the numbers of its two effects, meters, LFO, levels and mixes, 2 patches of 6 bytes. An effect is 106 bytes: name,
// algorithm, up to 34 settings (words, the high byte first), 4 patches. Details: docs/devices/lexicon-300.md.
import { ALGORITHMS, TEXTS, TIMES, FACTORY } from './lexicon-300-data.js';

export const SETUP = 36, EFFECT = 106, NAME = 12, USER = 50, MARK = [0x9b, 0xd6, 0x6b, 0xd9];
const range = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const table = Object.fromEntries(Object.entries(TEXTS).map(([k, t]) => [k, t.split('|')]));
/** What differs between the two models. */
export const MODELS = {
  300: { key: '300', words: 52, setups: 100, effects: 100, center: 2047, scale: [0xbf, 0x0f], mapMode: 11, start: 0 },
  '300L': { key: '300L', words: 66, setups: 150, effects: 160, center: 2056, scale: [0xc0, 0x08], mapMode: 11, start: 10 },
};
for (const m of Object.values(MODELS)) { const f = FACTORY[m.key]; Object.assign(m, { setupNames: f.setups.split('|'), effectNames: f.effects.split('|'), algs: [...f.alg].map((c) => parseInt(c, 16)), live: m.effects + 52 }); }
/** Algorithm number -> { id, name, what, split, settings: [{ n, label, group, count, kind, start }] } */
export const ALGOS = ALGORITHMS.map(([id, name, what, count, text]) => ({ id, name, what, count, split: id > 4, settings: text.split('\n').map((l) => { const [n, label, group, c, kind, start] = l.split('~'); return { n: Number(n), label, group, count: Number(c), kind, start: Number(start) }; }) }));
export const algo = (d) => ALGOS[d?.[13]];
export const word = (d, at) => d[at] << 8 | d[at + 1];
export const setWord = (d, at, v) => { d[at] = v >> 8 & 255; d[at + 1] = v & 255; };
export const settingAt = (n) => 14 + 2 * n;

// ------------------------------------------------------------------ the text of a value
const val = (d, n, or) => (d ? word(d, settingAt(n)) : or), signed = (v) => (v > 0 ? `+${v}` : String(v));
/** Reverb time and spread follow the room size while they are linked (always in Random Ambience). */
const room = (d) => { const id = d ? d[13] : 0, v = val(d, 0, 40); return id === 6 ? 16 + v : 16 + Math.floor(v * 9 / 4); };
const linked = (d) => { const id = d ? d[13] : 0; return id === 1 || !val(d, id === 6 ? 9 : 9, 0); };
const samples = (n) => `${n} sample${n === 1 ? '' : 's'} (${(Math.floor(n * 10 / 48) / 10).toFixed(1)} ms)`;
const part = (v, last) => (v ? v === last ? null : Math.floor(v * 100 / (last + 1)) : null);
const wanderSteps = (v) => (v > 50 ? (v - 50) * 8 + 130 : v > 30 ? (v - 30) * 4 + 50 : v > 10 ? (v - 10) * 2 + 10 : v);
const KINDS = {
  n: (v) => String(v), size: (v) => `${(Math.floor(40 + 360 * v / 64) / 10).toFixed(1)} m`, pct: (v) => `${signed(v - 99)} %`,
  time: (v, d) => { const t = TIMES[v] + 5, ms = linked(d) ? Math.floor(t * room(d) / 160) : t; return `${(Math.floor(ms / 10) / 100).toFixed(2)} s`; },
  timea: (v, d) => `${(Math.floor((TIMES[v] + 5) * room(d) / 160 / 10) / 100).toFixed(2)} s`,
  spread: (v, d) => String(linked(d) ? Math.floor(v * room(d) / 160) : v), ms2: (v) => `${2 * v} ms`, ms10: (v) => `${10 * v} ms`, fine: samples, smp1: samples, smp4: (v) => `${4 * v} samples (${(Math.round(5 * v / 6) / 10).toFixed(1)} ms)`,
  wander: (v) => { const us = 21 * wanderSteps(v); return us < 10000 ? `${us} us` : `${(Math.floor(us / 100) / 10).toFixed(1)} ms`; },
  back: (v) => (v ? v === 127 ? 'Full' : `${part(v, 127)} %` : 'Off'), chance: (v) => (v ? v === 99 ? 'Full' : `${v} %` : 'Off'), pan: (v) => (v ? v === 127 ? 'Right' : `${part(v, 127)} % right` : 'Left'),
  pan101: (v) => (v ? v >= 100 ? 'Right' : `${v - 1} % right` : 'Left'), mix: (v) => (v ? v === 127 ? 'Effect only' : `${part(v, 127)} % effect` : 'Dry only'), expand: (v) => `${(Math.floor(100 * (1 + v / 32)) / 100).toFixed(2)} : 1`,
  lfo: (v) => (v ? `${(v * 0.04).toFixed(2)} Hz` : 'Off'), io: (v) => (v === 100 ? '0.0 dB' : `${v > 100 ? '+' : ''}${((v - 100) / 10).toFixed(1)} dB`),
};
export const textOf = (s, v, d = null) => (s.kind.startsWith('t:') ? table[s.kind.slice(2)][v] ?? String(v) : KINDS[s.kind](v, d));
/** Kinds whose text depends on other settings. */
export const MOVES = new Set(['time', 'timea', 'spread']);
/** Texts for a list: a step that shows the same as an earlier one gets a number. */
export function listOf(s, d = null) { const seen = new Map(); return range(s.count).map((v) => { const t = textOf(s, v, d), n = (seen.get(t) || 0) + 1; seen.set(t, n); return [v, n > 1 ? `${t} (${n})` : t]; }); }

// ------------------------------------------------------------------ patches: source, destination, scale (high 8 bits), threshold, value, value and scale (low 4 bits)
export const SOURCES = ['Off', 'Controller 0', 'Mod wheel', 'Breath', 'Controller 3', 'Foot pedal', 'Portamento time', 'Volume', 'Balance', 'Controller 9', 'Pan', 'Expression', ...range(4).map((i) => `Controller ${12 + i}`), ...range(4).map((i) => `General controller ${1 + i}`), ...range(12).map((i) => `Controller ${20 + i}`),
  'Sustain pedal', 'Portamento switch', 'Sostenuto pedal', 'Soft pedal', ...range(12).map((i) => `Switch ${68 + i}`), ...range(4).map((i) => `General controller ${5 + i}`), ...range(12).map((i) => `Switch ${84 + i}`), 'Pitch bend', 'Aftertouch', 'Last note', 'Last velocity', 'MIDI clock', 'Soft knob', 'Left meter', 'Right meter', 'LFO'];
export const patchAt = (d, i) => (d.length === SETUP ? 24 : 82) + 6 * i;
export const scaleOf = (d, i) => { const a = patchAt(d, i); return d[a + 2] << 4 | d[a + 5] & 15; };
export const setScale = (d, i, v) => { const a = patchAt(d, i); d[a + 2] = v >> 4 & 255; d[a + 5] = d[a + 5] & 0xf0 | v & 15; };
export const percentOf = (m, v) => Math.round((v - m.center) / 10.24), scaleFrom = (m, pct) => clamp(m.center + Math.round(pct * 10.24), 0, 4095);

// ------------------------------------------------------------------ records
export const nameOf = (d) => String.fromCharCode(...range(NAME).map((i) => d[i])).split('\0')[0].replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const setName = (d, t) => { const s = String(t ?? '').replace(/[^\x20-\x7e]/g, ' ').slice(0, NAME).padEnd(NAME); for (const i of range(NAME)) d[i] = s.charCodeAt(i); d[NAME] = 0; };
const clearPatches = (m, d, n) => { for (const i of range(n)) { const a = patchAt(d, i); d.set([0, d.length === SETUP ? m.start : 0, m.scale[0], 0, 0, m.scale[1]], a); } };
/** Settings that no page of the unit shows, with the value that its own programs have. */
const UNSHOWN = { 0: { 1: 127, 26: 25 }, 1: { 1: 127, 11: 25 }, 2: { 1: 127, 26: 25, 31: 25 }, 3: { 27: 25 }, 4: { 1: 127, 2: 25, 4: 2, 5: 1 } };
export function startEffect(m, id, name = 'INIT') { const d = new Uint8Array(EFFECT); setName(d, name); d[13] = id; for (const s of ALGOS[id].settings) setWord(d, settingAt(s.n), s.start); for (const [n, v] of Object.entries(UNSHOWN[id] ?? {})) setWord(d, settingAt(Number(n)), v); clearPatches(m, d, 4); return d; }
/** The pitch shift of the 300: interval, fine and glide are one value there. A change of one sets the others as the unit does. The 300L keeps them apart. */
const GLIDE = [0, 4, 8, 12, 17, 21, 27, 32, 38, 44, 50, 57, 64, 72, 80, 88, 97, 107, 117, 128, 139, 151, 164, 178, 192, 207, 223, 240, 259, 278, 298, 320, 342, 367, 392, 419, 447], TRIO = ['t:pitch', 't:cents', 't:glide'];
export function linkPitch(d, s) {
  const k = TRIO.indexOf(s.kind); if (k < 0) return;
  const all = TRIO.map((t) => algo(d).settings.filter((x) => x.kind === t)), side = all[k].findIndex((x) => x.n === s.n), [i, f, g] = all.map((l) => settingAt(l[side].n));
  const v = k === 2 ? word(d, g) : Math.max(0, Math.min(446, GLIDE[word(d, i)] + word(d, f) - 32)), near = Math.min(v, 446), at = near < 192 ? GLIDE.findIndex((x) => x >= near) : GLIDE.findLastIndex((x) => x <= near);
  setWord(d, g, v); setWord(d, i, at); setWord(d, f, 32 + near - GLIDE[at]);
}
export const configOf = (d) => d[15] >> 6;
/** A single, dual or cascade setup with levels that pass the sound. */
export function startSetup(m, config = 0, name = 'INIT') {
  const d = new Uint8Array(SETUP); setName(d, name); d[13] = config ? m.algs.findIndex((a) => a > 4) : 0; d[14] = config ? d[13] : 0; d[15] = config << 6 | (config === 0 ? 2 | 2 << 2 : 2 | 2 << 2);
  d.set(config === 0 ? [25, 64, 25, 64, 127, 0] : config === 1 ? [25, 0, 25, 127, 127, 127] : [25, 51, 99, 127, 127, 127], 18); clearPatches(m, d, 2); return d;
}
/** The levels of a setup: byte of the record, parameter of the unit, label, kind and count, by configuration. */
export const LEVELS = [
  [[18, 10, 'Analog level', 't:level26', 26], [19, 4, 'Analog balance', 'pan', 128], [20, 11, 'Digital level', 't:level26', 26], [21, 5, 'Digital balance', 'pan', 128], [22, 7, 'Mix', 'mix', 128]],
  [[18, 10, 'Input level A', 't:level26', 26], [19, 4, 'Input balance A', 'pan', 128], [20, 11, 'Input level B', 't:level26', 26], [21, 5, 'Input balance B', 'pan', 128], [22, 8, 'Mix A', 'mix', 128], [23, 9, 'Mix B', 'mix', 128]],
  [[18, 10, 'Input level', 't:level26', 26], [19, 4, 'Input balance', 'pan101', 101], [20, 6, 'Feedback', 'pct', 199], [21, 8, 'Mix A', 'mix', 128], [22, 9, 'Mix B', 'mix', 128], [23, 7, 'Mix of the whole', 'mix', 128]],
].map((l) => l.map(([at, n, label, kind, count]) => ({ at, n, label, kind, count })));
/** All values of a setup that have their own message: [parameter, value]. The unit needs them after a bulk load. */
export const setupValues = (d) => [[0, d[15] >> 2 & 3], [1, d[15] & 3], [18, d[15] >> 4 & 3], [30, d[16]], [19, d[17]], ...(LEVELS[configOf(d)] || LEVELS[0]).map((l) => [l.n, d[l.at]])];
export const patchValues = (d) => [0, 1].flatMap((i) => { const at = patchAt(d, i), n = 20 + 5 * i; return [[n, d[at]], [n + 1, d[at + 1]], [n + 2, scaleOf(d, i)], [n + 3, d[at + 3]]]; });

// ------------------------------------------------------------------ messages
const nib = (b) => Array.from(b).flatMap((x) => [x & 15, x >> 4]), sum = (b) => b.reduce((a, x) => a + x, 0) & 127, head = (cls, ch) => [0xf0, 6, 3, cls << 4 | ch & 15];
const bulk = (cls, sub, reg, data, ch) => { const b = nib([...data, ...MARK]); return [...head(cls, ch), sub, reg, data.length + 4, ...b, sum(b), 0xf7]; };
export const liveMessage = (what, d, ch = 0) => bulk(0, { setup: 0x32, A: 0x33, B: 0x34 }[what], 0, d, ch);
export const storeMessage = (d, reg, ch = 0) => bulk(1, d.length === SETUP ? 0x20 : 0x30, reg, d, ch);
export const mapMessage = (i, kind, n, ch = 0) => bulk(0, 0x40, i, [kind, n], ch);
const bcd = (v) => Math.floor(v / 10) << 4 | v % 10;
/** The only kind of event that the unit takes over MIDI: load an effect into machine A at a time. */
export const eventMessage = (i, [h, mi, s, f], n, ch = 0) => bulk(0, 0x20, i, [0, 0, bcd(h), bcd(mi), bcd(s), bcd(f), 0, 0, 0, 0, 0, 0, 0, n], ch);
/** One value. Tables: 0 unit, 1 selection, 2 setup, 3 effect A, 4 effect B, 5 and 6 their patches. */
export const valueMessage = (tab, n, v, ch = 0) => [...head(2, ch), 0x10 | tab, n, v & 127, v >> 7 & 127, 0xf7];
export const request = (op, sub = 0, n = 0, ch = 0) => [...head(4, ch), sub, op, n & 127, n >> 7 & 127, 0xf7];
export const ASK = { factorySetup: 4, factoryEffect: 5, userSetup: 6, userEffect: 7, live: 9, allMap: 10, map: 11, allEvents: 12, event: 13, value: 14, limit: 15, count: 16 };
export const askLive = (what, ch) => request(ASK.live, { setup: 2, A: 3, B: 4 }[what], 0, ch), askValue = (tab, n, ch) => request(ASK.value, tab, n, ch);
export function parse(raw) {
  if (!raw || raw[0] !== 0xf0 || raw.at(-1) !== 0xf7) return null;
  if (raw[1] === 0x7e && raw[3] === 4 && raw[4] === 7 && raw.length === 33 && raw[11] === 0x0a && raw[12] === 6 && raw[13] === 0 && raw[14] === 3) return { kind: 'event', ch: raw[2], ok: true, index: raw[10], time: Array.from(raw.slice(5, 9)), type: raw[16], number: raw[18] | raw[19] << 4, frames: raw[22] | raw[23] << 4, data: Uint8Array.from([...raw.slice(5, 9), raw[16], raw[18] | raw[19] << 4]) };
  if (raw[1] !== 6 || raw[2] !== 3 || raw.length < 7) return null;
  const cls = raw[3] >> 4, ch = raw[3] & 15, sub = raw[4], m = { cls, ch, sub, ok: false };
  for (let i = 4; i < raw.length - 1; i++) if (raw[i] > 127) return null;
  if (cls < 2) {
    const n = raw[6], b = Array.from(raw.slice(7, -2)), type = sub >> 4; m.reg = raw[5];
    m.kind = cls ? (type === 2 || type === 0 || type === 4 ? 'setup' : 'effect') : type === 3 ? (sub === 0x32 ? 'liveSetup' : 'liveEffect') : type === 4 ? 'map' : type === 2 ? 'time' : 'old';
    m.factory = cls === 1 && type >= 4; m.at = sub === 0x34 ? 'B' : 'A';
    const size = { setup: SETUP, liveSetup: SETUP, effect: EFFECT, liveEffect: EFFECT, map: 2, time: 14 }[m.kind];
    if (!size || (cls === 1 && ![2, 3, 4, 5].includes(type)) || (cls === 0 && type === 3 && (sub < 0x32 || sub > 0x34))) return { ...m, kind: 'old' };
    const all = range(b.length >> 1).map((i) => b[2 * i] & 15 | (b[2 * i + 1] & 15) << 4);
    m.ok = n === size + 4 && b.length === 2 * n && sum(b) === raw.at(-2) && MARK.every((x, i) => x === all[size + i]); if (m.ok) m.data = Uint8Array.from(all.slice(0, size));
    return m;
  }
  if (cls === 2) return { ...m, kind: 'value', ok: raw.length === 9, form: sub >> 4, table: sub & 15, n: raw[5], value: sub >> 4 ? raw[6] | raw[7] << 7 : raw[6] << 7 | raw[7] };
  if (cls === 4) return { ...m, kind: 'request', ok: raw.length === 9, op: raw[5], n: raw[6] | raw[7] << 7 };
  return { ...m, kind: cls === 5 ? 'info' : 'other', op: raw[6] };
}
/** Messages that the editor never sends. */
export function harmful(raw) {
  const m = parse(raw); if (!m) return raw?.[0] === 0xf0 && raw[1] === 6 && raw[2] === 3 ? 'This message is damaged.' : '';
  if (m.kind === 'event' || m.kind === 'request') return '';
  if (m.kind === 'other') return 'This message writes on the display of the unit.';
  if (m.kind === 'old') return 'This is an old form of a message. The editor does not send it.';
  if (!m.ok) return m.kind === 'info' ? 'This is an answer of the unit.' : 'This message is damaged.';
  if (m.factory) return 'This is a factory program. The unit has it already.';
  if (m.cls === 1 && m.reg >= USER) return 'The unit has only 50 registers of this kind.';
  if (m.data?.length === EFFECT && !algo(m.data)) return 'The unit does not know this algorithm.';
  if (m.data?.length === SETUP && configOf(m.data) === 3) return 'The unit refuses a cascade from B to A.';
  if (m.kind === 'value' && !m.table && m.n === 43 && m.value) return 'This value locks the panel of the unit.';
  return '';
}
