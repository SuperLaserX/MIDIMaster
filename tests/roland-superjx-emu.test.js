// The JX-10 and MKS-70 editors against the units' own operating systems (JX-10 2.30, MKS-70 1.08 and 1.03), run in
// tools/roland/jx/jx10_board.mjs: every patch setting, whole tones and patches, stores, reading, the cartridge, presets.
// Skipped without the EPROM images.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/fakedom.js';
import { SuperJxBoard, image, present } from '../tools/roland/jx/jx10_board.mjs';
import * as T from '../js/devices/defs/roland-jx-tone.js';
import * as S from '../js/devices/defs/roland-superjx.js';
import jx from '../js/devices/defs/roland-jx10.js';
import mks from '../js/devices/defs/roland-mks70.js';
import { Emitter } from '../js/core/emitter.js';
import { paramRange, readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const CH = 3, values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : T.upTo(max - min + 1).map((i) => min + i); };
const obj = (def, k) => def.objects.find((o) => o.key === k), same = (a, b) => Buffer.from(a).equals(Buffer.from(b));
let seed = 11; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const letters = (n) => String.fromCharCode(...T.upTo(n).map(() => 65 + rnd(26)));
const some = (params, d) => { for (const p of params) { const v = values(p); writeParam(d, p, v[rnd(v.length)]); } return d; };
const tones = () => T.upTo(50).map(() => T.setName(some(T.PARAMS, T.initTone()), letters(10)));
const patches = (def) => T.upTo(64).map(() => obj(def, 'patch').nameField.set(some(obj(def, 'patch').params, S.initPatch()), letters(18)));
function memory(settings, t, p) { const r = new Uint8Array(0x1800); r.set(settings); t.forEach((d, i) => r.set(d, 0x60 + 59 * i)); p.forEach((d, i) => r.set(S.pack(d), 0xbe6 + 48 * i)); return r; }
function cartridge(t, p) { const r = new Uint8Array(S.CART); r.set([0xa5, 0x2c]); t.forEach((d, i) => r.set(d, S.CART_TONES + 59 * i)); p.forEach((d, i) => r.set(S.pack(d), S.CART_PATCHES + 48 * i)); return r; }
const MKS = [0, CH, 127, 127, 0, 127, 127, 127, 1, 127, 127, 127], JX = [CH, 127, CH, 127, 127, 127, 127, 127, 127, 127, 127, 1, 127, 127, 127, 127, 127, 127, 127, 127];

