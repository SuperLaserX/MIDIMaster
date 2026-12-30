// The ES-1 editor on a unit: the simulated one, or its own program in an emulator (tools/korg/es1). One scene runs on both.
import assert from 'node:assert/strict';
import def from '../../js/devices/defs/korg-es1.js';
import * as D from '../../js/devices/defs/korg-es1-data.js';
import { step } from './random.js';

const u8 = (b) => Uint8Array.from(b), CYCLES = 20000; // a millisecond
export const split = (all) => { const b = all.filter((v) => v < 0xf8), out = []; for (let i = 0; i < b.length;) { let n = 1; if (b[i] === 0xf0) n = b.indexOf(0xf7, i) - i + 1 || b.length - i; else while (i + n < b.length && b[i + n] < 128) n++; out.push(u8(b.slice(i, i + n))); i += n; } return out; };

/** The unit's own program as a unit: handle(message) -> its answers. */
export function realUnit(m) {
  const wait = (b) => ({ 0x4c: 900e6, 0x1c: 400e6, 0x57: 300e6, 0x0b: 100e6, 0x11: 200e6, 0x1a: 300e6 }[b[0] === 0xf0 ? b[4] : 0] ?? 30e6);
  return {
    m,
    handle(b) {
      m.midiOut = []; m.send(Array.from(b));
      if (b[0] !== 0xf0) { m.run(3e6, (q) => !q.midiIn.length); m.run(CYCLES); } else m.run(wait(b), (q) => !q.midiIn.length && q.midiOut.at(-1) === 0xf7 && q.midiOut.length > 5);
      return split(m.midiOut);
    },
    pause(ms) { if (ms) m.run(ms * CYCLES); },
  };
}

/** unit: { handle, pause? } */
export function bench(unit = def.simulate(), { channel = 0, ask = () => true } = {}) {
  const sent = [], said = [], asked = [], events = {};
  const go = (b) => { b = u8(b); sent.push(b); const r = unit.handle(b).map(u8); unit.pause?.(def.gapAfter(b)); return r; };
  const g = {
    def, demo: true, connected: true, entry: { id: 'korg-es1', model: 'ES-1' }, objectData: {}, loadedKeys: new Set(), slotNames: {}, unit, sent, said, asked,
    client: {
      send: async (b) => { go(b); return { sent: true }; }, sendNow: go, sendAt: go, on() {}, off() {},
      request: async (b, opts) => { const raw = go(b).find((r) => opts.match(null, r)); if (!raw) throw new Error('No reply from the ES-1'); return { raw }; },
    },
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); this.emit('object', k); }, setSlotName() {}, setBusy() {}, error: (e) => { throw e; }, can: () => true, cannot: () => null,
    get ctx() { return { channel, data: this.objectData, loaded: this.loadedKeys, names: {} }; },
  };
  const api = { g, get ctx() { return g.ctx; }, toast: (t) => said.push(t), confirm: async (t, x) => { asked.push([t, x]); return ask(t, x); }, refresh() {} };
  return { g, api, sent, said, asked, st: def.es1.stateOf(g) };
}
let seed = 77; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };
/** A pattern with steps, motion and flags everywhere; its length and scale as given. */
export function wildPattern(length = 4, scale = 0) {
  const d = D.initPattern();
  for (const p of D.PATTERN_PARAMS) { if (/sample$/.test(p.key)) continue; const list = p.options?.map((o) => o[0]), v = list ? list[rnd(list.length)] : p.min + rnd(p.max - p.min + 1); if (p.set) p.set(d, v); else if (p.size === 2) { d[p.offset] = v >> 8; d[p.offset + 1] = v & 255; } else { const m = (1 << (p.bits ?? 8)) - 1, s = p.shift ?? 0; d[p.offset] = d[p.offset] & ~(m << s) | v << s; } }
  D.upTo(10).forEach((n) => D.setSample(d, n, n % 2 ? D.OFF : rnd(20)));
  d[D.AT.form] = d[D.AT.form] & 0xcc | length - 1 | scale << 4;
  return d;
}

/** The whole life of a pattern and a song on a unit in Pattern mode, stopped. */
export async function scene(x) {
  const { readPattern, sendChanges, pattern, song, global, groove } = def._test, { api, g, st } = x;
  const cur = await pattern.fetch(api); assert.equal(cur.length, D.PATTERN); g.setObjectData('pattern', cur);
  // read by selecting; two patterns that are the same; the one that is selected already
  const a = await readPattern(api, 40), b = await readPattern(api, 40); assert.deepEqual(a, b);
  const twin = await readPattern(api, 126), last = await readPattern(api, 127); assert.equal(twin.length, last.length);
  // changes on the groove pages wait, then go out and come back
  const edits = [[0, 5, wildPattern(4)], [1, 9, wildPattern(1, 1)], [1, 10, wildPattern(2, 2)], [0, 63, wildPattern(3)]];
  for (const [bank, i, d] of edits) st.edits.set(bank * 64 + i, d);
  const m = groove.patterns.open(api, 0, 5); m.events = m.events.filter((e) => e.tick % 3); groove.patterns.keep(api, 0, 5, m);
  const s = { name: '', loop: 0, steps: [{ pattern: 5 }, { pattern: 73, events: [[0, 0x80, 0], [5, 0x62, 3], [5, 0x6b, 0x41]] }, { pattern: 5, events: [[63, 0x0a, 9]] }] };
  groove.songs.keep(api, 6, s); groove.songs.setTempo(api, 6, 133.5);
  assert.equal(def._test.pending(api).length, 5);
  const kept = [...st.edits], keptSong = st.songEdits.get(6);
  assert.deepEqual(await sendChanges(api), [], x.said.join(' | ')); assert.equal(def._test.pending(api).length, 0); assert.match(x.asked.at(-1)[1], /Pattern A06, Pattern A64, Pattern B10, Pattern B11, Song 7/);
  for (const [i, d] of kept) assert.deepEqual(await readPattern(api, i), D.asStored(D.asTaken(d)), D.patternLabel(i));
  const songs = D.songsOf(D.dump(x.g.unit.handle(D.M.askSongs(g.ctx)).find(D.is(0x57)))); assert.deepEqual(songs[6], keptSong); assert.equal(D.songTempo(songs[6]), 133.5);
  assert.deepEqual(await song.fetch(api), songs[6]);
  // the pattern being edited: whole and by single messages
  const whole = wildPattern(2); for (const o of [pattern.sendAll.build(whole, g.ctx)]) for (const y of o) g.unit.handle(y); assert.deepEqual(await pattern.fetch(api), D.asTaken(whole));
  // Store of the Pattern settings page
  for (const y of pattern.slots.store(1, 63, g.ctx, whole)) { const w = def.awaitOnSend(y), r = g.unit.handle(y); assert.ok(r.some((z) => w.answer(z) && w.ok(z))); g.unit.pause?.(def.gapAfter(y)); }
  assert.deepEqual(await readPattern(api, 127), D.asStored(D.asTaken(whole)));
  const gl = await global.fetch(api), was = Uint8Array.from(gl); gl[14] = 1; gl[3] = 50; gl[0] = (gl[0] + 1) & 15; gl[D.SET_LIST + 9] = 100;
  for (const y of global.sendAll.build(gl, g.ctx)) assert.ok(g.unit.handle(y).some(D.is(0x23)));
  g.unit.pause?.(500); const back = await global.fetch(api); assert.equal(back[0], was[0], 'its channel stays'); assert.deepEqual([back[14], back[3], back[D.SET_LIST + 9]], [1, 50, 100]);
}
