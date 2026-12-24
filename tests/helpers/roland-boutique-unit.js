// JP-08, JU-06, JX-03: the editor against the units' own operating system 1.21, run in tools/roland/air/px11_run.py (Unicorn).
// What the editor sends goes into the OS's own SysEx handler and channel message receiver; what the unit holds is read from its
// parameter memory through the OS's own read call, and over MIDI through the app's own DeviceClient. Names, ranges, first values
// and value texts are the OS's own records, read while the test runs. Skipped without the update file, the tool or Unicorn.
// Not run by the tool: the sound engine, the panel, the flash memory and the task that loads a patch after a program change.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Emitter } from '../../js/core/emitter.js';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { rq1 } from '../../js/core/midi/roland.js';
import { makeBoutique } from '../../js/devices/defs/roland-boutique-common.js';

const FW = 'z:/firmwares/Roland/JP-08, JU-06, JX-03/boutique_sys_121.zip';
const EMU = fileURLToPath(new URL('../../tools/roland/air/px11_run.py', import.meta.url));
const ok = existsSync(FW) && existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = ok ? {} : { skip: 'the update file, tools/roland/air or Unicorn is not here' };

/** The OS's own name of each setting (its parameter records), by the editor's key. */
const ENV = (k) => ({ [`${k}a`]: 'ATTACK', [`${k}d`]: 'DECAY', [`${k}s`]: 'SUSTAIN', [`${k}r`]: 'RELEASE' });
const SHARED = { chorus: 'CHORUS SW', delay: 'DELAY LEVEL', delayTime: 'DELAY TIME', delayFb: 'DELAY FEEDBACK', porta: 'PORTA SW', portaTime: 'PORTA TIME', portaMode: 'PORTA MODE', assign: 'ASSIGN MODE', bend: 'BEND RANGE' };
const NAMES = {
  jp08: {
    lfoRate: 'RATE', lfoDelay: 'DELAY TIME', lfoWave: 'WAVE', vcoLfo: 'LFO MOD', vcoEnv: 'ENV MOD', modDest: 'FREQ MOD DEST', pw: 'PWM', pwSrc: 'PWM SOURCE', xmod: '1 CROSS MOD', range1: '1 RANGE', wave1: '1 WAVE',
    sync: '2 SYNC', range2: '2 RANGE', tune2: '2 TUNE', wave2: '2 WAVE', mix: 'MIX BALANCE', hpf: 'HPF', cutoff: 'CUTOFF', reso: 'RESONANCE', slope: 'SLOPE', vcfEnv: 'ENV MOD', vcfSrc: 'ENV MOD SOURCE', vcfLfo: 'LFO MOD',
    vcfKey: 'KEY FOLLOW', level: 'LEVEL', vcaLfo: 'LFO MOD', ...ENV('env1'), env1Pol: 'POLARITY', ...ENV('env2'), envKey: 'KEY FOLLOW', ...SHARED,
  },
  ju06: {
    lfoRate: 'RATE', lfoDelay: 'DELAY TIME', range1: 'RANGE', vcoLfo: 'LFO MOD', pw: 'PWM', pwSrc: 'PWM SOURCE', sqr: 'SQR SW', saw: 'SAW SW', sub: 'SUB', noise: 'NOISE', hpf: 'HPF', cutoff: 'CUTOFF', reso: 'RESONANCE',
    vcfPol: 'ENV POLARITY', vcfEnv: 'ENV MOD', vcfLfo: 'LFO MOD', vcfKey: 'KEY FOLLOW', vcaMode: 'MODE', level: 'LEVEL', ...ENV('env'), ...SHARED,
  },
  jx03: {
    lfoWave: 'WAVE', lfoRate: 'RATE', lfoDelay: 'FADE TIME', range1: '1 RANGE', wave1: '1 WAVE', lfo1: '1 LFO MOD SW', envTo1: '1 ENV MOD SW', range2: '2 RANGE', wave2: '2 WAVE', tune2: '2 TUNE', fine2: '2 FINE TUNE',
    xmod: '2 CROSS MOD', lfo2: '2 LFO MOD SW', envTo2: '2 ENV MOD SW', vcoLfo: 'LFO MOD', vcoEnv: 'ENV MOD', vcoPol: 'ENV MOD POLARITY', mix: 'OSC MIX BALANCE', hpf: 'HPF', cutoff: 'CUTOFF', reso: 'RESONANCE', vcfEnv: 'ENV MOD',
    vcfPol: 'ENV MOD POLARITY', vcfLfo: 'LFO MOD', vcfKey: 'KEY FOLLOW', vcaMode: 'MODE', level: 'LEVEL', ...ENV('env'), ...SHARED,
  },
};
/** Where the editor knowingly differs from the OS's record: the OS's upper limit, and why. */
const LIMIT = { portaMode: [3, 'the values 2 and 3 have the text "--"'], assign: [4, 'the value 4 has no text'] };
/** Lists the OS has no texts for (its record is a range): the editor's words are the panel's. */
const PANEL_WORDS = { jx03: ['lfoWave'] };
/** Values the OS keeps in a patch and the editor does not show, by the OS's name: nothing reads them, or the engine replaces them. */
const KEPT = ['DELAY LPF', 'TEMPO SYNC'];
const PANEL = { octave: 'OCTAVE', hold: 'KEY HOLD', keyMode: 'KEYBOARD MODE', part: 'CURRENT PART', volume: 'MASTER VOLUME' };
const FIRST = 398, COUNT = 321, ENGINE = { upper: 4, lower: 5 };

