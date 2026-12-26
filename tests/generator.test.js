// The sound generator (js/devices/generic/generator.js), opt in per object with obj.generator: its rules on a small object
// (which parameters take part, dynamic ranges, relayout and after() first, 16-bit / signed / biased values, names, parts,
// the patch maker, the morpher's messages, the send modes, seeded repeats), and the generator over every registered
// editor's first sound object (its default data and a random father): every generated value inside its range, the
// parameters it leaves alone (read-only, raw typed values, the name when kept, the definition's excluded ones) as they
// were unless the definition's own set() / after() rules write them, and the object's .syx export / import and
// recognise() still taking the result.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';

import * as G from '../js/devices/generic/generator.js';
import { readParam, writeParam, paramRange, controlKind, listOptions } from '../js/core/model/memmap.js';
import { sysexMessages } from '../js/core/midi/smf.js';
import { loadDef } from '../js/devices/registry.js';

const CTX = { channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set(), settings: {} };
const viewOf = (p, d) => { if (!p.dynamic) return p; try { return { ...p, ...p.dynamic(d, CTX) }; } catch { return p; } };
const inRange = (v, x) => (['select', 'cc', 'switch'].includes(controlKind(v)) ? listOptions(v).some((o) => o[0] === x) : x >= paramRange(v).min && x <= paramRange(v).max);

// ------------------------------------------------------------------ a small object
const NAME = { length: 6, get: (d) => String.fromCharCode(...d.subarray(10, 16)).trimEnd(), set: (d, t) => { const s = t.padEnd(6); for (let i = 0; i < 6; i++) d[10 + i] = s.charCodeAt(i); return d; },
  send: (d) => [[0xf0, 0x7d, 1, ...d.subarray(10, 16), 0xf7]] };
const cc = (n) => (v) => [0xb0, n, v & 0x7f];
function small(extra = {}) {
  const log = [];
  return {
    log,
    obj: {
      key: 'patch', label: 'Patch', init: () => { const d = new Uint8Array(20); d[0] = 1; d[3] = 64; d[9] = 7; NAME.set(d, 'Init'); return d; },
      nameField: NAME,
      sections: [{ key: 'osc', label: 'Osc' }, { key: 'fx', label: 'FX' }],
      params: [
        { key: 'type', label: 'FX Type', group: 'FX', section: 'fx', offset: 1, options: [[0, 'Delay'], [1, 'Chorus']], relayout: true, send: cc(1),
          after: (d) => { log.push('after'); d[17] = d[1] + 100; } }, // a byte the unit sets with the type
        { key: 'time', label: 'Time', group: 'FX', section: 'fx', offset: 2, min: 0, max: 127, send: cc(2),
          dynamic: (d) => (d[1] === 0 ? { label: 'Delay Time', max: 100 } : { label: 'Rate', max: 20 }) },
        { key: 'wave', label: 'Wave', group: 'Osc', section: 'osc', offset: 0, options: [[0, 'Saw'], [1, 'Square'], [2, 'Triangle']], send: cc(0) },
        { key: 'pitch', label: 'Pitch', group: 'Osc', section: 'osc', offset: 3, min: -64, max: 63, bias: 64, send: cc(3) }, // stored 0-127
        { key: 'cutoff', label: 'Cutoff', group: 'Osc', section: 'osc', offset: 4, min: 0, max: 1023, control: 'knob', send: cc(4),
          get: (d) => d[4] | (d[5] << 8), set: (d, v) => { d[4] = v & 0xff; d[5] = v >> 8; } },
        { key: 'fine', label: 'Fine', group: 'Osc', section: 'osc', offset: 6, size: 1, signed: true, min: -50, max: 50, send: cc(6) },
        { key: 'ver', label: 'Format', group: 'Osc', section: 'osc', offset: 7, readOnly: true },
        { key: 'raw', label: 'Byte 8', group: 'Osc', section: 'osc', offset: 8, input: 'number', send: cc(8) },
        { key: 'mute', label: 'Mute', group: 'Osc', section: 'osc', offset: 9, options: [[0, 'Off'], [7, 'On']], generator: false, send: cc(9) },
        { key: 'lvl', label: 'Level', group: 'Amp', offset: 16, min: 0, max: 127 }, // no section: the "Other" part; no message
      ],
      sendAll: { label: 'Send', build: (d) => [0xf0, 0x7d, 0, ...d, 0xf7] },
      toSyx: (d) => [0xf0, 0x7d, 0, ...d, 0xf7], fromSyx: (msgs) => (msgs[0] ? Uint8Array.from(msgs[0].slice(3, -1)) : null),
      generator: true,
      ...extra,
    },
  };
}

