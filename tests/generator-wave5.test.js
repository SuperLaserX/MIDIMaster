// The generator on queue row 62's editors: the V-Synth XT (and its VC-1 / VC-2 engines), the SYSTEM-8 and its PLUG-OUT
// editors, and the effects units. A table of each editor's Generator settings (parts, what is left alone, the send
// path) and children through each editor's .syx; the effects programs' algorithm rules (fx-generator.js: the algorithm
// first and its own part, "Same algorithm only", per block on the Quadraverb 2); the V-Synth's lighter results and
// morphs (zones out of the result's key ranges kept, each changed block's span as one DT1); the SYSTEM-8's fine values
// within their panel value's step; generated sounds held as sent by each simulator (the demo units: whole, then the
// changes as the page sends them); the page (fake DOM) on the V-Synth, the Wedge and the Intellifex.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as G from '../js/devices/generic/generator.js';
import { readParam, writeParam, paramRange, controlKind, listOptions } from '../js/core/model/memmap.js';
import { sysexMessages } from '../js/core/midi/smf.js';
import { loadDef } from '../js/devices/registry.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';

const CTX = () => ({ channel: 0, deviceId: 0x10, data: {}, names: {}, loaded: new Set(), settings: {} });
const asMsgs = (out) => (!out?.length ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);
const viewOf = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, CTX()) } : p);
const inRange = (v, x) => (['select', 'cc', 'switch'].includes(controlKind(v)) ? listOptions(v).some((o) => o[0] === x) : x >= paramRange(v).min && x <= paramRange(v).max);
const genObj = async (id) => { const def = await loadDef(id); return { def, obj: def.objects.find((o) => o.generator) }; };

const S8 = (p) => p.group === 'Off the panel' || p.group === 'Notes and rating' || /^x_mod_(id|prm)_\d$/.test(p.key);
const FX_SAME = ['same'];
const MIDI_CTRL = 108; // the EFX-10's MIDI controller assignments (4 per algorithm), left alone
// id, object, parts, first part, send mode, shorter, generated parameters, options, left alone (besides the generic rules)
const TABLE = [
  ['roland-vsynth-xt', 'patch', 23, 'Common', 'auto', 'time', 5761, ['used'], (p) => p.name === 'Patch Category' || p.name === 'Current Zone'],
  ['roland-vsynth-xt-vc1', 'patch', 8, 'Patch', 'auto', 'time', 313, [], (p) => p.group === 'MIDI' || p.group === 'Edit select'],
  ['roland-vsynth-xt-vc2', 'patch', 6, 'Common', 'auto', 'time', 196, [], null],
  ['roland-system8', 'patch', 21, 'LFO', 'auto', 'time', 698, [], S8],
  ['roland-system8-jupiter8', 'patch', 28, 'LFO', 'auto', 'time', 671, [], S8],
  ['roland-system8-sh101', 'patch', 20, 'MODULATOR', 'auto', 'time', 672, [], S8],
  ['roland-system8-juno106', 'patch', 26, 'LFO', 'auto', 'time', 655, [], S8],
  ['roland-system8-jx3p', 'patch', 28, 'LFO', 'auto', 'time', 661, [], S8],
  ['roland-system8-juno60', 'patch', 26, 'LFO', 'auto', 'time', 656, [], S8],
  ['roland-system8-jupiter4', 'patch', 23, 'LFO', 'auto', 'time', 655, [], S8],
  ['roland-system8-promars', 'patch', 20, 'LFO', 'auto', 'time', 678, [], S8],
  ['roland-system8-sh2', 'patch', 23, 'MODULATOR', 'auto', 'time', 679, [], S8],
  ['roland-system8-system100', 'patch', 29, 'LFO-1', 'auto', 'time', 701, [], S8],
  ['alesis-wedge', 'effect', 8, 'Configuration', 'auto', 'time', 25, FX_SAME, (p) => p.key === 'position'],
  ['alesis-midiverb4', 'effect', 6, 'Configuration', 'auto', undefined, 17, FX_SAME, (p) => p.key === 'position'],
  ['alesis-quadraverb', 'effect', 10, 'Configuration', 'auto', 'time', 89, FX_SAME, null],
  ['alesis-quadraverb-plus', 'effect', 14, 'Configuration', 'auto', 'time', 142, FX_SAME, (p) => p.key === 'b69'],
  ['alesis-quadraverb-gt', 'effect', 15, 'Configuration', 'auto', 'time', 176, FX_SAME, (p) => p.key === 'b69'],
  ['alesis-quadraverb2', 'effect', 21, 'Block 1', 'auto', 'time', 368, FX_SAME, null],
  ['rocktron-intellifex', 'effect', 17, 'Configuration', 'none', undefined, 230, FX_SAME, null],
  ['alesis-midiverb3', 'effect', 6, 'Configuration', 'auto', 'time', 12, FX_SAME, null],
  ['art-multiverb-alpha2', 'effect', 39, 'Chain', 'auto', undefined, 194, FX_SAME, null],
  ['art-multiverb-alpha2-se', 'effect', 39, 'Chain', 'auto', undefined, 194, FX_SAME, null],
  ['viscount-efx10', 'effect', 49, 'Algorithm', 'params', undefined, 546 - MIDI_CTRL, FX_SAME, (p) => p.group === 'MIDI CTRL'],
  ['lexicon-lxp15', 'effect', 11, 'Algorithm', 'params', undefined, 131, FX_SAME, null],
  ['lexicon-lxp1', 'effect', 8, 'Algorithm', 'auto', 'time', 102, FX_SAME, null],
  ['lexicon-lxp5', 'effect', 14, 'Algorithm', 'auto', 'time', 63, FX_SAME, null],
  ['digitech-dsp256', 'effect', 10, 'Configuration', 'into', undefined, 340, FX_SAME, null],
  ['digitech-dsp256xl', 'effect', 13, 'Configuration', 'into', undefined, 346, FX_SAME, null],
  ['digitech-dsp128plus', 'effect', 2, 'Configuration', 'into', undefined, 144, FX_SAME, null],
];
// left off (see the report): a multi-channel graphic EQ, and a program of two knob offsets on a preset
const OFF = ['digitech-meq', 'alesis-microverb4'];

