// SYSTEM-100 PLUG-OUT: the Modules page. What a patch keeps of the cords (the 15 input values, the colour nibbles of
// CABLE COLOR A / B), that every cord change is one value of the patch sent as one DT1 on whole OS parameters (a DT1
// into the middle of one hangs the unit), and the page itself in a small DOM: plug, replace, move, remove, colour,
// undo, the list, a patch that arrives from the unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, change } from './helpers/fakedom.js';
import def from '../js/devices/defs/roland-system8-system100.js';
import { osAlign } from '../js/devices/defs/roland-system8.js';
import * as M from '../js/devices/defs/roland-system8-mem.js';
import * as K from '../js/devices/defs/roland-system8-system100-kit.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const obj = def.objects[0], P = new Map(obj.params.map((p) => [p.key, p]));
const jacks = (out) => K.ROWS.flatMap((r) => r.modules.flatMap((m) => (out ? m.outs : m.ins) || []));
const set = (d, key, v) => writeParam(d, P.get(key), v);

test('the kit names the 15 inputs and 14 outputs of the patch, each once, and every control is a value of the editor', () => {
  const routing = obj.params.filter((p) => p.group === 'ROUTING' && !K.COLOR_KEYS.includes(p.key));
  assert.equal(routing.length, 15);
  assert.deepEqual(K.INPUTS.map((x) => x.key).sort(), routing.map((p) => p.key).sort(), 'the inputs are the ROUTING values');
  assert.deepEqual(K.INPUTS.map((x) => x.n), [...Array(15).keys()]);
  for (const p of routing) assert.deepEqual([p.min, p.max, p.options.length], [0, 14, 15], `${p.key}: 0 (no cord) and the 14 outputs`);
  assert.deepEqual(jacks(false).map((j) => j.id).sort(), K.INPUTS.map((x) => x.id).sort(), 'every input is a jack of a module');
  assert.deepEqual(jacks(true).map((j) => j.id).sort(), K.OUTPUTS.slice(1).sort(), 'every output is a jack of a module');
  assert.equal(new Set([...jacks(false), ...jacks(true)].map((j) => j.id)).size, 29);
  // the outputs stand in the order of the unit's own list: the jack of value v belongs to what the unit calls it
  const said = P.get('vcf_lfo_in').options.map(([, l]) => l);
  const mod = (id) => K.ROWS.flatMap((r) => r.modules).find((m) => (m.outs || []).some((j) => j.id === id)).id;
  assert.deepEqual(said.slice(1), ['KYBD CV', 'LFO1', 'LFO2', 'S&H', 'S&H CLK', 'VCO1', 'VCO1 SYC', 'VCO2', 'VCO2 SYC', 'RING MOD', 'NOISE', 'MIXER', 'VCF ADSR', 'VCA ADSR']);
  assert.deepEqual(K.OUTPUTS.slice(1).map(mod), ['porta', 'lfo1', 'lfo2', 'sh', 'sh', 'vco1', 'vco1', 'vco2', 'vco2', 'ring', 'noise', 'mix', 'fenv', 'aenv']);
  assert.equal(new Set(K.CONTROL_KEYS).size, K.CONTROL_KEYS.length, 'no value twice');
  for (const k of K.CONTROL_KEYS) assert.ok(P.has(k) && !P.get(k).hidden && P.get(k).section === 'panel', `${k} is a value of the Patch page`);
  for (const [to, v] of Object.entries(K.INSIDE)) assert.ok(K.inputOf(to) && (typeof v === 'string' || K.OUTPUTS[v]), `${to}: a known input and source`);
  assert.deepEqual(K.normals().map((n) => `${n.from}>${n.to}`), ['vco2.out>vco1.cv', 'vco1.syncout>vco2.sync', 'vco1.out>ring.in', 'ring.out>mix.ext', 'lfo1.out>vcf.lfo', 'fenv.out>vcf.adsr', 'aenv.out>vca.adsr']);
});

