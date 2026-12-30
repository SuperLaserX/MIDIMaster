// The program text of the Eventide Eclipse: lines of words that the unit itself sends (SysEx 35 -> 36) and takes (36). Every line and every
// name was seen in its own OS 4.01 in an emulator (tools/eventide/eclipse, docs/devices/eventide-eclipse.md).
//
//   number and version / name / effect categories / source categories / routing
//   algorithm A, "B" behind it: bypassed / mix 1 / mix 2 / level 1 / level 2, then the same for block B
//   settings of A: how many, then name=value / the same for B / hot keys: how many, then the setting each one turns
//   connections of A: how many, then a:name=*source|type and flags/amount / connections of B
//   tempo / settings of the modulators / connections of the modulators
//
// A setting that is not there has the value with which its algorithm starts.
import { ALGORITHMS, MODULATORS, LISTS, NOTES } from './eventide-eclipse-data.js';

export const SIZE = 6144, NAME = 15, HOT = 16, LINKS = 19, NO_KEY = '0x400c0000', BLOCKS = ['a', 'b', 'c'];
export const SOURCES = ['ext', 'hotkey_'].flatMap((s) => Array.from({ length: 16 }, (_, i) => `${s}${i + 1}`)).concat(['param1', 'param2', 'param3', 'param4', 'lfo#1', 'adsr#1', 'follower#1', 'bpm']);
export const TYPES = ['Absolute', 'Unipolar', 'Bipolar', 'Reserved', 'Minimum / maximum'];
/** The settings outside the two blocks that a hot key can turn: object of the unit -> text. */
export const COMMON_KEYS = { '0x40030101': 'Block A mix 1', '0x40030102': 'Block A mix 2', '0x40030104': 'Block A level 1', '0x40030105': 'Block A level 2', '0x40030111': 'Block B mix 1', '0x40030112': 'Block B mix 2', '0x40030114': 'Block B level 1', '0x40030115': 'Block B level 2', '0x40090002': 'Tempo' };

const num = (t, d = 0) => { const v = Number.parseFloat(t); return Number.isFinite(v) ? v : d; };
const made = new Map();
/** An algorithm by its number: {n, title, info, groups: [[title, [control]]], controls, byName}. */
export function algorithm(n) {
  if (made.has(n)) return made.get(n); const A = n === 'c' ? MODULATORS : ALGORITHMS[n]; if (!A) return null;
  const [title, info, groups] = A, controls = [], byName = new Map();
  const g = groups.map(([t, items]) => [t, items.map(([name, label, at, start, a, b, step, show, more]) => {
    const c = typeof a === 'string' ? { name, label, at, start, list: listOf(a), min: 0, max: listOf(a).length - 1, step: 1 } : { name, label, at, start, min: a, max: b, step, show: show ?? '%0f' };
    const extra = typeof a === 'string' ? b : more; if (extra?.with) c.with = extra.with; if (extra?.more) c.more = true; c.i = controls.push(c) - 1; if (name) byName.set(name, c); return c;
  })]);
  const out = { n, title, info, groups: g, controls, byName, triggers: A[3] ?? [], raw: A[4] ?? '' }; made.set(n, out); return out;
}
const lists = new Map();
/** The words of a list; the long frequency lists are curves: "cube|square from to". */
export function listOf(id) {
  if (lists.has(id)) return lists.get(id); let l = LISTS[id];
  if (typeof l === 'string') { const [curve, lo, hi, count] = l.split(' '), a = Number(lo), b = Number(hi), k = Number(count) - 1; l = Array.from({ length: k + 1 }, (_, i) => { const t = 2 * i / k - 1, v = curve === 'cube' ? a + (b - a) * (i / k) ** 3 : (a + b) / 2 + (b - a) / 2 * t * Math.abs(t); return Math.abs(v) >= 1000 ? `${Math.round(v)}` : `${Number(v.toPrecision(4))}`; }); }
  lists.set(id, l); return l;
}

