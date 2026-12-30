// The Hammond XK-4, XK-7 and SK PRO / SKX PRO editors against the units' own programs: their message handlers run in an emulator
// (tools/hammond/arm_messages.py) and the bytes in their memory are compared. Skipped without the programs or without unicorn.
// Every value at both ends takes about 2 minutes for a unit: EMU_LONG=1; without that every seventh value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import xk4 from '../js/devices/defs/hammond-xk4.js';
import xk7 from '../js/devices/defs/hammond-xk7.js';
import skpro from '../js/devices/defs/hammond-skpro.js';
import { bytes } from '../js/devices/defs/hammond-arm-sets.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const LONG = !!process.env.EMU_LONG, STEP = LONG ? 1 : 7, u8 = (x) => Uint8Array.from(x);
const valuesOf = (p) => { if (p.options) return p.options.map(([v]) => v); const r = paramRange(p); return [r.min, r.max]; };

/** The program of a unit behind a line server, or null when it is not here. */
async function start(name) {
  const py = spawn(process.platform === 'win32' ? 'python' : 'python3', ['tools/hammond/arm_messages.py', name], { stdio: ['pipe', 'pipe', 'ignore'] });
  py.on('error', () => {}); py.stdin.on('error', () => {});
  const lines = readline.createInterface({ input: py.stdout })[Symbol.asyncIterator]();
  const first = await lines.next().catch(() => ({ done: true }));
  if (first.done) return null;
  const ask = async (q) => { py.stdin.write(`${JSON.stringify(q)}\n`); const { value } = await lines.next(), r = JSON.parse(value); assert.ok(!r.err, r.err); return r; };
  return {
    send: async (out, w) => { const acks = [], writes = []; for (const m of !out ? [] : Array.isArray(out) ? out : [out]) { const r = await ask({ m: [...m], ...(w ? { w: 1 } : {}) }); acks.push(...r.acks); writes.push(...(r.w ?? [])); } return w ? writes : acks; },
    read: async (kind) => u8(Buffer.from((await ask({ read: kind === 10 ? '0A' : `0${kind}` })).d, 'hex')),
    cells: async (list) => (await ask({ cells: list.map((m) => Buffer.from(m).toString('hex')) })).c,
    stop: () => py.kill(),
  };
}
// a user set that was never stored becomes F1 (3): no sets are stored here. The oscillator types Duo, Unison and FM have steps of their own
const EMPTY = new Set(['14.5', '14.6', '14.7', '14.8', '14.9', '14.10', '22.2']), STEPS = new Set(['27.17', '27.18']);

