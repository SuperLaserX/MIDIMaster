// The Kawai K5000W definition without the firmware: its own messages, disk files, the demo unit, the mended kit, translators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as W from '../js/devices/defs/kawai-k5000w.js';
import k5000 from '../js/devices/defs/kawai-k5000.js';
import * as D from '../js/devices/defs/kawai-k5000w-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { deviceId: 0 }, obj = Object.fromEntries(def.objects.map((o) => [o.key, o]));
const OWN = ['pcm', 'kit', 'inst'];
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx) : {}) });
const values = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const list = (m) => (!m.length || Array.isArray(m[0]) ? m : [m]);
const early = (p) => /^t\d$/.test(p.key);
const odd = (o, seed) => {
  const d = o.init(); let i = seed;
  for (const p of [...o.params.filter(early), ...o.params.filter((x) => !early(x))]) { const q = view(p, d); if (q.hidden) continue; const v = values(q); writeParam(d, p, v[(i += 7) % v.length]); }
  return W.decode(W.dump(o.key, 0, 0, d, ctx)).data;
};

test('K5000W: the parameters of its own sounds hold their values and share no bits', () => {
  for (const key of OWN) {
    const o = obj[key]; assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) {
      const start = o.init(), before = o.params.map((x) => readParam(start, x));
      for (const v of values(view(p, start)).filter((_, i, a) => i < 2 || i === a.length - 1)) {
        const d = start.slice(); writeParam(d, p, v);
        assert.equal(readParam(d, p), v, `${key} ${p.key} = ${v}`);
        if (!early(p)) o.params.forEach((x, i) => { if (x !== p) assert.equal(readParam(d, x), before[i], `${key}: ${p.key} moves ${x.key}`); });
      }
    }
  }
});

test('K5000W: dumps have the unit\'s form and come back whole; the S has no part in them', () => {
  for (const [key, at, size] of [['pcm', [0, 1, 74], 254], ['kit', [0x10], 183], ['inst', [0x11, 5], 25]]) for (const seed of [1, 6]) {
    const o = obj[key], d = odd(o, seed), b = W.dump(key, 0, 5, d, { deviceId: 2 });
    assert.deepEqual(b.slice(0, 6 + at.length), [0xf0, 0x40, 2, 0x20, 0, 0x0a, ...at]);
    assert.equal(b.length, 7 + at.length + size); assert.ok(b.slice(1, -1).every((v) => v < 128));
    const x = W.decode(b); assert.deepEqual([x.object, x.slot, x.data], [key, key === 'kit' ? 0 : 5, d]);
    assert.equal(def.recognise(b), true); assert.equal(k5000.recognise(b), false, 'not a K5000S sound');
    assert.deepEqual(o.fromSyx([o.toSyx(d, ctx)]), d);
    b[60 % (size - 5) + 9] ^= 1; if (key !== 'kit') assert.equal(W.decode(b), null, 'a wrong sum is no dump');
  }
  const bankD = k5000.objects[0]; assert.equal(def.recognise(Uint8Array.from([0xf0, 0x40, 0, 0x20, 0, 0x0a, 0, 2, 0, ...bankD.toSyx(bankD.init(), ctx).slice(9)])), false, 'the W has no bank D');
});

test('K5000W: how sounds are chosen: drums on for the kit, off for the rest', () => {
  assert.deepEqual(W.choose('kit', 0, 0, ctx), [[0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x11, 0x15, 1, 0x19, 0xf7], [0xc0, 95]]);
  assert.deepEqual(W.choose('single', 3, 9, ctx), [[0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x11, 0x15, 0, 0x1a, 0xf7], [0xb0, 0, 103], [0xc0, 9]]);
  assert.deepEqual(W.choose('pcm', 0, 0, { deviceId: 9 }), [[0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x10, 0x15, 0, 0x1b, 0xf7], [0xb9, 0, 8], [0xc9, 31]]);
  assert.equal(new Set(D.B_SELECT.map(String)).size, W.PCMS, 'each its own');
});

test('K5000W: a kit the unit has harmed is put back after choosing, any other is left alone', async () => {
  const good = odd(obj.kit, 3), hurt = W.dump('kit', 0, 0, good, ctx); hurt[10] ^= 0x55;
  assert.deepEqual(W.decode(hurt).data, good, 'the sum tells what was there');
  for (const [replies, sent] of [[[W.dump('kit', 0, 0, good, ctx)], 0], [[hurt, hurt], 1], [[hurt, W.dump('kit', 0, 0, good, ctx)], 0], [[], 0]]) {
    const out = [], left = [...replies];
    const api = { ctx, send: (m) => out.push(...m), request: async (_b, match, take) => { const r = left.shift(); if (!r || !match(r)) throw new Error('no answer'); return take(Uint8Array.from(r)); } };
    await obj.single.slots.play(api, 0, 3);
    const dumps = out.filter((m) => m[3] === 0x20);
    assert.equal(dumps.length, sent); if (sent) assert.deepEqual(W.decode(dumps[0]).data, good);
  }
  for (const o of def.objects) assert.equal(o.slots.store(0, 0, ctx, o.init()).length, 1, 'storing chooses nothing');
});

