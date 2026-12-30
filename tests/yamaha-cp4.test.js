// Yamaha CP4 STAGE and CP40 STAGE (from their own program 1.01): messages, every setting, voices, effects with their presets, memories, the dump, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { FX } from '../js/devices/defs/yamaha-cp4-map.js';

const UNITS = await Promise.all(['cp4', 'cp40'].map(async (n) => (await import(`../js/devices/defs/yamaha-${n}-stage.js`)).default)), [CP4, CP40] = UNITS;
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

test('CP4 STAGE: its messages as the program takes them; what each of the two has', () => {
  const F = CP4.format, addr = (def) => def.format.KIND.performance.blocks.map((b) => b.addr.map((x) => x.toString(16).padStart(2, '0')).join(''));
  assert.deepEqual(F.ask(ctx, [0x0e, 0x50, 5]), [0xf0, 0x43, 0x20, 0x7f, 0x1a, 0x0e, 0x50, 5, 0xf7]); assert.deepEqual(CP40.format.change({ deviceId: 2 }, [0x37, 1, 13], [36]), [0xf0, 0x43, 0x12, 0x7f, 0x1b, 0x37, 1, 13, 36, 0xf7]);
  assert.deepEqual(F.bulk(ctx, [0x36, 0, 0], [1, 2, 3]).slice(0, 13), [0xf0, 0x43, 0, 0x7f, 0x1a, 0, 3, 0x36, 0, 0, 1, 2, 3]);
  // the system block of the CP4 as its program sent it, with its own checksum
  const own = Uint8Array.from('f043007f1a003000000000000004000000400001000000000000004001010001000000000001027f000000000601010101010000000058040b0054f7'.match(/../g).map((x) => parseInt(x, 16))); assert.equal(F.parseBulk(own).data.length, 48); assert.ok(CP4.recognise(own) && !CP40.recognise(own));
  for (const [base, n] of Object.entries({ '000000': 48, '000500': 16, '002000': 20, '002100': 40, 360000: 30, 360100: 40, 360200: 41, 370000: 72, 380000: 40, 390000: 40, '3a0000': 16 })) assert.equal(F.BLOCK[base].len, n, base);
  assert.deepEqual(addr(CP4), ['360000', '360100', '360200', '370000', '370100', '370200', '380000', '380100', '380200', '390000', '390100', '390200', '3a0000', '3a0100', '3a0200', '3a0300']); assert.equal(addr(CP40).length, 13);
  UNITS.forEach((def, i) => { const [id] = def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7)); assert.deepEqual(id, [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x49 + i, 6, 0, 0, 0, 0x7f, 0xf7]); assert.deepEqual([...def.identity.family, ...def.identity.model], [0, 0x41, 0x49 + i, 6]); });
  const all = (def) => def.objects.flatMap((o) => o.params.map((p) => p.label)).join(); assert.match(all(CP4), /Foot controller 2/); assert.doesNotMatch(all(CP40), /Foot controller 2|Low mid|High mid/);
});

test('CP4 STAGE: voices by name, and what they show', () => {
  assert.deepEqual(UNITS.map((u) => u.voices.options.length), [433, 297]);
  const P = object(CP4, 'performance'), d = P.init(), voice = param(P, 'Voice', 'p1'), all = voice.options, code = (n) => CP4.voices.code(n), has = (l) => !shown(param(P, l, 'p1'), d).hidden;
  assert.equal(text(voice, d), 'CFX grand 1: CFX St'); assert.deepEqual([has('Key-off volume'), has('Striking position')], [true, false]); assert.equal(new Set(all.map(([c]) => c)).size, 433);
  writeShown(d, voice, code('Dyno'), ctx); assert.deepEqual(list(P.sendParam(voice, code('Dyno'), d, {})).map((x) => Array.from(x).slice(5, 9)), [[0x37, 0, 1, 3], [0x37, 0, 2, 4]]); assert.ok(has('Striking position')); assert.equal(P.category(d), 'el-piano'); assert.equal(text(param(P, 'Striking position', 'p1'), d), 'normal');
  writeShown(d, voice, code('Jazz'), ctx); assert.equal(d[voice.block.at + 1], 32); assert.deepEqual([has('Key-off volume'), has('Striking position')], [false, false]);
  assert.equal(CP40.voices.name(3 << 7 | 16), 'CP88Trem'); assert.equal(CP40.voices.code('CP88 Trem'), 3 << 7 | 16); assert.ok(CP40.voices.strike(3 << 7 | 8) && !CP40.voices.strike(3 << 7 | 9) && CP40.voices.keyOff(3 << 7 | 16) && !CP40.voices.keyOff(3 << 7 | 17));
});

