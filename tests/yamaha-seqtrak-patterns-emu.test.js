// Yamaha SEQTRAK: patterns, songs, recordings and whole projects against the unit's own operating system (2.00.2) in
// tools/yamaha/seqtrak_emu.py. Skipped without its files in re/ and without Python with Unicorn. About two minutes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as C from '../js/devices/defs/yamaha-seqtrak-common.js';
import * as K from '../js/devices/defs/yamaha-seqtrak-contents.js';
import * as G from '../js/devices/defs/yamaha-seqtrak-tracks.js';
import { groove as GROOVE } from '../js/devices/defs/yamaha-seqtrak-groove.js';

const TOOL = new URL('../tools/yamaha/seqtrak_unit.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const skip = tool?.canRun() ? false : 'needs re/yamaha/seqtrak and Python with Unicorn';
const ctx = { deviceId: 0 }, same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

test('SEQTRAK: whole projects and recordings with the operating system', { skip }, async (t) => {
  const u = await tool.createUnit(), io = tool.transferIo(u);
  t.after(() => u.close());
  await u.send([], { ticks: 300, storage: true });
  const inside = (run) => K.inContents(io, ctx, run), read = (slot) => K.readObject(io, K.PROJECT, slot, ctx);
  const first = await inside(() => read(0)), data = K.projectPart(first), p = G.openProject(data);

  await t.test('a stored project is taken apart and put together byte for byte', () => {
    assert.ok(same(G.closeProject(p), data));
    for (let n = 0; n < G.PATTERNS; n++) { const r = G.putModel(p, n, G.toModel(p, n)); assert.deepEqual(r.report, []); assert.ok(same(r.project.tracks, p.tracks) && same(r.project.main, p.main)); }
    assert.ok(same(G.putSong(p, G.songModel(p)).song, p.song));
  });

  await t.test('an edited pattern and song are written and read back equal', async () => {
    const m = G.toModel(p, 1), events = [...m.events.filter((e) => e.part !== 't0'),
      ...Array.from({ length: 32 }, (_, s) => ({ part: 't0', tick: s * G.STEP + (s % 5) * 11, note: 60, vel: 1 + s * 4, gate: 30 + s, repeats: s % 5, chance: s % 8 })),
      ...G.LOCKS.map((l, i) => ({ part: 't0', tick: i * G.STEP, ctl: G.ctlOf(0, l.id), value: l.long ? 200 + i : i })), { part: 't7', tick: 1, note: 64, vel: 88, gate: 500 }, { part: 't10', tick: 3000, note: 66, vel: 1, gate: 50 }];
    const r = G.putModel(p, 1, { ...m, length: 48 * G.STEP, events });
    const next = G.putSong(r.project, { loop: 1, steps: [{ pattern: 1 }, { pattern: 2, steps: 48, solo: 3, t1: 'm', t2: 4 }, { pattern: 0 }] }), sent = G.closeProject(next);
    const back = await inside(async () => { await K.sendObject(io, K.aloneParts(5, sent), ctx); const x = K.projectPart(await read(5)); await K.keepNow(io, ctx); return x; });
    assert.ok(same(back.slice(0xa2), sent.slice(0xa2)));
    // the project opened by the unit still has them, and slot 1 is as it was
    const other = K.projectPart(await inside(() => read(0))); assert.ok(same(other.slice(23), data.slice(23)));
  });

  await t.test('samples come back sample for sample, mono and stereo', async () => {
    for (const n of [1, 2]) {
      const channels = Array.from({ length: n }, (_, c) => Int16Array.from({ length: 5001 }, (_x, i) => Math.round(20000 * Math.sin(i * (c + 1) / 20))));
      const [back, list] = await inside(async () => { const k = await K.sendObject(io, K.fromAudio({ name: `Mine ${n}`, rate: 44100, channels }, Uint8Array.from({ length: 16 }, (_, i) => i * 13 + n)), ctx); return [K.toAudio(await K.readObject(io, K.RECORDING, k, ctx)), await K.readRecordings(io, ctx)]; });
      assert.deepEqual([back.name, back.rate, back.channels.length], [`Mine ${n}`, 44100, n]); assert.ok(back.channels.every((c, i) => same(c, channels[i])));
      assert.equal(list.length, n); assert.equal(list[n - 1].name, `Mine ${n}`);
    }
  });

  await t.test('what the pages ask without the contents mode: the open project, does it play, the names of the samples', async () => {
    const ask = async (at) => (await u.send([C.request(at, ctx)], { ticks: 5, any: true })).map((m) => C.parse(m)).find((m) => m?.kind === 'change' && m.at.join() === at.join())?.data[0];
    assert.equal(await ask([1, 0x10, 0x20]), 0); assert.ok(await ask([1, 0x10, 0x15]) < 8);
    assert.deepEqual((await K.readRecordings(io, ctx)).map((x) => x.name), ['Mine 1', 'Mine 2']);
    // the messages of Mute and Solo are taken
    for (const m of [...GROOVE.live.mute('t2', true, ctx), ...GROOVE.live.solo('t3', ctx)]) await u.send([m], { ticks: 5 });
    assert.equal(await ask([0x30, 0x52, 0x29]), 0x7d); assert.equal(await ask([0x30, 0x40, 0x68]), 4);
    for (const m of [...GROOVE.live.mute('t2', false, ctx), ...GROOVE.live.solo(null, ctx)]) await u.send([m], { ticks: 5 });
    assert.equal(await ask([0x30, 0x52, 0x29]), 0); assert.equal(await ask([0x30, 0x40, 0x68]), 0);
    // the pattern chosen on the page: every track takes it, 4 to 6 too
    for (const n of [1, 5, 0]) {
      const out = []; await GROOVE.patterns.play({ g: { client: { request: async (m) => ({ raw: (await u.send([Array.from(m)], { ticks: 5, any: true })).find((r) => C.parse(r)?.at?.join() === '1,16,21') }) } }, ctx, send: (m) => out.push(...m) }, await ask([1, 0x10, 0x15]), n);
      assert.ok(out.length >= 11); for (const m of out) await u.send([m], { ticks: 2 }); assert.deepEqual([await ask([0x30, 0x50, 0x0f]), await ask([0x30, 0x5a, 0x0f])], [n, n]);
    }
  });

  await t.test('a read that stops leaves the unit ready', async () => {
    let k = 0; const stop = { ...io, progress: () => { if (++k > 2) throw new Error('Stopped.'); } };
    await assert.rejects(K.inContents(stop, ctx, () => K.readObject(stop, K.PROJECT, 0, ctx)), /Stopped/);
    assert.ok(await inside(() => read(0)));
  });

  await t.test('pieces outside the mode and in a wrong order are refused', async () => {
    const piece = C.bulk([6, 0, 5], [0, 1, 0, 0, 1, 2, 3], ctx), status = async () => (await u.send([piece], { ticks: 300, any: true })).map((m) => C.parse(m)).find((m) => m.at[1] === 0x21)?.data[0];
    assert.equal(await status(), 9);
    assert.equal(await inside(async () => { io.send(piece); const m = C.parse(await io.waitFor((r) => C.parse(r)?.at[1] === 0x21, 500)); return m.data[0]; }), 7);
  });

  const FILE = new URL('../re/yamaha/seqtrak/backup-unit/contents-project-1.syx', import.meta.url);
  await t.test('a whole project with sounds and samples from a file', { skip: existsSync(FILE) ? false : 'needs a project saved from a unit' }, async () => {
    const parts = K.fromFile(new Uint8Array(readFileSync(FILE))), want = G.openProject(K.projectPart(parts));
    const back = await inside(async () => { await K.sendObject(io, K.toSlot(parts, 6), ctx); return read(6); });
    assert.ok(G.sameContents(G.openProject(K.projectPart(back)), want));
    const audio = (l) => l.filter((x) => x.at[0] === 10).map((x) => x.data.length).sort((a, b) => a - b);
    assert.deepEqual(audio(back), audio(parts));
  });
});
