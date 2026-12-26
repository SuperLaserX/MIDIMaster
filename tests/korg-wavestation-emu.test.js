// Korg Wavestation, A/D and SR: the editor's messages against the units' own programs (OS EX 3.19, A/D 1.25, SR 1.15) in an
// interpreter for their processor. Skips without the programs (they stay on this computer). One model alone: KORG_WS=ws, ad or sr.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import * as C from '../js/devices/defs/korg-ws-codec.js';
import * as P from '../js/devices/defs/korg-ws-params.js';
import * as Q from '../js/devices/defs/korg-ws-seq.js';
import { writeShown } from '../js/core/model/memmap.js';

const TOOL = 'tools/korg/ws/editor.mjs';
const IMAGE = { ws: 'ex319', ad: 'ad125', sr: 'sr_a' };
const same = (got, want, what) => { const d = Array.from(want).flatMap((v, i) => (got[i] === v ? [] : [`${i}: ${got[i]} not ${v}`])); assert.ok(got.length === want.length && !d.length, `${what}: ${d.length} bytes differ: ${d.slice(0, 12).join(', ')}`); };

for (const key of Object.keys(IMAGE).filter((k) => !process.env.KORG_WS || process.env.KORG_WS === k)) {
  const u = C.UNITS[key], opt = { skip: ![TOOL, `re/korg/ws/work/${IMAGE[key]}.bin`].every((f) => fs.existsSync(f)) };
  describe(u.name, opt, async () => {
    if (opt.skip) return;
    const { unitOf, pick, rng, findBuffer } = await import(`../${TOOL}`);
    const rnd = rng(7), T = await unitOf(key), { x, g, api, ctx, obj, wait } = T;
    const data = g.objectData;
    const buffer = (at, n) => Uint8Array.from({ length: n }, (_, i) => x.ram[at + 2 * i]);
    /** Every setting at a value of its list or range, as the page shows it. */
    const shake = (k, d) => { for (const p of obj[k].params) { const v = p.field === 'wave' ? P.FIRST_WAVE + rnd(484) : pick(p, d, ctx, rnd); if (v !== null) writeShown(d, p, v, ctx); } return d; };
    /** One change after the other, the unit's edit buffer compared after each. */
    function sweep(k, at, size, rounds) {
      let n = 0;
      for (let r = 0; r < rounds; r++) for (const p of obj[k].params) {
        const v = pick(p, data[k], ctx, rnd);
        if (v === null || (/Bank$/.test(p.key) && v === 3)) continue; // no card in this unit: it answers with the ROM bank
        T.change(k, p, v); n++;
        for (let ms = 0; ms < 6000 && buffer(at, size).some((b, i) => b !== data[k][i]); ms += 20) wait(20);
        same(buffer(at, size), data[k], `${k} ${p.key} = ${v}`);
      }
      return n;
    }

    test('another maker, model or channel in the header is ignored', async () => {
      const send = (m) => { T.inbox.length = 0; T.feed(m); wait(3500); return T.inbox.splice(0); }, request = C.M.req(0, C.FN.systemReq), d = Uint8Array.from(C.parse(send(request).find((m) => m[4] === C.FN.system)).data.slice(0, C.SIZE.system));
      const at = obj.global.params.find((p) => /tune/i.test(p.label)).offset; d[at] ^= 1; await ignoresOthers({ write: C.M.block(0, C.FN.system, d), request, send });
    });

    test('global settings: every change read back', async () => {
      await T.load('global');
      await obj.global.actions[0].run(api); wait(300);
      let n = 0;
      for (const p of obj.global.params) {
        const v = pick(p, data.global, ctx, rnd);
        if (['channel', 'parameters'].includes(p.key) || v === null || (p.key === 'inputMacro' && v < 0)) continue;
        if (!T.change('global', p, v)) continue;
        wait(300); n++; same(await obj.global.fetch(api), data.global, p.key);
      }
      assert.ok(n > 15);
    });

    test('performance: the whole one, then every setting', () => {
      const d = P.initPerf(); C.putText(d, 'QZ PERF'); g.setObjectData('perf', d);
      api.send(obj.perf.sendAll.build(d, ctx)); wait(4500);
      const at = findBuffer(x, 'QZ PERF').at(-1); same(buffer(at, d.length), d, 'whole');
      assert.ok(sweep('perf', at, d.length, 2) > 250);
    });

    test('patch: the whole one, then every setting with what the unit works out from it', () => {
      const d = C.derive(P.initPatch()); C.putText(d, 'QZ PATCH'); d[86] = 2; C.derive(d); wait(5000); g.setObjectData('patch', d);
      api.send(obj.patch.sendAll.build(d, ctx)); wait(4500);
      const at = findBuffer(x, 'QZ PATCH').at(-1); same(buffer(at, d.length), d, 'whole');
      assert.ok(sweep('patch', at, d.length, 2) > 250);
    });

    test('scales, map, multisets, stores: kept as sent, neighbours untouched', async () => {
      for (const k of ['scale', 'map']) { const d = shake(k, await T.load(k)); api.send(obj[k].sendAll.build(d, ctx)); wait(600); same(await obj[k].fetch(api), d, k); }
      const last = C.ramBanks(u).at(-1);
      const cases = [['setup', 0, 5, shake('setup', P.initSetup(u))], ['perf', last, 49, shake('perf', P.initPerf())], ['patch', last, 34, C.derive(shake('patch', P.initPatch()))]];
      if (u.sr) cases.push(['setup', 0, 31, shake('setup', P.initSetup(u))]);
      for (const [k, b, i, d] of cases) {
        const s = obj[k].slots, near = await s.fetch(api, b, i - 1);
        api.send(s.store(b, i, ctx, d));
        assert.ok(await s.stored(api, b, i, d), `${k} kept`);
        same(await s.fetch(api, b, i), d, `${k} read`); same(await s.fetch(api, b, i - 1), near, `${k} before it`);
      }
    });

    test('wave sequence: stored, every setting and step changed in the memory', async () => {
      const b = C.ramBanks(u).at(-1), s = obj.seq.slots;
      const d = Q.withSteps(Q.initSeq('QZ'), Array.from({ length: 6 }, (_, i) => ({ ...Q.NEW_STEP, wave: Q.ROM_WAVE | (32 + 90 * i), dur: 10 + i })));
      d[10] = 5;
      assert.ok(await s.stored(api, b, 6, d)); g.setObjectData('seq', await s.fetch(api, b, 6));
      const near = await s.fetch(api, b, 7); await s.fetch(api, b, 6);
      if (u.sr) { wait(7000); T.def._unit.quiet = 0; } // the unit's bar, on the emulator's clock
      for (const p of obj.seq.params) if (!(p.step >= 6)) T.change('seq', p, p.field === 'wave' ? P.FIRST_WAVE + rnd(484) : pick(p, data.seq, ctx, rnd));
      wait(600);
      same(await s.fetch(api, b, 6), data.seq, 'sequence'); same(await s.fetch(api, b, 7), near, 'the next one');
    });
  });
}
