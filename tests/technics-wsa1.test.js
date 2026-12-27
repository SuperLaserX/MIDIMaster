// The Technics WSA1 / WSA1R editor without the unit: its messages, its settings, its demo unit and its translator.
// What the unit's own program does with the messages: technics-wsa1-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/technics-wsa1.js';
import * as D from '../js/devices/defs/technics-wsa1-data.js';
import * as P from '../js/devices/defs/technics-wsa1-params.js';
import * as I from '../js/devices/defs/technics-wsa1-init.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const OBJECTS = [['sound', P.SOUND, I.initSound], ['kit', P.KIT, I.initKit], ['drum', P.DRUM, I.initNote], ['parts', P.DUMP_PARAMS, I.initDump], ['combination', P.COMBI_PARAMS, I.initCombi]];

test('WSA1: messages have the frame and the checksum of the unit', () => {
  // from the unit: the answer to a request of the part volume
  const m = D.write(D.A(0, 0x20, 3), [127]);
  assert.deepEqual([...m.slice(0, 15)], [0xf0, 0x50, 0x2c, 4, 0, 0x11, 0, 0x20, 3, 0, 0, 1, 7, 15, 0]);
  assert.equal(m.slice(1, -1).reduce((s, v) => s + v, 0) & 127, 0);
  assert.deepEqual([...D.parse(m).data], [127]);
  const bad = m.slice(); bad[12] ^= 1; assert.equal(D.parse(bad), null);
  assert.ok(def.isOwn(m)); assert.ok(!def.isOwn(Uint8Array.of(0xf0, 0x41, 0x2c, 4, 0, 0x11, 0xf7)));
});

test('WSA1: a bulk dump is cut as the unit cuts it, and comes back', () => {
  const a = Uint8Array.from({ length: 768 }, (_, i) => i & 255), b = Uint8Array.from({ length: 90112 }, (_, i) => (i * 7) & 255);
  const msgs = D.bulkMessages([{ addr: D.AT.combis, data: a }, { addr: D.AT.combis + 768, data: b }]);
  assert.deepEqual(msgs.slice(1, 8).map((m) => m.length), [255, 256, 256, 256, 256, 256, 52]); assert.equal(msgs.length, 746);
  const back = D.blocksOf(msgs); assert.deepEqual(back.map((x) => [x.addr, x.size]), [[D.AT.combis, 768], [D.AT.combis + 768, 90112]]); assert.deepEqual(back[1].data, b);
  assert.equal(D.blocksOf(msgs.slice(0, -4)).length, 1, 'a dump cut short is not used');
});

test('WSA1: every setting reads, writes and shows, and touches only its own bytes', () => {
  for (const [name, list, init] of OBJECTS) {
    const keys = new Set(list.map((p) => p.key)); assert.equal(keys.size, list.length, `${name}: a key twice`); assert.ok(!keys.has('play'));
    const d0 = init();
    for (const p0 of list) {
      const p = view(p0, d0); if (p.hidden || p.readOnly) continue;
      const now = readParam(d0, p), values = p.options ? p.options.map(([v]) => v) : [p.min ?? 0, p.max];
      assert.ok(p.options ? values.includes(now) : now >= (p.min ?? 0) && now <= p.max, `${name} ${p.key}: ${now}`);
      for (const v of [values[0], values.at(-1)]) { const d = d0.slice(); writeParam(d, p, v); const q = view(p0, d); if (p0.key.endsWith('Type') || q.hidden) continue; assert.equal(readParam(d, { ...p, options: q.options ?? p.options }), v, `${name} ${p.key} = ${v}`); }
    }
  }
});

