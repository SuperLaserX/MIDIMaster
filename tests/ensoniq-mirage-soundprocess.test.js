// Ensoniq Mirage with SoundProcess (js/devices/defs/ensoniq-mirage-soundprocess.js): its messages and what it never makes, the
// pages over the demo unit (patches, programs, configuration, waves, loops, the disk function, wave and wavesample data), the
// hooks of a dump sent back, translators. The checks against SoundProcess itself: ensoniq-mirage-soundprocess-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer, byText, openDialog } from './helpers/fakedom.js';

const restore = installFakeDom();
test.after(() => restore());
const S = await import('../js/devices/defs/ensoniq-mirage-soundprocess.js');
const P = await import('../js/devices/defs/ensoniq-mirage-soundprocess-samples.js');
const { wavetableHook, fitTable } = await import('../js/core/wavetable/hook.js');
const E = await import('../js/core/sample/edit.js');
const { splitSysex } = await import('../js/core/midi/describe.js');
const { h } = await import('../js/core/ui/dom.js');

const def = S.default, { M } = S, [patch, program, setup, wave, loop, disk] = def.objects;
const HEAD = [0xf0, 0, 0, 0x23, 1];
const raw = (...b) => [...HEAD, ...b, 0xf7]; // a message the editor has no maker for
const throws = (f) => { try { f(); return false; } catch { return true; } };
const rejects = async (f) => { try { await f(); return null; } catch (err) { return err.message || 'error'; } };
const sims = []; // every demo unit of this file: none may have seen a message of the never-send list
/** The page API over the demo unit. */
function bench() {
  const sim = S.simulate(), ctx = { channel: 0, data: {} }, sent = [];
  sims.push(sim);
  const talk = (msgs) => msgs.flatMap((m) => { sent.push([...m]); return sim.handle([...m]); });
  const api = { ctx, data: null, send: (msgs) => { talk(msgs); }, request: async (b, match, decode) => decode(talk([b]).find(match)), confirm: async () => true, toast: () => {} };
  return { sim, ctx, sent, talk, api };
}
/** The device the data pages work with, over the demo unit. answer(bytes) -> a reply instead of the demo unit's; fail(bytes) -> no reply. */
function device({ demo = false, answerWith = null, fail = null } = {}) {
  const b = bench(), filed = [], errors = [];
  const reply = (x) => { const a = answerWith?.(x); if (!a) return b.talk([x]); b.sent.push([...x]); return a; };
  const g = {
    demo, connected: true, entry: { id: 'ensoniq-mirage-soundprocess', model: 'Mirage (SoundProcess)' }, def, objectData: {}, get ctx() { return b.ctx; },
    setObjectData(k, d) { this.objectData[k] = d; }, can: () => true, cannot: () => null, setBusy: () => {}, error: (err) => errors.push(err.message),
    host: { library: { put: async (e) => { filed.push(e); return filed.length; } } },
    client: {
      send: async (bytes) => { reply(Array.from(bytes)); return { sent: true }; },
      request: async (bytes, { match }) => {
        const x = Array.from(bytes);
        if (fail?.(x)) { b.sent.push(x); throw new Error('No reply from the Mirage'); }
        const hit = reply(x).find((q) => match(null, q));
        if (!hit) throw new Error('No reply from the Mirage');
        return { raw: Uint8Array.from(hit) };
      },
    },
  };
  return { ...b, g, filed, errors };
}
const codes = (sent) => sent.map((x) => x[5]);

test('SoundProcess: messages', () => {
  assert.deepEqual(M.computer(), [...HEAD, 2, 0xf7]);
  assert.deepEqual(M.param(33, 0x1d), [...HEAD, 0x43, 33, 0x0d, 0x01, 0xf7], 'each byte as two, low half first');
  assert.deepEqual(M.read(S.PATCH, 48), [...HEAD, 4, 48, 0xf7]);
  const w = M.write(S.PATCH, 3, S.initPatch());
  assert.equal(w.length, 8 + 140); assert.deepEqual([...S.dataOf(w)], [...S.initPatch()]);
  assert.ok(def.recognise(w)); assert.ok(!def.recognise([0xf0, 0x0f, 0x7f, 2, 0xf7]), 'the header of the printed manual is not this program\'s');
  assert.equal(def.describe(w), 'SoundProcess patch 3 "INIT"');
  assert.equal(def.describe([...HEAD, 0, 5, 0xf7]), 'SoundProcess status: value too high');
  assert.equal(def.describe(M.read(S.PROGRAM, 7)), 'SoundProcess request: program 7');
  assert.ok(def.isRequest(M.read(S.PATCH, 1)) && !def.isRequest(w));
  assert.equal(def.identity, false); assert.equal(def.deviceId, false); assert.equal(def.sds, false);
  assert.equal(M.sampleData(3, new Uint8Array(4096)).length, 8 + 8192); assert.equal(M.sampleData(12, new Uint8Array(8192)).length, 8 + 16384);
  assert.equal(M.waveData(17, new Uint8Array(256)).length, 520);
  assert.deepEqual([S.sampleSize(1), S.sampleSize(8), S.sampleSize(9), S.sampleSize(16)], [4096, 4096, 8192, 8192]);
});

