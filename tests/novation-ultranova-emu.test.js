// Novation UltraNova: the editor's messages in the unit's own operating system 2.0.00, run in an emulator of its board
// (tools/novation/h8/un_board.mjs), and every shown value against the texts the system prints. Skips without the image in re/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { M, PARAMS, initPatch, initGlobal, convert, decodePatch, decodeGlobal, channelOf, kindOf } from '../js/devices/defs/novation-ultranova.js';
import { ROWS, GLOBALS, TWEAKS, FX } from '../js/devices/defs/novation-ultranova-data.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const TEXTS = path('re/other/pop/un/texts.json'), LISTS = path('re/other/pop/un/lists.json'), BOARD = '../tools/novation/h8/un_board.mjs';
const { haveUn, bootUn } = existsSync(path('tools/novation/h8/un_board.mjs')) ? await import(BOARD) : { haveUn: false };
const skip = haveUn ? false : 'the UltraNova system is not here';
const skipTexts = existsSync(TEXTS) && existsSync(LISTS) ? false : 'the texts of the system are not here';
const BUF = 0x2070a, SET = 0x20d0a, SAVED = 0xff000;
const [patch, global] = def.objects;
let unit;
const u = () => (unit ??= bootUn({ cycles: 4e8 }));
const buf = () => Uint8Array.from(u().mem.subarray(BUF, BUF + 512)), set = () => Uint8Array.from(u().mem.subarray(SET, SET + 240));
const slot = (b, i) => Uint8Array.from(u().store.subarray((b - 1) * 0x10000 + i * 512, (b - 1) * 0x10000 + i * 512 + 512));
const same = (a, b, what) => assert.deepEqual([...a].map((x, i) => (x === b[i] ? null : `${i.toString(16)}: ${x} / ${b[i]}`)).filter(Boolean), [], what);
const send = (msgs, run = 1e7) => { for (const m of Array.isArray(msgs[0]) ? msgs : [msgs]) u().send(m); u().run(run); };
const ctx = (o = {}) => ({ channel: 0, deviceId: 0x7f, data: {}, loaded: new Set(), names: {}, ...o });
const value = (p, pass) => (p.options ? p.options[[p.options.length - 1, 0, p.options.length >> 1][pass]][0] : [p.max, p.min, (p.min + p.max) >> 1][pass]);
const protect = (v) => { const p = global.params.find((x) => x.offset === 2); send(p.send(v, ctx(), set())); };

test('a whole patch, a name, the settings: sent, held and asked for, over MIDI and USB', { skip }, () => {
  const d = initPatch();
  u().exchange(M.patch(d)); same(buf(), d);
  for (const way of ['exchange', 'usb']) { const r = u()[way](M.askPatch()); assert.equal(r.length, 1); assert.equal(kindOf(r[0]), 0); same(decodePatch(r[0]), d); }
  const n = patch.nameField.set(d, 'Emulator 1234567'); n[0x12] = 3; n[0x13] = 4;
  u().exchange(M.name(n)); u().run(1e7); same(buf(), n); assert.match(u().shown()[1], /Emulator 1234567/);
  const g = set(), r = u().exchange(M.askGlobal()); assert.equal(r.length, 1); same(decodeGlobal(r[0]), g);
  const usb = Uint8Array.from(d); usb[0x4f] = 33; u().usb(M.patch(usb)); same(buf(), usb);
});

test('every parameter of a patch: its lowest, middle and highest value arrive in its byte', { skip }, () => {
  const d = buf();
  let n = 0;
  for (const pass of [0, 1, 2]) {
    for (const p of PARAMS) { if (p.readOnly || p.key === 'target') continue; const v = value(p, pass); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); send(p.send(v, ctx(), d), 2.5e5); n++; }
    u().run(1e7); same(buf(), d, `pass ${pass}`);
  }
  assert.ok(n > 1300);
});

test('every setting arrives; Store settings keeps them; a new channel counts at once', { skip }, () => {
  const d = set(), was = set();
  for (const pass of [0, 1, 2]) {
    for (const p of global.params) { if (p.readOnly || p.key === 'start' || p.offset === 6) continue; const v = value(p, pass); writeParam(d, p, v); send(p.send(v, ctx(), d), 2.5e5); }
    u().run(1e7); same(set(), d, `pass ${pass}`);
  }
  protect(0);
  was[8] = 70; u().exchange(global.sendAll.build(was)); u().run(1e7);
  same(set(), was); same(u().store.subarray(SAVED, SAVED + 240), was);
  const c = ctx({ data: { global: was }, loaded: new Set(['global']) }), ch = global.params.find((p) => p.offset === 6), wave = PARAMS[0], d2 = buf();
  for (const v of [4, 0]) { writeParam(was, ch, v); send(ch.send(v, c, was)); assert.equal(set()[6], v); assert.equal(channelOf(c), v); d2[0x21] = 5 + v; send(wave.send(5 + v, c, d2)); assert.equal(buf()[0x21], 5 + v); }
});

test('a store lands in its slot, is read back and selected; Protect refuses it; Local works', { skip }, () => {
  const d = patch.nameField.set(initPatch(), 'Stored');
  u().exchange(patch.slots.store(3, 77, ctx(), d)); u().run(1e7); same(slot(3, 77), d);
  const r = u().exchange(M.askStored(3, 77)); assert.equal(r.length, 1); assert.deepEqual([...r[0].slice(7, 13)], [1, 1, 0x10, 0, 3, 77]); same(decodePatch(r[0]), d);
  send(patch.slots.recall(3, 77, ctx()), 3e7); same(buf(), d); assert.match(u().shown()[1], /C077 +Stored/);
  protect(1);
  u().exchange(M.store(3, 78, d)); u().run(1e7); assert.ok(slot(3, 78).every((x) => x !== 83)); assert.match(u().shown().join(), /PROTECT|Stored/i);
  protect(0);
  const sent = (a) => global.actions[a].run({ ctx: ctx(), send: (m) => send(m) });
  sent(0); assert.equal(u().mem[0x13f51], 0); sent(1); assert.equal(u().mem[0x13f51], 1);
});