for (const [name, def, program] of [['XK-4', xk4, 'xk-4'], ['XK-7', xk7, 'xk-7'], ['SK PRO', skpro, 'skpro'], ['SKX PRO', skpro, 'skxpro']]) {
  test(`${name}: its own program takes every packet and every value as this editor shows them`, async (t) => {
    const unit = await start(program);
    if (!unit) { t.skip(`no ${name} program here`); return; }
    try {
      const { M, PAGES, stateOf, buildNow, initSettings } = def._test, ctx = { deviceId: 16, data: {}, loaded: new Set(['settings']) }, known = new Map();
      for (const p of def.objects.flatMap((o) => (o.key.startsWith('custom') ? [] : o.params.map((q) => [o, q])))) { const [o, q] = p, from = PAGES.find((x) => x.key === o.key)?.from ?? 0; for (let i = 0; i < (q.size || 1); i++) known.set(`${o.key === 'settings' ? 10 : 7}:${from + q.offset + i}`, q.id); }
      for (const [kind, d] of [[7, buildNow('Test')], [8, null], [10, initSettings()]]) {
        const out = M.dump(16, kind, d ?? new Uint8Array(64 * M.count(kind))); if (kind === 8 && name === 'XK-7') { out.length = 0; const n = buildNow('Key A'); const both = new Uint8Array(64 * M.count(8)); both.set(n.subarray(0, 344)); both.set(n.subarray(0, 344), 344); out.push(...M.dump(16, 8, both)); } else if (kind === 8) { out.length = 0; out.push(...M.dump(16, 8, buildNow('Manual'))); }
        assert.deepEqual((await unit.send(out)).map((a) => a.slice(0, 3)), out.map((_m, n) => [kind, 0, n]), `dump ${kind}: every packet is taken`);
        if (!d) continue;
        const got = await unit.read(kind);
        for (let i = 0; i < Math.min(d.length, got.length); i++) if (d[i] !== got[i]) assert.ok(!known.has(`${kind}:${i}`) || EMPTY.has(known.get(`${kind}:${i}`)), `dump ${kind}, byte ${i}: ${d[i]} -> ${got[i]}`);
      }
      let n = 0;
      for (const o of def.objects.filter((x) => !x.key.startsWith('custom'))) {
        const kind = o.key === 'settings' ? 10 : 7, from = kind === 10 ? 0 : PAGES.find((p) => p.key === o.key).from;
        for (const [k, p] of o.params.entries()) {
          if (p.readOnly || (k % STEP && !p.relayout)) continue;
          if (p.type !== undefined) { const ty = o.params.find((x) => x.relayout && x.offset === p.typeOf); await unit.send(o.sendParam(ty, p.type, (await unit.read(kind)).slice(from, from + o.size), ctx)); }
          const all = valuesOf(p);
          for (const v of [all[0], all.at(-1), all[0]]) {
            const m = await unit.read(kind), d = m.slice(from, from + o.size); if (kind === 7) stateOf(ctx).now = u8(m); ctx.data.settings = kind === 10 ? d : await unit.read(10);
            writeParam(d, p, v); await unit.send(o.sendParam(p, v, d, ctx)); n++;
            const got = (await unit.read(kind)).slice(from, from + o.size), is = readParam(got, p);
            assert.ok(is === v || (EMPTY.has(p.id) && v < 3 && is === 3) || (STEPS.has(p.id) && is < v && v - is < 20), `${o.key} ${p.key} ${p.label}: ${v} arrived as ${is}`);
            got.forEach((x, i) => { if (x !== d[i] && (i < p.offset || i >= p.offset + (p.size || 1))) assert.ok(p.relayout || /^(27\.16|2\.1)$/.test(p.id) || def._test.brings.has(p.id), `${o.key} ${p.key} ${v} also changes byte ${i}`); });
          }
        }
      }
      assert.ok(n > (LONG ? 1000 : 150));
      // the custom sets are taken but never sent: the value arrives in the memory of the unit
      for (const o of def.objects.filter((x) => x.key.startsWith('custom') && !x.panel)) for (const [k, p] of o.params.entries()) {
        if (k % STEP) continue;
        const all = valuesOf(p), seen = [];
        for (const v of [all[0], all.at(-1)]) { const w = await unit.send(o.sendParam(p, v, o.init(), ctx), true); if (w.length) seen.push(w.some(([, size, x]) => x === ((v + 2 ** (8 * size)) % 2 ** (8 * size)))); }
        assert.ok(seen.includes(true), `${o.key} ${p.key} ${p.label} ${p.address.join('.')}`);
      }
      // the grids: a value of a cell is written at a place of its own, as it was sent, and nothing else of the set changes (long form: every cell)
      const places = new Set(); let cells = 0;
      for (const s of def._test.big.sets) for (const t of s.tables) for (const v of [t.kind.max, 0]) {
        const list = []; for (let r = 0; r < t.rows.length; r++) for (let c = 0; c < t.cols.length; c++) if (!t.skip?.(r, c) && (LONG || (r * t.cols.length + c) % 61 === 0 || (r === t.rows.length - 1 && c === t.cols.length - 1))) list.push(t.address(r, c));
        for (let i = 0; i < list.length; i += 512) {
          const part = list.slice(i, i + 512), got = await unit.cells(part.map((a) => M.set(16, a[0], a[1], a[2], ...a.slice(3), ...bytes(v, t.kind))));
          got.forEach((w, k) => {
            const to = new Set(w.map(([a]) => a)); assert.equal(to.size, 1, `${s.key} ${t.name} ${part[k].join('.')}: written to ${to.size} places`);
            assert.deepEqual(w.at(-1).slice(1), [t.kind.two ? 2 : 1, v], `${s.key} ${t.name} ${part[k].join('.')}`);
            if (v) { assert.ok(!places.has(w[0][0]), `${s.key} ${t.name}: a place twice`); places.add(w[0][0]); cells++; } else assert.ok(places.has(w[0][0]));
          });
        }
      }
      assert.equal(places.size, cells); assert.ok(cells > 50); if (LONG) t.diagnostic(`${cells} cells`);
      for (const s of def._test.big.sets) for (const q of s.singles ?? []) for (const v of [1, 0]) { const [w] = await unit.cells([M.set(16, ...q.address.slice(0, 3), ...q.address.slice(3), v)]); assert.equal(w[0][2], v, q.name); }
      for (const o of def.objects.filter((x) => x.key.startsWith('custom') && x.nameField)) { const d = o.init(); o.nameField.set(d, 'Sixteen letters!'); const [w] = await unit.cells([].concat(o.nameField.send(d, ctx))); assert.ok(String.fromCharCode(...w.map((x) => x[2])).includes('Sixteen letters!'), o.key); }
      clearTimeout(stateOf(ctx).after);
    } finally { unit.stop(); }
  });
}
