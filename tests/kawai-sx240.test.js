// Kawai SX-240 with the replacement OS (js/devices/defs/kawai-sx240.js): the patch's bytes, the name, messages, controllers
// for the two sounds, the panel's dump, the demo unit and the translator. tests/kawai-sx240-emu.test.js checks the same
// against the unit's own programs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as S from '../js/devices/defs/kawai-sx240.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const [up, low] = def.objects, ctx = { channel: 3 };
const P = (k) => S.PARAMS.find((p) => p.key === k);
const valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: 100 }, (_, i) => i));

test('SX-240 patch: 70 bytes, every value of every setting kept, nothing else moved', () => {
  const init = S.initPatch();
  assert.equal(init.length, 70); assert.equal(init[0x45], S.sumOf(init)); assert.deepEqual(S.tidyPatch(init), init);
  assert.equal(new Set(S.PARAMS.map((p) => p.key)).size, S.PARAMS.length);
  for (const p of S.PARAMS) for (const v of valuesOf(p)) {
    const d = S.initPatch(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`);
    const moved = [...d.keys()].filter((i) => d[i] !== init[i] && i !== p.offset); assert.deepEqual(moved, [], `${p.key} moves only its own byte`);
    if (!p.key.startsWith('chord')) assert.deepEqual(S.tidyPatch(d).slice(0, 0x45), d.slice(0, 0x45), `${p.key} ${v} is a value of the unit`);
  }
  // one byte, several settings: bits of 3Bh, 3Ch, 3Fh and 40h stay apart
  const d = S.initPatch(); for (const k of ['saw', 'sub', 'dco2', 'brass', 'ensemble', 'reverse', 'trigger', 'lfoOff', 'hold', 'octave', 'glissando']) writeParam(d, P(k), 1);
  for (const [k, v] of [['pulse', 2], ['feet', 0], ['lfoWave', 2], ['assign', 0]]) writeParam(d, P(k), v);
  assert.deepEqual([d[0x3b], d[0x3c], d[0x3e], d[0x3f], d[0x40]], [0x49, 0x39, 0x08, 0x79, 0x07]);
  writeParam(d, P('portamento'), 1); assert.equal(d[0x3b], 0x29, 'portamento switches glissando off, as in the unit');
  // values the panel cannot show are put right: numbers to 99, one choice of three, a chord list without holes, a patch the unit has
  const odd = S.initPatch(); odd[0x10] = 120; odd[0x3c] |= 0xe0; odd[0x29] = 77; odd[0x33] = 0x5f; odd.set([0x40, 0, 0x47, 0x90], 0x2a);
  const t = S.tidyPatch(odd); assert.deepEqual([t[0x10], readParam(t, P('pulse')), t[0x29], t[0x33], [...t.slice(0x2a, 0x2e)], t[0x45]], [99, 0, 3, 0x11, [0x40, 0, 0, 0], S.sumOf(t)]);
  for (const o of [up, low]) { assert.ok(generatorOf(o)); assert.deepEqual(o.layout.map((l) => l.group), [...new Set(o.params.map((p) => p.group))]); }
  assert.deepEqual([up.params.length, low.params.length], [51, 49]);
  assert.ok(!low.params.some((p) => ['glissando', 'portamento', 'link'].includes(p.key)) && !up.params.some((p) => p.key === 'octave'));
});

test('SX-240 name: the display\'s 65 codes, last character first', () => {
  const d = S.initPatch(); assert.equal(S.nameOf(d), 'INIT'); assert.deepEqual([...d.slice(0, 8)], [0x40, 0x40, 0x40, 0x40, 0x1d, 0x12, 0x17, 0x12]);
  for (let c = 0; c <= 0x40; c++) { const x = new Uint8Array(8).fill(0x40); x[7] = c; const ch = S.nameOf(x) || ' '; assert.equal(ch.length, 1); const y = S.setName(new Uint8Array(8), ch); assert.equal(y[7], c >= 0x33 && c <= 0x3c ? c - 0x33 : c, `code ${c}`); }
  const high = new Uint8Array(8).fill(0x7e); high[7] = 0x0a; assert.equal(S.nameOf(high), 'A', 'codes over 40h show as spaces');
  const nf = up.nameField; assert.equal(nf.length, 8); assert.ok(nf.upper && !nf.send);
  assert.equal(nf.get(nf.set(S.initPatch(), 'pad*2+x')), 'PAD*2+X'); assert.equal(nf.get(nf.set(S.initPatch(), 'ABCDEFGHIJ')), 'ABCDEFGH');
  for (const ch of S.CHARS) assert.ok(nf.chars.includes(ch));
  assert.equal(up.slots.name(nf.set(S.initPatch(), ' LEAD')), ' LEAD');
});

test('SX-240 messages: patch, sequence memory, settings; nothing of the other Kawai units', async () => {
  const d = S.initPatch(); writeParam(d, P('cutoff'), 0x5a); d[0x45] = 0;
  const m = S.patchMsg(9, d);
  assert.deepEqual([m.length, ...m.slice(0, 5), m.at(-1)], [146, 0xf0, 0x40, 0x7e, 0x06, 9, 0xf7]);
  assert.deepEqual(m.slice(5 + 2 * 0x10, 7 + 2 * 0x10), [0x0a, 0x05], 'halves, the low one first');
  const back = S.decodePatch(m); assert.equal(back.n, 9); assert.deepEqual(back.data, S.withSum(d)); assert.equal(back.data[0x45], S.sumOf(d), 'the checksum is written');
  assert.throws(() => S.patchMsg(48, d)); const over = m.slice(); over[4] = 48; assert.ok(!def.recognise(over));
  const seq = S.sequenceMsg(7, Uint8Array.from({ length: 512 }, (_, i) => i & 255)), set = S.seqSettingsMsg(new Uint8Array(240).fill(0xa5));
  assert.deepEqual([seq.length, seq[3], seq[4], set.length, set[3], set[4]], [1030, 7, 7, 486, 8, 1]);
  for (const x of [m, seq, set]) { assert.ok(def.recognise(x) && def.isOwn(x)); assert.ok(x.every((b, i) => i === 0 || i === x.length - 1 || b < 128)); }
  assert.deepEqual([def.describe(m), def.describe(seq), def.describe(set)], ['SX-240 patch B-2 "INIT"', 'SX-240 sequence memory 8', 'SX-240 sequence settings']);
  const items = def.libraryItems([m, seq, set, [0xf0, 0x40, 0x00, 0xf7]]);
  assert.deepEqual(items.map((it) => [it.label, it.name, it.object]), [['Patch B-2', 'INIT', 'patch'], ['Sequence memory 8', '', null], ['Sequence settings', '', null]]);
  assert.match(def.sendQuestion([m, seq]), /patch B-2 and the sequence memories.*MEMORY PROTECT/); assert.equal(def.sendQuestion([[0xf0, 0x41, 0xf7]]), null);
  assert.deepEqual(up.fromSyx([seq, m]), S.withSum(d)); assert.equal(up.toSyx(d).length, 146);
  assert.equal(def.panelDump.expect, 57); assert.equal(def.isRequest(m), false);
  // the other Kawai editors take none of it, and this one none of theirs
  const { DEF_IDS, loadDef } = await import('../js/devices/registry.js');
  for (const id of DEF_IDS.filter((x) => x.startsWith('kawai-') && x !== 'kawai-sx240')) {
    const other = await loadDef(id);
    for (const x of [m, seq, set]) assert.ok(!other.recognise?.(x), `${id} takes an SX-240 message`);
    for (const o of other.objects || []) { let theirs = null; try { theirs = o.toSyx?.(o.init(), { channel: 0, deviceId: 0 }); } catch { theirs = null; } for (const x of theirs && typeof theirs[0] === 'number' ? [theirs] : theirs || []) assert.ok(!def.recognise(x), `a ${id} message is taken`); }
  }
});

test('SX-240 controllers: the upper sound on the unit\'s channel, the lower on the next', () => {
  const d = S.initPatch();
  assert.deepEqual(up.sendParam(P('cutoff'), 70, d, ctx), [0xb3, 74, 70]); assert.deepEqual(low.sendParam(low.params.find((p) => p.key === 'cutoff'), 70, d, ctx), [0xb4, 74, 70]);
  assert.deepEqual(low.sendParam(P('reso'), 5, d, { channel: 15 }), [0xb0, 71, 5], 'after channel 16: channel 1');
  assert.deepEqual([S.ccValue(P('saw'), 1), S.ccValue(P('saw'), 0), S.ccValue(P('lfoOff'), 1), S.ccValue(P('lfoOff'), 0)], [127, 0, 0, 127], 'LFO DISABLE is the unit\'s LFO on / off turned round');
  assert.deepEqual([0, 1, 2].map((v) => S.ccValue(P('feet'), v)), [0, 50, 127]);
  for (const k of ['assign', 'hold', 'octave', 'chord1', 'chord7', 'link', 'cursor']) assert.equal(S.settingMsg(P(k), 1, ctx), null, `${k} has no controller`);
  assert.equal(S.settingMsg(P('portamento'), 1, ctx, 'lower'), null);
  // what the unit does with a controller is the inverse of what the page sends, for every value
  for (const which of ['upper', 'lower']) for (const p of S.PARAMS.filter((x) => x.cc != null && (!x.only || x.only === which))) for (const v of valuesOf(p)) {
    const x = S.initPatch(), msg = S.settingMsg(p, v, ctx, which); assert.equal(msg[0], which === 'upper' ? 0xb3 : 0xb4);
    assert.ok(S.applyCc(x, msg[1], msg[2], which)); assert.equal(readParam(x, p), v, `${p.key} ${v}`);
  }
  // the unit's steps: 0-49 off, 50 up on; 0-33, 34-67, 68 up; over 99 is 99; controllers it has not
  const x = S.initPatch(); const at = (cc, v) => { S.applyCc(x, cc, v); return x; };
  assert.deepEqual([49, 50].map((v) => readParam(at(14, v), P('saw'))), [0, 1]); assert.deepEqual([33, 34, 67, 68].map((v) => readParam(at(15, v), P('pulse'))), [0, 1, 1, 2]);
  assert.equal(at(74, 127)[0x10], 99); assert.deepEqual([49, 50].map((v) => readParam(at(40, v), P('lfoOff'))), [1, 0]);
  const cc = new Set(S.PARAMS.filter((p) => p.cc != null).map((p) => p.cc)); assert.equal(cc.size, 40);
  for (let n = 0; n < 128; n++) assert.equal(S.applyCc(S.initPatch(), n, 64) !== false, cc.has(n), `controller ${n}`);
  assert.equal(S.applyCc(S.initPatch(), 44, 127, 'lower'), false, 'glissando is the upper sound\'s');
  assert.deepEqual([up.sendAll.build(d, ctx).length, low.sendAll.build(d, ctx).length], [40, 38]);
  assert.ok(up.sendAll.build(d, ctx).every((m) => m[0] === 0xb3) && low.sendAll.build(d, ctx).every((m) => m[0] === 0xb4));
  assert.deepEqual([def.gapAfter([0xb0, 74, 1]), def.gapAfter([0xc0, 1]), def.gapAfter(S.patchMsg(0, d))], [S.CC_PAUSE, S.PC_PAUSE, 0]);
});

test('SX-240 Store and Select: the patch message, then the program change that plays it', () => {
  const d = S.initPatch(), m = S.patchMsg(41, d);
  assert.deepEqual(up.slots.store(40, 1, ctx, d), [m, [0xc3, 41]]); assert.deepEqual(low.slots.store(40, 1, ctx, d), [m]);
  assert.deepEqual(up.slots.recall(0, 7, ctx), [0xc3, 7]); assert.equal(low.slots.recall, undefined);
  assert.deepEqual([up.slots.banks.length, up.slots.count(), up.slots.slotLabel(8, 0), up.slots.slotLabel(40, 7)], [6, 8, 'B-1', 'F-8']);
  assert.match(up.slots.storeQuestion(40, 1), /F-2.*MEMORY PROTECT/);
  const link = P('link'); assert.equal(link.options.length, 48); assert.deepEqual([link.options[0], link.options[9], link.options[47]], [[0x00, 'A-1'], [0x11, 'B-2'], [0x57, 'F-8']]);
  assert.deepEqual(link.dynamic(d, { names: { patch: new Map([['8:1', 'STRINGS ']]) } }).options[9], [0x11, 'B-2 STRINGS']);
});

test('SX-240 demo unit: edits are heard, Store keeps them, the panel\'s dump holds all 48', async () => {
  const sim = def.simulate(), st = sim.state, d = S.initPatch(); writeParam(d, P('cutoff'), 11); writeParam(d, P('pulse'), 2);
  st.ch = 3; sim.handle([0xc3, 20]); assert.deepEqual(st.upper, st.patches[20]);
  const l = st.upper[0x33]; assert.deepEqual(st.lower, st.patches[(l >> 4) * 8 + (l & 7)], 'the lower patch it names is loaded with it');
  for (const m of up.sendAll.build(d, ctx)) sim.handle(m); for (const p of S.PARAMS.filter((x) => x.cc != null)) assert.equal(readParam(st.upper, p), readParam(d, p), p.key);
  assert.notDeepEqual(st.patches[20], st.upper, 'heard, not stored');
  const before = st.lower.slice(); sim.handle([0xb4, 74, 3]); assert.equal(st.lower[0x10], 3); sim.handle([0xb4, 65, 127]); assert.equal(st.upper[0x3b] & 0x60, 0x20); assert.deepEqual(st.lower.slice(0x11), before.slice(0x11));
  sim.handle([0xb5, 74, 9]); sim.handle([0xc4, 1]); sim.handle([0xc3, 48]); assert.equal(st.lower[0x10], 3); assert.equal(st.at, 20, 'other channels, the lower channel and numbers over 47 select nothing');
  for (const m of up.slots.store(8, 3, ctx, d)) sim.handle(m); assert.deepEqual(st.patches[11], S.withSum(d)); assert.deepEqual(st.upper, S.withSum(d));
  st.protect = true; sim.handle(S.patchMsg(0, d)); assert.notDeepEqual(st.patches[0], S.withSum(d)); st.protect = false;
  sim.handle(S.sequenceMsg(2, new Uint8Array(512).fill(7))); assert.equal(st.sequences[2][100], 7); assert.equal(sim.dumpSequences().length, 9);
  assert.deepEqual(sim.dump().map((m) => def.describe(m).slice(0, 16)).slice(0, 2), ['SX-240 patch A-1', 'SX-240 patch A-2']);
  // Kawai's own OS: SysEx and sound controllers dropped, program changes taken
  const k = def.simulate({ os: 'kawai' }); k.handle(S.patchMsg(0, d)); k.handle([0xb0, 74, 1]); assert.notDeepEqual(k.state.patches[0], S.withSum(d)); assert.notEqual(k.state.upper[0x10], 1); k.handle([0xc0, 5]); assert.equal(k.state.at, 5);
  // the page reads a patch and a bank's names from the dump the unit sends from its panel
  S._test.unit.patches = null;
  let on; const g = { transport: { sim, on: (t, f) => { on = f; return () => {}; }, _reply: (m) => setTimeout(() => on(m), 1) } };
  assert.deepEqual(await up.slots.fetch({ g, toast() {} }, 8, 3), S.withSum(d));
  const names = []; await low.slots.scanBank({ g }, 0, (i, n) => names.push(n)); assert.equal(names.length, 8); assert.equal(names[0], S.nameOf(st.patches[0]));
  S._test.unit.patches = null;
  await assert.rejects(() => up.slots.fetch({ g: {} }, 0, 0), /No MIDI input/);
});

test('SX-240 translator: itself exactly; its own sound without the bytes; another synth\'s sound', () => {
  const d = S.initPatch(); for (const [k, v] of [['pulse', 1], ['pw', 30], ['sub', 1], ['dco2', 1], ['coarse', 56], ['fine', 52], ['noise', 20], ['feet', 2], ['ensemble', 1], ['lfoWave', 2], ['assign', 0], ['portamento', 1], ['porta', 40], ['fLfo', 22], ['hold', 1]]) writeParam(d, P(k), v);
  S.setName(d, 'MY PAD'); const c = up.toCommon(S.withSum(d));
  assert.deepEqual(up.fromCommon(c, S.initPatch()).data, S.withSum(d)); assert.equal(c.name, 'MY PAD'); assert.equal(c.voice.mode, 'mono');
  const e = up.fromCommon({ ...c, extra: undefined }, S.initPatch()); assert.equal(S.nameOf(e.data), 'MY PAD'); assert.equal(e.data[0x45], S.sumOf(e.data));
  for (const k of ['saw', 'pulse', 'pw', 'sub', 'dco2', 'coarse', 'fine', 'noise', 'feet', 'cutoff', 'reso', 'vcfEg', 'fKcv', 'fLfo', 'fAttack', 'fSustain', 'aRelease', 'vcaEg', 'lfoWave', 'lfoSpeed', 'ensemble', 'assign', 'portamento', 'porta']) assert.equal(readParam(e.data, P(k)), readParam(d, P(k)), k);
  const r = up.fromCommon({ model: 1, kind: 'patch', name: 'Warm strings long', osc: [{ wave: 'triangle', coarse: 0 }, { wave: 'saw', coarse: 7, fine: 10 }], filter: { type: 'hpf', cutoff: 1, envDepth: -0.5 }, velocity: { on: true, depths: { 'amp level': 0.5 } }, effects: { delay: { type: 'tape', level: 0.4 } } }, S.initPatch());
  assert.deepEqual([readParam(r.data, P('feet')), readParam(r.data, P('dco2')), readParam(r.data, P('coarse')), readParam(r.data, P('fine'))], [1, 1, 56, 59]); assert.equal(S.nameOf(r.data), 'WARM STR');
  assert.ok(r.report.dropped.some((x) => /velocity/.test(x)) && r.report.dropped.some((x) => /delay/.test(x)) && r.report.approximated.some((x) => /triangle/.test(x)) && r.report.approximated.some((x) => /name/.test(x)));
  assert.equal(low.toCommon, up.toCommon);
});

test('SX-240 page texts: what needs the replacement OS says so, by name, with a credit', () => {
  for (const o of [up, low]) { assert.match(o.note, /replacement OS/); assert.match(o.note.match(/^[^.]*\./)[0], /replacement OS/, 'in the line that shows'); }
  assert.match(def.coverage, /replacement OS.*Kawai's own OS/s);
  assert.ok(def.unitSetup.some((s) => s.required && /replacement OS/.test(s.value)) && def.unitSetup.some((s) => s.name === 'MEMORY PROTECT' && s.value === 'Release'));
  assert.match(def.credits, /Grieb \(Tauntek\)/); // the user, 2026-12-24
  assert.ok(def.unitSetup.some((x) => /Tauntek/.test(x.value)), 'the setup box says which replacement OS');
  for (const p of S.PARAMS) if (p.help) assert.ok(!/should|\bdon't\b|\bcan't\b/.test(p.help), p.key);
});
