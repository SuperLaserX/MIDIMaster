// D-50, D-550 and D-05 editors with their simulator. What the units' own OSs do with the messages: roland-d50-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: d50 } = await import('../js/devices/defs/roland-d50.js');
const { default: d550 } = await import('../js/devices/defs/roland-d550.js');
const { default: d05 } = await import('../js/devices/defs/roland-d05.js');
const { copyOf, MEMORY_SIZE } = await import('../js/devices/defs/roland-d50-common.js');
const { memoryFile } = await import('../js/devices/defs/roland-d50-memory.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { parseDt1 } = await import('../js/core/midi/roland.js');
const { splitSysex } = await import('../js/core/midi/describe.js');

const ALL = { 'roland-d50': d50, 'roland-d550': d550, 'roland-d05': d05 };
const ctx = { deviceId: 0, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const patchOf = (def) => def.objects[0];

async function connect(id) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const def = ALL[id];
  const errors = [], saved = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async (e) => { saved.push(e); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id, maker: 'Roland', model: id, sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  const obj = patchOf(def);
  const api = objectApi(g, obj, { confirm: async () => true, form: async () => ({ way: 'both', bank: '3' }), toast() {} });
  return { g, def, obj, api, errors, saved, sim: g.transport.sim };
}
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

test('one parameter per byte, inside the limits; the start patch is valid', () => {
  for (const [id, def] of Object.entries(ALL)) {
    const { params, init, pOf } = def._test;
    assert.equal(new Set(params.map((p) => p.at)).size, params.length, id);
    const d = init();
    for (const p of params) {
      const v = readParam(d, p);
      assert.ok(v >= p.min && v <= p.max, `${id} ${p.key}`);
      if (p.options) assert.equal(p.options.length, p.max - p.min + 1, `${id} ${p.key}`);
    }
    assert.equal(pOf('u1', 'WG PCM Wave No.').options.at(-1)[1], '100 Loop24');
    assert.equal(params.some((p) => p.name === 'Portamento Switch'), id !== 'roland-d50');
  }
});

test('a PCM partial shows its wave, a synthesizer partial its waveform and filter', () => {
  const { pOf, init } = d50._test;
  const d = init();
  const hidden = (blk, name) => !!pOf(blk, name).dynamic(d).hidden;
  assert.deepEqual([hidden('u1', 'WG PCM Wave No.'), hidden('u1', 'TVF Resonance')], [true, false]);
  writeParam(d, pOf('uc', 'Structure'), 4); // S + P
  assert.deepEqual([hidden('u1', 'WG PCM Wave No.'), hidden('u2', 'WG PCM Wave No.'), hidden('u2', 'TVF ENV Time 5'), hidden('u2', 'WG Waveform'), hidden('l2', 'WG Waveform')], [true, false, true, true, false]);
  assert.equal(pOf('u2', 'TVA Level').dynamic, undefined);
});

test('envelope cards find their stages', () => {
  const obj = patchOf(d50);
  for (const [group, section, n] of [['TVF ENV', 'u1', 5], ['TVA ENV', 'l2', 5], ['P-ENV', 'upper', 4]]) {
    const spec = obj.groupInfo[group].envelope(obj.params.filter((p) => p.section === section && p.group === group));
    assert.equal(spec.times.length, n, group);
    assert.equal(spec.levels.length, n, group);
  }
});

test('D-550: play, edit, live edit, store by command; chase only in DUAL', async () => {
  const { g, obj, api, errors, sim } = await connect('roland-d550');
  assert.deepEqual(errors, []);
  assert.equal(obj.name(g.objectData.patch), 'Demo Fifths');
  assert.equal(obj.name(await obj.slots.fetch(api, 0, 2)), 'Demo Solo Saw');
  const d = await obj.slots.fetch(api, 0, 6);
  assert.equal(readParam(d, d550._test.pOf('pt', 'Key Mode')), 1);
  const p = d550._test.pOf('pt', 'Total Volume');
  writeParam(d, p, 33);
  api.send(p.send(33, g.ctx, d)); await settle();
  assert.equal(sim.st.temp[p.at], 33);
  obj.setName(d, 'Stored');
  assert.match(obj.slots.storeQuestion(0, 9), /I-22/);
  api.send(obj.slots.store(0, 9, g.ctx, d)); await settle(200);
  assert.equal(obj.name(await obj.slots.fetch(api, 0, 9)), 'Stored');
  assert.equal(obj.name(await obj.slots.fetch(api, 0, 8)), 'Demo Patch 21');
  const chase = d550._test.pOf('pt', 'Chase Switch');
  assert.equal(chase.dynamic(d).readOnly, false);
  d[0x1a8] = 1; d[0x192] = 2; d550._test.pOf('pt', 'Key Mode').after(d);
  assert.equal(d[0x1a8], 0);
  assert.equal(chase.dynamic(d).readOnly, true);
  assert.equal(obj.slots.writable(1), false);
  g.destroy();
});

test('Read names steps through the bank and puts the edited patch back', async () => {
  const { g, obj, api, sim } = await connect('roland-d50');
  api.send(d50._test.pOf('pt', 'Total Volume').send(0, g.ctx, Uint8Array.from(g.objectData.patch).fill(7, 0x1a0, 0x1a1))); await settle();
  const names = [];
  let n = 0;
  await obj.slots.scanBank(api, 0, (i, name) => { names[i] = name; n++; }, () => n >= 3);
  await settle();
  assert.deepEqual(names, ['Demo Fifths', 'Demo Soft Pad', 'Demo Solo Saw']);
  assert.equal(sim.st.temp[0x1a0], 7);
  assert.equal(obj.name(sim.st.temp), 'Demo Fifths');
  g.destroy();
});

test('D-50 and D-550: the memory by handshake, a patch changed in the copy, sent back; other patches untouched', async () => {
  const { g, obj, api, errors, saved, sim, def } = await connect('roland-d50');
  assert.equal(obj.slots.writable(0), false, 'the D-50 has no store command');
  assert.equal(obj.slots.banks(g.ctx).length, 2);
  await assert.rejects(def._test.sendAction(api), /Read memory first/);
  const before = sim.st.mem.slice();
  await def._test.readAction(api);
  assert.deepEqual(errors, []);
  assert.deepEqual(copyOf(g).mem, before);
  assert.equal(saved.length, 1);
  assert.equal(def.libraryItems(splitSysex(saved[0].bytes)).filter((x) => x.object === 'patch').length, 64);
  assert.equal(g.slotNames.patch.get('0:3'), 'Demo Marimba');
  assert.equal(obj.slots.banks(g.ctx).length, 3);
  const d = def._test.init(); obj.setName(d, 'From the copy');
  assert.deepEqual(obj.slots.store(2, 5, g.ctx, d), []);
  assert.deepEqual(sim.st.mem, before, 'nothing goes out before Send memory');
  await def._test.sendAction(api);
  assert.deepEqual(errors, []);
  assert.equal(obj.name(sim.st.mem.slice(5 * 448, 6 * 448)), 'From the copy');
  const after = sim.st.mem.slice(); after.set(before.slice(5 * 448, 6 * 448), 5 * 448);
  assert.deepEqual(after, before);
  g.destroy();
});

test('a dump cut short gives nothing; a damaged one neither', async () => {
  for (const break_ of [(m) => m.slice(0, 70), (m) => { const x = Uint8Array.from(m[4]); x[20] ^= 1; return [...m.slice(0, 4), x, ...m.slice(5)]; }]) {
    const { g, api, def, errors, sim } = await connect('roland-d550');
    const panel = sim.panel;
    sim.panel = (what) => { const r = panel(what); sim.st.dump = break_(sim.st.dump); return r; };
    await def._test.readAction(api);
    assert.equal(copyOf(g), null);
    assert.equal(errors.length, 1);
    assert.match(String(errors[0].message), /Nothing was kept/);
    g.destroy();
  }
});

test('one way: DT1s in, DT1s out', async () => {
  const { g, api, def, errors, sim } = await connect('roland-d550');
  const panel = sim.panel;
  sim.panel = (what) => panel(what, true);
  await def._test.readAction(api);
  assert.deepEqual(errors, []);
  assert.equal(copyOf(g).mem.length, MEMORY_SIZE);
  assert.deepEqual(copyOf(g).mem, sim.st.mem);
  g.destroy();
});

test('D-05: banks by bank select, preset names, no store command', async () => {
  const { g, obj, api, errors } = await connect('roland-d05');
  assert.deepEqual(errors, []);
  const banks = obj.slots.banks(g.ctx);
  assert.deepEqual([banks.length, banks[0][1], banks[13][1]], [14, 'User 1', 'Preset 6']);
  assert.deepEqual([obj.slots.names(8)[0], obj.slots.names(8)[63], obj.slots.names(0)], ['Fantasia', 'PCM E-Piano', null]);
  assert.equal(obj.slots.slotLabel(13, 63), 'P6-88');
  const ch5 = { ...g.ctx, channel: 4, deviceId: 0 };
  assert.ok(obj.sendAll.build(d05._test.init(), ch5).every((m) => m[2] === 4), 'the channel is the device ID');
  assert.equal(d05.requests[0].bytes(ch5)[2], 4);
  assert.deepEqual(obj.slots.recall(9, 5, { channel: 2 }), [[0xb2, 0, 87], [0xb2, 32, 9], [0xc2, 5]]);
  assert.deepEqual([0, 7, 8, 13].map((b) => obj.slots.writable(b)), [false, false, false, false]);
  const names = [];
  await obj.slots.scanBank(api, 3, (i, n) => { names[i] = n; });
  assert.deepEqual([names.length, names[0]], [64, 'Demo Fifths']);
  g.destroy();
});

test('D-05: one user bank read, changed in the copy and sent; the other banks untouched', async () => {
  const { g, obj, api, errors, saved, sim, def } = await connect('roland-d05');
  await assert.rejects(def._test.sendAction(api), /Read user bank first/);
  const before = sim.st.mem.slice();
  const bank = (m, b) => m.slice(b * MEMORY_SIZE, (b + 1) * MEMORY_SIZE);
  await def._test.readAction(api);
  assert.deepEqual(errors, []);
  assert.deepEqual([copyOf(g).bank, saved[0].name], [3, 'D-05 User 4']);
  assert.deepEqual(copyOf(g).mem, bank(before, 3));
  assert.match(obj.slots.banks(g.ctx)[14][1], /^Copy of U4/);
  const d = def._test.init(); obj.setName(d, 'Mine');
  assert.deepEqual(obj.slots.store(14, 10, g.ctx, d), []);
  assert.equal(obj.name(await obj.slots.fetch(api, 14, 10)), 'Mine');
  assert.deepEqual(sim.st.mem, before);
  await def._test.sendAction(api);
  assert.deepEqual(errors, []);
  assert.equal(obj.name(bank(sim.st.mem, 3).slice(10 * 448, 11 * 448)), 'Mine');
  for (let b = 0; b < 14; b++) if (b !== 3) assert.deepEqual(bank(sim.st.mem, b), bank(before, b), `bank ${b}`);
  // the same copy into another user bank
  api.form = async () => ({ way: 'both', bank: '6' });
  await def._test.sendAction(api);
  assert.deepEqual(bank(sim.st.mem, 6), copyOf(g).mem);
  g.destroy();
});

test('files: a bank gives 64 patches; a patch goes out and comes back; other models\' bytes are cleared', () => {
  for (const def of Object.values(ALL)) {
    const obj = patchOf(def);
    const d = def._test.init();
    for (const p of def._test.params) writeParam(d, p, p.max);
    obj.setName(d, 'Everything at max');
    assert.deepEqual(obj.fromSyx(splitSysex(Uint8Array.from(obj.toSyx(d, ctx)))), d);
    const odd = Uint8Array.from(d); odd[0x1ab] = 5; odd[0x07] = 127;
    const back = obj.fromSyx(splitSysex(Uint8Array.from(obj.sendAll.build(odd, ctx).flat())));
    assert.deepEqual([back[0x1ab], back[7]], [0, 99]);
    const mem = def.simulate().st.mem.slice(0, MEMORY_SIZE);
    const items = def.libraryItems(splitSysex(memoryFile(0, mem)));
    assert.equal(items.filter((x) => x.object === 'patch').length, 64);
    assert.ok(items.some((x) => x.key === 'reverb'));
    assert.ok(def.describe(Uint8Array.from([0xf0, 0x41, 0, 0x14, 0x43, 0xf7])).endsWith('ACK'));
  }
  assert.equal(d50._test.clean(d550._test.init().fill(1, 0x1a8, 0x1ab))[0x1a8], 0);
});

test('a D-50 file is read as a D-50, a VC-1 patch as the VC-1\'s', async () => {
  const { importFiles } = await import('../js/core/mainlib/importers.js');
  const vc1 = (await import('../js/devices/defs/roland-vsynthxt-vc1.js')).default;
  const d = d50._test.init();
  const of = async (bytes) => (await importFiles([{ name: 'x.syx', bytes: Uint8Array.from(bytes) }])).patches[0].device.id;
  assert.equal(await of(patchOf(d50).toSyx(d, ctx)), 'roland-d50');
  const v = Uint8Array.from(d); v[0x07] = 120;
  assert.equal(await of(vc1.objects[0].toSyx(v, ctx)), 'roland-vsynth-xt-vc1');
});

test('translators: own data comes back exactly, the shared model stays stable, each name box sends its characters', () => {
  for (const def of Object.values(ALL)) {
    const obj = patchOf(def);
    const d = def.simulate().st.mem.slice(2 * 448, 3 * 448);
    const c = obj.toCommon(d);
    assert.equal(c.extra.family, 'roland-d50');
    assert.equal(c.osc[0].wave, 'saw');
    assert.equal(c.voice.mode, 'mono');
    const r = obj.fromCommon({ ...c, name: 'Copied' }, obj.init()).data;
    const again = obj.toCommon(r);
    assert.deepEqual([again.osc[0].wave, again.filter.cutoff, again.voice.mode, again.amp.env.attack], [c.osc[0].wave, c.filter.cutoff, 'mono', c.amp.env.attack]);
    for (const p of def._test.params) { const v = readParam(r, p); assert.ok(v >= p.min && v <= p.max, p.key); }
    const before = Uint8Array.from(d);
    const f = obj.nameField[1];
    f.set(d, 'Lead');
    const m = f.send(d, ctx, before);
    assert.deepEqual(parseDt1(Uint8Array.from(m[0]), [0x14], 3).addr, [0, 1, 0]);
  }
});

test('a D-50 patch goes into a D-550 or D-05 byte for byte; back, only the three switches are lost', () => {
  const full = d50._test.init();
  for (const p of d50._test.params) writeParam(full, p, p.max);
  for (const other of [d550, d05]) {
    assert.deepEqual(other._test.clean(full), full);
    const stray = Uint8Array.from(full); stray.fill(0x40, 0x1a8, 0x1ab); // a D-50 keeps what was sent to the bytes it does not use
    assert.deepEqual(other._test.clean(stray), full, 'not taken for switches that are on');
    assert.deepEqual(d50._test.clean(stray), full);
    const theirs = other._test.init();
    for (const p of other._test.params) writeParam(theirs, p, p.max);
    const lost = [...d50._test.clean(theirs)].flatMap((v, i) => (v === theirs[i] ? [] : [i]));
    assert.deepEqual(lost, [0x1a8, 0x1a9, 0x1aa]);
  }
});

test('a D-550 or D-05 patch from the Head Library: exact in a D-50, with one line about the switches that are on', async () => {
  const { patchFromObject, objectFromPatch } = await import('../js/devices/patches.js');
  const load = (def, d, into) => {
    const id = Object.keys(ALL).find((k) => ALL[k] === def), to = Object.keys(ALL).find((k) => ALL[k] === into);
    const patch = JSON.parse(JSON.stringify(patchFromObject({ id, maker: 'Roland', model: id }, def, patchOf(def), d)));
    return objectFromPatch({ id: to, maker: 'Roland', model: to }, into, patchOf(into), patch);
  };
  for (const other of [d550, d05]) {
    const d = other._test.init();
    writeParam(d, other._test.pOf('pt', 'Total Volume'), 61);
    patchOf(other).setName(d, ' Two Spaces');
    assert.deepEqual(load(other, d, d50).report.dropped, []);
    d[0x1a8] = 1; d[0x1aa] = 1;
    const r = load(other, d, d50);
    assert.deepEqual(r.data, d50._test.clean(d));
    assert.deepEqual([r.mode, r.report.dropped], ['translate', ['Not in a D-50 patch: chase, separate switch']]);
    assert.deepEqual([load(d50, r.data, other).mode, load(d50, r.data, other).data], ['native', r.data]);
  }
  assert.deepEqual([load(d550, d550._test.init(), d05).mode, load(d05, d05._test.init(), d550).mode], ['native', 'native']);
});

const { TYPE_BYTES, DELAY_STEPS, GAIN_STEPS, startType, readReverb, readDelay, writeDelay, setGain, setPosition, gain, typeOf, typeName, growing } = await import('../js/devices/defs/roland-d50-reverb.js');
const revObj = (def) => def.objects[1];
const byKey = (def, k) => revObj(def).params.find((p) => p.key === k);
/** A delay type of our own: two lines of 300 and 200 ms. */
function delayType() {
  const x = new Uint8Array(TYPE_BYTES);
  for (const s of [4, 58, 63, 122]) setGain(x, s, 2048);
  setPosition(x, 3, 16254); setPosition(x, 21, 16254 - 6400); setPosition(x, 2, 9600); setPosition(x, 55, 9600);
  for (const [s, n] of [[56, 9], [57, 5], [58, 3], [59, 7], [61, 1], [65, 3], [66, 5], [68, 7], [72, 2], [74, 4], [75, 9], [78, 11], [81, 6], [82, 1], [84, 8], [89, 10], [96, 12], [119, 11]]) setPosition(x, s, 16254 - 6400 - n);
  setGain(x, 5, 1000); setGain(x, 25, 800);
  return x;
}

test('reverb types: each word is a setting of its own; numbers go in and come back', () => {
  assert.equal(DELAY_STEPS.length + GAIN_STEPS.length, TYPE_BYTES / 2);
  for (const def of Object.values(ALL)) {
    const expert = revObj(def).params.filter((p) => p.section === 'expert');
    assert.equal(expert.length, 94);
    const used = new Set();
    for (const p of expert) {
      for (const v of [p.min, p.max, 1, 77]) {
        const x = startType(), y = Uint8Array.from(x);
        writeParam(y, p, v);
        assert.equal(readParam(y, p), v, p.key);
        y.forEach((b, i) => { if (b !== x[i]) used.add(`${p.key}:${i >> 1}`); });
      }
    }
    assert.deepEqual([used.size, new Set([...used].map((u) => u.split(':')[1])).size], [94, 94]);
  }
});

test('reverb types: every control keeps a reverb a reverb and a delay a delay, and the loops below 1', () => {
  const shown = (x) => revObj(d50).params.filter((p) => p.section === 'main' && !p.dynamic(x).hidden).map((p) => p.key);
  assert.deepEqual(shown(startType()), ['rvDecay', 'rvHigh', 'rvPre', 'rvEarly', 'rvDiff']);
  assert.deepEqual(shown(delayType()), ['dlTime1', 'dlGain1', 'dlTime2', 'dlGain2']);
  assert.deepEqual(shown(new Uint8Array(TYPE_BYTES)), []);
  const far = (p, x) => [p.min, p.dynamic(x).max ?? p.max, Math.round((p.min + p.max) / 3)];
  for (const [start, read] of [[startType, readReverb], [delayType, readDelay]]) {
    for (const k of shown(start())) {
      const p = byKey(d50, k);
      for (const v of far(p, start())) {
        const x = start();
        writeParam(x, p, v);
        assert.ok(read(x), `${k} ${v}`);
        assert.equal(readParam(x, p), Math.min(v, p.dynamic(start()).max ?? v), k);
        for (const s of [94, 87, 82, 79, 72, 70, ...(read === readDelay ? [5, 25] : [])]) assert.ok(Math.abs(gain(x, s)) < 2048, `${k} ${v}`);
      }
    }
  }
  const d = delayType();
  writeDelay(d, { time1: 16000 });
  assert.ok(readDelay(d).time1 + readDelay(d).time2 < 16254 - 12, 'the lines never share memory');
  assert.equal(typeName(delayType()), 'Delay 300 / 200 ms');
});

test('reverb types: edited in the copy of the memory, copied to another place, sent; nothing else changes', async () => {
  for (const id of Object.keys(ALL)) {
    const { g, api, def, errors, sim } = await connect(id);
    const obj = revObj(def);
    await assert.rejects(obj.slots.fetch(api, 0, 0), /press Read/);
    assert.throws(() => obj.slots.store(0, 0, g.ctx, startType()), /press Read/);
    const before = sim.st.mem.slice();
    await def._test.readAction(api);
    const mem = copyOf(g).mem.slice();
    assert.match(g.slotNames.reverb.get('0:0'), /^Reverb/);
    const x = await obj.slots.fetch(api, 0, 2);
    writeParam(x, byKey(def, 'rvDecay'), 300);
    assert.deepEqual(copyOf(g).mem, mem, 'an edit alone changes nothing');
    assert.deepEqual(obj.slots.store(0, 9, g.ctx, x), []);
    assert.deepEqual(await obj.slots.fetch(api, 0, 9), x);
    assert.deepEqual(sim.st.mem, before);
    const at = 0x7000 + 9 * 376;
    const same = copyOf(g).mem.slice(); same.set(mem.slice(at, at + 376), at);
    assert.deepEqual(same, mem);
    await def._test.sendAction(api);
    assert.deepEqual(errors, []);
    const base = id === 'roland-d05' ? 3 * MEMORY_SIZE : 0;
    assert.deepEqual(typeOf(sim.st.mem.slice(base, base + MEMORY_SIZE), 9), x);
    const after = sim.st.mem.slice(); after.set(before.slice(base + at, base + at + 376), base + at);
    assert.deepEqual(after, before);
    // one type as a file, and out of a whole memory
    assert.deepEqual(obj.fromSyx(splitSysex(Uint8Array.from(obj.toSyx(x, g.ctx)))), x);
    assert.deepEqual(obj.fromSyx(splitSysex(memoryFile(0, mem))), typeOf(mem, 0));
    assert.equal(obj.fromSyx(splitSysex(Uint8Array.from(patchOf(def).toSyx(def._test.init(), ctx)))), null);
    g.destroy();
  }
});

test('reverb types: every place of a control is what is stored, and a typed time finds it', () => {
  for (const k of ['rvDecay', 'rvHigh', 'rvEarly', 'rvDiff']) {
    const p = byKey(d50, k), max = p.dynamic(startType()).max ?? p.max;
    for (let v = p.min; v <= max; v += 3) { const x = startType(); writeParam(x, p, v); assert.equal(readParam(x, p), v, k); }
  }
  const decay = byKey(d50, 'rvDecay').dynamic(startType());
  assert.equal(decay.format(decay.parse('1.23 s')), '1.23 s');
  assert.equal(decay.parse('long'), null);
});

test('reverb types: a loop that grows is said on the page, at Store and at Send', async () => {
  const obj = revObj(d50), warn = (x) => { const w = obj.warning({ data: { reverb: x } }); return w && (w.textContent ?? String(w)); };
  assert.equal(growing(startType()), null);
  assert.equal(warn(startType()), null);
  assert.equal(growing(delayType()), null);
  assert.match(warn(new Uint8Array(TYPE_BYTES)), /raw values/);
  for (const [s, v, what] of [[87, -2048, 'comb 2 (step 87)'], [94, 2048, 'comb 1 (step 94)'], [84, 2048, 'comb 2 (step 87)'], [7, -2048, 'an allpass (step 7)']]) {
    const x = startType(); setGain(x, s, v);
    if (s === 84) setGain(x, 87, -2000);
    assert.equal(growing(x), what, `step ${s}`);
    assert.match(warn(x), /never dies away/);
    assert.equal(byKey(d50, 'g87').dynamic(x).label, 'Comb 2 feedback (87)', 'the field to lower keeps its name');
    assert.match(obj.slots.storeQuestion(0, 3, ctx, x), /howls/);
  }
  const d = delayType(); setGain(d, 5, 2048); assert.equal(growing(d), null); setGain(d, 25, 2048); assert.equal(growing(d), 'the delay (steps 5 and 25)');
  const { g, api, def } = await connect('roland-d50');
  await def._test.readAction(api);
  const asked = [];
  api.form = async (...a) => { asked.push(a[3]); return null; };
  await def._test.sendAction(api);
  const x = startType(); setGain(x, 87, -2048);
  obj.slots.store(0, 3, g.ctx, x);
  await def._test.sendAction(api);
  assert.deepEqual(asked.map((t) => /^Reverb type 20 never dies away/.test(t)), [false, true]);
  g.destroy();
});