test('SoundProcess: what the editor never makes, and never lets through', () => {
  // no maker for the disk function command, the loop block, [12] and [17]
  for (const f of [() => M.param(12, 1), () => M.param(17, 1), () => M.read(S.PARAM, 12), () => M.read(S.PARAM, 17), () => M.write(S.LOOP, 1, [0, 1, 2, 3]), () => M.write(0x11, 1, [1]), () => M.read(0x11, 0), () => M.read(0x0f, 1),
    () => M.loadBank(0), () => M.loadBank(4), () => M.saveBank(0), () => M.saveBank(4), () => M.param(100, 1), () => M.param(1.5, 1), () => M.param(49, 256), () => M.param(49, -1), () => M.param(49, 1.5)]) assert.ok(throws(f), String(f));
  for (const x of [raw(0x11, 1), raw(0x11), raw(0x47, 3, 0, 0, 1, 0, 2, 0), raw(0x43, 12, 1, 0), raw(0x43, 17, 1, 0), raw(3, 12), raw(3, 17)]) { assert.ok(S.never(x), x.join(' ')); assert.ok(def.neverSend(x)); assert.ok(def.skipOnSend(x, {})); }
  // a block in its one size, for a block the editor writes
  for (const f of [() => M.write(S.PATCH, 1, S.initPatch().slice(0, 69)), () => M.write(S.PATCH, 1, new Uint8Array(71)), () => M.write(S.CONFIG, 0, new Uint8Array(22)), () => M.write(S.PROGRAM, 1, new Uint8Array(13)), () => M.write(S.WAVE, 17, new Uint8Array(11)),
    () => M.write(S.TUNING, 0, new Uint8Array(264)), () => M.write(S.ENV_TABLE, 0, new Uint8Array(128)), () => M.write(S.SAMPLE_DATA, 1, new Uint8Array(4096)), () => M.write(S.WAVE_DATA, 17, new Uint8Array(256)), () => M.write(S.PATCH, 1, Array.from({ length: 70 }, () => 256))]) assert.ok(throws(f), String(f));
  const whole = M.write(S.PATCH, 1, S.initPatch());
  assert.equal(S.never(whole), null);
  for (const x of [[...whole.slice(0, 100), 0xf7], [...whole.slice(0, -1), 0, 0xf7], [...whole.slice(0, 9), 16, ...whole.slice(10)], [...M.param(49, 50).slice(0, -1), 0, 0xf7], [...HEAD, 0x43, 49, 0xf7], [...M.computer().slice(0, -1), 0, 0xf7], [...M.read(S.PATCH, 1).slice(0, -1), 0, 0xf7], [...HEAD, 4, 0xf7]]) assert.match(S.never(x), /another length/, x.slice(5, 8).join(' '));
  for (const x of [M.computer(), M.panel(), M.calculate(), M.loadBank(1), M.saveBank(3), M.read(S.PATCH, 5), M.read(S.PARAM, 59), M.read(S.SAMPLE_DATA, 16), M.read(S.LFO_TABLE, 0), M.param(49, 50), M.write(S.CONFIG, 0, S.initSetup()), M.write(S.PROGRAM, 3, S.initProgram()), M.write(S.WAVE, 20, S.initWave())]) assert.equal(S.never(x), null, x.slice(5, 7).join(' '));
  // the numbers that select: SoundProcess keeps one it refuses, so none goes outside its range
  for (const [p, lo, hi] of [[13, 1, 3], [14, 1, 6], [16, 1, 72], [18, 17, 72], [55, 1, 16], [60, 1, 2]]) {
    assert.ok(throws(() => M.param(p, lo - 1)) && throws(() => M.param(p, hi + 1)) && !throws(() => M.param(p, lo)) && !throws(() => M.param(p, hi)), `[${p}]`);
    assert.match(S.never(raw(0x43, p, (hi + 1) & 15, (hi + 1) >> 4)), /does not have/); assert.match(S.never(raw(0x43, p, (lo - 1) & 15, (lo - 1) >> 4)), /does not have/); assert.equal(S.never(M.param(p, hi)), null);
  }
  // wavesample and wave data: whole, for a number the Mirage has, and only from their pages
  const s = M.sampleData(9, new Uint8Array(8192).fill(7)), wv = M.waveData(72, new Uint8Array(256).fill(9));
  for (const f of [() => M.sampleData(0, new Uint8Array(4096)), () => M.sampleData(17, new Uint8Array(8192)), () => M.sampleData(1, new Uint8Array(4095)), () => M.sampleData(1, new Uint8Array(8192)), () => M.sampleData(9, new Uint8Array(4096)), () => M.sampleData(2.5, new Uint8Array(4096)),
    () => M.sampleData(1, null), () => M.sampleData(1, Array.from({ length: 4096 }, () => 300)), () => M.waveData(16, new Uint8Array(256)), () => M.waveData(73, new Uint8Array(256)), () => M.waveData(20, new Uint8Array(255)), () => M.waveData(20, new Uint8Array(512))]) assert.ok(throws(f), String(f));
  assert.equal(S.never(s), null); assert.equal(S.never(wv), null);
  for (const x of [[...s.slice(0, -3), 0xf7], [...s.slice(0, -1), 1, 2, 0xf7], [...s.slice(0, 6), 0, ...s.slice(7)], [...s.slice(0, 6), 3, ...s.slice(7)], raw(0x49, 1), [...wv.slice(0, 400), 0xf7], [...wv.slice(0, 6), 16, ...wv.slice(7)], [...wv.slice(0, 6), 73, ...wv.slice(7)], [...wv.slice(0, 9), 0x10, ...wv.slice(10)]]) assert.match(S.never(x), /another form/);
  for (const [x, where] of [[s, /Wavesamples page/], [wv, /Wave data page/], [M.loadBank(2), /Setup page/], [M.saveBank(1), /Setup page/], [M.param(13, 2), /Disk page/], [M.param(14, 3), /Disk page/], [M.param(15, 200), /Disk page/], [M.param(16, 9), /Disk page/]]) {
    assert.match(S.ownPlace(x), where); assert.match(def.skipOnSend(x, {}), where); assert.match(def.neverSend(x), where);
  }
  assert.equal(S.ownPlace(M.param(49, 50)), null); assert.equal(def.skipOnSend(M.write(S.PATCH, 1, S.initPatch()), {}), null); assert.equal(def.neverSend(M.read(S.PATCH, 1)), null);
});

