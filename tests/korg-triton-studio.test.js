// Korg TRITON STUDIO (korg-triton-studio.js, built by korg-triton-def.js from the TRITON STUDIO model): what is its own
// beside the TRITON-Rack and the TRITON: seven EXB banks, 507 patterns, the Tone Adjusts and audio tracks of its songs and
// the three messages that carry them (6E, 48 or 50, 6F), its PCG with the DIV1 and INI1 chunks, against the simulator; its
// parameters against the OS 2.0.2's own setters and effect texts, run in an SH-3 interpreter (re/korg/tn), and its PCG
// against Korg's own (skipped where absent). No TRITON STUDIO here: nothing in this file was checked on a unit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/korg-triton-studio.js';
import rack, { _test as RT } from '../js/devices/defs/korg-triton-rack.js';
import { midiFor } from '../js/devices/defs/korg-triton-midi.js';
import { objectsFor } from '../js/devices/defs/korg-triton-objects.js';
import { libraryFor } from '../js/devices/defs/korg-triton-library.js';
import * as SEQ from '../js/devices/defs/korg-triton-seq.js';
import { simFor } from '../js/devices/defs/korg-triton-sim.js';
import { banksFor, TRITON_STUDIO, TRITON, TRITON_RACK } from '../js/devices/defs/korg-triton-model.js';
import { pcgFor, globalToPcg } from '../js/devices/defs/korg-triton-pcg.js';
import { deviceFamily } from '../js/devices/families.js';
import { loadDef } from '../js/devices/registry.js';

const rp = readParam;
let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const M = midiFor(TRITON_STUDIO);
const O = objectsFor(TRITON_STUDIO);
const L = libraryFor(TRITON_STUDIO);
const S = { ...SEQ, ...SEQ.seqFor(TRITON_STUDIO) };
const SIM = simFor(TRITON_STUDIO);
const K = banksFor(TRITON_STUDIO);
const { readPcg, writePcg } = pcgFor(TRITON_STUDIO);
const { msg, unit } = M;
const DATA = TRITON_STUDIO.data;
const RE = (f) => new URL(`../re/korg/tn/${f}`, import.meta.url);
const file = (f) => fs.readFileSync(RE(f));
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, entry: { id: 'korg-triton-studio' } };
const obj = (k) => def.objects.find((o) => o.key === k);
const U = (m) => Uint8Array.from(m);
const bytes = (d) => Array.from(d);
const answer = (sim, m) => { const r = (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0); return r.length ? r[r.length - 1][4] : null; };
const refusal = (sim, m) => { const r = sim.handle(U(m)); return [r[0][4], r[0][5]]; };
const param = (k, group, label) => T.PARAMS[k].find((p) => p.group === group && p.label === label && !p.spare);
const part = (k, t, label) => T.PARAMS[k].find((p) => p.section === `t${t}` && p.label === label);
const setName = (d, name, at = 0) => { d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0)), at); return d; };
/** A page api over the simulator: requests answered at once, sends handed on. */
function fakeApi(sim) {
  const client = {
    async request(b, { match }) {
      const out = (sim.handle(U(b)) || []).filter((x) => x[0] === 0xf0).map(U);
      const hit = out.find((r) => match(null, r));
      if (!hit) throw new Error('no reply');
      return { raw: hit };
    },
    async send(b) { sim.handle(U(b)); },
    s: { replyBps: 200000, timeout: 100 },
  };
  const g = { client, def, setBusy() {}, objectData: {}, setObjectData(o, d) { g.objectData[o] = d; } };
  return { ctx, g, toast() {}, send: (list) => { for (const m of list) sim.handle(U(m)); } };
}
/** What a page does with one change: the data written, the messages sent to the unit. */
function edit(sim, key, d, p, v) {
  writeParam(d, p, v);
  const c = { ...ctx, data: { [key]: d } };
  const out = p.send ? p.send(v, c) : obj(key).sendParam(p, v, d, c);
  for (const m of out || []) assert.ok([0x23, 0x40].includes(answer(sim, m)), `${p.label}: ${def.describe(U(m))}`);
  return (out || []).map((m) => m[4]);
}

const studio = TRITON_STUDIO;
const songOf = (name, fill = 0) => { const d = SIM.initMulti(name); d[3992] = fill; d[3995] = fill; return d; };
/** Every SysEx answer of the simulator to a message. */
const replies = (sim, m) => (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0).map(U);

