// The ESX-1 and EMX-1 editors against the units' own programs, 1.0.2 both (tools/korg/esx). Skips without them (they stay on
// this computer). KORG_ESX_ALL=1: every setting instead of every sixth, and all patterns and songs both ways (9 minutes for both units).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import { DEFS, bench, scene, realUnit, wildPattern } from './helpers/korg-esx-bench.js';
import * as B from '../js/devices/defs/korg-esx-data.js';
import { writeParam } from '../js/core/model/memmap.js';

const E = await import('../tools/korg/esx/unit.mjs'), ALL = !!process.env.KORG_ESX_ALL;
for (const which of ['esx1', 'emx1']) {
  const def = DEFS[which], D = def.esx.D, T = def._test, { M } = D, opt = { skip: !E.have(which) && 'the program of the unit is not here' };
  /** The unit with the memory of the simulated one: 256 patterns, 64 songs, global settings. */
  const start = () => {
    const sim = def.simulate(), s = sim.state, image = new Uint8Array(0x1b0000); image.set(s.global, 0x20); s.patterns.forEach((d, i) => image.set(d, 0x200 + i * D.PATTERN));
    const at = which === 'esx1' ? 0x130000 : 0x130000; image.set(D.joinSongs(s.songs), at);
    const b = E.boot(which, image); b.ask([0xb0, 1, 0], 4e6); b.run(4e6); return { b, sim, x: bench(def, realUnit(b, D)) };
  };
  test(`${which}: read, edit, write, store`, opt, () => scene(start().x));

  test(`${which}: another maker, model or channel in the header is ignored`, opt, async () => {
    const { x } = start(), c = x.g.ctx; await ignoresOthers({ write: M.pattern(c, wildPattern(D)), request: M.askPattern(c), send: (m) => x.g.unit.handle(m) });
  });

  test(`${which}: every setting alone arrives as the editor holds it`, opt, async () => {
    const { b, x } = start(); await T.readPattern(x.api, 3); const gl = await T.global.fetch(x.api); x.g.setObjectData('global', gl);
    b.run(4e6); const d = b.edit(D.PATTERN); let alone = 0, whole = 0;
    for (const p of D.PATTERN_PARAMS.filter((q) => q.live).filter((_q, i) => ALL || i % 6 === 1)) {
      const all = p.options ? p.options.map((o) => o[0]) : [p.min, p.max, 35];
      for (const v of all.length > 6 ? [all[0], all[1], all.at(-1)] : all) { writeParam(d, p, v); const m = T.pattern.sendParam(p, v, d, x.g.ctx); if (Array.isArray(m)) { whole++; continue; } b.ask([...m], 4e6); alone++; }
      assert.deepEqual(b.edit(D.PATTERN), d, p.key);
    }
    assert.equal(whole, 0); assert.ok(alone > (ALL ? 600 : 90), String(alone));
    // the simulated unit takes the same messages the same way; so does the editor when it hears them
    const sim = def.simulate(); sim.state.global = gl; const e = B.setName(D.initPattern(), 'x'); sim.state.edit = Uint8Array.from(e);
    for (const p of D.PATTERN_PARAMS.filter((q) => q.live)) { writeParam(e, p, p.options ? p.options.at(-1)[0] : 77); sim.handle(T.pattern.sendParam(p, 0, e, x.g.ctx)); assert.deepEqual(sim.state.edit, e, p.key); }
  });

  test(`${which}: another mode, a unit that plays, Protect, damaged dumps`, opt, async () => {
    const { b, x, sim } = start(), ctx = x.g.ctx, was = await T.pattern.fetch(x.api);
    b.press('song'); await assert.rejects(T.readPattern(x.api, 20), /Pattern key/); assert.deepEqual(await T.pattern.fetch(x.api), was, 'nothing is lost');
    for (const i of [1, 0]) { x.g.unit.handle(M.selectSong(i)); b.run(4e7); } b.press('play'); b.run(2e7); b.press('stop'); b.run(2e7); const s0 = await T.song.fetch(x.api); assert.equal(B.nameOf(s0), 'DemoSong'); assert.deepEqual(s0, sim.state.songs[0]);
    b.press('pattern'); b.press('play'); b.run(2e7); await assert.rejects(T.pattern.fetch(x.api), /refused/); b.press('stop'); b.run(2e7); assert.equal((await T.pattern.fetch(x.api)).length, D.PATTERN);
    const gl = await T.global.fetch(x.api), other = gl.map((v) => v ^ 1); assert.ok(x.g.unit.handle(M.global(ctx, other)).some(D.is(0x23))); assert.deepEqual([...await T.global.fetch(x.api)].flatMap((v, i) => (v === other[i] ? [] : [i])), D.KEPT, 'the settings it keeps'); b.image[0x20] = 1;
    assert.ok(x.g.unit.handle(M.pattern(ctx, wildPattern(D))).some(D.is(0x23)), 'the pattern being edited goes there with Protect on'); await assert.rejects(T.writePattern(x.api, 7, wildPattern(D)), /Protect/);
    assert.ok(x.g.unit.handle([0xf0, 0x42, 0x30, D.MODEL, 0x40, 0, 1, 2, 0xf7]).some(D.is(0x24, 0x26)));
  });

  test(`${which}: all patterns and songs, there and back`, { skip: opt.skip || (!ALL && 'KORG_ESX_ALL=1 runs it') }, async () => {
    const { b, x, sim } = start(); await T.readAll(x.api); assert.equal(x.st.patterns.size, 256); sim.state.patterns.forEach((d, i) => assert.deepEqual(x.st.patterns.get(i), d, B.patternLabel(i))); assert.deepEqual(x.st.songs, sim.state.songs);
    const data = new Uint8Array(D.PATTERN * 64); B.upTo(64).forEach((i) => data.set(B.setName(i % 9 ? D.initPattern() : wildPattern(D, 1 + i % 8), `Back ${i}`), i * D.PATTERN));
    assert.ok(x.g.unit.handle(M.bank(x.g.ctx, 2, data)).some(D.is(0x23))); assert.deepEqual(b.image.slice(0x200 + 128 * D.PATTERN, 0x200 + 192 * D.PATTERN), data);
    const list = sim.state.songs.map((s, i) => (i % 7 ? s : D.songBytes([{ pattern: i, offset: 1, events: [[3, D.NOTE, 5, 0]] }], s))); assert.ok(x.g.unit.handle(M.songs(x.g.ctx, D.joinSongs(list))).some(D.is(0x23))); assert.deepEqual(D.songsOf(D.dump(x.g.unit.handle(M.askSongs(x.g.ctx)).find(D.is(0x57)))), list);
  });
}

