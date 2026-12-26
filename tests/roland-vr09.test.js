// Roland VR-09 and VR-730: one editor (roland-vr09-stage.js) with its simulator. What the units' own OS does with the messages: roland-vr09-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDt1, addrToInt, dt1, intToAddr } from '../js/core/midi/roland.js';
import { readParam } from '../js/core/model/memmap.js';
import { connect } from './helpers/roland-ckp.js';
import vr09 from '../js/devices/defs/roland-vr09.js';
import vr730 from '../js/devices/defs/roland-vr730.js';
import vr700 from '../js/devices/defs/roland-vr700.js';

const KEYS = [0x62], SYNTH = [0, 0, 0x71], hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' '), list = (m) => (!m.length ? [] : typeof m[0] === 'number' ? [m] : m);
for (const [uid, model, def] of [['roland-vr09', 'VR-09', vr09], ['roland-vr730', 'VR-730', vr730]]) {
  const T = def._test, ctx = { deviceId: 0x10, channel: 3, data: {}, loaded: new Set(), names: {}, settings: {} }, obj = (k) => def.objects.find((o) => o.key === k), S = obj('sound'), Y = obj('settings'), O = obj('tone');
  const par = (o, group, label, section) => { const p = o.params.find((x) => x.group === group && x.label === label && (!section || x.section === section)); assert.ok(p, `${group} ${label}`); return p; };
  const get = (p, d) => (p.get ? p.get(d) : p.read ? p.read(d) : p.addresses ? d[p.offset] : readParam(d, p)), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

  test(`${model}: connecting loads what plays; the synth tone is that of the first part with one`, async () => {
    const { g, errors, api } = await connect(def, uid, model);
    assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['settings', 'sound']);
    const d = await O.fetch(api('tone')); assert.equal(O.name(d).trim(), 'JP8 Brass'); assert.equal(T.target.part, 0);
    const e = await O.slots.fetch(api('tone'), 2, 1); assert.equal(O.name(e).trim(), T.EDITABLE[2].tones[1].name); assert.equal(T.BUILT.sound.tones.us.get(g.ctx.data.sound), T.EDITABLE[2].tones[1].v);
    // a part with a piano is refused in words, and a whole send gives it a synth tone first
    O.target.set('2'); await assert.rejects(O.fetch(api('tone')), /upper piano part is off/);
    const l = T.sendTone(d, { ...ctx }); assert.equal(l.length, 6); assert.deepEqual(l.slice(0, 2).map((m) => hex(m.slice(0, 8))), ['f0 41 10 62 12 01 01 01', 'f0 41 10 62 12 01 01 00']); O.target.set('0');
    g.destroy();
  });

  test(`${model}: every byte has one parameter, in range and in its list, with a text of its own`, () => {
    for (const o of [S, Y, O]) {
      const d = o.init(), seen = new Uint8Array(o.size), labels = new Set();
      for (const p of o.params) {
        if (!p.shared) for (let i = 0; i < (p.nibbles || p.addresses?.length || 1); i++) seen[p.offset + i]++;
        const q = shown(p, d), v = get(p, d); assert.ok(p.label && p.group && p.section && !/undefined|null/.test(p.label + p.group + (p.help ?? '')), p.key);
        assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max, `${p.key} ${p.group} ${p.label} ${v}`);
        if (q.options) assert.ok(q.options.every(([, s]) => s && !/undefined|null/.test(s)), p.key);
        if (q.format) for (const x of [q.min, v, q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${p.key} ${x}`);
        if (p.group !== 'Name') { const k = `${p.section}|${p.group}|${p.label}`; assert.ok(!labels.has(k), k); labels.add(k); }
      }
      const kept = o === O ? new Set(T.BUILT.tone.fixed.flatMap(([at, n]) => Array.from({ length: n }, (_, i) => at + i))) : new Set();
      assert.deepEqual([...seen].flatMap((n, i) => (n === (kept.has(i) ? 0 : 1) ? [] : [i])), [], o.key);
    }
  });

  test(`${model}: every byte goes alone, but for a tone and the reverb type; nothing leaves the known addresses`, () => {
    const known = new Map([...T.BUILT.sound.fields, ...T.BUILT.settings.fields].map((f) => [f.address, f]));
    for (const o of [S, Y]) { const d = o.init(); for (const p of o.params) for (const m of list(p.send(get(p, d), ctx, d))) {
      const x = parseDt1(Uint8Array.from(m), KEYS, 3), a = addrToInt(x.addr); assert.ok(x.ok); assert.equal(x.data.length, a === 0 ? 2 : p.program || p.label === 'Tone group' ? 3 : 1, `${p.group} ${p.label}`);
      x.data.forEach((_v, i) => assert.ok(known.has(a + i), p.key)); assert.equal(def.skipOnSend(m), null);
    } }
    for (const o of [S, Y, O]) assert.equal(o.sendAll.memory, false);
    for (const a of [[0, 0, 0x34], [0x0f, 0, 0x10], [1, 0, 1], [2, 0, 2]]) assert.match(def.skipOnSend(dt1(KEYS, 16, a, [1])), /does not know/);
    assert.match(def.skipOnSend(dt1(SYNTH, 16, [0x0f, 0, 0, 0], [1])), /does not know/); const m = T.writeParts('settings', Y.init(), 16)[0].slice(); m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
  });

  test(`${model}: the tones come first in a whole send, then which parts sound`, () => {
    const kinds = T.writeParts('sound', S.init(), 16).map((m) => { const x = parseDt1(Uint8Array.from(m), KEYS, 3); return x.addr[0] === 1 && x.addr[2] === 1 ? 'tone' : x.addr[0] && !x.addr[2] ? 'part' : 'rest'; });
    assert.deepEqual([kinds.lastIndexOf('tone'), kinds.indexOf('part'), kinds.lastIndexOf('part'), kinds.indexOf('rest')], [8, 9, 18, 19]);
  });

  test(`${model}: files give back what was sent; an answer of the unit does not overwrite what it does not report`, () => {
    const d = S.init(); d[par(S, 'Upper synth', 'Cutoff').offset] = 99; d[par(S, 'Drums', 'Volume').offset] = 12; par(S, 'Reverb', 'Type').set(d, 19); par(S, 'Upper piano', 'Tone').set(d, T.EDITABLE.find((g) => g.tones.length > 5).tones[3].v);
    const msgs = T.writeParts('sound', d, 16).map((m) => Uint8Array.from(m)); assert.deepEqual([...S.fromSyx(msgs)], [...d]);
    const block = Uint8Array.from(dt1(KEYS, 16, [1, 3, 0], new Array(0x5d).fill(0))); assert.equal(S.receive(block, d, ctx)[par(S, 'Upper synth', 'Cutoff').offset], 99);
    const y = Y.init(), beam = par(Y, 'D-Beam and N.Control', 'D-Beam'); y[beam.offset] = 25; const say = (v) => Y.receive(Uint8Array.from(dt1(KEYS, 16, [0, 0, 0x3e], [v])), y, ctx)[beam.offset]; assert.deepEqual([say(7), say(1), say(0)], [25, 1, 0]);
    const t = O.init(); assert.deepEqual([...O.fromSyx(T.writeParts('tone', t, 16, T.SLOTS[4].at).map((m) => Uint8Array.from(m)))], [...t]);
    assert.deepEqual(def.libraryItems([...msgs, ...T.writeParts('settings', y, 16), ...T.writeParts('tone', t, 16, T.SLOTS[4].at)].map((m) => Uint8Array.from(m))).map((i) => i.key), ['sound', 'settings', 'tone ls']);
  });

  test(`${model}: a sound to the shared format and back, and an organ of the VR-700`, () => {
    const d = S.init(); par(S, 'Upper synth', 'Part'); d[par(S, 'Upper synth', 'Part').offset] = 0; const c = S.toCommon(d), back = S.fromCommon(c, S.init()); assert.deepEqual([...back.data], [...d]);
    delete c.extra; const again = S.fromCommon(c, S.init()).data; for (const p of S.params.filter((x) => x.group === 'Drawbars' && x.label.startsWith('Upper'))) assert.equal(again[p.offset], d[p.offset]); assert.equal(par(S, 'Upper synth', 'Tone').get(again), par(S, 'Upper synth', 'Tone').get(d));
    const v = vr700.objects.find((o) => o.key === 'favorite'), organ = S.fromCommon(v.toCommon(v.init()), S.init()); assert.equal(organ.data[par(S, 'Organ', 'Organ').offset], 0); assert.ok(organ.report.mapped.includes('Drawbars'));
    const t = O.init(); t[12] = 77; assert.deepEqual([...O.fromCommon(O.toCommon(t), O.init()).data], [...t]);
  });

  test(`${model}: only values with a meaning leave the editor`, () => {
    const d = new Uint8Array(S.size).fill(127), e = T.safe('sound', d); for (const p of S.params) { const q = p.dynamic && !p.program ? shown(p, e) : p, v = get(p, e); assert.ok(p.program || (q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max), `${p.group} ${p.label} ${v}`); }
    const t = T.safe('tone', new Uint8Array(O.size).fill(127)); for (const p of O.params) { const v = get(p, t); assert.ok(v >= p.min && v <= p.max, `${p.key} ${v}`); }
  });
}

test('VR-09 and VR-730: the identity tells them apart; the VR-730 has 23 tones more', () => {
  const id = (n) => Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x62, 0, n, 6, 0, 1, 0, 0, 0xf7]); assert.deepEqual([vr09, vr730].map((d) => [1, 2].map((n) => d.identity(id(n)))), [[true, false], [false, true]]);
  const names = (d) => d._test.groups.flatMap((g) => g.tones.map((t) => t.name)); assert.equal(names(vr730).length - names(vr09).length, 23); assert.ok(names(vr730).includes('D50 Fantasia') && !names(vr09).includes('D50 Fantasia'));
  assert.deepEqual(intToAddr(vr09._test.SLOTS[0].at), [0x19, 0x41, 0, 0]);
});