test('generator: which parameters take part, the parts (sections, Other, Name)', () => {
  const { obj } = small();
  const { genes, parts, partOf, order } = G.genesOf(obj);
  assert.deepEqual(genes.map((p) => p.key), ['type', 'time', 'wave', 'pitch', 'cutoff', 'fine', 'lvl'], 'not read-only, typed raw values or generator: false');
  assert.deepEqual(order.map((p) => p.key).slice(0, 1), ['type'], 'relayout / after() first');
  assert.deepEqual(parts.map((p) => p.label), ['Osc', 'FX', 'Other', 'Name']);
  assert.equal(partOf.get('lvl'), 'other');
  // a definition's own parts and exclude list; groups when there are no sections
  const own = small({ generator: { parts: [{ key: 'tone', label: 'Tone', keys: ['wave', 'cutoff'] }, { key: 'rest', label: 'Rest', test: () => true }], exclude: ['Amp', 'fine'] } }).obj;
  assert.deepEqual(G.genesOf(own).parts.map((p) => p.key), ['tone', 'rest', 'name']);
  assert.ok(!G.genesOf(own).genes.some((p) => p.key === 'lvl' || p.key === 'fine'));
  const flat = small({ sections: undefined, layout: [{ group: 'Amp' }, { group: 'Osc' }] }).obj;
  assert.deepEqual(G.genesOf(flat).parts.map((p) => p.label), ['Amp', 'Osc', 'FX', 'Name']);
  assert.equal(G.generatorOf({ generator: true }).constructor, Object);
  assert.equal(G.generatorOf({}), null);
});

test('generator: random children stay in range (dynamic, biased, signed, 16-bit); untouched bytes untouched; seeded', () => {
  const { obj, log } = small();
  const a = obj.init();
  for (let s = 1; s < 40; s++) {
    const d = G.child(obj, a, a, 'random', { random: G.rng(s) });
    assert.ok(d[2] <= (d[1] === 0 ? 100 : 20), `time ${d[2]} within the range of FX Type ${d[1]}`);
    assert.ok(readParam(d, obj.params[3]) >= -64 && readParam(d, obj.params[3]) <= 63);
    assert.ok(readParam(d, obj.params[4]) <= 1023);
    assert.ok(readParam(d, obj.params[5]) >= -50 && readParam(d, obj.params[5]) <= 50);
    assert.deepEqual([d[7], d[8], d[9]], [a[7], a[8], a[9]], 'read-only, raw and excluded bytes as they were');
    if (d[1] !== a[1]) assert.equal(d[17], d[1] + 100, 'the type\'s after() ran');
  }
  assert.ok(log.length > 0);
  assert.deepEqual(Array.from(G.child(obj, a, a, 'random', { random: G.rng(9) })), Array.from(G.child(obj, a, a, 'random', { random: G.rng(9) })));
  assert.match(obj.nameField.get(G.child(obj, a, a, 'random', { random: G.rng(9) })), /^(Random |Rnd |R)\d+$/); // the number kept within the name's length
  assert.equal(obj.nameField.get(G.child(obj, a, a, 'random', { random: G.rng(9), keep: ['name'] })), 'Init');
});

