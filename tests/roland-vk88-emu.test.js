// The Roland VK-88 editor against the unit's own OS: the whole OS runs in tools/roland/ckp, messages go in and out by MIDI, its buttons work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam } from '../js/core/model/memmap.js';
import { intToAddr } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-vk88.js';
import { headerCheck } from './helpers/roland-header-check.js';

const tool = await import('../tools/roland/ckp/panel.mjs').catch(() => null), board = await import('../tools/roland/ckp/board.mjs').catch(() => null);
const opts = { skip: tool && board?.haveImage('VK-88') ? false : 'needs the OS image under re/roland/pianos/img' };
const T = def._test, X = T.T, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} }, B = T.BUILT, obj = (k) => def.objects.find((o) => o.key === k), R = obj('registration'), S = obj('system'), P = obj('patch'), D = obj('rhythm');
const KEY = { write: [12, 4], first: [11, 3], third: [11, 1], upper: [9, 0], wheel: [10, 0], dbeam: [8, 1], fourth: [11, 0] };
let unit, start;
const boot = () => { if (!unit) { unit = tool.panel('VK-88'); unit.b.run(2e7); start = unit.save(); } start(); return unit; };
const send = (u, msgs, quiet = 1.2e6) => { for (const m of msgs) u.send(Array.from(m), quiet); };
const place = (p, at) => intToAddr(at === null ? p.address : p.address - B.registration.parts[0].address + T.user(at));
const read = (u, kind, at = null) => { const d = new Uint8Array(B[kind].size); for (const p of B[kind].parts) { const r = u.read(place(p, at), p.size, 2e6); assert.equal(r.length, p.size, `${kind} ${p.row}`); d.set(r, p.offset); } return d; };
const all = (o, k) => { const d = o.init(); for (const p of o.params) if (p.kind !== 'char' && p.fxSlot === undefined && !p.wave && !p.fx) writeParam(d, { ...p, options: undefined, dynamic: undefined }, p[k]); return d; };
const chip = (u, f) => { const w = [], io = u.b.iow.bind(u.b); u.b.iow = (a, v, n) => { const p = a & 0x1fffffff; if (p >= 0x14000000 && p < 0x18000000 && a >>> 0 < 0xe0000000 && !/39[01].$/.test(p.toString(16))) w.push([p, v >>> 0]); io(a, v, n); }; f(); delete u.b.iow; return w; };

