// The Roland JUNO-Gi editor against the unit's own OS 1.11 (skipped without the tools or the images), second half: what the editor sends is taken
// and read back, its simulator does what the OS does, and nothing reaches the flash memory. The first half: roland-juno-gi-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { intToAddr, dt1 } from '../js/core/midi/roland.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-juno-gi.js';
import { skip, obj, par, rnd, shown, pick, fill, same, on, list } from './helpers/juno-gi-emu.js';

const DT = (a, data) => dt1(MODEL, 0x10, intToAddr(a), data);
for (const [key, n] of [['live', 0], ['studio', 0], ['tone', 0], ['tone', 14], ['kit', 3], ['system', 0]]) {
  const name = T.KINDS.includes(key) ? `${key} of ${T.PLACES[n].label}` : key;
  test(`JUNO-Gi: ${name}, every parameter set by a whole send and by itself is taken by the OS`, { skip }, async () => {
    const { send, api, ctx, stored } = on();
    T.reset(); if (T.KINDS.includes(key)) T.target[key] = { n, chosen: true };
    if (key === 'live' || key === 'studio') { await obj(key).slots.fetch(api, 0, 1); }
    const o = obj(key), d = fill(o);
    send(o.sendAll.build(d, ctx));
    same(key, await o.fetch(api), d, 'after the whole send');
    const some = o.params.filter((p) => !p.picker && !p.fx && !p.bank && !p.program && shown(p, d));
    const one = (p, q) => { const v = pick(q); writeParam(d, { ...q, dynamic: undefined }, v); p.after?.(d, readParam(d, p), ctx); send(p.send(v, ctx, d)); };
    for (const p of o.params.filter((y) => y.fx)) one(p, { ...p, ...p.dynamic?.(d, { data: {} }) });
    for (let k = 0; k < 120; k++) { const p = some[rnd(some.length)], q = shown(p, d); if (q) one(p, q); }
    same(key, await o.fetch(api), d, 'after single parameters');
    assert.equal(stored(), false, 'nothing reached the flash memory');
    T.reset();
  });
}

test('JUNO-Gi: the scale tune notes of every type are the OS\'s', { skip }, async () => {
  const { send, ctx, ask } = on();
  for (const [k, s, card, at] of [['studio', 'p4', 'Scale tune', T.partAt(4) + 0x2b], ['system', 'system', 'Scale tune', T.SYSTEM + 0x14]]) {
    const o = obj(k), d = o.init(), p = (l) => par(o, s, l, card), type = p('Type'), key = p('Key');
    for (let t = 1; t < type.options.length; t++) for (const x of [0, 1, 6, 11]) {
      writeParam(d, type, t); send(type.send(t, ctx, d)); writeParam(d, key, x); send(key.send(x, ctx, d));
      assert.deepEqual(ask(at + 2, 12, 5e5)[0][1].map((v) => v - 64), T.scaleNotes(t, x), `${k} type ${t} key ${x}`);
    }
    writeParam(d, type, 0); send(type.send(0, ctx, d));
    const c = p('C'); writeParam(d, c, -33); send(c.send(-33, ctx, d));
    assert.deepEqual(ask(at, 3, 5e5)[0][1], [0, 11, 31], `${k}: takes a note`);
  }
});

test('JUNO-Gi: a tone of each bank sets the Modify Parameters the editor shows for it and leaves the offsets', { skip }, async () => {
  const { send, api, ctx, ask } = on(), o = obj('live');
  T.reset();
  const d = await o.fetch(api), [bank, tone] = [par(o, 'l2', 'Tone Bank'), par(o, 'l2', 'Tone')], L = T.HOLD[2], off = T.BUILT.live.parts.find((p) => p.key === 'o2');
  for (const [v, label] of bank.options ?? bank.dynamic(d, ctx).options) {
    for (const p of [bank, tone]) {
      const x = p === bank ? v : tone.dynamic(d, ctx).options.at(-1)[0];
      writeParam(d, { ...p, dynamic: undefined, options: undefined }, x); p.after(d, x, ctx); send(p.send(x, ctx, d));
      for (const part of [L.modify, off]) assert.deepEqual(ask(part.address, part.size, 1e6)[0][1], Array.from(d.slice(part.offset, part.offset + part.size)), `${label} ${x}: ${part.key}`);
      assert.deepEqual([T.PLACES[2].at, T.toneAt('kit', 2)].map((a) => ask(a, 12, 1e6, 6e6).length), T.kindOf(T.playing[2]) === 'kit' ? [0, 1] : [1, 0], label);
    }
  }
  T.reset();
});