// ------------------------------------------------------------------ text <-> parts
const LINK = /^([abc]):([^=]+)=(\*?)([^|]+)\|([0-9A-Fa-f]{2})([/!|])\s*([^|\s]+)\s*(?:\|\s*(\S+))?\s*$/;
function linkOf(line) {
  const m = LINK.exec(line); if (!m) return { raw: line };
  return { block: m[1], name: m[2].trim(), star: m[3], source: m[4].trim(), flags: Number.parseInt(m[5], 16), sep: m[6], amount: num(m[7]), ...(m[8] !== undefined ? { max: num(m[8]) } : {}) };
}
const short = (v) => String(Number(Number(v).toPrecision(4)));
const linkLine = (l) => l.raw ?? `${l.block}:${l.name}=${l.star}${l.source}|${l.flags.toString(16).toUpperCase().padStart(2, '0')}${l.sep}${short(l.amount)}${(l.flags & 7) === 4 || l.max !== undefined ? `|${short(l.max ?? l.amount)}` : ''}`;
/** A text as parts, or null when it is no program of the Eclipse. */
export function partsOf(text) {
  const L = String(text).split(/\r\n|\r|\n/), head = /^\s*(\d+)\s+(\d+(?:\.\d+)?)\s*(\S*)\s*$/.exec(L[0] ?? ''); if (!head || L.length < 24) return null;
  const intAt = (i) => (/^\s*\d+\s*$/.test(L[i] ?? '') ? Number(L[i]) : null), alg = (i) => /^\s*(\d+)\s*(B?)\s*$/.exec(L[i] ?? ''), a = alg(5), b = alg(10);
  if ([2, 3, 4].some((i) => intAt(i) === null) || !a || !b) return null;
  let p = 15; const take = () => { const n = intAt(p); if (n === null || n > 200 || p + n >= L.length) throw new Error('short'); const out = L.slice(p + 1, p + 1 + n); p += n + 1; return out; };
  const values = (lines) => new Map(lines.filter((x) => x.includes('=')).map((x) => { const i = x.indexOf('='); return [x.slice(0, i).trim(), num(x.slice(i + 1))]; }));
  try {
    const pa = values(take()), pb = values(take()), hot = take().map((x) => x.trim()), la = take(), lb = take(), tempo = num(L[p++], 100), pc = values(take()), lc = take();
    const block = (m, i, v) => ({ alg: Number(m[1]), bypass: m[2] === 'B', mix: [num(L[i + 1]), num(L[i + 2])], level: [num(L[i + 3]), num(L[i + 4])], values: v });
    while (hot.length < HOT) hot.push(NO_KEY);
    return { number: Number(head[1]), version: head[2], name: L[1], effects: intAt(2), sources: intAt(3), routing: intAt(4), a: block(a, 5, pa), b: block(b, 10, pb), c: { values: pc }, hot: hot.slice(0, HOT).map((x) => (/^(0x0|[a-e]:)$/.test(x) ? NO_KEY : x)), links: [...la, ...lb, ...lc].slice(0, LINKS).map(linkOf), tempo };
  } catch { return null; }
}
const fixed = (v, n) => Number(v).toFixed(n);
export function textOf(p) {
  const V = (m) => [String(m.size), ...[...m].map(([k, v]) => `${k}=${trim(v)}`)], links = (b) => { const l = p.links.filter((x) => x && (x.raw ? x.raw[0] : x.block) === b); return [String(l.length), ...l.map(linkLine)]; };
  const block = (b) => [`${b.alg}${b.bypass ? ' B' : '  '}`, ...b.mix.map((v) => String(Math.round(v))), ...b.level.map((v) => fixed(v, 6))];
  return [`${p.number} ${p.version}  `, p.name.trim() ? p.name : 'No name', p.effects, p.sources, p.routing, ...block(p.a), ...block(p.b), ...V(p.a.values), ...V(p.b.values), String(p.hot.length), ...p.hot, ...links('a'), ...links('b'), String(Math.round(p.tempo)), ...V(p.c.values), ...links('c'), ''].join('\r\n');
}
/** The unit writes the text into 2048 characters: with a longer one it overwrites its own memory and stops (seen from 2079 on, in the emulator). */
export const LIMIT = 2040;
/** How long the unit makes this text: it leaves out start values and writes four decimals. */
export function unitSize(p) {
  const q = { ...p, name: p.name.padEnd(NAME) }; for (const b of ['a', 'b', 'c']) { const A = algorithm(b === 'c' ? 'c' : p[b].alg); q[b] = { ...p[b], values: new Map([...p[b].values].filter(([k, v]) => { const c = A?.byName.get(k); return !c || v !== c.start; })) }; }
  let n = textOf(q).length; for (const b of ['a', 'b', 'c']) for (const [k, v] of q[b].values) if (!algorithm(b === 'c' ? 'c' : p[b].alg)?.byName.get(k)?.list) n += Number(v).toFixed(4).length - trim(v).length; return n;
}
const trim = (v) => (Number.isInteger(v) ? String(v) : fixed(v, 4));

