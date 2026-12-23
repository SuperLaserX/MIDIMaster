// Korg TR (korg-tr.js): the TRITON Le's editor with what the TR's own OS 1.0.4 image has otherwise (members 19 / 22 / 2B,
// 425 + 45 multisamples, 417 + 101 drumsamples, USB MIDI, MIDI Clock Ext-USB, its sequencer addresses). The Le's shared parts
// are tested in korg-triton-le.test.js, every setter against the TR's OS in korg-os-writes.test.js. No TR here: nothing in
// this file was checked on a unit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/korg-tr.js';
import le, { _test as TL } from '../js/devices/defs/korg-triton-le.js';
import microx from '../js/devices/defs/korg-microx.js';
import * as M from '../js/devices/defs/korg-microx-midi.js';
import * as O from '../js/devices/defs/korg-microx-objects.js';
import * as SIM from '../js/devices/defs/korg-microx-sim.js';
import * as S from '../js/devices/defs/korg-tritonle-seq.js';
import { TR, TRITON_LE } from '../js/devices/defs/korg-microx-model.js';
import { loadDef } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, entry: { id: 'korg-tr' } };
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const U = (m) => Uint8Array.from(m);
const msg = M.msgFor(TR);
const answer = (sim, m) => { const r = (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0); return r.length ? r[r.length - 1][4] : null; };
const reply = (member) => U([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x63, 0x00, member, 0x00, 0, 0, 1, 0, 0xf7]);
const init = (name) => SIM.initProgram(name, TR);
const at = (offset) => T.PROGRAM.find((p) => p.offset === offset && /Multisample|MS Bank/.test(p.label));

test('TR: registered; identity members 19 / 22 / 2B, never the TRITON Le\'s', async () => {
  assert.equal(await loadDef('korg-tr'), def);
  assert.deepEqual(def.deviceIds, ['korg-tr']);
  for (const [m, name] of [[0x19, 'TR 61'], [0x22, 'TR 76'], [0x2b, 'TR 88']]) {
    assert.equal(def.identity(reply(m)), true, name);
    assert.equal(le.identity(reply(m)), false, `${name} is not a Le`);
    assert.equal(def.describeIdentity(reply(m)), `Korg ${name} (global channel 1)`);
  }
  for (const m of [0x01, 0x0a, 0x13]) { assert.equal(def.identity(reply(m)), false); assert.equal(le.identity(reply(m)), true); }
  assert.equal(def.sysex.model, 0x63);
  assert.equal(def.unitName, 'TR');
  assert.match(def.coverage, /^Edits every TR object over/);
  const sim = def.simulate();
  const id = U(sim.handle(U(M.identityRequest()))[0]);
  assert.equal(def.identity(id), true, 'the simulator is a TR');
});

test('TR: its USB ports, and what each connection does', () => {
  const { input } = def.ports;
  // the names in the OS's USB descriptors ("TR", "TR _ KEYBOARD", "TR _ SOUND"), with what Windows puts round them
  for (const p of ['TR', 'TR _ KEYBOARD', 'TR _ SOUND', '2- TR', 'TR 1 KEYBOARD', 'KORG TR 1 SOUND']) assert.ok(input.test(p), p);
  for (const p of ['TR-8S', 'TR-8S CTRL', 'TR-Rack', 'TR-808', 'TR8', 'TRITON', 'MIDI (OCTA-CAPTURE)', 'KONTROL']) assert.ok(!input.test(p), p);
  const usb = def.link({ input: 'TR 1 KEYBOARD', output: 'TR 1 SOUND' });
  const din = def.link({ input: 'MIDI (OCTA-CAPTURE)', output: 'MIDI (OCTA-CAPTURE)' });
  assert.equal(usb.key, 'usb');
  assert.equal(din.key, 'din');
  assert.match(`${usb.note} ${din.note}`, /MIDI OUT/);
  const need = def.unitSetup.map((x) => x.name);
  for (const n of ['MIDI Filter "Exclusive"', 'USB cable', 'Memory Protect', 'Bank Map', 'MIDI Clock']) assert.ok(need.includes(n), n);
});

