// Polyend Synth: the patch as the page shows it, controllers both ways, .patch files, the card page's work on a card in memory and in a
// pretend folder, the translator. The unit's own program: polyend-synth-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { canScan } from '../js/devices/generic/objects.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import * as X from '../js/devices/defs/polyend-synth-protocol.js';
import * as S from '../js/devices/defs/polyend-synth-sound.js';
import * as C from '../js/devices/defs/polyend-card.js';
import def, { allControllers, receive, _parts } from '../js/devices/defs/polyend-synth.js';

const [patch, live] = def.objects, same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const par = (k) => S.PARAMS.find((p) => p.key === k), now = (d, p) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) }), shown = (d) => S.PARAMS.map((p) => [p, now(d, p)]).filter(([, q]) => !q.hidden);
const at = (d, name, group) => X.engineOf(d).specs.find((s) => s.name === name && (!group || s.group === group)).index;
class Editor extends Emitter { constructor() { super(); this.objectData = {}; } setObjectData(k, d) { this.objectData[k] = d; } setBusy() {} }

test('ten engines: only the settings of the one chosen, each with a text that can be typed', () => {
  assert.equal(X.ENGINES.length, 10); assert.equal(new Set(S.PARAMS.map((p) => p.key)).size, S.PARAMS.length);
  for (const e of X.ENGINES) {
    const d = X.initPatch(e.id), list = shown(d).filter(([p]) => p.spec); assert.equal(list.length, e.specs.filter((s) => s.name).length, e.name);
    for (const [p, q] of shown(d)) {
      const v = readParam(d, p), y = Uint8Array.from(d); writeShown(y, p, v, {}); assert.ok(same(d, y), `${p.key} written back`);
      const t = formatParam(q, v); assert.ok(t !== '' && !/undefined|NaN/.test(t), `${p.key}: ${t}`);
      if (q.options) assert.ok(q.options.some((o) => o[0] === v), p.key); else assert.equal(formatParam(q, parseParam(q, t)), t, `${p.key}: ${t}`);
    }
    const names = list.map(([p, q]) => `${p.group}/${q.label}`); assert.equal(new Set(names).size, names.length, `${e.name}: no two controls of a card share a label`);
  }
});

test('another engine starts from its own values and keeps the name; Sync turns a frequency into a ratio', () => {
  const d = X.setName(X.initPatch(4), 'Mine'); par('engine').set(d, 9); assert.equal(X.engineOf(d).name, 'DWA'); assert.equal(X.nameOf(d), 'Mine'); assert.ok(same(d, X.setName(X.initPatch(9), 'Mine')));
  const v = X.initPatch(4), p = par('vap27'); assert.equal(now(v, p).label, 'Frequency'); assert.equal(formatParam(now(v, p), readParam(v, p)), '10.0 Hz');
  par('vap30').set(v, 1); assert.equal(now(v, p).label, 'Ratio'); assert.equal(now(v, p).options.length, 16); assert.equal(X.valueOf(v, 27), 10); par('vap30').set(v, 0); assert.equal(X.valueOf(v, 27), 10); assert.equal(now(v, p).options, undefined);
});

test('exact values: the text of a loaded value stays until the knob moves', () => {
  const d = X.initPatch(4), i = at(d, 'Cutoff'), p = par(`vap${i}`); X.setValue(d, i, 1234.5); const v = readParam(d, p); assert.equal(formatParam(now(d, p), v), '1.23 kHz');
  p.set(d, v); assert.equal(X.valueOf(d, i), 1234.5); p.set(d, v + 1); assert.notEqual(X.valueOf(d, i), 1234.5);
  assert.equal(parseParam(now(d, p), 'off'), X.POSITIONS); assert.equal(formatParam(now(d, p), X.POSITIONS), 'Off');
});

