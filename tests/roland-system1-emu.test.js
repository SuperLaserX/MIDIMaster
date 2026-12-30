// Roland SYSTEM-1 / SYSTEM-1m: the editor against the units' own operating system 1.30, run in tools/roland/air/sys1_run.py
// (Unicorn). What the editor sends goes into the OS's own receiver; what the unit holds is read from its parameter memory by the
// OS's own read call, and over MIDI through the app's own DeviceClient. Names, ranges, first values and texts are the OS's own
// records. Backup files are written and read by the OS's own Backup and Restore. Skipped without the update file, the tool or
// Unicorn. Not run by the tool: the sound engine, display, flash memory and the tasks around the receiver.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Emitter } from '../js/core/emitter.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { rq1, addrToInt } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-system1.js';
import { wrongHeaders } from './helpers/roland-header.js';
import { VALUES, WORDS } from '../js/devices/defs/roland-system1-data.js';
import { ASK_TYPE, ASK_PLUGOUT, VIEWS, isQuestion } from '../js/devices/defs/roland-system1-plugouts.js';
import { engineFor } from '../js/devices/engines.js';
import { readBackup, writeBackup } from '../js/devices/defs/roland-system1-files.js';

const FW = 'z:/firmwares/Roland/System-1/sys1_sys_v130.zip';
const EMU = fileURLToPath(new URL('../tools/roland/air/sys1_run.py', import.meta.url));
const ok = existsSync(FW) && existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = ok ? {} : { skip: 'the update file, tools/roland/air or Unicorn is not here' };

const X = def._test, [patch, panel, system] = def.objects, MODEL = X.MODEL, FIRST = 0x160, COUNT = 128;
const upTo = (n) => Array.from({ length: n }, (_, i) => i), list = (o) => (o == null || !o.length ? [] : typeof o[0] === 'number' ? [o] : o);
/** The OS's number of each value of a patch: 160h on, and 1B0h on for the values of eight nibbles. */
const idOf = new Map([...VALUES.map((x, i) => [x[1], 0x160 + i]), ...WORDS.map((x, i) => [x[1], 0x1b0 + i])]);
/** The OS's name where it is not the words of the panel, by the editor's key. */
const NAMES = {
  lfoWave: 'LFO WAVE', lfoFade: 'LFO FADE TIME', lfoRate: 'LFO RATE', lfoPitch: 'LFO PITCH DEPTH', lfoFilter: 'LFO FILTER DEPTH', lfoAmp: 'LFO AMP DEPTH', lfoKey: 'LFO KEY TRIG',
  wave1: 'OSC1 WAVE', color1: 'OSC1 COLOR', mod1: 'OSC1 MOD', range1: 'OSC1 RANGE', xmod: 'OSC1 CROSS MOD', wave2: 'OSC2 WAVE', color2: 'OSC2 COLOR', mod2: 'OSC2 MOD', range2: 'OSC2 RANGE', fine2: 'OSC2 FINE TUNE', ring: 'OSC2 RING', sync: 'OSC2 SYNC', coarse2: 'OSC2 COARSE TUNE',
  mix1: 'MIX OSC1', mix2: 'MIX OSC2', sub: 'MIX SUB OSC', noise: 'MIX NOISE', subType: 'MIX SUB OSC TYPE', noiseType: 'MIX NOISE TYPE', pitchEnv: 'PITCH ENV', pa: 'PITCH ATTACK', pd: 'PITCH DECAY',
  cutoff: 'FILTER LPF CUTOFF', slope: 'FILTER LPF TYPE', reso: 'FILTER RESONANCE', hpf: 'FILTER HPF CUTOFF', filterEnv: 'FILTER ENV', fa: 'FILTER ATTACK', fd: 'FILTER DECAY', fs: 'FILTER SUSTIN', fr: 'FILTER RELEASE', filterKey: 'FILTER KEY FOLLOW',
  aa: 'AMP ATTACK', ad: 'AMP DECAY', as: 'AMP SUSTIN', ar: 'AMP RELEASE', tone: 'AMP TONE', crusher: 'EFX CRUSHER', reverb: 'EFX REVERB LEVEL', delay: 'EFX DELAY LEVEL', delayTime: 'EFX DELAY TIME', porta: 'PORTA TIME', legato: 'PORTA MODE', mono: 'MONO SW', bend: 'BEND RANGE',
  modAssign: 'MOD ASIGN', tempoSync: 'TEMPO SYNC(LFO,DLY)', modId1: 'MOD ID 1', modId2: 'MOD ID 2', modId3: 'MOD ID 3', modPrm1: 'MOD PRM 1', modPrm2: 'MOD PRM 2', modPrm3: 'MOD PRM 3', level: 'PATCH LEVEL', levelOn: 'PATCH LEVEL SW', extend1: 'OSC1 EXTEND', extend2: 'OSC2 EXTEND',
  jacks: 'INPUT JACK USING (SYSTEM1m)', arp: 'ARPEGGIO', arpType: 'ARP TYPE', arpStep: 'ARP STEP', scatter: 'SCATTER TYPE', scatterDepth: 'SCATTER DEPTH', octave: 'OCTAVE', hold: 'KEY HOLD', ...Object.fromEntries(upTo(40).map((i) => [`ext${i + 1}`, `EXTEND PRM${String(i + 1).padStart(2, '0')} for PLUGOUT`])),
  // outside a patch
  model: 'PLUG OUT', bank: 'CURRENT BANK', tempo: 'TEMPO', volume: 'MASTER VOLUME', keyTranspose: 'KEY TRANSPOSE', offCutoff: 'CTRL1 (LPF CUTOFF)', offHpf: 'CTRL2 (HPF CUTOFF)', offReso: 'CTRL3 (RESO)', offColor: 'CTRL4 (COLOR)', offPorta: 'CTRL5 (PORTAMENTO)', offCrusher: 'CTRL6 (CRUSHER)', offXmod: 'CTRL7 (CROSS MOD)',
  tune: 'MASTER TUNE', local: 'LOCAL SW', delayType: 'DELAY TYPE', delayTap: 'DELAY TAP TIME', delayFeedback: 'DELAY FEEDBACK', delayLpf: 'DELAY LPF', reverbType: 'REVERB TYPE', reverbTime: 'REVERB TIME', reverbDelay: 'REVERB PRE DELAY', reverbHpf: 'REVERB HPF', reverbLpf: 'REVERB LPF', reverbDensity: 'REVERB DENSITY', crusherType: 'CRUSHER TYPE',
};
/** Texts the OS has only as numbers: the words of the panel and of the companion editor. */
const PANEL_WORDS = new Set(['lfoWave', 'wave1', 'wave2', 'mod1', 'mod2', 'extend1', 'extend2', 'arpType', 'arpStep', 'scatter']);
/** The OS keeps two free places in a switch (up to 3), and 7 steps of SCATTER DEPTH of which the messages of the panel page reach 5. */
const OS_MAX = { scatterDepth: 7 }, SWITCH = new Set(['lfoKey', 'ring', 'sync', 'subType', 'noiseType', 'slope', 'legato', 'mono', 'tempoSync']);