// ------------------------------------------------------------------ data: the text and zeros behind it
const read = (d) => { let e = d.indexOf(0); if (e < 0) e = d.length; let s = ''; for (let i = 0; i < e; i += 4096) s += String.fromCharCode(...d.subarray(i, Math.min(e, i + 4096))); return s; };
export const textIn = read;
const kept = new WeakMap(), later = (d) => kept.get(d);
// The text has the connections by block. The last bytes of the data say at which place of the page each of them stands (0: in the order of the
// text), so that a change of its target does not move it to another place.
const TAIL = SIZE - LINKS, order = (l) => ['a', 'b', 'c'].flatMap((b) => l.flatMap((x, i) => (x && (x.raw ? x.raw[0] : x.block) === b ? [i] : [])));
/** The parts of a program; the same object until its bytes change. links: 19 places, null: free. */
export function parse(d) {
  const t = read(d), at = d.subarray(TAIL), k = later(d), key = `${t}\0${at}`; if (k?.key === key) return k.p;
  const p = partsOf(t); if (p) { const l = p.links; p.links = Array(LINKS).fill(null); l.forEach((x, i) => { const n = at[i] ? at[i] - 1 : i; p.links[n < LINKS && !p.links[n] ? n : p.links.indexOf(null)] = x; }); }
  kept.set(d, { key, p }); return p;
}
export function write(d, p) {
  const t = textOf(p); if (t.length >= TAIL) throw Object.assign(new Error('This program is too long.'), { refused: true });
  d.fill(0); for (let i = 0; i < t.length; i++) d[i] = t.charCodeAt(i) & 127;
  const l = order(p.links); if (l.some((n, i) => n !== i)) l.forEach((n, i) => { d[TAIL + i] = n + 1; }); kept.set(d, { key: `${t}\0${d.subarray(TAIL)}`, p }); return d;
}
/** Another copy of the text is made: the lines in the order and form of this file, so that the same program has the same bytes. */
export function dataOf(text) { const p = partsOf(text); if (!p) return null; clean(p); return write(new Uint8Array(SIZE), p); }
/** A program without the number under which the unit had it: that is no part of the sound. */
function clean(p) { p.number = 0; p.version = '4.01'; p.name = p.name.trimEnd().slice(0, NAME); }