const list = (o) => (o == null || !o.length ? [] : typeof o[0] === 'number' ? [o] : o);
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const plain = (t) => t.replace(/'/g, '').trim();
const done = { messages: 0, values: 0, records: 0 };

/** One unit running its own OS, with the client and the api an editor page gets. */
function unit(model) {
  const proc = spawn('python', ['-I', EMU, FW, String(model)], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = [];
  let ready, failed = null;
  const up = new Promise((r) => { ready = r; });
  createInterface({ input: proc.stdout }).on('line', (l) => { const j = JSON.parse(l); if (j.ready) ready(); else waiting.shift()?.(j); });
  proc.on('exit', (code) => { failed = code ? new Error(`the emulator stopped (${code})`) : null; for (const w of waiting.splice(0)) w({ error: 'the emulator stopped' }); });
  const call = async (q) => { await up; if (failed) throw failed; return new Promise((resolve, reject) => { waiting.push((r) => (r.error ? reject(new Error(r.error)) : resolve(r))); proc.stdin.write(`${JSON.stringify(q)}\n`); }); };
  const t = new Emitter();
  t.input = {}; t.output = {};
  const u = { port: 0, call, heard: [] };
  let tail = Promise.resolve();
  /** Into the unit as it arrives at a port; what it sends comes back as from its MIDI OUT. */
  u.feed = (bytes) => (tail = tail.then(async () => {
    const b = Array.from(bytes);
    done.messages++;
    const r = await call(b[0] === 0xf0 ? { midi: b, port: u.port } : { channel: b, port: u.port });
    for (const m of r.out) { u.heard.push(m); t.emit('sysex', Uint8Array.from(m)); }
    return r.out;
  }));
  t.send = (bytes) => { u.feed(bytes).catch(() => {}); };
  u.client = new DeviceClient(t, { minGap: 0, timeout: 3000, bytesPerSecond: 1e6 });
  u.ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {} };
  u.api = { g: { client: u.client, objectData: {} }, ctx: u.ctx };
  u.all = async (o) => { const out = []; for (const m of list(o)) out.push(...await u.feed(m)); return out; };
  u.get = async (group, id, instance = 0) => (await call({ get: [group, id, instance] })).value;
  u.set = (group, id, instance, v) => call({ set: [group, id, instance, v] });
  u.dump = async (group, instance = 0, first = FIRST, n = COUNT) => (await call({ dump: [group, instance, first, n] })).values;
  u.record = async (id) => { done.records++; return call({ param: id }); };
  u.close = () => { u.client.dispose(); proc.stdin.end(); };
  return u;
}

/** Register the checks of one model as tests. */
export function runChecks(which) {
  const def = makeBoutique(which), X = def._test, [patch, panel] = def.objects, model = { jp08: 0, ju06: 1, jx03: 2 }[which], UNIT = def.sysex.model, jp = which === 'jp08';
  const settings = patch.params.filter((p) => p.group !== 'Name'), byKey = (k) => patch.params.find((p) => p.key === k);
  const ids = new Map(); // editor key -> the OS's number of the value its message changes
  let u = null;
  before(() => { if (ok) u = unit(model); });
  after(() => { u?.close(); });
  const send = (p, d, v) => { writeParam(d, p, v); return u.all(p.send(v, u.ctx, d)); };
  const changed = (was, now) => now.flatMap((v, i) => (v === was[i] ? [] : [FIRST + i]));
  /** Values to try: every one of a list, the ends and the middle of a range. */
  const values = (p) => (p.options ? p.options.map(([v]) => v) : [...new Set([p.min, 1, 2, 15, 16, 127, 128, 200, p.max - 1, p.max].filter((v) => v >= p.min && v <= p.max))]);
  let seed = 11;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const randomPatch = (name) => { const d = patch.init(); for (const p of settings) writeParam(d, p, p.min + rnd(p.max - p.min + 1)); return patch.nameField.set(d, name); };
  /** The values of a patch by the OS's numbers, as the editor's data has them. */
  const expectIn = (d, got, what) => { for (const p of settings) { assert.equal(got[ids.get(p.key) - FIRST], readParam(d, p), `${what}: ${p.key}`); done.values++; } };

  test(`${which}: the unit says who it is, and listens to device ID 10h and its own model only`, opt, async () => {
    for (const port of [0, 1]) {
      u.port = port;
      const raw = await u.client.identity(0x7f, 2000);
      assert.deepEqual(Array.from(raw).slice(5, 10), [0x41, ...def.identity.family, ...def.identity.model], `identity on port ${port}`);
      assert.equal(raw[2], 0x10);
      const a = [3, 0, patch.params.find((p) => p.group !== 'Name').address >> 7 & 127, 0];
      assert.equal((await u.all(rq1(UNIT, 0x10, a, 2))).length, 1, 'a request is answered');
      for (const dev of [0x00, 0x11, 0x1f, 0x7f]) assert.equal((await u.all(rq1(UNIT, dev, a, 2))).length, 0, `device ID ${dev.toString(16)} is not answered`);
      for (const other of [0x1c, 0x1d, 0x1e].filter((v) => v !== UNIT[3])) assert.equal((await u.all(rq1([0, 0, 0, other], 0x10, a, 2))).length, 0, 'the model of another unit');
      const bad = rq1(UNIT, 0x10, a, 2); bad[bad.length - 2] ^= 1;
      assert.equal((await u.all(bad)).length, 0, 'a wrong checksum');
    }
    u.port = 0;
    await u.set(0, 3, 0, 5); // MIDI DEVICE ID: a setting the OS has and never uses
    assert.equal((await u.record(3)).name, 'MIDI DEVICE ID');
    assert.equal((await u.all(rq1(UNIT, 0x15, [3, 0, 0x13, 0], 1))).length, 0); assert.equal((await u.all(rq1(UNIT, 0x10, [3, 0, 0x13, 0], 1))).length, 1);
    await u.set(0, 3, 0, 0);
  });

  test(`${which}: every setting changes the OS's value of that name and no other; ranges, first values and texts are the OS's`, opt, async () => {
    const d = await patch.fetch(u.api);
    let was = await u.dump(3), last = 0;
    for (const p of settings) {
      const start = readParam(d, p), v = start === p.max ? p.min : p.max;
      await send(p, d, v);
      const now = await u.dump(3), hit = changed(was, now);
      assert.equal(hit.length, 1, `${p.key}: one value changes, not ${hit}`);
      const id = hit[0], rec = await u.record(id);
      assert.equal(now[id - FIRST], v, `${p.key} takes ${v}`);
      assert.equal(rec.name, NAMES[which][p.key], `${p.key} is the OS's "${rec.name}"`);
      assert.ok(id > last, `${p.key} follows the one before in the OS's order`);
      assert.deepEqual([rec.min, rec.default], [p.min, p.default], `${p.key}: lowest and first value`);
      assert.equal(rec.max, LIMIT[p.key]?.[0] ?? p.max, `${p.key}: highest value`);
      if (p.options && !PANEL_WORDS[which]?.includes(p.key)) {
        const texts = /^-?\d+~-?\d+$/.test(rec.texts) ? upTo(rec.max + 1).map(String) : rec.texts.split(/[|,]/).filter((t) => t !== '--');
        assert.deepEqual(p.options.map(([, t]) => plain(t)), texts.map(plain), `${p.key}: the OS's texts`);
      } else assert.equal(rec.texts, `${rec.min}~${rec.max}`, `${p.key}: a plain range in the OS`);
      ids.set(p.key, id); last = id; was = now;
      for (const x of values(p)) {
        await send(p, d, x);
        assert.equal(await u.get(3, id), x, `${p.key} = ${x} in the panel's patch`);
        assert.equal(await u.get(ENGINE.upper, id + COUNT), x, `${p.key} = ${x} in the sound engine's patch`);
        done.values++;
      }
      was[id - FIRST] = readParam(d, p);
    }
    assert.equal(ids.size, Object.keys(NAMES[which]).length);
    assert.deepEqual(await patch.fetch(u.api), d, 'read back whole');
    expectIn(d, await u.dump(3), 'the OS memory');
  });

  test(`${which}: the values of its blocks the editor does not show are reserved in the OS, or the two it keeps as they are`, opt, async () => {
    const seen = new Set(ids.values()), kept = [];
    for (const part of X.patch.parts.filter((b) => b.block !== 0x13)) {
      const own = settings.filter((p) => p.blockOffset === part.offset), first = ids.get(own[0].key) - (own[0].offset - part.offset) / 2;
      for (const p of own) assert.equal(ids.get(p.key), first + (p.offset - part.offset) / 2, `${p.key}: its place in block ${part.block.toString(16)}`);
      for (const id of upTo(part.size / 2).map((k) => first + k).filter((k) => !seen.has(k))) {
        const { name } = await u.record(id);
        if (name !== '_reserve_') kept.push(name);
      }
    }
    assert.deepEqual(kept, KEPT);
  });

  test(`${which}: whole patches as the unit takes them: played, stored, read back, named`, opt, async () => {
    const d = randomPatch('Emu ~Test! 09 az');
    await u.all(patch.sendAll.build(d, u.ctx));
    expectIn(d, await u.dump(3), 'the patch being played');
    assert.deepEqual(await patch.fetch(u.api), d);
    assert.equal(patch.name(await patch.fetch(u.api)), 'Emu ~Test! 09 az');
    const count = patch.slots.count, banks = patch.slots.banks.length;
    for (const n of [0, 5, 37, 63]) {
      const b = Math.floor(n / count), i = n % count, x = randomPatch(`Stored ${n}`), [below, above] = [await u.dump(3, n), await u.dump(3, n + 2)];
      await u.all(patch.slots.store(b, i, u.ctx, x));
      expectIn(x, await u.dump(3, n + 1), `patch ${patch.slots.slotLabel(b, i)}: the OS memory`);
      assert.deepEqual(await patch.slots.fetch(u.api, b, i), x, `patch ${n} read back`);
      assert.equal(await patch.slots.fetchName(u.api, b, i), `Stored ${n}`);
      assert.deepEqual([await u.dump(3, n), await u.dump(3, n + 2)], [below, above], 'its neighbours stay');
    }
    assert.equal(count * banks, 64);
    expectIn(d, await u.dump(3), 'the patch being played is not touched by storing');
    // every character a name may have
    const all = upTo(95).map((i) => String.fromCharCode(32 + i)).join('');
    for (let at = 0; at < 95; at += 16) { const name = all.slice(at, at + 16).trimEnd(); await u.all(patch.slots.store(0, 1, u.ctx, patch.nameField.set(patch.init(), name))); assert.equal(await patch.slots.fetchName(u.api, 0, 1), name); }
    // the name box sends only the characters that changed
    const one = patch.nameField.set(d.slice(), 'Emu ~Test! 09 aZ'), msgs = list(patch.nameField.send(one, u.ctx, d));
    assert.equal(msgs.length, 1); await u.all(msgs); assert.equal(patch.name(await patch.fetch(u.api)), 'Emu ~Test! 09 aZ');
  });

  test(`${which}: the settings of the Panel page`, opt, async () => {
    const d = await panel.fetch(u.api), seen = {};
    for (const p of panel.params) {
      const group = p.key === 'volume' ? 2 : 1, first = group === 1 ? 104 : 242, n = group === 1 ? 138 : 156, was = await u.dump(group, 0, first, n);
      const v = readParam(d, p) === p.max ? p.min : p.max;
      writeParam(d, p, v); await u.all(panel.sendParam(p, v, d, u.ctx));
      const now = await u.dump(group, 0, first, n), hit = now.flatMap((x, i) => (x === was[i] ? [] : [first + i]));
      assert.equal(hit.length, 1, `${p.key}: one value changes, not ${hit}`);
      const rec = await u.record(hit[0]);
      assert.equal(rec.name, PANEL[p.key]); assert.deepEqual([rec.min, rec.max], [p.min, p.max], p.key);
      if (p.options) assert.deepEqual(p.options.map(([, t]) => t), rec.texts.split(/[|,]/), p.key);
      else if (p.key === 'octave') assert.deepEqual(upTo(10).map((x) => p.format(x)), rec.texts.split('|'), 'octave texts');
      for (const x of upTo(p.max - p.min + 1).map((k) => p.min + k).filter((k) => p.max < 16 || k % 17 === 0)) { writeParam(d, p, x); await u.all(panel.sendParam(p, x, d, u.ctx)); assert.equal(await u.get(group, hit[0]), x, `${p.key} = ${x}`); done.values++; }
      seen[p.key] = hit[0];
    }
    assert.deepEqual(await panel.fetch(u.api), d, 'read back');
    const back = panel.init(); await u.all(panel.sendAll.build(back, u.ctx)); assert.deepEqual(await panel.fetch(u.api), back, 'sent whole');
    assert.deepEqual(Object.keys(seen).sort(), Object.keys(PANEL).filter((k) => jp || !['keyMode', 'part'].includes(k)).sort());
  });

  if (jp) test('jp08: the upper and the lower part by themselves, and the part on the panel', opt, async () => {
    const t = patch.target, p = byKey('cutoff'), id = ids.get('cutoff'), d = await patch.fetch(u.api);
    assert.deepEqual(t.options().map(([v]) => v), ['panel', 'upper', 'lower']);
    for (const [key, v] of [['upper', 33], ['lower', 77]]) {
      t.set(key);
      const was = { 3: await u.get(3, id), 4: await u.get(4, id + COUNT), 5: await u.get(5, id + 2 * COUNT) };
      await send(p, d, v);
      const now = { 3: await u.get(3, id), 4: await u.get(4, id + COUNT), 5: await u.get(5, id + 2 * COUNT) };
      assert.deepEqual(now, { ...was, [ENGINE[key]]: v }, `the ${key} part only`);
      assert.equal(readParam(await patch.fetch(u.api), p), v, `read from the ${key} part`);
      const whole = randomPatch(''), sent = patch.sendAll.build(whole, u.ctx); // a part has no name: its block is not asked for, and not sent
      assert.equal((await u.all(rq1(UNIT, 0x10, [key === 'upper' ? 5 : 6, 0, 0x13, 0], 16))).length, 0, 'no name in a part');
      assert.equal(sent.length, X.patch.parts.length - 1); await u.all(sent); assert.deepEqual(await patch.fetch(u.api), whole);
      const got = await u.dump(ENGINE[key], 0, FIRST + (ENGINE[key] - 3) * COUNT, COUNT); expectIn(whole, got, `the ${key} part in the OS memory`);
    }
    t.set('panel');
    assert.equal(t.value(), 'panel');
    // the part on the panel: the unit copies an edit to the part that sounds, and a change of the part brings its patch to the panel
    const pd = await panel.fetch(u.api), turn = async (key, v) => { const q = panel.params.find((x) => x.key === key); writeParam(pd, q, v); await u.all(panel.sendParam(q, v, pd, u.ctx)); };
    const at = async () => [await u.get(3, id), await u.get(4, id + COUNT), await u.get(5, id + 2 * COUNT)];
    await turn('keyMode', 1); await turn('part', 1);
    const [, up, low] = await at();
    assert.equal(readParam(await patch.fetch(u.api), p), low, 'the panel has the lower part');
    await send(p, d, 101); assert.deepEqual(await at(), [101, up, 101], 'DUAL, lower: an edit on the panel goes to the lower part');
    await turn('part', 0); assert.deepEqual(await at(), [up, up, 101], 'the panel has the upper part again');
    await send(p, d, 102); assert.deepEqual(await at(), [102, 102, 101], 'DUAL, upper');
    await turn('keyMode', 0); await send(p, d, 103); assert.deepEqual(await at(), [103, 103, 101], 'WHOLE: the upper part');
  });

  test(`${which}: Play sends the program change the unit's receiver takes as that patch`, opt, async () => {
    const count = patch.slots.count, memory = 108; // CURRENT MEMORY UPPER
    assert.equal((await u.record(memory)).name, 'CURRENT MEMORY UPPER'); assert.equal((await u.record(1)).name, 'MIDI RX CH');
    for (const port of [0, 1]) for (const n of which === 'jx03' ? [0, 17, 47] : [0, 17, 63]) {
      u.port = port;
      await u.all([patch.slots.recall(Math.floor(n / count), n % count, u.ctx)]);
      assert.equal(await u.get(1, memory), n, `patch ${n} chosen on port ${port}`);
    }
    u.port = 0;
    await u.all([patch.slots.recall(0, 3, { channel: 5 })]); assert.equal(await u.get(1, memory), which === 'jx03' ? 47 : 63, 'another channel is not heard');
    await u.set(0, 1, 0, 5); await u.all([patch.slots.recall(0, 3, { channel: 5 })]); assert.equal(await u.get(1, memory), 3, 'the channel set on the unit'); await u.set(0, 1, 0, 0);
    // what the MIDI notes of the Connect page say
    assert.equal((await u.record(111)).name, 'PATCH PRESET');
    await u.all([[0xc0, 66]]); assert.equal(await u.get(1, 111), jp ? 2 : -1, 'program change 67: the third patch preset, on the JP-08 only');
    await u.all([[0xc0, 72]]); assert.equal(await u.get(1, 111), jp ? 2 : -1, 'program change 73: nothing');
    if (jp) {
      const cut = ids.get('cutoff'), was = await u.get(4, cut + COUNT);
      await u.all([[0xb1, 74, 9]]); assert.deepEqual([await u.get(4, cut + COUNT), await u.get(5, cut + 2 * COUNT)], [was, 18], 'a controller on the next channel: the lower part, in steps of two');
      await u.all([[0xb0, 74, 100]]); assert.equal(await u.get(4, cut + COUNT), 200, 'a controller on the channel: the upper part');
    }
    if (which === 'jx03') {
      assert.equal((await u.record(34)).name, 'USE JX BANK-D');
      await u.all([patch.slots.recall(3, 2, u.ctx)]); assert.equal(await u.get(1, memory), 3, 'bank D is not in use');
      await u.set(0, 34, 0, 1); await u.all([patch.slots.recall(3, 2, u.ctx)]); assert.equal(await u.get(1, memory), 50, 'bank D in use'); await u.set(0, 34, 0, 0);
    }
  });

  test(`${which}: the complete dump: every request answered, every answer filed`, opt, async () => {
    const all = [], d = randomPatch('Dump check'), n = which === 'jx03' ? 21 : 44, count = patch.slots.count;
    await u.all(patch.slots.store(Math.floor(n / count), n % count, u.ctx, d));
    assert.equal(def.fullDump.length, 66);
    for (const step of def.fullDump) {
      const got = (await u.all(step.bytes(u.ctx))).map((m) => Uint8Array.from(m));
      assert.equal(got.length, step.expect, step.label); assert.ok(got.every((m) => step.accept(m) && def.recognise(m)), step.label); assert.ok(step.entry, step.label);
      all.push(...got);
    }
    const items = def.libraryItems(all);
    assert.equal(items.length, 66); assert.equal(items.filter((i) => i.object === 'patch').length, 65); assert.equal(items.at(-1).object, 'panel');
    const item = items.find((i) => i.key === `m${n}`);
    assert.equal(item.name, 'Dump check'); assert.deepEqual(patch.fromSyx(item.msgs), d);
    assert.deepEqual(panel.fromSyx(items.at(-1).msgs), await panel.fetch(u.api));
    // a patch out of the file goes back as it came
    const file = patch.toSyx(d, u.ctx); assert.ok(file.length > 0); assert.deepEqual(patch.fromSyx(list(X.write(d, X.AREA.panel))), d);
  });

  test(`${which}: what was compared`, opt, (t) => { t.diagnostic(`${done.messages} messages into the OS, ${done.values} values and ${done.records} of its records compared`); assert.ok(done.values > 300); });
}
