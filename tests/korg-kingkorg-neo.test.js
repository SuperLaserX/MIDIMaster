// Korg KingKORG NEO: the editor against its demo unit, against what Korg's own librarian holds (read as data by
// tools/korg/kingkorg-neo/librarian.py; skipped without it), and the translation to and from the KingKORG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import king from '../js/devices/defs/korg-kingkorg.js';
import neo from '../js/devices/defs/korg-kingkorg-neo.js';
import { M } from '../js/devices/defs/korg-king-codec.js';
import { ROWS, LISTS } from '../js/devices/defs/korg-king-data.js';
import { MODELS, counterpart, categoryIn } from '../js/devices/defs/korg-king-models.js';
import { TYPES_AT } from '../js/devices/defs/korg-king-params.js';
import { getDevice } from '../js/devices/registry.js';
import { patchFromObject, objectFromPatch } from '../js/devices/patches.js';
import { importSysex } from '../js/core/mainlib/importers.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const WORK = new URL('../re/korg/kingkorg-neo/work/', import.meta.url), have = fs.existsSync(new URL('librarian.json', WORK)) && fs.existsSync(new URL('programs.bin', WORK));
const need = { skip: have ? false : 'needs re/korg/kingkorg-neo/work (librarian.py)' };
const lib = have ? JSON.parse(fs.readFileSync(new URL('librarian.json', WORK))) : null, bin = have ? new Uint8Array(fs.readFileSync(new URL('programs.bin', WORK))) : null;
const factory = have ? Array.from({ length: bin.length / 320 }, (_, i) => bin.slice(320 * i, 320 * i + 320)) : [];

const K = king._king.P, N = neo._king.P, pk = king.objects[0], pn = neo.objects[0], random = rng(11);
const list = (o) => (!o ? [] : Array.isArray(o[0]) || o[0] instanceof Uint8Array ? o : [o]);
const same = (a, b, what) => { const d = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !d.length, `${what} ${d.slice(0, 10).join(', ')}`); };
const shown = (p, d, ctx = { names: {} }) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const pick = (p, d, ctx) => { const v = shown(p, d, ctx); if (v.hidden || v.readOnly) return null; if (v.options) return v.options[Math.floor(random() * v.options.length)][0]; const { min, max } = paramRange(v); return min + Math.floor(random() * (max - min + 1)); };
const inRange = (o, d, what = '') => { for (const p of o.params) { const v = shown(p, d); if (v.hidden) continue; const x = readParam(d, p), { min, max } = v.options ? {} : paramRange(v); assert.ok(v.options ? v.options.some(([k]) => k === x) : x >= min && x <= max, `${what} ${p.key} ${p.label} = ${x}`); assert.ok(String(formatParam(v, x)).length, p.key); } };
const shake = (o, d, ctx = { names: {} }) => { for (const p of o.params) { const v = pick(p, d, ctx); if (v !== null) writeShown(d, p, v, ctx); } return d; };

test('every change reaches the demo unit; both ends of each list too', () => {
  const st = neo.simulate(), ctx = { deviceId: 0, names: {}, data: {} }, d = Uint8Array.from(st.state.edit); let n = 0;
  const put = (p, v) => { writeShown(d, p, v, ctx); for (const m of list(pn.sendParam(p, readParam(d, p), d, ctx))) st.handle(Uint8Array.from(m)); n++; same(st.state.edit, d, `${p.key} = ${v}`); };
  for (const k of ['t1_12', 't1_17', 't1_22', 't2_12', 't2_17', 't2_22']) for (const v of [138, 0, 73, 72, 33, 32, 137]) put(N.BY_KEY.get(k), v);
  for (let r = 0; r < 8; r++) for (const p of pn.params) { const v = pick(p, d, ctx); if (v !== null) put(p, v); }
  assert.ok(n > 1400, String(n)); inRange(pn, d);
});

test('what it has and has not', () => {
  const g = neo.objects[1], kg = king.objects[1];
  assert.deepEqual(kg.params.filter((p) => !g.params.some((x) => x.key === p.key)).map((p) => p.key), ['gcommon_13', 'gtube_0', 'gtube_1', 'gcv_0', 'gcv_1', 'gcv_2', 'gcv_3']);
  assert.ok(!g.params.some((p) => /Tube|CV/.test(p.group)));
  assert.deepEqual(g.params.filter((p) => p.section === 'fav').slice(0, 8).map((p) => p.label), ['SYNTH', 'LEAD', 'BASS', 'PAD/AIR', 'BEL/DEC', 'MOTION', 'SE/VOC', 'MISC']);
  assert.deepEqual(N.BY_KEY.get('c_12').options.map((o) => o[1]), ['Synth', 'Lead', 'Bass', 'Pad/Air', 'Bel/Dec', 'Motion', 'SE/Voc', 'Misc', 'User']);
  assert.equal(K.BY_KEY.get('c_12').options[3][1], 'Brass'); assert.equal(N.BY_KEY.get('t1_12').options.length, 139);
  assert.equal(neo.fullDump.length, 301); assert.equal(neo.unitSetup.length, 3); for (const u of neo.unitSetup) assert.ok(`${u.where} ${u.need}`.length <= 170);
  const id = (d) => d.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0];
  assert.ok(neo.identity(id(neo)) && king.identity(id(king)) && !neo.identity(id(king)) && !king.identity(id(neo))); assert.match(neo.describeIdentity(id(neo)), /KingKORG NEO/);
});

