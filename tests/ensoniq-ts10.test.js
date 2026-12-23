// Ensoniq TS-10 and TS-12 (js/devices/defs/ensoniq-ts*.js): programs, options, effects, live edits, Store, presets, tracks,
// sequences, the translator. What the units' own OS makes of the messages is checked in ensoniq-ts10-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const C = await import('../js/devices/defs/ensoniq-ts-common.js');
const P = await import('../js/devices/defs/ensoniq-ts-params.js');
const Q = await import('../js/devices/defs/ensoniq-ts-sequences.js');
const { readParam, writeShown, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const ts10 = (await import('../js/devices/defs/ensoniq-ts10.js')).default, ts12 = (await import('../js/devices/defs/ensoniq-ts12.js')).default;
const ctx = { deviceId: 2, channel: 2, names: {} };
const [prog, preset, tracks] = ts10.objects;
const by = (o, k) => o.params.find((p) => p.key === k);
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const put = (d, p, v) => writeShown(d, p, v, ctx);
const ends = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : [min, max, Math.floor((min + max) / 2) || 0]; };
const cmd = (m) => Array.from(C.body(m));

test('every parameter reads what it writes, shows a text and has its page', () => {
  for (const obj of ts10.objects) {
    assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length, `${obj.key}: unique keys`);
    const groups = new Set(obj.layout.map((l) => l.group)), seen = new Set(), bases = [obj.init()];
    if (obj === prog) {
      for (const o of [P.PITCH_TABLE, P.LIST, P.MAP]) { const d = obj.init(); P.setOption(d, o); bases.push(d); }
      for (const c of [P.TRANSWAVE, 0]) { const d = obj.init(); for (let v = 0; v < 6; v++) P.setVoiceClass(d, v, c); bases.push(d); }
      const d = Uint8Array.from(bases[2]); for (let v = 0; v < 4; v++) P.setVoiceClass(d, v, P.WAVE_LIST); bases.push(d);
    }
    for (let e = 0; e < 74; e++) { const d = obj.init(); put(d, by(obj, 'fx'), e); bases.push(d); }
    for (const base of bases) for (const p of obj.params) {
      if (seen.has(p.key) || view(p, base).hidden) continue;
      assert.ok(groups.has(p.group) && obj.sections.some((s) => s.key === p.section), p.key);
      seen.add(p.key);
      for (const v of ends(view(p, base))) {
        const d = Uint8Array.from(base);
        put(d, p, v);
        assert.equal(readParam(d, p), v, `${obj.key} ${p.group} ${p.label} ${v}`);
        assert.notEqual(formatParam(view(p, d), v), '', p.label);
      }
    }
    assert.deepEqual(obj.params.filter((p) => !seen.has(p.key)).map((p) => p.key), [], obj.key);
  }
});

test('an option takes voices 5 and 6; the wave list and the drum map come with their class', () => {
  const d = prog.init();
  put(d, by(prog, 'option'), P.MAP);
  assert.ok(view(by(prog, 'v5vol'), d).hidden && !view(by(prog, 'dw35'), d).hidden && view(by(prog, 'pt60'), d).hidden);
  assert.deepEqual([d[P.MASKS], P.voiceWave(d, 0)[0]], [1, P.DRUM_MAP]);
  assert.equal(prog.kit.maps(d)[0].kit.notes.length, 61);
  assert.equal(prog.kit.param('map', 'da', 95).key, 'da95');
  assert.equal(prog.kit.param('map', 'da', 96), undefined);
  put(d, by(prog, 'option'), P.LIST);
  assert.ok(view(by(prog, 'v1class'), d).options.some(([c]) => c === P.WAVE_LIST) && !view(by(prog, 'v1class'), d).options.some(([c]) => c === P.DRUM_MAP));
  put(d, by(prog, 'option'), 0);
  assert.ok(!view(by(prog, 'v5vol'), d).hidden);
});

test('only the chosen effect\'s parameters show; a variation is offered as chosen, a dash only when changed', () => {
  const d = prog.init(), fx = by(prog, 'fx'), variation = by(prog, 'fxvar');
  assert.equal(fx.options.length, 74);
  for (const [e] of fx.options) {
    put(d, fx, e);
    assert.ok(prog.params.filter((p) => p.fx && !view(p, d).hidden).every((p) => p.fx.has(e)));
    assert.equal(readParam(d, variation), 0);
    assert.notEqual(view(variation, d).options[0][0], -1);
  }
  put(d, prog.params.find((p) => p.fx?.has(73) && p.max === 127), 3);
  assert.equal(readParam(d, variation), -1);
  assert.equal(view(variation, d).options[0][0], -1);
});

