// The CZ-1 editor against the unit's own OS in the emulator (tools/casio/cz1_machine.mjs, both processors): expected
// values are what the OS shows, stores and answers. Skipped without the ROMs (re/casio/cz1.bin, cz1sub.bin).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, * as CZ from '../js/devices/defs/casio-cz1.js';
import * as T from '../js/devices/defs/casio-cz-tone.js';

const url = (p) => new URL(p, import.meta.url);
const skip = !(fs.existsSync(url('../re/casio/cz1.bin')) && fs.existsSync(url('../re/casio/cz1sub.bin')) && fs.existsSync(url('../tools/casio/cz1_machine.mjs')));
const [tone, op, play] = def.objects;
const P = (k) => CZ.BY_KEY.get(k);
const O = (k) => op.params.find((p) => p.key === k);
const Y = (k) => play.params.find((p) => p.key === k);
const ctx = { channel: 0 };
let base = null;
/** A unit after SYSTEM ALL INITIALIZE (the factory tones), TONE DATA = ENA, on tone A-1; the same for each test. */
async function unit(cart = null) {
  const { Cz1, KEYS } = await import('../tools/casio/cz1_machine.mjs');
  const m = new Cz1({ cart });
  if (cart || !base) {
    const [c, b] = KEYS.initialize; m.kc[c] &= ~(1 << b); m.ms(1600); m.press('right'); m.kc[c] |= 1 << b; m.ms(4500);
    m.press('midi'); assert.match(text(m), /PRG=ENA/); m.press('pageUp'); assert.match(text(m), /TONE DATA=DIS/); m.press('up'); assert.match(text(m), /TONE DATA=ENA/);
    m.press('normal'); m.press('bankA'); m.press('tone1'); m.ms(700); m.sent.length = 0;
    if (cart) return m;
    base = m.snapshot();
  }
  m.restore(base);
  return m;
}
const text = (m) => m.screen().join('|');
const list = (x) => (x == null ? [] : Array.isArray(x[0]) ? x : [x]);
/** Messages at the editor's pace. */
const send = (m, x, after = 60) => { let r = []; for (const b of list(x)) r = r.concat(m.midi(b, { after: Math.max(def.minGap, def.gapAfter(b)) })); m.ms(after); return r; };
const ask = (m, pp) => { const r = m.midi(CZ.requestTone(0, pp), { after: 130 }); assert.ok(CZ.isToneReply(r), `reply for ${pp}`); return CZ.decode(r).data; };
const askOp = (m, i) => { const r = m.midi(CZ.requestOp(0, i), { after: 40 }); assert.ok(CZ.isOpReply(r)); return CZ.decode(r).data; };
/** The factory tone and operation as the ROMs hold them; the DCW key follow byte as the editor has it (the CZ-101's). */
const factory = (m, i) => { const d = Uint8Array.from([...m.subRom.subarray(0x2000 + 128 * i, 0x2080 + 128 * i), ...m.rom.subarray(0x7700 + 16 * i, 0x7710 + 16 * i)]); for (const L of T.LINES) d[L.dcwKey + 1] = T.DCW_FOLLOW[Math.min(9, d[L.dcwKey] & 15)]; return d; };
const factoryOp = (m, i) => Uint8Array.from(m.rom.subarray(0x7b00 + 20 * i, 0x7b14 + 20 * i));
const nn = (v) => String(v).padStart(2, '0');
const valuesOf = (p) => (p.options ? p.options.map((o) => o[0]) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));

test('CZ-1 OS: the 64 factory tones and operations read; every tone byte is a parameter the editor holds', { skip }, async () => {
  const m = await unit();
  for (let i = 0; i < 64; i++) {
    const d = ask(m, i);
    assert.deepEqual(d, factory(m, i), `tone ${i}`);
    const raw = m.midi(CZ.requestTone(0, i), { after: 130 }); assert.deepEqual(Array.from(CZ.storeTone(0, i, d).slice(7)), Array.from(raw.slice(6)), 'the same bytes go back');
    assert.deepEqual(askOp(m, i), factoryOp(m, i), `operation ${i}`);
    // set every parameter to the value it reads: the same bytes come back
    const x = d.slice();
    for (const p of CZ.TONE_PARAMS) p.set(x, p.get(x));
    const [a, b] = [x, d].map((y) => { const z = y.slice(); for (const L of T.LINES) for (const o of [L.dca, L.dcw, L.dco]) for (let k = (z[o] & 7) + 1; k < 8; k++) z[o + 1 + 2 * k] = z[o + 2 + 2 * k] = 0; return z; });
    // the end step's direction flag: half the factory tones have it, the panel leaves it, the sound chip gets the same either way
    for (const z of [a, b]) { z[15] &= 0xc7; for (const L of T.LINES) for (const o of [L.dca, L.dcw, L.dco]) z[o + 1 + 2 * (z[o] & 7)] |= 0x80; }
    assert.deepEqual(a, b, `tone ${i} through the parameters`);
  }
});

