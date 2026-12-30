// Numa Piano: the editor's messages in the simulated unit and, where the update file is here, in the unit's own panel program
// (tools/studiologic/numapiano_emu.mjs): what it keeps, what it tells its sound processor, what it sends itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import piano from '../js/devices/defs/studiologic-numa-piano.js';
import concert, { SOUNDS } from '../js/devices/defs/studiologic-numa-concert.js';

const T = piano._test, { R, P, UNIT } = T, [preset, unit] = piano.objects;
const TOOL = new URL('../tools/studiologic/numapiano_emu.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const skip = !tool?.FILE && 'the update file is not here';
let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const pick = (p) => (p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
const put = (d, p, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };
const random = () => { const d = T.init(); for (const p of P) put(d, p, pick(p)); return d; };
const LIVE = new Set(['amount', 'mix', 'speed', 'balance']); // these controllers go through to the sound processor; the record does not keep them

test('Send all and every control reach the simulated unit; lists hold only values of the unit', () => {
  const sim = piano.simulate(), d = random(); preset.sendAll.build(d).forEach((m) => sim.handle(m)); assert.deepEqual([...sim.state.record], [...d]);
  for (let n = 0; n < 600; n++) {
    const p = P[rnd(P.length)]; if (p.dynamic?.(d).hidden) continue;
    put(d, p, pick(p)); const out = preset.sendParam(p, 0, d); out.forEach((m) => { assert.equal(piano.neverSend(m), null); sim.handle(m); });
    if (LIVE.has(p.key)) sim.state.record[p.offset] = d[p.offset];
    assert.deepEqual([...sim.state.record], [...d], p.key);
  }
});
test('file, name, blocked messages, a damaged record, and no mix with the Numa Concert', () => {
  const d = random(), m = T.toRecord(d); assert.equal(m.length, 37); assert.deepEqual([...preset.fromSyx(preset.toSyx(d))], [...d]); assert.ok(piano.recognise(m)); assert.match(piano.describe(m), /Numa Piano preset P\d\d "/);
  assert.equal(piano.libraryItems([m, [0xf0, 0x7e, 0xf7]]).length, 1); assert.ok(piano.neverSend([0xf0, 0, 0x20, 0x1a, 0x7f, 0, 1, 0xf7])); assert.ok(piano.neverSend([...m.slice(0, 20), 0xf7]));
  assert.equal(concert.recognise(m), false); assert.equal(piano.recognise(concert._test.toRecord(concert._test.init())), false);
  const bad = T.toRecord(d); bad.fill(127, 6, -1); const c = T.fromRecord(bad); for (const p of P) { const v = p.get ? p.get(c) : c[p.offset]; assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, p.key); }
});
test('translators: there and back, and to and from the Numa Concert', () => {
  const d = random(), c = preset.toCommon(d); assert.deepEqual([...preset.fromCommon(c, null).data], [...d]);
  d[R.split] = 1; d[R.layer] = 0; d[R.balance] = 64; const r = concert.objects[0].fromCommon(preset.toCommon(d), null).data, q = concert._test.R; for (const k of ['upper', 'lower', 'split', 'point', 'octUpper', 'octLower']) assert.equal(r[q[k]], d[R[k]], k);
});

const boot = () => new tool.NumaPiano().boot();
test('program 1.19: a whole record gives the unit every value, and Store keeps it byte for byte', { skip, timeout: 280000 }, () => {
  const u = boot(), FN = 0x12, STORE = 11, MINUS = 0x13, PLUS = 0x14;
  for (let n = 0; n < 5; n++) {
    const d = random(); d[R.channel] = 15; d[R.number] = 3; u.receive(T.toRecord(d)); assert.equal(u.x[0x7cc], 4, 'the number on the display'); assert.equal(u.writes.length, 0, 'nothing is stored');
    u.press(FN); u.click(STORE); u.release(FN); while (u.x[0xa56] !== 10) u.click(PLUS); u.click(FN); u.click(MINUS); u.loops(400); assert.ok(u.writes.length); u.writes = [];
    assert.deepEqual(u.preset(9), [...d.slice(0, 29)], 'the preset in the memory of the unit');
    u.click(PLUS); u.take(); u.click(MINUS); // to the next preset and back: the unit sends it
    const m = u.take().midi, at = m.findIndex((_, i) => m[i] === 0xf0 && m[i + 3] === 0x1a), raw = m.slice(at, at + 37); d[R.number] = 9;
    assert.deepEqual(raw, T.toRecord(d)); assert.deepEqual([...preset.receive(raw, T.init())], [...d]);
  }
  const d = random(); d[R.channel] = 2; d[R.number] = 9; u.receive(T.toRecord(d)); u.press(FN); u.click(STORE); u.release(FN); u.click(FN); u.click(MINUS); u.loops(400); u.click(PLUS); u.take(); u.click(MINUS);
  assert.equal(u.take().midi.indexOf(0x1a), -1, 'with another channel the unit does not send the preset');
});
test('program 1.19: each control does in the unit what the whole record does', { skip, timeout: 280000 }, () => {
  const u = boot(), last = (dsp, s = {}) => { for (const [part, st, a, b] of dsp) if (st === 0xb0) s[`${part}:${a}`] = b; else if (st === 0xc0) s[`${part}:pc`] = a; return s; };
  for (let n = 0; n < 25; n++) {
    const d = random(); u.receive(T.toRecord(d)); const s = last(u.take().dsp);
    for (const p of P.filter((x) => x.msgs)) { if (p.dynamic?.(d).hidden) continue; put(d, p, pick(p)); u.receive(p.msgs(d).flat()); last(u.take().dsp, s); }
    u.receive(T.toRecord(d)); const whole = last(u.take().dsp); for (const k of ['0:pc', '1:pc', '0:7', '0:80', '0:81', '0:91', '1:91', '0:93', '1:93', '0:1', ...(T.modeOf(d) ? ['1:7'] : [])]) assert.equal(s[k], whole[k], `${k} ${JSON.stringify([...d])}`);
  }
});
test('program 1.19: the panel on channel 16 moves the page as it moves the unit', { skip, timeout: 280000 }, () => {
  const u = boot(); let d = random(); d[R.channel] = 15; d[R.split] = d[R.layer] = 0; u.receive(T.toRecord(d)); u.take();
  for (const b of [12, 12, 13, 13, 3, 13, 8, 5, 12, 11, 0]) {
    u.click(b); const m = u.take().midi; for (let i = 0; i < m.length;) { const n = (m[i] & 0xf0) === 0xc0 ? 2 : 3; d = preset.receive(m.slice(i, i + n), d) ?? d; i += n; }
    for (const [k, a] of [['upper', 0xa49], ['reverb', 0xa0b], ['mix', 0x5b8], ['mod', 0x7ca], ['amount', 0xa53], ['speed', 0xa29]]) assert.equal(d[R[k]], u.x[a], `button ${b}: ${k}`);
  }
});
test('program 1.19: keys with layer, split, octaves, velocity and MIDI', { skip, timeout: 280000 }, () => {
  const u = boot(), play = (o, note = 60, time = 60) => { const d = T.init(); for (const [k, v] of Object.entries(o)) d[R[k]] = v; u.receive(T.toRecord(d)); u.take(); u.play(note, time); return u.take(); };
  const v = [1, 2, 3].map((curve) => play({ curve }).dsp[0][3]); assert.ok(v[0] > v[1] && v[1] > v[2], `light to heavy: ${v}`);
  assert.deepEqual(play({ curve: 0, fixed: 77 }).dsp, [[0, 0x90, 60, 77]]); assert.deepEqual(play({ layer: 1, octLower: 52 }).dsp.map((m) => m.slice(0, 3)), [[0, 0x90, 60], [1, 0x90, 48]]);
  assert.deepEqual(play({ split: 1, point: 60 }).dsp.map((m) => m[0]), [1]); assert.deepEqual(play({ split: 1, point: 59 }).dsp.map((m) => m[0]), [0]);
  const out = play({ midiOn: 1, soundOn: 0, channel: 4, octave: 76, curve: 0, fixed: 50 }); assert.deepEqual([out.dsp, out.midi], [[], [0x94, 72, 50]]);
});
test('program 1.19: the unit page goes to the sound processor, the tuning in cents too', { skip, timeout: 280000 }, () => {
  const u = boot(); for (const [i, v] of [[0, 90], [1, 20], [2, 101]]) { const m = unit.sendParam(UNIT[i], v); u.receive(m); assert.deepEqual(u.take().dsp, [[0, ...m]]); }
  for (const c of [-99, -1, 0, 57, 99]) { u.receive(UNIT[3].msg(99 + c)); assert.equal((u.x[0x7d0] << 24) >> 24, c); }
  assert.equal(SOUNDS.length, 12);
});
