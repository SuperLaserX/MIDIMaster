// The editor against the units' own OSes (Nord Lead 2.70, Nord Lead 2 1.04, Nord Lead 2X), run in the MC68331 board
// emulator (tools/clavia/lab.mjs). Skips without the ROM images.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const LAB = new URL('../tools/clavia/lab.mjs', import.meta.url);
const lab = fs.existsSync(LAB) ? await import(LAB) : null;
const skip = !lab?.haveRoms() && 'needs tools/clavia and the ROM images';
const { storedForm, simulator, PATCH, KIT, CC_BYTE } = await import('../js/devices/defs/clavia-nordlead-common.js');
const { readParam, writeParam, paramRange } = await import('../js/core/model/memmap.js');

const FILES = { nl1: 'clavia-nordlead1', nl2: 'clavia-nordlead2', nl2x: 'clavia-nordlead2x' };
const split = (o) => { const out = []; let m = null; for (const b of o) { if (b === 0xf0) m = []; m?.push(b); if (b === 0xf7 && m) { out.push(m); m = null; } } return out; };
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

for (const [key, file] of Object.entries(FILES)) {
  test(`${file}: the unit's OS and the editor agree`, { skip }, async () => {
    const def = (await import(`../js/devices/defs/${file}.js`)).default;
    const { M } = def._test;
    const obj = (k) => def.objects.find((o) => o.key === k);
    const l = await lab.Lab.open(key);
    const sim = simulator(M);
    const ctx = { deviceId: 15, channel: 0, data: {}, loaded: new Set() };
    const os = (m) => split(l.ask(Array.from(m)));
    const errors = [];
    const api = {
      ctx, toast: (t) => errors.push(t), send: (out) => { for (const m of Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) os(m); },
      request: async (b, match, decode) => { const r = os(b).find(match); if (!r) throw new Error(`no reply to ${b.slice(0, 7)}`); return decode(r); },
    };
    await def.connectTasks[0].run(api);
    const random = (o) => { const d = o.init(); for (const p of o.params) { if (p.readOnly) continue; const { min, max } = paramRange(p); let v; do v = min + rnd(max - min + 1); while (p.options && !p.options.some(([x]) => x === v)); if (![264, 265, 266, 267, 328, 329, 330, 331, 332, 333, 334, 335].includes(p.offset) || o.key !== 'performance') writeParam(d, p, v); } return d; };
    const both = (m, what) => { const a = os(m), b = sim.handle(Array.from(m)) || []; assert.deepEqual(a, b, what || m.slice(0, 8).join(' ')); return a; };

    // a performance edit buffer: every setting the editor writes comes back; the unit's own stay
    const P = obj('performance');
    const p1 = random(P);
    const now = os(P.request(ctx))[0];
    sim.state.perf = P.decode(now).slice();
    both(P.sendAll.build(p1, ctx)); both(P.request(ctx), 'performance edit buffer');
    ctx.data.performance = P.decode(os(P.request(ctx))[0]); ctx.loaded.add('performance');
    for (const p of P.params) if (!p.readOnly) assert.equal(readParam(ctx.data.performance, p), readParam(p1, p), p.key);

    // programs in all four slots: whole, then every parameter as the editor sends it
    const O = obj('program');
    for (let s = 0; s < 4; s++) {
      def._test.unit.slot = s;
      const d = random(O);
      both(O.sendAll.build(d, ctx)); both(O.request(ctx), `slot ${s}`);
      let controllers = 0;
      for (const p of O.params) {
        const { min, max } = paramRange(p);
        writeParam(d, p, s % 2 ? max : min + rnd(max - min + 1));
        const m = O.sendParam(p, readParam(d, p), d, ctx);
        if (m.length === 3) controllers++;
        both(m);
      }
      assert.ok(controllers >= 30);
      assert.deepEqual(O.decode(os(O.request(ctx))[0], ctx), d, `slot ${s} after every live edit`);
      both(O.request(ctx));
    }
    // controllers at their full range: the OS and demo mode clamp alike
    for (const cc of [...Object.keys(CC_BYTE).map(Number), ...(M.gen === 2 ? [80] : [])]) both([0xb1, cc, 127]);
    def._test.unit.slot = 1; both(O.request(ctx), 'clamped controllers');
    def._test.unit.slot = 0;

    // memory: stores and reads of the editor, the slots put back
    const before = os(P.request(ctx))[0];
    const banks = M.card ? [0, 2] : [0, 3];
    for (const b of banks) {
      const d = random(O);
      const untouched = await O.slots.fetch(api, b ? 0 : 1, 21);
      api.send(O.slots.store(b, 21, ctx, d)); await new Promise((r) => setTimeout(r, 20));
      assert.deepEqual(errors, []);
      assert.deepEqual(await O.slots.fetch(api, b, 21), storedForm(M, d));
      assert.deepEqual(await O.slots.fetch(api, b ? 0 : 1, 21), untouched, 'no other bank');
    }
    const K = obj('kit');
    const kd = random(K);
    api.send(K.slots.store(1, 7, ctx, kd)); await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(errors, []);
    assert.deepEqual(await K.slots.fetch(api, 1, 7), storedForm(M, kd));
    api.send(P.slots.store(0, 33, ctx, p1));
    const kept = await P.slots.fetch(api, 0, 33);
    assert.deepEqual(kept.slice(0, 4 * PATCH), storedForm(M, p1, 4).slice(0, 4 * PATCH));
    for (const p of P.params) if (p.offset >= 264 && !p.readOnly) assert.equal(readParam(kept, p), readParam(p1, p), `stored ${p.key}`);
    assert.deepEqual(os(P.request(ctx))[0], before, 'the edit buffers are as they were');

    // Play into slot A by program change; a live kit
    const sel = readParam(P.decode(os(P.request(ctx))[0]), P.params.find((x) => x.key === 'selected'));
    def._test.unit.slot = sel; // the unit sends kits only while a kit slot is selected
    os([0xb0 | sel, 32, 1]); os([0xc0 | sel, 106]);
    assert.deepEqual(await K.fetch(api), storedForm(M, kd));
    const p = K.params.find((x) => x.key === 'cutoffK6'); writeParam(kd, p, 12);
    api.send(K.sendParam(p, 12, kd, ctx));
    assert.deepEqual(await K.fetch(api), kd);
    // edited kits survive a kit read and, on the Nord Lead and Nord Lead 2, a store
    await K.slots.fetch(api, 0, 2);
    if (M.card) { api.send(O.slots.store(0, 5, ctx, random(O))); await new Promise((r) => setTimeout(r, 40)); assert.deepEqual(errors, []); }
    assert.deepEqual(await K.fetch(api), kd);
    def._test.unit.slot = 0;
    assert.equal(kd.length, KIT);

    // no card: the store says so
    if (M.card) {
      const dry = await lab.Lab.open(key, { card: false });
      const said = [];
      const c2 = { deviceId: 15, data: {}, loaded: new Set() };
      const a2 = { ctx: c2, toast: (t) => said.push(t), send: (o) => { for (const m of Array.isArray(o[0]) ? o : [o]) dry.ask(Array.from(m)); }, request: async (b, match, decode) => { const r = split(dry.ask(Array.from(b))).find(match); if (!r) throw new Error('no reply'); return decode(r); } };
      await def.connectTasks[0].run(a2);
      a2.send(O.slots.store(1, 5, c2, random(O))); await new Promise((r) => setTimeout(r, 20));
      assert.match(said.join(), /card/);
    }
  });
}