test('SoundProcess: every parameter has its place, its number and the limits of the OS', () => {
  for (const [obj, params] of [[patch, S.PATCH_PARAMS], [program, S.PROGRAM_PARAMS], [setup, S.SETUP_PARAMS], [wave, S.WAVE_PARAMS], [loop, S.LOOP_PARAMS], [disk, S.DISK_PARAMS]]) {
    const at = new Set(params.map((p) => p.offset));
    assert.equal(at.size, params.length, `${obj.key}: no place twice`);
    assert.equal(params.length, obj.key === 'patch' ? 62 : obj.size, `${obj.key}: every byte`);
    for (const p of params) { assert.match(p.label, /^\[\d\d\] /); assert.ok(p.min <= p.max && p.max <= 255); if (p.options) assert.ok(p.options.some(([v]) => v === p.min) && p.options.some(([v]) => v === p.max), p.label); }
    const d = obj.init(); for (const p of params) assert.ok(d[p.offset] >= p.min && d[p.offset] <= p.max, `${obj.key} ${p.label}: the start value`);
  }
  assert.equal(S.PATCH_PARAMS.find((p) => p.num === 70).format(0xd3), 'D3 (211)', 'as the two digits of the Mirage show it');
  assert.equal(S.PROGRAM_PARAMS[0].format(0x3c), '3C (60) C4');
  // the lists of the Loops page follow the wavesample and the other end of the loop
  const ctx = { data: {} }, [start, end, fine, at] = S.LOOP_PARAMS;
  assert.deepEqual(start.dynamic(Uint8Array.of(2, 9, 255, 0), ctx).options.map(([v]) => v), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 'the start up to the end page');
  assert.deepEqual(end.dynamic(Uint8Array.of(12, 15, 255, 0), ctx).options.map(([v]) => v), [12, 13, 14, 15], 'the end from the start page to the last page of wavesample 1');
  loop.slots.store(0, 11, ctx, S.initLoop()); assert.equal(end.dynamic(Uint8Array.of(30, 31, 255, 0), ctx).options.at(-1)[0], 31, 'wavesample 12 has 32 pages');
  assert.equal(fine.format(0xab), 'AB (171)'); assert.equal(at.readOnly, true);
  // the lists of the Disk page: the limits of the OS for each type; the destination is of the source's size
  const [type, bank, source, to] = S.DISK_PARAMS, opts = (p, d) => p.dynamic(Uint8Array.from(d), ctx).options.map(([v]) => v);
  assert.deepEqual(type.options.map(([v]) => v), [1, 2, 3]);
  assert.deepEqual([opts(bank, [1, 1, 1, 1]), opts(bank, [3, 1, 0, 1])], [[1, 2, 3], [1, 2, 3, 4, 5, 6]]);
  assert.deepEqual([opts(source, [1, 1, 1, 1]).length, opts(source, [2, 1, 1, 1]).length, opts(source, [3, 1, 0, 1]).length], [72, 48, 256]);
  assert.deepEqual([opts(to, [1, 1, 3, 1]), opts(to, [1, 1, 12, 9]), opts(to, [1, 1, 40, 17]).length, opts(to, [2, 1, 1, 1]).length, opts(to, [3, 1, 0, 1]).length], [[1, 2, 3, 4, 5, 6, 7, 8], [9, 10, 11, 12, 13, 14, 15, 16], 56, 48, 72]);
  const d = Uint8Array.of(1, 3, 40, 20); type.after(d, 3, ctx); assert.deepEqual([...d], [1, 1, 0, 1].map((v, i) => (i ? v : d[0])), 'a new type starts the other three again, as the OS does');
});

test('SoundProcess: pages over the demo unit', async () => {
  const b = bench();
  const d = await patch.slots.fetch(b.api, 0, 11);
  assert.equal(S.patchName(d), 'PATCH 12'); assert.deepEqual(b.sent.slice(0, 2), [M.computer(), M.read(S.PATCH, 12)], 'computer control first');
  const mine = S.setPatchName(S.initPatch(), 'Brass 1'); mine[48] = 40;
  b.talk(patch.slots.store(0, 20, b.ctx, mine)); assert.deepEqual([...b.sim.state.patches[20]], [...mine]);
  // a change on the page goes into the patch last read or stored
  mine[49] = 33; b.talk(patch.sendParam(S.PATCH_PARAMS.find((p) => p.num === 86), 33, mine, b.ctx)); assert.equal(b.sim.state.patches[20][49], 33);
  S.setPatchName(mine, 'New'); b.talk(patch.nameField.send(mine, b.ctx)); assert.equal(S.patchName(b.sim.state.patches[20]), 'New');
  assert.equal(patch.nameField.get(mine), 'New'); assert.equal(patch.nameField.length, 8);
  assert.deepEqual(patch.slots.recall(0, 4, b.ctx).at(-1), M.param(54, 5));
  // programs, configuration, waves
  const g = S.initProgram(); g[0] = 0x3c; g[1] = 21; b.talk(program.slots.store(0, 31, b.ctx, g)); assert.deepEqual([...await program.slots.fetch(b.api, 0, 31)], [...g]);
  assert.deepEqual(program.slots.recall(0, 31, { channel: 3, data: b.ctx.data }), [[0xc3, 31]]);
  const c = await setup.fetch(b.api); assert.equal(c.length, 23);
  c[21] = 1; b.talk(setup.sendParam(S.SETUP_PARAMS.find((p) => p.num === 52), 1, c)); assert.equal(b.sim.state.setup[21], 1);
  b.sim.handle([0xc5, 9]); assert.equal(b.sim.state.setup[5], 10, 'multi mode: a program change sets the program of its channel');
  const w = S.initWave(); w[3] = 20;
  assert.deepEqual(wave.slots.store(0, 0, b.ctx, w).map((m) => m[5]), [2, 0x48, 0x43, 0x12], 'the block, [18] again, Calculate');
  w[1] = 2; assert.deepEqual(wave.slots.store(0, 0, b.ctx, w).map((m) => m[5]), [2, 0x48], 'a wave with its own data is not calculated');
  w[1] = 4; assert.deepEqual(wave.slots.store(0, 0, b.ctx, w), [], 'the OS takes no wave of 2 or 4 pages');
  // outside computer control nothing is taken
  b.talk([M.panel()]); assert.deepEqual(b.talk([M.read(S.PATCH, 1)]), [[...HEAD, 0, 1, 0xf7]]);
});

