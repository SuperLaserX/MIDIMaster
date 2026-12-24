// Drawmer M500 (OS 3.27): the editor's messages, texts, effect chains, bank rewrites, translator and demo-mode model.
// The firmware run in an emulator checks the same against the unit itself: tests/drawmer-m500-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import m500, * as S from '../js/devices/defs/drawmer-m500.js';
import * as M from '../js/devices/defs/drawmer-m500-common.js';

const { patch, envelope, system, cache } = S._test;
const P = (key) => patch.params.find((p) => p.key === key);
const view = (p, d) => ({ ...p, ...p.dynamic?.(d, {}) });
const text = (key, d) => { const p = view(P(key), d); return formatParam(p, readParam(d, p)); };
const set = (d, key, v) => { const p = P(key); writeParam(d, p, v); p.after?.(d, v, {}); };
const cards = (d) => [...new Set(patch.params.filter((p) => !view(p, d).hidden).map((p) => p.group))];
const u8 = (a) => Uint8Array.from(a);
/** A demo unit behind the editor's client. */
function unit(o) {
  const sim = m500.simulate(o);
  const sent = [];
  const client = {
    send: async (m) => { sent.push(Array.from(m)); sim.handle(u8(m)); },
    request: async (m, { match }) => { sent.push(Array.from(m)); for (const r of sim.handle(u8(m))) if (match(null, u8(r))) return { raw: u8(r) }; throw new Error('no reply'); },
  };
  return { sim, sent, api: { ctx: { deviceId: 0, channel: 0 }, g: { client } } };
}

test('M500: messages', () => {
  assert.deepEqual(M.request(3, 1), [0xf0, 0x32, 3, 0x41, 0xf7]);
  const d = M.dump(0, 1, S.demoPreset(0));
  assert.equal(d.length, 267);
  assert.deepEqual(d.slice(0, 12), [0xf0, 0x32, 0, 1, 0, 0, 1, 0, 0, 0x47, 0, 0x61]); // length, then 'Ga' of the title
  const x = M.parse(d);
  assert.ok(x.ok && x.t === 1);
  assert.deepEqual(x.data, S.demoPreset(0));
  d[20] ^= 1;
  assert.equal(M.parse(d).ok, false, 'checksum');
  // 50 patches: a checksum after each 256 bytes, then the pause the unit needs
  const bank = Uint8Array.from({ length: 6400 }, (_, i) => i & 255);
  const long = M.dump(0, 3, bank);
  assert.equal(long.length, 12859 + 25 * M.PAD);
  assert.deepEqual(new Set(long.slice(8 + 514, 8 + 514 + M.PAD)), new Set([0xfe]));
  assert.deepEqual(M.parse(long).data, bank, 'the padding is not data');
  assert.equal(M.parse(M.dump(0, 3, bank, { pad: 0 })).ok, true);
  assert.equal(M.parse([0xf0, 0x32, 0, 1, 0, 0, 1, 0, 0xf7]).ok, false, 'cut short');
  assert.equal(M.parse([0xf0, 0x43, 0, 1, 0xf7]), null);
  assert.match(m500.describe(M.dump(0, 1, S.demoPreset(0))), /current patch: Gate Snare/);
});

test('M500: factory patch names, texts', () => {
  assert.equal(S.PRESET_NAMES.length, 78);
  assert.deepEqual([S.PRESET_NAMES[0], S.PRESET_NAMES[77]], ['Gate Snare', 'M Key=Fade']);
  const d = S.initPatch();
  S.setOrder(d, [2]);
  d[S.LISTS.gRetrig.offset] = S.LISTS.gPreDelay.lo;
  assert.deepEqual(cards(d), ['Patch', 'Effects', 'Gate', 'Filter', 'Links', 'MIDI'], 'only the chosen effects');
  assert.equal(text('gRetrig', d), 'Off', 'a stored value below the page\'s range shows as on the unit');
  assert.deepEqual([S.LISTS.cThresh.texts[0], S.LISTS.cThresh.texts[1], S.LISTS.cThresh.texts.at(-1)], ['Auto', '-30 dB', '+15 dB']);
  assert.deepEqual(S.LISTS.pWave.texts, ['Sine', 'Duo Sine', 'Tri Sine', 'Triangle', 'Steps', 'Ramp', 'Wide Sqr', 'Square']);
  for (const p of [...patch.params, ...system.params]) assert.ok(p.options?.length > 1 && p.options.every(([, t]) => t), `${p.key} is a list of texts`);
  patch.nameField.set(d, 'vox (1) long name');
  assert.equal(S.nameOf(d), 'Vox (1) lo');
  assert.equal(text('fLow', S.initPatch()), '100 Hz');
  assert.ok(Math.abs(S.filterHz(53) - 35000) < 1);
});

