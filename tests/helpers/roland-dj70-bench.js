// A DJ-70 editor with a unit behind it, on a clock of its own: the demo unit (simulate()) or, in tools/roland/dj70/check_dj70.mjs, the
// emulated one. Waits take no real time, and the order of timers, messages and answers is as with a real unit.
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { Emitter } from '../../js/core/emitter.js';
import { readParam, writeParam } from '../../js/core/model/memmap.js';

const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout, now: Date.now, perf: performance.now, tick: globalThis.setImmediate };
export const u8 = (x) => Uint8Array.from(x);

/** The demo unit on the clock: answers come after their time on the cable. */
export const demoUnit = (sim) => ({ now: 0, ms(n) { this.now += n; }, send(b) { return sim.handle(u8(b)) ?? []; }, take: () => [], sim });

/** Runs f with the clock of `unit`: { now, ms(n), send(bytes) -> answers at once, take() -> messages that came meanwhile }. */
export async function onClock(unit, transport, f) {
  const timers = new Map(); let id = 1, over = false, out, bad = null;
  globalThis.setTimeout = (cb, ms = 0, ...a) => { timers.set(id, { at: unit.now + Math.max(0, Number(ms) || 0), n: id, run: () => cb(...a) }); return id++; }; globalThis.clearTimeout = (t) => { if (!timers.delete(t) && typeof t === 'object') real.clear(t); };
  Date.now = () => 1e12 + unit.now; Object.defineProperty(performance, 'now', { value: () => 1e6 + unit.now, configurable: true, writable: true });
  try {
    f().then((v) => { out = v; }, (e) => { bad = e; }).finally(() => { over = true; });
    for (;;) {
      for (let i = 0; i < 3; i++) await new Promise((r) => { real.tick(r); }); if (over) break;
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at || a[1].n - b[1].n)[0]; if (!next) throw new Error('Nothing more can happen: the editor waits for ever.');
      let came = []; while (unit.now < next[1].at && !came.length) { unit.ms(Math.min(unit.step ?? 1e9, next[1].at - unit.now)); came = unit.take(); }
      if (came.length) { for (const m of came) transport.emit(m[0] === 0xf0 ? 'sysex' : 'midi', u8(m)); continue; }
      timers.delete(next[0]); next[1].run();
    }
    if (bad) throw bad; return out;
  } finally { globalThis.setTimeout = real.set; globalThis.clearTimeout = real.clear; Date.now = real.now; Object.defineProperty(performance, 'now', { value: real.perf, configurable: true, writable: true }); }
}

/** An editor of `def` connected to `unit`. run(f): f with the clock on. */
export function bench(def, unit, deviceId = 16) {
  const sent = [], said = [], busy = [], t = new Emitter(); t.input = {}; const objects = Object.fromEntries(def.objects.map((o) => [o.key, o])); Object.keys(def._test.cur).forEach((k) => { def._test.cur[k] = 0; });
  t.send = (bytes, at) => { const go = () => { const b = u8(bytes); sent.push(b); for (const m of unit.send(b)) setTimeout(() => t.emit('sysex', u8(m)), 1 + m.length * 0.32); }; if (at > performance.now() + 1) setTimeout(go, at - performance.now()); else go(); };
  const g = new Emitter(); Object.assign(g, { deviceId, transport: t, client: new DeviceClient(t, { minGap: def.minGap, timeout: 2500, deviceId }, { deviceName: def._test.M.model }), entry: { model: def._test.M.model }, loadedKeys: new Set(), objectData: {}, slotNames: {}, setBusy: (_p, x) => { if (x) busy.push(x); }, error: (e) => { g.failed = e; } });
  const names = {}; g.setSlotName = (k, _b, i, n) => { (g.slotNames[k] ??= new Map()).set(`0:${i}`, n); (names[k] ??= new Map()).set(`0:${i}`, n); };
  const ctx = { deviceId, loaded: g.loadedKeys, data: g.objectData, names }; g.ctx = ctx; g.client.gapAfterFn = (b) => Math.max(def.gapAfter(b, ctx), b.length * 0.32); // (as generic/pacing.js: the time on the cable)
  const apiFor = (key) => ({ g, ctx, get data() { return g.objectData[key]; }, setData(d) { g.objectData[key] = u8(d); }, send: async (m) => { for (const b of m) await g.client.send(b); }, refresh() {}, toast: (x, kind) => said.push([kind, x]), confirm: async () => true, form: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.value])) });
  const send = async (m) => { for (const b of typeof m?.[0] === 'number' ? [m] : m ?? []) await g.client.send(b); await g.client.drain(); const left = g.client.lastSend - performance.now(); if (left > 0) await new Promise((r) => { setTimeout(r, left); }); }; // (messages go out ahead of time)
  const read = async (key, i = null) => { if (i !== null) def._test.cur[key] = i; const d = await objects[key].fetch(apiFor(key)); g.objectData[key] = u8(d); g.loadedKeys.add(key); return g.objectData[key]; };
  const set = async (key, p, v) => { const d = g.objectData[key]; writeParam(d, p, v); await send(objects[key].sendParam(p, readParam(d, p), d, ctx)); return d; };
  return { def, unit, g, ctx, t, sent, said, busy, objects, apiFor, send, read, set, run: (f) => onClock(unit, t, f) };
}
export const valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
