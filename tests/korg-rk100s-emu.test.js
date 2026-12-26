// The RK-100S editor against the unit's own OS 1.02, running whole in the emulator (tools/korg/rk100s/, re/korg/rk100s, not
// in git): random changes of every program setting, compared with the unit's edit buffer after each one; the global
// settings; Store, Play and names. More rounds: RK100S_ROUNDS=4000.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import { existsSync } from 'node:fs';
import { readParam } from '../js/core/model/memmap.js';

const skip = !(existsSync('tools/korg/rk100s/editor.mjs') && existsSync('re/korg/rk100s/dl/RK100S_Updater_0102/RK100S_v102.vsb')) && 'no RK-100S OS (re/korg/rk100s)';
const load = async () => ({ ...await import('../tools/korg/rk100s/editor.mjs'), RK: await import('../js/devices/defs/korg-rk100s.js') });
const ROUNDS = Number(process.env.RK100S_ROUNDS) || 700;

test('RK-100S OS: identity, and what the editor calls the OS\'s own settings', { skip }, async () => {
  const { unitOf, diff, RK } = await load(), u = unitOf();
  u.feed([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
  assert.equal(RK.default.describeIdentity(u.out.at(-1)), 'Korg RK-100S (OS 1.02)');
  assert.deepEqual(diff(await u.obj.program.fetch(u.api), RK.OS_INIT), []);
  assert.deepEqual(diff(await u.obj.global.fetch(u.api), RK.initGlobal()), []);
});

test('RK-100S OS: random changes: the edit buffer equals the editor after each', { skip }, async () => {
  const { unitOf, rng, pick, diff } = await load(), u = unitOf(), rnd = rng(77), all = u.obj.program.params, d = await u.obj.program.fetch(u.api);
  u.g.objectData.program = d;
  const fx = all.filter((p) => p.section === 'fx'), done = new Set();
  for (let i = 0; i < ROUNDS; i++) {
    const p = i < all.length ? all[i] : i % 3 ? all[rnd(all.length)] : fx[rnd(fx.length)], v = pick(p, d, u.ctx, rnd), was = readParam(d, p);
    if (v === null || !u.change('program', p, v)) continue;
    // E.F. Sens to HOLD: the unit fills the hold levels itself (the page says so)
    if (p.key === 'p289' && v === 127) d.set(u.read.program().slice(254, 286), 254);
    assert.deepEqual(diff(u.read.program(), d), [], `${p.key} ${p.label}: ${was} -> ${v} (byte:unit/editor)`);
    done.add(p.key);
  }
  assert.ok(done.size > 230, `${done.size} settings`);
});

test('RK-100S OS: every effect type in both slots', { skip }, async () => {
  const { unitOf, diff } = await load(), u = unitOf(), d = await u.obj.program.fetch(u.api);
  u.g.objectData.program = d;
  for (const slot of [1, 2]) for (let t = 17; t >= 0; t--) {
    u.change('program', u.obj.program.params.find((p) => p.key === `fx${slot}_type`), t);
    assert.deepEqual(diff(u.read.program(), d), [], `effect ${slot} type ${t}`);
  }
});

test('RK-100S OS: Store and Play over the bank border, the name, the global settings', { skip }, async () => {
  const { unitOf, rng, pick, diff, RK } = await load(), u = unitOf(), rnd = rng(3), O = u.obj.program, d = await O.fetch(u.api);
  const before = Uint8Array.from(d); O.setName(d, 'My Lead'); u.api.send(O.nameField.send(d, u.ctx, before));
  assert.deepEqual(diff(u.read.program(), d), []);
  for (const [g, i] of [[0, 0], [2, 27], [2, 28], [3, 17], [3, 18], [3, 49]]) { // 001, 128, 129, 168, 169 (the next flash block), 200
    d[46] = g * 20 + i;
    u.api.send(O.slots.store(g, i, u.ctx, d));
    assert.equal(u.out.at(-1)[6], 0x21);
    assert.deepEqual(diff(await O.slots.fetch(u.api, g, i), d), [], RK.progLabel(RK.progOf(g, i)));
  }
  for (const [g, i] of [[2, 28], [3, 49], [0, 0]]) { u.api.send(O.slots.recall(g, i, u.ctx)); assert.equal(u.read.program()[46], g * 20 + i); }
  const G = u.obj.global, s = await G.fetch(u.api); u.g.objectData.global = s;
  for (let k = 0; k < 6; k++) {
    for (const p of G.params) { const v = pick(p, s, u.ctx, rnd); if (v !== null) u.change('global', p, v); }
    u.api.send(G.sendAll.build(s, u.ctx));
    assert.equal(u.out.at(-1)[6], 0x23);
    assert.deepEqual(diff(u.read.global(), RK.globalToSend(Uint8Array.from(s))), []);
  }
  const wild = Uint8Array.from({ length: 164 }, () => rnd(256)), had = u.read.global(); wild[4] = 0;
  u.feed(RK.msg.global(u.ctx, wild));
  assert.deepEqual(diff(u.read.global(), RK.unitGlobal(wild, had)), [], 'what the unit keeps of its own');
});

test('RK-100S OS: another maker, model or channel in the header is ignored', { skip }, async () => {
  const { unitOf, RK } = await load(), u = unitOf(), d = Uint8Array.from(await u.obj.program.fetch(u.api)); d[0] = d[0] === 65 ? 66 : 65;
  await ignoresOthers({ write: RK.msg.program(u.ctx, d), request: RK.msg.programRequest(u.ctx), send: (m) => { u.out.length = 0; u.feed(m); return u.out.splice(0); } });
});
