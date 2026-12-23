// The CZ-230S editor against the unit's whole OS in the emulator (tools/casio/cz230s_machine.mjs). Skipped without its ROMs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, * as C from '../js/devices/defs/casio-cz230s.js';
import { TONE_PARAMS } from '../js/devices/defs/casio-cz-tone.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { requestTone, storeTone, decodeTone, isToneReply, isAck } from '../js/devices/defs/casio-cz101.js';

const tool = new URL('../tools/casio/cz230s_machine.mjs', import.meta.url);
const M = fs.existsSync(tool) ? await import(tool.href) : null;
const opts = { skip: M?.haveRom() ? false : 'no CZ-230S ROMs here' };
const u8 = (a) => Uint8Array.from(a);
const { B, partAt, initPlay } = C._test;

test('CZ-230S OS: all 100 tones are read; 96-99 are stored, nothing else', opts, () => {
  const u = new M.Cz230s().boot();
  const singles = [];
  for (let pp = 0; pp < 100; pp++) {
    const r = u8(u.midi(requestTone(0, pp), { after: 140 }));
    assert.ok(isToneReply(r), `tone ${pp}`);
    const d = decodeTone(r).data;
    assert.deepEqual(d, u8(u.tone(pp)));
    if ((d[0] & 3) < 2) singles.push(pp);
    // the CZ-101's tone: reading and writing every setting changes direction flags at most (bit 7 of a rate or level)
    const e = d.slice(); for (const p of TONE_PARAMS) p.set(e, p.get(e));
    e.forEach((x, i) => assert.equal(x & 0x7f, d[i] & 0x7f, `tone ${pp} byte ${i}`));
  }
  assert.deepEqual(singles, [16, 18, 32, 33, 48, 65, 88, 98], 'the tones the manual marks as 8-note: the names are in the right order');
  assert.deepEqual(u.midi(requestTone(0, 100)), []);
  assert.deepEqual(u.midi(requestTone(1, 0)), [], 'another channel');
  const t = def.objects[0].init();
  for (const pp of [95, 100]) assert.deepEqual(u.midi(storeTone(0, pp, t)), []);
  for (const pp of [96, 97, 98, 99]) { assert.ok(isAck(u8(u.midi(storeTone(0, pp, t))))); assert.deepEqual(u8(u.tone(pp)), t); }
});

test('CZ-230S OS: a page of settings sent at once arrives, in both modes', opts, () => {
  for (const mono of [0, 1]) for (const k of [0, 4, 5, 6, 11]) {
    const d = initPlay(); d[B.mono] = mono; d[B.key] = k; d[B.bend] = k + 1; d[B.portTime] = k * 9; d[B.local] = k & 1;
    for (let i = 0; i < 4; i++) { d[partAt(i, 0)] = (k * 8 + i * 23) % 100; d[partAt(i, 1)] = (k + i) & 1; }
    const u = new M.Cz230s({ hold: mono ? ['solo'] : [] }).boot(); u.key('solo', false); u.ms(50);
    const before = Array.from(u.ram.slice(0x70, 0x74));
    for (const m of C.allSettings(d, { channel: 0 })) u.midi(m, { after: 0 });
    u.ms(200);
    assert.equal(u.ram[0x07], k + 1); assert.equal(u.ram[0x08], k * 9);
    if (k !== 5) assert.equal(u.ram[0x7a], k > 5 ? k - 5 : 0x80 | (5 - k)); else assert.equal(u.ram[0x7a] & 15, 0);
    assert.equal(u.ram[0x14] & 0x80, k & 1 ? 0 : 0x80);
    assert.deepEqual(Array.from(u.ram.slice(0x70, 0x74)), mono ? [0, 1, 2, 3].map((i) => d[partAt(i, 0)]) : [d[partAt(0, 0)], ...before.slice(1)]);
    assert.equal(u.ram[0x68f] & 2, k & 1 ? 2 : 0);
  }
});

test('CZ-230S OS: tone settings reach the tone chip', opts, () => {
  const base = new M.Cz230s().boot().ram.slice();
  const run = (d) => {
    const ram = base.slice(); ram.set(d, 0x200 + 3 * 128); const u = new M.Cz230s({ ram }); u.ms(500);
    u.chip.log.length = 0; u.midi([0xc0, 99]); u.midi([0x90, 60, 100], { after: 200 }); u.midi([0x80, 60, 0], { after: 200 }); return JSON.stringify(u.chip.log);
  };
  const P = (k) => TONE_PARAMS.find((p) => p.key === k);
  const t = def.objects[0].init(); const set = (d, k, v) => writeParam(d, P(k), v);
  set(t, 'line', 3); set(t, 'detFine', 7);
  for (const L of [1, 2]) for (const e of ['dco', 'dcw', 'dca']) { for (let i = 1; i <= 8; i++) { set(t, `${e}${L}R${i}`, 90); set(t, `${e}${L}L${i}`, i % 2 ? 60 : 30); } set(t, `${e}${L}End`, 7); set(t, `${e}${L}Sus`, 4); }
  const ref = run(t); assert.equal(run(t), ref);
  // all 127 were tried once (docs); here one of each kind. A last step's level is always played as 0
  for (const k of ['line', 'detSign', 'detOct', 'wave1a', 'wave2b', 'mod', 'dco1Sus', 'dco1L7', 'dcw1R6', 'dcw2End', 'dca1L6', 'dca2R4'].filter(P)) {
    const p = P(k), r = paramRange(p), cur = readParam(t, p), v = p.options ? p.options.map((o) => o[0]).find((x) => x !== cur) : cur === r.max ? r.min : r.max;
    const d = t.slice(); writeParam(d, p, v); assert.notEqual(run(d), ref, k);
  }
  const d = t.slice(); set(d, 'dca1L8', 99); assert.equal(run(d), ref);
});

test('CZ-230S OS: MONO channels, and what stops MIDI', opts, () => {
  const u = new M.Cz230s({ hold: ['solo'] }).boot(); u.key('solo', false); u.ms(50);
  for (let c = 0; c < 16; c++) u.midi([0xc0 | c, 40 + c]);
  assert.deepEqual(Array.from(u.ram.slice(0x70, 0x74)), [40, 41, 42, 43]);
  assert.ok(isToneReply(u8(u.midi(requestTone(0, 3), { after: 140 }))));
  assert.deepEqual(u.midi(requestTone(1, 3), { after: 140 }), [], 'SysEx on the first channel only');
  M.MODES.forEach((name, mode) => assert.equal(new M.Cz230s({ mode }).boot().midi(requestTone(0, 3), { after: 140 }).length > 0, /Play$/.test(name), name));
  assert.deepEqual(new M.Cz230s({ midi: false }).boot().midi(requestTone(0, 3), { after: 140 }), []);
});
