// The FR-8x editor with its demo unit: pages, messages, what is never sent, stores with a copy, whole sets, translators, its files.
// What its own OS does with them is in roland-fr8x-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def, { simulate, sendWhole, readWhole, sendOld, demoWhole } from '../js/devices/defs/roland-fr8x.js';
import * as D from '../js/devices/defs/roland-fr8x-data.js';
import * as F from '../js/devices/defs/roland-fr8x-files.js';
import { openBytes, showSet } from '../js/devices/defs/roland-fr8x-page.js';
import { dt1, rq1, parseDt1, intToAddr } from '../js/core/midi/roland.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { mixed } from './helpers/roland-fr8x.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore());
const obj = (k) => def.objects.find((o) => o.key === k), ctx = { deviceId: 0x10, data: {} }, u8 = (m) => Uint8Array.from(m), eq = (a, b, m) => { const i = Array.from(a).findIndex((v, k) => v !== b[k]); assert.ok(a.length === b.length && i < 0, `${m ?? 'bytes'}: first difference at ${i}`); }, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), shows = (p, d) => formatParam(view(p, d), readParam(d, p));
const param = (o, group, label) => o.params.find((p) => p.group === group && p.label === label);
function api(o, { yes = true, form = null, sim = simulate() } = {}) {
  const sent = [], said = [], asked = [], hear = (m) => (sim.handle(u8(m)) || []).map(u8), client = { send: async (m) => { sent.push(Array.from(m)); return hear(m); }, request: async (m, { collect }) => { sent.push(Array.from(m)); const out = hear(m); if (!out.length) throw new Error('No reply'); for (const r of out) collect({ raw: r }, r); } };
  const a = { data: o.init(), ctx, setData: (d) => { a.data = d; }, toast: (t) => said.push(t), confirm: async (_t, q) => { asked.push(q); return yes; }, form: async (_t, f) => { asked.push(f); return form; } }; a.g = { client, objectData: {}, setBusy: () => {}, slotNames: {} }; return { a, sim, sent, said, asked };
}

test('every place has at most one parameter, inside its object, with a text for its first value', () => {
  assert.equal(def.objects.reduce((n, o) => n + o.params.length, 0) > 800, true);
  for (const o of def.objects) { const seen = new Uint8Array(o.size), d = o.init(); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); for (const p of o.params) { const n = p.len ?? 1; assert.ok(p.offset + n <= o.size, p.key); for (let i = 0; i < n; i++) { assert.equal(seen[p.offset + i], 0, `${o.key} ${p.key}`); seen[p.offset + i] = 1; } if (!view(p, d).hidden) assert.doesNotMatch(String(shows(p, d)), /undefined|NaN|\t/, `${o.key} ${p.label}`); } }
  for (const m of D.MFX) for (const [label, min, max, first] of m[5]) assert.ok(label && first >= min && first <= max, `${m[1]} ${label}`); assert.equal(D.MFX.length, 84); assert.equal(D.TONES.length, 183);
});

test('each object: read, sent, stored, out of a file of messages again', async () => {
  for (const o of def.objects) {
    const x = api(o), d = mixed(o), head = D.OBJECTS[o.key].head; if (head) d[0] = 5; if (head > 1) d[1] = 3; for (const m of o.sendAll.build(d, ctx)) x.sim.handle(u8(m)); const bytes = u8(o.toSyx(d, ctx)), msgs = []; let at = 0; while (at < bytes.length) { const e = bytes.indexOf(0xf7, at) + 1; msgs.push(bytes.slice(at, e)); at = e; }
    eq(o.fromSyx(msgs), d, `${o.key} from messages`); assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && !def.neverSend(m) && !def.skipOnSend(m))); if (!o.slots) { eq(await o.fetch(x.a), d, o.key); continue; } const b = head > 1 ? 5 : 0, i = head > 1 ? 3 : 5; eq(await o.slots.fetch(x.a, b, i), d, o.key); assert.equal(await o.slots.fetchName(x.a, b, i), o.name(d));
    const store = o.slots.store(b, i, ctx, d); assert.deepEqual(Array.from(store.at(-1).slice(8, 23)), [0x76, 0, 0, 0, 0, 6, 0, 1, 1, 1, 1, 1, 1, 1, 1]); assert.equal(await o.slots.stored(x.a, b, i, d), true); d[o.size - 1] ^= 1; assert.equal(await o.slots.stored(x.a, b, i, d), false);
  }
});

