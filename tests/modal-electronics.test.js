// Modal Argon8, Cobalt8, Cobalt5S, CRAFTsynth 2.0, SKULPT: the published controller lists, both ways, what is never sent, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import argon from '../js/devices/defs/modal-electronics-argon8.js';
import cobalt8 from '../js/devices/defs/modal-electronics-cobalt8.js';
import cobalt5s from '../js/devices/defs/modal-electronics-cobalt5s.js';
import craft from '../js/devices/defs/modal-electronics-craftsynth-2.js';
import skulpt from '../js/devices/defs/modal-electronics-skulpt.js';
import { select } from '../js/devices/defs/modal-electronics-common.js';
import { paramRange, writeParam } from '../js/core/model/memmap.js';

let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const fill = (o) => { const d = o.init(); for (const p of o.params) { const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); } return d; };
const ctx = { channel: 2, settings: {} }, ALL = [[argon, 'Argon8'], [cobalt8, 'Cobalt8'], [cobalt5s, 'Cobalt5S'], [craft, 'CraftSynth 2'], [skulpt, 'Skulpt']];
const DIR = 're/docs_found/Modal Electronics';
// played, not edited: wheel, pedals, joystick or touchpad, channel mode; 84-87 set all envelopes; the bank and sequence number has its own action
const PLAYED = [0, 1, 11, 64, 84, 85, 86, 87, 116, 117, 118, 120, 121, 123, 124, 125];

test('every published controller is there or left out on purpose', { skip: !fs.existsSync(DIR) }, () => {
  for (const [def, dir] of ALL) {
    const mine = new Set(def._test.rows.map((r) => r.cc)), names = new Map();
    for (const l of fs.readFileSync(`${DIR}/${dir}/midi-guide.csv`, 'utf8').trim().split(/\r?\n/).slice(1)) { const c = (l.match(/("[^"]*"|[^,]*)(,|$)/g) || []).map((x) => x.replace(/,$/, '')); if (/^\d+$/.test(c[5])) names.set(Number(c[5]), c[3]); }
    assert.ok(names.size > 60, dir);
    const skip = dir === 'Skulpt' ? PLAYED.filter((n) => n < 116 || n === 121) : PLAYED;
    assert.deepEqual([...names].filter(([n]) => !mine.has(n) && !skip.includes(n) && !def.neverCC.includes(n)), [], dir);
    assert.deepEqual([...mine].filter((n) => !names.has(n)), [], dir);
  }
});

test('every value reaches the unit and comes back; nothing that erases is sent', () => {
  for (const [def, name] of ALL) {
    const o = def.objects[0], d = fill(o), used = new Set(), msgs = o.params.flatMap((p) => p.send((d[p.offset] << 8) | d[p.offset + 1], ctx));
    for (const m of msgs) { assert.ok(m[0] === 0xb2 && m[1] < 120 && m[2] < 128, name); assert.ok(!used.has(m[1]), `${name} ${m[1]}`); used.add(m[1]); assert.ok(!def.neverCC.includes(m[1])); }
    let back = o.init(); for (const m of msgs) back = o.receive(m, back, ctx) ?? back;
    assert.deepEqual(back, d, name);
    const sent = o.sendAll.build(d, ctx).map((m) => m[1]); for (const n of [7, 67, 68, 70, 71, 75]) assert.ok(!sent.includes(n), `${name} ${n}: not part of a patch`);
    const T = def._test.T, all = o.receive([0xb2, 85, 33], d, ctx); for (const k of ['feg', 'aeg', 'meg']) assert.equal(T.get(all, `${k}.decay`), 33);
    assert.equal(o.receive([0xb1, 85, 33], d, ctx), null);
  }
  assert.deepEqual(skulpt.neverCC, [121]); for (const [def] of ALL.slice(0, 3)) assert.deepEqual(def.neverCC, [69, 72]);
  assert.deepEqual(select(ctx, 437, true), [[0xb2, 0, 4], [0xc2, 37]]); assert.deepEqual(select(ctx, 37, false), [[0xc2, 37]]);
});

test('the values of the lists in the manuals', () => {
  const v = (def, key, n) => { const T = def._test.T, d = T.init(); T.set(d, key, n); return T.byKey.get(key).options.find(([x]) => x === T.get(d, key))[1]; };
  for (const [n, t] of [[0, 'Mono'], [42, 'Mono'], [43, 'Duo'], [85, 'Duo'], [86, 'Poly'], [127, 'Poly']]) assert.equal(v(skulpt, 'voice.mode', n), t);
  for (const [n, t] of [[41, 'Retrigger'], [42, 'Free'], [83, 'Free'], [84, 'Single']]) for (const [def] of ALL) assert.equal(v(def, 'lfo1.mode', n), t);
  for (const [n, t] of [[14, 'Sine'], [15, 'Sine, inverted'], [120, 'Square'], [121, 'Square, inverted']]) assert.equal(v(skulpt, 'lfo2.shape', n), t);
  assert.equal(v(skulpt, 'arp.direction', 104), 'Note backwards'); assert.equal(v(skulpt, 'arp.division', 63), '1/12'); assert.equal(v(craft, 'osc.mode', 127), 'Vocalized Sync');
  const t = skulpt._test.T.byKey.get('perf.transpose'); assert.equal(t.format(120), '+36'); assert.equal(t.format(0), '-24'); assert.equal(t.parse('-12'), 24);
  const s = craft._test.T.byKey.get('osc.spread'); assert.equal(s.format(63), 'Unison 63'); assert.equal(s.format(119), '119 Octaves +1 -1');
});

test('translator', () => {
  for (const [def] of ALL) { const o = def.objects[0], d = fill(o); assert.deepEqual(o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(d))), o.init()).data, d); }
  const sound = { model: 1, kind: 'patch', osc: [{ on: true, wave: 'square', coarse: 0, fine: 0, level: 1 }, { on: true, wave: 'triangle', coarse: 0, fine: 10, level: 0.5 }], filter: { type: 'hpf', cutoff: 0.5, resonance: 0.25, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.5, release: 0.25 } }, amp: { level: 1, env: { attack: 0.1, decay: 0.2, sustain: 0.8, release: 0.4 } }, lfo: [{ wave: 'square', rate: 0.5 }] };
  for (const [def, name] of ALL) {
    const o = def.objects[0], r = o.fromCommon(sound, o.init()), c = o.toCommon(r.data);
    assert.equal(c.osc[0].wave, 'square', name); assert.equal(c.osc[1].wave, 'triangle', name); assert.equal(c.filter.type, 'hpf', name); assert.ok(Math.abs(c.filter.cutoff - 0.5) < 0.01); assert.ok(Math.abs(c.amp.env.sustain - 0.8) < 0.01); assert.ok(Math.abs(c.filter.envDepth - 0.5) < 0.02, name);
    assert.ok(Math.abs(c.osc[1].level / c.osc[0].level - 0.5) < 0.1, name);
  }
});
