// The Roland JUNO-DS editor against the unit's own OS 2.11, run in tools/roland/sn (skipped without the tools or the image).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import def, { _test as T } from '../js/devices/defs/roland-juno-ds.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';
import { dt1, intToAddr } from '../js/core/midi/roland.js';
import { writeParam } from '../js/core/model/memmap.js';
import { SOUNDS } from '../js/devices/defs/roland-juno-ds-fw.js';
import { snEmu, hex } from './helpers/sn-emu.js';

const E = snEmu({ id: 'junods', def, MODEL: T.MODEL });
const { skip, obj, rnd, shown, pick, set, fill, same, on } = E;

test('JUNO-DS: the tracked parameter file is what the generator reads from the OS (names of the sounds: the test below)', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'junods-'));
  try {
    const out = join(dir, 'fw.js'), names = join(dir, 'names.json');
    const split = (v) => (Array.isArray(v) ? v.map((l) => l.split('|')) : v.split('|'));
    writeFileSync(names, JSON.stringify(Object.fromEntries(Object.entries(SOUNDS).map(([k, v]) => [k, split(v)]))));
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/sn/gen_juno.mjs', import.meta.url)), 'junods', '--names', names, '--out', out], { encoding: 'utf8', timeout: 400000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    assert.equal(readFileSync(out, 'utf8'), readFileSync(new URL('../js/devices/defs/roland-juno-ds-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('JUNO-DS: identity, and every block of the editor is a block of the unit', { skip }, () => {
  const { raw, ask } = on();
  const [id] = raw([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).filter((m) => m[1] === 0x7e);
  assert.ok(def.identity(Uint8Array.from(id)), id.join(' '));
  assert.deepEqual(id, Array.from(def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
  for (const o of def.objects) {
    const parts = T.BUILT[o.key].parts, some = parts.length > 40 ? parts.filter((_, i) => i < 6 || i % 17 === 0 || i > parts.length - 3) : parts;
    for (const p of some) { const got = ask(T.BUILT[o.key].rebase?.(p.address) ?? p.address, p.size); assert.deepEqual([hex(got[0]?.[0] ?? 0), got.reduce((n, [, d]) => n + d.length, 0)], [hex(T.BUILT[o.key].rebase?.(p.address) ?? p.address), p.size], `${o.key} ${p.key}`); }
  }
});

test('JUNO-DS: each bank names its sounds as the editor does; a selection loads the sound', { skip }, async () => {
  const { api } = on();
  for (const kind of ['patch', 'rhythm', 'performance']) for (const [n, b] of T.BANKS[kind].entries()) {
    if (b.board) continue; // the emulated unit has no expansion: the test below
    if (b.msb === 121 && b.lsb > 1) continue;
    const i = b.known ? b.known.findLastIndex((x) => x) : b.count - 1, d = await obj(kind).slots.fetch(api, n, i);
    if (b.known) assert.equal(obj(kind).name(d).trim(), b.known[i].trim(), `${kind} ${b.label} ${i}`);
  }
  for (const kind of ['arp', 'group', 'pattern']) { const s = obj(kind).slots, i = s.count(0) - 1, d = await s.fetch(api, 0, i); if (T.PRESETS[kind].length) assert.equal(obj(kind).name(d).trim(), T.PRESETS[kind][i].trim(), `${kind} ${i}`); }
  const v = await obj('vocal').slots.fetch(api, 0, 0);
  assert.equal(obj('vocal').name(v).trim(), 'Voc:Ensmble');
});

test('JUNO-DS: a sound of an expansion that is not in the unit: the editor says so, and the unit plays on', { skip }, async () => {
  const { api } = on(), found = [];
  for (const kind of ['patch', 'rhythm']) {
    const n = T.BANKS[kind].findIndex((b) => b.board), o = obj(kind);
    await assert.rejects(o.slots.fetch(api, n, 0), /did not load EXP\d\d .*Is this expansion installed\?/, kind);
    found.push(o.name(await o.slots.fetch(api, 0, 0)).trim());
  }
  assert.ok(found.every((x) => x), found.join());
  const n = T.BANKS.patch.findIndex((b) => b.board), names = [], said = []; // reading its names gives none, and what was there comes back
  await obj('patch').slots.scanBank({ ...api, toast: (t) => said.push(t) }, n, (i, x) => names.push(x), null);
  assert.deepEqual([names, said.length], [[], 1]);
});

const picks = (p) => p.bank || p.program || /bank|program|Patch Number|Sound mode/i.test(p.label);
for (const key of ['patch', 'performance', 'rhythm', 'arp', 'pattern', 'group', 'vocal', 'system']) {
  test(`JUNO-DS: ${key}, every setting sent as a whole and by itself is what the OS then holds`, { skip }, async () => {
    const { send, api, ctx } = on(), o = obj(key);
    if (key === 'patch') send(o.slots.recall(2, 0, ctx, null)); // the keyboard plays a patch
    const left = key === 'system' || key === 'performance' ? picks : () => false; // a selection loads something: the test above
    const d = fill(o, await o.fetch(api), left);
    send(o.sendAll.build(d, ctx));
    same(o, await o.fetch(api), d, 'after the whole send');
    const some = o.params.filter((p) => p.kind !== 'char' && !p.fx && !left(p) && shown(p, d));
    const one = (p) => { const q = shown(p, d); if (!q) return; const v = pick(q); set(d, { ...p, min: q.min, max: q.max }, v); send(p.send(v, ctx, d)); p.after?.(d, v, ctx); };
    for (const p of o.params.filter((x) => x.fx)) one(p);
    for (let k = 0; k < Math.min(120, some.length); k++) one(some.length <= 120 ? some[k] : some[rnd(some.length)]);
    same(o, await o.fetch(api), d, 'after single settings');
  });
}

test('JUNO-DS: a store is taken at any time and is there after power off', { skip }, async () => {
  let { send, api, ctx, u, writes } = on();
  const made = {};
  for (const [kind, bank, i] of [['patch', 1, 127], ['rhythm', 0, 7], ['performance', 1, 0], ['vocal', 0, 19]]) {
    const o = obj(kind), d = await o.fetch(api).catch(() => o.init());
    o.setName(d, `Kept ${kind}`.slice(0, 12));
    send(o.slots.store(bank, i, ctx, d));
    assert.equal(await o.slots.stored(api, bank, i, d), true, kind);
    made[kind] = [bank, i, d];
  }
  const before = writes(); u.b.run(4e8);
  assert.ok(writes() > before || before > 2, 'the unit saves by itself');
  ({ send, api, ctx, u } = E.off());
  for (const [kind, [bank, i, d]] of Object.entries(made)) assert.equal(await obj(kind).slots.stored(api, bank, i, d), true, `${kind} after power off`);
});

test('JUNO-DS: a multisample is stored; the sound engine reads group ID and both samples of a key, not gain, level and fine tune', { skip }, async () => {
  const { send, api, ctx, u, ask } = on(), o = obj('multi'), d = o.init(), dv = u.b.dv, RAM = 0x0c000000;
  const at = (k, l) => o.params.find((p) => p.section === `k${k}` && l.test(p.label));
  for (const [k, l, r] of [[0, 1, 0], [60, 256, 255], [127, 7, 8]]) for (const [p, v] of [[at(k, /^Sample L/), l], [at(k, /^Sample R/), r]]) { writeParam(d, { ...p, dynamic: undefined, options: undefined }, v); p.after(d); }
  o.setName(d, 'Our multi');
  for (const i of [0, 255]) { send(o.slots.store(0, i, ctx, d)); assert.equal(await o.slots.stored(api, 0, i, d), true); assert.deepEqual([...await o.slots.fetch(api, 0, i)], [...d]); }
  // 0C189B88 (multisamples, answer, number from 1, key) is what the voice code asks for a key's samples
  const OUT = 0x0cf80000, all = dv.getUint32(0x0c4f1d18 - RAM), key = (n, k) => { for (let i = 0; i < 8; i++) dv.setUint8(OUT - RAM + i, 0xee); u.call(0x0c189b88, all, OUT, n, k); return [0, 1, 2, 3].map((i) => dv.getUint16(OUT - RAM + 2 * i)); };
  for (const n of [1, 256]) assert.deepEqual([0, 1, 60, 127].map((k) => key(n, k)), [[1, 1, 0, 0xeeee], [1, 0, 0, 0xeeee], [1, 256, 255, 0xeeee], [1, 7, 8, 0xeeee]]);
});

test('JUNO-DS: the names of its samples are read as the unit numbers them', { skip }, async () => {
  const { u, api, raw } = on(), dv = u.b.dv, REC = 0xdcb0b8, WAVE = 0xdce0b8, got = new Map(); // 256 records of 48 bytes; +12 is FF without a sample
  const keep = new Uint8Array(dv.buffer.slice(dv.byteOffset + REC, dv.byteOffset + REC + 256 * 48));
  for (const n of [1, 2, 127, 128, 129, 254]) { const a = REC + 48 * (n - 1), s = `Sample ${n}`.padEnd(12); for (let i = 0; i < 12; i++) dv.setUint8(a + i, s.charCodeAt(i)); dv.setUint8(a + 12, 0); dv.setUint8(a + 13, n % 3); dv.setUint8(a + 16, 127); dv.setUint16(a + 18, n - 1); dv.setUint32(WAVE + 32 * (n - 1) + 28, 0x115888); dv.setUint32(WAVE + 32 * (n - 1) + 24, 0x100000); }
  const a = { ...api, g: { ...api.g, client: { request: async (m, { collect }) => { for (const r of raw(m, 2e7)) collect({}, Uint8Array.from(r)); } }, setSlotName: (_o, b, i, name) => { if (name) got.set(b * 128 + i + 1, name); }, error: (e) => { throw e; } } };
  assert.equal(await obj('multi').actions.find((x) => /names/.test(x.label)).run(a), true);
  keep.forEach((v, i) => dv.setUint8(REC + i, v));
  assert.deepEqual([...got].sort((x, y) => x[0] - y[0]), [1, 2, 127, 128, 129, 254].map((n) => [n, `Sample ${n}`]));
});

test('JUNO-DS: a stored multisample is gone after power off, a patch stored with it is not', { skip }, async () => {
  let { send, api, ctx, u } = on();
  const m = obj('multi'), p = obj('patch'), d = m.init(), e = p.init();
  m.setName(d, 'Lost'); p.setName(e, 'Kept');
  send(m.slots.store(0, 9, ctx, d)); send(p.slots.store(0, 9, ctx, e));
  u.b.run(4e8);
  ({ send, api, ctx, u } = E.off());
  assert.equal(await p.slots.stored(api, 0, 9, e), true);
  assert.notEqual(m.name(await m.slots.fetch(api, 0, 9)).trim(), 'Lost');
});

test('JUNO-DS: a changed setting is gone after power off, unless Save on the unit was pressed', { skip }, async () => {
  let { send, api, ctx, ask } = on();
  const o = obj('system'), level = o.params.find((p) => p.label === 'Master level');
  const put = async (v) => { const d = await o.fetch(api); set(d, level, v); send(level.send(v, ctx, d)); };
  const now = () => ask(level.address, 1)[0][1][0], was = now(), other = was > 60 ? was - 30 : was + 30;
  await put(other);
  ({ send, api, ctx, ask } = E.off());
  assert.equal(now(), was);
  await put(other);
  const { u, raw, writes } = on(), before = writes();
  assert.equal(await o.actions[0].run({ ...api, send: (msgs) => { for (const m of msgs) raw(m, 1000); } }), true); // the save command, then a read: it is answered when the flash is written
  const after = writes(); assert.ok(after > before, 'the unit wrote its flash');
  u.b.run(1e8); assert.equal(writes(), after, 'the write was over when the editor said saved');
  ({ ask } = E.off());
  assert.equal(now(), other);
});

test('JUNO-DS: whole messages with a wrong header are ignored; its OS does not look at the checksum, so the editor holds damaged messages back', { skip }, async () => {
  const x = on(), m = dt1(T.MODEL, 0x10, [0x01, 0, 0, 0], [1]);
  await headerCheck({ model: T.MODEL, obj: obj('patch'), send: (b) => x.raw(b, 2e7), lax: NO_SUM, ctx: { deviceId: 0x10, data: {}, loaded: new Set(), names: {}, settings: {} } });
  m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
});

test('JUNO-DS: the sound modes GM1, GM2 and GS put the master tune, key shift and level back, in the editor too', { skip }, () => E.modes());