test('the default patch has no cord; a cord is one input value; cord k has its colour in nibble k of CABLE COLOR A / B', () => {
  const d = obj.init();
  assert.deepEqual(K.cordsOf(d, P), []);
  assert.deepEqual([readParam(d, P.get('cable_color_a')) >>> 0, readParam(d, P.get('cable_color_b')) >>> 0], [0x76543210, 0xfedcba98]);
  assert.deepEqual(K.INPUTS.map((x) => K.colorOf(d, P, x.n)), [...Array(15).keys()], 'by default cord k has colour k');
  set(d, 'vcf_lfo_in', 4); set(d, 'lfo_1_ext_cv_in', 14);
  assert.deepEqual(K.cordsOf(d, P), [{ from: 'aenv.out', to: 'lfo1.cv', color: 0 }, { from: 'sh.out', to: 'vcf.lfo', color: 9 }]);
  // each colour of each cord: one word changes, only its nibble
  for (const { n } of K.INPUTS) {
    for (let c = 0; c < 15; c++) {
      const e = obj.init(), x = K.colorEdit(e, P, n, c), p = P.get(x.key);
      assert.equal(x.key, n < 8 ? 'cable_color_a' : 'cable_color_b');
      assert.ok(x.value >= p.min && x.value <= p.max, 'a value the editor\'s parameter takes');
      writeParam(e, p, x.value);
      assert.deepEqual(K.INPUTS.map((y) => K.colorOf(e, P, y.n)), [...Array(15).keys()].map((k) => (k === n ? c : k)), `cord ${n} colour ${c}`);
      assert.equal((readParam(e, P.get('cable_color_b')) >>> 28) & 15, 15, 'the 16th nibble stays');
    }
  }
  const odd = obj.init(); writeParam(odd, P.get('cable_color_a'), 0x7654321f | 0);
  assert.equal(K.colorOf(odd, P, 0), 0, 'a nibble of 15 has no colour of its own');
});

test('every cord (15 inputs x 15 values) and every colour word goes out as one DT1 that covers whole OS parameters', () => {
  const base = M.A(3);
  const check = (p, v, d) => {
    writeParam(d, p, v);
    const m = obj.sendParam(p, readParam(d, p), d, { deviceId: 0x10 });
    assert.ok(m instanceof Uint8Array || typeof m[0] === 'number', `${p.key}: one message`);
    const pm = M.parse(m); assert.ok(pm?.ok, `${p.key}=${v}: a DT1`);
    assert.equal(pm.addr >>> 21, 3, 'in the patch block');
    const t = [0, 0x20, 0x30].includes((pm.addr >>> 14) & 0x7f) ? ((pm.addr >>> 14) & 0x70) << 14 : 0, rel = pm.addr - base - t;
    assert.deepEqual(osAlign(3, rel, rel + pm.data.length), [rel, rel + pm.data.length], `${p.key}=${v}: whole OS parameters`);
    return pm;
  };
  let n = 0;
  for (const { key } of K.INPUTS) {
    const p = P.get(key);
    for (let v = 0; v <= 14; v++) { const pm = check(p, v, obj.init()); assert.equal(pm.data.length, 8); assert.deepEqual([...pm.data], [0, 0, 0, 0, 0, 0, 0, v], `${key}=${v}: the value as 8 nibbles`); n++; }
  }
  assert.equal(n, 225);
  for (const { n: k } of K.INPUTS) for (const c of [0, 7, 14]) { const d = obj.init(), x = K.colorEdit(d, P, k, c), pm = check(P.get(x.key), x.value, d); assert.equal(pm.data.length, 8); assert.equal(pm.data[7 - (k & 7)], c, `cord ${k}: its nibble in the word`); }
});

