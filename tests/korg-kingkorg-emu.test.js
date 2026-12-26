// Korg KingKORG: the editor's messages, values and texts against the unit's own OS 1.13 (tools/korg/kingkorg/machine.py).
// Skips without the update file, the emulator or its Python module (all stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-kingkorg.js';
import { M } from '../js/devices/defs/korg-king-codec.js';
import { readParam, writeShown, formatParam } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/kingkorg/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have() }, { P, parse } = def._king, [program, global] = def.objects;
let u; before(async () => { if (!opt.skip) u = await K.unit(); }); after(() => u?.close());
const ends = (p, d, rnd) => { const v = K.shown(p, d); if (v.options) return [v.options[0][0], v.options.at(-1)[0], v.options[rnd(v.options.length)][0]]; return [v.min, v.max, v.min + rnd(v.max - v.min + 1)]; };

test('identity, version, and the unit\'s own program within what the page offers', opt, async () => {
  const [id] = await u.tx([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.equal(def.describeIdentity(id), 'Korg KingKORG (OS 1.13)');
  const d = await program.fetch(u.api); for (const p of program.params) { const v = K.shown(p, d), x = readParam(d, p); if (v.hidden) continue; assert.ok(v.options ? v.options.some(([k]) => k === x) : x >= v.min && x <= v.max, `${p.key} ${x}`); }
});

test('every setting changes the edit buffer as the page shows it, then 250 more in any order', opt, async () => {
  const d = await program.fetch(u.api); assert.deepEqual(await K.changes(u, d, program.params.length + 250, K.dice(11)), []);
  const was = Uint8Array.from(d); program.setName(d, 'Name {} ~9'); await u.send(program.nameField.send(d, u.ctx, was)); await u.op({ op: 'run', ms: 200 }); assert.deepEqual(K.differ((await u.data()).edit, d), []);
});

test('the texts are the unit\'s', opt, async () => {
  const rnd = K.dice(5), ask = [], mine = [], norm = (t) => String(t).replace(/\s/g, ''), SETS = { 0: 'common', 1: 'key', 2: 'timbre', 4: 'timbre', 3: 'patch', 5: 'patch', 6: 'fx', 7: 'vocoder', 8: 'arp' };
  const add = (p, d, set, i) => { for (const v of ends(p, d, rnd)) { const q = K.shown(p, d); ask.push([set, i, v]); mine.push([p.key, v, q.options ? q.options.find(([k]) => k === v)[1] : formatParam(q, v)]); } };
  for (let type = 0; type < 128; type += type < 33 ? 1 : 31) { // oscillators: what each type's controls say
    const d = P.initProgram(); writeShown(d, P.BY_KEY.get('t1_12'), type, u.ctx); const n = type < 33 ? type : type < 97 ? 33 : type < 127 ? 0 : 34;
    [15, 16].forEach((k, j) => { const p = P.BY_KEY.get(`t1_${k}`); if (!K.shown(p, d).hidden) add(p, d, 'osc', 2 * n + j); }); ask.push(['timbre', 12, type]); mine.push(['type', type, def.objects[0].params.find((p) => p.key === 't1_12').options[type][1]]);
  }
  for (let t = 0; t < 6; t++) { const d = P.initProgram(); for (const [k, set, list] of [[0, 'pre', [2]], [3, 'mod', [5, 6]], [7, 'rev', [9, 10]]]) { writeShown(d, P.BY_KEY.get(`fx_${k}`), t, u.ctx); list.forEach((i, j) => add(P.BY_KEY.get(`fx_${i}`), d, set, 2 * t + j)); } }
  const d = P.initProgram(); d[13] = 2; for (const b of P.AT.timbre) d[b + 1] = 1;
  for (const p of program.params) if (!p.whole && !/^t\d_(1[2-9]|2[0-6])$|^t2|^fx_(2|5|6|9|10)$/.test(p.key)) add(p, d, SETS[p.id], p.sub);
  const g = P.initGlobal(); g[4] = 9; for (const p of global.params) if (p.section === 'global') { const [set, i] = p.key.split('_'); add(p, g, set, Number(i)); }
  const t = (await u.op({ op: 'text', ask })).t, bad = mine.filter(([, , x], i) => norm(x) !== norm(t[i])).map((x) => `${x} not ${t[mine.indexOf(x)]}`);
  assert.deepEqual(bad, []); assert.ok(ask.length > 500, String(ask.length));
});

test('stores, opening, Memory Protect, a whole program unchanged', opt, async () => {
  const rnd = K.dice(9), s = program.slots, d = P.initProgram('Stored one'); for (const p of program.params) { const v = K.pick(p, d, rnd); if (v !== null) writeShown(d, p, v, u.ctx); }
  await u.send(program.sendAll.build(d, u.ctx)); assert.deepEqual(K.differ((await u.data()).edit, d), []);
  await assert.rejects(u.send(s.store(1, 5, u.ctx, d)), /42.*24f7/); // Protect is on in a new unit
  await u.op({ op: 'protect', on: 0 });
  const near = await s.fetch(u.api, 1, 6); await u.send(s.store(1, 5, u.ctx, d)); assert.equal(await s.stored(u.api, 1, 5, d), true);
  await u.send(M.program(0, 299, P.initProgram('Last'))); assert.equal(P.nameAt(await s.fetch(u.api, 2, 99)), 'Last'); assert.deepEqual(K.differ(await s.fetch(u.api, 1, 6), near), []);
  for (const [b, i, name] of [[2, 99, 'Last'], [1, 5, 'Stored one'], [0, 0, 'INITPROG']]) { for (const m of s.recall(b, i, u.ctx)) await u.op({ op: 'put', data: K.hex(m) }); await u.op({ op: 'run', ms: 500 }); assert.equal(P.nameAt((await u.data()).edit), name); }
});

test('global settings: taken, but for what the unit keeps of its own', opt, async () => {
  await u.op({ op: 'protect', on: 0 });
  const rnd = K.dice(21), own = await global.fetch(u.api), d = Uint8Array.from(own); for (const p of global.params) { const v = K.pick(p, d, rnd); if (v !== null) writeShown(d, p, v, u.ctx); }
  d[13] ^= 1; d[14] = 1; await u.send(global.sendAll.build(d, u.ctx)); const want = Uint8Array.from(d); want[13] ^= 1; want[14] = 0;
  assert.deepEqual(K.differ((await u.data()).global, want), []); assert.ok(parse(M.global(0, d)).good);
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const d = Uint8Array.from(await program.fetch(u.api)), at = d.findIndex((v) => v > 32 && v < 126); d[at] += 1;
  await ignoresOthers({ write: M.edit(u.ctx, d), request: M.editReq(u.ctx), send: (m) => u.tx(m) });
});
