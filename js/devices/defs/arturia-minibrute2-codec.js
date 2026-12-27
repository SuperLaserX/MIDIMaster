// Arturia MiniBrute 2 and 2S 1.0.18 (one program for both): their messages and what the editor keeps of a sequence.
// docs/devices/arturia-minibrute-2.md.
//
// The unit has one bank of 16 sequences in memory. A message names a bank too, but the unit ignores that: the bank must be selected
// first. Selecting another bank stores every used sequence of the old one; so does a pause of 20 s, after which the panel works again.
const HEAD = [0xf0, 0x00, 0x20, 0x6b, 0x7f, 0x42];
export const BANKS = 4, COUNT = 16, TRACKS = 3, STEPS = 64;
/** Where the values are in the editor's bytes: tempo (100ths of a BPM, high byte first), two values, eight per track, then eleven planes of 64 steps. */
export const P = { tempo: 0, swing: 2, gateLength: 3, tracks: 4, type: 0, length: 1, division: 2, direction: 3, root: 4, scale: 5, volts: 6, wave: 7, steps: 28 };
/** The planes of a track: 0 is the notes; 1 and 2 have a value, a second value and whether the step plays. */
export const PLANE = { note: 0, slide: 1, gate: 2, repeat: 3, on0: 4, value1: 5, second1: 6, on1: 7, value2: 8, second2: 9, on2: 10 };
export const SEQUENCE = P.steps + 11 * STEPS, SETTINGS = 128;
export const TYPE = { pitch: 0, gate: 1, velocity: 2, volt: 3, env: 4, lfo: 5 };
export const TIED = 100;
export const trackAt = (what, t) => P.tracks + 8 * t + P[what];
export const stepAt = (plane, i) => P.steps + PLANE[plane] * STEPS + i;

const C = { GET: 0x01, SET: 0x02, READ: 0x0b, DATA: 0x0c, ACK: 0x1c }, BANK = 0x5f, USED = 0x7a, FIRST_BANK = 0x4c, RUN = 16;
export const message = (...b) => [...HEAD, ...b, 0xf7];
export const isOwn = (raw) => !!raw && raw.length > 7 && HEAD.every((v, i) => raw[i] === v) && raw[raw.length - 1] === 0xf7;
export const isAck = (raw) => isOwn(raw) && raw[6] === C.ACK;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** What a step of a Mod track holds, by the track's type: the lowest and highest value and second value. */
export const RANGE = [[[24, 96], [0, 100]], [[1, 100], [1, 4]], [[0, 127], [0, 100]], [[0, 100], [0, 100]], [[1, 100], [1, 100]], [[0, 109], [0, 100]]];
export const rangeOf = (d, t) => RANGE[d[trackAt('type', t)]] ?? RANGE[TYPE.velocity];

/** The pieces of a sequence: { param, idx: after bank and sequence, count, get(d) -> values, put(d, values) }. */
const tempoBytes = (d) => { const v = d[0] << 8 | d[1]; return [v >> 14, v >> 7 & 127, v & 127]; };
const one = (param, offset, limits) => ({ param, idx: [], count: 1, get: (d) => [d[offset]], put: (d, v) => { d[offset] = v[0]; }, limits: () => limits });
const perTrack = (param, what, limits) => ({ param, idx: [], count: TRACKS, get: (d) => [0, 1, 2].map((t) => d[trackAt(what, t)]), put: (d, v) => v.forEach((x, t) => { d[trackAt(what, t)] = x; }), limits: () => limits });
const plane = (param, what, limits) => [0, 1, 2, 3].map((n) => ({ param, idx: [0, n * RUN + 1], count: RUN, get: (d) => Array.from(d.slice(stepAt(what, n * RUN), stepAt(what, n * RUN + RUN))), put: (d, v) => d.set(v, stepAt(what, n * RUN)), limits }));
export const PIECES = [
  perTrack(0x68, 'type', [0, 5]), perTrack(0x63, 'length', [1, STEPS]), perTrack(0x62, 'division', [0, 7]), perTrack(0x61, 'direction', [0, 3]),
  perTrack(0x60, 'root', [0, 127]), perTrack(0x65, 'scale', [0, 7]), perTrack(0x6a, 'volts', [0, 3]), perTrack(0x69, 'wave', [0, 5]),
  one(0x64, P.swing, [50, 75]), one(0x6b, P.gateLength, [0, 4]),
  ...[0x77, 0x78, 0x79].map((param, i) => ({ param, idx: [], count: 1, get: (d) => [tempoBytes(d)[i]], put: (d, v) => { const b = tempoBytes(d); b[i] = v[0]; const x = (b[0] << 14 | b[1] << 7 | b[2]) & 0xffff; d[0] = x >> 8; d[1] = x & 255; } })),
  ...[[0x6c, 'note', () => [24, 96]], [0x6d, 'slide', () => [0, 100]], [0x6e, 'gate', () => [1, TIED]], [0x6f, 'repeat', () => [1, 4]], [0x70, 'on0', () => [0, 1]],
    [0x71, 'value1', (d) => rangeOf(d, 1)[0]], [0x72, 'second1', (d) => rangeOf(d, 1)[1]], [0x73, 'on1', () => [0, 1]],
    [0x74, 'value2', (d) => rangeOf(d, 2)[0]], [0x75, 'second2', (d) => rangeOf(d, 2)[1]], [0x76, 'on2', () => [0, 1]]].flatMap(([param, what, limits]) => plane(param, what, limits)),
];
/** Every value inside what the unit's own panel can set. */
export function cleanSequence(d) {
  const r = Uint8Array.from({ length: SEQUENCE }, (_x, i) => d[i] ?? 0), t = clamp(r[0] << 8 | r[1], 3000, 24000);
  r[0] = t >> 8; r[1] = t & 255; r[trackAt('type', 0)] = TYPE.pitch;
  for (const p of PIECES) if (p.limits) { const l = p.limits(r); p.put(r, p.get(r).map((v) => clamp(v, ...l))); }
  return r;
}
/** The unit's own empty sequence. */
export function initSequence() {
  const d = new Uint8Array(SEQUENCE), fill = (what, v) => d.fill(v, stepAt(what, 0), stepAt(what, STEPS));
  d[0] = 12000 >> 8; d[1] = 12000 & 255; d[P.swing] = 50; d[P.gateLength] = 2;
  for (let t = 0; t < TRACKS; t++) for (const [what, v] of [['type', t ? TYPE.velocity : TYPE.pitch], ['length', 16], ['division', 2], ['root', 60]]) d[trackAt(what, t)] = v;
  fill('note', 60); fill('gate', 50); fill('repeat', 1); fill('value1', 100);
  return d;
}

