// The generator on the single-patch synths of queue row 60: the Korg MS2000, microKorg (and S), microKORG XL (and
// XL+), microKORG 2; the Roland JP-8080 / JP-8000 patch; the Novation SuperNova II, Nova II, SuperNova, Nova program;
// every Access Virus single (TI family, Snow, A / B / C family). Each object's Generator settings (its parts as its
// page's cards, every generated parameter in one; what is left alone), the send path the Generator page uses (the
// editor's own: the whole object, then each change as its message when quicker, or always whole where every change
// sends the whole object), the MS2000 / microKorg Synth / Vocoder handling (no change message across it, the editor's
// memory of the other kind untouched), the SuperNova's oscillator waves, the generic settings this row added (write, the
// sound sent before given to send / sendParam, a message [] that other parameters' messages cover, pad, the page's
// time with def.gapAfter) and the Generator page itself (fake DOM) on three of them.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as G from '../js/devices/generic/generator.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';

const CTX = () => ({ channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set(), settings: {} });
const asMsgs = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);
const t = (n, labels) => labels.map((l) => `T${n} ${l}`);
const MS_T = ['Voice & Pitch', 'Oscillators', 'Mixer', 'Filter', 'Amp', 'EGs', 'LFOs', 'Virtual Patch', 'Motion SEQ'];
const MK_T = ['Voice & Pitch', 'Oscillators', 'Mixer', 'Filter', 'Amp', 'LFOs', 'Virtual Patch'];
const XL_T = ['Voice & Pitch', 'Oscillators', 'Mixer', 'Filters', 'Amp', 'EGs', 'LFOs', 'Virtual Patch', 'EQ'];
const MK2_T = ['Voice & Pitch', 'Oscillators', 'Mixer', 'Filter', 'Amp EG', 'LFOs', 'Virtual Patch'];
const MS = ['Voice', 'Effects & EQ', 'Arpeggio', ...t(1, MS_T), ...t(2, MS_T), ...['Voice & Pitch', 'Carrier', 'Filter', 'Amp & EGs', 'LFOs', 'Channels'].map((l) => `Vocoder ${l}`), 'Name'];
const MK = ['Voice', 'Effects & EQ', 'Arpeggio', ...t(1, MK_T), ...t(2, MK_T), ...['Voice & Pitch', 'Carrier', 'Filter', 'Amp', 'LFOs', 'Channels'].map((l) => `Vocoder ${l}`), 'Name'];
const XL = ['Voice', ...t(1, XL_T), ...t(2, XL_T), 'Vocoder', 'Vocoder Bands', 'Vocoder Filter', 'MST FX1', 'MST FX2', 'Arpeggio', 'Name'];
const MK2 = ['Voice', 'Knobs', ...t(1, MK2_T), ...t(2, MK2_T), 'Arpeggiator', 'Vocoder', 'Hard Tune & Harmonizer', 'MOD', 'DELAY', 'REVERB', 'Routing & EQ', 'Name'];
const JP = ['LFO', 'OSC common', 'OSC1', 'OSC2', 'Filter', 'Amp', 'Tone and effects', 'Controllers'];
const NOV = ['Osc 1', 'Osc 2', 'Osc 3', 'Mixer', 'LFO 1', 'LFO 2', 'Env 1', 'Env 2', 'Env 3', 'Filter', 'Voice', 'Arpeggiator', 'Effects', 'Name'];
const VIRUS = (osc3, env34) => ['Common', 'Osc 1', 'Osc 2', ...(osc3 ? ['Osc 3'] : []), 'Osc Mixer', 'Filter Envelope', 'Filter 1', 'Filter 2', 'Filter Routing', 'Amp Envelope',
  ...(env34 ? ['Env 3 & 4'] : []), 'LFO 1', 'LFO 2', 'LFO 3', 'Mod Matrix', 'Velocity & Knobs', 'Vocoder & Input', 'Chorus & Phaser', 'Delay & Reverb', 'Distortion, EQ & Filters', 'Arpeggiator', 'Name'];
