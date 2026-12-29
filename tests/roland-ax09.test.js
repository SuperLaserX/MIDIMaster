// Roland AX-09: the tones and controls it is sent, its backup file, favorites and settings in it. Against its own OS: roland-ax09-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, toTone } from '../js/devices/defs/roland-ax09.js';
import { FAVORITE, SYSTEM } from '../js/devices/defs/roland-ax09-data.js';
import * as F from '../js/devices/defs/roland-ax09-file.js';
import { readParam, writeParam, writeShown, formatParam } from '../js/core/model/memmap.js';

const [tone, favs, setup] = def.objects, upTo = (n) => Array.from({ length: n }, (_, i) => i), key = (l, k) => l.find((p) => p.key === k);
/** The app around the pages: what they set, send and save. */
function app(extra = {}) {
  const sent = [], said = [], files = [], g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; } };
  const api = { g, ctx: { channel: 2 }, data: T.initTone(), setData(d) { api.data = d; }, send: async (m) => sent.push(m), toast: (t) => said.push(t), download: (d, n) => files.push([n, d]), form: async (_t, [f]) => ({ [f.key]: extra.pick ?? f.value }), ...extra };
  return { g, api, sent, said, files };
}

test('tones: bank select 87 and the program, on the channel; the numbers the unit shows', () => {
  const p = key(T.TONE, 'tone'), at = (n) => { const d = T.initTone(); writeParam(d, p, n); return tone.sendParam(p, n, d, { channel: 2 }); };
  assert.deepEqual(at(0), [[0xb2, 0, 87], [0xb2, 32, 0], [0xc2, 0]]); assert.deepEqual(at(143), [[0xb2, 0, 87], [0xb2, 32, 1], [0xc2, 15]]); assert.deepEqual(at(149), [[0xb2, 0, 87], [0xb2, 32, 64], [0xc2, 5]]);
  assert.equal(p.options.length, 150); assert.deepEqual([0, 23, 24, 143, 144, 149].map(F.toneName), ['Synth/Pad 1: Saw Lead', 'Synth/Pad 24: Voyager', 'Piano/Keyboard 1: Grand Piano', 'Guitar/Bass 24: Percussion', 'Special 1: Synth 1 (Synth Lead)', 'Special 6: Jazz Scat']);
  assert.equal(new Set(p.options.map((o) => o[1])).size, 150); assert.ok(p.options.every((o) => !/undefined/.test(o[1])));
  for (const n of upTo(F.TONES)) assert.equal(F.toneOf(...F.bankOf(n)), n);
  for (const x of [[0, 0, 5], [87, 1, 16], [87, 1, 22], [87, 64, 6], [127, 127, 127]]) assert.deepEqual(F.bankOf(F.toneOf(...x)), x); assert.equal(F.elseName(F.toneOf(87, 64, 6)), 'Other: bank 87 / 64, program 7');
});

test('controls: each its control change; "Send all" is the tone and all of them, and the simulator holds what was sent', () => {
  const sim = T.simulate({ channel: 2 }), d = T.initTone(), ctx = { channel: 2 }; writeParam(d, key(T.TONE, 'tone'), 130);
  T.CCS.forEach(([k, , , cc], i) => { const p = key(T.TONE, k); writeParam(d, p, p.options ? 127 : p.min + 5 + i); assert.deepEqual(tone.sendParam(p, readParam(d, p), d, ctx), [0xb2, cc, d[p.offset]]); });
  for (const m of tone.sendAll.build(d, ctx)) assert.equal(sim.handle(m), null, 'it answers nothing');
  assert.equal(sim.state.tone, 130); for (const [k, , , cc] of T.CCS) assert.equal(sim.state.cc[cc], d[key(T.TONE, k).offset]);
  assert.equal(new Set(T.CCS.map((x) => x[3])).size, T.CCS.length); assert.equal(formatParam(key(T.TONE, 'cutoff'), 5), '+5');
  sim.handle([0xb0, 7, 1]); assert.notEqual(sim.state.cc[7], 1, 'another channel');
});

/** The bits of the records that a page changes. */
function bits(params, size) {
  const seen = new Set();
  for (const p of params) for (const fill of [0, 255]) {
    const d = new Uint8Array(size).fill(fill), e = Uint8Array.from(d);
    if (/tone$/.test(p.key)) { for (const x of [[0, 0, 0], [127, 127, 127]]) p.set(e, F.toneOf(...x)), e.forEach((v, i) => { for (let b = 0; b < 8; b++) if ((v ^ d[i]) & (128 >> b)) seen.add(8 * i + b); }); continue; }
    for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max, 0, Math.floor(p.max / 2)]) { if (v < p.min || v > p.max) continue; writeParam(e, p, v); assert.equal(readParam(e, p), v, p.key); e.forEach((y, i) => { for (let b = 0; b < 8; b++) if ((y ^ d[i]) & (128 >> b)) seen.add(8 * i + b); }); }
  }
  return seen;
}
test('every value of the OS\'s table has one control that changes its own bits and no other', () => {
  const place = (rows, base = 0) => rows.flatMap(([, at, start, n]) => upTo(n).map((i) => 8 * (base + at) + start + i)), list = (s) => [...s].sort((a, b) => a - b);
  assert.equal(T.SETTINGS.length, SYSTEM.length); assert.equal(new Set(T.SETTINGS.map((p) => p.key)).size, SYSTEM.length);
  const s = bits(T.SETTINGS, F.SYS), all = place(SYSTEM); for (const b of s) assert.ok(all.includes(b), `bit ${b}`);
  for (const p of T.SETTINGS) assert.ok(bits([p], F.SYS).size, p.label);
  const f = bits(T.FAVS, F.FAV * F.FAVORITES); assert.deepEqual(list(f), list(new Set(upTo(12).flatMap((i) => place(FAVORITE, F.FAV * i)))));
});

