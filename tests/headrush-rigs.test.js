// The rig files of the Headrush units (js/devices/defs/headrush-rig-file.js, headrush-rigs.js) with rigs of our own. docs/devices/headrush.md.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom(); after(() => restore());
const F = await import('../js/devices/defs/headrush-rig-file.js'), T = await import('../js/devices/defs/headrush-rig-table.js'), { rigPage, stepsOf } = await import('../js/devices/defs/headrush-rigs.js'), { headrush, UNITS } = await import('../js/devices/defs/headrush-remote.js');
const MODS = ['Green JRC-OD', 'Amp', 'Cab', 'Tape Echo', 'AIR Reverb'], rig = () => F.newRig('TEST RIG', MODS), again = (f) => F.openFile(F.saveFile(f), `${f.name}.${f.kind}`), val = (f, m, k) => F.valueOf(F.nodeOf(f, m).children[k]);
const block = (name) => F.openFile(JSON.stringify({ id: 'x', type: name, content: JSON.stringify({ data: { [name]: F.newNode(name) }, info: { version: '1.0.9' } }) }), 'MY BLOCK.block');

test('the table: every module of the unit has settings, with unique keys and names and a start in range', () => {
  const names = T.MODULE_NAMES.filter((n) => n !== 'Empty Slot'); assert.equal(names.length, 167); assert.equal(T.AMPS.length, 33); assert.equal(new Set(T.AMPS.map((a) => a[0])).size, 33);
  for (const n of names) {
    const b = F.baseOf(n); assert.ok(['Amp', 'Cab', 'FX-Loop'].includes(b) || T.MODULES[b]?.length, n); if (b === 'FX-Loop') continue; const node = F.newNode(n), l = F.fieldsOf(n, node); assert.ok(l.length, n);
    assert.equal(new Set(l.map((x) => x.key)).size, l.length, n); assert.equal(new Set(l.map((x) => x.label)).size, l.length, `${n}: ${l.map((x) => x.label)}`); assert.deepEqual(F.unknownOf(n, node), [], n);
    for (const { key, spec } of l) { const v = F.valueOf(node.children[key]); if (spec[0] === 'n' || spec[0] === 'l') assert.ok(v >= spec[1] && v <= spec[2], `${n} ${key}`); if (spec[0] === 'e') assert.ok(spec[1].includes(v), `${n} ${key}`); }
  }
  for (const [name, knobs] of T.AMPS) { const node = F.newNode('Amp'); node.children.Type.string = name; assert.deepEqual(F.fieldsOf('Amp', node).slice(1, -1).map((x) => x.label), knobs.map((k) => k[1]), name); }
});

test('a file without a change is saved as it was; a change touches one value', () => {
  const text = `${JSON.stringify(JSON.parse(rig().text), null, 2)}\n`, f = F.openFile(text, 'A.rig'); assert.equal(F.saveFile(f), text); assert.equal(F.setValue(f, 'Amp', 'GainA', 50), false); assert.equal(F.saveFile(f), text);
  F.setValue(f, 'Amp', 'GainA', 71); const a = JSON.parse(F.saveFile(f)), b = JSON.parse(text); assert.equal(typeof a.content, 'string'); const x = JSON.parse(a.content), y = JSON.parse(b.content); assert.equal(x.data.Patch.children.Amp.children.GainA.value, 71);
  y.data.Patch.children.Amp.children.GainA.value = 71; assert.deepEqual(x, y); delete a.content; delete b.content; assert.deepEqual(a, b);
  const o = JSON.parse(text); o.content = JSON.parse(o.content); const g = F.openFile(JSON.stringify(o), 'A.rig'); F.setValue(g, 'Amp', 'GainA', 1); assert.equal(typeof JSON.parse(F.saveFile(g)).content, 'object', 'the form of the file stays');
});

