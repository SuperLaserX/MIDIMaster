// The VP-9000 editor with its demo unit: pages, messages, what is never sent, the guarded sends, translators, its disks and WAV files.
// What its own OS does with them is in roland-vp9000-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
import def, { simulate } from '../js/devices/defs/roland-vp9000.js';
import varios from '../js/devices/defs/roland-varios-base.js';
import * as D from '../js/devices/defs/roland-vp9000-data.js';
import * as F from '../js/devices/defs/roland-vp9000-wav.js';
import { DiskImage } from '../js/devices/defs/roland-vp9000-disk.js';
import { fromList, fromImage, survey, toFiles, takeFiles, demoStore } from '../js/devices/defs/roland-vp9000-page.js';
import { dt1 } from '../js/core/midi/roland.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { openFiles } from '../js/core/sample/keep.js';
import { parseWav, writeWav } from '../js/core/wav.js';
import { noteName } from '../js/devices/defs/roland-vsynthxt.js';
import { mixed, encodedWav, emptyDisk } from './helpers/roland-vp9000-files.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore());
const [perfO, sampleO, tplO, sysO] = def.objects, ctx = { deviceId: 0x10, data: {} }, M = D.MODEL, u8 = (m) => Uint8Array.from(m), eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ');
function api(obj, { yes = true, sim = simulate() } = {}) {
  const sent = [], said = [], asked = [], hear = (m) => (sim.handle(u8(m)) || []).map(u8);
  const client = { send: async (m) => { sent.push(Array.from(m)); return hear(m); }, request: async (m, { collect }) => { sent.push(Array.from(m)); const out = hear(m); if (!out.length) throw new Error('No reply'); for (const r of out) collect({ raw: r }, r); } };
  const a = { data: obj.init(), ctx, setData: (d) => { a.data = d; }, toast: (t) => said.push(t), confirm: async (t, q) => { asked.push(q); return yes; } }; a.g = { client, objectData: {}, setBusy: () => {} }; return { a, sim, sent, said, asked };
}

test('every address has one parameter, inside its block; the lists of samples reach 1024', () => {
  for (const o of def.objects) { const seen = new Uint8Array(o.size); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); for (const p of o.params) if (!p.derived) for (let i = 0; i < D.lenOf(p); i++) { assert.equal(seen[p.offset + i], 0, p.key); seen[p.offset + i] = 1; } }
  const gaps = (o, from, n) => { const has = new Set(o.params.filter((p) => !p.derived).flatMap((p) => D.range(D.lenOf(p), (i) => p.offset + i))); return D.range(n, (i) => i).filter((i) => !has.has(from + i)); };
  assert.deepEqual(gaps(perfO, D.partAt(2), 0x62), []); assert.deepEqual(gaps(perfO, D.keyAt(3, 4), 0x0d), []); assert.deepEqual(gaps(perfO, 0, 0x68), []); assert.deepEqual(gaps(sampleO, D.S, 0x2c), []); assert.deepEqual(gaps(sampleO, D.W, D.WAVE), []); assert.deepEqual(gaps(sysO, 0, D.SYSTEM), []); assert.deepEqual(gaps(tplO, 6, D.TEMPLATE - 6), []);
  const p = perfO.params.find((x) => x.key === 'p2_sample'), d = perfO.init(); writeParam(d, p, 1000); assert.equal(readParam(d, p), 1000); assert.deepEqual([...d.slice(D.partAt(2), D.partAt(2) + 2)], [7, 104]); assert.equal(p.options.length, 1024); assert.equal(D.sampleNo(1000), '1001');
});

test('the keys of a phrase map: all, the white ones, the black ones', () => {
  const d = perfO.init(), note = perfO.params.find((p) => p.key === 'p0m11_note'), shows = () => note.dynamic(d).options[0][1]; assert.equal(shows(), 'B3'); d[D.partAt(0) + 0x60] = 1; assert.equal(shows(), 'G4'); d[D.partAt(0) + 0x60] = 2; assert.equal(shows(), noteName(75)); assert.equal(D.mapNote(d, 0, 0), 49); assert.equal(D.mapNote(d, 0, 11), 75);
});

