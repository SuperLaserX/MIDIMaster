// The CZ-101 editor against the unit's own OS (Version II) in the emulator (tools/casio/cz101_machine.mjs): expected
// values are what the OS shows, stores and answers. Skipped without the ROM (re/casio/cz101.bin).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, * as CZ from '../js/devices/defs/casio-cz101.js';
import * as T from '../js/devices/defs/casio-cz-tone.js';

const url = (p) => new URL(p, import.meta.url);
const skip = !(fs.existsSync(url('../re/casio/cz101.bin')) && fs.existsSync(url('../tools/casio/cz101_machine.mjs')));
const tone = def.objects[0];
const B = CZ._test.B;
const P = (k) => T.BY_KEY.get(k);
let base = null;
/** A unit just after its RAM reset (the OS fills the 16 internal tones), on internal tone 1; the same for each test. */
async function unit() {
  const { Cz101 } = await import('../tools/casio/cz101_machine.mjs');
  const m = new Cz101(); m.ms(1500);
  if (!base) { m.press('resetRam'); m.ms(1500); m.press('internal'); m.press('tone1'); m.ms(50); base = m.snapshot(); }
  m.restore(base);
  return m;
}
const edit = (m) => m.ram.subarray(0x300, 0x380);
const slot = (m, i) => m.ram.slice(0x800 + 128 * i, 0x880 + 128 * i);
const text = (m) => m.screen().join('|');
const valuesOf = (p) => (p.options ? p.options.map((o) => o[0]) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));

test('CZ-101 OS: the display shows the value the editor set, for every value of every parameter of the panel', { skip }, async () => {
  const m = await unit();
  const s = m.snapshot();
  let n = 0;
  const check = (key, page, want, prep = null) => {
    for (const v of valuesOf(P(key))) {
      const d = tone.init(); prep?.(d); P(key).set(d, v);
      m.restore(s); edit(m).set(d); m.press(page);
      const t = text(m);
      assert.ok(want(v).test(t), `${key} = ${v}: the unit shows "${t}"`); n++;
    }
  };
  const nn = (v) => String(v).padStart(2, '0');
  check('octave', 'octave', (v) => new RegExp(`RANGE=${v ? (v > 0 ? '\\+1' : '-1') : ' 0'}`));
  check('detSign', 'detune', (v) => (v ? /\(-\)/ : /\(\+\)/));
  check('detOct', 'detune', (v) => new RegExp(`OCT=${v}`));
  check('detNote', 'detune', (v) => new RegExp(`NOTE=${nn(v)}`));
  check('detFine', 'detune', (v) => new RegExp(`FINE=${nn(v)}`));
  check('vibWave', 'vibrato', (v) => new RegExp(`WAVE=${v}`));
  for (const [k, w] of [['vibDelay', 'DELAY'], ['vibRate', 'RATE'], ['vibDepth', 'DEPTH']]) check(k, 'vibrato', (v) => new RegExp(`${w}=${nn(v)}`));
  for (const L of [1, 2]) {
    check(`wave${L}a`, `wave${L}`, (v) => new RegExp(`FIRST=${v} SECOND=0`));
    check(`wave${L}b`, `wave${L}`, (v) => new RegExp(`FIRST=1 SECOND=${v}`));
    check(`dcwKey${L}`, `waveKey${L}`, (v) => new RegExp(`WAVE  RANGE=${v}`));
    check(`dcaKey${L}`, `ampKey${L}`, (v) => new RegExp(`AMP   RANGE=${v}`));
    for (const [k, page] of [['dco', 'pitchEnv'], ['dcw', 'waveEnv'], ['dca', 'ampEnv']]) {
      const more = (d) => P(`${k}${L}End`).set(d, 3);
      check(`${k}${L}R1`, `${page}${L}`, (v) => new RegExp(`STEP1  \\S+\\|RATE=${nn(v)}`), more);
      check(`${k}${L}L1`, `${page}${L}`, (v) => new RegExp(`LEVEL=${nn(v)}`), more);
    }
  }
  assert.equal(n, 3 + 2 + 4 + 12 + 61 + 4 + 300 + 2 * (8 + 9 + 10 + 10 + 600));
});

test('CZ-101 OS: every step of the envelopes: rate, level, SUS and END as the editor set them', { skip }, async () => {
  const m = await unit();
  for (const [k, page] of [['dco1', 'pitchEnv1'], ['dcw1', 'waveEnv1'], ['dca1', 'ampEnv1'], ['dco2', 'pitchEnv2'], ['dcw2', 'waveEnv2'], ['dca2', 'ampEnv2']]) {
    m.restore(base);
    const d = tone.init();
    const list = Array.from({ length: 8 }, (_, i) => [10 + 11 * i, (37 * (i + 1)) % 100]);
    T.setEnvelope(d, k, list, 4);
    edit(m).set(d); m.press(page);
    for (let i = 0; i < 8; i++) {
      const mark = i === 7 ? 'END' : i === 3 ? 'SUS' : '\\*\\*\\*';
      assert.match(text(m), new RegExp(`STEP${i + 1}\\s+${mark}\\|RATE=${String(list[i][0]).padStart(2, '0')} LEVEL=${String(i === 7 ? 0 : list[i][1]).padStart(2, '0')}`), `${k} step ${i + 1}`);
      m.press('stepUp');
    }
  }
});

