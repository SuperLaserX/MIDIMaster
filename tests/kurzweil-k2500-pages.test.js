// Kurzweil K2500, K2600 and K2661: the Songs, Samples and Object files pages and what they are made of, on the editors' demo units
// (which answer as the operating systems do in tests/kurzweil-k2500-songs-emu.test.js).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import k2500 from '../js/devices/defs/kurzweil-k2500.js';
import k2600 from '../js/devices/defs/kurzweil-k2600.js';
import k2661 from '../js/devices/defs/kurzweil-k2661.js';
import * as F from '../js/devices/defs/kurzweil-k2500-files.js';
import * as M from '../js/devices/defs/kurzweil-k2500-model.js';
import { toolsOf } from '../js/devices/defs/kurzweil-k2500-unit.js';
import { Soundblock } from '../js/devices/kurzweil-k2000/model/soundblock.js';
import * as song from '../js/devices/kurzweil-k2000/model/song.js';
import { readAudio } from '../js/devices/kurzweil-k2000/disk/krz.js';
import { Emitter } from '../js/core/emitter.js';
import { GenericContext } from '../js/devices/generic/module.js';
import { fitFor } from '../js/devices/generic/sendto.js';
import { MainLibrary, KvStore, MemoryFolder } from '../js/core/mainlib/store.js';
import { getDevice } from '../js/devices/registry.js';
import { patchFromObject } from '../js/devices/patches.js';
import { parseWav, writeWav } from '../js/core/wav.js';
import { installFakeDom, settle, answer, change, openDialog } from './helpers/fakedom.js';
import { krzFile } from './helpers/kurzweil-files.js';

const { T } = M, waitFor = async (pred, ms = 8000) => { for (let t = 0; t < ms && !pred(); t += 10) await new Promise((r) => setTimeout(r, 10)); return pred(); };
const button = (root, label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0], tag = (root, t) => root.findAll((e) => e.tagName === t), row = (root, text) => tag(root, 'TR').find((r) => r.textContent.includes(text));
let restore, picked = null, saved = [], realUrl = null;
before(() => {
  restore = installFakeDom();
  const make = document.createElement;
  document.createElement = (t) => { const e = make(t); if (t === 'input') e.click = () => { if (e.attributes.type === 'file' || e.type === 'file') { e.files = picked; e.dispatchEvent(new Event('change')); } }; return e; };
  realUrl = URL.createObjectURL; URL.createObjectURL = (b) => { saved.push(b); return 'blob:x'; };
});
after(() => { URL.createObjectURL = realUrl; restore(); });

for (const [UNIT, def] of [['K2500', k2500], ['K2600', k2600], ['K2661', k2661]]) {
const obj = (key) => def.objects.find((o) => o.key === key);
async function unit() {
  const sim = def.simulate(), errors = [], lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const transport = Object.assign(new Emitter(), { input: { name: 'x' }, output: { name: 'x' }, send(b) { for (const r of sim.handle(Uint8Array.from(b)) || []) setTimeout(() => this.emit('sysex', Uint8Array.from(r)), 0); } });
  const host = { demo: false, transport, useTransport() {}, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 500, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } }, setBusy() {}, setStatus() {}, setOnline() {}, error: (e) => errors.push(e), shell: { real: {}, mainLibrary: async () => lib } };
  const g = new GenericContext(host, getDevice(def.unitId), def);
  g.client.s.minGap = 0; g.error = (e) => errors.push(e);
  const root = document.createElement('div');
  return { g, sim, errors, lib, root, K: toolsOf(g, { id: def.unitId, name: UNIT }, { NAMES: {} }), at: (type, id) => sim.state.mem.get(`${type}:${id}`), show: (key, params = {}) => def.pages.find((p) => p.key === key).view(root, g, params), ok: () => assert.deepEqual(errors.map((e) => e.stack ?? e.message), []) };
}

