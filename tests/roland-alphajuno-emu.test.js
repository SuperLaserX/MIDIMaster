// The Alpha Juno family's editors against the units' own operating systems (Alpha Juno 1 v2.6, Alpha Juno 2 v2.5, HS-80 v5.0,
// MKS-50 v1.02), run in tools/roland/juno/board.mjs: every value of every setting, the display's texts, whole sounds in and
// out, dumps and single stores, the presets. Skipped without the EPROM images.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JunoBoard, messages, image, present } from '../tools/roland/juno/board.mjs';
import * as M from '../js/devices/defs/roland-alphajuno-data.js';
import { paramRange, writeParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const JUNOS = { ju1: 'roland-alphajuno1', ju2: 'roland-alphajuno2', hs80: 'roland-hs80' };
const load = async (id) => (await import(`../js/devices/defs/${id}.js`)).default;
const skip = (m) => (present(m) ? false : 'no EPROM image');
const ctx = { channel: 0 };
/** The tone being played, out of the unit's working memory, in the form of a memory record. */
const live = (u) => { const r = u.iram(0x2f, 35), out = new Uint8Array(31), top = r.slice(0, 3); out.set(r.slice(4, 7)); for (let i = 0; i < 24; i++) out[3 + i] = r[7 + i] & 127 | (top[i >> 3] >> (7 - (i & 7)) & 1) << 7; for (let i = 0; i < 4; i++) out[27 + i] = r[31 + i] & 63 | (r[3] >> 2 * i & 3) << 6; return M.unpackTone(out); };
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : M.upTo(max - min + 1).map((i) => min + i); };
let seed = 7; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
const random = (params, init, nameAt) => { const d = init(); for (const p of params) { const v = values(p); writeParam(d, p, v[rnd(v.length)]); } for (let i = 0; i < 10 && nameAt; i++) d[nameAt + i] = rnd(64); return d; };
const tones = (n) => M.upTo(n).map(() => random(M.PARAMS, M.initTone, 36));
const bytes = (list) => Uint8Array.from(list.flatMap((m) => Array.from(m)));

function juno(model, ram) {
  const u = new JunoBoard(model, { ram }), q = model === 'ju1' ? 8 : 0; u.boot(); u.press(q, 0); u.run(100); u.cpu.iram[0x28] &= ~0x20; // MIDI EXCL on
  /** WRITE and data transfer held, a number pressed. */
  u.transfer = (n) => { for (const k of [{ [q + 2]: 0x80 }, { [q + 2]: 0x80, [q + 3]: 8 }, { [q + 2]: 0x80, [q + 3]: 8, [q + 1]: 1 << (n - 1) }, {}]) { u.keys = k; u.run(150); } return u; };
  u.q = q; return u;
}

