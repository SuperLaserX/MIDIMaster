// The Yamaha A4000 and A5000 editors against the units' own OS 1.50, run by tools/yamaha/a5000_emu.mjs: what they send goes into the serial receiver
// of the OS, what comes back is what the OS sent. Skipped without the OS in re/yamaha/a3k (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
import { readParam } from '../js/core/model/memmap.js';
import { desk } from './helpers/a3000-desk.js';
import { A3000, A4000, A5000 } from '../js/devices/defs/yamaha-aseries-models.js';
import { make } from '../js/devices/defs/yamaha-aseries.js';
import { make as wire } from '../js/devices/defs/yamaha-aseries-wire.js';
import { make as paramsOf } from '../js/devices/defs/yamaha-aseries-params.js';
import { make as soundOf } from '../js/devices/defs/yamaha-aseries-sound.js';
import { make as diskOf } from '../js/devices/defs/yamaha-aseries-disk.js';
import { make as seqOf } from '../js/devices/defs/yamaha-aseries-seq.js';
import { make as pagesOf } from '../js/devices/defs/yamaha-aseries-pages.js';
import { EFFECTS } from '../js/devices/defs/yamaha-a4000-effects.js';
import { openImage } from '../js/core/disk/image.js';
import { buildFloppy } from '../js/core/disk/fatwrite.js';
import { writeWav } from '../js/core/wav.js';

installFakeDom();
const skip = !['m15.bin', 's15.bin'].every((f) => existsSync(new URL(`../re/yamaha/a3k/${f}`, import.meta.url))) && 'the A4000 / A5000 OS is not here', timeout = 900000;
const wave = (n, f = 0.1) => Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin(i * f)));
const blank = (D) => buildFloppy(D.volumeDisks([], 'EMPTY')[0], '1440', { oem: D.OEM });
/** The OS after its start, on a cable of 31250 baud. disk: with a floppy in its drive (the emulated drive is only seen when the unit starts with one). */
async function unit(M, disk = false) {
  const E = await import('../tools/yamaha/a5000_emu.mjs'), W = wire(M), u = new E[M.name](); if (disk) u.insert(Uint8Array.from(blank(diskOf(M)))); u.boot(); let bulk = false;
  u.go = (b) => { const q = W.asked(b); if (q && bulk) { u.ms(3000); bulk = false; } if (b[3] === 0x7a && !q) bulk = true; if (q) return u.ask(b); u.send(b); while (u.midiIn.length) u.ms(5); u.ms(5); return u.msgs(); };
  u.disk = (b) => { u.insert(Uint8Array.from(b)); u.ms(3000); u.act('k9 k12 w4500 k3 w1500'); }; return u;
}
const units = new Map(), shared = (M) => { if (!units.has(M)) units.set(M, unit(M)); return units.get(M); };
const kit = (M) => ({ def: make(M).def, W: wire(M), P: paramsOf(M), S: soundOf(M), D: diskOf(M), Q: seqOf(M), G: pagesOf(M) });
/** Differences outside what the unit keeps for itself: pointers, the equalizer's numbers, marks of the display, the mark "in a bank" (98h bit 0), the programs that use it (80h-8Fh). */
const differ = (W, a, b, off = 0) => { const o = [], big = a.length === W.SIZE.SY; for (let i = 0; i < Math.max(a.length, b.length); i++) { const k = i + off; if (a[i] !== b[i] && i !== 1 && !(big && (i >= 0x65c || i === 0x3de)) && !(!big && a[0] !== 0x14 && k >= 0x80 && k < 0x90) && !(a[0] === 0x14 && i >= W.SIZE.PG && (i - W.SIZE.PG) % W.SIZE.LINK >> 2 === 4) && !(off && i >= 0x138 && (i - 0x138) % 20 > 15) && !(!big && k === 0x98 && (a[i] | 1) === (b[i] | 1)) && !(!big && i >= 0x12 && i < 0x40) && !(!off && k >= 0x60 && k < 0x70) && !(!big && k >= 0x11a && k < 0x124)) o.push(`${i.toString(16)}:${a[i]}/${b[i]}`); } return o; };

