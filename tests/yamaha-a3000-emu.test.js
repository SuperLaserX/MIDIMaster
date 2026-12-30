// The Yamaha A3000 editor against the unit's own OS 2.00, run by tools/yamaha/a3000_emu.mjs: what it sends goes into the serial receiver of the
// OS, what comes back is what the OS sent. Skipped without the OS image in re/yamaha/a3k (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
import { readParam } from '../js/core/model/memmap.js';
import { desk } from './helpers/a3000-desk.js';
import def from '../js/devices/defs/yamaha-a3000.js';
import * as W from '../js/devices/defs/yamaha-a3000-wire.js';
import * as P from '../js/devices/defs/yamaha-a3000-params.js';
import * as S from '../js/devices/defs/yamaha-a3000-sound.js';
import * as Q from '../js/devices/defs/yamaha-a3000-seq.js';
import * as D from '../js/devices/defs/yamaha-a3000-disk.js';
import * as G from '../js/devices/defs/yamaha-a3000-pages.js';
import { EFFECTS } from '../js/devices/defs/yamaha-a3000-effects.js';
import { writeWav } from '../js/core/wav.js';

installFakeDom();
const skip = !existsSync(new URL('../re/yamaha/a3k/a3.bin', import.meta.url)) && 'the A3000 OS is not here', timeout = 300000, HZ = 20000;
const wave = (n, f = 0.1) => Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin(i * f)));
/** The OS after its start, on a cable of 31250 baud. */
async function unit() {
  const { A3000 } = await import('../tools/yamaha/a3000_emu.mjs'), u = new A3000(); u.ms(9000); let bulk = false;
  const msgs = () => { const o = []; let c = null; for (const [, v] of u.tx) { if (v === 0xf0) c = [v]; else if (v < 0xf8 && c) { c.push(v); if (v === 0xf7) { o.push(c); c = null; } } } u.tx = []; return o; };
  const go = (b) => { const q = W.asked(b); if (q && bulk) { u.ms(3000); bulk = false; } if (b[3] === 0x7a && !q) bulk = true; u.rx.push(...b); while (u.rx.length) u.ms(5); if (!q) return []; let n = u.tx.length, last = u.cycles; const end = u.cycles + 60000 * HZ; while (u.cycles < end && u.cycles - last < 400 * HZ) { u.ms(20); if (u.tx.length !== n) { n = u.tx.length; last = u.cycles; } } return msgs(); };
  u.go = go; u.line = (y) => [...u.ram.subarray(0x2bb80 + y * 41, 0x2bba8 + y * 41)].map((c) => (c < 32 || c > 126 ? ' ' : String.fromCharCode(c))).join(''); u.key = (n) => { go(W.key(n, true)); u.ms(90); go(W.key(n, false)); u.ms(400); }; return u;
}
let one = null; const shared = async () => (one ??= await unit());
/** Differences outside (in the settings of the unit only its own mark at 1BAh): 1 (edited), pointers into its memory, the equalizer's own numbers, a second channel it made. */
const differ = (a, b, off = 0, marks = a.length === W.SIZE.SY) => { const o = []; for (let i = 0; i < Math.max(a.length, b.length); i++) { const k = i + off; if (a[i] !== b[i] && i !== 1 && !(i >= 0x14 && i < 0x40 && !marks) && !(marks && i === 0x1ba) && !(k >= 0x60 && k < 0x70 && !off) && !(k >= 0x11a && k < 0x124)) o.push(i.toString(16)); } return o; };

test('A3000 2.00: every setting of the four pages arrives as it stands in the editor', { skip, timeout }, async () => {
  const u = await shared(), x = desk(def, u.go); let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; };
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
    const mine = Uint8Array.from(x.g.objectData[k]), back = await x.read(k); assert.ok(n >= 95, `${k} ${n}`);
    const unused = (i) => ({ program: [0x68, 0x90, 0xb8], system: [0x118, 0x140, 0x168] }[k] ?? []).some((a) => i >= a && i < a + 32 && (i - a) >> 1 >= EFFECTS[mine[a - 1]][1].length); assert.deepEqual(differ(mine, back, k === 'bank' ? 0x30 : 0).filter((i) => !unused(parseInt(i, 16))), [], k);
  }
});

