// Yamaha A4000 and A5000 editors (js/devices/defs/yamaha-aseries*.js) with their demo units: the tests of the A3000, and what only these two have.
// Against the unit's own OS 1.50: yamaha-a4000-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { desk } from './helpers/a3000-desk.js';
import { A3000, A4000, A5000 } from '../js/devices/defs/yamaha-aseries-models.js';
import { make } from '../js/devices/defs/yamaha-aseries.js';
import { make as wire } from '../js/devices/defs/yamaha-aseries-wire.js';
import { make as paramsOf } from '../js/devices/defs/yamaha-aseries-params.js';
import { make as soundOf } from '../js/devices/defs/yamaha-aseries-sound.js';
import { make as diskOf } from '../js/devices/defs/yamaha-aseries-disk.js';
import { make as seqOf } from '../js/devices/defs/yamaha-aseries-seq.js';
import { make as pagesOf } from '../js/devices/defs/yamaha-aseries-pages.js';
import { make as linkOf } from '../js/devices/defs/yamaha-aseries-link.js';
import { EFFECTS } from '../js/devices/defs/yamaha-a4000-effects.js';
import { writeShown, readParam } from '../js/core/model/memmap.js';
import { writeWav, parseWav } from '../js/core/wav.js';

installFakeDom();
for (const M of [A4000, A5000]) {
const { def } = make(M), W = wire(M), P = paramsOf(M), S = soundOf(M), D = diskOf(M), Q = seqOf(M), G = pagesOf(M), L = linkOf(M);
const u8 = (x) => Uint8Array.from(x), buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), [program, sample, bank, system] = def.objects, par = (o, k) => o.params.find((p) => p.key === k);
const demo = () => { const sim = def.simulate(), x = desk(def, (b) => sim.handle(b)); x.sim = sim; return x; }, saved = []; G._pages.save.file = (bytes, name) => saved.push({ name, bytes });
const wave = (n, f = 0.1) => Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin(i * f)));

test(M.name + ': messages: objects, settings, the list; damaged ones are nothing', () => {
  const d = S.newSample('A "name"'), m = W.bulk('SP', W.nameOf(d), d, 3); assert.equal(m[2], 3); assert.deepEqual([...W.parse(m).data], [...d]); assert.equal(W.parse(m).name, "A 'name'"); assert.ok(m.slice(1, -1).every((v) => v < 128));
  const bad = u8(m); bad[60] ^= 1; assert.equal(W.parse(bad), null); assert.equal(W.parse(m.slice(0, -2)), null); const big = new Uint8Array(W.SIZE.WD + 20000); big[0] = W.WD; W.p32(big, 0x14, 10000); const parts = W.bulks('WD', 'x', big); assert.equal(parts.length, 10); assert.deepEqual(W.parseAll(parts)[0].data, big); assert.equal(W.parseAll([...parts.slice(0, 3), ...parts.slice(4)]).length, 0, 'a packet is gone');
  assert.deepEqual(W.asked(W.ask('PG', '007')), { tag: 'PG', name: '007' }); assert.deepEqual(W.parseSetting(W.setObject([2, 33, 0], -2)), { kind: 'object', addr: [2, 33, 0, 0, 0, 0], value: 254, bytes: 1 }); assert.equal(W.parseSetting(W.pick('Hi', W.SP)).name, 'Hi');
  assert.ok(def.recognise(m)); assert.ok(!make(M === A4000 ? A5000 : A4000).def.recognise(m)); assert.ok(make(M === A4000 ? A5000 : A4000).def.objects[1].fromSyx([m]), 'the other one takes it all the same'); assert.ok(!make(A3000).def.recognise(m)); assert.ok(!def.recognise(u8([0xf0, 0x43, 0, 9, 0x20, 0, 0, 0xf7]))); assert.ok(def.isRequest(W.ask('OL'))); assert.match(def.describe(m), /sample "A 'name'"/);
});

