// The generator on the Dreadbox editors of queue row 61: the Nymphes (the whole preset once, then its CCs when quicker)
// and the Typhon (no message loads a whole preset without storing it: the changes go as CCs, as the unit routes them).
// Each editor's Generator settings (parts as its cards, what is left alone, the send path), the Nymphes' CCs as its
// demo unit takes them (legato as 0 / 127, as the unit sends it), the Typhon's change rules (a slider its mode or type
// hides sends nothing; a mode or type change sends its CC, then every slider of the new mode or type, after the page's
// pause) on a model of the unit's CC routing, and the page (fake DOM): Play and the morpher on both, the Typhon's note
// and its pause after a mode CC (the generic settings pause and note).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as G from '../js/devices/generic/generator.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { sysexMessages } from '../js/core/midi/smf.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';

const CTX = () => ({ channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set(), settings: {} });
const asMsgs = (out) => (!out?.length ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);
const load = async (file) => { const mod = await import(`../js/devices/defs/${file}`); return { mod, def: mod.default, obj: mod.default.objects.find((o) => o.generator) }; };

const NYMPHES_PARTS = ['Oscillator', 'Filter', 'Envelopes', 'LFO 1', 'LFO 2', 'Reverb', 'Play', 'LFO 2 depths', 'Mod wheel', 'Velocity', 'Aftertouch'];
const TYPHON_PARTS = ['Analog', 'Envelopes', 'SET', 'M1', 'M2', 'M3', 'FX1', 'FX2', 'FX3', 'Sequencer', 'Mod wheel', 'Velocity', 'Aftertouch', 'Key track', 'CC2', 'Pitch wheel', 'Name'];
// id, definition file, part labels, left alone, send mode, shorter, generated parameters
const UNITS = [
  ['dreadbox-nymphes', 'dreadbox-nymphes.js', NYMPHES_PARTS, (p) => p.section === 'chords', 'auto', 'time', 187],
  ['dreadbox-typhon', 'dreadbox-typhon.js', TYPHON_PARTS, (p) => p.section === 'other' || p.key === 'sequencer.bpm', 'params', undefined, 592],
];

for (const [id, file, partLabels, left, mode, shorter, count] of UNITS) {
  test(`${id} generator: the parts, what is left alone, the send path, children the unit takes`, async () => {
    const { def, obj } = await load(file);
    const ctx = CTX();
    assert.equal(obj?.key, 'preset');
    const cfg = G.generatorOf(obj);
    const { genes, parts, partOf } = G.genesOf(obj);
    assert.deepEqual(parts.map((p) => p.label), partLabels);
    assert.deepEqual(genes.filter((p) => partOf.get(p.key) === 'other').map((p) => p.key), [], 'every generated parameter in one of the parts');
    const alone = obj.params.filter(left);
    assert.ok(alone.length);
    for (const p of alone) assert.ok(!G.isGene(obj, p), `${p.key} left alone`);
    assert.equal(genes.length, count);
    assert.equal(genes.length + alone.length, obj.params.length, 'everything else takes part');
    assert.equal(G.sendMode(obj), mode);
    assert.equal(cfg.shorter, shorter);
    // children: the same length, read back whole through the editor's .syx, recognised as the unit's preset
    const a = obj.init();
    const r1 = G.child(obj, a, a, 'random', { random: G.rng(61), ctx });
    const r2 = G.child(obj, a, a, 'random', { random: G.rng(62), ctx });
    const kids = [r1, r2, G.child(obj, r1, r2, 'mix', { random: G.rng(63), ctx }), G.child(obj, r1, r2, 'mutate', { random: G.rng(64), spread: 0.1, ctx }),
      G.child(obj, r1, r2, 'morph', { t: 0.4, ctx }), G.patchMaker(obj, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })];
    for (const d of kids) {
      assert.equal(d.length, a.length);
      const msgs = sysexMessages(Uint8Array.from(asMsgs(obj.toSyx(d, ctx)).flat()));
      assert.ok(msgs.some((m) => def.recognise(m)));
      assert.deepEqual(Array.from(obj.fromSyx(msgs, ctx)), Array.from(d), 'the .syx round trip keeps every byte');
      for (const p of alone) if (!p.readOnly) assert.equal(readParam(d, p), readParam(d === r1 || d === r2 ? a : r1, p), `${p.key} kept`);
    }
  });
}

