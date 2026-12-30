// Sonicware SmplTrek editor (js/devices/defs/sonicware-smpltrek*.js): kit files, the SD card, the controllers and what they are called, the
// demo unit and the translator. Against the unit's own system: sonicware-smpltrek-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { demoFiles } from '../js/devices/defs/sonicware-smpltrek.js';
import * as F from '../js/devices/defs/sonicware-smpltrek-files.js';
import * as P from '../js/devices/defs/sonicware-smpltrek-params.js';
import * as C from '../js/devices/defs/sonicware-smpltrek-card.js';
import * as M from '../js/devices/defs/sonicware-smpltrek-control.js';
import * as X from '../js/devices/defs/sonicware-smpltrek-translate.js';
import { demoWaves } from '../js/devices/defs/sonicware-smpltrek-samples.js';
import { INSERT, SEND, MASTER } from '../js/devices/defs/sonicware-smpltrek-data.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { readAudio, wavBytes } from '../js/core/sample/file.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { change } from './helpers/app-order.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), ctx = { channel: 0 };
const [KIT, PROJECT, TRACKS] = def.objects, par = (o, key) => o.params.find((p) => p.key === key), shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const set = (d, k, v) => writeParam(d, shown(d, par(KIT, k)), v), get = (d, k) => readParam(d, par(KIT, k));
const device = () => ({ objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, emit() {}, setBusy() {}, on() {} });
const send = (o, d, key, v) => { const out = []; change(o, par(o, key), v, d, ctx, (m) => out.push(Array.from(m))); return out; };

test('SmplTrek: a kit file there and back, with its sounds; damaged and other files refused', () => {
  const w = demoWaves(), d = F.makeKit('My kit'); F.setPath(d, 2, 'SmplTrek/Pool/Audio/Bell.wav'); F.setSound(d, 2, w['Bell.wav']); const f = F.writeKit(d);
  assert.equal(f.length, 16 + 16 + F.KIT + 16 + ((w['Bell.wav'].length + 3) & ~3)); assert.equal(new DataView(f.buffer).getUint32(12, true), 2); assert.ok(F.isKitFile(f));
  const r = F.readKit(f, 'x/My kit.stk'); eq(r, d); eq(F.soundOf(r, 2), w['Bell.wav']); eq(F.writeKit(r), f); assert.deepEqual(F.missing(r), []);
  const other = Uint8Array.from(f); other[0] = 0; for (const x of [other, f.subarray(1), f.subarray(0, 3000), new Uint8Array(0)]) { assert.throws(() => F.readKit(x)); assert.equal(F.isKitFile(x), false); }
  assert.equal(def.files[0].identify(f).name, 'SmplTrek kit'); assert.equal(def.files[0].identify(other), null); assert.equal(F.cleanName('a/b:c*  '), 'abc');
});

test('SmplTrek: every value of a kit is read back as written', () => {
  const base = F.makeKit(); assert.equal(new Set(KIT.params.map((p) => p.key)).size, KIT.params.length);
  for (const p of KIT.params) { const q = shown(base, p), { min, max } = paramRange(q); for (const v of q.options ? q.options.map(([x]) => x) : [min, max, Math.floor((min + max) / 2)]) { const d = Uint8Array.from(base); writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); } }
  const d = F.makeKit(); set(d, 'p3.pan', -5); assert.equal(formatParam(par(KIT, 'p3.pan'), -5), 'L5'); set(d, 'p14.reverse', 1); assert.equal(new DataView(d.buffer).getUint16(0x106a, true), 1 << 14); set(d, 'pad', 14); assert.equal(get(d, 'pad.reverse'), 1);
  const k = KIT.kit, maps = k.maps(d); assert.equal(maps[0].kit.notes.length, 15); for (const c of k.columns) assert.ok(k.param('pads', c.key, 36), c.key); assert.equal(k.param('pads', 'level', 60), null);
});