test(M.name + ': every setting keeps every end of its range, also in a file; a bank notes what it sets', () => {
  for (const o of def.objects) {
    let d0 = o.init(), n = 0; if (o === program) for (const x of ['one', 'two']) d0 = W.addLink(d0, x, W.SP); if (o === sample) W.p32(d0, 0x124, 5000);
    for (const p of o.params) {
      const q = { ...p, ...(p.dynamic?.(d0, {}) || {}) }; if (q.readOnly || q.hidden || PLACES.has(p.key)) continue; n++;
      for (const v of q.options ? [q.options[0][0], q.options.at(-1)[0]] : [q.min, q.max]) { const d = u8(d0); writeShown(d, p, v, {}); assert.equal(readParam(d, p, {}), v, `${o.key} ${p.key} ${v}`); if (o === bank) assert.ok(P.flagged(d, p.io.n), p.key); assert.deepEqual(o.fromSyx(o.toSyx(d)), d); }
    }
    assert.ok(n > 90, `${o.key} ${n}`);
  }
});
const PLACES = new Set(['start', 'end', 'loopStart', 'loopEnd']);

test(M.name + ': pairs stay in order, places follow each other, effects take their first values', () => {
  const d = S.newSample(); writeShown(d, par(sample, 'velHigh'), 50, {}); writeShown(d, par(sample, 'velLow'), 90, {}); assert.equal(d[0xe3], 50); writeShown(d, par(sample, 'lsKey1'), 60, {}); writeShown(d, par(sample, 'lsKey2'), 10, {}); assert.equal(d[0xe5], 61);
  W.p32(d, 0x124, 1000); W.p32(d, 0x128, 1000); writeShown(d, par(sample, 'loopStart'), 200, {}); assert.deepEqual([W.u32(d, 0xc0), W.u32(d, 0xc8)], [200, 800]); writeShown(d, par(sample, 'start'), 100, {}); assert.deepEqual([W.u32(d, 0xb0), W.u32(d, 0xb8)], [100, 900]);
  const g = S.newProgram(); for (const [v, e] of EFFECTS.entries()) { writeShown(g, par(program, 'fx0Type'), v, {}); for (const [i, s] of e[1].entries()) { const y = par(program, `fx0p${i}`).dynamic(g); if (s[2] === s[3]) { assert.ok(y.hidden); continue; } assert.equal(y.label, s[0]); assert.equal(W.u16(g, 0x68 + 2 * i), s[4]); assert.ok((y.options ? y.options.some((o) => o[0] === s[4]) : s[4] >= y.min && s[4] <= y.max), `${e[0]} ${s[0]}`); } } assert.equal(EFFECTS.length, 97);
  let l = W.addLink(W.addLink(g, 'a', W.SP), 'b', W.SP); writeShown(l, par(program, 'solo_1'), 1, {}); assert.deepEqual([l[W.linkAt(0) + 0x34], l[W.linkAt(1) + 0x34]], [0x40, 0x80]); l = W.dropLink(l, 0); assert.deepEqual(W.links(l).map((x) => x.name), ['b']); assert.ok(W.goodSize('PG', l));
});

test(M.name + ': program: read, changed live, named, samples in and out, sent over another place', async () => {
  const x = demo(); let d = await x.read('program'); assert.equal(program.name(d), 'Demo'); assert.equal(W.linkCount(d), 2); assert.equal(program.multi.count(d), 2); assert.equal(program.warning(), null);
  assert.equal((await x.set('program', 'level_1', -20)).length, 2); await x.set('program', 'fx1Type', 20); await x.set('program', 'fx1p0', EFFECTS[20][1][0][3]); assert.deepEqual(await x.read('program'), x.g.objectData.program);
  const nd = program.nameField.set(d, 'My "prog"'); for (const m of program.nameField.send(nd, x.g.ctx, d)) x.out(m); await x.quiet(); assert.equal(program.name(await x.read('program')), "My 'prog"); assert.equal(program.target.options()[0][1], "001 My 'prog");
  await x.act('program', 'Remove sample', { i: '0' }); assert.deepEqual(W.links(x.g.objectData.program).map((l) => l.name), ['Demo bank']); await x.act('program', 'Add sample', { what: 'sDemo tone' }); assert.equal(W.linkCount(x.g.objectData.program), 2);
  await x.act('program', 'Add sample', { what: 'sDemo pluck' }); assert.equal(W.linkCount(x.g.objectData.program), 2); assert.match(x.said.at(-1), /did not add/);
  program.target.set(4); assert.match(program.warning(), /not in the/); assert.equal((await x.set('program', 'level', 3)).length, 0, 'another program is chosen: nothing goes out'); assert.match(program.sendAll.question(), /program 005/); await x.whole('program', x.g.objectData.program); d = await x.read('program'); assert.equal(W.nameOf(d), '005'); assert.equal(W.linkCount(d), 2); assert.equal(d[0x53], 3);
});