const NOV_LEFT = (p) => /^Panel selections|^Keyboard \(program mode\)$/.test(p.group) || ['Category', 'Arpeggio notes to', 'Output MIDI ch', 'Drum played as', 'Vocoder input, digital'].includes(p.label);
const VIRUS_LEFT = (p) => /^(Panel selections|Categories|Category( #?\d)?|Second Output|Surround)$/.test(p.group) || /^Backup|^Soft Knob \d Name$/.test(p.label);
// id, definition file, object key, part labels, left alone (keys or a test), send mode, shorter
const UNITS = [
  ['korg-ms2000', 'korg-ms2000.js', 'program', MS, ['t1_3', 't2_3', 'v3', 'c1e'], 'auto', 'time'],
  ['korg-microkorg', 'korg-microkorg.js', 'program', MK, ['cOct', 'c1e'], 'all'],
  ['korg-microkorg-s', 'korg-microkorg-s.js', 'program', MK, ['cOct', 'c1e'], 'all'],
  ['korg-microkorg-xl', 'korg-microkorg-xl.js', 'program', XL, ['p26', 'p28', 'p29', 'p412'], 'auto', 'time'],
  ['korg-microkorg-xl-plus', 'korg-microkorg-xl-plus.js', 'program', XL, ['p26', 'p28', 'p29', 'p412'], 'auto', 'time'],
  ['korg-microkorg-2', 'korg-microkorg-2.js', 'program', MK2, ['color', 'octave'], 'all'],
  ['roland-jp8080', 'roland-jp8080.js', 'patch', [...JP, 'Control depths', 'Velocity depths', 'Unison, gain and external input', 'Name'], ['PATCH_14'], 'auto', 'time'],
  ['roland-jp8000', 'roland-jp8000.js', 'patch', [...JP, 'Ribbon depths', 'Velocity depths', 'Name'], ['PATCH_14'], 'auto', 'time'],
  ['novation-supernova2', 'novation-supernova2.js', 'program', NOV, NOV_LEFT, 'all'],
  ['novation-nova2', 'novation-nova2.js', 'program', NOV, NOV_LEFT, 'all'],
  ['novation-supernova', 'novation-supernova.js', 'program', NOV, NOV_LEFT, 'all'],
  ['novation-nova', 'novation-nova.js', 'program', NOV, NOV_LEFT, 'all'],
  ...['access-virus-ti2', 'access-virus-ti2-keyboard', 'access-virus-ti2-polar', 'access-virus-ti-desktop', 'access-virus-ti-keyboard', 'access-virus-ti-polar', 'access-virus-snow']
    .map((id) => [id, `${id}.js`, 'single', VIRUS(true, true), VIRUS_LEFT, 'auto', 'time']),
  ...['access-virus-b', 'access-virus-kb', 'access-virus-indigo', 'access-virus-classic', 'access-virus-c', 'access-virus-kc', 'access-virus-indigo2', 'access-virus-rack', 'access-virus-rack-xl']
    .map((id) => [id, `${id}.js`, 'single', VIRUS(true, false), VIRUS_LEFT, 'auto', 'time']),
  ['access-virus-a', 'access-virus-a.js', 'single', VIRUS(false, false), VIRUS_LEFT, 'auto', 'time'],
];
const load = async (file) => { const mod = await import(`../js/devices/defs/${file}`); return { mod, def: mod.default, obj: mod.default.objects.find((o) => o.generator) }; };

for (const [id, file, key, partLabels, left, mode, shorter] of UNITS) {
  test(`${id} generator: the parts, what is left alone, the send path, children in range`, async () => {
    const { def, obj } = await load(file);
    const ctx = CTX();
    assert.equal(obj?.key, key, 'the sound object opts in');
    const cfg = G.generatorOf(obj);
    const { genes, parts, partOf } = G.genesOf(obj);
    assert.deepEqual(parts.map((p) => p.label), partLabels);
    assert.deepEqual(genes.filter((p) => partOf.get(p.key) === 'other').map((p) => p.key), [], 'every generated parameter in one of the parts');
    const alone = typeof left === 'function' ? obj.params.filter(left) : left.map((k) => obj.params.find((p) => p.key === k));
    assert.ok(alone.length && alone.every(Boolean), 'the parameters left alone exist');
    for (const p of alone) assert.ok(!G.isGene(obj, p), `${p.key} "${p.label}" left alone`);
    assert.ok(!genes.some((p) => p.readOnly || obj.groupInfo?.[p.group]?.table), 'read-only and kept bytes left alone');
    assert.equal(G.sendMode(obj), mode);
    assert.equal(cfg.shorter, shorter);
    // children: the same length, their own whole-object message, every value in range (the shared generator test checks
    // the ranges of every editor's first object; here random, mix and a patch maker of two random children)
    const a = obj.init();
    const r1 = G.child(obj, a, a, 'random', { random: G.rng(60), ctx });
    const r2 = G.child(obj, a, a, 'random', { random: G.rng(61), ctx });
    const kids = [r1, r2, G.child(obj, r1, r2, 'mix', { random: G.rng(62), ctx }), G.patchMaker(obj, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })];
    for (const d of kids) {
      assert.equal(d.length, a.length);
      const whole = asMsgs(obj.sendAll.build(d, ctx));
      assert.ok(whole.length && whole.every((m) => m[0] === 0xf0), 'the whole object as SysEx');
      assert.ok(whole.some((m) => def.recognise ? def.recognise(m) || def.isOwn?.(m) : true));
    }
    if (mode === 'auto') {
      // a knob as its own message (the editor's parameter change), from the program sent before
      const knob = genes.find((p) => !p.dynamic && p.max - (p.min ?? 0) > 20 && !p.whole && !p.options);
      const b = Uint8Array.from(r1);
      writeParam(b, knob, readParam(r1, knob) === knob.max ? knob.min ?? 0 : knob.max);
      const list = G.changeMessages(obj, r1, b, ctx);
      assert.ok(list?.length === 1, `${knob.key}: one change`);
      const msgs = list[0].out;
      assert.ok(msgs.length <= 2 && msgs.every((m) => m[0] === 0xf0 && m.length < 20), `${knob.key}: its parameter message`);
      assert.deepEqual(asMsgs(obj.sendParam?.(knob, readParam(b, knob), b, ctx) ?? knob.send(readParam(b, knob), ctx, b)).at(-1), msgs.at(-1), 'as the editor sends a change');
    }
  });
}

test('MS2000: Voice Mode across Vocoder is the whole program; the other kind\'s parameters send nothing; the editor\'s memory untouched', async () => {
  const { mod, obj } = await load('korg-ms2000.js');
  const ctx = CTX();
  const K = mod._test.keep;
  const before = { synth: K.synth, voc: K.voc, crossed: K.crossed };
  const a = obj.init(); // Single
  const voc = Uint8Array.from(a); mod.GENERATOR.write(obj.params.find((p) => p.key === 'c10'), voc, 3);
  assert.equal(mod._test.VMODE(voc), 3);
  assert.deepEqual(Array.from(voc.subarray(38, 116)), Array.from(mod._test.VOC_INIT), 'across Vocoder: the factory vocoder data');
  assert.ok(voc.subarray(116).every((x) => x === 0));
  // children of a synth and a vocoder program: both kinds, each with the settings of the parent of its kind
  const v2 = G.child(obj, voc, voc, 'random', { random: G.rng(9), ctx, keep: ['voice'] });
  const kids = G.brood(obj, a, v2, 'mix', 32, { random: G.rng(3), ctx });
  const modes = new Set(kids.map((d) => mod._test.VMODE(d)));
  assert.ok(modes.has(0) && modes.has(3), 'mixes of a synth and a vocoder program are of either kind');
  for (const d of kids) if (mod._test.VMODE(d) === 3) assert.equal(d[38 + 21], v2[38 + 21], 'a vocoder child: the vocoder settings of the vocoder parent');
  assert.deepEqual({ synth: K.synth, voc: K.voc, crossed: K.crossed }, before, 'the editor\'s memory of the other kind untouched');
  // the morpher's changes: across Vocoder none (the whole program), within a kind the 41s (LCD Edit first)
  assert.equal(G.changeMessages(obj, a, kids.find((d) => mod._test.VMODE(d) === 3), ctx), null);
  const b = Uint8Array.from(a);
  const cut = obj.params.find((p) => p.key === 't1_15');
  writeParam(b, cut, 99);
  const list = G.changeMessages(obj, a, b, ctx);
  assert.deepEqual(list.map((c) => c.key), ['t1_15'], 'T1 Cutoff only: the vocoder parameter reading the same byte sends nothing');
  assert.equal(list[0].out.at(-1)[4], 0x41);
  assert.deepEqual({ synth: K.synth, voc: K.voc, crossed: K.crossed }, before);
  // the pad: the timbres' knobs too, labelled by their part where they repeat; a knob hidden in the sound is left alone
  const pads = G.padParams(obj);
  assert.ok(pads.some((p) => p.key === 't1_15') && pads.some((p) => p.key === 't2_15') && !pads.some((p) => /^Control [12]$/.test(p.label)));
  const padded = G.withPad(obj, a, [['t2_15', 1], ['t1_15', 0]], { ctx });
  assert.equal(readParam(padded, cut), 0);
  assert.equal(readParam(padded, obj.params.find((p) => p.key === 't2_15')), readParam(a, obj.params.find((p) => p.key === 't2_15')), 'T2 Cutoff hidden in a Single program');
});

test('microKorg: Synth / Vocoder across without the editor\'s memory, results as the unit holds them, always the whole program', async () => {
  const { mod, obj } = await load('korg-microkorg.js');
  const ctx = CTX();
  const K = mod._test.keep;
  const before = JSON.stringify([K.synth && Array.from(K.synth), K.voc && Array.from(K.voc), K.layer]);
  const kids = G.brood(obj, obj.init(), obj.init(), 'random', 24, { random: G.rng(4), ctx });
  assert.ok(kids.some((d) => mod._test.VMODE(d) === 3) && kids.some((d) => mod._test.VMODE(d) !== 3));
  assert.equal(JSON.stringify([K.synth && Array.from(K.synth), K.voc && Array.from(K.voc), K.layer]), before);
  for (const d of kids) assert.deepEqual(Array.from(mod.unitLoad(Uint8Array.from(d))), Array.from(d), 'as the microKorg holds it after the load');
});

test('SuperNova: no audio input as an oscillator wave (its OS turns it into Saw); the Nova keeps them', async () => {
  const sn = (await load('novation-supernova.js')).obj, nova = (await load('novation-nova.js')).obj;
  const waves = (o) => o.params.filter((p) => p.section === 'osc' && p.label === 'Wave').map((p) => p.options.map((x) => x[1]).join(','));
  assert.deepEqual(waves(sn), ['Square,Saw,Double saw', 'Square,Saw,Double saw', 'Square,Saw,Double saw']);
  assert.ok(waves(nova).every((w) => w.includes('Audio input (2)')));
});

test('JP: the whole patch and its changes go to the temporary patch the page edits (upper or lower)', async () => {
  const { obj } = await load('roland-jp8080.js');
  const ctx = { ...CTX(), deviceId: 0x10 };
  const a = obj.init(), b = Uint8Array.from(a);
  const p = obj.params.find((q) => q.key === 'PATCH_29');
  writeParam(b, p, 10);
  for (const [part, mid] of [['lower', 0x42], ['upper', 0x40]]) {
    obj.target.set(part);
    assert.equal(asMsgs(obj.sendAll.build(a, ctx))[0][8], mid);
    assert.deepEqual(G.changeMessages(obj, a, b, ctx)[0].out[0].slice(6, 10), [0x01, 0x00, mid, 0x29]);
  }
});

// ------------------------------------------------------------------ the generic settings of this row (a small object)
const cc = (n) => (v) => [0xb0, n, v & 0x7f];
function small(cfg = {}, extra = {}) {
  const seen = [];
  const obj = {
    key: 'patch', label: 'Patch', init: () => new Uint8Array(24),
    params: [
      { key: 'mode', label: 'Mode', group: 'A', offset: 0, options: [[0, 'One'], [1, 'Two']], relayout: true, set: (d, v) => { d[0] = v; d[23] = 99; }, send: (v, ctx, to, from) => { seen.push(['mode', !!from]); return from && from[0] !== v ? null : cc(0)(v); } },
      { key: 'x', label: 'X', group: 'A', offset: 1, min: 0, max: 127, send: cc(1) },
      { key: 'y', label: 'Y', group: 'A', offset: 2, min: 0, max: 127, dynamic: (d) => ({ hidden: d[0] === 1 }) },
      { key: 'shadow', label: 'Shadow', group: 'B', offset: 2, min: 0, max: 15, dynamic: (d) => ({ hidden: d[0] === 0 }) }, // the same byte, the other mode
      ...Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, label: `K${i}`, group: 'C', offset: 3 + i, min: 0, max: 127, send: cc(10 + i) })),
    ],
    sendParam: (p, v, to, ctx, from) => { seen.push([p.key, !!from]); return p.key === 'shadow' ? (from && to[0] === 0 ? [] : null) : cc(9)(v); },
    sendAll: { build: (d) => [0xf0, 0x7d, ...Array.from(d.subarray(0, 24)), 0xf7] },
    generator: { normalise: false, ...cfg },
    ...extra,
  };
  return { obj, seen };
}