test('what the table does not know stays, and is shown', () => {
  const f = rig(), c = F.nodeOf(f, 'Tape Echo').children; c.New = { type: 9, value: 5, more: 1 }; F.setValue(f, 'Tape Echo', 'Mix', 12); assert.deepEqual(F.unknownOf('Tape Echo', F.nodeOf(f, 'Tape Echo')), [['New', '5']]); assert.deepEqual(F.nodeOf(again(f), 'Tape Echo').children.New, { type: 9, value: 5, more: 1 });
});

test('the tempo switch changes the kind of the time or the rate', () => {
  const f = rig(); F.setValue(f, 'Tape Echo', 'Sync', true); assert.deepEqual(F.nodeOf(f, 'Tape Echo').children.Delay, { type: 4, string: '1/4' }); assert.deepEqual(F.fieldsOf('Tape Echo', F.nodeOf(f, 'Tape Echo')).find((x) => x.key === 'Delay').spec[1], T.NOTES);
  F.setValue(f, 'Tape Echo', 'Delay', '3/8'); assert.equal(val(again(f), 'Tape Echo', 'Delay'), '3/8'); F.setValue(f, 'Tape Echo', 'Sync', false); assert.equal(F.nodeOf(f, 'Tape Echo').children.Delay.type, 0);
  const p = F.newRig('P', ['Panner']); F.setValue(p, 'Panner', 'Sync', true); assert.equal(val(p, 'Panner', 'Rate'), '1/4'); assert.equal(typeof val(p, 'Panner', 'Delay'), 'number', 'the delay of the panner is a shift, not a time'); const a = rig(); F.setValue(a, 'Amp', 'TremSync', true); assert.equal(val(a, 'Amp', 'TremSpeed'), '1/4'); assert.equal(val(a, 'Amp', 'TremSpeed2'), '1/4');
});

test('the chain: swap, clear, and a block file over a module or as a new one', () => {
  const f = rig(); assert.deepEqual(F.slotsOf(f).slice(0, 6), [...MODS, 'Empty Slot']); F.setSlot(f, 0, 'Cab'); assert.deepEqual(F.slotsOf(f).slice(0, 3), ['Cab', 'Amp', 'Green JRC-OD']); F.setSlot(f, 1, 'Empty Slot'); assert.ok(F.nodeOf(f, 'Amp'), 'its settings stay');
  const b = block('Chorus'); F.setValue(b, 'Chorus', 'Mix', 33); assert.deepEqual(F.putBlock(f, b), { name: 'Chorus', slot: 1, fresh: true }); assert.equal(val(again(f), 'Chorus', 'Mix'), 33); F.setValue(b, 'Chorus', 'Mix', 44); assert.equal(F.putBlock(f, b).fresh, false); assert.equal(val(f, 'Chorus', 'Mix'), 44);
  const full = F.newRig('FULL', T.MODULE_NAMES.filter((n) => !/ 2$|Empty|FX|Chorus/.test(n)).slice(0, 11)); assert.equal(F.putBlock(full, b), null); assert.equal(full.changed, false);
});

test('switches, knobs and pedals name what they move as the unit does', () => {
  const f = rig(); F.setAssign(f, 'Pedal1', 1, 'module', 'Amp'); assert.equal(F.assignsOf(f, 'Pedal1')[0].target, 'Inst Volume'); F.setAssign(f, 'Pedal1', 1, 'min', 20); F.setAssign(f, 'RigEncoder', 2, 'module', 'Output'); F.setAssign(f, 'RigEncoder', 2, 'target', 'Rig Volume');
  F.setAssign(f, 'FootSwitch', 3, 'module', 'Cab'); assert.deepEqual(F.targetsOf(f, 'FootSwitch', 'Cab'), ['On', 'Axis']); assert.deepEqual(F.targetsOf(f, 'RigEncoder', 'Mix').slice(0, 2), ['A Level', 'A Pan']); F.setFlag(f, 'Pedal1', 'PedalMode', 'Advanced');
  const g = again(f); assert.deepEqual(F.assignsOf(g, 'Pedal1')[0], { i: 1, module: 'Amp', target: 'Inst Volume', min: 20, max: 100 }); assert.equal(F.assignsOf(g, 'FootSwitch')[2].target, 'On'); assert.equal(F.flagOf(g, 'Pedal1', 'PedalMode').string, 'Advanced'); F.setAssign(g, 'Pedal1', 1, 'module', 'Unassigned'); assert.equal(F.assignsOf(g, 'Pedal1')[0].target, '');
});