test('WSA1: the settings cover every byte of a sound, a kit and a drum sound', () => {
  // all effect types in turn; EFF2 has no equalizer of its own: those four bytes are 0 or not used by the unit
  const cover = (list, init, blocks) => {
    const d = init(), seen = new Set(), add = () => { for (const p0 of list) { const p = view(p0, d); if (p.hidden) continue; for (let i = 0; i < (p.size || 1); i++) seen.add(p.offset + i); if (/(Fn)$/.test(p.key)) seen.add(p.offset); } };
    add(); for (const t of Object.keys(D.FX)) { for (const b of blocks) d[b] = Number(t); add(); } for (let t = 0; t < 12; t++) { if (blocks[0] === 140) { d[208] = 0x80 | t; add(); } }
    return Array.from(d.keys()).filter((i) => !seen.has(i));
  };
  const left = cover(P.SOUND, I.initSound, [140, 163, 186]).filter((i) => i > 15);
  assert.deepEqual(left, [180, 181, 182, 183]);
  assert.deepEqual(cover(P.KIT, I.initKit, [84, 107, 130]).filter((i) => i > 16), [124, 125, 126, 127]);
  // a drum sound has no key follow of the muting: no page shows it, the unit takes 0 only
  assert.deepEqual(cover(P.DRUM, I.initNote, []).filter((i) => i > 12), [64, 107].flatMap((m) => [25, 26, 27, 28, 37, 38, 39, 40].map((i) => m + i)));
});

test('WSA1: the drum sound of a key goes as number, then group 0 to 15; the resonator mode is the top bit of the fitting', () => {
  const p = P.KIT.find((x) => x.key === 'key41'), k = I.initKit(); writeParam(k, p, 20531);
  assert.deepEqual(T.kit.sendParam(p, 20531, k, {}).map((m) => { const w = D.parse(m); return [w.addr - D.AT.kit, ...w.data]; }), [[234, 51], [235, 0]]);
  const d = I.initSound(), mode = P.SOUND.find((x) => x.offset === 562 && x.label === 'Resonator mode'); d[562] = 60; writeParam(d, mode, 1); assert.equal(d[562], 188);
});

test('WSA1: a change is one byte in each message, two-byte values start and end with the high byte', () => {
  const d = I.initSound(), at = (p) => T.sound.sendParam(p, 0, d, {}).map((m) => D.parse(m)).map((m) => [m.addr - D.AT.sound, m.size, m.data[0]]);
  assert.deepEqual(at(P.SOUND.find((p) => p.key === 't1Level')), [[240, 1, d[240]]]);
  assert.deepEqual(at(P.SOUND.find((p) => p.key === 'eff1EqLowF')), [[158, 1, 2], [157, 1, 216], [158, 1, 2]]);
  const all = T.sound.sendAll.build(d); assert.equal(new Set(all.map((m) => D.parse(m).addr)).size, D.SIZE); assert.equal(T.sound.sendAll.memory, false);
  assert.deepEqual(T.multi.sendParam(P.DUMP_PARAMS.find((p) => p.key === 'p3sound'), D.codeOf([5, 0, 0x80])).map((m) => [...D.parse(m).data]), [[5, 0, 0x80]]);
});

test('WSA1: the demo unit answers as the unit does, and the editor reads it', async () => {
  const sim = def.simulate(), ms = []; assert.ok(Array.isArray(sim.handle(D.ask(D.AT.sound, 100))), 'the demo connection takes a list of messages'); const api = (g) => ({ g, request: async (b, match, dec) => { const r = [sim.handle(Uint8Array.from(b))].flat().find((x) => x && match(x)); if (!r) throw new Error('no reply'); return dec(r); }, send: (o) => { for (const m of o) sim.handle(m); } });
  const g = { objectData: {} }, d = await T.sound.fetch(api(g)); assert.deepEqual(d, sim.state.sound);
  const e = await T.sound.slots.fetch(api(g), 'R2', 4); assert.equal(D.nameOf(e), D.nameOf(sim.state.sound)); assert.notDeepEqual(e, d);
  assert.equal((await T.kit.fetch(api(g))).length, D.KIT); assert.equal((await T.drum.fetch(api(g))).length, D.NOTE);
  const dump = [sim.handle(D.ask(D.AT.system, D.DUMP))].flat(); assert.deepEqual(D.blocksOf(dump).map((b) => b.size), [32, 2400]); assert.equal(D.systemOf(D.blocksOf(dump)).length, D.DUMP); assert.ok(D.isEnd(dump.at(-1))); ms.push(...[sim.handle(D.ask(D.AT.users, D.USER.size))].flat());
  const items = def.libraryItems(ms); assert.equal(items.length, 256); assert.equal(items[130].label, 'U2-003'); assert.equal(T.keepBlocks(D.blocksOf(ms))[0], 'user sounds');
  for (const [key, v] of [['p4volume', 33], ['p4channel', 21], ['p4outBank', 300], ['loadOctave', 0], ['eqHighF', 20], ['transpose', 70]]) { const p = P.DUMP_PARAMS.find((x) => x.key === key); for (const m of T.multi.sendParam(p, v)) sim.handle(m); assert.equal(readParam(sim.state.dump, p), v, key); }
});

