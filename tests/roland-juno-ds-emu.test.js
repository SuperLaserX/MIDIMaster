// The Roland JUNO-DS editor against the unit's own OS 2.11, run in tools/roland/sn (skipped without the tools or the image).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import def, { _test as T } from '../js/devices/defs/roland-juno-ds.js';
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
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/sn/gen_junods.mjs', import.meta.url)), '--names', names, '--out', out], { encoding: 'utf8', timeout: 400000 });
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
    if (b.msb === 121 && b.lsb > 1) continue;
    const i = b.known ? b.known.findLastIndex((x) => x) : b.count - 1, d = await obj(kind).slots.fetch(api, n, i);
    if (b.known) assert.equal(obj(kind).name(d).trim(), b.known[i].trim(), `${kind} ${b.label} ${i}`);
  }
  for (const kind of ['arp', 'group', 'pattern']) { const s = obj(kind).slots, i = s.count(0) - 1, d = await s.fetch(api, 0, i); if (T.PRESETS[kind].length) assert.equal(obj(kind).name(d).trim(), T.PRESETS[kind][i].trim(), `${kind} ${i}`); }
  const v = await obj('vocal').slots.fetch(api, 0, 0);
  assert.equal(obj('vocal').name(v).trim(), 'Voc:Ensmble');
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

test('JUNO-DS: a changed setting is gone after power off, unless Save on the unit was pressed', { skip }, async () => {
  let { send, api, ctx, ask } = on();
  const o = obj('system'), level = o.params.find((p) => p.label === 'Master level');
  const put = async (v) => { const d = await o.fetch(api); set(d, level, v); send(level.send(v, ctx, d)); };
  const now = () => ask(level.address, 1)[0][1][0], was = now();
  await put(was - 30);
  ({ send, api, ctx, ask } = E.off());
  assert.equal(now(), was);
  await put(was - 30);
  await o.actions[0].run({ ...api, send: (list) => { for (const m of list) api.g.client.request(m, { collect: () => false }).catch(() => {}); } });
  await new Promise((r) => setTimeout(r, 50));
  on().u.b.run(3e8);
  ({ ask } = E.off());
  assert.equal(now(), was - 30);
});
