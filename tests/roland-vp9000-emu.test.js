// The VP-9000 editor against the unit's own OS 1.12, run in an emulator (tools/roland/vp9000/vp9000.mjs). Skipped when the tools or the image
// are not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { simulate } from '../js/devices/defs/roland-vp9000.js';
import * as D from '../js/devices/defs/roland-vp9000-data.js';
import * as F from '../js/devices/defs/roland-vp9000-wav.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { rq1, dt1 } from '../js/core/midi/roland.js';
import { headerCheck } from './helpers/roland-header-check.js';
import { mixed, encodedWav } from './helpers/roland-vp9000-files.js';

const TOOL = new URL('../tools/roland/vp9000/vp9000.mjs', import.meta.url), tool = fs.existsSync(TOOL) ? await import(TOOL.href) : null, skip = tool?.haveImage() ? false : 'no image of the OS';
const M = D.MODEL, ctx = { deviceId: 0x10, data: {} }, [perfO, sampleO, tplO, sysO] = def.objects, eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ');
let one = null; const unitOf = () => { if (!one) { one = new tool.VP9000(); one.defaults(tool.AREAS.map((a) => ({ ...a, count: Math.min(a.count, 140) }))); one.attach(); } return one; };
const send = (u, msgs) => { for (const m of msgs) u.send(Array.from(m)); }, ask = (u, addr, n) => { const [r] = u.send(rq1(M, 0x10, addr, n)); assert.ok(r, `no answer at ${addr}`); return Array.from(r.slice(10, -2)); };
const readPerf = (u) => { const d = new Uint8Array(D.PERF); d.set(ask(u, [0x10, 0, 0, 0], D.COMMON)); for (let i = 0; i < 6; i++) { d.set(ask(u, [0x11, 0, i << 4, 0], D.PART), D.partAt(i)); for (let k = 0; k < 12; k++) d.set(ask(u, [0x12, i, k, 0], D.KEY), D.keyAt(i, k)); } return d; };
const readSound = (u, n) => { const d = D.initSound(n); d.set(ask(u, D.sampleAddr(n), 0x7f), D.S); d.set(ask(u, D.waveAddr(n), 0x7f), D.W); return d; };
const same = (o, a, b, what) => { for (const p of o.params) if (!p.readOnly) assert.equal(readParam(a, p), readParam(b, p), `${what}: ${p.key}`); };
let seed = 5; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };

test('identity, and each block with its whole length', { skip }, () => {
  const u = unitOf(), id = u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]; assert.match(def.describeIdentity(id), /VP-9000/); assert.equal(ask(u, [0, 0, 0, 0], D.SYSTEM).length, D.SYSTEM); assert.equal(readPerf(u).length, D.PERF); assert.equal(ask(u, D.sampleAddr(130), 0x7f).length, D.SAMPLE); assert.equal(ask(u, D.waveAddr(130), 0x7f).length, D.WAVE); assert.equal(ask(u, [1, 15, 0, 0], 0x7f).length, D.TEMPLATE);
});

test('every parameter has the address, the limits and the start value of the OS\'s own table', { skip }, () => {
  const u = unitOf(), init = { system: D.initSystem(), template: D.initTemplate(), common: D.initPerf(), part: D.initPerf(), key: D.initPerf(), sample: D.initSound(), wave: D.initSound() }; let n = 0;
  const sets = { system: D.systemParams, template: D.templateParams, common: D.perfParams.filter((p) => p.offset < D.COMMON && !D.FXPARAM.test(p.key)), part: D.perfParams.filter((p) => p.section === 'part0' && p.offset >= D.COMMON), key: D.perfParams.filter((p) => p.part === 0 && p.mapKey === 0 && !p.derived), sample: D.sampleParams.filter((p) => p.section === 'sample' && p.key !== 'number'), wave: D.sampleParams.filter((p) => p.section === 'wave') };
  for (const a of tool.AREAS) {
    const table = new Map(); for (let i = a.from; i <= a.to; i++) { const q = u.param(i); if (q.size && !table.has(q.at)) table.set(q.at, q); }
    for (const p of sets[a.name]) { const q = table.get(p.at), v = p.options ? p.options.map(([x]) => x) : [p.min, p.max]; assert.ok(q, p.key); n++; if (!p.readOnly) assert.deepEqual([Math.min(...v), Math.max(...v)], [q.min - q.bias, q.max - q.bias], p.key); if (!(a.name === 'part' && ['p0_sample', 'p0_channel'].includes(p.key))) assert.equal(readParam(init[a.name], p), q.def - q.bias, `${p.key}: start value`); }
  } assert.equal(n, 253);
});