test('TRITON STUDIO: registered, a workstation, identity 50 / 25, 2E, 37', async () => {
  assert.equal(await loadDef('korg-triton-studio'), def);
  assert.equal(deviceFamily({ id: 'korg-triton-studio', type: 'syn' }), 'workstation');
  const reply = (member) => U([0xf0, 0x7e, 0x02, 0x06, 0x02, 0x42, 0x50, 0x00, member, 0x00, 0x02, 0x00, 0x00, 0x00, 0xf7]);
  for (const m of [0x25, 0x2e, 0x37]) assert.equal(def.identity(reply(m)), true);
  for (const m of [0x05, 0x1c]) assert.equal(def.identity(reply(m)), false);
  assert.equal(rack.identity(reply(0x25)), false);
  assert.deepEqual(def.simulate().handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]).map((m) => [...m]), [[0xf0, 0x7e, 0, 6, 2, 0x42, 0x50, 0, def.simulate().handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0][8], 0, 0, 0, 2, 0, 0xf7]], 'as the OS builds it (0x0C0B8A6A), 2.0.2');
  assert.equal(def.describeIdentity(reply(0x25)), 'Korg TRITON STUDIO (global channel 3)');
  assert.ok(def.unitSetup.some((x) => x.required && /Exclusive/.test(x.name)));
});

test('TRITON STUDIO: objects, banks, numbers and names', () => {
  assert.deepEqual(def.objects.map((o) => [o.key, o.size]), [['program', 540], ['mossprogram', 604], ['combination', 448], ['multi', 4476], ['cuelist', 220], ['global', 870], ['drumkit', 4112], ['arppattern', 320], ['master', 18]]);
  const EXB = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((x) => `EXB-${x}`);
  const s = obj('program').slots;
  assert.deepEqual(s.banks.map(([, l]) => l.split(' ')[0]), ['A', 'B', 'C', 'D', 'E', ...EXB, 'G', ...Array.from({ length: 9 }, (_, i) => `g(${i + 1})`), 'g(d)']);
  assert.deepEqual([s.slotLabel(0, 0), s.slotLabel(12, 127), obj('mossprogram').slots.slotLabel(5, 7)], ['I-A000', 'E-G127', 'I-F007']);
  assert.deepEqual(obj('combination').slots.banks.map(([, l]) => l), ['A', 'B', 'C', 'D', 'E', ...EXB]);
  assert.deepEqual([0, 16, 112, 128, 143, 144].map((i) => K.kitLabel(i)), ['000(I-A/B)', '016(E-A)', '112(E-G)', '128(User)', '143(User)', '144(GM)']);
  assert.deepEqual([4, 5, 205, 301, 316, 317, 511].map((i) => K.arpLabel(i)), ['P004', 'U000(I-A/B)', 'U200(E-A)', 'U296(E-G)', 'U311(E-G)', 'U312(User)', 'U506(User)']);
  for (let k = 0; k < 153; k++) assert.equal(K.kitOfWord(K.wordOfKit(k)), k);
  assert.deepEqual([K.wordOfKit(128), K.wordOfKit(144)], [0x89, 0x40]);
  // bank select: EXB A-G 00/08-0E for both
  assert.deepEqual([K.bankSelect(5), K.bankSelect(6), K.bankSelect(12), K.combiBankSelect(5), K.combiBankSelect(11)], [[0, 5], [0, 8], [0, 14], [0, 8], [0, 14]]);
  const p = part('combination', 0, 'Program Select');
  assert.equal(p.max, (23 << 7) | 127);
  assert.ok(!p.options.some(([, l]) => /^E-H/.test(l)) && p.options.some(([, l]) => /^E-G/.test(l)));
  // its Piano sample bank: named multisamples
  const d = SIM.initProgram();
  const [ms, bank] = [param('program', 'OSC1', 'High Multisample'), T.PARAMS.program.find((x) => x.offset === 0xe8)];
  assert.ok(ms && bank.options.some(([v, l]) => v === 9 && l === 'Piano') && bank.options.filter(([v]) => v === 9).length === 1);
  d[0xe8] = 9;
  assert.deepEqual(ms.dynamic(d, ctx).options.map(([, l]) => l), DATA.PIANO.map((n, i) => `${String(i).padStart(3, '0')}: ${n}`));
  const said = JSON.stringify(def.objects.map((o) => [o.note, o.label, o.page, o.sendAll?.title, (o.actions || []).map((a) => [a.label, a.title]), o.slots?.note, o.sections])) + JSON.stringify([def.coverage, def.requests.map((r) => r.label), def.templates.map((t) => t.label)]);
  assert.ok(!/multi\b(?!-)|Multi\b|EXB-H\b|TRITON-Rack/.test(said), /.{0,40}(multi\b|Multi\b|EXB-H\b|TRITON-Rack).{0,20}/.exec(said)?.[0]);
});