for (const [id, key, nParts, first, mode, shorter, count, options, left] of TABLE) {
  test(`${id} generator: parts, what is left alone, the send path, children through the .syx`, async () => {
    const { def, obj } = await genObj(id);
    const ctx = CTX();
    assert.equal(obj?.key, key);
    const cfg = G.generatorOf(obj);
    const { genes, parts, partOf } = G.genesOf(obj);
    assert.equal(parts.length, nParts, parts.map((p) => p.label).join(' | '));
    assert.equal(parts[0].label, first);
    assert.deepEqual(genes.filter((p) => partOf.get(p.key) === 'other').map((p) => p.key), [], 'every generated parameter in one of the parts');
    assert.equal(genes.length, count);
    assert.equal(G.sendMode(obj), mode);
    assert.equal(cfg.shorter, shorter);
    assert.deepEqual((cfg.options || []).map((o) => o.key), options);
    if (mode === 'none') assert.ok(cfg.note, 'a note says why nothing is played');
    if (mode === 'into') assert.ok(cfg.note && cfg.playInto.read && cfg.playInto.write, 'a note says where Play writes (playInto, queue row 62a)');
    const alone = left ? obj.params.filter(left) : [];
    if (left) assert.ok(alone.length, 'the editor has the values left alone');
    for (const p of alone) assert.ok(!G.isGene(obj, p), `${p.key} left alone`);
    // children: the same length, read back whole through the editor's .syx, recognised
    const a = obj.init();
    const r1 = G.child(obj, a, a, 'random', { random: G.rng(62), ctx });
    const r2 = G.child(obj, a, a, 'random', { random: G.rng(63), ctx });
    const kids = [r1, r2, G.child(obj, r1, r2, 'mix', { random: G.rng(64), ctx, options: { same: false } }), G.child(obj, r1, r2, 'mutate', { random: G.rng(65), spread: 0.1, ctx }),
      G.child(obj, r1, r2, 'morph', { t: 0.4, ctx }), G.patchMaker(obj, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })];
    // the .syx round trip where the editor's .syx reads back a whole object (the LXP-5 / LXP-15 write parameter messages)
    const syx = (d) => sysexMessages(Uint8Array.from(asMsgs(obj.toSyx(d, ctx)).flat()));
    const whole = !!obj.fromSyx(syx(a), ctx);
    for (const d of kids) {
      assert.equal(d.length, a.length);
      const msgs = syx(d);
      if (def.recognise) assert.ok(msgs.some((m) => def.recognise(m)), 'recognised');
      if (whole) assert.deepEqual(Array.from(obj.fromSyx(msgs, ctx)), Array.from(d), 'the .syx round trip keeps every byte');
      // (the edit position is written by each page's after(), as the unit moves it)
      for (const p of alone) if (!p.readOnly && !p.hidden && p.key !== 'position') assert.equal(readParam(d, viewOf(p, d)), readParam(d === r1 || d === r2 ? a : r1, viewOf(p, d === r1 || d === r2 ? a : r1)), `${p.key} kept`);
      for (const p of genes) { const v = viewOf(p, d); if (!v.hidden) assert.ok(inRange(v, readParam(d, v)), `${p.key} in range`); }
    }
  });
}

