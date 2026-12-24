// The Juno-106 and MKS-7 editors against the units' own programs, both boards of each, run in tools/roland/juno/j106_board.mjs: every
// value of every setting up to the voice board, whole sounds, patches chosen and stored on the panel, channels, the tones in ROM.
// Skipped without the EPROM images.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/fakedom.js';
import { Juno106, Mks7, messages, image, present } from '../tools/roland/juno/j106_board.mjs';
import * as T from '../js/devices/defs/roland-juno106-tone.js';
import juno from '../js/devices/defs/roland-juno106.js';
import mks, { BASS_PARAMS, makeBass, findTones } from '../js/devices/defs/roland-mks7.js';
import { paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const [patch] = juno.objects, [tone, bass] = mks.objects, { fw } = mks._test, ctx = { channel: 0 };
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : T.upTo(max - min + 1).map((i) => min + i); };
let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = (params, make) => { const d = make(); for (const p of params) { const v = values(p); writeParam(d, p, v[rnd(v.length)]); } return d; };
const send = (def, u, ...msgs) => { for (const m of msgs) u.send(m).run(def.gapAfter(m)); return u; };
/** The sound the Juno-106 plays. */
const played = (u) => Uint8Array.from([...u.main.iram.slice(0x90, 0xa0), u.main.iram[0x8e], u.main.iram[0x8f]], (v) => v & 127);
const BANK = 0xda, NUMBER = 0xdb, KEYS = 0xde, OTHER = 0xdf; // rows of buttons; MIDI CH: KEYS bit 3, GROUP (one button, A and B in turn): KEYS 7; MANUAL: OTHER 1; WRITE: OTHER 2
const heard = (u) => { const m = messages(u.midi).map((x) => Uint8Array.from(x)); u.midi.length = 0; return m.filter((x) => x[0] === 0xf0); };

test('Juno-106: every value of every setting, as the assigner and the voice board take it', { skip: !present('juno') }, () => {
  const u = new Juno106().boot(600), V = u.voice.iram, d = patch.init(); let n = 0;
  send(juno, u, patch.sendAll.build(d, ctx)).run(20); assert.deepEqual(played(u), d);
  const word = (a) => V[a] | V[a + 1] << 8;
  const board = { // what the voice board makes of each switch: port F the octave, its switches, the latch at 3000
    range: () => ({ 0: 1, 1: 2, 3: 4 }[u.voice.port.PF >> 6]), pulse: () => V[0x1e] >> 6 & 1, saw: () => 1 - (V[0x46] >> 4 & 1), pwmBy: () => 1 - (V[0x37] & 1), polarity: () => 1 - (V[0x37] >> 1 & 1), gate: () => 1 - (V[0x37] >> 2 & 1),
    hpf: () => 3 - (V[0x46] >> 2 & 3), chorus: () => (V[0x46] & 1 ? 0 : V[0x46] & 2 ? 2 : 1),
    cutoff: () => word(0x3d) >> 7, reso: () => word(0x3f) >> 7, sub: () => word(0x3b) >> 7, noise: () => word(0x39) >> 7, level: () => word(0x43) >> 7, sustain: () => word(0x23) >> 7,
    pw: () => V[0x47] >> 1, vcfEnv: () => V[0x41] >> 1, vcfKey: () => V[0x42] >> 1, vcfLfo: () => V[0x48] >> 1, attack: () => V[0x45],
  };
  for (const p of T.PARAMS_106) for (const v of values(p)) {
    writeParam(d, p, v); send(juno, u, patch.sendParam(p, v, d, ctx)).run(12); assert.deepEqual(played(u), d, `${p.key} ${v}`);
    if (board[p.key]) assert.equal(board[p.key](), v, `${p.key} ${v} on the voice board`); n++;
  }
  assert.ok(n > 2050); assert.equal(heard(u).length, 0);
  // quickly one after another
  for (let i = 0; i < 40; i++) { const x = random(T.PARAMS_106, patch.init); send(juno, u, patch.sendAll.build(patch.init(), ctx), ...T.PARAMS_106.map((p) => patch.sendParam(p, 0, x, ctx))).run(20); assert.deepEqual(played(u), x); }
  assert.equal(u.main.cpu.overruns || 0, 0);
});

