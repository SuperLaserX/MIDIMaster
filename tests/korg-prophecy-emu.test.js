// Korg Prophecy: the editor's messages against the unit's own program (OS 2.0) in an interpreter for its processor. Skips without
// the program (it stays on this computer).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import * as C from '../js/devices/defs/korg-prophecy-codec.js';
import * as P from '../js/devices/defs/korg-prophecy-params.js';
import { formatParam } from '../js/core/model/memmap.js';

const TOOL = 'tools/korg/pro/editor.mjs', WORK = 're/korg/prophecy/work/';
const opt = { skip: ![TOOL, `${WORK}v20-ic12.bin`, `${WORK}ready.st`, `${WORK}ed.st`].every((f) => fs.existsSync(f)) };
const { M } = C;

describe('Prophecy OS 2.0', opt, async () => {
  if (opt.skip) return;
  const { unitOf, pick, rng, diff, BANK_A, PATS, GLOBAL, GLOB } = await import(`../${TOOL}`);
  const rnd = rng(11), T = unitOf('ed'), { g, api, ctx, obj, wait, mem, read } = T;
  /** Until the unit holds what the page shows; the differences left after 600 ms. */
  const settle = (k, t = T) => { let x; for (let i = 0; i < 120; i++) { x = diff(t.g.objectData[k], t.read[k]()); if (!x.length) break; t.wait(5); } return x; };
  const sweep = (k, t = T, skip = []) => { let n = 0; for (const p of obj[k].params) { if (p.key === P.SET_KEY || p.key === 'channel' || skip.includes(p.group)) continue; const v = pick(p, t.g.objectData[k], t.ctx, rnd); if (v === null || !t.change(k, p, v)) continue; n++; assert.deepEqual(settle(k, t), [], `${k} ${p.key} ${p.group} ${p.label} = ${v}`); } return n; };
  const battery = () => mem(0x20000, 0x20000);
  const protect = (v) => { for (const a of [GLOBAL, GLOB]) T.x.wr((a + 163) & 0xfffff, v); };

  test('reads: the pages show what the unit holds', async () => { for (const k of ['global', 'program', 'pattern']) { await T.load(k); assert.deepEqual(diff(g.objectData[k], read[k]()), [], k); } });

  test('another maker, model or channel in the header is ignored', async () => {
    await T.load('program'); const d = Uint8Array.from(T.read.program()); d[0] = d[0] === 65 ? 66 : 65;
    await ignoresOthers({ write: M.edit(0, d), request: M.editReq(0), send: (m) => { T.inbox.length = 0; T.feed(m); T.wait(300); return T.inbox.splice(0); } });
  });

  test('every program setting with every oscillator set, the whole program compared after each change', () => {
    let n = 0;
    for (let set = 0; set < 12; set++) { T.change('program', obj.program.params.find((p) => p.key === P.SET_KEY), (set + 5) % 12); assert.deepEqual(settle('program'), [], `set ${set}`); n += sweep('program'); }
    assert.ok(n > 5000, String(n));
  });

  test('in play mode too; a knob moves its parameters there, and the page reads them', async () => {
    const R = unitOf('ready'); await R.load('global'); await R.load('program');
    assert.ok(sweep('program', R, ['Knob Positions']) > 400);
    const p = (key) => obj.program.params.find((x) => x.key === key);
    for (const [key, v] of [['pe0On', 1], ['pe1On', 0], ['pe2On', 0], ['pe3On', 0], ['pe0k2To', 28], ['pe0k2L', 0], ['pe0k2R', 100], ['pe0k2C', 0], ['v35_3', 10]]) R.change('program', p(key), v);
    settle('program', R); R.change('program', p('knob2'), 0); R.wait(300); R.g.setObjectData('program', R.read.program());
    await new Promise((r) => { setTimeout(r, 400); }); // the whole program goes out, which the knobs' new assignment needs
    R.change('program', p('knob2'), 127); R.wait(300);
    assert.equal(R.read.program()[P.PROGRAM.find((x) => x.key === 'v35_3').offset], 99);
    clearTimeout(R.def._unit.timers.edit);
    Object.assign(T.def._unit, { api, ready: 'emu:0' });
  });

  test('every global setting and every pattern', async () => {
    assert.ok(sweep('global') > 550);
    for (let s = 0; s < 10; s++) {
      g.setObjectData('pattern', await obj.pattern.slots.fetch(api, 0, s));
      const all = mem(PATS, 1280); sweep('pattern');
      assert.deepEqual([...mem(PATS, 1280)].flatMap((v, i) => (v !== all[i] && i >> 7 !== s ? [i] : [])), [], `${s}: another pattern changed`);
    }
  });

  test('stores: one place changes, with Memory Protect on before', async () => {
    api.send(obj.global.sendAll.build(P.initGlobal(), ctx)); wait(100);
    protect(3); await obj.global.fetch(api);
    for (const [b, i] of [[0, 0], [1, 63], [1, 0], [0, 63], [0, 17]]) {
      const d = P.initProgram(`TEST ${b}${i}`), before = battery(), at = BANK_A - 0x20000 + 535 * (64 * b + i);
      if (b === 1 && i === 0) { protect(1); await obj.global.fetch(api); }
      api.send(obj.program.slots.store(b, i, ctx, d));
      assert.ok(await obj.program.slots.stored(api, b, i, d), `${b} ${i} ${T.x.text()} ${T.log.slice(-4).map((m) => m.slice(0, 9))}`);
      const now = battery(), other = [...now].flatMap((v, n) => (v !== before[n] && (n < at || n >= at + 535) ? [n + 0x20000] : []));
      assert.deepEqual(diff(now.slice(at, at + 535), d), []);
      assert.ok(other.every((n) => n < BANK_A || n >= GLOBAL), `other programs: ${other.slice(0, 9)}`);
      assert.ok(other.every((n) => n < PATS || n >= PATS + 1280), 'patterns');
    }
    protect(3); await obj.global.fetch(api);
    const d = P.initPattern(8); api.send(obj.pattern.slots.store(0, 8, ctx, d)); assert.ok(await obj.pattern.slots.stored(api, 0, 8, d));
    protect(1); T.def._unit.global[163] = 0;
    const e = P.initProgram('LOST'); api.send(obj.program.slots.store(0, 5, ctx, e)); assert.equal(await obj.program.slots.stored(api, 0, 5, e), false, 'a store the unit ignores is seen');
    protect(0);
  });

  test('opening programs in play mode: the unit plays what the page shows', async () => {
    const R = unitOf('ready');
    for (const [b, i] of [[1, 5], [0, 40], [1, 63]]) {
      const d = await R.obj.program.slots.fetch(R.api, b, i); R.wait(300);
      assert.deepEqual(diff(d, R.read.program()), [], 'edit buffer');
      assert.ok(R.x.text().startsWith(`${'AB'[b]}${String(i).padStart(2, '0')}`), R.x.text());
    }
    Object.assign(T.def._unit, { api, ready: 'emu:0' });
  });

  test('the panel is followed: a value turned on the unit reaches the page', async () => {
    await T.load('global'); assert.equal(g.objectData.global[178] & 1, 1);
    const U = unitOf('eg'); await U.load('program');
    for (let i = 0; i < 2; i++) { U.x.key(14); U.wait(200); } U.g.setObjectData('program', U.read.program()); U.log.length = 0; for (const k of [13, 13, 12, 12, 12]) { U.x.key(k); U.wait(200); }
    const page = U.log.reduce((x, raw) => U.obj.program.receive(raw, x) ?? x, U.g.objectData.program);
    assert.ok(U.log.length > 2 && diff(page, U.g.objectData.program).length > 0, `something changed: ${U.x.text()}`); assert.deepEqual(diff(page, U.read.program()), []);
    clearTimeout(U.def._unit.timers.edit); Object.assign(T.def._unit, { api, ready: 'emu:0' });
  });

  test('complete dump, and written back', async () => {
    const got = [];
    for (const s of T.def.fullDump) got.push((await g.client.request(s.bytes(ctx), { timeout: s.timeout, match: (_m, raw) => s.accept(raw) })).raw);
    const before = battery(), blank = C.parse(got[2]).programs.map((x) => P.initProgram(`BLANK ${x.n}`));
    for (const m of [M.bank(0, 0, blank), got[2], got[3], got[1], got[0]]) { const wait_ = T.def.awaitOnSend(m); const r = await g.client.request(m, { timeout: wait_.timeout, match: (_m, raw) => wait_.answer(raw) }); assert.ok(wait_.ok(r.raw)); }
    wait(200);
    const at = BANK_A - 0x20000; assert.deepEqual(diff(battery().slice(at, PATS + 1280 - 0x20000), before.slice(at, PATS + 1280 - 0x20000)), []);
  });

  test('texts of the display: a sample of every kind', () => {
    const file = `${WORK}sweep-main.json`; if (!fs.existsSync(file)) return;
    const of = new Map(P.PROGRAM.filter((p) => p.no).map((p) => [p.no, p])), norm = (s) => s.toLowerCase().replace(/\[|\]|\s|hz/g, '');
    let n = 0;
    for (const r of JSON.parse(fs.readFileSync(file))) {
      const p = r.g === 1 && of.get(r.n); if (!p || [P.SET_NO, 0xb0, 0xbe].includes(r.n)) continue;
      for (const [v, t] of r.t) { const x = norm(formatParam(p, v)), y = norm(t); n++; assert.ok([x, x.replace(/^([+-])(\d)(?=$|\.)/, '$10$2'), x.replace(/k$/, '')].some((s) => y.includes(s)), `${p.group} ${p.label} ${v}: ${x} | ${t}`); }
    }
    assert.ok(n > 20000, String(n));
  });
});
