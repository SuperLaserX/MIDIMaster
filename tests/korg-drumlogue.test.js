// Korg drumlogue (korg-drumlogue*.js): control changes in both channel modes, programs, translators, and its drive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { simulate, _test as T } from '../js/devices/defs/korg-drumlogue.js';
import * as D from '../js/devices/defs/korg-drumlogue-data.js';
import * as F from '../js/devices/defs/korg-drumlogue-drive.js';
import { demoFiles } from '../js/devices/defs/korg-drumlogue-demo.js';
import { makeUnit2, PLATFORMS } from '../js/devices/defs/korg-logue-units2.js';
import { noteOf } from '../js/devices/defs/korg-drumlogue-pads.js';
import { writeWav, parseWav } from '../js/core/wav.js';

const { sound } = T, P = PLATFORMS.drumlogue, rnd = (seed) => (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const modes = [D.ONE, D.EACH], vary = (mode, r) => { const d = D.initSound(); d[D.AT.mode] = mode; for (const p of D.SENT) d[p.offset] = p.options ? r(p.options.length) : r(128); return d; };

test('66 control changes on one channel, 179 with a channel for each part', () => {
  const one = D.SENT.filter((p) => p.one !== null), each = D.SENT.filter((p) => p.each !== null); assert.equal(new Set(one.map((p) => p.one)).size, 66); assert.equal(one.length, 66); assert.equal(new Set(each.map((p) => `${p.part}.${p.each}`)).size, 179); assert.equal(each.length, D.SENT.length);
  for (const p of D.SENT) for (const cc of [p.one, p.each]) assert.ok(cc === null || (cc > 0 && cc < 120), p.key); // never a channel mode message
});
test('a whole sound arrives in both modes, on every channel, and comes back from the knobs', () => {
  for (const mode of modes) for (const channel of [0, 5, 9, 15]) {
    const d = vary(mode, rnd(3 + channel)), sim = simulate({ channel, mode }), back = D.initSound(); back[D.AT.mode] = mode; let x = back;
    for (const m of sound.sendAll.build(d, { channel })) { sim.handle(m); x = sound.receive(m, x, { channel }) ?? x; }
    for (const p of D.SENT) { const there = (mode === D.EACH ? p.each : p.one) !== null; assert.equal(sim.state.sound[p.offset], there ? d[p.offset] : D.initSound()[p.offset], p.key); assert.equal(x[p.offset], there ? d[p.offset] : back[p.offset], p.key); }
  }
});
test('lists: every entry goes and comes back; a level has two parts with a channel for each', () => {
  for (const p of D.SENT.filter((q) => q.options)) for (const [v] of p.options) assert.equal(D.fromCC(p, D.toCC(p, v)), v, p.key);
  const d = D.initSound(), p = D.BY_KEY.get('sd_level'); d[p.offset] = 90; assert.deepEqual(D.messagesFor(p, d, 15), [[0xbf, 29, 90]]); d[D.AT.mode] = D.EACH; assert.deepEqual(D.messagesFor(p, d, 15), [[0xb0, 7, 90], [0xb0, 39, 90]]);
  for (const q of D.PARAMS.filter((y) => y.local)) assert.deepEqual(sound.sendParam(q, 1, d, {}), []);
});
test('settings that the unit does not take are hidden', () => {
  const d = D.initSound(), p = D.BY_KEY.get('bd_sweep'); assert.equal(p.dynamic(d, {}).hidden, true); d[D.AT.mode] = D.EACH; assert.ok(!p.dynamic(d, {}).hidden);
});
test('programs by program change, the pads, and no SysEx but the identity question', () => {
  const sim = simulate({ channel: 2 }), [m] = sound.slots.recall(7, 15, { channel: 2 }); assert.deepEqual(m, [0xc2, 127]); sim.handle(m); assert.equal(sim.state.program, 127); assert.equal(D.programLabel(127), 'H16'); assert.ok(!sound.slots.store && !sound.slots.fetch);
  for (const mode of modes) { const d = D.initSound(); d[D.AT.mode] = mode; const s = simulate({ channel: 9, mode }); D.PARTS.forEach((_p, n) => { const [c, note] = noteOf(d, 9, n); s.handle([0x90 | c, note, 99]); }); assert.deepEqual(s.state.notes.map((x) => x[0]), D.PARTS.map((_p, n) => n)); }
  assert.equal(def.skipOnSend([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), null); for (const x of [[0xf0, 0x42, 0x30, 0, 1, 0x60, 0x10, 0xf7], [0xf0, 0x7e, 0, 6, 2, 0xf7], [0xf0, 0x42, 0x50, 0, 1, 0xf7]]) assert.equal(typeof def.skipOnSend(x), 'string');
});
test('the Head Library: whole between drumlogues, levels from another drum kit', () => {
  const d = vary(D.EACH, rnd(8)); for (const p of D.PARAMS) if (p.local && p.key !== 'mode') d[p.offset] = 0; assert.deepEqual(sound.fromCommon(JSON.parse(JSON.stringify(sound.toCommon(d)))).data, d);
  const r = sound.fromCommon({ kind: 'rhythm', notes: [{ note: 60, name: 'x', level: 0.25 }, { note: 1, name: 'Kick', level: 1 }, { note: 2, name: 'Snare', level: 0.5 }] }).data; assert.deepEqual(['bd', 'sd', 'sp1'].map((k) => r[D.AT[`${k}_level`]]), [127, 64, 32]);
});

const disk = async () => { const dr = F.memoryDrive(demoFiles()); return [dr, await F.scan(dr)]; }, yes = (over = {}) => { const kept = [], asked = []; return { kept, asked, how: { keep: async (n, b) => kept.push([n, b.length]), ask: async (t) => { asked.push(t); return true; }, ...over } }; };
const unit = (name, m = 5) => makeUnit2(P, m, name, [['Tone', 0, 100, 1, 50]]), copy = (dr) => Object.fromEntries(Object.entries(dr.files).map(([k, v]) => [k, Uint8Array.from(v)]));
test('the drive: units and samples by name; a chosen unit names the settings', async () => {
  const [, seen] = await disk(); assert.deepEqual(Object.values(seen.units).map((l) => l.length), [1, 1, 1, 1]); assert.ok(Object.values(seen.units).flat().every((u) => !u.why)); assert.deepEqual(seen.samples.map((s) => [s.n, s.name, s.why]), [[1, 'Demo_Tick', null], [2, 'Demo_Tock', null]]);
  const ctx = { settings: { drumlogueUnits: F.namesOf(seen) } }, d = D.initSound(), p = D.BY_KEY.get('synth_p1'); assert.deepEqual(p.dynamic(d, ctx), {}); d[D.AT.synth_unit] = 1; assert.equal(p.dynamic(d, ctx).label, 'Tone'); assert.match(p.dynamic(d, ctx).help, /0% to 100%/); assert.deepEqual(D.BY_KEY.get('synth_unit').dynamic(d, ctx).options.map((o) => o[1]), ['Not named here', 'Demo Pluck']);
  d[D.AT.mode] = D.EACH; assert.equal(D.BY_KEY.get('synth_p5').dynamic(d, ctx).hidden, true); // this unit has five settings
});
test('a unit replaces another: old file kept, question, read back, Put back', async () => {
  const [dr, seen] = await disk(), was = copy(dr), y = yes(), u = unit('New One'); const file = await F.addUnit(dr, 'synth', u, seen.units.synth[0], y.how);
  assert.equal(file, '01_New_One.drmlgunit'); assert.deepEqual(dr.files[`Units/Synths/${file}`], u); assert.ok(!dr.files['Units/Synths/01_Demo_Pluck.drmlgunit']); assert.deepEqual(y.kept.map((k) => k[0]), ['01_Demo_Pluck.drmlgunit']); assert.match(y.asked[0], /replaces Demo Pluck .*New One/);
  assert.ok(await F.putBack(dr)); assert.deepEqual(copy(dr), was); assert.equal(await F.putBack(dr), false);
  assert.equal(await F.addUnit(dr, 'synth', u, seen.units.synth[0], yes({ ask: async () => false }).how), null); assert.deepEqual(copy(dr), was, 'no: nothing changes');
  await assert.rejects(F.addUnit(dr, 'delay', u, null, y.how), /a synth, not a delay/); await assert.rejects(F.addUnit(dr, 'synth', u.slice(0, 900), null, y.how), /damaged/); assert.deepEqual(copy(dr), was, 'refused: nothing changes');
  await F.addUnit(dr, 'synth', u, null, y.how); await F.addUnit(dr, 'synth', u, null, y.how); assert.equal((await F.scan(dr)).units.synth.length, 3, 'the same name twice: two files');
});
test('a unit is removed only after a question, and comes back', async () => {
  const [dr, seen] = await disk(), was = copy(dr), y = yes(), one = seen.units.reverb[0]; assert.equal(await F.removeUnit(dr, 'reverb', one, yes({ ask: async () => false }).how), false); assert.deepEqual(copy(dr), was);
  assert.equal(await F.removeUnit(dr, 'reverb', one, y.how), true); assert.equal(y.kept.length, 1); assert.equal((await F.scan(dr)).units.reverb.length, 0); await F.putBack(dr); assert.deepEqual(copy(dr), was);
});
test('a write that goes wrong puts the old files back', async () => {
  const [dr, seen] = await disk(), was = copy(dr), write = dr.write; let bad = 1; dr.write = async (p, b) => { const x = Uint8Array.from(b); if (bad) { bad = 0; x[9] ^= 1; } await write(p, x); };
  await assert.rejects(F.addUnit(dr, 'synth', unit('Broken'), seen.units.synth[0], yes().how), /not what was written. The drive is as it was/); assert.deepEqual(copy(dr), was);
});
test('samples: number and name by its rule, converted when it must be', async () => {
  for (const [f, n] of [['001_a.wav', 1], ['128_Kick #1.WAV', 128], ['000_a.wav', null], ['129_a.wav', null], ['12_a.wav', null], ['001a.wav', null], ['001_\u00e4.wav', null], ['001_a.aif', null]]) assert.equal(F.numberOf(f), n, f);
  assert.equal(F.sampleFile(7, 'B\u00e4\u00df: "1"/x'), '007_Ba 1x.wav'); assert.equal(F.numberOf(F.sampleFile(3, '???')), 3);
  const [dr] = await disk(), was = copy(dr), y = yes(), wav = new Uint8Array(writeWav([Int16Array.from([1, 2, 3])], 44100)); assert.equal(await F.addSample(dr, 2, 'Clave', wav, y.how), '002_Clave.wav'); assert.deepEqual(y.kept.map((k) => k[0]), ['002_Demo_Tock.wav']); assert.deepEqual(dr.files['Samples/002_Clave.wav'], wav); assert.equal((await F.scan(dr)).samples.length, 2);
  await F.putBack(dr); assert.deepEqual(copy(dr), was); await F.addSample(dr, 50, 'New', wav, yes({ ask: async () => assert.fail('nothing to replace') }).how); await assert.rejects(F.addSample(dr, 129, 'x', wav, y.how)); await assert.rejects(F.addSample(dr, 5, 'x', new Uint8Array(64), y.how), /WAV or AIFF/);
  const eight = Uint8Array.from([...'RIFF'].map((c) => c.charCodeAt(0)).concat([40, 0, 0, 0], [...'WAVEfmt '].map((c) => c.charCodeAt(0)), [16, 0, 0, 0, 1, 0, 1, 0, 0x44, 0xac, 0, 0, 0x44, 0xac, 0, 0, 1, 0, 8, 0], [...'data'].map((c) => c.charCodeAt(0)), [4, 0, 0, 0, 128, 255, 0, 128])), out = F.sampleWav(eight); assert.equal(out[34], 16); assert.equal(parseWav(out.buffer).frames, 4);
});
