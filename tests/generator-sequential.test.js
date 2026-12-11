// The generator on the Sequential program editors (queue row 58): each program's Generator settings (its parts as its
// Program page's cards, every generated parameter in one of them; what is left alone; the knobs generated as lists;
// the Pro 3's note-track step ranges), the send path the Generator page uses (the edit buffer with each editor's own
// extra messages, a change as its NRPN, a change no NRPN carries as the whole edit buffer, the Pro 3's chain and the
// Prophet X's instruments as the whole program) and the Generator page itself (fake DOM) on three of them.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as G from '../js/devices/generic/generator.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';

const CTX = { channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set(), settings: {} };
const layered = (rows) => ['A', 'B'].flatMap((l) => rows.map((r) => `${l} ${r}`));
// id, definition file, the parts (labels), parameters left alone, a knob sent by its NRPN, a change no NRPN carries (the
// whole edit buffer), a knob generated as a list
const UNITS = [
  ['sequential-prophet-6', 'dsi-prophet6.js', ['Oscillators', 'Mixer', 'Glide', 'Filters', 'Filter Envelope', 'Amp Envelope', 'LFO', 'Poly Mod', 'Aftertouch', 'Effects',
    'Unison & Chord', 'Arpeggiator & Clock', 'Misc', 'Sequencer', 'Name'], ['p88', 'p94'], 'p19', 'p97', 'p97'],
  ['oberheim-ob-6', 'oberheim-ob6.js', ['Oscillators', 'Mixer', 'Portamento', 'Filter', 'Filter Envelope', 'Loudness Envelope', 'LFO', 'X-Mod', 'Aftertouch', 'Effects',
    'Unison & Chord', 'Arpeggiator & Clock', 'Output & Wheels', 'Sequencer', 'Name'], ['p94', 'p95'], 'p19', 'p97', 'p97'],
  ['sequential-trigon-6', 'dsi-trigon6.js', ['Oscillators', 'Mixer', 'Glide', 'Filter', 'Filter Envelope', 'Amp Envelope', 'LFO', 'Poly Mod', 'Aftertouch', 'Effects',
    'Unison & Chord', 'Arpeggiator & Clock', 'Misc', 'Sequencer', 'Name'], ['p104', 'p106'], 'p29', null, 'p108'],
  ['sequential-prophet-rev2', 'dsi-rev2.js', [...layered(['Oscillators & Glide', 'Mixer', 'Filter', 'Envelopes', 'LFOs', 'Mod Matrix', 'Effects', 'Unison & Misc', 'Arpeggiator',
    'Sequencer']), 'A/B Mode & Split', 'Name'], ['a230', 'as1tie', 'bs1tie'], 'b22', 'a126', 'b127'],
  ['sequential-pro-2', 'dsi-pro2.js', ['Oscillators', 'External Input', 'Character', 'Filters', 'Amplifier & Feedback', 'Filter Envelopes', 'Amp Envelope', 'Envelopes 4 & 5', 'LFOs',
    'Mod Matrix', 'Delays', 'Keyboard & Clock', 'Arpeggiator', 'Sequencer', 'Name'], [], 'p91', 'p20', 'p21'],
  ['sequential-prophet-12', 'dsi-prophet12.js', [...layered(['Oscillators', 'Character', 'Filters & Feedback', 'Amplifier', 'Envelopes', 'LFOs', 'Mod Matrix', 'Delays', 'Unison',
    'Arpeggiator']), 'A / B Mode & Split', 'Name'], [], 'a85', 'b41', 'a20'],
  ['sequential-take-5', 'seq-take5.js', ['Oscillators', 'Mixer', 'Glide', 'Filter', 'Envelopes', 'LFOs', 'Mod Matrix', 'Effects', 'Unison & Chord', 'Arpeggiator & Clock',
    'Keyboard & Misc', 'Sequencer', 'Name'], [], 'p29', 'p38', 'p40'],
  ['sequential-prophet-5-rev4', 'seq-prophet5rev4.js', ['Oscillators', 'Mixer', 'Glide', 'Filter', 'Filter Envelope', 'Amp Envelope & Release', 'LFO & Wheel-Mod', 'Poly Mod',
    'Aftertouch & Velocity', 'Unison & Chord', 'Keyboard & Vintage', 'Stack / Split', 'Name'], [], 'p17', null, 'p55'],
  ['sequential-pro-3', 'seq-pro3.js', ['Oscillators', 'Mixer & Ext In', 'Glide & Bend', 'Filter', 'Filter Envelope', 'Amp Envelope', 'Aux Envelopes', 'LFOs', 'Mod Matrix', 'Effects',
    'Misc & Morph', 'Arpeggiator', 'Sequencer', 'Name'], ['p308'], 'p54', null, null],
  ['sequential-prophet-x', 'seq-prophetx.js', [...layered(['Instruments', 'Oscillators & Glide', 'Filter & Amp', 'Envelopes', 'LFOs', 'Mod Matrix', 'Effects', 'Unison & Keyboard',
    'Arpeggiator & Clock', 'Sequencer']), 'A/B Mode & Split', 'Name'], ['a374', 'as1tie', 'bs1tie'], 'a173', null, 'b363'],
];
const load = async (file) => { const mod = await import(`../js/devices/defs/${file}`); return { mod, prog: mod.default.objects.find((o) => o.generator) }; };
const asMsgs = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);
const isNrpn = (msgs, number) => msgs.length === 4 && msgs.every((m) => (m[0] & 0xf0) === 0xb0) && ((msgs[0][2] << 7) | msgs[1][2]) === number;

