// Kiwi Technics KiwiSix, Kiwi-3P, Kiwi-8P, Kiwi-1000 from the SysEx pages of their manuals: byte places, messages, stores against the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { SIX, THREE, EIGHT, THOUSAND, MODELS } = await import('../js/devices/defs/kiwi-models.js'), { parse } = await import('../js/devices/defs/kiwi-common.js'), { readParam, writeParam } = await import('../js/core/model/memmap.js');
const defs = new Map(); for (const m of MODELS) defs.set(m, (await import(`../js/devices/defs/${m.id}.js`)).default);
const ctx = { channel: 0, deviceId: 2 }, hex = (x) => Buffer.from(x).toString('hex'), u8 = (x) => Uint8Array.from(x), T = (m) => defs.get(m)._test, settle = (ms) => new Promise((r) => setTimeout(r, ms));
const set = (m, key, v, list = 'TONE', o = 'tone') => { const d = T(m)[o].init(), p = T(m)[list].find((x) => x.key === key); writeParam(d, p, v); return { d, p, bytes: hex(T(m)[o].sendParam(p, v, d, ctx)) }; };

test('Kiwi: single settings as the manuals print them', () => {
  assert.equal(set(SIX, 'cutoff', 4095).bytes, 'f00021166002020e010c010f070ff7'); // $1C, 1F, 7F in nibbles
  assert.equal(set(SIX, 'fenv', 0).bytes, 'f00021166002020e020001000000f7'); assert.equal(set(SIX, 'chorus', 1).bytes, 'f00021166002020e030900000004f7');
  assert.equal(set(THREE, 'o1tune', 0).bytes, 'f00021166001020e153ff7'); assert.equal(set(THREE, 'o2wave', 3).bytes, 'f00021166001020e190df7');
  assert.equal(set(EIGHT, 'cutoff', 4095).bytes, 'f00021166004020e01281f7ff7'); assert.equal(set(EIGHT, 'm6dest', 11).bytes, 'f00021166004020e014c000bf7');
  assert.equal(set(THOUSAND, 'reso', 4095).bytes, 'f000211660060e2b1f7ff7'); assert.equal(set(THOUSAND, 'm8dest', 16).bytes, 'f000211660060e540010f7'); assert.equal(set(THOUSAND, 'xmod', 3).bytes, 'f000211660060e220023f7');
  assert.equal(set(EIGHT, 'chOut', 4, 'GLOBAL', 'global').bytes, 'f0002116600402100100' + '04f7'); assert.equal(set(THREE, 'chIn', 16, 'GLOBAL', 'global').bytes, 'f0002116600102100a10f7'); assert.equal(set(SIX, 'chIn', 3, 'GLOBAL', 'global').bytes, 'f0002116600202100000' + '0003f7');
});

test('Kiwi: every byte of a tone is used once, and nothing else is touched', () => {
  const unused = { [SIX.id]: [27, 36, 61, 62], [THREE.id]: [24, 30, 40, 41, 63, 65], [EIGHT.id]: [119, 120], [THOUSAND.id]: [124, 125] }, ends = { [SIX.id]: 64, [THREE.id]: 84, [EIGHT.id]: 122, [THOUSAND.id]: 127 };
  for (const m of MODELS) {
    const seen = new Map(), P = T(m).TONE; assert.equal(new Set(P.map((p) => p.key)).size, P.length, m.name);
    for (const p of P) for (let i = 0; i < (p.nibbles ?? p.size); i++) seen.set(p.offset + i, [...(seen.get(p.offset + i) ?? []), p.bits ? ((1 << p.bits) - 1) << p.shift : 127]);
    for (const [at, masks] of seen) assert.equal(masks.reduce((a, b) => a + b, 0), masks.reduce((a, b) => a | b, 0), `${m.name} byte ${at}: fields overlap`);
    const want = Array.from({ length: ends[m.id] - m.nameLength + 1 }, (_, i) => i + m.nameLength).filter((i) => !unused[m.id].includes(i));
    assert.deepEqual([...seen.keys()].sort((a, b) => a - b), want, m.name);
    let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
    const d = T(m).blank(), was = P.map((p) => { const v = p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1); writeParam(d, p, v); return v; });
    P.forEach((p, i) => assert.equal(readParam(d, p), was[i], `${m.name} ${p.key}`)); assert.ok(d.every((x) => x < 128), m.name);
    if (m === THOUSAND) assert.equal(d[34] & 0x60, 0x20, 'the layout version stays');
  }
});

