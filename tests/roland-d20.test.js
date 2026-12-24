// Roland D-20 editor without its OS: what differs from the D-10's (tests/roland-d10.test.js), files that pass between the two, the track
// split of a dump sent back. What the D-20's own OS does: roland-la-emu.test.js, roland-d20-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const def = (await import('../js/devices/defs/roland-d20.js')).default;
const d10 = (await import('../js/devices/defs/roland-d10.js')).default;
const d110 = (await import('../js/devices/defs/roland-d110.js')).default;
const R = await import('../js/devices/defs/roland-d10-rhythm.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

async function connect() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-d20', maker: 'Roland', model: 'D-20', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); const failed = await done;
  return { g, errors, failed, api: (key) => objectApi(g, obj(key), { confirm: async () => true, toast() {} }), sim: g.transport.sim };
}

test('connects, and every page speaks of the D-20', async () => {
  const { g, errors, failed, api } = await connect();
  assert.deepEqual([errors.map(String), failed], [[], []]);
  const o = obj('d10patch'), d = await o.slots.fetch(api('d10patch'), 0, 3);
  assert.equal(o.name(d), 'Demo Patch 4');
  const texts = [def.coverage, ...def.unitSetup.flatMap((x) => Object.values(x)), def.groove.transport.unitNote, def.groove.preview.unitLabel, def.groove.patterns.note()];
  for (const x of def.objects) texts.push(typeof x.note === 'function' ? x.note(g.ctx) : x.note, x.slots?.note?.(), x.sendAll?.label);
  assert.deepEqual(texts.filter((t) => /D-10(?!0)|ROM Play|1\.02/.test(String(t))), []);
  assert.ok(texts.some((t) => /D-20/.test(t)));
  await g.disconnect?.();
});

test('no answer: the message says to leave the DATA pages; the D-10 names its old OS', async () => {
  const silent = (d, key) => obj(key, d).slots.fetch({ ctx, send() {}, g: { client: { request: async () => { throw new Error('No reply.'); } } } }, 0, 0);
  await assert.rejects(silent(def, 'd10patch'), /DATA page/);
  await assert.rejects(silent(d10, 'd10patch'), /old OS \(1\.02\)/);
});

test('tones, timbres, patches, parts and rhythm setups pass between the D-20, the D-10 and the D-110 as they are', () => {
  for (const [a, b, keys] of [[def, d10, ['patch', 'timbre', 'd10patch', 'performance', 'rhythm']], [def, d110, ['patch', 'timbre', 'rhythm']]]) for (const key of keys) for (const [x, y] of [[a, b], [b, a]]) {
    const o = obj(key, x), d = o.init();
    // the D-110 has eight outputs where these have a reverb switch: with it, start values only
    if (x === d10 || y === d10) for (const p of o.params) if (!/Partial Reserve/.test(p.label)) writeParam(d, p, p.options ? p.options.at(-1)[0] : p.max);
    const got = obj(key, y).fromSyx((() => { const s = o.toSyx(d, ctx), out = []; for (const v of s) { if (v === 0xf0) out.push([]); out.at(-1).push(v); } return out.map((m) => Uint8Array.from(m)); })());
    assert.deepEqual(Array.from(got), Array.from(d), key);
  }
  assert.ok(def.deviceIds.includes('roland-d10') && d10.deviceIds.includes('roland-d20') && d110.deviceIds.includes('roland-d20'));
  const o = obj('patch'), d = o.init(); for (const p of o.params) assert.equal(readParam(d, p), readParam(obj('patch', d10).init(), p), p.label);
});

test('the rhythm track: its length travels on its own, also when a dump is sent back', () => {
  const sent = [];
  const write = (at, d) => (d.length ? [[at, Array.from(d)]] : []);
  assert.deepEqual(R.trackMessages(write, 100, R.buildTrack([32, 33, 34])), [[100, [3, 0]], [102, [32, 33, 34]]]);
  const raw = def.groove.songs.write({ ctx, send: (m) => sent.push(...m) }, 0, { steps: [{ pattern: 32, repeats: 3 }] });
  assert.ok(raw);
  assert.deepEqual(sent.map((m) => m.slice(5, -2)), [[0x0c, 0, 0, 3, 0], [0x0c, 0, 2, 32, 32, 32]]);
  const sum = (b) => (128 - (b.reduce((a, x) => a + x, 0) & 127)) & 127;
  const dt = (...b) => Uint8Array.from([0xf0, 0x41, 0x10, 0x16, 0x12, ...b, sum(b), 0xf7]);
  assert.deepEqual(def.rewriteOnSend(dt(0x0c, 0, 0, 3, 0, 32, 33, 34)).map((m) => Array.from(m)), [Array.from(dt(0x0c, 0, 0, 3, 0)), Array.from(dt(0x0c, 0, 2, 32, 33, 34))]);
  for (const b of [[0x0c, 0, 0, 3, 0], [0x0c, 2, 0, 1, 2, 3], [0x0a, 0, 0, 3, 0, 1]]) assert.equal(def.rewriteOnSend(dt(...b)), null);
});