test('SoundProcess: the Loops page sends a loop as its parameters, each start and end with its wavesample number', async () => {
  const b = bench();
  assert.deepEqual([...await loop.slots.fetch(b.api, 0, 10)].slice(0, 3), [0, 31, 255], 'wavesample 11: the whole of its 32 pages');
  assert.deepEqual(codes(b.sent), [2, 0x43, 7, 3], 'computer control, [55], the loop, [59]');
  const mine = Uint8Array.of(4, 9, 0x40, 0);
  const out = loop.slots.store(0, 2, b.ctx, mine);
  assert.deepEqual(out, [M.computer(), M.param(55, 3), M.param(56, 0), M.param(55, 3), M.param(57, 9), M.param(55, 3), M.param(56, 4), M.param(58, 0x40), M.read(S.PARAM, 59)]);
  assert.ok(!out.some((x) => x[5] === 0x47), 'never the block');
  const back = b.talk(out); assert.deepEqual(b.sim.state.loops[2], [4, 9, 0x40]); assert.ok(back.slice(0, -1).every((x) => x[5] === 0 && x[6] === 0), 'the OS takes each step');
  // the answer to [59] comes into the page; a loop block of this wavesample too
  const shown = loop.receive(back.at(-1), mine, b.ctx); assert.equal(shown[3], b.sim.state.samples[2][9 * 256 + 0x40], 'the sample at the loop end');
  assert.deepEqual([...loop.receive(raw(0x47, 3, 1, 0, 2, 0, 3, 0), mine, b.ctx)].slice(0, 3), [1, 2, 3]); assert.equal(loop.receive(raw(0x47, 4, 1, 0, 2, 0, 3, 0), mine, b.ctx), null, 'another wavesample\'s');
  // one control: [55] first; a new end asks for [59] again; [59] itself sends nothing
  mine[1] = 12; assert.deepEqual(loop.sendParam(S.LOOP_PARAMS[1], 12, mine, b.ctx), [M.computer(), M.param(55, 3), M.param(57, 12), M.read(S.PARAM, 59)]);
  mine[0] = 2; assert.deepEqual(loop.sendParam(S.LOOP_PARAMS[0], 2, mine, b.ctx), [M.computer(), M.param(55, 3), M.param(56, 2)]);
  assert.deepEqual(loop.sendParam(S.LOOP_PARAMS[3], 0, mine, b.ctx), []);
  // a loop that does not fit its wavesample is not sent
  assert.deepEqual(loop.slots.store(0, 2, b.ctx, Uint8Array.of(0, 16, 255, 0)), [], 'wavesample 3 has 16 pages'); assert.deepEqual(loop.slots.store(0, 2, b.ctx, Uint8Array.of(9, 4, 255, 0)), [], 'the start after the end');
  assert.ok(S.loopOk(16, [0, 31, 255]) && !S.loopOk(8, [0, 16, 0]) && !S.loopOk(17, [0, 1, 0]) && !S.loopOk(0, [0, 1, 0]));
  // loops in messages: the block the Mirage sends, or the parameters this editor sends
  assert.deepEqual(S.loopsOf([raw(0x47, 5, 1, 0, 2, 0, 3, 0)]).map((l) => [l.n, ...l.data.slice(0, 3)]), [[5, 1, 2, 3]]);
  assert.deepEqual(S.loopsOf(loop.toSyx(Uint8Array.of(4, 9, 0x40, 0), b.ctx)).map((l) => [l.n, ...l.data.slice(0, 3)]), [[3, 4, 9, 0x40]]);
  assert.deepEqual([...loop.fromSyx(loop.toSyx(Uint8Array.of(4, 9, 0x40, 0), b.ctx))].slice(0, 3), [4, 9, 0x40]);
  assert.equal(loop.mainlib, false); assert.equal(loop.sendAll, undefined);
  // the OS's own quirk in the demo unit: a 00 sample at the loop end loses the 15 samples after it
  const s = b.sim.state.samples[6].slice(); s[5 * 256 + 0x20] = 0; b.sim.state.samples[6] = s;
  b.talk(loop.slots.store(0, 6, b.ctx, Uint8Array.of(0, 5, 0x20, 0))); b.talk(loop.slots.store(0, 6, b.ctx, Uint8Array.of(0, 9, 0x20, 0)));
  assert.ok(Array.from(b.sim.state.samples[6].slice(5 * 256 + 0x21, 5 * 256 + 0x30)).every((v) => v === 0));
});

test('SoundProcess: the Disk page sets the four values and gives the panel back; the command is never sent', async () => {
  const b = bench(), toasts = [];
  b.api.toast = (t, kind) => toasts.push([t, kind]);
  assert.deepEqual(disk.actions.map((a) => a.label), ['Set on the Mirage', 'Front panel']); assert.equal(disk.notLive, true); assert.equal(disk.fetch, undefined); assert.equal(disk.sendAll, undefined);
  b.api.data = Uint8Array.of(3, 5, 0x20, 9); await disk.actions[0].run(b.api);
  assert.deepEqual(b.sent, [M.computer(), M.param(13, 3), M.param(14, 5), M.param(15, 0x20), M.param(16, 9), M.panel()]);
  assert.deepEqual(b.sim.state.disk.slice(1, 5), [3, 5, 0x20, 9]); assert.equal(b.sim.state.cc, false, 'the panel is the Mirage\'s again'); assert.match(toasts[0][0], /PARAM, then ENTER/);
  // a destination of another size than the source goes to the first of its own list
  b.sent.length = 0; b.api.data = Uint8Array.of(1, 2, 12, 3); await disk.actions[0].run(b.api); assert.deepEqual(b.sent[4], M.param(16, 9));
  // values that do not go with the type: nothing is sent (the OS would keep them)
  for (const bad of [[1, 5, 1, 1], [2, 1, 60, 1], [1, 1, 0, 1], [4, 1, 1, 1], [0, 1, 1, 1]]) { b.sent.length = 0; toasts.length = 0; b.api.data = Uint8Array.from(bad); await disk.actions[0].run(b.api); assert.deepEqual(b.sent, [], bad.join(' ')); assert.equal(toasts[0][1], 'warn'); }
  assert.ok(!b.sent.some((x) => x[5] === 0x11));
});