test('reading follows what the unit has selected; a change goes to the place that the page shows', async () => {
  const x = api(obj('treble')); for (const m of obj('treble').slots.recall(9, 4)) x.sim.handle(u8(m)); let d = await obj('treble').fetch(x.a); assert.deepEqual([D.setOf(d), D.regOf(d)], [9, 4]); assert.equal(obj('treble').name(d), 'Organ'); d = await obj('set').fetch(x.a); assert.equal(D.setOf(d), 9);
  const o = obj('fbass'), y = o.init(); y[0] = 2; y[1] = 1; const p = param(o, "8'", 'Status'); writeParam(y, p, 3); const m = p.send(3, ctx, y); assert.equal(parseDt1(u8(m), D.MODEL).data[0], 3); assert.equal(m.slice(8, 12).join(), intToAddr(D.setBase(2) + 0x40000 + 9 * 0x800 + 0x40).join()); eq(o.receive(u8(m), o.init()) ?? o.init(), o.init()); const z = o.init(); z[0] = 2; z[1] = 1; eq(o.receive(u8(m), z), y);
  // a sound out of the Head Library is sent to the register that the page shows, not to the one it came from
  const lib = o.init(); lib[0] = 70; lib[1] = 6; const [first] = o.sendAll.build(lib, { ...ctx, data: { fbass: y } }); assert.equal(first.slice(8, 12).join(), intToAddr(D.setBase(2) + 0x40000 + 9 * 0x800).join());
});

test('a new multi effect, an effect macro, the tone wheel organ, the notes of a drum link', () => {
  const o = obj('orch1'), d = o.init(), type = o.params.find((p) => p.key === 'mfxType'); writeParam(d, type, 2); const drive = o.params.find((p) => p.key === 'mfx0'); assert.deepEqual([view(drive, d).label, readParam(d, drive), shows(o.params.find((p) => p.key === 'mfxTo0'), d)], ['Drive', 127, 'Drive']); assert.equal(view(o.params.find((p) => p.key === 'mfx20'), d).hidden, true); assert.equal(type.send(2, ctx, d).length, 3);
  const s = obj('set'), e = s.init(), macro = param(s, 'Reverb', 'Macro'); writeParam(e, macro, 5); assert.deepEqual(['Character', 'Pre-LPF', 'Level', 'Time'].map((l) => readParam(e, param(s, 'Reverb', l))), [5, 1, 43, 80]); assert.equal(macro.send(5, ctx, e).length, 7);
  const c = obj('ochord'), f = c.init(), bar = c.params.find((p) => p.key === 'bar2'); assert.equal(view(bar, f).hidden, true); writeParam(f, c.params.find((p) => p.key === 'tone'), 1); assert.equal(view(bar, f).hidden, false); assert.deepEqual([c.name(f), bar.label, bar.control], ['TW Lower', "8'", 'drawbar']);
  const link = param(s, 'Bass link 1', 'Note On'); writeParam(e, link, 36); const std = shows(link, e); writeParam(e, param(s, 'Drum set', 'Drum Set'), 8); assert.notEqual(shows(link, e), std); assert.match(std, /^C2 /);
});

test('store set, store system, save as user program: a question first, the answer of the unit after', async () => {
  const s = obj('set'), act = (l) => s.actions.find((a) => a.label.startsWith(l)); const no = api(s, { yes: false }); assert.equal(await act('Store set').run(no.a), false); assert.equal(no.sent.length, 0); const x = api(s); x.a.data[0] = 7; assert.equal(await act('Store set').run(x.a), true); assert.match(x.asked[0], /set 8 /); assert.deepEqual(x.sim.log.at(-1).slice(0, 4), [0x76, 0, 8, 0]);
  const y = api(obj('system')); assert.equal(await obj('system').actions[0].run(y.a), true); assert.deepEqual(y.sim.log.at(-1), [0x77, 15, 0, 0, 0]); const z = api(s, { form: { bank: 100, num: 14, name: 'My program' } }); assert.equal(await act('Save as').run(z.a), true); assert.deepEqual(z.sim.log.at(-1).slice(0, 9), [0x74, 0, 0, 0, 2, 0, 99, 13, 0]); assert.equal(String.fromCharCode(...z.sim.log.at(-1).slice(9)), 'My program          ');
});

