// Moog One: the preset file (.m1p). It is plain text, a line for each setting: "/path value". A preset in the editor keeps the whole
// file; saving it changes the lines of the settings that were changed and leaves all others byte for byte.

import { range, clamp, SYNTHS, SYNTH, ON_AT, HEAD, NAME, NAME_AT, OWN, COMMON, ROWS, ROW, LISTS, VARY, TIMING, DIVISIONS, envSeconds, envDivision, divisionAt, noteSeconds, lfoHz } from './moog-one-data.js';

export const NEWEST = 14, OLDEST = 7; // the file versions that Moog's own files have (system 1.0 to 1.8)
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const at = (r, t) => (r.common ? r.at : r.at + t * SYNTH);
/** A value of the data: a number, for a list its place in the list (-1: a value that the list does not have). */
export const read = (d, r, t = 0) => view(d).getFloat64(at(r, t), true), write = (d, r, v, t = 0) => view(d).setFloat64(at(r, t), v, true);
export const synthOn = (d, t) => view(d).getFloat64(t * SYNTH + ON_AT, true) !== 0, putOn = (d, t, v) => view(d).setFloat64(t * SYNTH + ON_AT, v ? 1 : 0, true);
const indexOf = (r, v) => LISTS[r.list].findIndex(([x]) => x === v), start = (r) => (r.kind === 'l' ? indexOf(r, r.start) : r.kind === 'b' ? (r.start ? 1 : 0) : r.start);

export const NAME_CHARS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&'()-.?!+/#_,:*=<>%$@";
export const presetName = (d) => String.fromCharCode(...d.subarray(NAME_AT, NAME_AT + NAME)).replace(/\0.*$/s, '').trimEnd();
export function putName(d, t) { const o = Uint8Array.from(d), s = [...String(t).toUpperCase()].filter((c) => NAME_CHARS.includes(c)).join('').slice(0, NAME); for (const i of range(NAME)) o[NAME_AT + i] = i < s.length ? s.charCodeAt(i) : 0; return o; }
export function initPreset() {
  const d = new Uint8Array(HEAD);
  for (const t of range(SYNTHS)) { for (const r of OWN) write(d, r, start(r), t); putOn(d, t, t === 0); }
  for (const r of COMMON) write(d, r, start(r));
  return putName(d, 'INIT');
}

// ------------------------------------------------------------------ the text inside the data, packed: a run of bytes that came before is a distance and a length
const SHORT = 4, LONG = SHORT + 255, FAR = 0xffff;
function pack(src) {
  const out = new Uint8Array(src.length + (src.length >> 3) + 16), last = new Int32Array(1 << 15).fill(-1); let n = 0, flag = 0, bit = 8;
  const hash = (i) => ((src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24)) * 2654435761) >>> 17;
  for (let i = 0; i < src.length;) {
    if (bit === 8) { flag = n++; out[flag] = 0; bit = 0; }
    let len = 0, from = -1;
    if (i + SHORT <= src.length) { const h = hash(i); from = last[h]; last[h] = i; if (from >= 0 && i - from <= FAR) while (len < LONG && i + len < src.length && src[from + len] === src[i + len]) len++; }
    if (len >= SHORT) { out[flag] |= 1 << bit; const far = i - from; out[n++] = far & 255; out[n++] = far >> 8; out[n++] = len - SHORT; for (let k = i + 1; k < i + len && k + SHORT <= src.length; k++) last[hash(k)] = k; i += len; } else out[n++] = src[i++];
    bit++;
  }
  return out.slice(0, n);
}
function unpack(src, size) {
  const out = new Uint8Array(size); let n = 0, i = 0;
  while (n < size && i < src.length) {
    const flag = src[i++];
    for (let bit = 0; bit < 8 && n < size; bit++) {
      if (!(flag & (1 << bit))) { out[n++] = src[i++]; continue; }
      const far = src[i] | (src[i + 1] << 8), len = src[i + 2] + SHORT; i += 3;
      for (let k = 0; k < len && n < size; k++, n++) out[n] = out[n - far];
    }
  }
  return out;
}
export const hasFile = (d) => d.length > HEAD + 4;
const textOf = (d) => (hasFile(d) ? new TextDecoder().decode(unpack(d.subarray(HEAD + 4), view(d).getUint32(HEAD, true))) : '');
function withText(d, bytes) { const p = pack(bytes), o = new Uint8Array(HEAD + 4 + p.length); o.set(d.subarray(0, HEAD)); view(o).setUint32(HEAD, bytes.length, true); o.set(p, HEAD + 4); return o; }