for (const [id, file, partLabels, left, knob, noMsg, listKnob] of UNITS) {
  test(`${id} generator: the parts, what is left alone, lists, the send path`, async () => {
    const { mod, prog } = await load(file);
    const cfg = G.generatorOf(prog);
    assert.ok(cfg && prog.params.length && prog.init, 'the program object opts in (the module adds its Generator page)');
    assert.equal(prog.key, 'program');
    const { genes, parts, partOf } = G.genesOf(prog);
    assert.deepEqual(parts.map((p) => p.label), partLabels);
    assert.deepEqual(genes.filter((p) => partOf.get(p.key) === 'other').map((p) => p.key), [], 'every generated parameter in one of the parts');
    for (const k of left) { assert.ok(prog.params.some((p) => p.key === k), k); assert.ok(!genes.some((p) => p.key === k), `${k} left alone`); }
    assert.ok(!genes.some((p) => p.readOnly || p.group === 'Kept as read'), 'read-only and kept bytes left alone');
    assert.equal(G.sendMode(prog), 'auto');
    assert.equal(cfg.shorter, true, 'the whole edit buffer when it is shorter than the changes');
    // the whole program: the edit buffer, with the editor's own messages around it
    const a = prog.init();
    const whole = asMsgs(prog.sendAll.build(a, CTX));
    assert.equal(whole.filter((m) => mod.isEdit(m)).length, 1, 'one edit buffer message');
    // a knob: its own NRPN
    const p = prog.params.find((q) => q.key === knob);
    const b = Uint8Array.from(a);
    const v = readParam(a, p) === p.max ? p.max - 1 : p.max;
    writeParam(b, p, v);
    const list = G.changeMessages(prog, a, b, CTX);
    assert.equal(list.length, 1);
    assert.ok(isNrpn(list[0].out, p.nrpn), `${knob}: NRPN ${p.nrpn}`);
    // a change no NRPN carries: the whole edit buffer
    if (noMsg) {
      const q = prog.params.find((x) => x.key === noMsg);
      const c = Uint8Array.from(a);
      writeParam(c, q, readParam(a, q) === 0 ? 1 : 0);
      assert.equal(G.changeMessages(prog, a, c, CTX), null, `${noMsg}: no NRPN, the whole edit buffer`);
    }
    // a knob generated as a list: a parent's value in a mix, A's or B's in a morph
    if (listKnob) {
      const q = prog.params.find((x) => x.key === listKnob);
      assert.ok(G.isGene(prog, q), listKnob);
      const ma = Uint8Array.from(a), mb = Uint8Array.from(a);
      writeParam(ma, q, 2); writeParam(mb, q, 10);
      for (const t of [0.2, 0.4, 0.6, 0.8]) assert.equal(readParam(G.child(prog, ma, mb, 'morph', { t, ctx: CTX }), q), t < 0.5 ? 2 : 10, `${listKnob} at ${t}`);
    }
    // children: every generated value in range, the same length, the edit buffer message still taken
    const r = G.child(prog, a, a, 'random', { random: G.rng(58), ctx: CTX });
    const m = G.child(prog, a, r, 'mix', { random: G.rng(59), ctx: CTX });
    for (const d of [r, m]) {
      assert.equal(d.length, a.length);
      assert.ok(asMsgs(prog.sendAll.build(d, CTX)).some((x) => mod.isEdit(x)));
    }
  });
}