test('live messages: PITCH first, the effect button behind it, whole programs for what has no parameter; Store presses the buttons', () => {
  const d = prog.init(), send = (k, v) => { const p = by(prog, k); put(d, p, v); return asList(prog.sendParam({ ...p, ...view(p, d) }, v, d, ctx)); };
  assert.deepEqual(send('v3fc1key', -1).map(cmd), [[0, 0x1b], [0, 0x7b], [1, 2, 0x14, 2, 255, 255, 255]]);
  assert.deepEqual(send('v2delay', 5001).map(cmd).at(-1), [1, 1, 0x0b, 2, 255, 0x13, 0x89]);
  assert.deepEqual(send('v1semi', -5).map(cmd).slice(2), [[1, 0, 0x12, 1, 255, 0, 0], [1, 0, 0x12, 0, 255, 0, 0], [1, 0, 0x12, 1, 255, 255, 251]]);
  const mix = prog.params.find((p) => p.fx?.has(P.effectOf(d, P.EFFECT)));
  assert.deepEqual(send(mix.key, 1).map(cmd).slice(0, 4), [[0, 0x1b], [0, 0x7b], [0, 0x23], [0, 0x83]]);
  assert.ok(C.isProgram(send('fx', 9)[0]) && C.isProgram(send('v1low', 40)[0]) && C.isProgram(send('v6timbre', 4)[0]));
  assert.deepEqual(prog.slots.store(1, 47, ctx, d).map((m) => (C.isProgram(m) ? 'program' : cmd(m)[1])), [0x1b, 0x7b, 0x0a, 1, 0x61, 0x6a, 'program', 7, 0x15, 0x67, 0x75]);
  assert.ok(C.pauseAfter(C.button(0, 0x75)) >= 1500 && C.pauseAfter(C.button(0, 7)) >= 450 && C.pauseAfter(send('v1vol', 5).at(-1)) >= 30);
  assert.deepEqual(prog.slots.recall(3, 12, ctx), [[0xb2, 0x20, 3], [0xc2, 12]]);
  assert.deepEqual(preset.slots.recall(1, 12, ctx), [[0xb2, 0x20, 1], [0xc2, 72]]);
});

test('presets never carry a program bank that stops the unit; the status brings its flags; one track stays selected', () => {
  const p = preset.init(); p[19] = 0xff; p[61] = 0x7f;
  assert.deepEqual([C.body(C.presetFrame(0, p))[19], C.body(C.presetFrame(0, p))[61]], [0x87, 0x07]);
  const t = tracks.init();
  put(t, by(tracks, 't3status'), 4);
  assert.deepEqual([t[2 * 41 + 30], t[2 * 41 + 31]], [4, 0x55]);
  put(t, by(tracks, 't1layer'), 0);
  assert.equal(readParam(t, by(tracks, 't1layer')), 2);
  put(t, by(tracks, 't4layer'), 2);
  assert.deepEqual(Array.from(t.slice(492, 495)), [4, 1, 0]);
  assert.equal(formatParam(by(tracks, 't1program'), 121), 'R2 0-1 BUZZ-SOLO'.replace('BUZZ-SOLO', P.programOptions.label(121).slice(7)));
});

test('the simulator answers the editor: reads, live edits, Store, dumps, Branch Library items', async () => {
  for (const def of [ts10, ts12]) {
    const [pr, ps, tr] = def.objects, sim = def.simulate(), c = { deviceId: 0, channel: 0, names: {} };
    const tell = (out) => asList(out).flatMap((x) => sim.handle(Uint8Array.from(x)) || []).map((x) => Uint8Array.from(x));
    const now = (o) => o.decode(tell(o.request(c)).find(o.match));
    const d = now(pr);
    for (const [k, v] of [['v1fc1', 33], ['v2pan', -4], ['v1scale', -128], ['v1low', 40], ['v2oct', 2], ['v2semi', -3], ['v1class', 6], ['fx', 5], ['timbre', 7], ['pressure', 2]]) { const p = by(pr, k); put(d, p, v); tell(pr.sendParam({ ...p, ...view(p, d) }, v, d, c)); assert.deepEqual(now(pr), d, k); }
    pr.setName(d, 'Mine~');
    tell(pr.slots.store(1, 32, c, d));
    const dump = tell(def.fullDump[1].bytes(c)).find(C.isPrograms), items = def.libraryItems([dump]);
    assert.deepEqual([items.length, items[33].name, items[33].label], [61, 'MINE', 'Program U1 5-2']);
    assert.deepEqual(items[33].data, d);
    assert.ok(def.recognise(dump) && !def.recognise([0xf0, 0x0f, 0x05, 0, 0, 2, 1, 0xf7]));
    for (const s of def.fullDump) { const got = tell(s.bytes(c)); assert.ok(got.length && got.every(s.accept), s.label); assert.ok(typeof s.expect === 'number' || s.expect(got)); }
    for (const o of [ps, tr]) { const x = now(o); put(x, by(o, 't2channel'), 9); tell(o.sendParam(null, 0, x, c)); assert.deepEqual(now(o), x); }
    // one preset of 60: read, changed, written, read back; nothing written when it cannot be read
    const sent = [], g = { demo: true, ctx: c, setBusy() {}, client: { request: async (b, o) => { sent.push(b); return { raw: tell([b]).find((x) => o.match(null, x)) }; }, send: async (b) => { sent.push(b); tell([b]); } } };
    const q = ps.init();
    await C.storePreset({ g }, def._model, 1, 13, q);
    assert.deepEqual(C.presetIn(sim.state.presets[1], 13), q);
    assert.deepEqual(sent.map((x) => x[5]), [0, 6, 0]);
    // the sequencer
    const u = C.link(g, def._model), mem = await u.memory(), parts = Q.splitMemory(mem);
    parts.places[7] = parts.places[1]; const next = Q.joinMemory(parts);
    await u.writeMemory(next);
    assert.ok(C.sameMemory(await u.memory(), next) && !C.sameMemory(mem, next));
    await u.addPlace(parts.places[0]);
    assert.ok(Q.isSong(Q.splitMemory(await u.memory()).places[2]));
    g.client.request = async () => { throw new Error('no reply'); }; sent.length = 0;
    await assert.rejects(C.storePreset({ g }, def._model, 1, 13, q));
    assert.equal(sent.length, 0);
  }
});

