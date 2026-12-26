// Roland VT-4: the editor against the unit's own operating system 1.03, run in tools/roland/air/vt4_run.py (Unicorn). What the
// editor sends goes into the OS's own receiver; what the unit holds is read from its parameter memory by the OS's own read call,
// and over MIDI through the app's own DeviceClient. Backup files are written and read by the OS's own code. Skipped without the
// update file, the tool or Unicorn. Not run by the tool: the main loop, the panel, the sound, flash memory.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Emitter } from '../js/core/emitter.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { rq1, dt1 } from '../js/core/midi/roland.js';
import def, { ccValue } from '../js/devices/defs/roland-vt4.js';
import { EFFECTS } from '../js/devices/defs/roland-vt4-data.js';
import { readBackup, writeBackup, fileName } from '../js/devices/defs/roland-vt4-files.js';
import { wrongHeaders } from './helpers/roland-header.js';

const FW = 'z:/firmwares/Roland/VT-4/vt4_sys_v103.zip', EMU = fileURLToPath(new URL('../tools/roland/air/vt4_run.py', import.meta.url));
const ok = existsSync(FW) && existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0, opt = ok ? {} : { skip: 'the update file, tools/roland/air or Unicorn is not here' };
const O = Object.fromEntries(def.objects.map((o) => [o.key, o])), MODEL = def._test.MODEL, upTo = (n) => Array.from({ length: n }, (_, i) => i), list = (o) => (o == null || !o.length ? [] : typeof o[0] === 'number' ? [o] : o);
/** The OS's numbers: [group, number of the first value], and the numbers of the values in the order of the page's own table. */
const GROUP = { patch: 2, robot: 3, harmony: 4, megaphone: 5, reverb: 6, vocoder: 7, equalizer: 10, system: 0 }, FX = { megaphone: 149, reverb: 159, vocoder: 169 }, SYS = { gate: 18, lowCut: 19 };
const PATCH_ID = { robot: 95, harmony: 96, vocoder: 97, megaphone: 98, robotType: 99, harmonyType: 100, vocoderType: 101, megaphoneType: 102, reverbType: 103, pitch: 111, formant: 112, balance: 113, reverbLevel: 114, autoPitch: 115, key: 116, level: 117 };
const HARMONY = { level: 134, key: 137, gender: 140 };
const idOf = (o, p) => (o === O.patch ? PATCH_ID[p.key] : o === O.robot ? 127 + o.params.indexOf(p) : o === O.harmony ? HARMONY[p.key.slice(0, -1)] + Number(p.key.at(-1)) - 1 : o === O.equalizer ? 525 + p.offset : o.key in FX ? FX[o.key] + o.params.indexOf(p) : null);
const inOs = (p, v) => (p.key === 'type' ? (v + 1) & 127 : v);

let u = null, messages = 0, values = 0;
function unit() {
  const proc = spawn('python', ['-I', EMU, FW], { stdio: ['pipe', 'pipe', 'ignore'] }), waiting = []; let ready; const up = new Promise((r) => { ready = r; });
  createInterface({ input: proc.stdout }).on('line', (l) => { const j = JSON.parse(l); if (j.ready) ready(); else waiting.shift()?.(j); });
  proc.on('exit', () => { for (const w of waiting.splice(0)) w({ error: 'the emulator stopped' }); });
  const call = async (q) => { await up; return new Promise((resolve, reject) => { waiting.push((r) => (r.error ? reject(new Error(r.error)) : resolve(r))); proc.stdin.write(`${JSON.stringify(q)}\n`); }); };
  const t = new Emitter(); t.input = {}; t.output = {}; const me = { port: 0, call, saves: [] }; let tail = Promise.resolve();
  me.feed = (bytes) => (tail = tail.then(async () => {
    const b = Array.from(bytes); messages++; assert.equal(def.skipOnSend(Uint8Array.from(b)), null, 'the editor sends only what it lets out of a library');
    const r = await call(b[0] === 0xf0 ? { midi: b, port: me.port, saves: true } : { channel: b, port: me.port, saves: true }); me.saves.push(...r.saves); for (const m of r.out) t.emit('sysex', Uint8Array.from(m)); return r.out;
  }));
  t.send = (bytes) => { me.feed(bytes).catch(() => {}); };
  me.client = new DeviceClient(t, { minGap: 0, timeout: 3000, bytesPerSecond: 1e6 }); me.ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {} }; me.api = { g: { client: me.client, objectData: {} }, ctx: me.ctx };
  me.all = async (o) => { const out = []; for (const m of list(o)) out.push(...await me.feed(m)); return out; };
  me.raw = async (m) => (await call({ midi: Array.from(m), port: me.port })).out;
  me.get = async (o, p, n = 0) => (await call({ get: [GROUP[o.key], idOf(o, p), n] })).value;
  me.close = () => { me.client.dispose(); proc.stdin.end(); };
  return me;
}
before(async () => { if (ok) { u = unit(); await u.call({ get: [0, 1, 0] }); } });
after(() => { u?.close(); });

