// Ensoniq KT-76 (js/devices/defs/ensoniq-kt76*.js): its programs, effects, Store, presets, sequencer memory and translator, on
// the SQ-1 family's module. What the unit's own OS makes of the messages is checked in ensoniq-kt76-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

installFakeDom();
const def = (await import('../js/devices/defs/ensoniq-kt76.js')).default;
const S = await import('../js/devices/defs/ensoniq-sq.js');
const P = await import('../js/devices/defs/ensoniq-kt76-params.js');
const Q = await import('../js/devices/defs/ensoniq-sq-sequences.js');
const V = await import('../js/devices/defs/ensoniq-sq-sequences-view.js');
const sq1 = (await import('../js/devices/defs/ensoniq-sq1.js')).default;
const { readParam, writeParam, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const M = def._model, [prog, preset] = def.objects, ctx = { deviceId: 2, channel: 5, names: {} };
const p = (k) => prog.params.find((x) => x.key === k), init = (drum) => S.initProgram(drum, M);
const valuesOf = (x) => { const { min, max } = paramRange(x); return x.options ? x.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };

test('every parameter reads what it writes, in its kind of sound, and has its page', () => {
  for (const obj of def.objects) {
    assert.equal(new Set(obj.params.map((x) => x.key)).size, obj.params.length);
    const groups = new Set(obj.layout.map((l) => l.group));
    for (const x of obj.params) {
      assert.ok(groups.has(x.group) && obj.sections.some((s) => s.key === x.section), x.key);
      for (const base of obj.key === 'program' ? [init(), init(true)] : [obj.init()]) {
        if (obj.key === 'program' && /^(v\d|z\d)/.test(x.key) && P.isDrum(base) !== x.key.startsWith('z')) { assert.ok(x.dynamic(base, ctx).hidden, x.key); continue; }
        if (obj.key === 'program' && !P.isDrum(base)) base[203] |= 0xe0;
        if (/^t\dsound$/.test(x.key)) base.set([0, 0], 0x20 + 14 * (Number(x.key[1]) - 1));
        for (const v of valuesOf(x)) {
          const d = Uint8Array.from(base);
          if (/semi$/.test(x.key)) writeParam(d, obj.params.find((y) => y.key === x.key.replace('semi', 'oct')), 0);
          if (/oct$/.test(x.key)) writeParam(d, obj.params.find((y) => y.key === x.key.replace('oct', 'semi')), 0);
          writeParam(d, x, v);
          assert.equal(readParam(d, x), v, `${x.group} ${x.label} ${v}`);
          assert.notEqual(formatParam(x, v), '', x.label);
        }
      }
    }
  }
});

test('values as the unit writes them; waves by class; a zone without keys', () => {
  assert.deepEqual([formatParam(p('v1vol'), -50), formatParam(p('v1vol'), 14), formatParam(p('v1delay'), 251), formatParam(p('v1low'), 15), formatParam(p('v1high'), 113)], ['-50 dB', '+14 dB', 'KEYUP', 'D#0', 'F8']);
  assert.equal(p('v1vol').parse('-12 dB'), -12);
  const d = init();
  for (const v of [1, 2, 3]) writeParam(d, p(`v${v}on`), 0);
  assert.ok(!P.isDrum(d), 'the last voice stays on');
  writeParam(d, p('v1class'), 12);
  assert.deepEqual([d[0] & 15, d[54] & 127], [12, 0]);
  assert.equal(p('v1class').dynamic(d, ctx).options.length, 14);
  d[0] = 15;
  assert.equal(p('v1class').dynamic(d, ctx).options.at(-1)[1], 'DRUM-MAP', 'a sound that holds what the panel cannot choose still shows it');
  const z = init(true);
  assert.deepEqual([readParam(z, p('z1low')), readParam(z, p('z1high'))], [0, 44], 'the unit\'s own drum map starts below its lowest key');
  writeParam(z, p('z1low'), -1);
  assert.deepEqual([z[5], z[6], readParam(z, p('z1low')), readParam(z, p('z1high')), P.zoneUsed(z, 0)], [0, 0, -1, -1, false]);
  writeParam(z, p('z1low'), 40);
  assert.deepEqual([z[5], z[6]], [40, 40]);
});

test('an effect\'s modulation stays inside its own list: the unit goes astray on a number beyond it', () => {
  const fx = prog.params.filter((x) => x.group === 'Effect'), d = init();
  for (let from = 0; from < 13; from++) for (let to = 0; to < 13; to++) {
    writeParam(d, fx[0], from);
    d.fill(255, 193, 203);
    writeParam(d, fx[0], (to + 1) % 13); writeParam(d, fx[0], to);
    assert.equal(d[203] & 0xe0, 0x20 | (d[203] & 0xc0), 'the voices stay on');
    if (P.DESTINATIONS[to]) assert.ok(d[197] >> 4 < P.DESTINATIONS[to].length, `${from} -> ${to}`);
    for (const x of fx) { if (x.key === 'fx' || x.dynamic(d, ctx).hidden) continue; const v = readParam(d, x); assert.ok(x.options ? x.options.some(([y]) => y === v) : v >= x.min && v <= x.max, `${to} ${x.label} ${v}`); }
  }
});

test('its own family code and SysEx ID; sounds chosen on the MIDI channel by bank select; Store leaves the sequencer pages first', () => {
  const d = init(), [msg] = asList(prog.sendParam(p('v1vol'), 1, d, ctx));
  assert.deepEqual([msg.length, ...msg.slice(0, 6)], [415, 0xf0, 0x0f, 8, 0, 2, 2]);
  assert.deepEqual(prog.slots.recall(1, 85, ctx), [[0xb5, 32, 1], [0xc5, 85]]);
  const codes = prog.slots.store(0, 47, ctx, d).filter((m) => m[5] === 0).map((m) => m[8] * 16 + m[9]).filter((c) => c < 0x60);
  assert.deepEqual(codes, [0x14, 0x1c, 0x1c, 0x18, 4, 0x11, 0x1c]);
  assert.ok(def.recognise(msg) && !sq1.recognise(msg) && !def.recognise(S.programFrame(2, d)));
  assert.match(def.describe(msg), /KT-76 program "INIT"/);
  assert.equal(def.gapAfter(msg), 250);
  for (const u of def.unitSetup) assert.ok(u.name.length <= 50 && u.value.length <= 45 && u.where.length <= 90 && u.need.length <= 80 && u.more.length <= 170, u.name);
});

test('the simulator answers the editor: reads, live edits, Store, dumps, items', () => {
  const sim = def.simulate(), c = { deviceId: 0, channel: 0, names: {} }, tell = (out) => asList(out).flatMap((x) => sim.handle(Uint8Array.from(x)) || []);
  const now = () => prog.decode(tell(prog.request(c)).find(prog.match)), d = now();
  writeParam(d, p('v1fc1'), 33);
  tell(prog.sendParam(p('v1fc1'), 33, d, c));
  assert.deepEqual(now(), d);
  tell(prog.slots.recall(1, 1, c));
  assert.equal(P.programName(now()), P.romNames()[1]);
  prog.setName(d, 'MINE');
  tell(prog.slots.store(0, 32, c, d));
  const items = def.libraryItems([tell(def.fullDump[0].bytes(c)).find(S.isBank)]);
  assert.deepEqual([items.length, items[33].name], [81, 'MINE']);
  assert.equal(items[33].msgs.at(-1)[2], 8, 'stored with the KT\'s own code');
  const all = tell(def.fullDump[1].bytes(c));
  assert.ok(def.fullDump[1].expect(all));
  assert.equal(def.libraryItems([all.at(-1)]).length, 4);
});

test('presets: volume and pan as they are, the MIDI program in both its bytes, internal drums', () => {
  const d = preset.init(), q = (k) => preset.params.find((x) => x.key === k);
  assert.deepEqual([q('t1volume').max, q('t1pan').min, q('t1pan').max, readParam(d, q('t1pan'))], [127, -64, 63, 0]);
  const program = preset.params.find((x) => x.section === 'track1' && x.label === 'MIDI program');
  writeParam(d, program, 77);
  assert.deepEqual([d[0x26], d[0x29]], [0x80 | 77, 0x80 | 77]);
  writeParam(d, q('t1bank'), 0);
  const options = q('t1sound').dynamic(d, { names: {} }).options;
  assert.deepEqual([options.length, options[80][1]], [100, `80 ${P.romNames()[80]}`]);
});

test('the sequencer memory with its longer tail; pressure in and out; sounds of the page', () => {
  const K = M.sequences(V.SQ), mem = def.simulate().state.memory, parts = Q.splitMemory(mem);
  assert.deepEqual([parts.tail.length, parts.mark], [22, 0xffffea7a]);
  assert.deepEqual(Q.joinMemory(parts), mem);
  assert.deepEqual(Array.from(K.save(mem).slice(0, 6)), [0xf0, 0x0f, 8, 0, 0, 0]);
  const sounds = K.sounds({ ctx: { names: {} } }, M, '1:0');
  assert.deepEqual(sounds.map(([, l]) => l.length), [100, 100]);
  assert.match(sounds[0][1][80][1], /^INT 80 Rock Kit-EM$/);
});

test('translation: its own kind keeps every byte; drums; an SQ-1 sound and another maker\'s arrive', () => {
  for (const drum of [false, true]) { const d = init(drum); assert.deepEqual(prog.fromCommon(prog.toCommon(d), prog.init()).data, d); }
  const drum = prog.toCommon(init(true));
  assert.equal(drum.kind, 'rhythm');
  delete drum.extra;
  assert.ok(P.isDrum(prog.fromCommon(drum, prog.init()).data));
  const from = sq1.objects[0].toCommon(S.initProgram()), r = prog.fromCommon(from, prog.init());
  assert.ok(!P.isDrum(r.data) && r.data.length === 204);
  const common = { model: 1, kind: 'patch', voice: { mode: 'poly' }, osc: [{ wave: 'saw', coarse: 0, fine: 0 }, { wave: 'square', coarse: -5, fine: 10 }],
    filter: { type: 'lpf', cutoff: 0.5, envDepth: 0.4, env: { attack: 0.1, decay: 0.5, sustain: 0.2, release: 0.3 } }, amp: { level: 1, env: { attack: 0, decay: 0.4, sustain: 0.8, release: 0.2 } }, effects: { modulation: { type: 'Chorus', level: 0.5 } } };
  const x = prog.fromCommon(common, prog.init()).data, c = prog.toCommon(x);
  assert.deepEqual([c.osc[0].wave, c.osc[1].wave, c.osc[1].coarse], ['saw', 'square', -5]);
  assert.ok(Math.abs(c.filter.cutoff - 0.5) < 0.02 && Math.abs(c.amp.env.sustain - 0.8) < 0.02 && Math.abs(c.filter.envDepth - 0.4) < 0.03);
  for (const y of prog.params) { if (y.dynamic?.(x, ctx).hidden || y.options) continue; const v = readParam(x, y); assert.ok(v >= (y.min ?? 0) && v <= (y.max ?? 255), `${y.key} ${v}`); }
  const perf = preset.toCommon(preset.init());
  assert.deepEqual(preset.fromCommon(perf, preset.init()).data, preset.init());
});
