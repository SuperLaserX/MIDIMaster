// Ensoniq VFX, VFX-SD, SD-1 (js/devices/defs/ensoniq-vfx*.js, ensoniq-sd1.js): programs, live edits, Store, tables, presets,
// tracks, the translator. What the units' own OS makes of the messages is checked in ensoniq-vfx-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const C = await import('../js/devices/defs/ensoniq-vfx-common.js');
const P = await import('../js/devices/defs/ensoniq-vfx-params.js');
const { readParam, writeParam, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const MODELS = ['vfx', 'vfxsd', 'sd1'];
const ctx = { deviceId: 2, channel: 2, names: {} };
const load = async (m) => (await import(`../js/devices/defs/ensoniq-${m}.js`)).default;
const by = (o, k) => o.params.find((p) => p.key === k);
const valuesOf = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

test('every parameter reads what it writes, shows a text and has its page', async () => {
  for (const m of MODELS) for (const obj of (await load(m)).objects) {
    assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length, `${m} ${obj.key}: unique keys`);
    const groups = new Set(obj.layout.map((l) => l.group)), bases = [obj.init()];
    if (obj.key === 'program') for (const t of m === 'sd1' ? [1, 2] : [1]) { const d = obj.init(); P.setTable(d, t); bases.push(d); }
    const seen = new Set();
    for (const base of bases) for (const p of obj.params) {
      assert.ok(groups.has(p.group) && obj.sections.some((s) => s.key === p.section), p.key);
      if (p.fx) { const d = Uint8Array.from(base); writeParam(d, by(obj, 'fx'), p.fx[0]); if (!seen.has(p.key)) check(d, p); continue; }
      if (view(p, base).hidden || seen.has(p.key) || /class$|start$|startvel|startsrc|startamt|length|dir$/.test(p.key)) continue;
      check(base, p);
    }
    function check(base, p) {
      seen.add(p.key);
      for (const v of valuesOf(view(p, base))) {
        const d = Uint8Array.from(base);
        writeParam(d, p, v);
        assert.equal(readParam(d, p), v, `${m} ${p.group} ${p.label} ${v}`);
        assert.notEqual(formatParam(view(p, d), v), '', p.label);
      }
    }
    if (obj.key === 'program') assert.ok(obj.params.length - seen.size <= 9 * 6, `${obj.params.length - seen.size} not seen`);
  }
});

test('values are written as the units write them; typed values find the nearest', async () => {
  const o = (await load('sd1')).objects[0], p = (k) => by(o, k);
  assert.deepEqual([p('v1vol').format(79), p('v1scale').format(-128), p('v2delay').format(251), p('v1e3t4').format(-100), p('v1e3t4').format(-1)], ['62', 'ZON', 'KUP', '*00', '*99']);
  assert.deepEqual([p('v1scale').parse('zon'), p('v2delay').parse('KUP'), p('v1e3t4').parse('*50'), p('v1e3t4').parse('50')], [-128, 251, -50, 50]);
  assert.equal(p('v1vol').format(p('v1vol').parse('50')), '50');
});

test('the models: waves, effects, MINIMOD, AUX and the drum map only where the unit has them', async () => {
  const [vfx, sd, sd1] = (await Promise.all(MODELS.map(load))).map((d) => d.objects[0]);
  assert.deepEqual([vfx, sd, sd1].map((o) => ['v1wave', 'fx', 'v1glide', 'v1bus', 'tables', 'v1class'].map((k) => by(o, k).options.length)), [[109, 23, 5, 3, 2, 10], [109, 23, 5, 4, 2, 10], [168, 27, 6, 4, 3, 16]]);
  assert.ok(sd1.kit && !vfx.kit && !sd.kit);
});

