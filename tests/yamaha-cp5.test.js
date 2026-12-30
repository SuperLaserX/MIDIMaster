// Yamaha CP5 and CP50 (from their Data List and programs): messages, every setting, effects, voices and their pre-amplifiers, memories, the dump, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { FX } from '../js/devices/defs/yamaha-cp5-map.js';
import { PRE_AMP } from '../js/devices/defs/yamaha-cp5-params.js';
import { PRE_TYPES } from '../js/devices/defs/yamaha-cp5-starts.js';
import { PHRASES, KITS, VOICES_CP5, VOICES_CP50 } from '../js/devices/defs/yamaha-cp5-data.js';

const UNITS = await Promise.all(['cp5', 'cp50'].map(async (n) => (await import(`../js/devices/defs/yamaha-${n}.js`)).default)), [CP5, CP50] = UNITS;
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const object = (def, key) => def.objects.find((o) => o.key === key), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), param = (o, label, start = '') => o.params.find((p) => p.label === label && p.key.startsWith(start));
const text = (p, d) => { const v = shown(p, d), x = readParam(d, p); return v.options ? v.options.find(([o]) => o === x)?.[1] : formatParam(v, x); };
function open(def) {
  const sim = def.simulate(), handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { match, collect, complete }) => {
    const messages = handle(b).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
    if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
    return complete ? { messages } : messages[0];
  };
  return { sim, handle, api: { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach(handle) } };
}

test('CP5: its messages as the Data List prints them', () => {
  const F = CP5.format, b = F.bulk(ctx, [0x36, 0, 0], [1, 2, 3]);
  assert.deepEqual(F.ask(ctx, [0x0e, 0x43, 5]), [0xf0, 0x43, 0x20, 0x7f, 0x10, 0x0e, 0x43, 5, 0xf7]);
  assert.deepEqual(CP50.format.change({ deviceId: 2 }, [0x31, 1, 13], [36]), [0xf0, 0x43, 0x12, 0x7f, 0x11, 0x31, 1, 13, 36, 0xf7]);
  assert.deepEqual(b, [0xf0, 0x43, 0, 0x7f, 0x10, 0, 3, 0x36, 0, 0, 1, 2, 3, (-(3 + 0x36 + 6)) & 127, 0xf7]);
  for (const [i, v] of [[1, 0x41], [3, 0x6b], [4, 0x11], [13, 1]]) { const x = Uint8Array.from(b); x[i] = v; assert.equal(F.parseBulk(x), null); }
  assert.equal(CP50.recognise(Uint8Array.from(b)), false); assert.equal(CP5.recognise(Uint8Array.from(b)), true);
  UNITS.forEach((def, i) => { const [id] = def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7)); assert.deepEqual(id, [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x3f + i, 6, 0, 0, 0, 0x7f, 0xf7]); assert.deepEqual([...def.identity.family, ...def.identity.model], [0, 0x41, 0x3f + i, 6]); });
});

test('CP5: the byte counts of the bulk table; what each of the two has', () => {
  const F = CP5.format, addr = (def) => def.format.KIND.performance.blocks.map((b) => b.addr.map((x) => x.toString(16).padStart(2, '0')).join(''));
  for (const [base, n] of Object.entries({ '000000': 40, '002000': 20, '002100': 40, 300000: 24, 300100: 40, 300200: 24, 300300: 18, 300400: 18, 310000: 56, 320000: 40, 330000: 40, 340000: 40, 350000: 12, 360000: 6, 360100: 40, 360200: 40, 370000: 16 })) assert.equal(F.BLOCK[base].len, n, base);
  assert.equal(addr(CP5).length, 5 + 16 + 1 + 3 + 4); assert.deepEqual(addr(CP50), ['300000', '300100', '300200', '300300', '300400', '310000', '310100', '320000', '320100', '330000', '330100', '350000', '370000', '370100', '370200', '370300']);
  const sections = (def) => object(def, 'performance').sections.map((s) => s.key);
  assert.ok(sections(CP5).includes('mic') && !sections(CP50).includes('mic')); assert.equal(object(CP50, 'performance').params.some((p) => /Hammer|controller 2|Power|2$/.test(`${p.label} ${p.group}`.replace(/Zone 2.*|2 \w+$/, ''))), false);
});

