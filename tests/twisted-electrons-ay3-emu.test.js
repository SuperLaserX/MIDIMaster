// Twisted Electrons AY3: the editor's messages at the unit's own program (firmware 4.0 to 4.5), run in our emulator. Skips without the tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T, stepTicks, arpOctaves } from '../js/devices/defs/twisted-electrons-ay3.js';
import * as A from '../js/devices/defs/twisted-electrons-ay3-data.js';
import { Registers } from '../js/devices/defs/twisted-electrons-ay3-song.js';
import { writeParam } from '../js/core/model/memmap.js';

const at = new URL('../tools/twisted/ay3.mjs', import.meta.url), U = fs.existsSync(at) ? await import(at) : null, skip = U?.ready() ? false : 'no emulator or firmware here';
const { upTo, AT } = A, dice = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** A preset without factory content: its glide byte is its number. */
const preset = (n) => [...upTo(16).map((i) => 61 + ((n + i) % 12)), ...upTo(6).flatMap((i) => [i ? 0 : 9, 100 - i, i + 4]), 142, 5, 113, 13, 1, 42, 7, 0, n, n % 16, 0, 0, 0, 0, 2, 3, 107, 0, 0, 0, 15];
const unit = (v, o) => U.power(v, U.memory(preset, o)).boot(2500);
const flat = (l) => (Array.isArray(l[0]) || l[0]?.length ? l : [l]);
const send = (u, l, wait = def.minGap) => { for (const m of flat(l)) u.midi(m, wait); return u; };
/** Stores the sound with the data wheel, as the page says, and gives the bytes of its preset. */
function stored(u, n = 0) { u.down('encoder').ms(2000).up('encoder').ms(200); for (const _ of upTo(n)) u.turn(1); u.press('encoder', 100).ms(500); return u.u.eeprom.slice(n * 60, n * 60 + 60); }
const bits = (d, base) => upTo(6).reduce((m, i) => m | (d[base + i] << i), 0);
/** What a preset of the unit holds for a sound of the editor. */
function check(b, d, what) {
  const got = { matrix: [], tune: [], vol: [] }; upTo(6).forEach((i) => { got.matrix.push(b[16 + 3 * i]); got.tune.push(100 - b[17 + 3 * i]); got.vol.push(b[18 + 3 * i]); });
  assert.deepEqual(got.matrix.slice(0, 5), [AT.voice, AT.lfo, AT.noise, AT.env, AT.seq].map((x) => bits(d, x)), `${what}: switches`);
  assert.deepEqual(got.tune, upTo(6).map((i) => (d[AT.tune + i] << 24) >> 24), `${what}: tune`); assert.deepEqual(got.vol, [...d.slice(AT.volume, AT.volume + 6)], `${what}: volume`);
  assert.deepEqual([b[36], b[37]], [d[AT.speed] * 2, d[AT.depth] * 2], `${what}: LFO`); assert.equal(b[34], (1023 - d[AT.speed] * 8) >> 2, `${what}: arpeggio`);
  assert.equal(b[40], (d[AT.envSpeed] >> 4) + 1, `${what}: sequence speed`); assert.equal(b[50] | (b[51] << 8), d[AT.envSpeed] * 8 + 7, `${what}: envelope speed`);
  assert.equal(b[41], A.ccOf(d, AT.detuneMode)[1] * 2, `${what}: detune`); assert.equal(b[42], d[AT.glide] * 2, `${what}: glide`); assert.deepEqual([b[43], b[49]], [d[AT.noise1], d[AT.noise2]], `${what}: noise`);
}
function randomSound(r) { const d = A.initSound(); for (const p of T.sound.params) { const lo = p.min ?? 0; writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : lo + r(p.max - lo + 1)); } return d; }