test('generator: the editors\' own send rules (Rev2 / Prophet X last words, Pro 2 first words, Prophet-5 layer, Pro 3 chain, Prophet X instruments)', async () => {
  const msgsOf = async (file) => { const u = await load(file); return { ...u, whole: asMsgs(u.prog.sendAll.build(u.prog.init(), CTX)) }; };
  const rev2 = await msgsOf('dsi-rev2.js');
  assert.ok(rev2.mod.isEdit(rev2.whole[0]) && rev2.whole.length > 1 && rev2.whole.slice(1).every((x) => (x[0] & 0xf0) === 0xb0), 'Rev2: the edit buffer, then its last words by NRPN');
  const pro2 = await msgsOf('dsi-pro2.js');
  assert.ok(pro2.mod.isEdit(pro2.whole.at(-1)) && pro2.whole.slice(0, -1).every((x) => (x[0] & 0xf0) === 0xb0), 'Pro 2: two NRPNs, then the edit buffer');
  const p5 = await msgsOf('seq-prophet5rev4.js');
  assert.deepEqual(p5.whole[0].slice(1, 2), [80], 'Prophet-5: the panel layer (CC 80) first');
  const px = await msgsOf('seq-prophetx.js');
  assert.ok(px.mod.isEdit(px.whole[0]), 'Prophet X: the edit buffer first');
  // the Pro 3's chain and a track destination: the whole edit buffer; the Prophet X's instrument: the whole program
  const { mod: P3, prog: p3 } = await load('seq-pro3.js');
  const a = p3.init();
  for (const key of ['p436', 'td7']) {
    const p = p3.params.find((q) => q.key === key);
    const b = Uint8Array.from(a);
    writeParam(b, p, readParam(a, p) === 2 ? 3 : 2);
    const list = G.changeMessages(p3, a, b, CTX, { partial: true });
    assert.ok(list.some((c) => c.out.some((x) => P3.isEdit(x))), `${key}: the whole edit buffer`);
  }
  const { mod: PX, prog: pxp } = await load('seq-prophetx.js');
  const pa = pxp.init(), pb = Uint8Array.from(pa);
  const inst = pxp.params.find((q) => q.key === 'a36');
  writeParam(pb, inst, readParam(pa, inst) ? 0 : 1);
  assert.ok(G.changeMessages(pxp, pa, pb, CTX, { partial: true }).some((c) => c.out.some((x) => PX.isEdit(x))), 'instrument type: the whole program');
});

test('generator: the Pro 3\'s note-track steps stay notes; its morph amount and kept bytes are left alone', async () => {
  const { mod: P3, prog } = await load('seq-pro3.js');
  const cfg = G.generatorOf(prog);
  assert.equal(cfg.progress, true, 'a brood is made child by child with its progress shown');
  const a = prog.init();
  const value = prog.params.find((p) => p.key === 'sAv1_1'), vel = prog.params.find((p) => p.key === 'sAk1_1');
  assert.deepEqual(cfg.range(value, a), { min: 127, max: 254 }, 'track 1 (a note track): notes 0-127');
  assert.deepEqual(cfg.range(vel, a), { min: 128, max: 254 }, 'velocities 1-127');
  assert.equal(cfg.range(prog.params.find((p) => p.key === 'sAv8_1'), a), null, 'track 8 (Off): its own range');
  for (let s = 1; s <= 6; s++) {
    const d = G.child(prog, a, a, 'random', { random: G.rng(s), ctx: CTX });
    for (let seq = 0; seq < 4; seq++) for (let st = 0; st < 16; st++) {
      const v = d[P3.valueAt(seq, 0, st)], k = d[P3.velocityAt(seq, 0, st)];
      assert.ok(v >= 127 && v <= 254 && k >= 128 && k <= 254, `seed ${s}: track 1 step ${st + 1} of ${'ABCD'[seq]}: ${v} / ${k}`);
    }
    assert.equal(d[308], 0, 'the morph amount');
  }
});

test('generator: two NRPN changes keep every message (the same CC 99 / CC 6 bytes are needed again)', async () => {
  const { prog } = await load('dsi-prophet6.js');
  const a = prog.init(), b = Uint8Array.from(a);
  // two parameters whose NRPNs share the number's MSB (CC 99 = 0) and the value's MSB (CC 6 = 1)
  for (const [key, v] of [['p3', 200], ['p4', 150]]) writeParam(b, prog.params.find((q) => q.key === key), v);
  const list = G.changeMessages(prog, a, b, CTX);
  assert.deepEqual(list.map((c) => c.key), ['p3', 'p4']);
  assert.deepEqual(list.map((c) => c.out.length), [4, 4]);
  assert.deepEqual(list[1].out.map((m) => m[1]), [0x63, 0x62, 0x06, 0x26]);
});