test('footswitches: the mode of new and of old files, colour and text', () => {
  const f = rig(), row = () => F.assignsOf(again(f), 'FootSwitch')[1]; assert.deepEqual(row().modes, ['Toggle', 'Scene']); assert.ok(F.setSwitch(f, 2, 'mode', 'Scene')); assert.equal(F.setSwitch(f, 2, 'mode', 'Scene'), false); F.setSwitch(f, 2, 'colour', 'Red'); F.setSwitch(f, 2, 'text', 'LEAD');
  assert.deepEqual([row().mode, row().colour, row().text], ['Scene', 'Red', 'LEAD']); const c = f.inner.FootSwitch.data.FootSwitch.children; assert.equal(c.ModeNew2.type, 4);
  for (const k of Object.keys(c)) if (/New|Scene|Colour|Text/.test(k)) delete c[k]; c.Mode2 = { type: 1, state: false }; assert.deepEqual(row().modes, ['Toggle', 'Hold']); F.setSwitch(f, 2, 'mode', 'Hold'); assert.deepEqual(c.Mode2, { type: 1, state: true }); assert.equal(row().mode, 'Hold'); assert.equal(F.sceneOf(f, 2), null); assert.equal(F.statesOf(f, 2), null); assert.equal(F.setSwitch(f, 2, 'text', 'A'), false);
});

test('scenes: 11 rows of 36 bytes, in both states, and they follow the chain', () => {
  const f = rig(), raw = (k) => Buffer.from(f.inner.FootSwitch.data.FootSwitch.children[k].state, 'base64'); assert.equal(raw('Scene3').length, 396); assert.equal(F.sceneOf(f, 3).length, MODS.length); assert.ok(F.sceneOf(f, 3).every((x) => x.action === 0 && x.preset === 'No Preset'));
  assert.ok(F.setScene(f, 3, 0, 1, 'action', 2)); assert.ok(F.setScene(f, 3, 0, 1, 'preset', 'CLEAN')); assert.ok(F.setScene(f, 3, 1, 4, 'action', 1)); assert.equal(raw('Scene3').readUInt32LE(36), 2); assert.equal(raw('Scene3').toString('latin1', 40, 44), 'Amp\0'); assert.equal(F.setScene(f, 3, 0, 9, 'action', 1), false); assert.equal(F.setScene(f, 3, 0, 1, 'action', 3), false);
  F.setSlot(f, 0, 'Amp'); const s = F.sceneOf(again(f), 3); assert.deepEqual(s[0], { slot: 0, module: 'Amp', action: 2, preset: 'CLEAN' }); assert.deepEqual(s[1], { slot: 1, module: MODS[0], action: 0, preset: 'No Preset' }); assert.equal(F.sceneOf(f, 3, 1)[4].action, 1);
  F.setSlot(f, 0, 'Empty Slot'); assert.equal(raw('Scene3').readUInt32LE(0), 0); assert.equal(raw('Scene3').toString('latin1', 4, 14), 'Empty Slot'); assert.equal(F.sceneOf(f, 3).length, MODS.length - 1); F.setScene(f, 3, 0, 1, 'preset', ''); assert.equal(F.sceneOf(f, 3)[0].preset, 'No Preset');
  assert.equal(F.statesOf(f, 3), 1); assert.ok(F.setStates(f, 3, 2)); assert.equal(F.setStates(f, 3, 3), false); assert.equal(F.statesOf(again(f), 3), 2); f.inner.FootSwitch.data.FootSwitch.children.Scene3.state = 'AAAA'; assert.equal(F.sceneOf(f, 3), null);
});