test('SmplTrek: the card: kits, samples and projects; a kit is written into the pool only, after a question, and can be put back', async () => {
  const files = demoFiles(), g = device(), c = await C.memoryCard({ ...files, 'Preset/Kit/House.stk': files['Pool/Kit/Demo Kit.stk'], 'Project/Demo/Config': (() => { const b = new Uint8Array(64); [...'STPJ'].forEach((x, i) => { b[i] = x.charCodeAt(0); }); [...'PJST'].forEach((x, i) => { b[16 + i] = x.charCodeAt(0); }); new DataView(b.buffer).setUint32(40, 1205, true); return b; })() });
  C.setCard(g, c); assert.deepEqual(c.kits.map((k) => [k.path, k.preset]), [['SmplTrek/Pool/Kit/Demo Kit.stk', false], ['SmplTrek/Preset/Kit/House.stk', true]]); assert.equal(c.waves.length, 5);
  assert.deepEqual(c.projects.map((p) => [p.name, p.tempo, p.waves.length]), [['Demo', 120.5, 1]]);
  const path = 'SmplTrek/Pool/Kit/Demo Kit.stk', was = await c.read(path), d = await C.openKit(g, path); eq(F.writeKit(d), was);
  const o = shown(d, par(KIT, 'p9.sound')).options; assert.ok(o.some(([, t]) => t === 'Bell')); set(d, 'p9.sound', o.find(([, t]) => t === 'Bell')[0]); assert.equal(F.pathOf(d, 9), 'SmplTrek/Pool/Audio/Bell.wav'); assert.deepEqual(F.missing(d), [9]);
  let asked = '', yes = false; const box = (name) => ({ form: async (_t, [f]) => ({ name: name ?? f.value }), confirm: async (_t, m) => { asked = m; return yes; } });
  assert.equal(await C.saveKit(g, d, box()), null); assert.match(asked, /Demo Kit/); eq(await c.read(path), was);
  yes = true; assert.equal(await C.saveKit(g, d, box()), 'Demo Kit'); const now = F.readKit(await c.read(path)); eq(F.soundOf(now, 9), demoWaves()['Bell.wav']);
  assert.equal(await C.putBack(g), 'Demo Kit.stk'); eq(await c.read(path), was); assert.equal(await C.putBack(g), null);
  assert.equal(await C.saveKit(g, d, { ...box('New one'), confirm: async () => assert.fail('nothing to replace') }), 'New one'); assert.equal(c.kits.length, 3);
  await assert.rejects(c.write('SmplTrek/Preset/Kit/House.stk', was), /pool only/); const write = c.write; c.write = async (p, b) => write(p, b.slice(0, 100)); await assert.rejects(C.saveKit(g, d, box()), /not the one written/); c.write = write;
  F.setPath(d, 5, 'SmplTrek/Pool/Audio/Gone.wav'); await assert.rejects(C.saveKit(g, d, box()), /pad 6: Gone\.wav/);
  await assert.rejects(C.openFolder(memoryDir('Pictures', { 'a.txt': new Uint8Array(1) })), /No SmplTrek folder/); C.setCard(g, null);
});

test('SmplTrek: sounds for pads: WAV as it is where the unit plays it, others changed, long ones refused', async () => {
  const make = (rate, bits, s, ch = 1) => wavBytes({ channels: Array.from({ length: ch }, () => Float32Array.from({ length: Math.round(rate * s) }, (_x, i) => Math.sin(i / 9) / 2)), rate, bits });
  const good = make(44100, 24, 0.2, 2); eq(await C.padSound(good, 'a.wav'), good); const low = readAudio(await C.padSound(make(22050, 16, 0.2), 'b.wav')); assert.deepEqual([low.rate, low.bits, low.channels.length], [48000, 16, 1]); assert.ok(Math.abs(low.channels[0].length - 9600) < 4);
  await assert.rejects(C.padSound(make(48000, 16, 5.6), 'c.wav'), /5\.4/); await assert.rejects(C.padSound(make(48000, 16, 2.8, 2), 'd.wav'), /2\.7/);
});