let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = (o, name) => { const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : rnd(p.max + 1)); return name && o.nameField ? o.nameField.set(d, name) : d; };
const tries = (p) => (p.options ? p.options.map(([v]) => v).filter((_, i, a) => a.length < 20 || i % 21 === 0 || i === a.length - 1) : [...new Set([0, 1, 15, 16, 127, 128, p.max - 1, p.max].filter((v) => v <= p.max))]);
const holds = async (o, d, n, what) => { for (const p of o.params) { if (o === O.system) continue; assert.equal(await u.get(o, p, n), inOs(p, readParam(d, p)), `${what}: ${o.key} ${p.key}`); values++; } };

test('VT-4: the unit says who it is on both inputs, and listens to device ID 10h and its own model only', opt, async () => {
  for (const port of [0, 2]) {
    u.port = port; assert.deepEqual(Array.from(await u.client.identity(0x7f, 2000)).slice(5, 10), [0x41, ...def.identity.family, ...def.identity.model]);
    const ask = rq1(MODEL, 0x10, [0x10, 0, 0, 0], 2), p = O.patch.params.find((x) => x.key === 'pitch'), d = await O.patch.fetch(u.api), was = readParam(d, p); writeParam(d, p, was === 9 ? 10 : 9); const write = p.send(0, u.ctx, d), now = async () => readParam(await O.patch.fetch(u.api), p);
    assert.equal((await u.raw(ask)).length, 1);
    for (const [what, m] of wrongHeaders(ask, MODEL)) assert.equal((await u.raw(m)).length, 0, `a request with ${what}`);
    for (const [what, m] of wrongHeaders(write, MODEL)) { await u.raw(m); assert.equal(await now(), was, `a write with ${what}`); }
    await u.raw(write); assert.equal(await now(), readParam(d, p));
    for (const a of [[0x11, 8, 0, 0], [0x10, 0, 0, 10], [0x12, 0, 0, 0]]) assert.equal((await u.raw(rq1(MODEL, 0x10, a, 1))).length, 0);
  }
  u.port = 0;
});

for (const o of def.objects) test(`VT-4: every value of the ${o.key} page changes its own value in the OS and no other`, opt, async () => {
  let d = await o.fetch(u.api); assert.equal(d.length, o.size);
  for (const p of o.params) {
    if (o === O.system && p.key === 'channel') continue; // at the end
    const id = idOf(o, p); if (id !== null) { const rec = await u.call({ param: id }); if (p.key !== 'type') { assert.deepEqual([rec.min, rec.max, rec.default], [p.min, p.max, p.default], `${p.key} (${rec.name})`); } }
    for (const v of tries(p)) {
      writeParam(d, p, v); assert.equal(readParam(d, p), v); await u.all(p.send(v, u.ctx, d)); if (id !== null) assert.equal(await u.get(o, p), inOs(p, v), `${p.key} = ${v}`); values++;
      assert.deepEqual(await o.fetch(u.api), d, `${p.key} = ${v}: nothing else changes`);
    }
  }
});

test('VT-4: whole memories: in use, stored, read back', opt, async () => {
  for (const o of def.objects.filter((x) => x.slots)) {
    const n = o.slots.count - 1, d = random(o, 'Emu ~9'), x = random(o, 'Stored!'); await u.all(o.slots.recall?.(0, 0, u.ctx));
    const near = n ? await o.slots.fetch(u.api, 0, n - 1) : null; await u.all(o.sendAll.build(d, u.ctx)); await holds(o, d, 0, 'in use'); assert.deepEqual(await o.fetch(u.api), d);
    u.saves.length = 0; await u.all(o.slots.store(0, n, u.ctx, x)); await holds(o, x, n + 1, 'stored'); assert.deepEqual(u.saves, [[GROUP[o.key], n + 1, 0]], 'handed to the flash storage once');
    assert.deepEqual(await o.slots.fetch(u.api, 0, n), x); if (near) assert.deepEqual(await o.slots.fetch(u.api, 0, n - 1), near, 'its neighbour stays');
  }
  const all = upTo(95).map((i) => String.fromCharCode(32 + i)).join('');
  for (const o of [O.patch, O.harmony, O.reverb, O.equalizer]) for (let at = 0; at < 95; at += 8) { const t = all.slice(at, at + 8).trimEnd(), d = o.nameField.set(await o.fetch(u.api), t); await u.all(o.nameField.send(d)); assert.equal(o.name(await o.fetch(u.api)), t); }
});