test('esx1: samples of the card module and the unit\'s own functions: the same bytes; its check finds no fault', { skip: !E.have('esx1') && 'the program of the unit is not here' }, async () => {
  const C = await import('../js/devices/defs/korg-esx-card.js'), b = E.boot('esx1'), c = b.cpu, RAM = 0x0c000000, at = 0x1f0000, off = (a) => (a & 0x1fffffff) - RAM;
  // copy and fill at once instead of byte by byte; the sum over 24 MB (made only when the unit formats) over its first part
  const back = (v) => { c.r[0] = v; c.pc = c.pr; return 'skip'; };
  b.breaks.set(0x0c02ca1c, () => { const p = off(c.r[4]); b.ram.fill(c.r[5] & 255, p, p + (c.r[6] >>> 0)); return back(c.r[4]); });
  b.breaks.set(0x0c02c2f0, () => { const p = off(c.r[4]), s = off(c.r[5]), n = c.r[6] >>> 0; if (s < 0) for (let i = 0; i < n; i++) b.ram[p + i] = b.read(c.r[5] + i, 1); else b.ram.copyWithin(p, s, s + n); return back(c.r[4]); });
  b.breaks.set(0x0c0080b2, () => { let t = 0; const p = c.r[4] >>> 0, n = Math.min(c.r[5] >>> 0, 0x6000), o = c.r[6] >>> 0; for (let i = 0; i < n; i++) if (p + i * 4 !== o) t = t + b.read(p + i * 4, 4) | 0; b.write(o, -t >>> 0, 4); return back(1); });
  b.call(0x0c097550);
  const file = () => { const at0 = 0x2d0000, used = b.ram.subarray(at0 + 0x1b0028, at0 + 0x1b002c).reduce((a, v) => a * 256 + v, 0); return b.ram.slice(at0, at0 + 0x250000 + used); };
  const wave = (n, k) => Int16Array.from({ length: n }, (_, i) => Math.round(9000 * Math.sin(i / k)) + i), empty = file(), mine = [];
  assert.ok(C.isCard(empty)); assert.equal(C.openCard(empty).samples.length, 0); assert.deepEqual(C.buildCard(empty, []), empty);
  const make = (n, channels) => {
    const size = 2 * channels[0].length + 2; b.call(channels.length === 1 ? 0x0c097626 : 0x0c0976c2, size, n, RAM + at, ...(channels.length === 1 ? [0] : [RAM + at + 4, 0]));
    channels.forEach((x, k) => { const p = b.r32(RAM + at + 4 * k); x.forEach((v, i) => b.write(p + 2 * i, v & 0xffff, 2)); b.write(p + 2 * x.length, 0, 2); }); b.call(0x0c097846, 0);
    mine.push({ ...C.sampleFrom(channels, 44100), n });
  };
  make(5, [wave(101, 9)]); make(3, [wave(64, 5), wave(64, 11)]); make(200, [wave(3000, 40)]); make(0, [wave(2, 1)]);
  const theirs = file(), open = C.openCard(theirs); assert.deepEqual(open.samples.map(C.labelOf), ['005', '003 stereo', '200', '000']); assert.deepEqual(open.bad, []);
  assert.deepEqual(C.buildCard(theirs, open.samples), theirs, 'opened and saved: the same');
  for (const [i, s] of mine.entries()) { assert.deepEqual(s.data, open.samples[i].data, C.labelOf(s)); assert.deepEqual({ ...C.read(s) }, { ...C.read(open.samples[i]) }, C.labelOf(s)); assert.deepEqual(s.entry.slice(s.stereo ? 24 : 16), open.samples[i].entry.slice(s.stereo ? 24 : 16), C.labelOf(s)); }
  // another order, a loop, names, other rates: the unit's check of its memory finds nothing wrong
  const more = [mine[2], C.change(mine[0], { name: 'Looped', loop: 20, start: 5, tune: -3.21, stretch: 16 }), { ...C.sampleFrom([wave(777, 6), wave(777, 7)], 22050, { name: 'Half' }), n: 127 }, { ...mine[3], n: 255 }], built = C.buildCard(theirs, more);
  b.ram.fill(0, 0x520000, 0x540000); b.ram.set(built, 0x2d0000); const log = () => { const t = b.str(0x0c0fa2c8, b.r32(0x0c1022c8)); b.write(0x0c1022c8, 0, 4); return t; }; log(); assert.equal(b.call(0x0c096066, 0x0c520000), 0); assert.equal(log().match(/OK\./g).length, 7, 'every sample, both counts and the end');
  const w = Uint8Array.from(built); w[0x1b0023] ^= 1; b.ram.set(w, 0x2d0000); assert.ok(b.call(0x0c096066, 0x0c520000), 'a wrong count is found'); assert.match(log(), /Error/);
  for (const r of [11025, 16000, 22050, 32000, 44100, 48000, 96000]) { const v = b.call(0x0c0cc3e8, r) & 0xffff; assert.equal((v & 0x8000 ? -1 : 1) * ((v >> 8 & 127) * 100 + (v & 255)), Math.round(100 * C.tuneOf(r)), `tune ${r}`); }
});