// ------------------------------------------------------------------ values in the text
const linesOf = (text) => { const m = new Map(); for (const l of text.split('\n')) { const i = l.indexOf(' '); if (i > 0 && l[0] === '/') m.set(l.slice(0, i), l.slice(i + 1)); } return m; };
/** A value of a line: a number, true or false, a text; a list of numbers as "1,2"; undefined when it is none of them. */
export function valueIn(s) { if (s === undefined) return undefined; try { const v = JSON.parse(s.replace(/ #raw$/, '')); return Array.isArray(v) ? v.join(',') : v; } catch { return undefined; } }
const pathOf = (r, t) => (r.common ? r.path : `/p/part/t/${t + 1}/${r.path}`), beside = (r, t, name) => pathOf(r, t).replace(/(knobs\/)?[^/]+$/, name);
const MODES = { lp: [true, false, false], hp: [false, false, true], bp: [false, true, false], notch: [true, false, true] };
/** The data of a value of the file, or null when the file does not have it. */
function fromFile(r, t, get) {
  if (r.key === 'svfMode') { const f = ['lp', 'bp', 'hp'].map((x) => get(`/p/part/t/${t + 1}/p/fa/1/${x}`)), m = Object.keys(MODES).find((k) => MODES[k].every((x, i) => x === f[i])); return f[0] === undefined ? null : m ? indexOf(r, m) : -1; }
  const v = get(pathOf(r, t));
  if (r.kind === 'rate' && get(beside(r, t, 'sync')) === true && typeof get(beside(r, t, 'div')) === 'number') return get(beside(r, t, 'div')) / 12; // while synced the division counts: the knob can lie
  if (v === undefined) return null;
  if (r.key === 'noiseSustain') return v ? 1 : 0;
  if (r.kind === 'l') return indexOf(r, r.list === 'category' && v === 'ORGANS' ? 'ORGAN' : v);
  return r.kind === 'b' ? (v ? 1 : 0) : typeof v === 'number' ? v : null;
}
const text = (v) => (typeof v === 'string' && /^\d,\d$/.test(v) ? `[${v.replace(',', ', ')}]` : JSON.stringify(v));
/** The lines of a value: [path, value]. */
function toFile(r, t, d) {
  const v = read(d, r, t), g = (key) => read(d, ROW[key], t), tempo = read(d, ROW.tempo), own = pathOf(r, t), to = (name) => beside(r, t, name);
  if (r.key === 'svfMode') return v < 0 ? [] : [1, 2].flatMap((n) => ['lp', 'bp', 'hp'].map((x, i) => [`/p/part/t/${t + 1}/p/fa/${n}/${x}`, MODES[LISTS.svf[v][0]][i]]));
  if (r.kind === 'l') { const x = LISTS[r.list][v]?.[0]; return x === undefined ? [] : r.key === 'voices' ? [[own, x], [to('voice-limit-mode'), x < 0 ? 'avail' : 'fix']] : [[own, x]]; }
  if (r.key === 'noiseSustain') return [[own, v ? 1 : 0], [to('ar'), !v]];
  if (r.kind === 'b') return [[own, !!v]];
  if (r.kind === 'semi') return [[own, v], [to('knobs/po'), clamp(v / 7, -1, 1)]];
  if (r.kind === 'detune') return [[own, v], [own.replace('knobs/detune', 'pitch-spread'), v]];
  if (r.kind === 'time') return [[own, v], [to(r.path.slice(-1)), g(`${r.env}Sync`) ? noteSeconds(envDivision(v), tempo) : envSeconds(v)]];
  if (r.kind === 'gate') return [[own, v], [to(r.path.split('/').pop()), g(`${r.env}Sync`) ? gateSeconds(v, tempo) : v]];
  if (r.kind === 'vary') { const w = LISTS.lfo[g(`${r.key.slice(0, 4)}Wave`)]?.[0]; return [[own, v], ...(w ? [[to(VARY[w]), v]] : [])]; }
  if (r.kind === 'rate') {
    if (!g(`${r.lfo}Sync`)) return [[own, v], [to('f'), lfoHz(v)], [to('knobs/r'), Math.log(1 + (Math.E - 1) * v)]];
    const i = divisionAt(v); return [[own, i / 12], [to('div'), i], [to('f'), 1 / (noteSeconds(i, tempo) * (1 / TIMING[LISTS.timing[g(`${r.lfo}Timing`)]?.[0] ?? 's']))]];
  }
  return [[own, v]];
}
/** Seconds of a delay, hold or fade that is synced: 0 is off, then the divisions from the shortest. */
export const gateSeconds = (v, tempo) => (v < 0.5 ? 0 : noteSeconds(DIVISIONS.length - Math.round(v), tempo));

// ------------------------------------------------------------------ files
/** {version, data} of a preset file, or null when it is none. Throws with a text for a file that cannot be used. */
export function readPresetFile(bytes) {
  if (bytes.length > 1 << 22 || bytes[0] !== 0x2f || !new TextDecoder('latin1').decode(bytes.subarray(0, 4096)).includes('/meta/')) return null;
  const lines = linesOf(new TextDecoder().decode(bytes)), get = (k) => valueIn(lines.get(k)), version = get('/p/version');
  if (typeof version !== 'number' || !lines.has('/p/part/t/1/p/fb/p')) return null;
  if (version > NEWEST) throw new Error(`This preset comes from a newer system (file version ${version}). The editor knows version ${NEWEST}, system 1.8.`);
  return { version, data: withText(headOf(get), bytes) };
}
function headOf(get) {
  const d = initPreset();
  for (const t of range(SYNTHS)) { for (const r of OWN) { const v = fromFile(r, t, get); if (v !== null) write(d, r, v, t); } putOn(d, t, get(`/p/part/t/${t + 1}/en`) === true); }
  for (const r of COMMON) { const v = fromFile(r, 0, get); if (v !== null) write(d, r, v); }
  return putName(d, get('/meta/name') ?? '');
}
/** What a change takes with it: the times of a synced envelope or LFO follow the switch and the tempo, the variation the wave. */
const takesAlong = (r) => (r.key === 'tempo' ? ROWS.filter((x) => ['time', 'gate', 'rate'].includes(x.kind)) : /Sync$/.test(r.key) && !/^osc/.test(r.key) ? ROWS.filter((x) => ['time', 'gate', 'rate'].includes(x.kind) && x.key.startsWith(r.key.slice(0, -4))) : /^lfo\dTiming$/.test(r.key) ? [ROW[`${r.key.slice(0, 4)}Rate`]] : /^lfo\dWave$/.test(r.key) ? [ROW[`${r.key.slice(0, 4)}Var`]] : []);
/** The preset file: the lines of `base` (or of the file that the preset came from) with the settings that differ put in.
 *  {bytes, missing: [setting that the file has no line for]}, or null when there is no file to start from. */
export function presetFile(d, base = null) {
  const from = base ? new TextDecoder().decode(base) : textOf(d);
  if (!from) return null;
  const lines = linesOf(from), get = (k) => valueIn(lines.get(k)), was = headOf(get), change = new Map(), missing = [];
  const same = (a, b) => a === b || (Number.isNaN(a) && Number.isNaN(b));
  for (const t of range(SYNTHS)) if (synthOn(d, t) !== synthOn(was, t)) change.set(`/p/part/t/${t + 1}/en`, synthOn(d, t));
  for (const r of ROWS) for (const t of r.common ? [0] : range(SYNTHS)) {
    if (same(read(d, r, t), read(was, r, t))) continue;
    for (const x of [r, ...takesAlong(r)]) for (const u of r.common && !x.common ? range(SYNTHS) : [t]) {
      if (x !== r && r.key === 'tempo' && !read(d, ROW[`${x.env ?? x.lfo}Sync`], u)) continue; // free times do not follow the tempo
      const list = toFile(x, u, d);
      if (list.length && !lines.has(list[0][0])) { if (x === r) missing.push(x.label); continue; }
      for (const [k, v] of list) if (lines.has(k) && !same(get(k), v)) change.set(k, v);
    }
  }
  if (presetName(d) !== presetName(was)) change.set('/meta/name', presetName(d));
  const out = change.size ? from.split('\n').map((l) => { const k = l.slice(0, l.indexOf(' ')); return change.has(k) ? `${k} ${text(change.get(k))}` : l; }).join('\n') : from;
  return { bytes: new TextEncoder().encode(out), missing: [...new Set(missing)], changed: change.size };
}