test('CZ-1 OS: name, level and velocity: the display shows what the editor sent', { skip }, async () => {
  const m = await unit();
  let n = 0;
  const show = (key, page, want) => {
    for (const v of valuesOf(P(key)).filter((x, i, l) => i % 3 === 0 || i === l.length - 1)) {
      const d = tone.init(); P(key).set(d, v);
      m.restore(base); assert.ok(CZ.isAck(send(m, tone.sendParam(P(key), v, d, ctx)))); m.press(page);
      assert.match(text(m), want(v), `${key} = ${v}`); n++;
    }
  };
  for (const L of [1, 2]) {
    show(`level${L}`, `level${L}`, (v) => new RegExp(`LEVEL=${nn(v)}`));
    show(`velAmp${L}`, `velocity${L}`, (v) => new RegExp(`AMP=${nn(v)}\\|WAVE=00 PITCH=00`));
    show(`velWave${L}`, `velocity${L}`, (v) => new RegExp(`AMP=00\\|WAVE=${nn(v)} PITCH=00`));
    show(`velPitch${L}`, `velocity${L}`, (v) => new RegExp(`AMP=00\\|WAVE=00 PITCH=${nn(v)}`));
    show(`dcaKey${L}`, `ampKey${L}`, (v) => new RegExp(`AMP   RANGE=${v}`));
    show(`dcwKey${L}`, `waveKey${L}`, (v) => new RegExp(`WAVE  RANGE=${v}`));
  }
  assert.equal(n, 2 * (4 * 6 + 8));
  const d = tone.init(); tone.nameField.set(d, 'Ab 9 xyz (test)!'); m.restore(base); send(m, tone.nameField.send(d, ctx));
  assert.match(text(m), /\|Ab 9 xyz \(test\)!/); assert.equal(tone.name(ask(m, 0x60)), 'Ab 9 xyz (test)!');
});

test('CZ-1 OS: the panel writes the bytes the editor writes, and the unit sends them: the editor follows', { skip }, async () => {
  const m = await unit();
  const got = {};
  const g = { setObjectData: (k, d) => { got[k] = d; }, client: { on: (_e, fn) => { g.hear = fn; } } };
  CZ._test.follow({ g });
  const hear = () => { const b = m.sent.splice(0); for (let i = 0; i < b.length;) { let j = i + 1; if (b[i] === 0xf0) { while (j < b.length && b[j] !== 0xf7) j++; j++; g.hear(null, Uint8Array.from(b.slice(i, j))); } else while (j < b.length && b[j] < 128) j++; i = j; } };
  const turn = (page, right, key, steps) => {
    m.restore(base); m.press(page); m.ms(40); for (let i = 0; i < right; i++) m.press('right');
    const p = P(key);
    for (const k of ['up', 'up', 'up', 'down', 'down'].slice(0, steps)) {
      const before = m.ram.slice(0x880, 0x900); m.press(k); m.ms(420); hear();
      const os = ask(m, 0x60);
      assert.deepEqual(got.tone, os, `${key}: the tone the unit sent by itself`);
      for (const L of T.LINES) before[L.dcwKey + 1] = T.DCW_FOLLOW[before[L.dcwKey] & 15];
      const mine = os.slice(); mine.set(before); p.set(mine, p.get(os));
      assert.deepEqual(mine, os, `${key} at "${text(m)}"`);
    }
  };
  turn('level1', 0, 'level1', 5); turn('level2', 0, 'level2', 5); turn('velocity1', 0, 'velAmp1', 5); turn('velocity1', 1, 'velWave1', 5); turn('velocity2', 2, 'velPitch2', 5);
  turn('waveKey2', 0, 'dcwKey2', 5); turn('ampKey1', 0, 'dcaKey1', 5); turn('ampEnv1', 0, 'dca1R1', 5); turn('ampEnv2', 1, 'dca2L1', 5); turn('waveEnv1', 0, 'dcw1R1', 5); turn('waveEnv2', 1, 'dcw2L1', 5); turn('pitchEnv1', 0, 'dco1R1', 5); turn('pitchEnv2', 1, 'dco2L1', 5);
  turn('vibrato', 1, 'vibDelay', 5); turn('vibrato', 2, 'vibRate', 5); turn('vibrato', 3, 'vibDepth', 5); turn('detune', 2, 'detFine', 5); turn('octave', 0, 'octave', 5);
  m.restore(base); m.press('operation'); m.ms(300); m.press('tone4'); m.ms(500); hear();
  assert.deepEqual(got.op, factoryOp(m, 3), 'the operation chosen on the panel');
});

