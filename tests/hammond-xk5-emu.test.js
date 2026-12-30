// The Hammond XK-5 editor against the unit's own program 1.502: its message handlers run in an emulator (tools/hammond/xk5_messages.py) and
// the bytes in its memory are compared. Skipped without the program or without unicorn. EMU_LONG=1: every setting, else every seventh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import def from '../js/devices/defs/hammond-xk5.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const STEP = process.env.EMU_LONG ? 1 : 7, u8 = (x) => Uint8Array.from(x), MEMORY = 0x44a54, SIZE = 0x53a;
const valuesOf = (p) => { if (p.options) return p.options.map(([v]) => v); const r = paramRange(p); return [r.min, r.max]; };
const { M, PAGES, buildNow, stateOf, brings } = def._test, obj = (key) => def.objects.find((o) => o.key === key), hex = (i) => i.toString(16);
const placeOf = (key) => PAGES.find((p) => p.key === key)?.from ?? 0x30e, covers = (p, i) => i >= p.offset && i < p.offset + (p.size || 1);

async function start() {
  const py = spawn(process.platform === 'win32' ? 'python' : 'python3', ['tools/hammond/xk5_messages.py'], { stdio: ['pipe', 'pipe', 'ignore'] });
  py.on('error', () => {}); py.stdin.on('error', () => {});
  const lines = readline.createInterface({ input: py.stdout })[Symbol.asyncIterator](), first = await lines.next().catch(() => ({ done: true }));
  if (first.done) return null;
  const ask = async (q) => { py.stdin.write(`${JSON.stringify(q)}\n`); const r = JSON.parse((await lines.next()).value); assert.ok(!r.err, `${r.err}: ${JSON.stringify(q).slice(0, 200)}`); return r; };
  return {
    ask, stop: () => py.kill(),
    send: async (out, w) => { const got = []; for (const m of [].concat(out ?? [])) got.push(...((await ask({ m: [...m], ...(w ? { w } : {}) })).w ?? [])); return got; },
    read: async (at = 0, n = SIZE) => u8(Buffer.from((await ask({ read: [at, n] })).d, 'hex')),
  };
}

test('XK-5: its own program takes what plays and every value as this editor shows them', async (t) => {
  const unit = await start();
  if (!unit) { t.skip('no XK-5 program here'); return; }
  try {
    const ctx = { deviceId: 16, data: {}, loaded: new Set(['settings']) }, sent = buildNow('Test'), pages = ['patch', 'lower', 'settings'].map(obj), wrong = [];
    await unit.send(M.dump(16, 7, sent));
    (await unit.read()).forEach((v, i) => { if (v !== sent[i] && pages.some((o) => o.params.some((p) => covers(p, i - placeOf(o.key))))) wrong.push(`packet byte ${hex(i)}: ${sent[i]} -> ${v}`); });
    let n = 0;
    for (const o of pages) {
      const from = placeOf(o.key), cut = (m) => { const d = new Uint8Array(o.size); d.set(m.subarray(from, Math.min(from + o.size, SIZE))); return d; };
      const set = async (p, v) => { const m = await unit.read(), d = cut(m), padded = new Uint8Array(M.kinds[7].size); padded.set(m); stateOf(ctx).now = padded; writeParam(d, p, v); await unit.send(o.sendParam(p, v, d, ctx)); return d; };
      for (const [k, p] of o.params.entries()) {
        if (p.readOnly || (k % STEP && !p.relayout)) continue;
        if (p.type !== undefined) await set(o.params.find((x) => x.relayout && x.offset === p.typeOf), p.type);
        const all = valuesOf(p);
        for (const v of [all[0], all.at(-1), all[0]]) {
          const d = await set(p, v), now = cut(await unit.read()); n++;
          if (readParam(now, p) !== v) wrong.push(`${o.key} ${p.key} ${p.label}: ${v} -> ${readParam(now, p)}`);
          if (!p.relayout && !brings?.has?.(p.id)) now.forEach((x, i) => { if (x !== d[i] && !covers(p, i) && from + i < 0x512) wrong.push(`${o.key} ${p.key} ${p.label} ${v}: byte ${hex(from + i)} ${d[i]} -> ${x}`); });
        }
      }
    }
    assert.deepEqual(wrong.slice(0, 30), []); assert.ok(n > 100);
    for (const key of ['patch', 'lower']) { const o = obj(key), d = u8(o.init()); o.nameField.set(d, 'My Name'); await unit.send(o.nameField.send(d, ctx)); assert.equal(o.name((await unit.read()).slice(placeOf(key))), 'My Name'); }
    for (const o of def.objects.filter((x) => x.key.startsWith('custom'))) for (const [k, p] of o.params.entries()) {
      if (k % STEP) continue;
      const all = valuesOf(p);
      for (const v of [all[0], all.at(-1)]) { const w = await unit.send(o.sendParam(p, v, o.init(), ctx), 1); if (!w.some(([, size, x]) => x === ((v + 2 ** (8 * size)) % 2 ** (8 * size)))) wrong.push(`${o.key} ${p.key} ${p.label} ${v} not taken`); }
    }
    assert.deepEqual(wrong.slice(0, 30), []);
    clearTimeout(stateOf(ctx).after);
  } finally { unit.stop(); }
});

