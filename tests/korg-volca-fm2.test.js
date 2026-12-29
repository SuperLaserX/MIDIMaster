// Korg volca fm2 (korg-volca-fm2*.js): programs, knobs, sequences, messages, stores and translators against the tables of Korg's
// MIDI Implementation 1.00. There is no program of the unit here: these tests prove the document, not the unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/korg-volca-fm2.js';
import * as F from '../js/devices/defs/korg-volca-fm2-data.js';
import first, { _test as T1 } from '../js/devices/defs/korg-volca-fm.js';
import { bulk } from '../js/devices/defs/yamaha-dx-sysex.js';
import { vcedToVmem } from '../js/devices/defs/yamaha-dx-voice.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { differs, dice } from './helpers/korg-volca-unit.js';

const { voiceObject: voice, knobs, sequence } = T, same = (a, b, what) => assert.equal(differs(a, b), '', what), u8 = (l) => Uint8Array.from(l), hex = (l) => [...l].map((x) => x.toString(16).padStart(2, '0')).join(' ');
const by = (o, key) => o.params.find((p) => p.key === key), values = (p) => p.options?.map((x) => (Array.isArray(x) ? x[0] : x.value ?? x)), pick = (r, p) => { const l = values(p); return l ? l[r(l.length)] : (p.min ?? 0) + r((p.max ?? 127) - (p.min ?? 0) + 1); };
/** A unit of the demo mode behind the calls that an editor page has. */
function bench(sim = def.simulate(), channel = 0) {
  const ctx = { channel, data: {} }, said = []; let last = [];
  const send = (l) => { const all = (typeof l[0] === 'number' || l instanceof Uint8Array ? [l] : l).map((m) => u8(m)); last = all.flatMap((m) => sim.handle(m) ?? []); return last; };
  return { sim, said, api: { ctx, send, g: {}, toast: (t) => said.push(t), confirm: async () => true, request: async (b, match, decode) => { const r = send(b).find((x) => match(x)); if (!r) throw new Error('No answer'); return decode(r); } } };
}