test(M.name + ': a program of more than 128 samples: the page grows, its table shows 128 at a time', async () => {
  const x = demo(); let d = await x.read('program'), went = 0; for (let i = 0; i < 298; i++) d = W.addLink(d, `S ${i}`, W.SP); const more = program.actions.find((a) => a.label === 'More samples'), g = { ...x.g, nav: () => { went++; } };
  assert.equal(more.available(x.g), false); x.g.setObjectData('program', d); g.objectData = x.g.objectData; assert.equal(more.available(g), true); await x.quiet(); assert.equal(went, 1); more.available(g); await x.quiet(); assert.equal(went, 1);
  assert.equal(program.sections.at(-1).key, 's384'); assert.equal(program.multi.count(d), 128); const p = program.params.find((q) => q.key === 'pan_300'); assert.deepEqual(p.io.addr, [2, 2, 99, 4]); p.set(d, 9); assert.equal(d[W.linkAt(299) + 0x18], 9);
  await x.act('program', 'More samples', { first: '256' }); assert.equal(program.multi.count(d), 44); assert.equal(program.multi.section(0), 's257'); assert.equal(program.multi.partLabel(43), 'Sample 300'); await x.read('program'); more.available(x.g); assert.equal(program.multi.section(0), 's1');
});

test(M.name + ': a request waits until the unit has put the last object together', async () => {
  const was = L.SETTLE.ms; L.SETTLE.ms = 60; const b = W.bulk('PG', '001', S.newProgram()); assert.equal(def.gapAfter(b), 30); const left = L.stillBusy(); assert.ok(left > 60 && left < 1000, String(left));
  assert.ok(def.gapAfter(W.setObject([2, 13, 0], 5, 4)) > 60, 'a place is set and the sample read again'); assert.equal(def.gapAfter(W.setObject([2, 22, 0], 5)), 0); let at = 0; const t = performance.now(), g = { ctx: {}, client: { request: async () => { at = performance.now(); } } }; await L.ask(g, 'PG', '001'); assert.ok(at - t >= left - 15); L.SETTLE.ms = was;
});

test(M.name + ': sample and bank: live, the places read again, a new name, a missing wave, members, released settings', async () => {
  const x = demo(); let d = await x.read('sample'); assert.equal(sample.name(d), 'Demo tone'); assert.equal((await x.set('sample', 'cutoff', 20)).length, 2); assert.equal((await x.set('sample', 'loopStart', 300)).length, 3, 'asks for the places'); assert.equal(W.u32(x.g.objectData.sample, 0xc0), 300); assert.deepEqual(await x.read('sample'), x.g.objectData.sample);
  d = sample.nameField.set(x.g.objectData.sample, 'Second'); d[0xda] = 3; x.g.setObjectData('sample', d); assert.match(sample.warning(), /not in the/); assert.match(sample.sendAll.question(), /Adds sample "Second"/); const l = await x.whole('sample', d); assert.equal(l.length, 6, 'protect, record, select, equalizer, detune twice'); assert.equal(sample.name(await x.read('sample')), 'Second');
  const gone = S.newSample('Gone'); W.putText(gone, 0x40, 'Nowhere'); assert.throws(() => sample.sendAll.build(gone, x.g.ctx), /does not hold wave "Nowhere"/); assert.throws(() => sample.sendAll.build(S.newSample(), x.g.ctx), /has no wave/);
  d = await x.read('bank'); assert.deepEqual(W.members(d), ['Demo pluck', 'Demo wide']); await x.set('bank', 'cutoff', 30); assert.ok(P.flagged(x.g.objectData.bank, 22)); await x.act('bank', 'Release setting', {}); assert.ok(!P.flagged(x.g.objectData.bank, 22));
  await x.act('bank', 'Add sample', { name: 'Demo tone' }); await x.act('bank', 'Remove sample', { i: '0' }); assert.deepEqual(W.members(x.g.objectData.bank), ['Demo wide', 'Demo tone']); await x.act('bank', 'New bank', { name: 'Kit', first: 'Second' }); await x.act('bank', 'Add sample', { name: 'Demo wide' }); assert.match(x.said.at(-1), /one bank only/); assert.equal(W.memberCount(x.g.objectData.bank), 1); assert.equal(bank.name(x.g.objectData.bank), 'Kit');
  await x.read('system'); await x.set('system', 'channel', 4); assert.deepEqual(await x.read('system'), x.g.objectData.system);
});

