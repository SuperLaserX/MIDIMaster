// opsix, queue row 74 (the user's report of 2026-12-21 on program 403 "Certain Doom"): every section of the Program
// page draws its cards (the layout named only the voice and operator cards, and Filter, EG / LFO, Virtual Patch, FX1-3,
// Arpeggiator and Sequencer said "Nothing in this section applies"), and Edit in the Panel page's program list keeps
// the program's name (it blanked it, in the list and in the Program list of the Panel page).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { installFakeDom, settle, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const def = (await import('../js/devices/defs/korg-opsix.js')).default;
const { initPanel } = await import('../js/devices/defs/korg-opsix.js');
const P = await import('../js/devices/defs/korg-opsix-program.js');
const { editorView } = await import('../js/devices/generic/views/editor.js');
const { readParam, formatParam } = await import('../js/core/model/memmap.js');

// program 403 as the unit stores it (read over the USB link by row 74; the owner's sound, not a factory one: kept under re/)
const P403 = 're/korg/opsix/row74/p403-certain-doom.bin';
const obj = (key) => def.objects.find((o) => o.key === key);

function makeG(objectData) {
  const g = new Emitter();
  Object.assign(g, {
    def, entry: { model: 'opsix' }, objectData, slotNames: {}, loadedKeys: new Set(Object.keys(objectData)), loading: new Set(),
    setBusy() {}, error: (e) => { throw e; }, connected: false, client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
    setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); this.loadedKeys.add(key); this.emit('object', key); },
    setSlotName(key, bank, slot, name) { (this.slotNames[key] ??= new Map()).set(`${bank}:${slot}`, name); this.emit('names', key); },
  });
  Object.defineProperty(g, 'ctx', { get: () => ({ deviceId: 0, channel: 0, data: g.objectData, names: g.slotNames }) });
  return g;
}
const sectionList = (root) => root.findAll((e) => e.tagName === 'SELECT' && e.parentNode?.classList?.contains('section-bar'))[0];
const cardTitles = (root) => root.findAll((e) => e.classList?.contains('card') && !e.classList.contains('slots')).map((c) => c.findAll((x) => x.tagName === 'H2')[0]?.textContent);

test('opsix Program page: the layout lists every group of its parameters, in their order (the matrix keeps its rows)', () => {
  const o = obj('program');
  const groups = [...new Set(o.params.map((p) => p.group))];
  assert.deepEqual(o.layout.map((l) => l.group), groups);
  const m = o.layout.find((l) => l.group === 'Matrix');
  assert.ok(m.wide && m.rows.length === 6 && m.rows[0].keys.length === 7);
  // each section's cards in the order of its parameters (Voice: Algorithm, Program, Voice first, as before)
  const of = (s) => [...new Set(o.params.filter((p) => p.section === s).map((p) => p.group))];
  assert.deepEqual(of('voice').slice(0, 3), ['Algorithm', 'Program', 'Voice']);
  assert.deepEqual(of('op1').slice(0, 4), ['Mode', 'Pitch', 'EG', 'Key Track']);
});

async function everySection(data) {
  const o = { ...obj('program'), badge: null };
  const g = makeG({ program: data });
  const root = document.createElement('div');
  const v = editorView(root, g, { autoFetch: false }, o);
  await settle(2);
  const listed = sectionList(root).findAll((e) => e.tagName === 'OPTION').map((x) => [x.value, x.textContent]);
  const drawn = {};
  for (const [key, label] of listed) {
    change(sectionList(root), key);
    await settle(1);
    assert.ok(!root.textContent.includes('Nothing in this section applies'), `${label}: something to show`);
    drawn[label] = cardTitles(root);
  }
  v.destroy();
  return { listed: listed.map((x) => x[1]), drawn };
}
const EXPECT = {
  Filter: ['Filter', 'Filter Mod'], 'EG / LFO': ['EG1 (Pitch)', 'EG2 (Filter)', 'EG3', 'LFO1 (OP)', 'LFO2 (Filter)', 'LFO3'],
  FX1: ['Effect', 'Parameters'], FX2: ['Effect', 'Parameters'], FX3: ['Effect', 'Parameters'], Arpeggiator: ['Arpeggiator'],
  Sequencer: ['Sequencer', 'Motion', 'Steps'], OP1: ['Mode', 'Pitch', 'EG', 'Key Track', 'P MOD', 'LMOD'],
  Voice: ['Algorithm', 'Program', 'Voice', 'Program Pitch', 'Home'],
};