test('SoundProcess: wavesample data is read first, kept, written whole and read back', async () => {
  const d = device(), n = 5, before = d.sim.state.samples[n - 1].slice(), mine = Uint8Array.from({ length: 4096 }, (_, i) => 1 + ((i * 7) % 255));
  const old = await S.writeSample(d.g, n, mine, S.keeper(d.g, 'sample', n));
  assert.deepEqual(codes(d.sent), [2, 9, 2, 0x49, 2, 9], 'the Mirage\'s own data, the write, the read back');
  assert.deepEqual([...old], [...before]); assert.equal(d.filed.length, 1); assert.deepEqual([...d.filed[0].bytes], M.sampleData(n, before)); assert.match(d.filed[0].name, /Wavesample 5 before a send/);
  assert.deepEqual([...S.dataMemory(d.g).backup.get('sample5')], [...before]);
  assert.deepEqual([...await S.readSample(d.g, n)], [...mine]);
  // what was sent from here last is not filed again
  S.dataMemory(d.g).sent.set('sample5', mine); await S.writeSample(d.g, n, before, S.keeper(d.g, 'sample', n)); assert.equal(d.filed.length, 1);
  assert.deepEqual([...d.sim.state.samples[n - 1]], [...before], 'the backup back: as it was');
  // no read, or no place for the backup: nothing is written
  for (const [dev, keep] of [[device({ fail: (x) => x[5] === 9 }), null], [device(), async () => { throw new Error('no room'); }]]) {
    assert.ok(await rejects(() => S.writeSample(dev.g, 2, mine, keep ?? S.keeper(dev.g, 'sample', 2)))); assert.ok(!dev.sent.some((x) => x[5] === 0x49));
  }
  // another size, another number: an error before anything is sent
  for (const f of [() => S.writeSample(d.g, 9, mine), () => S.writeSample(d.g, 0, mine), () => S.writeSample(d.g, 17, mine), () => S.readSample(d.g, 0), () => S.readSample(d.g, 17), () => S.readWave(d.g, 16), () => S.readWave(d.g, 73)]) { d.sent.length = 0; assert.ok(await rejects(f)); assert.deepEqual(d.sent, []); }
  // the demo unit files nothing in the library
  const demo = device({ demo: true }); await S.writeSample(demo.g, 1, mine, S.keeper(demo.g, 'sample', 1)); assert.equal(demo.filed.length, 0); assert.ok(S.dataMemory(demo.g).backup.has('sample1'));
  // a refusal of the Mirage ends the write with its words
  const out = device({ answerWith: (x) => (x[5] === 0x49 ? [raw(0, 3)] : null) }); assert.match(await rejects(() => S.writeSample(out.g, 3, mine)), /number too high/);
});

test('SoundProcess: wave data through the shared wavetable tools; a refused write is sent again after Front panel', async () => {
  const hook = wavetableHook(def), d = device(), w = 30;
  assert.equal(hook.frameLength, 256); assert.equal(def.wavetables.slots.length, 56); assert.deepEqual([def.wavetables.slots[0].id, def.wavetables.slots.at(-1).id], [17, 72]);
  d.g.objectData.wave = await wave.slots.fetch(d.api, 0, w - 17); // the Waves page shows this wave
  const before = d.sim.state.waveData[w - 17].slice();
  const table = fitTable({ name: 'T', frameLength: 256, frames: [Float32Array.from({ length: 256 }, (_, i) => Math.sin((2 * Math.PI * 3 * i) / 256) * 0.9)] }, hook).table, mine = hook.toDevice(table);
  assert.equal(mine.length, 256); assert.ok(mine.every((v) => v >= 1 && v <= 255), 'no 00: it would stop the oscillator');
  d.sent.length = 0; await hook.send(d.g, table, w);
  assert.deepEqual(codes(d.sent), [2, 0x0a, 2, 0x4a, 2, 0x0a, 0x43, 3, 0x43], 'the Mirage\'s own wave, the write, the read back, the wave\'s type');
  assert.deepEqual([...d.sim.state.waveData[w - 17]], [...mine]); assert.equal(d.filed.length, 1); assert.deepEqual([...d.filed[0].bytes], M.waveData(w, before));
  assert.equal(d.sim.state.waves[w - 17][1], 2, 'own data now: the harmonics no longer replace it'); assert.equal(d.g.objectData.wave[1], 2, 'the Waves page shows it');
  assert.deepEqual(d.talk([M.computer(), M.param(18, w), M.calculate()]).at(-1), raw(0, 16), 'Calculate leaves it alone');
  const got = await hook.read(d.g, w); assert.deepEqual([...hook.toDevice(got)], [...mine]);
  // files: its own .syx, one wave a message
  const file = def.wavetables.files[0], bytes = file.write(table, { slot: w }); assert.deepEqual([...bytes], M.waveData(w, mine));
  assert.deepEqual([...hook.toDevice(file.read(bytes.buffer)[0])], [...mine]); assert.ok(throws(() => file.read(Uint8Array.from(M.computer()).buffer)));
  assert.deepEqual(S.wavesOf(splitSysex(Uint8Array.from([...M.waveData(20, mine), ...raw(0x4a, 21, 1, 2), ...M.sampleData(2, new Uint8Array(4096))]))).map((x) => x.n), [20], 'only whole waves');
  assert.deepEqual(S.samplesOf(splitSysex(Uint8Array.from([...M.waveData(20, mine), ...M.sampleData(2, new Uint8Array(4096)), ...raw(0x49, 3, 1, 2)]))).map((x) => x.n), [2]);
  // refused with 07 (no room in the OS's buffer): Front panel, computer control, the wave again; four times at most
  for (const [refusals, ends] of [[1, null], [3, null], [4, /no time to take it whole/]]) {
    let left = refusals; const r = device({ answerWith: (x) => (x[5] === 0x4a && left-- > 0 ? [raw(0, 7)] : null) }), err = await rejects(() => S.writeWave(r.g, 40, mine, null));
    const at = codes(r.sent).indexOf(0x4a);
    if (ends) { assert.match(err, ends); assert.notDeepEqual([...r.sim.state.waveData[40 - 17]], [...mine]); } else { assert.equal(err, null); assert.deepEqual([...r.sim.state.waveData[40 - 17]], [...mine]); }
    assert.deepEqual(codes(r.sent).slice(at, at + 4), [0x4a, 1, 2, ends ? 0x4a : 0x4a], `${refusals} refusals`);
    assert.equal(r.sent.filter((x) => x[5] === 0x4a).length, Math.min(4, refusals + 1));
  }
  // no answer at all: Front panel, so that the Mirage hears again
  const dead = device({ fail: (x) => x[5] === 0x4a }); assert.match(await rejects(() => S.writeWave(dead.g, 40, mine, null)), /no answer after the data/); assert.equal(dead.sent.at(-1)[5], 1);
});

