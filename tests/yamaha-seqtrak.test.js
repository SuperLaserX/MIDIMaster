// Yamaha SEQTRAK: messages, simulator, memories, libraries, translators (docs/devices/yamaha-seqtrak.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-seqtrak.js';
import * as C from '../js/devices/defs/yamaha-seqtrak-common.js';
import * as S from '../js/devices/defs/yamaha-seqtrak-sound.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const ctx = { deviceId: 0, channel: 0, data: {} };
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (out) => (out ? (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) : []);
const shown = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
/** The editor's side of the wire, over a simulated unit. */
function wire(sim = def.simulate()) {
  const send = (m) => { let got = []; for (const x of list(m)) got = got.concat(sim.handle(x)); return got.map((x) => Uint8Array.from(x)); };
  const request = async (m, o) => {
    const got = send(Array.from(m));
    if (o.collect) { for (const x of got) o.collect(null, x); if (!o.complete()) throw new Error('timeout'); return got; }
    const raw = got.find((x) => o.match(null, x)); if (!raw) throw new Error('timeout');
    return { raw };
  };
  return { sim, api: { ctx, send, g: { client: { request } } } };
}

test('service messages never go out; the editor\'s own do', () => {
  for (const at of [[0x60, 0, 0], [0x7f, 0, 0], [1, 0x17, 0x37], [1, 0x1a, 0x48], [1, 0x30, 0], [1, 0x34, 0]]) {
    const raw = C.change(at, [0], ctx);
    assert.ok(def.neverSend(raw), at.join()); assert.ok(def.skipOnSend(raw)); assert.equal(def.recognise(raw), false);
  }
  assert.ok(def.neverSend([0xf0, 0x43, 0x73, 1, 0x52, 0x18, 0, 0xf7]));
  for (const o of def.objects) for (const m of o.sendAll.build(o.init(), ctx)) assert.equal(def.neverSend(m), null);
});

test('every control changes the simulated unit as the page shows', async () => {
  for (const o of def.objects) {
    const { sim, api } = wire(); let d = await o.fetch(api), count = 0;
    for (const p of o.params) {
      let v = shown(p, d);
      if (v.readOnly || v.hidden || p.effect) continue;
      const values = v.options ? [v.options[0][0], v.options.at(-1)[0]] : [paramRange(v).min, paramRange(v).max];
      for (const x of values) {
        v = shown(p, d);
        if (v.hidden || (v.options ? !v.options.some(([k]) => k === x) : x < paramRange(v).min || x > paramRange(v).max)) continue;
        const from = readParam(d, p);
        if (!writeShown(d, p, x, ctx)) continue;
        for (const m of list(o.sendParam(p, x, d, ctx, from))) sim.handle(m);
        count++;
      }
    }
    assert.deepEqual(Array.from(await o.fetch(api)), Array.from(d), o.key);
    assert.ok(count > 40, `${o.key}: ${count}`);
  }
});

test('a new effect type goes out with its settings; a new preset asks for them; undo sends them', () => {
  const o = obj('awm'), d = o.init(), type = o.params.find((p) => p.key === 'iatype'), preset = o.params.find((p) => p.key === 'iapreset');
  writeShown(d, type, type.options[5][0], ctx);
  assert.equal(list(o.sendParam(type, 0, d, ctx, 0)).length, 25);
  const kinds = (out) => list(out).slice(1).map((m) => C.parse(m).kind);
  assert.deepEqual([...new Set(kinds(o.sendParam(preset, 1, d, ctx)))], ['request']);
  assert.deepEqual([...new Set(kinds(o.sendParam(preset, 1, d, ctx, 0)))], ['change']);
});

test('a new effect type starts with its own settings, as the unit does it', () => {
  const o = obj('awm'), sim = def.simulate(), d = o.init(), type = o.params.find((p) => p.key === 'iatype'), at = C.at('awm', 0x31, 0x20), there = C.at('project', 0x31, 0x27);
  d[at + 2] = 5; d[at + 3] = 9; d[at + 4] = 9;
  for (const [code] of type.options) {
    if (!writeShown(d, type, code, ctx)) continue;
    assert.equal(d[at + 2], 0);
    const [first] = list(o.sendParam(type, code, d, ctx, 0));
    sim.handle(first);
    assert.deepEqual(Array.from(sim.project.subarray(there, there + 51)), Array.from(d.subarray(at, at + 51)));
  }
});

