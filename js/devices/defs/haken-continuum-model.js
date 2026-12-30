// Haken Audio EaganMatrix: a preset as bytes, and the messages that carry it. Numbers from HakenMidi.h (firmware 10.81), the maker's
// own description of the protocol; the start values from the 958 factory presets in its present file form, which leave them out.
// docs/devices/haken-continuum.md
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export const FORMULAS = 44, ROWS = 17, COLS = 61, POINTS = 48, MACROS = 90, NAME = 32, TEXT = 256;
let next = 0; const place = (n) => { const at = next; next += n; return at; };
/** Where each part of a preset lies. FORM: 128 settings for each formula, numbered from 1. CELL: value, hundredths, ten-thousandths. */
export const AT = { NAME: place(NAME), TEXT: place(TEXT), CC: place(128), HI: place(MACROS), LO: place(MACROS), MAT: place(128), GRAPH: place(3 * POINTS), KIN: place(48), BIQ: place(48), CONV: place(30), TRIM0: place(48), TRIM1: place(48), FORM: place((FORMULAS + 1) * 128), CELL: place(ROWS * COLS * 3), FSEL: place(1), RSEL: place(1), CSEL: place(1), LOCHI: place(1), LOCLO: place(1), LOCPC: place(1) };
export const SIZE = next;
export const formAt = (f, id) => AT.FORM + f * 128 + id, cellAt = (r, c) => AT.CELL + 3 * (r * COLS + c);

// ---------------------------------------------------------------- start values
export const FORM_START = { 1: 3, 2: 3, 3: 3, 41: 3, 44: 60, 48: 40, 49: 12, 53: 2, 54: 10, 57: 3, 61: 12, 62: 2, 82: 40, 85: 1, 101: 3, 123: 12, 124: 1 };
export const MAT_START = { 11: 1, 18: 127, 20: 127, 24: 127, 26: 127, 27: 0, 28: 1, 29: 3, 30: 6, 31: 7, 32: 12, 36: 63, 39: 7, 40: 96, 41: 74, 42: 70, 43: 126, 44: 60, 45: 60, 52: 64, 53: 66, 54: 48, 75: 5, 76: 5 };
export const CC_START = { 10: 64, 18: 64, 20: 40, 21: 40, 22: 40, 23: 40, 24: 64, 26: 64, 27: 127, 67: 127, 68: 127, 77: 127, 79: 127, 83: 64, 84: 64, 90: 127, 91: 64, 92: 64, 95: 40, 96: 40, 8: 60 };
const KIN1 = [0, 50, 0, 0, 50, 0, 0, 50, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 64, 64, 0, 0, 0], BIQ1 = [0, 0, 0, 0, 50, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 1, 3, 6, 5, 8, 0];
const CONV_START = [0, 0, 0, 0, 6, 7, 8, 6, 127, 127, 127, 127, ...Array(8).fill(64), ...Array(8).fill(127), 0, 0];
/** An empty preset: nothing is connected. */
export function emptyPreset() {
  const d = new Uint8Array(SIZE); d.set([...KIN1, ...KIN1], AT.KIN); d.set([...BIQ1, ...BIQ1], AT.BIQ); d.set(CONV_START, AT.CONV); d.fill(48, AT.GRAPH + POINTS, AT.GRAPH + 3 * POINTS); d.fill(64, AT.HI + 6, AT.HI + MACROS);
  for (const [k, v] of Object.entries(CC_START)) d[AT.CC + Number(k)] = v; for (const [k, v] of Object.entries(MAT_START)) d[AT.MAT + Number(k)] = v;
  for (let f = 1; f <= FORMULAS; f++) for (const [k, v] of Object.entries(FORM_START)) d[formAt(f, Number(k))] = v;
  d[AT.FSEL] = 1; return d;
}
const EMPTY = emptyPreset();

