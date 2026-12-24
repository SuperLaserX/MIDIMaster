// The Generator's Play into a user program (queue row 62a, generator.playInto; views/generator.js): the DigiTech DSP-256,
// DSP-256XL and DSP-128 Plus have no edit buffer, so Play writes the result into the user program chosen on the Program
// page, after reading that program and keeping it (the device's state and a Branch Library entry). Leaving the page or
// the device while a result is there asks: keep it, or put the backup back (written, read back and compared); a
// reload finds an unsettled backup; a Store into that slot settles it; Store and Write and load name the slot and what
// it holds first (slots.storeQuestion, sendAll.question). Through the real device context (generic/module.js) and its
// client, with each editor's simulator as the unit (the demo transport); dialogs answered in the fake DOM.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText, answer, openDialog, change } from './helpers/fakedom.js';
import { loadDef } from '../js/devices/registry.js';
import * as G from '../js/devices/generic/generator.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const MODELS = [
  ['digitech-dsp256', 'DSP-256', '../js/devices/defs/digitech-dsp256.js'],
  ['digitech-dsp256xl', 'DSP-256XL', '../js/devices/defs/digitech-dsp256xl.js'],
  ['digitech-dsp128plus', 'DSP-128 Plus', '../js/devices/defs/digitech-dsp128plus.js'],
];

/** The Branch Library in memory (core/library.js's calls). */
function memLibrary() {
  const m = new Map();
  let n = 0;
  return {
    m,
    async list(device) { return [...m.values()].filter((e) => e.device === device); },
    async put(e) { const x = { created: Date.now() + n, kind: 'sysex', notes: '', ...e, id: e.id || ++n }; m.set(x.id, x); return x.id; },
    async update(id, patch) { const e = m.get(id); if (e) m.set(id, { ...e, ...patch }); },
    async remove(id) { m.delete(id); },
  };
}

/** A device context (generic/module.js) on the demo transport: the editor's simulator answers. */
async function device(id, model, library) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const def = await loadDef(id);
  const errors = [];
  const host = {
    demo: true, _t: null, get transport() { return this._t; }, useTransport(t) { this._t = t; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 800, bytesPerSecond: 3125 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    library, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id, model }, def);
  g.client.gapAfterFn = null; // the unit's pauses (def.gapAfter) are the emulator check's: here the order counts
  const sim = g.transport.sim;
  const requests = [];
  const handle = sim.handle.bind(sim);
  sim.handle = (d) => { if (d[0] === 0xf0 && d[6] === 0x00) requests.push(Array.from(d)); return handle(d); };
  return { g, def, sim, errors, requests, obj: def.objects.find((o) => o.key === 'effect') };
}

async function until(fn, what, n = 400) {
  for (let i = 0; i < n; i++) { if (fn()) return; await settle(1); }
  assert.fail(`timed out: ${what}`);
}

async function page(g, obj) {
  const { generatorView } = await import('../js/devices/generic/views/generator.js');
  const root = document.createElement('div');
  document.body.appendChild(root);
  const view = generatorView(root, g, {}, obj);
  await settle(2);
  return { root, view };
}
const kids = (root) => root.findAll((e) => e.tagName === 'TR' && e.parentNode?.parentNode?.classList?.contains('gen-kids'));
async function generate(root) {
  const sel = root.findAll((e) => e.tagName === 'SELECT' && e.attributes['aria-label'] === 'How')[0];
  sel.value = 'random'; sel.dispatchEvent(new Event('change'));
  byText(root, 'button', 'Generate').click();
  await until(() => kids(root).length === 16, 'children');
}
const kidButton = (root, i, label) => kids(root)[i].findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0];

