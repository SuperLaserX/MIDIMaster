// The generator on the Yamaha DX family voice editors (queue row 59): each voice's Generator settings (its parts as the
// Voice tab's cards, Algorithm first, and one part per operator tab; what is left alone: the operator switches, the
// name, the bytes a model does not keep or use), the algorithm handling ("Keep operator roles": an operator's settings
// only from a sound in which it is a carrier, or a modulator, as in the result's algorithm; the algorithm made first),
// the DX9's eight algorithms, the DX7II's DX7 Ams, the send path (the whole voice when it is quicker than the
// parameter changes; the DX21 always whole) and the Generator page itself (fake DOM) on the DX7, DX7II and TX81Z. The
// generic settings this row added (first, allow, options, range values, shorter 'time') are checked on a small object.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as G from '../js/devices/generic/generator.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseBulk, parseParamChange } from '../js/devices/defs/yamaha-dx-sysex.js';
import { ALGORITHMS } from '../js/devices/defs/yamaha-dx-voice.js';
import { ALGORITHMS4 } from '../js/devices/defs/yamaha-dx4.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';

const CTX = () => ({ channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set(), settings: {} });
const SIX = ['Algorithm', 'LFO', 'Pitch EG', 'Voice'];
const OPS6 = ['OP1', 'OP2', 'OP3', 'OP4', 'OP5', 'OP6'];
const OPS4 = ['OP1', 'OP2', 'OP3', 'OP4'];
const ACED = ['Key mode', 'Pitch bend', 'Portamento', 'Controllers'];
const SW6 = OPS6.map((o) => `${o.toLowerCase()}_on`);
const SW4 = OPS4.map((o) => `${o.toLowerCase()}_on`);
// id, definition file, the parts (labels), parameters left alone besides the name, the send mode, the voice bulk's format
const UNITS = [
  ['yamaha-dx7', 'yamaha-dx7.js', [...SIX, ...OPS6, 'Name'], SW6, 'auto', 0],
  ['yamaha-tx7', 'yamaha-tx7.js', [...SIX, ...OPS6, 'Name'], SW6, 'auto', 0],
  ['yamaha-dx9', 'yamaha-dx9.js', ['Algorithm', 'LFO', 'Voice', 'OP3', 'OP4', 'OP5', 'OP6', 'Name'], [...SW6, 'op1_tl', 'op2_r1', 'op3_bp', 'op6_kvs', 'lfks', 'pr1', 'pl4'], 'auto', 0],
  ['yamaha-dx5', 'yamaha-dx5.js', [...SIX, ...OPS6, 'Name'], SW6, 'auto', 0],
  ['yamaha-tx816', 'yamaha-tx816.js', [...SIX, ...OPS6, 'Name'], SW6, 'auto', 0],
  ['yamaha-dx7ii', 'yamaha-dx7ii.js', [...SIX, ...ACED, ...OPS6, 'Name'], SW6, 'auto', 0],
  ['yamaha-dx7s', 'yamaha-dx7s.js', [...SIX, ...ACED, ...OPS6, 'Name'], SW6, 'auto', 0],
  ['yamaha-tx802', 'yamaha-tx802.js', [...SIX, ...ACED, ...OPS6, 'Name'], [...SW6, 'udtn', 'pbm', 'fc2_vol', 'mc_pmod'], 'auto', 0],
  ['yamaha-tx81z', 'yamaha-tx81z.js', ['Algorithm', 'LFO', 'Play mode', 'Controllers', 'Voice', ...OPS4, 'Name'], [...SW4, 'op1_shft', 'ch', 'pr1', 'pl3'], 'auto', 3],
  ['yamaha-dx11', 'yamaha-dx11.js', ['Algorithm', 'LFO', 'Play mode', 'Controllers', 'After touch', 'Pitch EG', 'Voice', ...OPS4, 'Name'], [...SW4, 'op1_shft', 'ch'], 'auto', 3],
  ['yamaha-dx21', 'yamaha-dx21.js', ['Algorithm', 'LFO', 'Play mode', 'Controllers', 'Pitch EG', 'Voice', ...OPS4, 'Name'], SW4, 'all', 3],
  ['yamaha-dx100', 'yamaha-dx100.js', ['Algorithm', 'LFO', 'Play mode', 'Controllers', 'Voice', ...OPS4, 'Name'], [...SW4, 'po', 'ch', 'fcvol', 'pr1'], 'auto', 3],
];
const load = async (file) => { const mod = await import(`../js/devices/defs/${file}`); return { mod, def: mod.default, voice: mod.default.objects.find((o) => o.generator) }; };
const asMsgs = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);