test('sequences and songs: built, joined and split; songs keep their steps; a damaged memory is refused', async () => {
  const V = await import('../js/devices/defs/ensoniq-ts-sequences-view.js');
  const { readSmf } = await import('../js/core/midi/smf.js').then((m) => ({ readSmf: m.smfNotes }));
  const notes = [{ start: 0, end: 90, note: 60, velocity: 100, track: 0 }, { start: 400, end: 480, note: 64, velocity: 50, track: 11 }];
  const x = V.withNotes({ header: C.initHeader('ONE'), data: Q.buildData([], 0) }, notes, 99), seq = Q.decodePlace(x);
  assert.deepEqual([seq.name, seq.bars, seq.signature, seq.tempo, seq.notes.map((n) => [n.track, n.tick, n.note, n.length])], ['ONE', 2, '4/4', 99, [[0, 0, 60, 90], [11, 400, 64, 80]]]);
  assert.equal(readSmf(V.toSmf(x)).filter((n) => n.on).length, 2);
  const steps = [{ place: 1, repeats: 3, transpose: -7, tracks: 'PMTPPPPPPPPM' }];
  const mem = Q.joinMemory({ front: new Uint8Array(0xe00), places: Array.from({ length: 60 }, (_, i) => (i === 1 ? x : i === 5 ? { header: C.initHeader('S', true), data: Q.encodeSong(steps) } : null)), tail: new Uint8Array(38), room: 300000 });
  const back = Q.splitMemory(mem);
  assert.deepEqual(Q.decodeSong(back.places[5]), steps);
  assert.deepEqual(Q.joinMemory(back), mem);
  assert.throws(() => Q.splitMemory(mem.slice(0, -5)));
});

test('translator: same bytes back between the two, and from another sound', () => {
  const d = prog.init(); for (const [k, v] of [['v1class', 11], ['v2class', 13], ['v1glide', 5], ['v1bus', 3], ['fx', 24]]) put(d, by(prog, k), v);
  put(d, by(prog, 'v2on0'), 1);
  const c = prog.toCommon(d);
  assert.equal(c.osc.filter((o) => o.on).length, 2);
  assert.deepEqual(ts12.objects[0].fromCommon(c, prog.init()).data, d);
  delete c.extra;
  const y = prog.fromCommon(c, prog.init());
  assert.deepEqual([readParam(y.data, by(prog, 'v2on0')), P.voiceWaveName(y.data, 0)], [1, P.voiceWaveName(d, 0)]);
  const map = prog.init(); P.setOption(map, P.MAP); put(map, by(prog, 'dw40'), 9);
  const kit = prog.toCommon(map); assert.equal(kit.kind, 'rhythm'); delete kit.extra;
  assert.equal(readParam(prog.fromCommon(kit, prog.init()).data, by(prog, 'dw40')), 9);
  for (const [o, from] of [[preset, tracks], [tracks, preset]]) {
    const s = from.init(); put(s, by(from, 't2program'), 20); put(s, by(from, 't2channel'), 6);
    const cm = from.toCommon(s); delete cm.extra;
    assert.equal(readParam(o.fromCommon(cm, o.init()).data, by(o, 't2channel')), 6);
  }
});
