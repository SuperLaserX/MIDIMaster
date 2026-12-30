// The D-70 for tests: its own operating system (1.12, 1.14, 1.16, 1.19) in tools/roland/la/d70.mjs, its memory seen through
// the OS's own address tables (tools/roland/d70/osmap.mjs), and the app's own queue on top of a unit in real time. The
// images are in re/roland/d70; tests skip without them (`skip`).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as U from '../../js/devices/defs/roland-d70-data.js';
import d70 from '../../js/devices/defs/roland-d70.js';
import { Emitter } from '../../js/core/emitter.js';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { waitAfter } from '../../js/devices/generic/pacing.js';
import { step } from './random.js';

const RE = new URL('../../re/roland/d70/', import.meta.url), TOOLS = new URL('../../tools/roland/', import.meta.url);
export const VERSIONS = ['1.12', '1.14', '1.16', '1.19'];
const romFile = (v) => new URL(`d70_${v.replace('.', '')}.bin`, RE), waveFile = (l) => new URL(`wave_${l}.bin`, RE);
const here = VERSIONS.every((v) => existsSync(romFile(v))) && 'abcdef'.split('').every((l) => existsSync(waveFile(l))) && existsSync(new URL('la/d70.mjs', TOOLS)) && existsSync(new URL('d70/osmap.mjs', TOOLS));
export const skip = { skip: !here && 're/roland/d70 or tools/roland is missing' };
const load = (f) => new Uint8Array(readFileSync(f));
const maps = new Map();
let waves = null; // the six wave ROMs: the OS reads an original tone's data from them when a tone is loaded, and hangs without
export const rom = (v) => load(romFile(v));
/** The OS's own table of addresses: where each one lies in its memory, in which bits, its largest value and display format. */
export async function osMap(v) {
  if (!maps.has(v)) maps.set(v, (await import('../../tools/roland/d70/osmap.mjs')).osMap(rom(v)));
  return maps.get(v);
}
/** A unit: `dev` its Unit Number less 1, `card` true for a RAM card that is in, formatted by the unit itself, `fill` the
 *  memory of the demo unit put behind every number before the power comes on. */
export async function unit(v, { dev = 16, card = false, fill: content = null, boot = 8000 } = {}) {
  const { D70 } = await import('../../tools/roland/la/d70.mjs'); waves ??= 'abcdef'.split('').map((l) => load(waveFile(l)));
  const m = new D70({ rom: rom(v), card: card ? new Uint8Array(0x8000) : null, waves });
  m.map = await osMap(v); m.version = v;
  m.ram[0x82] = dev; m.ram[0x83] = 1; // Unit Number, Exclusive Rx On: the panel's settings
  if (card) { m.boot(boot); formatCard(m); assert.equal(popup(m), null, screen(m)); }
  if (content) fill(m, content);
  m.boot(boot); m.out = [];
  return m;
}

// ------------------------------------------------------------------ the unit's memory by SysEx address
function cell(m, addr) {
  const a = m.map.areas.find((x) => addr >= x.start && addr < x.start + x.count * x.size);
  assert.ok(a, `address ${addr} is in the OS's table`);
  const n = Math.floor((addr - a.start) / a.size), q = a.params[(addr - a.start) % a.size];
  if (q.store === null || q.store === undefined) return null;
  const at = a.base + n * a.stride + q.store;
  return a.kind === 0 ? [m.work, at - 0xc000, q] : [a.kind >= 0x30 ? m.card : m.ram, (a.kind & 1) * 0x4000 + at - 0x8000, q];
}
/** `len` values from SysEx address `addr` on, straight from the unit's memory (no message). */
export function peek(m, addr, len) {
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) { const c = cell(m, addr + i); if (c) out[i] = (c[0][c[1]] & c[2].mask) >> c[2].shift; }
  return out;
}
/** Values put straight into the unit's memory, each in its own bits. */
export function poke(m, addr, data) {
  for (let i = 0; i < data.length; i++) { const c = cell(m, addr + i); if (c) c[0][c[1]] = (c[0][c[1]] & ~c[2].mask) | ((data[i] << c[2].shift) & c[2].mask); }
}
const INTERNAL = [U.MEMORY.rhythm, U.CARD], CARD = [U.MEMORY.rhythm + U.CARD, U.CARD];
/** The memory of the demo unit (def.simulate().state.mem) behind every number: internal, on the RAM card when one is in, and the setup
 *  but for Unit Number and Exclusive Rx. */