// ------------------------------------------------------------------ the Generator page (fake DOM) on three of them
async function page(file) {
  const { mod, prog } = await load(file);
  const sent = [];
  const g = new Emitter();
  Object.assign(g, {
    def: mod.default, entry: { model: file }, ctx: CTX, objectData: { program: prog.init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
    busy: [], setBusy(n, t) { this.busy.push(n ? t : null); }, error: (e) => { throw e; }, connected: true, setSlotName() {},
    client: { pending: 0, keys: [], on() {}, off() {}, sendNow: (b) => sent.push(Array.from(b)), send: async (b, o) => { sent.push(Array.from(b)); g.client.keys.push(o?.key); } },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
  });
  const { generatorView } = await import('../js/devices/generic/views/generator.js');
  const root = document.createElement('div');
  const view = generatorView(root, g, {}, prog);
  return { mod, prog, g, root, view, sent };
}
const kidsOf = (root) => root.findAll((e) => e.tagName === 'TR' && e.parentNode?.parentNode?.classList?.contains('gen-kids'));
async function generate(root, how) {
  const sel = root.findAll((e) => e.tagName === 'SELECT' && e.attributes['aria-label'] === 'How')[0];
  sel.value = how; sel.dispatchEvent(new Event('change'));
  byText(root, 'button', 'Generate').click();
  for (let i = 0; i < 200 && kidsOf(root).length !== 16; i++) await settle(2);
  return kidsOf(root);
}
const pagePick = (root, which) => root.findAll((e) => e.classList?.contains('gen-parent') && e.textContent.startsWith(which))[0]
  .findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Program page')[0];
async function slide(root, pct) {
  const slider = root.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'range')[0];
  slider.value = String(pct); slider.dispatchEvent(new Event('input'));
  await settle(40);
}

for (const [file, knob] of [['dsi-prophet6.js', 'p19'], ['dsi-rev2.js', 'a22'], ['seq-pro3.js', 'p54']]) {
  test(`Generator page (fake DOM) on ${file}: its parts, a brood, Play, the morpher's sends`, async () => {
    const restore = installFakeDom();
    try {
      const { mod, prog, g, root, view, sent } = await page(file);
      const keeps = root.findAll((e) => e.tagName === 'LABEL' && e.classList.contains('gen-keep')).map((e) => e.textContent.trim());
      assert.deepEqual(keeps, G.genesOf(prog).parts.map((p) => p.label));
      // a random brood (the Pro 3: child by child, with its progress shown)
      const rows = await generate(root, 'random');
      assert.equal(rows.length, 16);
      if (G.generatorOf(prog).progress) assert.ok(g.busy.includes('Making child 16 of 16') && g.busy.at(-1) === null, 'progress shown, then cleared');
      sent.length = 0;
      rows[1].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play')[0].click();
      assert.ok(sent.some((m) => mod.isEdit(m)), 'Play sends the edit buffer');
      // the morpher between the page's program and the same with one knob changed: the edit buffer once, then the NRPN
      const p = prog.params.find((q) => q.key === knob);
      pagePick(root, 'Mother (A)').click();
      const b = Uint8Array.from(g.objectData.program);
      writeParam(b, p, readParam(b, p) > (p.min + p.max) / 2 ? p.min : p.max); // far from A's: every move changes it
      g.objectData.program = b;
      pagePick(root, 'Father (B)').click();
      sent.length = 0;
      await slide(root, 30);
      assert.ok(sent.filter((m) => mod.isEdit(m)).length === 1, 'the first move: the whole edit buffer');
      sent.length = 0;
      await slide(root, 70);
      assert.ok(sent.length >= 4 && sent.every((m) => (m[0] & 0xf0) === 0xb0), 'then the change as NRPN');
      assert.ok(sent.some((m, i) => m[1] === 0x62 && m[2] === (p.nrpn & 0x7f) && sent[i - 1]?.[1] === 0x63), `NRPN ${p.nrpn}`);
      // behind a busy queue: the NRPN's four messages each with its own key (a keyed queue keeps all four)
      g.client.pending = 1;
      g.client.keys.length = 0;
      sent.length = 0;
      await slide(root, 90);
      assert.equal(sent.length, 4);
      assert.deepEqual(g.client.keys, [0, 1, 2, 3].map((i) => `program:${knob}:${i}`));
      g.client.pending = 0;
      // between two random children (different sequences): the whole edit buffer is shorter than the changes
      kidsOf(root)[2].findAll((e) => e.textContent === 'As A')[0].click();
      kidsOf(root)[5].findAll((e) => e.textContent === 'As B')[0].click();
      await slide(root, 20);
      sent.length = 0;
      await slide(root, 40);
      assert.ok(sent.some((m) => mod.isEdit(m)), 'shorter as the whole edit buffer');
      view.destroy();
    } finally { restore(); }
  });
}
