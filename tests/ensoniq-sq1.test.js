// Ensoniq SQ-1, SQ-2, SQ-R, KS-32 (js/devices/defs/ensoniq-sq*.js): programs, live edits, Store, presets, the sequencer
// memory, MIDI files, the Sequences page, the translator. What the units' own OS makes of the messages is checked in
// ensoniq-sq1-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

installFakeDom();
const S = await import('../js/devices/defs/ensoniq-sq.js');
const P = await import('../js/devices/defs/ensoniq-sq-params.js');
const Q = await import('../js/devices/defs/ensoniq-sq-sequences.js');
const V = await import('../js/devices/defs/ensoniq-sq-sequences-view.js');
const { fromSmf } = await import('../js/devices/defs/ensoniq-esq-sequences-view.js');
const { readParam, writeParam, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const MODELS = ['sq1', 'sq2', 'sqr', 'ks32'];
const ctx = { deviceId: 2, channel: 2, names: {} };
const load = async (m) => (await import(`../js/devices/defs/ensoniq-${m}.js`)).default;
const valuesOf = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
/** The editor's client over the simulator. */
function rig(M, sim) {
  const talk = (b) => (sim.handle(Uint8Array.from(b)) || []).map((r) => Uint8Array.from(r)), sent = [];
  const g = {
    demo: true, ctx: { deviceId: 0, names: {} }, on: () => () => {}, setBusy() {}, error(err) { throw err; },
    client: { request: async (b, o) => { sent.push(b); const r = talk(b).find((x) => o.match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { sent.push(b); talk(b); }, drain: async () => {} },
  };
  return { g, sent, api: { g, ctx: g.ctx, toast() {} } };
}

test('every parameter reads what it writes, in its kind of sound, and has its page', async () => {
  for (const m of MODELS) {
    const def = await load(m);
    for (const obj of def.objects) {
      assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length, `${m} ${obj.key}: unique keys`);
      const groups = new Set(obj.layout.map((l) => l.group));
      for (const p of obj.params) {
        assert.ok(groups.has(p.group) && obj.sections.some((s) => s.key === p.section), p.key);
        const bases = obj.key === 'program' ? [S.initProgram(), S.initProgram(true)] : [obj.init()];
        for (const base of bases) {
          if (obj.key === 'program' && /^(v\d|z\d)/.test(p.key) && P.isDrum(base) !== p.key.startsWith('z')) { assert.ok(p.dynamic(base, ctx).hidden, p.key); continue; }
          if (/^t\d(sound|msb)$/.test(p.key)) base.set([0, 0], 0x20 + 14 * (Number(p.key[1]) - 1));
          for (const v of valuesOf(p)) {
            const d = Uint8Array.from(base);
            if (/semi$/.test(p.key)) writeParam(d, obj.params.find((x) => x.key === p.key.replace('semi', 'oct')), 0);
            if (/oct$/.test(p.key)) writeParam(d, obj.params.find((x) => x.key === p.key.replace('oct', 'semi')), 0);
            writeParam(d, p, v);
            assert.equal(readParam(d, p), v, `${m} ${p.group} ${p.label} ${v}`);
            assert.notEqual(formatParam(p, v), '', p.label);
          }
        }
      }
    }
  }
});

test('values are written as the units write them; typed values find the nearest', () => {
  assert.deepEqual([0, 1, 2, 15, 64, 79, 127].map(P.pct), [0, 1, 1, 12, 50, 62, 99]);
  const params = P.programParams(S.MODELS.sq1), p = (k) => params.find((x) => x.key === k);
  assert.equal(p('v1vol').format(p('v1vol').parse('50')), '50');
  assert.equal(p('v1pan').format(-7), '-98');
  assert.equal(p('v1scale').format(-128), 'ZONE');
  assert.equal(p('v1scale').parse('zone'), -128);
  assert.equal(p('v2delay').format(251), 'KEYUP');
  assert.deepEqual([P.keyName(21), P.keyName(60), P.keyName(108)], ['A0', 'C4', 'C8']);
});

test('a standard sound keeps a voice on; waves by class; the expansion board\'s marks in both kinds of sound', () => {
  const params = P.programParams(S.MODELS.sq1), p = (k) => params.find((x) => x.key === k), d = S.initProgram();
  for (const v of [1, 2, 3]) writeParam(d, p(`v${v}on`), 0);
  assert.ok(!P.isDrum(d), 'the last voice stays on: with none it would be a drum sound');
  writeParam(d, p('v1class'), 9);
  assert.equal(P.waveName(readParam(d, p('v1wave'))), 'FORMANT-X');
  assert.deepEqual([p('v1dir'), p('v1start'), p('v1startsrc'), p('v1loop')].map((x) => x.dynamic(d, ctx).hidden), [true, false, false, true]);
  assert.equal(p('v1wave').dynamic(d, ctx).options.length, 9);
  const levels = [0, 2, 4, 6].map((o) => d[o] & 0x7f);
  writeParam(d, p('v1class'), 12); writeParam(d, p('v1wave'), 128 + 42);
  assert.deepEqual([P.waveName(P.voiceWave(d, 0)), d[54] & 0x7f, d[0] & 0x80, d[3] & 0x80, d[7] & 0x80], ['FULL PIPEORG', 42, 0x80, 0, 0]);
  assert.deepEqual([0, 2, 4, 6].map((o) => d[o] & 0x7f), levels);
  writeParam(d, p('v1wave'), 5);
  assert.equal(d[0] & 0x80, 0);
  const z = S.initProgram(true);
  P.setZoneWave(z, 0, 128 + 20); P.setZoneWave(z, 16, 128 + 21);
  assert.deepEqual(Array.from(z.slice(170, 176)), [0, 1, 0, 1, 0x44, 0x58]);
  P.setZoneWave(z, 0, 61);
  assert.deepEqual([P.zoneWave(z, 0), P.zoneWave(z, 16), z[173]], [61, 149, 0]);
  // the KS-32: velocity alone moves the start of a sampled wave
  const k = P.programParams(S.MODELS.ks32), s = S.initProgram();
  assert.ok(k.find((x) => x.key === 'v1startsrc').dynamic(s, ctx).hidden);
  assert.equal(k.find((x) => x.key === 'v1startamt').dynamic(s, ctx).label, 'Start Mod VELOC');
});

test('only the chosen effect\'s parameters show, and a new effect finds its bytes in range', () => {
  const params = P.programParams(S.MODELS.sq1).filter((p) => p.group === 'Effect'), d = S.initProgram();
  const count = Array.from({ length: 13 }, (_, a) => { writeParam(d, params[0], a); return params.filter((p) => p.key !== 'fx' && !p.dynamic(d, ctx).hidden).length; });
  assert.deepEqual(count, [12, 12, 12, 11, 9, 12, 13, 13, 12, 13, 10, 12, 14]);
  d.fill(255, 193, 203);
  for (let a = 0; a < 13; a++) {
    writeParam(d, params[0], a);
    assert.equal(d[203] & 0xe0, 0xe0, 'the voices stay on');
    for (const p of params) { if (p.key === 'fx' || p.dynamic(d, ctx).hidden) continue; const v = readParam(d, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${a} ${p.label} ${v}`); }
    d.fill(255, 193, 203);
  }
});

test('the whole sound goes with each change; Store presses the buttons; the racks write their bank back', async () => {
  const def = await load('sq1'), prog = def.objects[0], d = prog.init();
  const [msg] = asList(prog.sendParam(prog.params[0], 1, d, ctx));
  assert.deepEqual([msg.length, ...msg.slice(0, 6)], [415, 0xf0, 0x0f, 6, 0, 2, 2]);
  assert.deepEqual(Array.from(S.body(msg)), Array.from(d));
  const out = prog.slots.store(0, 47, ctx, d).map((m) => Array.from(m));
  assert.deepEqual(out.slice(1).filter((_, i) => i % 2 === 0).map((m) => m[8] * 16 + m[9]), [0x1c, 0x1c, 0x18, 4, 0x11, 0x1c]);
  assert.ok(prog.slots.writable(0) && !prog.slots.writable(1));
  const rack = await load('sqr'), M = rack._model, sim = rack.simulate(), { api, sent } = rig(M, sim);
  assert.ok(!rack.objects[0].slots.writable(0) && !rack.objects[0].slots.store);
  P.setProgramName(d, 'Mine');
  await S.storeByBank(api, M, 33, d);
  assert.equal(P.programName(S.programIn(sim.state.bank, 33)), 'Mine');
  assert.equal(P.programName(S.programIn(sim.state.bank, 32)), 'Demo 32');
  assert.deepEqual(sent.map((m) => m[5]), [0, 3, 0], 'read, write, read back');
  api.g.client.request = async () => { throw new Error('no reply'); };
  sent.length = 0;
  await assert.rejects(S.storeByBank(api, M, 33, d));
  assert.equal(sent.length, 0, 'nothing is written to a unit that cannot be read');
});

test('names: 16 characters, centred as the unit centres them', () => {
  const d = P.setProgramName(S.initProgram(), 'Bass 1');
  assert.equal(P.programName(d), 'Bass 1');
  const long = P.setProgramName(S.initProgram(), 'ABCDEFGHIJKLMNOPQRS');
  assert.equal(P.programName(long), 'ABCDEFGHIJKLMNOP');
});

test('the simulator answers the editor: reads, live edits, Store, dumps, Branch Library items', async () => {
  for (const m of MODELS) {
    const def = S.sqDevice(m), [prog, preset] = def.objects, sim = def.simulate(), c = { deviceId: 0, names: {} };
    const tell = (out) => asList(out).flatMap((x) => sim.handle(Uint8Array.from(x)) || []);
    const now = () => prog.decode(tell(prog.request(c)).find(prog.match));
    const d = now();
    const p = prog.params.find((x) => x.key === 'v1fc1');
    writeParam(d, p, 33);
    tell(prog.sendParam(p, 33, d, c));
    assert.deepEqual(now(), d, m);
    prog.setName(d, 'MINE');
    if (prog.slots.store) tell(prog.slots.store(0, 32, c, d));
    const dump = tell(def.fullDump[0].bytes(c)).find(S.isBank), items = def.libraryItems([dump]);
    assert.equal(items.length, 81);
    if (prog.slots.store) { assert.equal(items[33].name, 'MINE'); assert.deepEqual(items[33].data, d); }
    assert.ok(def.recognise(dump) && !def.recognise([0xf0, 0x0f, 0x02, 0, 1, 2, 0xf7]));
    assert.match(def.describe(dump), /all 80 programs/);
    const all = tell(def.fullDump[1].bytes(c));
    assert.ok(def.fullDump[1].expect(all) && all.every((x) => def.fullDump[1].accept(Uint8Array.from(x))));
    const places = def.libraryItems([all.at(-1)]);
    assert.equal(places.length, m === 'sqr' ? 81 : 4);
    const h = places[1].data;
    assert.equal(preset.name(h), m === 'sqr' ? 'Preset-00' : 'SPLIT BASS');
    const { api } = rig(def._model, sim);
    preset.setName(h, 'CHANGED');
    await S.storePreset(api, def._model, 1, h);
    assert.equal(preset.name((await preset.slots.fetch(api, 0, 1))), 'CHANGED');
    if (m !== 'sqr') { assert.ok(Q.hasNotes(Q.splitMemory(sim.state.memory).places[1]), 'the notes stay'); tell(preset.slots.recall(0, 1, c)); }
    if (m === 'sqr') { h[0x22] = 5; tell(preset.sendParam(null, 0, h, c)); }
    assert.equal((await preset.fetch(api))[0x22], h[0x22]);
  }
});

test('presets: sounds as numbers and names, a track not in use, eight channels', async () => {
  const preset = (await load('sq1')).objects[1], d = preset.init(), p = (k) => preset.params.find((x) => x.key === k);
  assert.deepEqual([readParam(d, p('t1bank')), readParam(d, p('t2bank'))], [1, 4]);
  assert.match(p('t1sound').dynamic(d, ctx).options[11][1], /^11 Classic Grand \(1\.0x: Neptune\)$/);
  assert.ok(p('t2sound').dynamic(d, ctx).hidden);
  writeParam(d, p('t2bank'), 0);
  const names = { program: new Map([['0:4', 'My Bass']]) };
  assert.equal(p('t2sound').dynamic(d, { names }).options.length, 80);
  assert.equal(p('t2sound').dynamic(d, { names }).options[4][1], '04 My Bass');
  assert.equal(preset.multi.count, 8);
  assert.deepEqual([0, 1, 2].map((i) => preset.multi.on(i, d)), [true, false, false]);
});

const NOTES = [{ start: 0, end: 20, note: 60, velocity: 100, track: 0 }, { start: 10, end: 1300, note: 40, velocity: 64, track: 1 }, { start: 300, end: 301, note: 90, velocity: 124, track: 0 }];
test('sequences and songs: built, read back and joined; MIDI files out and in', () => {
  const x = V.withNotes({ header: S.initPreset('TEST'), data: Q.NO_DATA.slice() }, NOTES, 133), s = Q.decodePlace(x);
  assert.deepEqual([s.name, s.bars, s.bar, s.tempo, s.ticks, s.ok, s.preset, s.song], ['TEST', 1, 384, 133, 384, true, false, false]);
  assert.deepEqual(s.notes.map((n) => [n.tick, n.length, n.note, n.velocity, n.track]).sort(), NOTES.map((n) => [n.start, n.end - n.start, n.note, n.velocity, n.track]).sort());
  assert.deepEqual(P.trackSound(x.header, 1), { bank: 1, number: 0 });
  const back = fromSmf(V.toSmf(x), Q.LOW_NOTE, Q.HIGH_NOTE, Q.TICKS_A_BEAT);
  assert.equal(back.tempo, 133);
  assert.deepEqual(back.notes.map((n) => [n.start, n.note]).sort(), NOTES.map((n) => [n.start, n.note]).sort());
  const steps = [{ place: 1, repeats: 99, transpose: -12, tracks: 'PTMPPPPT' }, { place: 69, repeats: 1, transpose: 12, tracks: 'PPPPPPPP' }];
  assert.deepEqual(Q.decodeSong({ data: Q.encodeSong(steps) }), steps);
  const mem = S.sqDevice('sq1').simulate().state.memory, p = Q.splitMemory(mem);
  p.places[42] = x;
  const again = Q.splitMemory(Q.joinMemory(p));
  assert.deepEqual(again.places[42].data, x.data);
  assert.equal(again.places[42].header[0], 42);
  assert.throws(() => Q.splitMemory(new Uint8Array(100)), /whole sequencer memory/);
  p.room = 1000;
  p.places[43] = { header: x.header, data: new Uint8Array(2000) };
  assert.throws(() => Q.joinMemory(p), /does not fit/);
});

test('the Sequences page draws what it read', async () => {
  const def = S.sqDevice('ks32'), { g } = rig(def._model, def.simulate());
  const root = document.createElement('div'), v = V.sequencesView(root, g, def._model);
  const button = (t) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === t)[0];
  assert.ok(button('Get from device') && !button('Send all'));
  await button('Get from device').onclick?.();
  if (!button('Send all')) button('Get from device').click?.();
  await new Promise((r) => { setTimeout(r, 30); });
  assert.ok(button('Send all'), 'read');
  assert.match(root.textContent, /DEMO GROOVE/);
  button('01').click?.();
  assert.match(root.textContent, /4\/4, 2 bars, 22 notes/);
  button('70').click?.();
  assert.match(root.textContent, /Add step/);
  v.destroy();
});

test('translation: the same family keeps every byte, sources renumbered; drums a rhythm set; other makers\' sounds arrive', async () => {
  const sq = (await load('sq1')).objects, rack = (await load('sqr')).objects, ks = (await load('ks32')).objects;
  const d = S.initProgram();
  d[34] = (d[34] & 0xf0) | 11; d[35] = 40; d[39] = 12; d[48] = (d[48] & 0xf0) | 15; d[49] = 22; // XCTRL, WHEEL, <OFF>
  assert.deepEqual(rack[0].fromCommon(sq[0].toCommon(d), rack[0].init()).data, d);
  const k = ks[0].fromCommon(sq[0].toCommon(d), ks[0].init()).data, src = (o) => P.SOURCES.ks32[k[o] & 15];
  assert.deepEqual([src(34), src(39), k[35], k[49]], ['XCTRL', 'WHEEL', 40, 0]);
  const drum = sq[0].toCommon(S.initProgram(true));
  assert.equal(drum.kind, 'rhythm');
  assert.ok(drum.notes.length > 17);
  delete drum.extra;
  const back = sq[0].fromCommon(drum, sq[0].init()).data;
  assert.ok(P.isDrum(back));
  assert.deepEqual(sq[0].toCommon(back).notes.map((n) => [n.note, n.wave]), drum.notes.map((n) => [n.note, n.wave]));
  const common = { model: 1, kind: 'patch', voice: { mode: 'mono' }, osc: [{ wave: 'saw', coarse: 0, fine: 0 }, { wave: 'square', coarse: -5, fine: 10, sync: true }],
    filter: { type: 'lpf', cutoff: 0.5, resonance: 0.3, envDepth: 0.4, env: { attack: 0.1, decay: 0.5, sustain: 0.2, release: 0.3 } },
    amp: { level: 1, env: { attack: 0, decay: 0.4, sustain: 0.8, release: 0.2 } }, lfo: [{ wave: 'triangle', rate: 0.5 }], pitch: { lfo1: 0.1 }, effects: { modulation: { type: 'Chorus', level: 0.5 } } };
  const r = sq[0].fromCommon(common, sq[0].init()), c = sq[0].toCommon(r.data);
  assert.deepEqual(c.osc.map((o) => o.on), [true, true, false]);
  assert.deepEqual([c.voice.mode, c.osc[0].wave, c.osc[1].wave, c.osc[1].coarse, c.effects.modulation.type], ['mono', 'saw', 'square', -5, '8-VOICE CHORUS']);
  assert.ok(Math.abs(c.filter.cutoff - 0.5) < 0.01 && Math.abs(c.filter.envDepth - 0.4) < 0.02 && Math.abs(c.amp.env.sustain - 0.8) < 0.02 && Math.abs(c.pitch.lfo1 - 0.1) < 0.02);
  assert.ok(r.report.dropped.some((x) => /Resonance/.test(x)));
  const perf = sq[1].toCommon(sq[1].init());
  assert.deepEqual(ks[1].fromCommon(perf, ks[1].init()).data, sq[1].init());
  delete perf.extra;
  assert.equal(P.trackSound(ks[1].fromCommon(perf, ks[1].init()).data, 1), null);
});

test('the set-up list, the pauses, the dumps bank by bank', async () => {
  const def = await load('sq2');
  assert.ok(def.unitSetup[0].required && def.unitSetup[0].name === 'System Excl');
  for (const u of def.unitSetup) assert.ok(u.name.length <= 50 && u.value.length <= 45 && u.where.length <= 90 && u.need.length <= 80 && u.more.length <= 170);
  assert.ok(def.gapAfter(S.programFrame(0, S.initProgram())) >= 500);
  assert.equal(def.gapAfter([0x90, 60, 100]), 0);
  assert.equal(def.fullDump.length, 2);
});
