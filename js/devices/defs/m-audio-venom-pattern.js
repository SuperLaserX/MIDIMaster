// The notes of a Venom arpeggiator pattern: events of four bytes at 96 ticks a quarter note, a word of zeros at the end
// (user guide, "Arpeggiator Data Format"). Groove model: generic/groove/model.js. What the guide leaves open is kept as it was read.
import { PATTERN_MAX, NAME, nameAt, msg, parse } from './m-audio-venom-data.js';
import { keepReads } from '../generic/groove/keep.js';

export const PPQ = 96, BEND = 'bend', LIMIT = 8 * PPQ; // two bars
const words = (b, order) => { const o = []; for (let i = 0; i + 3 < b.length; i += 4) o.push(order === 'le' ? [b[i + 3] << 8 | b[i + 2], b[i + 1], b[i]] : [b[i] << 8 | b[i + 1], b[i + 2], b[i + 3]]); return o; };
const good = (l) => { let last = 0, n = 0; for (const [t, x, y] of l) { if (!t && !x && !y) return n; if (t < last || t > LIMIT || (x > 127 && y < 128)) return -1; last = t; n++; } return n; };
/** The guide draws the time first. If the bytes make sense only the other way round, the unit keeps its words low byte first. */
export function orderOf(b) { const be = good(words(b, 'be')), le = good(words(b, 'le')); return be < 0 && le < 0 ? null : be <= 0 && le <= 0 ? '' : be >= 0 && le < 0 ? 'be' : le >= 0 && be < 0 ? 'le' : ''; }
/** The byte order that this unit's own patterns showed, or null. */
export const seen = { order: null };
export function learn(b) { const o = orderOf(b); if (o) seen.order = o; return o; }

/** Bytes -> { notes, moves, rest: words that are neither, length, order, size }. */
export function decode(b) {
  const order = learn(b); if (order === null) throw new Error('This pattern does not read as the guide says.');
  const notes = [], moves = [], rest = [], open = new Map(); let end = 0;
  for (const [t, x, y] of words(b, order || seen.order || 'be')) {
    if (!t && !x && !y) break; end = Math.max(end, t); const hi = x & 127, lo = y & 127;
    if (x > 127) { moves.push({ tick: t, ctl: BEND, value: hi << 7 | lo }); continue; }
    if (y > 127) { moves.push({ tick: t, ctl: lo, value: hi }); continue; }
    if (hi) { const o = open.get(lo); if (o) o.gate = Math.max(1, t - o.tick); const n = { tick: t, note: lo, vel: hi, gate: 0 }; open.set(lo, n); notes.push(n); } else if (open.has(lo)) { const n = open.get(lo); n.gate = Math.max(1, t - n.tick); open.delete(lo); } else rest.push([t, x, y]);
  }
  const length = Math.min(LIMIT, Math.max(PPQ, Math.ceil(end / PPQ) * PPQ)); 
  // what stands on the end itself is kept as it is: it can be the unit's mark for the length
  const inside = (e) => e.tick < length || !rest.push(e.ctl === undefined ? [e.tick, e.vel, e.note] : e.ctl === BEND ? [e.tick, 128 | e.value >> 7, 128 | e.value & 127] : [e.tick, e.value, 128 | e.ctl]);
  for (const n of open.values()) { n.gate = Math.max(1, length - n.tick); n.open = true; }
  return { notes: notes.filter(inside), moves: moves.filter(inside), rest, length, order: order || seen.order || 'be', size: b.length };
}
export function encode({ notes, moves, rest = [], order = 'be', size = PATTERN_MAX }) {
  const l = []; for (const n of notes) { l.push([n.tick, n.vel, n.note, 1]); if (!n.open) l.push([n.tick + n.gate, 0, n.note, 0]); } for (const m of moves) l.push(m.ctl === BEND ? [m.tick, 128 | m.value >> 7, 128 | m.value & 127, 0.5] : [m.tick, m.value, 128 | m.ctl, 0.5]); for (const x of rest) l.push([...x, 0]);
  l.sort((a, b) => a[0] - b[0] || a[3] - b[3]); const bytes = l.flatMap(([t, x, y]) => (order === 'le' ? [y, x, t & 255, t >> 8] : [t >> 8, t & 255, x, y]));
  if (bytes.length + 4 > PATTERN_MAX) throw new Error(`Too long: ${l.length} events, the ${NAME} takes 255 in a pattern (each note is two).`); const o = new Uint8Array(Math.max(size, bytes.length + 4)); o.set(bytes); return o;
}
const PART = { key: 'A', label: 'Pattern', kind: 'melodic' };
export const toModel = (x, name = '', channel = 0) => ({ name, ppq: PPQ, length: x.length, timeSig: [4, 4], tempo: 120, swing: 0.5, parts: [{ ...PART, channel }], events: [...x.notes, ...x.moves].map((e) => ({ part: 'A', ...e })), venom: { rest: x.rest, order: x.order, size: x.size, length: x.length } });
export function fromModel(p) {
  const own = p.venom ?? {}, end = Math.min(LIMIT, p.length), notes = [], moves = [];
  for (const e of p.events) { const tick = Math.round(e.tick); if (tick < 0 || tick >= end) continue; if (e.ctl !== undefined) moves.push({ tick, ctl: e.ctl, value: e.value }); else notes.push({ tick, note: e.note, vel: Math.max(1, Math.min(127, Math.round(e.vel))), gate: Math.max(1, Math.min(end - tick, Math.round(e.gate))), ...(e.open ? { open: true } : {}) }); }
  // a word of the unit's own at the old end goes with the end
  return encode({ notes, moves, rest: (own.rest ?? []).map(([t, x, y]) => [t === own.length ? end : t, x, y]).filter(([t]) => t <= end), order: own.order ?? seen.order ?? 'be', size: own.size });
}
const empty = () => toModel({ notes: [], moves: [], rest: [], length: 4 * PPQ, order: seen.order ?? 'be', size: PATTERN_MAX });
const lane = (ctl) => (ctl === BEND ? { key: BEND, label: 'Pitch bend', min: 0, max: 16383, format: (v) => String(v - 8192) } : { key: ctl, label: ctl === 1 ? 'Mod wheel' : `CC ${ctl}`, min: 0, max: 127 });