test('A3000 2.00: whole programs, samples and banks; names; links that lead nowhere', { skip, timeout }, async () => {
  const u = await shared(), x = desk(def, u.go); let d = await x.read('sample'); d = W.setName(d, 'A copy'); d[0xda] = 4; d[0xd2] = 50; d[0xeb] = 70; const old = [...d.slice(0x11a, 0x124)]; x.g.setObjectData('sample', d); await x.whole('sample', d); const back = await x.read('sample'); assert.equal(W.nameOf(back), 'A copy'); assert.deepEqual([back[0xda], back[0xd2], back[0xeb]], [4, 50, 70]); assert.notDeepEqual([...back.slice(0x11a, 0x124)], old, 'it computed its equalizer');
  await x.act('bank', 'New bank', { name: 'Kit', first: 'pulse 2' }); await x.act('bank', 'Add sample', { name: 'square' }); assert.deepEqual(W.members(x.g.objectData.bank), ['pulse 2', 'square']); await x.act('bank', 'Add sample', { name: 'saw up' }); assert.match(x.said.at(-1), /one bank only/); await x.set('bank', 'cutoff', 33); assert.ok(P.flagged(await x.read('bank'), 22)); await x.act('bank', 'Release setting', {}); assert.equal(P.flagged(await x.read('bank'), 22), false); await x.act('bank', 'Remove sample', { i: '0' }); assert.deepEqual(W.members(await x.read('bank')), ['square']);
  x.o.program.target.set(9); d = await x.read('program'); assert.equal(W.nameOf(d), '010'); const nd = x.o.program.nameField.set(d, 'Named'); for (const m of x.o.program.nameField.send(nd, x.g.ctx, d)) x.out(m); assert.equal(x.o.program.name(await x.read('program')), 'Named');
  await x.act('program', 'Add sample', { what: 'bKit' }); await x.act('program', 'Add sample', { what: 'sA copy' }); assert.deepEqual(W.links(x.g.objectData.program).map((l) => l.name), ['Kit', 'A copy']); await x.act('program', 'Add sample', { what: 'ssquare' }); assert.equal(W.linkCount(await x.read('program')), 2, 'its bank has it'); await x.act('program', 'Remove sample', { i: '0' }); assert.deepEqual(W.links(await x.read('program')).map((l) => l.name), ['A copy']);
  await x.whole('program', W.addLink(x.g.objectData.program, 'Nobody', W.SP)); assert.equal(W.linkCount(await x.read('program')), 1); assert.deepEqual(x.errors, []);
});

test('A3000 2.00: a program of 300 samples, each with its own settings', { skip, timeout }, async () => {
  const u = await shared(), x = desk(def, u.go), d = await x.read('sample'), names = Array.from({ length: 300 }, (_, i) => `Many ${String(i + 1).padStart(3, '0')}`);
  for (let i = 0; i < 300; i += 60) assert.deepEqual(await G.sendObjects(x.g, names.slice(i, i + 60).map((n) => W.setName(Uint8Array.from(d), n)), 'x'), []);
  x.o.program.target.set(49); let p = await x.read('program'); for (const n of names) p = W.addLink(p, n, W.SP); await x.whole('program', p); p = await x.read('program'); assert.deepEqual(W.links(p).map((l) => l.name), names); def._test.fit(x.g);
  assert.ok((await x.set('program', 'level_129', -20)).length); await x.set('program', 'ch_300', 7); await x.set('program', 'low_257', 60); const back = await x.read('program'), v = (k) => x.o.program.params.find((q) => q.key === k).get(back);
  assert.deepEqual([v('level_129'), v('ch_300'), v('low_257'), v('level_1')], [-20, 7, 60, 0]); assert.deepEqual(back, x.g.objectData.program); await x.act('program', 'Remove sample', { i: '299' }); assert.equal(W.linkCount(await x.read('program')), 299);
});

