// Dexibell Combo J7, Vivo S7 and Vivo S9 (docs/devices/dexibell.md) against the tables of the maker's documents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import J7 from '../js/devices/defs/dexibell-combo-j7.js';
import S7 from '../js/devices/defs/dexibell-vivo-s7.js';
import S9 from '../js/devices/defs/dexibell-vivo-s9.js';

const obj = (def) => def.objects[0], par = (def, key) => { const p = obj(def).params.find((x) => x.key === key); assert.ok(p, key); return p; };
const hex = (l) => l.map((m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ')).join(', '), bytes = (s) => s.split(', ').map((m) => Uint8Array.from(m.split(' ').map((x) => parseInt(x, 16))));
const sent = (def, key, v) => hex(par(def, key).send(v, {})), sound = (def, key, name) => { const o = par(def, `${key}.tone`).options.find(([, t]) => t === name); assert.ok(o, name); return sent(def, `${key}.tone`, o[0]); };
const after = (def, key, msgs, d = obj(def).init()) => { for (const m of bytes(msgs)) d = obj(def).receive(m, d, {}) ?? d; const p = par(def, key); return formatParam({ ...p, ...p.dynamic?.(d) }, readParam(d, p)); };

test('sounds and memories: the addresses of the documents', () => {
  assert.equal(sent(J7, 'memory', 0), 'be 00 00, ce 00'); assert.equal(sent(J7, 'memory', 3 * 6 + 1), 'be 00 03, ce 01'); assert.equal(sent(S7, 'memory', 3 * 9 + 1), 'be 00 03, ce 01'); assert.equal(sent(S9, 'memory', 80), 'be 00 08, ce 08'); // memory 4.2 is their example
  assert.equal(sound(J7, 'upper', 'VIVO Grand'), 'b0 00 00, c0 01'); assert.equal(sound(J7, 'pedal', 'Dexi Heaven'), 'b3 00 01, c3 64'); assert.equal(sound(S7, 'coupled', 'Church'), 'b2 00 02, c2 13'); assert.equal(sound(S7, 'lower', 'Harp'), 'b1 00 00, c1 2e'); assert.equal(sound(S9, 'main', 'Easy Strings'), 'b0 00 0a, c0 31');
  assert.deepEqual([J7, S7, S9].map((d) => d.objects[0].params.find((p) => /\.tone$/.test(p.key)).options.length), [104, 80, 89]);
  for (const d of [J7, S7, S9]) { const l = d.objects[0].params.find((p) => /\.tone$/.test(p.key)); assert.equal(new Set(l.options.map(([v]) => hex(l.send(v, {})))).size, l.options.length, 'each sound has its own address'); }
});
test('organ controls: the table of the manuals', () => {
  assert.equal(sent(J7, 'u0', 8), 'bd 10 7f'); assert.equal(sent(J7, 'u8', 1), 'bd 18 10'); assert.equal(sent(J7, 'l0', 6), 'bd 46 60'); assert.equal(sent(J7, 'l8', 0), 'bd 4e 00'); assert.equal(sent(S9, 'p1', 7), 'bd 0f 70'); assert.equal(sent(S9, 'p2', 2), 'bd 19 20'); assert.equal(sent(S9, 'p8', 2), 'bd 1f 20');
  assert.deepEqual(['perc', 'percSoft', 'percFast', 'percThird', 'vibrato', 'vibUpper', 'vibLower', 'rotary', 'rotaryFast', 'rotaryBrake', 'drive'].map((k) => sent(J7, k, 1)), ['bd 57 7f', 'bd 58 7f', 'bd 59 7f', 'bd 5f 7f', 'bd 45 7f', 'bd 55 7f', 'bd 56 7f', 'bd 50 7f', 'bd 52 7f', 'bd 51 7f', 'bd 53 7f']);
  assert.equal(sent(J7, 'vibMode', 6), 'bd 54 06'); assert.deepEqual(par(S9, 'vibMode').options.map(([, t]) => t), ['V1', 'C1', 'V2', 'C2', 'V3', 'C3']); assert.equal(sent(J7, 'driveAmount', 100), 'bd 5c 64'); assert.equal(sent(J7, 'driveTone', 1), 'bd 5e 01'); assert.equal(sent(J7, 'driveLevel', 50), 'bd 5a 32');
  assert.ok(!obj(S9).params.some((p) => p.key === 'vibUpper')); assert.ok(!obj(S7).params.some((p) => p.section === 'organ'));
});
test('the page follows the panel; a memory and an unknown sound make values unknown', () => {
  for (let v = 0; v <= 8; v++) assert.equal(after(J7, 'l4', sent(J7, 'l4', v)), String(v)); assert.equal(after(J7, 'u0', 'fe'), '?'); assert.equal(after(J7, 'u0', 'b0 10 7f'), '?'); assert.equal(after(J7, 'perc', 'bd 57 40'), 'On'); assert.equal(after(J7, 'perc', 'bd 57 3f'), 'Off');
  assert.equal(after(S9, 'main.tone', 'b0 00 05, c0 01'), 'Japan Grand'); assert.equal(after(S9, 'main.tone', 'b0 00 05, c0 01, b0 00 63, c0 01'), '?'); assert.equal(after(S9, 'main.volume', 'b0 07 09, b0 00 63, c0 01'), '9'); assert.equal(after(S7, 'coupled.pan', 'b2 0a 00'), 'L64');
  assert.equal(after(J7, 'memory', 'bd 10 7f, be 00 05, ce 05'), '6.6'); assert.equal(after(J7, 'u0', 'bd 10 7f, be 00 05, ce 05'), '?'); assert.equal(after(J7, 'u0', 'bd 10 7f, be 00 06, ce 05'), '8'); // no such memory
});
test('Send sends only what is known, and the demo unit takes it', () => {
  for (const def of [J7, S7, S9]) {
    const o = obj(def), d = o.init(), sim = def.simulate(); assert.deepEqual(o.sendAll.build(d, {}), []); let n = 0;
    for (const p of o.params) { if (p.key === 'memory') continue; const v = p.options ? p.options.at(-1)[0] : p.max; writeParam(d, p, v); n += p.send(v, {}).length; }
    const out = o.sendAll.build(d, {}); assert.equal(out.length, n); out.forEach((m) => sim.handle(Uint8Array.from(m))); assert.deepEqual([...sim.state.panel], [...d]);
  }
});
