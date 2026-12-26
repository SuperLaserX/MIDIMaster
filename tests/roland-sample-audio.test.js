// The Samples page of the Fantom-X, Fantom-XR and MC-808 (roland-sample-audio.js): with the simulator, and against the units' own OS 2.10, 2.02 and 1.03 run in
// tools/roland/fantom (skipped without the images). No manual names these messages. The sample memory and the kernel's waits are stubs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { parseWav } from '../js/core/wav.js';
import { audioOf, audioFrom, askAudio, readAudio } from '../js/devices/defs/roland-sample-audio.js';
import x, { _test as TX } from '../js/devices/defs/roland-fantom-x.js';
import xr, { _test as TXR } from '../js/devices/defs/roland-fantom-xr.js';
import mc, { _test as TMC } from '../js/devices/defs/roland-mc808.js';

let Unit = null, haveImage = () => false;
try { ({ Unit, haveImage } = await import('../tools/roland/fantom/unit.mjs')); } catch { /* the emulator is not in this copy */ }
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const list = (m) => (Array.isArray(m[0]) || m[0]?.length ? m : [m]);

// wait: the kernel's wait for a flag; set, lock, unlock: its other calls; load, store: 512 bytes of the sample memory; settings, reader: the two tasks that
// wait there does the work of; post: what wakes the second; table: number of each USER sample's record; base: where the records are; job, field: a process
const AT = {
  fx: { wait: 0x8cf8e220, set: 0x8cf8e2d0, lock: 0x8cf8e460, unlock: 0x8cf8e500, load: 0x8c061af0, store: 0x8c061b80, settings: [0x8c05b0a0, 0x8cfada70], reader: [0x8c0505f0, 0x8cfab210], post: 0x8c0505a0, table: 0x8cfaf922, card: 0x8cfb1862, base: 0x8cfaf600, job: 0x8c04f0f0, field: 0x8c0450e0, progress: 0x8c0a3f10, failed: 0x8c0a4140 },
  fxr: { wait: 0x8c91ea20, set: 0x8c91ead0, lock: 0x8c91ec60, unlock: 0x8c91ed00, load: 0x8c0619c0, store: 0x8c061a50, settings: [0x8c05af70, 0x8c93b0c0], reader: [0x8c050530, 0x8c938860], post: 0x8c0504e0, table: 0x8c93cf3a, card: 0x8c93ee7a, base: 0x8c93cc50, job: 0x8c04f000, field: 0x8c044ff0, progress: 0x8c0a3b70, failed: 0x8c0a3da0 },
  mc808: { wait: 0x8c316170, set: 0x8c316220, lock: 0x8c3163b0, unlock: 0x8c316450, load: 0x8c060d50, store: 0x8c060de0, settings: [0x8c05a3b0, 0x8c32ca50], reader: [0x8c04fec0, 0x8c32a2f0], post: 0x8c04fe70, table: 0x8c32e87a, card: 0x8c3307ba, base: 0x8c32e5e0 },
};
const BASE = 0x100000, be = (v) => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255];
// the sample memory gives the two halves of 32 bits back the other way round: the OS turns records before it writes them and audio after it reads it
const turned = (b) => Uint8Array.from(b, (_, i) => b[i ^ 2]);

