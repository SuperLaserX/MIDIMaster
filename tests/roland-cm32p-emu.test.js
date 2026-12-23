// The CM-32P editor's own messages against the unit's OS 1.00 in an emulator (tools/roland/la/cm32p.mjs): start values, limits, tone
// names, stores, the whole send, the OS's two faults. Skipped without the images in re/roland/cm32p.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { factorySetup, factoryMemory, factorySystem, write, AT, PART, PATCH } from '../js/devices/defs/roland-cm32p.js';
import { TONES, CARDS } from '../js/devices/defs/roland-cm32p-tones.js';

const RE = new URL('../re/roland/', import.meta.url), at = (n) => new URL(n, RE);
const cardFile = (id) => at(`cm32p/un/${id.toLowerCase()}.bin.bin`);
const skip = { skip: !(existsSync(at('la/cm32p_100.bin')) && existsSync(at('cm32p/ic18.bin'))) && 're/roland/cm32p is missing' };
const obj = (k) => def.objects.find((o) => o.key === k), T = def._test;
const same = (a, b, msg) => { const bad = Array.from(a).map((x, i) => (x === b[i] ? null : `${i}: ${x} / ${b[i]}`)).filter(Boolean); assert.deepEqual(bad.slice(0, 8), [], msg); assert.equal(a.length, b.length, msg); };
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = (o) => { const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };

async function unit(card) {
  const { Cm32p } = await import('../tools/roland/la/cm32p.mjs');
  return new Cm32p({ rom: readFileSync(at('la/cm32p_100.bin')), pcm: ['ic18', 'ic19', 'ic20'].map((n) => readFileSync(at(`cm32p/${n}.bin`))), card: card ? readFileSync(cardFile(card)) : null }).boot(1500);
}
const context = () => ({ data: { performance: factorySetup(), memory: factoryMemory(), system: factorySystem(), patch: factorySetup().slice(0, PATCH) }, loaded: new Set(['performance', 'memory', 'system']), settings: {} });
const partsOf = (m) => Uint8Array.from([0, 1, 2, 3, 4, 5].flatMap((p) => Array.from(m.part(p))));
const memoryOf = (m) => Uint8Array.from(Array.from({ length: 128 }, (_, i) => Array.from(m.patch(i))).flat());
const text = (d) => Buffer.from(d.slice(0, 10)).toString('latin1').trimEnd();

test('switched on: the start values of the editor are the unit\'s', skip, async () => {
  const m = await unit(), s = factorySetup();
  same(partsOf(m), s.slice(0, 126), 'parts'); same(m.system(), [64, ...s.slice(126), 100], 'system');
  // the first program change fills the memory the right way, unless a write came first
  m.midi([[0xca, 0]], { quiet: 100 }); same(m.part(0).slice(0, PATCH), factoryMemory().slice(0, PATCH), 'program 1');
});

test('every value of every part field, and the limits of the OS', skip, async () => {
  const m = await unit(), o = obj('performance'), ctx = context(), d = ctx.data.performance;
  let n = 0;
  for (const p of o.params.filter((x) => x.section === 'part3' || x.section === 'common')) {
    const values = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i), keep = readParam(d, p);
    const few = p.key.startsWith('reserve') ? [0, 1, 31] : values.length > 30 ? [values[0], values[1], values[values.length >> 1], values.at(-2), values.at(-1)] : values;
    for (const v of few) {
      writeParam(d, p, v); m.midi(p.send(v, ctx, d), { quiet: 12 }); n++;
      same(m.part(3), d.slice(3 * PART, 4 * PART), `${p.label} ${v}`);
      const sys = m.system(); [1, 2, 3, 10, 11, 12, 13, 14, 15].forEach((i) => assert.equal(sys[i], d[125 + i], `${p.label} ${v}: system byte ${i}`));
    }
    writeParam(d, p, keep); m.midi(p.send(keep, ctx, d), { quiet: 12 });
    if (!p.options && !p.key.startsWith('reserve') && p.max < 127) { // one more than the highest is cut by the OS itself
      const over = Uint8Array.from(d); over[p.offset] = p.max + 1; m.midi(p.send(p.max + 1, context(), over), { quiet: 12 });
      assert.equal(p.section === 'common' ? m.system()[p.offset - 125] : m.part(3)[p.offset - 3 * PART], p.max, `${p.label}: highest value`);
      m.midi(p.send(keep, ctx, d), { quiet: 12 });
    }
  }
  assert.ok(n >= 230, `${n} values`);
  assert.deepEqual(m.out, [], 'the unit never sends a byte');
});

test('tone numbers: the unit loads the tone the list names, all 84', skip, async () => {
  const m = await unit(), o = obj('patch'), ctx = context(), tone = o.params.find((p) => p.key === 't0');
  T.target.part = 0;
  for (let n = 0; n < 84; n++) { const d = o.init(); writeParam(d, tone, n); m.midi(tone.send(n, ctx, d), { quiet: 25 }); assert.equal(text(m.tone(0)), TONES[n][0], `tone ${n + 1}`); }
});