test('SmplTrek: the effects: names, values and the controllers of every type', () => {
  assert.deepEqual([INSERT.length, SEND.length, MASTER.length], [20, 11, 5]);
  for (const [k, , list, step, cc] of M.UNITS) list.forEach(([name, parts], i) => {
    const d = M.project.init(); assert.deepEqual(send(PROJECT, d, `${k}.type`, i * step), [[0xbd, cc + 1, i * step]], name);
    parts.forEach((x, n) => {
      const key = `${k}.p${n + 1}`, v = shown(d, par(PROJECT, key)); if (!x) { assert.equal(v.hidden, true, `${name} ${n}`); return; }
      assert.equal(v.label, x[0]); assert.equal(formatParam(v, readParam(d, v)), '?', `${name} ${x[0]}`); const values = Array.isArray(x[1]) ? x[1].map(([w]) => w) : [0, 63, 64, 127];
      for (const w of values) { const e = Uint8Array.from(d); assert.deepEqual(send(PROJECT, e, key, w), [[0xbd, cc + 2 + n, w]], `${name} ${x[0]} ${w}`); const q = shown(e, par(PROJECT, key)); if (Array.isArray(x[1])) { assert.equal(formatParam(q, w), x[1].find(([y]) => y === w)[1]); assert.equal(q.options.length, x[1].length); } }
    });
  });
  const d = M.project.init(); send(PROJECT, d, 'ins.type', 15); send(PROJECT, d, 'ins.p3', 41); send(PROJECT, d, 'ins.type', 20); assert.equal(M.project.known(d, 'ins.p3'), false, 'another type: its values are not known');
  assert.deepEqual([0, 62, 63, 64, 65, 127].map(M.centre), [-63, -1, 0, 0, 1, 63]);
});

test('SmplTrek: the tracks: channels, pan, EQ and pitch as the unit takes them', () => {
  const d = M.tracks.init(); assert.deepEqual(send(TRACKS, d, 't9.level', 90), [[0xb9, 61, 90]]); assert.deepEqual(send(TRACKS, d, 't12.pan', 0), [[0xbc, 62, 0]]); assert.deepEqual(send(TRACKS, d, 't0.mute', 127), [[0xb0, 64, 127]]); assert.equal(par(TRACKS, 't10.pitch'), undefined);
  assert.deepEqual([0, 62, 63, 64, 65, 127].map(M.pan), ['L63', 'L1', 'CTR', 'CTR', 'R1', 'R63']); const pan = par(TRACKS, 't1.pan'); for (const v of [0, 20, 64, 100, 127]) assert.equal(pan.parse(M.pan(v)), v);
  assert.deepEqual([0, 1, 32, 63, 64, 65, 127].map(M.cents), [-1200, -1182, -596, -10, 0, 28, 1200]); const pitch = par(TRACKS, 't1.pitch'); assert.equal(pitch.parse('-1200 cents'), 0); assert.equal(pitch.parse('0'), 64);
  assert.equal(shown(d, par(TRACKS, 't0.amount')).label, 'Amount'); send(TRACKS, d, 't0.eq', 21); send(TRACKS, d, 't0.amount', 64); const q = shown(d, par(TRACKS, 't0.amount')); assert.equal(q.label, 'Gain'); assert.equal(formatParam(q, 64), '0'); assert.equal(q.parse('+10'), 74); assert.equal(q.parse('-10'), 53); send(TRACKS, d, 't0.eq', 101); assert.equal(formatParam(shown(d, par(TRACKS, 't0.amount')), 64), '64');
});

test('SmplTrek: the transport goes out on the project channel; nothing is asked of the unit', async () => {
  const out = [], api = { ctx, send: (m) => out.push(m), form: async (_t, [f]) => ({ [f.key]: f.options.at(-1).value }) }; for (const a of PROJECT.actions.slice(-3)) await a.run(api); await TRACKS.actions.at(-1).run(api);
  assert.deepEqual(out, [[0xbd, 30, 127], [0xbd, 30, 0], [0xbd, 31, 15], [0xbc, 60, 127]]); assert.equal(shown(M.project.init(), par(PROJECT, 'ins.p1')).hidden, true); assert.deepEqual(def.requests, []); assert.equal(def.recognise(Uint8Array.of(0xf0, 0, 0x48, 4, 0xf7)), false);
  const s = def.simulate(); assert.ok(s.state.project && s.state.tracks);
});

test('SmplTrek: a kit to the shared model and back', () => {
  const d = F.readKit(demoFiles()['Pool/Kit/Demo Kit.stk'], 'Demo Kit'), c = X.toCommon(d); assert.equal(c.kind, 'rhythm'); assert.equal(c.notes.length, 5); const r = X.fromCommon(c); assert.equal(get(r.data, 'p2.pan'), 20); assert.equal(get(r.data, 'p3.choke'), 1); assert.equal(get(r.data, 'p4.send'), 60);
});
