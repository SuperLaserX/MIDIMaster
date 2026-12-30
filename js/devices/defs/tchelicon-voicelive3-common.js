// TC-Helicon VoiceLive 3 (OS 2.3): messages, memory, values and the simulator. Proven with the unit's own program in an emulator; see
// docs/devices/tchelicon-voicelive3.md.
//
// F0 00 01 38 <SysEx ID> 6D <command> <data> F7. Numbers travel in groups of seven bits, the high ones first: a preset number as two, a value as four
// (28 bits with sign). A preset has 1 to 10 steps, each with 472 values. The edit buffer (preset 0) holds only the step in use.
import { PRESET, SETUP, TEXTS } from './tchelicon-voicelive3-table.js';

export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]);
export const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);
export const PRESETS = 500, STEPS = 10, VALUES = PRESET.length, SETTINGS = SETUP.length, NAME = 15, MODEL = 0x6d, ANY = 0x7f;
/** A preset in the editor: name (15), tags (4), number of steps, the step that is shown, then each step with its values of four bytes. */
export const AT = { tags: 15, count: 19, shown: 20, values: 21 }, STEP = 4 * VALUES, SIZE = AT.values + STEPS * STEP, SETUP_SIZE = 4 * SETTINGS;
const PER = 50, PACKETS = Math.ceil(VALUES / PER), SETUP_PER = 25, SETUP_PACKETS = Math.ceil(SETTINGS / SETUP_PER), VERSION = 200, SETUP_VERSION = 108;

const get4 = (d, o) => d[o] << 24 | d[o + 1] << 16 | d[o + 2] << 8 | d[o + 3], put4 = (d, o, v) => { d[o] = v >> 24 & 255; d[o + 1] = v >> 16 & 255; d[o + 2] = v >> 8 & 255; d[o + 3] = v & 255; };
export const countOf = (d) => clampTo(d[AT.count] || 1, 1, STEPS), shownOf = (d) => Math.min(d[AT.shown], countOf(d) - 1);
export const stepAt = (s) => AT.values + s * STEP, valAt = (d, s, i) => get4(d, stepAt(s) + 4 * i), putAt = (d, s, i, v) => put4(d, stepAt(s) + 4 * i, v);
/** A value of the step that is shown. */
export const val = (d, i) => valAt(d, shownOf(d), i), setVal = (d, i, v) => putAt(d, shownOf(d), i, v), setupVal = (d, i) => get4(d, 4 * i), setSetup = (d, i, v) => put4(d, 4 * i, v);
export const tagsOf = (d) => get4(d, AT.tags), setTags = (d, v) => put4(d, AT.tags, v & 0xfffffff);