test('SoundProcess: a sound becomes a wavesample at the rate the oscillator plays it', async () => {
  assert.deepEqual([S.sampleRate(1, 3), S.sampleRate(9, 3), S.sampleRate(1, 4), S.sampleRate(16, 2)], [4186, 2093, 8372, 1047], 'C4 plays one page in a sixteenth (1-8) or an eighth (9-16) of its period');
  const tone = (rate, n, f = 200) => Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / rate));
  // at the wavesample's own rate: sample for sample; the rest 00 (the Mirage stops there) or 80 (silence)
  const a = await S.soundToSample({ rate: 4186, channels: [tone(4186, 1000)] }, 1, { octave: 3, fill: 0 }, E.resample);
  assert.equal(a.bytes.length, 4096); assert.equal(a.rate, 4186); assert.ok(a.bytes.slice(0, 1000).every((v) => v >= 1)); assert.ok(a.bytes.slice(1000).every((v) => v === 0)); assert.match(a.notes.join(' '), /3096 samples after the end are 00/);
  const b = await S.soundToSample({ rate: 4186, channels: [tone(4186, 1000)] }, 1, { octave: 3, fill: 128 }, E.resample); assert.ok(b.bytes.slice(1000).every((v) => v === 0x80));
  // another rate: resampled; two channels: made mono; too long: cut; over full scale: clipped to 01 / FF, never 00
  const c = await S.soundToSample({ rate: 44100, channels: [tone(44100, 44100), tone(44100, 44100)] }, 12, { octave: 3, fill: 0 }, E.resample);
  assert.equal(c.bytes.length, 8192); assert.equal(c.rate, 2093); assert.match(c.notes.join('; '), /made mono; resampled from 44100 Hz to 2093 Hz/); assert.ok(Math.abs(c.bytes.findIndex((v) => v === 0) - 2093) < 4, 'one second is 2093 samples');
  const long = await S.soundToSample({ rate: 4186, channels: [Float32Array.from({ length: 5000 }, (_, i) => (i % 2 ? 2 : -2))] }, 2, { octave: 3 }, E.resample);
  assert.match(long.notes.join('; '), /clipped/); assert.match(long.notes.join('; '), /cut to 4096 samples/); assert.deepEqual([...new Set(long.bytes)].sort((x, y) => x - y), [1, 255]);
  assert.ok(await rejects(() => S.soundToSample({ rate: 44100, channels: [tone(44100, 100)] }, 1, { octave: 3 }, null)), 'no resampler: no guess');
  // back to a sound: the same bytes
  const snd = S.bytesToSound(a.bytes, 4186); assert.equal(snd.rate, 4186); assert.equal(snd.channels[0].length, 4096);
  assert.deepEqual([...(await S.soundToSample(snd, 1, { octave: 3 }, E.resample)).bytes.slice(0, 1000)], [...a.bytes.slice(0, 1000)]);
});