test('generator: a dynamic parameter follows the parent whose setting the child took; morph and mix', () => {
  const { obj } = small();
  const a = obj.init(); a[1] = 0; a[2] = 90; // Delay, time 90 (of 100)
  const b = obj.init(); b[1] = 1; b[2] = 15; NAME.set(b, 'Other'); // Chorus, rate 15 (of 20)
  for (let s = 1; s < 30; s++) {
    const d = G.child(obj, a, b, 'mix', { random: G.rng(s) });
    assert.equal(d[2], d[1] === 0 ? 90 : 15, 'the time of the parent whose type the child took');
  }
  const m = G.brood(obj, a, b, 'morph', 5);
  assert.deepEqual(m.map((d) => d[1]), [0, 0, 1, 1, 1]);
  assert.deepEqual(m.map((d) => d[2]), [90, 90, 15, 15, 15]);
  assert.deepEqual(Array.from(m[0]), Array.from(a));
  const c = obj.init(); c[1] = 0; c[2] = 10; c[4] = 0; c[5] = 4; // cutoff 1024? no: 0x400 is out of range, clamped
  const k = G.child(obj, a, c, 'morph', { t: 0.5 });
  assert.equal(k[2], 50, 'the same type: interpolated');
  assert.ok(readParam(k, obj.params[4]) <= 1023);
  // morph4: the corners are the four sounds
  const corner = G.morph4(obj, [a, b, c, a], 1, 0);
  assert.deepEqual([corner[1], corner[2]], [1, 15], 'bottom right = B');
});

test('generator: patch maker, pad, normalise through the object\'s .syx, fix()', () => {
  const { obj } = small();
  const a = obj.init(); a[0] = 2; a[1] = 0; a[2] = 90;
  const b = obj.init(); b[0] = 1; b[1] = 1; b[2] = 15; NAME.set(b, 'Bee');
  const d = G.patchMaker(obj, a, { a, b }, { 'section:osc': 'a', 'section:fx': 'b', name: 'b' });
  assert.deepEqual([d[0], d[1], d[2], NAME.get(d)], [2, 1, 15, 'Bee']);
  assert.deepEqual(G.padParams(obj).map((p) => p.key), ['pitch', 'cutoff', 'fine', 'lvl']);
  const padded = G.withPad(obj, a, [['cutoff', 1], ['pitch', 0]]);
  assert.deepEqual([readParam(padded, obj.params[4]), readParam(padded, obj.params[3])], [1023, -64]);
  // fix(): the definition's own normalisation; normalise: the object's export and import (here: byte 19 cleared)
  const fixed = small({ generator: { fix: (x) => { x[18] = 42; return x; } }, fromSyx: (msgs) => { const x = Uint8Array.from(msgs[0].slice(3, -1)); x[19] = 0; return x; } }).obj;
  const e = obj.init(); e[19] = 5;
  const k = G.child(fixed, e, e, 'random', { random: G.rng(1) });
  assert.deepEqual([k[18], k[19]], [42, 0]);
  assert.equal(G.child(small({ generator: { normalise: false } }).obj, e, e, 'random', { random: G.rng(1) })[19], 5);
});

