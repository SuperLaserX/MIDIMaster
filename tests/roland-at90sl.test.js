// Roland Atelier AT-90SL / AT-80SL / AT-60SL (roland-at90sl.js): send only, built from their documents. These tests know the tables of the documents
// and the demo unit; no organ and no program was there (docs/devices/roland-at90sl.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, _test: T } = await import('../js/devices/defs/roland-at90sl.js');
const { VOICES, DRUM_SETS, PERC_SETS, MIDI_TONES, TONES } = await import('../js/devices/defs/roland-at90sl-data.js');
const { writeParam } = await import('../js/core/model/memmap.js');
const { identityTakes } = await import('../js/devices/identify.js');
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), obj = (key) => def.objects.find((o) => o.key === key);
const rng = (s) => (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };

test('the examples of the document: Grand Piano for Upper Orchestral, reverb macro Room 3', () => {
  const o = obj('keys'), p = o.params.find((x) => x.key === 'uOrchVoice'), d = o.init(); assert.match(p.options.find(([v]) => v === 0x38 * 128 + 2)[1], /Grand Piano$/);
  writeParam(d, p, 0x38 * 128 + 2); assert.equal(hex(o.sendParam(p, 0, d)[0]), 'f041106212' + '010301' + '380200' + '41f7');
  const s = obj('gsSystem'), macro = T.GS.SYSTEM.find((x) => x.key === 'revMacro'), g = s.init(); writeParam(g, macro, 2);
  assert.ok(list(s.sendParam(macro, 2, g, ctx)).some((m) => hex(m) === 'f0411042124001300' + '20df7'));
});

test('whole sends arrive in the demo unit, and files come back', () => {
  const rnd = rng(5);
  for (const [key, now] of [['gsParts', (s) => s.gs.parts], ['gsDrums', (s) => s.gs.drums], ['gsSystem', (s) => s.gs.system], ['keys', (s) => s.keys]]) {
    const sim = def.simulate(), o = obj(key), d = o.init();
    for (const p of o.params) if (!p.readOnly && !p.hidden && p.group !== 'Voice reserve' && !(key !== 'keys' && ['Tone', 'Drum part'].includes(p.label)) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
    const msgs = list(o.sendAll.build(d, ctx)); for (const m of msgs) { assert.ok(m.length <= 138); sim.handle(u8(m)); }
    assert.equal(hex(now(sim.state)), hex(d), key); assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d), key);
  }
  assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad)); assert.deepEqual([def.fullDump, def.requests, def.fromDocs], [[], [], true]);
});

test('the keyboards have only the addresses of the document', () => {
  const at = obj('keys').params.map((p) => p.at), sys = at.filter((a) => !a[0]).map((a) => a[2]).sort((a, b) => a - b);
  assert.deepEqual(sys, [0, 1, 2, 3, ...Array.from({ length: 22 }, (_, i) => 0x20 + i)].filter((x) => x !== 0x2a));
  assert.ok(at.every(([a, b, c]) => a < 2 ? a === 0 || c <= 7 : b < 2 && c <= 14 && c !== 12));
  const bar = obj('keys').params.find((p) => p.key === 'vl2'), d = obj('keys').init(); writeParam(d, bar, 0x0f); assert.equal(hex(obj('keys').sendParam(bar, 0, d)[0].slice(5, 9)), '0201050f');
  const mute = obj('keys').params.find((p) => p.key === 'vMutel'); writeParam(d, mute, 0); assert.equal(hex(obj('keys').sendParam(mute, 0, d)[0].slice(5, 9)), '0201007f');
});

test('lists: the counts of the documents, and the marks of what the AT-60SL does not have', async () => {
  const all = Object.values(VOICES).flat(); assert.deepEqual([all.length, all.filter((v) => !v[3]).length, DRUM_SETS.length, PERC_SETS.length, MIDI_TONES.length], [421, 295, 19, 14, 998]);
  assert.equal(new Set(MIDI_TONES.map((t) => t.slice(0, 3).join())).size, 998); assert.ok(TONES.every((t) => t[0][0] === 0)); assert.equal(T.GS.toneName(0, 0), 'Grand Piano1');
  const sent = [], act = obj('gsParts').actions.find((a) => a.label === 'All tones'), tone = T.LIST.find((t) => /Brass|Rock Piano/.test(t.label) && t.lsb);
  await act.run({ form: async () => ({ ch: '2', tone: tone.value }), send: (m) => sent.push(...m) }); assert.deepEqual(sent, [[0xb2, 0, tone.msb], [0xb2, 32, tone.lsb], [0xc2, tone.pc]]);
});

test('identity: both MIDI IN modes of the three organs', () => {
  const entry = { sysex: '41' }, reply = (...x) => identityTakes(entry, def, u8([0xf0, 0x7e, 0x10, 6, 2, 0x41, ...x, 0, 0, 0xf7]));
  assert.ok(reply(0x42, 0, 0, 0x0b, 6, 1)); assert.ok(reply(0x42, 0, 0, 0x0b, 5, 1)); assert.ok(reply(0x62, 0, 4, 3, 1, 1)); assert.ok(reply(0x62, 0, 3, 3, 1, 1)); assert.ok(!reply(0x42, 0, 0, 0x18, 1, 1)); assert.ok(!reply(0x62, 0, 5, 1, 1, 1));
  assert.ok(identityTakes(entry, def, def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
});