test('M500: effect chains by the ASSIGN rules', () => {
  // (the emulator check compares every factory patch's chain, LED mask included, with the rules)
  assert.deepEqual(S.allowedAfter([2]), [1, 6, 7], 'after a gate: De-Ess, Pan, Fade');
  assert.deepEqual(S.allowedAfter([4]), [2, 5, 6, 7], 'the Comp and the De-Ess exclude each other');
  const d = S.initPatch();
  set(d, 'fx1', 3); set(d, 'fx2', 4); set(d, 'fx3', 5); set(d, 'fx4', 6); set(d, 'fx5', 7);
  assert.deepEqual(S.orderOf(d), [3, 4, 5, 6, 7]);
  assert.deepEqual(Array.from(d.slice(0x23, 0x27)), [0x7c, 0x43, 0x65, 0x07]);
  assert.deepEqual(view(P('fx2'), d).options.map(([v]) => v), [0, 1, 4, 5, 6, 7]);
  set(d, 'fx2', 0);
  assert.deepEqual(S.orderOf(d), [3, 5, 6, 7], 'the rest moves up');
  set(d, 'fx1', 2);
  assert.deepEqual(S.orderOf(d), [2, 6, 7], 'what the rules leave no room for goes');
  assert.equal(view(P('fx5'), d).hidden, true);
});

test('M500: values the unit ties together', () => {
  const d = S.initPatch();
  S.setOrder(d, [3, 4, 5]);
  set(d, 'eThresh', 0xc0);
  assert.ok(d[0x5b] >= 0xc0 && d[0x68] > d[0x5b]);
  set(d, 'lThresh', 0xa0);
  assert.ok(d[0x5b] < 0xa0 && d[0x52] <= d[0x5b]);
  set(d, 'cKnee', 1); set(d, 'cRatio', 0x23);
  assert.equal(text('cRatio', d), 'Sft:9 (20:1)');
  set(d, 'fHigh', 5);
  assert.ok(d[0x2f] < 5);
  set(d, 'linkIns', 2);
  assert.deepEqual(Array.from(d.slice(0x29, 0x2d)), [2, 1, 1, 1]);
  S.setOrder(d, [2]);
  assert.ok(view(P('gRate'), d).hidden && !view(P('gHold'), d).hidden);
  set(d, 'gType', 1);
  assert.ok(!view(P('gRate'), d).hidden && view(P('gHold'), d).hidden);
  set(d, 'gTrigger', 2);
  assert.deepEqual(view(P('gNoteMode'), d).options.map(([, t]) => t), ['Normal', 'Sustain']);
  assert.ok(view(P('gRetrig'), d).hidden);
});

test('M500: Send, and storing one patch in the bank', async () => {
  const u = unit();
  const d = S.demoPreset(4);
  const [m] = patch.sendAll.build(d, u.api.ctx);
  u.sim.handle(u8(m));
  assert.deepEqual(await patch.fetch(u.api), M.sealed(d));
  assert.equal(patch.notLive, true);
  assert.equal(patch.sendParam, undefined, 'no message for one parameter');
  const before = u8(u.sim.state.bank);
  await S.storePatch(u.api, 7, d);
  assert.deepEqual(u.sim.state.bank.slice(6 * 128, 7 * 128), M.sealed(d));
  assert.deepEqual(u.sim.state.bank.slice(7 * 128), before.slice(7 * 128));
  u.sent.length = 0;
  await S.storePatch(u.api, 41, d);
  assert.deepEqual(u.sent.map((x) => x[3]), [0x42, 2, 0x42], 'read, write, read back: patches 41-50 only');
  assert.equal(S.nameOf(await patch.slots.fetch(u.api, 0, 40)), S.nameOf(d));
  // memory protect: refused, and said so
  u.sim.state.functions[0x601f - 0x6001] = 1;
  await assert.rejects(S.storePatch(u.api, 1, d), /MEMORY PROTECT/);
  // a failed read: nothing is written
  const dead = unit({ deviceId: 5 });
  await assert.rejects(S.storePatch(dead.api, 1, d), /no reply/);
  assert.deepEqual(dead.sent.map((x) => x[3]), [0x43]);
  assert.deepEqual(patch.slots.recall(1, 0, { channel: 2 }), [0xc2, 50]);
  cache.bank = null;
});