test('CZ-1 OS: storing at the editor\'s pace: 64 tones and 64 operations, all taken; edits leave the memories alone', { skip }, async () => {
  const m = await unit();
  const tones = [], ops = [];
  for (let i = 0; i < 64; i++) {
    tones.push(factory(m, 63 - i)); ops.push(factoryOp(m, 63 - i));
    const r = send(m, CZ.storeTone(0, i, tones[i]), 0); assert.ok(CZ.isAck(r), `ack ${i}`); assert.doesNotMatch(text(m), /DATA/);
  }
  for (let i = 0; i < 64; i++) assert.ok(CZ.isAck(send(m, CZ.storeOp(0, i, ops[i]), 0)));
  for (let i = 0; i < 64; i++) { assert.deepEqual(ask(m, i), tones[i]); assert.deepEqual(askOp(m, i), ops[i]); }
  m.restore(base);
  const d = tone.init();
  for (let v = 0; v < 20; v++) { P('detFine').set(d, v); assert.ok(CZ.isAck(send(m, tone.sendParam(null, 0, d, ctx), 0))); }
  assert.deepEqual(ask(m, 0x60), d); assert.deepEqual(ask(m, 0), factory(m, 0));
  // a CZ-101 tone: taken as the editor makes it
  const cz101 = [0xf0, 0x44, 0, 0, 0x70, 0x20, 0x60, ...Array.from(T.initTone()).flatMap((x) => [x & 15, x >> 4]), 0xf7];
  assert.deepEqual(CZ._test.toneOf(Uint8Array.from(cz101)).data.slice(0, 128), T.initTone());
  assert.ok(CZ.isAck(send(m, cz101))); assert.deepEqual(ask(m, 0x60).slice(0, 128), T.initTone());
  // in Operation Memory mode an edit is answered but not taken; in Multi channel mode nothing is, and nothing is read:
  // storing leaves that mode first
  const edit = CZ.storeTone(0, 0x60, d);
  m.restore(base); m.midi(CZ.setting(0, 0x4d, 0x60), { after: 400 }); let was = ask(m, 0x60); assert.ok(CZ.isAck(send(m, edit, 200))); assert.deepEqual(ask(m, 0x60), was);
  m.restore(base); m.midi(CZ.setting(0, 0x50, 0x40), { after: 400 }); assert.ok(CZ.isAck(send(m, CZ.storeTone(0, 7, d), 200))); assert.equal(m.midi(CZ.requestTone(0, 7), { after: 200 }).length, 0);
  m.midi(CZ.setting(0, 0x50, 0), { after: 300 }); assert.deepEqual(ask(m, 7), factory(m, 7));
  m.midi(CZ.setting(0, 0x50, 0x40), { after: 400 }); send(m, tone.slots.store(0, 7, ctx, d), 200); assert.deepEqual(ask(m, 7), d);
  m.midi(CZ.setting(0, 0x50, 0x40), { after: 400 }); send(m, op.slots.store(0, 7, ctx, ops[1]), 200); assert.deepEqual(askOp(m, 7), ops[1]);
  m.midi(CZ.setting(0, 0x50, 0x40), { after: 400 }); const first = def.fullDump[0].bytes(ctx); m.midi(first[0], { after: 60 }); assert.ok(CZ.isToneReply(m.midi(first[1], { after: 200 })));
  m.restore(base);
  // refused without an answer: PROTECT, a cartridge place, another channel, TONE DATA = DIS, MIDI off
  assert.equal(m.midi(CZ.storeTone(0, 0x40, d), { after: 150 }).length, 0);
  assert.equal(m.midi(CZ.requestTone(1, 0x60), { after: 150 }).length, 0);
  m.protect(true); m.ms(60); assert.equal(m.midi(CZ.storeTone(0, 0x60, tones[1]), { after: 150 }).length, 0); assert.equal(m.midi(CZ.storeOp(0, 1, ops[1]), { after: 150 }).length, 0);
  m.restore(base); m.press('midi'); m.press('pageUp'); m.press('down'); assert.match(text(m), /DIS/); assert.equal(m.midi(CZ.requestTone(0, 0), { after: 150 }).length, 0);
  m.restore(base); m.press('midiOn'); m.ms(100); assert.equal(m.midi(CZ.requestTone(0, 0), { after: 150 }).length, 0);
});