test('TRITON STUDIO: a song\'s Tone Adjusts and audio tracks', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const d = Uint8Array.from(await obj('multi').fetch(api));
  assert.equal(d.length, 4476);
  const dest = part('multi', 15, 'Tone Adjust 6');
  const value = part('multi', 15, 'Tone Adjust 6 Value');
  assert.deepEqual([dest.offset, value.offset, dest.sg, dest.si, value.si], [4372, 4374, 0x30, 10, 11]);
  assert.equal(dest.options.length, 25);
  assert.deepEqual(edit(sim, 'multi', d, dest, 16), [0x4e, 0x41]);
  assert.deepEqual(edit(sim, 'multi', d, value, -150), [0x41]);
  assert.deepEqual(bytes(d.subarray(4372, 4376)), [16, 0, 0xff, 0x6a]);
  assert.deepEqual(bytes(S.multiRecord(sim.state.seq, 0).subarray(3992)), bytes(d.subarray(3992)));
  // another parameter keeps the number, as on the unit: outside the new range it is shown so
  assert.deepEqual([value.dynamic(d, ctx).min, value.dynamic(d, ctx).max], [-199, 199]);
  assert.deepEqual(edit(sim, 'multi', d, dest, 23), [0x41]);
  const on = value.dynamic(d, ctx);
  assert.equal(rp(d, value), -150);
  assert.match(on.options ? on.options.find(([v]) => v === -150)[1] : on.format(-150), /-150.*outside/);
  // the audio tracks, and the file they play
  const level = T.PARAMS.multi.find((p) => p.group === 'Audio Track 2' && p.label === 'Level');
  assert.deepEqual(edit(sim, 'multi', d, level, 90), [0x41]);
  assert.equal(S.multiRecord(sim.state.seq, 0)[4464], 90);
  const wave = T.PARAMS.multi.find((p) => p.key === 'mewave');
  assert.equal(wave.dynamic(d, ctx).format(), 'none');
  d.set([...'HDD/SONG.WAV'].map((c) => c.charCodeAt(0)), 4376);
  assert.equal(wave.dynamic(d, ctx).format(), 'HDD/SONG.WAV');
  assert.ok(obj('multi').sections.some((s) => s.key === 'Audio tracks'));
});

test('TRITON STUDIO: a Tone Adjust is written as the OS writes it, for each of its 25 parameters', { skip: !fs.existsSync(RE('studio/work/adjust41.json')) }, () => {
  const J = JSON.parse(file('studio/work/adjust41.json'));
  const [dest, value] = [part('multi', 0, 'Tone Adjust 1'), part('multi', 0, 'Tone Adjust 1 Value')];
  const init = U(DATA.INIT_MULTI);
  const run = (before, p, v) => { const d = U(init); for (const [q, x] of before) writeParam(d, q, x); const was = U(d); writeParam(d, p, v); return bytes(d).flatMap((b, i) => (b === was[i] ? [] : [[i, b]])); };
  assert.equal(new Set(J.values.map(([k]) => k)).size, 25);
  for (const [k, v, change] of J.values) assert.deepEqual(run([[dest, k]], value, v), change, `parameter ${k} = ${v}`);
  for (const [was, v, to, change] of J.dest) assert.deepEqual(run([[dest, was], [value, v]], dest, to), change, `parameter ${was} to ${to}`);
});