/** The algorithm table, its byte and an operator's output level parameter of a voice object (6 or 4 operators). */
function family(voice) {
  const six = voice.params.some((p) => p.key === 'als');
  return six
    ? { algs: ALGORITHMS, at: 134, key: 'als', ops: 6, tl: (n) => `op${n}_tl`, x: 0, y: 31 }
    : { algs: ALGORITHMS4, at: 52, key: 'alg', ops: 4, tl: (n) => `op${n}_out`, x: 0, y: 7 };
}
const carrier = (F, d, op) => F.algs[d[F.at]].carriers.includes(op);

for (const [id, file, partLabels, left, mode, format] of UNITS) {
  test(`${id} generator: the parts, what is left alone, the algorithm first, operator roles, the send path`, async () => {
    const { voice } = await load(file);
    const ctx = CTX();
    const cfg = G.generatorOf(voice);
    assert.equal(voice.key, 'voice');
    const { genes, parts, partOf, order } = G.genesOf(voice);
    assert.deepEqual(parts.map((p) => p.label), partLabels);
    assert.deepEqual(genes.filter((p) => partOf.get(p.key) === 'other').map((p) => p.key), [], 'every generated parameter in one of the parts');
    for (const k of left) { assert.ok(voice.params.some((p) => p.key === k), k); assert.ok(!genes.some((p) => p.key === k), `${k} left alone`); }
    assert.ok(!genes.some((p) => p.hidden || p.readOnly), 'hidden (name characters) and read-only bytes left alone');
    const F = family(voice);
    assert.equal(order[0].key, F.key, 'the algorithm is made first');
    assert.equal(G.sendMode(voice), mode);
    if (mode === 'auto') assert.equal(cfg.shorter, 'time', 'the whole voice when it is quicker to send');
    assert.deepEqual(G.optionsOf(voice), { roles: true }, 'Keep operator roles: on');

    // the whole voice: one voice bulk (with the additional data before it on the models that have it)
    const a = voice.init();
    const whole = asMsgs(voice.sendAll.build(a, ctx));
    assert.equal(whole.filter((m) => parseBulk(m)?.format === format && parseBulk(m).ok).length, 1, 'one voice bulk');

    // two parents on algorithms with other carriers; each operator's output level tells whose it is
    const pa = Uint8Array.from(a), pb = Uint8Array.from(a);
    pa[F.at] = F.x; pb[F.at] = F.y;
    const tl = (n) => voice.params.find((p) => p.key === F.tl(n));
    const ops = Array.from({ length: F.ops }, (_, i) => i + 1).filter((n) => genes.includes(tl(n)));
    for (const n of ops) { writeParam(pa, tl(n), 10 + n); writeParam(pb, tl(n), 50 + n); }
    const differ = ops.filter((n) => carrier(F, pa, n) !== carrier(F, pb, n));
    assert.ok(differ.length >= 2, 'operators with another role in the other algorithm');
    let crossed = 0;
    for (let s = 1; s <= 24; s++) {
      for (const how of ['mix', 'mutate']) {
        const d = G.child(voice, pa, pb, how, { random: G.rng(s), ctx });
        assert.ok([pa[F.at], pb[F.at]].includes(d[F.at]), 'the algorithm is a parent\'s');
        const own = d[F.at] === pa[F.at] ? pa : pb;
        for (const n of differ) assert.equal(readParam(d, tl(n)), readParam(own, tl(n)), `${how} seed ${s}: OP${n} from the parent whose algorithm the child has`);
      }
      // off: an operator may come from the other parent
      const d = G.child(voice, pa, pb, 'mix', { random: G.rng(s), ctx, options: { roles: false } });
      const other = d[F.at] === pa[F.at] ? pb : pa;
      if (differ.some((n) => readParam(d, tl(n)) === readParam(other, tl(n)))) crossed++;
    }
    assert.ok(crossed > 0, 'with Keep operator roles off, operators cross over');
    // the morpher: such an operator follows the algorithm, changing half way
    for (const t of [0.25, 0.75]) {
      const d = G.child(voice, pa, pb, 'morph', { t, keep: ['name'], ctx });
      for (const n of differ) assert.equal(readParam(d, tl(n)), readParam(t < 0.5 ? pa : pb, tl(n)), `morph ${t}: OP${n}`);
    }
    // the patch maker: the algorithm (the first part) from A; an operator with another role in B stays A's
    const choice = Object.fromEntries(parts.map((p) => [p.key, /^op\d$/.test(p.key) ? 'b' : 'a']));
    const skipped = new Set();
    const pm = G.patchMaker(voice, pa, { a: pa, b: pb }, choice, { ctx, skipped });
    assert.equal(pm[F.at], pa[F.at]);
    for (const n of ops) assert.equal(readParam(pm, tl(n)), readParam(differ.includes(n) ? pa : pb, tl(n)), `patch maker OP${n}`);
    assert.deepEqual([...skipped].sort(), differ.map((n) => `op${n}`).sort(), 'the parts kept are reported');
    const free = G.patchMaker(voice, pa, { a: pa, b: pb }, choice, { ctx, options: { roles: false } });
    for (const n of ops) assert.equal(readParam(free, tl(n)), readParam(pb, tl(n)), `roles off: OP${n} from B`);

    // results: every operator on (a voice as the unit loads it), the voice bulk still taken
    const r = G.child(voice, a, a, 'random', { random: G.rng(59), ctx });
    for (const k of left.filter((x) => /_on$/.test(x))) assert.equal(readParam(r, voice.params.find((p) => p.key === k)), 1, `${k}: on`);
    assert.ok(asMsgs(voice.sendAll.build(r, ctx)).some((m) => parseBulk(m)?.format === format));
    // one change: its own parameter change
    const b = Uint8Array.from(a);
    const p = tl(ops[0]);
    writeParam(b, p, readParam(a, p) === 99 ? 98 : 99);
    const list = G.changeMessages(voice, a, b, ctx);
    assert.equal(list.length, 1);
    assert.ok(list[0].out.some((m) => parseParamChange(m)), `${p.key}: a parameter change`);
  });
}