test('a whole set: copied with all its registers, and put back', async () => {
  const s = obj('set'), x = api(s, { form: { from: '2', to: '40' } }), was = Uint8Array.from(x.sim.whole(40)), copy = s.actions.find((a) => a.label.startsWith('Copy set')); assert.equal(await copy.run(x.a), true); eq(x.sim.whole(40), x.sim.whole(2)); assert.deepEqual(x.sim.log.at(-1).slice(0, 3), [0x76, 0, 41]); assert.equal(await sendOld(x.a), true); eq(x.sim.whole(40), was); assert.equal(await sendOld(x.a), false);
  const w = demoWhole(1); assert.equal(await sendWhole(x.a, w, 100), true); eq(await readWhole(x.a, 100), w);
});

test('before a store the editor copies what goes', async () => {
  const o = obj('orch2'), x = api(o), was = await o.slots.fetch(x.a, 8, 27), msgs = o.slots.store(8, 27, ctx, mixed(o)); assert.equal(await def.beforeWrite(x.a, msgs), true, x.said.join()); for (const m of msgs) x.sim.handle(u8(m)); assert.notDeepEqual(await o.slots.fetch(x.a, 8, 27), was); await sendOld(x.a); eq(await o.slots.fetch(x.a, 8, 27), was); assert.deepEqual(x.sim.log.at(-1).slice(0, 3), [0x76, 0, 9]);
  const deaf = api(o); deaf.a.g.client.request = async () => { throw new Error('No reply'); }; assert.equal(await def.beforeWrite(deaf.a, msgs), false);
});

test('what never goes out: buttons, unknown orders, test and update messages; a dump leaves orders out', () => {
  const m = (a, d = [0, 0, 0, 0]) => u8(dt1(D.MODEL, 0x10, [a, 0, 0, 0], d)); for (const a of [0x71, 0x75, 0x78, 0x79]) assert.ok(def.neverSend(m(a)), a); for (const a of [0x72, 0x73, 0x76, 0x77]) { assert.equal(def.neverSend(m(a)), null); assert.ok(def.skipOnSend(m(a))); } assert.ok(def.neverSend(m(0x73, [1, 0, 0, 0]))); assert.ok(def.neverSend(u8([0xf0, 0x41, 0x10, 0, 0x7c, 0x12, 1, 2, 0xf7]))); assert.equal(def.neverSend(u8([0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0, 0x7f, 0, 0x41, 0xf7])), null);
  const sys = obj('system'), d = sys.init(), auto = param(sys, 'Audio and power', 'Auto Off'); writeParam(d, auto, 0); const hits = (l) => l.filter((x) => D.places(u8(x))?.some((p) => p.key === 'system' && p.at <= auto.offset && p.at + p.data.length > auto.offset)).length; assert.equal(hits(sys.sendAll.build(d, ctx)), 0); writeParam(d, auto, 1); assert.equal(hits(sys.sendAll.build(d, ctx)), 1);
});