test('TRITON STUDIO: the songs travel in three messages (6E, 48, 6F); a 48 alone gives every song the initial bytes', async () => {
  const sim = def.simulate();
  sim.state.seq = S.buildSeq([{ n: 2, record: songOf('Two', 7), events: new Uint8Array(20) }, { n: 0, record: songOf('Zero', 9) }], { current: 2 });
  const got = replies(sim, msg.seqRequest(ctx));
  assert.deepEqual(got.map((m) => m[4]), [0x6e, 0x48, 0x6f]);
  assert.deepEqual(bytes(got[0]), [0xf0, 0x42, 0x30, 0x50, 0x6e, 0, 1, 0x7f, 0xf7]);
  assert.equal(M.dumpData(got[1]).length, S.HEAD + 2 * 3992 + 20);
  const extra = M.dumpData(got[2]);
  assert.deepEqual([extra.length, extra[0], extra[484]], [968, 7, 9], 'in the order of the song list');
  for (const m of got) { assert.equal(def.skipOnSend(m), null); assert.doesNotMatch(def.describe(m), /undefined|unknown/i); }
  // read and written back as one, nothing between
  const api = fakeApi(sim);
  api.g.client.request = async (b, { match }) => { const out = replies(sim, b); const hit = out.find((r) => match(null, r)); if (!hit) throw new Error('no reply'); return { raw: hit }; };
  const d = Uint8Array.from(await obj('multi').fetch(api));
  assert.deepEqual([O.nameOf(d), d[3992]], ['Two', 7]);
  sim.state.log.length = 0;
  setName(d, 'Named');
  obj('multi').nameField[0].send?.(d, ctx);
  obj('multi').sendAll.build(d, { ...ctx, data: { multi: d } });
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  const sent = sim.state.log.map((m) => m[4]);
  assert.deepEqual(sent.slice(-3), [0x6e, 0x48, 0x6f]);
  assert.equal(O.nameOf(S.multiRecord(sim.state.seq, 2)), 'Named');
  assert.deepEqual(S.multiNames(sim.state.seq).map(([n]) => n), [2, 0]);
  assert.deepEqual([S.multiRecord(sim.state.seq, 2)[3992], S.multiRecord(sim.state.seq, 0)[3992]], [7, 9]);
  // the Branch Library: one entry with its three messages; the mode change goes before the 6E
  const items = def.libraryItems(got, ctx);
  assert.deepEqual(items.map((x) => [x.object, x.msgs.length]), [[null, 3], ['multi', 0], ['multi', 0]]);
  assert.equal(items[1].single[3992], 7);
  const out = got.flatMap((m) => (def.rewriteOnSend(m, ctx) || [m])).map((m) => m[4]);
  assert.deepEqual(out, [0x4e, 0x6e, 0x48, 0x6f]);
  assert.deepEqual((def.rewriteOnSend(got[1], ctx) || []).map((m) => m[4]), [0x4e, 0x48], 'a 48 alone');
  const other = def.simulate();
  assert.equal(answer(other, got[0]), null);
  assert.equal(answer(other, got[1]), 0x23);
  assert.deepEqual(S.validMultis(other.state.seq), [0, 1, 5], 'held until the 6F');
  assert.equal(answer(other, got[2]), 0x23);
  assert.deepEqual(other.state.seq, S.relocate(S.joinSeq(M.dumpData(got[1]), extra)));
  assert.equal(answer(other, got[1]), 0x23);
  assert.deepEqual(bytes(S.multiRecord(other.state.seq, 2).subarray(3992)), DATA.INIT_MULTI.slice(3992));
  assert.deepEqual(def.objects.find((o) => o.key === 'multi').fromSyx(got).slice(3992), S.multiRecord(S.joinSeq(M.dumpData(got[1]), extra), 2).slice(3992));
  // the TRITON leaves the 6E and 6F out and takes the 48
  const triton = await loadDef('korg-triton');
  assert.match(triton.skipOnSend(got[0]), /TRITON STUDIO/);
  assert.match(triton.skipOnSend(got[2]), /TRITON STUDIO/);
  assert.equal(triton.skipOnSend(got[1]), null);
});

test('TRITON STUDIO: programs, kits, patterns and the global settings; the simulator refuses what it has not', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const d = Uint8Array.from(await obj('program').fetch(api));
  const arp = T.PARAMS.program.find((p) => p.fmt === 'arp');
  edit(sim, 'program', d, arp, 511);
  assert.deepEqual([d[arp.offset], (d[arp.offset + 1] >> 5) & 1], [255, 1]);
  assert.deepEqual(bytes(sim.state.prog), bytes(d));
  for (const m of obj('program').slots.store(12, 127, ctx, setName(d, 'Stored G127'))) sim.handle(U(m));
  assert.equal(O.nameOf(sim.programs[12][127]), 'Stored G127');
  assert.deepEqual(refusal(sim, msg.programsRequest(ctx, M.KIND.bank, 13)), [0x24, 1]);
  O.arpState.pattern = 506;
  assert.equal(O.nameOf(await obj('arppattern').fetch(api)), 'Pat U506(User)');
  O.arpState.pattern = 0;
  O.kitState.kit = 143;
  assert.equal(O.nameOf(await obj('drumkit').fetch(api)), 'Kit 143(User)');
  O.kitState.kit = 0;
  const g = await obj('global').fetch(api);
  assert.equal(g.length, 870);
  const pan = T.PARAMS.global.find((p) => p.group === 'mLAN' && p.label === 'Input2 Pan');
  assert.equal(pan.offset, 866);
  const text = (label) => { const p = T.PARAMS.global.find((x) => x.label === label); const v = rp(g, p); return p.options ? p.options.find(([x]) => x === v)?.[1] : p.format(v); };
  assert.match(text('System Clock'), /^Internal/);
  assert.ok(T.PARAMS.global.find((p) => p.label === 'System Clock').readOnly);
  assert.ok(!T.PARAMS.global.some((p) => /Memory Protect Internal HDD/.test(p.label)));
});