test('controllers: the unit\'s curve out, a line in, and only what the engine has', () => {
  const d = X.initPatch(4), i = at(d, 'Cutoff'), p = par(`vap${i}`); p.set(d, 0); assert.deepEqual(patch.sendParam(p, 0, d, { channel: 3 }), [0xb3, 74, 0]); p.set(d, X.POSITIONS); assert.deepEqual(patch.sendParam(p, 0, d, {}), [0xb0, 74, 127]);
  p.set(d, 6400); assert.equal(patch.sendParam(p, 0, d, {})[2], 64); assert.equal(Math.round(X.valueOf(receive([0xb0, 74, 64], d), i)), Math.round(20 + (19980 * 64) / 127));
  assert.equal(patch.sendParam(par('vap27'), 0, d, {}), null); assert.equal(patch.sendParam(par('engine'), 1, d, {}), null); assert.equal(receive([0xb0, 3, 1], d), null); assert.equal(receive([0x90, 74, 1], d), null);
  for (const e of X.ENGINES) { const l = allControllers(X.initPatch(e.id), {}).map((m) => m[1]); assert.equal(new Set(l).size, l.length, e.name); assert.ok(l.length > 15 && !l.some((c) => c >= 102 && c <= 107), e.name); }
  assert.equal(patch.sendAll.memory, false); assert.deepEqual(live.sendAll.build(new Uint8Array([0, 1, 2, 3, 4, 127]), { channel: 1 }).at(-1), [0xb1, 107, 127]); assert.deepEqual([...live.receive([0xb0, 103, 9], new Uint8Array(6))], [0, 9, 0, 0, 0, 0]);
});

test('files: written, read back the same, and refused when the unit would refuse them', () => {
  for (const e of X.ENGINES) {
    const d = X.setName(X.initPatch(e.id), 'A'); X.setMacroEntries(d, 2, [[3, -1.5], [0, 0.25]]); X.setMacroName(d, 2, 'Wobble'); X.setBipolar(d, 2, true); if (e.samples) X.setSamplePath(d, 0, `${e.name}/${'long '.repeat(40)}.wav`);
    const b = X.writePatch(d), r = X.readPatch(b, 'A'); assert.ok(same(d, r), e.name); assert.ok(same(X.writePatch(r), b)); assert.equal(X.readPatch(b.slice(0, -6)), null, 'cut short');
  }
  assert.equal(X.readPatch(new Uint8Array(0)), null); assert.equal(X.readPatch(new Uint8Array([1, 2, 3, 4])), null); assert.equal(X.readPatch(new TextEncoder().encode('RIFF....WAVE')), null);
  const old = X.writePatch(X.initPatch(10)); old[1] = 7; assert.equal(X.engineOf(X.readPatch(old)).name, 'DIRT', 'the number that DIRT had before 2.0.1');
  const d = X.initPatch(1); X.setValue(d, 9, 5); assert.equal(X.valueOf(X.readPatch(X.writePatch(d)), 9), 400, 'out of range: the start value');
  const l = def.files[0].patches(X.writePatch(X.initPatch(2)), { name: 'x/My sound.patch' }); assert.equal(l[0].name, 'My sound'); assert.equal(def.readFile('a.patch', new Uint8Array(5)), null);
});

test('macros: targets of the engine shown, an amount for each', () => {
  const d = X.initPatch(2), t = par('m0t3'), a = par('m0a3'); assert.equal(now(d, t).options.length, 1 + 25); assert.equal(now(d, a).hidden, true); assert.equal(t.get(d), X.NO_TARGET);
  t.set(d, 7); assert.equal(now(d, a).hidden, false); assert.equal(a.get(d), 50); a.set(d, -200); assert.deepEqual(X.macroEntries(d, 0).at(-1), [7, -2]); t.set(d, X.NO_TARGET); assert.equal(a.get(d), 0);
  assert.ok(!par('m6bipolar') && !par('m7bipolar')); assert.equal(patch.nameField.length, 7); assert.equal(X.macroName(patch.nameField[1].set(d, 'Bite'), 0), 'Bite');
});

