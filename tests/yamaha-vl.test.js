// Yamaha VL engine (yamaha-vl.js, Table 7) and the EX5 VL side (yamaha-ex-vl.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseExBulk, exParam, VL_ID } from '../js/devices/defs/yamaha-ex-sysex.js';
import { VL_MAP, VL_SIZE, VL_WAVES, vlParams, vlValue, vlName, vlToCommon, vlFromCommon, noteName, ctlName, vlWaveText } from '../js/devices/defs/yamaha-vl.js';
import { vlObj, initVl, decodeVl } from '../js/devices/defs/yamaha-ex-vl.js';

const BACKUP = 're/ex5/backup/2026-11-30';
const ctx = { deviceId: 0, channel: 0, data: {} };
const addr = (ah, am, al) => am * 128 + al; // 20 am al

test('VL Table 7: 1387 bytes, contiguous, the data list addresses', () => {
  assert.equal(VL_SIZE, 1387);
  let at = 0;
  for (const [off, size] of VL_MAP) { assert.equal(off, at); at += size; }
  assert.equal(at, VL_SIZE);
  const by = (label) => VL_MAP.find((e) => e[5] === label);
  assert.equal(by('Embouchure Lower Depth')[0], addr(0x20, 0x00, 0x1a));
  assert.equal(by('Throat Formant Intensity')[0], addr(0x20, 0x00, 0x7e));
  assert.equal(by('Pipe/String Short Length')[0], addr(0x20, 0x01, 0x6f));
  assert.equal(by('Embouchure Child Reed Resonance Freq Control(min)')[0], addr(0x20, 0x03, 0x75));
  assert.equal(by('Post EQ Boost')[0], addr(0x20, 0x06, 0x04));
  assert.equal(by('Pitch Compensation')[0], addr(0x20, 0x07, 0x45));
  assert.equal(by('Pipe/String Length C-2')[0], addr(0x20, 0x07, 0x6b));
  assert.equal(by('Pipe/String Length G8')[0], addr(0x20, 0x09, 0x69));
  assert.equal(by('Pipe/String Length Derivative G8')[0], addr(0x20, 0x0a, 0x6a));
  assert.equal(VL_WAVES.length, 272);
  assert.equal(VL_WAVES[132], 'Trumpet!');
  assert.equal(vlWaveText(1), '001 MadTube');
  assert.equal(noteName(0), 'C-2');
  assert.equal(noteName(127), 'G8');
  assert.deepEqual([0, 2, 95, 96, 97, 98].map(ctlName), ['off', '2', '95', 'AT', 'VELOCITY', 'PB']);
});

test('VL parameters: signed values in 7 bits and over two bytes, every value writes back', () => {
  const P = vlParams();
  const d = initVl();
  const p = (label) => P.find((x) => x.label === label);
  // InitVL as the unit holds it: Pressure Depth 00 7F = +127, Embouchure Lower Depth 01 01 = -127, curve 03
  assert.equal(readParam(d, p('Pressure Depth')), 127);
  assert.equal(readParam(d, p('Embouchure Lower Depth')), -127);
  assert.equal(readParam(d, p('Pressure Curve')), 3);
  assert.equal(p('Embouchure Control No.').format(readParam(d, p('Embouchure Control No.'))), 'PB');
  for (const q of P) {
    if (q.readOnly) continue;
    for (const v of [q.min, q.max, Math.round((q.min + q.max) / 2) | 0]) {
      const x = Uint8Array.from(d);
      writeParam(x, q, v);
      assert.equal(readParam(x, q), v, `${q.label} ${v}`);
      assert.ok(x.every((b) => b < 0x80), `${q.label}: 7-bit data`);
    }
  }
  // two's complement in two 7-bit bytes, high first
  const x = Uint8Array.from(d);
  writeParam(x, p('Pitch Compensation'), -256);
  assert.deepEqual([x[addr(0x20, 0x07, 0x45)], x[addr(0x20, 0x07, 0x46)]], [2, 0]);
  writeParam(x, p('Embouchure Child Reed Resonance Freq Control Offset(min) 1'), -512);
  assert.deepEqual([x[addr(0x20, 0x03, 0x7a)], x[addr(0x20, 0x03, 0x7b)]], [4, 0]);
  writeParam(x, p('Post EQ Boost'), -8);
  assert.equal(x[addr(0x20, 0x06, 0x04)], 0x78);
});

