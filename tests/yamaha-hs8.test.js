// Yamaha HS-4 to HS-8 (js/devices/defs/yamaha-hs8*.js): settings, messages, memories, library, translators.
// tests/yamaha-hs8-emu.test.js checks the same against the unit's own program.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { stateOf } from '../js/devices/defs/yamaha-hs8.js';
import * as M from '../js/devices/defs/yamaha-hs8-format.js';
import * as R from '../js/devices/defs/yamaha-hs8-registration.js';
import * as V from '../js/devices/defs/yamaha-hs8-voice.js';
import { VOICES } from '../js/devices/defs/yamaha-hs8-data.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const [reg, voice] = def.objects, u8 = (d) => Uint8Array.from(d);
function open(sim = def.simulate()) {
  const sent = [], said = [], handle = (m) => { assert.equal(M.refuse(m), null); sent.push(u8(m)); return sim.handle(u8(m)) ?? []; };
  const g = { transport: {}, objectData: {}, loadedKeys: new Set(['reg']), setObjectData(k, d) { g.objectData[k] = u8(d); }, client: { request: async (b, { match }) => { const hit = handle(b).find((r) => match(null, u8(r))); if (!hit) throw new Error('No reply'); return { raw: u8(hit) }; }, send: async (m) => { handle(m); } } };
  g.ctx = { data: g };
  return { g, sim, sent, said, send: (l) => l.forEach(handle), api: { g, ctx: g.ctx, toast: (t) => said.push(t), confirm: async () => true, form: async () => ({ s: '4' }), refresh() {} } };
}
const valuesOf = (p) => { if (p.options) return p.options.map(([v]) => v); const { min, max } = paramRange(p); return Array.from({ length: max - min + 1 }, (_, i) => min + i); };