test('a performance, the system, a template and a sample: read, sent, dumped and read again', async () => {
  const x = api(perfO), want = mixed(perfO); for (const m of perfO.sendAll.build(want, ctx)) x.sim.handle(u8(m)); const got = await perfO.fetch(x.a); for (const p of perfO.params) if (!p.readOnly) assert.equal(readParam(got, p), readParam(want, p), p.key); assert.equal(x.sent.length, 79);
  const s = mixed(sysO); for (const m of sysO.sendAll.build(s, ctx)) x.sim.handle(u8(m)); eq(await sysO.fetch(x.a), s); assert.ok(sysO.sendAll.build(s, ctx).every((m) => m[9] + m.length - 12 <= 0x23), 'nothing above 22h');
  const t = tplO.nameField.set(mixed(tplO), 'Vocal'); for (const m of tplO.slots.store(0, 15, ctx, t)) x.sim.handle(u8(m)); eq(await tplO.slots.fetch(x.a, 0, 15), t); assert.equal(await tplO.slots.fetchName(x.a, 0, 15), 'Vocal');
  for (const [o, d] of [[perfO, want], [sysO, s], [tplO, t], [sampleO, (() => { const q = mixed(sampleO); D.put7(q, 0, 2, 700); return q; })()]]) { const bytes = u8(o.toSyx(d, ctx)), msgs = []; let a = 0; while (a < bytes.length) { const e = bytes.indexOf(0xf7, a) + 1; msgs.push(bytes.slice(a, e)); a = e; } eq(o.fromSyx(msgs), d, o.key); const items = def.libraryItems(msgs); assert.equal(items.length, 1); assert.equal(items[0].object, o.key); }
});

test('names: only the samples that exist are asked for; bank select and program change choose one', async () => {
  const x = api(sampleO); assert.equal(await sampleO.slots.fetchName(x.a, 0, 2), 'DEMO BASS'); const n = x.sent.length; for (let i = 5; i < 60; i++) assert.equal(await sampleO.slots.fetchName(x.a, 0, i), D.NOWAVE); assert.equal(x.sent.length, n);
  assert.deepEqual(sampleO.slots.recall(3, 5, ctx), [[0xb0, 0, 70], [0xb0, 32, 3], [0xc0, 5]]); for (const m of sampleO.slots.recall(3, 5, ctx)) x.sim.handle(u8(m)); const d = await perfO.fetch(x.a); assert.equal(D.bits7(d, D.partAt(0), 2), 3 * 128 + 5);
});

test('the settings of a sample go with a copy, a question and a check, and come back', async () => {
  const x = api(sampleO); x.a.data = await sampleO.slots.fetch(x.a, 0, 1); const was = Uint8Array.from(x.a.data), act = (l) => sampleO.actions.find((a) => a.label === l); writeParam(x.a.data, sampleO.params.find((p) => p.key === 'gain'), 9); writeParam(x.a.data, sampleO.params.find((p) => p.key === 'tempo'), 933333);
  assert.equal(await act('Send to sample').run(x.a), true); assert.match(x.asked[0], /Level: Wave Gain, Original Tempo/); assert.equal((await sampleO.fetch(x.a))[D.S], 9); assert.equal(await act('Put back').run(x.a), true); eq(await sampleO.fetch(x.a), was);
  const no = api(sampleO, { yes: false }); no.a.data = await sampleO.slots.fetch(no.a, 0, 1); no.a.data[D.S] = 5; assert.equal(await act('Send to sample').run(no.a), false); assert.ok(no.sent.every((m) => m[5] === 0x11));
  const v = api(sampleO, { sim: varios.simulate() }); await assert.rejects(sampleO.slots.fetch(v.a, 0, 1), /VariOS/); // a VariOS answers with other lengths
});

test('before a store the editor copies what goes, and puts it back', async () => {
  const x = api(tplO), was = await tplO.slots.fetch(x.a, 0, 3), msgs = tplO.slots.store(0, 3, ctx, mixed(tplO)); assert.equal(await def.beforeWrite(x.a, msgs), true); for (const m of msgs) x.sim.handle(u8(m)); assert.notDeepEqual([...(await tplO.slots.fetch(x.a, 0, 3))], [...was]); const back = tplO.actions[0]; assert.equal(back.disabled(x.a.g), null); assert.equal(await back.run(x.a), true); eq(await tplO.slots.fetch(x.a, 0, 3), was);
  const dead = api(tplO, { sim: { handle: () => [] } }); assert.equal(await def.beforeWrite(dead.a, msgs), false); assert.match(dead.said[0], /Nothing was sent/);
});

test('never sent: the request that damages the memory, and the maker\'s own messages', () => {
  const start = (n, type) => dt1(M, 0x10, [0x50, 0, 0, 0], [n >> 7, n & 127, type]); for (const t of [4, 7, 100]) assert.ok(def.neverSend(u8(start(3, t)))); for (const t of [0, 1, 2, 3, 5, 6]) assert.equal(def.neverSend(u8(start(3, t))), null);
  assert.ok(def.neverSend(u8([0xf0, 0x41, 0x10, 0, 0x11, 0x12, 0x7f, 0x70, 0, 0, 0, 0xf7]))); assert.ok(def.neverSend(u8(dt1(M, 0x10, [0x50, 0, 0, 2], [4])))); assert.ok(def.skipOnSend(u8(start(3, 4)))); assert.match(def.skipOnSend(u8(dt1(M, 0x10, [0x20, 1, 0, 0], [1]))), /Samples page/); assert.equal(def.skipOnSend(u8(dt1(M, 0x10, [1, 1, 0, 0], [32]))), null);
});