test('waves by class: a new class clears what the old wave had, one of the same class does not', async () => {
  const o = (await load('sd1')).objects[0], d = o.init(), hidden = (...k) => k.map((x) => !!view(by(o, `v1${x}`), d).hidden);
  writeParam(d, by(o, 'v1class'), 6);
  assert.equal(P.waveName(readParam(d, by(o, 'v1wave'))), 'SPECTRL-X');
  assert.deepEqual(hidden('start', 'startvel', 'startsrc', 'startamt', 'length', 'dir'), [false, true, false, false, true, true]);
  writeParam(d, by(o, 'v1startsrc'), 13);
  writeParam(d, by(o, 'v1wave'), 64);
  assert.equal(readParam(d, by(o, 'v1startsrc')), 13);
  writeParam(d, by(o, 'v1class'), 9);
  assert.deepEqual(Array.from(d.slice(74, 78)), [108, 0x90, 4, 0]);
  assert.deepEqual(hidden('start', 'length', 'multistart', 'dir'), [true, false, false, false]);
  writeParam(d, by(o, 'v1class'), 7);
  assert.deepEqual(hidden('start', 'length', 'dir'), [true, true, true]);
});

test('only the chosen effect\'s parameters show; a new effect starts with the unit\'s settings', async () => {
  const o = (await load('sd1')).objects[0], d = o.init(), fx = by(o, 'fx');
  const count = fx.options.map(([e]) => { writeParam(d, fx, e); assert.deepEqual(Array.from(d.slice(519, 530)), P.effectDefaults(e).slice(2)); return o.params.filter((p) => p.fx && !view(p, d).hidden).length; });
  assert.equal(count.length, 27);
  assert.ok(count.every((n) => n >= 6 && n <= 12), count.join());
});

test('a VFX never gets HF-CUT on with MIX above 49 in DELAY+REVERB: it would hang', async () => {
  for (const [m, limit] of [['vfx', true], ['vfxsd', true], ['sd1', false]]) {
    const def = await load(m), o = def.objects[0], d = o.init(); writeParam(d, by(o, 'fx'), 10);
    const own = o.params.filter((p) => p.fx?.includes(10)), mix = own.find((p) => /MIX$/.test(p.label)), cut = own.find((p) => /HF-CUT$/.test(p.label));
    writeParam(d, mix, 100); writeParam(d, cut, 1);
    assert.deepEqual([readParam(d, mix), readParam(d, cut)], limit ? [63, 1] : [100, 1], m);
    writeParam(d, mix, 100);
    assert.deepEqual([readParam(d, mix), readParam(d, cut)], limit ? [100, 0] : [100, 1], m);
    d[521] = 0xff; // from a file
    const sent = C.body(o.sendAll.build(d, ctx).at(-1));
    assert.equal(sent[521], limit ? 0xbf : 0xff, m);
    const preset = def.objects[1], q = preset.init(); P.setPresetEffect(q, d.slice(517, 530));
    assert.equal(P.presetEffect(C.body(preset.sendAll.build(q, ctx)))[4], limit ? 0xbf : 0xff, m);
  }
});

test('the tables take voices 5 and 6, as the unit makes them', async () => {
  const o = (await load('sd1')).objects[0], d = o.init(), t = by(o, 'tables');
  for (let i = 0; i < 4; i++) d[509 + i] |= 0x30;
  writeParam(d, t, 1);
  assert.deepEqual([d[332], d[333], d[334], readParam(d, by(o, 'pt60')), readParam(d, by(o, 'pc60'))], [0x2a, 0, 0xb0, 60, 0]);
  assert.ok(view(by(o, 'v5vol'), d).hidden && !view(by(o, 'v4vol'), d).hidden && view(by(o, 'dw35'), d).hidden);
  assert.ok([0, 1, 2, 3].every((i) => !(d[509 + i] & 0x30)));
  writeParam(d, by(o, 'pc60'), 64);
  assert.equal(formatParam(by(o, 'pc60'), readParam(d, by(o, 'pc60'))), '50');
  writeParam(d, t, 2);
  assert.deepEqual([o.kit.maps(d).length, o.kit.maps(d)[0].kit.notes.length, formatParam(by(o, 'dw36'), readParam(d, by(o, 'dw36'))), readParam(d, by(o, 'dv36')), readParam(d, by(o, 'dl36'))], [1, 63, 'GATE-KICK', 4, 15]);
  assert.equal(o.kit.param('map', 'da', 97).key, 'da97');
  assert.equal(o.kit.param('map', 'da', 98), undefined);
  writeParam(d, t, 0);
  assert.deepEqual(d.slice(415, 498), P.defaultVoice());
});

