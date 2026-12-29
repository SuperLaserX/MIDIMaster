// The OB-Mx editor against the unit's own programs (2.00 and 1.04, and the voice program) in an emulator: what the editor sends must be
// what the memory holds then, what the unit sends must be read, and every value must have the text of the display.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const at = (p) => new URL(`../${p}`, import.meta.url), FILES = ['re/obmx/m200.bin', 're/obmx/m104.bin', 're/obmx/v.bin', 'tools/oberheim/obmx-boot.mjs'];
const skip = FILES.every((f) => existsSync(at(f))) ? false : 'the programs of the unit are not here';
const [{ start, voice }, D, { default: def, _test: E }, M] = skip ? [{}, {}, { _test: {} }, {}] : await Promise.all([import(at(FILES[3])), import('../js/devices/defs/oberheim-obmx-data.js'), import('../js/devices/defs/oberheim-obmx.js'), import('../js/core/model/memmap.js')]);
const ctx = { channel: 0, data: {}, names: {} }, units = {}, unit = (img) => { const u = (units[img] ??= (() => { const m = start(img); return { m, s: m.save() }; })()); u.m.load(u.s); return u.m; };
const VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 15, 20, 33, 47, 50, 61, 63, 64, 65, 66, 73, 77, 88, 95, 100, 109, 113, 119, 124, 126, 127];
/** Both texts without units and points: the unit draws "1.", ".", "+" and "-" as characters of its own. */
const plain = (t) => { const s = t.replace(/[\ue000-\ue007]/g, (c) => ['', '+', '-', '1', '', '1', '', ''][c.charCodeAt(0) & 7]).replace(/Hz.*$|dB|db|s\b/g, '').replace(/[^0-9A-Za-z+\-#]/g, ''); return /^[+-]?0+$/.test(s) ? '0' : s; };
/** What a run of values changes on the display: one text for each value. */
function shown(m, page, write, values, prepare = () => {}) {
  const s = m.save(), rows = values.map((v) => { m.load(s); write(v); prepare(); m.press(page, 90); m.ms(90); return m.text(); }); m.load(s);
  let lo = 80, hi = -1; for (let c = 0; c < 80; c++) if (rows.some((r) => r[c] !== rows[0][c])) { lo = Math.min(lo, c); hi = c; } return rows.map((r) => r.slice(lo, hi + 1).trim());
}
/** An instrument without the bytes that are no setting: two after the name, two that nothing uses. */
const used = (d) => { const x = Uint8Array.from(d); x[0x18] = 0; x[0x19] = 0; x[0x77] = 0; x[0xa7] = 0; return x; };
const plainName = (d) => { const x = Uint8Array.from(d); x[0x18] = 0; x[0x19] = 0; return x; };
const PAGE = { 'VCO 1': 0, 'VCO 2': 1, 'LFO 1': 2, 'LFO 2': 3, 'LFO 3': 4, 'MM filter': 17, 'OB filter': 22, Mix: 37, 'Envelope 1': 42, 'Envelope 2': 43, 'Envelope 3': 44, 'Envelope 4': 45, 'Patch 1': 25 };

for (const img of ['m200', 'm104']) test(`${img}: every value of an instrument has the text of the display`, { skip }, () => {
  const m = unit(img); m.poke(0, 0); m.poke(1, 0); m.instrument(0).set(D.initInstrument('Test')); m.reload(); let checks = 0;
  for (const p of D.INSTRUMENT_PARAMS) {
    if (!(p.group in PAGE) || (p.bits && !p.options.some(([, t]) => t === 'None'))) continue; // (switches are lamps)
    const values = p.options ? p.options.map(([v]) => v) : img === 'm200' && !/VCO 2|OB|LFO [23]|lope [234]/.test(p.group) ? VALUES : [0, 3, 50, 64, 99, 127], texts = shown(m, PAGE[p.group], (v) => { m.instrument(0)[p.offset] = v; }, values, m.reload);
    if (p.label === 'Shape') { assert.equal(new Set(texts).size, 4); assert.equal(texts[3], 'Random'); continue; }
    values.forEach((v, i) => {
      if (p.key.endsWith('dst')) { const [mod, name] = [texts[i].slice(0, 6).trim(), texts[i].slice(13).trim()]; assert.equal([mod, name].join(' ').trim(), D.DESTINATIONS[v]); } else if (p.label === 'Pan') assert.equal(plain(texts[i].slice(0, 3)), plain(M.formatParam(p, v)), `${p.group} ${p.label} ${v}`);
      else if (p.label === 'Pulse width modulation') assert.equal(plain(texts[i].replace('>Pw', '')) || '0', plain(M.formatParam(p, v)), `${p.key} ${v}`);
      else assert.equal(plain(texts[i]), plain(M.formatParam(p, v)), `${p.group} ${p.label} ${v}: "${texts[i]}"`);
      checks++;
    });
  }
  assert.ok(checks > (img === 'm200' ? 1000 : 500), `${checks}`);
});

for (const img of ['m200', 'm104']) test(`${img}: every value of a part and of the global settings has the text of the display`, { skip }, () => {
  const m = unit(img); m.poke(0, 1); m.poke(5, 0); const d = D.initMulti('Test'); d[0x1a] = 1; m.multi(0).set(d); m.reload();
  const write = (p) => (v) => M.writeParam(m.multi(0), p, v); let checks = 0;
  for (const p of D.MULTI_PARAMS.filter((q) => q.section === 'part0' && !['On', 'Instrument'].includes(q.label))) {
    const values = p.options ? p.options.map(([v]) => v) : VALUES.filter((v) => { const r = M.paramRange(p); return v >= r.min && v <= r.max; }), texts = shown(m, 20, write(p), values, m.reload);
    values.forEach((v, i) => { const want = p.options ? p.options.find(([x]) => x === v)[1] : M.formatParam(p, v); assert.equal(plain(texts[i]), plain(/key/.test(p.label) ? `${v}` : p.label === 'Tuning table' ? `${v + 1}` : want), `${p.label} ${v}: "${texts[i]}"`); checks++; });
  }
  m.poke(0, 1); write(D.MULTI_PARAMS.find((p) => p.key === 'user'))(1); m.reload();
  const texts = shown(m, 24, (v) => M.writeParam(m.multi(0), D.MULTI_PARAMS.find((p) => p.key === 'v0'), v), [255, 0, 1, 2, 3, 4, 5], m.reload); assert.deepEqual(texts, ['', '1', '2', '3', '4', '5', '6']);
  for (const [i, page] of [[6, 27], [8, 27], [9, 27], [10, 27], [11, 27], [12, 27], [13, 27], [14, 28], [15, 28], [16, 28]]) {
    const p = D.GLOBAL_PARAMS.find((q) => q.offset === i), { min, max } = M.paramRange(p), values = p.options ? p.options.map(([v]) => v) : [...new Set([min, min + 1, Math.round((min + max) / 2), max - 1, max])], list = shown(m, page, (v) => m.send([D.wrap(D.globalBlock(i, v))], 2500), values);
    values.forEach((v, k) => { const want = plain(p.options ? p.options.find(([x]) => x === v)[1] : i === 9 || i === 10 || i === 11 || i === 12 ? `${v}` : M.formatParam(p, v)), got = plain(list[k]); assert.ok(got === want || (i === 8 && (list[k] === 'n') === !!v) || (i === 15 && want.endsWith(got)), `${p.label} ${v}: "${list[k]}"`); checks++; });
  }
  assert.ok(checks > 170, `${checks}`);
});

for (const img of ['m200', 'm104']) test(`${img}: what the editor sends is what the memory holds, and nothing else changes`, { skip }, () => {
  const m = unit(img), rnd = ((s) => (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 16) % n; })(5); m.poke(0, 0); m.poke(1, 0); m.reload();
  const any = (params, d) => { for (const p of params) { const { min, max } = M.paramRange(p), o = p.options; M.writeParam(d, p, o ? o[rnd(o.length)][0] : min + rnd(max - min + 1)); } return d; };
  const before = m.ram2.slice(), A = any(D.INSTRUMENT_PARAMS, D.initInstrument('Random A')), B = any(D.MULTI_PARAMS, D.initMulti('Random B')), T = any(D.TUNING_PARAMS, D.equalTuning('Random T')); M.writeParam(B, D.MULTI_PARAMS.find((p) => p.key === 'user'), 1);
  E.work.instrument = 0; m.send(E.instrument.sendAll.build(A, ctx), 1500); assert.deepEqual(used(m.instrument(0)), A); assert.equal(m.global(1), 0); assert.match(m.text(), /Instrument:1 +Random A/);
  E.work.instrument = 6; m.send(E.instrument.sendAll.build(A, ctx), 7000); assert.deepEqual(used(m.instrument(6)), A); assert.equal(m.global(1), 6); assert.match(m.text(), /Instrument:7 +Random A/);
  m.send(E.multi.slots.store('user', 4, ctx, B), 3000); const now = m.multi(4).slice(); assert.deepEqual(now.subarray(0, 99), B.subarray(0, 99)); assert.equal(m.global(0), 1); assert.equal(m.global(5), 4); assert.match(m.text(), /:5 +Random B/);
  E.work.tuning = 8; m.send(E.tuning.sendAll.build(T), 3000); assert.deepEqual(m.tuning(8).slice(), T);
  m.send(E.instrument.slots.recall('rom', 9, ctx), 3000); assert.deepEqual([m.global(0), m.global(1)], [0, 137]);
  const changed = []; for (let i = 0x50; i < 0x9000; i++) if (m.ram2[i] !== before[i]) changed.push(i);
  const inside = (i) => [[0x3250, 168], [0x3250 + 6 * 168, 168], [0x50 + 400, 100], [0x8650 + 8 * 282, 282]].some(([a, n]) => i >= a && i < a + n); assert.ok(changed.length > 400 && changed.every(inside), changed.filter((i) => !inside(i)).slice(0, 5).join());
  // global settings: all at once, SysEx stays on
  const g = Uint8Array.from([0, 5, 7, 1, 12, 9, 3, 0, 1, 11, 22, 33, 44, 5, 6, 50, 70]); m.send(E.settings.sendAll.build(g), 3000); g[7] = 1; assert.deepEqual(Uint8Array.from({ length: 17 }, (_, i) => m.global(i)), g);
  // messages of other units
  const s = m.ram2.slice(); for (const [k, v] of [[1, 0x41], [2, 2], [2, 6], [3, 7]]) { const b = D.wrap(D.globalBlock(9, 99)); b[k] = v; m.send([b], 1500); } assert.deepEqual(m.ram2.slice(), s);
});

test('live editing: each change arrives, and the last one stays, at the pace of the editor', { skip }, async () => {
  const m = unit('m200'); m.poke(0, 0); m.poke(1, 0); m.reload(); const d = D.initInstrument('Live'); E.work.instrument = 0; const sent = [], g = { connected: true, transport: {}, ctx, setSlotName() {} };
  const api = { g, ctx, data: d, confirm: async () => true, send: (l) => sent.push(...l) };
  const cut = E.instrument.params.find((p) => p.key === 'p23'), amt = E.instrument.params.find((p) => p.key === 'm0amt'); assert.equal(E.instrument.notLive, true); assert.equal(E.instrument.sendParam(cut, 5, d, ctx), null);
  await E.instrument.actions[0].run(api); assert.equal(E.instrument.notLive, false); m.send(sent, 1500); assert.equal(D.nameOf(m.instrument(0)), 'Live');
  for (let v = 1; v < 40; v++) { M.writeParam(d, cut, v); const out = E.instrument.sendParam(cut, v, d, ctx); m.voiceOut = []; m.send(out, def.gapAfter(out[0])); assert.equal(m.instrument(0)[cut.offset], v); assert.ok(m.voiceOut.length > 50, 'the voices follow'); }
  M.writeParam(d, amt, 99); m.send(E.instrument.sendParam(amt, 99, d, ctx)); assert.equal(m.instrument(0)[amt.offset], 99);
  m.send(E.instrument.nameField.send(D.putName(d, 'New name')), 3000); assert.match(m.text(), /New name/); assert.deepEqual(used(m.instrument(0)), d);
  g.transport = {}; assert.equal(E.instrument.notLive, true); E.live.instrument = null;
});

for (const img of ['m200', 'm104']) test(`${img}: what the unit sends from its Send page is read, and goes back as it was`, { skip }, () => {
  const m = unit(img), SEND = img === 'm200' ? { multi: 0, inst: 5, tune: 10, glob: 12, all: 13 } : { multi: 0, inst: 3, tune: 8, glob: 10, all: 11 }, a = img === 'm200' ? 0xd69e : 0xd68e;
  const dump = (what) => { m.poke(17, what); for (const i of [18, 19, 20]) m.poke(i, 0); m.press(27, 90); m.ms(200); m.ram1[a - 0xc000] = what; m.midiOut = []; m.press(39, 90); let last = -1; while (m.midiOut.length !== last) { last = m.midiOut.length; m.ms(500); } const o = Uint8Array.from(m.midiOut); m.ms(3000); return o; };
  assert.deepEqual(D.collect([dump(SEND.inst)]).instrument.get(0), used(m.instrument(0))); const glob = D.globalsOf(D.collect([dump(SEND.glob)]).globals); assert.deepEqual(glob, Uint8Array.from({ length: 17 }, (_, i) => m.global(i)));
  const all = dump(SEND.all), items = def.libraryItems([all]); assert.equal(all.length, 42984); assert.equal(items.length, 128 + 128 + 9 + 1); assert.ok(def.recognise(all));
  for (let n = 0; n < 128; n++) { assert.deepEqual(items[n].data, used(m.instrument(n))); assert.deepEqual(items[128 + n].data, plainName(m.multi(n))); } for (let n = 0; n < 9; n++) assert.deepEqual(items[256 + n].data, plainName(m.tuning(n)));
  const was = m.ram2.slice(0x50, 0x9040); for (let n = 0; n < 128; n++) { m.instrument(n).fill(1); m.multi(n).fill(1); } for (let n = 0; n < 9; n++) m.tuning(n).fill(1);
  m.send([all], 5000); assert.equal(m.overrun, 0); for (let n = 0; n < 128; n++) { assert.deepEqual(used(m.instrument(n)), used(was.slice(0x3200 + 168 * n, 0x3200 + 168 * n + 168))); assert.deepEqual(plainName(m.multi(n)), plainName(was.slice(100 * n, 100 * n + 100))); } for (let n = 0; n < 9; n++) assert.deepEqual(plainName(m.tuning(n)), plainName(was.slice(0x8600 + 282 * n, 0x8600 + 282 * n + 282)));
});

test('the voice program: waves, key track, and envelope 4 for the level', { skip }, () => {
  const none = voice({ 5: 0, 15: 0 }).out[0xff00]; const seen = [1, 2, 4, 8].map((b) => none ^ voice({ 5: b, 15: 0 }).out[0xff00]); assert.equal(new Set(seen).size, 4); assert.ok(seen.every((x) => x));
  for (const [set, word] of [[0x1b, 0x816a], [0x23, 0x8172]]) assert.deepEqual([0, 1, 2, 3].map((v) => { const at = (note) => voice({ [set]: v, 0x17: 40, 0x1f: 40, 0x19: 64, 0x1a: 64, 0x21: 64, 0x22: 64 }, note).word(word); return Math.round((3 * (at(72) - at(48))) / 768); }), [0, 1, 2, 3]);
  const base = { 0x5c: 100 }; for (const e of [0x33, 0x3c, 0x45, 0x4e]) [0, 0, 0, 40, 0, 100, 127, 0, 0].forEach((v, i) => { base[e + i] = v; });
  const level = (more) => voice({ ...base, ...more }, 60, 700).word(0x817a), l = level({}); assert.notEqual(level({ 0x5c: 30 }), l); assert.notEqual(level({ 0x53: 30 }), l); for (const e of [0x38, 0x41, 0x4a]) assert.equal(level({ [e]: 30 }), l);
});