test('whole sounds arrive and are stored as the editor shows them, in every firmware', { skip }, () => {
  const r = dice(3); for (const v of U.VERSIONS) for (const k of upTo(3)) { const u = unit(v), d = randomSound(r); send(u, T.sound.sendAll.build(d, { channel: 0 })); assert.equal(u.u.usart[0].lost, 0); check(stored(u), d, `${v} sound ${k}`); }
});
test('storing with the data wheel, at the number it is turned to', { skip }, () => { const r = dice(6), u = unit('4.5'), d = randomSound(r), was = u.u.eeprom.slice(0, 60); send(u, T.sound.sendAll.build(d, {})); check(stored(u, 3), d, 'preset 4'); assert.deepEqual(u.u.eeprom.slice(0, 60), was); });
test('single changes one after another end at the sound of the editor', { skip }, () => {
  for (const v of ['4.0', '4.5']) { const r = dice(8), u = unit(v), d = A.initSound(); send(u, T.sound.sendAll.build(d, {})); for (const _ of upTo(150)) { const p = T.sound.params[r(T.sound.params.length)], lo = p.min ?? 0; writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : lo + r(p.max - lo + 1)); send(u, T.sound.sendParam(p, 0, d, { channel: 0 })); } check(stored(u), d, v); }
});
test('every value of every control reaches the chips or the memory of the unit', { skip }, () => {
  const u = unit('4.5'), d = A.initSound(); send(u, T.sound.sendAll.build(d, {})); u.midi([0x90, 60, 100], 60);
  for (const n of upTo(6)) for (const v of upTo(16)) { d[AT.volume + n] = v; send(u, A.changeMessages(d, AT.volume + n), 45); assert.equal(u.reg(n < 3 ? 0 : 1)[8 + (n % 3)] & 31, v, `volume ${n} ${v}`); }
  for (const [k, c] of [['noise1', 0], ['noise2', 1]]) for (const v of upTo(32)) { d[AT[k]] = v; send(u, A.changeMessages(d, AT[k]), 45); assert.equal(u.reg(c)[6], v, `${k} ${v}`); }
  const period = () => u.reg(0)[0] | (u.reg(0)[1] << 8), base = (d[AT.tune] = 0, send(u, A.changeMessages(d, AT.tune), 60), period());
  for (let v = -24; v <= 24; v++) { d[AT.tune] = v & 255; send(u, A.changeMessages(d, AT.tune), 60); const semis = 12 * Math.log2(base / period()); assert.ok(Math.abs(semis - v) < 0.15, `tune ${v}: ${semis.toFixed(2)}`); }
});
test('detune, seven chords, polyphonic', { skip }, () => {
  const u = unit('4.5'), d = A.initSound(); d.fill(1, AT.voice, AT.voice + 6); d.fill(0, AT.tune, AT.tune + 6); const seen = new Set(), periods = () => upTo(6).map((i) => u.reg(i < 3 ? 0 : 1)[(i % 3) * 2] | (u.reg(i < 3 ? 0 : 1)[(i % 3) * 2 + 1] << 8));
  for (const m of upTo(8)) { d[AT.detuneMode] = m; send(u, A.changeMessages(d, AT.detuneMode)); u.midi([0x90, 60, 100], 120); const p = periods(); if (!m) assert.equal(new Set(p).size, 1); seen.add(p.join()); u.midi([0x80, 60, 0], 60); }
  assert.equal(seen.size, 8); d[AT.detuneMode] = 8; send(u, A.changeMessages(d, AT.detuneMode)); for (const n of [60, 64, 67]) u.midi([0x90, n, 100], 60); assert.equal(new Set(periods().filter(Boolean)).size >= 3, true);
});
test('presets: every number with the BANK lamp lit; without it preset 1 of banks 2 to 8 is not reached', { skip }, () => {
  const all = T.sound.slots, play = (u, n) => send(u, all.recall(n >> 3, n & 7, { channel: 0 }), 400);
  for (const v of ['4.0', '4.5']) { const u = unit(v); u.press('encoder', 100).ms(100); for (const n of upTo(64)) { play(u, n); assert.equal(u.find(), n, `${v} preset ${n}`); } const w = unit(v); for (const n of [0, 5, 7, 8, 9, 15, 16, 56, 63]) { play(w, n); assert.equal(w.find(), n && n % 8 === 0 ? n - 1 : n, `${v} PRESET lamp ${n}`); } }
});
test('settings: stored from firmware 4.4 on, the unit restarts; earlier ones leave them alone', { skip }, () => {
  const M = T.settings.sendAll.build;
  for (const v of U.VERSIONS) for (const d of [[0, 1, 127], [1, 0, 127], [2, 1, 127], [127, 1, 127], [2, 127, 127], [1, 1, 0], [127, 127, 127]]) {
    const u = unit(v, { channel: 3, clock: 0, env: 0 }); for (const m of M(d)) u.midi(m, 1500); const got = [...u.u.eeprom.slice(3843, 3847)], old = Number(v.slice(2)) < 4;
    assert.deepEqual(got, old ? [3, 0, 0, 0] : [d[2] ? 3 : 0, 0, d[0] === 127 ? 0 : d[0], d[1] === 127 ? 0 : d[1]], `${v} ${d}`); u.ms(1500); u.midi([(old || d[2] ? 0xb2 : 0xb0), 7, 33], 60); u.midi([0xb9, 7, 44], 60); assert.equal(u.find(), 66, `${v} ${d}: alive on its channel`);
  }
});
test('songs: every register frame reaches both chips; the unit takes nothing else until the wheel is held', { skip }, () => {
  for (const v of ['4.0', '4.5']) {
    const u = unit(v), r = dice(5), regs = new Registers(1); u.midi(A.startMessage(), 60);
    for (const k of upTo(60)) {
      const f = new Map(); for (const i of upTo(13)) if (r(3)) f.set(i, i < 6 && i & 1 ? r(16) : [6, 8, 9, 10].includes(i) ? r(i === 6 ? 32 : 32) : i === 7 ? r(64) : r(256)); if (r(4) === 0) f.set(13, r(16));
      regs.take(f); const m = regs.flush(); if (m) u.midi(A.frameMessage(m), 45); const w = regs.wanted(); if (k) for (const c of [0, 1]) for (const i of upTo(13)) assert.equal(u.reg(c)[i], w[i], `${v} frame ${k} chip ${c} register ${i}`);
    }
    const before = u.find(); u.midi([0xb0, 7, 99], 60); assert.equal(u.find(), before); u.midi(A.stopMessage(), 80); assert.equal(u.reg(0)[8] | u.reg(1)[9], 0); u.midi([0xb0, 7, 98], 60); assert.equal(u.find(), before);
    u.down('encoder').ms(6000).up('encoder').ms(1500); u.midi([0xb0, 7, 97], 60); assert.equal(u.find(), 194, `${v}: out of the song mode`);
  }
});
test('other messages are ignored by the unit, and the editor does not send them', { skip }, () => {
  const u = unit('4.5'), e = u.u.eeprom.slice(); for (const m of [[0xf0, 0, 0x21, 0x7f, 4, 2, 0, 0x7f, 1, 1, 0xf7], [0xf0, 0, 0x21, 0x44, 3, 2, 0, 0x7f, 1, 1, 0xf7], [0xf0, 0x42, 0x30, 0xf7], [0xf0, 0x2e, 0x4e, 0, 0, 0xf7], [0xf0, 0, 0x21, 0x7f, 3, 2, 0, 0x7f, 1, 0xf7]]) { u.midi(m, 200); assert.equal(typeof def.skipOnSend(m), 'string'); }
  assert.deepEqual(u.u.eeprom, e); u.midi([0xb0, 7, 11], 60); assert.equal(u.find(), 22);
});
test('no message is lost at the gap of the editor, with none, and with a clock running', { skip }, () => {
  for (const gap of [def.minGap, 0]) { const r = dice(2), u = unit('4.5'); let d; for (const _ of upTo(6)) { d = randomSound(r); for (const m of T.sound.sendAll.build(d, {})) u.midi([0xf8, ...m], gap); } assert.equal(u.u.usart[0].lost, 0); u.ms(100); check(stored(u), d, `gap ${gap}`); }
});
test('the texts for the sequence step and the arpeggio range are the unit\'s own', { skip }, () => {
  const src = [0, 1, 2, 3, 4, 6, 8, 12, 16, 18, 24, 32, 36, 40, 48, 56], u = unit('4.5'), d = u.u.data; let found = false; for (let a = 0x100; a < d.length - 16; a++) if (src.every((x, i) => d[a + i] === x)) found = true; assert.ok(found, 'the table of the unit');
  for (const v of [0, 15, 16, 64, 127]) assert.equal(stepTicks(v), src[v >> 4]); for (const v of [0, 20, 63, 64, 127]) { u.midi([0xb0, 3, v], 40); assert.equal(u.u.data[u.arpRange], arpOctaves(v), `depth ${v}`); }
});