// ---- the page
async function open() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { modulesPage } = await import('../js/devices/defs/roland-system8-system100-page.js');
  const sent = [];
  const g = Object.assign(Object.create(GenericContext.prototype), {
    _handlers: new Map(), host: { device: { value: { deviceId: 0x10 } } }, entry: { model: 'SYSTEM-8' }, def, demo: true, transport: { output: { name: 'SYSTEM-8 CTRL' } },
    objectData: {}, slotNames: {}, loadedKeys: new Set(['patch']), loading: new Set(), job: null,
    client: { pending: false, send: (b, opts) => { sent.push({ pm: M.parse(b), key: opts?.key }); return Promise.resolve({ sent: true }); }, sendNow: (b) => sent.push({ pm: M.parse(b) }) },
    error: (e) => { throw e; }, setBusy() {},
  });
  const root = document.createElement('div'), page = modulesPage(root, g, def);
  const rows = () => root.findAll((e) => e.tagName === 'TR').slice(1).map((tr) => ({ tr, cells: tr.childNodes.map((c) => c.textContent), sel: tr.findAll((e) => e.tagName === 'SELECT')[0] }));
  return { g, root, page, sent, rows, data: () => g.objectData.patch, v: (key) => readParam(g.objectData.patch, P.get(key)), status: () => root.findAll((e) => e.classList.contains('pp-say'))[0].textContent, said: () => root.findAll((e) => e.classList.contains('pb-bar'))[0].textContent };
}

test('the page: modules in the order of the instrument, the editor\'s values as controls, no cord in the default patch', async () => {
  const undo = installFakeDom();
  try {
    const { root, page, rows, said } = await open();
    const titles = root.findAll((e) => e.classList.contains('pp-head')).map((e) => e.textContent);
    assert.deepEqual(titles, ['S&H', 'LFO-1', 'VCO-1', 'AUDIO MIXER', 'VCF', 'VCA', 'EFFECT', 'PORTAMENTO', 'LFO-2', 'GLIDE / LFO', 'VCO-2', 'RING MOD', 'NOISE', 'VCF ADSR', 'ADSR', 'VCA ADSR', 'CONTROL', 'ARPEGGIO']);
    assert.equal(root.findAll((e) => e.classList.contains('fader')).length, 42, 'the amounts as faders, as on the instrument');
    assert.equal(root.findAll((e) => e.classList.contains('pp-jack')).length, 29);
    assert.equal(page.panel.wires.childNodes.length, 7, 'the seven internal connections, no cord');
    assert.match(said(), /0 cords/);
    assert.equal(rows().length, 15); assert.ok(rows().every((r) => r.sel.value === '0'));
    assert.deepEqual(rows().find((r) => r.cells[0] === 'VCF LFO IN').cells.slice(1, 2).concat(rows().find((r) => r.cells[0] === 'VCF LFO IN').cells[4]), ['VcfLfo', 'LFO-1 OUT'], 'the unit\'s own name, and what the input gets without a cord');
    page.destroy();
  } finally { undo(); }
});

test('the page: each cord change is one live edit; replace, move (keeps the colour), remove, colour, undo and redo', async () => {
  const undo = installFakeDom();
  try {
    const { page, sent, v, status, said, rows, data } = await open(), { panel } = page, last = (n = 1) => sent.slice(-n).map((s) => s.key);
    panel.host.plug('lfo2.out', 'vcf.lfo');
    assert.equal(sent.length, 1, 'one message'); assert.equal(sent[0].key, 'patch:vcf_lfo_in'); assert.deepEqual([...sent[0].pm.data], [0, 0, 0, 0, 0, 0, 0, 3]);
    assert.equal(v('vcf_lfo_in'), 3); assert.equal(status(), 'LFO-2 OUT connected to VCF LFO IN.'); assert.match(said(), /1 cord(?!s)/);
    assert.deepEqual(panel.wires.childNodes.filter((x) => x.tagName === 'PATH').map((x) => x.getAttribute('class')).sort(), ['inner', 'inner', 'inner', 'inner', 'inner', 'inner', 'q9'], 'the cord takes the place of the internal connection, in its stored colour');
    assert.equal(rows().find((r) => r.cells[0] === 'VCF LFO IN').sel.value, '3', 'the list follows');
    panel.host.plug('lfo2.out', 'vcf.lfo'); assert.equal(sent.length, 1, 'the same cord again: nothing sent');
    panel.host.plug('sh.out', 'vcf.lfo'); assert.equal(sent.length, 2, 'another output into the input: one message'); assert.equal(v('vcf_lfo_in'), 4);

    page.colour('vcf.lfo', 4); // red
    assert.deepEqual(last(), ['patch:cable_color_b']); assert.equal(K.colorOf(data(), P, 9), 4); assert.equal(status(), 'VCF LFO IN: red cord.');
    panel.host.move('vcf.lfo', 'fx.manual');
    assert.deepEqual(last(3), ['patch:phaser_manual_in', 'patch:vcf_lfo_in', 'patch:cable_color_b'], 'the new input, the old one, the colour the cord keeps');
    assert.deepEqual([v('vcf_lfo_in'), v('phaser_manual_in'), K.colorOf(data(), P, 14)], [0, 4, 4]);
    assert.equal(status(), 'Cord moved from VCF LFO IN to PHASER MANUAL IN.');
    const n = sent.length;
    page.step(true); assert.deepEqual([v('vcf_lfo_in'), v('phaser_manual_in'), K.colorOf(data(), P, 14)], [4, 0, 14], 'Undo takes the whole move back');
    assert.equal(sent.length, n + 3); assert.equal(status(), 'Undone.');
    page.step(false); assert.deepEqual([v('vcf_lfo_in'), v('phaser_manual_in')], [0, 4], 'Redo');
    panel.host.unplug('fx.manual'); assert.equal(v('phaser_manual_in'), 0); assert.equal(status(), 'Cord removed from PHASER MANUAL IN.'); assert.match(said(), /0 cords/);
    for (const s of sent) assert.ok(s.pm?.ok && s.pm.data.length === 8, 'every message a DT1 of one 8-nibble value');
    page.destroy();
  } finally { undo(); }
});