test('TR: sample banks are stored as ids: ROM 0, RAM 1, EX 127, each with its list', () => {
  // the OS makes the EX bank's header itself: 45 multisamples, 101 drumsamples, id 127 (0x004901B8); a bank chosen on the
  // panel is stored and sent as that id (0x0050EA24, 0x0049473A)
  const bank = at(0x88);
  assert.deepEqual(bank.options, [[0, 'ROM'], [1, 'RAM'], [127, 'EX']]);
  const ms = at(0x86);
  const d = init('Banks');
  assert.equal(ms.dynamic(d, ctx).options.length, 425);
  writeParam(d, bank, 127);
  assert.equal(d[0x88], 127);
  const ex = ms.dynamic(d, ctx);
  assert.equal(ex.options.length, 45);
  assert.equal(ex.options[0][1], `000: ${TR.sampleBanks[127].ms[0]}`);
  assert.deepEqual(TR.sampleBanks[127].ms.filter((n) => TR.multisamples.includes(n)), []);
  writeParam(d, bank, 1);
  assert.equal(ms.dynamic(d, ctx).format(12), 'RAM 012');
  // an id that is no bank of the TR (a Le 88's Piano board) is shown and kept
  d[0x88] = 9;
  const odd = { ...bank, ...bank.dynamic(d, ctx) };
  assert.equal(odd.options.find(([v]) => v === 9)[1], 'Bank (id 9): not on the TR');
  assert.equal(readParam(d, bank), 9);
  // the drum kits' keys: 417 ROM, 101 EX, named on the drum map too
  const kit = obj('drumkit');
  const k = SIM.initKit('Kit');
  const col = (l) => kit.params.find((p) => p.note === 60 && p.column === l);
  assert.equal(col('High Drumsample').dynamic(k, ctx).options.length, 417);
  const msgs = kit.sendParam(col('High Drumsample Bank'), 127, k, ctx) || [];
  writeParam(k, col('High Drumsample Bank'), 127);
  writeParam(k, col('High Drumsample'), 100);
  assert.equal(k[0x10 + 0x20 * 60], 127);
  assert.equal(col('High Drumsample').dynamic(k, ctx).options.length, 101);
  assert.ok(Array.isArray(msgs));
  // the change message carries the id (14 bits: 00 7F)
  const e = init('x');
  e[0x88] = 127;
  M.unit.mode = null;
  obj('program').sendParam(bank, 127, e, ctx); // the first goes with the whole program
  const m = obj('program').sendParam(bank, 127, e, ctx).slice(-1)[0];
  assert.equal(m[4], 0x41);
  assert.deepEqual(Array.from(m).slice(-3), [0, 0x7f, 0xf7]);
});

test('TR: MIDI Clock has Ext-USB; the rest of its tables are the Le\'s', () => {
  const ram = T.GLOBAL.find((p) => p.label === 'MIDI Clock' && p.group === 'On the unit only (read only)');
  const clock = (bits) => { M.noteModeData(U([0xf0, 0x42, 0x30, 0x63, 0x42, 4, 0, bits, 0, 0, 0xf7])); return ram.dynamic(null, ctx).format(); };
  assert.equal(clock(0), 'Internal');
  M.unit.mode = null;
  const same = (P, Q) => { assert.equal(P.length, Q.length); P.forEach((p, i) => { if (!/Bank$|MIDI Clock/.test(p.label)) assert.deepEqual([p.label, p.offset, p.min, p.max, p.sg, p.si], [Q[i].label, Q[i].offset, Q[i].min, Q[i].max, Q[i].sg, Q[i].si]); }); };
  same(T.PROGRAM.filter((p) => p.offset !== undefined), TL.PROGRAM.filter((p) => p.offset !== undefined));
  same(T.COMBI, TL.COMBI);
  same(T.MULTI, TL.MULTI);
});