test('VT-4: Play selects a scene with its variations; a variation chosen on the page is loaded', opt, async () => {
  const own = {}; for (const [key] of EFFECTS) { own[key] = random(O[key], `V ${key[0]}`); await u.all(O[key].slots.store(0, 5, u.ctx, own[key])); }
  const s = random(O.patch, 'Scene 3'); for (const [key] of EFFECTS) writeParam(s, O.patch.params.find((p) => p.key === `${key}Type`), 2); await u.all(O.patch.slots.store(0, 2, u.ctx, s)); await u.all(O.patch.slots.recall(0, 2, u.ctx)); assert.deepEqual(await O.patch.fetch(u.api), s);
  for (const [key] of EFFECTS) {
    const p = O.patch.params.find((x) => x.key === `${key}Type`); assert.deepEqual(await O[key].fetch(u.api), await O[key].slots.fetch(u.api, 0, 2), `${key} of the scene`);
    writeParam(s, p, 5); await u.all(p.send(5, u.ctx, s)); assert.deepEqual(await O.patch.fetch(u.api), s); assert.deepEqual(await O[key].fetch(u.api), own[key], `${key} variation 6`);
    writeParam(s, p, 2); await u.raw(dt1(MODEL, 0x10, [0x10, 0, 0, p.offset], [2])); assert.deepEqual(await O[key].fetch(u.api), own[key], 'the number alone does not load it');
    writeParam(s, p, 5); await u.all(p.send(5, u.ctx, s)); await u.all(O[key].sendAll.build(O[key].init())); await u.all(O[key].slots.recall(0, 5, u.ctx)); assert.deepEqual(await O[key].fetch(u.api), own[key], 'Play on its page');
  }
  for (const [key] of EFFECTS) writeParam(s, O.patch.params.find((p) => p.key === `${key}Type`), 1); await u.all(O.patch.sendAll.build(s, u.ctx)); for (const [key] of EFFECTS) assert.deepEqual(await O[key].fetch(u.api), await O[key].slots.fetch(u.api, 0, 1), 'Send brings the variations too');
});

test('VT-4: the switch of the equalizer has a second address, and the name of a robot variation has none that works', opt, async () => {
  const on = async () => (await u.call({ get: [10, 525, 0] })).value; await u.raw(dt1(MODEL, 0x10, [0x62, 0, 0, 0], [1])); await u.raw(dt1(MODEL, 0x10, [0x62, 0, 0, 11], [0])); assert.equal(await on(), 0);
  await u.raw(dt1(MODEL, 0x10, [0x20, 0, 0, 7], [4, 1, 4, 1, 4, 1, 4, 1])); assert.deepEqual((await O.robot.fetch(u.api)).slice(7, 15), new Uint8Array(8)); assert.equal((await u.call({ get: [3, 132, 0] })).value, 0);
});

test('VT-4: controllers and pitch bend give the values the page shows', opt, async () => {
  for (const [m, key, v] of [...[54, 55, 56, 57].flatMap((c) => [0, 1, 63, 64, 65, 127].map((v) => [[0xb0, c, v], { 54: 'formant', 55: 'autoPitch', 56: 'balance', 57: 'reverbLevel' }[c], ccValue(v)])), ...upTo(12).map((v) => [[0xb0, 48, v], 'key', v]), [[0xe0, 0, 0], 'pitch', 0], [[0xe0, 64, 64], 'pitch', 129], [[0xe0, 127, 127], 'pitch', 255]]) {
    const d = await O.patch.fetch(u.api); await u.all([m]); const now = await O.patch.fetch(u.api), p = O.patch.params.find((x) => x.key === key); assert.equal(readParam(now, p), v, `${key} ${m}`); assert.deepEqual(O.patch.receive(Uint8Array.from(m), d, u.ctx) ?? d, readParam(d, p) >> 1 === v >> 1 && key !== 'pitch' && key !== 'key' ? d : now, 'the page'); values++;
  }
});

test('VT-4: the files of its own Backup open on the pages, and its Restore takes the files of the editor', opt, async () => {
  for (const [kind, key] of ['patch', 'robot', 'harmony', 'megaphone', 'reverb', 'vocoder', 'equalizer'].entries()) {
    const o = O[key], n = o.slots.count === 1 ? 1 : 2, a = random(o, 'From (;)'), b = random(o, 'Back'), file = fileName(key, n);
    await u.all(o.slots.store(0, n - 1, u.ctx, a)); const own = (await u.call({ backup: [kind, n] })).files[file]; assert.equal(own, writeBackup(a, key, o, readParam), 'the same text'); assert.deepEqual(readBackup(own, key, o, o.init), a);
    await u.call({ restore: { [file]: writeBackup(b, key, o, readParam) }, kind }); assert.deepEqual(await o.slots.fetch(u.api, 0, n - 1), b, `${key} restored`);
  }
});

test('VT-4: the complete dump asks only for what the unit answers; the channel', opt, async () => {
  for (const s of def.fullDump) { const out = await u.all(s.bytes(u.ctx)); assert.equal(out.length, 1, s.label); assert.ok(s.accept(Uint8Array.from(out[0]))); }
  const p = O.system.params[0]; for (const v of p.options.map(([x]) => x)) { const d = await O.system.fetch(u.api); writeParam(d, p, v); await u.all(p.send(v, u.ctx, d)); assert.deepEqual(await O.system.fetch(u.api), d, `channel ${v}`); }
  await u.all([dt1(MODEL, 0x10, [0, 0, 0, 0], [3])]); const d = await O.patch.fetch(u.api); await u.raw([]); await u.all([[0xb0, 54, readParam(d, O.patch.params.find((x) => x.key === 'formant')) > 100 ? 0 : 127]]); assert.deepEqual(await O.patch.fetch(u.api), d, 'another channel is ignored');
  if (process.env.SHOW) console.log(messages, values);
});
