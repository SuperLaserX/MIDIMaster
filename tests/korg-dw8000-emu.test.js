// The DW-8000 and EX-8000 editors against the units' own system programs (tools/korg/dw8000/board.mjs): DW 1.3 and 0.7, EX 850905.
// Skips without the images (they stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import dw from '../js/devices/defs/korg-dw8000.js';
import ex from '../js/devices/defs/korg-ex8000.js';
import { PARAMS, M, BY_KEY, initProgram, isDump, soundOf, sameSound, fnOf } from '../js/devices/defs/korg-dw8000-params.js';
import { formatParam, paramRange, writeParam } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/dw8000/board.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const c = { channel: 0 }, valuesOf = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
const any = (params) => Uint8Array.from(params, (p) => { const v = valuesOf(p); return v[Math.floor(rnd() * v.length)]; });

for (const [model, def] of [['dw13', dw], ['dw07', dw], ['ex', ex]]) {
  const opt = { skip: !K?.have(model) }, params = def.objects[0].params, slots = def.objects[0].slots;
  const start = (enable = 1) => { const nv = new Uint8Array(0x800); nv.set([0, enable, 1, 0], 0x7bb); const u = new K.Board(model, nv); u.boot(); return u; };
  const ask = (u) => { const r = u.midi(M.request(c)); assert.ok(isDump(r)); return soundOf(r); }, out = (u, list) => list.map((m) => u.midi(Uint8Array.from(m)));

  test(`${model}: every value of every setting, one at a time`, opt, () => {
    const u = start(), d = initProgram(); u.midi(M.dump(c, d)); assert.deepEqual(ask(u), d);
    for (const p of params) for (const v of valuesOf(p)) { writeParam(d, p, v); u.midi(Uint8Array.from(def.objects[0].sendParam(p, v, d, c)), 4); const g = ask(u); assert.deepEqual(g, d, `${p.key} ${v}`); }
  });

  test(`${model}: programs stored and read back; the write protection`, opt, () => {
    const u = start(), all = Array.from({ length: 64 }, () => any(params));
    all.forEach((d, i) => { const [none, done] = out(u, slots.store(0, i, c, d)); assert.equal(none.length, 0); assert.equal(fnOf(done), 0x21); });
    all.forEach((d, i) => { const r = u.midi([...slots.recall(0, i, c), ...M.request(c)]); assert.deepEqual(soundOf(r), d, String(i)); });
    u.keys[1] = 0; u.run(60); const [, no] = out(u, slots.store(0, 3, c, all[9])); assert.equal(fnOf(no), 0x22); u.midi(M.select(c, 3)); assert.ok(sameSound(ask(u), all[3]));
    // only the 64 programs were written
    assert.deepEqual([...u.ram(0x37bb, 4)], [0, 1, 1, 0]);
  });

  test(`${model}: the display shows the number and the value the page gives`, opt, () => {
    const u = start(), bad = [];
    for (const p of params) {
      if (['shown', 'assign'].includes(p.key)) continue; // the assign mode is four lamps
      const list = valuesOf(p);
      for (const v of list.length > 16 ? [list[0], list[1], list.at(-1)] : list) {
        const d = initProgram(); writeParam(d, p, v); d[BY_KEY.get('shown').offset] = p.index; out(u, [...slots.store(0, 9, c, d), slots.recall(0, 9, c)]);
        const s = u.shown().join('').replace(/\./g, ''), number = /Panel: (\d\d)/.exec(p.help)[1], text = /^-?\d+/.exec(formatParam(p, v))?.[0];
        assert.equal(s.slice(0, 2), '22'); if (s.slice(2, 4) !== number) bad.push(`${p.key} ${s}`);
        if (text !== undefined && Number(s.slice(4)) !== Number(text)) bad.push(`${p.key} ${v}: ${s.slice(4)} / ${text}`);
      }
    }
    assert.deepEqual(bad, []);
  });

  test(`${model}: another maker, model or channel in the header is ignored`, opt, async () => {
    const u = start(), d = any(params); await ignoresOthers({ write: M.dump(c, d), request: M.request(c), send: (m) => u.midi(Uint8Array.from(m)) });
  });

  test(`${model}: who it answers`, opt, () => {
    const u = start(); assert.equal(fnOf(u.midi([0xf0, 0x42, 0x40, 0xf7])), 0); assert.equal(u.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).length, 0);
    assert.equal(u.midi(M.request({ channel: 5 })).length, 0, 'another channel');
    assert.equal(start(0).midi(M.request(c)).length, 0, 'parameter 85 on 1: notes only');
  });
}
