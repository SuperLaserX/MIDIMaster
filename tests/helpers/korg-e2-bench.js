// The electribe 2 and electribe sampler editors on a unit: the simulated one, or its own program in an emulator
// (tools/korg/e2/machine.py). One scene runs on both.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import synth from '../../js/devices/defs/korg-electribe2.js';
import sampler from '../../js/devices/defs/korg-electribe-sampler.js';
import * as B from '../../js/devices/defs/korg-e2-data.js';
import { step as nextSeed } from './random.js';

export const DEFS = { synth, sampler };
const u8 = (b) => Uint8Array.from(b), hex = (b) => Buffer.from(b).toString('hex'), unhex = (t) => new Uint8Array(Buffer.from(t, 'hex'));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const haveUnit = (which) => fs.existsSync(path.join(ROOT, 're/korg/e2', which === 'synth' ? 'fw' : 'fws', 'sys.bin'));

/** The unit's own program, with the memory of a simulated unit. */
export async function realUnit(which, sim) {
  const p = spawn('python', ['-I', path.join(ROOT, 'tools/korg/e2/machine.py'), which], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true }), lines = readline.createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  let last = Promise.resolve();
  const ask = (q) => { last = last.then(async () => { p.stdin.write(`${JSON.stringify(q)}\n`); const { value, done } = await lines.next(); if (done) throw new Error('The emulator ended'); const r = JSON.parse(value); if (r.error) throw new Error(`The program of the unit stopped: ${r.error}`); return r; }); return last; };
  const all = new Uint8Array(B.PATTERNS * B.PATTERN); sim.state.patterns.forEach((d, i) => all.set(d, i * B.PATTERN));
  await ask({ start: { global: hex(sim.state.global), patterns: hex(all) } });
  const answers = (m) => m[0] === 0xf0 && (m[1] === 0x7e || [0x40, 0x4c, 0x51, 0x10, 0x1c, 0x0e].includes(m[6]));
  return {
    ask, end: () => { p.stdin.end(); },
    async handle(m) { const r = await ask({ send: hex(m), ...(answers(m) ? { wait: 40000 } : { settle: (m[0] & 0xf0) === 0xb0 && m.length > 3 ? 6000   : (m[0] & 0xf0) === 0xb0 ? 500 : 250 }) }); return r.out.map(unhex); },
    edit: async () => unhex((await ask({ edit: 1 })).edit), stored: async (i) => unhex((await ask({ stored: i })).stored), wav: (q) => ask({ ...q, wav: hex(q.wav) }), run: (n) => ask({ run: n }),
  };
}

/** What differs, short. */
export const alike = (a, b, what = '') => { const l = [...a].flatMap((v, i) => (v === b[i] ? [] : [`${i.toString(16)}: ${v}, not ${b[i]}`])); assert.equal(a.length, b.length, what); assert.ok(!l.length, `${what} ${l.length} bytes: ${l.slice(0, 5).join('; ')}`); };

/** unit: { handle } */
export function bench(def, unit = def.simulate(), { channel = 0, ask = () => true } = {}) {
  const D = def.e2.D, sent = [], said = [], asked = [], events = {}, kept = [];
  const go = async (b) => { b = u8(b); sent.push(b); return (await unit.handle(b)).map(u8); };
  const g = {
    def, demo: true, connected: true, entry: { id: D.id, model: D.name }, objectData: {}, loadedKeys: new Set(), slotNames: {}, unit, sent, said, asked, kept,
    host: { library: { put: async (x) => { kept.push(x); } } },
    client: {
      send: async (b) => { await go(b); return { sent: true }; }, sendNow: go, sendAt: go, on() {}, off() {},
      request: async (b, opts) => { const raw = (await go(b)).find((r) => opts.match(null, r)); if (!raw) throw new Error(`No reply from the ${D.name}`); return { raw }; },
    },
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); this.emit('object', k); }, setSlotName() {}, setBusy() {}, error: (e) => { throw e; }, can: () => true, cannot: () => null,
    get ctx() { return { channel, data: this.objectData, loaded: this.loadedKeys, names: {} }; },
  };
  const api = { g, get ctx() { return g.ctx; }, toast: (t) => said.push(t), confirm: async (t, x) => { asked.push([t, x]); return ask(t, x); }, refresh() {} };
  return { g, api, D, def, T: def._test, sent, said, asked, kept, st: def.e2.stateOf(g) };
}
let seed = 77; const rnd = (n) => { seed = nextSeed(seed); return Math.floor((seed / 0x80000000) * n); };
/** A pattern with something in every setting and step. */
export function wildPattern(D, bars = 4) {
  const d = B.initPattern(), set = (p, v) => { if (p.set) p.set(d, v); else if (p.size === 2) B.put16(d, p.offset, v); else d[p.offset] = v & 255; };
  for (const p of D.PATTERN_PARAMS) { const list = p.options?.map((o) => o[0]); if (/^mo\d+(part|dest)$/.test(p.key)) continue; set(p, list ? list[rnd(list.length)] : p.min + rnd(p.max - p.min + 1)); }
  const dests = [2, 5, 7, 8, 11, 14, 17, 18]; for (const i of B.upTo(B.MOTIONS)) { const free = i % 5 === 4, fx = i % 7 === 6; d[0x100 + i] = free ? 0 : fx ? 17 : 1 + i % 16; d[0x118 + i] = free ? 0 : fx ? 15 + (i > 7) : dests[i % 8]; }
  d[0x25] = bars - 1;
  return B.setName(d, 'Wild 1! sixteen');
}