test('card tones: names of two cards, and no card', skip, async (t) => {
  const o = obj('patch'), tone = o.params.find((p) => p.key === 't0');
  for (const id of [CARDS.at(-5)[0], CARDS.find((c) => c[0].includes('U110'))[0]]) {
    if (!existsSync(cardFile(id))) { t.diagnostic(`${id} is missing`); continue; }
    const m = await unit(id), tones = CARDS.find((c) => c[0] === id)[2], ctx = context();
    for (let n = 0; n < tones.length; n++) { const d = o.init(); writeParam(d, tone, 128 + n); m.midi(tone.send(128 + n, ctx, d), { quiet: 25 }); assert.equal(text(m.tone(0)), tones[n][0], `${id} ${n + 1}`); }
  }
});

test('the whole send: random settings arrive byte for byte with no pauses, all but the reserves of parts 2-6', skip, async () => {
  const m = await unit(), ctx = context(), { data } = ctx;
  data.performance = T.cleanSetup(random(obj('performance'))); data.performance.set([4, 3, 2, 1, 0, 21], 126 + 3);
  data.memory = obj('memory').fromSyx(write(AT.patches, random(obj('memory'))).map((x) => Uint8Array.from(x))); data.system = Uint8Array.from([90, 77]);
  m.midi(T.everything(ctx), { quiet: 100 });
  same(partsOf(m), data.performance.slice(0, 126), 'parts'); same(memoryOf(m), data.memory, 'memory');
  const s = m.system(); same([s[0], ...s.slice(1, 5), ...s.slice(10, 16), s[16]], [90, ...data.performance.slice(126, 130), ...data.performance.slice(135), 77], 'system');
  assert.deepEqual(Array.from(s.slice(5, 10)), [0, 0, 0, 0, 0], 'the fault the pages warn of (5941h)');
  // a program change plays the stored patch
  const ch = data.performance[135]; if (ch < 16) { m.midi([[0xc0 | ch, 17]], { quiet: 60 }); same(m.part(0).slice(0, PATCH), data.memory.slice(17 * PATCH, 18 * PATCH), 'program 18'); }
});

test('the first store: patches 65-128 stay right, though the OS spoils them after a write of its own', skip, async () => {
  const bad = await unit(); bad.midi(write(AT.patches, factoryMemory().slice(0, PATCH)));
  assert.ok(memoryOf(bad).slice(65 * PATCH).some((v, i) => v !== factoryMemory()[65 * PATCH + i]), 'the fault (5809h)');
  const demo = def.simulate(); demo.handle(Uint8Array.from(write(AT.patches, factoryMemory().slice(0, PATCH))[0]));
  same(memoryOf(bad), demo.state.patches, 'the demo unit has the same fault');
  const m = await unit(), ctx = context(), d = obj('patch').init(); d[1] = 33; d[13] = 9;
  m.midi(obj('patch').slots.store(0, 20, ctx, d)); same(memoryOf(m), ctx.data.memory, 'after the first store');
  m.midi(obj('patch').slots.store(1, 63, ctx, d)); same(memoryOf(m), ctx.data.memory, 'after the second');
  assert.equal(m.patch(127)[13], 9);
});

test('reset brings the start values back, master tune moves in cents', skip, async () => {
  const m = await unit(), ctx = context(), sys = obj('system');
  m.midi(T.everything({ ...ctx, data: { ...ctx.data, performance: T.cleanSetup(random(obj('performance'))) } }), { quiet: 60 });
  const sent = []; const reset = sys.actions.find((a) => /Reset/.test(a.label));
  await reset.run({ confirm: async () => true, send: (x) => sent.push(x), g: { objectData: {}, setObjectData() {} } });
  m.midi(sent.flatMap((x) => (Array.isArray(x[0]) || x[0]?.length ? [...x] : [x])), { quiet: 500 }); const s = factorySetup();
  same(partsOf(m), s.slice(0, 126), 'parts'); same(m.system(), [64, ...s.slice(126), 100], 'system');
  assert.deepEqual(Array.from(m.bytes(0x397e, 6)), [0, 0, 0, 0, 0, 0], 'no part is left silent (a reset alone leaves those whose card is missing so)');
  const alone = await unit(); alone.midi([...write(AT.parts, [1, 5]), sent[0][0]], { quiet: 500 }); assert.equal(alone.bytes(0x397e, 1)[0], 0xff, 'the fault itself');
  // the pitch the OS gives the chip, for the lowest, middle and highest tuning
  const pitch = (v) => {
    const [tune] = sys.params; ctx.data.system[0] = v; m.midi(tune.send(v, ctx, ctx.data.system), { quiet: 20 });
    m.log = []; m.midi([[0x9c, 60, 100]], { quiet: 60 }); const seen = m.log; m.log = null; m.midi([[0x8c, 60, 0]], { quiet: 300 });
    return seen;
  };
  const lo = pitch(0), hi = pitch(127); assert.ok(lo.length && hi.length); assert.notDeepEqual(lo.map((x) => x[2]), hi.map((x) => x[2]));
});
