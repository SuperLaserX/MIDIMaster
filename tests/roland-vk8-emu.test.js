// The Roland VK-8 and VK-8M editors against the units' own OS: the whole OS runs in tools/roland/ckp, messages go in and out by MIDI, the
// buttons and the knob work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam } from '../js/core/model/memmap.js';
import { intToAddr } from '../js/core/midi/roland.js';
import vk8 from '../js/devices/defs/roland-vk8.js';
import vk8m from '../js/devices/defs/roland-vk8m.js';
import { headerCheck } from './helpers/roland-header-check.js';

const tool = await import('../tools/roland/ckp/panel-vk8.mjs').catch(() => null), board = await import('../tools/roland/ckp/board.mjs').catch(() => null);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
for (const [N, def] of [['VK-8', vk8], ['VK-8M', vk8m]]) {
  const opts = { skip: tool && board?.haveImage(N) ? false : 'needs the OS image under re/roland/pianos/img' };
  const T = def._test, X = T.T, B = T.BUILT, big = T.big, KEY = tool?.KEYS[N], obj = (k) => def.objects.find((o) => o.key === k), R = obj('registration'), S = obj('system'), P = obj('patch'), D = obj('rhythm');
  let unit, start;
  const boot = () => { if (!unit) { unit = tool.panel(N); unit.b.run(2e7); start = unit.save(); } start(); return unit; };
  const again = (p) => { const n = tool.panel(N, { flash: p.b.fl.slice() }); n.b.run(2e7); return n; };
  const send = (u, msgs, quiet = 1.2e6) => { for (const m of msgs) u.send(Array.from(m), quiet); };
  const place = (p, at) => intToAddr(at === null ? p.address : p.address - B.registration.parts[0].address + T.user(at));
  const read = (u, kind, at = null) => { const d = new Uint8Array(B[kind].size); for (const p of B[kind].parts) { const r = u.read(place(p, at), p.size, 2e6); assert.equal(r.length, p.size, `${kind} ${p.row}`); d.set(r, p.offset); } return d; };
  const all = (o, k) => { const d = o.init(); for (const p of o.params) if (p.kind !== 'char' && p.fxSlot === undefined && !p.wave && !p.fx) writeParam(d, { ...p, options: undefined, dynamic: undefined }, p[k]); return d; };
  const chip = (u, f) => { const w = [], io = u.b.iow.bind(u.b); u.b.iow = (a, v, n) => { const p = a & 0x1fffffff; if (p >= 0x14000000 && p < 0x18000000 && a >>> 0 < 0xe0000000) w.push([p, v >>> 0]); io(a, v, n); }; f(); delete u.b.iow; return w; };
  /** The value that every register of the effects chips has in the end. */
  const last = (u, f) => { const w = new Map(), io = u.b.iow.bind(u.b); u.b.iow = (a, v, n) => { const p = a & 0x1fffffff; if (p >>> 24 === 0x14 && (p & 0xffff) < 0x3900 || p >= 0x18001000 && p < 0x18002000) w.set(p, v >>> 0); io(a, v, n); }; f(); delete u.b.iow; return JSON.stringify([...w].sort((x, y) => x[0] - y[0])); };
  const mine = (u, m, quiet = 2e6) => u.send(Array.from(m), quiet).filter((x) => String(x) !== String(Array.from(m)));
  /** Every part plays by its channel: the VK-8 from its panel, as the Connect page tells it; the VK-8M from the System page. */
  const byChannel = (p) => {
    if (!big) { const d = S.init(); d[T.midi + 10] = 0; send(p.u, T.write('system', d, 0x10)); return; }
    p.combine([KEY.upper, KEY.pedal], KEY.reverb); p.press(KEY.three); p.knob(-3); p.press(KEY.write); p.b.run(4e7);
  };

  test(`${N}: it answers the identity request and every request of the editor; the first values are its own`, opts, () => {
    const { u } = boot(), other = big ? vk8m : vk8, id = mine(u, [0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]).map((m) => Uint8Array.from(m));
    assert.ok(id.some((m) => def.identity(m))); assert.ok(!id.some((m) => other.identity(m)));
    assert.deepEqual([...read(u, 'system')], [...S.init()]); read(u, 'registration'); read(u, 'registration', big ? 63 : 35);
  });
  test(`${N}: the lowest and the highest value of every setting is kept as sent`, opts, () => {
    const { u } = boot();
    for (const [o, kind] of [[R, 'registration'], [S, 'system']]) for (const k of ['min', 'max']) { const d = all(o, k); if (kind === 'system') d[T.midi] = 0; send(u, T.write(kind, d, 0x10)); assert.deepEqual([...read(u, kind)], [...d], `${kind} ${k}`); }
  });
  test(`${N}: a stored sound loads by its number; VIBRATO AND CHORUS [ON] keeps it after power-off`, opts, () => {
    const p = boot(), { u } = p, d = R.init(), n = 2 * T.perBank + 4; d[T.organ] = 2; d[T.fx + 10] = 77;
    if (!big) { const s = S.init(); s[T.midi + 9] = 1; send(u, T.write('system', s, 0x10)); }
    send(u, T.write('registration', d, 0x10, n)); assert.deepEqual([...read(u, 'registration', n)], [...d]); assert.match(p.lights().split(' ~ ')[1], /[1-9a-f]/, 'lights blink');
    const before = read(u, 'registration'); send(u, R.slots.recall(2, 4, ctx), 3e6); assert.notDeepEqual([...before], [...d]); assert.deepEqual([...read(u, 'registration')], [...d]);
    const f = p.b.flashWrites; p.press(KEY.vibrato, 1.5e6, 4e7); assert.ok(p.b.flashWrites > f, 'the flash is written');
    assert.deepEqual([...read(again(p).u, 'registration', n)], [...d]);
  });
  test(`${N}: program changes load nothing while their switch is off`, opts, () => {
    const { u } = boot(), s = S.init(); s[T.midi + 9] = 0; send(u, T.write('system', s, 0x10)); const was = read(u, 'registration'); send(u, R.slots.recall(1, 1, ctx), 3e6); assert.deepEqual([...read(u, 'registration')], [...was]);
  });
  test(`${N}: [WRITE] with a number keeps the system settings`, opts, () => {
    const p = boot(), { u } = p, d = S.init(); d[1] = 4; d[3] = 7; d[T.midi + 6] = 7; d[T.part.percussion.offset + 2] = 9; d[T.part.cabinet.offset + 2] = 44;
    send(u, T.write('system', d, 0x10)); p.combine([KEY.write], KEY.one); p.b.run(4e7); assert.deepEqual([...read(again(p).u, 'system')], [...d]);
  });
  test(`${N}: the buttons of the unit step through the values that the editor shows`, opts, () => {
    const p = boot(), { u } = p, at = (row, n) => intToAddr(T.part[row].address + n), steps = (key, a, n) => { const out = []; for (let i = 0; i < n; i++) { p.press(key); out.push(u.read(a, 1, 1e6)[0]); } return out; };
    assert.deepEqual(steps(KEY.wheel, at('organ', 24), 3), [1, 2, 0]); assert.deepEqual(steps(KEY.amp, at('effects', 6), 4), [1, 2, 3, 0]); assert.deepEqual(steps(KEY.reverb, at('effects', 11), 4), [2, 3, 0, 1]); assert.deepEqual(steps(KEY.dbeam, at('common', 4), 5), [1, 2, 3, 4, 0]);
    if (!big) assert.deepEqual(steps(KEY.input, at('common', 14), 3), [1, 2, 0]);
  });
  test(`${N}: the four wheel types, amp types and reverb types all work differently`, opts, () => {
    const { u } = boot();
    for (const [row, n, note] of [['organ', 24, 1], ['effects', 6, 0], ['effects', 11, 0]]) {
      const seen = new Set(), a = intToAddr(T.part[row].address + n);
      for (let v = 0; v < 4; v++) { start(); u.set(a, [(v + 1) % 4], 2e6); seen.add(note ? chip(u, () => { u.set(a, [v], 2e6); u.send([0x90, 60, 100], 3e6); }).join() : last(u, () => u.set(a, [v], 4e6))); }
      assert.equal(seen.size, 4, `${row} ${n}`);
    }
  });
  test(`${N}: ${big ? 'a part plays on its channel, with other tones, spring shock and drums' : 'the module has the organ and the spring shock, no other tones and no drums'}`, opts, () => {
    const p = boot(), { u } = p; byChannel(p); u.set([16, 0, 0, 8], [1, 4], 2e6); const s = p.save();
    const plays = (ch) => { s(); return chip(u, () => u.send([0x90 | ch, 60, 100], 2e6)).length > 0; };
    assert.deepEqual([0, 1, 2, 3, 4, 8, 9].map(plays), big ? [true, true, true, true, false, true, true] : [true, true, true, false, false, true, false]);
  });
  test(`${N}: the sounds behind the tones are read and written block by block`, opts, () => {
    const { u } = boot();
    const blocks = (kind, i, parts) => Uint8Array.from(parts.flatMap((p) => { const d = u.read(intToAddr(X.places[kind][i].at + p.address), p.size, 2e6); assert.equal(d.length, p.size, `${kind} ${p.fw}`); return d; }));
    if (big) {
      const names = [null, 'Rhodes 1', "'60s E.Piano", 'RD Strings 1', 'Jazz Scat a', 'Large Choir', 'D-50 Stack', null];
      names.forEach((name, n) => { u.set([16, 0, 0, 8], [1, n], 3e6); const d = u.read(intToAddr(X.places.patch[0].at), 12, 2e6); assert.equal(d.length ? String.fromCharCode(...d).trim() : null, name); });
      u.set([16, 0, 0, 8], [1, 1], 3e6);
    }
    X.places.patch.forEach((_, i) => {
      const was = blocks('patch', i, X.BUILT.patch.parts); if (i || !big) assert.equal(X.nameOf(was), 'SpringRev');
      for (const k of ['min', 'max']) { const d = all(P, k); send(u, X.writeParts('patch', d, 0x10, X.places.patch[i].at)); assert.deepEqual([...blocks('patch', i, X.BUILT.patch.parts)], [...d], `${i} ${k}`); }
    });
    if (!big) return;
    u.set([16, 0, 0, 9], [2], 3e6); u.set([16, 0, 0, 9], [1], 3e6); assert.equal(X.nameOf(blocks('patch', 0, X.BUILT.patch.parts)), 'Rhodes 1'); // another tone and back: the changes are gone
    const some = [0, 4, 91].map((n) => X.BUILT.rhythm.parts[n]); assert.equal(X.nameOf(blocks('rhythm', 0, some)), 'VK Pop Kit');
    const d = all(D, 'max'), base = X.places.rhythm[0].at; send(u, X.writeParts('rhythm', d, 0x10, base).filter((m) => { const a = (m[6] << 21 | m[7] << 14 | m[8] << 7 | m[9]) - base; return some.some((p) => a >= p.address && a < p.address + p.size); }));
    assert.deepEqual([...blocks('rhythm', 0, some)], some.flatMap((p) => [...d.slice(p.offset, p.offset + p.size)]));
  });
  test(`${N}: a note uses the wave of the patch: ${big ? 189 : 128} waves; the effects of a patch do not play`, opts, () => {
    const p = boot(), { u } = p, last = big ? 189 : 128; byChannel(p); if (big) u.set([16, 0, 0, 8], [1, 1], 4e6); p.b.run(1e7); const s = p.save();
    const w = P.params.filter((x) => x.wave === 'number' && x.section === (big ? 't1' : 't2'))[0], base = X.places.patch[0].at; assert.equal(w.dynamic(P.init(), {}, w).options.length, last + 1);
    const note = (msgs) => { s(); send(u, msgs); return chip(u, () => u.send([0x90 | (big ? 3 : 8), 60, 100], 3e6)); }, at = (n) => note([u.dt(intToAddr(base + w.address), [n >> 12, n >> 8 & 15, n >> 4 & 15, n & 15])]).find(([a]) => /3948$/.test(a.toString(16)))?.[1];
    const seen = new Set([1, 60, 100, last].map(at)); assert.equal(seen.size, 4); assert.ok(!seen.has(0) && !seen.has(undefined)); assert.equal(at(last + 1), 0);
    const plain = note([u.rq(intToAddr(base + 0x100), 1)]); for (const o of [0x100, 0x200, 0x300]) assert.deepEqual(note([u.dt(intToAddr(base + o), [2])]), plain);
  });
  test(`${N}: a whole message with a wrong header or sum changes nothing and gets no answer`, opts, async () => { const { u } = boot(); await headerCheck({ model: T.MODEL, obj: R, ctx, send: (m) => u.send(Array.from(m), 2e6) }); });
}