test('the start values are in their ranges', () => {
  for (const o of def.objects) { const d = o.init(); for (const p of o.params) { const v = shown(p, d); if (v.hidden) continue; const n = readParam(d, p); assert.ok(v.options ? v.options.some(([k]) => k === n) : n >= paramRange(v).min && n <= paramRange(v).max, `${o.key} ${p.key} = ${n}`); } }
});

test('a pattern number follows the pattern mode of the project', () => {
  const o = obj('project'), d = o.init(), p = o.params.find((x) => x.label === 'Pattern' && x.dynamic), mode = C.at('project', 0x30, 0x40) + 121;
  d[mode] = 0; assert.equal(paramRange(shown(p, d)).max, 2);
  d[mode] = 1; assert.equal(paramRange(shown(p, d)).max, 5);
});

test('whole sounds and the project go out and come back, also as files', async () => {
  const { sim, api } = wire();
  for (const key of ['awm', 'dx', 'sampler', 'project']) {
    const o = obj(key), d = o.setName ? o.setName(o.init(), 'Abcdefghijk 123') : o.init();
    if (o.name) assert.equal(o.name(d), 'Abcdefghijk 123');
    o.sendAll.build(d, ctx).forEach((m) => sim.handle(m));
    assert.deepEqual(Array.from(await o.fetch(api)), Array.from(d), key);
    const bytes = Array.from(o.toSyx(d, ctx)), msgs = []; let from = 0;
    bytes.forEach((b, i) => { if (b === 0xf0) from = i; if (b === 0xf7) msgs.push(Uint8Array.from(bytes.slice(from, i + 1))); });
    assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), `${key} file`);
  }
});

test('memories: 2032 presets by category, 2048 user sounds, 8 projects', async () => {
  let presets = 0;
  for (const key of ['awm', 'dx']) {
    const { sim, api } = wire(), s = obj(key).slots;
    for (const [b] of s.banks) if (!s.writable(b)) { presets += s.count(b); assert.equal(s.names(b).length, s.count(b)); }
    const first = s.banks[0][0], d = await s.fetch(api, first, 2);
    assert.equal(s.name(d), s.names(first)[2]);
    for (const m of s.store(100, 7, ctx, d)) sim.handle(m);
    assert.equal(await s.stored(api, 100, 7, d), true);
    assert.deepEqual(Array.from(await s.fetch(api, 100, 7)), Array.from(d));
    const names = new Map(); await s.scanBank(api, 100, (i, n) => names.set(i, n));
    assert.equal(names.get(7), s.name(d)); assert.equal(names.size, 2);
    await assert.rejects(s.fetch(api, 100, 60), /empty/);
    await assert.rejects(s.fetch(api, 100, key === 'awm' ? 1 : 0), /page/); // a sound of the other page
  }
  assert.equal(presets, 2032);
  const p = obj('project'), { api } = wire(), names = new Map();
  await p.slots.scanBank(api, 0, (i, n) => names.set(i, n));
  assert.equal(names.get(0), 'Demo 1'); assert.equal(p.name(await p.slots.fetch(api, 0, 1)), 'Demo 2');
});

test('a complete dump gives the settings, nine projects and the used memories', async () => {
  const { sim, api } = wire(), results = [];
  for (const s of def.fullDump.filter((x) => !x.run)) { // (whole projects: yamaha-seqtrak-patterns.test.js)
    const out = s.bytes(ctx), got = list(out).flatMap((m) => sim.handle(m));
    assert.ok(got.length && got.every((m) => s.accept(Uint8Array.from(m))), s.label);
    assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label);
    assert.ok(s.entry); results.push({ step: s, count: got.length, messages: got.map((m) => Uint8Array.from(m)) });
  }
  await def.afterFullDump({ ctx, client: api.g.client, results }); // the places without a sound go
  const msgs = results.flatMap((r) => r.messages);
  const items = def.libraryItems(msgs), of = (k) => items.filter((x) => x.object === k);
  assert.equal(of('project').length, 9); assert.equal(of('system').length, 1);
  assert.deepEqual([...of('awm'), ...of('dx')].map((x) => [x.bank, x.slot, x.name]), [[100, 0, 'My synth'], [100, 1, 'My DX']]);
  assert.equal(items.filter((x) => !x.object).length, 0);
});