test('Nymphes generator: the LFO settings go with their LFO; a morph step as CCs gives the preset on the demo unit; legato as 0 / 127', async () => {
  const { def, obj } = await load('dreadbox-nymphes.js');
  const ctx = CTX();
  const { partOf } = G.genesOf(obj);
  assert.equal(partOf.get('lfo_settings.lfo_1_speed_mode'), 'lfo1');
  assert.equal(partOf.get('lfo_settings.lfo_2_sync_mode'), 'lfo2');
  assert.equal(partOf.get('lfo_2.lfo_rate'), 'lfo2');
  assert.equal(partOf.get('extra_lfo_2.lfo_1_rate'), 'lfo_2', 'LFO 2\'s depth on LFO 1: LFO 2 depths');
  assert.equal(partOf.get('legato'), 'play');
  const a = obj.init();
  const r1 = G.child(obj, a, a, 'random', { random: G.rng(1), ctx });
  const r2 = G.child(obj, a, a, 'random', { random: G.rng(2), ctx });
  const unit = def.simulate();
  unit.handle(obj.sendAll.build(r1, ctx));
  assert.deepEqual(Array.from(unit.state.current), Array.from(r1), 'the whole preset first (a load frame)');
  let sent = r1;
  for (const t of [0.2, 0.5, 0.8, 1]) {
    const d = G.child(obj, r1, r2, 'morph', { t, keep: ['name'], ctx });
    const list = G.changeMessages(obj, sent, d, ctx);
    assert.ok(list?.length, `morph ${t}: the changes, each with its own message`);
    for (const c of list) {
      assert.ok(c.out.every((m) => m[0] === 0xb0), `${c.key}: CCs`);
      const p = obj.params.find((q) => q.key === c.key);
      if (p.src != null) assert.deepEqual(c.out[0], [0xb0, 30, p.src], `${c.key}: CC 30 (the source) first`);
    }
    for (const c of list) for (const m of c.out) unit.handle(Uint8Array.from(m));
    assert.deepEqual(Array.from(unit.state.current), Array.from(d), `morph ${t}: the demo unit holds the preset`);
    sent = d;
  }
  // legato as the unit sends it on a preset load; the demo unit takes it, and the LFO rate modes and key sync
  const legato = obj.params.find((p) => p.key === 'legato');
  assert.deepEqual(asMsgs(obj.sendParam(legato, 1, a, ctx)), [[0xb0, 68, 127]]);
  assert.deepEqual(asMsgs(obj.sendParam(legato, 0, a, ctx)), [[0xb0, 68, 0]]);
  unit.handle(Uint8Array.from([0xb0, 68, 127]));
  unit.handle(Uint8Array.from([0xb0, 22, 2]));
  unit.handle(Uint8Array.from([0xb0, 29, 1]));
  assert.equal(readParam(unit.state.current, legato), 1);
  assert.equal(readParam(unit.state.current, obj.params.find((p) => p.key === 'lfo_settings.lfo_1_speed_mode')), 2);
  assert.equal(readParam(unit.state.current, obj.params.find((p) => p.key === 'lfo_settings.lfo_2_sync_mode')), 1);
  // a chord (left alone by the generator) has no CC: its change goes as the whole preset
  const chord = Uint8Array.from(r1);
  writeParam(chord, obj.params.find((p) => p.key === 'chord_2.root'), 48);
  assert.ok(G.changeMessages(obj, r1, chord, ctx).some((c) => c.out.some((m) => m[0] === 0xf0)));
});

// ------------------------------------------------------------------ the Typhon's CC routing
/** A model of the unit's CC routing (FUN_0805114c / FUN_080ab9a8): a CC moves the slider of that number the current
 *  mode or type shows (value/127); a list's CC sets the value whose ccValue it is. */
