// The sounds behind the tones of the VR-760 (not in its manual) against its own OS in an emulator: every block is read, the lowest and
// highest value of every setting are kept, a played note uses them, and the effects of the list start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-vr760.js';
import { writeParam } from '../js/core/model/memmap.js';

const tool = await import('../tools/roland/ckp/unit.mjs').catch(() => null), { T } = def._test;
const opts = { skip: tool?.haveImage('VR-760') ? false : 'needs the OS image under re/roland/pianos/img' };
const dev = 0x10, patch = def.objects.find((o) => o.key === 'patch'), rhythm = def.objects.find((o) => o.key === 'rhythm');
let u, start;
function boot() {
  if (!u) { u = tool.boot('VR-760'); u.set([16, 0, 6, 0], [1], 3e6); u.b.run(2e7); start = u.b.snapshot(); }
  u.b.restore(start); u.b.midiPort.out.length = 0;
  return u;
}
const addr = (a) => [a >> 21 & 127, a >> 14 & 127, a >> 7 & 127, a & 127];
const send = (kind, i, d) => { for (const m of T.writeParts(kind, d, dev, T.places[kind][i].at)) u.send([...m], 1.5e6); };
function read(kind, i, parts = T.BUILT[kind].parts) { return Uint8Array.from(parts.flatMap((p) => { const d = u.read(addr(T.places[kind][i].at + p.address), p.size, 2e6); assert.equal(d.length, p.size, `${kind} ${p.fw} ${p.address}`); return d; })); }
const chip = (f) => { // what the OS writes to its sound chips, without its regular polls
  const w = [], io = u.b.iow.bind(u.b);
  u.b.iow = (a, v, n) => { const p = a & 0x1fffffff; if (p >= 0x14000000 && p < 0x18000000 && a >>> 0 < 0xe0000000 && p !== 0x14002c80 && p !== 0x14002c6c && !/39[01][0-9a-f]$/.test(p.toString(16))) w.push([p, v >>> 0]); io(a, v, n); };
  f(); delete u.b.iow;
  return w;
};
const extreme = (o, k) => { const d = o.init(); for (const p of o.params) { if (p.kind === 'char' || p.fxSlot !== undefined || p.wave || p.fx) continue; writeParam(d, { ...p, options: undefined, dynamic: undefined }, p[k]); } return d; };

test('tones: the blocks of the synth part and of the piano part, lowest and highest values', opts, () => {
  boot();
  for (const i of [0, 1]) {
    assert.equal(T.nameOf(read('patch', i)), i ? 'ConcertGrand' : 'Orch Strings');
    for (const k of ['min', 'max']) { const d = extreme(patch, k); send('patch', i, d); assert.deepEqual([...read('patch', i)], [...d], `${T.places.patch[i].label} ${k}`); }
  }
});
test('rhythm sets: the rhythm part, the synth part with a kit, and the user rhythm set with its bank', opts, () => {
  boot(); u.set([16, 0, 6, 1], [86, 64, 1], 5e6);
  assert.equal(u.read(addr(T.places.patch[0].at), 12, 2e6).length, 0, 'no patch while the part has a kit');
  const some = [0, 4, 91].map((n) => T.BUILT.rhythm.parts[n]), cut = (d) => some.flatMap((p) => [...d.slice(p.offset, p.offset + p.size)]);
  for (const [i, name] of [[0, 'VR Pops Kit'], [1, 'VR Rock Kit'], [2, 'INIT RHYTHM']]) {
    assert.equal(T.nameOf(read('rhythm', i, some)), name);
    for (const k of ['min', 'max']) {
      const d = extreme(rhythm, k);
      for (const m of T.writeParts('rhythm', d, dev, T.places.rhythm[i].at)) { const a = (m[6] << 21 | m[7] << 14 | m[8] << 7 | m[9]) - T.places.rhythm[i].at; if (some.some((p) => a >= p.address && a < p.address + p.size)) u.send([...m], 1.5e6); }
      assert.deepEqual([...read('rhythm', i, some)], cut(d), `${name} ${k}`);
    }
  }
  const d = rhythm.init(); rhythm.setName(d, 'Mine'); for (const m of T.writeParts('rhythm', d, dev, T.places.rhythm[2].at).slice(0, 1)) u.send([...m], 1.5e6);
  u.set([16, 0, 6, 1], [86, 0, 0], 5e6); assert.equal(T.nameOf(read('rhythm', 1, some)), 'Mine', 'bank 86/0 program 1 plays the user rhythm set');
});
test('a note uses the wave of the tone: 197 waves', opts, () => {
  boot(); u.set([16, 0, 6, 1], [87, 65, 9], 5e6); const s = u.b.snapshot(), p = patch.params.find((x) => x.key.startsWith('t0_') && x.wave === 'number'), last = p.dynamic(patch.init(), {}, p).options.at(-1)[0];
  assert.equal(last, 197);
  const seen = new Set(), at = (n) => { u.b.restore(s); u.b.midiPort.out.length = 0; u.set(addr(T.places.patch[0].at + p.address), [n >> 12, n >> 8 & 15, n >> 4 & 15, n & 15], 1e6); return chip(() => u.send([0x94, 60, 100], 3e6)).find(([a]) => /3948$/.test(a.toString(16)))?.[1]; };
  for (const n of [1, 16, 85, 104, 140, 197]) { const v = at(n); assert.ok(v, `wave ${n}`); seen.add(v); }
  assert.equal(seen.size, 6); assert.equal(at(198), 0, 'no wave 198');
});
test('effects of a tone: MFX 41 to 63 start, 66 does not; the reverb of a tone does nothing', opts, () => {
  boot(); const at = T.places.patch[0].at, run = (o, v) => { u.b.restore(start); u.b.midiPort.out.length = 0; return chip(() => u.set(addr(at + o), [v], 6e6)).length; };
  const type = patch.params.find((x) => x.fx === 'mfx'); assert.equal(type.max, 63); assert.equal(type.options.length, 64);
  for (const v of [1, 40, 41, 50, 63]) assert.ok(run(0x100, v) > 500, `MFX ${v}`);
  assert.ok(run(0x100, 66) < 20); assert.ok(run(0x200, 1) > 100); assert.ok(run(0x200, 2) > 100); assert.ok(run(0x200, 3) < 20); assert.ok(run(0x300, 4) < 20);
});