// ------------------------------------------------------------------ texts
export const textOf = (d) => { let s = ''; for (let i = 0; i < NAME && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
export const nameOf = (d) => textOf(d) || 'No name';
/** The characters of a name. The unit makes a space of any other. */
export const CHARS = ' !$%&\'+-./0123456789=?ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const setName = (d, t) => { const s = String(t ?? '').slice(0, NAME).replace(/./gsu, (c) => (CHARS.includes(c) ? c : ' ')).trimEnd(); range(NAME).forEach((i) => { d[i] = s.charCodeAt(i) || 0; }); return d; };
/** The texts the display shows for a parameter: a list from the lowest value up, or null when they are plain numbers (see format). */
const lists = new Map();
export function textsOf(row) {
  const [, lo, hi, , t] = row; if (typeof t === 'string' && !t.startsWith('#freq')) return null; const key = `${t}:${hi - lo}`; if (lists.has(key)) return lists.get(key); let l;
  if (typeof t === 'string') { const from = Number(t.slice(5)); l = range(hi - lo + 1).map((i) => `${Math.round(20 * 2 ** ((i + from) / 24))} Hz`); }
  else l = TEXTS[t].split('|').flatMap((s) => { const m = /^~(.*?)~(-?[\d.]+)~(-?[\d.]+)~(\d+)~(.*)$/.exec(s); if (!m) return [s]; const dec = (m[2].split('.')[1] || '').length; return range(+m[4]).map((i) => `${m[1]}${(+m[2] + i * +m[3]).toFixed(dec)}${m[5]}`); });
  lists.set(key, l); return l;
}
export const NUMBERS = { raw: (v) => String(v), ms: (v) => `${v} ms`, ms10: (v) => `${10 * v} ms`, hz100: (v) => `${(v / 100).toFixed(2)} Hz`, shift: (v) => (v ? `${v > 0 ? '+' : ''}${v}` : 'UNI') };
export const textFor = (row, v) => textsOf(row)?.[v - row[1]] ?? NUMBERS[String(row[4]).slice(1)]?.(v) ?? String(v);

// ------------------------------------------------------------------ memory
/** Everything in range, as the unit keeps it. Steps that are not in the preset are empty. */
export function clean(data) {
  const d = new Uint8Array(SIZE); d.set(Uint8Array.from(data).subarray(0, SIZE)); setName(d, String.fromCharCode(...d.subarray(0, NAME)).split('\0')[0]); d[AT.tags] &= 15; d[AT.count] = countOf(d); d[AT.shown] = shownOf(d);
  range(d[AT.count]).forEach((s) => PRESET.forEach(([, lo, hi], i) => { const v = valAt(d, s, i); if (v < lo || v > hi) putAt(d, s, i, clampTo(v, lo, hi)); })); d.fill(0, stepAt(d[AT.count])); return d;
}
export function initPreset(name = 'Init') { const d = new Uint8Array(SIZE); setName(d, name); d[AT.count] = 1; PRESET.forEach(([, , , v], i) => putAt(d, 0, i, v)); return d; }
export function initSetup() { const d = new Uint8Array(SETUP_SIZE); SETUP.forEach(([, , , v], i) => setSetup(d, i, v)); setSetup(d, 77, 0); return d; }
/** In range, and the guitar at 0 dB in the main mix unless its output has a variable level, as the unit does it. */
export const cleanSetup = (data) => { const d = Uint8Array.from(data); SETUP.forEach(([, lo, hi], i) => setSetup(d, i, clampTo(setupVal(d, i), lo, hi))); if (!setupVal(d, 94)) setSetup(d, 77, 0); return d; };
/** One step as a preset of its own, as the edit buffer has it. */
export function oneStep(d, s = shownOf(d)) { const o = new Uint8Array(SIZE); o.set(d.subarray(0, AT.values)); o[AT.count] = 1; o[AT.shown] = 0; o.set(d.subarray(stepAt(s), stepAt(s + 1)), AT.values); return o; }
/** The edit buffer put into the steps of its preset: into the step that is most like it. The unit does not tell which step is in use. The name and the
 *  tags stay those of the preset: a message for the edit buffer does not change them in the unit. */
export function mergeStep(preset, buffer) {
  if (!preset) return buffer; const d = Uint8Array.from(preset), far = range(countOf(d)).map((s) => range(VALUES).filter((i) => valAt(d, s, i) !== valAt(buffer, 0, i)).length), s = far.indexOf(Math.min(...far));
  d[AT.shown] = s; d.set(buffer.subarray(AT.values, AT.values + STEP), stepAt(s)); return d;
}
/** A new number of steps; a new step begins as the last one. */
export function setCount(d, n) { const was = countOf(d), now = clampTo(n, 1, STEPS); for (let s = was; s < now; s++) d.copyWithin(stepAt(s), stepAt(was - 1), stepAt(was)); d.fill(0, stepAt(now)); d[AT.count] = now; d[AT.shown] = Math.min(d[AT.shown], now - 1); }

// ------------------------------------------------------------------ messages
const two = (n) => [n >> 7 & 127, n & 127], four = (v) => [v >> 21 & 127, v >> 14 & 127, v >> 7 & 127, v & 127], un2 = (b, o) => b[o] << 7 | b[o + 1], un4 = (b, o) => (b[o] << 25 | b[o + 1] << 18 | b[o + 2] << 11 | b[o + 3] << 4) >> 4;
const sum = (l) => l.reduce((a, v) => (a + v) & 127, 0);
export const msg = (id, ...body) => Uint8Array.from([0xf0, 0, 1, 0x38, id & 127, MODEL, ...body, 0xf7]), idOf = (ctx) => (ctx?.deviceId ?? 0) & 127;
export const ask = { preset: (id, n) => msg(id, 0x45, ...two(n)), head: (id, n) => msg(id, 0x46, ...two(n)), setup: (id) => msg(id, 0x15, 0), value: (id, n) => msg(id, 0x47, ...two(n)) };
export const valueMessage = (id, n, v) => msg(id, 0x22, ...two(n), ...four(v)), doneMessage = (id, code, n = 0) => msg(id, 0x34, code, ...two(n));
export const headMessage = (id, n, d) => msg(id, 0x20, ...two(n), ...two(VERSION), ...d.subarray(0, NAME), ...four(tagsOf(d)), countOf(d));
/** A whole preset: its header, then ten messages for each step. Number 0 is the edit buffer; it takes one step, the one that is shown. */
export function presetMessages(id, n, d0) {
  const d = n ? d0 : oneStep(d0), out = [headMessage(id, n, d)];
  range(countOf(d) * PACKETS).forEach((k) => { const s = Math.floor(k / PACKETS), body = range(PER).flatMap((q) => { const i = PER * (k % PACKETS) + q; return four(i < VALUES ? valAt(d, s, i) : 0); }); out.push(msg(id, 0x21, k, ...body, sum(body))); }); return out;
}
export const setupMessages = (id, d) => range(SETUP_PACKETS).map((k) => { const body = range(SETUP_PER).flatMap((q) => { const i = SETUP_PER * k + q; return four(i < SETTINGS ? setupVal(d, i) : 0); }); return msg(id, 0x13, ...two(SETUP_VERSION), k, ...body, sum(body)); });
export const flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m))), isOurs = (b) => b?.[0] === 0xf0 && b[1] === 0 && b[2] === 1 && b[3] === 0x38 && b[5] === MODEL && b.at(-1) === 0xf7;
/** What unit 34 says after a write. */
export const RESULTS = { 1: 'received', 2: 'no such preset', 3: 'could not store', 4: 'made by another software version', 5: 'damaged on the way', 6: 'wrong number of steps', 9: 'a part is missing' };
const ASKS = { 0x45: 'preset', 0x46: 'head', 0x47: 'value', 0x15: 'setup' };
/** One message. A preset and the setup are several: join() puts them together. */
export function parse(b0) {
  const b = b0 && Uint8Array.from(b0); if (!isOurs(b) || b.subarray(1, -1).some((v) => v > 127)) return null; const id = b[4], op = b[6], n = b.length, broken = { what: 'broken', id, op };
  if (ASKS[op]) return n >= 9 ? { what: 'ask', of: ASKS[op], id, n: op === 0x15 ? 0 : un2(b, 7) } : broken;
  if (op === 0x20) return n === 32 ? { what: 'head', id, n: un2(b, 7), version: un2(b, 9), name: b.slice(11, 26), tags: un4(b, 26), count: b[30] } : broken;
  if (op === 0x21) return n === 210 && sum(b.subarray(8, 208)) === b[208] ? { what: 'part', id, k: b[7], values: range(PER).map((i) => un4(b, 8 + 4 * i)) } : broken;
  if (op === 0x13) return n === 112 && sum(b.subarray(10, 110)) === b[110] ? { what: 'setupPart', id, version: un2(b, 7), k: b[9], values: range(SETUP_PER).map((i) => un4(b, 10 + 4 * i)) } : broken;
  if (op === 0x22) return n === 14 ? { what: 'value', id, n: un2(b, 7), v: un4(b, 9) } : broken;
  if (op === 0x34) return { what: 'done', id, code: b[7], n: n > 10 ? un2(b, 8) : 0, ok: b[7] === 1 }; return { what: 'other', id, op };
}
/** Takes messages one by one and gives a whole preset {what, n, data} or setup when its last part comes. */
export function joiner() {
  let head = null, d = null, next = 0, set = null, at = 0;
  return (m) => {
    if (m?.what === 'head') { head = m.count >= 1 && m.count <= STEPS && m.version === VERSION ? m : null; next = 0; if (head) { d = new Uint8Array(SIZE); d.set(m.name); setTags(d, m.tags); d[AT.count] = m.count; } return null; }
    if (m?.what === 'part') { if (!head || m.k !== next) { head = null; return null; } const s = Math.floor(next / PACKETS), from = PER * (next % PACKETS); m.values.forEach((v, q) => { if (from + q < VALUES) putAt(d, s, from + q, v); }); next++; if (next < head.count * PACKETS) return null; const r = { what: 'preset', id: head.id, n: head.n, data: clean(d) }; head = null; return r; }
    if (m?.what === 'setupPart') { if (m.version !== SETUP_VERSION) { set = null; return null; } if (!m.k) { set = new Uint8Array(SETUP_SIZE); at = 0; } if (!set || m.k !== at) { set = null; return null; } m.values.forEach((v, q) => { if (SETUP_PER * at + q < SETTINGS) setSetup(set, SETUP_PER * at + q, v); }); at++; if (at < SETUP_PACKETS) return null; const r = { what: 'setup', id: m.id, n: 0, data: set }; set = null; return r; } return null;
  };
}
/** The whole presets and setups in a list of messages, each with the messages it was made of. */
export function join(msgs) { const j = joiner(), out = []; let from = []; for (const raw of msgs) { const m = parse(raw); if (m?.what === 'head' || (m?.what === 'setupPart' && !m.k)) from = []; from.push(Uint8Array.from(raw)); const r = j(m); if (r) { out.push({ ...r, msgs: from }); from = []; } } return out; }
export const IDENTITY = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7];