test('live messages: PITCH first, the effect page behind it, whole programs for what has no parameter; Store presses the buttons', async () => {
  const o = (await load('vfx')).objects[0], d = o.init(), send = (k, v) => { writeParam(d, by(o, k), v); return asList(o.sendParam(by(o, k), v, d, ctx)); };
  const cmd = (m) => Array.from(C.body(m));
  assert.deepEqual(send('v3lforate', 77).map(cmd), [[0, 0x21], [0, 0x81], [1, 2, 0x12, 0, 0, 77]]);
  assert.deepEqual(send('v3scale', -1).map(cmd).at(-1), [1, 2, 0xf, 3, 255, 255]);
  assert.deepEqual(send('v1low', 48).map(cmd).at(-1), [1, 0, 0xf, 5, 48, 84]);
  assert.deepEqual(send('v2semi', -5).map(cmd).slice(2), [[1, 1, 0xb, 1, 0, 0], [1, 1, 0xb, 0, 0, 0], [1, 1, 0xb, 1, 255, 251]]);
  assert.deepEqual(send('fx', 3).map(cmd), [[0, 0x21], [0, 0x81], [0, 0x33], [0, 0x93], [1, 0, 0x1d, 1, 0, 3]]);
  const mode = o.params.find((p) => p.fx?.includes(3) && /FX2-MODE$/.test(p.label));
  assert.deepEqual(send(mode.key, 1).map(cmd).filter((x) => x[0] === 1), [[1, 0, 0x1f, 2, 0, 1], [1, 0, 0x1d, 5, 0, 64]]);
  assert.ok(C.isProgram(send('timbre', 9)[0]));
  assert.deepEqual(asList(o.slots.store(0, 47, ctx, d)).slice(1).map(cmd), [[0, 0x3e], [0, 7], [0, 0x15], [0, 0x9e], [0, 0x67], [0, 0x75]]);
  assert.ok(C.pauseAfter(C.button(0, 0x9e)) >= 1500 && C.pauseAfter(send('v1vol', 5).at(-1)) >= 40);
});

test('names: 11 capitals', async () => {
  const o = (await load('vfx')).objects[0], d = o.init();
  o.setName(d, 'Warm strings~x');
  assert.equal(o.name(d), 'WARM STRING');
});

test('the simulator answers the editor: reads, live edits, Store, dumps, Branch Library items', async () => {
  for (const m of MODELS) {
    const def = await load(m), [prog, preset, tracks] = def.objects, sim = def.simulate(), c = { deviceId: 0, names: {} };
    const tell = (out) => asList(out).flatMap((x) => sim.handle(Uint8Array.from(x)) || []).map((x) => Uint8Array.from(x));
    const now = (o) => o.decode(tell(o.request(c)).find(o.match));
    const d = now(prog);
    for (const [k, v] of [['v1fc1', 33], ['v2pan', 0], ['v1e1t4', -3], ['v1scale', -128], ['v1low', 40], ['v2oct', 2], ['v2semi', -3], ['v1class', 6], ['fx', 5], ['bend', 7], ['pressure', 2]]) { const p = by(prog, k); writeParam(d, p, v); tell(prog.sendParam(p, readParam(d, p), d, c)); assert.deepEqual(now(prog), d, `${m} ${k}`); }
    prog.setName(d, 'MINE');
    tell(prog.slots.store(0, 32, c, d));
    const dump = tell(def.fullDump[0].bytes(c)).find(C.isBank), items = def.libraryItems([dump]);
    assert.equal(items.length, 61);
    assert.deepEqual([items[33].name, items[33].label], ['MINE', 'Program 5-3']);
    assert.deepEqual(items[33].data, d);
    assert.ok(def.recognise(dump) && !def.recognise([0xf0, 0x0f, 0x06, 0, 0, 2, 1, 0xf7]));
    assert.match(def.describe(dump), /all 60 programs/);
    for (const s of def.fullDump) assert.ok(tell(s.bytes(c)).every(s.accept), s.label);
    assert.equal(def.libraryItems(tell(def.fullDump[1].bytes(c))).length, 21);
    assert.equal(def.libraryItems(tell(def.fullDump[2].bytes(c)))[0].object, 'tracks');
    for (const o of [preset, tracks]) { const x = now(o); writeParam(x, by(o, 't2channel'), 9); tell(o.sendParam(null, 0, x, c)); assert.deepEqual(now(o), x); }
    // one preset of twenty: read, changed, written, read back
    const sent = [], g = { demo: true, ctx: c, setBusy() {}, client: { request: async (b, o) => { sent.push(b); return { raw: tell([b]).find((x) => o.match(null, x)) }; }, send: async (b) => { sent.push(b); tell([b]); } } };
    const q = preset.init(); q[10] = 44;
    await C.storePreset({ g }, def._model, 13, q);
    assert.deepEqual([C.presetIn(sim.state.presets, 13)[10], C.presetIn(sim.state.presets, 12)[10]], [44, 12]);
    assert.deepEqual(sent.map((x) => x[5]), [0, 5, 0]);
    // VFX-SD 1.33: a program through the whole bank
    sent.length = 0; const w = prog.init(); P.setProgramName(w, 'BY BANK');
    await C.storeByBank({ g }, def._model, 7, w);
    assert.deepEqual([P.programName(C.programIn(sim.state.bank, 7)), sent.map((x) => x[5])], ['BY BANK', [0, 3, 0]]);
    assert.equal(prog.actions.some((a) => a.label === 'Store by bank…'), m === 'vfxsd');
    g.client.request = async () => { throw new Error('no reply'); }; sent.length = 0;
    await assert.rejects(C.storePreset({ g }, def._model, 13, q));
    assert.equal(sent.length, 0, 'nothing is written to a unit that cannot be read');
    await assert.rejects(C.storeByBank({ g }, def._model, 7, prog.init()));
    assert.equal(sent.length, 0, 'nor the programs');
  }
});

