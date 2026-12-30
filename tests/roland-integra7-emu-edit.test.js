// The Roland INTEGRA-7 editor against the unit's own OS 1.21 (skipped without the tools or the image), second half: what the editor sends is
// stored and read back, its selections load the sounds it names, no sound it sends reaches the flash memory, and the messages it refuses do
// what the editor says they do. The first half: roland-integra7-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { intToAddr, dt1 } from '../js/core/midi/roland.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-integra7.js';
import { skip, MS, obj, par, power, rnd, shown, pick, fill, give, same, on } from './helpers/integra7-emu.js';

for (const key of def.objects.map((o) => o.key)) {
  test(`INTEGRA-7: ${key}, every parameter set by a whole send and by itself is stored by the OS`, { skip }, async () => {
    const x = on(), { send, api, ctx, flash } = x, before0 = flash();
    if (T.KINDS.includes(key)) give(x, key);
    const o = obj(key), d = fill(o);
    send(o.sendAll.build(d, ctx));
    same(key, await o.fetch(api), d, 'after the whole send');
    // parameter by parameter, as a control on the page sends it
    const some = o.params.filter((p) => !p.picker && !p.program && !p.readOnly && !p.fx && p.label !== 'Sound Mode' && shown(p, d));
    let sent = 0;
    for (const p of o.params.filter((y) => y.fx || (y.picker && !y.bank))) { const v = pick({ ...p, ...p.dynamic?.(d, { data: {} }) }); writeParam(d, { ...p, dynamic: undefined }, v); send(p.send(v, ctx, d)); p.after?.(d, v, ctx); sent++; }
    for (let n = 0; n < 160; n++) {
      const p = some[rnd(some.length)], q = shown(p, d);
      if (!q) continue;
      const v = pick(q);
      writeParam(d, { ...q, dynamic: undefined }, v);
      send(p.send(v, ctx, d)); sent++;
      p.after?.(d, readParam(d, p), ctx);
    }
    assert.ok(sent > 60);
    same(key, await o.fetch(api), d, 'after single parameters');
    assert.equal(flash(), before0, 'nothing reached the flash memory');
  });
}

test('INTEGRA-7: the scale tune notes of every type and key are the OS\'s', { skip }, async () => {
  const { send, api, ctx, ask } = on();
  const st = obj('studio'), d = await st.fetch(api);
  const p6 = (l) => par(st, 'p5', l, 'Scale tune'), [type, key] = [p6('Type'), p6('Key')];
  const at = T.partAt(5) + 0x2d;
  for (let t = 1; t <= 8; t++) for (let k = 0; k < 12; k++) {
    writeParam(d, type, t); send(type.send(t, ctx, d)); writeParam(d, key, k); send(key.send(k, ctx, d));
    assert.deepEqual(ask(at, 12, 6e6)[0][1].map((v) => v - 64), T.scaleNotes(t, k), `type ${t} key ${k}`);
  }
  writeParam(d, type, 0); send(type.send(0, ctx, d));
  const c = p6('C'); writeParam(d, c, -33); send(c.send(-33, ctx, d));
  assert.deepEqual(ask(at - 2, 3, 6e6)[0][1], [0, 11, 31], 'CUSTOM takes a note');
});