let u = null;
const done = { messages: 0, values: 0 };
function unit() {
  const proc = spawn('python', ['-I', EMU, FW], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = [];
  let ready; const up = new Promise((r) => { ready = r; });
  createInterface({ input: proc.stdout }).on('line', (l) => { const j = JSON.parse(l); if (j.ready) ready(); else waiting.shift()?.(j); });
  proc.on('exit', () => { for (const w of waiting.splice(0)) w({ error: 'the emulator stopped' }); });
  const call = async (q) => { await up; return new Promise((resolve, reject) => { waiting.push((r) => (r.error ? reject(new Error(r.error)) : resolve(r))); proc.stdin.write(`${JSON.stringify(q)}\n`); }); };
  const t = new Emitter(); t.input = {}; t.output = {};
  const me = { port: 0, call, saves: [] };
  let tail = Promise.resolve();
  me.feed = (bytes) => (tail = tail.then(async () => {
    const b = Array.from(bytes); done.messages++;
    if (!isQuestion(b)) assert.equal(def.skipOnSend(Uint8Array.from(b)), null, 'the editor sends only what it lets out of a library');
    const r = await call(b[0] === 0xf0 ? { midi: b, port: me.port, saves: true } : { channel: b, port: me.port, saves: true });
    me.saves.push(...r.saves); for (const m of r.out) t.emit('sysex', Uint8Array.from(m));
    return r.out;
  }));
  t.send = (bytes) => { me.feed(bytes).catch(() => {}); };
  me.client = new DeviceClient(t, { minGap: 0, timeout: 3000, bytesPerSecond: 1e6 });
  me.ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {} };
  me.api = { g: { client: me.client, objectData: {} }, ctx: me.ctx };
  me.all = async (o) => { const out = []; for (const m of list(o)) out.push(...await me.feed(m)); return out; };
  me.raw = async (m) => (await call({ midi: Array.from(m), port: me.port })).out;
  me.get = async (group, id, n = 0) => (await call({ get: [group, id, n] })).value;
  me.dump = async (n = 0) => (await call({ dump: [3, n, FIRST, COUNT] })).values;
  me.record = (id) => call({ param: id });
  me.close = () => { me.client.dispose(); proc.stdin.end(); };
  return me;
}
before(async () => { if (ok) { u = unit(); await u.get(1, 0x80); } });
after(() => { u?.close(); });