test('WSA1: sending files', () => {
  const s = I.initSound(), whole = D.write(D.AT.sound, s);
  assert.equal(def.tidySend([whole]).length, T.sound.sendAll.build(s).length); assert.deepEqual(T.sound.fromSyx([whole]), s);
  const bulk = D.bulkMessages([{ addr: D.AT.users, data: new Uint8Array(D.USER.size) }]);
  assert.match(def.sendQuestion(bulk), /all user sounds/); assert.equal(def.gapAfter(bulk[0]), 400); assert.equal(def.gapAfter(bulk[1]), 0); assert.deepEqual([...def.answer(bulk[0])], [0xf0, 0x50, 0x23, 0x7e, 0xf7]);
  assert.ok(def.refusal(Uint8Array.of(0xf0, 0x50, 0x29, 0x7e, 0xf7))); assert.ok(def.skipOnSend(D.bulkMessages([{ addr: D.AT.sequencer, data: new Uint8Array(9) }])[1]));
});

test('WSA1: sounds and kits to and from the common format', () => {
  const d = I.initSound(); D.putName(d, 'Strings 1'); d[240] = 77; assert.deepEqual(T.sound.fromCommon(T.sound.toCommon(d)).data, d);
  const c = T.sound.toCommon(d); delete c.extra; const back = T.sound.fromCommon(c); assert.equal(D.nameOf(back.data), 'Strings 1'); assert.equal(back.data[240], 77); assert.equal(T.sound.toCommon(back.data).osc[0].wave, c.osc[0].wave);
  const v = T.sound.fromCommon({ model: 1, kind: 'patch', name: 'Saw', osc: [{ wave: 'saw', coarse: 0, fine: 7, level: 1 }, { wave: 'saw', coarse: -12, fine: -7, level: 0.5 }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.4, envDepth: 0.5, env: { attack: 0, decay: 0.4, sustain: 0.3, release: 0.2 } }, amp: { env: { attack: 0.1, decay: 0.5, sustain: 0.8, release: 0.3 } }, effects: { reverb: { type: 'Bright Reverb 1', level: 0.4 } } });
  assert.equal(T.sound.toCommon(v.data).osc.length, 2); assert.equal(T.sound.toCommon(v.data).osc[0].wave, 'saw'); assert.equal(v.data[186], 24); assert.equal(v.data[217 + 54] & 31, 3);
  const m = I.initCombi(); D.putName(m, 'Pair', 2); m[133] = 100; const mc = T.combi.toCommon(m); assert.deepEqual(T.combi.fromCommon(mc).data, m); delete mc.extra; const mb = T.combi.fromCommon(mc); assert.equal(mb.data[133], 100); assert.equal(D.nameOf(mb.data, 2), 'Pair'); assert.deepEqual(T.combi.toCommon(mb.data).parts, mc.parts);
  const k = I.initKit(); assert.deepEqual(T.kit.fromCommon(T.kit.toCommon(k)).data, k); const r = T.kit.fromCommon({ model: 1, kind: 'rhythm', name: 'K', notes: [{ note: 38, name: 'Rock Snare 1' }] }); assert.equal(P.drumName(r.data[228] | (r.data[229] << 8)), 'Rock Snare 1'); assert.equal(T.drum.fromCommon(T.drum.toCommon(I.initNote())).data.length, D.NOTE);
});