test('SoundProcess: the Wavesamples page reads, shows, asks, sends and puts the backup back', async () => {
  const d = device(), root = h('div'), St = P.stateOf(d.g);
  const page = P.wavesamplesPage(root, d.g), button = (label) => byText(root, 'button', label);
  assert.equal(P.stateOf(d.g), St, 'kept while the device is open'); assert.deepEqual([St.n, St.octave, St.fill], [1, 3, 0]);
  assert.ok(button('Send to device').disabled && button('Save...').disabled && button('Put the backup back').disabled, 'nothing to send yet');
  assert.equal(root.findAll((e) => e.tagName === 'OPTION' && /^Wavesample \d+ \(/.test(e.textContent)).length, 16);
  button('Get from device').click(); await settle();
  const own = d.sim.state.samples[0].slice(), slot = St.slots.get(1);
  assert.deepEqual([...slot.origin.bytes], [...own]); assert.ok(P.untouched(slot, 1)); assert.equal(P.planText(St, 1), 'Not changed here: it goes as it is, byte for byte.');
  assert.deepEqual([...(await P.bytesFor(St, 1)).bytes], [...own]); assert.deepEqual([...St.loops.get(1)].slice(0, 3), [0, 15, 255]);
  assert.match(root.textContent, /Loop on the Mirage: page 00 to page 0F, sample FF/); assert.ok(!button('Send to device').disabled);
  // a sound made here: brought to the wavesample's rate, the plan says how it fits
  const made = { rate: 8372, channels: [Float32Array.from({ length: 4000 }, (_, i) => 0.4 * Math.sin(i / 9))] };
  slot.st.sound = made; assert.ok(!P.untouched(slot, 1)); assert.match(P.planText(St, 1), /Brought from 8372 Hz to 4186 Hz\. 2000 of 4096 samples: the rest is 00, where the Mirage stops\./);
  const want = (await P.bytesFor(St, 1)).bytes; assert.ok(want.slice(0, 1990).every((v) => v >= 1) && want.slice(2010).every((v) => v === 0));
  // Send asks first; Cancel sends nothing
  d.sent.length = 0; button('Send to device').click(); await settle();
  assert.match(openDialog().textContent, /Write wavesample 1 of the Mirage\? It replaces the sound there\. The Mirage's own sound is read first and kept in the Branch Library\./);
  await answer('Cancel'); assert.deepEqual(d.sent, []);
  button('Send to device').click(); await settle(); await answer('Send'); await settle(20);
  assert.deepEqual(codes(d.sent).slice(0, 6), [2, 9, 2, 0x49, 2, 9]); assert.deepEqual([...d.sim.state.samples[0]], [...want]); assert.deepEqual(d.errors, []);
  assert.equal(d.filed.length, 1); assert.deepEqual([...d.filed[0].bytes], M.sampleData(1, own), 'the Mirage\'s own sound, as it sent it');
  // the backup goes back after a question
  assert.ok(!button('Put the backup back').disabled); button('Put the backup back').click(); await settle(); await answer('Send'); await settle(20);
  assert.deepEqual([...d.sim.state.samples[0]], [...own]); assert.equal(d.filed.length, 1, 'what was sent from here is not filed'); assert.ok(P.untouched(St.slots.get(1), 1));
  // another octave: the Mirage's own bytes stay, the rate they are heard at follows
  assert.equal(St.slots.get(1).st.sound.rate, 4186); P.deviceSlot(St, 9, d.sim.state.samples[8]); assert.equal(St.slots.get(9).st.sound.rate, 2093);
  page.destroy();
  assert.equal(def.pages[0].key, 'wavesamples');
});

test('SoundProcess: a dump sent back: pauses, answers, loops as parameters, the tables last and asked for', async () => {
  // the pause after each message; a dump waits for each answer instead
  const gap = (x) => def.gapAfter(Uint8Array.from(x));
  assert.ok(gap(M.saveBank(2)) >= 20000 && gap(M.calculate()) >= 2000 && gap(M.write(S.PATCH, 1, S.initPatch())) >= 250 && gap(M.param(1, 1)) >= 120 && gap(M.read(S.PARAM, 59)) >= 120 && gap(M.panel()) > 0);
  assert.equal(gap(M.computer()), 0); assert.equal(gap(M.read(S.PATCH, 1)), 0, 'a read is followed by its answer'); assert.equal(gap([0x90, 60, 100]), 0);
  const st0 = raw(0, 0), st7 = raw(0, 7);
  for (const x of [M.computer(), M.panel(), M.calculate(), M.param(49, 50), M.write(S.PATCH, 2, S.initPatch()), M.write(S.CONFIG, 0, S.initSetup())]) {
    const w = def.awaitOnSend(Uint8Array.from(x)); assert.ok(w.answer(st0) && w.ok(st0) && w.answer(st7) && !w.ok(st7) && !w.answer(M.write(S.PATCH, 2, S.initPatch())), x.slice(5, 7).join(' ')); assert.ok(w.timeout >= 4000);
  }
  const rd = def.awaitOnSend(Uint8Array.from(M.read(S.PARAM, 59))); assert.ok(rd.answer(M.param(59, 9)) && rd.ok(M.param(59, 9)) && rd.answer(raw(0, 1)) && !rd.ok(raw(0, 1)) && !rd.answer(M.param(58, 9)));
  assert.ok(def.awaitOnSend(Uint8Array.from(M.loadBank(1))).timeout >= 30000); assert.equal(def.awaitOnSend(Uint8Array.of(0xc0, 3)), null);
  // the loop block the Mirage sent becomes its parameters; one that does not fit is left as it is and then left out
  assert.deepEqual(def.rewriteOnSend(raw(0x47, 9, 2, 0, 0xf, 1, 0, 8)), [M.computer(), ...S.loopRoute(9, [2, 31, 0x80])]);
  assert.equal(def.rewriteOnSend(raw(0x47, 3, 2, 0, 0, 1, 0, 8)), null); assert.equal(def.rewriteOnSend(M.write(S.PATCH, 1, S.initPatch())), null);
  // loop values: only with their wavesample number right before them
  const kept = (list) => { const ctx = { data: {} }; return list.filter((x) => !def.skipOnSend(Uint8Array.from(x), ctx)).length; };
  assert.deepEqual([kept([M.computer(), ...S.loopRoute(6, [2, 9, 77])]), kept([M.param(57, 3)]), kept([M.param(58, 9)]), kept([M.param(55, 2), M.param(58, 9)]), kept([M.param(55, 2), M.computer(), M.param(56, 1), M.param(58, 4)]),
    kept([M.param(55, 2), M.param(49, 50), M.param(56, 1)]), kept([M.param(55, 2), M.param(56, 1), M.param(57, 9)])], [8, 0, 0, 2, 4, 2, 2]);
  assert.match(def.neverSend(M.param(56, 1)), /Loops page/); assert.equal(def.neverSend(M.param(55, 3)), null);
  // the tables: asked for, sent last with Front panel after each, read back and sent again when they did not arrive whole
  const table = (code, size, fill) => raw(0x40 | code, 0, ...S.nibbles(new Uint8Array(size).fill(fill)));
  const tun = table(S.TUNING, 264, 1), env = table(S.ENV_TABLE, 128, 2), dp = table(S.DEFAULT_PATCH, 62, 3), lfo = table(S.LFO_TABLE, 256, 4), p1 = M.write(S.PATCH, 1, S.initPatch());
  assert.deepEqual([tun.length, env.length, dp.length, lfo.length], [536, 264, 132, 520]); for (const t of [tun, env, dp, lfo]) { assert.equal(S.never(t), null); assert.equal(def.skipOnSend(t, {}), null); assert.match(S.never([...t.slice(0, -3), 0xf7]), /another length/); }
  for (const t of [tun, env, lfo]) { const q = def.sendQuestion([M.computer(), t]); assert.match(q.text, /No note may sound/); assert.match(q.more, /envelope table that arrives while a note sounds can stop SoundProcess/); assert.equal(q.ok, 'Send'); }
  assert.equal(def.sendQuestion([M.computer(), p1, dp]), null);
  const tidy = def.tidySend([M.computer(), tun, M.computer(), env, M.computer(), p1, M.computer(), dp, M.computer(), lfo]);
  assert.deepEqual(codes(tidy), [2, 2, 2, 0x44, 2, 2, 2, 0x4d, 1, 2, 2, 0x4c, 1, 2, 2, 0x4e, 1, 2, 2, 0x4b, 1, 2]);
  const plain = [M.computer(), p1]; assert.equal(def.tidySend(plain), plain, 'nothing to move');
  // the read-back over a Mirage that refuses the tuning table twice
  const held = { [S.TUNING]: table(S.TUNING, 264, 9), [S.ENV_TABLE]: env, [S.DEFAULT_PATCH]: dp, [S.LFO_TABLE]: lfo }; let refuse = 2; const log = [];
  const unit = (x) => { log.push(x[5]); if (x[5] <= 2) return raw(0, 0); if (x[5] & 0x40) { if (x[5] === 0x4b && refuse-- > 0) return raw(0, 7); held[x[5] & 0x3f] = x; return raw(0, 0); } return held[x[5]]; };
  const api = { send: (msgs) => msgs.forEach(unit), request: async (b, match, decode) => { const r = unit(Array.from(b)); if (!match(r)) throw new Error('No reply'); return decode(r); } };
  assert.deepEqual(await def.afterSend(api, tidy), { lost: [], unread: [] }); assert.deepEqual(held[S.TUNING], tun);
  assert.deepEqual(log.filter((c) => c & 0x40), [0x4b, 0x4b, 0x4b], 'only the table that differs is sent again'); assert.deepEqual(log.slice(0, 3), [1, 2, S.TUNING], 'Front panel and computer control before each read');
  refuse = 99; held[S.TUNING] = table(S.TUNING, 264, 9); assert.deepEqual(await def.afterSend(api, tidy), { lost: ['tuning table'], unread: [] });
  assert.deepEqual(await def.afterSend({ send: () => {}, request: async () => { throw new Error('No reply'); } }, [env]), { lost: [], unread: ['envelope table'] });
  assert.deepEqual(await def.afterSend(api, [M.computer(), p1]), { lost: [], unread: [] });
});

test('SoundProcess: sound banks ask first; the complete dump; the library', async () => {
  const b = bench(), labels = setup.actions.map((a) => a.label);
  assert.deepEqual(labels, ['Load bank 1', 'Load bank 2', 'Load bank 3', 'Save bank 1', 'Save bank 2', 'Save bank 3', 'Front panel']);
  b.api.confirm = async () => false; await setup.actions[3].run(b.api); await setup.actions[0].run(b.api); assert.equal(b.sent.length, 0, 'not without a yes');
  b.api.confirm = async () => true; await setup.actions[4].run(b.api); assert.deepEqual(b.sent, [M.computer(), M.saveBank(2)]);
  assert.equal(setup.sendAll.memory, true, 'the configuration is what the Mirage keeps: no edit buffer');
  for (const obj of [patch, program, wave, loop, disk]) assert.equal(obj.sendAll, undefined, `${obj.key}: no whole send beside the store`);
  // every step of the dump is answered by the demo unit, except the tables it does not hold
  const sim = S.simulate(), got = []; sims.push(sim);
  for (const s of def.fullDump) { const r = s.bytes().flatMap((m) => sim.handle(m)).filter((m) => s.accept(m)); if (!/table|Default/.test(s.label)) assert.equal(r.length, 1, s.label); got.push(...r); }
  assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], ['Configuration and tables', 'Programs', 'Patches', 'Wave harmonics', 'Wavesample loops', 'Wave data', 'Wavesample data']);
  assert.ok(def.fullDump.filter((s) => /data$/.test(s.entry)).every((s) => s.optional && s.group === s.entry), 'the sound itself only when chosen');
  assert.ok(def.fullDump.every((s) => s.bytes().every((m) => !S.never(m) && m[5] !== 0x11)));
  const items = def.libraryItems(got);
  assert.equal(items.length, 1 + 32 + 48 + 56 + 16 + 56 + 16); assert.equal(items.filter((i) => i.object === 'patch').length, 48); assert.equal(items.filter((i) => i.object === 'loop').length, 16);
  assert.deepEqual(items.find((i) => i.object === 'patch').msgs[0], M.computer(), 'sent back with computer control first');
  const l = items.find((i) => i.label === 'Wavesample 12 loop'); assert.deepEqual(l.msgs, [M.computer(), ...S.loopRoute(12, [0, 31, 255])], 'a loop goes back as its parameters');
  // what the Branch Library then sends of the whole dump: no loop block, no data (it goes from its pages), every message in the form the Mirage takes
  const ctx = { data: {} }, out = got.flatMap((m) => def.rewriteOnSend(m, ctx) || [m]).filter((m) => !def.skipOnSend(Uint8Array.from(m), ctx));
  assert.ok(!out.some((m) => [0x47, 0x49, 0x4a, 0x11].includes(m[5]))); assert.equal(out.filter((m) => m[5] === 0x43 && m[6] === 55).length, 48, 'three for each loop');
  assert.equal(got.filter((m) => def.skipOnSend(Uint8Array.from(m), {})?.includes('Wave data page')).length, 56); assert.equal(got.filter((m) => def.skipOnSend(Uint8Array.from(m), {})?.includes('Wavesamples page')).length, 16);
  const back = S.simulate(); sims.push(back); back.handle(M.computer());
  for (const m of out) for (const r of back.handle(m)) if (r[5] === 0) assert.equal(r[6], 0, `refused: ${m.slice(5, 8).join(' ')}`);
});

