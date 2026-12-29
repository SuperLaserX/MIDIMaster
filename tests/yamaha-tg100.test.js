// Yamaha TG100: the editor against its simulator. The unit's own operating system: tests/yamaha-tg100-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/yamaha-tg100.js';
import * as T from '../js/devices/defs/yamaha-tg100-common.js';
import { formatParam } from '../js/core/model/memmap.js';
import { tg100Checks, obj, same, KEYS } from './helpers/yamaha-tg100.js';

const begin = () => { const sim = def.simulate(); return { sim, k: tg100Checks({ send: (b) => sim.handle(Uint8Array.from(b)) ?? [] }) }; };
const part = (label, p) => T.PARAMS.find((x) => x.part === p && x.label === label);

test('TG100: start values, live changes, Send all, complete dump in every mode', async () => {
  const { k } = begin();
  await k.start();
  for (const mode of [0, 1, 2]) {
    await k.mode(mode);
    for (const key of ['system', 'parts', 'drums', 'voice']) { await k.live(key); await k.sendAll(key); await k.file(key); }
    const { msgs } = k.dump();
    await k.restore(msgs, mode);
  }
});

test('TG100: messages', () => {
  const d = T.partsInit(), gm = { data: { system: T.systemInit(), parts: d } }, dv = { data: { system: T.systemInit().fill(1, 7, 8), parts: d } };
  assert.deepEqual(T.request({}, 0, 10), [0xf0, 0x43, 0x20, 0x7a, 0x4c, 0x4d, 0x20, 0x20, 0x30, 0x30, 0x36, 0x38, 0x52, 0x51, 0x30, 0, 0, 0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 70, 0xf7]);
  assert.deepEqual(T.sendPart(part('Volume', 9), 100, d, gm).slice(3, 8), [0x27, 0x30, 0, 0x17, 100]); // part 10 is the first block
  assert.deepEqual(T.sendPart(part('Voice', 3), 5, d.with(3 * 24 + 1, 5), gm).slice(6, 9), [0x70, 0x38, 5]);
  assert.deepEqual(T.sendPart(part('Voice', 3), 5, d.with(3 * 24 + 1, 5), dv), [[0xc3, 5]]);
  dv.data.system[5] = 0; // Receive Program Change off: on for the program change
  assert.deepEqual(T.sendPart(part('Voice', 3), 5, d.with(3 * 24 + 1, 5), dv).map((m) => m.slice(0, 2)), [[0xf0, 0x43], [0xc3, 5], [0xf0, 0x43]]);
  assert.equal(part('Bank', 3).dynamic(d, dv).readOnly, true);
  for (let b = 0; b < 16; b++) assert.equal(T.blockOf(T.partOf(b)), b);
  const bad = T.message({}, 0x17, [9]); bad[8] ^= 1;
  assert.equal(T.applyMessages('parts', [bad], d).count, 0, 'a wrong checksum is not taken');
  for (const at of [0x1986 + 0x800, -1, 0x1fff]) assert.ok(def.neverSend(T.message({}, at, [0])), `${at}`);
  assert.equal(def.neverSend(T.message({}, 0, [8])), null);
  // a whole send leaves out the Device Number and Exclusive, and gives the mode and the reverb type their own messages
  const out = T.forUnit(T.settingsMessages(T.systemInit(), {}), gm).map((m) => T.parse(m));
  assert.deepEqual(out.map((m) => [m.at, m.data.length]), [[7, 1], [0, 3], [5, 2], [8, 2], [10, 1], [11, 5]]);
  assert.equal(def.gapAfter(T.message({}, 10, [2])), 120);
  assert.ok(def.gapAfter(T.message({}, 7, [2])) > 0);
  assert.equal(def.gapAfter(T.message({}, 8, [2])), 0);
});

test('TG100: texts', () => {
  const d = T.partsInit(), sys = (label) => T.SYSTEM.find((p) => p.label === label), of = (label, p = 0) => { const x = part(label, p); return { ...x, ...(x.dynamic?.(d, {}) ?? {}) }; };
  assert.equal(of('Voice').options[0][1], '001 GrandPno');
  assert.equal(of('Drum Kit', 9).options.find(([v]) => v === 25)[1], '026 Analog');
  assert.equal(formatParam(sys('Master Tune'), 0x1c), '-100 cents');
  assert.equal(formatParam(sys('Reverb Level'), 0x18), '-40 dB');
  assert.equal(formatParam(of('Note Limit Low'), 60), 'C3');
  assert.equal(T.presetPlace(0)[0], 0);
  assert.ok(T.PRESETS.every((n, i) => n.trim() && (T.presetPlace(i) || i > 127)));
  const s = T.systemInit();
  sys('Reverb Type').set(s, 6);
  assert.deepEqual([...s.slice(10, 13)], [6, 40, 65]);
});