test(M.name + ': what must never go out, and what a file sends', () => {
  for (const b of [[0xf0, 0x43, 0x10, 0x58, 0x7f, 0, 0, 0xf7], W.setUnit([4, 7, 0, 0, 0, 16], 0), W.setUnit([4, 8, 0, 0, 0, 16], 1), [0xf0, 0x43, 0x10, 0x58, 0x08, 1, 0xf7], [0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7]]) assert.ok(def.neverSend(b)); for (const o of def.objects) for (const m of o.toSyx(o.init())) assert.equal(def.neverSend(m), null);
  for (const p of system.params) assert.equal(def.neverSend(W.setUnit(p.io.addr, 1)), null, p.key); const m = W.bulk('PG', '001', S.newProgram()); assert.equal(def.rewriteOnSend(m, {}).length, 2); assert.deepEqual(def.libraryItems([m, ...W.bulks('WD', 'w', S.newWave('w', wave(3000))), W.ask('OL')]).map((i) => [i.label, i.object]), [['Program 001', 'program'], ['Wave', null]]);
});

test(M.name + ': complete dump: settings, 128 programs, samples, banks', async () => {
  const x = demo(); await def._test.catalog({ g: x.g }); const l = def.fullDump; assert.equal(l.length, 1 + 128 + 3 + 1); for (const s of l) { const got = x.sim.handle(s.bytes(x.g.ctx)); assert.equal(got.length, 1, s.label); assert.ok(s.accept(got[0])); assert.ok(s.entry); }
});

