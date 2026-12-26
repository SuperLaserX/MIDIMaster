// JUPITER-80 and JUPITER-50 against their own OS, first half: the editor's requests get the blocks and the names it expects, and what plays now
// goes back as it was read. The second half: jupiter-emu-edit.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addrToInt, intToAddr, rq1, dt1 } from '../../js/core/midi/roland.js';
import { headerCheck, NO_SUM } from './roland-header-check.js';

export function readTests(E) {
  const { N, def, T, MODEL, skip, obj, hex, same, on } = E;
  test(`${N}: the tracked parameter file is what the generator reads from the OS`, { skip }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'jupiter-'));
    try {
      const out = join(dir, 'fw.js');
      const r = spawnSync(process.execPath, [fileURLToPath(new URL('../../tools/roland/sn/gen_jupiter80.mjs', import.meta.url)), ...E.gen, '--out', out], { encoding: 'utf8', timeout: 200000 });
      assert.equal(r.status, 0, r.stderr?.slice(-400));
      assert.equal(readFileSync(out, 'utf8'), readFileSync(new URL(`../../js/devices/defs/${E.fw}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${N}: identity, and each request of the editor answered with the blocks it expects`, { skip }, () => {
    const { raw, send, ctx, ask } = on(), sim = def.simulate();
    for (const dev of [0x10, 0x7f]) {
      const id = raw([0xf0, 0x7e, dev, 0x06, 0x01, 0xf7]).filter((m) => m[1] === 0x7e);
      assert.equal(id.length, 1);
      assert.ok(def.identity(Uint8Array.from(id[0])));
      assert.deepEqual(id[0], Array.from(sim.handle(Uint8Array.from([0xf0, 0x7e, dev, 0x06, 0x01, 0xf7]))[0]));
    }
    // the first layer of each part and the Solo part play an SN synth tone, as in no other test of this file
    for (const a of [T.layerAt(0, 0) + 6, T.layerAt(1, 0) + 6, T.partAt(2) + 1]) { const m = dt1(MODEL, 0x10, intToAddr(a), [93, 0, 0]); send(m); sim.handle(Uint8Array.from(m)); }
    for (const n of [0, 4, 8]) assert.ok(sim.hasTone(n));
    // block by block
    let blocks = 0;
    for (const o of def.objects) for (const part of T.BUILT[o.key].parts) { assert.deepEqual(ask(part.address, part.size, 5e5).map(([y, d]) => [hex(y), d.length]), [[hex(part.address), part.size]], `${o.key} ${part.key}`); blocks++; }
    assert.equal(blocks, 5 + 30 + 23 + 4);
    // the dump's requests: what plays now, and stored sounds of the first and the last bank
    const lens = (ms) => ms.map((m) => [hex(addrToInt(Array.from(m).slice(7, 11))), m.length - 13]);
    const steps = [...def.requests.filter((s) => !s.silentOk || /layer 1:|Solo/.test(s.label)), ...def.fullDump.filter((s) => /^Stored .* (001|256|0001|2048|2560)$/.test(s.label))]; // live set 2048 too
    assert.equal(steps.length, 5 + 1 + 2 + 3 + 7);
    for (const s of steps) { const got = raw(s.bytes(ctx), 1.5e7, 2e8); assert.equal(got.length, s.expect, s.label); assert.deepEqual(lens(got), lens(sim.handle(Uint8Array.from(s.bytes(ctx)))), s.label); }
    // requests that end inside a block, or start in one: the simulator answers as the OS
    for (const [a, n] of [[T.REG, 12], [T.REG + 5, 9], [T.LIVE[0], 260], [T.LIVE[1] + 256 + 18, 3], [T.PLACES[0].at + 1, 130], [T.SYSTEM, 60]]) {
      const q = rq1(MODEL, 0x10, intToAddr(a), n); assert.deepEqual(lens(raw(q, 5e6)), lens(sim.handle(Uint8Array.from(q))), `${hex(a)} size ${n}`);
    }
  });

  /** One name of a bank, as the editor asks for it. */
  const nameOf = async (api, kind, b, i) => { const [x] = await T.askNames(api, kind, b, i, 1); assert.equal(x?.[0], i, `${kind} ${b.label} ${i}`); return x[1]; };

  test(`${N}: names, one of every bank and a whole bank`, { skip }, async () => {
    const { api, stored } = on(), got = []; // all 4864 take the OS minutes: it reads each stored sound for its name
    for (const kind of T.KINDS) for (const b of T.BANKS[kind]) for (const i of [b.lsb % 2 ? 0 : 127]) assert.equal(typeof await nameOf(api, kind, b, i), 'string');
    await obj('registration').slots.scanBank(api, 1, (i, n) => { got[i] = n; });
    assert.equal(got.filter((x) => x !== undefined).length, 128);
    assert.equal(stored(), false);
  });

  test(`${N}: what plays now, read, changed and sent back message by message, is the same again`, { skip }, async () => {
    const { raw, send, ctx } = on();
    const dump = () => def.requests.flatMap((s) => raw(s.bytes(ctx), 1.5e7, 5e7)).filter((m) => m[6] === 0x12 && m[7] !== 0x0f);
    const now = dump();
    assert.ok(now.length > 80, `${now.length}`);
    send(dt1(MODEL, 0x10, intToAddr(T.layerAt(0, 0) + 6), [89, 64, 9]));
    send(dt1(MODEL, 0x10, intToAddr(T.REG), [90, 90, 90]));
    send(def.tidySend(now.map((m) => Array.from(m))));
    const after = dump(), at = (m) => hex(addrToInt(m.slice(7, 11)));
    assert.deepEqual(after.map(at), now.map(at));
    for (const [i, m] of now.entries()) assert.deepEqual(after[i], m, at(m));
  });

  test(`${N}: a selection loads the sound it names`, { skip }, async () => {
    const { api } = on();
    for (const kind of ['registration', 'liveset', 'tone']) {
      T.reset(); T.target.liveset.n = 1; T.target.tone = { n: 4, chosen: true };
      const s = obj(kind).slots, lastBank = T.BANKS[kind].length - 1;
      for (const [bank, i] of [[0, 1], [0, 127], [lastBank, 5]]) {
        const name = await nameOf(api, kind, T.BANKS[kind][bank], i), d = await s.fetch(api, bank, i);
        assert.equal(obj(kind).name(d).trimEnd(), name, `${kind} ${T.BANKS[kind][bank].label} ${i}`);
        same(kind, await obj(kind).fetch(api), d, 'read again');
      }
    }
    T.reset();
  });

  test(`${N}: whole messages with a wrong header are ignored; its OS does not look at the checksum, so the editor holds damaged messages back`, { skip }, async () => {
    const x = on(), m = dt1(MODEL, 0x10, [0x01, 0, 0, 0], [1]);
    await headerCheck({ model: MODEL, obj: obj('registration'), send: (b) => x.raw(b, 2e7, 3e8), lax: NO_SUM, ctx: { deviceId: 0x10, data: {}, loaded: new Set(), names: {}, settings: {} } });
    m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
  });
}