// ------------------------------------------------------------------ the simulator
/** Presets of our own for the demo: one effect after the other, some with two or three steps. */
const DEMO = [['Two up', { 285: 1, 29: 0 }], ['Low choir', { 285: 1, 289: 1, 29: 1 }], ['Slap', { 283: 1, 134: 17 }], ['Long hall', { 284: 1, 177: 20 }], ['Doubled', { 286: 1, 80: 2 }], ['Tuned', { 288: 1, 271: 0 }], ['Phone line', { 287: 1, 220: 2 }], ['Clean guitar', { 300: 1, 0: 1, 298: 1 }], ['Chop', { 290: 1, 317: 0 }], ['Robot', { 292: 1, 211: 0 }]];
export const HELD = 60;
export function demoPreset(n) { const [name, set] = DEMO[n % DEMO.length], d = initPreset(n < DEMO.length ? name : `${name} ${1 + Math.floor(n / DEMO.length)}`), put = (l) => Object.entries(l).forEach(([i, v]) => setVal(d, +i, v)); setTags(d, 1 << (n % 21)); put(set); if (n % 5 === 3) { setCount(d, 2 + n % 2); d[AT.shown] = 1; put({ 285: 1, 283: 1 }); d[AT.shown] = 0; } return d; }
export function simulate() {
  const st = { id: 0, /* the SysEx ID */ presets: range(PRESETS).map((n) => (n < HELD ? demoPreset(n) : null)), setup: initSetup(), now: 1, step: 0, sent: [] }; const sync = () => { st.edit = oneStep(st.presets[st.now - 1] || initPreset(), 0); st.step = 0; }; sync(); let j = joiner(), bad = null, bank = 0;
  const done = (code, n) => [doneMessage(st.id, code, n)], numbers = new Map(PRESET.map(([s], i) => [s, i]).filter(([s]) => s)), setNumbers = new Map(SETUP.map(([s], i) => [s, i]).filter(([s]) => s));
  const load = (n) => { if (!st.presets[n - 1]) return; st.now = n; setSetup(st.setup, 1, n); sync(); };
  return {
    state: st, load,
    handle(b) {
      const s = b[0] & 0xf0; if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0, 1, 0x38, MODEL, 0, 0, 0, 0, 0xf7])];
      if (s === 0xb0 && b[1] === 32) { bank = b[2]; return []; } if (s === 0xc0) { load(bank * 128 + b[1] + 1); return []; }
      const m = b[0] === 0xf0 ? parse(b) : null; if (!m || (m.id !== st.id && m.id !== ANY && setupVal(st.setup, 14) !== ANY)) return [];
      if (m.what === 'ask') {
        if (m.of === 'setup') return setupMessages(st.id, st.setup); if (m.of === 'value') { const i = numbers.get(m.n), q = setNumbers.get(m.n); return i !== undefined ? [valueMessage(st.id, m.n, val(st.edit, i))] : q !== undefined ? [valueMessage(st.id, m.n, setupVal(st.setup, q))] : []; }
        const d = m.n ? st.presets[m.n - 1] : st.edit; return !d ? done(2, m.n) : m.of === 'head' ? [headMessage(st.id, m.n, d)] : presetMessages(st.id, m.n, d);
      }
      if (m.what === 'value') { const i = numbers.get(m.n), q = setNumbers.get(m.n); if (i !== undefined) setVal(st.edit, i, clampTo(m.v, PRESET[i][1], PRESET[i][2])); else if (q !== undefined) { setSetup(st.setup, q, m.v); st.setup = cleanSetup(st.setup); } return []; }
      if (m.what === 'broken') { bad = 5; return m.op === 0x21 || m.op === 0x13 ? done(5) : []; } if (m.what === 'head') { bad = m.n > PRESETS ? 2 : (m.n === 0 && m.count !== 1) || m.count < 1 || m.count > STEPS ? 6 : null; if (bad) { j = joiner(); return done(bad, m.n); } }
      const r = j(m); if (!r) return []; if (r.what === 'setup') { st.setup = cleanSetup(r.data); const out = done(1); st.id = setupVal(st.setup, 14) % ANY; return out; }
      if (r.n) { st.presets[r.n - 1] = r.data; if (r.n === st.now) sync(); } else st.edit.set(r.data.subarray(AT.values), AT.values); return done(1, r.n);
    },
  };
}