test('DX9 generator: random voices on its eight algorithms; the DX7 settings it does not use left alone', async () => {
  const { mod, voice } = await load('yamaha-dx9.js');
  const a = voice.init();
  const seen = new Set();
  for (let s = 1; s <= 40; s++) {
    const d = G.child(voice, a, a, 'random', { random: G.rng(s), ctx: CTX() });
    assert.ok(mod.DX9_ALGS.includes(d[134]), `seed ${s}: algorithm ${d[134] + 1}`);
    seen.add(d[134]);
    for (let i = 0; i < 145; i++) if (!mod.DX9_PARAMS.has(i)) assert.equal(d[i], a[i], `seed ${s}: byte ${i} (not used by the DX9)`);
  }
  assert.ok(seen.size >= 6, 'the eight algorithms are all reachable');
});

test('DX7II / DX7s generator: the DX7 voice\'s Ams follows the additional Ams as the unit makes it from memory', async () => {
  for (const [file, rule] of [['yamaha-dx7ii.js', (ams7, ams) => ams === Math.min(3, ams7)], ['yamaha-dx7s.js', (ams7, ams) => ams7 <= 3 || ams === ams7]]) {
    const { voice } = await load(file);
    const a = voice.init();
    for (let s = 1; s <= 10; s++) {
      const d = G.child(voice, a, a, 'random', { random: G.rng(s), ctx: CTX() });
      for (let op = 1; op <= 6; op++) {
        const ams7 = readParam(d, voice.params.find((p) => p.key === `op${op}_ams7`));
        const ams = readParam(d, voice.params.find((p) => p.key === `op${op}_ams`));
        assert.ok(rule(ams7, ams), `${file} seed ${s} OP${op}: Ams ${ams7}, DX7 Ams ${ams}`);
      }
    }
  }
});