test('effects units left off: no program generator (a graphic EQ, two knob offsets on a preset)', async () => {
  for (const id of OFF) assert.equal((await loadDef(id)).objects.some((o) => o.generator), false, id);
});

// ------------------------------------------------------------------ the effects programs' algorithm rules
test('Wedge: the configuration first and its own part; "Same configuration only"; Keep; the Patch Maker reports what it kept', async () => {
  const { obj } = await genObj('alesis-wedge');
  const W = await import('../js/devices/defs/alesis-wedge.js');
  const ctx = CTX();
  const a = W.startProgram(20); // LARGE HALL
  const b = W.startProgram(8);
  assert.notEqual(a[1], b[1], 'two configurations');
  const { order } = G.genesOf(obj);
  assert.equal(order[0].key, 'config', 'made first');
  const pages = obj.params.filter((p) => /^p\d+$/.test(p.key));
  const shown = (d) => pages.filter((p) => !viewOf(p, d).hidden);
  for (let s = 1; s <= 20; s++) {
    const d = G.child(obj, a, b, 'mix', { random: G.rng(s), ctx });
    const from = d[1] === a[1] ? a : b;
    for (const p of shown(d)) assert.equal(readParam(d, p), readParam(from, p), `seed ${s}: ${p.key} from the parent with the child's configuration`);
    const kept = G.child(obj, a, b, 'mix', { random: G.rng(s), keep: ['algorithm'], ctx });
    assert.equal(kept[1], a[1], 'Keep Configuration: the mother\'s');
  }
  // the morpher: A's values up to half way, then B's
  for (const t of [0.2, 0.45]) { const d = G.child(obj, a, b, 'morph', { t, keep: ['name'], ctx }); assert.deepEqual(Array.from(d.slice(1, 38)), Array.from(a.slice(1, 38)), `t ${t}`); }
  for (const t of [0.55, 0.9]) { const d = G.child(obj, a, b, 'morph', { t, keep: ['name'], ctx }); for (const p of shown(d)) assert.equal(readParam(d, p), readParam(b, p), `t ${t} ${p.key}`); }
  // off: settings that read the same in both configurations may mix
  const mixed = Array.from({ length: 30 }, (_, s) => G.child(obj, a, b, 'mix', { random: G.rng(100 + s), ctx, options: { same: false } }));
  const sameView = (p) => JSON.stringify(viewOf(p, a).options?.map((o) => o[0])) === JSON.stringify(viewOf(p, b).options?.map((o) => o[0])) && viewOf(p, a).label === viewOf(p, b).label;
  const shared = pages.filter((p) => !viewOf(p, a).hidden && !viewOf(p, b).hidden && sameView(p) && readParam(a, p) !== readParam(b, p));
  if (shared.length) assert.ok(mixed.some((d) => shared.some((p) => readParam(d, p) !== readParam(d[1] === a[1] ? a : b, p))), 'with the option off a shared setting comes from the other parent');
  // the Patch Maker: Page 1 from a program of another configuration stays as the base's (reported)
  const skipped = new Set();
  const d = G.patchMaker(obj, a, { a, b }, { algorithm: 'a', 'g:Page 1': 'b' }, { ctx, skipped });
  assert.deepEqual([...skipped], ['g:Page 1']);
  assert.deepEqual(Array.from(d.slice(14, 38)), Array.from(a.slice(14, 38)));
  const same = Uint8Array.from(a); same[15] = (same[15] + 1) % 2; // the same configuration: taken
  const d2 = G.patchMaker(obj, a, { a, b: same }, { algorithm: 'a', 'g:Page 1': 'b' }, { ctx, skipped: new Set() });
  assert.equal(d2[15], same[15]);
});

