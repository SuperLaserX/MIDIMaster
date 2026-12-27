// Korg Grandstage X: the Favorite and Program pages, the .FAV file, the MIDI page. The unit's own factory file is
// checked too where it is (git-excluded: re/korg/grandstagex).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-grandstagex.js';
import * as P from '../js/devices/defs/korg-grandstagex-perf.js';
import * as F from '../js/devices/defs/korg-grandstagex-files.js';
import * as PB from '../js/devices/defs/korg-modwave-pb.js';
import { M, ENGINES, engineOf } from '../js/devices/defs/korg-grandstagex-model.js';
import { EFFECTS, FX_ROWS, SOURCES } from '../js/devices/defs/korg-grandstagex-params.js';
import { createFiles } from '../js/devices/defs/korg-cp-files.js';

const [PERF, PROG, MIDI] = def.objects;
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const par = (o, key) => { const p = o.params.find((x) => x.key === key); assert.ok(p, key); return p; };
const seen = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });

/** Every shown value is in its range, has a text, and setting it to itself changes no byte. */
function walk(o, d) {
  let n = 0;
  for (const p0 of o.params) {
    const p = seen(p0, d);
    if (p.hidden) continue;
    n++;
    const u = p0.get(d);
    if (p.options) assert.ok(p.options.some((x) => x[0] === u), `${p0.key} ${u}`);
    else { assert.ok(u >= p.min && u <= p.max, `${p0.key} ${u}`); if (p.format) assert.equal(typeof p.format(u), 'string'); }
    if (!p.readOnly) { const c = d.slice(); p0.set(c, u); assert.ok(same(c, d), `${p0.key} changed`); }
  }
  return n;
}
/** A favorites file of our own favorites, laid out as the unit's. */
function favFile(names) {
  const item = names.map((name, i) => {
    const d = M.initData('perf'); P.setName(d, name); const u = M.unpack(d);
    return PB.create('GsxFavoriteList.Item.Gx', { info: PB.create('ObjectInfo', { name, collection_name: 'GSX Favorites', index_in_collection: i }), performance: PB.decode(Uint8Array.from(u.msg), 'Performance.Gx') });
  });
  const list = PB.encode(PB.create('GsxFavoriteList.Gx', { product_type: 'Grandstage X', item }));
  const header = PB.encode(PB.create('FileInfo', { korg_file_version: 1, payload_info: [PB.create('PayloadInfo', { type: 'GsxFavoriteList', num_items: 1 })] }));
  return createFiles({ types: [] }).writeBlocks(header, [list]);
}

test('Grandstage X: the starting sounds and every engine, shown and set back', () => {
  assert.ok(walk(PERF, PERF.init()) > 150);
  for (const [i, e] of ENGINES.entries()) {
    const d = PROG.init();
    par(PROG, 'p1.engine').set(d, i + 1);
    assert.equal(engineOf(M.listAt(M.model(d), ['patch'])[0])[0], e[0]);
    assert.ok(walk(PROG, d) > 25, e[1]);
  }
});

test('Grandstage X: every effect type in a slot of its own settings', () => {
  let n = 0;
  for (const [u] of P._test.FX_OPTIONS) {
    const d = PERF.init();
    par(PERF, 'rfx.type').set(d, u);
    assert.equal(par(PERF, 'rfx.type').get(d), u);
    const uuid = P._test.FX_UUID.get(u);
    const shown = PERF.params.filter((p) => p.key.startsWith('rfx.') && p.key !== 'rfx.type' && !seen(p, d).hidden);
    assert.equal(shown.length, u ? FX_ROWS[EFFECTS[uuid][1]].length : 0, EFFECTS[uuid]?.[0] || 'Off');
    for (const p of shown) { const v = seen(p, d); const x = p.get(d); assert.ok(v.options ? v.options.some((o) => o[0] === x) : x >= v.min && x <= v.max, `${EFFECTS[uuid][0]} ${v.label} ${x}`); n++; }
  }
  assert.ok(n > 1300);
});