/** A device page's context whose transport is the unit in the emulator; it runs while something listens. */
function open(def, id, model, u) {
  const tr = new Emitter(), off = { stop: false }; let seen = 0, msg = null;
  Object.assign(tr, { sim: {}, send: (b) => { u.send(Array.from(b)); } });
  const g = { entry: { id, model }, def, transport: tr, ctx: { channel: CH, loaded: new Set(), names: {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => { g.failed = e.message; }, objectData: {}, setObjectData: (k, d) => { g.objectData[k] = d; }, setSlotName() {}, client: { send: (m) => tr.send(m) }, host: { library: { put: async () => {} } } };
  g.loadedKeys = g.ctx.loaded;
  const midi = (b) => { if (b === 0xf0) msg = []; msg?.push(b); if (b === 0xf7 && msg) { const m = Uint8Array.from(msg); msg = null; for (const o of def.objects) { const d = o.receive?.(m, g.objectData[o.key] ?? o.init()); if (d) g.objectData[o.key] = d; } tr.emit('sysex', m); } };
  (async () => { while (!off.stop) { u.run(20); const l = u.midi(); for (; seen < l.length; seen++) midi(l[seen]); await new Promise((r) => { setImmediate(r); }); } })();
  return { g, api: { g, ctx: g.ctx, toast() {} }, close: () => { off.stop = true; } };
}
const give = (u, def, msgs) => { for (const m of msgs) { u.send(Array.from(m)); u.drain(def.gapAfter(m)); } };
const list = (m) => (Array.isArray(m[0]) ? m : [m]);
const liveTone = (u, half) => { const d = u.mem(half === 'b' ? 0x1700 : 0x7f80, 59); d[10] = 32; return d; };
/** The patch being played, in the page's form (shifts as the messages carry them). */
const livePatch = (u) => { const d = S.initPatch(); d.set(S.sevens(u.mem(0x7f40, S.SENT))); return d; };

for (const model of ['mks70', 'mks70old']) {
  const skip = present(model) ? false : 'no EPROM image', tone = obj(mks, 'tone'), patch = obj(mks, 'patch'), ctx = { channel: CH, loaded: new Set() };
  test(`${model}: every value of every setting of the patch and both tones`, { skip }, () => {
    const t = tones(), p = patches(mks), u = new SuperJxBoard(model, { ram: memory(MKS, t, p) }).boot(); let n = 0;
    let d = S.initPatch(); give(u, mks, patch.sendAll.build(d, ctx)); assert.deepEqual(livePatch(u), d);
    for (const q of patch.params) for (const v of values(q)) {
      d = d.slice(); writeParam(d, q, v); give(u, mks, list(patch.sendParam(q, v, d, ctx))); u.run(30); n++; assert.deepEqual(livePatch(u), d, `${q.key} ${v}`);
      if (/Shift/.test(q.key)) assert.equal(u.ram[0x7f40 + q.offset] << 24 >> 24, v);
      if (/^[ab]Tone$/.test(q.key) && v < 50) assert.ok(same(liveTone(u, q.key[0]), t[v]), `${q.key} ${v} is heard`);
    }
    const mode = patch.params.find((q) => q.key === 'mode'); for (const v of [4, 0, 5, 1, 4, 3, 5, 2, 0]) { d = d.slice(); writeParam(d, mode, v); give(u, mks, patch.sendParam(mode, v, d, ctx)); u.run(30); assert.deepEqual(livePatch(u), d, `mode ${v}`); }
    for (const half of ['a', 'b']) {
      tone.target.set(half); let x = T.initTone(); give(u, mks, [tone.sendAll.build(x, ctx)]);
      for (const q of tone.params) for (const v of values(q).filter((_, i, l) => half === 'a' || i % 9 === 0 || i === l.length - 1)) { x = x.slice(); writeParam(x, q, v); give(u, mks, list(tone.sendParam(q, v, x, ctx))); u.run(10); n++; assert.deepEqual(liveTone(u, half), x, `${half} ${q.key} ${v}`); }
    }
    tone.target.set('a'); assert.ok(n > 4000);
    const named = patch.nameField.set(d, 'NEW-NAME. 1'); give(u, mks, [patch.nameField.send(named, ctx)]); u.run(30); assert.deepEqual(livePatch(u), named);
    // whole patches, shifts below 0 too
    for (const w of p.slice(0, 20)) { give(u, mks, patch.sendAll.build(w, ctx)); u.run(30); assert.deepEqual(livePatch(u), w); for (const at of [30, 39]) assert.equal(u.ram[0x7f40 + at] << 24 >> 24, w[at] & 64 ? w[at] - 128 : w[at]); }
  });
  test(`${model}: stores one after another, patches read back with their tones, the bulk dump`, { skip }, async () => {
    const t = tones(), p = patches(mks), u = new SuperJxBoard(model, { ram: memory(MKS, [], []), cartridge: cartridge(t, p) }).boot();
    give(u, mks, [...t.map((d, i) => tone.slots.store(0, i, ctx, d)), ...p.map((d, i) => patch.slots.store(0, i, ctx, d))]); u.run(300);
    t.forEach((d, i) => assert.ok(same(u.mem(0x6060 + 59 * i, 59), d), `tone ${i + 1}`)); p.forEach((d, i) => assert.ok(same(u.mem(0x6be6 + 48 * i, 48), S.pack(d)), `patch ${i + 1}`));
    const x = open(mks, 'roland-mks70', 'MKS-70', u);
    try {
      const names = []; await patch.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.deepEqual(names, p.map((d) => S.patchName(d)));
      const known = mks._test.stateOf(x.g.ctx); for (const [i, d] of known.tone) assert.deepEqual(d, t[i], `tone ${i + 1}`); assert.ok(known.tone.size > 20);
      for (const i of [0, 7, 63]) { assert.deepEqual(await patch.slots.fetch(x.api, 1, i), p[i]); const n = p[i][29]; if (n < 50) assert.deepEqual(x.g.objectData.tone, t[n]); }
      known.tone.clear(); known.patch.clear();
      const dump = tone.slots.scanBank(x.api, 0, () => {}); // the buttons: WRITE, MIDI, the dial, WRITE
      u.press(0, 0); u.press(1, 3); for (let k = 0; k < 20 && !/BULK DUMP/.test(u.text()); k++) u.press(0, 7, 30); assert.match(u.text(), /BULK DUMP/); u.press(2, 4);
      await dump; assert.deepEqual([...known.tone.values()].length, 50); t.forEach((d, i) => assert.deepEqual(known.tone.get(i), d)); p.forEach((d, i) => assert.deepEqual(known.patch.get(i), d));
    } finally { x.close(); }
  });
}
test('MKS-70 display: the tone\'s settings under the numbers and names used here', { skip: present('mks70') ? false : 'no EPROM image' }, () => {
  const u = new SuperJxBoard('mks70', { ram: new Uint8Array(0x1800) }).boot(); u.press(1, 2);
  const KEYS = { 1: [4, 0], 2: [4, 1], 3: [4, 2], 4: [4, 3], 5: [4, 4], 6: [4, 5], 7: [2, 1], 8: [2, 0], 9: [2, 2] }, ITEMS = [11, 12, 13, 14, 15, 21, 22, 23, 24, 25, 26, 27, 31, 32, 41, 42, 43, 44, 45, 51, 52, 53, 54, 55, 56, 57, 58, 61, 63, 62, 64, 71, 72, 73, 81, 82, 83, 84, 85, 91, 92, 93, 94, 95];
  const WORDS = { Noise: 'NOIS', Square: 'SQUA', Pulse: 'PULS', Sawtooth: 'SAWT', 'SYNC 1': 'SNC1', 'SYNC 2': 'SNC2', Random: 'RAND', Sine: 'SINE', 'ENV-2 inverted': 'b-2', 'ENV-1 inverted': 'b-1', 'ENV-1': 'a-1' };
  S.TONE_PARAMS.forEach((p, k) => {
    for (const v of values(p).filter((_, i, l) => l.length < 5 || i % 16 === 0 || i === l.length - 1)) {
      const d = T.initTone(); writeParam(d, p, v); for (let i = 11; i < 59; i++) u.ram[0x7f80 + i] = d[i];
      for (const c of String(ITEMS[k])) u.press(...KEYS[c]);
      const t = u.text().slice(16), want = p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v), shown = WORDS[want] ?? (want === 'ENV-2' ? (p.key === 'vcaMode' ? 'ENV2' : 'a-2') : want);
      assert.equal(t.slice(0, 2), String(ITEMS[k])); assert.ok(t.slice(3).startsWith(p.shown.replace('XMOD', 'DCO XMOD')), `${p.key}: ${t}`);
      if (/^[+-]?\d+$/.test(shown)) assert.equal(Number(t.slice(13).replace(/ /g, '')), Number(shown), `${p.key} ${v}: ${t}`); else assert.ok(t.trimEnd().endsWith(shown), `${p.key} ${v}: ${t}`);
    }
  });
});

test('JX-10: the cartridge read, changed and written with the unit\'s handshake', { skip: present('jx10') ? false : 'no EPROM image' }, async () => {
  const t = tones(), p = patches(jx), cart = cartridge(t, p), u = new SuperJxBoard('jx10', { ram: memory(JX, [], []), cartridge: cart.slice() }).boot(), x = open(jx, 'roland-jx10', 'JX-10', u);
  const tone = obj(jx, 'tone'), patch = obj(jx, 'patch'); let msgs;
  try {
    const names = []; await patch.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(x.g.failed, undefined); assert.deepEqual(names, p.map((d) => S.patchName(d)));
    assert.deepEqual(jx._test.stateOf(x.g.ctx).image, cart); assert.deepEqual(await tone.slots.fetch(x.api, 0, 49), t[49]);
    const d = T.setName(some(T.PARAMS, T.initTone()), 'NEW TONE'), w = patch.nameField.set(some(patch.params, S.initPatch()), 'NEW PATCH'); w[24] = w[51] = 0; w[29] = 3; w[38] = 60;
    msgs = jx.tidySend([...tone.slots.store(0, 3, x.g.ctx, d), ...patch.slots.store(0, 60, x.g.ctx, w)], x.g.ctx); assert.equal(msgs.length, 66);
    const answers = []; x.g.transport.on('sysex', (r) => answers.push(r)); u.run(2500);
    for (const m of msgs) { const wait = jx.awaitOnSend(m, x.g.ctx), n = answers.length; x.g.transport.send(m); for (let k = 0; k < 2000 && answers.length === n; k++) await new Promise((r) => { setImmediate(r); }); assert.ok(wait.answer(answers.at(-1)) && wait.ok(answers.at(-1))); }
    assert.deepEqual(u.cart, S.withPatch(S.withTone(cart, 3, d), 60, S.pack(w)));
    p[60] = w;
  } finally { x.close(); }
  // without waiting for the answers, as the Store button sends
  const v = S.withTone(u.cart, 9, t[1]); u.run(2500); give(u, jx, S.cartMsgs(CH, v).map((m) => m)); assert.deepEqual(u.cart, v);
  // every patch as the unit takes it out of its record
  for (const i of T.upTo(64)) { const [m] = [patch.slots.recall(0, i, { channel: CH })]; give(u, jx, [m]); u.run(350); assert.match(u.text(), new RegExp(`^C-${S.patchLabel(i)}`)); const r = u.mem(0x7f40, 60), w = p[i], got = S.initPatch(); got.set(S.sevens(r.slice(0, 51))); [53, 54, 55, 56, 57, 58, 59, 60].forEach((at, k) => { got[at] = r[51 + k]; }); got[51] = r[59]; assert.deepEqual(got, w, `patch ${i + 1}`); }
});
test('Super JX presets: the 50 tones of the program EPROMs', { skip: present('jx10') && present('mks70') && present('mks70old') ? false : 'no EPROM image' }, () => {
  const [a, b, c] = ['jx10', 'mks70', 'mks70old'].map((m) => S.findPresets(image(m))); assert.ok(a && same(a, b)); assert.ok(c && same(a, c));
});