test('Juno-106: patches chosen on the panel arrive with their places; WRITE stores what was sent; channels', { skip: !present('juno') }, async () => {
  const u = new Juno106().boot(600), mem = [];
  for (const n of [0, 7, 8, 42, 63]) { // hold WRITE, a bank, a number
    const d = random(T.PARAMS_106, patch.init); mem[n] = d; send(juno, u, patch.sendAll.build(d, ctx)).run(20);
    u.rows[OTHER] = 4; u.run(60).press(BANK, n >> 3 & 7).press(NUMBER, n & 7); u.rows[OTHER] = 0; u.run(60);
  }
  heard(u);
  // the editor listens while the buttons are pressed
  const on = new Set(), g = { ctx, loaded: null, transport: { on: (_t, f) => { on.add(f); return () => on.delete(f); } } }, api = { g, ctx, toast() {} };
  const press = (sel, bit) => { u.press(sel, bit); for (const m of heard(u)) [...on].forEach((f) => f(m)); };
  for (const n of [0, 7, 8, 42, 63]) { const got = patch.slots.fetch(api, n >> 6, n & 63); press(BANK, n >> 3 & 7); press(NUMBER, n & 7); assert.deepEqual(await got, mem[n], `patch ${n}`); }
  let got = patch.fetch(api); press(OTHER, 1); assert.equal((await got).length, 18);
  // group B, and program changes
  press(KEYS, 7); u.midi.length = 0; u.press(NUMBER, 2); assert.ok(T.parse(heard(u)[0]).place >= 64);
  send(juno, u, patch.slots.recall(0, 42, ctx)).run(40); assert.deepEqual(played(u), mem[42]); assert.equal(heard(u).length, 0);
  // memory protect
  const w = new Juno106({ ram: u.ram }); w.protect = true; w.boot(600); send(juno, w, patch.sendAll.build(patch.init(), ctx)); w.rows[OTHER] = 4; w.run(60).press(BANK, 0).press(NUMBER, 0); assert.deepEqual(w.ram, u.ram);
  // MIDI CH held: BANK 1-8 are channels 1-8, PATCH NUMBER 9-16; after switching on it is 1 again
  for (const [row, bit, ch] of [[BANK, 2, 2], [NUMBER, 7, 15]]) { u.rows[KEYS] = 8; u.run(60).press(row, bit); u.rows[KEYS] = 0; u.run(60); heard(u); u.press(OTHER, 1); assert.equal(heard(u)[0][3], ch); }
  const d = random(T.PARAMS_106, patch.init); send(juno, u, patch.sendAll.build(d, { channel: 15 })).run(20); assert.deepEqual(played(u), d); send(juno, u, patch.sendAll.build(patch.init(), ctx)).run(20); assert.deepEqual(played(u), d);
  assert.equal(new Juno106({ ram: u.ram }).boot(600).press(OTHER, 1).midi[3], 0);
  // the MIDI FUNCTION switch: II takes program changes but no settings, I neither
  for (const fn of [1, 2]) { const s = new Juno106({ ram: u.ram, fn }).boot(600); const was = played(s); send(juno, s, patch.sendAll.build(d, ctx)).run(20); assert.deepEqual(played(s), was); send(juno, s, patch.slots.recall(0, 42, ctx)).run(40); assert.deepEqual(played(s), fn === 2 ? mem[42] : was); s.midi.length = 0; s.press(OTHER, 1); assert.equal(heard(s).length, 0); }
});

/** The records the MKS-7 plays from: melody, chord, bass (with port A), and the switches of its module board. */
const state = (u) => { const I = u.main.iram; return { melody: [...I.slice(0xa8, 0xb9)], chord: [...I.slice(0xba, 0xcb)], bass: [...I.slice(0xcc, 0xd4), u.main.port.PA & 0xe0] }; };
test('MKS-7: every value of every setting, alone and in a whole sound', { skip: !present('mks7') }, () => {
  const u = new Mks7().boot(1500); let n = 0;
  for (const [who, obj, params, make] of [['melody', tone, T.PARAMS_MKS7, T.makeMks7], ['chord', tone, T.PARAMS_MKS7, T.makeMks7], ['bass', bass, BASS_PARAMS, makeBass]]) {
    if (who !== 'bass') tone.target.set(who);
    const seen = new Map(), d = make(), others = state(u); send(mks, u, obj.sendAll.build(d)).run(20);
    for (const p of params) { seen.clear(); for (const v of values(p)) {
      if (who === 'chord' && v % 9) continue;
      writeParam(d, p, v); send(mks, u, obj.sendParam(p, v, d, ctx)).run(20); const one = state(u)[who]; seen.set(one.join(), v); n++;
      if (v < 3 || v % 32 === 0) { send(mks, u, obj.sendAll.build(make())).run(20); send(mks, u, obj.sendAll.build(d)).run(20); assert.deepEqual(state(u)[who], one, `${who} ${p.key} ${v} whole`); }
    } assert.equal(seen.size, who === 'chord' ? values(p).filter((v) => v % 9 === 0).length : values(p).length, `${who} ${p.key}: each value is its own`); }
    for (const k of Object.keys(others)) if (k !== who) assert.deepEqual(state(u)[k], others[k], `${who} leaves ${k}`);
    // quickly one after another
    for (let i = 0; i < 25; i++) { const x = random(params, make); send(mks, u, obj.sendAll.build(x)).run(20); const want = state(u)[who]; send(mks, u, obj.sendAll.build(make()), ...params.map((p) => obj.sendParam(p, 0, x, ctx))).run(20); assert.deepEqual(state(u)[who], want); }
  }
  tone.target.set('melody'); assert.ok(n > 2000);
  // dynamics and noise reach the module board; the chord section has no noise
  const V = u.voice.iram; for (const v of [0, 1, 2, 3]) { send(mks, u, tone.sendAll.build(T.makeMks7({ dyna: v, noise: v & 1 }))).run(40); assert.equal(V[0xb8] & 7, v | (v & 1) << 2); }
});

test('MKS-7: the 100 and the 20 tones of its program, as the unit plays them', { skip: !present('mks7') }, async () => {
  fw.use(findTones(image('mks7', 'a')));
  try {
    const u = new Mks7().boot(1500);
    for (const [who, obj, count] of [['melody', tone, 100], ['chord', tone, 100], ['bass', bass, 20]]) {
      if (who !== 'bass') tone.target.set(who);
      for (let i = 0; i < count; i += who === 'chord' ? 9 : 1) {
        send(mks, u, obj.slots.recall(0, i)).run(30); const want = state(u)[who]; send(mks, u, obj.sendAll.build(obj.init())).run(20); assert.notDeepEqual(state(u)[who], want);
        const d = await obj.slots.fetch({}, 0, i); send(mks, u, obj.sendAll.build(d)).run(20); assert.deepEqual(state(u)[who], want, `${who} ${i}`);
      }
    }
  } finally { fw.use(null); tone.target.set('melody'); }
});