test('messages with a wrong header are ignored: nothing changes, nothing is answered', { skip }, () => {
  const other = initPatch(); other[0x4f] = 11;
  const b = buf(), g = set(), s = Buffer.from(u().store);
  for (const m of [M.patch(other), M.store(2, 9, other), M.askPatch(), M.askStored(3, 77), M.askGlobal(), M.global(initGlobal()), M.name(other)]) {
    for (const at of [1, 2, 3, 4, 5, 6]) { const x = [...m]; x[at] = at === 6 ? 9 : (x[at] ^ 0x15) & 127; assert.equal(u().exchange(x).length, 0, `${m[7]} ${at}`); }
  }
  u().run(1e7); same(buf(), b); same(set(), g); assert.equal(Buffer.compare(Buffer.from(u().store), s), 0);
});

test('patches of every older system are converted as the unit converts them', { skip }, () => {
  let seed = 7;
  const rnd = () => ((seed = step(seed)) >> 16) & 127;
  for (const v of [[0, 0x20], [0, 0x21], [0, 0x22], [0, 0x29], [0, 0x2a], [1, 0], [9, 6], [9, 7]]) {
    for (const k of [0, 1, 2, 3]) {
      const o = Uint8Array.from({ length: 512 }, rnd);
      o.fill(65, 2, 18); [o[0], o[1]] = v;
      if (k === 1) o[0x1b2] = o[0x1b3] = o[0x141] = o[0x12] = 0;
      if (k > 1) o[0x12b] = k === 2 ? 0 : 127;
      u().exchange(M.patch(o)); u().run(2e6); same(buf(), convert(o), `${v} ${k}`);
    }
  }
});

test('the character 11h in a name stops the unit: the editor never sends it', { skip }, () => {
  const d = initPatch(); d[3] = 0x11;
  const m = bootUn({ cycles: 4e8 });
  m.exchange(M.patch(d)); assert.equal(m.exchange(M.askPatch()).length, 1);
  m.exchange([...M.patch(d).slice(0, 13), ...d, 0xf7]); assert.equal(m.exchange(M.askPatch()).length, 0);
});

test('every list and range is the one the unit shows', { skip: skipTexts }, () => {
  const T = JSON.parse(readFileSync(TEXTS, 'utf8')), lists = JSON.parse(readFileSync(LISTS, 'utf8'));
  const clean = (x) => String(x).replace(/[^\x20-\x7e]/g, '').trim(), num = (x) => clean(x).replace(/\s+/g, '');
  for (const [flag, rows] of [[0, ROWS], [0x1000, GLOBALS]]) {
    for (const r of rows) {
      const byte = r[0], t = flag ? r[4] : r[5], at = byte >= 0x146 && byte < 0x1aa ? 0x1a5 + (byte - 0x146) % 5 : byte;
      const rec = T.find((x) => x.byte === (flag | at) && (t.shift === undefined || x.shift === t.shift) && x.texts.length > 1 && !(at === 0x57 && x.min === 0 && /<>/.test(x.name)) && !/EditGroup|Whlights/i.test(x.name) && x.type);
      if (!rec) { assert.ok(!r[1] || ['Latch', 'Chord'].includes(r[1]) || byte === 0x130, `${byte.toString(16)} ${r[1]}`); continue; }
      if (t.pair) continue;
      const lo = t.options ? t.options[0][0] : t.min, hi = t.options ? t.options.at(-1)[0] : t.max;
      if (t.shift === undefined) assert.deepEqual([lo, hi], [rec.min, rec.max], r[1]); else assert.equal(t.options.length, rec.texts.length, r[1]);
      if (t.options) continue;
      rec.texts.forEach((x, i) => { const v = lo + i, own = num(t.format ? t.format(v) : v).replace(/(st|ct|dB|:1)$/, ''); if (/^[+-]?[\d.]+(dB)?$/.test(num(x))) assert.equal(own, num(x).replace('dB', ''), `${r[1]} ${v}`); });
    }
  }
  lists.tweak.forEach(([, name, ctl], i) => assert.equal(TWEAKS[i], name === 'Reserved' ? null : ctl, String(i)));
  // the pages of the effects: the unit's headings and what follows each
  const heads = { EQ: 'EQ', COMPRES1: 'Compressor 1', COMPRES2: 'Compressor 2', DISTORT1: 'Distortion 1', DISTORT2: 'Distortion 2', DELAY1: 'Delay 1', DELAY2: 'Delay 2', REVERB1: 'Reverb 1', REVERB2: 'Reverb 2', CHORUS1: 'Chorus 1', CHORUS2: 'Chorus 2', CHORUS3: 'Chorus 3', CHORUS4: 'Chorus 4' };
  for (const [h, card] of Object.entries(heads)) {
    const from = T.findIndex((x) => clean(x.name) === h), page = [];
    for (let i = from + 1; T[i].kind !== 8; i++) page.push(T[i].byte);
    assert.deepEqual(page.sort((a, b) => a - b), PARAMS.filter((p) => p.group === card).map((p) => p.offset).sort((a, b) => a - b), card);
  }
  assert.equal(FX.length, T.find((x) => x.name.trim() === 'Slot1FX').texts.length);
});
