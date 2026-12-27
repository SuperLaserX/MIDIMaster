// Arturia DrumBrute 1.2.1: its messages and what the editor keeps of a pattern. docs/devices/arturia-drumbrute.md.
//
// A pattern travels in 80 pieces, each a run of values of one kind (hits of a drum, their velocities ...). The unit has one buffer
// for this: a request loads the pattern named into it; a write to another pattern first stores the old one and then changes what is
// in the buffer, the OLD pattern's data. 0.5 s after the last message the buffer goes to the memory. So a pattern is always asked for
// before it is written, it is written whole, and nothing else is asked for until it is stored.
const HEAD = [0xf0, 0x00, 0x20, 0x6b, 0x7f, 0x42];
export const BANKS = 4, COUNT = 16, TRACKS = 17, STEPS = 64;
/** Where the values are in the editor's bytes: tempo (100ths of a BPM, high byte first), pattern values, five per drum, then four planes of 17 x 64 steps. */
export const P = { tempo: 0, swing: 2, random: 3, division: 4, poly: 5, tracks: 6, last: 0, trackSwing: 1, trackRandom: 2, ownSwing: 3, ownRandom: 4, steps: 91 };
export const PLANE = { on: 0, velocity: 1, repeat: 2, shift: 3 };
export const PATTERN = P.steps + 4 * TRACKS * STEPS, SETTINGS = 128;
export const trackAt = (what, t) => P.tracks + 5 * t + P[what];
export const stepAt = (plane, t, i) => P.steps + (PLANE[plane] * TRACKS + t) * STEPS + i;

const C = { GET: 0x01, SET: 0x02, READ: 0x0b, DATA: 0x0c, ACK: 0x1c };
export const message = (...b) => [...HEAD, ...b, 0xf7];
const own = (raw) => !!raw && raw.length > 8 && HEAD.every((v, i) => raw[i] === v) && raw[raw.length - 1] === 0xf7;
export const isOwn = own;
export const isAck = (raw) => own(raw) && raw[6] === C.ACK;

/** The pieces of a pattern: { param, idx: drum and first step after bank and pattern, count, get(d) -> values, put(d, values) }. */
const lo = [0x50, 0x51, 0x52], bytesOf = (d) => { const v = d[0] << 8 | d[1]; return [v >> 14, v >> 7 & 127, v & 127]; };
const one = (param, offset, limits) => ({ param, idx: [], count: 1, get: (d) => [d[offset]], put: (d, v) => { d[offset] = v[0]; }, limits });
const perTrack = (param, what, limits) => ({ param, idx: [1], count: TRACKS, get: (d) => Array.from({ length: TRACKS }, (_x, t) => d[trackAt(what, t)]), put: (d, v) => v.forEach((x, t) => { d[trackAt(what, t)] = x; }), limits });
const plane = (param, what, t, limits) => ({ param, idx: [t + 1, 1], count: STEPS, get: (d) => Array.from(d.slice(stepAt(what, t, 0), stepAt(what, t, STEPS))), put: (d, v) => d.set(v, stepAt(what, t, 0)), limits });
export const PIECES = [
  ...lo.map((param, i) => ({ param, idx: [], count: 1, get: (d) => [bytesOf(d)[i]], put: (d, v) => { const b = bytesOf(d); b[i] = v[0]; const x = (b[0] << 14 | b[1] << 7 | b[2]) & 0xffff; d[0] = x >> 8; d[1] = x & 255; } })),
  one(0x64, P.swing, [50, 75]), one(0x61, P.random, [0, 100]), one(0x62, P.division, [0, 4]), one(0x65, P.poly, [0, 1]),
  perTrack(0x63, 'last', [1, STEPS]), perTrack(0x6c, 'trackSwing', [50, 75]), perTrack(0x6d, 'trackRandom', [0, 100]), perTrack(0x6e, 'ownSwing', [0, 1]), perTrack(0x6f, 'ownRandom', [0, 1]),
  ...Array.from({ length: TRACKS }, (_x, t) => [plane(0x69, 'on', t, [0, 1]), plane(0x6a, 'velocity', t, [1, 127]), plane(0x6b, 'repeat', t, [1, 4]), plane(0x68, 'shift', t, [0, 100])]).flat(),
];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Every value inside what the unit's own panel can set. */
export function cleanPattern(d) {
  const r = Uint8Array.from({ length: PATTERN }, (_x, i) => d[i] ?? 0), t = clamp(r[0] << 8 | r[1], 3000, 30000);
  r[0] = t >> 8; r[1] = t & 255;
  for (const p of PIECES) if (p.limits) p.put(r, p.get(r).map((v) => clamp(v, ...p.limits)));
  return r;
}
/** The unit's own empty pattern. */
export function initPattern() {
  const d = new Uint8Array(PATTERN);
  d[0] = 12000 >> 8; d[1] = 12000 & 255; d[P.swing] = 50; d[P.division] = 2;
  for (let t = 0; t < TRACKS; t++) { d[trackAt('last', t)] = 16; d[trackAt('trackSwing', t)] = 50; }
  d.fill(100, stepAt('velocity', 0, 0), stepAt('repeat', 0, 0)); d.fill(1, stepAt('repeat', 0, 0), stepAt('shift', 0, 0)); d.fill(50, stepAt('shift', 0, 0));
  return d;
}
const place = (bank, i) => [0x1a + bank, i + 1];
const head = (cmd, p, bank, i) => [cmd, 0, p.param, p.idx.length + 1, ...place(bank, i), ...p.idx, p.count];
export const askPiece = (p, bank, i) => message(...head(C.READ, p, bank, i));
/** Loads a pattern into the unit's buffer. */
export const askPattern = (bank, i) => askPiece(PIECES[6], bank, i);
export function patternMessages(bank, i, data) { const d = cleanPattern(data); return PIECES.map((p) => message(...head(C.DATA, p, bank, i), ...p.get(d))); }
/** One value written alone: after it the unit also renews the copy it plays from, which the pieces do not do. */
export const renew = (bank, i, d) => message(0x21, 0, 0x65, ...place(bank, i), d[P.poly] ? 1 : 0);
export const isRenew = (raw) => own(raw) && raw[6] === 0x21 && raw[8] === 0x65;
/** Everything that stores a pattern, in order. */
export const storeMessages = (bank, i, d) => [askPattern(bank, i), ...patternMessages(bank, i, d), renew(bank, i, d)];