test('Kiwi: whole messages have the lengths of the manuals', () => {
  const len = (m, o) => T(m)[o].sendAll.build(T(m)[o].init(), ctx).length, head = (m) => (m.noDevice ? 7 : 8);
  assert.equal(len(SIX, 'tone'), head(SIX) + 2 * 130 + 1); assert.equal(len(THREE, 'tone'), head(THREE) + 130 + 1); assert.equal(len(EIGHT, 'tone'), head(EIGHT) + 131 + 1); assert.equal(len(THOUSAND, 'tone'), head(THOUSAND) + 130 + 1);
  assert.equal(len(SIX, 'sequence'), head(SIX) + 2 * 1660 + 1); assert.equal(len(THREE, 'sequence'), head(THREE) + 918 + 1); assert.equal(len(THREE, 'pattern'), head(THREE) + 30 + 1); assert.equal(T(THOUSAND).sequence.sendAll, undefined);
  assert.equal(hex(T(EIGHT).tone.slots.recall(4, 0, ctx)), 'f0002116600402' + '05010200f7'); assert.equal(hex(T(THOUSAND).tone.slots.recall(9, 99, ctx)), 'f00021166006' + '050767f7'); assert.equal(hex(T(SIX).tone.slots.recall(15, 63, ctx)), 'f0002116600202' + '0500070' + '70ff7');
  assert.equal(T(SIX).place(0), 'A11'); assert.equal(T(SIX).place(1023), 'P88'); assert.equal(T(THREE).place(255), 'D16'); assert.equal(T(EIGHT).place(511), 'G8 B8 T8'); assert.equal(T(THOUSAND).place(999), '999');
  assert.equal(parse(SIX, u8([0xf0, 0, 0x21, 0x16, 0x60, 2, 0, 4, 0x10, 0, 0xf7])), null, 'a byte that is no nibble');
});

test('Kiwi: a stored tone of 128, 256 plain and 256 nibble bytes; it goes back in the form that came', () => {
  for (const m of [EIGHT, THOUSAND]) {
    const t = T(m), d = t.blank(), lead = m.lead ?? [], from = (bytes) => t.read(u8(t.msg(ctx, 0x06, [...lead, 1, 5, ...bytes]))); d[60] = 77;
    for (const bytes of [[...d], [...d, ...new Array(128).fill(0)], [...d].flatMap((x) => [x >> 4, x & 15])]) { const got = t.storedIn(from(bytes)); assert.equal(got.n, 133); assert.equal(hex(got.data), hex(d)); assert.equal(hex(t.storeMsg(ctx, 133, d)), hex(t.msg(ctx, 0x06, [...lead, 1, 5, ...bytes]))); }
    t.storedIn(from([...d]));
  }
});

test('Kiwi: steps of a sequence and a pattern', () => {
  const s = T(EIGHT).sequence, d = s.init(), put = (o, data, k, v) => writeParam(data, o.params.find((p) => p.key === k), v); put(s, d, 'n2s3', 60); put(s, d, 't1s3', 1); put(s, d, 'l6s124', 99); put(s, d, 'length', 124); put(s, d, 'n1s1', 20);
  assert.equal(d[47 + 26 + 1], 60); assert.equal(d[47 + 26 + 6], 0x20); assert.equal(d[1658], 99); assert.equal(d[20], 124); assert.equal(d[47], 32);
  const p = T(THREE).pattern, e = p.init(); put(p, e, 'p16', 1); put(p, e, 'p1', 1); put(p, e, 'p6', 1); assert.deepEqual([...e.slice(20, 24), e[28]], [8, 0, 2, 1, 15]);
  const three = T(THREE).sequence, f = three.init(); put(three, f, 'n1s2', 61); put(three, f, 't6s2', 1); assert.equal(f[28], 61); assert.equal(f[34], 1); assert.equal(f.length, 917);
});