test('generator: write (results and the change list\'s copy), the sound sent before for send / sendParam, [] covered by others, pad', () => {
  const ctx = CTX();
  // write: the definition's own write of a generated value instead of set() (here: no side effect on byte 23)
  const { obj, seen } = small({ write: (p, d, v) => (p.key === 'mode' ? ((d[0] = v), true) : undefined) });
  const a = obj.init(); a[0] = 0;
  const b = obj.init(); b[0] = 1;
  const kids = G.brood(obj, a, b, 'mix', 16, { random: G.rng(2), ctx });
  assert.ok(kids.some((d) => d[0] === 1) && kids.every((d) => d[23] === 0), 'mode written by write(), not set()');
  // the sound sent before as the last argument; null there: the whole object
  const c = Uint8Array.from(a); c[1] = 5;
  assert.deepEqual(G.changeMessages(obj, a, c, ctx), [{ key: 'x', out: [[0xb0, 1, 5]] }]);
  assert.equal(G.changeMessages(obj, a, b, ctx), null, 'a mode change the definition answers null for (from the sound sent before)');
  assert.ok(seen.some(([k, from]) => k === 'mode' && from));
  // []: the other mode's parameter sends nothing, its byte carried by y's message (sendParam gets from too)
  const y0 = Uint8Array.from(a), y1 = Uint8Array.from(a); y1[2] = 7;
  assert.deepEqual(G.changeMessages(obj, y0, y1, ctx), [{ key: 'y', out: [[0xb0, 9, 7]] }]);
  assert.ok(seen.some(([k, from]) => k === 'y' && from), 'sendParam gets the sound sent before');
  // (since row 62 a parameter hidden in the result is not asked at all: shadow, of the other mode, sends nothing)
  assert.ok(!seen.some(([k, from]) => k === 'shadow' && from));
  // pad: dynamic knobs the definition lists; one hidden in the sound is left alone
  assert.deepEqual(G.padParams(obj).filter((p) => /^[xys]/.test(p.key)).map((p) => p.key), ['x']);
  const { obj: withPadKnobs } = small({ pad: ['y', 'shadow'] });
  assert.deepEqual(G.padParams(withPadKnobs).filter((p) => /^[xys]/.test(p.key)).map((p) => p.key), ['x', 'y', 'shadow']);
  const padded = G.withPad(withPadKnobs, a, [['shadow', 1], ['y', 1]], { ctx });
  assert.equal(padded[2], 127, 'y set, shadow (hidden in mode One) left alone');
});