test('TRITON STUDIO: the all data dump in its own layout and the TRITON\'s, to and from the others', () => {
  const sim = def.simulate();
  sim.programs[12][9] = SIM.initProgram('Carried');
  sim.state.seq = S.buildSeq([{ n: 4, record: songOf('Four', 5) }]);
  const all = replies(sim, msg.allDataRequest(ctx));
  assert.deepEqual(all.map((m) => m[4]), [0x6e, 0x50, 0x6f]);
  assert.equal(all[1][6], 1);
  const items = def.libraryItems(all, ctx);
  assert.deepEqual(['global', 'drumkit', 'arppattern', 'combination', 'program', 'mossprogram', 'multi'].map((o) => items.filter((x) => x.object === o).length), [1, 144, 507, 1536, 1536, 128, 1]);
  assert.equal(items.find((x) => x.object === 'multi').single[3992], 5);
  const mine = def.simulate();
  for (const m of all) { assert.equal(def.skipOnSend(m), null); for (const x of def.rewriteOnSend(m, ctx) || [m]) { const a = answer(mine, x); assert.ok(a === 0x23 || (x[4] === 0x6e && a === null)); } }
  assert.equal(O.nameOf(mine.programs[12][9]), 'Carried');
  assert.deepEqual(mine.state.seq, sim.state.seq);
  // to the Rack, in parts, without its 179 further patterns
  const other = rack.simulate();
  const parts = rack.rewriteOnSend(all[1], ctx);
  assert.equal(parts.length, 1 + 144 + 328 + 12 + 13 + 2);
  for (const m of parts) assert.equal(answer(other, m), 0x23, rack.describe(U(m)));
  assert.equal(O.nameOf(other.programs[12][9]), 'Carried');
  // a TRITON's 50: the S/P DIF and mLAN inputs it leaves out as Korg's preload has them
  const TS = simFor(TRITON).simulate();
  const small = U(TS.handle(U(midiFor(TRITON).msg.allDataRequest(ctx)))[0]);
  assert.equal(def.skipOnSend(small), null);
  const list = def.libraryItems([small], ctx);
  const glob = list.find((x) => x.object === 'global').single;
  assert.deepEqual([glob.length, ...glob.subarray(850)], [870, ...studio.globalMore]);
  assert.equal(list.filter((x) => x.object === 'arppattern').length, 232);
  assert.equal(answer(mine, small), 0x23);
});

test('TRITON STUDIO: PCG and .SNG files', async () => {
  const sim = def.simulate();
  const api = { ...fakeApi(sim), confirm: async () => true };
  const items = [
    { object: 'program', bank: 12, index: 5, data: SIM.initProgram('PCG Program') }, { object: 'mossprogram', bank: 5, index: 6, data: SIM.initMoss('PCG MOSS') },
    { object: 'combination', bank: 11, index: 127, data: SIM.initCombi('PCG Combi') }, { object: 'drumkit', bank: 0, index: 143, data: SIM.initKit('PCG Kit') },
    { object: 'arppattern', bank: 0, index: 506, data: SIM.initArp('PCG Pattern') }, { object: 'global', bank: 0, index: 0, data: SIM.initGlobal() },
  ];
  const pcg = writePcg(items);
  const read = readPcg(pcg);
  assert.equal(read.from, 'TRITON STUDIO');
  for (const it of items) assert.deepEqual(read.items.find((x) => x.object === it.object && x.bank === it.bank && x.index === it.index).data, it.data, it.object);
  await def.files.find((x) => x.kind === 'korg-pcg').actions[1].run(api, { bytes: pcg, name: 'X.PCG' });
  assert.equal(O.nameOf(sim.arps[506]), 'PCG Pattern');
  // on the Rack: the patterns it has not are named, its longer lists kept
  const onRack = pcgFor(TRITON_RACK).readPcg(pcg);
  assert.equal(onRack.items.filter((x) => x.object === 'arppattern').length, 16);
  assert.match(onRack.dropped.join(), /ARP1 ABK1 bank 20007 from item 16/);
  // .SNG: the further bytes at the end, where the word at 0x14 says
  const image = S.buildSeq([{ n: 3, record: songOf('Three', 3), events: new Uint8Array(24) }]);
  const sng = S.writeSng(image);
  assert.equal(((sng[0x14] << 24) | (sng[0x15] << 16) | (sng[0x16] << 8) | sng[0x17]) >>> 0, sng.length - 484);
  assert.deepEqual(S.readSng(sng).image, image);
  const TS = SEQ.seqFor(TRITON);
  assert.equal(TS.readSng(sng).multis[0][1], 'Three');
  const old = S.readSng(TS.writeSng(TS.buildSeq([{ n: 3, record: simFor(TRITON).initMulti('Old') }])));
  assert.deepEqual(bytes(S.multiRecord(old.image, 3).subarray(3992)), DATA.INIT_MULTI.slice(3992));
  // an "EXCL" chunk behind the songs stays
  const chunk = Uint8Array.from([...'EXCL'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 4, 1, 2, 3, 4]));
  const more = new Uint8Array(sng.length + chunk.length);
  more.set(sng); more.set(chunk, sng.length);
  assert.deepEqual(S.writeSng(S.readSng(more).image), more);
});