test('JUNO-Gi: a layer loads its tone again when the same three bytes arrive; the ranges of the partials push each other', { skip }, async () => {
  const { send, api, ctx, ask } = on(), o = obj('tone'), cut = par(o, 't0', 'Cutoff Frequency'), sim = def.simulate();
  T.reset(); T.target.tone = { n: 1, chosen: true };
  send(DT(T.layerAt(1) + 6, [87, 0, 3]));
  const d = await o.fetch(api), v = (readParam(d, cut) + 41) % 128;
  writeParam(d, cut, v); send(cut.send(v, ctx, d));
  assert.equal(readParam(await o.fetch(api), cut), v);
  const at = T.PLACES[1].at + 0x10 * 128, part = T.BUILT.tone.parts.find((p) => p.key === 'm'), o4 = T.PAIRS.get(part).map(([lo]) => lo.offset - part.offset);
  assert.equal(o4.length, 8);
  sim.handle(Uint8Array.from(DT(T.layerAt(1) + 6, [87, 0, 3])));
  for (const x of o4) for (const b of [[1, 127], [90], [5, 30], [100, 20]]) for (const y of b.length > 1 ? [x] : [x, x + 1]) {
    const m = DT(at + y, b); send(m); sim.handle(Uint8Array.from(m));
    const q = Uint8Array.from([0xf0, 0x41, 0x10, ...MODEL, 0x11, ...intToAddr(at + x), 0, 0, 0, 2, 0, 0xf7]);
    assert.deepEqual(Array.from(sim.handle(q)[0].slice(11, 13)), ask(at + x, 2, 5e5)[0][1], `${x} ${y} ${b}`);
  }
  { // whole blocks from every place in it, all limits the wrong way round
    const bad = Array.from({ length: 41 }, (_, i) => (i < 5 ? 0 : [1, 100, 20, 0, 0, 90, 30, 0, 0][(i - 5) % 9])), good = bad.map((v, i) => (i < 5 ? 0 : [1, 0, 127, 0, 0, 1, 127, 0, 0][(i - 5) % 9]));
    for (const s of [0, 7, 11, 20, 24, 25, 26, 29, 32, 34]) { for (const m of [DT(at, good), DT(at + s, bad.slice(s))]) { send(m); sim.handle(Uint8Array.from(m)); } assert.deepEqual(Array.from(sim.handle(Uint8Array.from([0xf0, 0x41, 0x10, ...MODEL, 0x11, ...intToAddr(at), 0, 0, 0, 41, 0, 0xf7]))[0].slice(11, -2)), ask(at, 41, 5e5)[0][1], `from ${s}`); }
  }
  send(DT(T.layerAt(1) + 6, [87, 0, 3]));
  assert.notEqual(readParam(await o.fetch(api), cut), v);
  T.reset();
});

test('JUNO-Gi: a studio set is chosen only on the Studio Set Control Channel', { skip }, async () => {
  const { send, api, ask, raw } = on(), s = obj('studio').slots, ch = T.SYSTEM + 0x13, was = ask(ch, 1)[0][1][0];
  const sys = obj('system'), y = T.BUILT.system.parts.find((p) => p.key === 'y');
  for (const l of ['Receive Program Change', 'Receive Bank Select']) send(DT(T.SYSTEM + par(sys, 'system', l).offset - y.offset, [1])); // another test may have left them off
  send(DT(ch, [15])); send(DT(T.SETUP, [1]));
  send(DT(T.STUDIO, Array.from('My Own Studio 12', (c) => c.charCodeAt(0))));
  for (const m of [[0xb0, 0, 85], [0xb0, 32, 0], [0xc0, 3]]) raw(m, 2e6);
  assert.equal(String.fromCharCode(...ask(T.STUDIO, 16)[0][1]), 'My Own Studio 12', 'channel 1 is that of a part');
  send(DT(ch, [16]));
  await assert.rejects(s.fetch(api, 0, 3), /Studio Set Control Channel .* is OFF/);
  send(DT(ch, [6]));
  assert.notEqual(obj('studio').name(await s.fetch(api, 0, 3)), 'My Own Studio 12');
  send(DT(T.SYSTEM + par(sys, 'system', 'Receive Program Change').offset - y.offset, [0]));
  send(DT(T.STUDIO, Array.from('My Own Studio 12', (c) => c.charCodeAt(0))));
  await assert.rejects(s.fetch(api, 0, 3), /did not load studio set/);
  send(DT(T.SYSTEM + par(sys, 'system', 'Receive Program Change').offset - y.offset, [1]));
  send(DT(ch, [was]));
});

test('JUNO-Gi: the actions set the sound mode', { skip }, () => {
  const { api, ask } = on();
  for (const [k, l, v] of [['studio', 'STUDIO mode', 1], ['live', 'LIVE mode', 0]]) { obj(k).actions.find((a) => a.label === l).run({ ...api, send: (m) => api.send(list(m)) }); assert.equal(ask(T.SETUP, 1)[0][1][0], v, l); }
});

test('JUNO-Gi: the sound modes GM1, GM2 and GS put the master tune, key shift and level back, in the editor and its simulator too', { skip }, async () => {
  const { send, api, ctx } = on(), sim = def.simulate(), o = obj('system'), find = (l) => o.params.find((p) => p.plain === l);
  const mode = find('Side 1 Sound Mode'), masters = ['Master Tune', 'Master Key Shift', 'Master Level'].map(find), now = (d) => masters.map((p) => readParam(d, p));
  const d = await o.fetch(api), was = d.slice();
  const put = (p, v) => { writeParam(d, { ...p, dynamic: undefined, options: undefined }, v); const m = p.send(v, ctx, d); send(m); for (const x of list(m)) sim.handle(Uint8Array.from(x)); p.after?.(d, v, ctx); };
  const ofSim = () => masters.map((p) => { const q = d.slice(), n = p.nibbles || 1, a = p.address; q.set(Array.from(sim.handle(Uint8Array.from([0xf0, 0x41, 0x10, ...MODEL, 0x11, ...intToAddr(a), 0, 0, 0, n, 0, 0xf7]))[0]).slice(-2 - n, -2), p.offset); return readParam(q, p); });
  for (const [v, name] of mode.options) for (let k = 0; k < 2; k++) {
    masters.forEach((p, i) => put(p, p.min + 3 + i + k));
    put(mode, v);
    assert.deepEqual(now(await o.fetch(api)), now(d), `${name}, ${k ? 'again' : 'chosen'}`); assert.deepEqual(ofSim(), now(d), `${name}: simulator`);
    assert.equal(now(d)[0] === masters[0].min + 3 + k, v < 2, name);
  }
  for (const p of [mode, ...masters]) put(p, readParam(was, p));
});