for (const [model, id] of Object.entries(JUNOS)) {
  test(`${model}: every value of every setting, whole tones, the panel's choice`, { skip: skip(model) }, async () => {
    const def = await load(id), tone = def.objects[0], ram = new Uint8Array(0x800), mem = tones(64); mem.forEach((d, i) => ram.set(M.packTone(d), 31 * i));
    const u = juno(model, ram); let d = mem[0]; assert.deepEqual(live(u), d, 'a tone loaded from the memory');
    for (const p of M.PARAMS) for (const v of values(p)) { d = d.slice(); writeParam(d, p, v); u.send(tone.sendParam(p, v, d, ctx)); u.run(5); assert.deepEqual(live(u), d, `${p.key} ${v}`); }
    for (const t of tones(12)) { u.send(tone.sendAll.build(t, ctx)); u.run(30); assert.deepEqual(live(u), t); }
    for (const i of [1, 7]) { u.out.length = 0; u.press(u.q + 1, i); u.run(200); const [m] = messages(u.out); assert.deepEqual(tone.receive(Uint8Array.from(m), tone.init(), ctx), mem[i], 'the tone chosen on the panel'); }
    u.send(def.objects[1].sendAll.build([99, 88], ctx).flat()); u.run(30); assert.deepEqual([...u.iram(0x6c, 2)], [88, 99], 'portamento, modulation');
  });
  test(`${model}: MIDI EXCL is off from the factory; WRITE held and MIDI FUNC. keeps it on`, { skip: skip(model) }, () => {
    const u = new JunoBoard(model), q = model === 'ju1' ? 8 : 0, show = () => { u.press(q + 2, 3); u.run(100); return u.lcd(); }; u.boot(); u.press(q, 0); u.run(100);
    let l; while (!(l = show()).includes('EXCL')); assert.equal(l, 'MIDI EXCL  = OFF');
    u.cpu.iram[0x27] = u.cpu.iram[0x27] & 0x7f | 0x60; u.cpu.sfr[0x28] |= 4; u.run(50); assert.equal(u.lcd(), 'MIDI EXCL  =  ON'); // one step of the dial
    for (const k of [0x80, 0x88, 0]) { u.keys = { [q + 2]: k }; u.run(100); } assert.equal(u.mem(0x67e1, 1)[0], 0); assert.equal(u.iram(0x28)[0] & 0x20, 0);
  });
  test(`${model}: a dump out, one tone in, the whole memory in, the presets`, { skip: skip(model) }, async () => {
    const def = await load(id), tone = def.objects[0], ram = new Uint8Array(0x800), mem = tones(64); mem.forEach((d, i) => ram.set(M.packTone(d), 31 * i));
    const u = juno(model, ram); u.out.length = 0; u.transfer(1); assert.equal(u.lcd(), 'Bulk Dump MIDI.o'); u.run(10500);
    const all = messages(u.out); assert.equal(all.length, def.panelDump.expect); assert.deepEqual(def.libraryItems(all).map((x) => x.data), mem);
    assert.deepEqual(all, M.bulkOf(0, 'tone', mem), 'byte for byte as built here');
    const one = tones(1)[0], v = juno(model, ram); v.transfer(2); assert.equal(v.lcd(), 'Bulk Load MIDI.o');
    v.send(bytes(tone.slots.store(0, 37, ctx, one))); v.run(200); assert.match(v.lcd(), /END/);
    const want = ram.slice(0, 1984); want.set(M.packTone(one), 37 * 31); assert.deepEqual(v.mem(0x6000, 1984), want, 'only its own place');
    v.run(2500); v.send(tone.slots.recall(0, 37, ctx)); v.run(100); assert.deepEqual(live(v), one, 'it plays again by itself');
    const w = juno(model); w.transfer(2); w.send(bytes(all)); w.run(6000); assert.match(w.lcd(), /END/); assert.deepEqual(w.mem(0x6000, 1984), ram.slice(0, 1984));
    const rom = M.findPresets(image(model)); assert.ok(rom);
    for (let i = 0; i < 64; i++) { w.send(tone.slots.recall(1, i, ctx)); w.run(40); const want = M.unpackTone(rom.subarray(31 * i, 31 * i + 31)); want[35] = 2; assert.deepEqual(live(w), want, `preset ${i} (bends by the unit's PRESET BEND)`); }
  });
}