test('A3000 2.00: sounds go in as WAV files and come out byte for byte', { skip, timeout }, async () => {
  const u = await shared(), x = desk(def, u.go), saved = []; G._pages.save.file = (b, name) => saved.push({ b, name }); await def._test.catalog({ g: x.g });
  x.answers = [{ name: 'My stereo' }]; await G.importSounds(x.g, { pick: async () => [x.file('s.wav', new Uint8Array(writeWav([wave(5000), wave(5000, 0.17)], 32000, { start: 1000, end: 4999 })))], form: x.form, confirm: async () => true }); assert.deepEqual(x.errors, []); const files = await G.saveSamples(x.g, ['My stereo']); assert.equal(files.length, 2);
  const read = (tag, n) => W.parse(Uint8Array.from(u.go(W.ask(tag, n))[0])).data, sp = read('SP', 'My stereo'), wd = S.waveNames(sp).map((n) => read('WD', n)); assert.deepEqual(S.wordsOf(wd[1]), wave(5000, 0.17));
  const again = S.wavToSample(files[0].bytes, S.readSide(files[1].bytes)); assert.deepEqual(again.sample, sp); assert.deepEqual(again.waves, wd); assert.deepEqual(await G.sendObjects(x.g, [again.sample, ...again.waves], 'x'), []); assert.deepEqual(differ(read('SP', 'My stereo'), sp), []); assert.deepEqual(read('WD', W.nameOf(wd[0])).slice(W.SIZE.WD), wd[0].slice(W.SIZE.WD));
});

test('A3000 2.00: a refused object, the protect switch, a wrong size, what is not a message for it', { skip, timeout }, async () => {
  const u = await shared(), x = desk(def, u.go); assert.deepEqual(await G.sendObjects(x.g, [W.putText(S.newSample('No wave'), 0x40, 'Nowhere')], 'x'), ['No wave']); u.go(W.protect(true)); const d = W.setName(S.newProgram('020'), '020'); W.putText(d, 0x40, 'Changed', 8); const name = () => W.text(W.parse(Uint8Array.from(u.go(W.ask('PG', '020'))[0])).data, 0x40, 8);
  u.go(W.bulk('PG', '020', d)); assert.equal(name(), 'Pgm 020', 'protected'); u.go(W.protect(false)); u.go(W.bulk('PG', '020', d.slice(0, -2))); assert.equal(name(), 'Pgm 020', 'a wrong size'); const m = W.bulk('PG', '020', d); for (const [i, v] of [[1, 0x42], [3, 0x7b], [20, 9], [60, m[60] ^ 1]]) { const b = m.slice(); b[i] = v; u.go(b); } assert.equal(name(), 'Pgm 020', 'other headers, a wrong sum'); u.go(m); assert.equal(name(), 'Changed');
});

