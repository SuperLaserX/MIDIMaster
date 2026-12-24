// Yamaha SY35 (js/devices/defs/yamaha-sy35*.js): the messages, the parameters, the demo unit, storing, the dump and the
// translators. What its own OS does with them: tests/yamaha-sy35-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { VOICE, MULTI, presetVoices, presetMultis, firmware, initVoice, initMulti, readMemory, storeAt, voiceOptions, _test } from '../js/devices/defs/yamaha-sy35.js';
import * as B from '../js/devices/defs/yamaha-sy35-bulk.js';
import { readVector, vectorWrites } from '../js/devices/defs/yamaha-sy35-vector.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DEF_IDS } from '../js/devices/registry.js';

const [voice, multi] = def.objects;
const ctx = { deviceId: 0, channel: 0, names: {} };
const find = (list, label, x = {}) => list.find((p) => p.label === label && Object.entries(x).every(([k, v]) => p[k] === v));
function rig(change = () => {}) {
  const sim = def.simulate(), sent = [];
  change(sim.state);
  const client = {
    send: async (b) => { sent.push(b); sim.handle(Uint8Array.from(b)); },
    request: async (b, { match }) => { const r = sim.handle(Uint8Array.from(b))?.[0]; if (!r || !match(null, Uint8Array.from(r))) throw new Error('No answer'); return { raw: Uint8Array.from(r) }; },
  };
  const names = [], g = { client, demo: true, setBusy() {}, setSlotName: (...a) => names.push(a) };
  return { sim, sent, names, g, api: { g, ctx, send: (b) => sim.handle(Uint8Array.from(b)) } };
}

test('SY35 is registered; every byte of a voice and a multi has a parameter or is the name', () => {
  assert.ok(DEF_IDS.includes('yamaha-sy35'));
  for (const [list, size] of [[VOICE, 428], [MULTI, 68]]) {
    const cov = new Uint8Array(size).fill(0); cov.fill(0xff, 2, 10);
    for (const p of list) cov[p.offset] = 1;
    assert.deepEqual([...cov].flatMap((v, i) => (v ? [] : [i])), []);
    assert.equal(new Set(list.map((p) => p.key)).size, list.length);
  }
});

const ROM = new URL('../re/yamaha/sy35/ic6.bin', import.meta.url);
test('SY35 presets: the tables here are those of the ROM', { skip: !existsSync(ROM) && 'no firmware file here' }, async () => {
  assert.deepEqual(firmware.needed(await firmware.read([{ name: 'ic6.bin', bytes: new Uint8Array(readFileSync(ROM)) }])), firmware.tables());
});
test('SY35: init and demo hold no preset', () => {
  const rom = new Set(Array.from({ length: 64 }, (_, i) => _test.presetVoice(i).slice(10).join())), multis = new Set(Array.from({ length: 16 }, (_, i) => _test.presetMulti(i).slice(10).join()));
  const { mem } = rig().sim.state;
  for (let i = 0; i < 64; i++) { const d = B.voiceIn(mem, i); assert.ok(!rom.has(d.slice(10).join())); assert.deepEqual(B.checked(d), d); }
  for (let i = 0; i < 16; i++) assert.ok(!multis.has(B.multiIn(mem, i).slice(10).join()));
});

test('SY35 presets: 64 voices and 16 multis, every value of theirs with a text', () => {
  assert.equal(presetVoices().length, 64); assert.equal(presetMultis().length, 16);
  assert.equal(presetVoices()[0], 'AP:Rock');
  const check = (d, list) => list.filter((p) => p.options && !p.readOnly).forEach((p) => assert.ok(p.options.some(([v]) => v === readParam(d, p)), `${p.section} ${p.label} ${readParam(d, p)}`));
  for (let i = 0; i < 64; i++) { const d = _test.presetVoice(i); assert.deepEqual([...B.checked(d)], [...d]); check(d, VOICE); }
  for (let i = 0; i < 16; i++) check(_test.presetMulti(i), MULTI);
  assert.deepEqual(voiceOptions(0)[0], [0, 'P11 AP:Rock']);
});

test('SY35 messages: a voice and the memory pack and unpack; a damaged one is refused', () => {
  const d = _test.presetVoice(7), m = Uint8Array.from(B.voiceMessage(d));
  assert.equal(m.length, 592);
  assert.deepEqual([...voice.decode(m)], [...d]);
  assert.ok(voice.match(m) && def.recognise(m));
  const bad = Uint8Array.from(m); bad[40] ^= 1;
  assert.throws(() => voice.decode(bad), /whole/);
  const empty = new Uint8Array(428).fill(0x7f); B.VOICE_TWO.forEach((t, i) => { if (t) empty[i] = 0xff; });
  assert.ok(B.isEmptyVoice(empty));
  const { sim } = rig(), vm = B.memoryMessage(sim.state.mem);
  assert.equal(vm.length, B.VM_LENGTH);
  assert.deepEqual([...B.decode(Uint8Array.from(vm)).memory], [...sim.state.mem]);
  assert.equal(def.libraryItems([Uint8Array.from(vm)]).length, 80);
  assert.match(def.sendQuestion([Uint8Array.from(vm)]).text, /all 64/);
  assert.equal(def.sendQuestion([m]), null);
});

