// Roland PMA-5: the messages of its manual, its tone and drum set lists, the demo unit, songs and styles. No unit was used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { GS, BULKS, OWN_MODEL } from '../js/devices/defs/roland-pma5.js';
import mk2 from '../js/devices/defs/roland-sc55mk2.js';
import { TONES, SETS } from '../js/devices/defs/roland-pma5-data.js';
import { dt1, parseDt1 } from '../js/core/midi/roland.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const ctx = { deviceId: 0x10, channel: 0 };
const obj = (k) => def.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);

test('the examples of the manual', () => {
  const sys = obj('gsSystem'); const d = sys.init(); const p = sys.params.find((x) => x.key === 'revMacro');
  writeShown(d, p, 2, ctx);
  assert.equal(hex(sys.sendParam(p, 2, d, ctx)), 'f0 41 10 42 12 40 01 30 02 0d f7'); // reverb Room 3
  const parts = obj('gsParts'); const e = parts.init(); const scale = parts.params.filter((x) => x.section === 'b1' && /^Tuning /.test(x.label));
  [0x3a, 0x6d, 0x3e, 0x34, 0x0d, 0x38, 0x6b, 0x3c, 0x6f, 0x40, 0x36, 0x0f].forEach((v, i) => writeShown(e, scale[i], v, ctx));
  assert.match(hex(parts.sendParam(scale[0], 0x3a, e, ctx)), /^f0 41 10 42 12 40 11 40 3a 6d 3e 34 0d 38 6b 3c 6f 40 36 0f [0-9a-f]{2} f7$/); // the Arabian scale on part 1
});

test('lists: 306 tones, 16 drum sets', () => {
  assert.equal(TONES.flat().length, 306);
  assert.deepEqual(TONES[126 - 1].at(-1), [64, 'Random']); assert.deepEqual(TONES[88 - 1][1], [64, 'Big & Raw']);
  const at = (pc, n) => new Map(SETS.find(([x]) => x === pc)[2]).get(n);
  assert.deepEqual([[0, 36], [0, 87], [24, 52], [25, 42], [48, 53], [56, 39], [56, 84], [64, 18], [64, 87], [88, 40], [96, 38], [104, 50]].map(([p, n]) => at(p, n)),
    ['Kick 1', 'Open Surdo', 'Reverse Cymbal', '808 CHH', 'Timpani F', 'High Q', 'Bubble', 'Bass Slide', 'Open Surdo', '909 Snare', 'Real Snare', 'Brush High Tom1']);
  assert.equal(at(0, 26), undefined); assert.equal(SETS.length, 16);
});

test('only addresses of the manual go out', () => {
  const ok = ([a, b, c]) => (a === 0x40 && b === 0 && [0, 4, 5, 6, 0x7f].includes(c)) || (a === 0x40 && b === 1 && (c === 0x10 || (c >= 0x30 && c <= 0x36) || (c >= 0x38 && c <= 0x3f)))
    || (a === 0x40 && b >= 0x10 && b < 0x20 && (c <= 0x23 || (c >= 0x30 && c <= 0x37) || c === 0x40)) || (a === 0x40 && b >= 0x20 && b < 0x30 && c <= 0x5a && (c & 15) <= 10) || (a === 0x41 && b < 0x20 && (b & 15) <= 8) || a === 0x48 || a === 0x49;
  for (const o of def.objects) {
    for (const p of o.params.filter((x) => x.wire && !x.hidden)) assert.ok(ok(p.wire.addr), `${o.key} ${p.key} ${hex(p.wire.addr)}`);
    for (const m of list(o.sendAll.build(o.init(), ctx))) assert.ok(ok(m.slice(5, 8)), hex(m.slice(5, 8)));
    assert.equal(o.sendAll.memory, false);
  }
});