test('translators: the same family comes back exactly, the two orchestras take each other\'s sounds, others become reeds, tones or drawbars', () => {
  for (const o of def.objects.filter((x) => x.toCommon)) { const d = mixed(o), c = o.toCommon(d); d[0] = 0; d[1] = 0; eq(o.fromCommon(c, o.init()).data, d, o.key); }
  const a = obj('orch1'), b = obj('orch2'), d = mixed(a), got = b.fromCommon(a.toCommon(d), b.init()).data; for (const p of b.params.filter((x) => x.section !== 'mfx' && !x.key.startsWith('in'))) { const q = a.params.find((x) => x.group === p.group && x.label.replace('1', '2') === p.label); if (q && !view(p, got).hidden) assert.equal(readParam(got, p), readParam(d, q), p.label); } assert.equal(b.name(got), a.name(d));
  const saw = { model: 1, kind: 'patch', name: 'Zz', osc: [{ wave: 'saw', coarse: -12, fine: 0 }, { wave: 'saw', coarse: 0, fine: 8 }], filter: { type: 'lpf', cutoff: 0.5, resonance: 0.2 } }; assert.equal(a.name(a.fromCommon(saw, a.init()).data), 'Super Poly'); const t = obj('treble'), r = t.fromCommon(saw, t.init()).data; assert.deepEqual(["16'", "8'", "8'+", "4'"].map((f) => readParam(r, param(t, f, 'Status'))), [1, 0, 1, 0]);
  const bars = { model: 1, kind: 'patch', name: 'Bars', osc: [[-12, 1], [7, 0.5], [0, 1]].map(([coarse, level]) => ({ wave: 'sine', coarse, fine: 0, level })) }, g = obj('organ'), e = g.fromCommon(bars, g.init()).data; assert.deepEqual([0, 1, 2, 3].map((i) => readParam(e, g.params.find((p) => p.key === `bar${i}`))), [8, 4, 8, 0]); const l = obj('obass').fromCommon(bars, obj('obass').init()).data; assert.equal(obj('obass').name(l), 'TW Pedal');
});

test('a dump: one entry for each set, and its registers as items with their names', () => {
  const sim = simulate(), step = def.fullDump.find((x) => x.slot === 1), out = step.bytes(ctx).flatMap((m) => sim.handle(u8(m))).map(u8); assert.equal(out.length, step.expect); assert.ok(out.every((m) => step.accept(m))); const items = def.libraryItems(out), of = (k) => items.filter((i) => i.object === k); assert.deepEqual(['set', 'treble', 'bass', 'fbass', 'orch1', 'organ', 'orch2', 'obass', 'ochord', 'ofbass'].map((k) => of(k).length), [1, 14, 7, 7, 28, 28, 28, 7, 7, 7]); assert.equal(of('set')[0].name, 'JAZZ TRI'); assert.equal(of('organ')[3].name, 'Organ 4');
  const sys = def.fullDump[0], s = sys.bytes(ctx).flatMap((m) => sim.handle(u8(m))).map(u8); assert.ok(s.every((m) => sys.accept(m))); assert.deepEqual(def.libraryItems(s).filter((i) => i.object).map((i) => i.object).sort(), ['midi', 'system']);
});

test('the files of the unit: opened, a set shown, changed and saved; the rest stays byte for byte', async () => {
  const wholes = [0, 1, 2].map(demoWhole), b = F.makeFile(wholes), f = F.parse(b); assert.deepEqual([f.kind, f.sets.length, f.size], ['programs', 3, 26038]); wholes.forEach((w, i) => eq(F.readSet(b, f, i), w, `set ${i}`)); assert.deepEqual(openBytes('X.UPB', b).rows.map((r) => r.name), ['MUSETTE', 'JAZZ TRI', 'FOLK']);
  const junk = Uint8Array.from(b); for (let i = f.sets[1] + 128; i < f.sets[1] + 2364; i++) junk[i] = i * 7; const was = Uint8Array.from(junk); F.writeSet(junk, f, 1, F.readSet(junk, f, 1)); eq(junk, was, 'written back'); F.writeSet(junk, f, 1, wholes[2]); eq(junk.slice(f.sets[1] + 128, f.sets[1] + 2364), was.slice(f.sets[1] + 128, f.sets[1] + 2364), 'the part no message reaches'); eq(junk.slice(0, f.sets[1]), was.slice(0, f.sets[1])); eq(junk.slice(f.sets[2]), was.slice(f.sets[2]));
  const one = F.makeFile([wholes[1]], 'set'); assert.deepEqual([F.parse(one).kind, F.parse(one).size], ['set', 25752]); assert.equal(F.parse(b.slice(0, 5000)), null); assert.equal(F.parse(u8([1, 2, 3])), null); assert.throws(() => openBytes('x', u8([1, 2, 3])), /not a file/);
  const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; } }; const now = obj('treble').init(); now[0] = 12; now[1] = 2; g.objectData.treble = now; showSet(g, wholes[0]); assert.equal(obj('treble').name(g.objectData.treble), 'Musette'); assert.deepEqual([...g.objectData.treble.slice(0, 2)], [12, 2]); assert.equal(Object.keys(g.objectData).length, 10);
});