test('Quadraverb 2: "Same block types only" per block; Lexicon and ART: the algorithm / chain rules', async () => {
  const { obj } = await genObj('alesis-quadraverb2');
  const ctx = CTX();
  const cfg = G.generatorOf(obj);
  const a = obj.init();
  const cfgAt = obj.params.find((p) => p.key === 'b0cfg').offset;
  const type1 = obj.params.find((p) => p.key === 'b0cfg').options.map((o) => o[0]).find((v) => v && v !== a[cfgAt]);
  const other = Uint8Array.from(a); other[cfgAt] = type1; // block 1's type changed only
  const page = (k) => obj.params.find((p) => p.key === `b${k}p0`);
  const opts = { options: { same: true }, ctx };
  assert.equal(cfg.allow(page(0), other, a, opts), false, 'block 1\'s page: not from a program whose block 1 is another type');
  if (!viewOf(page(1), a).hidden) assert.equal(cfg.allow(page(1), other, a, opts), true, 'block 2\'s page: its block has the same type');
  assert.equal(cfg.allow(page(0), other, a, { options: { same: false }, ctx }), true, 'off');
  assert.equal(G.genesOf(obj).order[0].key, 'b0cfg', 'the block types first');
  // the LXP-1: a child of two setups of different algorithms has the pages of the one whose algorithm it took
  const L = await genObj('lexicon-lxp1');
  const LXP1 = await import('../js/devices/defs/lexicon-lxp1.js');
  const presets = [1, 2, 3, 5, 6, 8].map((a) => LXP1.startSetup(a));
  const [x, y] = [presets[0], presets.find((d) => d[0] !== presets[0][0])];
  const dep = L.obj.params.filter((p) => p.dynamic && G.isGene(L.obj, p));
  for (let s = 1; s <= 10; s++) {
    const d = G.child(L.obj, x, y, 'mix', { random: G.rng(s), ctx });
    const from = d[0] === x[0] ? x : y;
    for (const p of dep) { const v = viewOf(p, d); if (!v.hidden) assert.equal(readParam(d, v), readParam(from, viewOf(p, from)), `${p.key}`); }
  }
  // ART: the chain (configuration and the effects in the preset) is one part, made first
  const A = await genObj('art-multiverb-alpha2');
  const { parts, order } = G.genesOf(A.obj);
  assert.deepEqual(order.slice(0, 8).map((p) => p.key), ['config', 'useEq', 'useAes', 'use0', 'use1', 'use2', 'use3', 'use4'].filter((k) => G.isGene(A.obj, A.obj.params.find((p) => p.key === k))));
  assert.equal(parts[0].key, 'algorithm');
});

// ------------------------------------------------------------------ generated programs held by the simulators
/** A client answering from a simulator at once (the app's DeviceClient: match / collect / complete). */
function simClient(sim) {
  return {
    s: { timeout: 100 },
    async request(bytes, opts = {}) {
      const replies = (sim.handle(Uint8Array.from(bytes)) || []).map((r) => Uint8Array.from(r));
      if (opts.noReply) return { sent: true };
      const got = [];
      for (const raw of replies) {
        const m = { raw };
        if (opts.collect) { if (opts.collect(m, raw)) { got.push(m); if (opts.complete?.(got)) break; } } else if (opts.match?.(m, raw)) return m;
      }
      if (opts.collect && (got.length || opts.resolveOnQuiet)) return { messages: got };
      throw new Error('no reply');
    },
    send(bytes) { sim.handle(Uint8Array.from(bytes)); },
  };
}
const SIM_IDS = ['alesis-wedge', 'alesis-midiverb4', 'alesis-quadraverb', 'alesis-quadraverb-plus', 'alesis-quadraverb-gt', 'alesis-quadraverb2', 'alesis-midiverb3',
  'art-multiverb-alpha2', 'art-multiverb-alpha2-se', 'lexicon-lxp1', 'lexicon-lxp5', 'lexicon-lxp15', 'roland-system8', 'roland-system8-juno106'];