/** Selects a bank; the unit first stores the one it had. Answered when that is done. */
export const selectBank = (bank) => message(C.READ, 0, BANK, 0, FIRST_BANK + bank, 1);
/** The bank a message selects, as a request, a write or the unit's answer; else null. */
export const bankOf = (raw) => { const b = isOwn(raw) && (raw[6] === C.READ || raw[6] === C.DATA) && raw[8] === BANK ? raw[10] - FIRST_BANK : -1; return b >= 0 && b < BANKS ? b : null; };
const head = (cmd, p, bank, i) => [cmd, 0, p.param, p.idx.length + 1, FIRST_BANK + bank, i + 1, ...p.idx, p.count];
export const askPiece = (p, bank, i) => message(...head(C.READ, p, bank, i));
/** Whether a sequence is used: the unit stores no other. */
const used = { param: USED, idx: [], count: 1 };
export const askUsed = (bank, i) => askPiece(used, bank, i);
export const setUsed = (bank, i, on = true) => message(...head(C.DATA, used, bank, i), on ? 1 : 0);
export const sequenceMessages = (bank, i, data) => { const d = cleanSequence(data); return [...PIECES.map((p) => message(...head(C.DATA, p, bank, i), ...p.get(d))), setUsed(bank, i)]; };
const otherBank = (bank) => (bank ? 0 : 1);
/** Everything that stores a sequence, in order; the last one makes the unit store it at once. */
export const storeMessages = (bank, i, d) => [selectBank(bank), ...sequenceMessages(bank, i, d), selectBank(otherBank(bank))];

const KEY = (param, idx) => `${param}:${idx.join()}`, BY_KEY = new Map([...PIECES, used].map((p) => [KEY(p.param, p.idx), p]));
/** A whole piece of a sequence: { bank, index, piece, values, used (that flag) } or null. */
export function pieceOf(raw) {
  if (!isOwn(raw) || raw[6] !== C.DATA || raw.length < 14) return null;
  const n = raw[9], bank = raw[10] - FIRST_BANK, index = raw[11] - 1, at = 11 + n, piece = n ? BY_KEY.get(KEY(raw[8], Array.from(raw.slice(12, at)))) : null;
  if (!piece || bank < 0 || bank >= BANKS || index < 0 || index >= COUNT || raw[at] !== piece.count || raw.length !== at + piece.count + 2) return null;
  const values = Array.from(raw.slice(at + 1, -1));
  return { bank, index, piece, values, ...(piece === used ? { used: !!values[0] } : {}) };
}
/** The sequences among messages: [{ bank, index, data, used (null: not said), missing: how many pieces }]. */
export function sequencesOf(msgs) {
  const all = new Map();
  for (const m of msgs) {
    const x = pieceOf(m);
    if (!x) continue;
    const key = x.bank * COUNT + x.index;
    if (!all.has(key)) all.set(key, { bank: x.bank, index: x.index, data: initSequence(), used: null, got: new Set() });
    const e = all.get(key);
    if (x.piece === used) e.used = x.used; else { x.piece.put(e.data, x.values); e.got.add(x.piece); }
  }
  return [...all.values()].map(({ got, ...e }) => ({ ...e, missing: PIECES.length - got.size }));
}

export const askSetting = (n) => message(C.GET, 0, 0x41, n);
export const setSetting = (n, v) => message(C.SET, 0, 0x41, n, v);
const MODE = 0x7d; // among the settings, but it says that the panel waits
/** A setting's value, as the unit answers or as it is set: [number, value] or null. */
export const settingOf = (raw) => (isOwn(raw) && raw.length === 12 && raw[6] === C.SET && raw[8] === 0x41 && raw[9] && raw[9] !== MODE ? [raw[9], raw[10]] : null);
/** Tests, calibration and the way into the loader: every other command, never sent. */
export const isService = (raw) => isOwn(raw) && !isAck(raw) && !settingOf(raw) && raw[6] !== C.GET && raw[6] !== C.READ && raw[6] !== C.DATA;
export const isRequest = (raw) => isOwn(raw) && (raw[6] === C.GET || raw[6] === C.READ);
export const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