test(`${UNIT}: the Songs page: settings live, a step added and written, a MIDI file in and out, the library`, async () => {
  const u = await unit(), page = u.show('songs', { id: 200 });
  assert.ok(await waitFor(() => u.root.textContent.includes('Arrangement')), u.root.textContent.slice(0, 300));
  const tempo = tag(u.root, 'INPUT').find((e) => e.attributes.type === 'number' && String(e.value) === '120');
  change(tempo, '96');
  assert.ok(await waitFor(() => u.at(T.SONG, 200).data[1] === 96), 'the tempo is in the unit');
  const GM = u.root.findAll((e) => e.classList.contains('p-label') && e.textContent === 'GM');
  assert.equal(GM.length, UNIT === 'K2500' ? 0 : 1, 'GM Mode is the K2600\'s and K2661\'s');
  button(u.root, 'Add step').click(); await settle(3);
  button(u.root, 'Write').click(); assert.ok(await waitFor(() => !!openDialog())); await answer('Write');
  assert.ok(await waitFor(() => song.decodeSong(u.at(T.SONG, 200).data).steps.length === 2), 'two steps in the unit');
  await waitFor(() => !u.g.client.pending); await settle(5);
  // a MIDI file out, and in again as a new song
  saved = []; button(u.root, 'Export MIDI file...').click(); await waitFor(() => !!openDialog()); await answer('Export');
  assert.ok(await waitFor(() => saved.length === 1));
  const smf = new Uint8Array(await saved[0].arrayBuffer());
  picked = [{ name: 'Again.mid', arrayBuffer: async () => smf.buffer }];
  button(u.root, 'Import MIDI file...').click(); assert.ok(await waitFor(() => !!openDialog())); await answer('Write');
  assert.ok(await waitFor(() => !!u.at(T.SONG, 201)), 'the next free ID');
  const events = (d) => [...song.songEvents(d)].filter((e) => e.status >= 0x80 && e.status < 0xf0).map((e) => `${e.time} ${e.status} ${[...(e.data ?? e.bytes ?? [])]}`).sort();
  assert.equal(events(u.at(T.SONG, 201).data).length, events(u.at(T.SONG, 200).data).length); assert.ok(events(u.at(T.SONG, 201).data).length >= 28);
  await waitFor(() => !u.g.client.pending); await settle(5);
  // the Head Library keeps it as a song that can be sent
  button(u.root, 'Add to Head Library').click(); await waitFor(() => !!openDialog()); await answer('Add');
  assert.ok(await waitFor(() => u.lib.subs().length === 1));
  const r = (await u.lib.getSub(u.lib.subs()[0].id)).patches[0];
  assert.equal(r.kind, 'song'); assert.equal(r.device, def.unitId); assert.deepEqual(fitFor(u.g, r), { mode: 'data' });
  page.destroy(); u.ok();
});