test('CP5: start values and texts of the Data List', () => {
  const S = object(CP5, 'system'), s = S.init(), P = object(CP5, 'performance'), d = P.init(), t = (label, start = '') => text(param(P, label, start), d);
  assert.equal(text(param(S, 'Tune'), s), '0.0 cents'); assert.equal(text(param(S, 'Foot switch'), s), '88 foot switch'); assert.equal(text(param(S, 'Low frequency'), s), text(param(S, 'Low frequency'), s)); assert.equal(text(param(S, 'Receive channel'), s), '1');
  s[0x20] = 39; assert.equal(text(param(S, 'Performance'), s), 'D10 (040)');
  assert.equal(P.name(d), 'Init Perf'); assert.equal(t('Tempo'), '120'); assert.equal(t('Beat'), '4/4'); assert.equal(t('Start key'), 'all'); assert.equal(t('Phrase'), '001 8Beat (4/4, 97)'); assert.equal(t('Drum kit'), '001 Standard 1'); assert.equal(t('Detune', 'p1'), '0.0 Hz');
  assert.equal(t('Decay time', 'p1'), '0'); assert.equal(t('Striking position', 'p1'), 'normal'); assert.equal(text(param(S, 'Piano tuning curve'), s), 'flat'); assert.equal(t('Velocity offset', 'p1'), '64'); assert.deepEqual([PHRASES.length, KITS.length], [100, 14]);
  assert.deepEqual([VOICES_CP5, VOICES_CP50].map((l) => l.map(([, x]) => x.length)), [[2, 15, 48, 49, 34, 57, 35, 40, 29, 15], [1, 11, 34, 25, 25, 46, 26, 29, 20, 12]]);
  assert.deepEqual([1, 2, 3, 4].map((i) => readParam(d, param(P, 'Part', `p${i}_`))), [0, 1, 0, 0]); // right 1 plays
});

test('CP5: effects by type', () => {
  const P = object(CP5, 'performance'), d = P.init(), type = param(P, 'Modulation effect type', 'p1'), now = () => P.params.filter((p) => p.group === 'Modulation effect' && p.section === 'part1').map((p) => shown(p, d)).filter((p) => !p.hidden).map((p) => p.label);
  assert.deepEqual(Object.values(FX.EFFECTS).map((l) => Object.keys(l).length), [9, 50, 48, 40]);
  assert.deepEqual(now(), ['Modulation effect', 'Modulation effect type', 'Rate', 'Color', 'Drive']);
  assert.equal(text(P.params.find((p) => p.key.startsWith('p1_330000_04')), d), '1.223 Hz'); writeShown(d, type, 0x2800, ctx); assert.deepEqual(now().slice(2), ['Speed', 'Phase', 'Depth', 'Feedback', 'Mix']); assert.equal(text(P.params.find((p) => p.key.startsWith('p1_330000_06')), d), '180°');
  writeShown(d, type, 0x0420, ctx); assert.ok(!now().includes('LFO phase reset')); // the MOX has it, the CP5 not
  const out = list(P.sendParam(type, 0x0420, d, ctx)); assert.deepEqual(Array.from(out[0]).slice(5, 10), [0x33, 0, 0, 4, 0x20]); assert.equal(out.length, 1); // the unit loads the start values
  assert.deepEqual(list(P.sendParam(type, 0x0200, Object.assign(d, { [type.offset]: 2, [type.offset + 1]: 0, [type.offset + 4]: 7, [type.offset + 5]: 36 }), ctx)).slice(-1).map((x) => Array.from(x).slice(5, 10)), [[0x33, 0, 4, 7, 36]]); // but one above 127 goes along
  for (const [slot, l] of Object.entries(FX.EFFECTS)) for (const [code, [, name, rows]] of Object.entries(l)) for (const [i, lab, min, max, start] of rows) assert.ok(i < 16 && FX.EFFECT_LABELS[lab] && start >= min && start <= max, `${slot} ${code} ${name} ${i}`);
});