test('DX21 generator: the whole voice each time, with SINGLE and EDIT pressed first when needed', async () => {
  const { voice } = await load('yamaha-dx21.js');
  const ctx = CTX();
  const first = asMsgs(voice.sendAll.build(voice.init(), ctx));
  assert.ok(first.length > 2 && first[0][3] === 0x08, 'panel switches (SINGLE, EDIT) first');
  const again = asMsgs(voice.sendAll.build(voice.init(), ctx));
  assert.equal(again.filter((m) => parseBulk(m)?.format === 3).length, 1);
  assert.ok(!again.some((m) => m[3] === 0x08), 'already in EDIT: no switches');
});

test('DX7II family and DX11: what the emulator check of generated voices found (Ams links, fractional locks, Fix Range in RATIO)', async () => {
  const ctx = CTX();
  // DX7s: a change of the DX7 voice's Ams sets the additional A mod sens. on the unit: the editor sends that again after it
  {
    const { voice } = await load('yamaha-dx7s.js');
    const d = voice.init();
    const ams = voice.params.find((p) => p.key === 'op2_ams');
    d[156 + 10] = 5; // OP2's additional Ams
    const out = asMsgs(voice.sendParam(ams, 1, d, ctx)).map(parseParamChange);
    assert.deepEqual(out.map((m) => [m.group, m.num]), [[0, 4 * 21 + 14], [6, 10]], 'the DX7 Ams, then the additional Ams');
    assert.equal(out[1].value, 5);
    assert.equal(ams.after, undefined);
  }
  // DX7II / TX802: either Ams sets the other; the editor shows both as the unit makes them, a generated voice holds them so
  for (const file of ['yamaha-dx7ii.js', 'yamaha-tx802.js']) {
    const { voice } = await load(file);
    const d = voice.init();
    const ams = voice.params.find((p) => p.key === 'op1_ams'), ams7 = voice.params.find((p) => p.key === 'op1_ams7');
    assert.equal(asMsgs(voice.sendParam(ams, 2, d, ctx)).length, 1, `${file}: one message`);
    ams.after(d, 2); assert.equal(d[156 + 11], 2, `${file}: the additional Ams follows the DX7 Ams`);
    ams7.after(d, 6); assert.equal(d[5 * 21 + 14], 3, `${file}: the DX7 Ams follows the additional Ams, at most 3`);
    for (let s = 1; s <= 5; s++) {
      const r = G.child(voice, voice.init(), voice.init(), 'random', { random: G.rng(s), ctx });
      for (let op = 1; op <= 6; op++) assert.equal(r[(6 - op) * 21 + 14], Math.min(3, r[156 + 12 - op]), `${file} seed ${s} OP${op}`);
    }
  }
  // DX7II: from a voice with OP1 in fractional scaling, its level and scaling cannot go as changes (the whole voice)
  {
    const { voice } = await load('yamaha-dx7ii.js');
    const a = voice.init(), b = Uint8Array.from(a);
    a[156 + 5] = 1; // OP1 Scaling mode: fractional
    b[5 * 21 + 8] = (a[5 * 21 + 8] + 10) % 100; // OP1 Bp
    assert.equal(G.changeMessages(voice, a, b, ctx), null, 'from fractional: the whole voice');
    assert.ok(G.changeMessages(voice, b, a, ctx)?.length, 'into fractional: the changes (the level goes before the mode)');
  }
  // DX11: a Fix Range change in RATIO sends the whole voice (it ignores the change itself); with FIX on, the change
  {
    const { voice } = await load('yamaha-dx11.js');
    const d = voice.init();
    const rg = voice.params.find((p) => p.key === 'op3_fixrg'), fix = voice.params.find((p) => p.key === 'op3_fix');
    writeParam(d, fix, 0);
    assert.ok(asMsgs(voice.sendParam(rg, 4, d, ctx)).some((m) => parseBulk(m)?.format === 3), 'RATIO: the whole voice');
    writeParam(d, fix, 1);
    assert.ok(parseParamChange(asMsgs(voice.sendParam(rg, 4, d, ctx))[0]), 'FIX: its parameter change');
  }
});