test('the card: patches by engine, a save asked, read back and put back', async () => {
  const g = new Editor(), card = _parts.demoCard(); C.setCard(g, card); const k = card.items.find((x) => x.name === 'Wide'); assert.equal(k.folder, 'FAT');
  const d = await C.openItem(g, k, _parts.cardOpts); assert.equal(X.nameOf(d), 'Wide'); const before = Uint8Array.from(card.files['FAT/Wide']); par('fat0').set(d, 100);
  const say = (name, yes = true) => ({ form: async () => ({ name }), confirm: async () => yes });
  assert.equal(await C.saveItem(g, d, _parts.cardOpts, say('wide', false)), null); assert.ok(same(card.files['FAT/Wide'], before));
  assert.equal((await C.saveItem(g, d, _parts.cardOpts, say('wide'))).name, 'Wide'); assert.ok(same(card.files['FAT/Wide'], X.writePatch(d))); await C.putBack(g); assert.ok(same(card.files['FAT/Wide'], before));
  await C.saveItem(g, d, _parts.cardOpts, say('New: one?')); assert.ok(card.files['FAT/New one']); assert.equal(X.nameOf(g.objectData.patch), 'New one');
  card.write = async () => {}; await assert.rejects(C.saveItem(g, d, _parts.cardOpts, say('Wide')), /not the one written/); await assert.rejects(C.saveItem(new Editor(), d, _parts.cardOpts, say('x')), /Open the card/);
});

test('a card in a folder: names whatever their capitals, samples from subfolders', async () => {
  const file = (bytes) => ({ kind: 'file', bytes, getFile: async function () { return { arrayBuffer: async () => Uint8Array.from(this.bytes).buffer }; }, createWritable: async function () { const f = this; return { write: async (b) => { f.bytes = Uint8Array.from(b); }, close: async () => {} }; } });
  const dir = (name, all = {}) => ({ kind: 'directory', name, all, async* entries() { yield* Object.entries(all); }, getDirectoryHandle: async (n) => (all[n] ??= dir(n)), getFileHandle: async (n) => (all[n] ??= file([])) });
  const bytes = X.writePatch(X.initPatch(2)), root = dir('SYNTH', { patches: dir('patches', { fat: dir('fat', { 'a.patch': file(bytes), '._a.patch': file([1]) }), VAP: dir('VAP') }), Samples: dir('Samples', { WAVS: dir('WAVS', { Mine: dir('Mine', { 'x.WAV': file([1]) }), 'b.wav': file([1]) }) }) });
  const c = await C.openFolder(root, _parts.cardOpts); assert.deepEqual(c.items.map((k) => `${k.folder}/${k.name}`), ['fat/a']); assert.deepEqual(c.waves, ['WAVS/Mine/x.WAV', 'WAVS/b.wav']);
  const g = new Editor(); C.setCard(g, c); await C.saveItem(g, X.initPatch(2), _parts.cardOpts, { form: async () => ({ name: 'b' }) }); assert.ok(same(root.all.patches.all.fat.all['b.patch'].bytes, bytes)); assert.ok(!root.all.patches.all.FAT);
  await assert.rejects(C.openFolder(dir('x'), _parts.cardOpts), /No Patches folder/);
  S.setWaves(c.waves); const d = X.initPatch(3); assert.deepEqual(now(d, par('sample0')).options.map((o) => o[1]), ['None', 'WAVS/BasicDigital.wav', 'WAVS/Mine/x.WAV', 'WAVS/b.wav']);
  assert.equal(par('sample0').get(d), 3); par('sample0').set(d, 2); assert.equal(X.samplePath(d, 0), 'WAVS/b.wav'); par('sample0').set(d, 0); assert.equal(X.samplePath(d, 0), ''); assert.equal(now(X.initPatch(4), par('sample0')).hidden, true); S.setWaves([]);
});

