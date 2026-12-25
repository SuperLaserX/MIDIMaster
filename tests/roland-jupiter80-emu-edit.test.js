// The Roland Jupiter-80 editor against the unit's own OS 2.11 (skipped without the tools or the images), second half: what the editor sends is
// stored and read back, its simulator does what the OS does, no sound it sends reaches the flash memory, and the messages it refuses do what the
// editor says they do. The first half: roland-jupiter80-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { intToAddr, dt1 } from '../js/core/midi/roland.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jupiter80.js';
import { skip, obj, par, rnd, shown, pick, fill, same, on } from './helpers/jupiter80-emu.js';

for (const [key, n] of [['registration', 0], ['liveset', 0], ['liveset', 1], ['tone', 0], ['tone', 6], ['tone', 8], ['system', 0]]) {
  const name = key === 'liveset' ? `live set of ${['Upper', 'Lower'][n]}` : key === 'tone' ? `tone of ${T.PLACES[n].label}` : key;
  test(`Jupiter-80: ${name}, every parameter set by a whole send and by itself is stored by the OS`, { skip }, async () => {
    const { send, api, ctx, stored } = on();
    T.reset(); if (key === 'liveset') T.target.liveset.n = n; if (key === 'tone') T.target.tone = { n, chosen: true };
    const o = obj(key), d = fill(o);
    send(o.sendAll.build(d, ctx));
    same(key, await o.fetch(api), d, 'after the whole send');
    // parameter by parameter, as a control on the page sends it
    const some = o.params.filter((p) => !p.picker && !p.fx && shown(p, d));
    const one = (p, q) => { const v = pick(q); writeParam(d, { ...q, dynamic: undefined }, v); send(p.send(v, ctx, d)); p.after?.(d, readParam(d, p), ctx); };
    for (const p of o.params.filter((y) => (y.fx || y.picker) && !(key === 'system' && y.picker))) one(p, { ...p, ...p.dynamic?.(d, { data: {} }) });
    for (let k = 0; k < 120; k++) { const p = some[rnd(some.length)], q = shown(p, d); if (q) one(p, q); }
    same(key, await o.fetch(api), d, 'after single parameters');
    assert.equal(stored(), false, 'nothing reached the flash memory');
  });
}

test('Jupiter-80: the scale tune notes of every type are the OS\'s', { skip }, async () => {
  const { send, api, ctx, ask } = on();
  const o = obj('system'), d = await o.fetch(api), p = (l) => par(o, 'system', l, 'Scale tune'), type = p('Type'), key = p('Key'), at = T.SYSTEM + 12;
  for (let t = 1; t <= 8; t++) for (const k of [0, 1, 6, 11]) {
    writeParam(d, type, t); send(type.send(t, ctx, d)); writeParam(d, key, k); send(key.send(k, ctx, d));
    assert.deepEqual(ask(at, 12, 5e5)[0][1].map((v) => v - 64), T.scaleNotes(t, k), `type ${t} key ${k}`);
  }
  writeParam(d, type, 0); send(type.send(0, ctx, d));
  const c = p('C'); writeParam(d, c, -33); send(c.send(-33, ctx, d));
  assert.deepEqual(ask(at - 2, 3, 5e5)[0][1], [0, 11, 31], 'CUSTOM takes a note');
});

test('Jupiter-80: a tone of each kind sets the offsets and the Modify Parameters the editor shows for it', { skip }, async () => {
  const { send, api, ctx, ask } = on(), o = obj('liveset');
  T.reset();
  const d = await o.fetch(api), [bank, tone] = [par(o, 'l2', 'Tone Bank'), par(o, 'l2', 'Tone')];
  for (const [g, x] of T.TONE_GROUPS.entries()) for (const i of new Set(/^SN acoustic/.test(x.label) ? Array.from({ length: Math.ceil(x.count / 13) }, (_, k) => 13 * k) : g % 5 ? [] : [g])) {
    const group = T.ALL_TONES.indexOf(x);
    writeParam(d, bank, group); writeParam(d, tone, i); send(tone.send(i, ctx, d)); tone.after(d, i, ctx);
    const L = T.LAYERS[2];
    for (const part of [L.offsets, L.modify]) assert.deepEqual(ask(part.address, part.size, 1e6)[0][1], Array.from(d.slice(part.offset, part.offset + part.size)), `${x.label} ${i + 1}: ${part.key}`);
    assert.equal(ask(T.PLACES[2].at, 12, 1e6).length, T.isSynth(T.layerTone[2].bytes(d)) ? 1 : 0, `${x.label} ${i + 1}: the memory of an SN synth tone`);
  }
  // the Percussion part: drums
  const r = obj('registration'), rd = await r.fetch(api), M = T.BUILT.registration.parts.find((p) => p.key === 'm1');
  for (const b of [[86, 64, 0], [86, 64, 16], [86, 65, 0], [86, 65, 7], [93, 0, 0]]) {
    const g = T.ALL_TONES.findIndex((x) => x.index(b) >= 0), q = par(r, 'pp', 'Tone');
    writeParam(rd, par(r, 'pp', 'Tone Bank'), g); writeParam(rd, q, b[2]); send(q.send(b[2], ctx, rd)); q.after(rd, b[2], ctx);
    assert.deepEqual(ask(M.address, M.size, 1e6)[0][1], Array.from(rd.slice(M.offset, M.offset + M.size)), `Percussion ${b}`);
  }
  T.reset();
});

test('Jupiter-80: a layer loads its tone again when the same three bytes arrive', { skip }, async () => {
  const { send, api, ctx, ask } = on(), o = obj('tone'), cut = par(o, 't0', 'Cutoff');
  T.reset(); T.target.tone = { n: 1, chosen: true };
  send(dt1(MODEL, 0x10, intToAddr(T.layerAt(0, 1) + 6), [93, 0, 3]));
  const d = await o.fetch(api), v = (readParam(d, cut) + 41) % 128;
  writeParam(d, cut, v); send(cut.send(v, ctx, d));
  assert.equal(readParam(await o.fetch(api), cut), v);
  assert.equal(readParam(o.fromSyx(ask(T.userAt('tone', 3), 580, 5e6).map(([a, x]) => Uint8Array.from(dt1(MODEL, 0x10, intToAddr(a), x)))), cut), (v + 87) % 128, 'the stored tone is untouched');
  send(dt1(MODEL, 0x10, intToAddr(T.layerAt(0, 1) + 6), [93, 0, 3]));
  assert.notEqual(readParam(await o.fetch(api), cut), v);
  T.reset();
});

test('Jupiter-80: what the messages do that the editor never sends', { skip }, () => {
  const { u, ask, raw, stored } = on();
  // a stored sound: the OS ignores the write
  const a = T.userAt('tone', 200), name = ask(a, 12, 2e6)[0][1], write = dt1(MODEL, 0x10, intToAddr(a), [90, 90]);
  assert.match(def.skipOnSend(write), /stored/);
  raw(write); u.run(1e8); // active sensing: it is never silent that long
  assert.deepEqual(ask(a, 12, 2e6)[0][1], name);
  assert.equal(stored(), false);
  // 02 00 03 00 writes into the reverb of 02 00 04 00
  const rv = T.SYSTEM + 4 * 128, bad = T.SYSTEM + 3 * 128, before = ask(rv, 99, 2e6)[0][1];
  assert.match(def.skipOnSend(dt1(MODEL, 0x10, intToAddr(bad), [1])), /does not write/);
  raw(dt1(MODEL, 0x10, intToAddr(bad), new Array(99).fill(2)), 5e6);
  assert.notDeepEqual(ask(rv, 99, 2e6)[0][1], before);
});