test(`${UNIT}: a WAV file into the unit and back, its settings, a keymap of it, split, delete`, async () => {
  const u = await unit(), page = u.show('samples');
  assert.ok(await waitFor(() => !!row(u.root, 'Demo Pluck')), 'the list');
  assert.match(u.root.textContent, /KB of sample memory free/);
  const left = Float32Array.from({ length: 900 }, (_, i) => Math.round(9000 * Math.sin(i / 9)) / 32768), right = left.map((x) => -x / 2);
  const file = { name: 'Two Sides.wav', arrayBuffer: async () => { const b = writeWav([left, right].map((x) => Int16Array.from(x, (v) => Math.round(v * 32768))), 22050, { start: 100, end: 800 }); return b instanceof ArrayBuffer ? b : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } };
  picked = [file];
  button(u.root, 'Send WAV...').click(); assert.ok(await waitFor(() => !!openDialog())); await answer('Send');
  assert.ok(await waitFor(() => u.root.textContent.includes('Part 2 (right)')), u.errors.map((e) => e.stack).join() + u.root.textContent.slice(-400));
  const s = u.at(T.SAMPLE, 202), b = new Soundblock(s.data);
  assert.equal(s.name, 'Two Sides'); assert.ok(b.stereo); assert.equal(b.headers.length, 2); assert.ok(b.headers.every((x) => x.looped && x.loopStart - x.start === 100 && x.rootKey === 60 && x.flags & 0x30));
  assert.ok(!u.at(T.SAMPLE, 999) && !u.at(T.SAMPLE, 998), 'the spare ones are gone');
  assert.equal(b.headers[0].end - b.headers[0].start, 800, 'a loop ends the sample');
  await waitFor(() => !u.g.client.pending && !u.K.busy);
  // back as a WAV file
  saved = []; button(u.root, 'Save stereo WAV').click(); assert.ok(await waitFor(() => saved.length === 1), 'saved');
  const back = parseWav(await saved[0].arrayBuffer());
  assert.equal(back.channels.length, 2); assert.equal(back.sampleRate, 22050); assert.equal(back.loop.start, 100);
  for (const [c, was] of [[0, left], [1, right]]) for (let i = 0; i < 801; i++) assert.ok(Math.abs(back.channels[c][i] - was[i]) <= 10 / 32768, `${c} ${i}: ${back.channels[c][i]} ${was[i]}`);
  await waitFor(() => !u.K.busy); await settle(5);
  // the root key takes the highest pitch along
  const pitch = b.headers[0].maxPitch, key = tag(u.root, 'SELECT').find((x) => x.value === '60');
  change(key, '72');
  assert.ok(await waitFor(() => new Soundblock(s.data).headers[0].rootKey === 72 || new Soundblock(u.at(T.SAMPLE, 202).data).headers[0].rootKey === 72));
  assert.equal(new Soundblock(u.at(T.SAMPLE, 202).data).headers[0].maxPitch, pitch + 1200);
  // a keymap of two samples
  for (const n of ['Demo Pluck', 'Two Sides']) { const box = tag(row(u.root, n), 'INPUT')[0]; change(box, true); }
  button(u.root, 'New keymap...').click(); assert.ok(await waitFor(() => !!openDialog())); await answer('Create');
  assert.ok(await waitFor(() => !!u.at(T.KEYMAP, 202)));
  const k = M.readObject(T.KEYMAP, u.at(T.KEYMAP, 202).data), smp = (midi) => { const a = M.entryAt(0, midi - 12); return k[a + 3] << 8 | k[a + 4]; };
  assert.equal(smp(60), 200); assert.equal(smp(66), 200); assert.equal(smp(67), 202); assert.equal(smp(100), 202);
  // split, delete: what is left keeps its audio
  button(u.root, 'Split...').click(); assert.ok(await waitFor(() => !!openDialog())); await answer('Split');
  assert.ok(await waitFor(() => !!u.at(T.SAMPLE, 204)), 'two samples of it');
  await waitFor(() => !u.g.client.pending); await settle(5);
  button(u.root, 'Delete').click(); assert.ok(await waitFor(() => !!openDialog())); await answer('Delete');
  assert.ok(await waitFor(() => !u.at(T.SAMPLE, 202)));
  const got = await u.K.sds(null, (sds) => u.K.receive(sds, 204, 0));
  assert.ok(Math.abs(got.samples[50] / 32768 - right[50]) < 0.0004);
  await settle(10); page.destroy(); u.ok();
});