// ---------------------------------------------------------------- which settings belong to a preset
/** The settings of a formula in the order in which the unit writes them: a choice or a sign goes before the value that it changes. */
export const FORM_IDS = [50, 40, 39, 12, 68, 1, 2, 3, 56, 100, 57, 101, 8, 9, 11, 7, 10, 121, 123, 4, 5, 43, 49, 6, 53, 54, 60, 61, 125, 41, 85, 55, 62, 27, 28, 29, 38, 119, 66, 118, 67, 117, 124, 44, 112, 13, 42, 14, 73, 15, 45, 16, 75, 17, 46, 18, 76, 19, 51, 20, 77, 21, 52, 22, 78, 23, 58, 24, 79, 25, 59, 26, 80, 63, 96, 81, 97, 48, 82];
/** Settings of the matrix part. Not here: the ones of the unit itself (12, 13, 56-58, 61, 109-111, 125), internal ones and copies of analyses (126, 127). */
export const MAT_IDS = [1, 2, 6, 5, 7, 9, 10, 11, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 35, 36, 38, 39, 40, 41, 43, 44, 45, 46, 48, 52, 53, 54, 60, 62, 63, 64, 65, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108];
/** The settings of the unit: they are read, and changed only on the page Unit. */
export const UNIT_IDS = [12, 13, 56, 57, 58, 61, 111];
/** Controllers of a preset on MIDI channel 1. */
export const PRESET_CC = [26, 18, 19, 8, 9, 25, 28, 10, 65, 76, 77, 78, 79, 83, 84, 85, 24, 20, 21, 22, 23, 95, 96, 90, 91, 92, 93], TUNING = 51, READ_CC = [...PRESET_CC, TUNING, 27, 67, 68];
const heardCC = new Set(READ_CC), heardMat = new Set([...MAT_IDS, ...UNIT_IDS]), heardForm = new Set(FORM_IDS);

// ---------------------------------------------------------------- controls (macros) i to vi and m7 to m90
export const macroName = (i) => (i < 6 ? ['i', 'ii', 'iii', 'iv', 'v', 'vi'][i] : `m${i + 1}`);
export const macroMessages = (i, hi, lo) => { const n = i < 6 ? i : (i - 6) % 42, cc = i < 6 ? 12 + i : n < 24 ? 40 + n : 102 + n - 24; return [[0xb0, i < 48 ? 86 : 97, lo], [0xb0, cc, hi]]; };
const macroOf = (cc, page) => (cc >= 12 && cc <= 17 ? cc - 12 : page === null ? -1 : (cc < 64 ? cc - 40 : cc - 102 + 24) + 6 + 42 * page);

// ---------------------------------------------------------------- reading
export const CH16 = 0xbf, PAIR = 0xaf, TASK = 109;
const WHOLE = { 0: [AT.NAME, NAME], 1: [AT.TEXT, TEXT], 2: [AT.GRAPH, POINTS], 3: [AT.GRAPH + POINTS, POINTS], 4: [AT.GRAPH + 2 * POINTS, POINTS], 5: [AT.TRIM0, 48], 6: [AT.TRIM1, 48], 11: [AT.KIN, 48], 12: [AT.BIQ, 48], 14: [AT.CONV, 30], 16: [AT.HI, MACROS], 17: [AT.LO, MACROS] };
const POKE = { 21: [AT.GRAPH, POINTS], 22: [AT.GRAPH + POINTS, POINTS], 23: [AT.GRAPH + 2 * POINTS, POINTS], 24: [AT.KIN, 48], 25: [AT.BIQ, 48], 26: [AT.CONV, 30] };
/** Two settings had other numbers before firmware 10.60. */
const OLD = { 3: 29, 4: 30 };
/**
 * Hears the messages of the unit one by one. put(at, v) stores a byte of the preset; get(at) reads one.
 * feed(raw) -> null or what ended: {name} a name, {text}, {matrix} (it starts), {task}, {file} (a value of CC 110), {place: {hi, lo, pc}}, {version}, {unit}, {pong}
 */