test('INTEGRA-7: a selection loads the sound it names, and a sound goes to a part of another kind', { skip }, async () => {
  const x = on(), { api, ctx, send, ask } = x;
  for (const kind of ['studio', ...T.KINDS]) {
    T.reset();
    const s = obj(kind).slots, picks = [[0, 1], [0, 5]];
    const pre = T.BANKS[kind].findIndex((b) => b.user === undefined && !b.fixed && !/SRX|ExSN|ExPCM/.test(b.label));
    if (pre >= 0) picks.push([pre, 0], [pre, T.BANKS[kind][pre].count - 1]);
    for (const [bank, i] of picks) {
      const names = []; await s.scanBank(api, bank, (k, n) => { names[k] = n; });
      const d = await s.fetch(api, bank, i);
      assert.ok(names[i].length > 0);
      assert.equal(obj(kind).name(d).trimEnd(), names[i].slice(0, obj(kind).name(d).length).trimEnd(), `${kind} ${T.BANKS[kind][bank].label} ${i}`);
    }
  }
  // part 4 plays an SN acoustic tone, then each other kind by a whole send alone
  for (const kind of [...T.KINDS, 'synth']) {
    T.reset(); T.target[kind].part = 3;
    const d = fill(obj(kind));
    send(obj(kind).sendAll.build(d, ctx));
    same(kind, await obj(kind).fetch(api), d, 'sent to a part of another kind');
    for (const other of T.KINDS) if (other !== kind) assert.deepEqual(ask(T.toneAt(other, 3), 12, 6e6), [], `part 4 is no ${other}`);
  }
  // an edited tone stays when the whole studio set goes out with the same tone bytes? The OS loads the tone again: the editor sends the tones after it
  T.reset(); T.target.synth.part = 3;
  const tone = await obj('synth').fetch(api), cut = par(obj('synth'), 't0', 'Cutoff'), v = (readParam(tone, cut) + 41) % 128;
  writeParam(tone, cut, v); send(cut.send(v, ctx, tone));
  const bytes = ask(T.partAt(3) + T.TONE_BYTES, 3, 6e6)[0][1];
  send(dt1(MODEL, 0x10, intToAddr(T.partAt(3) + T.TONE_BYTES), bytes));
  assert.notEqual(readParam(await obj('synth').fetch(api), cut), v, 'the same three bytes load the tone again');
  T.reset();
});

test('INTEGRA-7: a stored sound written alone changes the OS\'s copy only; the save command writes the flash', { skip }, async () => {
  const { flash, ask, raw, u } = power(); // a unit of its own
  // a stored tone: the OS's copy changes, no flash write follows
  const a = T.userAt('synth', 200), name = ask(a, 12, 6e6)[0][1], write = dt1(MODEL, 0x10, intToAddr(a), [90, 90]);
  raw(write, 6e7); u.b.run(2000 * MS);
  assert.deepEqual(ask(a, 12, 6e6)[0][1], [90, 90, ...name.slice(2)]);
  assert.equal(flash(), 0);
  // 0F 00 10 10 = 1 writes the user memory to the flash
  const save = dt1(MODEL, 0x10, [0x0f, 0, 0x10, 0x10], [1]);
  assert.match(def.skipOnSend(save), /user memory/);
  raw(save, 6e7); u.b.run(500 * MS);
  assert.ok(flash() > 1000, `${flash()} flash writes`);
});

test('INTEGRA-7: the sound modes GM1, GM2 and GS put the master tune, key shift and level back, in the editor and its simulator too', { skip }, async () => {
  const { send, api, ctx } = on(), sim = def.simulate(), o = obj('system'), find = (l) => o.params.find((p) => p.plain === l);
  const mode = find('Side 1 Sound Mode'), masters = ['Master Tune', 'Master Key Shift', 'Master Level'].map(find), now = (d) => masters.map((p) => readParam(d, p));
  const d = await o.fetch(api), was = d.slice();
  const put = (p, v) => { writeParam(d, { ...p, dynamic: undefined, options: undefined }, v); const m = p.send(v, ctx, d); send(m); for (const x of typeof m[0] === 'number' ? [m] : m) sim.handle(Uint8Array.from(x)); p.after?.(d, v, ctx); };
  const ofSim = () => masters.map((p) => { const q = d.slice(), n = p.nibbles || 1; q.set(Array.from(sim.handle(Uint8Array.from([0xf0, 0x41, 0x10, ...MODEL, 0x11, ...intToAddr(p.address), 0, 0, 0, n, 0, 0xf7]))[0]).slice(-2 - n, -2), p.offset); return readParam(q, p); });
  for (const [v, name] of mode.options) for (let k = 0; k < 2; k++) {
    masters.forEach((p, i) => put(p, p.min + 3 + i + k));
    put(mode, v);
    assert.deepEqual(now(await o.fetch(api)), now(d), `${name}, ${k ? 'again' : 'chosen'}`); assert.deepEqual(ofSim(), now(d), `${name}: simulator`);
    assert.equal(now(d)[0] === masters[0].min + 3 + k, v < 2, name);
  }
  for (const p of [mode, ...masters]) put(p, readParam(was, p));
});