test('CP4 STAGE: effects by type, with presets', () => {
  const P = object(CP4, 'performance'), d = P.init(), type = param(P, 'Type', 'p1_38'), now = (key = 'p1_38') => P.params.filter((p) => p.key.startsWith(key)).map((p) => shown(p, d)).filter((p) => !p.hidden).map((p) => p.label);
  assert.deepEqual(Object.values(FX.EFFECTS).map((l) => Object.keys(l).length), [11, 9, 63]); assert.deepEqual(now(), ['Insertion A', 'Type']);
  writeShown(d, type, 0x1000, ctx); assert.deepEqual(now(), ['Insertion A', 'Type', 'Bass', 'Treble', 'Vibrato depth', 'Vibrato speed', 'Volume', 'Input gain', 'Vibrato']);
  writeShown(d, type, 0x0320, ctx); assert.ok(now().includes('Preset')); assert.deepEqual(shown(param(P, 'Preset', 'p1_38'), d).options.map(([, t]) => t), ['Basic', 'Fast', 'Deep', 'Slow', 'Flangy']); assert.ok(param(P, 'Preset', 'p1_38').loads);
  assert.deepEqual(Array.from(P.sendParam(type, 0x0320, d, {})).slice(5, 10), [0x38, 0, 0, 3, 0x20]);
  writeShown(d, type, 0x1509, ctx); const q = (l) => P.params.find((p) => p.key.startsWith('p1_38') && shown(p, d).label === l), set = (l, v) => { writeShown(d, q(l), v, ctx); return text(q(l), d); };
  assert.deepEqual([set('Bass frequency', 4), set('Mid frequency', 72), set('Treble frequency', 124), set('Mid Q', 12), set('Mid gain', 41), set('Input gain', 72)], ['20 Hz', '1 kHz', '20 kHz', '1.00', '-11.5 dB', '+4.0 dB']);
  for (const [slot, l] of Object.entries(FX.EFFECTS)) for (const [code, [, name, rows]] of Object.entries(l)) for (const [i, lab, min, max, start] of rows) assert.ok(i < 16 && FX.EFFECT_LABELS[lab] && start >= min && start <= max, `${slot} ${code} ${name} ${i}`);
});

test('CP40 STAGE: one part for layer and split; the CP4 has both', () => {
  for (const [def, want] of [[CP40, [0, 1]], [CP4, [1, 1]]]) { const P = object(def, 'performance'), { sim, api } = open(def), d = P.init(); api.send(P.sendAll.build(d, ctx)); for (const l of ['Layer', 'Split']) { const p = param(P, l); writeShown(d, p, 1, ctx); api.send(P.sendParam(p, 1, d, {})); } assert.deepEqual([d[14], d[15]], want); assert.deepEqual(Uint8Array.from(sim.mem.edit.performance), d); }
  assert.equal(param(object(CP4, 'performance'), 'Insertion effects of').options.length, 7); assert.equal(param(object(CP40, 'performance'), 'Insertion effects of').options.length, 4);
});