test('EX5 VL: the user VL voices of the backup decode and encode byte for byte', { skip: !existsSync(BACKUP) }, () => {
  for (let n = 257; n <= 272; n++) {
    const raw = Array.from(readFileSync(`${BACKUP}/vl-${n}.syx`));
    const d = decodeVl(raw);
    assert.equal(vlName(d), 'InitVL');
    assert.deepEqual(Array.from(d), Array.from(initVl()));
    // stored back to its own slot: the unit's own message
    const m = vlObj.slots.store(0, n - 257, ctx, d)[0];
    assert.deepEqual(m, raw, `VL${n}`);
  }
  // the edit buffer message
  const eb = Array.from(readFileSync(`${BACKUP}/current-vl.syx`));
  assert.deepEqual(vlObj.toSyx(decodeVl(eb), ctx)[0], eb);
});

test('EX5 VL: live parameter changes 57 20 am al (one or two data bytes) and their receipt', () => {
  const P = vlObj.params;
  const d = initVl();
  const p = P.find((x) => x.label === 'Embouchure Lower Depth');
  assert.deepEqual(vlObj.sendParam(p, readParam(d, p), d, ctx), [0xf0, 0x43, 0x10, VL_ID, 0x20, 0x00, 0x1a, 0x01, 0x01, 0xf7]);
  const q = P.find((x) => x.label === 'Pipe/String Length G8');
  writeParam(d, q, 16383);
  assert.deepEqual(vlObj.sendParam(q, 16383, d, ctx), [0xf0, 0x43, 0x10, VL_ID, 0x20, 0x09, 0x69, 0x7f, 0x7f, 0xf7]);
  const r = P.find((x) => x.label === 'Breath Noise Level');
  const msg = exParam(0, VL_ID, [0x20, 0x00, 0x48], 99, 1);
  const n = vlObj.receive(msg, d, ctx);
  assert.equal(readParam(n, r), 99);
  // every parameter sends its own address and its stored bytes; breakpoints the whole element
  for (const x of P) {
    if (x.whole) { assert.equal(vlObj.sendParam(x, readParam(d, x), d, ctx).length, 1398, x.label); continue; }
    const m = vlObj.sendParam(x, readParam(d, x), d, ctx);
    assert.equal(m[4], 0x20);
    assert.equal(m[5] * 128 + m[6], x.vl.offset, x.label);
    assert.equal(m.length, 8 + x.vl.size);
    assert.equal(vlValue(d, x), x.vl.size === 2 ? m[7] * 128 + m[8] : m[7]);
  }
});

test('EX5 VL translator: same family exact, others keep the name and envelope', () => {
  const d = initVl();
  d[0] = 0x58; // a changed name byte
  const c = vlObj.toCommon(d);
  const back = vlObj.fromCommon(c);
  assert.deepEqual(Array.from(back.data), Array.from(d));
  const other = vlObj.fromCommon({ model: 1, kind: 'patch', name: 'Breathy', amp: { env: { attack: 0.5, decay: 0.2, sustain: 0.8, release: 0.3 } }, osc: [{ wave: 'saw' }] });
  assert.equal(vlName(other.data), 'Breathy');
  assert.ok(other.report.approximated.length > 0);
  assert.ok(other.report.dropped.some((x) => x.startsWith('oscillators')));
  assert.equal(other.data.length, VL_SIZE);
});