// ------------------------------------------------------------------ the generic settings this row added
function small(extra = {}) {
  return {
    key: 'v', label: 'Voice', init: () => new Uint8Array(4),
    params: [
      { key: 'alg', label: 'Alg', group: 'A', offset: 0, options: [[0, '1'], [1, '2'], [2, '3'], [3, '4']] },
      { key: 'x', label: 'X', group: 'B', offset: 1, min: 0, max: 99 },
      { key: 'y', label: 'Y', group: 'B', offset: 2, min: 0, max: 99 },
    ],
    generator: { first: ['alg'], options: [{ key: 'same', label: 'Same', on: true }], allow: (p, src, d, { options }) => !options.same || p.key !== 'x' || src[0] === d[0], ...extra },
  };
}

test('generator settings: first, allow with options, range values for a list', () => {
  const obj = small();
  assert.deepEqual(G.genesOf(obj).order.map((p) => p.key), ['alg', 'x', 'y'], 'first: made before the rest');
  assert.deepEqual(G.optionsOf(obj), { same: true });
  assert.deepEqual(G.optionsOf(obj, { same: false }), { same: false });
  const ranged = small({ range: (p) => (p.key === 'alg' ? { values: [1, 3] } : null) });
  const a = Uint8Array.from([0, 10, 10, 0]), b = Uint8Array.from([2, 90, 90, 0]);
  for (let s = 1; s < 30; s++) {
    const d = G.child(obj, a, b, 'mix', { random: G.rng(s) });
    assert.equal(d[1], d[0] === 0 ? 10 : 90, 'x only from the parent with the child\'s alg');
    const r = G.child(ranged, a, a, 'random', { random: G.rng(s) });
    assert.ok([1, 3].includes(r[0]), `random alg ${r[0]} in the values`);
    assert.ok([1, 3].includes(G.child(ranged, a, b, 'mix', { random: G.rng(s) })[0]), 'a parent\'s value outside them: the nearest');
  }
  // the patch maker: x from b refused while alg is a's (reported), allowed with the option off
  const skipped = new Set();
  const pm = G.patchMaker(obj, a, { a, b }, { 'group:A': 'a', 'group:B': 'b' }, { skipped });
  assert.deepEqual([pm[1], pm[2]], [10, 90]);
  assert.deepEqual([...skipped], ['group:B']);
  assert.equal(G.patchMaker(obj, a, { a, b }, { 'group:A': 'a', 'group:B': 'b' }, { options: { same: false } })[1], 90);
  // a parent refused for both: the mother's value
  const none = small({ allow: (p) => p.key !== 'y' });
  assert.equal(G.child(none, a, b, 'mix', { random: G.rng(1) })[2], 10);
});

