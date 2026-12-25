// The ZEN-Core tone page (defs/zencore-panel.js, obj.panel of the generic editor) with the MV-1's and the X synths' tone
// objects, against a recorded output and the simulator: nothing editable is lost, linked partials, undo, compare, solo,
// waves, where edits go. Also generic/history.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, change, byText, answer } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { editorView } = await import('../js/devices/generic/views/editor.js');
const { default: mv1, _test: M } = await import('../js/devices/defs/roland-mv1.js');
const { default: jupiter } = await import('../js/devices/defs/roland-jupiter-x.js');
const { default: juno } = await import('../js/devices/defs/roland-juno-x.js');
const { history, PAUSE } = await import('../js/devices/generic/history.js');
const { STARTS, startTone, copyPartial, toneChanges } = await import('../js/devices/defs/zencore-panel.js');
const { waveList, findWaves } = await import('../js/devices/defs/zencore-wavelist.js');
const { nameOf, setName } = await import('../js/devices/defs/zencore-layout.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { parseDt1 } = await import('../js/core/midi/roland.js');

const Z = M.Z;
const tone = mv1.objects.find((o) => o.key === 'tone');
const get = (d, k) => readParam(d, Z.tone.byKey.get(k));
const set = (d, k, v) => writeParam(d, Z.tone.byKey.get(k), v);

/** The page on a simulated unit whose answers and edits go through def.simulate. */
function page(def, obj, spy = null) {
  const S = def.simulate();
  const sent = [];
  const take = async (b) => { sent.push(Uint8Array.from(b)); S.handle(Uint8Array.from(b)); };
  const g = new Emitter();
  const real = obj.panel;
  const o = { ...obj, autoLoad: false, panel: (e) => real(spy ? { ...e, control: (p, ...a) => { spy.add(p.key); return e.control(p, ...a); }, groupCard: (n, ps, ...a) => { for (const p of ps) spy.add(p.key); return e.groupCard(n, ps, ...a); } } : e) };
  Object.assign(g, {
    def, entry: { id: 'x', model: 'Test' }, objectData: { [o.key]: o.init() }, slotNames: {}, connected: true, channel: 0, deviceId: 16,
    loadedKeys: new Set([o.key]), loading: new Set(), setBusy() {}, error: (e) => { throw e; }, can: () => true, cannot: () => '',
    client: { on() {}, off() {}, sendNow: take, send: take, async request(b, { collect, complete }) { for (const x of S.handle(Uint8Array.from(b))) { const m = Uint8Array.from(x); collect({ raw: m }, m); } if (!complete()) throw new Error('timeout'); } },
    setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); this.loadedKeys.add(key); this.emit('object', key); },
    setSlotName(key, bank, slot, name) { (this.slotNames[key] ??= new Map()).set(`${bank}:${slot}`, name); },
  });
  Object.defineProperty(g, 'ctx', { get() { return { deviceId: 16, channel: 0, data: this.objectData, names: this.slotNames }; } });
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, o);
  const button = (label, n = 0) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent.trim() === label)[n];
  const tab = (key, n = 0) => { const el = root.findAll((e) => e.tagName === 'WA-TAB-GROUP')[n]; const ev = new Event('wa-tab-show'); ev.detail = { name: key }; el.dispatchEvent(ev); };
  const edits = () => sent.map((m) => parseDt1(m, M.MODEL)).filter((x) => x?.ok);
  return { g, S, root, view, sent, button, tab, edits, data: () => g.objectData[o.key], unit: () => M.Z.read(g.client, 16, Z.tone, M.slotAddress('tone', tone._target.bank, tone._target.i)) };
}
const strip = (root, n) => root.findAll((e) => e.classList.contains('zen-strip'))[n - 1];
const inStrip = (root, n, label) => strip(root, n).findAll((e) => e.tagName === 'BUTTON' && e.textContent.trim() === label)[0];
const levelTo = (root, n, v) => { const s = strip(root, n).findAll((e) => e.tagName === 'INPUT')[0]; s.value = String(v); s.oninput?.(new Event('input')); s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change')); };

test('history: one step for a control being moved, more after a pause; undo and redo; the original stays', () => {
  const H = history(3); const d = (n) => Uint8Array.of(n);
  H.reset(d(0));
  H.mark(d(0), 'a', 0); H.mark(d(1), 'a', 100); H.mark(d(2), 'a', 100 + PAUSE + 1); H.mark(d(3), 'b', 900);
  assert.deepEqual([...H.undo(d(4))], [3]); assert.deepEqual([...H.undo(d(3))], [2]); assert.deepEqual([...H.undo(d(2))], [0]);
  assert.equal(H.undo(d(0)), null); assert.ok(H.canRedo);
  assert.deepEqual([...H.redo(d(0))], [2]);
  H.mark(d(2)); assert.equal(H.canRedo, false); assert.deepEqual([...H.original()], [0]);
});

test('every setting that can be edited is on the page, for each kind of partial, on the three units', async () => {
  for (const def of [mv1, juno, jupiter]) {
    const obj = def.objects.find((o) => o.key === 'tone');
    const by = new Map(obj.params.map((p) => [p.key, p]));
    for (let kind = 0; kind < 5; kind++) {
      const seen = new Set();
      const p = page(def, obj, seen);
      const d = obj.init();
      for (const n of [1, 2, 3, 4]) { writeParam(d, by.get(`p${n}_osc_type`), kind); writeParam(d, by.get(`p${n}_filter_type`), kind & 1); }
      for (const q of obj.params) if (/^p\d_l\d_waveform$/.test(q.key) && kind % 2) { const step = q.options?.find(([, l]) => /step/i.test(l)); if (step) writeParam(d, q, step[0]); }
      if (kind === 4) for (const q of obj.params) if (/^structure|_structure/.test(q.key) && q.max > 1) writeParam(d, q, q.max);
      p.g.setObjectData('tone', d);
      for (const n of [1, 2, 3, 4]) {
        p.tab('partials');
        if (n > 1) strip(p.root, n).findAll((e) => e.classList.contains('zen-pick'))[0].click();
        for (const box of p.root.findAll((e) => e.tagName === 'DETAILS')) { box.open = true; box.dispatchEvent(new Event('toggle')); }
        for (const sub of ['lfo1', 'lfo2', 'matrix', 'eq', 'zone']) p.tab(sub, 1);
      }
      p.tab('tone'); p.tab('mfx');
      const nameKeys = new Set(obj.nameField?.keys || []);
      const missing = obj.params.filter((q) => { if (q.hidden || nameKeys.has(q.key) || seen.has(q.key)) return false; const v = q.dynamic?.(p.data(), p.g.ctx) || {}; return !v.hidden; }).map((q) => q.key);
      assert.deepEqual(missing, [], `${def === mv1 ? 'MV-1' : def === juno ? 'Juno-X' : 'Jupiter-X'}, oscillator type ${kind}`);
      p.view.destroy();
    }
  }
});

test('edits go to the unit at once; linked partials follow; undo and redo send what differs', async () => {
  const p = page(mv1, tone);
  await tone.fetch({ g: p.g, ctx: p.g.ctx, data: p.data() }).then((d) => p.g.setObjectData('tone', d));
  const first = Uint8Array.from(p.data());
  inStrip(p.root, 1, 'Link').click(); inStrip(p.root, 3, 'Link').click();
  assert.match(p.root.textContent, /also goes to partial 3/);
  p.sent.length = 0;
  const tune = byText(p.root, 'select', 'PCM'); // OSC type of partial 1
  change(tune, 3); await settle(4);
  assert.deepEqual([1, 2, 3].map((n) => get(p.data(), `p${n}_osc_type`)), [3, 0, 3]);
  assert.deepEqual([...await p.unit()], [...p.data()], 'the unit holds the edit');
  levelTo(p.root, 1, 90); await settle(4);
  assert.deepEqual([get(p.data(), 'p1_level'), get(p.data(), 'p3_level')], [90, get(first, 'p3_level')], "a strip's own level is not linked");
  p.button('Undo').click(); await settle(4);
  assert.equal(get(p.data(), 'p1_level'), get(first, 'p1_level'));
  p.button('Undo').click(); await settle(4);
  assert.deepEqual([...p.data()], [...first]); assert.deepEqual([...await p.unit()], [...first]);
  p.button('Redo').click(); await settle(4);
  assert.equal(get(await p.unit(), 'p3_osc_type'), 3);
  p.view.destroy();
});

test('solo reaches the unit only, and ends when the page is left; compare and back', async () => {
  const p = page(mv1, tone);
  await tone.fetch({ g: p.g, ctx: p.g.ctx, data: p.data() }).then((d) => p.g.setObjectData('tone', d));
  const first = Uint8Array.from(p.data());
  const other = get(first, 'p2_partial_switch') ? 'On' : 'Off';
  inStrip(p.root, 2, other).click(); await settle(4);
  const mine = Uint8Array.from(p.data());
  inStrip(p.root, 1, 'Solo').click(); await settle(4);
  let u = await p.unit();
  assert.deepEqual([1, 2, 3, 4].map((n) => get(u, `p${n}_partial_switch`)), [1, 0, 0, 0]);
  assert.deepEqual([...p.data()], [...mine], 'the tone in the editor is as it was');
  const chip = () => p.root.findAll((e) => e.classList.contains('state-chip'))[0].textContent;
  assert.equal(chip(), 'Changed', 'the state line of every page, in the head');
  p.button('Compare').click(); await settle(4);
  assert.deepEqual([...p.data()], [...first]);
  assert.equal(chip(), 'Compare: as read');
  assert.match(p.root.textContent, /Shown: the tone as read\. Compare again brings your version back\./);
  assert.equal(p.button('Undo').disabled, true, 'Undo waits while the tone as read is shown');
  p.view.destroy(); await settle(4);
  u = await p.unit();
  assert.deepEqual([...u], [...mine], 'leaving the page: the edited version, solo off');
  assert.deepEqual([...p.data()], [...mine]);
});

test('a tone loaded into the editor is not sent by later edits until it is sent whole', async () => {
  const p = page(mv1, tone);
  await tone.fetch({ g: p.g, ctx: p.g.ctx, data: p.data() }).then((d) => p.g.setObjectData('tone', d));
  assert.equal(p.root.findAll((e) => e.classList.contains('state-chip'))[0].textContent, 'As read');
  p.g.setObjectData('tone', startTone(Z, STARTS[1]));
  assert.match(p.root.textContent, /only in the editor/);
  assert.equal(p.root.findAll((e) => e.classList.contains('state-chip'))[0].textContent, 'Changed, not sent');
  p.sent.length = 0;
  levelTo(p.root, 1, 50); await settle(4);
  assert.equal(p.sent.length, 0);
  p.button('Undo').click(); p.button('Undo').click(); await settle(4);
  assert.equal(p.sent.length, 0, 'nor does undo');
  p.view.destroy();
});

test('waves: the search, a pick by key sends one block and plays the clip chosen under Edit', async () => {
  const p = page(mv1, tone);
  tone.target.set('2:4'); // SNARE clip 5
  await tone.fetch({ g: p.g, ctx: p.g.ctx, data: p.data() }).then((d) => p.g.setObjectData('tone', d));
  p.tab('waves');
  const list = p.root.findAll((e) => e.classList.contains('zen-waves'))[0];
  const search = p.root.findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'search' || e.type === 'search')[0];
  search.value = 'organ'; search.dispatchEvent(new Event('input'));
  const found = findWaves({ q: 'organ', pairs: true });
  assert.equal(list.childNodes.length, found.length);
  assert.ok(found.length > 5);
  p.sent.length = 0;
  list.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowDown' })); await settle(4);
  list.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowDown' })); await settle(4);
  assert.deepEqual([get(p.data(), 'p1_wave_group_id'), get(p.data(), 'p1_wave_l')], [found[1].id, found[1].n]);
  assert.deepEqual([...await p.unit()], [...p.data()]);
  assert.equal(p.edits().length, 2, 'one message a pick');
  const short = p.sent.filter((m) => m[0] < 0xf0).map((m) => [...m]);
  assert.deepEqual(short.slice(0, 2), [[0xc1, 4], [0x91, 60, 100]], 'the clip is selected once, then the note');
  assert.equal(short.filter((m) => m[0] === 0xc1).length, 1);
  tone.target.set('0:3'); p.g.setObjectData('tone', p.data());
  assert.ok(p.button('▶ Play').disabled, 'a user tone cannot be played');
  p.view.destroy(); tone.target.set('1:0');
});