test('the unit answers the identity request and every request of the editor; the first values are its own', opts, () => {
  const { u } = boot();
  assert.ok(u.send([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]).some((m) => def.identity(Uint8Array.from(m))));
  assert.deepEqual([...read(u, 'system')], [...S.init()]); read(u, 'registration'); read(u, 'registration', 63);
});
test('the lowest and the highest value of every setting is kept as sent', opts, () => {
  const { u } = boot();
  for (const [o, kind] of [[R, 'registration'], [S, 'system']]) for (const k of ['min', 'max']) { const d = all(o, k); if (kind === 'system') d[35] = 0; send(u, T.write(kind, d, 0x10)); assert.deepEqual([...read(u, kind)], [...d], `${kind} ${k}`); }
});
test('a stored registration loads by its number; [UPPER] of VIBRATO AND CHORUS keeps it after power-off', opts, () => {
  const p = boot(), { u } = p, d = R.init(); d[T.organ] = 2; d[T.fx + 11] = 77; d[8] = 5;
  send(u, T.write('registration', d, 0x10, 12)); assert.deepEqual([...read(u, 'registration', 12)], [...d]);
  send(u, R.slots.recall(1, 4, ctx), 3e6); assert.deepEqual([...read(u, 'registration')], [...d]);
  const f = p.b.flashWrites; p.press(...KEY.upper, 1.5e6, 4e7); assert.ok(p.b.flashWrites > f, 'the flash is written');
  const again = tool.panel('VK-88', { flash: p.b.fl.slice() }); again.b.run(3e7); assert.deepEqual([...read(again.u, 'registration', 12)], [...d]);
});
test('[WRITE] with a registration button keeps the system settings', opts, () => {
  const p = boot(), { u } = p, d = S.init(); d[4] = 66; d[35 + 4] = 7; d[35 + 16 + 2] = 33; d[35 + 16 + 10 + 2] = 44;
  send(u, T.write('system', d, 0x10)); p.both(KEY.write, KEY.first); p.b.run(4e7);
  const again = tool.panel('VK-88', { flash: p.b.fl.slice() }); again.b.run(3e7); assert.deepEqual([...read(again.u, 'system')], [...d]);
});
test('the buttons of the unit send what the editor shows', opts, () => {
  const p = boot(), { u } = p, steps = (key, n) => Array.from({ length: n }, () => { u.b.midiPort.out.length = 0; p.press(...key); const m = messages(u.b.midiPort.out); let d = R.init(); for (const x of m) d = R.receive(Uint8Array.from(x), d) ?? d; return d; });
  const messages = (b) => { const l = []; let m = null; for (const x of b) { if (x === 0xf0) m = [x]; else if (m && x < 0xf8) { m.push(x); if (x === 0xf7) { l.push(m); m = null; } } } return l; };
  assert.deepEqual(steps(KEY.wheel, 4).map((d) => d[T.organ + 29]), [1, 3, 2, 0]); // Vintage 1, Vintage 2, Solid, Clean are the order of the panel
  assert.deepEqual(steps(KEY.dbeam, 5).map((d) => d[3]), [1, 2, 3, 4, 0]);
});
test('five wheel types sound different', opts, () => {
  const { u } = boot(), at = B.registration.parts[1].address + 29, seen = new Set();
  for (let v = 0; v < 5; v++) { start(); u.set(intToAddr(at), [v], 2e6); seen.add(chip(u, () => u.send([0x90, 60, 100], 3e6)).join()); }
  assert.equal(seen.size, 5);
});
test('tones: the blocks of the three orchestral parts, the spring shock and the drums', opts, () => {
  const { u } = boot(), names = ['European Str', 'ConcertGrand', 'ConcertGrand', 'SpringRev'], addr = (a) => intToAddr(a);
  const blocks = (kind, i, parts) => Uint8Array.from(parts.flatMap((p) => { const d = u.read(addr(X.places[kind][i].at + p.address), p.size, 2e6); assert.equal(d.length, p.size, `${kind} ${p.fw}`); return d; }));
  for (const i of [0, 1, 2, 3]) {
    assert.equal(X.nameOf(blocks('patch', i, X.BUILT.patch.parts)), names[i]);
    const d = all(P, i & 1 ? 'max' : 'min'); send(u, X.writeParts('patch', d, 0x10, X.places.patch[i].at)); assert.deepEqual([...blocks('patch', i, X.BUILT.patch.parts)], [...d]);
  }
  const some = [0, 4, 91].map((n) => X.BUILT.rhythm.parts[n]); assert.equal(X.nameOf(blocks('rhythm', 0, some)), 'VK Pop Kit');
  const d = all(D, 'max'), base = X.places.rhythm[0].at; send(u, X.writeParts('rhythm', d, 0x10, base).filter((m) => { const a = (m[6] << 21 | m[7] << 14 | m[8] << 7 | m[9]) - base; return some.some((p) => a >= p.address && a < p.address + p.size); }));
  assert.deepEqual([...blocks('rhythm', 0, some)], some.flatMap((p) => [...d.slice(p.offset, p.offset + p.size)]));
});
test('a note uses the wave of the tone: 195 waves; the effects of a tone do not play', opts, () => {
  const { u } = boot(); u.set([16, 0, 0, 7], [1, 3], 4e6); u.b.run(1e7); const s = u.b.snapshot(), p = P.params.find((x) => x.key.startsWith('t0_') && x.wave === 'number'); assert.equal(p.dynamic(P.init(), {}, p).options.length, 196);
  const at = (n) => { u.b.restore(s); u.b.midiPort.out.length = 0; u.set(intToAddr(X.places.patch[0].at + p.address), [n >> 12, n >> 8 & 15, n >> 4 & 15, n & 15], 1e6); return chip(u, () => u.send([0x93, 60, 100], 4e6)).find(([a]) => /3948$/.test(a.toString(16)))?.[1]; };
  const seen = new Set([1, 60, 139, 195].map(at)); assert.equal(seen.size, 4); assert.ok(!seen.has(0)); assert.equal(at(196), 0);
  for (const o of [0x100, 0x200, 0x300]) { u.b.restore(s); u.b.midiPort.out.length = 0; assert.equal(chip(u, () => u.set(intToAddr(X.places.patch[0].at + o), [2], 6e6)).length, 0); }
});

test('a whole message with a wrong header or sum changes nothing and gets no answer', opts, async () => { const { u } = boot(); await headerCheck({ model: T.MODEL, obj: R, ctx, send: (m) => u.send(Array.from(m), 2e6) }); });