test('the sampler page: seven pads with the names of their samples, no name of its own', async () => {
  const { api } = wire(), o = obj('sampler'), d = await o.fetch(api);
  assert.equal(o.nameField, undefined); assert.equal(o.name, undefined); assert.equal(o.sections[0].key, 'pads');
  assert.equal(C.waveNames.get(392), 'Demo tone'); // (the list of the unit, read with the page)
  const wave = (i) => o.kit.param('pads', 3, 60 + i);
  for (let i = 0; i < 7; i++) writeShown(d, wave(i), i === 6 ? 392 : 10 + i, ctx);
  const names = o.kit.maps(d, ctx)[0].kit.notes; assert.equal(names.length, 7); assert.equal(new Set(names.map((x) => x.title)).size, 7);
  assert.equal(names[6].title, 'Demo tone'); assert.match(names[0].title, /^11 [A-Z]/); assert.equal(o.kit.channel(), 10);
  for (const c of o.kit.columns) for (let i = 0; i < 7; i++) assert.ok(o.params.includes(o.kit.param('pads', c.key, 60 + i)), c.label);
});

test('changes on the unit move the page of their own track only', () => {
  const o = obj('dx'), d = o.init(), at = C.at('dx', 0x48, 0);
  assert.equal(o.receive(C.change([0x48, 9, 0], [5], ctx), d, ctx)[at], 5);
  assert.equal(o.receive(C.change([0x31, 7, 104], [5], ctx), d, ctx), null);
  assert.equal(o.receive(C.bulk([1, 0x20, 0], [0, 0, 0, 0, 0, 0], ctx), d, ctx), null);
});

test('sounds translate: exactly at home, and by their common part from other kinds', () => {
  for (const key of ['awm', 'dx']) {
    const o = obj(key), d = o.setName(o.init(), 'Home'), c = o.toCommon(d);
    assert.deepEqual(Array.from(o.fromCommon(c).data), Array.from(d));
    delete c.extra;
    const r = o.fromCommon(c);
    assert.equal(r.data.length, o.size); assert.ok(r.report.mapped.length);
    for (const wave of ['saw', 'square', 'sine', 'noise', 'rom:Piano']) {
      const x = o.fromCommon({ model: 1, kind: 'patch', osc: [{ wave, coarse: -12 }], filter: { cutoff: 0.5, resonance: 0.4 }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.6, release: 0.3 } }, effects: { reverb: { type: 'hall', level: 0.4 } } });
      assert.ok(x.data.every((v) => v < 128));
      for (const p of o.params) { const v = shown(p, x.data); if (v.hidden) continue; const n = readParam(x.data, p); assert.ok(v.options ? v.options.some(([k]) => k === n) : n >= paramRange(v).min && n <= paramRange(v).max, `${key} ${p.key} = ${n}`); }
    }
  }
  assert.equal(S.init('awm').length, C.sizeOf('awm'));
});