test('generator: send modes and the morpher\'s messages (each change, or the whole object)', () => {
  const { obj } = small();
  assert.equal(G.sendMode(obj), 'auto');
  assert.equal(G.sendMode({ ...obj, notLive: true }), 'all');
  assert.equal(G.sendMode({ ...obj, sendAll: undefined }), 'params');
  assert.equal(G.sendMode({ ...obj, notLive: true, sendAll: undefined }), 'none');
  assert.equal(G.sendMode({ ...obj, generator: { send: 'all' } }), 'all');
  const a = obj.init();
  const b = Uint8Array.from(a); b[2] = 33; obj.params[4].set(b, 700);
  assert.deepEqual(G.changeMessages(obj, a, b), [{ key: 'time', out: [[0xb0, 2, 33]] }, { key: 'cutoff', out: [[0xb0, 4, 700 & 0x7f]] }]);
  const named = NAME.set(Uint8Array.from(a), 'Named');
  assert.deepEqual(G.changeMessages(obj, a, named).map((c) => c.key), ['name']);
  const lvl = Uint8Array.from(a); lvl[16] = 9; // Level has no message
  assert.equal(G.changeMessages(obj, a, lvl), null);
  assert.deepEqual(G.changeMessages(obj, a, lvl, CTX, { partial: true }), []);
  const ro = Uint8Array.from(a); ro[7] = 3; // a read-only byte: no message carries it
  assert.equal(G.changeMessages(obj, a, ro), null);
  // report (undo and compare): one pass, the messages there are, and whether they are all of the change
  let rep = {};
  assert.deepEqual(G.changeMessages(obj, a, b, CTX, { report: rep }).map((c) => c.key), ['time', 'cutoff']);
  assert.equal(rep.complete, true);
  const both = Uint8Array.from(b); both[16] = 9;
  rep = {};
  assert.deepEqual(G.changeMessages(obj, a, both, CTX, { report: rep }).map((c) => c.key), ['time', 'cutoff'], 'Level has no message: the others');
  assert.equal(rep.complete, false);
  rep = {};
  assert.deepEqual(G.changeMessages(obj, a, ro, CTX, { report: rep }), []);
  assert.equal(rep.complete, false, 'a byte that no setting carries');
  // each sender is called once; a setting without a message that changes what the others are ends the list
  const calls = [];
  const send = (key, out) => (v) => { calls.push(key); return out ? [[0xb0, out, v]] : null; };
  const fx = { key: 'fx', label: 'Effect', size: 4, init: () => new Uint8Array(4), params: [
    { key: 'mix', offset: 0, send: send('mix', 1) },
    { key: 'hold', offset: 1, send: send('hold', 0) },
    { key: 'alg', offset: 2, relayout: true, send: send('alg', 0) },
    { key: 'depth', offset: 3, send: send('depth', 3) },
  ] };
  rep = {};
  assert.deepEqual(G.changeMessages(fx, Uint8Array.of(0, 0, 0, 0), Uint8Array.of(5, 6, 0, 8), CTX, { report: rep }), [{ key: 'mix', out: [[0xb0, 1, 5]] }, { key: 'depth', out: [[0xb0, 3, 8]] }]);
  assert.deepEqual([calls.splice(0).join(), rep.complete], ['mix,hold,depth', false]);
  rep = {};
  assert.deepEqual(G.changeMessages(fx, Uint8Array.of(0, 0, 0, 0), Uint8Array.of(5, 6, 7, 8), CTX, { report: rep }), [{ key: 'mix', out: [[0xb0, 1, 5]] }], 'the algorithm did not go: its depth stays back');
  assert.deepEqual([calls.splice(0).join(), rep.complete], ['mix,hold,alg', false]);
  assert.deepEqual(G.changeMessages(fx, Uint8Array.of(0, 0, 0, 0), Uint8Array.of(5, 6, 7, 8), CTX, { partial: true }).map((c) => c.key), ['mix', 'depth'], 'partial alone: as before');
});

// ------------------------------------------------------------------ every registered editor
/** The bytes writing p (and its after()) changes, from data d. */
function footprint(p, d) {
  const out = new Set();
  const v = viewOf(p, d);
  const r = paramRange(v);
  for (const x of [r.min, r.max, ...(v.options || []).slice(0, 3).map((o) => o[0])]) {
    const c = Uint8Array.from(d);
    try { if (writeParam(c, v, x)) p.after?.(c, readParam(c, v), CTX); } catch { continue; }
    for (let i = 0; i < c.length; i++) if (c[i] !== d[i]) out.add(i);
  }
  return out;
}
const flat = (x) => (Array.isArray(x) && (Array.isArray(x[0]) || x[0] instanceof Uint8Array) ? x.flatMap((m) => Array.from(m)) : x);
const nameKeys = (obj) => new Set(obj.params.filter((p) => [].concat(obj.nameField || []).some((f) => f.keys?.includes(p.key) || (f.group && p.group === f.group))).map((p) => p.key));
/** Parameters the generator must leave alone, by the rule as documented (not by generator.js): hidden, read-only, typed
 *  raw values, characters of the name, cards of raw bytes, generator: false. */
