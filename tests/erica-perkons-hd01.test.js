// The Perkons HD-01 editor's data, messages, files, texts and translator. Its own program is run in erica-perkons-hd01-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { simulate, settings, _test } from '../js/devices/defs/erica-perkons-hd01.js';
import * as D from '../js/devices/defs/erica-perkons-hd01-data.js';

const [kit, patterns, setup] = def.objects, multi = () => { const s = D.initSetup(); s[0x1d] = 1; return s; };
const ctx = (s = D.initSetup(), channel = 2) => ({ channel, data: { setup: s } });
const set = (d, key, v) => { const p = D.BY_KEY.get(key); if (p.set) p.set(d, v); else d[p.offset] = v; return p; };
const get = (d, key, c) => { const p = D.BY_KEY.get(key); return p.get ? p.get(d, c) : d[p.offset]; };

test('controls: 44 live, 32 depths, 9 of the LFO and the delay; unique, on a page, with their own texts', () => {
  assert.equal(D.PARAMS.filter((p) => p.voice != null).length, 44); assert.equal(D.PARAMS.filter((p) => p.group === 'LFO to').length, 32); assert.equal(D.PARAMS.length, 85);
  for (const o of [kit, setup]) { assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); for (const p of o.params) { assert.ok(o.layout.some((l) => l.group === p.group) && o.sections.some((s) => s.key === p.section), p.key); if (p.options) assert.equal(new Set(p.options.map((x) => x[1])).size, p.options.length, p.key); } }
});

test('messages: SINGLE on the page\'s channel, MULTI on each voice\'s, own numbers', () => {
  const d = D.initKit(), send = (key, v, c) => { const p = set(d, key, v); return kit.sendParam(p, v, d, c); };
  assert.deepEqual(send('tune1', 100, ctx()), [[0xb2, 70, 100]]);
  assert.deepEqual(send('level4', 127, ctx()), [[0xb2, 110, 127]]);
  assert.deepEqual(send('filter2', 2, ctx()), [[0xb2, 91, 126]]);
  assert.deepEqual(send('p23', 7, ctx(multi())), [[0xb2, 73, 7]]);
  assert.deepEqual(send('send4', 7, ctx(multi())), [[0xb3, 76, 7]]);
  const s = D.initSetup(); s[D.DEVICE + 11 + D.ID.DECAY] = 20;
  assert.deepEqual(send('decay2', 9, ctx(s)), [[0xb2, 20, 9]]);
  assert.deepEqual(send('mtune1', 3, ctx()), [], 'a depth goes with files only');
  assert.equal(kit.sendAll.build(d, ctx()).length, 44);
  assert.deepEqual(patterns.params[0].send(63, ctx()), [0xc2, 63]); assert.deepEqual(patterns.params[0].send(3, ctx(multi())), [0xc0, 3]);
});

test('the simulator ends with the kit sent, in both modes', () => {
  for (const s of [D.initSetup(), multi()]) {
    const u = simulate({ channel: 2, setup: s }), d = D.initKit();
    D.PARAMS.filter((p) => p.voice != null).forEach((p, i) => p.set(d, p.options ? p.options[i % 3][0] : (i * 37) % 128));
    for (const m of kit.sendAll.build(d, ctx(s))) assert.deepEqual(u.handle(m), []);
    assert.deepEqual(u.state.edit.slice(0, 88), d.slice(0, 88));
    u.handle([0xb9, 70, 1]); assert.deepEqual(u.state.edit.slice(0, 88), d.slice(0, 88));
    u.handle(patterns.params[0].send(9, ctx(s))); assert.equal(u.state.pattern, 9);
  }
});

test('follows the unit\'s knobs and switches', async () => {
  let hear; const emitted = [], g = { channel: 0, objectData: { setup: D.initSetup() }, transport: { on: (_e, f) => { hear = f; return () => {}; } }, emit: (...a) => emitted.push(a) };
  g.ctx = { channel: 0, data: g.objectData };
  assert.deepEqual(def.status(g), []); assert.deepEqual(def.status(g), []);
  hear([0xb0, 83, 90]); hear([0xb0, 80, 63]); hear([0xb5, 70, 1]); hear([0x90, 36, 100]);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(get(g.objectData.kit, 'p12'), 90); assert.equal(get(g.objectData.kit, 'filter1'), 1); assert.deepEqual(emitted, [['object', 'kit']]);
});

test('kit files: both ways, a finer value kept until it is changed, others refused', () => {
  const d = D.initKit(); D.putWord(d, 0, 0, 33001); set(d, 'mcutoff3', 8); set(d, 'lsync', 1); set(d, 'bshort', 1);
  assert.deepEqual(D.fromFile(D.toFile(d)), d);
  set(d, 'tune1', get(d, 'tune1')); assert.equal(D.word(d, 0, 0), 33001); set(d, 'tune1', 3); assert.equal(D.word(d, 0, 0), 1548);
  const [it] = def.readFile('BANKS/02/KITS/05.KIT', D.toFile(d));
  assert.equal(it.name, 'Bank 2 Kit 5'); assert.deepEqual(it.data, d);
  assert.equal(def.readFile('05.KIT', D.toFile(d).slice(0, 90)), null); assert.equal(def.readFile('05.bin', D.toFile(d)), null); assert.equal(def.readFile('a.kit', new Uint8Array(200)), null);
});