test(M.name + ': samples as WAV: mono, stereo and loop back byte for byte; changed sounds and others are converted', async () => {
  const x = demo(); await def._test.catalog({ g: x.g }); saved.length = 0; const names = def._test.cur.cat.samples, before = names.map((n) => [n, x.sim.get(W.SP, n), S.waveNames(x.sim.get(W.SP, n)).map((w) => x.sim.get(W.WD, w))]);
  const files = await G.saveSamples(x.g, names); assert.deepEqual(files.map((f) => f.name), ['Demo tone.wav', 'Demo tone.json', 'Demo pluck.wav', 'Demo pluck.json', 'Demo wide.wav', 'Demo wide.json']); const w = parseWav(buf(files[0].bytes)); assert.deepEqual([w.frames, w.sampleRate, w.loop], [2205, 44100, { start: 200, end: 2199 }]); assert.equal(parseWav(buf(files[4].bytes)).channels.length, 2);
  for (const [n, sp, wd] of before) { x.sim.state.objects.delete(`${W.SP}:${n}`); for (const d of wd) x.sim.state.objects.delete(`${W.WD}:${W.nameOf(d)}`); void sp; } await G.importSounds(x.g, { pick: async () => [x.file('a.zip', saved[0].bytes)], form: x.form, confirm: async () => true }); assert.deepEqual(x.errors, []);
  for (const [n, sp, wd] of before) { assert.deepEqual(x.sim.get(W.SP, n), sp); for (const d of wd) assert.deepEqual(x.sim.get(W.WD, W.nameOf(d)), d); }
  const v = wave(3000), fresh = (ch, rate, loop) => new Uint8Array(writeWav(ch, rate, loop)); x.answers = [{ name: 'New one', key: '64' }]; await G.importSounds(x.g, { pick: async () => [x.file('b.wav', fresh([v], 32000, { start: 1000, end: 2999 }))], form: x.form, confirm: async () => true });
  const sp = x.sim.get(W.SP, 'New one'); assert.deepEqual([W.u16(sp, 0xa0), sp[0x9e], sp[0xad], W.u32(sp, 0xc0), W.u32(sp, 0xc8), W.u32(sp, 0x124)], [32000, 64, 1, 1000, 2000, 3000]); assert.deepEqual(S.wordsOf(x.sim.get(W.WD, 'New one')), v); const tail = x.sim.get(W.WD, 'New one').slice(-8); assert.deepEqual([0, 1, 2, 3].map((i) => (tail[2 * i] << 24 >> 16) | tail[2 * i + 1]), [...v.slice(1000, 1004)]);
  x.answers = [{ name: 'Fast', rate: '22050' }]; await G.importSounds(x.g, { pick: async () => [x.file('c.wav', fresh([v, v], 96000))], form: x.form, confirm: async () => true }); assert.ok(S.isStereo(x.sim.get(W.SP, 'Fast'))); assert.equal(W.wordsIn?.(1) ?? S.wordsIn(x.sim.get(W.WD, S.sideNames('Fast')[0])), Math.round(3000 * 22050 / 96000) + 4);
  const side = S.readSide(files[1].bytes); v[5]++; assert.equal(S.wavToSample(fresh([v.slice(0, 2205)], 44100), side), null, 'another sound: not the old settings');
});

test(M.name + ': disk: an image with samples, a bank, a program and a sequence, there and back; what a thing plays comes along', async () => {
  const x = demo(), all = [...x.sim.state.objects.values()].filter((d) => d[0] !== W.PG || W.linkCount(d)), disk = { label: 'MY DISK', objects: [], others: [] }, mid = Q.fromMidi(Q.toMidi(Q.fromMidi(midi(), 'Song').data), 'Song'); G.putOnDisk(disk, G.toItems([...all, mid.data])); const [img] = G.imagesOf(disk); assert.equal(img.length, 1474560);
  const back = await G.openDisk(new File([img], 'x.img')); assert.equal(back.label, 'MY DISK'); assert.equal(back.objects.length, all.length + 1); for (const d of [...all, mid.data]) { const o = back.objects.find((y) => y.type === d[0] && y.name === W.nameOf(d)); assert.deepEqual(o.data, d, W.nameOf(d)); assert.deepEqual(D.readObject(D.writeObject(o)).data, d); }
  assert.deepEqual(G.withParts(back, back.objects.find((o) => o.type === W.SB)).map((d) => W.nameOf(d)), ['Demo pluck', 'Demo pluck', 'Demo wide     -L', 'Demo wide     -R', 'Demo wide', 'Demo bank']);
  G.putOnDisk(disk, G.toItems([S.newWave('Long', new Int16Array(800000)), Object.assign(S.newSample('Long'), {})].map((d) => (d[0] === W.SP ? W.putText(d, 0x40, 'Long') : d)))); assert.equal(G.imagesOf(disk).length, 2, 'more than a floppy holds goes over two');
  const bad = await G.sendObjects(x.g, [W.putText(S.newSample('Lost'), 0x40, 'None')], 'x'); assert.deepEqual(bad, ['Lost']);
});
function midi() { const e = (...b) => b, t = [0, 0xff, 0x51, 3, 7, 0xa1, 0x20, ...e(0, 0x90, 60, 100), ...e(96, 60, 0), ...e(0, 0xe0, 0, 80), ...e(96, 0xc0, 5), 0, 0xff, 0x2f, 0]; return u8([...'MThd'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 6, 0, 0, 0, 1, 0, 96], [...'MTrk'].map((c) => c.charCodeAt(0)), [0, 0, 0, t.length], t)); }

