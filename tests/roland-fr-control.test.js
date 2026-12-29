// The V-Accordions FR-1x, FR-3x, FR-7x and FR-4x: what the editor sends, against the tables of Roland's manuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFS } from '../js/devices/defs/roland-fr-control.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const hex = (l) => l.map((m) => Buffer.from(m).toString('hex')).join(' ');
/** Chooses a value on the page as the editor does -> [the messages, the data] */
function choose(def, key, text, d = def.objects[0].init()) {
  const o = def.objects[0], p = o.params.find((x) => x.key === key), v = typeof text === 'number' ? text : p.options.find(([, t]) => t === text)?.[0]; assert.notEqual(v, undefined, `${key} ${text}`);
  const out = Uint8Array.from(d); writeParam(out, p, v); return [hex(o.sendParam(p, v, out, {})), out];
}
test('sets and registers go out with the bank bytes and program numbers of the manuals', () => {
  const { 'roland-fr1x': a, 'roland-fr3x': b, 'roland-fr7x': c, 'roland-fr4x': d } = DEFS;
  assert.equal(choose(a, 'set', 'U1 Alpine')[0], 'bc0000 bc2000 cc0c'); assert.equal(choose(a, 'orch', '37 Full (organ, fast rotary)')[0], 'b30000 b32000 c324'); assert.equal(choose(a, 'treble', '8 Master')[0], 'b00000 b02000 c007');
  assert.equal(choose(b, 'set', 'User 1')[0], 'bc0000 bc2000 cc4c'); assert.equal(choose(b, 'orch', '20 Strings')[0], 'b30000 b32000 c313'); assert.equal(choose(b, 'orch', '46 Light Latin (organ, rotary)')[0], 'b30000 b32000 c32d');
  assert.equal(choose(c, 'set', '80 Set')[0], 'bc0000 bc2000 cc4f'); assert.equal(choose(c, 'orch', '26')[0], 'b30000 b32000 c319'); assert.equal(choose(c, 'free', '7 Low High')[0], 'b10000 b12001 c106');
  assert.equal(choose(d, 'set', '100 Set')[0], 'bc0000 bc2000 cc63'); assert.equal(choose(d, 'organ', '14')[0], 'b30000 b32001 c30d'); assert.equal(choose(d, 'program', '7-14')[0], 'bc0001 bc2006 cc0d'); assert.equal(choose(d, 'program', '2-01')[0], 'bc0001 bc2001 cc00');
  for (const [k, ch] of [['obass', 4], ['ochord', 5], ['ofree', 6]]) assert.ok(choose(d, k, '1')[0].endsWith(`c${ch}00`));
});
test('every choice of every unit comes back as the same choice, also from the unit itself', () => {
  for (const def of Object.values(DEFS)) {
    const o = def.objects[0]; for (const p of o.params.filter((x) => x.kind === 'choice')) for (const [v] of p.options.slice(1)) {
      const [, d] = choose(def, p.key, v), u = def.simulate(); let page = o.init(); for (const m of o.sendParam(p, v, d, {})) { u.handle(m); page = o.receive(m, page, {}) ?? page; }
      assert.equal(readParam(u.state.data, p), v, `${def.name} ${p.key} ${v}`); assert.equal(readParam(page, p), v);
    }
  }
});
test('a set clears the registers, and registers of one part exclude each other', () => {
  const def = DEFS['roland-fr4x'], o = def.objects[0], at = (d, k) => readParam(d, o.params.find((p) => p.key === k)); let [, d] = choose(def, 'bass', '3'); [, d] = choose(def, 'treble', '5', d); [, d] = choose(def, 'free', '2', d);
  assert.deepEqual([at(d, 'bass'), at(d, 'free'), at(d, 'treble')], [0, 2, 5]); [, d] = choose(def, 'set', '3 NewMUSET', d); assert.deepEqual([at(d, 'free'), at(d, 'treble'), at(d, 'set')], [0, 0, 3]);
});
test('controllers follow the channels of the page, and a part that is off gets nothing', () => {
  const def = DEFS['roland-fr4x'], o = def.objects[0], [none, d] = choose(def, 'channel-treble', 9); assert.equal(none, ''); assert.equal(choose(def, 'expression-treble', 40, d)[0], 'b90b28'); assert.equal(choose(def, 'hold-orch', 1, d)[0], 'b3407f'); assert.equal(choose(def, 'modulation-obass', 3, d)[0], 'b40103');
  const [, off] = choose(def, 'channel-basic', 16); assert.equal(choose(def, 'set', '3 NewMUSET', off)[0], '');
  for (const x of Object.values(DEFS)) { const all = x.objects[0].sendAll.build(x.objects[0].init(), {}); assert.ok(all.every((m) => (m[0] & 0xf0) === 0xb0 && [1, 11, 64].includes(m[1])), 'no set and no register'); }
  assert.ok(!DEFS['roland-fr1x'].objects[0].params.some((p) => p.cc === 64 || p.cc === 1)); assert.ok(!o.params.some((p) => p.key === 'modulation-treble'));
});