test('translators: a sample and a performance come back whole; a VariOS sample keeps its settings', () => {
  const s = mixed(sampleO), back = sampleO.fromCommon(sampleO.toCommon(s), sampleO.init()).data; for (const p of D.WRITABLE) if (p.section === 'sample') assert.equal(readParam(back, p), readParam(s, p), p.key); const q = mixed(perfO); eq(perfO.fromCommon(perfO.toCommon(q)).data, q);
  const vs = varios.objects[1], v = vs.init(); writeParam(v, vs.params.find((p) => p.key === 'robot'), 100); writeParam(v, vs.params.find((p) => p.key === 'human'), 18); writeParam(v, vs.params.find((p) => p.key === 'fadeOut'), 99); const r = sampleO.fromCommon(vs.toCommon(v), sampleO.init()).data, g = (k) => readParam(r, sampleO.params.find((p) => p.key === k)); assert.deepEqual([g('robot'), g('human'), g('fadeOut')], [1, 7, 99]);
  const c = varios.objects[0].toCommon(varios.objects[0].init()), p = perfO.fromCommon(c); assert.equal(readParam(p.data, perfO.params.find((x) => x.key === 'p3_channel')), 3);
});

// ------------------------------------------------------------------ disks
test('files of the unit: settings in and out, a plain WAV with the loop, the same bytes again', async () => {
  const b = encodedWav(), d = F.settingsOf(b, D.initSound(), 'Voice'); eq(F.withSettings(b, d), b); assert.deepEqual([d[D.W + 5], d[D.W + 4], d[D.W + 6], d[D.W + 7], d[D.W + 9], D.bits7(d, D.W, 4)], [3, 1, 62, 38, 1, 1234567]); const g = (k) => readParam(d, sampleO.params.find((p) => p.key === k)); assert.equal(g('tuning'), 4412); assert.equal(g('events'), 3); assert.equal(g('loopEnd'), 1900);
  const w = F.plainWav(b), p = parseWav(w.buffer); assert.deepEqual([p.sampleRate, p.channels.length, p.frames, p.loop], [44100, 2, 3000, { start: 10, end: 1900 }]); assert.equal(F.parse(w).chunks.vmdl, undefined); const k = F.keep(b, 'Voice.wav', F.fileName('SAM', 'Voice')); eq(F.restore(k, w), b); const x = w.slice(); x[100]++; assert.equal(F.restore(k, x), null); assert.equal(F.plainWav(encodedWav({ code: 'RDAC' })), null);
  const n = await F.fromSound(x, b), m = F.parse(n.bytes); assert.equal(m.encoded, false); eq(F.settingsOf(n.bytes).slice(D.S, D.S + 0x2c), d.slice(D.S, D.S + 0x2c)); const lo = await F.fromSound(new Uint8Array(writeWav([new Int16Array(4000).fill(5)], 12345))); assert.equal(F.parse(lo.bytes).rate, 15000); assert.match(lo.text, /12345 Hz changed to 15000/);
  assert.equal(F.fileName('RAW', 'Kick 1'), 'VP9RAWKick 1         .WAV'); assert.deepEqual(F.named('a/VP9SAMKick 1         .WAV'), { kind: 'SAM', name: 'Kick 1' }); assert.deepEqual(F.named('x.wav'), { kind: '', name: 'x' }); assert.equal(F.named('x.txt'), null);
  const q = mixed(perfO), file = new Uint8Array(F.PFMSIZE).fill(65), o = F.writePfm(file, q); eq(F.readPfm(o), q); eq(F.writePfm(o, F.readPfm(o)), o); eq(o.slice(F.PFM), file.slice(F.PFM)); assert.equal(F.pfmNames(o).length, 1024);
});