test('TRITON STUDIO: Korg\'s own preload PCG is read whole and written back byte for byte', { skip: !fs.existsSync(RE('files/STUDIO_PRELOAD.PCG')) }, () => {
  const b = U(file('files/STUDIO_PRELOAD.PCG'));
  const r = readPcg(b);
  assert.equal(r.from, 'TRITON STUDIO');
  assert.deepEqual(r.dropped, []);
  assert.equal(r.items.length, 640 + 512 + 32 + 395 + 1);
  const w = writePcg(r.items);
  const diff = [];
  for (let i = 0; i < Math.max(b.length, w.length); i++) if (b[i] !== w[i]) diff.push(i);
  assert.deepEqual([w.length, diff.slice(0, 12)], [b.length, []]);
  assert.deepEqual(bytes(r.items.at(-1).data.subarray(850)), studio.globalMore);
});

test('TRITON STUDIO: the complete dump bank by bank, sent back into another unit', () => {
  const sim = def.simulate();
  sim.state.seq = S.buildSeq([{ n: 1, record: songOf('One', 1) }]);
  const target = def.simulate();
  const labels = def.fullDump.map((s) => s.request);
  assert.equal(labels.filter((l) => /programs$/.test(l)).length, 13);
  assert.equal(labels.filter((l) => /combinations$/.test(l)).length, 12);
  for (const s of def.fullDump) {
    const got = replies(sim, def.requests.find((x) => x.label === s.request).bytes(ctx));
    for (const m of got) assert.ok(s.accept(m), s.request);
    if (typeof s.expect === 'function') assert.deepEqual([s.expect(got.slice(0, 2)), s.expect(got)], [false, true]);
    if (got[0][4] === 0x42) continue;
    for (const m of got) {
      assert.equal(def.skipOnSend(m), null, s.request);
      for (const x of def.rewriteOnSend(m, ctx) || [m]) { const a = answer(target, x); assert.ok(a === 0x23 || (x[4] === 0x6e && a === null), s.request); }
    }
  }
  assert.deepEqual(target.programs, sim.programs);
  assert.deepEqual(target.combis, sim.combis);
  assert.deepEqual(target.arps, sim.arps);
  assert.deepEqual(target.state.seq, sim.state.seq);
});

test('TRITON STUDIO: translator round trips, and its songs and sounds on the TRITON', async () => {
  const triton = await loadDef('korg-triton');
  const to = (k) => triton.objects.find((o) => o.key === k);
  for (const [key, make] of [['program', SIM.initProgram], ['mossprogram', SIM.initMoss], ['combination', SIM.initCombi], ['multi', SIM.initMulti], ['drumkit', SIM.initKit], ['arppattern', SIM.initArp]]) {
    const d = make('Round Trip');
    if (key === 'multi') d[3992] = 4;
    const c = obj(key).toCommon(d);
    assert.equal(c.extra.model, 'korg-triton-studio', key);
    assert.deepEqual(bytes(obj(key).fromCommon(c, make()).data), bytes(d), key);
    const there = to(key).fromCommon(c, simFor(TRITON)[{ program: 'initProgram', mossprogram: 'initMoss', combination: 'initCombi', multi: 'initMulti', drumkit: 'initKit', arppattern: 'initArp' }[key]]());
    assert.equal(there.data.length, to(key).size, `${key} on the TRITON`);
    if (key === 'multi') assert.match(there.report.approximated.concat(there.report.dropped || []).join(), /Tone Adjust/);
    const back = obj(key).fromCommon(to(key).toCommon(there.data), make());
    assert.equal(back.data.length, obj(key).size, `${key} from the TRITON`);
  }
  const piano = SIM.initProgram('Piano');
  piano[0xe8] = 9;
  const r = to('program').fromCommon(obj('program').toCommon(piano), simFor(TRITON).initProgram());
  assert.match(JSON.stringify(r.report), /Piano/);
});

test('TRITON STUDIO: the client puts nothing between a 6E and its 6F', async () => {
  const order = [];
  const client = { send: async (b) => { order.push(b[4]); }, request: async (b) => { order.push(b[4]); await new Promise((f) => setTimeout(f, 1)); return { raw: [0xf0, 0x42, 0x30, 0x50, 0x23, 0xf7] }; } };
  const image = S.buildSeq([{ n: 1, record: songOf('One', 1) }]);
  const { seqMessages } = (await import('../js/devices/defs/korg-triton-commands.js')).commandsFor(TRITON_STUDIO);
  const run = L.sendInTurn({ g: { client } }, seqMessages(ctx, image));
  assert.deepEqual(order, [0x6e, 0x48, 0x6f], 'all queued before the first answer');
  assert.equal(await run, 0);
});