test(`${UNIT}: an object file with samples goes in under free IDs, everything pointing where it went`, async () => {
  const u = await unit();
  // a file: a program -> a keymap -> a stereo sample whose audio lies in the middle of the file's words, a song, a setup
  const words = Int16Array.from({ length: 500 }, (_, i) => (i * 16) - 4000);
  const one = (lo, hi) => { const d = Uint8Array.from(u.at(T.SAMPLE, 200).data); for (const [f, v] of [[8, lo], [12, lo], [16, lo], [20, hi]]) { d[12 + f] = 0; d[13 + f] = 0; d[14 + f] = v >> 8; d[15 + f] = v; } return d; };
  const smp = F.joinParts([one(100, 299), one(300, 499)], 60), map = M.objectForm(T.KEYMAP, F.keymapFor(def, [{ id: 7, root: 60 }]));
  const p = obj('program').init(), setup = obj('setup').init();
  M.put16(p, M.layerAt(0) + 0x9c, 5);
  const prog = M.objectForm(T.PROGRAM, p);
  const zone = obj('setup').params.find((x) => x.key.startsWith('z1.') && x.label === 'Program'); zone.set(setup, 300);
  const bytes = krzFile([{ type: T.PROGRAM, id: 300, name: 'In File', data: prog }, { type: T.KEYMAP, id: 5, name: 'Map', data: map }, { type: T.SAMPLE, id: 7, name: 'Pair', data: smp }, { type: T.SETUP, id: 200, name: 'Set', data: M.objectForm(T.SETUP, setup) }, { type: T.SONG, id: 60, name: 'Tune', data: song.NEW_SONG }], words);
  picked = [Object.assign(new Blob([bytes]), { name: 'TEST.K25' })];
  const page = u.show('files'); button(u.root, 'Open files...').click();
  assert.ok(await waitFor(() => !!row(u.root, 'Pair')), u.root.textContent + u.errors);
  assert.ok(await waitFor(() => !u.g.client.pending && /objects, /.test(u.root.textContent)));
  await settle(20);
  button(u.root, `Send to ${UNIT}`).click();
  assert.ok(await waitFor(() => /of 5 sent/.test(u.root.textContent)), u.root.textContent.slice(0, 600));
  assert.match(u.root.textContent, /5 of 5 sent/);
  const of = (type, name) => [...u.sim.state.mem.values()].find((o) => o.type === type && o.name === name);
  const s = of(T.SAMPLE, 'Pair'), k = of(T.KEYMAP, 'Map'), g = of(T.PROGRAM, 'In File'), st = of(T.SETUP, 'Set');
  assert.ok(s.id >= 202 && k.id >= 202 && g.id >= 203 && st.id === 201 && of(T.SONG, 'Tune').id === 201);
  const kd = M.readObject(T.KEYMAP, k.data), a = M.entryAt(0, 48); assert.equal(kd[a + 3] << 8 | kd[a + 4], s.id);
  const pd = M.readObject(T.PROGRAM, g.data), c = M.layerAt(0) + 0x9c; assert.equal(pd[c] << 8 | pd[c + 1], k.id);
  assert.equal(zone.get(M.readObject(T.SETUP, st.data)), g.id);
  await waitFor(() => !u.K.busy && !u.g.client.pending);
  for (const [part, lo] of [[0, 100], [1, 300]]) { const got = await u.K.sds(null, (sds) => u.K.receive(sds, s.id, part)); assert.equal(got.samples.length, 200); assert.ok([...got.samples].every((v, i) => Math.abs(v - words[lo + i]) <= 8), `part ${part}`); }
  await settle(10); page.destroy(); u.ok();
});

test(`${UNIT}: a refused transfer leaves no spare sample, and a replaced sample's audio is freed first`, async () => {
  const u = await unit(), pcm = [new Int16Array(400).fill(1600), new Int16Array(400).fill(-1600)], ranges = pcm.map((x, i) => ({ lo: i * 400, hi: i * 400 + 399, rate: 44100, headers: [0] }));
  let n = 0;
  await assert.rejects(u.K.sds(null, (sds) => F.putSample(u.K, sds, { id: 210, name: 'X', ranges, pcm: async (r) => { if (n++) throw new Error('gone'); return pcm[r.lo / 400]; } })), /gone/);
  assert.ok(![...u.sim.state.mem.values()].some((o) => o.type === T.SAMPLE && o.id > 201)); assert.equal(u.g.client.hold, null);
  const before0 = u.sim.state.audio.free();
  for (let i = 0; i < 2; i++) { await u.K.sds(null, (sds) => F.putSample(u.K, sds, { id: 210, name: 'X', replaces: !!i, ranges, pcm: async (r) => pcm[r.lo / 400] })); assert.equal(u.sim.state.audio.free(), before0 - 800); }
  u.ok();
});