function router(obj) {
  const withCc = obj.params.filter((p) => p.cc != null);
  return (state, [st, cc, val]) => {
    if ((st & 0xf0) !== 0xb0) return;
    const shown = withCc.filter((p) => p.cc === cc && !(p.dynamic && p.dynamic(state).hidden));
    assert.ok(shown.length <= 1, `CC ${cc}: one slider shown`);
    const p = shown[0];
    if (!p) return;
    if (p.options) { const o = p.options.find(([v]) => (p.ccValue ? p.ccValue(v) : v) === val); if (o) p.set(state, o[0]); return; }
    p.set(state, val);
  };
}
const shownDiff = (obj, state, d) => obj.params.filter((p) => p.cc != null && !(p.dynamic && p.dynamic(d).hidden) && readParam(state, p) !== readParam(d, p)).map((p) => p.key);

test('Typhon generator: a hidden slider sends nothing, a mode or type change sends its CC and the new sliders, the pause', async () => {
  const { mod, obj } = await load('dreadbox-typhon.js');
  const ctx = CTX();
  const P = (k) => obj.params.find((p) => p.key === k);
  const a = obj.init(); // every modulator in LFO mode
  const b = Uint8Array.from(a);
  writeParam(b, P('modulator1.mode'), 0); // ENV
  writeParam(b, P('modulator1.input_envelope_attack'), 100);
  writeParam(b, P('modulator1.input_envelope_decay_release'), 50);
  writeParam(b, P('modulator1.input_envelope_sustain'), 90);
  writeParam(b, P('modulator1.input_lfo_rate'), 10); // hidden in ENV mode: CC 13 would move the attack
  const send = (k, d, from) => asMsgs(obj.sendParam(P(k), readParam(d, P(k)), d, ctx, from));
  assert.deepEqual(send('modulator1.mode', b, a), [[0xb0, 16, 1], [0xb0, 13, 100], [0xb0, 14, 50], [0xb0, 15, 90]], 'the mode, then the ENV sliders');
  assert.deepEqual(send('modulator1.input_lfo_rate', b, a), [], 'hidden in ENV mode: nothing');
  assert.deepEqual(send('modulator1.input_envelope_attack', b, a), [], 'carried by the mode change');
  assert.deepEqual(asMsgs(obj.sendParam(P('modulator1.input_lfo_rate'), 10, b, ctx)), [[0xb0, 13, 10]], 'the editor\'s own edits: as before');
  const c = Uint8Array.from(a);
  writeParam(c, P('modulator1.input_lfo_rate'), 33);
  assert.deepEqual(send('modulator1.input_lfo_rate', c, a), [[0xb0, 13, 33]], 'the same mode: its CC');
  // FX1 to the bit crusher: CC 86, then its RATE and BIT on CC 83 / 84
  const crush = Uint8Array.from(a);
  writeParam(crush, P('fx1.algorithm'), 5);
  writeParam(crush, P('fx1.input_decimator_rate'), 70);
  writeParam(crush, P('fx1.input_decimator_bit'), 20);
  assert.deepEqual(send('fx1.algorithm', crush, a), [[0xb0, 86, 5], [0xb0, 83, 70], [0xb0, 84, 20]]);
  assert.deepEqual(send('fx1.input_distortions_gain', crush, a), []);
  // the pause after a mode or type CC (any channel), not after the others
  const { pause } = G.generatorOf(obj);
  for (const cc of [16, 34, 51, 86, 92, 98]) assert.equal(pause([0xb3, cc, 1]), 20);
  for (const m of [[0xb0, 13, 1], [0xb0, 74, 1], [0xf0, 0x00, 0xf7]]) assert.equal(pause(m), 0);
  assert.ok(G.generatorOf(obj).note.startsWith('Play sends what has a CC.'));
  assert.deepEqual([...mod._test.FOLLOWERS.keys()], ['modulator1.mode', 'modulator2.mode', 'modulator3.mode', 'fx1.algorithm', 'fx2.type', 'fx3.type']);
});