test('SD-1 sequences: read, sent, one added; built from notes; a unit without the software is told apart', async () => {
  const Q = await import('../js/devices/defs/ensoniq-vfx-sequences.js'), V = await import('../js/devices/defs/ensoniq-vfx-sequences-view.js');
  const def = await load('sd1'), sim = def.simulate(), tell = (b) => asList(sim.handle(Uint8Array.from(b))).map((x) => Uint8Array.from(x));
  const g = { demo: true, ctx, client: { request: async (b, o) => ({ raw: tell(b).find((x) => o.match(null, x)) }), send: async (b) => { tell(b); } } }, u = C.link(g);
  const mem = await u.memory(), parts = Q.splitMemory(mem);
  assert.deepEqual(Q.joinMemory(parts), mem);
  assert.deepEqual([Q.decodePlace(parts.places[1]).name, Q.decodePlace(parts.places[1]).notes.length, Q.decodeSong(parts.places[0]).length], ['DEMO GROOVE', 22, 2]);
  const x = V.withNotes({ header: C.initHeader('NEW'), data: Q.buildData([], 0) }, [{ start: 0, end: 90, note: 60, velocity: 100, track: 2 }, { start: 400, end: 2000, note: 200, velocity: 3, track: 0 }], 99);
  parts.places[59] = x; await u.writeMemory(Q.joinMemory(parts));
  await u.addPlace(x);
  const now = Q.splitMemory(await u.memory()).places, q = Q.decodePlace(now[59]);
  assert.deepEqual([q.tempo, q.bars, q.ticks, q.notes.length, q.ok], [99, 2, 768, 2, true]);
  assert.deepEqual(now[2].data, x.data);
  assert.equal(P.packedField(Q.TRACKS_AT)(2, 'program').get(now[59].header), 120);
  assert.ok(V.toSmf(x).length > 40);
  const dump = def.fullDump.at(-1), got = tell(dump.bytes(ctx)); assert.ok(got.every(dump.accept) && dump.expect(got));
  assert.equal(def.libraryItems(got).length, 5);
  assert.throws(() => Q.splitMemory(mem.subarray(1)));
  assert.equal(def.pages[0].key, 'sequences'); assert.equal((await load('vfxsd')).pages[0].key, 'sequences'); assert.equal((await load('vfx')).pages, undefined);
  g.demo = false; g.client.request = async () => ({ raw: C.command(0, 0x0c, 0, 0, 0, 0) });
  await assert.rejects(u.memory(), /not loaded/);
});