test('every setting is written and read at its own place', () => {
  for (const o of [voice, knobs, sequence]) { const r = dice(4), keys = new Set(); for (const p of o.params) { assert.ok(!keys.has(p.key), p.key); keys.add(p.key); const d = o.init(); for (let i = 0; i < 4; i++) { const v = pick(r, p); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); } } }
});
test('a program: 140 bytes, the places of table 4', () => {
  const d = voice.init(); writeParam(d, by(voice, 'mattack'), 1); writeParam(d, by(voice, 'cdecay'), 127); writeParam(d, by(voice, 'octave'), 6); writeParam(d, by(voice, 'op1_on'), 0); writeParam(d, by(voice, 'op6_on'), 0); voice.setName(d, 'TABLE FOUR');
  const b = F.programBytes(d); assert.equal(b.length, 140); assert.equal(hex(b.slice(128)), '01 40 40 7f 06 00 01 01 01 01 00 00', 'operator 6 is byte 133, operator 1 byte 138'); same(b.slice(0, 128), vcedToVmem(d.subarray(0, 156))); assert.equal(String.fromCharCode(...b.slice(118, 128)), 'TABLE FOUR');
  same(d, F.soundFrom(b)); assert.equal(by(voice, 'mattack').format(1), '-63'); assert.equal(by(voice, 'mattack').format(127), '+63');
  const m = F.msg.program(d, 4); assert.equal(m.length, 168); assert.equal(hex(m.slice(0, 7)), 'f0 42 34 00 01 2f 42'); same(d, F.parse(m).data); const s = F.msg.storeProgram(63, d); assert.equal(hex(s.slice(6, 8)), '4e 3f'); assert.equal(F.parse(s).n, 63);
  const bad = u8(F.msg.storeProgram(0, d)); bad[7] = 64; assert.equal(F.parse(bad), null); assert.equal(F.parse(m.slice(0, 100)), null);
});
test('the packing of note 1: the high bits first, bit 0 for the first byte', () => {
  const d = F.initSequence(); const m = F.msg.sequence(d); assert.equal(m.length, 7 + 2195 + 1); assert.equal(hex(m.slice(7, 15)), '10 50 54 53 54 68 4e 00', 'E8h is byte 4: bit 4');
});
test('knobs: the tables of the document', () => {
  const t = (k, v) => { const p = by(knobs, k); return p.format?.(v) ?? p.options.find((o) => o[0] === p.get(u8(F.KNOBS.map((x) => (x[0] === k ? v : 0)))))[1]; };
  assert.deepEqual([0, 18, 19, 36, 37, 54, 55, 73, 74, 89, 90, 109, 110, 127].map((v) => t('transpose', v)), [-3, -3, -2, -2, -1, -1, 0, 0, '+1', '+1', '+2', '+2', '+3', '+3'].map((x) => `${x} oct`));
  assert.deepEqual([0, 1, 2, 7, 8, 61, 67, 68, 127].map(F.semitones), [-36, -36, -35, -32, -32, 0, 0, 1, 36]);
  assert.deepEqual([0, 3, 4, 27, 34, 35, 38, 39, 65, 66, 97, 125, 127].map((v) => t('algorithm', v)), ['0', '0', '1', '6', '8', '9', '9', '10', '16', '17', '25', '32', '32']);
  assert.deepEqual([0, 12, 13, 26, 39, 52, 73, 89, 90, 103, 115, 116].map((v) => t('arptype', v)), ['Off', 'Off', 'Rise 1', 'Rise 2', 'Rise 3', 'Fall 1', 'Fall 2', 'Fall 3', 'Random 1', 'Random 2', 'Random 2', 'Random 3']);
  assert.deepEqual([0, 12, 24, 36, 47, 59, 70, 82, 94, 105, 117].map((v) => t('arpdiv', v)), F.ARP_DIVS); assert.equal(t('mattack', 0), '-63'); assert.equal(t('lforate', 127), '99'); assert.equal(t('lforate', 5), '3');
  assert.deepEqual(F.KNOBS.map((k) => k[2]).sort((a, b) => a - b), [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 91, 93]);
  assert.deepEqual(knobs.sendParam({ offset: 12 }, 0, u8([...Array(12).fill(0), 77]), { channel: 3 }), [0xb3, 91, 77]); assert.equal(knobs.receive([0xb3, 93, 5], knobs.init(), { channel: 3 })[11], 5); assert.equal(knobs.receive([0xb2, 93, 5], knobs.init(), { channel: 3 }), null);
});
test('a sequence: the places of table 3, six notes a step, thirteen motions', () => {
  const d = F.initSequence(), w = (k, v) => writeParam(d, by(sequence, k), v);
  w('voice', 63); w('s0on', 1); w('s15act', 0); w('chorus', 1); w('mode', 2); w('reverb', 1); w('arptype', 9); w('chorusdepth', 100); w('reverbdepth', 101); w('s15v5note', 60); w('s15v5vel', 99); w('s15v5gate', 127); w('s15v5trig', 1); w(F.motionKey(12, 79), 33);
  assert.equal(d[9], 63); assert.equal(d[6], 1); assert.equal(hex(d.slice(12, 14)), 'ff 7f'); assert.equal(d[15], 15); assert.equal(d[68], 0x80 | 0x40); assert.equal(d[69], 4); assert.equal(hex(d.slice(70, 74)), '09 00 64 65');
  const s = 80 + 112 * 15; assert.equal(d[s + 10], 60); assert.equal(d[s + 23], 99); assert.equal(d[s + 29], 255); assert.equal(d[s + 43 + 64], 33); assert.equal(d[16 + 24], 1); assert.equal(hex(d.slice(42 + 24, 44 + 24)), '00 80');
  assert.equal(by(sequence, 's0v0gate').format(127), 'Tie'); assert.equal(by(sequence, 's0v0gate').format(72), '100 %'); assert.equal(by(sequence, 's0v0gate').format(36), '50 %');
  const r = dice(6); for (const p of sequence.params) writeParam(d, p, pick(r, p)); same(d, sequence.fromSyx(sequence.toSyx(d, {}))); same(d, sequence.fromCommon(JSON.parse(JSON.stringify(sequence.toCommon(d)))).data);
  for (const grid of [sequence.groupInfo.Steps.pattern, sequence.groupInfo.Motion.pattern]) for (const l of grid({ params: sequence.params, data: d }).lanes) assert.ok(l.steps.every(Boolean), l.label);
});
test('read, change, store, check and put back', async () => {
  const { sim, api } = bench(), st = sim.state, d = await voice.slots.fetch(api, 0, 7); same(d, st.programs[7]); same(st.voice, d, 'Edit plays it'); assert.equal(await voice.slots.fetchName(api, 0, 7), 'DEMO 8');
  d[134] = 21; voice.setName(d, 'MINE'); api.send(voice.sendParam(null, 0, d, api.ctx)); same(st.voice, d); const was = u8(st.programs[40]);
  const out = voice.slots.store(0, 40, api.ctx, d); T.unit.undo.length = 0; assert.equal(await def.beforeWrite(api, out), true); same(st.programs[40], was, 'nothing written yet'); const [ack] = api.send(out[0]); const wait = def.awaitOnSend(out[0]); assert.ok(wait.answer(ack) && wait.ok(ack));
  assert.equal(await voice.slots.stored(api, 0, 40, d), true); assert.equal(await voice.slots.stored(api, 0, 41, d), false); const undo = voice.actions.at(-1); assert.ok(undo.available()); assert.equal(await undo.run(api), true); same(st.programs[40], was); assert.ok(!undo.available());
  const q = await sequence.slots.fetch(api, 0, 3); assert.equal(q[9], 3); q[9] = 60; const s = sequence.slots.store(0, 15, api.ctx, q); api.send(s[0]); assert.equal(await sequence.slots.stored(api, 0, 15, q), true); st.sequences[15][8] = 77; assert.equal(await sequence.slots.stored(api, 0, 15, q), true, 'a reserved place does not count'); st.sequences[15][F.at(4, F.P.velocity)] ^= 1; assert.equal(await sequence.slots.stored(api, 0, 15, q), false);
});
test('a store that cannot read first writes nothing', async () => {
  const { api } = bench({ handle: () => [] }); await assert.rejects(() => def.beforeWrite(api, [F.msg.storeProgram(1, voice.init())]), /No answer/); assert.equal(await def.beforeWrite(api, [F.msg.program(voice.init())]), true, 'the edit buffer needs no question');
});
test('the unit answers no: said, with its reason', () => {
  const sim = def.simulate({ channel: 2 }), bad = u8(F.msg.program(voice.init(), 2)).slice(0, 90); bad[89] = 0xf7; const [no] = sim.handle(bad); assert.match(def.refusal(no), /error in the message/); assert.equal(def.refusal(F.msg.status(0x23)), null); assert.deepEqual(sim.handle(F.msg.askProgram(1)), [], 'another channel');
});
test('identity as in 1-3 of the document', () => {
  const [id] = def.simulate({ channel: 5 }).handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.equal(hex(id.slice(0, 10)), 'f0 7e 05 06 02 42 2f 01 08 00'); assert.ok(def.identity(id)); const other = u8(id); other[8] = 0; assert.ok(!def.identity(other), 'the first volca FM'); assert.match(def.describe(id), /identity, version 1\.12/);
});
test('DX7 voices and banks', async () => {
  const v = T.initSound(); voice.setName(v, 'FROM DX7'); const one = bulk(5, 0, v.subarray(0, 155)), [own] = def.rewriteOnSend(one, { channel: 3 }); assert.equal(hex(own.slice(0, 7)), 'f0 42 33 00 01 2f 42'); assert.equal(F.parse(own).data[155], 63, 'the checksum is not taken for operator switches'); assert.equal(def.skipOnSend(one), null);
  const bank = bulk(0, 9, u8(Array.from({ length: 32 }, () => [...vcedToVmem(v.subarray(0, 156))]).flat())); assert.equal(typeof def.skipOnSend(bank), 'string'); const l = def.libraryItems([bank]); assert.equal(l.length, 32); assert.equal(l[3].data.length, F.SOUND); assert.equal(F.parse(l[3].msgs[0]).kind, 'voice');
});
test('files: which item is what, and what a send asks', () => {
  const d = voice.init(), l = [F.msg.storeProgram(9, d), F.msg.storeSequence(2, F.initSequence()), F.msg.program(d)], it = def.libraryItems(l); assert.deepEqual(it.map((x) => x.label), ['Program 10', 'Sequence 3', 'Current program']); assert.ok(it.every((x) => F.parse(x.msgs[0]).n === null), 'one item plays, it does not store');
  assert.match(def.sendQuestion(l).text, /1 program and 1 sequence/); assert.equal(def.sendQuestion([l[2]]), null); assert.equal(def.rewriteOnSend(l[0], { channel: 7 })[0][2], 0x37);
  for (const fn of [0x10, 0x1c, 0x23, 0x4d, 0x50]) assert.equal(typeof def.skipOnSend(u8([0xf0, 0x42, 0x30, 0, 1, 0x2f, fn, 0, 0xf7])), 'string'); assert.equal(def.requests.length, 80); assert.ok(def.requests.every((r) => r.entry && def.isRequest(r.bytes({ channel: 0 }))));
});
test('translators: its own whole, the first volca FM both ways', () => {
  const d = voice.init(); d[F.E.octave] = 5; d[F.E.mattack] = 90; d[134] = 4; same(d, voice.fromCommon(JSON.parse(JSON.stringify(voice.toCommon(d)))).data); const f1 = first.objects[0].fromCommon(voice.toCommon(d)).data; assert.equal(f1[134], 4); assert.equal(f1[144], d[144] + 12, 'the octave goes into the transpose');
  const back = voice.fromCommon(first.objects[0].toCommon(f1)).data; assert.equal(back.length, F.SOUND); assert.equal(back[134], 4); assert.equal(back[F.E.octave], 4);
  const s1 = T1.sequence.init(), r = dice(3); for (const p of T1.sequence.params) writeParam(s1, p, pick(r, p)); const s2 = sequence.fromCommon(T1.sequence.toCommon(s1)).data; assert.ok(F.isSequence(s2)); const v = (o, d1, k) => readParam(d1, by(o, k));
  for (const k of ['voice', 'mode', 'tempo', 'arp', 'arptype', 'arpdiv', 'motion', 's3on', 's9act', 's4v2note', 's4v2gate', 's4v2vel', 's15v0trig', 'm0h7', 'm10h79']) assert.equal(v(sequence, s2, k), v(T1.sequence, s1, k), k); assert.equal(v(sequence, s2, 's4v3vel'), 0);
});
