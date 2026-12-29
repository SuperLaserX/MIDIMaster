// Teenage Engineering OP-1 (teenage-op1*.js): patch and kit files, all made up here. No program and no file of a unit is in this test:
// it proves that a file keeps what the editor does not know, not that an OP-1 loads it. Published files, where they are on this
// computer (re/te/op1/files), go through once more at the end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/teenage-op1.js';
import * as F from '../js/devices/defs/teenage-op1-file.js';
import { readParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import { wavBytes, readAudio } from '../js/core/sample/file.js';

const latin = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0)), text = (b) => Buffer.from(b).toString('latin1'), eq = (a, b, what) => assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0, what);
const u32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255], chunk = (id, body) => [...latin(id), ...u32(body.length), ...body, ...(body.length & 1 ? [0] : [])];
const RATE = [0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0], many = (n, v) => Array(n).fill(v), wave = (n) => Int16Array.from({ length: n }, (_, i) => Math.round(9000 * Math.sin(i / 9)) - (i % 5));
/** An AIFF file around `json`. o: { little, channels, bits, before: [chunks], after: [chunks], tail } */
function aiff(json, values, { little = true, channels = 1, bits = 16, before = [], after = [], tail = '\n' } = {}) {
  const pcm = [...values].flatMap((v) => (little ? [v & 255, (v >> 8) & 255] : [(v >> 8) & 255, v & 255]));
  const body = [...latin(little ? 'AIFC' : 'AIFF'), ...(little ? chunk('FVER', [0xa2, 0x80, 0x51, 0x40]) : []), ...chunk('COMM', [0, channels, ...u32(values.length / channels), 0, bits, ...RATE, ...(little ? [...latin('sowt'), 3, 97, 98, 99] : [])]), ...before.flat(), ...chunk('APPL', latin(`op-1${json}${tail}`)), ...chunk('SSND', [...many(8, 0), ...pcm]), ...after.flat()];
  return Uint8Array.from([...latin('FORM'), ...u32(body.length), ...body]);
}
const lists = (kind, more = {}) => Object.fromEntries(F.LISTS[kind].map(([k, n], j) => [k, more[k] ?? Array.from({ length: n }, (_, i) => 100 * j + i)]));
const synthData = (more = {}) => ({ adsr: [64, 700, 1200, -90, 2048, 64, 4000, 4001], base_freq: 440.0625, fx_active: true, fx_params: many(8, 5), fx_type: 'grid', knobs: [1, -2, 3, -4, 5, 6, 7, 8], lfo_active: false, lfo_params: many(8, 9), lfo_type: 'value', name: 'my sound', octave: -1, synth_version: 2, type: 'sampler', ...more });
const kitData = (more = {}) => ({ drum_version: 2, ...lists('drum', { start: many(24, 0), end: many(24, 99 * F.UNIT), playmode: many(24, 8192), reverse: many(24, 8192), volume: many(24, 8192), pitch: many(24, 0) }), fx_active: false, fx_type: 'delay', lfo_active: false, lfo_type: 'tremolo', name: 'my kit', octave: 0, type: 'drum', ...more });
const by = (o, key) => o.params.find((p) => p.key === key), jsonOf = (b) => { const s = text(b), i = s.indexOf('op-1') + 4; return s.slice(i, s.indexOf('}', i) + 1); };
const bench = (data, files = []) => { const out = { said: [], saved: [] }; const api = { data, g: { setObjectData: (k, d) => { out.key = k; api.data = d; } }, toast: (t) => out.said.push(t), form: async () => out.form, pickFiles: async () => files, download: (b, n) => out.saved.push([b, n]) }; return { api, out }; };
const file = (name, bytes) => { const f = new Blob([bytes]); f.name = name; return f; }, run = (o, label, api) => o.actions.find((a) => a.label === label).run(api);