function running(id, T) {
  const u = new Unit(id), { m } = u, a = AT[id], memory = new Map(), flash = [];
  let woken = false;
  for (const k of [a.set, a.lock, a.unlock]) m.stub(k, 0);
  m.hooks.set(a.post, () => { woken = true; return false; });
  m.stub(a.wait, 0, () => { const [f, o] = woken ? a.reader : a.settings; woken = false; m.call(f, [o], 5e7); return 1; });
  m.stub(a.load, 0, (_m, _o, at, to, n) => { m.put(to, turned(memory.get(at >>> 0) ?? new Uint8Array(n))); return 0; });
  m.stub(a.store, 0, (_m, _o, at, from, n) => { flash.push(at >>> 0); memory.set(at >>> 0, Uint8Array.from(m.bytes(from, n))); return 0; });
  for (const [t, n] of [[a.table, 2000], [a.card, 7000]]) for (let i = 0; i < n; i++) m.w16(t + i * 4, 0xffff);
  m.w32(a.base, BASE); m.w32(a.base + 12, BASE); m.w32(a.base + 16, 100);
  return {
    u, m, a, flash,
    /** A sample in the unit's memory: its record and its audio, 16-bit words from word `start` on. */
    sample({ table = a.table, number, record, name, side = 0, other = -1, start, words }) {
      m.w16(table + (number - 1) * 4, record);
      const r = new Uint8Array(512);
      r.set([side, 0, 0, 0], 4); r.set(be(other), 8); r.set(Array.from(name.padEnd(16), (c) => c.charCodeAt(0)), 28); r.set(be(start), 48); r.set(be(start + words.length), 52); r.set(be(start), 56); r.set(be(start), 60); r.set(be(start + words.length), 64);
      memory.set(BASE - (record + 1) * 512, turned(r));
      for (let s = 0; s * 256 < words.length; s++) { const b = new Uint8Array(512).fill(0x55); words.slice(s * 256, s * 256 + 256).forEach((w, i) => { b[2 * i] = (w >> 8) & 255; b[2 * i + 1] = w & 255; }); memory.set(start * 2 + s * 512, b); }
    },
    give(msgs) { for (const x of list(msgs)) { const p = parseDt1(Uint8Array.from(x), T.MODEL); assert.ok(p.ok); u.write(p.addr, Array.from(p.data)); } },
    ask: (addr, n) => u.read(addr, n).flatMap((q) => q.data),
    /** The editor's requests and transfers, answered by the OS. */
    api() {
      const answer = (raw) => { const b = Array.from(raw), op = 3 + T.MODEL.length; u.out = []; if (b[op] === 0x11) return u.read(b.slice(op + 1, op + 5), addrToInt(b.slice(op + 5, op + 9))).map((q) => q.raw); u.write(b.slice(op + 1, op + 5), b.slice(op + 5, -2)); return u.out; };
      let last = [];
      return {
        ctx, g: { client: { async request(raw, o) { for (const r of answer(raw)) { if (o.match(null, r)) return; o.collect?.(null, r); } } } },
        io: { waitFor: (match) => Promise.resolve().then(() => last.find((r) => match(r)) ?? null), send: (raw) => { last = answer(raw); }, progress() {} },
      };
    },
  };
}