test('K5000W: a sound sent live is the editor\'s sound', () => {
  for (const key of ['kit', 'inst', 'pcm', 'multi']) {
    const o = obj[key], sim = def.simulate(), d = odd(o, 4);
    for (const m of W.choose(key, 0, 0, ctx)) sim.handle(Uint8Array.from(m));
    const now = () => ({ kit: sim.state.kitEdit, inst: sim.state.instEdit, pcm: sim.state.edit, multi: sim.state.multiEdit })[key].slice(0, o.size);
    for (const m of o.sendAll.build(d, ctx)) sim.handle(Uint8Array.from(m));
    for (const p of o.params) assert.equal(readParam(now(), p), readParam(d, p), `${key} ${p.key}`);
    for (const p of o.params.filter((_, i) => i % 5 === 0)) { const v = values(view(p, d)).at(-1); writeParam(d, p, v); for (const m of list(o.sendParam(p, v, d, ctx))) sim.handle(Uint8Array.from(m)); assert.equal(readParam(now(), p), v, `${key} ${p.key}`); }
    if (o.nameField) { o.nameField.set(d, 'Nm'); for (const m of o.nameField.send(d, ctx)) sim.handle(Uint8Array.from(m)); assert.equal(o.name(now()), 'Nm'); }
  }
});

test('K5000W: a complete dump of the demo unit comes back in the library, each item to its place', () => {
  const sim = def.simulate(), got = [];
  for (const s of def.fullDump) { const r = s.bytes(ctx).flatMap((b) => sim.handle(Uint8Array.from(b))).filter((m) => s.accept(m)); assert.equal(r.length, 1, s.label); got.push(...r); }
  const items = def.libraryItems(got, ctx);
  assert.deepEqual(['single', 'pcm', 'multi', 'kit', 'inst'].map((k) => items.filter((x) => x.object === k).length), [5, 47, 64, 1, 32]);
  const other = def.simulate(); other.state.pcms.fill(null); other.state.insts.fill(null); other.state.kit = null;
  for (const it of items) for (const m of it.msgs) assert.equal(other.handle(Uint8Array.from(m))[0][3], 0x40, it.label);
  const kept = ({ pcms, insts, kit }) => [...pcms, ...insts, kit].map((d) => Array.from(d.slice(1))); // byte 0 is the sum
  assert.deepEqual(kept(other.state), kept(sim.state));
  assert.match(def.sendQuestion(got.slice(1, 2), ctx).text, /single B070/);
});

test('K5000W: disk files .KBA and .KIK', () => {
  const singles = Array.from({ length: 47 }, (_, i) => odd(obj.pcm, i)), insts = Array.from({ length: 32 }, (_, i) => odd(obj.inst, i)), kit = odd(obj.kit, 2);
  const flat = (l) => Uint8Array.from(l.flatMap((d) => Array.from(d)));
  assert.deepEqual(def.readFile('x.KBA', flat(singles)).map((x) => x.data), singles);
  const all = def.readFile('x.KIK', flat([kit, ...insts]));
  assert.deepEqual([all.length, all[0].label, all[32].label], [33, 'Drum kit B117', 'Instrument U32']); assert.deepEqual(all.map((x) => x.data), [kit, ...insts]);
  assert.match(def.files[0].identify(flat([kit, ...insts]), 'x.KIK').notes, /1 drum kit, 32 instruments/);
  assert.equal(W.readDisk(new Uint8Array(983)), null);
});

test('K5000W: its sounds go to the shared model and back, whole; from other sounds in range', () => {
  for (const o of def.objects) for (const d of [o.init(), ...(OWN.includes(o.key) ? [odd(o, 1), odd(o, 4)] : [])]) {
    const c = JSON.parse(JSON.stringify(o.toCommon(d, ctx)));
    assert.deepEqual(o.fromCommon(c).data, d);
    delete c.extra;
    const other = o.fromCommon(c).data;
    for (const p of o.params) { if (p.view) continue; const q = view(p, other), v = readParam(other, p); if (q.hidden) continue; assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max, `${o.key} ${p.key} = ${v}`); }
  }
  const s = obj.pcm.fromCommon({ kind: 'patch', name: 'Lead', osc: [{ wave: 'saw' }, { wave: 'rom:Grand Piano' }, { wave: 'sine' }], filter: { type: 'lpf', cutoff: 0.5 } });
  assert.deepEqual([1, 2].map((n) => D.WAVE_USERS[readParam(s.data, obj.pcm.params.find((p) => p.key === `s${n}wave`))]), ['Saw Ld1', 'Gr.Piano']);
  assert.match(s.report.dropped.join(), /two sources/);
  const kit = obj.kit.fromCommon({ kind: 'rhythm', notes: [{ note: 36, wave: 'rom:Kick' }, { note: 12, wave: 'rom:X' }] });
  assert.equal(readParam(kit.data, obj.kit.params.find((p) => p.key === 'n36')), D.STANDARD_KIT[11]);
});

test('K5000W: the lists of fixed sounds are complete', () => {
  assert.deepEqual([D.GM_NAMES, D.B_NAMES, D.KIT_NAMES, D.WAVE_USERS, D.INST_USERS, D.STANDARD_KIT].map((l) => l.length), [128, 69, 12, 341, 254, 64]);
  const p = obj.multi.params.find((x) => x.key === 'p1single'), label = (v) => p.dynamic(obj.multi.init(), { names: { single: new Map([['0:4', 'Mine']]), pcm: new Map([['0:0', 'Own']]) } }).options.find(([x]) => x === v)[1];
  assert.deepEqual([0, 128, 197, 244, 245, 260, 512].map(label), ['G001 Gr.Piano', 'B001 WidPiano', 'B070 Own', 'B117', 'B118 Orchestr', 'A005 Mine', 'E001']);
  assert.equal(obj.multi.params.some((x) => x.label === 'Sec Ch'), false);
});