test('TR: the simulator reads and writes; banks, kits and patterns as the Le', () => {
  const sim = def.simulate();
  assert.equal(M.dumpData(U(sim.handle(U(msg.programsRequest(ctx, 0, 0, 0)))[0])).length, 512 * 444);
  assert.equal(answer(sim, msg.mode(ctx, 2)), 0x23);
  assert.equal(answer(sim, msg.program(ctx, init('Into D'))), 0x23);
  assert.equal(answer(sim, msg.writeProgram(ctx, 3, 127)), 0x21);
  assert.equal(O.nameOf(sim.programs[3 * 128 + 127]), 'Into D');
  assert.equal(answer(sim, msg.writeProgram(ctx, 4, 0)), 0x22);
  assert.equal(answer(sim, msg.kitsRequest(ctx, 1, 24)), 0x24);
  assert.equal(answer(sim, msg.arpsRequest(ctx, 1, 216)), 0x24);
  const seq = M.dumpData(U(sim.handle(U(msg.seqRequest(ctx)))[0]));
  assert.equal((seq[0] << 24 | seq[1] << 16 | seq[2] << 8 | seq[3]) >>> 0, 0x011a7de8, 'its own event memory address');
  // a Le's memory sent to it: taken, its addresses moved as the OS moves them
  const theirs = S.buildSeq([{ n: 0, record: SIM.initSong('From a Le', TRITON_LE), events: new Uint8Array(24) }]);
  assert.equal(answer(sim, msg.seq(ctx, theirs, S.seqSize(theirs))), 0x23);
  assert.equal((sim.state.seq[0] << 24 | sim.state.seq[1] << 16 | sim.state.seq[2] << 8 | sim.state.seq[3]) >>> 0, 0x011a7de8);
  assert.deepEqual(S.songNames(sim.state.seq), [[0, 'From a Le']]);
});

const reloc = new URL('../re/korg/tr/work/reloc.json', import.meta.url);
test('TR: a TRITON Le memory is moved as the TR\'s OS moves it (0x00582D6E in the SH-3 interpreter)', { skip: !fs.existsSync(reloc) }, () => {
  const { before: from, after: to } = JSON.parse(fs.readFileSync(reloc));
  const got = S.relocate(U(from), TR.eventStart);
  // (byte 810, the song playing, is set by the caller; word 912 the interpreter's memory moved, the OS leaves it)
  const names = [0, 4, ...Array.from({ length: 200 }, (_, n) => 8 + 4 * n)];
  for (const o of names) assert.deepEqual(Array.from(got.slice(o, o + 4)), to.slice(o, o + 4), `word ${o}`);
  const diff = []; got.forEach((b, i) => { if (b !== to[i]) diff.push(i); });
  const songs = S.validSongs(got).map((n) => S.songAt(got, n));
  assert.ok(diff.every((i) => i === 810 || songs.some((s) => i >= s + 912 && i < s + 916)), `${diff.slice(0, 8)}`);
  assert.ok(from.some((b, i) => b !== to[i]), 'something moved');
});

for (const model of [TR, TRITON_LE]) {
  test(`${model.name}: a song from elsewhere keeps the event addresses of the song it replaces`, () => {
    const events = (n) => U(Array.from({ length: 40 + 8 * n }, (_, i) => i & 255));
    const words = [...Array.from({ length: 18 }, (_, i) => 844 + 4 * i), ...Array.from({ length: 100 }, (_, i) => 936 + 24 * i)];
    const record = (n) => { const r = SIM.initSong(`Song ${n}`, model); words.forEach((o, i) => r.set([1, 0x1b, i, 4 * n], o)); return r; };
    const img = S.buildSeq([0, 1].map((n) => ({ n, record: record(n), events: events(n) })), { start: model.eventStart });
    const was = S.songRecord(img, 1);
    const out = S.withSong(img, 1, SIM.initSong('Other', model)); // an init: no addresses of its own
    const now = S.songRecord(out, 1);
    assert.equal(O.nameOf(now), 'Other');
    for (const o of words) assert.deepEqual(Array.from(now.slice(o, o + 4)), Array.from(was.slice(o, o + 4)), `word ${o}`);
  });
}