export function createReader(put, get) {
  let low = null, page = null, stream = -1, n = 0, form = 0, row = 0, col = 0, dh = 0, dl = 0, chars = [], bank = [0, 0], version = 0;
  const macro = (cc, v) => { const i = macroOf(cc, page), lo = low ?? 0; low = null; page = null; if (i >= 0 && i < MACROS) { put(AT.HI + i, v); put(AT.LO + i, lo); } };
  const cell = (r, c, v, h, l) => { if (r >= ROWS || c >= COLS || c === 11) return; const at = cellAt(r, c); put(at, v); put(at + 1, h); put(at + 2, l); };
  const mute = (f) => { const at = cellAt(row, col); if (row < ROWS && col < COLS && (get(at) & 63)) put(at, f(get(at))); };
  function open(v) { const was = stream, text = String.fromCharCode(...chars.filter((c) => c > 31 || c === 10)); stream = v === 127 ? -1 : v; n = 0; chars = []; const w = WHOLE[stream]; if (w) for (let i = 0; i < w[1]; i++) put(w[0] + i, EMPTY[w[0] + i]); return was === 0 ? { name: text } : was === 1 ? { text } : null; }
  return {
    feed(raw) {
      const s = raw[0] & 0xf0, ch = raw[0] & 15, a = raw[1], v = raw[2];
      if (raw[0] === PAIR) {
        if (stream < 0) return null; const w = WHOLE[stream], p = POKE[stream]; if (stream < 2) chars.push(a, v);
        if (w) { for (const x of [a, v]) if (n < w[1]) put(w[0] + n++, x); } else if (p) { if (a < p[1]) put(p[0] + a, v); } else if (stream === 19) { if (form >= 1 && form <= FORMULAS && heardForm.has(a)) put(formAt(form, a), v); } else if (stream === 20) { const id = OLD[a] ?? a; if (heardMat.has(id)) put(AT.MAT + id, v); }
        return null;
      }
      if (raw[0] === 0xcf) { put(AT.LOCHI, bank[0]); put(AT.LOCLO, bank[1]); put(AT.LOCPC, a); return { place: { hi: bank[0], lo: bank[1], pc: a } }; }
      if (s !== 0xb0 || (ch && ch !== 15)) return null;
      if (a === 86 || a === 97) { low = v; page = a === 97 ? 1 : 0; return null; }
      if (a >= 12 && a <= 17) { macro(a, v); return null; }
      if (!ch) { if (((a >= 40 && a < 64) || (a >= 102 && a < 120)) && page !== null) macro(a, v); else if (heardCC.has(a)) put(AT.CC + a, v); return null; }
      if (heardCC.has(a)) { put(AT.CC + a, v); return null; }
      switch (a) {
        case 0: bank[0] = v; break; case 32: bank[1] = v; break; case 34: form = v; break; case 40: row = v; break; case 41: col = v; break; case 42: dl = v; break; case 43: dh = v; break;
        case 44: cell(row, col, v, dh, dl); dh = dl = 0; break;
        case 45: if (v === 125) { for (let i = 0; i < ROWS * COLS * 3; i++) put(AT.CELL + i, 0); row = col = 0; return { matrix: true }; } else if (v === 121) mute((x) => x ^ 64); else if (v === 122) mute((x) => x | 64); else if (v === 123) mute((x) => x & 63); break;
        case 56: return open(v); case 102: version = v; break; case 103: return { version: version << 7 | v }; case 104: return { unit: v >> 2 }; case TASK: return { task: v }; case 110: return { file: v }; case 118: return { pong: v }; default: break;
      }
      return null;
    },
  };
}
/** The preset that a list of messages holds, over the start values. */
export function readAll(msgs) { const d = emptyPreset(), r = createReader((at, v) => { d[at] = v; }, (at) => d[at]); for (const m of msgs) r.feed(m); return d; }