test('EX5 VL voice: element 1 shows the VL element (its own fields, texts and parameter changes)', { skip: !existsSync(BACKUP) }, async () => {
  const { voiceObj, paramMsg } = await import('../js/devices/defs/yamaha-ex5.js');
  const { voiceFromBulk } = await import('../js/devices/defs/yamaha-ex-voice.js');
  const { unpack7 } = await import('../js/devices/defs/yamaha-ex-sysex.js');
  const load = (f) => voiceFromBulk(unpack7(parseExBulk(Array.from(readFileSync(`${BACKUP}/${f}`))).raw));
  const vlP = voiceObj.params.filter((p) => p.engine === 'vl');
  assert.equal(vlP.length, 53);
  // no two VL fields share a bit
  const seen = new Map();
  for (const p of vlP) {
    const mask = p.size === 2 ? 0xffff : ((1 << p.bits) - 1) << p.shift;
    for (let i = 0; i < p.size; i++) {
      const m = p.size === 2 ? 0xff : mask;
      assert.equal((seen.get(p.offset + i) ?? 0) & m, 0, `${p.key} overlaps`);
      seen.set(p.offset + i, (seen.get(p.offset + i) ?? 0) | m);
    }
  }
  const tp = load('voice-pre1-077.syx');
  const awm = load('voice-int1-002.syx');
  const wave = vlP.find((p) => p.label === 'VL Wave');
  assert.equal(wave.format(readParam(tp, wave)), '133 Trumpet!');
  assert.deepEqual(wave.dynamic(tp), {});
  assert.equal(wave.dynamic(awm).hidden, true);
  assert.equal(voiceObj.params.find((p) => p.key === 'e1_5_02').dynamic(tp).hidden, true, 'the AWM view is dashed');
  // measured: EQ1 Freq at element byte 116 (70 00 37), EQ1 Gain -64 sent as 40h, the VL wave 256 = user VL257
  const eq1 = vlP.find((p) => p.label === 'EQ1 Freq');
  assert.deepEqual(paramMsg(eq1, 48, ctx), [0xf0, 0x43, 0x10, 0x5b, 0x70, 0x00, 0x37, 0x00, 0x00, 0x30, 0xf7]);
  const g1 = vlP.find((p) => p.label === 'EQ1 Gain');
  assert.deepEqual(paramMsg(g1, -64, ctx).slice(7, 10), [0, 0, 0x40]);
  const x = Uint8Array.from(tp);
  writeParam(x, g1, -64);
  assert.equal(x[g1.offset], 0x40);
  assert.deepEqual(paramMsg(wave, 256, ctx).slice(7, 10), [0, 2, 0]);
  // every VL element of the factory voices: a firmware text for each value
  let n = 0;
  for (const f of ['voice-int1-011.syx', 'voice-int1-021.syx', 'voice-int2-037.syx', 'voice-pre1-077.syx', 'voice-pre1-080.syx', 'voice-pre1-083.syx',
    'voice-pre1-085.syx', 'voice-pre2-005.syx', 'voice-pre2-069.syx', 'voice-pre2-097.syx', 'voice-pre2-101.syx', 'voice-pre2-104.syx',
    'voice-pre2-106.syx', 'voice-pre2-107.syx', 'voice-pre2-109.syx', 'voice-pre2-111.syx', 'voice-pre2-112.syx']) {
    const d = load(f);
    assert.equal(d[59] & 7, 1, f);
    for (const p of vlP) {
      const t = p.format(readParam(d, p));
      assert.ok(t && !/beyond/.test(t), `${f} ${p.label}: ${t}`);
      n++;
    }
  }
  assert.equal(n, 17 * 53);
  // a parameter change the unit sends for element 1 of a VL voice lands in the VL field
  const vs = vlP.find((p) => p.label === 'Vibrato Speed');
  const got = voiceObj.receive([0xf0, 0x43, 0x10, 0x5b, 0x60, 0x00, 0x23, 0x00, 0x00, 0x7f, 0xf7], tp, ctx);
  assert.equal(readParam(got, vs), 127);
});

test('VL ranges the EX5 enforces: breakpoints between their neighbours, Extend Control off = 8 bits', () => {
  const P = vlParams();
  const d = initVl();
  const p = (label) => P.find((x) => x.label === label);
  // InitVL Pipe/String Short Length breakpoints 4 / 6 = 56 / 68 (measured: 5 is kept between them)
  const bp5 = p('Pipe/String Short Length Breakpoint 5');
  const r = bp5.dynamic(d);
  assert.deepEqual([r.min, r.max], [56, 68]);
  assert.equal(r.options[0][1], noteName(56));
  assert.equal(bp5.whole, true, 'a breakpoint goes as the whole element');
  const ext = p('Embouchure Child Reed Resonance Freq Extend Control');
  const off = p('Embouchure Child Reed Resonance Freq Control Offset(max) 2');
  assert.equal(readParam(d, ext), 0);
  assert.deepEqual([off.dynamic(d).min, off.dynamic(d).max], [0, 255]);
  const x = Uint8Array.from(d);
  writeParam(x, ext, 1);
  assert.deepEqual(off.dynamic(x), {});
  assert.equal(p('Element Name 1').max, 126);
});