let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const randomPatch = (name) => { const d = X.firstPatch(); for (const p of patch.params) writeParam(d, p, p.min + rnd(Math.min(p.max - p.min + 1, 0x7ffffff))); return X.setName(d, name); };
/** What the OS holds against the editor's data (an unsigned 32-bit value: the tool shows it signed). */
const expectIn = (d, got, what) => { for (const p of patch.params) { assert.equal(got[idOf.get(p.key) - FIRST] >>> 0, readParam(d, p) >>> 0, `${what}: ${p.key}`); done.values++; } };
const tries = (p) => (p.options ? p.options.map(([v]) => v) : [...new Set([p.min, p.min + 1, -1, 0, 1, 15, 16, 127, 128, 200, 0x12345678, 0x80000001, p.max - 1, p.max].filter((v) => v >= p.min && v <= p.max))]);
/** The texts of the sub oscillator and of the noise are the wrong way round in the OS's records; its names, its backup files and the panel agree. */
const SWAPPED = { subType: 0x179, noiseType: 0x178 };
const plain = (s) => s.replace(/['\s]/g, '').toLowerCase();
/** The OS's record of a value against the parameter of the page. */
async function checkRecord(p, rec) {
  assert.equal(rec.name, NAMES[p.key], p.key);
  if (p.max === 0xffffffff) { assert.deepEqual([rec.min, rec.max, rec.default], [0, -1, 0], p.key); return; }
  assert.equal(p.max, SWITCH.has(p.key) ? rec.texts.split('|').filter((t) => !t.trim().startsWith('--')).length - 1 : OS_MAX[p.key] ? 5 : rec.max, `${p.key}: highest value`);
  if (SWITCH.has(p.key)) assert.equal(rec.max, 3);
  assert.equal(p.default, rec.default, `${p.key}: first value`);
  if (SWAPPED[p.key]) rec = await u.record(SWAPPED[p.key]);
  if (p.options && rec.texts.includes('|') && !PANEL_WORDS.has(p.key)) assert.deepEqual(p.options.map(([, t]) => plain(t)), rec.texts.split('|').filter((t) => !t.trim().startsWith('--')).map((t) => plain(t.replace(/^\d+\s*\((.*)\)$/, '$1'))), `${p.key}: texts`);
}

test('SYSTEM-1: the unit says who it is on every port, and listens to device ID 10h and its own model only', opt, async () => {
  for (const port of [0, 1, 2]) {
    u.port = port;
    const raw = await u.client.identity(0x7f, 2000);
    assert.deepEqual(Array.from(raw).slice(5, 10), [0x41, ...def.identity.family, ...def.identity.model]);
    assert.equal((await u.raw(rq1(MODEL, 0x10, [3, 0, 0, 0], 2))).length, 1);
    for (const dev of [0, 0x11, 0x7f]) assert.equal((await u.raw(rq1(MODEL, dev, [3, 0, 0, 0], 2))).length, 0, `device ID ${dev}`);
    const bad = rq1(MODEL, 0x10, [3, 0, 0, 0], 2); bad[bad.length - 2] ^= 1; assert.equal((await u.raw(bad)).length, 0, 'a wrong checksum');
    assert.equal((await u.raw(rq1(MODEL, 0x10, [7, 0, 0, 0], 2))).length, 0, 'an address it does not have');
  }
  u.port = 0;
});

test('SYSTEM-1: a whole message with a wrong header changes nothing and gets no answer', opt, async () => {
  const d = await patch.fetch(u.api), p = patch.params.find((x) => x.key === 'cutoff'), ask = rq1(MODEL, 0x10, [3, 0, 0, 0], 2), id = idOf.get('cutoff'), was = readParam(d, p), v = was === 5 ? 6 : 5, send = (x) => { const e = d.slice(); writeParam(e, p, x); return list(p.send(x, u.ctx, e)); }, [write] = send(v);
  const value = async () => readParam(await patch.fetch(u.api), p); assert.ok(id);
  for (const port of [0, 1, 2]) {
    u.port = port; assert.equal((await u.raw(ask)).length, 1);
    for (const [what, m] of wrongHeaders(ask, MODEL)) assert.equal((await u.raw(m)).length, 0, `a request with ${what}`);
    for (const [what, m] of wrongHeaders(write, MODEL)) { await u.raw(m); assert.equal(await value(), was, `a write with ${what}`); }
    await u.raw(write); assert.equal(await value(), v); for (const m of send(was)) await u.raw(m); assert.equal(await value(), was);
  }
  u.port = 0;
});

test('SYSTEM-1: every value of a patch changes the OS\'s value of that name and no other', opt, async () => {
  const d = await patch.fetch(u.api); assert.deepEqual(d.slice(0, 128), X.firstPatch().slice(0, 128), 'the first values');
  let was = await u.dump();
  for (const p of patch.params) {
    const id = idOf.get(p.key); await checkRecord(p, await u.record(id));
    for (const v of tries(p)) {
      writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v} in the data`); await u.all(p.send(v, u.ctx, d));
      const now = await u.dump(), hit = now.flatMap((x, i) => (x === was[i] ? [] : [FIRST + i]));
      assert.ok(hit.every((x) => x === id), `${p.key} = ${v}: only its own value, not ${hit.map((x) => x.toString(16))}`);
      assert.equal(now[id - FIRST] >>> 0, v >>> 0, `${p.key} = ${v}`); was = now; done.values++;
    }
  }
  assert.equal(idOf.size, 112); assert.equal(patch.params.length, 112);
  assert.deepEqual(await patch.fetch(u.api), d, 'read back whole'); expectIn(d, await u.dump(), 'the OS memory');
});

test('SYSTEM-1: whole patches: played, stored in every bank, read back, named', opt, async () => {
  const d = randomPatch('Emu ~Test! 09 az');
  await u.all(patch.sendAll.build(d, u.ctx)); expectIn(d, await u.dump(), 'played'); assert.deepEqual(await patch.fetch(u.api), d);
  for (const [b] of patch.slots.banks) {
    const i = (b * 5 + 2) % 8, n = b * 8 + i + 1, x = randomPatch(`Stored ${b}-${i}`), near = [await u.dump(n - 1), n < 128 ? await u.dump(n + 1) : null]; u.saves.length = 0;
    await u.all(patch.slots.store(b, i, u.ctx, x)); expectIn(x, await u.dump(n), `bank ${b}`);
    assert.ok(u.saves.length && u.saves.every(([g, k]) => g === 3 && k === n), 'handed to the flash storage');
    assert.deepEqual(await patch.slots.fetch(u.api, b, i), x); assert.equal(await patch.slots.fetchName(u.api, b, i), `Stored ${b}-${i}`);
    assert.deepEqual([await u.dump(n - 1), n < 128 ? await u.dump(n + 1) : null], near, 'its neighbours stay');
  }
  expectIn(d, await u.dump(), 'the patch being played is not touched');
  const one = patch.nameField.set(d.slice(), 'Emu ~Test! 09 aZ'), msgs = patch.nameField.send(one, u.ctx, d); assert.equal(msgs.length, 1); await u.all(msgs); assert.equal(patch.name(await patch.fetch(u.api)), 'Emu ~Test! 09 aZ');
  const all = upTo(95).map((i) => String.fromCharCode(32 + i)).join('');
  for (let at = 0; at < 95; at += 16) { const name = all.slice(at, at + 16).trimEnd(); await u.all(patch.slots.store(0, 1, u.ctx, X.setName(X.firstPatch(), name))); assert.equal(await patch.slots.fetchName(u.api, 0, 1), name); }
});

test('SYSTEM-1: Play selects the patch, by messages and by program change', opt, async () => {
  const at = async () => [await u.get(1, 0x82), await u.get(1, 0x83), await u.get(1, 0x81), await u.get(1, 0x80)];
  for (const [b, i] of [[0, 2], [3, 7], [7, 0]]) { await u.all(patch.slots.recall(b, i, u.ctx)); assert.deepEqual(await at(), [0, b, b * 8 + i, 1], `patch ${b + 1}-${i + 1}, state MEMORY`); }
  // without a PLUG-OUT the unit does not leave its own model; with that model on, the second half of the memory
  await u.all([patch.slots.recall(8, 0, u.ctx)[0]]); assert.equal(await u.get(1, 0x82), 0);
  await u.call({ set: [1, 0x82, 0, 1] }); await u.all(patch.slots.recall(9, 4, u.ctx).slice(1)); assert.equal(await u.get(1, 0x81), 64 + 8 + 4); await u.call({ set: [1, 0x82, 0, 0] });
  await u.all([[0xb0, 32, 5], [0xc0, 6]]); assert.deepEqual((await at()).slice(1), [5, 46, 1], 'bank select LSB and program change');
});

test('SYSTEM-1: the Panel and System pages', opt, async () => {
  const ids = { model: 0x82, bank: 0x83, tempo: 0x92, arp: 0xa0, arpType: 0xa1, arpStep: 0xa2, scatter: 0xb0, scatterDepth: 0xb1, octave: 0x90, hold: 0x91, volume: 0x100, keyTranspose: 0x101, tune: 0x15, local: 0x14, ...Object.fromEntries(['offCutoff', 'offHpf', 'offReso', 'offColor', 'offPorta', 'offCrusher', 'offXmod'].map((k, i) => [k, 0xb2 + i])), ...Object.fromEntries(system.params.slice(2).map((p, i) => [p.key, 0x40 + i])) };
  for (const obj of [panel, system]) {
    const d = await obj.fetch(u.api);
    for (const p of obj.params) {
      if (p.key === 'memory' || p.key === 'model') continue; // the patch is chosen: the test before
      const id = ids[p.key], rec = await u.record(id), group = id >= 0x100 ? 2 : id < 0x80 ? 0 : 1;
      if (p.key === 'octave') { assert.equal(rec.name, 'OCTAVE'); assert.deepEqual(upTo(7).map((v) => formatParam(p, v - 3)), rec.texts.split('|')); } else if (/^off/.test(p.key)) assert.deepEqual([rec.name, rec.min, rec.max, rec.default], [NAMES[p.key], p.min, p.max, 0]); else await checkRecord(p, rec);
      for (const v of tries(p)) {
        writeParam(d, p, v); assert.equal(readParam(d, p), v); await u.all(obj.sendParam(p, v, d, u.ctx));
        assert.equal(await u.get(group, id), p.key === 'octave' ? v + 3 : v, `${p.key} = ${v}`); if (p.key === 'tempo') assert.equal(await u.get(2, 0x102), v, 'the tempo of the sound engine too'); done.values++;
      }
    }
    const now = await obj.fetch(u.api); for (const p of obj.params) if (!p.select) assert.equal(readParam(now, p), readParam(d, p), `${p.key} read back`);
    const first = obj.init(); await u.all(obj.sendAll.build(first, u.ctx)); const back = await obj.fetch(u.api); for (const p of obj.params) if (!p.select) assert.equal(readParam(back, p), p.default, `${p.key} sent whole`);
  }
});

test('SYSTEM-1: the files of its own Backup open as its patches, and its Restore takes the files of the editor', opt, async () => {
  const a = randomPatch('Backup (a)'), b = randomPatch('From a file'); // two numbers of the memory: 1-4 and 8-8
  await u.all(patch.slots.store(0, 3, u.ctx, a));
  const { files } = await u.call({ backup: true }); assert.equal(Object.keys(files).length, 64);
  assert.equal(files['SYSTEM1_PATCH4.PRM'].replace(/PATCH_NAME.*/s, ''), writeBackup(a, X.kind).replace(/PATCH_NAME.*/s, ''), 'the same text, line by line');
  assert.deepEqual(readBackup(files['SYSTEM1_PATCH4.PRM'], X.kind, X.firstPatch), a);
  await u.call({ restore: { 'SYSTEM1_PATCH64.PRM': writeBackup(b, X.kind) } });
  // its Restore checks the values of eight nibbles against a highest value it takes as -1: EXTEND PRM01-40 come back as 0
  const back = await patch.slots.fetch(u.api, 7, 7); assert.equal(patch.name(back), 'From a file');
  for (const p of patch.params) assert.equal(readParam(back, p), /^ext/.test(p.key) ? 0 : readParam(b, p), p.key);
});

test('SYSTEM-1: the complete dump asks only for what the unit answers', opt, async () => {
  for (const step of def.fullDump.filter((_, i) => i % 17 === 0 || i > 127)) { const out = []; for (const m of list(step.bytes(u.ctx))) out.push(...await u.all(m)); assert.equal(out.length, step.expect, step.label); assert.ok(out.every((m) => step.accept(Uint8Array.from(m)))); }
  assert.ok(addrToInt([3, 0, 4, 0x78]) + 8 === X.PLAYED + 0x280);
  if (process.env.SHOW) console.log(done);
});

// The records are made by us: a unit with a real PLUG-OUT was not seen.
test('SYSTEM-1: the two questions about the PLUG-OUT are answered and change nothing', opt, async () => {
  const call = (m) => u.call({ midi: Array.from(m), saves: true, notes: true, changed: true }), g = { client: u.client };
  const quiet = async (m) => { await call(m); const r = await call(m); assert.deepEqual([r.changed, r.saves, r.notes, r.out.length], [0, [], [], 1]); }; // twice: the first fills the message memory
  for (const m of [ASK_TYPE, ASK_PLUGOUT]) await quiet(m);
  assert.equal((await def.engines.find(g)).places[0].empty, true);
  for (const [key, name, id] of [['sh101', 'SH-101', 1], ['sh2', 'SH-2', 2], ['system100', 'SYSTEM-100', 3], ['promars', 'PROMARS', 4], ['system8', 'SYSTEM-8', 5], [undefined, 'JUPITER-8', 6], [undefined, 'SH-101', 2]]) {
    await u.call({ plugout: [name, id, 0x107] });
    for (const m of [ASK_TYPE, ASK_PLUGOUT]) await quiet(m);
    const [p] = (await def.engines.find(g)).places;
    assert.deepEqual([p.name, p.model, p.version, p.empty], [name, id, 0x107, false]);
    assert.equal(engineFor('roland-system1', p)?.key, key);
  }
});

test('SYSTEM-1: with the words of a PLUG-OUT every value goes to the same place, inside the OS\'s range', opt, async () => {
  // Without a PLUG-OUT playing, the OS takes the values 2 and 3 of a switch as 0; the PLUG-OUT banks keep them.
  const key = patch.params.find((p) => p.key === 'lfoKey'), two = X.firstPatch(), lfo = idOf.get('lfoKey') - FIRST; writeParam(two, { ...key, options: undefined, max: 3 }, 2);
  await u.all(patch.slots.recall(0, 0, u.ctx)); await u.all(patch.sendAll.build(two, u.ctx)); await u.all(patch.slots.store(8, 0, u.ctx, two));
  assert.deepEqual([(await u.dump(0))[lfo], (await u.dump(65))[lfo]], [0, 2]);
  await u.call({ plugout: ['SH-101', 1, 0x107] }); await u.all(patch.slots.recall(8, 0, u.ctx));
  await u.all(patch.sendAll.build(two, u.ctx)); assert.equal((await u.dump(0))[lfo], 2);
  const bias = Object.fromEntries(patch.params.map((p) => [p.key, p.bias || 0])); // the view has the number of the message
  for (const engine of Object.keys(VIEWS)) {
    const view = (await def.variant({ engine })).objects.find((o) => o.key === patch.key);
    assert.deepEqual(view.params.map((p) => p.key).sort(), patch.params.map((p) => p.key).sort());
    for (const end of ['min', 'max']) {
      const d = X.firstPatch(), was = [], bad = [];
      for (const p of view.params) {
        const { min, max } = await u.record(idOf.get(p.key)), v = p[end] - (p.bias === undefined ? bias[p.key] : 0);
        if (max !== -1 && (v < min || v > max)) bad.push(`${p.key} ${v} in ${min}-${max}`);
        writeParam(d, p, p[end]); was.push([p, v]);
      }
      assert.deepEqual(bad, [], `${engine}: ${end}`);
      await u.all(view.sendAll.build(d, u.ctx));
      const got = await u.dump();
      for (const [p, v] of was) assert.equal(got[idOf.get(p.key) - FIRST] >>> 0, v >>> 0, `${engine} ${p.key} ${end}`);
    }
  }
});
