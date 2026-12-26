// Roland SE-02: the editor against the unit's own operating system 1.11, run in tools/roland/air/se02_run.py (Unicorn). What the
// editor sends goes into the OS's own receiver; what the unit holds is read from its parameter memory by the OS's own read call,
// and over MIDI through the app's own DeviceClient. Backup files are written and read by the OS's own Backup and Restore.
// Skipped without the update file, the tool or Unicorn. Not run by the tool: the analog board, display, main loop, flash memory.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Emitter } from '../js/core/emitter.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { rq1, dt1, intToAddr } from '../js/core/midi/roland.js';
import def, { ccValue } from '../js/devices/defs/roland-se02.js';
import { PATCH, STEP, CONTROLS, PARTS, STEPS } from '../js/devices/defs/roland-se02-data.js';
import { readBackup, writeBackup, fileKind } from '../js/devices/defs/roland-se02-files.js';
import { wrongHeaders } from './helpers/roland-header.js';

const FW = 'z:/firmwares/Roland/SE-02/se02_sys_v111.zip';
const EMU = fileURLToPath(new URL('../tools/roland/air/se02_run.py', import.meta.url));
const ok = existsSync(FW) && existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = ok ? {} : { skip: 'the update file, tools/roland/air or Unicorn is not here' };

const X = def._test, [patch, pattern, song, system] = def.objects, MODEL = X.MODEL;
const upTo = (n) => Array.from({ length: n }, (_, i) => i), list = (o) => (o == null || !o.length ? [] : typeof o[0] === 'number' ? [o] : o);
/** The OS's parameter memory: [group, first number, how many] of each object, and the number of each value by the editor's key. */
const MEMORY = { patch: [5, 461, 103], pattern: [4, 281, 132], song: [3, 223, 58], system: [0, 0, 32] };
const PTN = { scale: 281, length: 282, first: 283, last: 284, direction: 285, shuffle: 286, destination: 288, clock: 289, tempo: 290, keyTrigger: 291, bank: 292, patch: 293 }, STEP_ID = { on: 301, note: 317, gate: 333, glide: 349, prmOn: 365, prm: 381, value: 397 };
const SONG = { destination: 223, clock: 224, tempo: 225, keyTrigger: 226, loop: 227 }, PART_ID = { bank: 233, patch: 233, pattern: 249, repeat: 265 }, SYS = { midiCh: 21, sendCc: 28, sendPc: 29, thru: 27, chain: 2, sync: 9, keyTrigger: 10, autoOff: 0, saver: 1, cvTune: 3, cvFollow: 4 };
const numbered = (base, more) => (p) => { if (p.key in base) return base[p.key]; const m = /^([a-zA-Z]+?)(\d+)$/.exec(p.key); return more[m[1]] + Number(m[2]) - 1; };
const idOf = { patch: (p) => 461 + p.offset / 2, pattern: numbered(PTN, STEP_ID), song: numbered(SONG, PART_ID), system: (p) => SYS[p.key] };
/** Values the OS counts from another number than the page: "none" is -1 in the OS and 0 on the page. */
const inOs = (obj, p, v) => (obj === pattern && /^prm\d/.test(p.key) ? (v || -1) : obj === song && /^pattern\d/.test(p.key) ? v - 1 : obj === system && p.key === 'midiCh' ? v - 1 : v);

let u = null;
const done = { messages: 0, values: 0 };
function unit() {
  const proc = spawn('python', ['-I', EMU, FW], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = [];
  let ready; const up = new Promise((r) => { ready = r; });
  createInterface({ input: proc.stdout }).on('line', (l) => { const j = JSON.parse(l); if (j.ready) ready(); else waiting.shift()?.(j); });
  proc.on('exit', () => { for (const w of waiting.splice(0)) w({ error: 'the emulator stopped' }); });
  const call = async (q) => { await up; return new Promise((resolve, reject) => { waiting.push((r) => (r.error ? reject(new Error(r.error)) : resolve(r))); proc.stdin.write(`${JSON.stringify(q)}\n`); }); };
  const t = new Emitter(); t.input = {}; t.output = {};
  const me = { port: 0, call, saves: [], sound: [] };
  let tail = Promise.resolve();
  me.feed = (bytes) => (tail = tail.then(async () => {
    const b = Array.from(bytes); done.messages++;
    assert.equal(def.skipOnSend(Uint8Array.from(b)), null, 'the editor sends only what it lets out of a library');
    const r = await call(b[0] === 0xf0 ? { midi: b, port: me.port, saves: true, sound: true } : { channel: b, port: me.port, saves: true, sound: true });
    me.saves.push(...r.saves); me.sound.push(...r.sound); for (const m of r.out) t.emit('sysex', Uint8Array.from(m));
    return r.out;
  }));
  t.send = (bytes) => { me.feed(bytes).catch(() => {}); };
  me.client = new DeviceClient(t, { minGap: 0, timeout: 3000, bytesPerSecond: 1e6 });
  me.ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {} };
  me.api = { g: { client: me.client, objectData: {} }, ctx: me.ctx };
  me.all = async (o) => { const out = []; for (const m of list(o)) out.push(...await me.feed(m)); return out; };
  me.raw = async (m) => (await call({ midi: Array.from(m), port: me.port })).out;
  me.dump = async (obj, n = 0) => { const [g, first, count] = MEMORY[obj.key]; return (await call({ dump: [g, n, first, count] })).values; };
  me.close = () => { me.client.dispose(); proc.stdin.end(); };
  return me;
}
before(async () => { if (ok) { u = unit(); await u.call({ get: [0, 21, 0] }); } });
after(() => { u?.close(); });