test('disk images of all DOS kinds: files put, replaced and removed; every other file stays', async () => {
  const seven = 'C:/Program Files/7-Zip/7z.exe';
  for (const kind of [{ bits: 12, clusters: 900, spc: 1 }, { bits: 16, clusters: 4500, spc: 2, mbr: 63 }, { bits: 32, clusters: 65600, spc: 1, mbr: 63 }]) {
    let d = await DiskImage.open(new Blob([emptyDisk(kind)]), 'x.img'); const want = new Map(), empty = d.free;
    for (let i = 0; i < 60; i++) { const n = i % 3 ? F.fileName('SAM', `Sound ${i}`) : `F${i}.WAV`, b = u8(D.range(200 + i * 91, (k) => (k * 7 + i) & 255)); await d.put(n, b); want.set(n, b); if (i % 4 === 3) { const k = [...want.keys()][i % want.size]; assert.equal(await d.remove(k), true); want.delete(k); } if (i % 6 === 5) { const k = [...want.keys()][0], c = u8(D.range(3000, (x) => (x + i) & 255)); await d.put(k, c); want.set(k, c); } if (i % 20 === 19) d = await DiskImage.open(d.blob(), 'x.img'); }
    const blob = d.blob(); d = await DiskImage.open(blob, 'x.img'); assert.deepEqual((await d.files()).map((f) => f.path).sort(), [...want.keys()].sort()); for (const [k, b] of want) eq(await d.read(k), b, k); const used = new Set(); for await (const f of d.v.walk()) for (const c of d.v.chain(f.entry.cluster)) { assert.ok(!used.has(c)); used.add(c); }
    assert.equal((empty - d.free) / d.v.clusterSize, used.size + (kind.bits === 32 ? d.v.chain(2).length - 1 : 0)); const all = new Uint8Array(await blob.arrayBuffer()), v = d.v; eq(all.slice(v.fatOffset, v.fatOffset + v.fatBytes), all.slice(v.fatOffset + v.fatBytes, v.fatOffset + 2 * v.fatBytes)); await assert.rejects(d.put('big.wav', new Uint8Array(d.free + 1)), /not enough room/);
    if (fs.existsSync(seven) && process.env.TEMP) { const p = `${process.env.TEMP}/vp9000-${process.pid}-${kind.bits}.img`; fs.writeFileSync(p, all.slice((kind.mbr || 0) * 512)); try { assert.match(execFileSync(seven, ['t', p], { encoding: 'utf8' }), /Everything is Ok/); } finally { fs.unlinkSync(p); } }
    for (const k of want.keys()) await d.remove(k); assert.equal(empty - d.free, kind.bits === 32 ? (d.v.chain(2).length - 1) * 512 : 0);
  }
});

test('samples of a disk as WAV files, both ways', async () => {
  const image = await DiskImage.open(new Blob([emptyDisk({ bits: 16, clusters: 4500, spc: 2 })]), 'zip.img'), files = [[F.fileName('SAM', 'Voice'), encodedWav()], [F.fileName('SAM', 'Packed'), encodedWav({ code: 'RDAC' })], [F.fileName('RAW', 'Hit'), F.demoWav(new Int16Array(500).fill(900))], [F.fileName('PFM', 'Set'), F.writePfm(new Uint8Array(F.PFMSIZE).fill(32), perfO.init())]]; for (const [n, b] of files) await image.put(n, b);
  for (const store of [await fromImage(image.blob(), 'zip.img'), fromList(files.map(([path, bytes]) => ({ path, bytes })), 'list')]) {
    const rows = await survey(store); assert.deepEqual(rows.map((r) => `${r.kind} ${r.name}`), ['PFM Set', 'RAW Hit', 'SAM Packed', 'SAM Voice']); const out = await toFiles(store, rows); assert.deepEqual(out.left, ['Packed']); assert.deepEqual(out.files.map((f) => f.name), ['Hit.wav', 'Voice.wav', F.SIDECAR]);
    let r = await takeFiles(store, await openFiles(out.files, F.readSide, true)); assert.equal(r.same, 2); assert.equal(store.changed, false);
    const w = out.files[1].bytes.slice(), at = F.parse(w).chunks.data[0]; w[at + 40] ^= 0x55; r = await takeFiles(store, await openFiles([out.files[2], { name: 'Voice.wav', bytes: w }, { name: 'New one.wav', bytes: new Uint8Array(writeWav([new Int16Array(700).fill(99)], 32000)) }], F.readSide, true)); assert.deepEqual(r.changed, ['Voice']); assert.deepEqual(r.added, ['New one']); assert.equal(store.changed, true);
    const names = (await store.files()).map((f) => f.path); assert.ok(names.includes(F.fileName('RAW', 'Voice')) && !names.includes(F.fileName('SAM', 'Voice')) && names.includes(F.fileName('RAW', 'New one'))); eq(F.settingsOf(await store.read(F.fileName('RAW', 'Voice'))).slice(D.S, D.S + 0x2c), F.settingsOf(files[0][1]).slice(D.S, D.S + 0x2c)); eq(await store.read(files[1][0]), files[1][1]);
    r = await takeFiles(store, await openFiles([out.files[1], out.files[2]], F.readSide, true)); assert.deepEqual(r.back, ['Voice']); eq(await store.read(files[0][0]), files[0][1]);
  }
  const demo = await demoStore(); assert.equal((await survey(demo)).length, 5);
});