test('A3000 2.00: loads a disk made here, and plays a sequence from a MIDI file', { skip, timeout }, async () => {
  const u = await unit(), { sample, waves } = S.soundToSample('Disk sound', [wave(3000)], 44100, { start: 1000, end: 2999 }), bank = W.addMember(S.newBank('Disk bank'), 'Disk sound'), pgm = W.putText(W.addLink(S.newProgram('003'), 'Disk bank', W.SB), 0x40, 'FromDisk', 8); sample[0xd2] = 77;
  const t = [0, 0x90, 60, 100, 0x30, 0x90, 60, 0, 0, 0xff, 0x2f, 0], ascii = (s) => [...s].map((c) => c.charCodeAt(0)), mid = Uint8Array.from([...ascii('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, ...ascii('MTrk'), 0, 0, 0, t.length, ...t]), song = Q.fromMidi(mid, 'Tune').data;
  const disk = { label: 'TEST', objects: [], others: [] }; G.putOnDisk(disk, G.toItems([...waves, sample, bank, pgm, song])); u.insert(G.imagesOf(disk)[0]); u.ms(1500);
  u.key(12); u.ms(3000); u.key(0); u.ms(300); assert.match(u.line(1), /LOAD|Load/, u.line(0) + u.line(1)); u.key(18); u.ms(1000); u.key(18); u.ms(25000);
  const read = (tag, n) => { const l = u.go(W.ask(tag, n)); return l.length ? W.parse(Uint8Array.from(l[0])).data : null; }, p = read('PG', '003'); assert.ok(p, u.line(0) + u.line(1)); assert.equal(W.text(p, 0x40, 8), 'FromDisk'); assert.deepEqual(W.links(p).map((l) => l.name), ['Disk bank']); assert.equal(read('SP', 'Disk sound')[0xd2], 77); assert.deepEqual(S.wordsOf(read('WD', 'Disk sound')), wave(3000));
  assert.ok(D.KINDS.SEQU); u.key(9); u.go(W.protect(false)); u.go(W.bulk('SQ', 'Tune', song)); assert.deepEqual(differ(read('SQ', 'Tune'), song), []);
});

test('A3000 2.00: a volume over two disks made here loads whole; the settings of the unit from a disk', { skip, timeout }, async () => {
  const u = await unit(), x = desk(def, u.go), long = (n, f, len) => { const r = S.soundToSample(n, [wave(len, f)], 44100); return [r.sample, ...r.waves]; }, all = [...long('Long A', 0.01, 500000), ...long('Long B', 0.013, 400000)];
  const pg = W.setName(['Long A', 'Long B'].reduce((p, n) => W.addLink(p, n, W.SP), S.newProgram()), '001'), sy = await x.read('system'); sy[0x11] = 7; sy[0x14] = 5;
  const disk = { label: 'TWO', objects: [], others: [] }; G.putOnDisk(disk, [{ type: W.SY, name: 'SYSTEM', data: sy }, ...G.toItems([...all, pg])]); const l = G.imagesOf(disk); assert.equal(l.length, 2);
  const till = (re, n = 90) => { for (let i = 0; i < n && !re.test(`${u.line(0)}${u.line(1)}`); i++) u.ms(500); assert.match(`${u.line(0)}${u.line(1)}`, re); };
  u.insert(l[0]); u.key(12); u.ms(3000); u.key(3); u.ms(1500); u.key(17); u.ms(1500); u.key(1); u.key(18); till(/insert the floppy/); u.insert(l[1]); u.ms(1500); u.keys.add(20); u.ms(200); u.keys.delete(20); u.ms(2000); till(/Volume .*LOAD/);
  await def._test.catalog({ g: x.g }); assert.deepEqual(def._test.cur.cat.samples, ['Long A', 'Long B']); assert.deepEqual(W.links(await x.read('program')).map((k) => k.name), ['Long A', 'Long B']); const seen = await x.read('system'); assert.notDeepEqual([seen[0x11], seen[0x14]], [7, 5]);
  const sysOn = l.findIndex((d) => Buffer.from(d).includes('FSFSDEV3SPLXPRF3')); u.insert(l[sysOn]); u.ms(1500); for (const [k, ms] of [[13, 500], [4, 600], [6, 600], [-1, 300], [14, 1500], [1, 300], [18, 9000]]) { if (k < 0) u.go([0xf0, 0x43, 0x10, 0x58, 3, 0x7b, 0, 0, 0, 0, 0, 0x41, 0xf7]); else u.key(k); u.ms(ms); }
  const at = await x.read('system'); assert.deepEqual([at[0x11], at[0x14]], [7, 5], 'its settings came along');
  const mem = Buffer.from(u.wave.buffer); for (const d of all.filter((y) => y[0] === W.WD)) for (const at of [0, 230000, 380000, (d.length - W.SIZE.WD) / 2 - 104]) { const b = Buffer.from(d.slice(W.SIZE.WD + 2 * at, W.SIZE.WD + 2 * at + 200)).swap16(); assert.ok(mem.includes(b), `${W.nameOf(d)} at ${at} is in its wave memory`); }
});