test('CP5: a voice brings its pre-amplifier, in the editor and in the unit', () => {
  const P = object(CP5, 'performance'), { sim, api } = open(CP5), d = P.init(), voice = param(P, 'Voice', 'p2'), all = shown(voice, d).options, code = (name) => all.find(([, t]) => t.endsWith(`: ${name}`))[0];
  const pre = () => P.params.filter((p) => p.group === 'Pre-amplifier' && p.section === 'part2').map((p) => shown(p, d)).filter((p) => !p.hidden).map((p) => p.label);
  api.send(P.sendAll.build(d, ctx)); assert.equal(text(voice, d), 'Piano: CF Grand'); assert.deepEqual(pre(), ['Pre-amplifier', 'Damper resonance']); assert.equal(all.length, 324);
  for (const [name, labels] of [['Dyno', ['Bass boost', 'Normal', 'Overtone', 'Volume', 'Input gain']], ['DX Crisp', ['Low', 'Low mid', 'High mid', 'High', 'Volume', 'Input gain']], ['E.Ba + Cym', []]]) {
    writeShown(d, voice, code(name), ctx); assert.deepEqual(pre(), ['Pre-amplifier', ...labels]); const out = list(P.sendParam(voice, code(name), d, ctx)); assert.equal(out.length, 2); api.send(out); assert.deepEqual(Uint8Array.from(sim.mem.edit.performance), d, name);
  }
  assert.equal(P.category(d), 'bass'); writeShown(d, voice, code('Dyno'), ctx); assert.equal(P.toCommon(d).parts[1].name, 'Dyno'); assert.equal(P.category(d), 'el-piano');
  assert.deepEqual(PRE_TYPES.flatMap(([, , l]) => l).sort(), VOICES_CP5.slice(0, 2).flatMap(([, l]) => l).sort()); assert.ok(PRE_TYPES.every(([type]) => PRE_AMP[type]));
  const kn = param(P, 'Knob 1 block'), ks = param(P, 'Knob 1 setting'); assert.ok(shown(ks, d).hidden); writeShown(d, kn, 7, ctx); assert.deepEqual(shown(ks, d).options.map(([, t]) => t).slice(0, 3), ['Rate', 'Color', 'Drive']);
  writeShown(d, kn, 5, ctx); assert.deepEqual(shown(ks, d).options, [[0, 'Decay'], [1, 'Release'], [2, 'Key-off noise'], [4, 'Striking position'], [6, 'Hammer stiffness']]);
});

test('CP5: what the unit moves along: note limits, the low band as a peak', () => {
  const P = object(CP5, 'performance'), S = object(CP5, 'system'), { sim, api } = open(CP5), d = P.init(), s = S.init(), low = param(P, 'Note limit low', 'p1'), high = param(P, 'Note limit high', 'p1');
  api.send(P.sendAll.build(d, ctx)); api.send(S.sendAll.build(s, ctx));
  for (const [p, v] of [[high, 47], [low, 60], [high, 10]]) { writeShown(d, p, v, ctx); api.send(P.sendParam(p, v, d, ctx)); } assert.deepEqual([readParam(d, low), readParam(d, high)], [10, 10]); assert.deepEqual(Uint8Array.from(sim.mem.edit.performance), d);
  const f = param(S, 'Low frequency'), q = param(S, 'Low shape'); for (const [p, v] of [[f, 4], [q, 1]]) { writeShown(s, p, v, ctx); api.send(S.sendParam(p, v, s, ctx)); } assert.equal(readParam(s, f), 10); assert.deepEqual(Uint8Array.from(sim.mem.edit.system), s);
  assert.equal(CP5.gapAfter(list(S.sendAll.build(s, ctx))[0]), 500); assert.equal(CP5.sendQuestion(list(S.sendAll.build(s, ctx))), null);
  assert.match(CP5.sendQuestion(list(P.slots.store(0x43, 0, ctx, d))).text, /^1 user/);
});

