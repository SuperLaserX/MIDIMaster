// The volca FM editor against the unit's own MIDI receiver (1.07) in an emulator: tools/korg/volca/machine.py.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/korg-volca-fm.js';
import * as F from '../js/devices/defs/korg-volca-fm-data.js';
import { vcedToVmem } from '../js/devices/defs/yamaha-dx-voice.js';
import { writeParam } from '../js/core/model/memmap.js';
import { volcaUnit, haveVolca, differs, dice, hex } from './helpers/korg-volca-unit.js';

const skip = haveVolca('fm') && haveVolca('fm2') ? false : 'no image of the volca FM here', unit = skip ? null : volcaUnit('fm'); after(() => unit?.end());
const { voiceObject: voice, sequence } = T, same = (a, b, what) => assert.equal(differs(a, b), '', what), values = (p) => p.options?.map((x) => (Array.isArray(x) ? x[0] : x.value ?? x));
const wild = (o, r) => { const d = o.init(); for (const p of o.params) { const l = values(p); writeParam(d, p, l ? l[r(l.length)] : (p.min ?? 0) + r((p.max ?? 99) - (p.min ?? 0) + 1)); } return d; };

test('programs: every setting arrives, but Left Curve; the operator switches go where the editor means them', { skip }, async () => {
  const r = dice(11); for (let i = 0; i < 40; i++) {
    const d = wild(voice, r); for (let k = 145; k < 155; k++) d[k] = 32 + r(95); const want = vcedToVmem(d); for (let op = 0; op < 6; op++) want[17 * op + 11] &= 12;
    await unit.send(voice.sendAll.build(d)); const [v, panel] = await unit.get('voice', 'panel'); same(want, v, `program ${i}`);
    for (let op = 0; op < 6; op++) assert.equal(panel[5 + op], d[155] >> op & 1, `OP${6 - op}`); // the voice begins with OP6; the DX7 has OP1 in bit 5
  }
});
test('all 32 programs', { skip }, async () => {
  const r = dice(12), ctx = { data: {} }; for (let i = 0; i < 32; i++) { const d = wild(voice, r); for (let k = 145; k < 155; k++) d[k] = 32 + r(95); voice.slots.store(0, i, ctx, d); }
  const sent = []; await voice.actions.find((a) => a.label === 'Send bank').run({ ctx, confirm: async () => true, send: (m) => sent.push(m) }); await unit.send(sent); same(Object.values(ctx.data)[0], await unit.get('bank'));
});
test('sequences: every byte', { skip }, async () => {
  const r = dice(13); for (let i = 0; i < 12; i++) { const d = wild(sequence, r); await unit.send(sequence.sendAll.build(d, { channel: 0 })); same(d, await unit.get('sequence'), `sequence ${i}`); }
});
test('the unit answers identity and the Korg search, and stores nothing for 4C', { skip }, async () => {
  assert.equal((await unit.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]])).said, 'f07e000602422f01000000006b00f7');
  const before = await unit.get('bank'); await unit.send([[0xf0, 0x43, 0, 9, 0x20, 1, 0xf7]]); same(before, await unit.get('bank'));
});
test('factory programs and sequences from the two update sounds', { skip }, async () => {
  const dir = new URL('../re/korg/volca/fm/', import.meta.url), files = fs.readdirSync(dir).filter((x) => x.endsWith('.wav')).reverse().map((name) => ({ name, bytes: new Uint8Array(fs.readFileSync(new URL(name, dir))) }));
  const t = await F.firmware.read(files); assert.equal(t.length, 4096 + 16 * F.SEQUENCE); await assert.rejects(F.firmware.read(files.slice(0, 1)));
  for (let n = 0; n < 16; n++) { const s = t.slice(4096 + n * F.SEQUENCE, 4096 + (n + 1) * F.SEQUENCE); assert.ok(F.isSequence(s)); await unit.send([F.msg.sequence(s)]); same(s, await unit.get('sequence'), `sequence ${n + 1}`); }
});
test('another maker, model or channel in the header is ignored: sequence and voice', { skip }, async () => {
  const r = dice(21), send = async (m) => { const s = (await unit.send([m])).said; return s ? Buffer.from(s, 'hex') : []; };
  await ignoresOthers({ write: F.msg.sequence(wild(sequence, r)), send, memory: () => unit.get('sequence') });
  const [v] = [voice.sendAll.build(wild(voice, r))].flat(1).filter((m) => m.length > 20), before = await unit.get('voice'); for (const [at, x] of [[1, 0x42], [2, 5], [3, 1]]) { const m = Uint8Array.from(v); m[at] = x; await send(m); same(before, await unit.get('voice'), `voice: byte ${at}`); }
});
