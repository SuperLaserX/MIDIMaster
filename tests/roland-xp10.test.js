// Roland XP-10 (js/devices/defs/roland-xp10.js) against its demo unit; the demo unit is held to the XP-10's own OS in
// tests/roland-xp10-emu.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import def, { PERF, TONE, DRUMSET, SYSTEM, simulate, toneOf, perfName, setDefault, _test as X } from '../js/devices/defs/roland-xp10.js';

const ctx = { deviceId: 0x10 };
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const same = (a, b, what) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), what);
const split = (bytes) => { const out = []; let c = null; for (const b of bytes) { if (b === 0xf0) c = []; c.push(b); if (b === 0xf7) out.push(Uint8Array.from(c)); } return out; };
function setup() {
  const sim = simulate();
  const client = { request: async (raw, { collect }) => { const out = sim.handle(Uint8Array.from(raw)); if (!out) throw new Error('No reply'); out.forEach((r) => collect({}, Uint8Array.from(r))); } };
  const api = { g: { client, objectData: {} }, ctx, send: (m) => list(m).forEach((x) => assert.equal(sim.handle(Uint8Array.from(x)), null)) };
  return { sim, api };
}

test('every object: its size is covered, parameters are in range, texts are short', () => {
  for (const o of def.objects) {
    const d = o.init(), used = new Set(), keys = new Set();
    assert.equal(d.length, o.size, o.key);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`);
      keys.add(p.key);
      for (let i = 0; i < (p.size ?? 1); i++) used.add(p.offset + i);
      if (p.readOnly) continue;
      const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p, v = readParam(d, p);
      assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max, `${o.key} ${p.label} = ${v}`);
      assert.ok((p.help ?? '').length < 130, `${p.label}: help`);
    }
    if (o.key === 'performance') for (let i = 32; i < 80; i++) used.add(i); // the Tone lists: tone in use, number
    if (o.key.startsWith('gs')) continue; // tests/roland-sc55.test.js
    assert.equal(used.size, o.size, `${o.key}: bytes without a parameter`);
  }
  for (const u of def.unitSetup) assert.ok(`${u.name}${u.value}${u.where}${u.need}`.length < 170);
});

test('performance: lists follow the part, a style sets its pattern, names come from the tones', async () => {
  const { sim, api } = setup(), o = obj('performance'), P = (b, label) => PERF.find((p) => p.block === b && p.label === label), C = (label) => PERF.find((p) => p.block === undefined && p.label === label);
  let d = await o.fetch(api);
  const names = { tone: new Map([['0:4', "60's E.Piano"]]), drumSet: new Map([['0:2', 'TR-808']]) }, c = { ...ctx, names };
  const change = (p, v) => { api.send(o.sendParam(p, v, d, c)); writeParam(d, p, v); p.after?.(d, v, c); same(sim.current(), d, `${p.key} = ${v}`); };
  assert.equal(P(1, 'Tone').dynamic(d, c).options.find(([v]) => v === X.USER_TONE + 4)[1], "User1:005 60's E.Piano");
  assert.equal(P(0, 'Tone').dynamic(d, c).options.length, 36);
  change(P(1, 'Tone'), 24 * 256 + 4);
  assert.equal(perfName(d), "60's E.Piano");
  change(P(1, 'Level'), 33); change(P(1, 'Pan'), 0);
  assert.equal(formatParam(P(1, 'Pan'), 0), 'Rnd');
  change(P(0, 'Tone'), X.USER_SET + 2);
  assert.equal(d[33], 25, 'the program of the set, from its name');
  change(P(3, 'Tone type'), 1);
  assert.equal(toneOf(d, 3), X.USER_SET + 2, 'the set already on the map');
  change(P(3, 'Tone type'), 0);
  assert.equal(toneOf(d, 3), 0);
  change(C('Style'), 13);
  assert.deepEqual([d[19], d[23], d[26], d[27]].length, 4);
  assert.equal(formatParam(C('Motif'), d[19]), 'BASS+UP2');
  change(C('Transpose on'), 1); change(C('Transpose'), 76); change(C('Octave range'), -3);
  assert.equal(d[20], 253);
  change(C('Lower part'), 0); change(C('Keyboard mode'), 8);
  assert.equal(perfName(d), "60's E.Piano + TR-808");
  await assert.doesNotReject(async () => api.send(o.slots.store(0, 9, ctx, d)));
  same(await o.slots.fetch(api, 0, 9), d);
  same(o.fromSyx(split(o.toSyx(d, ctx))), d, 'file');
});

test('user tones and drum sets: heard, stored, named', async () => {
  const { sim, api } = setup(), tone = obj('tone'), set = obj('drumSet');
  tone.target.set(2);
  let d = tone.init();
  for (const [k, v] of [['tone', 69 * 256 + 4], ['m2', 80], ['m7', 14]]) { const p = TONE.find((x) => x.key === k); api.send(tone.sendParam(p, v, d, ctx)); writeParam(d, p, v); }
  same(await tone.fetch(api), d);
  tone.target.set(1);
  assert.equal(tone.name(d), 'MellowRhodes');
  api.send(tone.slots.store(1, 127, ctx, d));
  same(sim.state.tones.subarray(2550), d);
  same(await tone.slots.play(api, 1, 127), d); same(await tone.fetch(api), d, 'played on part 1');
  const names = []; await tone.slots.scanBank(api, 1, (i, n) => names.push(n));
  assert.equal(names[127], 'MellowRhodes');
  const s = await set.slots.play(api, 0, 4);
  same(s, setDefault(4)); same(await set.fetch(api), s);
  const pitch = DRUMSET.find((p) => p.key === 's1_41'), own = s[2 + 128 + 41], q = pitch.dynamic(s);
  assert.deepEqual([q.min, q.max, q.format(own - 24), q.format(own), q.format(own + 5)], [own - 24, own + 24, '-24', '0', '+5']);
  api.send(set.sendParam(pitch, own + 5, s, ctx)); writeParam(s, pitch, own + 5); same(await set.fetch(api), s);
  api.send(set.slots.store(0, 19, ctx, s)); same(await set.slots.fetch(api, 0, 19), s); assert.equal(await set.slots.fetchName(api, 0, 19), 'TR-808');
});

test('system, the complete dump and the library', async () => {
  const { api, sim } = setup(), o = obj('system');
  const d = await o.fetch(api);
  for (const p of SYSTEM) { const v = p.options ? p.options.at(-1)[0] : p.max; api.send(o.sendParam(p, v, d, ctx)); writeParam(d, p, v); same(await o.fetch(api), d, p.label); }
  const msgs = [];
  for (const s of def.fullDump) { const r = sim.handle(Uint8Array.from(s.bytes(ctx))).filter((x) => s.accept(x)); assert.equal(r.length, s.expect, s.label); msgs.push(...r.map((x) => Uint8Array.from(x))); }
  const items = def.libraryItems(msgs);
  assert.equal(items.length, 65 + 256 + 20 + 1 + 3);
  assert.ok(items.every((i) => i.msgs.every((m) => def.recognise(Uint8Array.from(m)))));
  assert.equal(items.find((i) => i.key === 'tone4').name, 'E.Piano 1');
  // another model's blocks are never sent and never taken
  const all = def.objects.flatMap((x) => list(x.sendAll.build(x.init(), ctx)));
  assert.ok(all.every((m) => m[3] === 0x42 || [0x10, 0x28].includes(m[5])));
  assert.equal(def.recognise(Uint8Array.from([0xf0, 0x41, 0x10, 0x7b, 0x12, 0x60, 0, 0, 1, 0x1f, 0xf7])), false);
});

test('values the unit cannot make are held at their ends', () => {
  const o = obj('performance'), d = o.fromSyx(split(o.slots.store(0, 0, ctx, o.init()).flat())); same(d, o.init());
  const wild = X.heldPerf(new Uint8Array(272).fill(255));
  for (const p of PERF) { if (p.readOnly || p.label === 'Tone') continue; const q = p.dynamic ? { ...p, ...p.dynamic(wild, ctx) } : p, v = readParam(wild, p); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max, `${p.key} ${p.label} = ${v}`); }
});

test('translators', () => {
  for (const [key, make] of [['performance', (d) => { d[3] = 8; }], ['tone', (d) => { d[0] = 66; d[1] = 38; d[4] = 70; }], ['drumSet', (d) => { d.set(setDefault(4)); d[2 + 40] = 9; }]]) {
    const o = obj(key), d = o.init(); make(d);
    const c = o.toCommon(d);
    same(o.fromCommon(c, o.init()).data, d, `${key}, all bytes`);
    const r = o.fromCommon({ ...c, extra: undefined }, o.init());
    assert.equal(o.name(r.data), o.name(d), `${key}, by name`);
  }
  const t = obj('tone'), r = t.fromCommon({ kind: 'patch', name: 'Nothing like it 77', osc: [{ wave: 'saw' }, { wave: 'square' }], filter: { cutoff: 1 } }, t.init());
  assert.equal(t.name(r.data), 'Saw'); assert.equal(r.data[4], 80); assert.ok(r.report.dropped.length);
});

test('reads as the unit needs them: from the first 4000h, and a pause after the last packet before what waits', async () => {
  const sim = simulate(), sent = []; let hear = () => {}, last = 0;
  for (let i = 0; i < 64; i++) sim.state.users[i * 272 + 2] = i;
  for (let i = 0; i < 20; i++) sim.state.sets[i * 514 + 1] = [0, 8, 16, 24, 25][i % 5];
  const client = new DeviceClient({ on: (_e, fn) => { hear = fn; return () => {}; }, send: (raw, at) => {
    sent.push([raw[4], raw[5], (at ?? performance.now()) - last]);
    const out = sim.handle(Uint8Array.from(raw)); setTimeout(() => { (out ?? []).forEach((r) => hear(Uint8Array.from(r))); last = performance.now(); }, 5);
  } }, { minGap: 40, timeout: 1000 });
  const api = { g: { client, objectData: {} }, ctx }, o = obj('performance').slots, s = obj('drumSet').slots;
  const [d] = await Promise.all([o.fetch(api, 0, 40), client.request(def.probe.bytes(ctx), { match: (_m, r) => def.probe.match(r) })]);
  assert.equal(d[2], 40); assert.deepEqual(sent.map((x) => x.slice(0, 2)), [[0x11, 0x20], [0x11, 0x10]]);
  assert.ok(sent[1][2] > 230, `${sent[1][2]} ms after the reply`);
  assert.equal((await o.fetch(api, 0, 63))[2], 63); assert.equal((await o.fetch(api, 0, 30))[2], 30);
  assert.equal(await s.fetchName(api, 0, 19), await s.fetchName(api, 0, 4)); assert.equal((await s.fetch(api, 0, 16))[1], 8);
  assert.ok(sent.every(([, a]) => ![0x21, 0x22, 0x39].includes(a)), 'requests start where the unit takes the address');
});
