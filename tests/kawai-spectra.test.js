// Kawai Spectra KC10 (docs/devices/kawai-spectra.md) against the MIDI data format of its manual, printed pages 60-66.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kawai-spectra.js';
import * as K from '../js/devices/defs/kawai-spectra-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k), par = (o, k) => { const p = obj(o).params.find((x) => x.key === k); assert.ok(p, k); return p; };

test('lists at the numbers of the manual', () => {
  assert.equal(K.WAVES.length, 128); assert.equal(K.PRESETS.length, 64); assert.equal(K.DRUMS.length, 32);
  for (const [n, t] of Object.entries({ 13: 'BASS E & BASS E', 27: 'GUITAR A & GUITAR A', 41: 'VOICE & VOICE', 48: 'BRASS SYN & PIANO HI', 54: 'FLUTE & FLUTE', 60: 'DC SAW 1', 65: 'DC BASS FRETLESS', 74: 'DC HARP', 84: 'DC ORGAN BIG PIPE', 98: 'DC VIOLIN', 107: 'DC SAX 2', 119: 'DR RIDE & CRASH', 128: '10 SPLIT REV DRUM' })) assert.equal(K.WAVES[n - 1], t, n);
  for (const [i, t] of [[0, '111'], [7, '118'], [8, '121'], [63, '188'], [64, '211'], [95, '248']]) assert.equal(K.singleText(i), t);
  assert.equal(K.multiText(15), '128'); assert.equal(K.PRESETS[31], 'SYN BASS/STRINGS'); assert.equal(K.PRESETS[10], 'LOW PIANO'); assert.equal(K.noteName(36), 'C1'); assert.equal(K.noteName(108), 'C7'); assert.equal(K.DRUMS[67 - 36], 'Claves');
});

test('settings: bytes of the data lists', () => {
  for (const [o, k, at] of [['single', 'volume', 0], ['single', 'wave', 1], ['single', 'solo', 2], ['single', 'vibSpeed', 3], ['single', 'vibDepth', 4], ['single', 'vibShape', 5], ['single', 'bendTime', 6], ['single', 'bendDepth', 7], ['single', 'e1.level', 8], ['single', 'e1.release', 12], ['single', 'e1.key', 13], ['single', 'e1.curve', 14], ['single', 'e2.level', 15], ['single', 'e2.attack', 16], ['single', 'e2.curve', 21], ['single', 'fix', 22], ['single', 'fixKey', 23], ['single', 'chorus', 24], ['multi', 's1.play', 0], ['multi', 's2.single', 11], ['multi', 's3.channel', 22], ['multi', 's4.tune', 33], ['multi', 's4.level', 34], ['multi', 's1.transpose', 5], ['multi', 's1.high', 6], ['multi', 's1.low', 7], ['drum', 'volume', 0], ['drum', 'k0.sound', 1], ['drum', 'k31.level', 64]]) assert.equal(par(o, k).offset, at, k);
  for (const o of ['single', 'multi', 'drum']) { const d = obj(o).init(); assert.equal(d.length, K.SIZES[o]); for (const p of obj(o).params) { const v = readParam(d, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${o} ${p.key} ${v}`); } }
});

test('messages, with singles of 24 and 25 bytes', () => {
  assert.deepEqual(K.request('single', 31, { deviceId: 2 }), [0xf0, 0x40, 2, 0, 0, 5, 0, 95, 0xf7]); assert.deepEqual(K.request('drum', 0), [0xf0, 0x40, 0, 0, 0, 5, 1, 0, 0xf7]); assert.deepEqual(K.requestBank('multi'), [0xf0, 0x40, 0, 1, 0, 5, 0, 96, 0xf7]);
  for (const len of [24, 25]) {
    const sim = def.simulate(len), all = sim.handle([0xf0, 0x40, 0, 2, 0, 5, 0, 0, 0xf7])[0], x = K.decode(all); assert.equal(all.length, 9 + 32 * len + 640 + 65); assert.equal(x.len, len); assert.equal(x.items.length, 49);
    const y = K.withLength(all, 49 - len); assert.equal(K.decode(y).len, 49 - len); assert.deepEqual([...K.decode(y).items[40].data], [...x.items[40].data]); assert.equal(K.decode(all.slice(0, -2)), null);
    for (const s of def.fullDump) assert.ok(s.accept(sim.handle(s.bytes({}))[0]), s.label);
  }
});

test('demo unit: read, store, the length the unit uses, Head Library', async () => {
  for (const len of [25, 24]) {
    const sim = def.simulate(len), sent = [], told = [], api = { ctx: {}, g: { demo: true }, send: (l) => { for (const m of Array.isArray(l[0]) ? l : [l]) { sent.push(m); sim.handle(m); } }, request: async (ask, ok, take) => { for (const m of sim.handle(ask)) if (ok(m)) return take(m); throw new Error('none'); } };
    def._test.state.len = null; const s = obj('single'), d = K.initSingle(); d[1] = 73; assert.equal(await def.beforeWrite(api, [s.slots.store(0, 5, {}, d)[0]], { tell: (t) => told.push(t) }), len === 25); assert.equal(told.length, len === 25 ? 0 : 1);
    assert.equal(def._test.state.len, len); api.send(s.slots.store(0, 5, {}, d)); assert.equal(sim.mem.single[5][1], 73); assert.deepEqual(sent.at(-1), [0xc0, 69]);
    assert.equal((await s.slots.fetch(api, 0, 5))[1], 73); const names = []; await s.slots.scanBank(api, 0, (i, t) => { names[i] = t; }); assert.equal(names[5], 'DC HARP'); assert.equal(names.length, 32);
    const m = await obj('multi').slots.fetch(api, 0, 1); writeParam(m, par('multi', 's2.level'), 9); api.send(obj('multi').slots.store(0, 1, {}, m)); assert.equal(sim.mem.multi[1][14], 9); assert.equal(K.multiName(m), 'NORM VOICE + SYN BASS');
    assert.deepEqual([...s.fromCommon(s.toCommon(d)).data], [...d]); assert.deepEqual([...obj('multi').fromCommon(obj('multi').toCommon(m)).data], [...m]);
    const c2 = obj('multi').toCommon(m); delete c2.extra; assert.equal(obj('multi').fromCommon(c2).data[11], m[11]);
    for (const w of [0, 12, 40, 59, 73, 83, 118]) { d[1] = w; const c = s.toCommon(d); delete c.extra; assert.equal(K.WAVES[s.fromCommon(c).data[1]].replace(/ \d$/, ''), K.WAVES[w].replace(/ \d$/, '')); }
  }
  def._test.state.len = null;
});
