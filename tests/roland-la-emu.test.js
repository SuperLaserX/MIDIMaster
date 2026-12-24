// The MT-32, CM-32L, D-110, D-10 and D-20 editors against the units' own OSs, run in an emulator (tools/roland/la/): what the receiver keeps
// decides. Skipped without the images in re/roland/la/. The D-110's display: roland-d110-emu.test.js, the D-10's modes and rhythm section: roland-d10-emu.test.js. LA_UNIT=roland-d110 runs one unit, LA_ROM=roland-mt32-204 with it on another OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { have, unit, connect, tones, press, D10_KEY } from './helpers/roland-la-unit.js';

const DEFS = {};
for (const id of ['roland-mt32', 'roland-cm32l', 'roland-d110', 'roland-d10', 'roland-d20']) DEFS[id] = (await import(`../js/devices/defs/${id}.js`)).default;
const objOf = (id, k) => DEFS[id].objects.find((o) => o.key === k);
const same = (a, b, msg) => { const bad = Array.from(a).map((x, i) => (x === b[i] ? null : `${i}: ${x} / ${b[i]}`)).filter(Boolean); assert.deepEqual(bad.slice(0, 8), [], msg); };
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const pick = (p) => (p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
function random(o) {
  const d = o.init();
  for (const p of o.params) if (!/^Partial Reserve/.test(p.label)) writeParam(d, p, pick(p));
  return d;
}

const modes = new Map(); // the D-10 takes its patch only in patch mode, its parts only in multi timbral mode (where it starts here)
const d10ish = (id) => id === 'roland-d10' || id === 'roland-d20';
function modeFor(m, id, key) {
  const want = key === 'd10patch';
  if (d10ish(id) && !!modes.get(m) !== want) { press(m, D10_KEY.mode); modes.set(m, want); }
}

for (const id of Object.keys(DEFS).filter((x) => !process.env.LA_UNIT || x === process.env.LA_UNIT)) {
  const rom = process.env.LA_ROM || id;
  const emu = { skip: !have(rom) && 're/roland/la is missing' };
  test(`${id}: every setting at both ends of its range is kept, and nothing else changes`, emu, async () => {
    const m = await unit(rom);
    const { api, ctx, push } = connect(m, DEFS[id]);
    let n = 0;
    for (const o of DEFS[id].objects) {
      const few = o.key === 'rhythm' ? (p) => ['k24', 'k60', id === 'roland-mt32' ? 'k87' : 'k108'].includes(p.section) : o.key === 'performance' ? (p) => ['common', 'part0', 'part7', 'rhythm'].includes(p.section) : o.key === 'patch' ? (p) => ['common', 'p1', 'p4'].includes(p.section) : () => true;
      modeFor(m, id, o.key);
      const orig = await o.fetch(api);
      for (const p of o.params.filter(few)) {
        const vals = p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max];
        for (const v of vals) {
          const d = Uint8Array.from(orig);
          if (p.label === 'Partial Reserve') d.fill(0, 13, 22);
          writeParam(d, p, v);
          push(p.send(v, ctx, d));
          const back = await o.fetch(api);
          assert.equal(readParam(back, p), v, `${o.key} ${p.section} ${p.label} = ${v}`);
          if (p.label !== 'Tone') same(back, d, `${o.key} ${p.label} = ${v}: the rest`);
          n++;
        }
        push(p.send(0, ctx, orig));
      }
    }
    assert.ok(n > 320, `${n} values`);
  });

  test(`${id}: whole objects of random values are sent and read back; stores, dump and library`, emu, async () => {
    const m = await unit(rom);
    const { api, ctx, push, handle } = connect(m, DEFS[id]);
    const def = DEFS[id];
    for (const o of def.objects.filter((x) => x.key !== 'patch')) {
      modeFor(m, id, o.key);
      const d = random(o);
      if (o.key === 'performance') d.set([1, 2, 3, 4, 5, 6, 7, 0, 4], 13);
      push(o.sendAll.build(d, ctx));
      same(await o.fetch(api), d, `${o.key}: whole`);
    }
    modeFor(m, id, 'patch');
    const tone = objOf(id, 'patch');
    for (const part of ['0', '5', '7']) {
      tone.target.set(part);
      const d = random(tone); tone.nameField.set(d, `Rnd ${part}`);
      push(tone.sendAll.build(d, ctx));
      same(await tone.fetch(api), d, `tone of part ${part}`);
    }
    tone.target.set('0');
    // stores: read back through the slots, first and last
    for (const [key, slots] of [['patch', [0, 63]], ['timbre', [0, 127]], ...(id === 'roland-d110' ? [['performance', [0, 63]]] : d10ish(id) ? [['d10patch', [0, 127]]] : [])]) {
      const o = objOf(id, key);
      modeFor(m, id, key);
      for (const i of slots) {
        const d = random(o);
        if (key === 'performance') d.set([4, 4, 4, 4, 4, 4, 4, 4, 0], 13);
        o.setName?.(d, `Slot ${i}`);
        push(o.slots.store(0, i, ctx, d));
        same(await o.slots.fetch(api, 0, i), d, `${key} slot ${i}`);
        if (o.slots.fetchName) assert.equal(await o.slots.fetchName(api, 0, i), `Slot ${i}`);
        same(await o.fetch(api), d, `${key}: what the part plays now`);
      }
    }
    modeFor(m, id, 'patch');
    // presets by selecting them
    assert.equal(tone.name(await tone.slots.fetch(api, 1, 0)), 'AcouPiano1');
    assert.equal(tone.name(await tone.slots.fetch(api, 2, 63)), 'JungleTune');
    assert.equal(tone.name(await tone.slots.fetch(api, 3, tone.slots.count(3) - 1)), tone.slots.names(3).at(-1));
    // the complete dump: every request answered in full, every byte in an item, and the items go back in
    const dump = [];
    for (const r of def.requests) {
      const got = handle(Uint8Array.from(r.bytes(ctx)));
      assert.ok(r.expect(got), `${r.label}: complete`);
      assert.ok(got.every((x) => r.accept(x)), r.label);
      dump.push(...got);
    }
    const items = def.libraryItems(dump);
    assert.ok(!items.some((x) => x.key === 'other'), 'every message has a place');
    for (const it of items.filter((x) => x.object)) assert.ok(objOf(id, it.object).fromSyx(it.msgs), `${it.label} reads back`);
    const n = await unit(rom);
    const c2 = connect(n, def);
    c2.push(dump.flatMap((x) => def.rewriteOnSend?.(x, ctx) ?? [x])); // as the editor sends a dump back
    const again = def.requests.flatMap((r) => c2.handle(Uint8Array.from(r.bytes(ctx))));
    const flat = (list) => list.filter(kept).map((x) => { const y = Array.from(x); if (d10ish(id) && x[5] === 7) { y[y.length - 2] = 0; for (let i = 8; i < y.length - 2; i++) if ((((x[6] << 7) | x[7]) + i - 8) % 38 === 37) y[i] = 0; } return y; }); // the last byte of a D-10 patch is unused and always kept as 0
    const kept = (x) => !d10ish(id) || !(x[5] === 3 && x[6] === 4); // the patch that plays is taken in patch mode only: roland-d10-emu.test.js
    assert.deepEqual(flat(again), flat(dump), 'the dump sent to another unit gives the same dump');
  });

  test(`${id}: the preset tones pass through the editor and the shared model unchanged`, emu, async () => {
    const o = objOf(id, 'patch');
    const all = tones(id).filter((t) => o.name(t) && o.name(t) !== 'OFF').slice(0, id === 'roland-mt32' ? 158 : 192); // the MT-32 has 30 rhythm sounds
    assert.ok(all.length >= 128 + 30, `${all.length} tones`);
    for (const t of all) {
      same(DEFS[id]._test.cleanTone(t), t, `${o.name(t)}: inside the ranges`);
      same(o.fromCommon(o.toCommon(t), o.init()).data, t, `${o.name(t)}: exact in the family`);
      const c = { ...o.toCommon(t), name: o.name(t) }; delete c.extra;
      const r = o.fromCommon(c, o.init());
      for (const p of o.params) { const v = readParam(r.data, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${o.name(t)} ${p.label}`); }
    }
    // the OS keeps a translated tone as it is
    const m = await unit(rom);
    const { api, ctx, push } = connect(m, DEFS[id]);
    for (const src of Object.keys(DEFS)) for (const t of tones(src).filter((_, i) => i < 158 && i % 23 === 5)) {
      const r = o.fromCommon(objOf(src, 'patch').toCommon(t), o.init());
      push(o.sendAll.build(r.data, ctx));
      same(await o.fetch(api), r.data, `${src} ${o.name(t)}`);
    }
  });
}
