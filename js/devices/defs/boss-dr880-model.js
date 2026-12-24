// The Boss DR-880's values and texts (OS 2.00), the editor's copy of its memory with the changes not sent yet, and the
// pattern and song models of the groove pages. No DOM. boss-dr880.js is the definition, boss-dr880-memory.js the bytes.
import { fromBase64 } from '../../core/mainlib/format.js';
import * as D from './boss-dr880-data.js';
import { findRecords, firmwarePresets, unpackDiffs, updateParts } from './firmware-presets.js';
import * as M from './boss-dr880-memory.js';

export const PPQ = 96;
export const KIT_SIZE = 888;
export const TSC_SIZE = 40;
export const GFX_SIZE = 132;
export const COUNTS = { kits: 100, tscs: 20, gfxs: 50, patterns: M.PATTERNS, songs: M.SONGS };
export const RECORD = { kits: ['kit', KIT_SIZE], tscs: ['tsc', TSC_SIZE], gfxs: ['gfx', GFX_SIZE] };
export const pp = (n, w = 3) => String(n).padStart(w, '0');
export const latin = (d, a, n) => String.fromCharCode(...d.subarray(a, a + n)).trimEnd();
/** A name into its bytes, padded with spaces. */
export function putName(d, at, n, text) { for (let i = 0; i < n; i++) { const c = text.charCodeAt(i); d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; }
export const nameOf = (d, n = 12) => latin(d, 0, n);

// ---------------------------------------------------------------- texts
const texts = new Map();
/** The list of texts by its index in the data (null: plain numbers). */
export function textsOf(i) {
  if (i === null || i === undefined) return null;
  if (!texts.has(i)) {
    const [head, ...rest] = D.TEXTS[i].split('|');
    texts.set(i, head[0] === '#' ? [...Array.from({ length: Number(head.slice(1)) }, (_, k) => `${k}ms`), ...rest] : [head, ...rest]);
  }
  return texts.get(i);
}
export const instText = (n) => `${pp(n + 1)} ${D.INSTS[n] ?? '?'}`;
export const bassText = (n) => `${pp(n + 1)} ${D.BASSES[n] ?? '?'}`;
export const kitText = (bank, i) => `${bank ? 'U' : 'P'}${pp(i + 1)}`;
export const shortText = (bank, i) => `${bank ? 'U' : 'P'}${pp(i + 1, 2)}`;
export const EFFECT_TYPES = ['GTR MULTI', 'BASS MULTI', 'ACO MULTI'];
export const BEATS = [[2, 4], [3, 4], [4, 4], [5, 4], [6, 4], [7, 4], [8, 4], ...Array.from({ length: 13 }, (_, i) => [i + 4, 8])];
export const barTicks = (beat) => { const [n, d] = BEATS[beat] ?? BEATS[2]; return n * PPQ * 4 / d; };
export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
export const KEY_NAMES = [...KEYS, ...KEYS.map((k) => `${k}m`)];

// ---------------------------------------------------------------- the pads
const BANKS = [
  [36, 35, 38, 40, 42, 37, 39, 56, 44, 46, 50, 48, 45, 41, 52, 49, 57, 55, 53, 51],
  [60, 61, 62, 63, 64, 54, 91, 95, 96, 97, 69, 94, 70, 82, 92, 89, 90, 93, 84, 59],
  [86, 87, 78, 79, 83, 76, 77, 85, 66, 65, 71, 72, 75, 67, 68, 73, 74, 58, 80, 81],
];
/** The 60 instruments of a kit in the panel's order: { note, pad }. A record has 64: notes 43, 47, 88 and 98 are on no pad and
 * silent (all zeros) in every kit the unit makes; they are kept as they are. */
export const SLOTS = BANKS.flatMap((b, k) => b.map((note, i) => ({ note, pad: `BANK${k + 1} PAD${pp(i + 1, 2)}` })));
export const FIRST_NOTE = 35;
export const instAt = (d, note) => { const o = 0x10 + 12 * (note - FIRST_NOTE); return d[o] | (d[o + 1] << 8); };

// ---------------------------------------------------------------- presets
// The DR-880 never sends them. One block: 20 total sound controls, 50 guitar effects, 100 kits, the 28 byte headers of 500
// patterns and 100 fill-ins, then 1100 event lists (each pattern's chords and its drums and bass, then the fill-ins).
const ENDS = [800, 7400, 96200, 113000], [TSC_END, GFX_END, KIT_END, HEADS_END] = ENDS;
async function inflate(b64) {
  const s = new Blob([fromBase64(b64)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
/** Records that were turned on their side, back as they are. */
function upright(b, n) { const rows = b.length / n, out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[(i % rows) * n + Math.floor(i / rows)] = b[i]; return out; }
const small = [[D.TSC_PRESETS, 20], [D.GFX_PRESETS, 50]].map(([p, n]) => unpackDiffs(p.diffs, n, fromBase64(p.base)));
let shippedBlock = null, shippedLoading = null, store = null;

/** The update's image: MIDI files with SysEx F0 41 10 7F 12, the first byte at 100000h. */
function updateImage(files) {
  const parts = updateParts(files, [0x41, 0x10, 0x7f, 0x12]);
  if (!parts.length) return null;
  const from = parts[0][0], out = new Uint8Array(parts.at(-1)[0] + parts.at(-1)[1].length - from);
  for (const [at, b] of parts) out.set(b, at - from);
  return out;
}
const BASE = 0x100000;
/** The block out of the OS image: each table by the names in its first records, the event lists by the addresses before the headers. */
function presetsIn(b) {
  const pad = (list, n) => list.map((t) => t.padEnd(n)), names = (d, size) => [0, 1, 2].map((i) => latin(d, size * i, 12).padEnd(12));
  const tsc = findRecords(b, names(small[0], TSC_SIZE), TSC_SIZE), gfx = findRecords(b, names(small[1], GFX_SIZE), GFX_SIZE), kits = findRecords(b, pad(D.KIT_NAMES.slice(0, 3), 12), KIT_SIZE), heads = findRecords(b, pad(D.PATTERN_NAMES.slice(0, 3), 14), M.HEAD);
  const addresses = heads - 12 - 4 * 1100, v = new DataView(b.buffer, b.byteOffset, b.length);
  if (tsc < 0 || gfx < 0 || kits < 0 || addresses < 0) return null;
  const lists = [];
  for (let i = 0; i < 1100; i++) {
    const a = v.getUint32(addresses + 4 * i, true) - BASE; let e = a;
    while (e >= 0 && e + 6 <= b.length && b[e + 1] !== 0x8f) e += 6;
    if (a < 0 || e + 6 > b.length) return null;
    lists.push(b.subarray(a, e + 6));
  }
  return joinBytes([b.subarray(tsc, tsc + TSC_END), b.subarray(gfx, gfx + GFX_END - TSC_END), b.subarray(kits, kits + KIT_END - GFX_END), b.subarray(heads, heads + HEADS_END - KIT_END), ...lists]);
}
function joinBytes(list) { const out = new Uint8Array(list.reduce((a, x) => a + x.length, 0)); let at = 0; for (const x of list) { out.set(x, at); at += x.length; } return out; }
/** All 1100 event lists are there, each with its end. */
function complete(t) { let n = 0; for (let a = HEADS_END; a < t.length; a += 6) if (t[a + 1] === 0x8f) n++; return n === 1100 && t[t.length - 5] === 0x8f && (t.length - HEADS_END) % 6 === 0; }
export const firmware = firmwarePresets({
  id: 'boss-dr880', unit: 'DR-880', what: 'preset kits, patterns and effects', file: 'its system program (the .zip Boss offers)',
  shipped: () => shippedBlock, join: updateImage, find: presetsIn, complete, changed: () => { store = null; },
});
function unpackStore(t) {
  const lists = [];
  for (let a = HEADS_END, from = a; a < t.length; a += 6) if (t[a + 1] === 0x8f) { lists.push(t.slice(from, a + 6)); from = a + 6; }
  const head = (i) => t.slice(KIT_END + M.HEAD * i, KIT_END + M.HEAD * (i + 1));
  return { kits: t.subarray(GFX_END, KIT_END), patterns: Array.from({ length: 500 }, (_, i) => ({ head: head(i), chords: lists[2 * i], notes: lists[2 * i + 1] })), fills: Array.from({ length: 100 }, (_, i) => ({ head: head(500 + i), notes: lists[1000 + i] })) };
}
/** The presets when they are loaded, else null. */
export const presets = () => { const t = firmware.tables(); return t ? store ??= unpackStore(t) : null; };
/** The preset kits and patterns (loaded once): { kits, patterns: [{ head, chords, notes }], fills: [{ head, notes }] }. */
export async function loadPresets() {
  if (!firmware.own) {
    shippedLoading ??= import('./boss-dr880-presets.js').then(async (P) => { shippedBlock = joinBytes([...small, upright(await inflate(P.KITS), KIT_SIZE), upright(await inflate(P.HEADS), M.HEAD), upright(await inflate(P.EVENTS), 6)]); });
    await shippedLoading;
  }
  return presets();
}
const smallAt = (k, from, size, i) => (firmware.own ? firmware.tables().subarray(from) : small[k]).slice(size * i, size * (i + 1));
export const presetTsc = (i) => smallAt(0, 0, TSC_SIZE, i);
export const presetGfx = (i) => smallAt(1, TSC_END, GFX_SIZE, i);
export const presetKit = (i) => presets()?.kits.slice(KIT_SIZE * i, KIT_SIZE * (i + 1)) ?? null;

// ---------------------------------------------------------------- records of our own, to start from
/** Everything off or in the middle, levels at 100, reverb 1.5 s and low (rows: parameters of the data). */
function neutral(d, rows) {
  for (const [, label, off, lo, hi, list] of rows) {
    const flat = textsOf(list)?.findIndex((x) => /^0(\s*dB)?$/.test(x)) ?? -1;
    const v = /^(On\/Off|Rev\.Send|Out Assign|Type|Fx Select|Polarity)$/.test(label) ? lo : /^(Rev\.|E\.|ER )Level$/.test(label) ? 30 : list === 17 ? 14 : /Level|^Decay Lev|^Attack Lev/.test(label) ? Math.min(hi, 100) : flat >= 0 ? lo + flat : (lo + hi) >> 1;
    if (hi > 255) { d[off] = v >> 8; d[off + 1] = v & 255; } else d[off] = v & 255;
  }
  return d;
}
// notes 35-97: a sound of the usual (General MIDI) kind on each, our own choice above them; '' on the notes without a pad
const START = 'Reg.Kick 1|StdioKick1|Side Stick|Reg.Snare1|Hand Clap|Stdio1 Rim|Reg.Tom 4|Reg.ClHH 1||Reg.PdHH|Reg.Tom 3|Reg.OpHH||Reg.Tom 2|Reg.CrCym1|Reg.Tom 1|Rock Ride1|Rock China|Reg.RdBell|Tambourin1|RockSplash|Cowbell|Reg.CrCym2|Vibraslap|Rock Ride2|Bongo H|Bongo L|Conga H Mt|Conga H Op|Conga L Op|Timbale H|Timbale L|Agogo H|Agogo L|Cabasa Up|Maracas|Whistle 1S|Whistle 1L|Guiro|Guiro Long|Claves|WoodBlockH|WoodBlockL|Mute Cuica|Open Cuica|TriangleMt|TriangleOp|Shaker 1|Sleighbell|Wind Chime|Castanet|Mute Surdo|Open Surdo||TR909Kick1|TR909 Snr1|TR909 CHH1|TR909 OpHH|TR909Clap1|R&B Kick 1|R&B Snre 1|R&B ClHH 1|Snap'.split('|');
/** The kit the Kit page starts with. */
export function firstKit() {
  const d = putName(new Uint8Array(KIT_SIZE), 0, 12, 'New Kit');
  START.forEach((name, i) => {
    if (!name) return;
    const inst = D.INSTS.indexOf(name), note = FIRST_NOTE + i;
    d.set([inst & 255, inst >> 8, 110, 64, 10, 60, 0, 50, 50, 127, 0, [42, 44, 46].includes(note) ? 1 : 0], 0x10 + 12 * i);
  });
  d[0x0c] = 102; // the drum level of every kit the unit comes with
  neutral(d, [...D.FX_KICK, ...D.FX_SNARE, ...D.FX_OTHERS, ...D.FX_BASS]);
  d.set([0, 110, 64, 10, 50, 50, 20, 127, 100, 0], 0x310);
  return d;
}
export const firstTsc = () => neutral(putName(new Uint8Array(TSC_SIZE), 0, 12, 'New'), D.TSC);
export function firstGfx() { const d = neutral(putName(new Uint8Array(GFX_SIZE), 0, 12, 'New'), D.GFX); d[13] = 100; d[14] = 50; return d; } // (13, 14: the same in all of the unit's)

// ---------------------------------------------------------------- the memory: files, and what a file must hold
const EMPTY_HEAD = Uint8Array.from([...Array(14).fill(32), 2, 0, 0xff, 0, 0, 0, 0, 1, 0, 0, 4, 0, 120, 0]);
const EMPTY_SONG = Uint8Array.from([...Array(14).fill(32), 0, 0, 0, 0, 0, 1, 0, 0, 120, 0, 0, 0, 0, 0]);
export const emptyPattern = () => ({ head: Uint8Array.from(EMPTY_HEAD), chords: new Uint8Array(0), notes: new Uint8Array(0) });
export const emptySong = () => ({ head: Uint8Array.from(EMPTY_SONG), steps: [] });
/** The system settings as the unit is delivered (512 numbers of 4 bytes). */
export function initSystem() {
  const d = new Uint8Array(M.bodySize('sys')), v = new DataView(d.buffer);
  D.SYSTEM.forEach((x, i) => v.setInt32(4 * i, x, true));
  return d;
}
/** What is wrong with a file's body, or null. The unit itself checks nothing but the length. */
export function fault(key, d) {
  if (d?.length !== M.bodySize(key)) return 'it has the wrong length';
  if (key === 'useq') { try { M.parseUseq(d); return null; } catch (e) { return e.message; } }
  if (key === 'kit') for (let i = 0; i < 100; i++) for (let s = 0; s < 64; s++) { const o = i * KIT_SIZE + 0x10 + 12 * s; if ((d[o] | (d[o + 1] << 8)) >= D.INSTS.length) return `kit ${kitText(1, i)} has an unknown instrument`; }
  if (key === 'gfx') for (let i = 0; i < 50; i++) if (d[i * GFX_SIZE + 12] > 2) return `guitar effect ${shortText(1, i)} has an unknown type`;
  return null;
}

// ---------------------------------------------------------------- the editor's copy, a state per open device
export const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((x, i) => x === b[i]));
const samePattern = (a, b) => same(a.head, b.head) && same(a.chords, b.chords) && same(a.notes, b.notes);
const sameSong = (a, b) => same(a.head, b.head) && same(a.steps, b.steps);
const SAME = { patterns: samePattern, songs: sameSong, kits: same, tscs: same, gfxs: same };
export const KINDS = ['patterns', 'songs', 'kits', 'tscs', 'gfxs'];
const FILE = { patterns: 'useq', songs: 'useq', kits: 'kit', tscs: 'tsc', gfxs: 'gfx' };
const states = new WeakMap();
/** The state of an open device: g, or its ctx. copy: the files read ({ useq (parsed), kit, tsc, gfx, sys }). */
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: {}, at: 0, before: null, patterns: new Map(), songs: new Map(), kits: new Map(), tscs: new Map(), gfxs: new Map(), playing: false, previewing: false });
  return states.get(key);
}
/** What the copy holds at a place (without the changes), or null when that file was not read. */
export function inCopy(copy, kind, i) {
  if (kind === 'patterns' || kind === 'songs') return copy.useq?.[kind][i] ?? null;
  const [key, size] = RECORD[kind];
  return copy[key] ? copy[key].slice(size * i, size * (i + 1)) : null;
}
export const itemAt = (st, kind, i) => st[kind].get(i) ?? inCopy(st.copy, kind, i);
/** Keep an edit; one equal to the copy is no edit. */
export function keep(st, kind, i, item) {
  const base = inCopy(st.copy, kind, i);
  if (base && SAME[kind](base, item)) st[kind].delete(i); else st[kind].set(i, item);
}
export const systemEdited = (st, sys) => !!st.copy.sys && sys?.length === st.copy.sys.length && !same(sys, st.copy.sys);
/** The files the changes are in. */
export function filesToSend(st, sys) {
  const out = new Set(KINDS.filter((k) => st[k].size).map((k) => FILE[k]));
  if (systemEdited(st, sys)) out.add('sys');
  return M.FILES.map((f) => f.key).filter((k) => out.has(k));
}
/** The changes put into files just read: { key: parsed or body } -> the same, new. */
export function merged(st, sys, now) {
  const out = { ...now };
  if (now.useq) {
    const patterns = [...now.useq.patterns], songs = [...now.useq.songs];
    for (const [i, p] of st.patterns) patterns[i] = p;
    for (const [i, s] of st.songs) songs[i] = s;
    out.useq = { ...now.useq, patterns, songs };
  }
  for (const [kind, [key, size]] of Object.entries(RECORD)) {
    if (!now[key]) continue;
    const d = Uint8Array.from(now[key]);
    for (const [i, r] of st[kind]) d.set(r, size * i);
    out[key] = d;
  }
  if (now.sys && systemEdited(st, sys)) {
    // only the settings changed here: one changed on the panel since the copy was read stays
    const d = Uint8Array.from(now.sys);
    for (let i = 0; i < d.length; i += 4) if ([0, 1, 2, 3].some((k) => sys[i + k] !== st.copy.sys[i + k])) d.set(sys.subarray(i, i + 4), i);
    out.sys = d;
  }
  return out;
}
/** Files as sent: { key: body }. */
export const bodies = (files) => Object.fromEntries(Object.entries(files).map(([k, v]) => [k, k === 'useq' ? M.buildUseq(v) : v]));
/** Files as read: { key: body } -> the pattern and song file parsed. Throws when one is damaged. */
export function parsed(files) {
  for (const [k, v] of Object.entries(files)) { const f = fault(k, v); if (f) throw new Error(`${M.fileOf(k).label}: ${f}`); }
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, k === 'useq' ? M.parseUseq(v) : v]));
}
const LABEL = {
  patterns: (i) => `Pattern U${pp(i + 1)}`, songs: (i) => `Song U${pp(i + 1)}`, kits: (i) => `Kit ${kitText(1, i)}`,
  tscs: (i) => `Total sound control ${shortText(1, i)}`, gfxs: (i) => `Guitar effect ${shortText(1, i)}`,
};
export const itemName = (kind, x) => (x ? latin(x.head ?? x, 0, x.head ? 14 : 12) : '');
export function pendingItems(st, sys, undoSystem) {
  const items = KINDS.flatMap((kind) => [...st[kind]].sort((a, b) => a[0] - b[0]).map(([i, x]) => ({ key: `${kind}:${i}`, label: LABEL[kind](i), detail: itemName(kind, x), undo: () => st[kind].delete(i) })));
  if (systemEdited(st, sys)) items.push({ key: 'system', label: 'System', detail: '', undo: undoSystem });
  return items;
}
export const clearEdits = (st) => { for (const k of KINDS) st[k].clear(); };
/** What two sets of files (as `parsed` gives them) differ in, as texts. */
export function differences(a, b) {
  const out = [];
  for (const kind of KINDS) {
    if (!a[FILE[kind]] || !b[FILE[kind]]) continue;
    for (let i = 0; i < COUNTS[kind]; i++) if (!SAME[kind](inCopy(a, kind, i), inCopy(b, kind, i))) out.push(LABEL[kind](i));
  }
  if (a.sys && b.sys && !same(a.sys, b.sys)) out.push('System');
  return out;
}