let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const text = (p) => new Set(p.options.map(([v]) => v));
const random = (obj, name) => {
  const d = obj.key === 'patch' ? X.firstPatch() : obj.init();
  for (const p of obj.params) { const now = p.dynamic?.(d, u.ctx) ?? {}, o = now.options ?? p.options; writeParam(d, p, o ? o[rnd(o.length)][0] : p.min + rnd((now.max ?? p.max) - p.min + 1)); }
  if (obj === song) for (const i of upTo(PARTS)) { const at = 16 + 8 * i + 2; if (d[at] === 5 && !d[at + 1]) d[at + 1] = 3; if (d[at] === 6) d[at + 1] = 0; }
  return name ? X.setName(d, name) : d;
};
const holds = (obj, d, got, what) => { for (const p of obj.params) { if (obj === song && /^(bank|patch)\d/.test(p.key)) continue; assert.equal(got[idOf[obj.key](p) - MEMORY[obj.key][1]], inOs(obj, p, readParam(d, p)), `${what}: ${p.key}`); done.values++; } };
const tries = (p, max = p.max) => (p.options ? [...text(p)].filter((_, i, a) => a.length < 60 || i % 16 === 0 || i === a.length - 1) : [...new Set([p.min, p.min + 1, 0, 1, 15, 16, 100, 127, 128, max - 1, max].filter((v) => v >= p.min && v <= max))]);

test('SE-02: the unit says who it is on both inputs, and listens to device ID 10h and its own model only', opt, async () => {
  for (const port of [0, 2]) {
    u.port = port; const raw = await u.client.identity(0x7f, 2000), q = (dev, model = MODEL, a = [5, 0, 0, 0]) => rq1(model, dev, a, 2);
    assert.deepEqual(Array.from(raw).slice(5, 10), [0x41, ...def.identity.family, ...def.identity.model]);
    assert.equal((await u.raw(q(0x10))).length, 1);
    for (const m of [q(0), q(0x11), q(0x7f), q(0x10, [0, 0, 0, 0x45]), q(0x10, MODEL, [7, 0, 0, 0]), q(0x10, MODEL, [0x21, 0x10, 0, 0]), q(0x10, MODEL, [5, 0, 0, 1])]) assert.equal((await u.raw(m)).length, 0);
  }
  u.port = 0;
});

test('SE-02: a whole message with a wrong header changes nothing and gets no answer', opt, async () => {
  const d = await patch.fetch(u.api), p = patch.params.find((x) => x.max > 100 && !x.options), ask = rq1(MODEL, 0x10, [5, 0, 0, 0], 2), was = readParam(d, p), v = was === 5 ? 6 : 5;
  const send = (x) => { const e = d.slice(); writeParam(e, p, x); const m = p.send(x, u.ctx, e); return typeof m[0] === 'number' ? [m] : m; }, [write] = send(v), value = async () => readParam(await patch.fetch(u.api), p);
  for (const port of [0, 2]) {
    u.port = port;
    for (const [what, m] of wrongHeaders(ask, MODEL)) assert.equal((await u.raw(m)).length, 0, `a request with ${what}`);
    for (const [what, m] of wrongHeaders(write, MODEL)) { await u.raw(m); assert.equal(await value(), was, `a write with ${what}`); }
    await u.raw(write); assert.equal(await value(), v, p.key); for (const m of send(was)) await u.raw(m); assert.equal(await value(), was);
  }
  u.port = 0;
});

