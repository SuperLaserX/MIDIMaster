// Korg volca FM (korg-volca-fm*.js): link, voices, knobs, sequence, messages, translators, the simulated unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/korg-volca-fm.js';
import * as F from '../js/devices/defs/korg-volca-fm-data.js';
import { bulk } from '../js/devices/defs/yamaha-dx-sysex.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { differs, dice } from './helpers/korg-volca-unit.js';

const { voiceObject: voice, knobs, sequence } = T, same = (a, b, what) => assert.equal(differs(a, b), '', what), u8 = (l) => Uint8Array.from(l);
const by = (o, key) => o.params.find((p) => p.key === key), pick = (r, p) => { const l = p.options?.map((x) => (Array.isArray(x) ? x[0] : x.value ?? x)); return l ? l[r(l.length)] : (p.min ?? 0) + r((p.max ?? 127) - (p.min ?? 0) + 1); };

test('MIDI IN only: nothing is asked for', () => {
  const l = def.link({ output: 'volca' }); assert.ok(!l.can.includes('reply') && l.can.includes('sysex')); for (const o of def.objects) assert.ok(!o.fetch && !o.request, o.key); assert.equal(sequence.notLive, true);
});
test('every setting is written and read at its own place', () => {
  for (const o of [knobs, sequence]) { const r = dice(4), keys = new Set(); for (const p of o.params) { assert.ok(!keys.has(p.key), p.key); keys.add(p.key); const d = o.init(); for (let i = 0; i < 4; i++) { const v = pick(r, p); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); } } }
});
test('a voice goes whole, with its operator switches in place of the checksum', () => {
  const d = voice.init(), sim = def.simulate(); d[155] = 0b100000; const [m] = [voice.sendParam(null, 0, d)].flat(); assert.equal(m.length, 163); assert.equal(m[161] & 63, 1); assert.equal(def.skipOnSend(m), null); assert.equal(def.rewriteOnSend(m), null);
  sim.handle(m); same(d, sim.state.voice);
  const r = dice(8); for (let i = 0; i < 400; i++) { const v = u8(d).subarray(0, 155); v[r(126)] = r(4); const on = r(64), x = F.msg.voice(v, on); assert.equal(x[161] & 63, on); assert.equal(def.rewriteOnSend(x), null, 'never taken for a voice with a checksum'); }
  const foreign = bulk(5, 0, d.subarray(0, 155)), [own] = def.rewriteOnSend(foreign); assert.equal(own[2], 0); assert.equal(own[161] & 63, 63, 'a voice from elsewhere: all operators on');
});
test('the bank: 32 programs of the editor, sent whole', async () => {
  const ctx = { data: {} }, d = voice.init(); voice.setName(d, 'MY VOICE'); assert.deepEqual(voice.slots.store(0, 7, ctx, d), []); assert.match(voice.slots.names(0, ctx)[7], /^MY VOICE/); same(d, await voice.slots.fetch({ ctx }, 0, 7));
  const sent = [], act = voice.actions.find((a) => a.label === 'Send bank'); await act.run({ ctx, confirm: async () => true, send: (m) => sent.push(m) }); const sim = def.simulate(); sim.handle(sent[0]); same(sim.state.bank, Object.values(ctx.data)[0]); assert.match(def.sendQuestion(sent), /all 32/);
});
test('knobs: the texts of the unit', () => {
  const t = (k, v) => by(knobs, k).format?.(v) ?? by(knobs, k).options.findLast((o) => o[0] <= v)[1];
  assert.deepEqual([0, 54, 55, 73, 74, 127].map((v) => t('transpose', v)), ['-3 oct', '-1 oct', '0 oct', '0 oct', '+1 oct', '+3 oct']); assert.deepEqual([0, 60, 61, 67, 68, 127].map((v) => F.transpose(v, true)), [-36, -1, 0, 0, 1, 36]);
  for (let v = 0; v < 128; v++) { assert.equal(t('algorithm', v), String((v >> 2) + 1)); assert.equal(t('arptype', v), F.ARP_TYPES[v * 5 >> 6]); assert.equal(t('arpdiv', v), F.ARP_DIVS[v * 11 >> 7]); }
  assert.equal(t('mattack', 0), '-63'); assert.equal(t('lforate', 127), '99'); assert.deepEqual(knobs.sendParam({ offset: 2 }, 0, u8([0, 0, 99, 0, 0, 0, 0, 0, 0, 0, 0]), { channel: 3 }), [0xb3, 48, 99]);
});
test('a sequence there and back, and the simulated unit', () => {
  const r = dice(6), d = sequence.init(), sim = def.simulate(); for (const p of sequence.params) writeParam(d, p, pick(r, p)); const [m] = sequence.sendAll.build(d, { channel: 2 }); assert.equal(m[2], 0x32);
  same(d, F.parse(m).data); sim.handle(m); same(d, sim.state.sequence); same(d, sequence.fromSyx(sequence.toSyx(d))); assert.ok(def.recognise(m)); assert.match(def.describe(m), /sequence/); assert.equal(d[F.O.count], Array.from({ length: 16 }, (_, i) => d[F.O.active + (i >> 3)] >> (i & 7) & 1).reduce((a, b) => a + b));
  same(d, sequence.fromCommon(JSON.parse(JSON.stringify(sequence.toCommon(d)))).data);
});
test('only programs, banks and the sequence go out', () => {
  for (const fn of [0x10, 0x1c, 0x23, 0x4c]) assert.equal(typeof def.skipOnSend([0xf0, 0x42, 0x30, 0, 1, 0x2f, fn, 0, 0xf7]), 'string'); const m = u8(F.msg.sequence(F.initSequence())); assert.equal(typeof def.skipOnSend(m.slice(0, 90)), 'string');
  const c = voice.toCommon(voice.init()); assert.ok(c && voice.fromCommon(c).data);
});
