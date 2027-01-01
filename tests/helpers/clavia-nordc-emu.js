// The Nord C1 and C2 editors against the units' own programs (tools/clavia/organ-emu.mjs). Skipped without the tool or the images.
// clavia-nordc1-emu.test.js and clavia-nordc2-emu.test.js run one unit each, side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import c1 from '../../js/devices/defs/clavia-nordc1.js';
import c2 from '../../js/devices/defs/clavia-nordc2.js';
import * as D from '../../js/devices/defs/clavia-nordc-data.js';
import { readParam, writeParam, paramRange } from '../../js/core/model/memmap.js';

const lab = await import('../../tools/clavia/organ-emu.mjs').catch(() => null);
const rng = (s) => () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >>> 8) / 0x800000;
const hex = (d) => Buffer.from(d).toString('hex');

const UNITS = { C1: ['1', c1, D.F1, D.DATA1], C2: ['2', c2, D.F2, D.DATA2] };
export function check(t) {
  const [n, def, F, data] = UNITS[t];
  const skip = !lab?.ready(t) && 'needs tools/clavia and the image', P = def.objects[0], ctx = { channel: 0, data: {} };
  const flat = (out) => (Array.isArray(out[0]) ? out : [out]).flatMap((m) => Array.from(m));
  let o, base;
  const fresh = () => { if (!o) { o = lab.organ(t); base = lab.unprotect(o).save(); } else o.load(base); return o; };
  const ask = (bytes, quiet = 2e6, max = 3e7) => o.midi(Array.from(bytes), quiet * o.b.perClock, max * o.b.perClock), edit = () => { let r = ask(P.request()); for (let i = 0; i < 20 && !r.length; i++) r = ask(i % 5 === 4 ? P.request() : [], 1e7, 2e7); assert.ok(P.match(r), `no program: ${r.length}`); return P.decode(r); };
  const any = (r, organ) => { const d = data.init('Test'); for (const p of P.params) { const g = paramRange(p); writeParam(d, p, p.options ? p.options[Math.floor(r() * p.options.length)][0] : g.min + Math.floor(r() * (g.max - g.min + 1))); } D.set(d, F.organ, organ); return d; };
  const apart = (a, b) => Object.values(F).filter((f) => D.get(a, f) !== D.get(b, f)).map((f) => `${f.id} ${D.get(a, f)} ${D.get(b, f)}`);
  const MODELS = P.params.find((p) => p.key === 'organ').options.length;

  test(`${t}: programs sent to the edit buffer come back the same`, { skip }, () => {
    fresh(); const r = rng(11);
    for (let i = 0; i < 12; i++) { const d = any(r, i % MODELS); ask(P.sendAll.build(d), 1e6, 2e7); const u = edit(); assert.deepEqual(apart(d, u), []); assert.equal(hex(u), hex(d)); }
  });

  test(`${t}: every control sends what makes the unit's program the same as the editor's`, { skip }, () => {
    const r = rng(5), seen = new Set(); let sent = 0;
    for (let m = 0; m < MODELS; m++) for (let k = 0; k < 6; k++) {
      fresh(); let d = any(r, m); if (F.synth) D.set(d, F.synth, k & 1); for (const f of Object.values(F)) if (/^sel/.test(f.id)) D.set(d, f, k % (f.max + 1)); ask(P.sendAll.build(d), 1e6, 2e7);
      for (const p of P.params) {
        if (p.key === 'organ' || /^sel/.test(p.key) || p.key === 'synth' || p.dynamic?.(d).hidden || !D.ccOf(F, d, p.id)) continue;
        const g = paramRange(p), v = p.options ? p.options[Math.floor(r() * p.options.length)][0] : g.min + Math.floor(r() * (g.max - g.min + 1));
        writeParam(d, p, v); const out = flat(P.sendParam(p, readParam(d, p), d, ctx)); assert.ok(out.length <= 6 && out[0] >> 4 === 11, p.key); o.b.midiIn.push(...out); o.run(6e5 * o.b.perClock); seen.add(p.key); sent++;
      }
      assert.deepEqual(apart(d, edit()), [], `model ${m} pass ${k}`);
    }
    const never = Object.values(F).filter((f) => f.cc != null && !seen.has(f.id) && f.id !== 'organ' && f.id !== 'synth' && !/^sel/.test(f.id)).map((f) => f.id);
    assert.deepEqual(never, []);
    assert.ok(sent > 500, String(sent));
  });

  test(`${t}: the chosen organ, the presets and the bass follow their controllers`, { skip }, () => {
    fresh(); let d = any(rng(8), 0); ask(P.sendAll.build(d), 1e6, 2e7);
    for (let m = MODELS - 1; m >= 0; m--) for (const id of ['organ', 'selBU', 'selBL', 'selVU', 'selVL', 'selFU', 'selFL', 'selP', 'synth']) {
      const p = P.params.find((x) => x.key === id); if (!p) continue;
      for (const [v] of id === 'organ' ? [[m]] : p.options) { if (id !== 'organ' && !D.ccOf(F, d, id)) continue; D.set(d, F[id], v); ask(flat(P.sendParam(p, v, d, ctx)), 2e6); assert.deepEqual(apart(d, edit()), [], `${id} ${v}`); }
    }
  });

  test(`${t}: controllers of the panel arrive in the page as the unit takes them`, { skip }, () => {
    const r = rng(21);
    for (let m = 0; m < MODELS; m++) {
      fresh(); let d = any(r, m); ask(P.sendAll.build(d), 1e6, 2e7);
      for (const [ch, l] of [[0, [16, 17, 18, 19, 20, 21, 22, 23, 24, 27, 28, 75, 76, 77, 78, 80, 81, 82, 84, 85, 87, 95, 96, 97, 102, 103, 104, 105, 106, 109, 111, 112, 113, 114, 115, 116, 117]], [1, [3, 16, 17, 18, 19, 20, 21, 22, 23, 24, 85]], [2, [16, 17, 18, 19]]]) for (const cc of l) { const b = [0xb0 | ch, cc, Math.floor(r() * 128)]; ask(b, 6e5); d = P.receive(b, d, ctx) ?? d; }
      assert.deepEqual(apart(d, edit()), [], `model ${m}`);
    }
  });

  test(`${t}: storing, reading and playing; a place that was never stored gives no answer`, { skip }, () => {
    fresh(); const r = rng(3), S = P.slots, l = [0, 5, 64, 125].map((n, i) => [n, data.withName(any(r, i % MODELS), `Mine ${n}`)]);
    const step = def.fullDump, read = (n) => ask(step[n + 1].bytes(), 5e6, 1e8);
    for (const [n, d] of l) o.b.midiIn.push(...S.store(0, n, ctx, d)); o.run(3e8 * o.b.perClock);
    for (const [n, d] of l) { const m = read(n); assert.ok(step[n + 1].accept(m), `place ${n}`); assert.deepEqual(m, Array.from(S.store(0, n, ctx, d))); assert.equal(hex(P.fromSyx([m])), hex(d)); assert.equal(def.describe(m), `Nord ${t} program ${n + 1}`); }
    assert.equal(read(7).length, 0);
    for (const [n, d] of l) { ask(flat(S.recall(0, n, ctx)), 2e6); o.run(6e7 * o.b.perClock); assert.equal(lab.digits(o).replace('.', '').trim(), String(n + 1)); assert.equal(hex(edit()), hex(d)); }
    // a whole program sent to the edit buffer, with a stored one chosen, changes no stored program (sendAll.memory: false)
    const other = data.withName(any(r, 1), 'Not stored'); ask(P.sendAll.build(other), 1e6, 2e7); o.run(6e7 * o.b.perClock); assert.equal(hex(edit()), hex(other));
    for (const [n, d] of l) assert.deepEqual(read(n), Array.from(S.store(0, n, ctx, d)), `place ${n} after a send to the edit buffer`);
    assert.equal(read(7).length, 0);
  });

  test(`${t}: the version, and nothing else is ever sent from the service class`, { skip }, () => {
    fresh(); const m = ask(def.requests[0].bytes(), 3e6); assert.equal(def.describe(m), `Nord ${t} OS ${n === '1' ? '1.12' : '2.00'}`);
  });
}
