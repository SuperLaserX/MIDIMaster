// Yamaha DTX-PRO / DTX-PROX: the editor against the unit's own program 2.10 in the project's emulator (tools/yamaha/dtxpro_emu.py with the image in
// re/; skipped without it). Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import def, { _test } from '../js/devices/defs/yamaha-dtxpro.js';
import * as P from '../js/devices/defs/yamaha-dtxpro-params.js';
import * as X from '../js/devices/defs/yamaha-dtxpro-files.js';
import * as MAP from '../js/devices/defs/yamaha-dtxpro-map.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const { F } = P, TOOL = fileURLToPath(new URL('../tools/yamaha/dtxpro_emu.py', import.meta.url)), IMAGE = fileURLToPath(new URL('../re/yamaha/dtxpro/out/Program.bin', import.meta.url)), skip = { skip: existsSync(TOOL) && existsSync(IMAGE) ? false : 'no DTX-PRO image or emulator here' };
const ctx = { deviceId: 0, channel: 9, data: {} }, object = (key) => def.objects.find((o) => o.key === key), list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]), same = (a, b, t = '') => assert.equal(a.length === b.length ? Array.from(a).flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} ${b[i]}`])).slice(0, 9).join(', ') : `length ${a.length} ${b.length}`, '', t);
let at = '', seed = 3; const random = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const valid = (p, v) => (p.key === '100000_14' && v < 30 ? 0 : v); // (a tempo of 1 to 29 is not taken)
const units = [], sleep = () => new Promise((r) => setTimeout(r, 0));
const split = (b) => { const out = []; let from = 0; b.forEach((v, i) => { if (v === 0xf7) { out.push(Uint8Array.from(b.subarray(from, i + 1))); from = i + 1; } }); return out; };
async function unit() {
  const p = spawn('python', [TOOL, IMAGE], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = []; units.push(p); createInterface({ input: p.stdout }).on('line', (l) => waiting.shift()?.(JSON.parse(l))); await new Promise((r) => waiting.push(r));
  const midi = async (m) => { const r = await new Promise((ok) => { waiting.push(ok); p.stdin.write(`m ${Buffer.from(Uint8Array.from(m)).toString('hex')}\n`); }); assert.ok(!r.error, `${r.error} ${at}`); return split(Buffer.from(r.out, 'hex')); };
  const block = async (b) => { const r = (await midi(F.ask(ctx, b.addr)))[0], x = r && F.parseBulk(r); assert.ok(x, `${b.base} ${b.i}: ${r ? Buffer.from(r).toString("hex") : "no answer"}`); return x.data; };
  const io = { progress() {}, waiting: [], waitFor: (match) => new Promise((ok) => { io.waiting.push({ match, ok }); }), send: (b) => { midi(b).then((out) => { for (const m of out) { const i = io.waiting.findIndex((w) => w.match(m)); if (i >= 0) io.waiting.splice(i, 1)[0].ok(m); } }); } }; // (an answer that nobody waits for ends the test)
  const room = (pages) => new Promise((ok) => { waiting.push(ok); p.stdin.write(`p ${pages}\n`); });
  return { io, room, midi, block, send: async (m) => { const out = []; for (const x of list(m)) out.push(...await midi(x)); await sleep(); return out; }, read: async (key) => { const d = new Uint8Array(F.KIND[key].size); for (const b of F.KIND[key].blocks) d.set(await block(b), b.at); return d; } };
}
test.after(() => { for (const p of units) p.stdin.end(); });
const shownIn = (d) => (p) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), other = (q) => { const { min, max } = paramRange(q); return q.options ? q.options[random(q.options.length)][0] : min + random(max - min + 1); };

test('DTX-PRO program: whole objects with values everywhere, then single changes, come back as they were sent', skip, async () => {
  const u = await unit(); assert.deepEqual((await u.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])).map((m) => Array.from(m)), [_test.IDENTITY]);
  for (const key of ['kit', 'trigger', 'click', 'system', 'training']) {
    const o = object(key), d = P.init(key), first = Uint8Array.from(d), plain = o.params.filter((p) => !p.loads), shown = shownIn(d);
    for (const p of plain) { const q = shown(p); if (!q.hidden) writeShown(d, p, valid(p, other(q)), ctx); }
    same(P.keep(key, Uint8Array.from(d)), d, key); await u.send(o.sendAll.build(d, ctx)); same(await u.read(key), d, `${key} whole`); assert.notEqual(Buffer.compare(Buffer.from(first), Buffer.from(d)), 0);
    let n = 0; for (const p of plain.filter((p, i) => i % 41 === 0 || plain.findIndex((q) => q.block.base === p.block.base && q.off === p.off) === i)) { const q = shown(p); if (q.hidden) continue; const v = valid(p, other(q)); if (readParam(d, p) === v) continue; writeShown(d, p, v, ctx); await u.send(o.sendParam(p, v, d, ctx)); n++; same(await u.block(p.block), d.subarray(p.block.at, p.block.at + p.block.len), p.key); }
    assert.ok(n > 5, `${key} ${n}`); same(await u.read(key), d, `${key}, all after single changes`);
  }
});

test('DTX-PRO program: kits and click sets are stored, named and selected; the presets have the names of the lists', skip, async () => {
  const u = await unit(), k = object('kit'), c = object('click'), d = k.setName(P.init('kit'), 'Emu kit'), x = c.setName(P.init('click'), 'Emu click'); d[P.padAt(3) + 2] = 77; d.set([1, 5], 0x14); d.set([11, 99], P.layerAt(4, 1) + 9);
  const name = async (kind, i) => P.nameIn((await u.midi(P.askName(kind, i)))[0], kind, i);
  for (const i of [0, 99, 100, 199]) { const out = await u.send(k.slots.store(1, i, ctx, d)); assert.ok(out.some(P.stored)); assert.equal(await name('kits', i), 'Emu kit'); await u.send(k.slots.recall(0, 5)); assert.equal(k.name(await u.read('kit')), MAP.KITS[5]); await u.send(k.slots.recall(1, i)); const got = await u.read('kit'); assert.equal(got[0], 0); same(got.subarray(1), d.subarray(1), `kit ${i}`); assert.deepEqual(Array.from((await u.read('now')).slice(2, 4)), [i < 100 ? 1 : 2, i % 100]); }
  for (const i of [0, 69]) { await u.send(k.slots.recall(0, i)); assert.equal(k.name(await u.read('kit')), MAP.KITS[i]); }
  assert.ok((await u.send(c.slots.store(0, 29, ctx, x))).some(P.stored)); assert.equal(await name('clicks', 29), 'Emu click'); await u.send(c.slots.recall(0, 2)); assert.notEqual(c.name(await u.read('click')), 'Emu click'); await u.send(c.slots.recall(0, 29)); const got = await u.read('click'); same(got.subarray(1), x.subarray(1));
});

test('DTX-PRO program: what a setting loads is what the editor reads again, and nothing more', skip, async () => {
  const u = await unit(), kinds = { kit: P.init('kit'), trigger: P.init('trigger'), click: P.init('click'), system: P.init('system') };
  for (const [key, d] of Object.entries(kinds)) {
    const o = object(key); await u.send(F.toMessages(key, ctx, d, null)); let data = await u.read(key); same(data, d, key);
    const all = o.params.filter((p) => p.loads), some = all.filter((p, i) => all.findIndex((q) => q.block.base === p.block.base && q.off === p.off) === i || i % 37 === 0);
    for (const p of some) for (let k = 0; k < 2; k++) {
      const v = other(shownIn(data)(p)); if (v === readParam(data, p)) continue; const mine = Uint8Array.from(data); writeShown(mine, p, v, ctx); at = `${p.key} = ${v}`; await u.send(o.sendParam(p, v, mine, ctx)); data = await u.read(key);
      const free = new Set(p.loads[1]); assert.equal(readParam(data, p), v, p.key);
      for (const b of F.KIND[key].blocks) if (!free.has(b)) same(data.subarray(b.at, b.at + b.len), mine.subarray(b.at, b.at + b.len), `${p.key} = ${v}: ${b.base} ${b.i}`);
    }
  }
});

test('DTX-PRO program: messages with a fault in the header do nothing; every device number is answered', skip, async () => {
  const u = await unit(), b = F.KIND.kit.blocks[0], was = await u.block(b), good = F.change(ctx, [0x10, 0, 0x20], [was[0x20] ^ 1]);
  for (const [i, v] of [[1, 0x41], [3, 0x7e], [4, 0x18]]) { await u.midi(Array.from(good, (x, k) => (k === i ? v : x))); same(await u.block(b), was, `${i}`); assert.deepEqual(await u.midi(F.ask(ctx, b.addr).map((x, k) => (k === i ? v : x))), []); }
  await u.midi(good); assert.equal((await u.block(b))[0x20], was[0x20] ^ 1); assert.equal((await u.midi(F.ask({ deviceId: 5 }, b.addr))).length, 1);
});

/** A WAV file with a sine; bits 16 or 24. */
const wav = (n, ch = 1, rate = 44100, bits = 16, loop = null) => { const k = bits / 8, size = n * ch * k, b = new Uint8Array(44 + size + (loop ? 68 : 0)), v = new DataView(b.buffer), put = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); }); put(0, 'RIFF'); v.setUint32(4, b.length - 8, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * k, true); v.setUint16(32, ch * k, true); v.setUint16(34, bits, true); put(36, 'data'); v.setUint32(40, size, true); for (let i = 0; i < n * ch; i++) v.setInt16(44 + i * k + k - 2, 20000 * Math.sin(i / 9), true); if (loop) { const o = 44 + size; put(o, 'smpl'); v.setUint32(o + 4, 60, true); v.setUint32(o + 36, 1, true); v.setUint32(o + 52, loop[0], true); v.setUint32(o + 56, loop[1], true); } return b; };

test('DTX-PRO program: waves go into user voices and come back as they were sent; an old one is replaced; without room it comes back', skip, async () => {
  const u = await unit(), { io } = u, one = (await X.fitWave(wav(20000))).bytes, two = (await X.fitWave(wav(3000, 2, 48000, 24))).bytes, three = (await X.fitWave(wav(2000, 1, 44100, 16, [161, 1599]))).bytes; at = 'waves';
  await X.session(io, async () => {
    await X.writeWave(io, 0, 0, one, 'SNARE'); same(await X.readWave(io, 0, 0), one); await X.writeWave(io, 0, 9, two, 'SNARE HARD'); await X.writeWave(io, 99, 0, three, 'LOOP'); await X.writeWave(io, 0, 0, three, 'NEW');
    const l = await X.listWaves(io); assert.deepEqual(l.voices.flatMap((t, i) => (t ? [[i, t]] : [])), [[0, 'SNARE'], [99, 'LOOP']]); assert.deepEqual(l.waves.map((w) => [w.voice, w.layer, w.name, w.low, w.high]), [[0, 0, 'NEW', 1, 127], [0, 9, 'SNARE HARD', 1, 127], [99, 0, 'LOOP', 1, 127]]);
    const plain = io.waitFor; let n = 0; io.waitFor = (match) => plain((m) => { const p = P.parseApp(m); if (p?.a === 2 && p.b === 8 && ++n === 1) m[60] ^= 1; return match(m); }); // (a damaged part is asked for again)
    const back = await X.readWave(io, 0, 0), x = X.wavOf(back), y = X.wavOf(three); same(x.sound, y.sound); assert.deepEqual(x.loop, [161, 1599]); assert.ok(n > 1); assert.ok(X.sameSound(two, await X.readWave(io, 0, 9)));
    await u.room(12); await assert.rejects(X.writeWave(io, 0, 0, one, 'BIG'), /no room.*old wave is in its place/); assert.ok(X.sameSound(three, await X.readWave(io, 0, 0)));
  });
});

test('DTX-PRO program: a kit file brings its waves to free user voices of another unit; all kits and everything replace', skip, async () => {
  const a = await unit(), b = await unit(), w = (await X.fitWave(wav(1600))).bytes, v = (await X.fitWave(wav(640))).bytes, k = object('kit'), d = k.setName(P.init('kit'), 'With wave'); d.set([12, 7], P.layerAt(0, 0) + 0x10); at = 'files'; let kit, all, kits, trig;
  await X.session(a.io, () => X.writeWave(a.io, 6, 0, w, 'KICKER')); await a.send(k.slots.store(1, 4, ctx, d)); await X.session(a.io, async () => { kit = await X.readBin(a.io, X.ONE_KIT, 4); all = await X.readBin(a.io, X.ALL); kits = await X.readBin(a.io, X.ALL_KITS); trig = await X.readBin(a.io, X.TRIGGER); });
  const t = P.setName('trigger')(P.init('trigger'), 'Mine'); await X.session(b.io, async () => { await X.storeTrigger(b.io, t); same(X.readFile(await X.readBin(b.io, X.TRIGGER)).triggers[0].data.subarray(1), t.subarray(1)); });
  const f = X.readFile(kit), kept = f.kits[0].data; same(kept.subarray(1), d.subarray(1)); assert.deepEqual([f.kits[0].no, f.waves], [4, [{ name: 'KICKER', frames: 1600, channels: 1, rate: 44100 }]]); assert.deepEqual([X.readFile(all).kits.length, X.readFile(all).clicks.length, X.readFile(kits).kits.length, X.readFile(trig).triggers.length], [200, 30, 200, 1]);
  await X.session(b.io, async () => { await X.writeWave(b.io, 6, 0, v, 'OWN'); await X.writeBin(b.io, X.ONE_KIT, 8, kit, 'Kit'); const l = await X.listWaves(b.io); assert.deepEqual(l.waves.map((x) => x.name).sort(), ['KICKER', 'OWN']); const own = l.waves.find((x) => x.name === 'KICKER').voice; assert.notEqual(own, 6); assert.deepEqual(X.voicesOf(X.readFile(await X.readBin(b.io, X.ONE_KIT, 8)).kits[0].data), [own + 1]); assert.ok(X.sameSound(w, await X.readWave(b.io, own, 0))); });
  for (const [kind, file] of [[X.ALL_KITS, kits], [X.ALL, all], [X.TRIGGER, trig]]) await X.session(b.io, async () => { await X.writeBin(b.io, kind, 0, file, 'File'); const l = await X.listWaves(b.io); assert.deepEqual(l.waves.map((x) => [x.voice, x.name]), [[6, 'KICKER']], X.KINDS[kind][1]); same(X.readFile(await X.readBin(b.io, X.ONE_KIT, 4)).kits[0].data, kept); });
});
