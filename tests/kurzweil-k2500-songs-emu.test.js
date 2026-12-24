// Songs and samples of the K2500, K2600 and K2661 against the units' own operating systems (5.01, 4.11 and 1.30) in the emulator
// (tools/k2500/os_songs.py and os_sds.py; not runnable without the systems' files, then skipped): the page texts, MIDI files out
// and in, and the messages the Samples and Object files pages send, answered by the system as by the demo unit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as song from '../js/devices/kurzweil-k2000/model/song.js';
import { commonFields, fieldText } from '../js/devices/defs/kurzweil-k2500-song.js';
import { putSample, keymapFor } from '../js/devices/defs/kurzweil-k2500-files.js';
import { T, readObject, objectForm } from '../js/devices/defs/kurzweil-k2500-model.js';
import { toolsOf } from '../js/devices/defs/kurzweil-k2500-unit.js';
import { Soundblock } from '../js/devices/kurzweil-k2000/model/soundblock.js';
import { Emitter } from '../js/core/emitter.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { installFakeDom } from './helpers/fakedom.js';

const root = fileURLToPath(new URL('..', import.meta.url)).replaceAll('\\', '/'), work = `${root}re/tmp/erica-linn/`;
const there = fs.existsSync(`${root}tools/k2500/os_songs.py`) && fs.existsSync(`${work}k25/fw/K25V501.KOS`) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const skipped = there ? false : 'the operating systems and their tools are not here';
const python = (tool, args, input) => { const r = spawnSync('python', ['-I', `${root}tools/k2500/${tool}.py`, ...args], { input, maxBuffer: 1e9, env: { ...process.env, TEMP: work, TMP: work, TMPDIR: work } }); assert.equal(r.status, 0, String(r.stderr).slice(-1500)); return r.stdout; };
const hex = (b) => Buffer.from(b).toString('hex'), bytes = (x) => Uint8Array.from(Buffer.from(x, 'hex'));