test('the page: the list sets the same values; a patch from the unit redraws the cords and the controls', async () => {
  const undo = installFakeDom();
  try {
    const { g, root, page, sent, rows, v, said } = await open();
    const row = (name) => rows().find((r) => r.cells[0] === name);
    change(row('RING MOD IN').sel, '11'); assert.equal(v('ring_mod_in'), 11); assert.equal(sent.at(-1).key, 'patch:ring_mod_in');
    assert.match(row('RING MOD IN').cells[3], /Yellow/, 'the colour of the cord');
    change(row('RING MOD IN').sel, '0'); assert.equal(v('ring_mod_in'), 0); assert.equal(row('RING MOD IN').cells[3], '-');
    // a control: the same path, and Undo
    const cut = root.findAll((e) => e.classList.contains('fader')).find((e) => e.attributes.title === 'VCF: Cutoff' || e.title === 'VCF: Cutoff');
    assert.ok(cut, 'the Cutoff fader');
    const mode = root.findAll((e) => e.title === 'S&H: Mode')[0].findAll((e) => e.tagName === 'SELECT')[0], was = v('s_h_mode');
    change(mode, '2'); assert.equal(v('s_h_mode'), 2); assert.equal(sent.at(-1).key, 'patch:s_h_mode', 'sent as the Patch page sends it');
    page.step(true); assert.equal(v('s_h_mode'), was); assert.equal(mode.value, String(was), 'Undo sets the control back'); assert.equal(sent.at(-1).key, 'patch:s_h_mode');
    // a patch arrives (Get from device, a library patch, the generator)
    const d = obj.init(); set(d, 'vco_2_sync_in', 5); set(d, 'glide_in', 2); set(d, 'vcf_cutoff_frequency', 77); writeParam(d, P.get('cable_color_a'), 0x76b43210 | 0);
    const before = sent.length; g.setObjectData('patch', d); await settle(1);
    assert.equal(sent.length, before, 'showing a patch sends nothing');
    assert.match(said(), /2 cords/);
    assert.deepEqual(page.panel.host.cords(), [{ from: 'lfo1.out', to: 'glide.in', color: 3 }, { from: 'sh.clk', to: 'vco2.sync', color: 11 }]);
    assert.equal(row('VCO-2 SYNC IN').sel.value, '5'); assert.match(row('VCO-2 SYNC IN').cells[3], /Pink/);
    assert.equal(page.panel.jacks.get('vco2.sync').el.getAttribute('aria-label'), 'VCO-2 SYNC IN: cord from S&H CLK OUT.');
    assert.equal(page.panel.wires.childNodes.filter((x) => x.tagName === 'PATH' && x.getAttribute('class') === 'inner').length, 6, 'no internal line into the plugged input');
    assert.equal(root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Undo')[0].disabled, true, 'a new patch is a new start for Undo');
    page.destroy();
  } finally { undo(); }
});