/** readStored(api, kind, bank, n) -> bytes; put(api, message): sent and taken; keepOld(api, messages): Put back. */
export function groove({ readStored, put, keepOld }) {
  const channel = (api) => (api?.ctx?.channel ?? 0) & 15;
  return {
    pages: ['pattern'], ppq: PPQ, noteOctave: -2, parts: [PART],
    patterns: keepReads({
      label: 'Pattern', banks: [[1, 'A (factory)'], [2, 'B']], count: 128, slotLabel: (_b, i) => String(i), writable: (b) => Number(b) === 2, empty,
      read: async (api, b, i) => { const bytes = await readStored(api, 'notes', Number(b), i), head = await readStored(api, 'header', Number(b), i); return toModel(decode(bytes), nameAt(head, 10), channel(api)); },
      write: async (api, b, i, p) => {
        const old = await readStored(api, 'notes', Number(b), i); if (!learn(old) && !seen.order) learn(await readStored(api, 'notes', 1, 0));
        const own = p.venom?.order === seen.order || !seen.order ? p : { ...p, venom: { ...p.venom, order: seen.order } }, m = msg.stored('notes', Number(b), i, fromModel(own)); await keepOld(api, [m]); await put(api, m);
        const back = await readStored(api, 'notes', Number(b), i), want = parse(m).data; if (want.some((x, k) => x !== back[k])) throw new Error(`Pattern ${i} did not read back as sent. Use Put back on the Pattern settings page.`); return [];
      },
      grids: [[24, '1/16'], [12, '1/32'], [16, '1/16 triplet'], [32, '1/8 triplet'], [48, '1/8'], [96, '1/4']], lengthTicks: true, lengths: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n * PPQ, `${n} beat${n > 1 ? 's' : ''}`]), limits: { grid: 1, length: LIMIT, maxEvents: 127, velocity: [1, 127] },
      note: (b) => (Number(b) === 1 ? 'Bank A cannot be written.' : 'Mode, root note and name are on the Pattern settings page. The guide does not say where the unit keeps the length of a pattern: listen to the loop after Send.'),
    }, { key: (b, i) => `notes${b}:${i}`, why: 'Stop the pattern on the Venom, then select Get' }),
    motion: { controls: (p) => { const l = new Set([1, BEND, ...(p?.events ?? []).filter((e) => e.ctl !== undefined).map((e) => e.ctl)]); return [...l].map(lane); } },
    transport: { tempo: { min: 50, max: 300, step: 1 }, unit: false, clock: 'none', note: `The editor plays the pattern on the MIDI channel of the Connect page. The ${NAME} plays it by its keys.` },
    preview: { label: 'Editor plays', channel: (part) => part.channel ?? 0, knob: (_part, ctl, value, ch) => (ctl === BEND ? [[0xe0 | ch, value & 127, value >> 7]] : [[0xb0 | ch, ctl, value]]) },
    record: { live: { ctl: (_part, b) => ((b[0] & 0xf0) === 0xe0 ? { ctl: BEND, value: b[2] << 7 | b[1] } : (b[0] & 0xf0) === 0xb0 && b[1] < 120 ? { ctl: b[1], value: b[2] } : null) } },
  };
}