test('TR: .SNG and PCG files are the Le\'s format', () => {
  const img = S.buildSeq([{ n: 2, record: SIM.initSong('Song 2', TR), events: new Uint8Array(24) }], { start: TR.eventStart });
  const back = S.readLeSng(S.writeLeSng(img));
  assert.deepEqual(back.songs, [[2, 'Song 2']]);
  assert.deepEqual(def.files.map((f) => f.label).slice(0, 1), ['TR PCG']);
  assert.ok(def.files.some((f) => f.kind === 'korg-sng'));
});

test('TR: translators: round trips, and a Le\'s sounds with the samples the other does not have named', () => {
  const p = init('Round Trip');
  p[0x88] = 127; p[0x8a + 1] = 3;
  const prog = obj('program');
  const c = prog.toCommon(p);
  assert.equal(c.extra.model, 'korg-tr');
  assert.deepEqual(Array.from(prog.fromCommon(c, init()).data), Array.from(p));
  assert.equal(c.osc[0].wave, prog.toCommon(p).osc[0].wave);
  // to the Le: bytes kept, the EX samples said to be missing
  const toLe = obj('program', le).fromCommon(c, SIM.initProgram('x', TRITON_LE));
  assert.deepEqual(Array.from(toLe.data), Array.from(p));
  assert.ok(JSON.stringify(toLe.report).includes(TR.sampleBanks[127].ms[(p[0x86] << 8 | p[0x87]) & 0xfff]), JSON.stringify(toLe.report));
  // and a plain Le program comes over whole
  const q = SIM.initProgram('Le', TRITON_LE);
  assert.deepEqual(Array.from(prog.fromCommon(obj('program', le).toCommon(q), init()).data), Array.from(q));
  // without the family bytes: an EX sample is found by its name, and stored under the EX bank's id
  const named = prog.fromCommon({ ...c, extra: undefined, osc: [{ ...c.osc[0], wave: `rom:${TR.sampleBanks[127].ms[5]}` }] }, init());
  assert.deepEqual([named.data[0x88], named.data[0x87]], [127, 5]);
  for (const [k, d] of [['combination', SIM.initCombi('C', TR)], ['multi', SIM.initSong('S', TR)], ['drumkit', SIM.initKit('K')], ['arppattern', SIM.initArp('A')]]) {
    if (!obj(k).toCommon) continue;
    assert.deepEqual(Array.from(obj(k).fromCommon(obj(k).toCommon(d), Uint8Array.from(d).fill(0)).data), Array.from(d), k);
  }
  assert.ok(prog.fromCommon(microx.objects[0].toCommon(SIM.initProgram('mX')), init()).report.approximated.length);
});

test('TR or TRITON Le: a recording goes to the model whose reply or sequencer addresses it holds', () => {
  const seqOf = (d, id) => U(d.simulate().handle(U(msg.seqRequest({ ...ctx, entry: { id } })))[0]);
  const trSeq = seqOf(def, 'korg-tr'); const leSeq = seqOf(le, 'korg-triton-le');
  assert.ok(def.prefer([trSeq]) > le.prefer([trSeq]));
  assert.ok(le.prefer([leSeq]) > def.prefer([leSeq]));
  assert.ok(def.prefer([reply(0x22)]) > le.prefer([reply(0x22)]));
  assert.ok(le.prefer([reply(0x0a)]) > def.prefer([reply(0x0a)]));
});

test('TR: the GenericContext reads, names and read-back against the simulator (self-tests)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 1500, bytesPerSecond: 200000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'korg-tr', title: 'Korg TR', model: 'TR', sysex: '42', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  const r = await runSelfTests(g, { writes: true, confirm: async () => true });
  assert.deepEqual(r.results.filter((x) => x.status === 'fail').map((x) => `${x.key}: ${x.detail}`), []);
  assert.ok(r.results.filter((x) => x.status === 'pass').length >= 8, `${r.results.length} tests`);
  g.destroy();
});

test('TR: row 78 pages, as the Le (Tracks / Timbres tabs, Category tab)', async () => {
  const { row78Pages, checkRow78 } = await import('./helpers/korgx-row78.js');
  checkRow78(await row78Pages(def, 'TR'), 16);
});