for (const obj of def.objects) test(`SE-02: every value of the ${obj.key} page changes the OS's value of its own and no other`, opt, async () => {
  let d = await obj.fetch(u.api), was = await u.dump(obj); assert.equal(d.length, obj.size);
  const [g, first] = MEMORY[obj.key];
  for (const p of obj.params) {
    if (obj === system && p.key === 'midiCh') continue; // at the end: it moves the channel
    const id = idOf[obj.key](p), rec = await u.call({ param: id }), step = /^([a-zA-Z]+)(\d+)$/.exec(p.key), part = obj === song && step && /^(bank|patch)$/.test(step[1]);
    if (!part) assert.deepEqual([rec.min, rec.max], [inOs(obj, p, p.min), inOs(obj, p, p.max)].map((v, i) => (obj === pattern && step?.[1] === 'prm' ? [-1, rec.max][i] : v)), `${p.key} (${rec.name}): range`);
    if (obj === patch) assert.equal(p.default, rec.default, `${p.key}: first value`);
    if (obj === pattern && step?.[1] === 'value') { writeParam(d, pattern.params.find((q) => q.key === `prm${step[2]}`), 25); await u.all(pattern.params.find((q) => q.key === `prm${step[2]}`).send(25, u.ctx, d)); was = await u.dump(obj); }
    for (const v of tries(p, p.dynamic?.(d, u.ctx)?.max)) {
      if (part && step[1] === 'patch') writeParam(d, obj.params.find((q) => q.key === `bank${step[2]}`), 2);
      writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v} in the data`); await u.all(p.send(v, u.ctx, d));
      const now = await u.dump(obj), hit = now.flatMap((x, i) => (x === was[i] ? [] : [first + i])), also = step?.[1] === 'prm' ? [STEP_ID.value + Number(step[2]) - 1] : [];
      assert.ok(hit.every((x) => x === id || also.includes(x)), `${p.key} = ${v}: only its own value, not ${hit}`);
      if (part) { const n = Number(step[2]), b = d[16 + 8 * (n - 1) + 2], k = d[16 + 8 * (n - 1) + 3]; assert.equal(now[id - first], b === 6 ? -1 : now[id - first]); done.partOf ??= {}; (done.partOf[b] ??= new Set()).add(now[id - first] - k); } else assert.equal(now[id - first], inOs(obj, p, v), `${p.key} = ${v} (${g}, ${id})`);
      was = now; done.values++;
    }
  }
  if (obj === song) assert.deepEqual(Object.fromEntries(Object.entries(done.partOf).filter(([b]) => b !== '6').map(([b, s]) => [b, [...s].length])), { 0: 1, 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 }, 'each bank is one stretch of 128 numbers in the OS');
  assert.deepEqual(await obj.fetch(u.api), d, 'read back whole');
});

test('SE-02: whole memories: played, stored, read back', opt, async () => {
  for (const [obj, kind, n] of [[patch, 5, 77], [pattern, 4, 127], [song, 3, 15]]) {
    const d = random(obj, obj === patch ? 'Emu ~Test! 09 az' : ''), x = random(obj, obj === patch ? 'Stored' : ''), near = await u.dump(obj, n);
    await u.all(obj.sendAll.build(d, u.ctx)); holds(obj, d, await u.dump(obj), 'played'); assert.deepEqual(await obj.fetch(u.api), d);
    u.saves.length = 0; await u.all(obj.slots.store(obj === patch ? 3 : 0, n, u.ctx, x)); holds(obj, x, await u.dump(obj, n + 1), 'stored');
    assert.ok(u.saves.length && u.saves.every(([g, k]) => g === kind && k === n + 1), 'handed to the flash storage');
    assert.deepEqual(await obj.slots.fetch(u.api, 0, n), x); assert.deepEqual(await u.dump(obj, n), near, 'its neighbour stays'); holds(obj, d, await u.dump(obj), 'the one in use stays');
  }
  assert.equal(await patch.slots.fetchName(u.api, 3, 77), 'Stored');
  const all = upTo(95).map((i) => String.fromCharCode(32 + i)).join('');
  for (let at = 0; at < 95; at += 16) { const a = all.slice(at, at + 16).trimEnd(); await u.all(patch.slots.store(3, 1, u.ctx, X.NAMES[1].set(X.setName(X.firstPatch(), a), a))); const back = await patch.slots.fetch(u.api, 3, 1); assert.deepEqual(X.NAMES.map((n) => n.get(back)), [a, a]); }
  const d = await patch.fetch(u.api), two = patch.nameField[1].set(d.slice(), 'second'); await u.all(patch.nameField[1].send(two, u.ctx, d)); assert.deepEqual(await patch.fetch(u.api), two);
});

test('SE-02: Play selects a patch, and the controllers of the panel give the values the page shows', opt, async () => {
  const x = random(patch, 'By program'); await u.all(patch.slots.store(3, 9, u.ctx, x)); await u.all(patch.slots.recall(3, 9, u.ctx)); assert.deepEqual(await patch.fetch(u.api), x);
  await u.all(patch.slots.recall(0, 4, u.ctx)); assert.notDeepEqual(await patch.fetch(u.api), x, 'a preset');
  let page = await patch.fetch(u.api);
  for (const p of patch.params.filter((q) => q.cc)) for (const v of [0, 1, 40, 63, 64, 90, 126, 127]) {
    await u.all([[0xb0, p.cc, v]]); const now = await patch.fetch(u.api); page = patch.receive([0xb0, p.cc, v], page, u.ctx) ?? page;
    assert.equal(readParam(now, p), ccValue(p, v), `${p.key}, controller ${p.cc} = ${v}`); if (p.max !== 255) assert.equal(readParam(page, p), ccValue(p, v)); done.values++;
  }
});

test('SE-02: the files of its own Backup open as its memories, and its Restore takes the files of the editor', opt, async () => {
  for (const [obj, kind, n] of [[patch, 0, 1], [pattern, 1, 2], [song, 2, 1]]) {
    const K = X.KINDS[obj.key], a = random(obj, obj === patch ? 'Backup (a)' : ''), b = random(obj, obj === patch ? 'From a file' : '');
    await u.all(obj.slots.store(0, n - 1, u.ctx, a)); const { files } = await u.call({ backup: [kind, 2] }), own = files[`${K.file}${n}.PRM`];
    assert.equal(fileKind(own), obj.key); assert.deepEqual(readBackup(own, K), obj === patch ? X.setName(a.slice(), 'Backup  a ') : a, 'read here'); assert.equal(own, writeBackup(a, K, obj.key), 'the same text');
    await u.call({ restore: { [`${K.file}${n}.PRM`]: writeBackup(b, K, obj.key) }, kind }); assert.deepEqual(await obj.slots.fetch(u.api, 0, n - 1), b, `${obj.key} restored`);
  }
});

test('SE-02: a song of the unit sent back from a library keeps its parts without a change of the patch', opt, async () => {
  const d = song.init(); await u.all(song.slots.store(0, 3, u.ctx, d)); const [raw] = await u.raw(rq1(MODEL, 0x10, [0x21, 3, 0, 0], 144)), ids = async () => (await u.dump(song, 4)).slice(10, 26);
  assert.deepEqual(await ids(), upTo(PARTS).map(() => -1)); await u.raw(raw); assert.deepEqual(await ids(), upTo(PARTS).map(() => 640), 'as it came: the preset D 001 in every part');
  await u.all(def.rewriteOnSend(Uint8Array.from(raw))); assert.deepEqual(await ids(), upTo(PARTS).map(() => -1), 'as the library sends it');
});

test('SE-02: out of range or too long: what the unit does, and why the editor stops it', opt, async () => {
  const wave = patch.params.find((p) => p.key === 'wave1'), bad = dt1(MODEL, 0x10, [5, 0, 0, wave.offset], [15, 15]);
  const r = await u.call({ midi: Array.from(bad), port: 0, sound: true }); assert.ok(r.sound.some(([, v]) => v === 255), 'the analog board gets the value as it came'); assert.equal(readParam(await patch.fetch(u.api), wave), 5, 'the unit keeps its highest');
  assert.match(def.skipOnSend(Uint8Array.from(bad)) ?? '', /out of range/);
  assert.match(def.skipOnSend(Uint8Array.from(dt1(MODEL, 0x10, [5, 0, 0, 0], upTo(256).map(() => 0)))), /longer/);
});

test('SE-02: the complete dump asks only for what the unit answers', opt, async () => {
  for (const step of def.fullDump.filter((_, i) => i % 23 === 0 || i > 270)) { const out = []; for (const m of list(step.bytes(u.ctx))) out.push(...await u.all(m)); assert.equal(out.length, 1, step.label); assert.ok(step.accept(Uint8Array.from(out[0]))); }
  await u.all(system.params[0].send(1, u.ctx, system.init())); if (process.env.SHOW) console.log(done.messages, done.values, intToAddr(16384, 4), PATCH.length, STEP.length * STEPS, CONTROLS.length);
});