// ---------------------------------------------------------------- writing
const cc = (a, v) => [CH16, a, v], pair = (a, b) => [PAIR, a, b];
export const stream = (id, bytes) => { const out = [cc(56, id)], b = bytes.length % 2 ? [...bytes, 0] : [...bytes]; for (let i = 0; i < b.length; i += 2) out.push(pair(b[i], b[i + 1])); out.push(cc(56, 127)); return out; };
export const textOf = (d, at = AT.NAME, n = NAME) => { let s = ''; for (let i = 0; i < n && d[at + i]; i++) s += String.fromCharCode(d[at + i]); return s; };
export const putText = (d, t, at = AT.NAME, n = NAME) => { const o = Uint8Array.from(d); o.fill(0, at, at + n); [...String(t).slice(0, n)].forEach((c, i) => { const x = c.charCodeAt(0); o[at + i] = (x > 31 && x < 127) || x === 10 ? x : 32; }); return o; };
const bytesOf = (t) => [...t].map((c) => c.charCodeAt(0) & 127), poke = (id, pairs) => [cc(56, id), ...pairs.map(([a, v]) => pair(a, v))];
export const formPoke = (f, d, ids) => [cc(34, f), ...poke(19, ids.map((id) => [id, d[formAt(f, id)]]))], matPoke = (d, ids) => poke(20, ids.map((id) => [id, d[AT.MAT + id]]));
export const partPoke = (at, v) => { for (const [id, [from, n]] of Object.entries(POKE)) if (at >= from && at < from + n) return poke(Number(id), [[at - from, v]]); return []; };
export const cellValue = (d, r, c) => { const at = cellAt(r, c), v = d[at]; return [...((v & 63) === 49 ? [...(d[at + 1] ? [cc(43, d[at + 1])] : []), ...(d[at + 2] ? [cc(42, d[at + 2])] : [])] : []), cc(44, v)]; };
/** One point of the matrix, as a click of the maker's editor sets it: ping, down and up on the point, then the value. */
export const cellEdit = (d, r, c) => { const v = d[cellAt(r, c)]; return [cc(116, 0), cc(40, r), cc(41, c), cc(45, 116), cc(40, r), cc(41, c), cc(45, 127), ...(v & 64 ? [...cellValue(d, r, c).slice(0, -1), cc(44, v & 63), cc(45, 122)] : [...cellValue(d, r, c), ...(v ? [cc(45, 123)] : [])])]; };
export const matrixMessages = (d) => { const out = [cc(45, 125), cc(45, 126)]; let row = -1, col = -1; for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (c !== 11 && d[cellAt(r, c)]) { if (r !== row) out.push(cc(40, row = r)); if (c !== col) out.push(cc(41, col = c)); out.push(...cellValue(d, r, c)); } return out; };
export const formUsed = (d, f) => FORM_IDS.some((id) => d[formAt(f, id)] !== EMPTY[formAt(f, id)]);
/** A whole preset for the edit buffer. was: what the unit has now, if that is known: its other formulas are set back too. */
export function presetMessages(d, was = null) {
  const forms = range(FORMULAS, 1).filter((f) => !was || formUsed(d, f) || formUsed(was, f));
  return [cc(116, 0), ...stream(1, bytesOf(textOf(d, AT.TEXT, TEXT))), ...PRESET_CC.map((c) => [0xb0, c, d[AT.CC + c]]), cc(TUNING, d[AT.CC + TUNING]), ...range(MACROS).flatMap((i) => macroMessages(i, d[AT.HI + i], d[AT.LO + i])), ...matrixMessages(d), ...matPoke(d, MAT_IDS),
    ...[14, 2, 3, 4, 5, 6, 11, 12].flatMap((id) => { const [at, n] = WHOLE[id]; return stream(id, d.slice(at, at + n)); }), ...forms.flatMap((f) => formPoke(f, d, FORM_IDS)), ...nameMessages(textOf(d))];
}
export const nameMessages = (t) => stream(0, bytesOf(t).slice(0, NAME)), textMessages = (t) => stream(1, bytesOf(t).slice(0, TEXT));
export const TASKS = { current: 16, users: 32, systems: 39 }, task = (v) => cc(TASK, v), PING = cc(116, 0), TELL_ALL = cc(45, 124), ASK_FILE = cc(110, 100);
/** hi: 0 the user presets, 127 the presets of the maker (list numbers of 128). */
export const select = (hi, lo, pc) => [cc(0, hi), cc(32, lo), [0xcf, pc]];
/** The name in a user place ends with the number in its group of 16, as the guide asks. */
export const storeMessages = (d, n) => [...nameMessages(`${plainName(textOf(d)).slice(0, 20).trim()}.${n % 16 + 1}`), cc(0, 0), cc(32, 0), cc(112, n)];
export const plainName = (t) => String(t).replace(/\.\d{1,2}$/, '');