test('a whole performance, sent over any other: voice reserves and key ranges arrive too; the other pages', { skip }, () => {
  const u = unitOf(); for (let k = 0; k < 6; k++) { const d = mixed(perfO); send(u, perfO.sendAll.build(d, ctx)); same(perfO, readPerf(u), d, `performance ${k}`); }
  const s = mixed(sysO); send(u, sysO.sendAll.build(s, ctx)); same(sysO, Uint8Array.from(ask(u, [0, 0, 0, 0], D.SYSTEM)), s, 'system'); const t = tplO.nameField.set(mixed(tplO), 'Vox 1'); send(u, tplO.slots.store(0, 9, ctx, t)); eq(ask(u, [1, 9, 0, 0], D.TEMPLATE), t); send(u, sysO.sendAll.build(sysO.init(), ctx));
  for (const p of perfO.params.filter((x) => !x.readOnly && !D.FXPARAM.test(x.key) && !(x.part > 0) && !(x.mapKey > 0))) { const d = readPerf(u), v = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p, vals = v.options ? v.options.map(([x]) => x) : [v.min, v.max]; for (const x of [Math.min(...vals), Math.max(...vals)]) { writeParam(d, p, x); u.send(Array.from(p.send(x, ctx, d))); assert.equal(readParam(readPerf(u), p), x, `${p.key} ${x}`); } }
});

test('the settings of a sample: kept, and nothing else changes; names and facts are read only', { skip }, () => {
  const u = unitOf(); for (const n of [0, 5, 131]) { const before = readSound(u, n), others = [n + 1, n ? n - 1 : 2].map((k) => [k, readSound(u, k).join()]), want = before.slice(), r = mixed(sampleO); for (const p of D.WRITABLE) writeParam(want, p, readParam(r, p)); send(u, D.changes(n, before, want, 0x10).messages); eq(readSound(u, n), want, `sample ${n}`); for (const [k, was] of others) assert.equal(readSound(u, k).join(), was); }
  const was = readSound(u, 5); send(u, [dt1(M, 0x10, D.sampleAddr(5, 0x2c), [65, 66]), dt1(M, 0x10, D.waveAddr(5, 8), [1, 1])]); eq(readSound(u, 5), was);
});

test('demo mode answers as the OS does', { skip }, () => {
  const u = unitOf(), sim = simulate(), start = mixed(perfO); for (const m of D.writePerf(start, 0x10)) { u.send(Array.from(m)); sim.handle(Uint8Array.from(m)); } const spots = [...perfO.params, ...sysO.params, ...tplO.params].filter((p) => !p.readOnly && !D.FXPARAM.test(p.key));
  for (const m of [...sysO.sendAll.build(sysO.init(), ctx), ...tplO.slots.store(0, 2, ctx, tplO.init())]) { u.send(Array.from(m)); sim.handle(Uint8Array.from(m)); }
  for (let k = 0; k < 500; k++) {
    const p = spots[rnd(spots.length)], n = D.lenOf(p), a = sysO.params.includes(p) ? [0, 0, 0, p.at] : tplO.params.includes(p) ? [1, 2, 0, p.at] : p.mapKey !== undefined ? [0x12, p.part, p.mapKey, p.at] : p.part !== undefined && !/reserve/.test(p.key) ? [0x11, 0, p.part << 4, p.at] : [0x10, 0, 0, p.at], m = dt1(M, 0x10, a, D.range(n, () => rnd(p.nibbles ? 16 : 128))); u.send(Array.from(m)); sim.handle(Uint8Array.from(m)); const q = rq1(M, 0x10, a, n); assert.deepEqual(Array.from(sim.handle(Uint8Array.from(q))[0].slice(10, -2)), Array.from(u.send(q)[0].slice(10, -2)), `${p.key} ${Array.from(m)}`);
  }
});

test('texts: the lists of the editor are the lists in the OS', { skip }, () => {
  const rom = fs.readFileSync(new URL('../re/roland/samplers/img/vp9000.rom', import.meta.url)), at = (a) => a - 0xd00000, str = (a) => (a >= 0xd00000 && a < 0xe60000 ? rom.toString('latin1', at(a), rom.indexOf(0, at(a))) : null), tidy = (s) => String(s).replace(/\s|dB|sec|s$/g, ''), lists = (l) => l.map(tidy).join('|');
  const all = new Map(); for (let a = 0xd8e6ac; a < 0xd95000; a += 4) { const s = str(rom.readUInt32BE(at(a))); all.set(a, s === null || s.length > 40 ? null : tidy(s)); } const has = (l) => { const w = l.map(tidy); for (const a of all.keys()) if (all.get(a) === w[0] && w.every((x, i) => all.get(a + 4 * i) === x)) return true; return false; };
  const shown = (p) => (p.options ? p.options.map(([, t]) => t) : D.range(p.max - p.min + 1, (i) => p.format(p.min + i))), find = (k) => [...perfO.params, ...sampleO.params, ...tplO.params, ...sysO.params].find((p) => p.key === k);
  for (const k of ['p0_map', 'p0_output', 'p0_mapAssign', 'p0_hold1', 'mfxOut', 'grooveTemplate', 'grooveStart', 'knobs', 'C1out', 'beatType', 'clock', 'playback', 'trigger', 'keyAssign', 'curve', 'lfoWave', 'lfoOffset', 'lfoFadeMode', 'panMode', 'panKey', 'pitchKey', 'pitchRandom', 'fadeIn', 'fadeOut', 'portaMode', 'portaType', 'portaStart', 'type', 'input', 'metronome', 'fx', 'limRatio', 'digital', 'pvSound', 'pvTrigger', 'control']) assert.ok(has(shown(find(k))), `${k}: ${lists(shown(find(k))).slice(0, 60)}`);
  assert.ok(has(D.range(9, (n) => `C#${n - 1}`)) && has(D.range(9, (n) => `C${n - 1}`)));
});

