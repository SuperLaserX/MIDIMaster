// Korg volca modular (korg-volca-modular*.js): link, knobs, pattern, messages, the update sound and its packed factory patterns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/korg-volca-modular.js';
import * as M from '../js/devices/defs/korg-volca-modular-data.js';
import { unpackLh5 } from '../js/devices/defs/lh5.js';
import { fskImage } from '../js/devices/defs/korg-volca-fsk.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { differs, dice, volcaWav } from './helpers/korg-volca-unit.js';

const { knobs, pattern } = T, same = (a, b, what) => assert.equal(differs(a, b), '', what), by = (o, key) => o.params.find((p) => p.key === key);

test('MIDI IN only: nothing is asked for', () => { const l = def.link({ output: 'volca' }); assert.ok(!l.can.includes('reply') && l.can.includes('sysex') && l.can.includes('cc')); for (const o of def.objects) assert.ok(!o.fetch && !o.slots?.fetch, o.key); assert.equal(pattern.notLive, true); });
test('every setting is written and read at its own place', () => {
  for (const o of [knobs, pattern]) {
    const r = dice(5), keys = new Set(), start = o.init();
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); const d = o.init(), lo = p.min ?? 0;
      for (const v of p.options ? p.options.map((o) => o[0]) : [lo, p.max, lo + r(p.max - lo + 1)]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); }
      writeParam(d, p, readParam(start, p)); if (o === knobs || !/^m\d/.test(p.key)) same(start, d, p.key); else assert.equal(readParam(d, p), M.NONE);
    }
  }
});
test('notes: a new one is in the middle octave, and is named in scale and key', () => {
  const d = M.initPattern(), n = by(pattern, 's2key'), text = () => ({ ...n, ...n.dynamic(d) }).format(readParam(d, n)); assert.equal(text(), 'None');
  writeParam(d, n, 4); assert.equal(d[M.O.note + 2], 0xc3); assert.equal(text(), 'C4 (key 4)'); writeParam(d, by(pattern, 'scale'), 1); writeParam(d, by(pattern, 'key'), 2); writeParam(d, n, 5); assert.equal(text(), 'E4 (key 5)');
  writeParam(d, by(pattern, 's2oct'), -1); assert.equal(text(), 'E3 (key 5)'); assert.equal(M.stepNote(d, 2), 52); assert.equal(M.stepNote(d, 3), null);
});
test('a first motion value fills its step', () => { const d = M.initPattern(), v = (k, h) => readParam(d, by(pattern, M.motionKey(k, h))); writeParam(d, by(pattern, M.motionKey(3, 9)), 77); assert.deepEqual([7, 8, 9, 10, 11, 12].map((h) => v(3, h)), [256, 77, 77, 77, 77, 256]); writeParam(d, by(pattern, M.motionKey(3, 10)), 5); assert.equal(v(3, 11), 77); });
test('a pattern there and back: to play, stored, from a file, Head Library', () => {
  const sim = def.simulate(), r = dice(9), d = M.initPattern(); for (const p of pattern.params) { const lo = p.min ?? 0; writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : lo + r(p.max - lo + 1)); }
  const [now] = pattern.sendAll.build(d, { channel: 4 }), [m] = pattern.slots.store(0, 11, { channel: 4 }, d); assert.equal(now[2], 0x34); assert.equal(m[2], 0x34); sim.handle(now); same(d, sim.state.pattern); sim.handle(m); same(d, sim.state.patterns[11]);
  same(d, pattern.fromSyx([m])); same(d, pattern.fromCommon(JSON.parse(JSON.stringify(pattern.toCommon(d)))).data); assert.ok(def.recognise(m)); assert.match(def.sendQuestion([m]), /pattern 12 .*cannot be read first/); assert.equal(def.sendQuestion([now]), null);
  assert.deepEqual(knobs.sendParam(by(knobs, 'fold'), 9, u8at(2, 9), { channel: 2 }), [0xb2, 42, 9]);
});
const u8at = (i, v) => { const d = M.initKnobs(); d[i] = v; return d; };
test('only whole patterns go out', () => {
  const m = M.msg.store(3, M.initPattern()), bad = M.initPattern(); bad[0] = 0; assert.equal(def.skipOnSend(m), null); assert.equal(def.skipOnSend([0xb0, 40, 1]), null);
  for (const b of [m.slice(0, -4), M.msg.pattern(bad), Uint8Array.from(m, (x, i) => (i === 7 ? 16 : x)), [0xf0, 0x42, 0x30, 0, 1, 0x4e, 0x10, 0xf7], [0xf0, 0x42, 0x30, 0, 1, 0x4e, 0x1c, 0, 0xf7], [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]) assert.equal(typeof def.skipOnSend(b), 'string');
});
test('damaged packed data gives nothing', () => { const r = dice(1); for (let i = 0; i < 40; i++) { const o = unpackLh5(Uint8Array.from({ length: 200 }, () => r(256)), 5000); assert.ok(o === null || o.length === 5000); } assert.equal(fskImage(new Uint8Array(2000)), null); });
test('the factory patterns from the update sound', { skip: volcaWav('modular') ? false : 'no update here' }, async () => {
  const t = await M.firmware.open(volcaWav('modular')); assert.equal(t?.length, 16 * M.PATTERN); let notes = 0;
  for (const n of M.upTo(16)) { const p = t.slice(n * M.PATTERN, (n + 1) * M.PATTERN), e = Uint8Array.from(p); for (const x of pattern.params) writeParam(e, x, readParam(e, x)); same(p, e, `pattern ${n + 1} rewritten by the editor`); notes += M.upTo(16).filter((s) => M.stepNote(p, s) !== null).length; }
  assert.ok(notes > 100, String(notes));
});