// ---------------------------------------------------------------- what may go out
const TASK_OK = new Set([16, 32, 39]), OP_OK = new Set([116, 122, 123, 124, 125, 126, 127]), CC_OK = new Set([0, 32, 34, 40, 41, 42, 43, 44, TUNING, 56, 112, 116]), POKE_OK = new Set([...MAT_IDS, ...UNIT_IDS]);
/** Messages on channel 16 are allowed one by one; all others (updates, calibration, erase, restart, the unit's tests) never go out. */
export function refused(raw) {
  if (raw[0] === 0xf0 || raw[0] === 0xff) return true; if (raw[0] !== CH16) return false; const [, a, v] = raw; if (a === TASK) return !TASK_OK.has(v); if (a === 45) return !OP_OK.has(v); if (a === 110) return v !== 100; return !CC_OK.has(a);
}
export const pokeOk = (id) => POKE_OK.has(id);

// ---------------------------------------------------------------- the maker's preset files (.mid)
/** As the unit writes a preset for a file: only what differs from the start values. */
export function fileMessages(d, version = 1081) {
  const differ = (at, n) => { for (let i = 0; i < n; i++) if (d[at + i] !== EMPTY[at + i]) return true; return false; }, short = (id) => { const [at, n] = WHOLE[id]; let e = n; while (e && d[at + e - 1] === EMPTY[at + e - 1]) e--; return e ? stream(id, d.slice(at, at + e + e % 2)) : []; };
  const out = [cc(110, 121), cc(102, version >> 7), cc(103, version & 127), ...(d[AT.TEXT] ? stream(1, bytesOf(textOf(d, AT.TEXT, TEXT))) : [])];
  for (const c of PRESET_CC) if (d[AT.CC + c] !== EMPTY[AT.CC + c]) out.push(cc(c, d[AT.CC + c])); if (d[AT.CC + TUNING]) out.push(cc(TUNING, d[AT.CC + TUNING])); out.push(...short(16), ...short(17), ...matrixMessages(d));
  const mats = MAT_IDS.filter((id) => d[AT.MAT + id] !== EMPTY[AT.MAT + id]); if (mats.length) out.push(...matPoke(d, mats)); for (const [id, [at, n]] of Object.entries(WHOLE)) if (Number(id) > 1 && Number(id) < 15 && differ(at, n)) out.push(...short(Number(id)));
  for (const f of range(FORMULAS, 1).reverse()) { const ids = FORM_IDS.filter((id) => d[formAt(f, id)] !== EMPTY[formAt(f, id)]); if (ids.length) out.push(...formPoke(f, d, ids)); } return [...out, cc(110, 123), cc(110, 119), cc(110, 124)];
}
/** The preset in a .mid file of the maker's editor. Files from before firmware 10 have another, private form. */
export function fromFile(msgs) { if (!msgs.some((m) => m[0] === CH16 && m[1] === 110 && m[2] === 121)) throw new Error('This is not a preset file of the Haken Editor.'); if (msgs.some((m) => m[0] === 0xbe || m[0] === 0xdf)) throw new Error('This preset file has the old form. Open it in the Haken Editor and save it again.'); return readAll(msgs); }