test('the author and the colour of a rig', () => {
  const f = rig(); assert.ok(F.setCard(f, 'author', 'Me')); assert.ok(F.setCard(f, 'color', 4)); assert.deepEqual(F.cardOf(again(f)), { author: 'Me', color: 4 }); assert.equal(F.setCard(f, 'color', 4), false); assert.equal(F.setCard(block('Amp'), 'author', 'Me'), false);
});

test('names and setlists', () => {
  const f = rig(); F.rename(f, 'A/B: a very long name for a rig'); assert.equal(f.name, 'AB a very long name fo'); assert.equal(val(f, 'Rig', 'PresetName'), f.name); assert.equal(F.rename(f, ' /'), false);
  const s = F.openFile(JSON.stringify({ id: '1', rigs: ['a', 'b', ''], rig_names: ['One', 'Two', ''] }), 'Live.setlist'); assert.deepEqual(F.setlistRows(s), ['One', 'Two', 'Empty']); F.moveRig(s, 0, 1); assert.equal(F.moveRig(s, 0, -1), false); assert.deepEqual(JSON.parse(F.saveFile(s)), { id: '1', rigs: ['b', 'a', ''], rig_names: ['Two', 'One', ''] });
});

test('a wrong file gives a clear text', () => {
  for (const [t, n, say] of [['x', 'a.txt', /not a .rig/], ['x', 'a.rig', /not JSON/], ['[]', 'a.rig', /no data/], ['{"content":"{"}', 'a.rig', /damaged/], ['{"content":"{}"}', 'a.block', /no settings/], ['{"content":"{\\"data\\":{}}"}', 'a.rig', /no modules/], ['{}', 'a.setlist', /no list/]]) assert.throws(() => F.openFile(t, n), say, n);
});

test('steps: whole numbers that show the value of the table', () => {
  for (const m of Object.values(T.MODULES)) for (const [k, , spec] of m) { if (!'nl'.includes(spec[0])) continue; const s = stepsOf(spec); assert.ok(s.min < s.max, k); assert.equal(s.toStep(s.toValue(s.max)), s.max); if (s.scale) for (const t of [0, .3, 1]) assert.ok(Math.abs(s.scale.pos(s.scale.value(t)) - t) < .05 || s.scale.value(t) < 60, k); }
  assert.equal(stepsOf(['n', -24, 0, 1, 'dB', 0]).format(-128), '-12.8 dB');
});

test('the page: opens the demo rig, changes it, opens a file; the Looperboard has no rigs', async () => {
  assert.deepEqual(Object.keys(UNITS).filter((id) => !headrush(id).pages.some((p) => p.key === 'rigs')), ['looperboard']);
  const root = document.createElement('div'), v = rigPage(UNITS.mx5)(root, { demo: true }); byText(root, 'button', 'Tape Echo').click(); assert.ok(root.textContent.includes('Record Level')); byText(root, 'button', 'Amp').click(); assert.ok(root.textContent.includes('Inst Volume'));
  assert.ok(root.textContent.includes('keep the original file')); assert.ok(root.textContent.includes('Slot 11') && root.textContent.includes('Pedal B 4')); assert.ok(root.textContent.includes('Scenes') && root.textContent.includes('is in Toggle mode')); byText(root, 'button', 'Footswitch 5').click(); assert.ok(root.textContent.includes('Footswitch 5 is in Toggle mode')); v.refresh(); v.destroy();
  const r2 = document.createElement('div'), make = document.createElement; rigPage(UNITS.core)(r2, {}); assert.ok(!r2.textContent.includes('Slot 1')); const s = F.openFile(JSON.stringify({ rigs: ['a'], rig_names: ['One'] }), 'x.setlist');
  document.createElement = (t) => { const el = make.call(document, t); if (t === 'input') el.click = () => { el.files = [{ name: 'Live.setlist', text: async () => s.text }]; el.dispatchEvent(new Event('change')); document.createElement = make; }; return el; };
  byText(r2, 'button', 'Open files').click(); await settle(); await settle(); assert.ok(r2.textContent.includes('One'));
});