for (const unit of ['k2500', 'k2600', 'k2661']) {
const id = `kurzweil-${unit}`, skip = skipped || (unit === 'k2661' && !fs.existsSync(`${work}k25/fw/2661s130.kos`) ? 'the K2661\'s operating system is not here' : false);

test(`${unit}: songs: page texts, MIDI files out and in, as the OS`, { skip }, () => {
  const out = `${work}songs-test-${unit}.json`;
  python('os_songs', [unit, out, '--random', '4']);
  const V = JSON.parse(fs.readFileSync(out, 'utf8')); fs.rmSync(out);
  assert.equal(V.newSong, hex(song.NEW_SONG));
  // the pages' texts: on NewSong with three steps, among songs 200-202
  const base = [...song.NEW_SONG.slice(0, 42)]; base[14] = 3;
  const data0 = Uint8Array.from([...base, ...[0, 1, 2].flatMap(() => [...song.NEW_SONG.slice(42, 52)]), 0, 0x3e]), names = { 1: { name: 'NewSong', inRam: false }, 200: { name: 'Other Song', inRam: true }, 201: { name: '', inRam: true }, 202: { name: 'Edited', inRam: true } };
  const G7 = { 0: 'tempo', 1: 'timeSigNum', 40: 'timeSigDen', 2: 'effectChan', 3: 'chainTo', 20: 'startStep', 21: 'tempoControl', 22: 'triggerChan', 23: 'triggerCtl', 99: 'gm' }, G4 = { 1: 'song', 18: 'xpose', 19: 'times', 20: 'mode', 21: 'loKey', 22: 'hiKey', 23: 'latch', 24: 'velTrk' };
  let n = 0;
  for (const t of V.texts) {
    const data = Uint8Array.from(t.item === 99 ? song.NEW_SONG : data0), track = t.item >= 24 ? t.item - 23 : t.item - 3;
    for (const [at, v] of t.writes) data[at] = v;
    const key = t.group === 7 ? G7[t.item] : G4[t.item];
    let f, where = {};
    if (t.group === 7) { if (key) f = commonFields(id).find((x) => x.key === key); else { f = song.TRACK_FIELDS.find((x) => x.key === (t.item < 20 ? 'drumTrack' : 'trackDest')); where = { track }; } } else if (key) { f = song.STEP_FIELDS.find((x) => x.key === key); where = { step: t.step }; } else continue; // step numbers and mutes: tests/k2000-songs.test.js
    assert.equal(fieldText(f, song.readField(data, f, where), (i) => names[i] || null, where.track), t.text.trimEnd(), `${t.group}/${t.item} ${JSON.stringify(t.writes)}`); n++;
  }
  assert.ok(n > 1500, String(n));
  // MIDI files out: made exact, byte for byte the OS's
  const programs = new Map(V.programs); let made = 0;
  for (const x of V.exports) {
    const ram = new Map(x.ram.map((o) => [o.id, o.name])), program = (i) => (ram.has(i) ? { name: ram.get(i), inRam: true } : programs.has(i) ? { name: programs.get(i), inRam: false } : null);
    const ours = () => song.exportSmf({ data: bytes(x.song.data), name: x.song.name }, x.type, { program, master: bytes(V.master) }, { exact: true });
    if (x.ok === 1 && !x.overrun) { assert.equal(hex(ours()), x.smf, `${x.label} type ${x.type}`); made++; }
  }
  assert.ok(made > 60, String(made));
  // MIDI files in: the OS reads each song we make, and writes the same file of it as we do
  const songs = [];
  for (const x of V.imports) { let r = null; try { r = song.importSmf(bytes(x.smf), { name: x.name }); } catch { /* no song in it */ } if (r) songs.push(r); }
  const files = JSON.parse(python('os_songs', [unit, 'export'], JSON.stringify(songs.map((s) => [s.name, hex(s.data), 1]))));
  let same = 0;
  songs.forEach((s, i) => { let ours = null; try { ours = hex(song.exportSmf({ data: s.data, name: s.name }, 1, { program: (p) => (programs.has(p) ? { name: programs.get(p), inRam: false } : null), master: bytes(V.master) }, { exact: true })); } catch { /* refused by both */ } if (files[i][0] === 1) { assert.equal(files[i][1], ours, `song ${i}`); same++; } else assert.equal(ours, null, `song ${i}`); });
  assert.ok(same > 15, String(same));
});

test(`${unit}: samples: the OS answers every message the editor sends as the demo unit does, and ends with the same samples`, { skip }, async () => {
  const restore = installFakeDom();
  try {
    const def = (await import(`../js/devices/defs/${id}.js`)).default, sim = def.simulate(), log = [];
    for (const [k, o] of sim.state.mem) if (o.type === 134) sim.state.mem.delete(k);
    sim.state.rom.clear(); sim.state.audio.tidy(); // the emulated unit starts without samples
    const transport = Object.assign(new Emitter(), { input: {}, output: { name: 'x' }, send(b) { const r = (sim.handle(Uint8Array.from(b)) || []).map(hex); log.push([hex(b), r]); for (const x of r) setTimeout(() => this.emit('sysex', bytes(x)), 0); } });
    const g = { transport, client: new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 500, bytesPerSecond: 1e6 }), connected: true, error(e) { throw e; } }, K = toolsOf(g, { id, name: unit }, { NAMES: {} }), C = K.client;
    const wave = (n, k) => Int16Array.from({ length: n }, (_, i) => Math.round(9000 * Math.sin(i / k)) & ~8), put = (o, pcm) => K.sds(null, (sds) => putSample(K, sds, { ...o, ranges: pcm.map((x, i) => ({ lo: i * 5000, hi: i * 5000 + x.length - 1, rate: 44100, headers: [i] })), pcm: async (r) => pcm[r.lo / 5000] }));
    const strip = (o) => { for (const r of o.ranges ?? []) r.headers = [0]; return o; };
    await put(strip({ id: 300, name: 'Stereo', root: 48, loop: { loop: true, loopStart: 20, loopEnd: 119 } }), [wave(120, 5), wave(120, 7)]);
    await put({ id: 301, name: 'Mono' }, [wave(90, 4)]);
    const file = Uint8Array.from((await C.readObject(134, 300)).data); // an object as in a file, its audio at 0 and 5000
    for (const [at, lo] of [[12, 0], [44, 5000]]) for (const f of [8, 12, 16, 20]) { const v = lo + (f === 16 ? 20 : f === 20 ? 119 : 0); file.set([0, 0, v >> 8, v & 255], at + f); }
    await put({ id: 300, name: 'Again', data: file, replaces: true }, [wave(120, 9), wave(120, 11)]);
    for (const [i, sub] of [[301, 0], [300, 0], [300, 1]]) { const r = await K.sds(null, (sds) => K.receive(sds, i, sub)); assert.deepEqual([...r.samples], [...(i === 301 ? wave(90, 4) : wave(120, sub ? 11 : 9))], `${i} ${sub}`); }
    await C.rename(134, 301, 'Renamed'); await C.load(134, 301, 12, [72]);
    await C.splitSoundblock(300, 400); await C.readObject(134, 400); await C.readObject(134, 401);
    await C.setSubsampleName(300, 1, 'Right side'); await C.readObject(134, 300);
    for (const i of [400, 401, 300]) await C.deleteObject(134, i); await C.readObject(134, 301); await C.dir(134, 300);
    g.client.dispose?.();
    const r = JSON.parse(python('os_sds', [unit], JSON.stringify({ messages: log.map(([m]) => m) })));
    const plain = (x) => (x.startsWith('f0070078') && x.slice(8, 10) === '09' ? x.slice(0, -4) : x); // the emulator takes the place of the output routine that adds up the checksum
    log.forEach(([m, mine], i) => assert.deepEqual(r.replies[i].map(plain), mine.map(plain), `message ${i}: ${m.slice(0, 60)}`));
    assert.deepEqual(Object.keys(r.samples), ['301']);
    assert.equal(r.samples[301].name, 'Renamed'); assert.equal(r.samples[301].data, hex(sim.state.mem.get('134:301').data));
    const x = new Soundblock(bytes(r.samples[301].data)).headers[0];
    assert.equal(x.start, 0x100000, 'the memory is tidied'); assert.deepEqual(Array.from({ length: 90 }, (_, i) => (r.words[x.start + i] << 16) >> 16), [...wave(90, 4)]);
  } finally { restore(); }
});

test(`${unit}: a keymap made of samples: the OS stores it and sends it back the same`, { skip }, async () => {
  const def = (await import(`../js/devices/defs/${id}.js`)).default, list = [{ id: 200, root: 48 }, { id: 201, root: 60 }, { id: 215, root: 72 }];
  const maps = [['roots', 36], ['keys', 36], ['keys', 125]].map(([how, first]) => hex(objectForm(T.KEYMAP, keymapFor(def, list, { how, first }))));
  const kept = JSON.parse(python('forms', [unit], JSON.stringify(maps.map((m) => ['back', T.KEYMAP, m])))), sent = JSON.parse(python('forms', [unit], JSON.stringify(kept.map((m) => [T.KEYMAP, m]))));
  assert.deepEqual(sent, maps);
  for (const [i, k] of kept.entries()) assert.equal(hex(objectForm(T.KEYMAP, readObject(T.KEYMAP, bytes(k)))), maps[i], 'and the stored form, as in a file');
});
}