test(`${UNIT}: Head Library: programs carry what they use, and go back into a file as they were`, async () => {
  const words = Int16Array.from({ length: 300 }, (_, i) => i * 8), base = def.simulate().state.mem.get(`${T.SAMPLE}:200`).data;
  const d = Uint8Array.from(base); for (const [f, v] of [[8, 50], [12, 50], [16, 50], [20, 249]]) { d.fill(0, 12 + f, 16 + f); d[15 + f] = v; }
  const p = obj('program').init(); M.put16(p, M.layerAt(0) + 0x9c, 230);
  const file = krzFile([{ type: T.PROGRAM, id: 230, name: 'Prog', data: M.objectForm(T.PROGRAM, p) }, { type: T.KEYMAP, id: 230, name: 'Map', data: M.objectForm(T.KEYMAP, F.keymapFor(def, [{ id: 230, root: 60 }])) }, { type: T.SAMPLE, id: 230, name: 'Smp', data: d }, { type: T.SAMPLE, id: 231, name: 'Lone', data: d }], words);
  const { importFiles } = await import('../js/core/mainlib/importers.js');
  const r = await importFiles([{ name: UNIT === 'K2500' ? 'A.K25' : 'A.K26', bytes: file }], UNIT === 'K2661' ? { device: def.unitId } : {}); // both units write .K26
  assert.deepEqual(r.patches.map((x) => [x.kind, x.name, x.device.id, x.samples.length]), [['program', 'Prog', def.unitId, 1], ['sample', 'Lone', def.unitId, 1]]);
  assert.equal(r.report[0].device, UNIT); assert.equal(r.samples.length, 2);
  const again = await F.fileFromPatches(def, r.patches, async (id) => r.samples.find((s) => s.id === id), 'A'), items = F.describe(def, again);
  assert.deepEqual(items.map((i) => [i.type, i.id, i.status]), [[132, 230, 'ok'], [133, 230, 'ok'], [134, 230, 'ok'], [134, 231, 'ok']]);
  assert.deepEqual([...await readAudio(again, 50, 200)], [...words.subarray(50, 250)]);
});

test(`${UNIT}: from the Head Library: a map keeps its ID, is not replaced unasked, and nothing goes out when the unit's lists cannot be read`, async () => {
  const u = await unit(), entry = getDevice(def.unitId), vel = obj('velocity').init(), sub = await u.lib.createSub('Maps');
  vel[M.HEAD + 1] = 9; M.label(vel, 'Lib Map', 200);
  await u.lib.addPatches(sub, [patchFromObject(entry, def, obj('velocity'), vel, { name: 'Lib Map', source: { file: 'A.K25' } })]);
  u.sim.state.mem.set(`${T.VELOCITY}:200`, { type: T.VELOCITY, id: 200, name: 'Mine', data: M.objectForm(T.VELOCITY, obj('velocity').init()) });
  const page = u.show('files');
  button(u.root, 'From Head Library...').click(); assert.ok(await waitFor(() => !!openDialog())); await answer('Next');
  assert.ok(await waitFor(() => row(u.root, 'Lib Map')), u.root.textContent.slice(-400));
  assert.match(row(u.root, 'Lib Map').textContent, /200/);
  change(tag(u.root, 'SELECT').find((e) => e.value === 'free'), 'keep');
  assert.ok(await waitFor(() => /Replaces 1 in the unit: Velocity Map 200/.test(u.root.textContent)));
  const list = u.g.client.request; u.g.client.request = async () => { throw new Error('no answer'); };
  button(u.root, `Send to ${UNIT}`).click(); assert.ok(await waitFor(() => u.errors.length > 0)); await settle(10);
  assert.equal(openDialog(), null); assert.equal(u.at(T.VELOCITY, 200).name, 'Mine');
  u.g.client.request = list; page.destroy();
});
}