/** The whole life of a pattern on a unit. */
export async function scene(x) {
  const { api, g, st, D, def, T, kept } = x, { readPattern, sendChanges, pattern, global, groove } = T, ctx = () => g.ctx;
  const gl0 = await global.fetch(api); g.setObjectData('global', gl0);
  const cur = await pattern.fetch(api); assert.equal(cur.length, B.PATTERN); g.setObjectData('pattern', cur);
  assert.equal(B.nameOf(await readPattern(api, 0)), 'Demo 1'); await readPattern(api, 249); alike(await pattern.fetch(api), cur, 'reading a memory leaves the pattern being edited');
  // changes on the groove pages wait, then go out and come back; what they replace is kept first
  const edits = [[0, 5, wildPattern(D, 4)], [0, 124, wildPattern(D, 1)], [1, 0, wildPattern(D, 2)], [1, 124, wildPattern(D, 3)]];
  for (const [bank, i, d] of edits) st.edits.set(bank * 125 + i, d);
  st.edits.set(1, B.setName(await readPattern(api, 1), 'Other'));
  const m = groove.patterns.open(api, 0, 5); m.events = m.events.filter((e) => e.tick % 5); groove.patterns.keep(api, 0, 5, m);
  assert.equal(T.pending(api).length, 5); const all = [...st.edits];
  assert.deepEqual(await sendChanges(api), [], x.said.join(' | ')); assert.equal(T.pending(api).length, 0); assert.match(x.asked.at(-1)[1], /Pattern 002, Pattern 006, Pattern 125, Pattern 126, Pattern 250/);
  assert.equal(kept.length, 1); assert.match(kept[0].name, /pattern 002 Demo 2/); assert.equal(kept[0].bytes.length, 18735, 'empty patterns are not kept');
  for (const [i, d] of all) alike(await readPattern(api, i), d, B.patternLabel(i));
  alike(await pattern.fetch(api), cur);
  // the pattern being edited, and Store of the Pattern settings page
  const whole = wildPattern(D, 2); for (const y of pattern.sendAll.build(whole, ctx())) await g.unit.handle(y); alike(await pattern.fetch(api), D.taken(whole), 'whole');
  for (const y of pattern.slots.store(0, 193, ctx(), whole)) { const w = def.awaitOnSend(y), r = await g.unit.handle(y); assert.ok(r.some((z) => w.answer(z) && w.ok(z))); }
  alike(await readPattern(api, 193), whole);
  // selecting patterns
  for (const i of [1, 193, 249]) { for (const y of pattern.slots.recall(0, i, ctx())) await g.unit.handle(y); alike(await pattern.fetch(api), D.taken(await readPattern(api, i)), String(i)); }
  const gl = Uint8Array.from(gl0); for (const p of D.GLOBAL_PARAMS) if (!p.readOnly && !['rx', 'tx'].includes(p.key)) { const l = p.options?.map((o) => o[0]); gl[p.offset] = l ? l.at(-1) : p.max; }
  for (const y of global.sendAll.build(gl, ctx())) assert.ok((await g.unit.handle(y)).some(D.is(0x23)));
  alike(await global.fetch(api), gl);
}
