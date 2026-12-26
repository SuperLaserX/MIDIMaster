// The ES-1 editor against the units' own programs: ES-1 1.04 and ES-1 mkII 1.00 (tools/korg/es1). Skips without them (they stay
// on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import { bench, scene, realUnit, wildPattern, split } from './helpers/korg-es1-bench.js';
import def from '../js/devices/defs/korg-es1.js';
import * as D from '../js/devices/defs/korg-es1-data.js';
import * as C from '../js/devices/defs/korg-es1-card.js';
import { writeParam, paramRange } from '../js/core/model/memmap.js';

const E = await import('../tools/korg/es1/machine.mjs'), { Link } = await import('../tools/korg/es1/link.mjs'), T = def._test, { M } = D;
for (const model of ['mk1', 'mk2']) {
  const opt = { skip: !E.have(model) && 'the program of the unit is not here' }; let m, start, ch;
  const boot = () => { if (!m) { m = new E.Es1Machine(model); m.boot(); ch = new Link(m).ch; start = m.snapshot(); } else m.restore(start); return bench(realUnit(m), { channel: ch }); };

  test(`${model}: read, edit, write, store`, opt, () => scene(boot()));

  test(`${model}: another maker, model or channel in the header is ignored`, opt, async () => {
    const x = boot(), ctx = x.g.ctx; await ignoresOthers({ write: M.pattern(ctx, wildPattern(5)), request: M.askPattern(ctx), send: (b) => x.g.unit.handle(b) });
  });

  test(`${model}: every setting alone arrives as the editor holds it`, opt, () => {
    const x = boot(), ctx = x.g.ctx, get = () => D.dump(x.g.unit.handle(M.askPattern(ctx)).find(D.is(0x40))), d = get(); let n = 0;
    for (const p of T.pattern.params.filter((q) => !/Step \d/.test(q.label) && !/mute$/.test(q.key))) {
      const { min, max } = paramRange(p), all = p.options ? p.options.map((o) => o[0]) : [min, max];
      for (const v of all.length > 12 ? [all[0], all[1], all.at(-1)] : all) { writeParam(d, p, v); const out = T.pattern.sendParam(p, v, d, ctx); for (const b of Array.isArray(out) ? out : [out]) x.g.unit.handle(b); n++; }
      assert.deepEqual(get(), d, p.key);
    }
    assert.ok(n > 250, String(n));
    const whole = wildPattern(3); for (const b of T.pattern.sendAll.build(whole, ctx)) x.g.unit.handle(b); assert.deepEqual(get(), D.asTaken(whole), 'and all steps');
  });

  test(`${model}: its Mute and Solo keys, and mutes from here`, opt, () => {
    const x = boot(), heard = (keys) => { m.midiOut = []; m.hold(keys); m.press(E.PART_KEY[1]); m.release(keys); m.run(1e6); for (const b of split(m.midiOut)) for (let i = 0; i < b.length; i += 3) T.heard(b.slice(i, i + 3), D.initPattern()); return D.upTo(11).filter((n) => T.muted[n]); };
    assert.deepEqual(heard(E.KEY.tap), [1]); m.restore(start); assert.deepEqual(heard(E.KEY.solo), D.upTo(11).filter((n) => n !== 1)); T.muted.fill(0); void x;
  });

  test(`${model}: another mode is found out, nothing is lost`, opt, async () => {
    const x = boot(); m.press(E.KEY.song); m.run(6e6); const was = await T.pattern.fetch(x.api);
    await assert.rejects(T.readPattern(x.api, 20), /Pattern key/); assert.deepEqual(await T.pattern.fetch(x.api), was);
    m.restore(start); m.press(E.KEY.play); m.run(20e6); await assert.rejects(T.pattern.fetch(x.api), /refused/);
  });

  test(`${model}: all patterns and songs, and the simulated unit beside it`, opt, async () => {
    const x = boot(); await T.readAll(x.api); assert.equal(x.st.patterns.size, 128);
    const card = C.partsOf(m.mem.slice(E.DATA_AT, E.DATA_AT + C.FILE_SIZE)); assert.deepEqual(D.joinSongs(x.st.songs), card.songs); D.upTo(128).forEach((i) => assert.deepEqual(x.st.patterns.get(i), card.patterns.slice(i * D.PATTERN, (i + 1) * D.PATTERN), D.patternLabel(i)));
    const sim = def.simulate(); sim.state.global.set(card.global); sim.state.patterns = [...x.st.patterns.values()].map((d) => Uint8Array.from(d)); sim.state.edit = Uint8Array.from(sim.state.patterns[0]); sim.state.songs = x.st.songs; m.restore(start);
    const real = x.g.unit, ctx = x.g.ctx, d = wildPattern(1); D.setSample(d, 0, 0x81);
    for (const b of [M.askPattern(ctx), M.pattern(ctx, d), M.askPattern(ctx), M.writePattern(ctx, 77), M.askPattern(ctx), M.select(ctx, 3), M.askPattern(ctx), M.value(ctx, 0x0b, 5), M.value(ctx, 0x04, 1), M.askPattern(ctx), M.askGlobal(ctx), M.song(ctx, x.st.songs[1]), M.writeSong(ctx, 4), M.askSong(ctx), M.songs(ctx, D.joinSongs(x.st.songs)), M.askSong(ctx), [0xf0, 0x42, 0x30 | ch, 0x57, 0x40, 0, 0xf7]]) {
      const [a, z] = [real, sim].map((u) => u.handle(Uint8Array.from(b)).filter((r) => r[0] === 0xf0).map((r) => Buffer.from(r).toString('hex'))); assert.deepEqual(a, z, `answer to ${Buffer.from(b.slice(0, 8)).toString('hex')}`);
    }
  });

  test(`${model}: a card file made here: the unit starts with it and has its samples`, opt, async () => {
    const tone = Int16Array.from({ length: 6400 }, (_, i) => 9000 * Math.sin(i / 9)), one = await C.sampleFrom([tone]), two = await C.sampleFrom([tone, tone]);
    const file = C.buildCard(C.newCard({ global: D.initGlobal(), patterns: new Uint8Array(D.PATTERN * 128).map((_, i) => D.initPattern()[i % D.PATTERN]), songs: D.joinSongs(D.upTo(16).map(() => D.initSong())) }), [{ ...one, n: 3 }, { ...two, n: 5 }, { ...one, n: 99 }]);
    const u = new E.Es1Machine(model, { data: file }); u.boot(); const x = bench(realUnit(u), { channel: 0 });
    assert.deepEqual(await T.pattern.fetch(x.api), D.asTaken(D.initPattern())); assert.deepEqual((await T.global.fetch(x.api)).slice(3, 14), Uint8Array.from(D.NOTES));
    assert.deepEqual(u.mem.slice(0x60000, 0x400000), file, 'it changed nothing');
    u.press(E.KEY.sample); u.run(6e6); const seen = new Set(); for (let i = 0; i < 4; i++) { seen.add(u.display()); u.turn(1); u.run(4e6); } assert.equal(seen.size, 3, [...seen].join(' '));
  });
}