for (const [id, model, path] of MODELS) {
  test(`${model}: Play writes into the chosen user program, read and kept first; leaving asks keep or put back`, async () => {
    const M = await import(path);
    const U = M._test.unit;
    U.dump = null; U.target = 11;
    const lib = memLibrary();
    const { g, sim, obj, errors, requests } = await device(id, model, lib);
    const slotOf = (n = 11) => Array.from(M.programFromDump(sim.state.dump, n));
    const loaded = () => (sim.state.current ?? sim.current);
    const original = slotOf();
    assert.equal(G.sendMode(obj), 'into');

    // ------------------------------------------------------------------ Play: backup, then the write
    const { root, view } = await page(g, obj);
    assert.match(root.textContent, /Play writes into user program 12, selected on the Program page/);
    await generate(root);
    const titleOf = (d) => obj.slots.name(d);
    const childData = async (i) => {
      // the child's data: Edit puts it on the Program page
      kidButton(root, i, 'Edit').click();
      return Uint8Array.from(g.objectData.effect);
    };
    const c3 = await childData(3);
    kidButton(root, 3, 'Play').click();
    await until(() => slotOf().join() === Array.from(c3).join(), 'child 3 in user program 12');
    assert.equal(requests.length, 1, 'the slot read once (the backup)');
    await until(() => loaded() === 11, 'loaded with a program change, so it is heard');
    const entries = () => [...lib.m.values()].filter((e) => e.generatorBackup);
    await until(() => entries().length === 1, 'the backup in the Branch Library');
    const e1 = entries()[0];
    assert.equal(e1.name, 'Backup of user program 12 before the Generator');
    assert.deepEqual(e1.generatorBackup.data, original, 'the backup is the program the slot held');
    assert.equal(e1.generatorBackup.settled, null);
    assert.ok(e1.bytes.length > 20 && e1.bytes[0] === 0xf0, 'the entry holds the program message');
    assert.deepEqual(Array.from(obj.fromSyx([e1.bytes.subarray(0, e1.bytes.indexOf(0xf7) + 1)].map((x) => Uint8Array.from(x))) || []).slice(0, M.PROG), original.slice(0, M.PROG), 'its message reads back as the backup');
    await until(() => /User program 12 holds the Generator's result/.test(root.textContent), 'the page says so');
    assert.equal(g.leaveAsks(), true, 'leaving the device asks');

    // a second Play: no second backup, the new result in the slot
    const c5 = await childData(5);
    kidButton(root, 5, 'Play').click();
    await until(() => slotOf().join() === Array.from(c5).join(), 'child 5 in user program 12');
    assert.equal(requests.length, 1, 'no second read');
    assert.equal(entries().length, 1);

    // ------------------------------------------------------------------ leaving the page: put the backup back
    view.destroy();
    await settle(3);
    assert.match(openDialog()?.textContent || '', /User program 12 holds a result the Generator played into it/);
    await answer(`Put "${titleOf(Uint8Array.from(original))}" back`);
    await until(() => slotOf().join() === original.join() && entries()[0].generatorBackup.settled === 'back', 'put back, read back');
    assert.equal(requests.length, 2, 'read back after the write');
    assert.match(entries()[0].notes, /Put back and read back equal/);
    assert.equal(g.leaveAsks(), false);

    // ------------------------------------------------------------------ leaving the device: Stay, then Keep
    const p2 = await page(g, obj);
    await generate(p2.root);
    kidButton(p2.root, 2, 'Edit').click();
    const c2 = Uint8Array.from(g.objectData.effect);
    kidButton(p2.root, 2, 'Play').click();
    await until(() => slotOf().join() === Array.from(c2).join(), 'child 2 in user program 12');
    assert.equal(entries().length, 2, 'a new backup for the new result');
    let left = g.beforeLeave();
    await settle(2);
    assert.equal(openDialog()?.label ?? openDialog()?.getAttribute('label'), `Leave the ${model}?`);
    await answer('Stay');
    assert.equal(await left, false, 'Stay: the device stays open');
    assert.equal(g.leaveAsks(), true);
    left = g.beforeLeave();
    await answer('Keep the result');
    assert.equal(await left, true);
    assert.deepEqual(slotOf(), Array.from(c2), 'the result stays');
    const e2 = entries().sort((a, b) => b.created - a.created)[0];
    assert.equal(e2.generatorBackup.settled, 'kept');
    p2.view.destroy();
    await settle(3);
    assert.equal(openDialog(), null, 'settled: leaving the page asks nothing');

    // ------------------------------------------------------------------ a Store into that slot settles it
    const p3 = await page(g, obj);
    await generate(p3.root);
    kidButton(p3.root, 1, 'Play').click();
    await until(() => g.leaveAsks(), 'played');
    kidButton(p3.root, 6, 'Edit').click();
    const c6 = Uint8Array.from(g.objectData.effect);
    kidButton(p3.root, 6, 'Store…').click();
    await settle(2);
    const slotSel = openDialog().findAll((e) => e.tagName === 'SELECT')[0];
    change(slotSel, '11');
    await answer('Store');
    assert.match(openDialog()?.textContent || '', /into user program 12.*It replaces/s, 'the store question names the slot and what it holds');
    await answer('Store');
    await until(() => slotOf().join() === Array.from(c6).slice(0, slotOf().length).join(), 'child 6 stored');
    await until(() => !g.leaveAsks(), 'settled by the Store');
    assert.equal(entries().sort((a, b) => b.created - a.created)[0].generatorBackup.settled, 'stored');

    // ------------------------------------------------------------------ Play now goes to another slot: asked first
    kidButton(p3.root, 7, 'Play').click();
    await until(() => g.leaveAsks(), 'played into 12');
    const before20 = slotOf(20).join();
    U.target = 20;
    kidButton(p3.root, 8, 'Play').click();
    await settle(2);
    assert.match(openDialog()?.textContent || '', /Play now writes into user program 21/);
    await answer('Cancel');
    await settle(4);
    assert.equal(slotOf(20).join(), before20, 'Cancel: nothing written into user program 21');
    kidButton(p3.root, 8, 'Play').click();
    await answer('Keep the result');
    kidButton(p3.root, 8, 'Edit').click();
    const c8 = Uint8Array.from(g.objectData.effect);
    await until(() => slotOf(20).join() === Array.from(c8).join(), 'child 8 in user program 21');
    const newest = entries().sort((a, b) => b.created - a.created)[0];
    assert.equal(newest.name, 'Backup of user program 21 before the Generator');
    assert.equal(newest.generatorBackup.data.join(), before20, 'user program 21 kept first');

    // ------------------------------------------------------------------ the device closes without asking (no shell
    // question yet): the result stays, the backup unsettled; a reload finds it and puts it back
    p3.view.destroy();
    g.destroy();
    await settle(3);
    assert.equal(openDialog(), null, 'nothing to ask on a closed device');
    U.dump = null;
    const second = await device(id, model, lib);
    second.g.demo = false; // the earlier session's backup is looked for (not in demo mode)
    second.sim.state.dump.set(sim.state.dump); // the same unit
    const p4 = await page(second.g, second.obj);
    await until(() => /User program 21 holds what the Generator played into it last time/.test(p4.root.textContent), 'the unsettled backup found');
    assert.equal(second.g.leaveAsks(), true);
    byText(p4.root, 'button', 'back').click();
    await until(() => Array.from(M.programFromDump(second.sim.state.dump, 20)).join() === before20, 'put back after the reload');
    await until(() => !second.g.leaveAsks(), 'settled');
    p4.view.destroy();
    second.g.destroy();
    assert.deepEqual(errors.concat(second.errors).map((e) => e.message), []);
  });
}

test('Program page: Store and Write and load name the user program and what it holds, with Cancel', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  for (const [id, model, path] of MODELS) {
    const M = await import(path);
    const U = M._test.unit;
    U.dump = null; U.target = 4;
    const { g, sim, obj } = await device(id, model, memLibrary());
    U.dump = Uint8Array.from(sim.state.dump); // the memory read
    const sent = [];
    const send = g.client.send.bind(g.client);
    g.client.send = (b, o) => { sent.push(b); return send(b, o); };
    const d = M.factory(9);
    g.objectData.effect = Uint8Array.from(d.slice(0, obj.size));
    const root = document.createElement('div');
    document.body.appendChild(root);
    const view = editorView(root, g, { autoFetch: false }, obj);
    await settle(2);
    const held = obj.slots.name(M.programFromDump(U.dump, 4)).replace(/ +/g, ' ');
    // Write and load
    byText(root, 'button', 'Write and load').click();
    await settle(2);
    const q = openDialog()?.textContent || '';
    assert.match(q, /into user program 5.*and load it\?/s, `${model}: Write names the slot`);
    assert.ok(q.replace(/ +/g, ' ').includes(held), `${model}: and what it holds (${held})`);
    await answer('Cancel');
    assert.equal(sent.length, 0, 'Cancel: nothing sent');
    byText(root, 'button', 'Write and load').click();
    await answer('Write and load');
    await until(() => sent.length > 0, 'written');
    // Store in the slot list (user program 8)
    sent.length = 0;
    const row = root.findAll((e) => e.tagName === 'TR' && e.findAll((x) => x.tagName === 'TD')[0]?.textContent === (id === 'digitech-dsp128plus' ? 'P  8' : '8'))[0];
    // the slot list has one action row: select the slot, then Store
    row.click();
    root.findAll((e) => e.classList.contains('slots'))[0].findAll((e) => e.tagName === 'BUTTON' && e.textContent.startsWith('Store in'))[0].click();
    await settle(2);
    assert.match(openDialog()?.textContent || '', /into user program 8.*It replaces the program it holds now|into user program 8.*It replaces ".*", which it holds now/s);
    await answer('Cancel');
    assert.equal(sent.length, 0, 'Cancel: nothing stored');
    view.destroy();
    g.destroy();
  }
});