test('Grandstage X: patches, filter type and routing, modulations', () => {
  const d = PROG.init();
  par(PROG, 'p2.engine').set(d, 1 + ENGINES.findIndex((e) => e[0] === 'HD1'));
  assert.equal(M.listAt(M.model(d), ['patch']).length, 2);
  const type = PROG.params.find((p) => p.key.startsWith('p2.HD1.filter.filter.0') && p.label.endsWith('Type') && !seen(p, d).hidden);
  for (const [u] of type.options) { type.set(d, u); assert.equal(type.get(d), u); }
  const cut = PROG.params.find((p) => p.key === 'p2.HD1.filter.filter.0.~.common.frequency_semitones');
  cut.set(d, cut.min + 20); type.set(d, type.options[0][0]);
  assert.equal(cut.get(d), cut.min + 20, 'another type keeps the frequency');
  const routing = PROG.params.find((p) => p.key.startsWith('p2.HD1.filter') && /Routing/.test(p.label));
  for (const [u] of routing.options) { routing.set(d, u); assert.equal(routing.get(d), u); }
  const before = Uint8Array.from(M.unpack(d).msg);
  const n = P.routingsOf(M.model(d), 1).length;
  const to = P.destinations(M.model(d), 1);
  assert.ok(to.length > 50);
  const at = to.findIndex((x) => /Filter A Frequency$/.test(x.text));
  assert.ok(P.addRouting(d, 1, at, SOURCES[5][0]));
  const now = P.routingsOf(M.model(d), 1);
  assert.equal(now.length, n + 1);
  const i = now.findIndex((x) => /Filter A Frequency$/.test(x.text));
  par(PROG, `m2.r.${i}.amt`).set(d, 12);
  assert.equal(par(PROG, `m2.r.${i}.amt`).get(d), 12);
  assert.equal(par(PROG, `m2.r.${i}.src`).get(d), SOURCES[5][0]);
  assert.ok(P.deleteRouting(d, 1, i));
  assert.ok(same(M.unpack(d).msg, before));
  par(PROG, 'p2.HD1.zones').set(d, 2);
  par(PROG, 'p2.HD1.z2.multisample_reference.uuid').set(d, 300);
  par(PROG, 'p2.HD1.z2.multisample_reference.uuid.bank').set(d, 5);
  assert.deepEqual([1, 2].map((z) => par(PROG, `p2.HD1.z${z}.multisample_reference.uuid`).get(d)), [1, 300]);
  assert.equal(par(PROG, 'p2.HD1.z2.multisample_reference.uuid.bank').get(d), 5);
  par(PROG, 'fx1.type').set(d, 0x34);
  assert.equal(M.listAt(M.model(d), ['effect_rack', 'effect']).length, 1);
  assert.ok(!seen(par(PROG, 'fx2.type'), d).hidden && seen(par(PROG, 'fx3.type'), d).hidden, 'the next free slot');
  walk(PROG, d);
  par(PROG, 'p2.engine').set(d, 0);
  assert.equal(M.listAt(M.model(d), ['patch']).length, 1);
});

test('Grandstage X: a favorites file, its favorites, one of them replaced; a program into a part', () => {
  const file = favFile(['One', 'Two', 'Three']);
  const got = def.readFile('GSX0001.FAV', file);
  assert.deepEqual(got.map((x) => x.name), ['One', 'Two', 'Three']);
  assert.equal(def.files[0].identify(file, 'GSX0001.FAV').notes, '3 favorites');
  assert.ok(same(F.replaceFavorite(file, 1, got[1].data), file), 'the same favorite: the same file');
  const prog = PROG.init(); P.setName(prog, 'My Piano');
  const perf = P.putProgram(got[1].data, 2, prog);
  assert.ok(same(M.unpack(P.programOf(perf, 2)).msg, M.unpack(prog).msg));
  P.setName(perf, 'Changed');
  const out = F.favoritesOf(F.replaceFavorite(file, 1, perf));
  assert.deepEqual(out.map((x) => x.name), ['One', 'Changed', 'Three']);
  for (const i of [0, 2]) assert.ok(same(M.unpack(out[i].data).msg, M.unpack(got[i].data).msg));
  assert.equal(def.readFile('x.fav', Uint8Array.of(1, 2, 3)), null);
});

test('Grandstage X: MIDI page and identity; nothing else is ever sent', () => {
  assert.equal(par(PROG, 'p1.SGX1.piano_type_uuid').get(PROG.init()), 1);
  assert.deepEqual(Array.from(par(MIDI, 'sw1').send(127, { channel: 2 })), [0xb2, 80, 127]);
  assert.deepEqual(Array.from(par(MIDI, 'pc').send(99, { channel: 0 })), [0xc0, 99]);
  assert.match(def.describeIdentity(def.simulate().receive([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]), /Grandstage X/);
  for (const o of [PERF, PROG]) assert.ok(!o.transfer && !o.slots && !o.request && o.params.every((p) => !p.send), o.key);
});

const FACTORY = new URL('../re/korg/grandstagex/root/Korg/FileSystem/Internal/Gsx/Factory.FAV', import.meta.url);
test('Grandstage X: the factory favorites', { skip: !fs.existsSync(FACTORY) && 'no factory file here' }, () => {
  const file = new Uint8Array(fs.readFileSync(FACTORY));
  const l = F.favoritesOf(file);
  assert.equal(l.length, 100);
  assert.ok(same(F.replaceFavorite(file, 41, l[41].data), file));
  let n = 0;
  for (let i = 0; i < 100; i += 25) { n += walk(PERF, l[i].data); for (let t = 0; t < 5; t++) n += walk(PROG, P.programOf(l[i].data, t)); }
  assert.ok(n > 15000);
});