for (const id of SIM_IDS) {
  test(`${id}: generated sounds held by the simulator (whole, then the page's changes)`, async () => {
    const { def, obj } = await genObj(id);
    const ctx = CTX();
    const sim = def.simulate();
    const client = simClient(sim);
    const api = { g: { client, setBusy() {} }, ctx, obj, get data() { return obj.init(); }, send: (out) => { for (const m of asMsgs(out)) client.send(m); },
      request: async (bytes, match, decode) => decode((await client.request(bytes, { match: (_m, r) => match(r) })).raw, ctx) };
    const read = async () => (obj.fetch ? obj.fetch(api) : obj.decode((await client.request(obj.request(ctx), { match: (_m, r) => obj.match(r) })).raw, ctx));
    const send = (out) => { for (const m of asMsgs(out)) sim.handle(Uint8Array.from(m)); };
    // bytes only the unit sets (read-only values, e.g. the LXP-5's patch outputs) are not compared
    const own = new Set(obj.params.filter((p) => p.readOnly).flatMap((p) => Array.from({ length: p.nibbles || p.size || 1 }, (_, i) => p.offset + i)));
    const same = async (label, d) => { const back = await read(); const diff = []; for (let i = 0; i < d.length; i++) if (!own.has(i) && back[i] !== d[i]) diff.push(`${i}: ${d[i]} -> ${back[i]}`); assert.deepEqual(diff.slice(0, 6), [], label); };
    const mode = G.sendMode(obj);
    const a = obj.init();
    const r1 = G.child(obj, a, a, 'random', { random: G.rng(7), ctx });
    const r2 = G.child(obj, a, a, 'random', { random: G.rng(8), ctx });
    let sent;
    if (mode === 'params') { const base = await read(); for (const c of G.changeMessages(obj, base, r1, ctx, { partial: true })) send(c.out); } else send(obj.sendAll.build(r1, ctx));
    sent = r1;
    await same('r1', r1);
    for (const t of [0.25, 0.5, 0.75, 1]) {
      const d = G.child(obj, r1, r2, 'morph', { t, keep: ['name'], ctx, options: { same: false } });
      const list = G.changeMessages(obj, sent, d, ctx, { partial: mode === 'params' });
      if (list) { for (const c of list) send(c.out); } else send(obj.sendAll.build(d, ctx));
      sent = d;
      await same(`morph ${t}`, d);
    }
  });
}

test('EFX-10: generated presets of the shown program\'s algorithm reach its edit buffer as MIDI EDIT EXC.', async () => {
  const { def, obj } = await genObj('viscount-efx10');
  const E = await import('../js/devices/defs/viscount-efx10.js');
  const ctx = CTX();
  const sim = def.simulate();
  sim.state.system[E.SET_AT + E.S.flags] |= 2; // MIDI EDIT EXC. ON
  E.unit.program = sim.state.current;
  const a = Uint8Array.from(sim.state.edit);
  assert.match(G.generatorOf(obj).note, /same algorithm/);
  let sent = a;
  for (const [how, s] of [['random', 1], ['random', 2], ['mutate', 3]]) {
    const d = G.child(obj, a, G.child(obj, a, a, 'random', { random: G.rng(s * 10), keep: ['algorithm'], ctx }), how, { random: G.rng(s), keep: ['algorithm'], spread: 0.1, ctx });
    assert.equal(E.algOf(d), E.algOf(a), 'Keep Algorithm: the shown program\'s');
    for (const c of G.changeMessages(obj, sent, d, ctx, { partial: true })) for (const m of c.out) sim.handle(Uint8Array.from(m));
    sent = d;
    for (const p of G.genesOf(obj).genes) { const v = viewOf(p, d); if (!v.hidden && p.key !== 'alg') assert.equal(readParam(sim.state.edit, v), readParam(d, v), `${how} ${s}: ${p.key}`); }
  }
});