test('CZ-101 OS: what the panel writes, the editor writes: the same bytes', { skip }, async () => {
  const m = await unit();
  // turn a control from one end to the other on the unit; the editor sets the same value on the same tone
  const sweep = (page, right, key, count) => {
    m.restore(base); m.press(page); for (let i = 0; i < right; i++) m.press('right');
    for (let i = 0; i < 105; i++) { const t = text(m); m.press('down'); if (text(m) === t) break; }
    const p = P(key);
    let n = 0;
    let last = null;
    for (;;) { const t = text(m); if (t === last) break; last = t; const mine = edit(m).slice(); p.set(mine, p.get(edit(m))); assert.deepEqual(mine, edit(m).slice(), `${key} at "${t}"`); n++; m.press('up'); }
    assert.equal(n, count, key);
  };
  sweep('vibrato', 0, 'vibWave', 4); sweep('vibrato', 1, 'vibDelay', 100); sweep('vibrato', 2, 'vibRate', 100); sweep('vibrato', 3, 'vibDepth', 100);
  sweep('detune', 0, 'detOct', 4); sweep('detune', 1, 'detNote', 12); sweep('detune', 2, 'detFine', 61); sweep('detune', 3, 'detSign', 2); sweep('waveKey1', 0, 'dcwKey1', 10); sweep('ampKey2', 0, 'dcaKey2', 10); sweep('octave', 0, 'octave', 3);
});

test('CZ-101 OS: tones over MIDI: the 32 factory tones read, the 16 presets stored into the internal memory; the edit buffer', { skip }, async () => {
  const m = await unit();
  const ask = (pp) => { const r = m.midi(CZ.requestTone(0, pp), { after: 130 }); assert.ok(CZ.isToneReply(r), `reply for ${pp.toString(16)}`); return CZ.decodeTone(r).data; };
  const tones = [];
  for (let i = 0; i < 16; i++) { assert.deepEqual(ask(i), Uint8Array.from(m.rom.subarray(0x6000 + 128 * i, 0x6080 + 128 * i))); tones.push(ask(i)); }
  for (let i = 0; i < 16; i++) assert.deepEqual(ask(0x20 + i), slot(m, i));
  // every envelope of the 16 presets already has the direction flags the editor writes
  for (const d of tones) for (const L of T.LINES) for (const o of [L.dca, L.dcw, L.dco]) { const x = d.slice(); T.fixDirections(x, o); assert.deepEqual(x, d); }
  // the presets into the internal memory, at the editor's pace: all taken, no DATA FULL!
  for (let i = 0; i < 16; i++) {
    const b = CZ.storeTone(0, 0x20 + i, tones[15 - i]);
    const r = m.midi(b, { after: def.gapAfter(b) });
    assert.ok(CZ.isAck(r), `ack ${i}`);
    assert.doesNotMatch(text(m), /FULL/);
  }
  for (let i = 0; i < 16; i++) assert.deepEqual(slot(m, i), tones[15 - i]);
  // live edits: 20 whole tones in a row, the last one is what the unit holds
  const d = tone.init();
  for (let v = 0; v < 20; v++) { P('detFine').set(d, v); const b = tone.sendParam(null, 0, d, { channel: 0 }); assert.ok(CZ.isAck(m.midi(b, { after: def.gapAfter(b) }))); }
  assert.deepEqual(edit(m).slice(), d); assert.deepEqual(ask(0x60), d);
  assert.deepEqual(slot(m, 0), tones[15], 'the memory is untouched');
  // refused without an answer: presets, Memory Protect, another channel
  assert.equal(m.midi(CZ.storeTone(0, 2, d), { after: 100 }).length, 0);
  assert.equal(m.midi(CZ.requestTone(1, 0x60), { after: 100 }).length, 0);
  m.protect(true); m.ms(100);
  assert.equal(m.midi(CZ.storeTone(0, 0x60, tones[1]), { after: 100 }).length, 0);
  assert.equal(m.midi(CZ.storeTone(0, 0x21, d), { after: 100 }).length, 0);
  assert.deepEqual(ask(0x60), d);
});