for (const M of [A4000, A5000]) test(`${M.name} 1.50: every setting of the four pages arrives as it stands in the editor`, { skip, timeout }, async () => {
  const { def, W, S, G } = kit(M), u = await shared(M), x = desk(def, u.go); let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; };
  const { sample: two, waves } = S.soundToSample('Two sides', [wave(2000), wave(2000, 0.2)], 44100, { start: 500, end: 1999 }); assert.deepEqual(await G.sendObjects(x.g, [two, ...waves, W.addMember(S.newBank('A bank'), 'saw up')], 'x'), []);
  const pg = W.addLink(W.addLink(W.addLink((await x.read('program')), 'Two sides', W.SP), 'pulse 1', W.SP), 'A bank', W.SB); await x.whole('program', pg);
  for (const [k, o] of Object.entries(x.o)) {
    if (k === 'sample') { await def._test.catalog({ g: x.g }); o.target.set(def._test.cur.cat.samples.indexOf('Two sides')); } await x.read(k); let n = 0;
    for (const p of o.params) {
      const d = x.g.objectData[k], q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.readOnly || q.hidden || !p.io) continue; n++;
      const v = q.options ? q.options[rnd(q.options.length)][0] : { start: 10, end: 1990, loopStart: 600, loopEnd: 1500 }[p.key] ?? q.min + rnd(q.max - q.min + 1); let sent = await x.set(k, p.key, v), only = false;
      if (!sent.length) { const now = readParam(x.g.objectData[k], q), other = q.options ? q.options.map(([a]) => a).find((a) => a !== now) : now === q.max ? q.min : q.max; sent = await x.set(k, p.key, other); only = !q.options && now === q.max && readParam(x.g.objectData[k], q) === now; } // the value it has already sends nothing
      assert.ok(sent.length || only, p.key); // only: its partner leaves it no other value
    }
    const mine = Uint8Array.from(x.g.objectData[k]), back = await x.read(k); assert.ok(n >= 95, `${k} ${n}`); const unused = (s) => { const i = parseInt(s, 16), [at, type] = k === 'program' ? [M.fx.findLast((a) => i >= a + 8 && i < a + 40), 6] : k === 'system' ? [[0x320, 0x348, 0x370].findLast((a) => i >= a + 8 && i < a + 40), 6] : []; return at !== undefined && (i - at - 8) >> 1 >= EFFECTS[mine[at + type]][1].length; };
    assert.deepEqual(differ(W, mine, back, k === 'bank' ? 0x30 : 0).filter((s) => !unused(s)), [], k);
  }
});

test('A4000 1.50: whole programs, samples and banks; names; links that lead nowhere', { skip, timeout }, async () => {
  const { def, W, P } = kit(A4000), u = await shared(A4000), x = desk(def, u.go); let d = await x.read('sample'); d = W.setName(d, 'A copy'); d[0xda] = 4; d[0xd2] = 50; d[0xeb] = 70; x.g.setObjectData('sample', d); await x.whole('sample', d); const back = await x.read('sample'); assert.equal(W.nameOf(back), 'A copy'); assert.deepEqual([back[0xda], back[0xd2], back[0xeb]], [4, 50, 70]);
  await x.act('bank', 'New bank', { name: 'Kit', first: 'pulse 2' }); await x.act('bank', 'Add sample', { name: 'square' }); assert.deepEqual(W.members(x.g.objectData.bank), ['pulse 2', 'square']); await x.act('bank', 'Add sample', { name: 'saw up' }); assert.match(x.said.at(-1), /one bank only/); await x.set('bank', 'cutoff', 33); assert.ok(P.flagged(await x.read('bank'), 22)); await x.act('bank', 'Release setting', {}); assert.equal(P.flagged(await x.read('bank'), 22), false); await x.act('bank', 'Remove sample', { i: '0' }); assert.deepEqual(W.members(await x.read('bank')), ['square']);
  x.o.program.target.set(9); d = await x.read('program'); assert.equal(W.nameOf(d), '010'); const nd = x.o.program.nameField.set(d, 'Named'); for (const m of x.o.program.nameField.send(nd, x.g.ctx, d)) x.out(m); assert.equal(x.o.program.name(await x.read('program')), 'Named');
  await x.act('program', 'Add sample', { what: 'bKit' }); await x.act('program', 'Add sample', { what: 'sA copy' }); assert.deepEqual(W.links(x.g.objectData.program).map((l) => l.name), ['Kit', 'A copy']); await x.act('program', 'Remove sample', { i: '0' }); assert.deepEqual(W.links(await x.read('program')).map((l) => l.name), ['A copy']);
  await x.whole('program', W.addLink(x.g.objectData.program, 'Nobody', W.SP)); assert.equal(W.linkCount(await x.read('program')), 1); assert.deepEqual(x.errors, []);
});