test('XK-5: the maker\'s own memory: names and limits fit, a program change brings the patch, Store reaches its place and nothing else', async (t) => {
  const unit = await start();
  if (!unit) { t.skip('no XK-5 program here'); return; }
  try {
    await unit.send(M.dump(16, 7, buildNow('Test'))); // settings as a unit that was started has them
    const raw = u8(Buffer.from((await unit.ask({ factory: 1 })).d, 'hex')), mem = new Uint8Array(M.kinds[2].size), wrong = []; mem.set(raw.subarray(0, mem.length));
    const patch = obj('patch'), lower = obj('lower'), stored = (o, i) => (o === patch ? mem.slice(0x20 + 0x9c * i, 0x20 + 0x9c * (i + 1)) : u8([...mem.slice(0x3d10 + 0x3e * i, 0x3d10 + 0x3e * (i + 1)), ...mem.slice(0x5548 + 0x20 * i, 0x5548 + 0x20 * (i + 1))]));
    const active = (d, p) => p.type === undefined || d[p.typeOf] === p.type;
    for (const o of [patch, lower]) for (let i = 0; i < 100; i++) {
      const d = stored(o, i); if (!/^[ -~]{1,10}$/.test(o.name(d))) wrong.push(`${o.key} ${i}: name`);
      for (const p of o.params) if (active(d, p)) { const v = readParam(d, p), r = p.options ? null : paramRange(p); if (!(p.options ? p.options.some(([x]) => x === v) : v >= r.min && v <= r.max)) wrong.push(`${o.key} ${i} ${p.label}: ${v}`); }
    }
    assert.deepEqual(wrong.slice(0, 20), []);
    for (const [ch, o] of [[0, patch], [1, lower]]) for (const n of [3, 57]) {
      await unit.ask({ pc: [ch, n] });
      const now = (await unit.read()).slice(placeOf(o.key)), want = stored(o, n); assert.equal(o.name(now), o.name(want));
      want.forEach((v, i) => { if (now[i] !== v && o.params.some((p) => covers(p, i) && active(want, p))) wrong.push(`${o.key} ${n}: byte ${hex(i)} ${v} -> ${now[i]}`); });
    }
    assert.deepEqual(wrong.slice(0, 20), []);
    // Store as the page does it: the demo unit answers with the bytes of this one, and every packet goes to the program afterwards
    const subs = new Set(), sim = def.simulate(), packets = [], g = { demo: true, objectData: {}, loadedKeys: new Set(), emit() {}, setBusy() {}, sleep: () => Promise.resolve() };
    g.ctx = { deviceId: 16, loaded: g.loadedKeys, data: g.objectData }; g.setObjectData = (k, d) => { g.objectData[k] = u8(d); g.loadedKeys.add(k); };
    const before = await unit.read(MEMORY, mem.length), plays = await unit.read(); sim.state.memory.set(before); sim.state.now.set(plays);
    const out = (b) => { if (M.isPacket(u8(b))) packets.push(u8(b)); sim.handle(b).forEach((m) => queueMicrotask(() => [...subs].forEach((cb) => cb(u8(m))))); };
    g.client = { send: async (b) => out(b) }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
    g.transport.on('sysex', (m) => { const a = def.answer(m, g.ctx); if (a) out(a); });
    const api = { g, ctx: g.ctx, toast() {}, confirm: async () => true }; await def._test.refresh(api);
    const d = u8(g.objectData.patch); patch.nameField.set(d, 'Kept'); packets.length = 0;
    await patch.slots.stored(api, 0, 42, d); assert.ok(packets.length);
    await unit.send(packets);
    const after = await unit.read(MEMORY, mem.length), at = 0x20 + 42 * 0x9c;
    assert.deepEqual([...after.slice(at, at + 0x9c)], [...d]);
    after.forEach((v, i) => { if (v !== before[i] && !(i >= at && i < at + 0x9c) && !(i >= 0x348c2 && i < 0x34ddc)) wrong.push(`memory ${hex(i)}`); });
    // the first 20h bytes are the memory's own heading; the load reads the four MASTER EQUALIZER knobs again (326h-329h) and never leaves 4E3h at 0
    (await unit.read()).forEach((v, i) => { if (v !== plays[i] && i >= 0x20 && i < 0x512 && !(i >= 0x326 && i < 0x32a) && i !== 0x4e3) wrong.push(`plays ${hex(i)} ${plays[i]} -> ${v}`); });
    assert.deepEqual(wrong.slice(0, 20), []);
    clearTimeout(stateOf(g).after);
  } finally { unit.stop(); }
});

