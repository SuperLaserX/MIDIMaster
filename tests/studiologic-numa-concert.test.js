// Numa Concert and Numa Stage: the editor's messages in the simulated unit and, where the update files are here, in the unit's own
// panel program (tools/studiologic/numa2_emu.mjs): what it keeps, what it tells its sound processor, what it sends itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import concert, { SOUNDS } from '../js/devices/defs/studiologic-numa-concert.js';
import { isDamagedRoland } from '../js/core/midi/roland.js';
import stage from '../js/devices/defs/studiologic-numa-stage.js';

const T = concert._test, { R, P, UNIT } = T, [preset, unit] = concert.objects;
const TOOL = new URL('../tools/studiologic/numa2_emu.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const skip = !(tool?.files.concert && tool?.files.stage) && 'the update files are not here';
let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const pick = (p) => (p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
const put = (d, p, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };
const random = () => { const d = T.init(); for (const p of P) put(d, p, pick(p)); return d; };
const LIVE = new Set(['amount', 'mix', 'speed', 'balance']); // these controllers go through to the sound processor; the record does not keep them

test('Send all and every control reach the simulated unit; lists hold only values of the unit', () => {
  const sim = concert.simulate(), d = random(); preset.sendAll.build(d).forEach((m) => sim.handle(m)); assert.deepEqual([...sim.state.record], [...d]);
  for (let n = 0; n < 600; n++) {
    const p = P[rnd(P.length)]; if (p.dynamic?.(d).hidden) continue;
    put(d, p, pick(p)); const out = preset.sendParam(p, 0, d); out.forEach((m) => { assert.equal(concert.neverSend(m), null); sim.handle(m); });
    if (LIVE.has(p.key)) sim.state.record[p.offset] = d[p.offset];
    assert.deepEqual([...sim.state.record], [...d], p.key);
  }
  UNIT.forEach((p, i) => { unit.sendParam(p, 20 + i).length && sim.handle(unit.sendParam(p, 20 + i)); assert.equal(sim.state.unit[p.key], 20 + i); });
});
test('file, name, blocked messages, a damaged record', () => {
  const d = random(); assert.deepEqual([...preset.fromSyx(preset.toSyx(d))], [...d]); assert.ok(concert.recognise(T.toRecord(d))); assert.match(concert.describe(T.toRecord(d)), /Numa Concert preset P\d\d "/);
  assert.equal(concert.libraryItems([T.toRecord(d), [0xf0, 0x7e, 0xf7]]).length, 1); assert.ok(concert.neverSend([0xf0, 0, 0x20, 0x1a, 0x7f, 0, 1, 0xf7])); assert.ok(concert.neverSend([...T.toRecord(d).slice(0, 20), 0xf7]));
  const bad = T.toRecord(d); bad.fill(127, 6, -1); const c = T.fromRecord(bad); for (const p of P) { const v = p.get ? p.get(c) : c[p.offset]; assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, p.key); }
  assert.equal(T.fromRecord(bad.slice(1)), null); assert.match(stage.describe(T.toRecord(d)), /Numa Stage/);
});
test('what the unit reports moves the page', () => {
  let d = T.init(); const got = (raw, k) => { d = preset.receive(raw, d); return d[R[k]]; };
  assert.equal(got([0xbf, 80, 2], 'reverb'), 2); assert.equal(got([0xbf, 81, 4], 'mod'), 4); assert.equal(got([0xbf, 91, 9], 'mix'), 9); assert.equal(got([0xbf, 113, 24], 'strings'), 5); assert.equal(got([0xc0, 48], 'upper'), 7);
  assert.equal(preset.receive([0xb3, 80, 1], d), null); assert.equal(preset.receive([0xc0, 9], d), null); d[R.a + 3] = 0; assert.equal(preset.receive([0xc0, 0], d), null); // (zone A then plays another unit)
  assert.deepEqual([...unit.receive(UNIT[3].msg(37), T.initUnit())], [100, 64, 64, 37]);
});
test('translators: there and back, and from another keyboard', () => {
  const d = random(), c = preset.toCommon(d); assert.deepEqual([...preset.fromCommon(c, null).data], [...d]); assert.equal(c.parts.length, 2);
  const r = stage.objects[0].fromCommon({ kind: 'performance', name: 'x', keyMode: 'split', parts: [{ name: 'Bass', on: true, keyLow: 0, keyHigh: 59, level: 0.5 }, { name: 'Concert Grand', on: true, keyLow: 60, keyHigh: 127, level: 1 }, { name: 'Pad', on: true }] }, null);
  assert.equal(r.data[R.upper], 0); assert.match(SOUNDS[r.data[R.lower]][0], /Bass/); assert.equal(r.data[R.split], 1); assert.equal(r.data[R.point], 59); assert.ok(r.data[R.balance] > 64); assert.match(r.report.dropped.join(), /two sounds/);
});

/** A Roland message as the unit sends it: with 0 as its sum. */
const zero = (m) => (m[1] === 0x41 ? m.with(-2, 0) : m);
test('the messages of the unit page are whole Roland messages, and those of the unit with 0 as the sum are read too', () => {
  for (const p of UNIT) for (const v of [0, 20, 64, 101]) { const m = p.msg(v); assert.equal(isDamagedRoland(m), false); assert.deepEqual(T.unitValue(m), [p, v]); assert.deepEqual(T.unitValue(zero(m)), [p, v]); }
  assert.deepEqual([0, 127].map(UNIT[1].format), ['-12.0 dB', '12.0 dB']);
});
test('OS 2.3 and 2.2: the panel program passes the messages on with the right sum as with 0', { skip, timeout: 280000 }, () => {
  for (const which of ['concert', 'stage']) {
    const u = new tool.NumaPanel(which); u.receive(T.toRecord(T.init())); u.take();
    for (const [k, v] of [[1, 20], [2, 90], [3, 40], [3, 150]]) for (const m of [UNIT[k].msg(v), zero(UNIT[k].msg(v))]) { u.x[0xa88] = 0; u.receive(m); assert.deepEqual(u.take().dsp.flatMap((x) => x.slice(1)), m); if (k === 3) assert.equal((u.x[0xa88] << 24) >> 24, v - 99); }
  }
});

const press = (u, code) => { u.call(0xf000, 0x40 | code); u.loop(); }, release = (u, code) => { u.call(0xf000, 0x20 | code); u.loop(); }, click = (u, code) => { press(u, code); release(u, code); };
const FN = 0x12, STORE = 11, MINUS = 0x13, PLUS = 0x14;
for (const which of ['concert', 'stage']) test(`${which}: a record stored on the panel comes back when the preset is chosen, byte for byte`, { skip, timeout: 280000 }, () => {
  const def = which === 'stage' ? stage : concert, u = new tool.NumaPanel(which);
  for (let n = 0; n < 6; n++) {
    const d = random(); d[R.a + 3] = 15; d[R.number] = 0; u.receive(T.toRecord(d));
    press(u, FN); click(u, STORE); release(u, FN); assert.equal(u.x[0xb19], 12); assert.equal(u.x[0xb1b], 1, 'STORE starts at the number of the record'); while (u.x[0xb1b] !== 10) click(u, PLUS); click(u, FN); click(u, MINUS);
    assert.deepEqual(u.preset(9), [...d.slice(0, 35)], 'the preset in the memory of the unit'); assert.deepEqual([...u.memory.subarray(18 * 32, 18 * 32 + 32), ...u.memory.subarray(19 * 32, 19 * 32 + 3)], [...d.slice(0, 35)]);
    click(u, PLUS); u.take(); click(u, MINUS); // to the next preset and back: the unit sends it
    const m = u.take().midi, at = m.findIndex((_, i) => m[i] === 0xf0 && m[i + 3] === 0x1a), raw = m.slice(at, at + 43); d[R.number] = 9;
    assert.deepEqual(raw, T.toRecord(d)); assert.deepEqual([...def.objects[0].receive(raw, T.init())], [...d]);
  }
});
test('OS 2.3: each control does in the unit what the whole record does', { skip, timeout: 280000 }, () => {
  const u = new tool.NumaPanel('concert'), VAR = { upper: 0xb06, lower: 0xb08, reverb: 0xabc, mod: 0xa82 };
  /** The last value of each controller and sound that the sound processor got. */
  const last = (dsp, s = {}) => { for (const [part, st, a, b] of dsp) if (st === 0xb0) s[`${part}:${a === 1 ? 13 : a}`] = b; else if (st === 0xc0) s[`${part}:pc`] = a; return s; };
  for (let n = 0; n < 25; n++) {
    const d = random(); u.receive(T.toRecord(d)); const s = last(u.take().dsp);
    for (const p of P.filter((x) => x.msgs)) {
      if (p.dynamic?.(d).hidden) continue; put(d, p, pick(p)); u.receive(p.msgs(d).flat()); last(u.take().dsp, s); if (VAR[p.key]) assert.equal(u.x[VAR[p.key]], d[p.offset], p.key);
    }
    u.receive(T.toRecord(d)); const whole = last(u.take().dsp); for (const k of ['0:pc', '1:pc', '0:7', '0:80', '0:81', '0:91', '1:91', '0:93', '1:93', '0:13', ...(T.modeOf(d) ? ['1:7'] : [])]) assert.equal(s[k], whole[k], `${k} ${JSON.stringify([...d])}`);
  }
});
test('OS 2.3: the panel with zone A on channel 16 moves the page as it moves the unit', { skip, timeout: 280000 }, () => {
  const u = new tool.NumaPanel('concert'); let d = random(); d[R.a + 3] = 15; d[R.split] = d[R.layer] = 0; u.receive(T.toRecord(d)); u.take();
  const follow = () => { const m = u.take().midi; for (let i = 0; i < m.length;) { const k = m[i] & 0xf0, n = k === 0xf0 ? m.indexOf(0xf7, i) - i + 1 : k === 0xc0 ? 2 : 3; d = preset.receive(m.slice(i, i + n), d) ?? d; i += n; } };
  for (const b of [12, 12, 13, 13, 3, 13, 8, 5, 12]) { click(u, b); follow(); for (const [k, a] of [['upper', 0xb06], ['reverb', 0xabc], ['mix', 0xa70], ['mod', 0xa82], ['amount', 0xb18], ['speed', 0xadd]]) assert.equal(d[R[k]], u.x[a], `button ${b}: ${k}`); }
  press(u, FN); click(u, 5); release(u, FN); for (let i = 0; i < 12; i++) { click(u, PLUS); follow(); assert.equal(d[R.strings], u.x[0xada]); } for (let i = 0; i < 12; i++) { click(u, MINUS); follow(); assert.equal(d[R.strings], u.x[0xada]); }
});
test('OS 2.3: the unit page sends what the knobs and Master Tune of the unit send', { skip, timeout: 280000 }, () => {
  const u = new tool.NumaPanel('concert'), d = T.init(); u.receive(T.toRecord(d)); u.take();
  for (const [k, knob] of [[0, 6], [2, 3], [1, 4]]) { u.knobs[knob] = 0x20; for (let i = 0; i < 400; i++) u.loop(); const m = u.take().midi, out = m.slice(m.lastIndexOf(0xf0)); assert.deepEqual(zero(out), zero(UNIT[k].msg(out.at(k ? -3 : -2)))); assert.equal(T.unitValue(out)[0].key, UNIT[k].key); }
  press(u, FN); click(u, 3); release(u, FN); for (const b of [MINUS, MINUS, MINUS, PLUS]) { click(u, b); const m = u.take().midi, cents = (u.x[0xa88] << 24) >> 24; assert.deepEqual(m, zero(UNIT[3].msg(99 + cents))); }
  for (const c of [-99, -1, 0, 57, 99]) { u.receive(UNIT[3].msg(99 + c)); assert.equal((u.x[0xa88] << 24) >> 24, c); }
});
