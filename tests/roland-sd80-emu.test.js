// The Roland SD-80 editor against the unit's own OS 1.01, run in tools/roland/sd90 (skipped without its image).
import assert from 'node:assert/strict';
import { osTests } from './helpers/roland-sd-os.js';
import def, { _test as T } from '../js/devices/defs/roland-sd80.js';

const { check, on, send, at, fill, obj, ctx, start } = osTests({ def, T, unit: 'sd80', name: 'SD-80' });
const text = (a) => String.fromCharCode(...at(a, 12)).trimEnd();
const list = (o) => o.sendAll.build(o.init(), ctx).length;

check('the identity reply is the one the editor knows', () => {
  on().send([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7], 2e6);
  const out = on().out.filter((x) => x !== 0xfe);
  assert.ok(def.identity(Uint8Array.from(out.slice(out.indexOf(0xf0)))), out.map((x) => x.toString(16)).join(' '));
});

check('storing puts the whole sound into the user memory, leaves the others alone and survives a power cycle', () => {
  const want = {};
  const first = { patch: text(T.userAddress('patch', 0)), rhythm: text(T.userAddress('rhythm', 0)) };
  send(T.selectMsgs(ctx, 'patch', T.BANKS.patch[1], 0));
  for (const [kind, slots] of [['patch', [5, 127]], ['rhythm', [8, 15]]]) for (const i of slots) {
    const o = obj(kind);
    const d = fill(o, (a, b) => a + ((i * 7 + b) % (b - a + 1)));
    o.setName(d, `Kept ${i + 1}`);
    const msgs = o.slots.store(0, i, ctx, d);
    assert.equal(msgs.length, list(o) + 3);
    send(msgs);
    want[`${kind}${i}`] = [T.userAddress(kind, i), T.BUILT[kind], d];
  }
  const holds = (when) => {
    for (const [k, [base, built, d]] of Object.entries(want)) for (const p of built.parts) assert.deepEqual(at(base + p.address - built.parts[0].address, p.size), Array.from(d.slice(p.offset, p.offset + p.size)), `${when} ${k} ${p.fw} ${p.key}`);
    for (const k of ['patch', 'rhythm']) assert.equal(text(T.userAddress(k, 0)), first[k], `${when} ${k} 1`);
  };
  on().m.run(3e8);
  holds('stored');
  for (const [kind, i] of [['patch', 5], ['rhythm', 8]]) { // a part plays it
    send(T.selectMsgs(ctx, kind, T.BANKS[kind][0], i), 2e7);
    assert.equal(text(T.partSound(T.target[kind]) + (kind === 'rhythm' ? T.RHYTHM_AT : 0)), `Kept ${i + 1}`);
  }
  start(on().m.flash.slice());
  holds('after a power cycle');
});

check('many memories written, one save at the end', () => {
  const o = obj('patch');
  const d = o.init();
  let msgs = [];
  for (const i of [3, 4]) { o.setName(d, `Many ${i}`); msgs.push(...o.slots.store(0, i, ctx, d)); }
  msgs = def.tidySend(msgs, ctx);
  assert.equal(msgs.length, 2 * list(o) + 3);
  const was = text(T.userAddress('patch', 0));
  let erased = 0;
  on().m.onFlash = (k) => { erased += k === 'e'; };
  send(msgs);
  on().m.run(3e8);
  assert.ok(erased > 0 && erased <= 2, `${erased} sectors`);
  assert.deepEqual([0, 3, 4].map((i) => text(T.userAddress('patch', i))), [was, 'Many 3', 'Many 4']);
});

check('a save as the first command after power on copies part 1 to memory 1: why another command goes first', () => {
  send(T.selectMsgs(ctx, 'patch', T.BANKS.patch[1], 0));
  send([obj('patch').slots.store(0, 3, ctx, obj('patch').init()).at(-1)]);
  assert.equal(text(T.userAddress('patch', 0)), T.BANKS.patch[1].known[0]);
});