test('TRITON STUDIO: every value has its text; enumerations are lists; no unmapped byte without a note', () => {
  let shown = 0;
  for (const [key, params] of Object.entries(T.PARAMS)) {
    const keys = new Set(params.map((p) => p.key));
    assert.equal(keys.size, params.length, `${key}: keys`);
    const o = obj(key);
    const d = o.init();
    for (const p of params) {
      if (p.hidden || p.spare || p.key.startsWith('kx')) continue;
      const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
      if (q.hidden) continue;
      const v = rp(d, q);
      const text = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
      assert.ok(text != null && !/\\x|undefined|NaN|\[object/.test(text), `${key} ${p.group} ${q.label} = ${v}: ${text}`);
      const bad = /\\x|undefined|NaN|\[object/;
      if (q.options) assert.ok(!q.options.some(([, l]) => bad.test(l)), `${key} ${p.group} ${q.label}: options`);
      else for (const x of [q.min, q.max]) if (q.format && Number.isFinite(x)) assert.ok(!bad.test(q.format(x)), `${key} ${p.group} ${q.label} = ${x}: ${q.format(x)}`);
      shown++;
    }
  }
  assert.ok(shown > 7500, `${shown} values`);
  // every value of every effect type, in IFX1
  let values = 0;
  for (let t = 0; t < DATA.EFFECTS.length; t++) {
    const d = SIM.initProgram();
    d[O.BLOCKS[0].type] = t;
    for (const p of T.PARAMS.program) {
      const q = p.fx === 'IFX1' && p.dynamic ? p.dynamic(d, ctx) : null;
      if (!q || q.hidden) continue;
      for (let v = q.min; v <= q.max; v++, values++) {
        const text = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
        if (text == null || /[^ -~]|\\x|undefined|NaN/.test(text)) assert.fail(`effect ${t} ${q.label} = ${v}: ${text}`);
      }
    }
  }
  assert.ok(values > 250000, `${values} effect values`);
  for (const p of T.PARAMS.program.concat(T.PARAMS.mossprogram)) if (/AMS\d?$|Assign$|Waveform$/.test(p.label) && !p.spare && !p.fx && p.osc === undefined) assert.ok(p.options, `${p.group} ${p.label} is a list`);
});


test('TRITON STUDIO: the writes are the OS\'s own setters (SH-3 interpreter)', { skip: !fs.existsSync(new URL('../re/korg/tn/studio/work/rack_set41.json', import.meta.url)) }, () => {
  const J = JSON.parse(fs.readFileSync(new URL('../re/korg/tn/studio/work/rack_set41.json', import.meta.url)));
  const INIT = { program: DATA.INIT_PROGRAM, moss: DATA.INIT_MOSS, combination: DATA.INIT_COMBI, multi: DATA.INIT_MULTI };
  const seen = {};
  for (const [k, init] of Object.entries(INIT)) {
    const params = T.PARAMS[k === 'moss' ? 'mossprogram' : k];
    const by = new Map(params.filter((p) => p.sg >= 0 && !p.spare && !p.fx && p.perf === undefined && p.osc === undefined).map((p) => [`${p.sg}:${p.si}`, p]));
    let values = 0;
    for (const [sg, si, , was, sets] of J[k]) {
      const types = [init[O.MOSS_TYPE_AT[0]], init[O.MOSS_TYPE_AT[1]]];
      let p = by.get(`${sg}:${si}`);
      if (!p && k === 'moss') {
        const t = DATA.MOSS_OSC.findIndex((o) => o[1] === sg);
        const d = U(init);
        for (const o of [0, 1]) {
          d[O.MOSS_TYPE_AT[0]] = o ? 0 : t; d[O.MOSS_TYPE_AT[1]] = o ? t : 0;
          const hit = params.find((q) => q.osc === o && String(q.address(d)) === `${sg},${si}`);
          if (hit) { p = hit; types[0] = d[O.MOSS_TYPE_AT[0]]; types[1] = d[O.MOSS_TYPE_AT[1]]; break; }
        }
      }
      assert.ok(p, `${k} ${sg}:${si}: no parameter`);
      // the editor's own part: a new effect or oscillator type loads values, Voice Reserve is held at what is left
      if (p.fmt === 'fx' || O.MOSS_TYPE_AT.includes(p.offset) && k === 'moss') continue;
      for (const [v, change] of sets) {
        if (v === was) continue;
        if (k === 'moss' && p.label === 'Voice Assign Mode' && v > p.max) continue; // the setter stores a 3, which its page has no word for
        if (/^prog/.test(p.fmt) && v >> 7 === 5) continue; // bank F: refused without an EXB-MOSS board (0x0C169C24), and the interpreter has none
        const os = U(init);
        for (const [at, b] of change) os[at] = b;
        const mine = U(init);
        if (k === 'moss') { mine[O.MOSS_TYPE_AT[0]] = types[0]; mine[O.MOSS_TYPE_AT[1]] = types[1]; }
        if (p.label === 'Voice Reserve' && v > p.dynamic(mine).max) continue;
        writeParam(mine, p, v);
        if (k === 'moss') { mine[O.MOSS_TYPE_AT[0]] = init[O.MOSS_TYPE_AT[0]]; mine[O.MOSS_TYPE_AT[1]] = init[O.MOSS_TYPE_AT[1]]; }
        assert.deepEqual(bytes(mine), bytes(os), `${k} ${p.group} ${p.label} = ${v}`);
        values++;
      }
    }
    seen[k] = values;
  }
  assert.ok(seen.program > 1300 && seen.moss > 2700 && seen.combination > 1700 && seen.multi > 3800, JSON.stringify(seen));
});


test('TRITON STUDIO: every effect value is the text the OS draws (SH-3 interpreter)', { skip: !fs.existsSync(RE('studio/work/rack_fxtexts.json')) }, () => {
  const J = JSON.parse(file('studio/work/rack_fxtexts.json'));
  const DMOD = JSON.parse(file('triton/work/dmod_texts.json')).map((x) => x.replace(/: ?CC#(\d+)$/, '(CC#$1)'));
  // the display's column spaces, its bar and note characters, and the unit after a number go
  const NOTE = { 81: '1', 82: '1/2', 84: '1/8', 85: '1/16', 86: '1/32' };
  const plain = (t) => String(t ?? '').replace(/ note triplet$/, 'T').replace(/ note$/, '').replace(/^1\/1(?=T|$)/, '1').replace(/\\x(8[12456])(3?)/g, (_, c, x) => `${NOTE[c]}${x && 'T'}`).replace(/♩(3?)/g, (_, x) => `1/4${x && 'T'}`).replace(/\\x8[89ab]/g, '').replace(/\s+/g, '').replace(/^\+/, '').toLowerCase();
  const bare = (t) => plain(t).replace(/(db|cent|msec|ms|sec|(?<=\d)s|hz|khz|deg|rpm|%|bpm)$/, '');
  let same = 0;
  const other = [];
  for (let t = 1; t < 103; t++) {
    const d = SIM.initProgram();
    d[O.BLOCKS[0].type] = t;
    for (const p of T.PARAMS.program) {
      const q = p.fx === 'IFX1' && p.dynamic ? p.dynamic(d, ctx) : null;
      let os = q && !q.hidden && !q.readOnly ? J[`${t}.${p.si}`] : null;
      if (os?.[0] === 'None' && os[1] === 'Gate1') os = DMOD; // the pages open the popup's list, not the display function's
      if (!os || os.every((x) => !plain(x))) continue;
      for (let v = q.min; v <= q.max; v++) {
        const mine = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
        const his = os[v - q.min];
        if (bare(mine) === bare(his)) same++; else other.push(`${t} ${q.label} ${v}: "${mine}" / "${his}"`);
      }
    }
  }
  assert.deepEqual(other.slice(0, 40), [], `${other.length} differ, ${same} the same`);
  assert.ok(same > 100000, `${same} values`);
});


test('TRITON STUDIO: the GenericContext reads, names and read-back against the simulator (self-tests)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 1500, bytesPerSecond: 200000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'korg-triton-studio', title: 'Korg Triton', model: 'Triton', sysex: '42', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  const r = await runSelfTests(g, { writes: true, confirm: async () => true });
  // a PCM program is current in the simulator, so the MOSS page's read says where the program is
  const bad = r.results.filter((x) => x.status === 'fail' && !/mossprogram/.test(x.key));
  assert.deepEqual(bad.map((x) => `${x.key}: ${x.detail}`), []);
  assert.ok(r.results.filter((x) => x.status === 'pass').length >= 8, `${r.results.length} tests`);
  g.destroy();
});


test('TRITON STUDIO: row 78 pages (Tracks / Timbres tabs, Category tab, the Tones explained)', async () => {
  const { row78Pages, checkRow78 } = await import('./helpers/korgx-row78.js');
  checkRow78(await row78Pages(def, 'Triton'), 16);
});