// ------------------------------------------------------------------ the Generator page (fake DOM) on three of them
async function page(file) {
  const { def, voice } = await load(file);
  const sent = [];
  const g = new Emitter();
  Object.assign(g, {
    def, entry: { model: file }, ctx: CTX(), objectData: { voice: voice.init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
    busy: [], setBusy(n, t) { this.busy.push(n ? t : null); }, error: (e) => { throw e; }, connected: true, setSlotName() {},
    client: { pending: 0, s: { minGap: 60, bytesPerSecond: 3125 }, on() {}, off() {}, sendNow: (b) => sent.push(Array.from(b)), send: async (b) => { sent.push(Array.from(b)); } },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
  });
  const { generatorView } = await import('../js/devices/generic/views/generator.js');
  const root = document.createElement('div');
  const view = generatorView(root, g, {}, voice);
  return { voice, g, root, view, sent };
}
const kidsOf = (root) => root.findAll((e) => e.tagName === 'TR' && e.parentNode?.parentNode?.classList?.contains('gen-kids'));
const pagePick = (root, which) => root.findAll((e) => e.classList?.contains('gen-parent') && e.textContent.startsWith(which))[0]
  .findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Voice page')[0];
async function slide(root, pct) {
  const slider = root.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'range')[0];
  slider.value = String(pct); slider.dispatchEvent(new Event('input'));
  await settle(40);
}
const isVoice = (m) => [0, 3].includes(parseBulk(m)?.format);

for (const [file, knob] of [['yamaha-dx7.js', 'op1_tl'], ['yamaha-dx7ii.js', 'op2_tl'], ['yamaha-tx81z.js', 'op1_out']]) {
  test(`Generator page (fake DOM) on ${file}: Keep operator roles, its parts, a brood, Play, the morpher's sends`, async () => {
    const restore = installFakeDom();
    try {
      const { voice, g, root, view, sent } = await page(file);
      const opt = root.findAll((e) => e.tagName === 'LABEL' && e.classList.contains('gen-option'));
      assert.deepEqual(opt.map((e) => e.textContent.trim()), ['Keep operator roles']);
      assert.equal(opt[0].findAll((e) => e.tagName === 'INPUT')[0].checked, true);
      const keeps = root.findAll((e) => e.tagName === 'LABEL' && e.classList.contains('gen-keep')).map((e) => e.textContent.trim());
      assert.deepEqual(keeps, G.genesOf(voice).parts.map((p) => p.label));
      const how = root.findAll((e) => e.tagName === 'SELECT' && e.attributes['aria-label'] === 'How')[0];
      how.value = 'random'; how.dispatchEvent(new Event('change'));
      byText(root, 'button', 'Generate').click();
      const rows = kidsOf(root);
      assert.equal(rows.length, 16);
      sent.length = 0;
      rows[1].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play')[0].click();
      assert.equal(sent.filter(isVoice).length, 1, 'Play sends the voice');
      // the morpher between the page's voice and the same with one level changed: the whole voice once, then that
      // level as a parameter change (quicker than the voice)
      const p = voice.params.find((q) => q.key === knob);
      pagePick(root, 'Mother (A)').click();
      const b = Uint8Array.from(g.objectData.voice);
      writeParam(b, p, readParam(b, p) > 50 ? 0 : 99);
      g.objectData.voice = b;
      pagePick(root, 'Father (B)').click();
      sent.length = 0;
      await slide(root, 30);
      assert.equal(sent.filter(isVoice).length, 1, 'the first move: the whole voice');
      sent.length = 0;
      await slide(root, 70);
      assert.ok(sent.length >= 1 && sent.every((m) => parseParamChange(m)), 'then the level as a parameter change');
      // between two random children: many changes, the whole voice is quicker
      kidsOf(root)[2].findAll((e) => e.textContent === 'As A')[0].click();
      kidsOf(root)[5].findAll((e) => e.textContent === 'As B')[0].click();
      await slide(root, 20);
      sent.length = 0;
      await slide(root, 80);
      assert.equal(sent.filter(isVoice).length, 1, 'many changes: the whole voice');
      assert.ok(sent.length <= 3, `a few messages, not one per parameter (${sent.length})`);
      // the patch maker builds and plays
      sent.length = 0;
      root.findAll((e) => e.tagName === 'BUTTON' && /^Build/.test(e.textContent))[0].click();
      assert.equal(sent.filter(isVoice).length, 1);
      view.destroy();
    } finally { restore(); }
  });
}
