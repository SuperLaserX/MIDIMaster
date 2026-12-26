// The GR-20 editor against the unit's own OS 2.00, run in an emulator (tools/roland/gr/gr20.mjs). Skipped without the tool or the unpacked update.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/devices/defs/roland-gr20-params.js';
import def, { _test } from '../js/devices/defs/roland-gr20.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { wrongHeaders } from './helpers/roland-header.js';

const tool = await import('../tools/roland/gr/gr20.mjs').catch(() => null), image = tool?.loadImage?.() ?? null, skip = !image && 'no firmware';
const upTo = (n) => Array.from({ length: n }, (_, i) => i), [patch, link, system] = def.objects, ctx = { channel: 0, data: {} };
const dice = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const any = (obj, roll) => { const d = obj.init(); for (const p0 of obj.params) { const p = { ...p0, ...(p0.dynamic?.(d, ctx) ?? {}) }; writeParam(d, p0, p.options ? p.options[roll(p.options.length)][0] : p.min + roll(p.max - p.min + 1)); } return d; };
const send = (u, msgs) => msgs.forEach((m) => u.midi(m));

test('a unit that nobody changed starts as our Init pages, and answers only on Ld', { skip }, () => {
  const u = new tool.Gr20(image), f = u.flash(); assert.deepEqual(f.system, P.initSystem()); for (const b of upTo(P.LINK_BANKS)) assert.deepEqual(f.link.slice(256 * b, 256 * b + 256), P.plainLink(b), `bank ${b}`);
  assert.equal(u.midi(P.rq1(0, 16)).length, 0); assert.ok(def.identity(u.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0])); u.bulkLoad(); assert.deepEqual(u.midi(P.rq1(0, 16)), P.systemMessages(f.system));
});

test('whole memory: our messages, [WRITE], the reads of the editor, its own dump', { skip, timeout: 170000 }, () => {
  const u = new tool.Gr20(image).bulkLoad(), roll = dice(5), patches = upTo(P.USERS).map(() => any(patch, roll)), sys = any(system, roll), links = upTo(P.LINK_BANKS).map(() => any(link, roll));
  const all = def.tidySend([...P.systemMessages(sys), ...links.flatMap((d, b) => P.linkMessages(d, b)), ...patches.flatMap((d, i) => P.patchMessages(d, i))], ctx), was = u.flash();
  send(u, all); assert.deepEqual(u.flash(), was, 'nothing is kept before [WRITE]'); u.pressWrite(); const f = u.flash(); assert.deepEqual(f.system, sys); assert.deepEqual(f.patches, patches); assert.deepEqual([...f.link], links.flatMap((d) => [...d]));
  assert.deepEqual(def.fullDump.flatMap((s) => u.midi(s.bytes())), all); u.pressExit(); u.leave(); assert.deepEqual(u.dump(), all);
});

test('[EXIT] without [WRITE] keeps the old memory', { skip }, () => {
  const u = new tool.Gr20(image).bulkLoad(), was = u.flash(); send(u, patch.sendAll.build(any(patch, dice(9)), ctx)); u.pressExit(); u.leave(); assert.deepEqual(u.flash(), was); assert.equal(u.stores, 0);
});

test('every value of every patch and system setting is kept', { skip, timeout: 170000 }, () => {
  const u = new tool.Gr20(image).bulkLoad();
  for (const [obj, build, at] of [[patch, (d) => P.patchMessages(d, 3), 16 + 2816 + 48], [system, P.systemMessages, 0]]) for (const p of obj.params) for (const v of p.options ? p.options.map(([x]) => x) : upTo(p.max - p.min + 1).map((x) => x + p.min)) {
    const d = obj.init(); writeParam(d, p, v); send(u, build(d)); assert.deepEqual(u.buffer().slice(at, at + 16), d, `${p.key} ${v}`);
  }
});

