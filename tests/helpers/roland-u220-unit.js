// The U-220 and U-20 for tests: the units' own operating systems (U-220 1.00, 1.01, 1.02; U-20 1.03, 3.03) in tools/roland/la/u220.mjs,
// what the tests read from them, and the app's own queue on top of one in real time. The images are in re/roland/u220 and
// re/roland/u110; tests skip without them (`skip`).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as U from '../../js/devices/defs/roland-u220-data.js';
import u220 from '../../js/devices/defs/roland-u220.js';
import u20 from '../../js/devices/defs/roland-u20.js';
import { readParam, writeParam, paramRange, formatParam } from '../../js/core/model/memmap.js';
import { Emitter } from '../../js/core/emitter.js';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { waitAfter } from '../../js/devices/generic/pacing.js';
import { step } from './random.js';

const RE = new URL('../../re/roland/', import.meta.url), file = (n) => new URL(n, RE), WAVES = [...[0, 1, 2, 3].map((i) => `u110/wave${i}.bin`), 'u220/wave4.bin', 'u220/wave5.bin'];
export const ROMS = { '1.00': 'u-220-v100', 1.01: 'u-220-v101', 1.02: 'u-220-v102', 1.03: 'u-20-v103', 3.03: 'u-20-v303' };
export const isU20 = (v) => v === '1.03' || v === '3.03', defOf = (v) => (isU20(v) ? u20 : u220);
export const cardFile = (n) => file(`cm32p/cards/sn-u110-${String(n).padStart(2, '0')}.bin`), cardsHere = (l) => l.filter((n) => existsSync(cardFile(n)));
export const skip = { skip: ![...WAVES, ...Object.values(ROMS).map((r) => `u220/${r}.bin`)].every((n) => existsSync(file(n))) && 're/roland/u220 is missing' };
let boxes = null;
/** A unit after its memory was set up by its own "Memory Initialize"; the U-20 with a RAM card (`ram`), initialized by the unit too. */
export async function unit(v, cards = [], ram = true) {
  const M = await import('../../tools/roland/la/u220.mjs'), { uncross } = await import('../../tools/roland/la/u110.mjs'), load = (f) => new Uint8Array(readFileSync(f)); boxes ??= WAVES.map((n) => uncross(load(file(n))));
  const m = new M.U220({ kind: isU20(v) ? 'u20' : 'u220', rom: load(file(`u220/${ROMS[v]}.bin`)), waves: boxes, cards: cards.map((n) => uncross(load(cardFile(n)))), card: isU20(v) && ram ? new Uint8Array(0x8000) : null }).boot(6000);
  m.ms(2500); m.press(0x6d); m.ms(6000); m.out = []; if (v === '1.03') m.fixed[0x3e5] |= 0x20; return m; // Rx SysEx is Off in 1.03 until the panel switches it on
}
export const obj = (def, key) => def.objects.find((o) => o.key === key), byKey = (o, k) => o.params.find((p) => p.key === k);
export const context = (deviceId = 16) => ({ deviceId, channel: 0, data: {}, loaded: new Set() });
export const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
export const few = (l, n) => (l.length <= n ? l : [l[0], l[1], l[l.length >> 1], l.at(-1)]);
let seed = 7; export const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
export const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]), bytes = (m) => list(m).map((x) => Uint8Array.from(x));
/** Every setting anywhere in its range; the reserves together at most 30. */
export const random = (o) => { const d = o.init(); for (const p of o.params) { const v = values(p); if (p.label === 'Voice Reserve') writeParam(d, p, rnd(5)); else writeParam(d, p, v[rnd(v.length)]); } return o.key === 'chord' ? o.fromSyx(bytes(o.toSyx(d, context()))) : d; };
export const same = (a, b, msg = 'the unit holds what the editor shows') => assert.deepEqual(Array.from(a), Array.from(b), msg);
export const sysexOf = (out) => { const r = []; let c = null; for (const b of out) { if (b === 0xfe) continue; if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7 && c) { r.push(Uint8Array.from(c)); c = null; } } return r; };
/** Where the OS keeps what is played, and its memory (battery RAM from 10000h on; the RAM card has the same places). */
export const LIVE = { system: (u) => (u ? 0x13e0 : 0x1400), performance: () => 0x1430, patch: (_u, n) => 0x1480 + 32 * n, rhythm: () => 0x1540, keyboard: () => 0x1400, chord: (_u, n) => 0x1a80 + 112 * n };
export const STORE = { u220: { performance: 0x3000, patch: 0x4400, rhythm: 0x5400, map: 0x2800 }, u20: { keyboard: 0x2800, chord: 0x3000, performance: 0x3380, patch: 0x4780, rhythm: 0x5780 } };
export const live = (m, key, size, n = 0) => (key === 'map' ? m.ram.slice(0x2800, 0x2800 + size) : m.bytes(LIVE[key](m.kind === 'u20', n), size));
/** Place i of `key` in the unit's memory (bank 1: the U-20's RAM card). */
export const place = (m, o, bank, i) => { const at = STORE[m.kind][o.key] + i * o.size; return (bank ? m.ramCard : m.ram).slice(at, at + o.size); };
/** Runs on until the unit has taken what was sent (its display work comes first at times). */
export function settled(m, o, n, d) { for (let i = 0; i < 400 && live(m, o.key, o.size, n).some((x, k) => x !== d[k]); i++) m.ms(10); }
/** The value of the item open on the display, until it reads `want` (it blinks). */
export function shown(m, n, want) { const x = m.items().get(n); let t = ''; for (let i = 0; i < 90; i++) { if (i % 12 === 0) m.open(n); m.ms(i % 12 ? 23 : 40); t = m.lines()[1].slice(x.col, x.col + x.width); if (t.trim() === want) return true; } return JSON.stringify(t); }
/** The lower line with item n open, until it holds `want`. */
export function reads(m, n, want, tries = 90) { let l = ''; for (let i = 0; i < tries; i++) { if (i % 12 === 0) m.open(n); m.ms(i % 12 ? 23 : 40); l = m.lines()[1]; if (l.includes(want)) return true; } return l; }
/** A value as the display writes it. */
export const text = (p, v) => {
  let t = p.options ? p.options.find(([o]) => o === v)[1] : String(formatParam(p, v));
  if (p.label === 'Card') return v ? t.slice(0, 2) : 'I'; if (p.label === 'Pgm#' || p.label.endsWith('Timbre')) return t.replace('T-', ''); if (/^(R-|#)\d$/.test(t)) return t.slice(1).replace('-', '');
  t = t.replace(/^#(\S+).*/, '$1').replace(/ \(.*/, '').replace(/^([A-G]#?)-1$/, '$1\x04').replace(/ Hz$/, '');
  return t === '0' && (p.bias || p.options) && p.key !== 'chOff1' && p.label !== 'Source' ? '\x010' : t;
};
/** The item of the OS for a parameter: the same bits of the same word, on an edit page. */
export function itemOf(m, key, p) {
  let at = LIVE[key](m.kind === 'u20', 0) + (p.offset & ~1); const shift = (p.shift ?? 0) + 8 * (p.offset & 1);
  if (p.part !== undefined) at -= 8 * p.part; if (key === 'rhythm' && p.section !== 'common') at -= U.INST * (p.a2 - U.FIRST);
  return [...m.items()].find(([, x]) => x.addr === at && x.shift === shift && x.width && /Edit/.test(x.top) && !/Test/.test(x.label));
}
/** The unit's memory filled as the demo unit's: sounds of our own under every number, on the RAM card too. */
export function fill(m, def) {
  const sim = def.simulate().state, u = m.kind; def._test.L.areas.forEach((a, i) => { if (a.key === 'map' || !a.live) { const at = STORE[u][a.key]; (a.bank ? m.ramCard : m.ram)?.set(sim.area[i], at); } });
  return sim;
}
export const nameAt = (m, at) => U.getName(m.bytes(at, 12));
/** A note played: the wave addresses the OS gives the sound chip for it ('' when nothing sounds). */
export const play = (m, note, ch, ms = 150) => { m.log = []; m.midi([[0x90 | ch, note, 100]], { quiet: ms }); const w = [...new Set(m.log.filter(([, r]) => r > 7 && r < 12).map(([, r, x]) => `${r}:${x}`))].sort().join(' '); m.log = null; m.midi([[0x80 | ch, note, 0], [0xb0 | ch, 120, 0]], { quiet: 1500 }); return w; };

// ------------------------------------------------------------------ the app's own queue, in real time
class Port extends Emitter {
  constructor(u) {
    super(); this.u = u; this.input = {}; this.output = {}; this.last = performance.now(); u.out = []; u.nextIn = u.cpu.states;
    this.timer = setInterval(() => { const now = performance.now(); u.ms(Math.min(60, now - this.last)); this.last = now; const end = u.out.lastIndexOf(0xf7) + 1; if (end) for (const m of sysexOf(u.out.splice(0, end))) this.emit('sysex', m); }, 4);
  }
  put(b) { if (!this.u.inQ.length) this.u.nextIn = Math.max(this.u.nextIn, this.u.cpu.states); this.u.inQ.push(...b); }
  send(b, at) { const wait = (at ?? 0) - performance.now(); if (wait > 0) { this.waiting = (this.waiting ?? 0) + 1; setTimeout(() => { this.waiting--; this.put(b); }, wait); } else this.put(b); }
  stop() { clearInterval(this.timer); }
}
/** The app on unit `u`: its client with the definition's pauses, a context that is new at every use, as in the app. */
export function app(u, def) {
  const t = new Port(u), client = new DeviceClient(t, { minGap: 0, timeout: 1000, bytesPerSecond: 3125 }), said = [], names = {};
  const g = { client, transport: t, loadedKeys: new Set(), objectData: {}, deviceId: 16, slotNames: names, setSlotName(k, b, i, n) { (names[k] ??= new Map()).set(`${b}:${i}`, n); }, emit() {}, setObjectData(k, d) { g.objectData[k] = Uint8Array.from(d); g.loadedKeys.add(k); }, get ctx() { return { channel: 0, deviceId: g.deviceId, data: g.objectData, loaded: g.loadedKeys, names, settings: {} }; } };
  client.gapAfterFn = (b) => waitAfter(def === u20 ? 'roland-u20' : 'roland-u220', Number(def.gapAfter(b, g.ctx)) || 0, b, 3125); // as generic/module.js does
  const send = (out) => { for (const m of list(out)) client.send(Uint8Array.from(m)).catch(() => {}); };
  const api = { g, get ctx() { return g.ctx; }, send, toast: (x) => said.push(x) };
  const settle = async (ms = 300) => { await client.drain(); while (t.waiting || u.inQ.length) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, ms)); };
  const load = async (key) => { const d = await obj(def, key).fetch(api); g.setObjectData(key, d); return d; };
  return { t, g, client, send, api, said, settle, load, stop: () => { t.stop(); client.dispose?.(); } };
}
export { U, u220, u20, readParam, writeParam };

// ------------------------------------------------------------------ the memory
export const clean = (def, key, d) => (key === 'system' ? Uint8Array.from(d) : def._test.L.objects[key].clean(d));
const END = { u220: 0x6040, u20: 0x63c0 };
/** All the places of the unit's memory (bank 1: the U-20's RAM card). */
export const memory = (m, bank = 0) => (bank ? m.ramCard : m.ram).slice(0x2800, END[m.kind]);
/** Where place i of `key` lies in `memory`. */
export const inMemory = (m, key, i, size) => STORE[m.kind][key] - 0x2800 + i * size;
/** The unit on SysEx Device ID dev + 1, as its panel sets it (no message does). */
export function moveTo(m, dev) { const at = LIVE.system(m.kind === 'u20') - 0x1000 + 5; m.fixed[at] = (m.fixed[at] & ~31) | dev; m.ms(50); }
/** Other sounds under every number: every setting anywhere in its range, a name of its own. */
export function scramble(m, def) {
  const L = def._test.L;
  for (const a of L.areas) {
    const o = obj(def, a.key), at = STORE[m.kind][a.key]; if (a.key === 'map') m.ram.set(clean(def, 'map', random(o)), at);
    if (a.live || (a.bank && !m.ramCard)) continue;
    for (let i = 0; i * o.size < a.bytes; i++) (a.bank ? m.ramCard : m.ram).set(clean(def, a.key, U.withName(random(o), `${a.bank ? 'C' : 'I'}${a.key.slice(0, 4)} ${i + 1}`)), at + i * o.size);
  }
}
/** What the messages of a dump hold, by area of the layout. */
export function held(def, msgs) {
  const L = def._test.L, out = new Map();
  for (const raw of msgs) { const x = L.parse(raw); assert.equal(x?.kind, 'block'); const k = L.areas.findIndex((a) => a.key === x.key && !!a.live === x.live && (x.live ? a.n === x.n : a.bank === x.bank)); if (!out.has(k)) out.set(k, new Uint8Array(L.areas[k].bytes)); out.get(k).set(x.data, x.at); }
  return out;
}
/** The same area in the unit. */
export const areaOf = (m, a) => (a.live ? live(m, a.key, a.bytes, a.n) : (a.bank ? m.ramCard : m.ram).slice(STORE[m.kind][a.key], STORE[m.kind][a.key] + a.bytes));

// ------------------------------------------------------------------ the unit as it stands, kept and brought back
export function snapshot(m) {
  const c = {}, u = {};
  for (const k of Object.keys(m.cpu)) { const v = m.cpu[k]; if (k !== 'bus' && typeof v !== 'function') c[k] = structuredClone(v); }
  for (const k of Object.keys(m)) if (!['cpu', 'rom', 'pcm', 'cards', 'seen', 'log', 'odd'].includes(k) && typeof m[k] !== 'function') u[k] = structuredClone(m[k]);
  return { c, u, asked: m.chip.asked };
}
export function restore(m, s) { for (const k in s.c) m.cpu[k] = structuredClone(s.c[k]); for (const k in s.u) m[k] = structuredClone(s.u[k]); m.chip.asked = s.asked; }

// ------------------------------------------------------------------ checks both units share
const CALLED = { 'Output Asgn': 'Asgn', Lvl: 'Lvl', 'Chord 1': 'Chord', 'Env A': 'Env', 'Env D': 'Env', 'Env S': 'Env', 'Env R': 'Env', 'Velo Offset': 'Offset', 'Velo Sens': 'Sens', 'Bender Range down': 'Bender Range', 'Bender Range up': 'Bender Range', 'Rhythm Set': 'Rhythm', Assign: 'Assign' };
const LATE = /_(rxVol|rxPan|rxHold|boost)$/; // settings that OS 1.03 does not have
const NO_PAGE = ['Arpeggio button', 'Chord 2', 'Chord 2 KeyOffset', 'Chord 2 Retrig', 'Chord button', 'Transpose button'];
const squash = (t) => t.toLowerCase().replace(/lvl/g, 'level').replace(/[^a-z0-9]/g, '');
/** Every setting of every page: sent as the editor sends it, found in the unit's memory, read from its display. */
export async function everySetting(v) {
  const m = await unit(v), def = defOf(v), ctx = context(), full = v === '1.02' || v === '3.03', none = [];
  for (const o of def.objects) {
    if (o.key === 'map' || o.key === 'chord') continue;
    const n = o.key === 'patch' ? 3 : 0, key = 37; o.target?.set(String(n)); let d = random(o); if (o.key === 'system') { writeParam(d, byKey(o, 'dev'), 16); d[5] |= 0x20; }
    if (o.key === 'patch' || o.key === 'rhythm') for (const p of o.params) if (p.label === 'Card') writeParam(d, p, 0);
    m.midi(list(o.toSyx(d, ctx)), { gap: 30, quiet: 400 }); same(live(m, o.key, o.size, n), d, `the whole ${o.label}`);
    for (const p of o.params) {
      if (o.key === 'rhythm' && p.section !== 'common' && p.a2 !== key) continue;
      if (p.part !== undefined && p.part !== (p.at & 15) % 6) continue; if (v === '1.03' && LATE.test(p.key)) { none.push(p.label); continue; } // each setting on some part; all of them are in the whole patch above
      const x = itemOf(m, o.key, p), all = p.key === 'dev' ? [16] : p.dynamic && p.reserve ? values({ ...p, ...p.dynamic(d) }) : values(p), some = few(all, full ? 20 : 3).slice(full ? 0 : -2);
      if (!x) none.push(p.label);
      m.fixed[0x2dc] = o.key === 'patch' ? n : p.part ?? 0; m.fixed[0x2de] = key - U.FIRST;
      for (const y of some) {
        const old = readParam(d, p); d = d.slice(); writeParam(d, p, y); m.midi(list(o.sendParam(p, y, d, ctx)), { quiet: 10 }); settled(m, o, n, d); same(live(m, o.key, o.size, n), d, `${o.key} ${p.key} ${y}`);
        // nobody sees more reserve than is left
        if (x && !(p.key === 'vSens' && v === '1.03' && !y) && !(p.label === 'Card' && y) && !['timbre', 'set'].includes(p.key.split('_')[1])) { let l = shown(m, x[0], text(p, y)); if (l !== true) { m.midi(list(o.sendParam(p, y, d, ctx)), { quiet: 300 }); l = shown(m, x[0], text(p, y)); } // a page opened from outside may take a turn of the value dial
          assert.equal(l, true, `${p.key} ${p.label} ${text(p, y)}: ${l}`); const label = CALLED[p.label] ?? p.label.replace(/ (control|moves)$/, '').replace(/ (Lo|Hi)$/, '').replace(/^(Chord \d|Arpeggio) /, ''); if (full && !['Card', 'Tone', 'Timbre', 'Chorus', 'Reverb'].includes(p.label)) assert.ok(squash(x[1].label + x[1].top).includes(squash(label.replace(/ \(.*/, ''))), `${label}: ${x[1].label}`); }
        if (p.label === 'Voice Reserve') { writeParam(d, p, old); m.midi(list(o.sendParam(p, old, d, ctx)), { quiet: 15 }); }
      }
    }
    o.target?.set('0');
  }
  // the three buttons and the second chord of a keyboard patch have no page (Chord 2 shares that of chord 1); OS 1.03 has fewer pages
  assert.deepEqual([...new Set(none)].sort(), v === '3.03' ? NO_PAGE : v === '1.03' ? [...NO_PAGE, 'Boost', 'Rx Hold', 'Rx Pan', 'Rx Volume'].sort() : []);
}
/** The names of the tones, internal and of two cards, on the display; a number of a patch loads from the memory, also one that stays. */
export async function tonesAndNumbers(v, t) {
  const all = cardsHere([5, 8]), m = await unit(v, all, false), def = defOf(v), T = obj(def, 'patch'), ctx = context(); if (all.length < 2) t.diagnostic('cards missing');
  let d = T.init(); const media = byKey(T, 'media'), tone = byKey(T, 'tone'); fill(m, def); m.midi(T.toSyx(d, ctx), { quiet: 300 });
  const item = itemOf(m, 'patch', tone)[0];
  for (const c of [0, ...all]) for (let n = 0; n < U.tonesOf(c).length; n++) {
    d = d.slice(); writeParam(d, media, c); writeParam(d, tone, n); m.midi([T.sendParam(media, c, d, ctx), T.sendParam(tone, n, d, ctx)], { gap: 5, quiet: 60 }); settled(m, T, 0, d);
    assert.equal(reads(m, item, U.toneLabel(c, n)), true, U.toneLabel(c, n));
  }
  const P = obj(def, 'performance'), L = def._test.L; d = P.init(); m.midi(P.toSyx(d, ctx), { gap: 15, quiet: 300 });
  for (const n of [0, 77, 127]) { const p = byKey(P, 'p0_timbre'); writeParam(d, p, n); m.midi([P.sendParam(p, n, d, ctx)], { quiet: 200 }); assert.equal(nameAt(m, 0x1480), U.TONES[n]); assert.equal(reads(m, itemOf(m, 'performance', p)[0], `${L.placeLabel.patch(0, n).replace('I-', '')}:${U.TONES[n]}`), true); }
  m.midi([U.write(16, [0x10, 0x10, 0x1a], [5])], { quiet: 60 }); assert.equal(m.bytes(0x148f, 1)[0], 5); m.midi([P.sendParam(byKey(P, 'p0_timbre'), 127, d, ctx)], { quiet: 200 }); assert.equal(m.bytes(0x148f, 1)[0], 127);
  for (const n of [3, 1]) { const p = byKey(P, 'r_set'); writeParam(d, p, n); m.midi([P.sendParam(p, n, d, ctx)], { quiet: 300 }); assert.equal(nameAt(m, 0x1540), `Demo kit ${n + 1}`); assert.equal(reads(m, itemOf(m, 'performance', p)[0], `${n + 1}:Demo kit ${n + 1}`), true); }
}
/** A note with wheel, bender and both aftertouches: all the sound chip and the effects are given for it. */
export function heard(m, ch, n) {
  m.log = []; m.midi([[0x90 | ch, n, 100], [0xb0 | ch, 1, 90], [0xe0 | ch, 0, 100], [0xd0 | ch, 80], [0xa0 | ch, n, 70]], { quiet: 250 }); m.midi([[0x80 | ch, n, 0]], { quiet: 150 });
  const r = `${m.log.map((x) => x.join(':')).join(' ')}|${m.fx.join()}`; m.log = null; return r;
}
/** The bits of bytes from..to of an object that none of its settings holds: [byte, bit]. */
export function freeBits(o, from, to) {
  const used = new Set(); for (const p of o.params) for (let b = 0; b < (p.bits ?? 8); b++) used.add(p.offset * 8 + (p.shift ?? 0) + b);
  const out = []; for (let i = from; i < to; i++) for (let b = 0; b < 8; b++) if (!used.has(i * 8 + b)) out.push([i, b]);
  return out;
}
/** No free bit of patch, timbre or rhythm set changes what is heard; a bit of a setting does (the check can tell). Each change goes in
 *  over MIDI, as the unit works out part of a sound when it takes the data: the same messages but for that bit, the note at the same moment. */
export async function freeBitsAreSilent(v) {
  const m = await unit(v), def = defOf(v), ctx = context(), L = def._test.L, [P, T, R] = ['performance', 'patch', 'rhythm'].map((k) => obj(def, k)); fill(m, def);
  // all six parts on channel 1, each with a moving timbre; the rhythm part on 10
  const d = P.init(); for (const p of U.PARTS) { writeParam(d, byKey(P, `p${p}_ch`), 0); writeParam(d, byKey(P, `p${p}_reserve`), 4); } m.midi(list(P.toSyx(d, ctx)), { gap: 15, quiet: 300 });
  const timbres = U.PARTS.map((p) => { const t = T.init(); for (const q of T.params) if (/^(cp|pp|auto|rate|depth|mod|detune|velo)/.test(q.key) && !q.options) { const l = values(q); writeParam(t, q, l[(l.length * 2) / 3 | 0]); } writeParam(t, byKey(T, 'tone'), 64 + p); m.midi(L.liveMsgs(16, 'patch', t, p), { gap: 15, quiet: 100 }); return t; });
  m.ms(500); const from = m.cpu.states; m.ms(100); const perMs = (m.cpu.states - from) / 100, s = snapshot(m), t0 = m.cpu.states, key = 36, inst = U.instAt(key - U.FIRST), set = live(m, 'rhythm', U.RHYTHM);
  const after = (msgs, ch, note) => { restore(m, s); if (msgs.length) m.midi(msgs, { gap: 15, quiet: 20 }); m.cpu.run(t0 + 400 * perMs - m.cpu.states); return heard(m, ch, note); };
  const flips = (name, o, data, send, bits, ch, note, control) => {
    const first = after(send(data), ch, note); assert.ok(first.length > 200, `${name}: something sounds`); assert.equal(after(send(data), ch, note), first, `${name}: the same twice`);
    const flip = (i, b) => { const e = data.slice(); e[i] ^= 1 << b; return after(send(e), ch, note); }, loud = bits.filter(([i, b]) => flip(i, b) !== first).map(([i, b]) => `${i}.${b}`);
    assert.deepEqual(loud, [], `${name}: free bits that change the sound`);
    const c = byKey(o, control); assert.notEqual(flip(c.offset, (c.shift ?? 0) % 8 + 2), first, `${name}: a bit of ${c.label} is heard`);
    return bits.length;
  };
  return [
    flips('patch', P, d, (e) => L.liveMsgs(16, 'performance', e), freeBits(P, 12, 78), 0, 60, 'p3_level'), // bytes 78 and 79: the "V3" of a patch
    ...[0, 5].map((p) => flips(`timbre ${p + 1}`, T, timbres[p], (e) => L.liveMsgs(16, 'patch', e, p), freeBits(T, 12, U.TIMBRE), 0, 60, 'level')),
    flips('rhythm set', R, set, (e) => [...U.blocks(16, [0, 0x20, 0], e.slice(0, 14)), ...U.blocks(16, U.offsetAddr([0, 0x20, 0], inst), e.slice(inst, inst + U.INST))], [...freeBits(R, 12, 14), ...freeBits(R, inst, inst + U.INST)], 9, key, `k${key}_level`),
  ];
}