test(M.name + ': a volume over several disks, with a wave in parts, and the settings of the unit', async () => {
  const x = demo(), long = (n, len) => { const r = S.soundToSample(n, [Int16Array.from({ length: len }, (_, i) => (i * 7) & 0x3fff)], 44100); return [r.sample, ...r.waves]; }, all = [...long('Long A', 600000), ...long('Long B', 900000)], sy = await x.read('system');
  const pg = [...all.filter((d) => d[0] === W.SP)].reduce((p, d) => W.addLink(p, W.nameOf(d), W.SP), S.newProgram()); W.setName(pg, '001');
  const disk = { label: 'A long volume 01', objects: [], others: [] }; G.putOnDisk(disk, [...G.toItems([...all, pg]), { type: W.SY, name: D.SETTINGS, data: sy }]); const l = G.imagesOf(disk).map((b, i) => new File([b], `${i}.img`)); assert.equal(l.length, 3); for (const f of l) assert.equal(f.size, 1474560);
  const asked = [], back = await G.openDisk([l[1]], async (gone, label) => { asked.push([gone, label]); return gone[0] === 1 ? [l[0]] : [l[2]]; }); assert.deepEqual(asked, [[[1, 3], 'A long volume'], [[3], 'A long volume']].slice(0, asked.length)); assert.equal(back.others.length, 0); assert.equal(back.objects.length, 6);
  for (const d of [...all, pg]) assert.deepEqual(back.objects.find((y) => y.type === d[0] && y.name === W.nameOf(d)).data, d); assert.deepEqual(back.objects.find((y) => y.type === W.SY).data, sy);
  const half = await G.openDisk(l[0]); assert.match(half.others.join(), /Long B: a part of this wave/); await assert.rejects(G.openDisk([l[0], new File([G.imagesOf({ label: 'X', objects: G.toItems([pg]) })[0]], 'y.img')]), /not disks of one volume/);
});

test(M.name + ': sequence: a MIDI file keeps notes, bends and tempo', () => {
  const s = Q.fromMidi(midi(), 'Song'), e = Q.eventsOf(s.data); assert.equal(e.tempo, 120); assert.deepEqual(e.events.map((x) => [x.tick, ...x.bytes]), [[0, 0x90, 60, 100], [96, 0x90, 60, 0], [96, 0xe0, 0, 80], [192, 0xc0, 5]]); assert.deepEqual(s.lost, []); assert.throws(() => Q.fromMidi(u8([1, 2, 3]), 'x'), /not a Standard/);
});

test(M.name + ': a sound in other words and back', () => {
  for (const o of [sample, bank]) { const d = o.init(); writeShown(d, par(o, 'cutoff'), 40, {}); const c = o.toCommon(d); assert.deepEqual(o.fromCommon(c).data, d); delete c.extra; const e = o.fromCommon(c).data; for (const k of ['cutoff', 'level', 'aAttack', 'aRelease', 'filter', 'coarse']) assert.equal(readParam(e, par(o, k)), readParam(d, par(o, k)), `${o.key} ${k}`); }
});

test(M.name + ': the pages draw, empty and with content', async () => {
  const x = demo(), draw = (p) => { const root = document.createElement('div'); p.view(root, x.g); return root; }; for (const p of def.pages) assert.ok(draw(p).childNodes.length); await def._test.catalog({ g: x.g }); G.putOnDisk(G._pages.diskOf(x.g), G.toItems([...x.sim.state.objects.values()].filter((d) => d[0] !== W.PG))); for (const p of def.pages) assert.ok(draw(p).childNodes.length);
});