test('SY35: a change sends the whole voice with what the SY35 changes along, the data given stays', () => {
  const d = initVoice(), copy = Uint8Array.from(d);
  const p = find(VOICE, 'Wave', { el: 0 });
  const sent = B.decode(Uint8Array.from(voice.sendParam(p, 28, d, ctx))).voice;
  assert.deepEqual([...d], [...copy]);
  assert.equal(sent[0x10], 28);
  assert.equal(sent[0x0b] & 4, 4, 'a narrow wave');
  assert.ok((sent[0x0a] & 15) <= 2);
  assert.equal(find(VOICE, 'Range').dynamic(sent).max, 2);
  // the drum set keeps its own envelope
  writeParam(d, p, 127);
  assert.equal(find(VOICE, 'AR', { el: 0 }).dynamic(d).readOnly, true);
  assert.equal(find(VOICE, 'IL', { el: 0 }).dynamic(d).readOnly, true);
  assert.ok(!find(VOICE, 'IL', { el: 1 }).dynamic(d).readOnly);
  // 100 steps in the list, and the byte that is there
  const lev = find(VOICE, 'Level', { el: 0 });
  d[lev.offset] = 0; const n = lev.dynamic(d).options.length;
  assert.equal(n, 100);
  d[lev.offset] = 3; assert.ok([100, 101].includes(lev.dynamic(d).options.length));
});

test('SY35 vectors: steps written and read back, nothing outside them', () => {
  const d = _test.presetVoice(3);
  for (const kind of ['level', 'detune']) {
    const v = readVector(d, kind), e = Uint8Array.from(d);
    for (const [o, x] of vectorWrites(e, kind, v.steps, v.loop)) { assert.ok(o >= 0x7e && o < 0x1aa); e[o] = x; }
    assert.deepEqual(readVector(e, kind).steps, v.steps);
  }
});

test('SY35 lists: presets open here, internal voices come from one memory read, Play is a program change', async () => {
  const { api, sim, names } = rig();
  assert.deepEqual([...await voice.slots.fetch(api, 0, 5)], [..._test.presetVoice(5)]);
  assert.deepEqual([...sim.state.edit], [..._test.presetVoice(5)]);
  assert.deepEqual([...await voice.slots.fetch(api, 1, 40)], [...B.voiceIn(sim.state.mem, 40)]);
  await voice.slots.scanBank(api, 1, (i, n) => names.push([i, n]));
  assert.equal(names.filter((n) => n.length === 2).length, 64);
  assert.equal(names.filter((n) => n[0] === 'multi').length, 16, 'the same read names the multis');
  assert.deepEqual(voice.slots.recall(1, 9, ctx), [0xc0, 9]);
  assert.deepEqual(multi.slots.recall(1, 2, ctx), [0xc0, 66]);
  assert.deepEqual([...await multi.slots.fetch(api, 1, 2)], [...B.multiIn(sim.state.mem, 2)]);
});

test('SY35 Store: reads first, changes one place, checks; writes nothing when the read fails; says when it is protected', async () => {
  const a = rig(), before = Uint8Array.from(a.sim.state.mem);
  const d = initVoice(); voice.nameField.set(d, 'Stored');
  await storeAt(a.api, 'voice', 11, d);
  const want = Uint8Array.from(before); want.set(B.checked(d), 11 * 428);
  assert.deepEqual([...a.sim.state.mem], [...want]);
  assert.equal(a.names[0][3], 'Stored');
  await storeAt(a.api, 'multi', 15, initMulti());
  assert.deepEqual([...B.multiIn(a.sim.state.mem, 15)], [...initMulti()]);
  const off = rig((s) => { s.exclusive = false; });
  await assert.rejects(storeAt(off.api, 'voice', 0, d));
  assert.equal(off.sent.length, 0);
  await assert.rejects(storeAt(rig((s) => { s.protect = true; }).api, 'voice', 0, d), /MEM\.PROTECT/);
  await assert.rejects(readMemory(off.api));
});

test('SY35 dump: the edited voice and the memory; a preset voice, which the SY35 sends empty, is left out', () => {
  const [one, all] = def.fullDump, { sim } = rig();
  assert.equal(def.requests.some((r) => r.label === one.request) && def.requests.some((r) => r.label === all.request), true);
  assert.ok(one.accept(Uint8Array.from(B.voiceMessage(initVoice()))));
  assert.ok(all.accept(Uint8Array.from(B.memoryMessage(sim.state.mem))));
  assert.ok(one.entry && all.entry);
});

test('SY35 translators: its own sounds come back byte for byte, other ones make a voice the SY35 has texts for', () => {
  for (let i = 0; i < 64; i++) {
    const d = _test.presetVoice(i), c = voice.toCommon(d);
    assert.deepEqual([...voice.fromCommon(c, initVoice()).data].slice(10, 0x1aa), [...d].slice(10, 0x1aa), presetVoices()[i]);
    delete c.extra;
    const { data } = voice.fromCommon(c, initVoice());
    for (const p of VOICE.filter((x) => x.options && !x.readOnly)) assert.ok(p.options.some(([v]) => v === readParam(data, p)), `${presetVoices()[i]} ${p.section} ${p.label} ${readParam(data, p)}`);
  }
  const m = _test.presetMulti(1), c = multi.toCommon(m);
  assert.equal(c.parts.length, 8);
  assert.deepEqual([...multi.fromCommon(c, initMulti()).data], [...m]);
  delete c.extra;
  const { data } = multi.fromCommon(c, initMulti());
  for (const label of ['Receive Channel', 'Volume', 'Detune', 'Note Shift', 'Low Note', 'High Note']) {
    const p = find(MULTI, label, { part: 0 });
    assert.equal(readParam(data, p), readParam(m, p), label);
  }
});