test("Korg's librarian has the same settings, places, ranges and texts", need, () => {
  const used = new Set(), BASE = { gmidi: 16, gcc: 28, gfoot: 92, gtune: 100, geq: 112, gtube: 116, gcv: 120, gfav: 128, key: 312 } /* its blocks count from 0 */, differ = [], norm = (s) => String(s).replace(/\s/g, '').toLowerCase().replace(/^0+(?=\d)/, '');
  let texts = 0;
  for (const [set, num, at, size, bit, min, max, name, spec] of ROWS) {
    const hit = lib.settings.findIndex((r, i) => !used.has(i) && r.name === name.trim() && r.min === min && r.max === max && r.size === size && r.at === at - (BASE[set] ?? 0) && (bit < 0 || r.bit === 7 - bit));
    if (hit < 0) { differ.push(`${set} ${num} ${name}`); continue; }
    used.add(hit); const l = lib.lists[lib.settings[hit].text];
    if (l && spec && spec !== '+' && spec !== 'commonCategory') { texts++; assert.deepEqual(LISTS[spec].map(norm), l.slice(0, LISTS[spec].length).map(norm), name); }
  }
  assert.deepEqual(differ.filter((x) => !/^timbre (12|17|22) Type$/.test(x)), []);
  assert.ok(texts > 40, String(texts)); assert.deepEqual(lib.settings.filter((r) => r.name === 'Type' && r.max === 138).map((r) => r.at), [12, 20, 28]);
  assert.deepEqual(MODELS['korg-kingkorg-neo'].oscTypes, lib.types);
});

test('the 300 factory programs: every value in its range, filed under the new categories', need, () => {
  assert.equal(factory.length, 300); const by = {};
  factory.forEach((d, i) => { inRange(pn, d, String(i)); assert.ok(N.fits(d)); same(neo._king.parse(M.program(0, i, d)).data, d, String(i)); (by[MODELS['korg-kingkorg-neo'].categories[d[12]]] ??= []).push(N.nameAt(d)); });
  assert.ok(factory.some((d) => !K.fits(d)), 'some use waves above the KingKORG list');
  const share = (c, re) => by[c].filter((n) => re.test(n)).length;
  assert.ok(share('Lead', /lead/i) > 10 && share('Bass', /bass/i) > 10 && share('Pad/Air', /pad|string|strg/i) > 5 && share('Bel/Dec', /bell|mallet|marimba|vibe/i) > 5 && share('SE/Voc', /voc|voice/i) > 3);
});

test('waves between the two: every one has an answer, and a real one', () => {
  for (const [from, to] of [['korg-kingkorg', 'korg-kingkorg-neo'], ['korg-kingkorg-neo', 'korg-kingkorg']]) {
    const count = {}, A = MODELS[from], B = MODELS[to];
    A.oscTypes.forEach((tag, t) => { const c = counterpart(from, to, t); count[c.how] = (count[c.how] || 0) + 1; assert.ok(c.type >= (t ? 1 : 0) && c.type < B.oscTypes.length, `${tag}: ${c.type}`); if (t < 33) assert.equal(B.oscTypes[c.type], tag); });
    assert.equal(count.same, 34); assert.equal(count.name, 3); assert.ok(count.near > 40 && count.none > 10, JSON.stringify(count));
    A.categories.forEach((x, n) => { const c = categoryIn(from, to, n); assert.ok(c.n >= 0 && c.n < 9); assert.equal(c.same, B.categories[c.n] === x); });
    assert.equal(counterpart(from, to, A.mic).type, B.mic);
  }
});

const carry = (from, to, d) => { const a = getDevice(from === king ? 'korg-kingkorg' : 'korg-kingkorg-neo'), b = getDevice(to === king ? 'korg-kingkorg' : 'korg-kingkorg-neo'); return objectFromPatch(b, to, to.objects[0], JSON.parse(JSON.stringify(patchFromObject(a, from, from.objects[0], d)))); };