test('CZ-101 OS: the play settings: modes, parts, transpose, bend, tune, switches', { skip }, async () => {
  const m = await unit();
  const send = (list) => { for (const x of Array.isArray(list[0]) ? list : [list]) m.midi(x, { after: Math.max(20, def.gapAfter(x)) }); m.ms(150); };
  const play = def.objects[1];
  const d = play.init();
  const ctx = { channel: 0 };
  d[B.prog] = 0x23; d[B.prog + 1] = 0x05; d[B.prog + 2] = 0x2f; d[B.prog + 3] = 0x11 & 0x0f; d[B.mixTone] = 0x24; d[B.mixLevel] = 7;
  const state = () => m.ram[0x31] & 0x0c;
  d[B.mode] = 2; send(CZ.modeMessages(d, 0));
  assert.equal(state(), 4); assert.deepEqual(Array.from(m.ram.slice(0x29, 0x2d)), [0x23, 0x15, 0x2f, 0x11], 'the parts\' tones (the RAM holds presets as 1x)');
  d[B.mode] = 1; send(CZ.modeMessages(d, 0));
  assert.equal(state(), 8); assert.match(text(m), /TONE MIX LEVEL=7\|\s*INTERNAL NO\.05/); assert.equal(m.ram[0x26], 0x23);
  d[B.prog] = 0x02; send(play.sendParam({ key: 'prog0' }, 2, d, ctx));
  assert.equal(state(), 8); assert.equal(m.ram[0x26], 0x12, 'the first tone changed'); assert.equal(m.ram[0x07], 0x24, 'the second kept');
  d[B.mode] = 0; send(CZ.modeMessages(d, 0));
  assert.equal(state(), 0); assert.match(text(m), /NO\.03\|\s*VIOLIN/);
  const names = play.params.find((p) => p.key === 'key').options.map((o) => o[1].split(' ')[0]);
  for (let v = 0; v < 12; v++) { d[B.key] = v; send(play.sendParam({ key: 'key' }, v, d, ctx)); assert.equal(m.ram[2], v); const shown = text(m).match(/KEY=([A-G])(\{\d\})?/); assert.equal(shown[1] + (shown[2] === '{1}' ? 'b' : shown[2] ? '#' : ''), names[v]); }
  for (const v of [0, 7, 12]) { d[B.bend] = v; send(play.sendParam({ key: 'bend' }, v, d, ctx)); assert.match(text(m), new RegExp(`RANGE=${String(v).padStart(2, '0')}`)); }
  for (const v of [0, 64, 127]) { d[B.tune] = v; send(play.sendParam({ key: 'tune' }, v, d, ctx)); assert.equal(m.ram[1], v); }
  for (const v of [0, 50, 99]) { d[B.portTime] = v; send(play.sendParam({ key: 'portTime' }, v, d, ctx)); assert.equal(m.ram[4], v); }
  for (const [on, vib] of [[1, 0], [0, 1], [1, 1], [0, 0]]) {
    d[B.portOn] = on; d[B.vib] = vib; send(play.sendParam({ key: 'portOn' }, on, d, ctx)); send(play.sendParam({ key: 'vib' }, vib, d, ctx));
    const r = m.midi(CZ.requestStatus(0), { after: 60 });
    assert.ok(CZ.isStatus(r)); assert.equal(r[6], 0x02); assert.equal(r[7], (on ? 0x20 : 0) | (vib ? 0x10 : 0));
  }
});

test('CZ-101 OS and the simulator answer alike', { skip }, async () => {
  const m = await unit();
  const sim = def.simulate();
  for (let i = 0; i < 16; i++) sim.state.tones.set(0x20 + i, slot(m, i)), sim.state.tones.set(i, Uint8Array.from(m.rom.subarray(0x6000 + 128 * i, 0x6080 + 128 * i)));
  sim.state.tones.set(0x60, edit(m).slice()); sim.state.vib = !!(CZ.isStatus(m.midi(CZ.requestStatus(0), { after: 60 })) && m.sent.at(-2) & 0x10);
  const d = tone.init();
  const script = [CZ.requestStatus(0), [0xc0, 3], CZ.requestStatus(0), CZ.requestTone(0, 0x60), CZ.storeTone(0, 0x2a, d), CZ.requestTone(0, 0x2a), CZ.storeTone(0, 0x60, d), CZ.requestTone(0, 0x60), [0xc0, 0x2a], CZ.requestTone(0, 0x60),
    CZ.storeTone(0, 0x04, d), [0xb0, 65, 127], [0xb0, 1, 127], CZ.requestStatus(0), CZ.requestTone(0, 0x61), CZ.requestTone(3, 0x20), CZ.setting(0, 0x42, 0x45), [0xc0, 0x21], CZ.setting(0, 0x42, 0), CZ.requestStatus(0), [0xb0, 126, 4], [0xc1, 0x22], [0xb0, 127, 0], CZ.requestStatus(0)];
  script.forEach((x, i) => {
    const os = m.midi(x, { after: 160 });
    const mine = (sim.handle(Uint8Array.from(x)) || []).flat();
    // (after Solo the OS puts a lone F7 before its next message)
    const norm = (r) => { const y = [...r]; if (y[0] === 0xf7) y.shift(); if (CZ.isStatus(y) && y[6] >= 0x10 && y[6] < 0x20) y[6] &= 15; return y; };
    assert.deepEqual(norm(mine), norm(os), `message ${i}: ${x.slice(0, 8).map((q) => q.toString(16))}`);
  });
});
