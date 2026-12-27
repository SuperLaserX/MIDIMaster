// Yamaha MX49 / MX61: what is otherwise than on the MOX (yamaha-mox6.test.js): voice messages reach the part selected before, performances of 16
// parts, one insertion effect, fewer filters, names of 10 letters; and its file. Its own OS: yamaha-xs-emu.test.js. Files the operating system 1.01
// saved: re/yamaha/motif/saved-mx (skipped without them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-mx49.js';
import mox from '../js/devices/defs/yamaha-mox6.js';
import { card } from '../js/devices/defs/yamaha-mx49-card.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const { F: FILE, W, S, unit } = card, F = def.format, ctx = { deviceId: 0, channel: 2, data: {}, names: {}, loaded: new Set() };
const object = (key) => def.objects.find((o) => o.key === key), find = (o, label, group) => o.params.find((p) => p.label === label && (!group || p.group === group)), named = (key, name) => object(key).setName(object(key).init(), name);
const PART3 = [0xf0, 0x43, 0x10, 0x7f, 0x17, 0x0d, 0, 0, 2, 0xf7], shown = (o, p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

test('MX: every change, read and send of a voice names its part first; a performance needs none', () => {
  const o = object('voice'), d = o.init(), p = find(o, 'Volume');
  assert.deepEqual(o.sendParam(p, 90, d, ctx), [PART3, F.sendParam(p, 90, d, ctx)]);
  assert.deepEqual(o.sendAll.build(d, ctx)[0], PART3); assert.equal(o.sendAll.build(d, ctx).length, 23);
  o.setName(d, 'New'); assert.deepEqual(o.nameField.send(d, ctx, o.init())[0], PART3); assert.deepEqual(o.nameField.send(d, ctx, d), []);
  const q = object('performance'), v = find(q, 'Volume', 'Level'), e = q.init(); assert.deepEqual(q.sendParam(v, 90, e, ctx), F.sendParam(v, 90, e, ctx)); assert.equal(q.sendAll.build(e, ctx).length, 39);
  assert.equal(def.gapAfter(Uint8Array.from(PART3), ctx), 0);
});

test('MX: what a voice only keeps for its part goes with the whole voice', () => {
  for (const [key, n] of [['voice', 23], ['drum', 80]]) {
    const o = object(key), d = o.init(), kept = o.params.filter((p) => p.section === 'part' || p.section === 'arpeggio');
    assert.ok(kept.length > 40, String(kept.length));
    for (const p of kept) assert.equal(o.sendParam(p, readParam(d, p), d, ctx).length, n, p.key);
    for (const p of o.params.filter((x) => !kept.includes(x) && !x.effectType)) assert.equal(o.sendParam(p, readParam(d, p), d, ctx).length, 2, p.key);
  }
});

test('MX: two arpeggios and four insertion effects at once; five filters; what a controller reaches', () => {
  const o = object('performance'), d = o.init(), sw = Array.from({ length: 16 }, (_, i) => o.params.find((p) => p.key === `p${i + 1}_380000_00`)), ins = o.params.filter((p) => /360000_4c_b/.test(p.key));
  for (const p of sw) writeShown(d, p, 1, ctx); assert.equal(sw.filter((p) => readParam(d, p)).length, 2);
  assert.equal(ins.length, 16); assert.equal(ins.filter((p) => readParam(d, p)).length, 4); writeShown(d, ins[9], 1, ctx); assert.equal(readParam(d, ins[9]), 0); writeShown(d, ins[0], 0, ctx); writeShown(d, ins[9], 1, ctx); assert.equal(readParam(d, ins[9]), 1);
  const v = object('voice'), x = v.init(), type = v.params.find((p) => p.key === 'e1_420000_00'), res = v.params.find((p) => p.key === 'e1_420000_05'), dest = find(v, 'Set 1 destination'), lfo = find(v, 'Box 1 destination');
  assert.deepEqual(type.options.map(([, t]) => t), ['LPF24D', 'LPF18', 'LPF12', 'LPF6', 'thru']); assert.deepEqual([res.min, res.max], [8, 71]);
  assert.equal(shown(v, dest, x).options.length, 53); assert.equal(shown(v, lfo, x).options.length, 22); assert.ok(!dest.options.some(([, t]) => /Vocoder|HPF|Insertion B/.test(t)));
  assert.equal(find(o, 'Pattern').options.length, 208); assert.equal(find(o, 'Pattern').options[207][1], '208 Orchestra: Orchestra');
});

test('MX: the whole dump comes back from the simulator', () => {
  const sim = def.simulate(), steps = fullDumpSteps(def, ctx), object3 = (a) => F.objectsIn((sim.handle(Uint8Array.from(F.ask(ctx, a))) ?? []).map((x) => Uint8Array.from(x)));
  assert.equal(steps.reduce((n, s) => n + (typeof s.expect === 'number' ? s.expect : 0), 0), 4);
  for (const [a, key, blocks] of [[[0x0e, 0x0f, 0], 'voice', 20], [[0x0e, 0x2f, 0], 'drum', 77], [[0x0e, 0x5f, 0], 'performance', 37], [[0x0e, 0x50, 9], 'performance', 37], [[0x0e, 0x6f, 0], 'remote', 13], [[0x0e, 7, 81], 'voice', 20]]) { const [x] = object3(a); assert.deepEqual([x.key, x.got, x.whole], [key, blocks, true]); }
  assert.deepEqual([...(sim.handle(Uint8Array.from(mox.format.ask(ctx, [0x0e, 0x0f, 0]))) ?? [])], []);
  assert.equal(def.recognise(Uint8Array.from(mox.format.change(ctx, [0x40, 0, 1], [5]))), false); assert.equal(mox.recognise(Uint8Array.from(F.change(ctx, [0x40, 0, 1], [5]))), false);
});

test('MX: a sound of another device gets a filter it has, and says what is missing', () => {
  const o = object('voice'), base = { name: 'Other', osc: [{ wave: 'saw' }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 1 }, effects: { reverb: { type: 'Hall', level: 0.5 } } };
  const a = o.fromCommon(base), at = (b, off) => F.blockAt('voice', b, 0).at + off;
  assert.deepEqual([a.data[at('420000', 0)], a.data[at('420000', 5)]], [0, 71]); assert.ok(a.report.dropped.some((t) => /performance/.test(t)));
  const b = o.fromCommon({ ...base, filter: { type: 'hpf', slope: 12 } }); assert.equal(b.data[at('420000', 0)], 21); assert.ok(b.report.dropped.some((t) => /low-pass/.test(t)));
  const back = o.toCommon(a.data); assert.deepEqual([back.filter.type, back.filter.slope, back.filter.resonance, back.osc[0].wave], ['lpf', 24, 1, 'saw']); assert.deepEqual(o.fromCommon(back).data, a.data);
  const m = object('performance').toCommon(object('performance').init()); assert.deepEqual([m.parts.length, m.keyMode, m.parts[4].channel], [16, 'multi', 4]);
});

test('MX files: a .X5A of our own, its sounds on the pages and in the Head Library', async () => {
  const ws = { ...W.newWork(), name: 'OURS' }, put = (list, kind, key, no, name) => ws[list].push({ kind, name, label: FILE.zeros(name.padEnd(10), 16), no, links: [], data: S.FORM.toFile(key, named(key, name), new Uint8Array(object(key).size)) });
  put('voices', 'NVC', 'voice', 0x80005, 'Voice'); put('drums', 'DVC', 'drum', 3, 'Kit'); put('performances', 'PFM', 'performance', 0x400001, 'Perf'); put('remotes', 'RMT', 'remote', 7, 'Plug');
  ws.system = { kind: 'SYS', name: 'System', label: FILE.zeros('System', 16), no: 0, links: [], data: new Uint8Array(unit.system) }; W.setSystem(ws, object('system').init());
  const [[ext, one], ...rest] = W.save('all', ws), f = W.readFile(one);
  assert.deepEqual([ext, rest.length, W.kindOf(one), String.fromCharCode(...one.subarray(0, 9))], ['X5A', 0, 'all', ' 8M24 ALL']); assert.deepEqual(W.save('all', { ...W.newWork(), ...f })[0][1], one);
  assert.deepEqual((await def.readFile('X.X5A', one)).filter((i) => i.object).map((i) => [i.object, i.name, i.slot]), [['voice', 'Voice', 5], ['drum', 'Kit', 3], ['performance', 'Perf', 1]]);
  for (const b of W.SOUNDS) { const r = f[b.list][0]; assert.deepEqual(W.withData(b, r, W.pageData(b, r)).data, r.data); }
});

const SAVED = new URL('../re/yamaha/motif/saved-mx/', import.meta.url);
test('MX files: those the operating system saved are the same bytes again', { skip: existsSync(SAVED) ? false : 'no saved files here' }, () => {
  for (const name of readdirSync(SAVED)) { const bytes = new Uint8Array(readFileSync(new URL(name, SAVED))), out = FILE.writeFile(FILE.readFile(bytes)); assert.equal(out.length, bytes.length); assert.ok(bytes.every((v, i) => v === out[i]), name); }
});