test(M.name + ': settings that decide about others: solo, the recording input, where a recording goes', () => {
  let g = program.init(); for (const n of ['a', 'b', 'c']) g = W.addLink(g, n, W.SP); const solo = (i, v) => { writeShown(g, par(program, `solo_${i}`), v, {}); return [0, 1, 2].map((k) => g[W.linkAt(k) + 0x34]); };
  assert.deepEqual([solo(1, 1), solo(2, 1), solo(1, 0)], [[0x40, 0x80, 0x80], [0x80, 0x40, 0x80], [0, 0, 0]]);
  const y = system.init(), shown = (k) => !par(system, k).dynamic?.(y, {}).hidden, set = (k, v) => writeShown(y, par(system, k), v, {}); set('recIn', 1); set('recStereo', 0); set('recRate', 6); set('monOut', 2); assert.ok(shown('monOut') && shown('recStereo')); assert.equal(par(system, 'recRate').dynamic(y).options.length, 7);
  set('recIn', 3); assert.deepEqual(['recStereo', 'recRate', 'monOut'].map((k) => readParam(y, par(system, k))), [1, 3, 0]); assert.deepEqual(['recStereo', 'monOut', 'monLevel'].map(shown), [false, false, false]); assert.deepEqual(par(system, 'recRate').dynamic(y).options.map((o) => o[1]), ['ext', 'ext/2', 'ext/4', 'ext/8']);
  assert.deepEqual([0, 1, 2].map((v) => { set('recTo', v); return shown('recPgm'); }), [false, true, true]);
});

test(M.name + ': six or three effects, 16 or 32 channels, the longer lists', () => {
  assert.deepEqual([program.sections.filter((s) => /^fx/.test(s.key)).length, system.params.filter((p) => /^part\d/.test(p.key)).length], M === A5000 ? [6, 32] : [3, 16]); const last = (k) => par(sample, k).options.length; assert.equal(last('main'), M === A5000 ? 13 : 10); assert.equal(par(sample, 'channel').options.length, M.channels + 1);
  const d = S.newProgram(); par(program, 'fx0Type').set(d, 60); assert.deepEqual([d[0x66], d[0x67]], [60, 0], 'the A3000 has no such effect'); par(program, 'fx0Type').set(d, 20); assert.deepEqual([d[0x66], d[0x67]], [20, 20]);
});

test(M.name + ': takes objects, files and disks of the A3000 as its OS does', async () => {
  const old = soundOf(A3000), ow = wire(A3000), od = pagesOf(A3000), { sample: sp, waves } = old.soundToSample('Old one', [wave(3000)], 44100, { start: 100, end: 2999 }); sp[0xd2] = 55; const sb = ow.addMember(old.newBank('Old bank'), 'Old one'), pg = W.setName(ow.addLink(old.newProgram(), 'Old bank', W.SB), '001');
  const disk = { label: 'OLD', objects: [], others: [] }; od.putOnDisk(disk, od.toItems([sp, ...waves, sb, pg])); const back = await G.openDisk(new File([od.imagesOf(disk)[0]], 'o.img')), of = (t) => back.objects.find((o) => o.type === t).data;
  assert.deepEqual([W.SP, W.SB, W.PG].map((t) => W.goodSize(W.TAG_OF[t], of(t))), [true, true, true]); assert.equal(readParam(of(W.SP), par(sample, 'cutoff')), 55); assert.deepEqual(W.members(of(W.SB)), ['Old one']); assert.deepEqual(W.links(of(W.PG)).map((l) => l.name), ['Old bank']);
  const c = make(A3000).def.objects[1].toCommon(sp); assert.deepEqual(sample.fromCommon(c).data, S.upgrade(sp)); assert.ok(W.goodSize('SP', S.upgrade(sp))); const f = od.saveWavs([{ sp, waves }], 'x'), w = S.wavToSample(f[0].bytes, S.readSide(f[1].bytes)); assert.deepEqual(w.sample, S.upgrade(sp));
  const here = { label: 'NEW', objects: [], others: [] }; G.putOnDisk(here, back.objects); const there = await od.openDisk(new File([G.imagesOf(here)[0]], 'n.img')); assert.deepEqual(there.objects.find((o) => o.type === W.SP).data, sp, 'and the A3000 reads what is written here');
});
}