test('the shared model: its own sounds exactly, others as two oscillators or supersaws', () => {
  for (const e of X.ENGINES) {
    const d = X.setName(X.initPatch(e.id), 'Same'), c = patch.toCommon(d); assert.ok(c.osc.length && c.osc.every((o) => o.wave && Number.isFinite(o.level ?? 0)), e.name); assert.ok(!JSON.stringify(c).includes('null'), e.name);
    assert.ok(same(patch.fromCommon(c, X.initPatch(4)).data, d), e.name);
  }
  const { data: d, report } = patch.fromCommon({ model: 1, kind: 'patch', name: 'Lead', osc: [{ wave: 'saw', level: 1 }, { wave: 'pulse', coarse: 7, fine: 5, level: 0.5, pulseWidth: 0.25 }], filter: { type: 'hpf', slope: 24, cutoff: 0.5, resonance: 0.4, envDepth: 0.5 }, amp: { env: { attack: 0.5 } }, lfo: [{ wave: 'square', rate: 0.5, depth: 0.4, target: 'pitch' }] }, X.initPatch(4));
  assert.equal(X.nameOf(d), 'Lead'); assert.equal(X.valueOf(d, at(d, 'Tune 2')), 7); assert.equal(X.valueOf(d, at(d, 'Mix')), -0.5); const c = patch.toCommon(d); assert.equal(c.filter.type, 'hpf'); assert.ok(Math.abs(c.filter.cutoff - 0.5) < 0.001); assert.ok(Math.abs(c.amp.env.attack - 0.5) < 0.001); assert.equal(c.osc[1].wave, 'pulse'); assert.ok(report.mapped.includes('LFO 1'));
  assert.equal(X.engineOf(patch.fromCommon({ osc: [{ wave: 'supersaw' }] }, X.initPatch(4)).data).name, 'FAT');
});

test('program changes choose from the scene\'s list; nothing reads them', () => {
  assert.equal(canScan(patch.slots), false); assert.deepEqual(patch.slots.recall(0, 7, { channel: 2 }), [[0xc2, 7]]); assert.equal(patch.slots.store, undefined);
  const u = def.simulate(); u.handle([0xb0, 74, 0]); assert.equal(X.valueOf(u.state.patch, at(u.state.patch, 'Cutoff')), 20); u.handle([0xb0, 104, 5]); assert.equal(u.state.macros[2], 5); u.handle([0xc0, 3]); assert.equal(u.state.program, 3);
});

test('the device tests: heard, a knob that arrives, and what to set when nothing does', async () => {
  const { selfTests, TEST_TIMES } = await import('../js/devices/defs/polyend-synth.js'); Object.assign(TEST_TIMES, { note: 0, gap: 0, knob: 20, step: 1 });
  const { planTests } = await import('../js/devices/generic/selftest.js');
  assert.deepEqual(planTests({ def, can: () => true, ctx: {} }).map((x) => [x.key, x.writes]), [['def:note', false], ['def:knob', false], ['def:macro', true]]);
  const run = (key, { yes = true, input = null } = {}) => { const sent = [], transport = new Emitter(), t = { ctx: { channel: 2 }, g: { transport }, api: { send: async (m) => { sent.push(m); } }, ask: async () => yes, stop: () => false };
    const p = selfTests.find((x) => x.key === key).run(t); if (input) transport.emit('midi', input); return p.then((r) => ({ ...r, sent })); };
  const heard = await run('note'); assert.equal(heard.status, 'pass'); assert.equal(heard.sent.filter((m) => m[0] === 0x92).length, 3); assert.equal(heard.sent.filter((m) => m[0] === 0x82).length, 3);
  const silent = await run('note', { yes: false }); assert.equal(silent.status, 'fail'); assert.match(silent.detail, /USB channel/);
  assert.equal((await run('knob', { input: [0xb2, 74, 9] })).status, 'pass'); assert.match((await run('knob', { input: [0xb0, 74, 9] })).detail, /channel 1, not on 3/); assert.equal((await run('knob')).status, 'none');
  const macro = await run('macro'); assert.equal(macro.status, 'pass'); assert.ok(macro.sent.slice(1, -1).every((m) => m[0] === 0xb2 && m[1] === 102)); assert.deepEqual(macro.sent.at(-1), [0x82, 60, 0]);
  assert.match(def.unitSetup[0].more, /Jack Channel 1, 2 and 3/);
});