test('VFX-SD sequences: its own version, controllers and memory; a song of the unit; what it cannot take is changed on the way', async () => {
  const Q = await import('../js/devices/defs/ensoniq-vfx-sequences.js'), V = await import('../js/devices/defs/ensoniq-vfx-sequences-view.js');
  const def = await load('vfxsd'), M = def._model, sd1 = (await load('sd1'))._model, sim = def.simulate(), sent = [];
  const tell = (b) => { sent.push(Uint8Array.from(b)); return asList(sim.handle(Uint8Array.from(b))).map((x) => Uint8Array.from(x)); };
  const g = { demo: true, ctx, client: { request: async (b, o) => ({ raw: tell(b).find((x) => o.match(null, x)) }), send: async (b) => { tell(b); } } }, u = C.link(g, M);
  const mem = await u.memory(), parts = Q.splitMemory(mem), song = parts.places[0];
  assert.equal(parts.room, 299008); assert.deepEqual(Q.joinMemory(parts), mem);
  assert.deepEqual([...C.initHeader('A', false, M).subarray(Q.MADE_BY)], [2, 10]); assert.deepEqual([...C.initHeader('A').subarray(Q.MADE_BY)], [4, 10]);
  assert.match(JSON.stringify(def.unitSetup), /2\.00/);
  // without the memory expansion: 102400 bytes
  const small = { ...parts, room: 102400, places: new Array(60).fill(null) }, big = (n) => ({ header: parts.places[1].header, data: new Uint8Array(n) });
  small.places[0] = big(102400 - 12 - 240); assert.equal(Q.splitMemory(Q.joinMemory({ ...small, places: parts.places })).room, 102400); Q.joinMemory(small);
  small.places[0] = big(102400 - 12 - 240 + 1); assert.throws(() => Q.joinMemory(small), /does not fit/);
  // the units leave a song track's length at 6: the steps still show, and an edit keeps the song's own tracks
  const at = 4 + 4 * 14, data = Uint8Array.from(song.data), i = (data[at + 2] << 8) | data[at + 3]; data.set([0, 0, 0, 6], i);
  assert.equal(Q.decodeSong({ ...song, data }).length, 2); assert.equal(Q.decodePlace({ ...song, data }).ok, true);
  const seq = V.withNotes({ header: C.initHeader('N', false, M), data: Q.buildData([], 0) }, [{ start: 0, end: 90, note: 60, velocity: 100, track: 2 }], 120);
  const own = { header: song.header, data: Q.encodeSong([{ place: 1, repeats: 3, transpose: -2, tracks: 'PPPPPPPPPPPP' }], seq.data) };
  assert.deepEqual(Q.decodePlace(own).notes.map((x) => x.note), [60]); assert.deepEqual(Q.decodeSong(own).map((x) => [x.repeats, x.transpose]), [[3, -2]]);
  // the controllers of the two units
  const a = Q.forModel(M), b = Q.forModel(sd1);
  assert.deepEqual([0xb1, 0xbb, 0xbc, 0xbd, 0xbe].map((t) => a.CONTROL_CC[t]), [1, 100, 101, 6, undefined]);
  assert.deepEqual([0xb1, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf].map((t) => b.CONTROL_CC[t]), [1, 0, 10, 100, 101, 6]);
  assert.deepEqual([a.controlName(0xbb), b.controlName(0xbb)], ['RPN LSB', 'Bank select']);
  // a sequence from an SD-1, with an effect that would hang the unit and a sound it has not
  const track = [0, 0, 0, 26, 0x80, 0xbb, 0, 5, 0x81, 0xbc, 0, 6, 0x82, 0xbd, 0, 7, 0x83, 0xbf, 0, 8, 0x80, 0x20, 0x7c, 20, 0x80, 0xe9], d = new Uint8Array(64 + track.length);
  d.set([0, 0, 0, d.length]); d.set([0, 0, 0, 64], 8); d.set(track, 64);
  const header = C.initHeader('FROM SD-1', false, sd1), fx = Uint8Array.from(P.effectDefaults(10)); fx[4] = 0xff; P.setPresetEffect(header, fx, Q.HEADER_EFFECT); P.packedField(Q.TRACKS_AT)(1, 'program').set(header, 239);
  sent.length = 0; await u.addPlace({ header, data: d });
  const got = Q.splitPlace(C.body(sent.at(-1)));
  assert.deepEqual([...got.data.subarray(68, 84)], [0x80, 0xe6, 0, 0, 0x80, 0xe6, 0, 1, 0x82, 0xbb, 0, 7, 0x83, 0xbd, 0, 8]);
  assert.deepEqual([...got.data.subarray(84)], track.slice(20)); assert.deepEqual([...got.header.subarray(Q.MADE_BY)], [2, 10]);
  assert.equal(P.packedField(Q.TRACKS_AT)(1, 'program').get(got.header), P.NONE); assert.equal(P.hangs(M, P.presetEffect(got.header, Q.HEADER_EFFECT), 0), false);
  assert.equal(Q.forVfxsd(M, got), got, 'nothing left to change');
  sent.length = 0; await C.link(g, sd1).addPlace({ header, data: d }); assert.deepEqual(Q.splitPlace(C.body(sent.at(-1))).data, d, 'an SD-1 gets it as it is');
});