test('Kiwi: the panel moves the page on the units that send controllers', () => {
  const r = (m, c, v, k) => { const d = T(m).tone.receive(u8([0xb0, c, v]), T(m).blank(), ctx); return d && readParam(d, T(m).TONE.find((p) => p.key === k)); };
  assert.equal(r(EIGHT, 23, 127, 'cutoff'), 4064); assert.equal(r(EIGHT, 78, 40, 'l1wave'), 3); assert.equal(r(EIGHT, 66, 10, 'o1wave'), 3); assert.equal(r(THOUSAND, 9, 63, 'o1lfo'), 0); assert.equal(r(SIX, 47, 64, 'fenv'), 0); assert.equal(r(SIX, 104, 100, 'assign'), 3); assert.equal(r(THREE, 41, 5, 'cutoff'), null);
});

for (const m of MODELS) test(`${m.name}: reads, stores and names against the demo unit`, async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), def = defs.get(m), t = def._test;
  const errors = [];
  const host = { demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 500, bytesPerSecond: 3000 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} } };
  const g = new GenericContext(host, { id: m.id, maker: 'Kiwi Technics', model: m.name, sysex: '00 21 16' }, def); g.client.setSettings({ minGap: 1 }); await g.connect(); await settle(150);
  const o = t.tone, api = objectApi(g, o, { confirm: async () => true, toast() {} }), unit = g.transport.sim.unit, held = hex(unit.edit), names = [];
  await o.slots.scanBank(api, 1, (i, n) => { names[i] = n; }, () => names.length >= 5); await settle(60); assert.match(names[2], / \d+$/); assert.equal(hex(unit.edit), held, 'the tone being played is back');
  const d = o.setName(t.blank(), 'MINE'), msgs = [].concat([o.slots.store(1, 3, g.ctx, d)]); assert.equal(await def.beforeWrite(api, msgs), true); api.send(msgs); await settle(120);
  assert.equal(hex(unit.get(m.bank.size + 3)), hex(d)); assert.equal(await o.slots.stored(api, 1, 3, d), true); assert.equal(hex(await o.slots.fetch(api, 1, 3)), hex(d));
  const s = t.sequence, seq = s.setName(s.init(), 'RIFF'); seq[m.seq.length] = 5; api.send(s.slots.store(0, 7, g.ctx, seq)); await settle(200); assert.equal(await s.slots.stored(api, 0, 7, seq), true); if (s.fetch) assert.equal(hex(await s.fetch(api)), hex(seq));
  assert.equal((await t.global.fetch(api)).length, m.globalSize); if (m.patterns) assert.equal((await t.pattern.fetch(api)).length, 29);
  if (m.protectAt) { unit.global[m.protectAt] = 0; assert.equal(await def.beforeWrite(api, msgs), false); }
  assert.deepEqual(errors, []); g.disconnect?.();
});

test('Kiwi: tones between the models', () => {
  for (const a of MODELS) for (const b of MODELS) {
    const d = T(a).tone.setName(T(a).blank(), 'Same'), w = T(a).TONE.find((p) => p.key === 'cutoff'); writeParam(d, w, Math.round(w.max / 2)); const { data, report } = T(b).tone.fromCommon(T(a).tone.toCommon(d));
    assert.equal(data.length, 128); if (a === b) { assert.equal(hex(data), hex(d)); continue; }
    const x = T(b).tone.toCommon(data); assert.ok(Math.abs(x.filter.cutoff - 0.5) < 0.02, `${a.name} to ${b.name}`); assert.equal(x.osc[0].wave, 'saw', `${a.name} to ${b.name}`); assert.equal(x.osc[0].coarse, 0); assert.equal(x.name, 'Same'); assert.ok(report.mapped.length > 5);
  }
});
