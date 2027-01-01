// Roland Atelier AT-20R and AT-30R (roland-at20r.js, roland-at30r.js): send only, from their MIDI Implementation. The tests know the tables of the
// document and the demo unit; no organ and no program was there (docs/devices/roland-at20r.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const load = async (f) => { const m = await import(`../js/devices/defs/${f}.js`); return [m.default, m._test]; };
const A20 = await load('roland-at20r'), A30 = await load('roland-at30r'), BOTH = [A20, A30];
const { AT_ALL, VOICES } = await import('../js/devices/defs/roland-at20r-data.js');
const { writeParam } = await import('../js/core/model/memmap.js');
const { identityTakes } = await import('../js/devices/identify.js');
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), obj = (def, key) => def.objects.find((o) => o.key === key);

test('lists: the counts and samples of the document', () => {
  const all = Object.values(VOICES).flat(); assert.deepEqual([all.length, all.filter((v) => !v[3]).length], [150, 108]);
  const sets = AT_ALL.filter((r) => /^Drum set/.test(r[3])), tones = AT_ALL.filter((r) => !/^Drum set/.test(r[3])); assert.deepEqual([tones.length, sets.length], [385, 13]);
  assert.equal(new Set(tones.map((r) => r.slice(0, 3).join())).size, 385);
  const at = (msb, lsb, pc) => tones.find((r) => r[0] === pc && r[1] === msb && r[2] === lsb)?.[3];
  assert.deepEqual([[0, 0, 4], [0, 0, 10], [0, 0, 0x6a], [0, 0x40, 0], [8, 0x40, 0], [0x10, 0x40, 0x19], [0, 0x40, 0x35], [0, 0x43, 0x35], [0, 0x47, 0x35], [2, 0x41, 0x66]].map((x) => at(...x)),
    ['GS E.Piano1', 'GS Music Box', 'GS Shamisen', 'Grand Piano 1', undefined, 'Mandolin', 'Jazz Scat', 'Doot Accent', 'Dat & Bop *', 'Water Piano']);
});
test('the keyboards have only the addresses of the document', () => {
  for (const [def] of BOTH) {
    const big = def === A30[0], at = obj(def, 'keys').params.map((p) => p.at.map((x) => x.toString(16)).join(' ')).sort(), want = ['0 0 0', '0 0 1', '0 0 2', '0 0 3', ...Array.from({ length: 9 }, (_, i) => `0 0 ${(0x20 + i).toString(16)}`), '1 0 3', '1 0 4', '1 10 0', '1 10 3', '1 10 4', '1 20 0', '1 20 1', '1 20 3', '1 20 4', '1 30 1', '1 30 2'];
    for (const b of ['1', '3', '11', '13', ...(big ? ['2', '12'] : [])]) for (const c of [0, 1, 4, 5, 6, 7]) want.push(`1 ${b} ${c}`);
    for (const b of ['21', '31']) for (const c of [0, 1, 4, 5, 7]) want.push(`1 ${b} ${c}`);
    for (const c of [0, 1, 4, 5]) want.push(`1 41 ${c}`);
    assert.deepEqual(at, want.sort());
    const o = obj(def, 'keys'), d = o.init(), p = (key) => o.params.find((x) => x.key === key), voice = p('uOrchVoice'); assert.equal(voice.options.length, big ? 150 : 108);
    writeParam(d, voice, 0x38 * 128 + 2); assert.equal(hex(o.sendParam(voice, 0, d)[0]), 'f041106212' + '010301' + '380200' + '41f7');
    const set = p('drumSet'); writeParam(d, set, 25 * 128 + 64); assert.equal(hex(o.sendParam(set, 0, d)[0].slice(5, 11)), '014101190040');
    assert.equal(p('revType').options.length, 8); assert.deepEqual(o.sendParam(p('revType'), 0, d).map((m) => hex(m.slice(5, 10))), ['0000000440']); // no variation (00 00 2A)
    assert.ok(o.sections.every((s) => o.params.some((x) => x.section === s.key)));
  }
});
test('whole sends arrive in the demo unit, and files come back', () => {
  let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (const [def] of BOTH) {
    assert.deepEqual(def.objects.map((o) => o.key).sort(), ['gsDrums', 'gsParts', 'gsSystem', 'keys', 'krExtra']);
    assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad)); assert.deepEqual([def.fullDump, def.requests, def.fromDocs], [[], [], true]);
    for (const [key, now] of [['gsParts', (x) => x.gs.parts], ['gsDrums', (x) => x.gs.drums], ['gsSystem', (x) => x.gs.system], ['krExtra', (x) => x.extra], ['keys', (x) => x.keys]]) {
      const sim = def.simulate(), o = obj(def, key), d = o.init();
      for (const p of o.params) if (!p.readOnly && !p.hidden && p.group !== 'Voice reserve' && !(key !== 'keys' && ['Tone', 'Drum part'].includes(p.label)) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
      const msgs = list(o.sendAll.build(d, ctx)); for (const m of msgs) { assert.ok(m.length <= 138); sim.handle(u8(m)); }
      assert.equal(hex(now(sim.state)), hex(d), key); assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d), key);
      if (key === 'keys') { assert.ok(msgs.every((m) => def.isOwn(u8(m)))); assert.equal(def.libraryItems(msgs.map(u8)).at(-1).object, 'keys'); assert.match(def.describe(u8(msgs[0])), /^Keyboards:/); }
    }
  }
});
test('identity: the two organs in both MIDI IN modes', () => {
  const entry = { sysex: '41' }, takes = (def, ...x) => identityTakes(entry, def, u8([0xf0, 0x7e, 0x10, 6, 2, 0x41, ...x, 1, 0, 0, 0xf7]));
  for (const [i, [def]] of BOTH.entries()) { for (const x of [[0x42, 0, 5, 3], [0x62, 0, 0, 0]]) { assert.ok(takes(def, ...x, i)); assert.ok(!takes(def, ...x, 1 - i)); } assert.ok(!takes(def, 0x42, 0, 1, 3, i)); assert.ok(identityTakes(entry, def, def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0])); }
});