// ---------------------------------------------------------------- events
// 6 bytes: ticks to the next event, a code (a note below 80h; 80 only time, 8A chord, 8B fill-in, EB pitch bend, 8F
// end), 10h + the part (0 drums, 1 bass), velocity, gate (high byte first). A gap over 255 ticks goes on in 80 events.
export const CHORDS = [['Maj', 0x1b], ['M7', 0x1a], ['M9', 0x1d], ['7', 0x31], ['7(b5)', 0x29], ['7(13)', 0x30], ['7(b9)', 0x01], ['7(#9)', 0x1e], ['6', 0x18], ['6(9)', 0x08], ['m6', 0x10], ['m6(9)', 0x36], ['9', 0x09], ['add9', 0x0f], ['madd9', 0x0e], ['mM9', 0x15], ['m', 0x13], ['mM7', 0x12], ['m7', 0x11], ['m7(b5)', 0x2e], ['m9', 0x16], ['dim', 0x2b], ['sus4', 0x23], ['7sus4', 0x21], ['aug', 0x3b], ['aug7', 0x39], ['(root only)', 0x33]];
const CHORD_TEXT = new Map(CHORDS.map(([t, v]) => [v, t]));
/** A chord as one number: root, on-bass (15: none), type, octave; and its text. */
export const chordValue = (b) => (b[2] << 16) | (b[3] << 8) | b[4];
export const chordOf = (v) => ({ root: v >> 20, on: (v >> 16) & 15, type: (v >> 8) & 255, octave: (v & 15) - 8, rest: v & 0xf0 });
export const chordNumber = (c) => (c.root << 20) | (c.on << 16) | (c.type << 8) | (c.rest ?? 0) | ((c.octave + 8) & 15);
export function chordText(v) {
  const c = chordOf(v), t = CHORD_TEXT.get(c.type) ?? '?';
  return `${KEYS[c.root] ?? '?'}${t === 'Maj' ? '' : t[0] === '(' ? ` ${t}` : t}${c.on < 12 ? `/${KEYS[c.on]}` : ''}${c.octave ? ` ${c.octave > 0 ? '+' : ''}${c.octave} oct` : ''}`;
}
const PAD_CHORD = [0x80, 0x10, 0, 0, 0], PAD_NOTE = [0x80, 0, 0, 0, 0];
/** An event list -> { events: [{ tick, b: the 5 bytes after the time }], end }. */
export function readEvents(bytes) {
  const events = [];
  let t = 0;
  for (let a = 0; a + 5 < bytes.length; a += 6) {
    const code = bytes[a + 1];
    if (code === 0x8f) return { events, end: t };
    if (code !== 0x80) events.push({ tick: t, b: Array.from(bytes.subarray(a + 1, a + 6)) });
    t += bytes[a];
  }
  return { events, end: t };
}
/** The other way: the same bytes as the unit's own lists. */
export function writeEvents(events, end, chords = false) {
  const pad = chords ? PAD_CHORD : PAD_NOTE, out = [];
  const list = [...events.map((e, i) => [e.tick, i, e.b]).sort((a, b) => a[0] - b[0] || a[1] - b[1])];
  const last = Math.max(end, list.length ? list[list.length - 1][0] : 0);
  const run = (gap, b) => { let g = Math.min(255, gap); if (b) out.push(g, ...b); else g = 0; for (let left = gap - g; left > 0; left -= g) { g = Math.min(255, left); out.push(g, ...pad); } };
  run(list.length ? list[0][0] : last, null);
  list.forEach(([t, , b], i) => run((list[i + 1]?.[0] ?? last) - t, b));
  out.push(0, 0x8f, ...pad.slice(1));
  return Uint8Array.from(out);
}