test('M500: a factory patch is read from the unit', async () => {
  const u = unit();
  u.sim.state.functions[0x6062 - 0x6001] = 0;
  await assert.rejects(patch.slots.fetch(u.api, 1, 3), /PATCH CHANGES is off/);
  assert.deepEqual(u.sent.map((x) => x[3]), [0x46], 'nothing is loaded then');
  u.sim.state.functions[0x6062 - 0x6001] = 1;
  u.sim.state.functions[0x6052 - 0x6001] = 4;
  u.sent.length = 0;
  assert.deepEqual(await patch.slots.fetch(u.api, 1, 3), S.demoPreset(3));
  assert.deepEqual(u.sent[1], [0xc4, 53], 'on the MIDI channel of the audio channel being edited');
  u.sim.state.functions[0x6052 - 0x6001] = 0x11;
  await assert.rejects(patch.slots.fetch(u.api, 1, 3), /CHAN Ch1 is Off/);
  await assert.rejects(patch.slots.fetch({ ...u.api, g: { ...u.api.g, connected: false } }, 1, 3), /Connect the M500 first/);
});

test('M500: settings change only their own bytes', async () => {
  const u = unit();
  const d = S.initSystem();
  u.sim.state.functions[2] = 0x55; // the unit's own running state
  const p = system.params.find((x) => x.key === 'fadeSwitch');
  writeParam(d, p, 0x60); p.after(d, 0x60);
  await S.writeSettings(u.api, d);
  assert.deepEqual([u.sim.state.functions[2], u.sim.state.functions[0x5d], u.sim.state.functions[0x5e]], [0x55, 0x60, 0x80]);
  assert.equal(formatParam(p, 0x60), 'Start/Stop');
  for (const k of ['device', 'contrast', 'sysLevel']) assert.ok(system.params.find((x) => x.key === k).readOnly, k);
});

test('M500: envelopes, library, complete dump', async () => {
  const u = unit();
  const e = await envelope.fetch(u.api);
  assert.equal(envelope.name(e), 'Env 1');
  assert.equal(envelope.name(await envelope.slots.fetch(u.api, 0, 15)), 'Env 16');
  assert.ok(m500.fullDump.every((s) => s.entry));
  const msgs = m500.fullDump.flatMap((s) => u.sim.handle(u8(s.bytes(u.api.ctx)))).map(u8);
  assert.ok(msgs.every((m) => m500.recognise(m)));
  const items = m500.libraryItems(msgs, u.api.ctx);
  assert.deepEqual([items.length, items[0].label, items[0].name, items[51].label, items[67].object], [68, 'Patch 1', 'Patch # 01', 'Envelope 1', 'system']);
  // sent back with the pauses, after a question
  const [again] = m500.rewriteOnSend(msgs[0], { deviceId: 2 });
  assert.ok(again.includes(0xfe) && again[2] === 2);
  assert.match(m500.sendQuestion(msgs).text, /all 50 user patches.*all 16 envelopes.*all settings/);
  assert.equal(m500.sendQuestion([M.dump(0, 1, S.demoPreset(0))]), null);
  assert.ok(m500.gapAfter(again) > again.length * 0.32);
  cache.envs = null;
});

test('M500: translator', () => {
  const d = S.initPatch();
  S.setOrder(d, [3, 4]);
  const c = patch.toCommon(d);
  assert.deepEqual(c.effects.dynamics.stages.map((s) => s.type), ['expander', 'compressor']);
  assert.deepEqual(patch.fromCommon(c).data, M.sealed(d), 'exact back');
  const r = patch.fromCommon({ name: 'Bus glue', effects: { dynamics: { type: 'compressor', stages: [{ type: 'compressor', threshold: -12, ratio: 4, attack: 10, release: 100 }] } } });
  const s = patch.toCommon(r.data).effects.dynamics.stages[0];
  assert.deepEqual([S.nameOf(r.data), s.threshold, s.ratio, s.attack, s.release], ['Bus glue', -12, 4, 10, 100]);
  assert.ok(patch.fromCommon({ effects: { reverb: {} } }).report.dropped.length);
  const e = S.initEnvelope();
  assert.deepEqual(envelope.fromCommon(envelope.toCommon(e)).data, e);
});