test('settings that the unit sets with another one are asked for; a wave of the user memory by name', () => {
  const asked = (o, key, d = o.init()) => { const p = o.params.find((x) => x.key === key); return list(o.sendParam(p, readParam(d, p), d, ctx)).slice(1).map((m) => { const x = C.parse(m); assert.equal(x.kind, 'request'); return x.at[2]; }); };
  assert.deepEqual(asked(obj('awm'), 'a0'), [1, 6, 7, 13, 28, 30, 31]);
  const pad = obj('sampler'), off = pad.params.find((p) => p.offset === C.at('sampler', 0x41, 0) + 8); assert.deepEqual(asked(pad, off.key), [58, 59]);
  const wave = pad.params.find((p) => p.offset === C.at('sampler', 0x41, 0) + 3), d = pad.init(); d[C.at('sampler', 0x41, 0) + 1] = 1;
  C.waveNames.clear(); assert.deepEqual([shown(wave, d).options.length, shown(wave, d).options[0]], [392, [0, '1 Female Count 1']]);
  C.waveNames.set(392, 'Mine'); const o = shown(wave, d).options; assert.equal(o.find(([v]) => v === 392)[1], 'Mine'); assert.equal(o[0][1], '1 Female Count 1'); C.waveNames.clear();
});

test('SEQTRAK: the contents mode is left and entered again when the unit is silent', async () => {
  const K = await import('../js/devices/defs/yamaha-seqtrak-contents.js');
  // as measured: the unit answers only when the mode changes
  const unit = (mode, dead = false) => {
    const sent = []; let answer = null;
    return { sent, send: (b) => { sent.push(b[9]); answer = dead || b[9] === mode ? null : Uint8Array.from(b); mode = b[9]; }, waitFor: (match) => new Promise((r) => { queueMicrotask(() => r(answer && match(answer) ? answer : null)); }) };
  };
  const ctx = { deviceId: 0 }, normal = unit(0), stuck = unit(1), dead = unit(0, true);
  assert.equal(await K.inContents(normal, ctx, async () => 5), 5); assert.deepEqual(normal.sent, [1, 0]);
  assert.equal(await K.inContents(stuck, ctx, async () => 5), 5); assert.deepEqual(stuck.sent, [1, 0, 1, 0]);
  await assert.rejects(K.inContents(dead, ctx, async () => assert.fail('must not run')), /did not answer/); assert.deepEqual(dead.sent, [1, 0, 1, 0, 1, 0]);
});

test('SEQTRAK: what the data list of Yamaha says: wave names, send switches, a synth offset, opening a project', async () => {
  const { WAVE_NAMES, SAMPLE_NAMES } = await import('../js/devices/defs/yamaha-seqtrak-waves.js');
  assert.deepEqual([WAVE_NAMES.length, SAMPLE_NAMES.length, WAVE_NAMES[0], WAVE_NAMES[572], WAVE_NAMES[1631], WAVE_NAMES[1632]], [2024, 392, 'CF3 Stretch Sw St', 'Sine', 'Dark Hit 1', 'Female Count 1']); assert.ok(WAVE_NAMES.every((n) => n && n.length < 45));
  const awm = obj('awm'), d = awm.init(), wave = awm.params.find((p) => p.offset === C.at('awm', 0x41, 0) + 3), set = (n) => { d[wave.offset] = n >> 7; d[wave.offset + 1] = n & 127; };
  set(41); assert.equal(shown(wave, d).options.find(([v]) => v === 41)[1], '41 EP3 Hard2'); assert.equal(awm.toCommon(d).osc[0].wave, 'rom:EP3 Hard2'); set(3000); assert.equal(shown(wave, d).options.at(-1)[0], 3000);
  const back = awm.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'rom:EP3 Hard2' }] }).data; assert.equal(readParam(back, wave), 41);
  for (const lo of [11, 15, 19]) assert.deepEqual(obj('system').params.find((p) => p.lo === lo).options.filter(([v]) => [16, 32, 64].includes(v)).map(([, l]) => l), ['Program', 'Bank', 'Control']);
  const decay = awm.params.find((p) => p.key === 'c0'); d[102] = 1; assert.ok(!shown(decay, d).hidden); d[102] = 0; assert.ok(shown(decay, d).hidden); assert.ok(!obj('dx').params.some((p) => p.label === 'Decay and release'));
  const open = async (yes) => { const out = []; await obj('project').slots.play({ confirm: async () => yes, send: (m) => out.push(m) }, 0, 5); return out; };
  assert.deepEqual(await open(false), []); assert.deepEqual(await open(true), [[0xb0, 0, 64], [0xb0, 32, 0], [0xc0, 5]]);
});
