// Ensoniq ESQ-1, SQ-80, ESQ-M, SQ-80M (js/devices/defs/ensoniq-esq*.js): programs, live edits, Store, the sequencer
// memory, MIDI files, the Sequences page, the translator. What the units' own OS makes of the messages is checked in
// ensoniq-esq1-emu.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

installFakeDom();
const E = await import('../js/devices/defs/ensoniq-esq.js');
const Q = await import('../js/devices/defs/ensoniq-esq-sequences.js');
const V = await import('../js/devices/defs/ensoniq-esq-sequences-view.js');
const { readParam, writeParam, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const MODELS = ['esq1', 'sq80', 'esqm', 'sq80m'];
const ctx = { deviceId: 2, channel: 2, names: {} };
const load = async (m) => (await import(`../js/devices/defs/ensoniq-${m}.js`)).default;

test('every program bit but the name belongs to a parameter, and each parameter reads what it writes', async () => {
  for (const m of MODELS) {
    const def = await load(m), prog = def.objects[0];
    assert.equal(new Set(prog.params.map((p) => p.key)).size, prog.params.length, `${m}: unique keys`);
    const seen = new Uint8Array(102);
    for (const p of prog.params) {
      const { min, max } = paramRange(p);
      const values = p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
      for (const base of [0x00, 0x55]) {
        const zero = new Uint8Array(102).fill(base);
        if (/^p(6[4-9]|7\d|8[0-7])$/.test(p.key)) for (const o of [0x3a, 0x44, 0x4e]) zero[o] = 40;
        const first = Uint8Array.from(zero); writeParam(first, p, values[0]);
        for (const v of values) {
          const d = Uint8Array.from(zero);
          writeParam(d, p, v);
          assert.equal(readParam(d, p), v, `${m} ${p.group} ${p.label} ${v}`);
          for (let i = 0; i < 102; i++) seen[i] |= d[i] ^ first[i];
          assert.ok(formatParam(p, v) !== '', p.label);
        }
      }
    }
    // the wave byte's top bits hold no wave of the unit (it numbers them WAVnnn); programs 64 and up are a cartridge's
    const left = [...seen].map((x, i) => [i, 0xff & ~x]).filter(([i, x]) => i >= 6 && x);
    const waveBits = m.startsWith('sq') ? 0x80 : 0xe0;
    assert.deepEqual(left, [[0x3f, waveBits], [0x49, waveBits], [0x53, waveBits], [0x61, 0x40], [0x62, 0x40], [0x63, 0x40]], m);
    const groups = new Set(prog.layout.map((l) => l.group));
    for (const p of prog.params) { assert.ok(groups.has(p.group), p.group); assert.ok(prog.sections.some((s) => s.key === p.section), p.group); }
  }
});

test('live edits: the page, the number, the value; then only the value while the same control turns', async () => {
  const def = E.esqDevice('esq1'), prog = def.objects[0], d = prog.init();
  const cut = prog.params.find((p) => p.key === 'p110');
  writeParam(d, cut, 77);
  const out = asList(prog.sendParam(cut, 77, d, ctx));
  assert.deepEqual(out, [[0xf0, 0x0f, 0x02, 2, 0x0e, 0x0f, 0x42, 0xf7], [0xb2, 98, 110], [0xb2, 99, 0], [0xb2, 6, 77]]);
  assert.equal(asList(prog.sendParam(cut, 77, d, ctx)).length, 4, 'nothing sent yet: the whole group again');
  for (const m of out) def.gapAfter(Uint8Array.from(m));
  assert.deepEqual(asList(prog.sendParam(cut, 77, d, ctx)), [[0xb2, 6, 77]]);
  const reso = prog.params.find((p) => p.key === 'p111');
  assert.equal(asList(prog.sendParam(reso, 5, d, ctx)).length, 4, 'another control');
  prog.slots.store(0, 3, ctx, d);
  assert.equal(asList(prog.sendParam(reso, 5, d, ctx)).length, 4, 'after a store the page is chosen again');
  // an octave takes its semitone along (the unit sets it to 0)
  const oct = prog.params.find((p) => p.key === 'p64');
  assert.deepEqual(asList(prog.sendParam(oct, 2, d, ctx)).filter((m) => m[1] === 98).map((m) => m[2]), [64, 65]);
  // the top octave (+5) has no semitones: only the octave goes, and every value is a data byte
  const high = Uint8Array.from(d); oct.set(high, 8); const top = asList(prog.sendParam(oct, 8, high, ctx));
  assert.deepEqual(top.filter((m) => m[1] === 98).map((m) => m[2]), [64]); assert.ok(top.flat().every(Number.isInteger)); assert.deepEqual(top.at(-1), [0xb2, 6, 120]);
  // a bit the panel does not show goes with the whole program
  const hidden = prog.params.find((p) => p.group === 'Hidden bits');
  assert.equal(asList(prog.sendParam(hidden, 1, d, ctx))[1].length, 210);
  // the racks: the program button, never EDIT (it switches Compare)
  const rack = E.esqDevice('esqm').objects[0];
  assert.deepEqual(asList(rack.sendParam(rack.params.find((p) => p.key === 'p110'), 1, d, ctx))[0], [0xf0, 0x0f, 0x02, 2, 0x0f, 0x0d, 0x1d, 0xf7]);
});

test('Store presses the unit\'s own buttons and waits while it writes', async () => {
  const def = await load('sq80'), prog = def.objects[0], d = E.initProgram('ABC');
  const out = prog.slots.store(2, 7, ctx, d);
  assert.deepEqual(out.at(-1), [0xf0, 0x0f, 0x02, 2, 0x0e, 0x24, 0x31, 0x64, 0x57, 0xf7]);
  assert.ok(def.gapAfter(Uint8Array.from(out.at(-1))) >= 7000);
  assert.ok(def.gapAfter(Uint8Array.from(out[0])) >= 150 && def.gapAfter(Uint8Array.from(out[0])) < 1000);
  const rack = (await load('sq80m')).objects[0].slots.store(0, 27, ctx, d);
  assert.deepEqual(rack.slice(2), [[0xf0, 0x0f, 0x02, 2, 0x0f, 0, 0x10, 2, 0x12, 8, 0x18, 0xf7], [0xf0, 0x0f, 0x02, 2, 0x0f, 0x0f, 0x1f, 0xf7]]);
});

test('names, split programs as a list of numbers and names, a cartridge program kept', async () => {
  const def = await load('esq1'), prog = def.objects[0];
  const d = prog.nameField.set(prog.init(), 'bass 1');
  assert.equal(prog.name(d), 'BASS 1');
  const p = prog.params.find((x) => x.key === 'p128');
  const names = { program: new Map([['1:4', 'PIANO1']]) };
  assert.deepEqual(p.dynamic(d, { names }).options[14], [14, '2-5 PIANO1']);
  d[p.offset] = 0x80 | 45;
  assert.deepEqual(p.dynamic(d, { names }).options.at(-1), [45, 'Cartridge (45)']);
});

test('the simulator answers the editor: reads, live edits, Store, a whole bank, its dump as Branch Library items', async () => {
  for (const m of MODELS) {
    const def = E.esqDevice(m), prog = def.objects[0], sim = def.simulate(), c = { deviceId: 0, names: {} };
    const tell = (out) => asList(out).flatMap((x) => sim.handle(Uint8Array.from(x)) || []);
    const now = () => prog.decode(tell(prog.request(c)).find(prog.match));
    const d = now();
    for (const [key, v] of [['p110', 33], ['p67', 9], ['p0', -20], ['p109', 5], ['p43', 2]]) {
      const p = prog.params.find((x) => x.key === key);
      writeParam(d, p, v);
      tell(prog.sendParam(p, v, d, c));
      assert.deepEqual(Array.from(now()), Array.from(d), `${m} ${key}`);
    }
    prog.setName(d, 'MINE');
    const [bank, i] = def._model.keys ? [3, 2] : [0, 32];
    tell(prog.slots.store(bank, i, c, d));
    const dump = tell(def.fullDump[0].bytes(c)).find(E.isBank);
    const items = def.libraryItems([dump]);
    assert.equal(items.length, 41);
    assert.equal(items[33].name, 'MINE');
    assert.deepEqual(Array.from(items[33].data), Array.from(d));
    assert.ok(def.recognise(dump) && !def.recognise([0xf0, 0x0f, 0x10, 0, 1, 2, 0xf7]));
    assert.match(def.describe(dump), /all programs/);
  }
});

const NOTES = [{ start: 0, end: 20, note: 60, velocity: 100, track: 0 }, { start: 10, end: 300, note: 40, velocity: 64, track: 1 }, { start: 300, end: 301, note: 90, velocity: 127, track: 0 }];
test('sequences: built, read back, edited and joined; MIDI files out and in', () => {
  const L = Q.LAYOUTS.esq1;
  assert.equal(L.header, 306);
  assert.equal(Q.LAYOUTS.sq80.header, 486);
  assert.equal(Q.SIGNATURES.length, 31);
  const rec = Q.buildSequence({ number: 3, notes: NOTES, tempo: 133 });
  const s = Q.decodeSequence(rec);
  assert.deepEqual([s.number, s.bars, s.tempo, s.loop, s.ticks, s.length, s.ok], [3, 4, 133, true, 384, 384, true]);
  assert.deepEqual(s.notes.map((n) => [n.start, n.end, n.note, n.track]), NOTES.map((n) => [n.start, n.end, n.note, n.track]).sort((a, b) => a[0] - b[0]));
  const back = V.fromSmf(V.toSmf(s, 'x'));
  assert.equal(back.tempo, 133);
  assert.deepEqual(back.notes.map((n) => [n.start, n.end, n.note]).sort(), s.notes.map((n) => [n.start, n.end, n.note]).sort());
  // a recording made in the emulated ESQ-1 (three notes, mod wheel, bend, pedal)
  const real = Uint8Array.from('00 44 00 02 01 00 00 8a 64 00 f0 7e ff c0 7e ff c0 7e ff c0 7e ff c0 7e ff c0 7e ff c0 7e ff c0 7e f5 11 c8 3f c0 40 27 c8 0a 14 2b a0 0a 14 2e f8 0a 14 c0 40 f5 04 b0 50 f5 04 b8 7f f5 04 b8 00 f5 67 f3'.split(' ').map((x) => parseInt(x, 16)));
  const r = Q.decodeSequence(real);
  assert.deepEqual(r.notes.map((n) => [n.start, n.end, n.note, n.velocity]), [[17, 27, 60, 25], [37, 47, 64, 20], [57, 67, 67, 31]]);
  assert.equal(r.length, r.ticks);
  assert.deepEqual(r.events.filter((e) => e.kind === 'controller').map((e) => Q.CONTROLLERS[e.type]), ['Pedal', 'Mod wheel', 'Mod wheel', 'Pitch bend', 'Sustain pedal', 'Sustain pedal']);
  const p = Q.split(L, Q.emptyMemory(L));
  p.sequences[3] = rec; p.sequences[7] = real;
  p.songs[1] = Q.encodeSong(L, 1, [{ sequence: 3, repeats: 2, transpose: -5 }]);
  p.names[1] = 'TUNE';
  const again = Q.split(L, Q.join(L, p));
  assert.deepEqual(again.sequences[7], real);
  assert.deepEqual(Q.decodeSong(again.songs[1]).steps, [{ sequence: 3, repeats: 2, transpose: -5 }]);
  assert.equal(again.names[1], 'TUNE  ');
  const e = Q.decodeSequence(Q.editSequence(rec, { tempo: 60, loop: false, tracks: { 1: { program: 9, status: 2, channel: 15, volume: 11 }, 0: { program: 0xff } } }));
  assert.deepEqual([e.tempo, e.loop, e.tracks[1].program, e.tracks[1].status, e.tracks[1].channel, e.tracks[1].volume, e.tracks[0].program], [60, false, 9, 2, 15, 11, 0xff]);
  assert.throws(() => Q.split(L, new Uint8Array(100)), /whole sequencer memory/);
});

test('the Sequences page draws what it read and sends it after reading the unit again', async () => {
  const def = E.esqDevice('sq80'), M = def._model, sim = def.simulate(), L = M.layout;
  const p = Q.split(L, sim.state.memory);
  p.sequences[0] = Q.buildSequence({ number: 0, notes: NOTES });
  sim.state.memory = Q.join(L, p);
  const sent = [];
  const talk = (b) => { sent.push(b[4]); return (sim.handle(Uint8Array.from(b)) || []).map((r) => Uint8Array.from(r)); };
  const g = {
    demo: true, ctx: { deviceId: 0, names: {} }, on: () => () => {}, setBusy() {}, error(err) { throw err; },
    client: { request: async (b, o) => { const r = talk(b).find((x) => o.match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { talk(b); }, drain: async () => {} },
  };
  const root = document.createElement('div');
  const v = V.sequencesView(root, g, M);
  const button = (t) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === t)[0];
  assert.ok(button('Get from device') && !button('Send all'));
  await button('Get from device').onclick?.();
  if (!button('Send all')) button('Get from device').click?.();
  await new Promise((r) => { setTimeout(r, 30); });
  assert.ok(button('Send all'), 'read');
  assert.match(root.textContent, /Sequence 01/);
  assert.match(root.textContent, /4\/4, 4 bars, 3 notes/);
  assert.equal(root.findAll((e) => e.tagName === 'rect' || e.tagName === 'RECT').length, 3);
  v.destroy();
});

test('translation: the same family keeps every byte; ESQ-1 and SQ-80 differ in waves and two switches; other makers\' sounds arrive', async () => {
  const esq = (await load('esq1')).objects[0], sq = (await load('sq80')).objects[0], rack = (await load('esqm')).objects[0];
  const d = Uint8Array.from({ length: 102 }, (_, i) => (i * 37) & 0xff);
  E.setProgramName(d, 'FAMILY');
  assert.deepEqual(rack.fromCommon(esq.toCommon(d), rack.init()).data, d);
  const s = sq.init();
  s[0x3f] = 32; s[0x49] = 47; s[0x0d] |= 1; s[0x0c] |= 0x80; // SAW 2, BELL 2
  const r = esq.fromCommon(sq.toCommon(s), esq.init());
  assert.deepEqual([r.data[0x3f], r.data[0x49], r.data[0x0d] & 1, r.data[0x0c] & 0x80], [0, 1, 0, 0]);
  assert.ok(r.choices.length >= 1 && r.report.approximated.length && r.report.dropped.length);
  const common = { model: 1, kind: 'patch', voice: { mode: 'mono' }, osc: [{ wave: 'saw', coarse: 0, fine: 0 }, { wave: 'square', coarse: 12, fine: -10, sync: true }],
    filter: { type: 'lpf', cutoff: 0.5, resonance: 0.3, envDepth: 0.4, env: { attack: 0.1, decay: 0.5, sustain: 0.2, release: 0.3 } },
    amp: { level: 1, env: { attack: 0, decay: 0.4, sustain: 0.8, release: 0.2 } }, lfo: [{ wave: 'triangle', rate: 0.5 }], pitch: { lfo1: 0.1 } };
  const back = sq.toCommon(sq.fromCommon(common, sq.init()).data);
  assert.equal(back.voice.mode, 'mono');
  assert.deepEqual(back.osc.map((o) => o.on), [true, true, false]);
  assert.deepEqual([back.osc[0].wave, back.osc[1].wave, back.osc[1].coarse, back.osc[1].sync], ['saw', 'square', 11, true]);
  assert.ok(Math.abs(back.filter.cutoff - 0.5) < 0.01 && Math.abs(back.filter.envDepth - 0.4) < 0.02 && Math.abs(back.amp.env.sustain - 0.8) < 0.02 && Math.abs(back.pitch.lfo1 - 0.1) < 0.02);
});
