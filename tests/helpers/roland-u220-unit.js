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
let seed = 7; export const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
export const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]), bytes = (m) => list(m).map((x) => Uint8Array.from(x));
/** Every setting anywhere in its range; the reserves together at most 30. */
export const random = (o) => { const d = o.init(); for (const p of o.params) { const v = values(p); if (p.label === 'Voice Reserve') writeParam(d, p, rnd(5)); else writeParam(d, p, v[rnd(v.length)]); } return o.key === 'chord' ? o.fromSyx(bytes(o.toSyx(d, context()))) : d; };
export const same = (a, b, msg = 'the unit holds what the editor shows') => assert.deepEqual(Array.from(a), Array.from(b), msg);
export const sysexOf = (out) => { const r = []; let c = null; for (const b of out) { if (b === 0xfe) continue; if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7 && c) { r.push(Uint8Array.from(c)); c = null; } } return r; };
/** Where the OS keeps what is played, and its memory (battery RAM from 10000h on; the RAM card has the same order from 0). */
export const LIVE = { system: (u) => (u ? 0x13e0 : 0x1400), performance: () => 0x1430, patch: (_u, n) => 0x1480 + 32 * n, rhythm: () => 0x1540, keyboard: () => 0x1400, chord: (_u, n) => 0x1a80 + 112 * n };
export const STORE = { u220: { performance: 0x3000, patch: 0x4400, rhythm: 0x5400, map: 0x2800 }, u20: { keyboard: 0x2800, chord: 0x3000, performance: 0x3380, patch: 0x4780, rhythm: 0x5780 } };
export const live = (m, key, size, n = 0) => (key === 'map' ? m.ram.slice(0x2800, 0x2800 + size) : m.bytes(LIVE[key](m.kind === 'u20', n), size));
/** Place i of `key` in the unit's memory (bank 1: the U-20's RAM card). */
export const place = (m, o, bank, i) => { const at = STORE[m.kind][o.key] + i * o.size; return bank ? m.ramCard.slice(at - 0x2800, at - 0x2800 + o.size) : m.ram.slice(at, at + o.size); };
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
  const sim = def.simulate().state, u = m.kind; def._test.L.areas.forEach((a, i) => { if (a.key === 'map' || !a.live) { const at = STORE[u][a.key]; if (a.bank) m.ramCard?.set(sim.area[i], at - 0x2800); else m.ram.set(sim.area[i], at); } });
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