test('A4000 1.50: sounds go in as WAV files, in packets, and come out byte for byte', { skip, timeout }, async () => {
  const { def, W, S, G } = kit(A4000), u = await shared(A4000), x = desk(def, u.go), saved = []; G._pages.save.file = (b, name) => saved.push({ b, name }); await def._test.catalog({ g: x.g });
  x.answers = [{ name: 'My stereo' }]; await G.importSounds(x.g, { pick: async () => [x.file('s.wav', new Uint8Array(writeWav([wave(5000), wave(5000, 0.17)], 32000, { start: 1000, end: 4999 })))], form: x.form, confirm: async () => true }); assert.deepEqual(x.errors, []); const files = await G.saveSamples(x.g, ['My stereo']); assert.equal(files.length, 2);
  const read = (tag, n) => W.parseAll(u.go(W.ask(tag, n)).map((m) => Uint8Array.from(m)))[0].data, sp = read('SP', 'My stereo'), wd = S.waveNames(sp).map((n) => read('WD', n)); assert.deepEqual(S.wordsOf(wd[1]), wave(5000, 0.17));
  const again = S.wavToSample(files[0].bytes, S.readSide(files[1].bytes)); assert.deepEqual(again.sample, sp); assert.deepEqual(again.waves, wd); assert.deepEqual(await G.sendObjects(x.g, [again.sample, ...again.waves], 'x'), []); assert.deepEqual(differ(W, read('SP', 'My stereo'), sp), []); assert.deepEqual(read('WD', W.nameOf(wd[0])).slice(W.SIZE.WD), wd[0].slice(W.SIZE.WD));
});

test('A4000 1.50: a refused object, the protect switch, a wrong size, what is not a message for it, an object of the A5000', { skip, timeout }, async () => {
  const { def, W, S, G } = kit(A4000), u = await shared(A4000), x = desk(def, u.go); assert.deepEqual(await G.sendObjects(x.g, [W.putText(S.newSample('No wave'), 0x40, 'Nowhere')], 'x'), ['No wave']); u.go(W.protect(true)); const d = W.setName(S.newProgram('020'), '020'); W.putText(d, 0x40, 'Changed', 8); const name = () => W.text(W.parse(Uint8Array.from(u.go(W.ask('PG', '020'))[0])).data, 0x40, 8);
  u.go(W.bulk('PG', '020', d)); assert.equal(name(), 'Pgm 020', 'protected'); u.go(W.protect(false)); u.go(W.bulk('PG', '020', d.slice(0, -2))); u.go(W.ask('PG', '020')); assert.equal(name(), 'Pgm 020', 'a wrong size (and the next request is lost)'); const m = wire(A5000).bulk('PG', '020', d); for (const [i, v] of [[1, 0x42], [3, 0x7b], [60, m[60] ^ 1]]) { const b = m.slice(); b[i] = v; u.go(b); } assert.equal(name(), 'Pgm 020', 'other headers, a wrong sum'); u.go(m); assert.equal(name(), 'Changed');
});