// where a set in use lies in the unit, for the places of the stored sets as the editor knows them: one check proves the address and the place
const IN_USE = [[0x61c8, 0x1766, 0xd2cb8], [0xa7fa, 0x1766, 0xd2cb8 + 0x1766], [0xee2c, 0x1766, 0xd2cb8 + 2 * 0x1766], [0x1345e, 0x1766, 0xd2cb8 + 3 * 0x1766],
  ...[0, 1, 2, 3].map((t) => [0x17a90 + t * 0x3900, 0x1300, 0xd8a50 + t * 0x1300]), [0x25e90, 0x28, 0xd2c90], [0x25fd0, 0x1a, 0xd2c76], [0x2601e, 0x4d0a, 0xcdf6c], [0x3473c, 0x82, 0xdd650]];
const SETS = [0xcdf6c, 0xdd6d2]; // all of them
const inUse = (at) => { const x = IN_USE.find(([a, n]) => at >= a && at < a + n); assert.ok(x, hex(at)); return x[2] + at - x[0]; };

test('XK-5: own sets: every value goes to the place where the editor reads the stored set, and the sets of the maker fit', async (t) => {
  const unit = await start();
  if (!unit) { t.skip('no XK-5 program here'); return; }
  try {
    const wrong = [], ctx = { deviceId: 16, data: {}, loaded: new Set() }, { big, storedOf } = def._test; let n = 0;
    const check = async (what, msg, at, bytes) => { n++; const w = await unit.send(msg, SETS), v = bytes === 2 ? (msg[9] << 7) | msg[10] : null; if (!w.some(([a, size, x]) => a === 0x10c20928 + inUse(at) && size === bytes && (v === null || x === v))) wrong.push(`${what}: not at ${hex(at)}`); };
    for (const s of big.sets) {
      const o = obj(`custom-${s.key}`);
      for (const [i, q] of (s.names ?? (s.nameTo ? [{ address: s.nameTo }] : [])).entries()) { const w = await unit.send(M.set(16, ...q.address, ...Buffer.from('My own set')), SETS); if (!w.some(([a]) => a === 0x10c20928 + inUse(s.stored.name(i, 0)))) wrong.push(`${s.key} name ${i}`); }
      let k = 0;
      for (const T of s.tables) for (let r = 0; r < T.rows.length; r++) for (let c = 0; c < T.cols.length; c++) {
        const last = c === T.cols.length - 1 && r === T.rows.length - 1; if (k++ % (STEP === 1 ? 1 : 97) && !last && k > 2) continue;
        for (const v of STEP === 1 || last ? [T.kind.max] : [0, T.kind.max]) await check(`${s.key} ${T.name} ${T.rows[r]} ${T.cols[c]}`, M.set(16, ...T.address(r, c), ...(T.kind.two ? [v >> 7, v & 127] : [v])), s.stored.at(T, r, c, 0), T.kind.two ? 2 : 1);
      }
      assert.ok(o.init().length > 0);
    }
    for (const [key, from] of Object.entries(storedOf)) for (const [i, p] of obj(`custom-${key}`).params.entries()) await check(`${key} ${p.label}`, [obj(`custom-${key}`).sendParam(p, paramRangeTop(p), null, ctx)].flat(1)[0], from.base(0) + from.at(i), p.wide ? 2 : 1);
    t.diagnostic(`${n} values`); assert.deepEqual(wrong.slice(0, 20), []);
    // the maker's sets, read as the page reads them: names of letters, all values inside the limits
    const raw = u8(Buffer.from((await unit.ask({ factory: 1 })).d, 'hex')), mem = new Uint8Array(M.kinds[2].size); mem.set(raw.subarray(0, mem.length));
    for (const s of big.sets) for (let k = 0; k < 3; k++) {
      const d = big.fill(s, mem, k); let empty = 0; for (let i = 0; i < s.cells; i++) if (d[2 * i] === 255 && d[2 * i + 1] === 255) empty++;
      // the maker's own sets have a few levels above the highest one a message can set (225, 233 in the leakage, one 159): those cells stay empty
      if (empty > ({ leakage: 150, wheels: 1 }[s.key] ?? 0)) wrong.push(`${s.key} U${k + 1}: ${empty} values outside the limits`);
      for (const f of [obj(`custom-${s.key}`).nameField ?? []].flat()) if (!/^[ -~]{2,10}$/.test(f.get(d))) wrong.push(`${s.key} U${k + 1}: name`);
    }
    for (const [key, from] of Object.entries(storedOf)) for (let k = 0; k < from.count; k++) {
      const o = obj(`custom-${key}`), d = o.fill(mem, k); if (!/^[ -~]{2,10}$/.test(o.name(d))) wrong.push(`${key} U${k + 1}: name`);
      for (const p of o.params) { const v = readParam(d, p); if (!(p.options ? p.options.some(([x]) => x === v) : v >= paramRange(p).min && v <= paramRange(p).max)) wrong.push(`${key} U${k + 1} ${p.label}: ${v}`); }
    }
    assert.deepEqual(wrong.slice(0, 20), []);
  } finally { unit.stop(); }
});
const paramRangeTop = (p) => valuesOf(p).at(-1);