// where each mode's bytes live (the OS's own tables at 0x6A24)
const table = (m, mode) => { let a = [0x6a24, 0x6a40, 0x6a64][mode]; const n = m.rom[a] + 1; return Array.from({ length: n }, (_, i) => m.rom[a + 1 + 2 * i] | (m.rom[a + 2 + 2 * i] << 8)); };
/** What the OS would store as an operation memory now. */
const opState = (m) => { const mode = { 1: 0, 2: 1, 4: 2 }[m.ram[0x0e] & 7]; const d = new Uint8Array(20); table(m, mode).forEach((a, i) => { d[i] = a >= 0x8000 ? m.ram[a - 0x8000] : m.rom[a]; }); return d; };
const used = [12, 17, 20];
const same = (a, b) => { const n = used[a[0]]; return [a.slice(0, n), b.slice(0, n)]; };

test('CZ-1 OS: an operation built with single settings is the one the memory holds: 32 factory operations and random ones, from any mode and page', { skip }, async () => {
  const m = await unit();
  let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const starts = [[], ['operation'], ['toneMix'], ['keySplit', 'pageUp', 'pageUp'], ['solo'], ['toneMix', 'pageUp'], ['bendRange'], ['midi'], ['wave1']];
  const go = (d, i) => {
    m.restore(base); for (const k of starts[i % starts.length]) { m.press(k); m.ms(200); }
    send(m, CZ.opMessages(d, 0), 150);
    const [a, b] = same(opState(m), d); assert.deepEqual(a, b, `operation ${i}: ${CZ.opName(d)} from ${starts[i % starts.length]}`);
    assert.doesNotMatch(text(m), /FULL|ERROR/);
  };
  for (let i = 0; i < 64; i += 2) go(factoryOp(m, i), i % 9);
  for (let i = 0; i < 27; i++) {
    const d = CZ.initOp(rnd(3));
    for (const p of op.params) { if (p.key === 'mode' || p.dynamic?.(d, {})?.hidden) continue; const v = valuesOf(p).filter((x) => !/^tone/.test(p.key) || x >= 0x40); if (p.set) p.set(d, v[rnd(v.length)]); else d[p.offset] = v[rnd(v.length)]; }
    go(d, i);
  }
});