const leftAlone = (obj, p, names) => !!(p.hidden || p.readOnly || p.input === 'number' || p.control === 'number' || p.kind === 'char' || p.generator === false
  || names.has(p.key) || obj.groupInfo?.[p.group]?.table);

testByDefs(import.meta.url, 'generator over every editor: results in range, untouched parameters untouched, the .syx round trip', async (t, DEF_IDS) => {
  const check = async (id) => {
    const def = await loadDef(id);
    const obj = (def.objects || []).find((o) => o.toCommon && o.params?.length && o.init);
    if (!obj) return; // no sound object (a sample or drum memory only)
    const a = obj.init();
    const b = G.child(obj, a, a, 'random', { random: G.rng(11), ctx: CTX });
    const { genes, parts } = G.genesOf(obj);
    const geneKeys = new Set(genes.map((p) => p.key));
    const names = nameKeys(obj);
    assert.deepEqual(genes.filter((p) => leftAlone(obj, p, names)).map((p) => p.key), [], 'no parameter to be left alone takes part');
    const kids = [
      ['random', b],
      ...['mix', 'morph', 'mutate'].map((how) => [how, G.child(obj, a, b, how, { random: G.rng(5), t: 0.4, spread: 0.1, ctx: CTX })]),
      ['patch maker', G.patchMaker(obj, a, { a, b }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx: CTX })],
      ['morph4', G.morph4(obj, [a, b, b, a], 0.3, 0.7, { ctx: CTX })],
      ['name kept', G.child(obj, a, b, 'mix', { random: G.rng(9), keep: ['name'], ctx: CTX })],
    ];
    const geneBytes = new Set();
    for (const p of genes) for (const i of footprint(p, a)) geneBytes.add(i);
    const rt = (x) => obj.toSyx && obj.fromSyx ? obj.fromSyx(sysexMessages(Uint8Array.from(flat(obj.toSyx(x, CTX)))), CTX) : null;
    const a2 = (() => { try { return rt(a); } catch { return null; } })();
    const bad = [];
    for (const [how, d] of kids) {
      if (d.length !== a.length) bad.push(`${how}: ${d.length} bytes, not ${a.length}`);
      for (const p of obj.params) {
        const v = viewOf(p, d);
        if (v.hidden) continue;
        const x = readParam(d, v);
        const x0 = readParam(a, viewOf(p, a));
        if (typeof x !== 'number' || x === x0) continue;
        if (geneKeys.has(p.key)) { if (!inRange(v, x)) bad.push(`${how}: ${p.key} "${p.label}" = ${x}, out of range`); continue; }
        if (names.has(p.key) && how !== 'name kept') continue; // the name is bred
        const fp = footprint(p, a);
        // a value read from other bytes (no bytes of its own), or bytes a parameter's set / after() writes, may follow
        if (fp.size && ![...fp].some((i) => geneBytes.has(i))) bad.push(`${how}: ${p.key} "${p.label}" (left alone) ${x0} -> ${x}`);
      }
      if (a2) {
        const d2 = rt(d);
        if (!d2) bad.push(`${how}: the .syx import does not take the result`);
        else for (let i = 0; i < d.length; i++) if (d2[i] !== d[i] && d2[i] !== a2[i]) { bad.push(`${how}: byte ${i} ${d[i]} -> ${d2[i]} through the .syx`); break; }
        if (def.recognise) {
          const msgs = (x) => sysexMessages(Uint8Array.from(flat(obj.toSyx(x, CTX))));
          if (msgs(a).some((m) => def.recognise(m)) && !msgs(d).some((m) => def.recognise(m))) bad.push(`${how}: recognise() no longer takes it`);
        }
      }
    }
    assert.deepEqual(bad.slice(0, 12), []);
  };
  const failed = []; // one editor's fault does not hide the others'
  for (const id of DEF_IDS) try { await check(id); } catch (e) { failed.push(`${id}: ${e.message}`); }
  assert.deepEqual(failed, []);
});