// ---------------------------------------------------------------- patterns
export const PARTS = [{ key: 'D', label: 'Drums', kind: 'drum' }, { key: 'B', label: 'Bass', kind: 'melodic' }, { key: 'C', label: 'Chords', kind: 'melodic' }];
export const sysWord = (st, i) => { const d = st.copy?.sys; return d ? new DataView(d.buffer, d.byteOffset).getInt32(4 * i, true) : D.SYSTEM[i]; };
/** The MIDI channel of the drums or the bass (null: OFF). */
export const channelOf = (st, part) => { const c = sysWord(st, part === 'B' ? 19 : 18); return c > 15 ? null : c; };
const u16 = (d, a) => d[a] | (d[a + 1] << 8);
export function patternModel(p, st) {
  const h = p.head, beat = h[14] < BEATS.length ? h[14] : 2, length = Math.max(1, u16(h, 24)) * barTicks(beat);
  const notes = readEvents(p.notes), chords = readEvents(p.chords ?? new Uint8Array(0));
  const events = [
    ...notes.events.map(({ tick, b }) => { const part = b[1] & 15 ? 'B' : 'D'; return b[0] === 0xeb ? { part, tick, ctl: 'bend', value: b[3] | (b[4] << 7), b2: b[2] } : b[0] < 0x80 ? { part, tick, note: b[0], vel: b[2], gate: (b[3] << 8) | b[4] } : { part, tick, ctl: 'other', value: 0, b }; }),
    ...chords.events.map(({ tick, b }) => (b[0] === 0x8a ? { part: 'C', tick, ctl: 'chord', value: chordValue(b) } : b[0] === 0x8b ? { part: 'C', tick, ctl: 'fill', value: (b[3] << 8) | b[4] } : { part: 'C', tick, ctl: 'other', value: 0, b })),
  ];
  return {
    name: latin(h, 0, 14), ppq: PPQ, length, timeSig: [...BEATS[beat]], tempo: u16(h, 26), swing: 0.5, head: Array.from(h),
    over: { notes: p.notes.length ? notes.end - length : 0, chords: p.chords?.length ? chords.end - length : 0 },
    parts: PARTS.map((x) => ({ ...x, channel: x.key === 'C' ? 0 : channelOf(st, x.key) ?? 0, kit: x.key === 'D' ? `${h[19] ? 'U' : 'P'}${h[20]}` : undefined, mute: false })),
    events: events.sort((a, b) => a.tick - b.tick),
  };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
export function patternBytes(p) {
  const head = Uint8Array.from(p.head ?? EMPTY_HEAD);
  putName(head, 0, 14, p.name ?? '');
  const [n, d] = p.timeSig ?? [4, 4], beat = BEATS.findIndex((b) => b[0] === n && b[1] === d);
  head[14] = beat < 0 ? 2 : beat;
  const bars = clamp(Math.ceil(p.length / barTicks(head[14])), 1, 999), length = bars * barTicks(head[14]);
  head[24] = bars & 255; head[25] = bars >> 8;
  const tempo = clamp(p.tempo ?? 120, 20, 260);
  head[26] = tempo & 255; head[27] = tempo >> 8;
  const notes = [], chords = [];
  for (const e of p.events) {
    const tick = Math.max(0, Math.round(e.tick));
    if (e.part === 'C') {
      if (e.ctl === 'chord') chords.push({ tick, b: [0x8a, 0x10, (e.value >> 16) & 255, (e.value >> 8) & 255, e.value & 255] });
      else if (e.ctl === 'fill') chords.push({ tick, b: [0x8b, 0x10, 0, (e.value >> 8) & 255, e.value & 255] });
      else if (e.b) chords.push({ tick, b: e.b });
      continue;
    }
    const part = 0x10 | (e.part === 'B' ? 1 : 0);
    if (e.ctl === 'bend') notes.push({ tick, b: [0xeb, part, e.b2 ?? 12, e.value & 127, (e.value >> 7) & 127] });
    else if (e.b) notes.push({ tick, b: e.b });
    else if (e.note !== undefined) { const gate = clamp(e.gate ?? 1, 0, 65535); notes.push({ tick, b: [clamp(e.note, 0, 127), part, clamp(e.vel ?? 100, 1, 127), gate >> 8, gate & 255] }); }
  }
  if (!notes.length && !chords.length && same(head, EMPTY_HEAD)) return emptyPattern();
  return { head, chords: writeEvents(chords, length + (p.over?.chords ?? 0), true), notes: writeEvents(notes, length + (p.over?.notes ?? 0)) };
}
export const isEmptyPattern = (p) => !p || (same(p.head, EMPTY_HEAD) && readEvents(p.notes).events.length === 0 && readEvents(p.chords).events.length === 0);
export const isEmptySong = (s) => !s || (!s.steps.length && same(s.head, EMPTY_SONG));

// ---------------------------------------------------------------- songs
/** A step's pattern as one number: 0-499 preset, 500-999 user, from 1000 the fill-ins. */
export const refText = (v) => (v < 500 ? `P${pp(v + 1)}` : v < 1000 ? `U${pp(v - 499)}` : `Fill ${v - 999}`);
export function refName(st, v) { return v < 500 ? D.PATTERN_NAMES[v] : v < 1000 ? itemName('patterns', itemAt(st, 'patterns', v - 500)) : ''; }
/** The pattern of a step (null: a user pattern not read yet). Needs the presets loaded. */
export function refPattern(st, v) {
  if (v < 500) return presets()?.patterns[v] ?? null;
  if (v < 1000) return itemAt(st, 'patterns', v - 500);
  const f = presets()?.fills[v - 1000];
  return f ? { head: f.head, notes: f.notes, chords: new Uint8Array(0) } : null;
}
export const songModel = (s) => ({ name: latin(s.head, 0, 14), loop: 0, tempo: u16(s.head, 22) >= 20 ? u16(s.head, 22) : 0, head: Array.from(s.head), steps: s.steps.map((pattern) => ({ pattern })) });
export function songBytes(s) {
  const head = Uint8Array.from(s.head ?? EMPTY_SONG);
  putName(head, 0, 14, s.name ?? '');
  return { head, steps: s.steps.map((x) => clamp(x.pattern, 0, 1099)) };
}
