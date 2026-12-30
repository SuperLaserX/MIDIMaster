// The ESX-1 and EMX-1 editors on a unit: the simulated one, or its own program in an emulator (tools/korg/esx). One scene
// runs on both.
import assert from 'node:assert/strict';
import esx1 from '../../js/devices/defs/korg-esx1.js';
import emx1 from '../../js/devices/defs/korg-emx1.js';
import * as B from '../../js/devices/defs/korg-esx-data.js';
import { step as nextSeed } from './random.js';

export const DEFS = { esx1, emx1 };
const u8 = (b) => Uint8Array.from(b);
export const split = (b) => { const out = []; for (let i = 0; i < b.length;) { let n = 1; if (b[i] === 0xf0) n = b.indexOf(0xf7, i) - i + 1 || b.length - i; else while (i + n < b.length && b[i + n] < 128) n++; out.push(u8(b.slice(i, i + n))); i += n; } return out; };

/** The unit's own program (tools/korg/esx/unit.mjs) as a unit: handle(message) -> its answers. */
export function realUnit(b, D) {
  const wait = (m) => (m[0] === 0xf0 ? { 0x4c: 9e8, 0x1c: 6e8, 0x57: 4e8, 0x0b: 3e8 }[m[4]] ?? 6e7 : 4e6);
  void D;
  return { b, handle: (m) => split(b.ask(Array.from(m), wait(m))), pause(ms) { if (ms) b.run(ms * 40000); } };
}

/** unit: { handle, pause? } */
export function bench(def, unit = def.simulate(), { channel = 0, ask = () => true } = {}) {
  const D = def.esx.D, sent = [], said = [], asked = [], events = {};
  const go = (b) => { b = u8(b); sent.push(b); const r = unit.handle(b).map(u8); unit.pause?.(def.gapAfter(b)); return r; };
  const g = {
    def, demo: true, connected: true, entry: { id: D.id, model: D.name }, objectData: {}, loadedKeys: new Set(), slotNames: {}, unit, sent, said, asked,
    client: {
      send: async (b) => { go(b); return { sent: true }; }, sendNow: go, sendAt: go, on() {}, off() {},
      request: async (b, opts) => { const raw = go(b).find((r) => opts.match(null, r)); if (!raw) throw new Error(`No reply from the ${D.name}`); return { raw }; },
    },
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); this.emit('object', k); }, setSlotName() {}, setBusy() {}, error: (e) => { throw e; }, can: () => true, cannot: () => null,
    get ctx() { return { channel, data: this.objectData, loaded: this.loadedKeys, names: {} }; },
  };
  const api = { g, get ctx() { return g.ctx; }, toast: (t) => said.push(t), confirm: async (t, x) => { asked.push([t, x]); return ask(t, x); }, refresh() {} };
  return { g, api, D, def, T: def._test, sent, said, asked, st: def.esx.stateOf(g) };
}
let seed = 77; const rnd = (n) => { seed = nextSeed(seed); return Math.floor((seed / 0x80000000) * n); };
/** A pattern with something in every setting and step. bars, beat, last: its form. */
export function wildPattern(D, bars = 8, beat = 0, last = beat > 1 ? 11 : 15) {
  const d = D.initPattern();
  for (const p of D.PATTERN_PARAMS) { const list = p.options?.map((o) => o[0]), v = list ? list[rnd(/sample$/.test(p.key) ? 20 : /wave$/.test(p.key) ? 2 : list.length)] : p.min + rnd(p.max - p.min + 1); if (p.set) p.set(d, v); else if (p.size === 2) B.put16(d, p.offset, v); else { const m = (1 << (p.bits ?? 8)) - 1, s = p.shift ?? 0; d[p.offset] = d[p.offset] & ~(m << s) | v << s; } }
  const ids = [...D.DESTS]; B.upTo(B.MOTIONS).forEach((i) => B.put16(d, D.motionAt(i), i % 5 === 4 ? B.FREE : ids.splice(rnd(ids.length), 1)[0].id));
  d[0x0b] = d[0x0b] & 0xc0 | bars - 1 | beat << 4; d[0x0d] = last;
  return B.setName(d, 'Wild 1!');
}

