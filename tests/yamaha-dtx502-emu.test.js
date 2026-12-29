// Yamaha DTX502: the editor against the unit's own operating system 1.30 in the project's emulator (tools/yamaha/dtx502_emu.mjs with the image in re/;
// skipped without it). Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { _test } from '../js/devices/defs/yamaha-dtx502.js';
import * as P from '../js/devices/defs/yamaha-dtx502-params.js';
import * as X from '../js/devices/defs/yamaha-dtx502-files.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const { F } = P, TOOL = new URL('../tools/yamaha/dtx502_emu.mjs', import.meta.url), emu = existsSync(TOOL) ? await import(TOOL.href) : null, skip = { skip: emu?.available() ? false : 'no DTX502 image or emulator here' };
const ctx = { deviceId: 0, channel: 9, data: {} }, object = (key) => def.objects.find((o) => o.key === key), list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]), same = (a, b, t = '') => assert.equal(a.length === b.length ? Array.from(a).flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} ${b[i]}`])).slice(0, 9).join(', ') : `length ${a.length} ${b.length}`, '', t);
let seed = 3; const random = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const units = []; const unit = async () => {
  const e = await emu.start(); units.push(e);
  return { e, send: async (m) => { for (const x of list(m)) await e.midi(x); }, block: async (b) => F.parseBulk((await e.midi(F.ask(ctx, b.addr)))[0]).data, read: async (key) => { const d = new Uint8Array(F.KIND[key].size); for (const b of F.KIND[key].blocks) d.set(F.parseBulk((await e.midi(F.ask(ctx, b.addr)))[0]).data, b.at); return d; } };
};
test.after(() => { for (const e of units) e.end(); });
const wav = (rate, bits, ch, n) => {
  const w = bits / 8, b = new Uint8Array(44 + n * ch * w), v = new DataView(b.buffer), put = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  put(0, 'RIFF'); v.setUint32(4, b.length - 8, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * w, true); v.setUint16(32, ch * w, true); v.setUint16(34, bits, true); put(36, 'data'); v.setUint32(40, n * ch * w, true);
  for (let i = 0; i < n * ch; i++) { const x = Math.round(Math.sin(i / 9) * 0.6 * 2 ** (bits - 1)); for (let k = 0; k < w; k++) b[44 + i * w + k] = x >> (8 * k) & 255; }
  return b;
};
const song = () => Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, 12, 0, 0x99, 38, 100, 0x60, 0x89, 38, 0, 0, 0xff, 0x2f, 0]);

test('DTX502 OS: whole objects with values everywhere, then single changes, come back as they were sent', skip, async () => {
  const u = await unit(); await u.send(_test.select.kit(60));
  for (const key of ['kit', 'trigger', 'click', 'system', 'effects', 'songs']) {
    const o = object(key), d = P.init(key), first = Uint8Array.from(d), plain = o.params.filter((p) => !p.loads), shown = (p) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
    const other = (p) => { const q = shown(p), { min, max } = paramRange(q); return q.options ? q.options[random(q.options.length)][0] : min + random(max - min + 1); };
    for (const p of plain) { if (!shown(p).hidden) writeShown(d, p, other(p), ctx); }
    await u.send(F.toMessages(key, ctx, d, null)); same(await u.read(key), d, `${key} whole`); assert.notEqual(Buffer.compare(Buffer.from(first), Buffer.from(d)), 0);
    let n = 0; for (const p of plain.filter((_, i) => i % Math.ceil(plain.length / 60) === 0)) { if (shown(p).hidden) continue; const v = other(p); if (readParam(d, p) === v) continue; writeShown(d, p, v, ctx); await u.send(o.sendParam(p, v, d, ctx)); n++; same(await u.block(p.block), d.subarray(p.block.at, p.block.at + p.block.len), p.key); }
    assert.ok(n > 5, `${key} ${n}`); same(await u.read(key), d, key);
  }
});

test('DTX502 OS: a pad type loads the values that the editor shows; a voice set, a click sound and a link load theirs', skip, async () => {
  const u = await unit(), t = object('trigger'), d = P.init('trigger'), type = t.params.find((p) => p.key.startsWith('t2_') && p.off === 0); await u.send(F.toMessages('trigger', ctx, d, null));
  for (const v of [0, 13, 27, 40, 49, 37]) { writeShown(d, type, v, ctx); await u.send(t.sendParam(type, v, d, ctx)); same(await u.read('trigger'), d, `type ${v}`); }
  const k = object('kit'), kit = await u.read('kit'), set = k.params.find((p) => p.key === 'i0_150000_01'); writeShown(kit, set, 9, ctx); await u.send(k.sendParam(set, 9, kit, ctx)); const after = await u.read('kit'); assert.notEqual(Buffer.compare(Buffer.from(after), Buffer.from(kit)), 0); assert.equal(after[P.inputAt(0) + 1], 9);
  const c = object('click'), x = await u.read('click'), sound = c.params.find((p) => p.key === '280000_09'); writeShown(x, sound, 2, ctx); await u.send(c.sendParam(sound, 2, x, ctx)); const y = await u.read('click'); assert.notDeepEqual(Array.from(y), Array.from(x));
});

test('DTX502 OS: kits, trigger setups and click sets are stored and selected; the message that keeps them writes the memory', skip, async () => {
  const u = await unit(), of = { kit: 73, trigger: 20, click: 9 };
  for (const [key, no] of Object.entries(of)) {
    const o = object(key), d = o.setName(P.init(key), 'Emu 1'), [bank, slot] = key === 'kit' ? [1, no - 50] : key === 'trigger' ? [1, no - 14] : [0, no], out = o.slots.store(bank, slot, ctx, d); assert.deepEqual(out.at(-1), _test.KEEP);
    await u.send(out.slice(0, -1)); await u.send(_test.select[key](no === 9 ? 3 : no - 1)); assert.notEqual(o.name(await u.read(key)), 'Emu 1'); await u.send(o.slots.recall(bank, slot, ctx)); same(await u.read(key), d, key);
  }
  for (const m of [[0xc9, 7], [0xb9, 0, 125], [0xb9, 32, 1], [0xc9, 4]]) await u.e.midi(m); assert.equal((await u.read('now'))[1], 4); assert.deepEqual((await u.e.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])).map((m) => Array.from(m)), [_test.IDENTITY]);
});

test('DTX502 OS: messages with a fault in the header do nothing and get no answer', skip, async () => {
  const u = await unit(), b = F.KIND.kit.blocks[0], was = await u.block(b), good = F.change(ctx, [0x10, 0, 0x0e], [was[0x0e] ^ 1]), bulk = F.bulk(ctx, b.addr, Uint8Array.from(was, (v, i) => (i === 0x0e ? v ^ 1 : v)));
  for (const [i, v] of [[1, 0x41], [3, 0x7e], [4, 0x19]]) { for (const m of [good, bulk]) { await u.e.midi(Array.from(m, (x, k) => (k === i ? v : x))); same(await u.block(b), was, `${i}`); } assert.deepEqual(await u.e.midi(F.ask(ctx, b.addr).map((x, k) => (k === i ? v : x))), []); }
  await u.e.midi(good); assert.equal((await u.block(b))[0x0e], was[0x0e] ^ 1);
});

test('DTX502 OS: waves, songs, kits with what they use and the whole memory go into the unit and come back byte for byte', skip, async () => {
  const a = await unit(), b = await unit(), io = a.e.io, whole = wav(44100, 16, 1, 3000), made = (await X.toWave(wav(48000, 24, 2, 2500))).bytes; let kit, mem, back;
  await X.session(io, async () => {
    await X.writeWave(io, 0, whole, 'ONE.WAV'); await X.writeWave(io, 4, made, 'TWO.WAV'); await X.writeSong(io, 60, song(), 'SONG.MID'); await assert.rejects(X.writeWave(io, 0, whole, 'X.WAV'), /in use/);
    assert.deepEqual((await X.listWaves(io)).map((w) => [w.no, X.plainName(w.name), w.size]), [[0, 'ONE', whole.length], [4, 'TWO', made.length]]); assert.deepEqual((await X.listSongs(io)).map((w) => [w.no, X.plainName(w.name)]), [[60, 'SONG']]); assert.equal((await X.room(io)).files, 107);
  });
  assert.equal(X.plainName(X.nameIn((await a.e.midi(X.askName(ctx, 0x7a, 4)))[0], 0x7a, 4).name), 'TWO');
  const d = P.setName('kit')(P.init('kit'), 'With wave'); d.set([7, 1], P.layerAt(0, 0)); d.set([7, 5], P.layerAt(6, 0)); d.set([8, 61], P.layerAt(3, 0)); await a.send(F.toMessages('kit', ctx, d, null)); await a.send(_test.store('kit', 57));
  await X.session(io, async () => { kit = X.readFile(await X.readKit(io, 57)); mem = await X.readMemory(io); }); same(kit.kits[0].data, d); same(kit.waves[0].bytes, whole); same(kit.waves[1].bytes, made); same(kit.songs[0].bytes, song()); assert.equal(X.missing(kit).text, '');
  const m = X.readFile(mem); same(m.waves[1].bytes, made); same(m.songs[0].bytes, song()); same(m.kits[7].data, d); assert.deepEqual([m.kits.length, m.triggers.length, m.clicks.length], [50, 16, 30]);
  await X.session(b.e.io, async () => { assert.equal(await X.kitFits(b.e.io, 60, kit.bytes), 0); await X.writeKit(b.e.io, 60, kit.bytes); back = X.readFile(await X.readKit(b.e.io, 60)); }); same(back.kits[0].data, d); same(back.waves[0].bytes, whole);
  const changed = X.putObject(m, 'click', m.clicks[2], P.setName('click')(P.init('click'), 'MINE')); await X.session(b.e.io, () => X.writeMemory(b.e.io, changed.bytes)); await X.session(b.e.io, async () => { mem = await X.readMemory(b.e.io); }); same(mem, changed.bytes);
});