test('a program between the two: all but the digital waves byte for byte, and the losses named', () => {
  for (const [from, to, P] of [[king, neo, K], [neo, king, N]]) for (let i = 0; i < 40; i++) {
    const d = shake(from.objects[0], P.initProgram(`Sound ${i}`)), r = carry(from, to, d);
    assert.equal(r.mode, 'translate'); inRange(to.objects[0], r.data);
    const waves = TYPES_AT.filter((at) => d[at] >= 33 && d[at] !== from._king.T.mic), free = new Set([12, ...waves.flatMap((at) => [at, at + 3, at + 4]), ...TYPES_AT.filter((at) => d[at] === from._king.T.mic)]);
    same(r.data.filter((_, at) => !free.has(at)), d.filter((_, at) => !free.has(at)), String(i));
    const heard = waves.filter((at) => at < 124 || d[13] > 0), text = [...r.report.approximated, ...r.report.dropped];
    for (const at of heard) { const who = `Osc ${TYPES_AT.indexOf(at) % 3 + 1} Wave`; assert.ok(text.some((x) => x.includes(who)), `${who}: ${text}`); }
  }
});

test('analog programs come back exactly; a replaced wave is an open choice', () => {
  const d = shake(pk, K.initProgram('Analog')); TYPES_AT.forEach((at, i) => { K.writeValue(d, K.BY_KEY.get(['t1_12', 't1_17', 't1_22', 't2_12', 't2_17', 't2_22'][i]), 1 + ((7 * i) % 32)); }); d[12] = 1;
  const there = carry(king, neo, d); same(there.data, d, 'there'); assert.deepEqual([there.report.approximated, there.report.dropped, there.choices], [[], [], []]); same(carry(neo, king, there.data).data, d, 'back');
  const w = K.initProgram('Waves'); for (const [k, v] of [['t1_12', 115], ['t1_17', 97], ['t1_22', 78]]) K.writeValue(w, K.BY_KEY.get(k), v); w[16 + 31] = 20; w[16 + 32] = 90;
  const r = carry(king, neo, w), name = (at) => MODELS['korg-kingkorg-neo'].oscTypes[r.data[at]];
  assert.equal(MODELS['korg-kingkorg'].oscTypes[115], '[PCM] Trumpet');
  assert.deepEqual([28, 36, 44].map(name), ['[ANLG] Saw', '[PCM] M1 Piano', '[DWGS] DW Organ 2']); assert.deepEqual([r.data[47], r.data[48]], [20, 90], 'controls of a DWGS wave stay');
  assert.ok(r.report.dropped.some((x) => /Trumpet: the KingKORG NEO has nothing like it/.test(x))); assert.equal(r.choices.length, 3);
  const patch = patchFromObject(getDevice('korg-kingkorg'), king, pk, w), other = objectFromPatch(getDevice('korg-kingkorg-neo'), neo, pn, patch, { answers: { [r.choices[0].what]: 3 } });
  assert.equal(other.data[28], 3);
});

test('a file does not say which unit it is from: the KingKORG unless its waves or the user decide, and never silently', async () => {
  const plain = [M.program(0, 0, K.initProgram('Plain')), M.program(0, 1, K.initProgram('Plain 2'))], mine = N.initProgram('Lofi'); N.writeValue(mine, N.BY_KEY.get('t1_12'), 130);
  const ids = (r) => [...new Set(r.patches.map((p) => p.device.id))];
  let r = await importSysex(plain, { file: 'a.syx' }); assert.deepEqual(ids(r), ['korg-kingkorg']); assert.ok(r.report.some((x) => /KingKORG and KingKORG NEO equally; read as KingKORG\./.test(x.note || '')));
  r = await importSysex(plain, { file: 'a.syx', device: 'korg-kingkorg-neo' }); assert.deepEqual(ids(r), ['korg-kingkorg-neo']);
  r = await importSysex([...plain, M.program(0, 2, mine)], { file: 'a.syx', device: 'korg-kingkorg' }); assert.deepEqual(ids(r), ['korg-kingkorg-neo']); assert.equal(r.patches.length, 3);
  assert.equal(pk.fromSyx([M.edit(0, mine)]), null); same(pn.fromSyx([M.edit(0, mine)]), mine, 'its own'); same(pn.fromSyx(plain), K.initProgram('Plain'), 'taken as its own');
  assert.match(king.skipOnSend(M.program(0, 2, mine)), /waves/); assert.equal(neo.skipOnSend(M.program(0, 2, mine)), null); assert.equal(king.libraryItems([M.edit(0, mine)])[0].object, undefined);
});