test('starting points and partial copies: valid values, all of a partial, the least messages', () => {
  for (const s of STARTS) {
    const d = startTone(Z, s);
    assert.equal(nameOf(d), s.name);
    for (const [k, v] of Object.entries(s.set)) assert.equal(get(d, k), v, `${s.label} ${k}`);
  }
  const a = Z.tone.init();
  for (const q of Z.tone.params) if (/^p2_/.test(q.key) && !q.options) writeParam(a, q, q.max ?? 1);
  const d = copyPartial(Z, Uint8Array.from(a), a, 2, 4);
  for (const q of Z.tone.params) if (/^p2_/.test(q.key)) assert.equal(get(d, q.key.replace('p2', 'p4')), get(a, q.key), q.key);
  for (const q of Z.tone.params) if (!/^p4_/.test(q.key) && !q.hidden) assert.equal(readParam(d, q), readParam(a, q), q.key);
  const e = Uint8Array.from(a); set(e, 'p3_tvf_cutoff_frequency', 1);
  assert.equal(toneChanges(Z, 16, 0, a, e).length, 1); assert.equal(toneChanges(Z, 16, 0, a, a).length, 0);
});

test('store as a user tone: name and place asked, written, read back', async () => {
  const p = page(mv1, tone);
  await tone.fetch({ g: p.g, ctx: p.g.ctx, data: p.data() }).then((d) => p.g.setObjectData('tone', d));
  p.button('Store as user tone...').click(); await settle(2);
  const box = document.body.findAll((e) => (e.tagName === 'DIALOG' || e.tagName === 'WA-DIALOG') && e.open).pop();
  box.findAll((e) => e.tagName === 'INPUT')[0].value = 'My tone';
  change(box.findAll((e) => e.tagName === 'SELECT')[0], 7);
  await answer('Store'); await settle(12);
  const held = await Z.read(p.g.client, 16, Z.tone, M.slotAddress('tone', 0, 7));
  assert.deepEqual([...held], [...setName(Uint8Array.from(p.data()), 'My tone')]);
  p.view.destroy();
});

test('wave list: every wave once, halves of a stereo wave point at each other', () => {
  const all = waveList();
  assert.equal(new Set(all.map((w) => `${w.id}:${w.n}`)).size, all.length);
  const at = new Map(all.map((w) => [`${w.id}:${w.n}`, w]));
  for (const w of all) if (w.right) assert.equal(at.get(`${w.id}:${w.right}`).left, w.n, w.name);
});