for (const [id, name, def, T] of [['fx', 'Fantom-X', x, TX], ['fxr', 'Fantom-XR', xr, TXR], ['mc808', 'MC-808', mc, TMC]]) {
  const opts = { skip: haveImage(id) ? false : 'no OS image' }, o = def.objects.find((q) => q.key === 'sample');

  test(`${name} OS: the audio of a sample comes as it is, 14 bits of 16, mono, stereo and from a card; nothing is written`, opts, async () => {
    const r = running(id, T), wave = (n, f) => Int16Array.from({ length: n }, (_, i) => Math.round(32000 * Math.sin(i / f)));
    const [left, right, one, card] = [wave(1000, 9), wave(1000, 31), wave(256, 5), wave(300, 14)];
    r.sample({ number: 49, record: 3, name: 'Before', start: 0x30000, words: one });
    r.sample({ number: 50, record: 5, name: 'Two sides', side: 1, other: 50, start: 0x40000, words: left }); // the pair lies on two pages of names
    r.sample({ number: 51, record: 6, name: 'Two sides', side: 2, other: 49, start: 0x41000, words: right });
    r.sample({ table: r.a.card, number: 60, record: 8, name: 'On the card', start: 0x50000, words: card });
    const api = r.api(), io = api.io, get = async (bank, number) => { const s = await audioOf(api, T.MODEL, bank, number); return [s, s && await readAudio(io, { MODEL: T.MODEL, deviceId: 0x10, bank, ...s })]; };
    const cut = (w) => Array.from(w, (v) => v & ~3);
    for (const n of [50, 51]) {
      const [s, w] = await get(2, n);
      assert.deepEqual(s, { name: 'Two sides', side: n - 49, points: 1000, numbers: [50, 51] });
      assert.deepEqual(w.map((c) => Array.from(c)), [cut(left), cut(right)]);
    }
    assert.deepEqual((await get(2, 49))[1].map((c) => Array.from(c)), [cut(one)]);
    assert.deepEqual((await get(3, 60))[1].map((c) => Array.from(c)), [cut(card)]);
    assert.equal(await audioOf(api, T.MODEL, 2, 52), null);
    assert.equal(await audioOf(api, T.MODEL, 3, 61), null);
    assert.deepEqual(r.flash, []);
    // past the end the OS gives fewer points, and the editor does not take the answer
    io.send(askAudio(T.MODEL, 0x10, 2, 49, 250, 20));
    const raw = await io.waitFor(() => true);
    assert.equal(audioFrom(T.MODEL, raw, 2, 49, 250, 20), null);
  });

  // the MC-808: tests/roland-mc808-emu.test.js
  if (id !== 'mc808') test(`${name} OS: each setting keeps its lowest and highest value, and a process gets what the editor sends`, opts, () => {
    const r = running(id, T), { u, m, a } = r, cannot = [];
    r.sample({ number: 1, record: 5, name: 'Sample', start: 0x40000, words: new Int16Array(1000) });
    r.give(o.slots.recall(0, 0, ctx));
    assert.deepEqual(r.ask([0x0f, 1, 0, 0], 3), [2, 0, 1]);
    assert.deepEqual(r.ask([0x0f, 2, 0, 31], 5), [0, 0, 0, 7, 104]); // Last point: its length
    assert.equal(r.ask([0x0f, 2, 0, 0], o.size).length, o.size);
    let n = 0;
    for (const p of o.params) for (const v of [p.min, p.max]) {
      const d = o.init();
      if (p.set) p.set(d, v); else d[p.offset] = v;
      const msgs = list(p.send(v, ctx, d));
      if (!msgs[0]?.length) continue;
      r.give(msgs);
      const q = parseDt1(Uint8Array.from(msgs[0]), T.MODEL);
      if (r.ask(q.addr, q.data.length).join() !== Array.from(q.data).join()) cannot.push(p.label); else n++;
    }
    // the points stay in the sample, in their order
    assert.ok([...new Set(cannot)].every((l) => /^(Start|Loop start|End|Start beat|Loop start beat|End beat|Beat \d+)$/.test(l)), [...new Set(cannot)].join());
    assert.ok(n > 40, `${n}: ${[...new Set(cannot)].join()}`);
    const point = (label, v) => { const p = o.params.find((q) => q.label === label), e = o.init(); p.set(e, v); r.give(p.send(v, ctx, e)); return ['Start', 'Loop start', 'End'].map((l) => { const q = o.params.find((k) => k.label === l); return q.get(Uint8Array.from([...e.slice(0, q.offset), ...r.ask([0x0f, 2, 0, q.offset], 5)])); }); };
    for (const l of ['Start fine', 'Loop start fine', 'End fine']) r.give(o.params.find((q) => q.label === l).send(0, ctx, o.init()));
    point('Start', 0); point('Loop start', 0);
    assert.deepEqual([point('End', 5000), point('Loop start', 300), point('Start', 200), point('Start', 400)], [[0, 1, 1000], [0, 300, 1000], [200, 300, 1000], [299, 300, 1000]]);
    const d = o.init(); o.nameField.set?.(d, 'New name');
    r.give(o.nameField.send(d, ctx));
    assert.equal(String.fromCharCode(...r.ask([0x0f, 2, 0, 0], 16)), o.name(d));
    let started = 0;
    const fields = [];
    m.stub(a.job, 0, () => { started++; return 0; });
    m.hooks.set(a.field, () => { fields.push([m.cpu.r[5], m.cpu.r[6]]); return false; });
    const job = (c, data) => { started = fields.length = 0; u.write([0x0f, 1, c, 0], data); return [started, Object.fromEntries(fields)]; };
    assert.deepEqual([0x11, 0x13].map((c) => [job(c, [0])[1][3], job(c, [1])[1][3], job(c, [1])[1][4], started]), [[0, 1, 0, 1], [0, 1, 5, 1]]); // field 3: replace; 4: which
    assert.equal(job(0x12, [0, 1])[1][0x79], 1);
    assert.equal(job(0x14, [0, 3, 16])[1][0x74], 400);
    const stretch = job(0x15, [7, 41, 64, 4, 9])[1];
    assert.deepEqual([stretch[0x1d], stretch[0x1e], started], [3, 8, 1]);
    assert.ok(Object.values(stretch).includes(1200)); // 120.0 %
    assert.equal(job(0x17, [1, 2, 0, 1, 1, 2, 0, 1])[0], 1);
    // the unit's progress and errors as the page reads them
    const say = (f, v) => { u.out = []; m.call(f, [0, v], 5e6); return Uint8Array.from(u.out[0]); };
    assert.deepEqual([...o._test.isAt(say(a.progress, 50), o._test.PROGRESS)], [50]);
    assert.deepEqual([...o._test.isAt(say(a.failed, 11), o._test.ERROR)], [61]);
  });

  test(`${name}: Save as WAV reads mono and stereo samples and asks for nothing outside a sample`, async () => {
    const { GenericContext } = await import('../js/devices/generic/module.js');
    const { objectApi } = await import('../js/devices/generic/objects.js');
    const host = {
      demo: true, transport: null, useTransport(tr) { this.transport = tr; const reply = tr?._reply; if (reply) tr._reply = (b) => reply.call(tr, b, 0); },
      settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } },
      setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
    };
    const quick = { ...def, objects: def.objects.map((q) => ({ ...q, autoLoad: false, ...(q.slots ? { slots: { ...q.slots, autoNames: [] } } : {}) })) };
    const g = new GenericContext(host, { id: `roland-${name.toLowerCase()}`, model: name, sysex: '41' }, quick);
    g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
    await g.connect();
    const sim = (g.transport.sim ?? g.transport.device).samples, said = [], files = [], asked = [];
    const api = Object.assign(objectApi(g, o), { toast: (t) => said.push(t), confirm: async (_t, text) => { asked.push(text); return true; }, download: (b, file) => files.push([file, b]) });
    const save = o.actions.find((q) => q.label === 'Save as WAV').run;
    assert.equal(await save(api), false);
    assert.match(said.at(-1), /Choose a sample/);
    const pick = async (n) => { for (const q of list(o._test.selectMsg(ctx, 2, n))) await g.client.send(Uint8Array.from(q)); };
    await pick(9);
    assert.equal(await save(api), false);
    assert.match(said.at(-1), /no sample/);
    await pick(4);
    assert.equal(await save(api), true, said.at(-1));
    assert.match(asked.at(-1), /0\.1 s long, stereo\. Over a MIDI cable this takes about 8 s/);
    const [file, bytes] = files.at(-1), wav = parseWav(bytes.buffer);
    assert.deepEqual([file, wav.sampleRate, wav.channels.length, wav.frames], ['Demo_Stereo.wav', 44100, 2, 5000]);
    for (const [c, n] of [[0, 3], [1, 4]]) for (const i of [0, 116, 117, 4999]) assert.equal(Math.round(wav.channels[c][i] * 32768), sim.point(n, i) & ~3, `${n} ${i}`);
    assert.deepEqual([sim.asked.length, sim.outside], [2 * Math.ceil(5000 / 117), undefined]);
    g.destroy();
  });
}

test('sample messages never leave with a file', () => {
  for (const [def, T] of [[x, TX], [xr, TXR], [mc, TMC]]) {
    const o = def.objects.find((q) => q.key === 'sample');
    for (const m of [askAudio(T.MODEL, 0x10, 2, 1, 0, 5), o._test.selectMsg(ctx, 2, 1), o.params[0].send(0, ctx, o.init())]) { assert.equal(def.skipOnSend(Uint8Array.from(m)), 'command'); assert.deepEqual(def.tidySend([m], ctx), []); }
  }
});