const KEY = (param, idx) => `${param}:${idx.join()}`, BY_KEY = new Map(PIECES.map((p) => [KEY(p.param, p.idx), p]));
/** A whole piece of a pattern: { bank, index, piece, values } or null. */
export function pieceOf(raw) {
  if (!own(raw) || raw[6] !== C.DATA || raw.length < 14) return null;
  const n = raw[9], bank = raw[10] - 0x1a, index = raw[11] - 1, idx = Array.from(raw.slice(12, 10 + n + 1)), piece = BY_KEY.get(KEY(raw[8], idx)), at = 10 + n + 1;
  if (!piece || bank < 0 || bank >= BANKS || index < 0 || index >= COUNT || raw[at] !== piece.count || raw.length !== at + 1 + piece.count + 1) return null;
  return { bank, index, piece, values: Array.from(raw.slice(at + 1, -1)) };
}
/** The patterns among messages: [{ bank, index, data, missing: how many pieces }]. */
export function patternsOf(msgs) {
  const all = new Map();
  for (const m of msgs) {
    const x = pieceOf(m);
    if (!x) continue;
    const key = x.bank * COUNT + x.index;
    if (!all.has(key)) all.set(key, { bank: x.bank, index: x.index, data: initPattern(), got: new Set() });
    const e = all.get(key); x.piece.put(e.data, x.values); e.got.add(x.piece);
  }
  return [...all.values()].map(({ got, ...e }) => ({ ...e, missing: PIECES.length - got.size }));
}

export const askSetting = (n) => message(C.GET, 0, 0x41, n);
export const setSetting = (n, v) => message(C.SET, 0, 0x41, n, v);
/** A setting's value, as the unit answers or as it is set: [number, value] or null. */
export const settingOf = (raw) => (own(raw) && raw.length === 12 && raw[6] === C.SET && raw[8] === 0x41 && raw[9] ? [raw[9], raw[10]] : null);
/** Tests of the panel and the way into the loader, all under "set": never sent. */
export const isService = (raw) => own(raw) && raw[6] === C.SET && raw[8] !== 0x41;
export const isRequest = (raw) => own(raw) && (raw[6] === C.GET || raw[6] === C.READ);
export const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