test('CZ-1 OS: one change at a time on the operation page, and what the display then says', { skip }, async () => {
  const m = await unit();
  let n = 0;
  const change = (d, key, v) => { const p = O(key); if (p.set) p.set(d, v); else d[p.offset] = v; send(m, op.sendParam(p, v, d, ctx), 200); const [a, b] = same(opState(m), d); assert.deepEqual(a, b, `${key} = ${v}`); n++; };
  for (const mode of [0, 1, 2]) {
    const d = CZ.initOp(mode);
    m.restore(base); send(m, CZ.opMessages(d, 0), 150);
    const order = op.params.filter((p) => p.key !== 'mode' && !p.dynamic?.(d, {})?.hidden);
    for (const p of [...order, ...order.slice().reverse()]) { const all = valuesOf(p).filter((x) => !/^tone/.test(p.key) || x >= 0x40); for (const v of [all[0], all.at(-1)]) change(d, p.key, v); }
    for (const other of [1, 2, 0, 2, 1, 0]) change(d, 'mode', other);
  }
  assert.ok(n > 150);
  m.restore(base);
  const shown = (mode, set, re) => { const d = CZ.initOp(mode); for (const [k, v] of Object.entries(set)) O(k).set ? O(k).set(d, v) : (d[O(k).offset] = v); send(m, CZ.opMessages(d, 0), 100); const last = Object.keys(set).at(-1); send(m, CZ.opMessage(O(last), d, ctx), 300); for (let i = 0; i < 6 && mode && !re.test(text(m)); i++) { m.press('pageUp'); m.ms(150); } assert.match(text(m), re); };
  shown(0, { sweep: 1, portTime: 42 }, /PORTAMENTO\s*\|SWEEP=1  TIME=42/); shown(0, { glideTime: 9, glideNote: -7 }, /NOTE=-07 TIME=09/); shown(0, { bend: 12 }, /BEND RANGE\s*\|\s*RANGE=12/); shown(0, { wheel: 88 }, /MOD\.WHEEL\s*\|\s*DEPTH=88/);
  shown(0, { touch: 3 }, /MOD\.AFTER TOUCH \|\s*DEPTH=03/); shown(0, { ampTouch: 15 }, /AMP\.AFTER TOUCH \|\s*RANGE=15/); shown(0, { chorus1: 0 }, /CHORUS\s*\|\s*OFF/);
  shown(1, { level1: 4, level2: 9 }, /LEV1=04  LEV2=09/); shown(1, { detOct: 3, detNote: 11, detSign: 1, detFine: 47 }, /TONE2  \(-\) OCT=3\|NOTE=11  FINE=47/); shown(1, { chorus1: 1, chorus2: 0 }, /TN1=ON   TN2=OFF/);
  shown(2, { split: 41, level1: 3, level2: 12 }, /41 LEV=03 LEV=12/); shown(2, { oct1: 1, oct2: -2 }, /LOW=\+1   UPP=-2/); shown(2, { pedal: 1 }, /LOW=DIS  UPP=ENA/); shown(2, { chorus1: 0, chorus2: 1 }, /LOW=OFF  UPP=ON/);
  // a memory opened with Edit while the unit plays something else: the first change sends all of it
  m.restore(base); send(m, tone.slots.recall(0, 2, ctx), 300); const e = factoryOp(m, 9); O('level1').set(e, 6); send(m, op.sendParam(O('level1'), 6, e, ctx), 300);
  { const [a, b] = same(opState(m), e); assert.deepEqual(a, b); } assert.equal(op.sendParam(O('level1'), 7, (O('level1').set(e, 7), e), ctx).filter((x) => x[5] === 0x46).length, 1); assert.ok(op.sendParam(O('level1'), 8, (O('level1').set(e, 8), e), ctx).length < 8);
  // stored, chosen and read back
  const d = factoryOp(m, 9); assert.ok(CZ.isAck(send(m, op.slots.store(0, 33, ctx, d)))); send(m, op.slots.recall(0, 5, ctx), 300); assert.match(text(m), /OPEM I\.A-8 I\.C-4/); send(m, op.slots.recall(0, 33, ctx), 300); assert.match(text(m), /OPEM I\.B-5 I\.A-3/);
  assert.equal(CZ.opName(d), 'Split I.B-5 / I.A-3');
  send(m, tone.slots.recall(0, 20, ctx), 300); assert.match(text(m), /INTERNAL\*  C-5/);
});

test('CZ-1 OS: play settings and the 16 channels', { skip }, async () => {
  const m = await unit();
  const d = play.init();
  for (const [v, name] of Y('key').options) { d[1] = v; send(m, play.sendParam(Y('key'), v, d, ctx), 40); assert.equal(m.ram[0x38], v); const s = text(m).match(/KEY=([A-G])(\{\d\})?/); assert.equal(s[1] + (s[2] === '{1}' ? 'b' : s[2] ? '#' : ''), name.split(' ')[0]); }
  d[2] = 0; send(m, play.sendParam(Y('local'), 0, d, ctx)); assert.equal(m.ram[0x40] & 0x80, 0); d[2] = 1; send(m, play.sendParam(Y('local'), 1, d, ctx)); assert.equal(m.ram[0x40] & 0x80, 0x80);
  const at = CZ._test.partAt;
  const check = (label) => {
    for (let i = 0; i < 16; i++) {
      assert.equal(m.ram[0xe86 + i], d[at(i, 0)], `${label}: tone ${i}`); assert.equal(m.ram[0xeb6 + i], d[at(i, 1)], `${label}: voices ${i}`); assert.equal(m.ram[0xe96 + i], d[at(i, 2)], `${label}: level ${i}`);
      assert.equal(m.ram[0xe76 + i] & 0x60, [0, 0x20, 0x40][d[at(i, 3)]], `${label}: slide ${i}`);
    }
  };
  d[0] = 1; send(m, play.sendParam(Y('multi'), 1, d, ctx), 200); assert.match(text(m), /MULTI|CHECK/); check('on');
  for (let i = 0; i < 16; i++) d.set([0x40 + ((i * 11) % 64), [4, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 1][i], 1 + ((i * 7) % 15), i % 3], at(i, 0));
  send(m, CZ._test.allPlay(d, ctx), 200); check('all');
  const set = (key, v) => { const p = Y(key); d[p.offset] = v; send(m, play.sendParam(p, v, d, ctx), 60); check(key); };
  set('voices0', 2); set('voices15', 3); set('tone9', 0x7f); set('level2', 1); set('slide4', 1); set('slide4', 0); set('slide5', 2); set('voices9', 0); set('level0', 15);
  assert.doesNotMatch(text(m), /FULL/);
  d[0] = 0; send(m, play.sendParam(Y('multi'), 0, d, ctx)); assert.equal(m.ram[0x40] & 1, 0);
});