UNITS.forEach((def) => {
  const F = def.format, { name } = def;
  test(`${name}: objects; every setting has a page`, () => {
    assert.deepEqual(def.objects.map((o) => o.key), ['performance', 'system']);
    for (const o of def.objects) {
      assert.deepEqual(o.fromSyx(list(o.toSyx(o.init(), ctx)).map((x) => Uint8Array.from(x))), o.init(), o.key);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []);
      assert.deepEqual(o.sections.filter((s) => !o.params.some((p) => p.section === s.key)), []);
    }
    for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
    assert.ok(!def.fromDocs && def.unitSetup.length === 4 && def.coverage.includes('in an emulator, not on hardware'));
  });

  test(`${name}: every setting goes into the unit; both ends`, () => {
    let n = 0;
    for (const o of def.objects) {
      const { sim, handle, api } = open(def), d = o.init();
      F.toMessages(o.key, ctx, d, F.KIND[o.key].header).forEach(handle);
      const all = [...o.params.filter((p) => p.effectType), ...o.params.filter((p) => !p.effectType)];
      for (const end of [-1, 0]) for (const p of all) {
        const v = shown(p, d);
        if (v.hidden) continue;
        const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min'];
        writeShown(d, p, x, ctx); api.send(o.sendParam(p, x, d, {}));
        assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); assert.ok(String(formatParam(shown(p, d), x)).length, p.key); n++;
      }
      assert.deepEqual(d, Uint8Array.from(sim.mem.edit[o.key]), o.key);
    }
    assert.ok(n > 450, String(n));
  });

  test(`${name}: memories, names, the dump and its parts`, async () => {
    const o = open(def), P = object(def, 'performance');
    for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
    assert.deepEqual(P.slots.banks.map(([b]) => P.slots.writable(b)), [true, true, true, false, false, false, false, false, false]); assert.equal(P.slots.names(0x40)[0], 'CF Grand');
    for (const [bank] of P.slots.banks.slice(0, 3)) { const d = P.setName(P.init(), 'Kept'); P.slots.store(bank, 39, ctx, d).forEach(o.handle); assert.deepEqual(await P.slots.fetch(o.api, bank, 39), d); }
    const before = await P.slots.fetch(o.api, 0x40, 1); F.toMessages('performance', ctx, P.init(), [0x40, 1]).forEach(o.handle); assert.deepEqual(await P.slots.fetch(o.api, 0x40, 1), before); // a preset stays
    assert.equal((await P.slots.fetch(o.api, 0x46, 3)).length, P.size); // an external one plays, then it is read
    const steps = fullDumpSteps(def), msgs = [];
    for (const s of steps) { const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
    const all = def.libraryItems(msgs); assert.equal(all.length, 240 + 1); assert.ok(all.every((x) => x.object && x.msgs.length)); assert.equal(all.filter((x) => x.label.startsWith('User 3')).length, 40);
    assert.ok(all.flatMap((x) => x.msgs).every((m) => def.recognise(Uint8Array.from(m))));
  });

  test(`${name}: name boxes; a whole send leaves the MIDI connection`, async () => {
    const o = open(def), P = object(def, 'performance'), S = object(def, 'system'), d = P.init(), before = Uint8Array.from(d), [a, w] = P.nameField;
    a.set(d, 'Stage one'); w.set(d, 'TRACK 1'); assert.deepEqual([a.get(d), w.get(d)], ['Stage one', 'TRACK 1']); assert.equal(list(w.send(d, ctx, before)).length, 6);
    o.sim.mem.edit.system[0x15] = 1; const s = await S.fetch(o.api); o.api.g.objectData = {}; assert.equal(s[0x15], 1);
  });
});

test('CP5 and CP50: the shared sound model', () => {
  const [A, B] = UNITS.map((u) => object(u, 'performance')), d = A.setName(A.init(), 'Shared'); d[14] = 1; d[15] = 55;
  const same = A.fromCommon(A.toCommon(d), null); assert.deepEqual(same.data, d);
  const other = B.fromCommon(A.toCommon(d), null); assert.equal(B.name(other.data), 'Shared'); assert.ok(other.report.dropped.length); assert.equal(other.data[15], 55);
  const plain = A.fromCommon({ kind: 'performance', name: 'Two', keyMode: 'split', splitPoint: 48, parts: [{ level: 0.5, pan: -1, low: 0, high: 47 }, { transpose: 12, on: false }] }, null).data;
  const at = CP5.format.blockAt('performance', '310000', 0).at; assert.deepEqual([plain[14], plain[15], plain[at + 13], plain[at + 14], plain[at + 6], plain[at + 56 + 34], plain[at + 56 + 21]], [1, 48, 64, 1, 47, 0, 76]);
});