test('Electone HS: every setting keeps its value and touches no other', () => {
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key); assert.equal(o.init().length, o.size);
    for (const p of o.params) {
      if (p.hidden || p.readOnly) continue;
      for (const v of valuesOf(p)) {
        const d = o.init(), was = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`);
        for (const q of o.params) if (q !== p && !(q.offset === M.TEMPO && p.offset === M.TEMPO)) assert.equal(readParam(d, q), readParam(was, q), `${p.key} moves ${q.key}`);
      }
    }
    const d = o.init(), all = o.toSyx(d); assert.deepEqual([...o.fromSyx(Array.isArray(all[0]) ? all : [all])], [...d], o.key);
  }
});
test('Electone HS registration: each bit belongs to a setting or is one the unit never sets', () => {
  const free = { 5: 0x44, 6: 0x1c, 8: 0x08, 9: 0x08, 10: 0x40, 2: 0x20 }, used = new Uint8Array(M.REG);
  for (const p of reg.params) { const at = p.bytes?.[0] ?? p.offset; used[at] |= p.get ? 255 : ((1 << (p.bits ?? 8)) - 1) << (p.shift ?? 0); }
  used.forEach((x, i) => assert.equal(x | (free[i] ?? 0), 255, `byte ${i}: ${x.toString(2)}`));
});
test('Electone HS: a model shows only what it has', () => {
  const see = (model) => { const x = open(); stateOf(x.g).model = model; return new Set(reg.params.map((p) => ({ ...p, ...(p.dynamic?.(null, x.g.ctx) ?? {}) })).filter((p) => !p.hidden).map((p) => `${p.group}/${p.label}`)); };
  const [hs4, hs5, hs6, hs7, hs8] = [0, 1, 2, 3, 4].map(see);
  assert.ok(!hs4.has('Percussive/Voice') && hs5.has('Percussive/Voice') && hs7.has('Percussive/Voice') && !hs8.has('Percussive/Voice'));
  assert.ok(!hs5.has('Upper Combination/Voice') && hs6.has('Upper Combination/Voice') && !hs6.has('Lower Combination/Voice') && hs7.has('Lower Combination/Voice'));
  assert.ok(hs8.has('AWM Preset/Voice') && !hs7.has('AWM Preset/Voice') && !hs4.has('Flanger, Delay/Lead'));
  const x = open(); stateOf(x.g).model = 0; assert.equal(reg.params.find((p) => p.key === 'uo').dynamic(null, x.g.ctx).options.length, 6); assert.equal(reg.slots.count('m', x.g.ctx), 8);
});

test('Electone HS messages: known, named, split into library entries; damaged ones and those of the test mode are refused', () => {
  const sim = def.simulate(), get = (k) => u8(sim.handle(u8(M.askPart(k)))[0]);
  for (const k of Object.keys(M.PARTS)) { const m = get(k); assert.ok(def.recognise(m), k); assert.equal(M.refuse(m), null); assert.equal(M.parsePart(m).key, k); assert.match(def.sendQuestion([m]), /This replaces/); }
  const regs = get('registrations'), items = def.libraryItems([regs]); assert.equal(items.length, 17); assert.equal(items.filter((x) => x.object === 'reg').length, 16); assert.equal(def.libraryItems([get('voices')]).filter((x) => x.object === 'voice').length, 4);
  for (const x of items.filter((y) => y.object)) assert.deepEqual(def.objects.find((o) => o.key === x.object).fromSyx(x.msgs), x.data);
  assert.equal(def.sendQuestion([M.registration(reg.init())]), null); assert.match(def.describe(regs), /registration memories/); assert.match(def.describe(M.registration(reg.init())), /registration \(/);
  for (const m of [M.askModel(), M.askRegistration(), M.askPart('voices'), M.announce('voices'), M.askVoice(1, 0, 77), M.tempo(120), ...M.writeVoice(1, 18, [0x90])]) assert.ok(def.describe(m).length > 5);
  assert.ok(def.isRequest(M.askRegistration()) && !def.isRequest(regs)); assert.equal(M.parseTempo(M.tempo(97)), 97);
  const bad = regs.slice(); bad[40] ^= 1;
  for (const m of [bad, regs.slice(0, -4), [0xff], [0xf0, 0x43, 0x70, 0x00, 0x00, 0x01, 0xf7], [0xf0, 0x43, 0x70, 0x30, 0x42, 0xf7], [0xf0, 0x43, 0x70, 0x72, 0x42, 1, 1, 0xf7]]) assert.ok(M.refuse(m)), assert.ok(!def.recognise(m));
  assert.equal(M.refuse([0x90, 60, 100]), null); assert.throws(() => M.writeVoice(6, 0x1b0, [0]), /reach/);
  for (let v = 0; v < 256; v++) assert.deepEqual([...M.unpack([0xf0, 0x43, 0x70, 0x72, 0, ...M.pack([v, 3]), M.sumOf([v, 3]), 0xf7], 5)], [v, 3]);
});

test('Electone HS: a memory is written with its neighbours, read again just before; a change at the unit stops it', async () => {
  const x = open(), S = reg.slots, d = await S.fetch(x.api, 'm', 5); assert.deepEqual([...x.sim.state.reg], [...d]);
  assert.throws(() => reg.slots.store('m', 0, open().g.ctx, d), /Read names/);
  const l = S.store('m', 6, x.g.ctx, d), before = x.sim.state.parts.registrations; assert.equal(await def.beforeWrite(x.api, l), true); x.send(S.store('m', 6, x.g.ctx, d));
  const now = x.sim.state.parts.registrations; assert.deepEqual([...now.slice(67 * 6, 67 * 7)], [...d]); assert.deepEqual([...now.slice(67 * 7)], [...before.slice(67 * 7)]);
  now[10] ^= 1; await assert.rejects(def.beforeWrite(x.api, S.store('m', 7, x.g.ctx, d)), /have changed/); assert.equal(await def.beforeWrite(x.api, S.store('m', 7, x.g.ctx, d)), true);
  const names = []; await S.scanBank(x.api, 'm', (i, t) => { names[i] = t; }); assert.equal(names.length, 16); assert.equal(S.names('p', x.g.ctx).length, 19); assert.deepEqual(S.recall('v', 2, x.g.ctx), [0xc0, 66]);
});
test('Electone HS registration: tempo has a message of its own, the rest goes whole', () => {
  const x = open(), d = reg.init(), p = (k) => reg.params.find((q) => q.key === k); writeParam(d, p('tempo'), 60);
  assert.deepEqual(reg.sendParam(p('tempo'), 60, d, x.g.ctx), [M.tempo(100)]); assert.equal(reg.sendParam(p('uoOn'), 1, d, x.g.ctx).length, 1); assert.equal(reg.sendAll.build(d, x.g.ctx).length, 2);
  writeParam(d, p('tempoKeep'), 1); assert.equal(reg.sendAll.build(d, x.g.ctx).length, 1); assert.equal(reg.sendParam(p('tempoKeep'), 1, d, x.g.ctx), null);
});
test('Electone HS voices: single changes once the unit has the voice, the whole one before', async () => {
  const x = open(), d = voice.init(), p = voice.params.find((q) => q.key === 'op1_level'), set = (v) => { writeParam(d, p, v); const l = voice.sendParam(p, v, d, x.g.ctx); x.send(l); return l[1].length; };
  assert.ok(set(50) > 60); assert.ok(set(51) > 60); x.send(voice.sendAll.build(d, x.g.ctx)); assert.ok(set(52) < 10); assert.deepEqual([...x.sim.state.areas[1]], [...d]);
  writeParam(d, voice.params.find((q) => q.key === 'op2_ar'), 9); assert.ok(set(53) > 60, 'something else changed too');
  await voice.actions[0].run(x.api); assert.equal(stateOf(x.g).section, 4); assert.ok(set(54) > 60); assert.deepEqual([...x.sim.state.areas[0]], [...V.voiceFor(d, 57)]);
  const e = await voice.slots.fetch(x.api, 'p', 3); assert.equal(V.voiceWord(e), VOICES[4]); assert.equal(stateOf(x.g).section, 0); assert.equal(x.g.objectData.reg[0x10], 4);
  await assert.rejects(voice.slots.play(x.api, 's', 0), /in use/);
});

test('Electone HS translators: own data comes back exactly, a plain FM voice and another performance arrive', () => {
  const sim = def.simulate();
  for (const i of [0, 1, 2, 3]) { const d = V.tidyVoice(sim.state.parts.voices.slice(77 * i, 77 * i + 77)); assert.deepEqual([...voice.fromCommon(voice.toCommon(d), voice.init()).data], [...d]); }
  const d = V.tidyVoice(sim.state.parts.voices.slice(77, 154)), c = structuredClone(voice.toCommon(d)); delete c.extra.hs8; const out = voice.fromCommon(c, voice.init()).data;
  for (const k of ['alg', 'fb', 'op1_ar', 'op2_mul', 'op3_d1r', 'op4_sl', 'op1_rr', 'op4_mul', 'op3_wave', 'op2_dt1']) { const p = voice.params.find((q) => q.key === k); assert.equal(readParam(out, p), readParam(d, p), k); }
  const r = R.initRegistration(); r[0x10] = 33; r[1] &= ~0x38; assert.deepEqual([...reg.fromCommon(reg.toCommon(r), reg.init()).data], [...r]);
  const from = reg.fromCommon({ kind: 'performance', tempo: 98, parts: [{ patchName: 'Marimba' }] }, reg.init()); assert.equal(R.sectionVoice(from.data, 'upper'), 'Marimba'); assert.equal(from.data[M.TEMPO], 58);
});
test('Electone HS complete dump: the saved messages can be sent back as they are', async () => {
  const x = open(), results = []; for (const s of def.fullDump) results.push({ messages: [(await x.g.client.request(s.bytes(), { match: (_m, r) => s.accept(r) })).raw], count: 1 });
  await def.afterFullDump({ results }); const y = open(); for (const k of Object.keys(y.sim.state.parts)) if (k !== 'melody') y.sim.state.parts[k] = new Uint8Array(M.PARTS[k].size); y.send(results.flatMap((r) => r.messages));
  for (const k of Object.keys(M.PARTS)) assert.deepEqual(y.sim.state.parts[k], x.sim.state.parts[k], k);
});
