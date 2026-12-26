// Audition (Head Library) sends to the edit buffer only, never into memory (the user, 2026-12-24).
//
// A whole send (obj.sendAll) that writes what the unit keeps is stated by the definition: sendAll.question, or
// sendAll.memory: true. Audition never makes such a send, for an object and for the parts of a performance; the Send
// dialog and the Branch Library's "Send to device" name it and ask first (generic/sendto.js). The first test walks every
// definition, so that a new editor cannot leave the statement out. What the editor pages held before Audition replaced
// it is kept and can be put back.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';
import { readFileSync } from 'node:fs';

import { installFakeDom, settle, answer, change, openDialog } from './helpers/fakedom.js';
import { auditionCandidates } from './helpers/audition-audit.mjs';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { patchFromObject } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

// The sound objects audited on 2026-12-24 as edit buffer sends (or sends to what plays now, lost at power off), with
// the first bytes of the send audited: {device id: {object key: print}}. The list only shrinks: a new object states
// its send in the definition, and so does an audited one whose send changes.
const AUDITED = JSON.parse(readFileSync(new URL('./audition-audit.json', import.meta.url), 'utf8'));
const HOW = 'state it in the definition: sendAll.memory: true (the send writes what the unit keeps), sendAll.memory: false (edit buffer only: nothing is kept), or sendAll.question for a send that asks first (js/devices/generic/sendto.js, "whole sends that write what the unit keeps")';

testByDefs(import.meta.url, 'every sound object states whether its whole send writes what the unit keeps', async (t, ids) => {
  const { auditionRefusal, sendKeeps } = await import('../js/devices/generic/sendto.js');
  const rows = await auditionCandidates(ids);
  const seen = new Set();
  for (const r of rows) {
    const who = `${r.id} ${r.key}`;
    const s = r.obj.sendAll;
    seen.add(`${r.id}.${r.key}`);
    assert.equal(typeof s.build, 'function', `${who}: sendAll needs build`);
    assert.ok(s.memory === undefined || typeof s.memory === 'boolean', `${who}: sendAll.memory is true or false`);
    assert.ok(!(s.memory === false && s.question), `${who}: sendAll.memory: false and a question do not go together`);
    const audited = AUDITED[r.id]?.[r.key];
    if (r.state) assert.equal(audited, undefined, `${who} states its send itself now: take it off tests/audition-audit.json`);
    else {
      assert.ok(audited !== undefined, `${who} is a new sound object. Does its whole send write what the unit keeps? Then ${HOW}`);
      assert.equal(r.print, audited, `${who}: its whole send changed since it was audited (${audited} then, ${r.print} now). Check what it writes, ${HOW}, and take it off tests/audition-audit.json`);
    }
    // the very message that stores into a memory slot is no edit buffer send
    if (r.store) assert.ok(r.state === 'memory' || r.state === 'question', `${who}: its whole send is the message that stores it into a memory slot; ${HOW}`);
    // what the statement means: Audition refuses, the library sends ask
    const g = { entry: r.entry, def: r.def, ctx: {} };
    if (r.state === 'memory') {
      assert.equal(auditionRefusal(g, r.obj)?.code, 'memory', who);
      assert.equal(sendKeeps(r.obj), true, who);
    } else if (r.state !== 'question') {
      assert.equal(auditionRefusal(g, r.obj), null, who);
      assert.equal(sendKeeps(r.obj), false, who);
    } else assert.equal(sendKeeps(r.obj), true, who);
  }
  return { objects: rows.length, found: [...seen] };
}, { total({ objects, found }) {
  assert.ok(objects > 900, `the walk found ${objects} sound objects with a whole send`);
  const seen = new Set(found);
  for (const [id, keys] of Object.entries(AUDITED)) {
    for (const key of Object.keys(keys)) assert.ok(seen.has(`${id}.${key}`), `${id} ${key} is on tests/audition-audit.json, but it is no sound object with a whole send any more: take it off`);
  }
} });