test('presets and tracks: programs as numbers and names, the same settings in bits and in bytes', async () => {
  const [, preset, tracks] = (await load('sd1')).objects, names = { program: new Map([['0:7', 'PIANO']]) };
  const o = by(tracks, 't1program').dynamic(tracks.init(), { names }).options;
  assert.deepEqual([o[7][1], o[60][1], o[120][1], o[180][1], o.at(-1)], ['INT 1-2 PIANO', 'CART 0-1', 'ROM 0-1', 'ROM 2 0-1', [255, '-UNDEFINED-']]);
  const a = preset.init(), b = tracks.init();
  for (const [k, v] of [['volume', 99], ['pan', 128], ['pan', 7], ['release', -20], ['semi', -5], ['bus', 5], ['midiprog', 100], ['low', 30], ['patch', 5], ['timbre', 64]]) for (const [x, d] of [[preset, a], [tracks, b]]) { const p = by(x, `t3${k}`); writeParam(d, p, v); assert.equal(readParam(d, p), v, k); }
  assert.deepEqual([by(tracks, 't1pan').format(128), by(tracks, 't1pan').format(64)], ['VOICE', '+50']);
});

test('translator: same bytes back, across the models with what is missing reported, and from another sound', async () => {
  const [vfx, , sd1] = await Promise.all(MODELS.map(load));
  const [p1, pr1, tr1] = sd1.objects, [p0, pr0, tr0] = vfx.objects;
  const d = p1.init(); for (const [k, v] of [['v1wave', 120], ['v1class', 10], ['v2class', 9], ['v1glide', 5], ['v1bus', 3], ['fx', 24]]) writeParam(d, by(p1, k), v);
  for (const v of [1, 2]) writeParam(d, by(p1, `v${v}on0`), 1);
  const c = p1.toCommon(d);
  assert.equal(c.osc.filter((o) => o.on).length, 2);
  assert.deepEqual(p1.fromCommon(c, p1.init()).data, d);
  const x = p0.fromCommon(c, p0.init());
  assert.ok(P.voiceWave(x.data, 0) < 109 && (x.data[529] & 127) < 23 && !(x.data[78] & 0x80) && readParam(x.data, by(p0, 'v1glide')) === 2);
  assert.ok(x.report.approximated.length >= 3);
  delete c.extra;
  const y = p0.fromCommon(c, p0.init());
  assert.equal(readParam(y.data, by(p0, 'v2on0')), 1);
  const map = p1.init(); P.setTable(map, 2);
  const kit = p1.toCommon(map); assert.equal(kit.kind, 'rhythm'); assert.equal(kit.notes.length, 63); delete kit.extra;
  const back = p1.fromCommon(kit, p1.init()).data;
  assert.equal(formatParam(by(p1, 'dw40'), readParam(back, by(p1, 'dw40'))), 'GAT-SNARE');
  const zones = p0.fromCommon({ ...kit, notes: kit.notes.slice(0, 8) }, p0.init());
  assert.match(zones.report.dropped.join(), /2 drums beyond six/);
  for (const [o, from] of [[pr0, pr1], [tr0, tr1]]) {
    const s = from.init(); writeParam(s, by(from, 't2program'), 200); const cm = from.toCommon(s), r = o.fromCommon(cm, o.init());
    assert.equal(readParam(r.data, by(o, 't2program')), 20);
    delete cm.extra; const z = o.fromCommon(cm, o.init()).data;
    assert.equal(readParam(z, by(o, 't2channel')), 1);
  }
});