// ------------------------------------------------------------------ the page on other editors (switched on for the test)
const PAGE_IDS = ['korg-ms2000', 'roland-jp8080', 'roland-jv2080', 'yamaha-dx7', 'yamaha-tx81z', 'access-virus-ti2', 'novation-supernova2', 'dreadbox-nymphes',
  'dreadbox-typhon', 'sequential-prophet-6', 'sequential-prophet5', 'sequential-sixtrak', 'alesis-quadraverb2', 'lexicon-lxp15'];
test('generator page (fake DOM) on other editors\' sound objects: random brood, play, edit, patch maker, morpher', async () => {
  const { installFakeDom, settle } = await import('./helpers/fakedom.js');
  const { Emitter } = await import('../js/core/emitter.js');
  const restore = installFakeDom();
  try {
    const { generatorView } = await import('../js/devices/generic/views/generator.js');
    for (const id of PAGE_IDS) {
      const def = await loadDef(id);
      const base = def.objects.find((o) => o.toCommon && o.params?.length && o.init);
      const obj = { ...base, generator: true };
      const sent = [];
      const g = new Emitter();
      Object.assign(g, {
        def, entry: { model: id }, ctx: CTX, objectData: { [obj.key]: obj.init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
        setBusy() {}, error: (e) => { throw e; }, connected: true, setSlotName() {},
        client: { pending: 0, on() {}, off() {}, sendNow: (b) => sent.push(b), send: async (b) => { sent.push(b); } },
        setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
      });
      const root = document.createElement('div');
      const view = generatorView(root, g, {}, obj);
      const how = root.findAll((e) => e.tagName === 'SELECT' && e.attributes['aria-label'] === 'How')[0];
      how.value = 'random'; how.dispatchEvent(new Event('change'));
      root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Generate')[0].click();
      const rows = root.findAll((e) => e.tagName === 'TR' && e.parentNode?.parentNode?.classList?.contains('gen-kids'));
      assert.equal(rows.length, 16, id);
      const mode = G.sendMode(obj);
      const play = rows[2].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play')[0];
      assert.equal(!!play, mode !== 'none', `${id}: Play when the object can be sent (${mode})`);
      play?.click();
      if (mode === 'auto' || mode === 'all') assert.ok(sent.length > 0, `${id}: Play sends the object`);
      rows[2].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Edit')[0].click();
      for (const p of obj.params) { const v = viewOf(p, g.objectData[obj.key]); if (!v.hidden && G.isGene(obj, p)) { const x = readParam(g.objectData[obj.key], v); assert.ok(x === readParam(obj.init(), viewOf(p, obj.init())) || inRange(v, x), `${id} ${p.key} = ${x}`); } }
      // the patch maker from the page's sound and a child; the morpher between them
      root.findAll((e) => e.classList?.contains('gen-parent'))[0].findAll((e) => e.tagName === 'BUTTON' && /page$/.test(e.textContent))[0].click();
      root.findAll((e) => e.tagName === 'TR' && e.parentNode?.parentNode?.classList?.contains('gen-kids'))[5].findAll((e) => e.textContent === 'As B')[0].click();
      root.findAll((e) => e.tagName === 'BUTTON' && /^Build/.test(e.textContent))[0].click();
      const slider = root.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'range')[0];
      slider.value = '60'; slider.dispatchEvent(new Event('input'));
      await settle(30);
      view.destroy();
    }
  } finally { restore(); }
});