test('one step past a range is refused by the unit: the ranges are its own', { skip }, () => {
  const u = new tool.Gr20(image).bulkLoad(), put = (at, base, i, v) => { u.midi(P.dt1(at, base)); const d = Uint8Array.from(base); d[i] = v; u.midi(P.dt1(at, d)); };
  for (const [at, base, off, ends] of [[P.patchAt(0), P.initPatch(), 16 + 2816, { 2: 99, 3: 99, 4: 99, 5: 99, 6: 99, 7: 99, 8: 99, 9: 4, 10: 5, 11: 8, 12: 3, 13: 19 }], [0, P.initSystem(), 0, { 0: 8, 5: 8, 6: 1, 7: 1, 8: 10, 9: 1, 12: 1 }]]) for (const [i, top] of Object.entries(ends)) { put(at, base, Number(i), top); assert.equal(u.buffer()[off + Number(i)], top); put(at, base, Number(i), top + 1); assert.equal(u.buffer()[off + Number(i)], base[i], `${off} byte ${i}`); }
});

test('Program Change selects what the page Patch link says, and the list of patches finds its way', { skip, timeout: 170000 }, () => {
  const own = { channel: 0, data: {} }, l = P.plainLink(0); for (const [program, n] of [[5, 0], [120, P.PRESETS + 5], [127, 468]]) writeParam(l, P.LINK_PARAMS[program], n); _test.target.link = 0;
  const u = new tool.Gr20(image).bulkLoad(); send(u, link.sendAll.build(l, own)); u.pressWrite(); u.pressExit(); u.leave();
  const plays = (b, i) => { const x = u.play(patch.slots.recall(b, i, own)).at(-1); return (x[2] << 7) | x[1]; };
  assert.equal(plays(0, 5), P.PRESETS + 5); assert.equal(plays(0, 98), 567); for (const b of upTo(10)) for (const i of [0, P.BANKS[b][1].length - 1]) assert.equal(plays(b + 1, i), P.STARTS[b] + i);
  for (const i of upTo(128)) assert.equal(u.linked(0, i), readParam(l, P.LINK_PARAMS[i]));
});

test('the display shows what the editor shows', { skip, timeout: 170000 }, () => {
  const u = new tool.Gr20(image), was = u.cpu.onCall; u.cpu.onCall = (to) => { if (to === 0x1bf224) { u.strings.push(String(u.cpu.r[6])); return true; } return was(to); };
  const code = (key, obj) => (v) => obj.params.find((p) => p.key === key).options[v][1].split(' ')[0];
  const pages = [[0x1bfbac, 'expression', patch], [0x1bfa40, 'glide', patch], [0x1bf8c8, 'hold', patch], [0x1bfd18, 'feel', patch], [0x1c0e08, 'output', system], [0x1c0c7c, 'switch', system], [0x1bf6fc, 'mode', system], [0x1c0970, 'channel', system]];
  for (const [page, key, obj] of pages) { const p = obj.params.find((x) => x.key === key); for (const [v] of p.options) { if (obj === patch) u.setPatchByte(p.offset, v); else u.setSystemByte(p.offset, v); const got = u.shown(page).map((s) => s.trim()); assert.ok(got.includes(code(key, obj)(v)), `${key} ${v}: ${got.join('|')}`); } }
});

test('whole messages with a wrong header: no answer, nothing changed', { skip }, () => {
  const u = new tool.Gr20(image).bulkLoad(), was = u.buffer().slice(), ask = P.rq1(0, 16), d = P.initSystem(); d[0] = 3; const write = P.systemMessages(d);
  for (const [what, x] of wrongHeaders(ask, [0, 0x72])) if (what !== 'a wrong checksum') assert.deepEqual(u.midi(x), [], `a request with ${what}`);
  for (let k = 0; k < 6; k++) { let what; for (const x of write) { const [name, bad] = wrongHeaders(x, [0, 0x72])[k]; what = name; u.midi(bad); } if (what !== 'a wrong checksum') assert.deepEqual(u.buffer().slice(), was, `a write with ${what}`); }
  assert.deepEqual(u.buffer().slice(0, 16), d, 'its OS does not look at the sum'); d[0] = 5; send(u, P.systemMessages(d)); assert.deepEqual(u.buffer().slice(0, 16), d);
});