test('Typhon generator: morph steps across modes and types, as the page sends them, leave every shown value right on the unit', async () => {
  const { mod, obj } = await load('dreadbox-typhon.js');
  const ctx = CTX();
  const route = router(obj);
  const switches = ['modulator1.mode', 'modulator2.mode', 'modulator3.mode', 'fx1.algorithm', 'fx2.type', 'fx3.type'].map((k) => obj.params.find((p) => p.key === k));
  const a = obj.init();
  const randoms = Array.from({ length: 12 }, (_, i) => G.child(obj, a, a, 'random', { random: G.rng(300 + i), ctx }));
  const r1 = randoms[0];
  const r2 = randoms.slice(1).sort((x, y) => switches.filter((p) => readParam(r1, p) !== readParam(y, p)).length - switches.filter((p) => readParam(r1, p) !== readParam(x, p)).length)[0];
  assert.ok(switches.filter((p) => readParam(r1, p) !== readParam(r2, p)).length >= 4, 'the two differ in most modes and types');
  const unit = Uint8Array.from(a);
  let sent = a, plainWrong = 0, modeChanges = 0;
  for (const t of [0, 0.3, 0.6, 1, 0.45, 0.55, 0]) {
    const d = G.child(obj, r1, r2, 'morph', { t, keep: ['name'], ctx });
    const before = Uint8Array.from(unit);
    const list = G.changeMessages(obj, sent, d, ctx, { partial: true });
    for (const cOut of list) for (const m of cOut.out) { if (G.generatorOf(obj).pause(m)) modeChanges++; route(unit, m); }
    assert.deepEqual(shownDiff(obj, unit, d), [], `morph ${t}: every shown value as the editor's`);
    // every change as its plain CC instead: what it would have moved by mistake
    for (const p of obj.params) {
      if (p.readOnly || p.cc == null) continue;
      const x = readParam(d, p);
      if (x !== readParam(sent, p)) route(before, mod.liveMessages(p, x, d, ctx));
    }
    plainWrong += shownDiff(obj, before, d).length;
    sent = d;
  }
  assert.ok(modeChanges > 4);
  assert.ok(plainWrong > 0, 'plain CCs would have moved shown sliders by mistake');
  // a child is stored whole: the unit's import takes it (complete, 32 steps and notes)
  const T = await import('../js/devices/defs/dreadbox-typhon-preset.js');
  for (const d of [r1, r2, G.child(obj, r1, r2, 'mix', { random: G.rng(4), ctx })]) {
    const frame = asMsgs(obj.slots.store(1, 5, ctx, d))[0];
    assert.deepEqual(T.importIssues(T.decodeFrame(frame).data), []);
  }
});

// ------------------------------------------------------------------ the Generator page (fake DOM)
async function page(def, obj) {
  const sent = [];
  const g = new Emitter();
  const t0 = performance.now();
  const at = (b) => sent.push({ m: Array.from(b), t: performance.now() - t0 });
  Object.assign(g, {
    def, entry: { model: obj.key }, ctx: CTX(), objectData: { [obj.key]: obj.init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
    busy: [], setBusy() {}, error: (e) => { throw e; }, connected: true, setSlotName() {},
    client: { pending: 0, s: { minGap: 20, bytesPerSecond: 3125 }, on() {}, off() {}, sendNow: at, send: async (b) => { at(b); } },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
  });
  const { generatorView } = await import('../js/devices/generic/views/generator.js');
  const root = document.createElement('div');
  const view = generatorView(root, g, {}, obj);
  return { g, root, view, sent };
}
const kidsOf = (root) => root.findAll((e) => e.tagName === 'TR' && e.parentNode?.parentNode?.classList?.contains('gen-kids'));
async function generate(root) {
  const sel = root.findAll((e) => e.tagName === 'SELECT' && e.attributes['aria-label'] === 'How')[0];
  sel.value = 'random'; sel.dispatchEvent(new Event('change'));
  byText(root, 'button', 'Generate').click();
  for (let i = 0; i < 200 && kidsOf(root).length !== 16; i++) await settle(2);
  return kidsOf(root);
}
const pick = (root, which, label) => root.findAll((e) => e.classList?.contains('gen-parent') && e.textContent.startsWith(which))[0]
  .findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0];
