// The Roland INTEGRA-7 editor against the unit's own OS 1.21, run in tools/roland/sn (skipped without the tools or the image), first half:
// its requests get the blocks and the names it expects, and what plays now goes back as it was read. The second half: roland-integra7-emu-edit.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-integra7.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';
import { skip, obj, list, hex, give, same, on } from './helpers/integra7-emu.js';

test('INTEGRA-7: the tracked parameter and wave files are what the generator reads from the OS', { skip: skip || (!existsSync(new URL('../re/roland/sn/integra7_menus.json', import.meta.url)) && 'no kept menu names') }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'integra7-'));
  try {
    const out = join(dir, 'fw.js');
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/sn/gen_integra7.mjs', import.meta.url)), '--out', out], { encoding: 'utf8', timeout: 200000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    for (const [made, kept] of [[out, 'roland-integra7-fw.js'], [`${out}.srx.js`, 'roland-srx-waves.js']]) assert.equal(readFileSync(made, 'utf8'), readFileSync(new URL(`../js/devices/defs/${kept}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'), kept);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('INTEGRA-7: identity, and each request of the editor answered with the blocks it expects', { skip }, async () => {
  const x = on(), { raw, ask, ctx } = x, sim = def.simulate();
  for (const dev of [0x10, 0x7f]) {
    const id = raw([0xf0, 0x7e, dev, 0x06, 0x01, 0xf7]).filter((m) => m[1] === 0x7e);
    assert.equal(id.length, 1);
    assert.ok(def.identity(Uint8Array.from(id[0])));
    assert.deepEqual(id[0], Array.from(sim.handle(Uint8Array.from([0xf0, 0x7e, dev, 0x06, 0x01, 0xf7]))[0]));
  }
  assert.deepEqual(raw([0xf0, 0x7e, 0x11, 0x06, 0x01, 0xf7]).filter((m) => m[1] === 0x7e), [], 'device 18 is not this unit as it starts');
  assert.deepEqual(raw(rq1(MODEL, 0x11, intToAddr(T.STUDIO), 12), 4e7), []);
  // block by block, each object, the first part given a tone of the kind
  let blocks = 0;
  const lens = (ms) => ms.map((m) => [hex(addrToInt(Array.from(m).slice(7, 11))), m.length - 13]);
  const both = (bytes, what) => { const got = raw(bytes, 6e7), want = sim.handle(Uint8Array.from(bytes)) ?? []; assert.deepEqual(lens(got), lens(want), what); return got.length; };
  for (const o of def.objects) {
    if (T.KINDS.includes(o.key)) give({ ctx, send: (m) => { x.send(m); for (const y of list(m)) sim.handle(Uint8Array.from(y)); } }, o.key);
    for (const part of T.BUILT[o.key].parts) {
      const a = T.BUILT[o.key].rebase(part.address);
      assert.deepEqual(ask(a, part.size, 6e6).map(([y, d]) => [hex(y), d.length]), [[hex(a), part.size]], `${o.key} ${part.key}`);
      blocks++;
    }
    // requests that end inside a block, or start in one: the simulator answers as the OS
    if (o.key === 'system') continue;
    const at = o.key === 'studio' ? T.STUDIO : T.toneAt(o.key, 0), late = T.BUILT[o.key].parts.at(-1);
    for (const [a, n] of [[at, 12], [at, 70], [at + 5, 9], [at, 300], [at, 385], [at, 401], [T.BUILT[o.key].rebase(late.address), 3], [T.BUILT[o.key].rebase(late.address) + 1, 200]]) both(rq1(MODEL, 0x10, intToAddr(a), n), `${o.key} ${hex(a)} size ${n}`);
  }
  assert.equal(blocks, 53 + 2 + 6 + 65 + 8 + 92 + 2);
  // the complete dump's requests of stored sounds, one of each bank
  const steps = def.fullDump.filter((s) => /^Stored .* (003|032|064|200|500)$/.test(s.label));
  assert.ok(steps.length >= 12);
  for (const s of steps) assert.ok(both(s.bytes(ctx), s.label) > 0);
});

test('INTEGRA-7: the lists of names, bank by bank', { skip }, async () => {
  const { api, flash } = on();
  T.reset();
  assert.deepEqual(await T.readExpansions(api), [], 'no expansion in the emulated unit');
  let names = 0;
  for (const kind of ['studio', ...T.KINDS]) for (const [bank, b] of T.BANKS[kind].entries()) {
    const got = [];
    await obj(kind).slots.scanBank(api, bank, (i, n) => { got[i] = n; });
    if (b.slot || /SRX|ExSN|ExPCM/.test(b.label)) { if (!b.known) assert.equal(got.length, 0, b.label); continue; }
    assert.equal(got.filter(Boolean).length, b.count, `${kind} ${b.label}`);
    names += b.count;
  }
  assert.ok(names > 3500, `${names} names`);
  assert.equal(flash(), 0);
});

test('INTEGRA-7: what plays now, read, changed and sent back message by message, is the same again', { skip }, async () => {
  const { raw, send, ctx, ask } = on();
  const dump = () => def.requests.flatMap((s) => raw(s.bytes(ctx), 1e7)).filter((m) => m[6] === 0x12);
  const now = dump();
  assert.ok(now.length > 100);
  send(dt1(MODEL, 0x10, intToAddr(T.partAt(3) + T.TONE_BYTES), [89, 64, 9]));
  send(dt1(MODEL, 0x10, intToAddr(T.STUDIO), [90, 90, 90]));
  const back = def.tidySend(now.map((m) => Array.from(m)));
  send(back);
  const after = dump();
  assert.deepEqual(after.map((m) => hex(addrToInt(m.slice(7, 11)))), now.map((m) => hex(addrToInt(m.slice(7, 11)))));
  for (const [i, m] of now.entries()) if (addrToInt(m.slice(7, 11)) !== T.SETUP) assert.deepEqual(after[i], m, hex(addrToInt(m.slice(7, 11))));
  assert.ok(ask(T.STUDIO, 12, 6e6).length);
});

test('INTEGRA-7: whole messages with a wrong header are ignored; its OS does not look at the checksum, so the editor holds damaged messages back', { skip }, async () => {
  const x = on(), m = dt1(MODEL, 0x10, [0x01, 0, 0, 0], [1]);
  await headerCheck({ model: MODEL, obj: obj('studio'), send: (b) => x.raw(b, 2e7), lax: NO_SUM, ctx: { deviceId: 0x10, data: {}, loaded: new Set(), names: {}, settings: {} } });
  m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
});