test('A4000 1.50: a disk made here loads whole, with its settings; the disk it saves reads the same', { skip, timeout }, async () => {
  const { def, W, S, Q, G, D } = kit(A4000), u = await unit(A4000, true), x = desk(def, u.go), { sample, waves } = S.soundToSample('Disk sound', [wave(3000)], 44100, { start: 1000, end: 2999 }), bank = W.addMember(S.newBank('Disk bank'), 'Disk sound'), pgm = W.putText(W.addLink(S.newProgram('003'), 'Disk bank', W.SB), 0x40, 'FromDisk', 8); sample[0xd2] = 77; pgm[0x66] = 70; pgm[0x67] = 0;
  const t = [0, 0x90, 60, 100, 0x30, 0x90, 60, 0, 0, 0xff, 0x2f, 0], ascii = (s) => [...s].map((c) => c.charCodeAt(0)), mid = Uint8Array.from([...ascii('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, ...ascii('MTrk'), 0, 0, 0, t.length, ...t]), song = Q.fromMidi(mid, 'Tune').data, sy = S.newSystem(); sy[0x33] = 0x31; sy[0x45] = 9;
  const disk = { label: 'TEST', objects: [], others: [] }, all = [...waves, sample, bank, pgm, song]; G.putOnDisk(disk, [{ type: W.SY, name: D.SETTINGS, data: sy }, ...G.toItems(all)]); u.disk(G.imagesOf(disk)[0]); u.act('k18 w1000 k18 w40000');
  const read = (tag, n) => W.parseAll(u.go(W.ask(tag, n)).map((m) => Uint8Array.from(m)))[0]?.data ?? null; for (const d of [sample, bank, pgm, song]) assert.deepEqual(differ(W, d, read(W.TAG_OF[d[0]], W.nameOf(d)) ?? [], d[0] === W.SB ? 0x30 : 0).filter((s) => !s.startsWith('115:') && !s.startsWith('117:')), [], W.nameOf(d)); assert.deepEqual(S.wordsOf(read('WD', 'Disk sound')), wave(3000));
  assert.equal((await x.read('system'))[0x33], 0x40, 'a volume leaves the settings alone'); u.act('k9 k12 w3000 k3 w1500 k6 w1500 k18 w1500 n1 w1500 k18 w1500 k18 w12000'); assert.deepEqual(differ(W, sy, await x.read('system')), [], 'SYS_FILE, Load');
  u.disk(blank(D)); u.act('k9 k0 w1000 k6 w1500 k17 w1500 k18 w3000 k18 w50000'); const { volume } = await openImage(new Blob([u.fd.disk]), { name: 'a.img' }), files = []; for (const e of await volume.list('')) if (!e.isDir) files.push({ name: e.name, bytes: new Uint8Array(await volume.fileSource(e).read(0, e.size)) }); const back = D.readDisk(files);
  for (const d of all) { const o = back.objects.find((y) => y.type === d[0] && y.name === W.nameOf(d)); assert.ok(o, `${W.nameOf(d)} is saved: ${back.objects.map((y) => y.name)}`); if (d[0] !== W.WD) assert.deepEqual(differ(W, d, o.data, d[0] === W.SB ? 0x30 : 0).filter((s) => !s.startsWith('115:') && !s.startsWith('117:')), [], W.nameOf(d)); else assert.deepEqual(S.wordsOf(o.data), wave(3000)); }
});

test('A4000 1.50: a volume over two disks made here, and a disk of the A3000 made here', { skip, timeout }, async () => {
  const { def, W, S, G } = kit(A4000), u = await unit(A4000, true), x = desk(def, u.go), long = (n, f, len) => { const r = S.soundToSample(n, [wave(len, f)], 44100); return [r.sample, ...r.waves]; }, all = [...long('Long A', 0.01, 500000), ...long('Long B', 0.013, 400000)];
  const pg = W.setName(['Long A', 'Long B'].reduce((p, n) => W.addLink(p, n, W.SP), S.newProgram()), '001'), disk = { label: 'TWO', objects: [], others: [] }; G.putOnDisk(disk, G.toItems([...all, pg])); const l = G.imagesOf(disk); assert.equal(l.length, 2);
  u.disk(l[0]); u.act('k18 w1000 k18 w90000'); u.insert(l[1]); u.ms(1500); u.press(20); u.ms(90000); await def._test.catalog({ g: x.g }); assert.deepEqual(def._test.cur.cat.samples, ['Long A', 'Long B']); assert.deepEqual(W.links(await x.read('program')).map((k) => k.name), ['Long A', 'Long B']);
  const mem = Buffer.from(u.wave.buffer); for (const d of all.filter((y) => y[0] === W.WD)) for (const at of [0, 230000, 380000, (d.length - W.SIZE.WD) / 2 - 104]) { const b = Buffer.from(d.slice(W.SIZE.WD + 2 * at, W.SIZE.WD + 2 * at + 200)).swap16(); assert.ok(mem.includes(b), `${W.nameOf(d)} at ${at} is in its wave memory`); }
  const O = kit(A3000), r = O.S.soundToSample('Old one', [wave(3000)], 44100, { start: 100, end: 2999 }); r.sample[0xd2] = 55; const sb = O.W.addMember(O.S.newBank('Old bank'), 'Old one'), p3 = O.W.setName(O.W.addLink(O.S.newProgram(), 'Old bank', O.W.SB), '002'), od = { label: 'OLD', objects: [], others: [] }; O.G.putOnDisk(od, O.G.toItems([r.sample, ...r.waves, sb, p3]));
  u.disk(O.G.imagesOf(od)[0]); u.act('k18 w1000 k18 w40000'); const read = (tag, n) => W.parseAll(u.go(W.ask(tag, n)).map((m) => Uint8Array.from(m)))[0]?.data ?? []; for (const d of [r.sample, sb, p3]) assert.deepEqual(differ(W, S.upgrade(d), read(W.TAG_OF[d[0]], W.nameOf(d)), d[0] === W.SB ? 0x30 : 0), [], W.nameOf(d));
});