// ------------------------------------------------------------------ the V-Synth XT
test('V-Synth XT: zones outside the result\'s key ranges kept; each changed block as one DT1 span; the unit\'s DT1s rebuild the patch', async () => {
  const { obj } = await genObj('roland-vsynth-xt');
  const ctx = CTX();
  const cfg = G.generatorOf(obj);
  assert.ok(cfg.progress && cfg.note);
  const a = obj.init(); // one zone: every upper limit 127
  const U = (z) => obj.params.find((p) => p.name === `Zone ${z + 1} Range Upper`);
  const zoneBytes = (d, z) => obj.params.filter((p) => p.section === `z${z}`).map((p) => readParam(d, p)).join(',');
  for (let s = 1; s <= 6; s++) {
    const d = G.child(obj, a, a, 'random', { random: G.rng(s), ctx });
    let hi = -1;
    for (let z = 0; z < 16; z++) {
      const used = z === 0 || readParam(d, U(z)) > hi;
      hi = Math.max(hi, readParam(d, U(z)));
      if (!used) assert.equal(zoneBytes(d, z), zoneBytes(a, z), `seed ${s}: zone ${z + 1} (not in use) kept`);
    }
    const all = G.child(obj, a, a, 'random', { random: G.rng(s), ctx, options: { used: false } });
    assert.ok(Array.from({ length: 16 }, (_, z) => zoneBytes(all, z) !== zoneBytes(a, z)).filter(Boolean).length > 12, 'off: every zone made');
    assert.equal(G.child(obj, a, a, 'random', { random: G.rng(s), keep: ['zones'], ctx }).subarray(33, 49).join(), a.subarray(33, 49).join(), 'Keep Zone layout');
  }
  // the morpher's changes: one DT1 span per changed block, which rebuild the result from the sound sent before
  const r1 = G.child(obj, a, a, 'random', { random: G.rng(11), ctx });
  const r2 = G.child(obj, a, a, 'random', { random: G.rng(12), ctx });
  let sent = r1;
  for (const t of [0.2, 0.4, 0.6]) {
    const d = G.child(obj, r1, r2, 'morph', { t, keep: ['name'], ctx });
    const list = G.changeMessages(obj, sent, d, ctx);
    assert.ok(list?.length);
    const msgs = list.flatMap((c) => c.out);
    let x = Uint8Array.from(sent);
    for (const m of msgs) x = obj.receive(Uint8Array.from(m), x) || x;
    assert.deepEqual(Array.from(x), Array.from(d), `t ${t}: the DT1s give the result`);
    const single = obj.params.filter((p) => readParam(sent, p) !== readParam(d, p)).length;
    assert.ok(msgs.length < single / 4, `t ${t}: ${msgs.length} DT1 for ${single} changed values`);
    sent = d;
  }
  // one value changed: its own DT1, as the page sends it
  const one = Uint8Array.from(sent);
  const tempo = obj.params.find((p) => p.name === 'Patch Tempo');
  writeParam(one, tempo, readParam(sent, tempo) === 1200 ? 1300 : 1200);
  const list = G.changeMessages(obj, sent, one, ctx);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].out, [Array.from(tempo.send(0, ctx, one))], 'the editor\'s own DT1');
});

test('VC-1 / VC-2: MIDI settings and the edited tone left alone; the VC-2\'s algorithm first', async () => {
  const vc1 = (await genObj('roland-vsynth-xt-vc1')).obj;
  const names = vc1.params.filter((p) => p.group === 'Edit select').map((p) => p.label);
  assert.deepEqual(names, ['Tone Select', 'Partial Select']);
  const vc2 = (await genObj('roland-vsynth-xt-vc2')).obj;
  assert.equal(G.genesOf(vc2).order[0].key, 'c_0');
  assert.equal(vc2.params.find((p) => p.key === 'c_0').name, 'Algorithm');
});