test('opsix Program page: every section is listed and draws its cards (the init program)', async () => {
  const { listed, drawn } = await everySection(P.initProgram());
  assert.deepEqual(listed, ['Voice', 'Algorithm', 'User Algorithm', 'OP1', 'OP2', 'OP3', 'OP4', 'OP5', 'OP6', 'Filter', 'EG / LFO', 'Virtual Patch', 'FX1', 'FX2', 'FX3', 'Arpeggiator', 'Sequencer']);
  for (const [label, cards] of Object.entries(EXPECT)) assert.deepEqual(drawn[label], cards, label);
  assert.deepEqual(drawn['Virtual Patch'], ['Virtual Patch']); // (one table: a row for each patch)
});

test('opsix Program page: 403 "Certain Doom" shows what the unit holds in the sections that were empty (skipped without the unit\'s copy)', async (t) => {
  if (!existsSync(P403)) { t.skip(`${P403} not present`); return; }
  const it = P.programsOf(new Uint8Array(readFileSync(P403)))[0];
  assert.equal(it?.name, 'Certain Doom');
  const { drawn } = await everySection(it.data);
  for (const [label, cards] of Object.entries(EXPECT)) assert.deepEqual(drawn[label], cards, label);
  // the values the opsix itself showed for 403 over the USB link (row 74, 2026-12-21: GetDeepDigest of the edit buffer)
  const o = obj('program');
  const text = (key) => { const p0 = o.params.find((p) => p.key === key); const p = p0.dynamic ? { ...p0, ...p0.dynamic(it.data, {}) } : p0; return formatParam(p, readParam(it.data, p)); };
  const byLabel = (section, label) => o.params.find((p) => p.section === section && p.label === label && !(p.dynamic?.(it.data, {}).hidden))?.key;
  assert.equal(text(byLabel('filter', 'Enable')), 'On');
  assert.equal(text(byLabel('filter', 'Type')), 'HPF 24');           // unit: 4-pole HP
  assert.equal(text(byLabel('fx1', 'Type')), 'Distortion');
  assert.equal(text(byLabel('fx2', 'Type')), 'Early Reflection');   // unit: Early Reflections
  assert.equal(text(byLabel('fx3', 'Type')), 'Tape Echo (BPM)');    // unit: Tape Echo, Tap1 Sync System Tempo
  assert.equal(text(byLabel('arp', 'Run')), 'Off');
  assert.equal(text(byLabel('arp', 'Resolution')), '1/16');
  // V.PATCH 5: the unit's Filter Resonance modulation (source CC 1: JS +Y, intensity 37.81)
  const vp = (n, label) => o.params.find((p) => p.section === 'vpatch' && p.group === `V.PATCH ${n}` && p.label === label)?.key;
  assert.deepEqual(['Source', 'INT', 'Destination'].map((l) => text(vp(5, l))), ['MOD WHEEL', '+37.81', 'FILTER RESO']);
  // the sequencer: Length 16, Step Resolution 1/4
  assert.equal(text(byLabel('seq', 'Length')), '16');
  assert.equal(text(byLabel('seq', 'Step Resolution')), '1/4');
});

test('opsix Panel page: Edit in the program list keeps the program\'s name (list and Program list)', async () => {
  const panel = obj('panel');
  // the unit's reads stubbed: Edit selects the program and reads its 22 values (MIDI-CI)
  const o = { ...panel, slots: { ...panel.slots, fetch: async (api, bank, i) => { const d = initPanel(); const n = bank * 100 + i; d[22] = n >> 8; d[23] = n & 255; return d; } } };
  const g = makeG({ panel: initPanel() });
  g.slotNames.panel = new Map([['4:1', 'Absolute Density'], ['4:2', 'Certain Doom'], ['4:3', 'City Of Lights']]);
  const root = document.createElement('div');
  const v = editorView(root, g, { autoFetch: false }, o);
  await settle(2);
  const bankSel = root.findAll((e) => e.tagName === 'SELECT' && e.parentNode?.classList?.contains('card-head'))[0];
  change(bankSel, '4');
  await settle(2);
  const row = root.findAll((e) => e.tagName === 'TR' && e.textContent.startsWith('403'))[0];
  assert.match(row.textContent, /^403Certain Doom/);
  // the slot list has one action row: select the slot, then Edit
  row.click();
  root.findAll((e) => e.classList.contains('slots'))[0].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Edit 403')[0].click();
  await settle(4);
  assert.equal(g.slotNames.panel.get('4:2'), 'Certain Doom');
  assert.match(root.findAll((e) => e.tagName === 'TR' && e.textContent.startsWith('403'))[0].textContent, /^403Certain Doom/);
  // the Program card's list: the program read with its name
  const prog = root.findAll((e) => e.tagName === 'SELECT' && e.findAll((x) => x.tagName === 'OPTION').length === 500)[0];
  assert.equal(prog.value, '402');
  assert.equal(prog.findAll((x) => x.tagName === 'OPTION' && x.selected)[0]?.textContent, '403 Certain Doom');
  v.destroy();
});