test('every setting reaches the demo unit and comes back', () => {
  for (const o of def.objects) {
    const sim = def.simulate(); const d = o.init();
    const area = { gsParts: 'parts', gsDrums: 'drums', gsSystem: 'system' }[o.key];
    let n = 0;
    for (const p of o.params.filter((x) => x.wire && !x.hidden && !x.readOnly && !['Tone', 'Drum part'].includes(x.label) && !x.key.startsWith('reserve'))) {
      const v = { ...p, ...p.dynamic?.(d, ctx) }; const r = paramRange(v);
      for (const x of v.options ? [v.options[0][0], v.options.at(-1)[0]] : [r.min, r.max]) { if (!writeShown(d, p, x, ctx)) continue; list(o.sendParam(p, x, d, ctx)).forEach((m) => sim.handle(Uint8Array.from(m))); assert.equal(readParam(sim.state.gs[area], p), readParam(d, p), `${p.key} ${x}`); n++; }
    }
    assert.ok(n > 30, `${o.key} ${n}`);
    const back = o.fromSyx(list(o.sendAll.build(d, ctx)));
    assert.ok(back && back.length === o.size);
  }
});

test('ranges of the manual: bend 0 to 24 semitones, tone settings -50 to +50', () => {
  const p = (l) => obj('gsParts').params.find((x) => x.section === 'b1' && x.label === l);
  assert.deepEqual([paramRange(p('Pitch bend: Pitch')), paramRange(p('Cutoff freq.'))].map((r) => [r.min, r.max]), [[0x40, 0x58], [0x0e, 0x72]]);
  assert.ok(p('Receive bank select'));
  assert.ok(!obj('gsSystem').params.some((x) => !x.hidden && x.key === 'sys20') && !obj('gsSystem').nameField);
});

test('sets of the PMA-5: names without values', () => {
  assert.equal(GS.kitValues(64), null); assert.equal(GS.kitValues(0).length, 908);
  const sim = def.simulate();
  sim.handle(Uint8Array.from(dt1([0x42], 0x10, [0x40, 0x10, 0], [0, 64])));
  assert.equal(sim.state.gs.parts[1], 64);
});

test('identity in both modes', () => {
  assert.ok(def.identity([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x42, 0, 0x0c, 1, 0, 0, 0, 0, 0xf7]));
  assert.ok(def.identity([0xf0, 0x7e, 0x10, 6, 2, 0x41, 5, 1, 0, 0, 0, 6, 0, 0, 0xf7]));
  assert.ok(!def.identity([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x42, 0, 0, 1, 0, 0, 0, 0, 0xf7]));
});

test('songs and styles: asked for, kept and sent back as they are', () => {
  assert.equal(hex(def.requests[0].bytes(ctx)), 'f0 41 10 00 05 11 00 00 00 00 00 00 00 00 00 f7');
  assert.deepEqual(BULKS.map(([, a]) => a[1]), [0, 0x10, 0x20, 0x40]);
  assert.equal(hex(def.requests.find((r) => r.label.startsWith('Song 20')).bytes(ctx)).slice(18, 29), '00 11 00 13');
  const own = [dt1(OWN_MODEL, 0x10, [0, 0x10, 0, 0], [1, 2]), dt1(OWN_MODEL, 0x10, [0, 0x20, 0, 0], [3])].map((m) => Uint8Array.from(m));
  assert.ok(own.every((m) => def.recognise(m) && !mk2.recognise(m) && def.describe(m) && def.gapAfter(m) === 60));
  const items = def.libraryItems([...own, ...list(obj('gsParts').sendAll.build(obj('gsParts').init(), ctx)).map((m) => Uint8Array.from(m))]);
  assert.deepEqual(items.map((x) => x.key), ['gsParts', 'bulk']); assert.deepEqual(items[1].msgs, own);
  for (const s of def.fullDump) { const r = def.simulate().handle(Uint8Array.from(s.bytes(ctx))); assert.ok(r?.length && s.accept(Uint8Array.from(r[0])), s.label); }
  assert.ok(parseDt1(own[0], OWN_MODEL, 4).ok);
});

test('Head Library: the data back; from and to a Sound Canvas', () => {
  for (const o of def.objects) {
    const c = o.toCommon(o.init(), ctx); assert.deepEqual([...o.fromCommon(c, o.init()).data], [...o.init()], o.key);
    const other = mk2.objects.find((x) => x.key === o.key);
    assert.equal(o.fromCommon(other.toCommon(other.init(), ctx), o.init()).data.length, o.size);
    assert.equal(other.fromCommon(c, other.init()).data.length, o.size);
  }
});