UNITS.forEach((def) => {
  const F = def.format, { name } = def;
  test(`${name}: objects; every setting has a page`, () => {
    assert.deepEqual(def.objects.map((o) => o.key), ['performance', 'system']);
    for (const o of def.objects) {
      assert.deepEqual(o.fromSyx(list(o.toSyx(o.init(), ctx)).map((x) => Uint8Array.from(x))), o.init(), o.key);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []); assert.deepEqual(o.sections.filter((s) => !o.params.some((p) => p.section === s.key)), []);
    }
    for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
    assert.ok(!def.fromDocs && def.unitSetup.length === 4 && def.coverage.includes('in an emulator, not on hardware'));
  });

  test(`${name}: every setting goes into the unit; both ends`, () => {
    let n = 0;
    for (const o of def.objects) {
      const { sim, handle, api } = open(def), d = o.init(); F.toMessages(o.key, ctx, d, F.KIND[o.key].header).forEach(handle);
      const all = [...o.params.filter((p) => p.effectType || p.loads), ...o.params.filter((p) => !p.effectType && !p.loads)];
      for (const end of [-1, 0]) for (const p of all) {
        const v = shown(p, d); if (v.hidden) continue;
        const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min']; writeShown(d, p, x, ctx); api.send(o.sendParam(p, x, d, {}));
        assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); assert.ok(String(formatParam(shown(p, d), x)).length, p.key); n++;
      }
      assert.deepEqual(d, Uint8Array.from(sim.mem.edit[o.key]), o.key);
    }
    assert.ok(n > 450, String(n));
  });

  test(`${name}: memories, name, the dump and its parts`, async () => {
    const o = open(def), P = object(def, 'performance'), S = object(def, 'system');
    for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
    const d = P.setName(P.init(), 'Kept'), store = P.slots.store(0x50, 127, ctx, d); store.forEach(o.handle); assert.deepEqual(await P.slots.fetch(o.api, 0x50, 127), d); assert.match(def.sendQuestion(list(store)).text, /^1 performance/); assert.equal(def.sendQuestion(list(P.sendAll.build(d, ctx))), null);
    const steps = fullDumpSteps(def), msgs = [];
    for (const s of steps) { const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
    const all = def.libraryItems(msgs); assert.equal(all.length, 128 + 1); assert.ok(all.every((x) => x.object && x.msgs.length)); assert.ok(all.flatMap((x) => x.msgs).every((m) => def.recognise(Uint8Array.from(m))));
    const before = Uint8Array.from(d); P.nameField.set(d, 'Kemp two'); assert.equal(list(P.nameField.send(d, ctx, before)).length, 5); assert.equal(P.name(d), 'Kemp two');
    o.sim.mem.edit.system[0x15] = 0; const s = await S.fetch(o.api); assert.equal(s[0x15], 0); assert.equal(def.gapAfter(list(S.sendAll.build(s, ctx))[0]), 500);
  });
});

test('CP4 STAGE and CP40 STAGE: the shared sound model', () => {
  const [A, B] = UNITS.map((u) => object(u, 'performance')), d = A.setName(A.init(), 'Shared'), at = (def, i) => def.format.blockAt('performance', '370000', i).at, put = (i, n) => { const c = CP4.voices.code(n); d[at(CP4, i) + 1] = c >> 7; d[at(CP4, i) + 2] = c & 127; };
  put(0, '75Rd I'); put(1, 'Choir 1'); put(2, 'A.Ba + Cym'); d[15] = 1; d[16] = 55; d[29] = 5; assert.deepEqual(A.fromCommon(A.toCommon(d), null).data, d);
  const x = B.fromCommon(A.toCommon(d), null), names = B.toCommon(x.data).parts.map((p) => p.name); assert.equal(B.name(x.data), 'Shared'); assert.deepEqual(names, ['75Rd I', 'A.Ba + Cym']); assert.deepEqual([x.data[16], x.data[29]], [55, 3]); assert.equal(x.data[at(CP40, 1) + 3], 1);
  const y = A.fromCommon(B.toCommon(x.data), null).data; assert.equal(y[29], 5); assert.deepEqual(A.toCommon(y).parts.map((p) => p.name).filter((_, i) => i !== 1), ['75Rd I', 'A.Ba + Cym']);
  const plain = A.fromCommon({ kind: 'performance', name: 'Two', keyMode: 'split', splitPoint: 48, parts: [{ level: 0.5, pan: -1 }, { transpose: 12, on: false }] }, null).data; assert.deepEqual([plain[15], plain[16], plain[at(CP4, 0) + 13], plain[at(CP4, 0) + 14], plain[at(CP4, 1) + 21]], [1, 48, 64, 1, 76]);
});