// ------------------------------------------------------------------ values
export const algOf = (p, b) => algorithm(b === 'c' ? 'c' : p[b].alg);
export const valueOf = (p, b, c) => p[b].values.get(c.name) ?? c.start;
export const clampTo = (c, v) => { const n = Math.min(c.max, Math.max(c.min, v)); return c.step ? Number((c.min + Math.round((n - c.min) / c.step) * c.step).toFixed(6)) : n; };
/** What a note is at a tempo: seconds. */
export const noteSeconds = (word, tempo) => (NOTES[word] ? NOTES[word] * 240 / tempo : null);
const linked = (c, word, tempo, partner) => { if (word === 'off' && partner) return clampTo(partner, 0); const s = noteSeconds(word, tempo); if (s === null || !partner) return null; const u = partner.show; return clampTo({ ...partner, step: 0 }, / hz/i.test(u) ? 1 / s : / ms/.test(u) ? 1000 * s : s); };
/** The clock that notes follow: that of the modulators, which the tempo of the program sets (mode 1) or not. */
const clockOf = (p) => valueOf(p, 'c', algorithm('c').byName.get('bpm'));
/** Set a control as the unit does: a master control takes its followers along, a note sets the time or the rate beside it. */
export function setValue(p, b, c, v) {
  const x = clampTo(c, v), A = algOf(p, b); p[b].values.set(c.name, x);
  if (b === 'c' && ['seconds', 'bpm', 'rate_1', 'mode'].includes(c.name)) { clock(p, c.name); return; }
  for (const name of c.with ?? []) { const q = A.byName.get(name); if (!q) continue; if (c.list && !q.list) { const y = linked(c, c.list[x], clockOf(p), q); if (y !== null) p[b].values.set(name, y); } else p[b].values.set(name, clampTo(q, x)); }
}
/** The clock of the modulators: tempo, seconds and the rate of the LFO belong together; the notes in the blocks follow. */
function clock(p, by) {
  const A = algorithm('c'), get = (k) => valueOf(p, 'c', A.byName.get(k)), put = (k, v) => p.c.values.set(k, clampTo({ ...A.byName.get(k), step: 0 }, v)), note = NOTES[A.byName.get('rate_1').list[get('rate_1')]];
  if (by === 'tempo' || by === 'mode') { if (get('mode') !== 1) return; put('bpm', p.tempo); put('seconds', 60 / p.tempo); } else if (by === 'seconds') put('bpm', 60 / Math.max(0.001, get('seconds'))); else if (by === 'bpm') put('seconds', 60 / Math.max(0.345, get('bpm')));
  if (note) put('rate1', 1 / (note * 4 * get('seconds'))); if (by === 'rate_1') return;
  for (const b of ['a', 'b']) { const B = algOf(p, b); for (const c of B?.controls ?? []) if (c.list && c.with && c.list[valueOf(p, b, c)] !== 'off') for (const name of c.with) { const q = B.byName.get(name); if (!q || q.list) continue; const y = linked(c, c.list[valueOf(p, b, c)], get('bpm'), q); if (y !== null) p[b].values.set(name, y); } }
}
export function setTempo(p, bpm) { p.tempo = Math.min(300, Math.max(30, Math.round(bpm))); clock(p, 'tempo'); }
/** With the routing 4 the unit plays block A only and mutes block B. */
export function setRouting(p, v) { p.routing = v; if (v !== 4) return; setAlgorithm(p, 'b', 100); Object.assign(p.b, { bypass: false, mix: [100, 100], level: [0, 0] }); }
/** Another algorithm for a block: it starts with its own values; hot keys and connections to settings that it does not have go. */
export function setAlgorithm(p, b, n) {
  if (!algorithm(n) || p[b].alg === n) return; p[b].alg = n; p[b].values = new Map(); const A = algorithm(n), has = (k) => A.byName.has(k);
  p.hot = p.hot.map((x) => (x.startsWith(`${b}:`) && !has(x.slice(2)) ? NO_KEY : x)); p.links = p.links.map((l) => (l && !l.raw && l.block === b && !has(l.name) ? null : l));
}
export const show = (c, v) => { if (c.list) return c.list[v] ?? String(v); const m = /%(\d)f(.*)$/.exec(c.show); return `${c.show.slice(0, m.index)}${Number(v).toFixed(Number(m[1]))}${m[2]}`; };
/** Every setting that a hot key or a connection can reach, in the order of the pages: [[key, text]]. */
export function targets(p) {
  const out = []; for (const b of BLOCKS) { const A = algOf(p, b); for (const [t, items] of A?.groups ?? []) for (const c of items) if (c.name) out.push([`${b}:${c.name}`, `${b === 'c' ? 'Modulator' : b.toUpperCase()}: ${c.label}${/\d|^Master/.test(c.label) || A.groups.length < 3 ? '' : ` (${t})`}`]); }
  return out;
}
