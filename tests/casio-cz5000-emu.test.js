// The CZ-5000 editor's messages against the MIDI code of the unit's program ROM, run in parts (tools/casio/cz5000_parts.mjs
// says which routines are stand-ins). Skipped without the ROM files.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, * as C from '../js/devices/defs/casio-cz5000.js';
import { requestTone, storeTone, decodeTone, isToneReply, isAck } from '../js/devices/defs/casio-cz101.js';

const tool = new URL('../tools/casio/cz5000_parts.mjs', import.meta.url);
const M = fs.existsSync(tool) ? await import(tool.href) : null;
const opts = { skip: M?.haveRom() ? false : 'no CZ-5000 ROM here' };
const u8 = (a) => Uint8Array.from(a);

test('CZ-5000 ROM: tones asked for and stored; PROTECT, presets and the other modes', opts, () => {
  const u = new M.Cz5000Parts();
  for (const pp of [0x00, 0x1f]) {
    const r = u8(u.midi(requestTone(0, pp)));
    assert.ok(isToneReply(r));
    assert.deepEqual(decodeTone(r).data, u.tones[0x25 + pp]);
  }
  const t = def.objects[0].init();
  for (const [pp, at] of [[0x20, 5], [0x3f, 36], [0x60, 0]]) { assert.ok(isAck(u8(u.midi(storeTone(0, pp, t))))); assert.deepEqual(u.tones[at], t); }
  assert.deepEqual(u.midi(storeTone(0, 0x05, t)), []);
  const p = new M.Cz5000Parts({ protect: true });
  assert.deepEqual(p.midi(storeTone(0, 0x60, t)), []);
  assert.equal(p.midi(requestTone(0, 0x20)).length, 263);
  assert.deepEqual(new M.Cz5000Parts({ mode: M.KEY_SPLIT }).midi(requestTone(0, 0)), []);
});

test('CZ-5000 ROM: a sequence is read whole with one message', opts, () => {
  const u = new M.Cz5000Parts();
  const d = C.initSequence();
  let at = 0x68;
  for (let k = 0; k < 8; k++) { const n = 100 + 37 * k; const [a, e] = [0x8800 + at, 0x8800 + at + n]; d.set([4, 2, 0, a & 255, a >> 8, a & 255, a >> 8, e & 255, e >> 8], k * 13); for (let i = 0; i < n; i++) d[at + i] = (i * 7 + k) & 0x7f; d[at + n] = 0xff; at += n + 1; }
  u.ram.set(d, 0x800);
  const r = u8(u.midi(C.requestSequence(0)));
  assert.ok(C.isSequenceReply(r));
  const got = C.decodeSequence(r);
  assert.deepEqual(got.subarray(0, at), d.subarray(0, at));
  assert.equal(C.trackInfo(got, 7).bytes, 100 + 37 * 7);
});

test('CZ-5000 ROM: the settings of the Play page reach the unit', opts, () => {
  const { B, initPlay, PLAY_PARAMS } = C._test;
  // each message changes the unit's memory, and the values it holds afterwards differ with the value sent
  const after = (key, v, mono) => {
    const u = new M.Cz5000Parts({ mono: mono ? 8 : 0 }); const d = initPlay(); d[B.mono] = mono ? 1 : 0;
    const p = PLAY_PARAMS.find((x) => x.key === key); d[p.offset] = v;
    const m = C.playMessage(p, d, { channel: 0 }); assert.ok(m, key);
    if (mono) for (const n of [4, 8]) u.midi([0xb0, 126, n]); // a change of the count sets the channels up, which the unit's start does
    for (const x of Array.isArray(m[0]) ? m : [m]) u.midi(x);
    return Buffer.from([...u.ram.subarray(0, 0x4b), ...u.ram.subarray(0x70, 0x400)]).toString('hex');
  };
  for (const [key, a, b] of [['bend', 1, 9], ['key', 0, 9], ['glideNote', 0, 40], ['glideTime', 5, 80], ['depth', 5, 80], ['portTime', 5, 80], ['tune', 10, 100]]) assert.notEqual(after(key, a), after(key, b), key);
  for (const [key, a, b] of [['level2', 2, 13], ['slide2', 0, 2], ['channels', 2, 6]]) assert.notEqual(after(key, a, true), after(key, b, true), key);
  // portamento and glide of one channel: bits 5 and 6 of byte 9 of its record (19 bytes each from 0x8220)
  for (const [v, bits] of [[0, 0], [1, 0x20], [2, 0x40]]) assert.equal(Buffer.from(after('slide2', v, true), 'hex')[0x4b + (0x220 + 2 * 19 + 9 - 0x70)] & 0x60, bits);
});