test('the display\'s texts: Alpha Juno 2 and MKS-50', { skip: skip('ju2') || skip('mks50') }, () => {
  const text = (p, v) => (p.options ? { chorus: ['OFF', ' ON'] }[p.key]?.[v] ?? (/^(range|pulse|saw|sub)$/.test(p.key) ? p.options[v][1] : null) : String(v).padStart(2, '0'));
  const at = new Map();
  const u = juno('ju2'); u.press(2, 4); u.press(2, 5); // PARAM, VALUE
  const m = new JunoBoard('mks50').boot({ 2: 0x88 }); m.boot(); m.press(1, 4); m.press(0, 2); m.press(0, 3); // tone, parameters
  for (const b of [u]) for (let k = 0; k < 36; k++) {
    const show = () => { b.cpu.iram[0x7d] = k | 0x80; b.cpu.iram[0x27] &= ~0x20; b.cpu.sfr[0x28] |= 4; b.run(14); return b.lcd(); };
    // which setting it is: the one whose value changes what is shown
    const p = M.PARAMS.find((x) => { if (at.has(x.key)) return false; const seen = [0, 1].map((i) => { b.send(M.iprMsg(0, 'tone', x.number, values(x)[i] << (x.shift ?? 0))); b.run(6); return show(); }); return seen[0] !== seen[1]; });
    assert.ok(p, `item ${k}`); at.set(p.key, k);
    assert.equal(String.fromCharCode(...b.rom.slice(0x2d1e + 8 * k, 0x2d26 + 8 * k)).trim(), p.label.replace(/ mode$/, ''));
    for (const v of values(p)) { const want = text(p, v); if (want == null) continue; b.send(M.iprMsg(0, 'tone', p.number, v << (p.shift ?? 0))); b.run(6); assert.ok(show().endsWith(want), `${p.key} ${v}: ${show()}`); }
  }
  assert.equal(at.size, 36);
  // the MKS-50's patch settings
  const w = new JunoBoard('mks50').boot({ 2: 0x88 }); w.boot(); w.press(0, 2);
  const item = (i) => { w.cpu.iram[0x78] = 0x80 | i; w.run(12); return w.lcd(); };
  const ITEMS = { volume: 0, mod: 1, porta: 2, portaTime: 3, shift: 4, detune: 5, low: 6, high: 7, midiAFTER: 8, midiBENDER: 9, midiEXCL: 10, midiHOLD: 11, midiMOD: 12, midiVOLUME: 13, midiPORTA: 14, monoBend: 15, chord: 16, assign: 17 };
  const squeeze = (s) => s.replace(/[ =.]/g, '').toUpperCase();
  for (const p of M.patchParams(() => '')) {
    if (p.key === 'tone') continue;
    for (const v of values(p)) {
      const d = M.initPatch(); writeParam(d, p, v); w.cpu.iram[0x22] = 0; w.send(M.iprMsg(0, 'patch', p.offset, d[p.offset])); w.run(20);
      const shown = squeeze(item(ITEMS[p.key])), label = squeeze(p.label), mine = squeeze(p.options ? p.options.find(([x]) => x === v)[1] : String(v)).replace(/\(.*/, '').replace('CM(CHORDMEMORY)', 'CM');
      assert.ok(shown.startsWith(label) || label.startsWith(shown.slice(0, 8)), `${p.key}: ${shown}`);
      assert.equal(shown.slice(label === 'CHORDMEM' ? 10 : label.length).replace(/^0(?=\d)/, ''), mine.replace(/^0(?=\d)/, ''), `${p.key} ${v}: ${shown}`);
    }
  }
});

test('MKS-50: settings, patches, chords, dumps and stores of every group', { skip: skip('mks50') }, async () => {
  const def = await load('roland-mks50'), [patch, tone, chord] = def.objects, u = new JunoBoard('mks50').boot({ 2: 0x88 }); u.boot();
  const now = () => live(u).slice(0, 36), set = (x) => x.slice(0, 36); // (it keeps the name elsewhere)
  let d = M.unpackTone(u.mem(0xe000, 31)); assert.deepEqual(now(), set(d), 'the factory tone a11');
  for (const p of M.PARAMS) for (const v of values(p)) { d = d.slice(); writeParam(d, p, v); u.send(tone.sendParam(p, v, d, ctx)); u.run(8); assert.deepEqual(now(), set(d), `${p.key} ${v}`); }
  assert.ok(M.upTo(128).every((i) => !(u.mem(0xf000 + 21 * i + 9, 1)[0] & 0x10)), 'MIDI EXCL is on in every factory patch');
  // memory protect off, the three TX ... APR on
  u.press(0, 0); for (const i of [9, 8, 7, 6]) { u.cpu.iram[0x78] = 0x80 | i; u.run(30); u.press(0, 3); } u.press(0, 0);
  const group = (op, type) => { u.press(0, 1); u.cpu.iram[0x71] = 0x80 | op << 4 | type; u.run(60); const l = u.lcd(); u.out.length = 0; u.press(1, 1); return l; }, back = () => { u.run(700); u.press(1, 2); u.press(0, 4); u.run(100); };
  const place = { tone: [0xe000, 31], patch: [0xf000, 21], chord: [0xfe90, 6] }, wrote = {};
  for (const [type, [kind, bank, name]] of [['tone', 0, 'T-a'], ['tone', 1, 'T-b'], ['patch', 0, 'P-A'], ['patch', 1, 'P-B'], ['chord', 0, 'CM ']].entries()) {
    const K = M.KIND[kind], obj = def.objects.find((o) => o.key === kind), [base, size] = place[kind], from = base + 64 * bank * size;
    const holds = () => M.upTo(K.group).map((i) => K.unpack(u.mem(from + size * i, size)));
    const params = { tone: M.PARAMS, patch: M.patchParams(() => ''), chord: M.CHORD_PARAMS }[kind], fresh = M.upTo(K.group).map(() => { const x = random(params, obj.init, kind === 'chord' ? 0 : K.size - 10); if (kind === 'patch') x[9] &= ~0x10; return x; });
    assert.equal(group(3, type), `Bulk*Load  [${name}]`); u.run(200); u.send(bytes(M.bulkOf(0, kind, fresh))); u.run(kind === 'chord' ? 500 : 6500); assert.match(u.lcd(), /END/, name); assert.deepEqual(holds(), fresh, name); back();
    assert.equal(group(1, type), `Bulk*Dump  [${name}]`); u.run(kind === 'chord' ? 900 : 10500); const out = messages(u.out); assert.deepEqual(def.libraryItems(out).map((x) => x.data), fresh); assert.equal(out.length, kind === 'chord' ? 1 : 16); back();
    if (kind !== 'chord') { const one = random(params, obj.init, K.size - 10); if (kind === 'patch') one[9] = 0; group(3, type); u.run(200); u.send(bytes(obj.slots.store(bank, 21, ctx, one))); u.run(200); assert.match(u.lcd(), /END/); fresh[21] = one; assert.deepEqual(holds(), fresh); back(); }
    wrote[`${kind}${bank}`] = fresh;
  }
  // patches chosen by program change play their tone; a tone put into the patch; whole patches and chords in
  const toneAt = (i) => wrote[`tone${i >> 6}`][i & 63];
  for (const i of [3, 70, 127]) { u.send(patch.slots.recall(i >> 6, i & 63, ctx)); u.run(150); assert.deepEqual(now(), set(toneAt(wrote[`patch${i >> 6}`][i & 63][0])), `patch ${i}`); }
  for (const i of [5, 99]) { u.send(tone.slots.recall(i >> 6, i & 63, ctx)); u.run(150); assert.deepEqual(now(), set(toneAt(i)), `tone ${i}`); }
  const p = M.setName(Object.assign(M.initPatch(), { 0: 40, 3: 77, 7: 88 }), 13, 'Sent whole'), c = Uint8Array.from([60, 64, 67, 72, 36, M.OFF]);
  u.send(patch.sendAll.build(p, ctx)); u.run(200); assert.deepEqual(now(), set(toneAt(40)), 'a patch sent brings its tone'); assert.deepEqual([...u.iram(0x62, 4)], [40, 16, 113, 77]);
  u.send(chord.sendAll.build(c, ctx)); u.run(100);
  u.out.length = 0; u.press(2, 2); u.press(2, 3); u.run(400); const got = messages(u.out).map((m) => M.parse(m));
  assert.deepEqual(got.map((x) => `${x.op} ${x.kind}`).filter((x, i, all) => all.indexOf(x) === i).sort(), ['apr chord', 'apr patch', 'apr tone']);
  const chosen = got.filter((x) => x.kind === 'patch').at(-1).data, all = [...wrote.patch0, ...wrote.patch1], k = all.findIndex((x) => x.every((v, i) => v === chosen[i])); assert.ok(k >= 0, 'the patch chosen on the panel');
  assert.deepEqual(got.filter((x) => x.kind === 'tone').at(-1).data, toneAt(chosen[0])); assert.deepEqual(got.filter((x) => x.kind === 'chord').at(-1).data, wrote.chord0[chosen[11]]);
});