test('the backup: opened as one, saved with both pages, everything unknown as it was; other files are refused', async () => {
  const x = T.demoFile(); assert.ok(F.isFile(x)); assert.equal(x.length, 476); x[100] = 0x55; x[F.FAV_AT + 20] = 0x77; // places the table does not name
  for (const bad of [x.slice(0, 475), Uint8Array.from([0, ...x.slice(1)].map((v, i) => (i === 3 ? 0 : v))), Uint8Array.from(x).fill(0, 16, 24), new Uint8Array(476)]) { assert.equal(F.isFile(bad), false); assert.throws(() => T.openBytes(app().g, bad), /not a backup/); assert.equal(def.files[0].identify(bad), null); }
  const { g, api, said, files } = app(); assert.equal(T.saveFile(api), null, 'no backup open'); assert.match(said[0], /Open a backup/);
  await T.openFile({ ...api, pickFiles: async () => [{ arrayBuffer: async () => x.buffer }] }); assert.deepEqual(Object.keys(g.objectData), ['favorites', 'setup']);
  assert.deepEqual(T.saveFile(api), x, 'unchanged'); assert.deepEqual(files[0], ['AX09.SVD', x]);
  writeShown(g.objectData.favorites, key(T.FAVS, 'f11.tone'), 143, {}); writeShown(g.objectData.favorites, key(T.FAVS, 'f11.cutoff'), -20, {}); writeShown(g.objectData.setup, T.SETTINGS.find((p) => p.label === 'Master tune'), -1000, {});
  const d = T.saveFile(api), diff = upTo(476).filter((i) => d[i] !== x[i]); assert.ok(diff.length && diff.every((i) => i < 66 || (i >= F.FAV_AT + 11 * 24 && i < F.FAV_AT + 11 * 24 + 9)), diff.join());
  assert.equal(def.files[0].identify(d).name, 'AX-09 backup'); assert.equal(F.favoriteTone(F.favoritesOf(d), 11), 143);
});

test('a favorite plays with its values, and the tone page goes into a favorite', async () => {
  const { g, api, sent, said } = app({ pick: '4' }); T.openBytes(g, T.demoFile());
  await T.fromFavorite(api); assert.equal(api.data[0], 52); assert.deepEqual(sent.slice(0, 3), [[0xb2, 0, 87], [0xb2, 32, 0], [0xc2, 52]]); assert.equal(sent.length, 3 + T.CCS.length);
  const p = (k) => key(T.TONE, k); writeParam(api.data, p('tone'), 135); writeParam(api.data, p('porta'), 127); writeParam(api.data, p('release'), 30); writeParam(api.data, p('level'), 77);
  await T.toFavorite(api); const f = g.objectData.favorites; assert.equal(F.favoriteTone(f, 4), 135); assert.deepEqual(['porta', 'release', 'level'].map((k) => readParam(f, key(T.FAVS, `f4.${k}`))), [1, 30, 77]); assert.match(said.at(-1), /Favorite 5/);
  assert.deepEqual(toTone(f, 4, api.data), api.data); assert.equal(F.favoriteTone(f, 3), 39, 'the others stay');
  // a tone that is in no list of the unit stays as it is and has its own line
  F.setFavoriteTone(f, 4, F.toneOf(87, 64, 3)); assert.equal(key(T.FAVS, 'f4.tone').dynamic(f).options.at(-1)[1], 'Special 4: Violin');
  F.setFavoriteTone(f, 4, F.toneOf(87, 64, 9)); assert.equal(key(T.FAVS, 'f4.tone').dynamic(f).options.at(-1)[1], 'Other: bank 87 / 64, program 10'); await T.fromFavorite(api); assert.match(said.at(-1), /not in the list/);
  // the manual: only regular tones can be favorites
  const was = Uint8Array.from(f); writeParam(api.data, p('tone'), 147); await T.toFavorite(api); assert.match(said.at(-1), /special tone/); assert.deepEqual(g.objectData.favorites, was);
});

test('definition: no SysEx, no request, no memory over MIDI', () => {
  assert.equal(def.objects.some((o) => o.request || o.slots || o.fromSyx), false); assert.ok(favs.notLive && setup.notLive); assert.equal(tone.sendAll.memory, false);
  assert.deepEqual(T.link({ output: 'AX-09' }).can.includes('sysex'), false); for (const p of [...T.TONE, ...T.FAVS, ...T.SETTINGS]) if (p.options) assert.ok(p.options.every(([, t]) => String(t).trim()), p.key);
});