/** The whole life of a pattern and a song on a unit in Pattern mode, stopped, Protect off. */
export async function scene(x) {
  const { api, g, st, D, def, T } = x, { readPattern, sendChanges, pattern, song, global, groove } = T, ctx = () => g.ctx;
  const gl0 = await global.fetch(api); g.setObjectData('global', gl0);
  const cur = await pattern.fetch(api); assert.equal(cur.length, D.PATTERN); g.setObjectData('pattern', cur);
  // read by selecting; the one that is selected already; both bank selects
  const a = await readPattern(api, 40), b = await readPattern(api, 40); assert.deepEqual(a, b); await readPattern(api, 200); await readPattern(api, 255);
  // changes on the groove pages wait, then go out and come back
  const edits = [[0, 5, wildPattern(D, 8)], [1, 9, wildPattern(D, 1, 1)], [2, 10, wildPattern(D, 2, 2)], [3, 63, wildPattern(D, 3, 0, 10)]];
  for (const [bank, i, d] of edits) st.edits.set(bank * 64 + i, d);
  const m = groove.patterns.open(api, 0, 5); m.events = m.events.filter((e) => e.tick % 3); groove.patterns.keep(api, 0, 5, m);
  const s = { name: '', loop: 0, steps: [{ pattern: 5 }, { pattern: 201, offset: -7, events: [[0, D.NOTE, 0x0a34, 1], [5, D.TEMPO, 0, 90 * 128], [5, D.MUTES, 0, 5]] }, { pattern: 5, offset: 24, events: [[63, D.DESTS[3].id, 9, 0xaaaa]] }] };
  groove.songs.keep(api, 6, s); groove.songs.setTempo(api, 6, 133.5);
  assert.equal(T.pending(api).length, 5); const kept = [...st.edits], keptSong = st.songEdits.get(6);
  assert.deepEqual(await sendChanges(api), [], x.said.join(' | ')); assert.equal(T.pending(api).length, 0); assert.match(x.asked.at(-1)[1], /Pattern A06, Pattern B10, Pattern C11, Pattern D64, Song 07/);
  for (const [i, d] of kept) assert.deepEqual(await readPattern(api, i), D.filled(d), B.patternLabel(i));
  const songs = D.songsOf(D.dump(g.unit.handle(D.M.askSongs(ctx())).find(D.is(0x57)))); assert.deepEqual(songs[6], keptSong); assert.equal(D.songTempo(songs[6]), 133.5);
  assert.deepEqual(D.songSteps(songs[6]).map((q) => [q.pattern, q.offset, q.events.length]), [[5, 0, 0], [201, -7, 3], [5, 24, 1]]); assert.deepEqual(await song.fetch(api), songs[6]);
  // the pattern being edited, and Store of the Pattern settings page
  const whole = wildPattern(D, 2); for (const y of pattern.sendAll.build(whole, ctx())) g.unit.handle(y); assert.deepEqual(await pattern.fetch(api), whole);
  for (const y of pattern.slots.store(3, 1, ctx(), whole)) { const w = def.awaitOnSend(y), r = g.unit.handle(y); assert.ok(r.some((z) => w.answer(z) && w.ok(z))); g.unit.pause?.(def.gapAfter(y)); }
  assert.deepEqual(await readPattern(api, 193), D.filled(whole));
  const gl = Uint8Array.from(gl0); gl[D.global.clock] = 2; gl[D.global.notes] = 50; gl[0x40 + 100] = 200;
  for (const y of global.sendAll.build(gl, ctx())) assert.ok(g.unit.handle(y).some(D.is(0x23)));
  g.unit.pause?.(100); assert.deepEqual(await global.fetch(api), gl);
}