// ------------------------------------------------------------------ the Generator page (fake DOM)
async function page(def, obj, { client = {} } = {}) {
  const sent = [];
  const g = new Emitter();
  Object.assign(g, {
    def, entry: { model: obj.key }, ctx: { ...CTX(), deviceId: 0x10 }, objectData: { [obj.key]: obj.init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
    busy: [], setBusy() {}, error: (e) => { throw e; }, connected: true, setSlotName() {},
    client: { pending: 0, on() {}, off() {}, sendNow: (b) => sent.push(Array.from(b)), send: async (b) => { sent.push(Array.from(b)); }, ...client },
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
async function slide(root, pct) {
  const slider = root.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'range')[0];
  slider.value = String(pct); slider.dispatchEvent(new Event('input'));
  await settle(40);
}

for (const [file, knob, isWhole, isChange] of [
  ['korg-ms2000.js', 't1_15', (m) => m[4] === 0x40, (m) => m[4] === 0x41],
  ['korg-microkorg.js', 't1_15', (m) => m[4] === 0x40, null],
  ['access-virus-c.js', 's40', (m) => m[6] === 0x10, (m) => m[6] === 0x70 || m[6] === 0x71],
]) {
  test(`Generator page (fake DOM) on ${file}: its parts, a brood, Play, the morpher's sends`, async () => {
    const restore = installFakeDom();
    try {
      const { def, obj } = await load(file);
      const { g, root, view, sent } = await page(def, obj);
      const keeps = root.findAll((e) => e.tagName === 'LABEL' && e.classList.contains('gen-keep')).map((e) => e.textContent.trim());
      assert.deepEqual(keeps, G.genesOf(obj).parts.map((p) => p.label));
      const rows = await generate(root);
      assert.equal(rows.length, 16);
      sent.length = 0;
      rows[1].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play')[0].click();
      assert.ok(sent.some(isWhole), 'Play sends the whole object');
      // the morpher between the page's sound and the same with one knob far away
      const p = obj.params.find((q) => q.key === knob);
      pick(root, 'Mother (A)', `${obj.page} page`).click();
      const b = Uint8Array.from(g.objectData[obj.key]);
      writeParam(b, p, readParam(b, p) > (p.max + (p.min ?? 0)) / 2 ? p.min ?? 0 : p.max);
      g.objectData[obj.key] = b;
      pick(root, 'Father (B)', `${obj.page} page`).click();
      sent.length = 0;
      await slide(root, 30);
      assert.equal(sent.filter(isWhole).length, 1, 'the first move: the whole object');
      sent.length = 0;
      await slide(root, 70);
      if (isChange) assert.ok(sent.length && sent.every((m) => !isWhole(m)) && sent.some(isChange), 'then the change as its parameter message');
      else assert.ok(sent.length === 1 && isWhole(sent[0]), 'then the whole object again (send all)');
      view.destroy();
    } finally { restore(); }
  });
}

test('Generator page: shorter \'time\' counts the definition\'s pause after a message (def.gapAfter)', async () => {
  const restore = installFakeDom();
  try {
    const timed = async (gapAfter) => {
      const { obj } = small({ shorter: 'time' }, { page: 'Patch' });
      obj.sendAll = { build: (d) => [0xf0, 0x7d, ...Array.from(d.subarray(0, 24)), 0xf7] }; // 26 bytes
      const { g, root, view, sent } = await page({ minGap: 0, gapAfter }, obj, { s: { minGap: 0, bytesPerSecond: 3125 } });
      pick(root, 'Mother (A)', 'Patch page').click();
      const b = Uint8Array.from(g.objectData.patch);
      for (let i = 0; i < 12; i++) b[3 + i] = 100; // 12 changes: 36 bytes (11.5 ms) against the whole 26 (8.3 ms)
      g.objectData.patch = b;
      pick(root, 'Father (B)', 'Patch page').click();
      await slide(root, 10);
      sent.length = 0;
      await slide(root, 90);
      view.destroy();
      return sent;
    };
    assert.ok((await timed(undefined)).every((m) => m[0] === 0xf0), 'no pause after: the whole object is quicker');
    assert.ok((await timed((m) => (m[0] === 0xf0 ? 100 : 0))).every((m) => m[0] === 0xb0), 'the unit pauses 100 ms after the whole object: the changes');
  } finally { restore(); }
});
