// Korg RADIAS: the editor's messages against the unit's own program (OS 2.00) in an interpreter for its processor. Skips
// without the program (it stays on this computer).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import * as C from '../js/devices/defs/korg-radias-codec.js';
import * as P from '../js/devices/defs/korg-radias-params.js';

const TOOL = 'tools/korg/radias/editor.mjs';
const opt = { skip: ![TOOL, 're/korg/radias/rad.vsb', 're/korg/radias/work/t2.bin'].every((f) => fs.existsSync(f)) };
const { M } = C;

describe('RADIAS OS 2.00', opt, async () => {
  if (opt.skip) return;
  const { unitOf, pick, rng, diff } = await import(`../${TOOL}`);
  const rnd = rng(31), T = unitOf(), { g, api, ctx, obj, read, x } = T;
  /** Until the unit holds what the page shows: effects load slowly here. */
  const settled = (k) => { let d = diff(g.objectData[k], read[k]()); for (let i = 0; d.length && i < 10; i++) { T.settle(6e6); d = diff(g.objectData[k], read[k]()); } return d; };
  const answer = (m) => { T.out.length = 0; T.feed(m); return T.out.filter((r) => r[0] === 0xf0).map((r) => r[4]); };

  test('reads: the pages show what the unit holds', async () => { for (const k of ['global', 'program', 'kit']) { await T.load(k); assert.deepEqual(diff(g.objectData[k], read[k]()), [], k); } });

  test('another maker, model or channel in the header is ignored', async () => {
    await T.load('program'); const was = Uint8Array.from(read.program()), d = Uint8Array.from(was); d[0] = d[0] === 65 ? 66 : 65; settled('program');
    await ignoresOthers({ write: M.edit(ctx, d), request: M.editReq(ctx), send: (m) => { T.out.length = 0; T.feed(m); T.settle(4e6); return T.out.splice(0).filter((r) => r[0] === 0xf0); } });
    T.feed(M.edit(ctx, was)); T.settle(4e6); T.out.length = 0; // as before, for the tests that follow
  });

  test('settings with random values, the whole program or kit compared after each change', () => {
    for (const [k, every, least] of [['program', 3, 450], ['kit', 4, 250]]) {
      let n = 0; const from = rnd(every);
      obj[k].params.forEach((p, i) => {
        if (p.whole || i % every !== from) return;
        const v = pick(p, g.objectData[k], ctx, rnd); if (v === null || !T.change(k, p, v)) return; n++;
        assert.deepEqual(settled(k), [], `${k} ${p.key} ${p.group} ${p.label} = ${v}`);
      });
      assert.ok(n > least, `${k} ${n}`);
    }
  });

  test('every type of the master effect loads the settings the page shows; Tempo Sync of the delays', () => {
    const by = (k) => obj.program.params.find((p) => p.key === k);
    for (let t = 1; t < 31; t++) { T.change('program', by('mfx_type'), t); assert.deepEqual(settled('program'), [], `type ${t}`); }
    T.change('program', by('mfx_type'), 13); settled('program');
    for (const [k, v] of [['mfx_p3', 20], ['mfx_p2', 0], ['mfx_p3', 30], ['mfx_p2', 1]]) { T.change('program', by(k), v); assert.deepEqual(settled('program'), [], `${k} = ${v}`); }
  });

  test('names, by character', () => {
    for (const [k, i, at] of [['program', 0, 0], ['program', 3, P.AT.timbre[2] + 16], ['kit', 0, 0], ['kit', 16, P.instAt(15)]]) {
      const d = g.objectData[k], was = Uint8Array.from(d); P.setNameAt(d, at, 'Qx7~ !zA|Bc9');
      api.send([].concat(obj[k].nameField)[i].send(d, ctx, was)); assert.deepEqual(settled(k), [], `${k} ${at}`);
    }
  });

  test('stores: the place itself and nothing beside it; the longest motion', async () => {
    const motion = (n) => C.motionImage(Uint8Array.from({ length: n * 16 }, (_, i) => (i * 7 + n) & 255));
    for (const [k, b, i, d] of [['program', 3, 9, P.initProgram('NEWP')], ['kit', 0, 9, P.initKit('NEWK')], ['insert', 0, 9, P.initInsertTemplate('NEWT')]]) {
      const s = obj[k].slots, a = await s.fetch(api, b, i - 1), z = await s.fetch(api, b, i + 1);
      api.send(s.store(b, i, ctx, d)); assert.equal(await s.stored(api, b, i, d), true, k); T.def._unit.sets = [null, null, null];
      assert.deepEqual([...diff(a, await s.fetch(api, b, i - 1)), ...diff(z, await s.fetch(api, b, i + 1))], [], k);
    }
    for (const n of [17, C.COUNT.steps]) { api.send(obj.motion.slots.store(0, 5, ctx, motion(n))); assert.equal(await obj.motion.slots.stored(api, 0, 5, motion(n)), true, `${n} steps`); }
    const body = [...M.motion(0, 5, motion(16)).slice(0, 6), 751 & 127, 751 >> 7, 0, ...C.pack(new Uint8Array(751 * 16)), 0xf7];
    assert.notDeepEqual(answer(body), [C.FN.ok], '751 steps are refused');
  });

  test('our own starting sounds and settings go in unchanged', async () => {
    for (const [k, d] of [['program', P.initProgram()], ['kit', P.initKit()]]) { api.send(obj[k].sendAll.build(d, ctx)); g.setObjectData(k, d); assert.deepEqual(settled(k), [], k); }
    const G = P.initGlobal(); assert.deepEqual(answer(M.global(0, G)), [C.FN.ok]); assert.deepEqual(diff(G, read.global()), []);
  });

  test('Memory Protect: stores are refused, the edit buffer is not', () => {
    x.write(0x0c1621f8, x.read(0x0c1621f8, 1) | 0x80, 1);
    const one = new Uint8Array(16 * 16 + 2); one[0] = 16;
    for (const m of [M.program(0, 3, P.initProgram()), M.kit(0, 3, P.initKit()), M.motion(0, 3, one), M.template(0, 1, new Uint8Array(64 * 128)), M.global(0, P.initGlobal())]) assert.deepEqual(answer(m), [C.FN.error], m[4].toString(16));
    assert.deepEqual(answer(M.edit(0, P.initProgram())), [C.FN.ok]);
  });
});