test('a file that is not changed is saved byte for byte, with everything the editor does not know', () => {
  for (const [json, o] of [
    [JSON.stringify(synthData()), {}], [JSON.stringify(kitData()), {}], [JSON.stringify(synthData()), { little: false }],
    ['{ "mystery" : {"a":[1,"]}",{"b":null}], "t":"\\"x"},\t"later":1.50e2,' + JSON.stringify(synthData()).slice(1), { before: [chunk('NAME', latin('odd')), chunk('XYZ ', [1, 2, 3])], after: [chunk('APPL', latin('othrdata')), chunk('ANNO', latin('end'))], tail: '\n  \0' }],
  ]) {
    const b = aiff(json, wave(200), o), d = F.read(b); eq(F.write(d), b);
    F.putName(d, `${F.nameOf(d)}xyz`); d[2] ^= 1; const c = F.write(d); assert.notEqual(c.length, b.length); const back = F.read(c); assert.equal(F.nameOf(back).slice(-3), 'xyz'); assert.equal(new DataView(c.buffer).getUint32(4) + 8, c.length);
    F.putName(back, F.nameOf(back).slice(0, -3)); back[2] ^= 1; eq(F.write(back), b, 'changed and changed back'); assert.deepEqual([...F.sound(back)], [...wave(200)]);
  }
});
test('one setting changes one number in the text', () => {
  for (const o of [T.synth, T.drum]) {
    const json = JSON.stringify(o === T.synth ? synthData() : kitData()), b = aiff(json, wave(120)); let count = 0;
    for (const p of o.params) {
      const d = F.read(b); if (p.readOnly) { assert.equal(typeof formatParam({ ...p, ...p.dynamic(d) }, 0), 'string'); continue; }
      const was = readParam(d, p), v = p.options ? p.options.map(([x]) => x).find((x) => x !== was) : was + 7; writeShown(d, p, v); assert.equal(readParam(d, p), v, p.key); const again = F.read(F.write(d)); assert.equal(readParam(again, p), v, p.key); count++;
      const x = JSON.parse(json), y = JSON.parse(jsonOf(F.write(d))), flat = (j) => Object.entries(j).flatMap(([k, l]) => (Array.isArray(l) ? l.map((e, i) => [`${k}.${i}`, e]) : [[k, l]])), one = flat(x), two = flat(y); assert.equal(one.filter(([, e], i) => e !== two[i][1]).length, 1, p.key);
    }
    assert.ok(count > 30);
  }
});
test('values that have no name are shown as numbers and kept', () => {
  const d = F.read(aiff(JSON.stringify(synthData({ octave: 5, adsr: [1, 2, 3, 4, 6140, 6, 7, 8] })), wave(10))), p = by(T.synth, 'adsr5'), o = by(T.synth, 'octave');
  assert.equal(formatParam({ ...p, ...p.dynamic(d) }, readParam(d, p)), 'Other (6140)'); assert.equal(formatParam({ ...o, ...o.dynamic(d) }, 5), 'Other (5)'); for (const o of [T.synth, T.drum]) for (const q of o.params) { assert.equal(!!q.dynamic(o.init()).hidden, !/^nofile/.test(q.key), `no file open: ${q.key}`); if (/^nofile/.test(q.key)) assert.ok(q.dynamic(d).hidden); }
  assert.throws(() => F.write(T.synth.init()), /Open a file/);
});
test('files that do not fit are refused', () => {
  const ok = JSON.stringify(synthData()), bad = (json, re, o, cut) => assert.throws(() => { const b = aiff(json, wave(40), o); F.read(cut ? b.slice(0, cut) : b); }, re);
  bad(ok, /stereo/, { channels: 2 }); bad(ok, /16-bit/, { bits: 24 }); bad(ok, /damaged/, {}, 200); assert.throws(() => F.read(latin('RIFF....WAVE')), /not an AIFF/); assert.throws(() => F.read(wavBytes({ channels: [new Float32Array(9)], rate: 44100 })), /not an AIFF/);
  bad(ok, /more than once/, { after: [chunk('SSND', many(8, 0))] }); bad('{"a":1', /cannot be read/); bad(`{"name":"x",${ok.slice(1)}`, /twice/); bad(JSON.stringify(synthData({ synth_version: 3 })), /version 3/); bad(JSON.stringify(synthData({ knobs: [1, 2] })), /unknown knobs/);
  bad(JSON.stringify(synthData({ adsr: [1.5, 2, 3, 4, 5, 6, 7, 8] })), /unknown adsr/); bad(JSON.stringify(kitData({ pitch: many(23, 0) })), /unknown pitch/); bad(JSON.stringify({ ...synthData({ type: 'dbox' }), drum_version: 1 }), /D-Box/); const x = synthData(); delete x.octave; bad(JSON.stringify(x), /no octave/);
  const plain = aiff(ok, wave(40)); plain.set(latin('mine'), text(plain).indexOf('op-1')); assert.throws(() => F.read(plain), /no OP-1 patch/);
});
test('positions of a key: 4058 a frame, 7FFFFFFEh for 12 seconds', () => {
  assert.equal(Math.round(0x7ffffffe / (12 * 44100)), F.UNIT); const d = F.read(aiff(JSON.stringify(kitData({ start: [97643143, ...many(23, 0)] })), wave(100))), p = by(T.drum, 'start1'); assert.equal(readParam(d, p), 24062); assert.equal(formatParam(p, 44100), '1.0000 s'); assert.equal(p.parse('0,5 s'), 22050);
  writeShown(d, p, 24062); assert.equal(F.int(d, F.listAt('drum', 'start')), 97643143, 'the same frame keeps its number'); writeShown(d, p, 9e9); assert.ok(F.int(d, F.listAt('drum', 'start')) <= 0x7ffffffe);
});
test('samples as WAV, both ways', async () => {
  const s = wave(1000), b = aiff(JSON.stringify(kitData({ start: [0, 300 * F.UNIT, ...many(22, 0)], end: [299 * F.UNIT, 999 * F.UNIT, ...many(22, 5 * F.UNIT)] })), s); let { api, out } = bench(F.read(b)); out.form = { n: 'all' };
  await run(T.drum, 'Save as WAV', api); const wav = out.saved[0][0]; assert.equal(out.saved[0][1], 'my kit.wav'); assert.deepEqual([...await T.values(file('a.wav', wav))], [...s]);
  out.form = { n: '1' }; await run(T.drum, 'Save as WAV', api); assert.equal(readAudio(out.saved[1][0]).frames, 700);
  ({ api, out } = bench(F.read(b), [file('a.wav', wav)])); await run(T.drum, 'Load WAV', api); eq(F.write(api.data), b, 'the same sound gives the same file');
  ({ api, out } = bench(F.read(b), [file('b.wav', T.wavOf(wave(400)))])); await run(T.drum, 'Load WAV', api); assert.match(out.said[0], /shorter: 1 keys/); let d = F.read(F.write(api.data)); assert.deepEqual([F.frameOf(d, 'start', 1), F.frameOf(d, 'end', 1), F.frameOf(d, 'end', 0), F.sound(d).length], [300, 399, 299, 400]);
  ({ api, out } = bench(F.read(b), [file('10.wav', T.wavOf(wave(50))), file('2.wav', T.wavOf(wave(70)))])); await run(T.drum, 'Kit from WAV files', api); d = F.read(F.write(api.data)); assert.deepEqual([0, 1, 23].flatMap((i) => [F.frameOf(d, 'start', i), F.frameOf(d, 'end', i)]), [0, 69, 70, 119, 70, 119]); assert.equal(JSON.parse(jsonOf(F.write(d))).volume[3], 8192);
  ({ api } = bench(F.read(b), [file('long.wav', T.wavOf(new Int16Array(13 * 44100)))])); await assert.rejects(run(T.drum, 'Load WAV', api), /12 seconds/); assert.equal((await T.values(file('s.wav', wavBytes({ channels: [new Float32Array(48000), new Float32Array(48000)], rate: 48000, bits: 24 })))).length, 44100);
});
test('a synth patch takes only a sound of the same length, and only for the sampler', async () => {
  const b = aiff(JSON.stringify(synthData()), wave(80)), one = bench(F.read(b), [file('a.wav', T.wavOf(wave(80).reverse()))]); await run(T.synth, 'Load WAV', one.api); assert.deepEqual([...F.sound(F.read(F.write(one.api.data)))], [...wave(80).reverse()]);
  await assert.rejects(run(T.synth, 'Load WAV', bench(F.read(b), [file('a.wav', T.wavOf(wave(81)))]).api), /as long as/); const fm = bench(F.read(aiff(JSON.stringify(synthData({ type: 'fm' })), wave(80)))); await run(T.synth, 'Load WAV', fm.api); assert.match(fm.out.said[0], /preview/);
  const wrong = bench(T.synth.init(), [file('k.aif', aiff(JSON.stringify(kitData()), wave(100)))]); await run(T.synth, 'Open file', wrong.api); assert.equal(wrong.out.key, 'drum'); await run(T.drum, 'Save file', wrong.api); assert.equal(wrong.out.saved[0][1], 'k.aif');
});
test('no controllers are offered for the OP-1', () => { assert.ok(def.fromDocs && def.noSysex); assert.deepEqual(def.objects.map((o) => [o.key, o.notLive]), [['synth', true], ['drum', true]]); assert.deepEqual(def.link().can, ['notes']); });

const DIR = 'z:/MIDIMaster/re/te/op1/files';
test('published files go through byte for byte', { skip: !existsSync(DIR) }, () => {
  for (const f of readdirSync(DIR)) { const b = new Uint8Array(readFileSync(`${DIR}/${f}`)), d = F.read(b); eq(F.write(d), b, f); const n = F.nameOf(d); F.putName(d, `${n}x`); const c = F.read(F.write(d)); F.putName(c, n); eq(F.write(c), b, f); eq(F.write(F.withSound(F.read(b), F.sound(d))), b, f); if (F.kindOf(d) === 'drum') for (let i = 0; i < 24; i++) assert.ok(F.frameOf(d, 'end', i) < F.sound(d).length); }
});