test('TG100: the Voice page and its list', async () => {
  const { k, sim } = begin(), v = obj('voice'), { api } = k;
  await k.load('system'); await k.load('parts');
  const d = await v.slots.fetch(api, 0, 5);
  assert.equal(_test.unit.voice, 5);
  same('voice', d, sim.mem.voices[5]);
  assert.equal(await v.slots.fetchName(api, 0, 6), T.PRESETS[6].trimEnd());
  const p = await v.slots.fetch(api, 1, 150);
  assert.equal(T.nameOf(p), T.PRESETS[150].trimEnd());
  same('voice', sim.mem.voices[5], p, 'copied to the internal voice');
  await assert.rejects(v.slots.fetch({ ...api, ctx: k.ctx(), confirm: async () => false }, 1, 1), { cancelled: true });
  k.all(v.slots.recall(1, 40, k.ctx()));
  assert.deepEqual([...sim.mem.parts.slice(0, 2)], [0, 40]);
  k.all(v.slots.store(0, 9, k.ctx(), T.setName(d, 'Mine')));
  assert.equal(T.nameOf(sim.mem.voices[9]), 'Mine');
  await k.mode(1);
  assert.deepEqual(v.slots.recall(0, 1, k.ctx()), []);
  _test.unit.voice = 0;
});

test('TG100: Head Library', () => {
  const { k } = begin();
  for (const key of ['parts', 'voice', 'drums']) {
    const o = obj(key), d = k.randomData(key), c = o.toCommon(d, { data: { parts: T.partsInit() } });
    assert.deepEqual(o.fromCommon(c, o.init()).data, d, key);
    delete c.extra;
    const r = o.fromCommon(structuredClone(c), o.init());
    assert.ok(r.report.mapped.length, key);
    // what the common model holds comes back
    const again = o.toCommon(r.data, { data: { parts: T.partsInit() } });
    if (key === 'voice') { assert.deepEqual(again.osc.map((x) => [x.coarse, x.fine]), c.osc.map((x) => [x.coarse, x.fine])); assert.equal(r.data[1], d[1]); assert.equal(again.name, c.name); }
    if (key === 'drums') assert.deepEqual(again.notes.map((n) => [n.level, n.pan, n.sends]), c.notes.map((n) => [n.level, n.pan, n.sends]));
    if (key === 'parts') assert.deepEqual(again.parts.map((x) => [x.level, x.transpose, x.fine, x.low, x.high, x.sends.reverb]), c.parts.map((x) => [x.level, x.transpose, x.fine, x.low, x.high, x.sends.reverb]));
  }
  const kit = { parts: [{ level: 1, rhythm: true, channel: 9 }, { level: 0.5, pan: -1, transpose: 30, fine: 10, channel: 3 }] };
  const { data: x, report } = obj('parts').fromCommon(kit, T.partsInit());
  assert.equal(x[9 * 24 + 7], 127);
  assert.deepEqual([...x.slice(2, 10)], [3, 1, 8, 10, 88, 64, 8, 9]);
  assert.ok(report.approximated.length);
  const syn = obj('voice').fromCommon({ name: 'Bright', osc: [{ wave: 'saw' }, { wave: 'square', coarse: -12, level: 0.5 }, { wave: 'saw' }], filter: { cutoff: 0.4 } }, T.voiceInit());
  assert.equal(syn.data[0], 1);
  assert.equal(syn.data[0x0d], 52);
  assert.ok(syn.report.dropped.some((s) => s.startsWith('Filter')));
  assert.equal(T.nameOf(syn.data), 'Bright');
});

test('TG100: the drum page follows the kit of part 10', () => {
  const kit = obj('drums').kit, parts = T.partsInit(), at = 9 * 24 + 1, map = () => kit.maps(null, { data: { parts } })[0];
  assert.equal(map().kit.notes.find((n) => n.note === 38).label, 'Acoustic Snare');
  parts[at] = 60;
  assert.ok(map().warning);
  assert.equal(map().kit.notes.length, 0);
  assert.equal(kit.param(0, 1, 27).offset, 1);
  assert.equal(kit.param(0, 1, 109), null);
  assert.equal(KEYS.length, def.objects.length);
});

test('TG100: drum notes have the names of the reference manual', () => {
  const name = (pgm, n) => T.kitNotes(pgm).find(([x]) => x === n)?.[1];
  assert.deepEqual([[0, 36], [16, 36], [25, 75], [40, 39], [48, 53], [125, 82], [126, 98], [127, 75], [126, 56]].map(([k, n]) => name(k, n)), ['Bass Drum 1', 'MONDO kick', 'Analog Claves', 'Brush Slap', 'Timpani F', 'Triangle open', 'Electric Snare', 'Claves', T.noteText(56)]);
  for (const k of [0, 8, 16, 24, 25, 32, 40, 48, 125, 127]) assert.ok(T.kitNotes(k).every(([n, l]) => l && l !== T.noteText(n)), `kit ${k}`);
});