export function fill(m, mem) {
  poke(m, 0, mem.slice(0, 2)); poke(m, 4, mem.slice(4, U.SIZE.system));
  poke(m, INTERNAL[0], mem.slice(INTERNAL[0], INTERNAL[0] + INTERNAL[1]));
  if (m.card) poke(m, CARD[0], mem.slice(CARD[0], CARD[0] + CARD[1]));
}
export const internal = (m) => peek(m, ...INTERNAL), onCard = (m) => peek(m, ...CARD), played = (m) => peek(m, U.LIVE.userset, U.MEMORY.rhythm - U.LIVE.userset);
/** The display as one line; `popup` the message that waits for EXIT, if one is up. */
export const screen = (m) => m.lines().map((l) => l.replace(/\{[0-9a-f]{2}\}/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ');
export const popup = (m) => /([A-Z][A-Za-z ]+!)\s*\(EXIT\)/.exec(screen(m))?.[1] ?? null;
/** The unit's own Format of the RAM card (EDIT, F5 System, F1 Int<>Card, F2 Format, ENTER twice). */
export function formatCard(m) {
  m.ms(600); if (popup(m)) m.press('EXIT');
  m.press('EDIT'); m.press('F5'); m.press('F1'); if (popup(m)) m.press('EXIT');
  m.press('F2'); m.press('ENTER'); m.ms(3000); m.press('ENTER'); m.ms(3000);
  m.press('EXIT'); m.press('PLAY'); m.ms(300); m.out = [];
}

// ------------------------------------------------------------------ data
export const obj = (key) => d70.objects.find((o) => o.key === key), byKey = (key, k) => obj(key).params.find((p) => p.key === k);
let seed = 11; export const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
/** An object with every address anywhere in the range the OS gives it (names: letters). */
export function random(key, name = null) {
  const { min, max } = U.limits(key), d = new Uint8Array(U.SIZE[key]);
  for (let i = 0; i < d.length; i++) d[i] = min[i] === 32 ? 65 + rnd(26) : min[i] + rnd(max[i] - min[i] + 1);
  if (name !== null && key !== 'system') U.withName(d, name);
  return U.clean(key, d);
}
export const same = (a, b, msg = 'the unit holds what the editor shows') => assert.deepEqual(Array.from(a), Array.from(b), msg);
export const sysexOf = (out) => { const r = []; let c = null; for (const b of out) { if (b >= 0xf8) continue; if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7 && c) { r.push(Uint8Array.from(c)); c = null; } } return r; };
/** Messages given to the unit one byte time apart, `gap` ms between them; what it sent meanwhile. */
export function feed(m, msgs, { gap = 0, quiet = 100 } = {}) {
  m.out = [];
  for (const x of msgs) { m.nextIn = Math.max(m.nextIn, m.cpu.states); m.inQ.push(...x); while (m.inQ.length) m.ms(1); if (gap) m.ms(gap); }
  m.ms(quiet);
  return sysexOf(m.out);
}

// ------------------------------------------------------------------ the app's own queue, in real time
class Port extends Emitter {
  constructor(u) {
    super(); this.u = u; this.input = {}; this.output = {}; this.last = performance.now(); this.sent = []; u.out = []; u.nextIn = Math.max(u.nextIn, u.cpu.states);
    this.timer = setInterval(() => { const now = performance.now(); u.ms(Math.min(60, now - this.last)); this.last = now; const end = u.out.lastIndexOf(0xf7) + 1; if (end) for (const m of sysexOf(u.out.splice(0, end))) this.emit('sysex', m); }, 4);
  }
  // never closer than one byte time to the byte before
  put(b) { this.sent.push(Uint8Array.from(b)); if (!this.u.inQ.length) this.u.nextIn = Math.max(this.u.nextIn, this.u.cpu.states); this.u.inQ.push(...b); }
  send(b, at) { const wait = (at ?? 0) - performance.now(); if (wait > 0) { this.waiting = (this.waiting ?? 0) + 1; setTimeout(() => { this.waiting--; this.put(b); }, wait); } else this.put(b); }
  stop() { clearInterval(this.timer); }
}
/** The app on unit `u`: its client with the definition's pauses and answers, a context that is new at every use, as in the app. */
export function app(u, def = d70) {
  const t = new Port(u), client = new DeviceClient(t, { minGap: 0, timeout: 1000, bytesPerSecond: 3125 }), said = [], names = {};
  const g = { client, transport: t, loadedKeys: new Set(), objectData: {}, deviceId: 16, slotNames: names, setSlotName(k, b, i, n) { (names[k] ??= new Map()).set(`${b}:${i}`, n); }, emit() {}, setObjectData(k, d) { g.objectData[k] = Uint8Array.from(d); g.loadedKeys.add(k); }, get ctx() { return { channel: 0, deviceId: g.deviceId, data: g.objectData, loaded: g.loadedKeys, names, settings: {} }; } };
  client.gapAfterFn = (b) => waitAfter('roland-d70', Number(def.gapAfter(b, g.ctx)) || 0, b, 3125); // as generic/module.js does
  t.on('sysex', (raw) => { const a = def.answer(raw, g.ctx); if (a && t.output) t.send(a); }); // the same
  const send = (out) => { for (const m of (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out])) client.send(Uint8Array.from(m)).catch(() => {}); };
  const api = { g, get ctx() { return g.ctx; }, send, toast: (x) => said.push(x) };
  const settle = async (ms = 300) => { await client.drain(); while (t.waiting || u.inQ.length) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, ms)); };
  const fetch = async (key) => { const d = await obj(key).fetch(api); g.setObjectData(key, d); return d; };
  return { t, g, client, send, api, said, settle, fetch, stop: () => { t.stop(); client.dispose?.(); } };
}
export { U, d70 };