test('generic: without playInto the page and sendMode are as before; a guard-free device leaves at once', async () => {
  const def = await loadDef('alesis-wedge');
  const obj = def.objects.find((o) => o.generator);
  assert.equal(G.sendMode(obj), 'auto');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  assert.equal(typeof GenericContext.prototype.beforeLeave, 'function');
  const g = Object.assign(Object.create(GenericContext.prototype), { leaveGuards: new Map() });
  assert.equal(g.leaveAsks(), false);
  assert.equal(await g.beforeLeave(), true);
  let asked = 0;
  g.leaveGuards.set('x', { asks: () => true, ask: async () => { asked++; return false; } });
  assert.equal(g.leaveAsks(), true);
  assert.equal(await g.beforeLeave(), false);
  assert.equal(asked, 1);
});

test('DSP-256XL: the page left while the backup read is on its way: asked once the result is in the slot', async () => {
  const M = await import('../js/devices/defs/digitech-dsp256xl.js');
  const U = M._test.unit;
  U.dump = null; U.target = 30;
  const lib = memLibrary();
  const { g, sim, obj, errors } = await device('digitech-dsp256xl', 'DSP-256XL', lib);
  const original = Array.from(M.programFromDump(sim.state.dump, 30)).join();
  const { root, view } = await page(g, obj);
  await generate(root);
  kidButton(root, 0, 'Play').click();
  view.destroy(); // before the unit answered the read
  await until(() => !!openDialog(), 'the question after the write');
  assert.match(openDialog().textContent, /User program 31 holds a result/);
  await answer('Keep the result');
  assert.notEqual(Array.from(M.programFromDump(sim.state.dump, 30)).join(), original, 'the result stays');
  assert.equal(g.leaveAsks(), false);
  assert.deepEqual(errors.map((e) => e.message), []);
  g.destroy();
});