test('SoundProcess: translators', () => {
  const d = S.setPatchName(S.initPatch(), 'Common'); d[48] = 50; d[61] = 40;
  const c = patch.toCommon(d);
  assert.equal(c.kind, 'patch'); assert.equal(c.name, 'Common'); assert.ok(Math.abs(c.filter.cutoff - 50 / 99) < 0.01);
  assert.deepEqual([...patch.fromCommon(c).data], [...d], 'the same instrument: exact');
  const other = patch.fromCommon({ model: 1, kind: 'patch', name: 'pad', filter: { cutoff: 0.5, resonance: 0.2, env: { attack: 0.1, decay: 0.5, sustain: 0.5, release: 0.3 } }, amp: { level: 1, env: { attack: 0, decay: 0.3, sustain: 1, release: 0.2 } } });
  assert.equal(other.data.length, 70); assert.equal(S.patchName(other.data), 'PAD'); assert.ok(other.report.approximated.length);
  for (const p of S.PATCH_PARAMS) assert.ok(other.data[p.offset] >= p.min && other.data[p.offset] <= p.max, p.label);
  const g = S.initProgram(); assert.deepEqual([...program.fromCommon(program.toCommon(g)).data], [...g]);
  assert.equal(program.fromCommon({ model: 1, kind: 'patch' }).data, null);
});

test('SoundProcess: no test of this file sent the disk function command, the loop block, [12] or [17]', () => {
  assert.ok(sims.length > 10);
  for (const sim of sims) assert.equal(sim.state.never, 0);
  // the demo unit counts them and does nothing
  const sim = S.simulate(); sim.handle(M.computer());
  for (const x of [raw(0x11, 1), raw(0x47, 1, 0, 0, 1, 0, 2, 0), raw(0x43, 12, 1, 0), raw(3, 17)]) assert.deepEqual(sim.handle(x), [raw(0, 2)]);
  assert.equal(sim.state.never, 4);
});