test('CZ-1 OS: a cartridge: its tones are chosen, then read as the tone being edited', { skip: skip || !fs.existsSync(url('../re/casio/fw/casio_cz-1_cartridges_rc-10_rc-30/casio_cz1_cartridge_rc10.bin')) }, async () => {
  const rc10 = new Uint8Array(fs.readFileSync(url('../re/casio/fw/casio_cz-1_cartridges_rc-10_rc-30/casio_cz1_cartridge_rc10.bin'))).slice(0, 0x4000);
  const m = await unit(rc10);
  const api = { ctx, send: async (x) => send(m, x, 0), request: async (b, match, get) => { const r = Uint8Array.from(m.midi(b, { after: 300 })); assert.ok(match(r)); return get(r); } };
  const names = [];
  for (const i of [0, 1, 17, 63]) { const d = await tone.slots.fetch(api, 0x40, i); names.push(tone.name(d)); assert.match(text(m), new RegExp(`CARTRIDGE\\* ${CZ.placeLabel(i)}`)); assert.deepEqual(d.slice(0, 18), rc10.slice(128 * i, 128 * i + 18)); }
  assert.deepEqual(names.slice(0, 2), ['BRASS 7', 'BRASS 8']);
  assert.deepEqual(await tone.slots.fetch(api, 0, 1), factory(m, 1), 'the internal ones as ever');
  send(m, tone.slots.recall(0, 3, ctx), 300); assert.match(text(m), /INTERNAL\*  A-4/);
});

test('CZ-1 OS and the simulator answer alike', { skip }, async () => {
  const m = await unit();
  const sim = def.simulate();
  for (let i = 0; i < 64; i++) { sim.state.tones[i] = factory(m, i); sim.state.ops[i] = factoryOp(m, i); }
  sim.state.edit = factory(m, 0);
  const d = tone.init();
  const plain = (cmd, pp) => [0xf0, 0x44, 0, 0, 0x70, cmd, pp, 0x70, 0x31, 0xf7];
  const script = [CZ.requestTone(0, 0x60), [0xc0, 3], CZ.requestTone(0, 0x60), plain(0x10, 5), CZ.requestTone(0, 0x40), CZ.requestTone(0, 0x61), CZ.storeTone(0, 9, d), CZ.requestTone(0, 9), CZ.requestTone(0, 0x60), CZ.storeTone(0, 0x60, factory(m, 7)), CZ.requestTone(0, 0x60), CZ.requestTone(0, 9),
    CZ.requestOp(0, 7), CZ.requestOp(0, 0x60), CZ.storeOp(0, 7, factoryOp(m, 30)), CZ.requestOp(0, 7), CZ.requestTone(2, 1), CZ.storeTone(0, 0x40, d), CZ.setting(0, 0x4d, 0), [0xc0, 100], CZ.requestTone(0, 0x60), CZ.setting(0, 0x50, 0), CZ.requestTone(0, 3)];
  script.forEach((x, i) => assert.deepEqual((sim.handle(Uint8Array.from(x)) || []).flat(), m.midi(x, { after: 350 }), `message ${i}: ${x.slice(0, 8).map((q) => q.toString(16))}`));
});