test('settings files: both ways; what is out of range stays; the browser keeps the settings', () => {
  const s = multi(); s[0] = 2; s[0x1e] = 9; s[0x23] = 60; s[0x12] = 16; s[D.DEVICE] = 3; s[D.DEVICE + D.TABLE + 43] = 119;
  let d = D.initSetup();
  for (const f of D.FILES) { const r = D.readSettings(f, D.settingsFile(f, s, 11), d); assert.equal(r.what, f); assert.equal(r.channel, f === D.FILES[0] ? 11 : null); d = r.data; }
  assert.deepEqual(d, s);
  const odd = D.readSettings('device.json', '{"midi-mode":"MULTI","accent":True,"clock-in-ppqn":3,"midi-channel":{"voice1":99}}', D.initSetup());
  assert.equal(odd.data[5], 1); assert.equal(odd.data[1], 4); assert.equal(odd.data[0x1e], 0); assert.equal(odd.channel, null);
  assert.equal(D.readSettings('x.json', '{"a":1}', d), null); assert.equal(D.readSettings('x.json', 'no', d), null);
  const box = new Map(), before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) } });
  try { setup.params[0].after(s); assert.deepEqual(settings(), s); box.set(_test.STORE, '[1]'); assert.deepEqual(settings(), D.initSetup()); } finally { if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage; }
});

test('texts go by the algorithm, the mode, SYNC and the settings', () => {
  const d = D.initKit(), place = (key, n) => set(d, key, D.switchFor(n - 1)), label = (key, c = ctx()) => D.BY_KEY.get(key).dynamic(d, c);
  place('algo3', 3); place('mode3', 1); assert.equal(label('p13').label, 'Edge');
  place('mode3', 3); assert.equal(label('p13').label, 'Waveform'); assert.equal(label('p23').options.length, 12);
  for (const [v, text] of D.CHORDS) { set(d, 'p23', v); assert.equal(get(d, 'p23'), v, text); }
  assert.deepEqual(label('mode3').options.map((x) => x[1]), ['1 Mode 1', '2 Mode 2', '3 Chord']);
  place('algo4', 2); place('mode4', 1); assert.equal(label('p14').label, 'Timbre'); place('mode4', 2); assert.equal(label('p24').label, 'Noise/tone mix');
  place('algo4', 3); assert.equal(label('p24').label, 'Attack'); const cut = D.initSetup(); cut[0x10] = 1; assert.equal(label('p24', ctx(cut)).label, 'Sample start');
  assert.match(label('lrate').format(127), /^20.0 Hz$/); set(d, 'lsync', 1); assert.deepEqual(label('lrate').options.map((x) => x[1]), ['÷8', '÷4', '÷2', '×1', '×2', '×4', '×8']);
  for (const [v] of label('lrate').options) { set(d, 'lrate', v); assert.equal(get(d, 'lrate'), v); }
  assert.equal(label('btime').format(127), '1000 ms'); const s = D.initSetup(); s[0x0d] = 1; assert.equal(label('btime', ctx(s)).options.length, 17);
  assert.equal(def.describe([0xb0, 81, 127]), 'Perkons Voice 2 TUNE 10.0'); assert.equal(def.describe([0xb0, 80, 63]), 'Perkons Voice 1 VCF 1');
});

test('the Voices table finds its settings by their labels', () => {
  for (let i = 0; i < 4; i++) assert.deepEqual(kit.multi.columns.map((c) => D.PARAMS.find((p) => p.section === `v${i + 1}` && p.label === c.params[0]).key), ['level', 'cutoff', 'drive', 'send'].map((k) => k + (i + 1)));
});

test('translator: exact within the model; close through the shared one; one sound and foreign drums', () => {
  const d = D.initKit(), c = kit.toCommon(d);
  assert.equal(c.notes.length, 4); assert.deepEqual(kit.fromCommon(c, null).data, d);
  const { extra: _x, ...open } = c, back = kit.fromCommon(open, D.initKit()).data;
  for (const k of ['tune1', 'tune2', 'decay1', 'decay3', 'decay4', 'p21', 'cutoff4', 'filter4', 'level1', 'level4', 'algo1', 'algo4']) assert.ok(Math.abs(get(back, k) - get(d, k)) <= 1, `${k} ${get(back, k)} ${get(d, k)}`);
  const one = kit.fromCommon({ model: 1, kind: 'patch', name: 'Zap', osc: [{ wave: 'saw', coarse: -12, level: 1 }], filter: { type: 'hpf', cutoff: 0.5 }, amp: { level: 1, env: { attack: 0, decay: 0.5, sustain: 0 } } }, null).data;
  assert.equal(get(one, 'filter1'), 1); assert.equal(get(one, 'tune1'), 48); assert.equal(get(one, 'decay1'), 64); assert.equal(get(one, 'level2'), get(d, 'level2'));
  const r = kit.fromCommon({ model: 1, kind: 'rhythm', name: 'X', notes: [46, 38, 36, 45, 49].map((note) => ({ note, sound: { osc: [{ wave: 'noise', level: 1 }], amp: { env: { decay: note / 100 } } } })) }, null);
  assert.equal(get(r.data, 'decay4'), 58); assert.equal(get(r.data, 'decay3'), 48); assert.equal(get(r.data, 'decay1'), 46); assert.ok(r.report.dropped.some((x) => /four voices/.test(x)));
});
