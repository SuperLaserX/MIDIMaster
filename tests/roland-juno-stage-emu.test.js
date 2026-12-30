// The Roland JUNO-STAGE editor against the unit's own OS 1.05, run in tools/roland/sn (skipped without the tools or the image).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import def, { _test as T } from '../js/devices/defs/roland-juno-stage.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';
import { dt1 } from '../js/core/midi/roland.js';
import { SOUNDS } from '../js/devices/defs/roland-juno-stage-fw.js';
import { snEmu, hex } from './helpers/sn-emu.js';

const E = snEmu({ id: 'junostage', def, MODEL: T.MODEL, start: { rate: 4, cycles: 6e8 } });
const { skip, obj, rnd, shown, pick, set, fill, same, on } = E;

test('JUNO-STAGE: the tracked parameter file is what the generator reads from the OS (names of the sounds: the test below)', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'junostage-'));
  try {
    const out = join(dir, 'fw.js'), names = join(dir, 'names.json');
    const split = (v) => (Array.isArray(v) ? v.map((l) => l.split('|')) : v.split('|'));
    writeFileSync(names, JSON.stringify(Object.fromEntries(Object.entries(SOUNDS).map(([k, v]) => [k, split(v)]))));
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/sn/gen_juno.mjs', import.meta.url)), 'junostage', '--names', names, '--out', out], { encoding: 'utf8', timeout: 400000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    assert.equal(readFileSync(out, 'utf8'), readFileSync(new URL('../js/devices/defs/roland-juno-stage-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('JUNO-STAGE: identity, and every block of the editor is a block of the unit', { skip }, () => {
  const { raw, ask } = on();
  const [id] = raw([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).filter((m) => m[1] === 0x7e);
  assert.ok(def.identity(Uint8Array.from(id)), id.join(' '));
  assert.deepEqual(id, Array.from(def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
  for (const o of def.objects) {
    const parts = T.BUILT[o.key].parts, some = parts.length > 40 ? parts.filter((_, i) => i < 6 || i % 17 === 0 || i > parts.length - 3) : parts;
    for (const p of some) { const got = ask(T.BUILT[o.key].rebase?.(p.address) ?? p.address, p.size); assert.deepEqual([hex(got[0]?.[0] ?? 0), got.reduce((n, [, d]) => n + d.length, 0)], [hex(T.BUILT[o.key].rebase?.(p.address) ?? p.address), p.size], `${o.key} ${p.key}`); }
  }
});

test('JUNO-STAGE: each bank names its sounds as the editor does; a selection loads the sound', { skip }, async () => {
  const { api } = on();
  for (const kind of ['patch', 'rhythm', 'performance']) for (const [n, b] of T.BANKS[kind].entries()) {
    if ((b.msb === 121 && b.lsb > 1) || b.board) continue; // no SRX board is in the emulated unit
    const i = b.known ? b.known.findLastIndex((x) => x) : b.count - 1, d = await obj(kind).slots.fetch(api, n, i);
    if (b.known) assert.equal(obj(kind).name(d).trim(), b.known[i].trim(), `${kind} ${b.label} ${i}`);
  }
  for (const kind of ['arp', 'group', 'pattern', 'chord']) { const s = obj(kind).slots, i = s.count(1) - 1, d = await s.fetch(api, 1, i); if (T.PRESETS[kind].length) assert.equal(obj(kind).name(d).trim(), T.PRESETS[kind][i].trim(), `${kind} ${i}`); }
});

const picks = (p) => p.bank || p.program || /bank|program|Patch Number|Sound mode/i.test(p.label);
for (const key of ['patch', 'performance', 'rhythm', 'arp', 'pattern', 'group', 'chord', 'system']) {
  test(`JUNO-STAGE: ${key}, every setting sent as a whole and by itself is what the OS then holds`, { skip }, async () => {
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

test('JUNO-STAGE: a store is taken at any time and is there after power off', { skip }, async () => {
  let { send, api, ctx, u, writes } = on();
  const made = {};
  for (const [kind, bank, i] of [['patch', 1, 127], ['rhythm', 0, 31], ['performance', 0, 63], ['arp', 0, 127], ['group', 0, 31], ['pattern', 0, 255], ['chord', 0, 63]]) {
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

test('JUNO-STAGE: a changed setting is gone after power off, unless Save on the unit was pressed', { skip }, async () => {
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

test('JUNO-STAGE: a rhythm group chooses the pattern of its pad 1 and its rhythm set; the editor sends its own again', { skip }, async () => {
  const { send, api, ctx, u } = on(), o = obj('system'), p = (re) => o.params.find((x) => re.test(x.label));
  const [bank, group, style] = [/^Rhythm pattern group bank$/i, /^Rhythm pattern group number$/i, /^Rhythm pattern style$/i].map(p);
  const d = await o.fetch(api), mine = async () => { u.b.run(2e7); const x = await o.fetch(api); return [...x.slice(style.offset, style.offset + 2), ...x.slice(7, 10)]; }, want = [12, 9, 86, 64, 21];
  set(d, bank, 1); set(d, group, 4); set(d, style, 201); d.set([86, 64, 21], 7);
  send(group.send(4, ctx, d)[0]); // the group alone, as on the unit's panel
  const [a, b] = [await mine(), want];
  assert.notDeepEqual(a.slice(0, 2), b.slice(0, 2)); assert.notDeepEqual(a.slice(2), b.slice(2));
  send(group.send(4, ctx, d));
  assert.deepEqual(await mine(), want);
});

test('JUNO-STAGE: in a performance the rhythm set of a group goes to the part of the Pad Transmit Channel; the editor sends its own again there', { skip }, async () => {
  const { send, api, ctx, u, ask } = on(), sys = obj('system'), o = obj('performance');
  const mode = sys.params.find((p) => /^Sound mode$/i.test(p.label)); send(mode.send(0, ctx, await sys.fetch(api))); u.b.run(2e7);
  const group = o.params.find((x) => /^Rhythm pattern group number$/i.test(x.label)), pad = o.params.find((x) => x.address === group.address + 8);
  send(T.dt1?.(pad.address, [4]) ?? [[0xf0, 0x41, 0x10, ...T.MODEL, 0x12, 0x10, 0, 0x60, 0x23, 4, (128 - ((0x10 + 0x60 + 0x23 + 4) & 127)) & 127, 0xf7]]);
  const d = await o.fetch(api), part = (n) => ask(group.address - 0x1b - 0x60 * 128 + 0x20 * 128 + n * 128 + 4, 3)[0][1].join(), was = Array.from({ length: 16 }, (_, n) => part(n));
  assert.equal(d[pad.offset], 4);
  send(group.send(9, ctx, d)[0]); u.b.run(2e7);
  assert.deepEqual(was.map((x, n) => (part(n) === x ? 0 : n + 1)).filter(Boolean), [5]);
  send(group.send(9, ctx, d)); u.b.run(2e7);
  assert.deepEqual(was.map((x, n) => part(n) === x), was.map(() => true));
});

test('JUNO-STAGE: whole messages with a wrong header are ignored; its OS does not look at the checksum, so the editor holds damaged messages back', { skip }, async () => {
  const x = on(), m = dt1(T.MODEL, 0x10, [0x01, 0, 0, 0], [1]);
  await headerCheck({ model: T.MODEL, obj: obj('patch'), send: (b) => x.raw(b, 2e7), lax: NO_SUM, ctx: { deviceId: 0x10, data: {}, loaded: new Set(), names: {}, settings: {} } });
  m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
});

test('JUNO-STAGE: the sound modes GM1, GM2 and GS put the master tune, key shift and level back, in the editor too', { skip }, () => E.modes());