async function slide(root, pct, n = 40) {
  const slider = root.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'range')[0];
  slider.value = String(pct); slider.dispatchEvent(new Event('input'));
  await settle(n);
}

test('Generator page (fake DOM) on the Nymphes: Play sends the preset whole, the morpher then its CCs', async () => {
  const restore = installFakeDom();
  try {
    const { def, obj } = await load('dreadbox-nymphes.js');
    const { g, root, view, sent } = await page(def, obj);
    const whole = (m) => m[0] === 0xf0 && m[5] === 0x06 && m[6] === 0x00;
    const rows = await generate(root);
    assert.equal(rows.length, 16);
    rows[2].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play')[0].click();
    assert.equal(sent.filter((x) => whole(x.m)).length, 1, 'Play: a load frame');
    pick(root, 'Mother (A)', 'Preset page').click();
    const b = Uint8Array.from(g.objectData.preset);
    writeParam(b, obj.params.find((p) => p.key === 'main.cut'), 5);
    writeParam(b, obj.params.find((p) => p.key === 'mod_w.cut'), 90);
    g.objectData.preset = b;
    pick(root, 'Father (B)', 'Preset page').click();
    sent.length = 0;
    await slide(root, 30);
    assert.equal(sent.filter((x) => whole(x.m)).length, 1, 'the first move: the whole preset');
    sent.length = 0;
    await slide(root, 70);
    assert.ok(sent.length && sent.every((x) => x.m[0] === 0xb0), 'then CCs');
    assert.ok(sent.some((x) => x.m[1] === 74) && sent.some((x, i) => x.m[1] === 30 && x.m[2] === 1 && sent[i + 1]?.m[1] === 42), 'the cutoff, and the mod wheel depth after CC 30');
    view.destroy();
  } finally { restore(); }
});

test('Generator page (fake DOM) on the Typhon: the note, Play as CCs, a mode change waits before its sliders', async () => {
  const restore = installFakeDom();
  try {
    const { def, obj } = await load('dreadbox-typhon.js');
    const { g, root, view, sent } = await page(def, obj);
    assert.ok(root.textContent.includes('Play sends what has a CC.'), 'the note');
    const rows = await generate(root);
    rows[3].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play')[0].click();
    await settle(30);
    assert.ok(sent.length > 20 && sent.every((x) => x.m[0] === 0xb0), 'Play: the changes as CCs, no SysEx');
    // the morpher from the page's preset (M1 in LFO mode) to one in ENV mode
    pick(root, 'Mother (A)', 'Preset page').click();
    const P = (k) => obj.params.find((p) => p.key === k);
    const b = Uint8Array.from(g.objectData.preset);
    writeParam(b, P('modulator1.mode'), 0);
    writeParam(b, P('modulator1.input_envelope_attack'), 100);
    writeParam(b, P('modulator1.input_lfo_rate'), 10);
    g.objectData.preset = b;
    pick(root, 'Father (B)', 'Preset page').click();
    await slide(root, 30, 60);
    sent.length = 0;
    await slide(root, 70, 60);
    const i = sent.findIndex((x) => x.m[1] === 16);
    assert.ok(i >= 0, 'the mode change');
    assert.deepEqual(sent[i].m, [0xb0, 16, 1]);
    assert.deepEqual(sent.slice(i + 1, i + 4).map((x) => x.m[1]), [13, 14, 15], 'then the ENV sliders');
    assert.ok(sent[i + 1].t - sent[i].t >= 15, `after the pause (${(sent[i + 1].t - sent[i].t).toFixed(1)} ms)`);
    assert.equal(sent.filter((x) => x.m[1] === 13).length, 1, 'no LFO rate on CC 13 (hidden in ENV mode)');
    assert.equal(sent[i + 1].m[2], readParam(G.child(obj, obj.init(), b, 'morph', { t: 0.7, keep: ['name'] }), P('modulator1.input_envelope_attack')));
    view.destroy();
  } finally { restore(); }
});