test('WAV files: the unit loads what the editor makes, and the editor reads what the unit saves', { skip }, () => {
  const u = unitOf(), b = encodedWav(); assert.equal(u.load(3, b, true) | 0, 3); eq(readSound(u, 3).slice(D.S, D.S + 0x2c), F.settingsOf(b).slice(D.S, D.S + 0x2c)); eq(readSound(u, 3).slice(D.W), F.settingsOf(b).slice(D.W), 'tempo, pitch, loop, events');
  const saved = u.save(3); assert.equal(saved.result | 0, 3); assert.equal(saved.bytes.length, b.length); const v = F.parse(b).chunks.vpfl[0]; assert.ok([...saved.bytes].every((x, i) => x === b[i] || (i >= v + 0x20 && i < v + 0x28)), 'the same file, but for a size that the unit does not use');
  const d = mixed(sampleO), w = F.withSettings(b, d); assert.equal(u.load(4, w, true) | 0, 3); const got = readSound(u, 4), want = F.settingsOf(w, D.initSound(4)); eq(got.slice(D.S, D.S + 0x2c), d.slice(D.S, D.S + 0x2c)); eq(got.slice(D.W), want.slice(D.W)); for (const k of ['tempo', 'root', 'rootFine', 'beats', 'beatType']) { const p = sampleO.params.find((x) => x.key === k); assert.equal(readParam(got, p), readParam(d, p), k); }
});

test('a sound that is not encoded goes to the unit with its settings, and comes back the same', { skip }, async () => {
  const u = unitOf(), b = encodedWav(), n = await F.fromSound(F.plainWav(b), b); assert.equal(u.load(5, n.bytes, false) | 0, 3); eq(readSound(u, 5).slice(D.S, D.S + 0x2c), F.settingsOf(b).slice(D.S, D.S + 0x2c)); const s = u.save(5); assert.equal(s.result | 0, 3); eq(s.bytes, n.bytes);
  const w = F.withSettings(F.demoWav(new Int16Array(300).fill(7)), mixed(sampleO)); assert.equal(u.load(6, w, false) | 0, 3); eq(u.save(6).bytes, w);
});

test('the hidden transfer: which samples exist, and the parts of a file', { skip }, async () => {
  const u = unitOf(), b = encodedWav(); u.load(3, b, true); u.load(130, b, true); const client = { request: async (m, { collect }) => { const out = u.send(Array.from(m)); if (!out.length) throw new Error('No reply'); for (const r of out) collect({ raw: Uint8Array.from(r) }, Uint8Array.from(r)); } }, api = { ctx, g: { client } };
  assert.ok((await def._test.existing(api, 0)).has(3)); assert.ok(!(await def._test.existing(api, 0)).has(7)); assert.deepEqual([...(await def._test.existing(api, 1))].filter((x) => x === 2), [2]);
  const w = F.parse(b), part = (id) => { const [a, n] = w.chunks[id]; return b.slice(a - 8, a + n); }; for (const [t, id] of [[0, 'vpfl'], [1, 'vpsc'], [2, 'vmdl'], [3, 'vpno'], [5, 'LIST'], [6, 'rdmd']]) eq((await def._test.filePart(api, 3, t)).slice(0, part(id).length), part(id), id);
});

test('a performance file holds the memory of the unit', { skip }, () => {
  const u = unitOf(); send(u, perfO.sendAll.build(mixed(perfO), ctx)); const file = new Uint8Array(F.PFMSIZE).fill(32); file.set(u.bytes(u.where(0x10000000), F.PFM)); const d = F.readPfm(file); eq(d.slice(0, D.partAt(0) + 0x62), readPerf(u).slice(0, D.partAt(0) + 0x62)); same(perfO, d, readPerf(u), 'file'); eq(F.writePfm(file, d), file);
});

test('a whole message with a wrong header or sum changes nothing and gets no answer', { skip }, async () => { const u = unitOf(); await headerCheck({ model: M, obj: perfO, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'] /* this receiver does not look at the sum */, send: (m) => u.send(Array.from(m)) }); });