// ------------------------------------------------------------ the rule at work (a JP-8080: a performance with its two patches)

const named = (obj, name) => { const d = obj.init(); d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0))); return d; };
const nameOf = (d) => String.fromCharCode(...d.subarray(0, 16)).trim();
/** Roland DT1 address of a message (F0 41 dev 00 06 12 a1 a2 a3 a4 ...). */
const addr = (m) => Array.from(m.slice(6, 10)).map((x) => x.toString(16).padStart(2, '0')).join(' ');

/** change(obj) -> the object the device module gets in place of the definition's (to flag a send). */
async function setup(change_ = (o) => o) {
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const jp80 = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const e80 = getDevice('roland-jp8080');
  const perfObj = jp80.objects.find((o) => o.key === 'performance');
  const patchObj = jp80.objects.find((o) => o.key === 'patch');
  const upper = patchFromObject(e80, jp80, patchObj, named(patchObj, 'UP Upper sound'));
  const lower = patchFromObject(e80, jp80, patchObj, named(patchObj, 'LO Lower sound'));
  const solo = patchFromObject(e80, jp80, patchObj, named(patchObj, 'LD Solo'));
  const other = patchFromObject(e80, jp80, patchObj, named(patchObj, 'PD Other'));
  const perf = patchFromObject(e80, jp80, perfObj, named(perfObj, 'Split Perf'));
  perf.links = [{ role: 'Upper', id: upper.id, name: upper.name, kind: 'patch' }, { role: 'Lower', id: lower.id, name: lower.name, kind: 'patch' }];
  const sub = await lib.createSub('Sounds');
  await lib.addPatches(sub, [perf, upper, lower, solo, other]);
  const rows = await lib.allRows();
  const row = (p) => rows.find((r) => r.id === p.id);
  const def = { ...jp80, objects: jp80.objects.map((o) => change_(o)) };
  const sent = [];
  const g = {
    def, entry: e80, host: { settings: { value: { midi: { bytesPerSecond: 3125 } } }, shell: { mainLibrary: async () => lib } },
    loadedKeys: new Set(), objectData: {}, slotNames: {}, ctx: { deviceId: 0x10, channel: 0 }, connected: true,
    client: { send: async (m) => { sent.push(m); return {}; } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, nav() {}, error: (e) => { throw e; }, setSlotName() {}, setBusy() {},
  };
  const obj = (key) => def.objects.find((o) => o.key === key);
  return { lib, sub, g, sent, def, obj, perf: row(perf), solo: row(solo), other: row(other), upper: row(upper), patchObj };
}
const flagged = (key, more) => (o) => (o.key === key ? { ...o, sendAll: { ...o.sendAll, ...more } } : o);

test('auditionPatch: sendAll.memory: true is never sent, with or without a question; a question that fails is a no', async () => {
  const { auditionPatch } = await import('../js/devices/generic/sendto.js');
  for (const more of [{ memory: true }, { memory: true, question: () => null }, { question: () => { throw new Error('no state yet'); } }]) {
    const p = await setup(flagged('patch', more));
    const r = await auditionPatch(p.g, p.lib, p.solo);
    assert.deepEqual([r.ok, r.code], [false, 'memory'], JSON.stringify(Object.keys(more)));
    assert.match(r.why, /writes into the JP-8080's memory/);
    assert.equal(p.sent.length, 0, 'nothing was sent');
    assert.equal(p.g.objectData.patch, undefined, 'and the editor page was not touched');
  }
  // sendAll.memory: false and a silent question leave Audition as it is
  for (const more of [{ memory: false }, { question: () => null }]) {
    const p = await setup(flagged('patch', more));
    const r = await auditionPatch(p.g, p.lib, p.solo);
    assert.equal(r.ok, true);
    assert.ok(p.sent.length > 0);
  }
});

test('auditionPatch: the patches of a performance go with it under the same rule (a part that writes memory is left out)', async () => {
  const { auditionPatch } = await import('../js/devices/generic/sendto.js');
  // as the definition is: both parts go to their temporary patches
  let p = await setup();
  let r = await auditionPatch(p.g, p.lib, p.perf);
  assert.equal(r.ok, true);
  assert.deepEqual([r.parts, r.left], [['Upper', 'Lower'], []]);
  let addrs = [...new Set(p.sent.map(addr))];
  assert.ok(addrs.includes('01 00 00 00') && addrs.includes('01 00 40 00') && addrs.includes('01 00 42 00'), addrs.join(', '));
  // the patch object's send writes memory: the performance goes, its patches do not, and the Patch page is not touched
  for (const more of [{ memory: true }, { question: () => 'This replaces user patch A11.' }]) {
    p = await setup(flagged('patch', more));
    r = await auditionPatch(p.g, p.lib, p.perf);
    assert.equal(r.ok, true);
    assert.deepEqual(r.parts, []);
    assert.deepEqual(r.left.map((x) => x.role), ['Upper', 'Lower']);
    assert.match(r.left[0].why, /writes into the JP-8080's memory/);
    addrs = [...new Set(p.sent.map(addr))];
    assert.ok(addrs.includes('01 00 00 00'), 'the performance');
    assert.ok(!addrs.includes('01 00 40 00') && !addrs.includes('01 00 42 00'), `no patch was sent: ${addrs.join(', ')}`);
    assert.equal(p.g.objectData.patch, undefined);
    assert.equal(nameOf(p.g.objectData.performance), 'Split Perf');
  }
  // the definition's own question about a part's messages counts too
  p = await setup();
  p.g.def = { ...p.g.def, sendQuestion: (msgs) => (msgs.some((m) => /^01 00 4[23]/.test(addr(m))) ? 'The lower patch is protected.' : null) };
  r = await auditionPatch(p.g, p.lib, p.perf);
  assert.deepEqual([r.ok, r.parts, r.left.map((x) => x.role)], [true, ['Upper'], ['Lower']]);
});

test('Send dialog: a whole send that writes memory is not named an edit buffer send, and asks first (the object and each part)', async () => {
  const { sendToDevice, sendKeeps, sendAsks } = await import('../js/devices/generic/sendto.js');
  // the statement and the question
  let p = await setup(flagged('patch', { memory: true }));
  assert.equal(sendKeeps(p.obj('patch')), true);
  assert.equal(sendKeeps(p.obj('performance')), false);
  assert.match(sendAsks(p.g, p.obj('patch'), p.patchObj.init()), /^This is not an edit buffer send: the JP-8080 keeps what it writes\. The patch in the unit is replaced\.$/);
  assert.equal(sendAsks(p.g, p.obj('performance'), p.obj('performance').init()), null);
  assert.equal(sendAsks(p.g, { label: 'Kit', sendAll: { memory: true, question: () => 'This replaces kit 3.' } }, []), 'This replaces kit 3.', 'the definition\'s own question comes first');
  // one patch: the option says what it does; Cancel on the question sends nothing
  let job = sendToDevice(p.g, p.lib, [p.solo]);
  await settle();
  let sel = openDialog().findAll((e) => e.tagName === 'SELECT')[0];
  let opt = sel.findAll((e) => e.tagName === 'OPTION' && e.value === 'buffer')[0];
  assert.equal(opt.textContent, 'Load and send to the JP-8080 (replaces data in its memory)');
  change(sel, 'buffer');
  await answer('Send');
  await settle(2);
  assert.match(openDialog().textContent, /This is not an edit buffer send: the JP-8080 keeps what it writes/);
  await answer('Cancel');
  await job;
  assert.equal(p.sent.length, 0);
  assert.equal(p.g.objectData.patch, undefined, 'the page was not loaded either');
  // agreed: it goes
  job = sendToDevice(p.g, p.lib, [p.solo]);
  await settle();
  change(openDialog().findAll((e) => e.tagName === 'SELECT')[0], 'buffer');
  await answer('Send');
  await answer(p.obj('patch').sendAll.label);
  await job;
  assert.ok(p.sent.length > 0);
  // a performance whose patches write memory: asked once for the two parts, before anything is sent
  p = await setup(flagged('patch', { memory: true }));
  job = sendToDevice(p.g, p.lib, [p.perf]);
  await settle();
  sel = openDialog().findAll((e) => e.tagName === 'SELECT')[0];
  opt = sel.findAll((e) => e.tagName === 'OPTION' && e.value === 'buffer')[0];
  assert.match(opt.textContent, /edit buffer \(heard at once\)$/, 'the performance itself is an edit buffer send');
  change(sel, 'buffer');
  await answer('Send');
  await settle(2);
  assert.match(openDialog().textContent, /The patch in the unit is replaced/);
  assert.equal(p.sent.length, 0, 'nothing went out before the answer');
  await answer(p.obj('patch').sendAll.label);
  await job;
  assert.equal(openDialog(), null, 'one question for the two parts');
  const addrs = [...new Set(p.sent.map(addr))];
  assert.ok(addrs.includes('01 00 00 00') && addrs.includes('01 00 40 00') && addrs.includes('01 00 42 00'), addrs.join(', '));
});

test('Branch Library panel: "Send to device" names a send that writes memory and asks first', async () => {
  const { mainLibraryPanel } = await import('../js/devices/generic/views/mainlib-panel.js');
  const byText = (root, tag, text) => root.findAll((e) => e.tagName === tag.toUpperCase() && e.textContent.includes(text))[0];
  for (const [more, asks] of [[{ memory: true }, true], [{}, false]]) {
    const p = await setup(flagged('patch', more));
    const sent = [];
    const panel = mainLibraryPanel(p.g, { sendMessages: async (title, msgs, opts) => sent.push([title, msgs, opts]) });
    await settle();
    const btn = byText(byText(panel.el, 'tr', 'LD Solo'), 'button', 'Send to device');
    assert.match(btn.getAttribute('title'), asks ? /replaces data in its memory: it asks first/ : /edit buffer \(heard at once; no memory slot changes\)/);
    btn.click();
    await settle(2);
    if (asks) {
      assert.match(openDialog().textContent, /This is not an edit buffer send/);
      await answer('Cancel');
      await settle();
      assert.equal(sent.length, 0, 'Cancel sends nothing');
      assert.equal(p.g.objectData.patch, undefined);
      btn.click();
      await answer(p.obj('patch').sendAll.label);
      await settle();
    }
    assert.equal(sent.length, 1);
    assert.match(sent[0][0], asks ? /to the JP-8080$/ : /to the edit buffer$/);
    assert.equal(!!sent[0][2]?.asked, asks);
    panel.destroy();
  }
});

// ------------------------------------------------------------ what a page held before Audition

test('Audition keeps what the page held, once, and puts it back into the page and the edit buffer', async () => {
  const { auditionPatch, auditionKept, auditionPutBack } = await import('../js/devices/generic/sendto.js');
  const p = await setup();
  const { g, lib, patchObj } = p;
  assert.deepEqual(auditionKept(g), []);
  // a page nobody opened, and a new object nobody touched: nothing to keep
  await auditionPatch(g, lib, p.solo);
  assert.deepEqual(auditionKept(g), []);
  const q = await setup();
  q.g.objectData.patch = patchObj.init();
  await auditionPatch(q.g, q.lib, q.solo);
  assert.deepEqual(auditionKept(q.g), [], 'an untouched new patch is not kept');
  // the person's own work: a patch read or edited in the page
  const mine = named(patchObj, 'My Own Edit');
  mine[0x29] = 77;
  g.setObjectData('patch', mine);
  let r = await auditionPatch(g, lib, p.solo);
  assert.equal(r.ok, true);
  assert.equal(nameOf(g.objectData.patch), 'LD Solo');
  let kept = auditionKept(g);
  assert.deepEqual(kept.map((k) => [k.key, k.page, k.name]), [['patch', 'Patch', 'My Own Edit']]);
  assert.deepEqual([...kept[0].data], [...mine]);
  // the next selections replace Audition's own load: nothing more is kept
  await auditionPatch(g, lib, p.other);
  await auditionPatch(g, lib, p.solo);
  assert.equal(auditionKept(g).length, 1);
  // an auditioned sound the person changed in the page is theirs too (newest first); the same content is offered once
  g.objectData.patch[0x29] = 5;
  await auditionPatch(g, lib, p.other);
  kept = auditionKept(g);
  assert.deepEqual(kept.map((k) => k.name), ['LD Solo', 'My Own Edit']);
  assert.equal(kept[0].data[0x29], 5);
  // put the first one back: the page, the edit buffer, and off the list
  const before_ = p.sent.length;
  r = await auditionPutBack(g, kept[1]);
  assert.deepEqual(r, { page: 'Patch', name: 'My Own Edit', sent: true });
  assert.deepEqual([...g.objectData.patch], [...mine]);
  const out = p.sent.slice(before_);
  assert.ok(out.length > 0 && out.every((m) => /^01 00 4[01]/.test(addr(m))), `to the temporary patch: ${[...new Set(out.map(addr))].join(', ')}`);
  assert.equal(String.fromCharCode(...out[0].slice(10, 21)), 'My Own Edit');
  assert.deepEqual(auditionKept(g).map((k) => k.name), ['LD Solo'], 'what Audition had loaded, unchanged, is not kept in its place');
  assert.equal(await auditionPutBack(g, kept[1]), null, 'a copy is put back once');
  // after that the page holds the person's work again: the next Audition keeps it again
  await auditionPatch(g, lib, p.solo);
  assert.deepEqual(auditionKept(g).map((k) => k.name), ['My Own Edit', 'LD Solo']);
  // not connected: back into the page only
  g.connected = false;
  const n = p.sent.length;
  r = await auditionPutBack(g, auditionKept(g)[0]);
  assert.deepEqual([r.sent, p.sent.length - n], [false, 0]);
  assert.equal(nameOf(g.objectData.patch), 'My Own Edit');
});

test('Audition keeps the patch of a part with the part it belonged to; at most six copies', async () => {
  const { auditionPatch, auditionKept, auditionPutBack } = await import('../js/devices/generic/sendto.js');
  const p = await setup();
  const { g, lib, patchObj } = p;
  // the Patch page edits the lower part
  patchObj.target.set('lower');
  g.setObjectData('patch', named(patchObj, 'Low Work'));
  g.setObjectData('performance', named(p.obj('performance'), 'Perf Work'));
  const r = await auditionPatch(g, lib, p.perf);
  assert.equal(r.ok, true);
  const kept = auditionKept(g);
  assert.deepEqual(kept.map((k) => [k.key, k.name, k.target]).sort(), [['patch', 'Low Work', 'lower'], ['performance', 'Perf Work', undefined]].sort());
  // put the patch back: the page edits the lower part again, and the patch goes to the lower part's temporary patch
  patchObj.target.set('upper');
  const n = p.sent.length;
  await auditionPutBack(g, kept.find((k) => k.key === 'patch'));
  assert.equal(patchObj.target.value(), 'lower');
  const back = [...new Set(p.sent.slice(n).map(addr))];
  assert.ok(back.length > 0 && back.every((a) => /^01 00 4[23]/.test(a)), back.join(', '));
  // many edits: the six newest stay
  for (let i = 0; i < 9; i++) {
    g.setObjectData('patch', named(patchObj, `Work ${i}`));
    await auditionPatch(g, lib, i % 2 ? p.solo : p.other);
  }
  assert.equal(auditionKept(g).length, 6);
  assert.equal(auditionKept(g)[0].name, 'Work 8');
  patchObj.target.set('upper');
});