// ------------------------------------------------------------------ the SYSTEM-8 family
test('SYSTEM-8 family: fine LFO rate and cutoff within their panel value\'s step; off-panel values and the rating kept', async () => {
  for (const id of ['roland-system8', 'roland-system8-jupiter8', 'roland-system8-system100']) {
    const { obj } = await genObj(id);
    const ctx = CTX();
    const P = (k) => obj.params.find((p) => p.key === k);
    const panel = (o) => obj.params.find((p) => p.offset === o && p.section === 'panel' && !p.hidden);
    const a = obj.init();
    for (let s = 1; s <= 8; s++) {
      const d = G.child(obj, a, a, 'random', { random: G.rng(s), ctx });
      for (const [k, o] of [['lfo_rate_h', 4], ['filter_cutoff_h', 58]]) {
        const v = readParam(d, panel(o)) * 100;
        const f = readParam(d, P(k));
        assert.ok(f >= v && f <= v + 99, `${id} seed ${s}: ${k} ${f} for panel ${v / 100}`);
      }
      for (const p of obj.params.filter(S8)) if (!p.hidden && !p.readOnly) assert.equal(readParam(d, p), readParam(a, p), `${id}: ${p.key} kept`);
    }
    const { parts } = G.genesOf(obj);
    assert.ok(parts.some((p) => p.label === 'Step sequencer') && !parts.some((p) => p.label === 'Steps' || p.label === 'Off the panel'));
  }
});

// ------------------------------------------------------------------ the page (fake DOM)
async function page(id) {
  const { def, obj } = await genObj(id);
  const g = new Emitter();
  const sent = [];
  const busy = [];
  Object.assign(g, {
    def, entry: { model: id }, ctx: CTX(), objectData: { [obj.key]: obj.init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
    setBusy: (n, text) => busy.push(text), error: (e) => { throw e; }, connected: true, setSlotName() {},
    client: { pending: 0, s: { minGap: 20, bytesPerSecond: 3125 }, on() {}, off() {}, sendNow: (b) => sent.push(Array.from(b)), send: async (b) => { sent.push(Array.from(b)); } },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
  });
  const { generatorView } = await import('../js/devices/generic/views/generator.js');
  const root = document.createElement('div');
  const view = generatorView(root, g, {}, obj);
  return { g, obj, root, view, sent, busy };
}
const kidsOf = (root) => root.findAll((e) => e.tagName === 'TR' && e.parentNode?.parentNode?.classList?.contains('gen-kids'));
async function generate(root) {
  const sel = root.findAll((e) => e.tagName === 'SELECT' && e.attributes['aria-label'] === 'How')[0];
  sel.value = 'random'; sel.dispatchEvent(new Event('change'));
  byText(root, 'button', 'Generate').click();
  for (let i = 0; i < 400 && kidsOf(root).length !== 16; i++) await settle(2);
  return kidsOf(root);
}

test('Generator page (fake DOM): the V-Synth child by child with its option and note; the Wedge\'s option; the Intellifex without Play', async () => {
  const restore = installFakeDom();
  try {
    const v = await page('roland-vsynth-xt');
    assert.ok(v.root.textContent.includes('Zones in use only'));
    assert.ok(v.root.textContent.includes('Play sends the whole patch'));
    const rows = await generate(v.root);
    assert.equal(rows.length, 16);
    assert.ok(v.busy.includes('Making child 16 of 16'), 'progress');
    rows[1].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play')[0].click();
    assert.equal(v.sent.length, 120, 'Play: the whole patch (120 DT1)');
    v.view.destroy();

    const w = await page('alesis-wedge');
    assert.ok(w.root.textContent.includes('Same configuration only'));
    const wr = await generate(w.root);
    wr[0].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play')[0].click();
    assert.equal(w.sent.length, 1, 'Play: the whole program');
    assert.ok(w.root.textContent.includes('Configuration'));
    w.view.destroy();

    const x = await page('rocktron-intellifex');
    assert.ok(x.root.textContent.includes('takes a preset only by storing it'));
    const xr = await generate(x.root);
    assert.equal(xr[0].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play').length, 0, 'no Play');
    x.view.destroy();
  } finally { restore(); }
});
