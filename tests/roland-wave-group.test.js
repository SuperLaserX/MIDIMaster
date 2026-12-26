// Wave group type and group ID of a tone or a rhythm key: a unit finds a wave or a sample only under a group ID of its type, so each editor on the XV
// modules sends the ID with the type. Which IDs a unit's samples have: its own OS, run in tools/roland (skipped without the images).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDt1 } from '../js/core/midi/roland.js';

const tools = async (path) => { try { return await import(path); } catch { return { haveImage: () => false, haveRom: () => false }; } };
const F = await tools('../tools/roland/fantom/unit.mjs'), SN = await tools('../tools/roland/sn/board.mjs'), XV = await tools('../tools/roland/xv/unit.mjs'), G = await tools('../tools/roland/fantom/fantomg.mjs');
const NO = 'no OS image', ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const defOf = async (f) => (await import(`../js/devices/defs/roland-${f}.js`)).default;
const FOUND = [[1, 'PRESET'], [2, 'USER'], [3, 'CARD']], OWN = FOUND.slice(1), ONE = [[1, 'USER']];

// [editor, {type: its IDs}, the ID that a change to a sample type sends]
const UNITS = [
  ['fantom-s', { 2: FOUND, 3: OWN }, 2], ['fantom-x', { 2: FOUND, 3: OWN }, 2], ['fantom-xr', { 2: FOUND, 3: OWN }, 2], ['fantom-xa', { 2: FOUND, 3: OWN }, 2], ['juno-g', { 2: FOUND }, 2],
  ['mc909', { 3: FOUND }, 2], ['mc808', { 3: FOUND }, 2], ['juno-ds', { 2: ONE, 3: ONE }, 1], ['xv-5080', { 3: ONE }, 1],
  ['fantom-g', { 2: [[2, 'USER']], 3: [[2, 'USER']] }, 2], ['juno-di', {}], ['juno-stage', {}], ['xv-5050', {}], ['xv-3080', {}], ['xv-88', {}],
];
for (const [name, samples, first] of UNITS) {
  test(`${name}: a new wave group type goes out with a group ID of that type`, async () => {
    const def = await defOf(name);
    for (const key of ['patch', 'rhythm']) {
      const o = def.objects.find((q) => q.key === key), type = o.params.find((p) => p.wave === 'type'), id = o.params[o.params.indexOf(type) + 1], d = o.init();
      assert.equal(id.wave, 'id');
      const types = (type.dynamic?.(d, ctx) ?? type).options.map(([v]) => v), sampled = Object.keys(samples).map(Number);
      assert.deepEqual(types.filter((v) => v > (name.startsWith('xv') || name.startsWith('mc') ? 2 : 1)), sampled, 'sample types only where the unit has samples');
      for (const v of types) {
        for (let i = 0; i < 4; i++) d[id.offset + i] = [0, 0, 0, 9][i]; // left from the type before; the page sends first and calls after() then
        d[type.offset] = v;
        const want = sampled.includes(v) ? first : 1, m = type.send(v, ctx, d), q = parseDt1(Uint8Array.from(Array.isArray(m[0]) || m[0]?.length ? m[0] : m), def.sysexModel ?? modelOf(m));
        assert.deepEqual(Array.from(q.data), [v, 0, 0, 0, want], `${key} type ${v}`);
        assert.deepEqual(parseDt1(Uint8Array.from(type.send(v, ctx, d, o.init())), modelOf(m)).data.at(-1), 9, 'from one sound to another: the sound\'s own ID');
        type.after(d, v); assert.equal(id.read(d), want);
        if (sampled.includes(v)) assert.deepEqual(id.dynamic(d, ctx).options, samples[v]);
      }
    }
  });
}
/** The model ID bytes of a message: what stands before the command 12h. */
const modelOf = (m) => { const b = Array.from(m[0]?.length ? m[0] : m); return b.slice(3, b.indexOf(0x12, 3)); };

// type: MIDI value to the engine's own number (0 waves, 2 SRX, 3 a sample, 4 a multisample); group: (that number, group ID) to the engine's own group; find: (-, group ID, number from 0) gives the sample's record, its three
// tables follow it; multi: the reader of multisamples, its count and table of groups at +104 and +108
const AT = {
  fs: ['Fantom-S', 0x8cca6c10, 0x8cca6d10, 0x8c064920, 0x8cca5e00], fx: ['Fantom-X', 0x8cf6da10, 0x8cf6db10, 0x8c063910, 0x8cf6cb40, 2], fxr: ['Fantom-XR', 0x8c8fe270, 0x8c8fe370, 0x8c0637e0, 0x8c8fd450, 2], fxa: ['Fantom-Xa', 0x8caf3420, 0x8caf3520, 0x8c062cb0, 0x8caf2610],
  jg: ['JUNO-G', 0x8cae5f10, 0x8cae6010, 0x8c063870, 0x8cae5040], mc909: ['MC-909', 0x8c70dd50, 0x8c70de50, 0x8c0328b0], mc808: ['MC-808', 0x8c305760, 0x8c3058b0, 0x8c062b50],
};
for (const [id, [name, type, group, find, multi, waves = 1]] of Object.entries(AT)) {
  test(`${name} OS: samples are behind the group IDs 1 to 3, multisamples behind 2 and 3, and no others`, { skip: F.haveImage(id) ? false : NO }, () => {
    const { m } = new F.Unit(id), r32 = (a) => m.r32(a) >>> 0;
    assert.deepEqual([0, 1, 2, 3].map((v) => m.call(type, [v], 1000) | 0), multi ? [0, 2, 3, 4] : [0, 4, 2, 3]);
    assert.deepEqual([0, 1, 2, 3, 4, 99].map((g) => m.call(group, [3, g], 1000) | 0), [0, 1, 2, 3, 0, 0]);
    assert.deepEqual([0, 1, 2, 3, 99].map((g) => m.call(group, [0, g], 1000) | 0), [0, 1, waves, 1, 1]); // its own waves: A and B on the Fantom-X and -XR only
    [0x70, 0x74, 0x78].forEach((o, i) => m.w16(r32(find + o) + 4 * 4, 100 * (i + 1))); // sample 5 of each group
    assert.deepEqual([0, 1, 2, 3, 4, 5].map((g) => m.call(find, [0, g, 4], 1000) | 0), [-1, 100, 200, 300, -1, -1]);
    if (!multi) return;
    assert.equal(m.r16(r32(multi + 0x104)), 3); // the highest group
    assert.deepEqual([0, 1, 2, 3].map((g) => r32(r32(multi + 0x108) + 4 * g) > 0), [false, false, true, true]);
  });
}

// type(r4), group(type of the engine, ID): pure functions of the conversion of a tone for the sound engine
for (const [id, name, type, group, types, ids] of [
  ['junods', 'JUNO-DS', 0x0c20327c, 0x0c2032b4, [0, 2, 3, 4], { 3: [0, 1, 0, 0, 0], 4: [0, 1, 1, 1, 1] }],
  ['junodi', 'Juno-Di', 0x0c1a11a8, 0x0c1a11dc, [0, 2, 4, 4], { 4: [0, 0, 0, 0, 0] }],
  ['junostage', 'JUNO-STAGE', 0x0c29a9a8, 0x0c29a9e0, [0, 2, 4, 4], { 4: [0, 0, 0, 0, 0] }],
]) {
  test(`${name} OS: ${id === 'junods' ? 'its samples have the group ID 1' : 'no group ID gives a sample'}`, { skip: SN.haveImage(id) ? false : NO }, () => {
    const b = new SN.Board(id); b.reset();
    const run = (f, ...a) => b.call(f, ...a) | 0;
    assert.deepEqual([0, 1, 2, 3].map((v) => run(type, v)), types);
    for (const [t, want] of Object.entries(ids)) assert.deepEqual([0, 1, 2, 3, 99].map((g) => run(group, Number(t), g)), want, `type ${t}`);
  });
}

test('Fantom-G OS: a tone and a pad of a sample set play a sample under every group ID but 0; the keys of a multisample need 2 (roland-fantom-g-emu.test.js)', { skip: G.haveImage() ? false : NO }, () => {
  const u = new G.FantomG(), group = 0x885e22e8;
  assert.deepEqual([0, 1, 2, 3].map((v) => u.fn(0x885e22a8, [v]) | 0), [0, 2, 3, 4]);
  assert.deepEqual([[3, [0, 1, 2, 3, 99]], [4, [0, 1, 2, 3, 99]]].map(([t, ids]) => ids.map((g) => u.fn(group, [t, g]) | 0)), [[0, 2, 2, 2, 2], [0, 1, 1, 1, 1]]);
  // the wave of a pad (885e2658): its type is always 2, a sample; its group ID goes through the same function
  const op = (a) => u.m.r16(a) & 0xffff, target = (a) => a + 4 + 2 * (((op(a) & 0xfff) ^ 0x800) - 0x800);
  assert.deepEqual([target(0x885e2690), op(0x885e2692), target(0x885e26a2)], [0x885e22a8, 0xe402, group]);
});

test('XV-5080 OS: it has one place for samples, number 1', { skip: XV.haveRom('5080') ? false : NO }, () => {
  const c = XV.cpu(5080);
  assert.deepEqual([0, 1, 2, 3, 99].map((g) => (c.call(0xe6461a, [g], 1e4) >>> 0) > 0), [false, true, false, false, false]);
});

// what prepares a tone for the engine asks these two: (type) -> the engine's type, (type, group ID) -> its group, 0: none (XV-5080: DE0D9A)
for (const [id, type, group] of [['5080', 0xde0bea, 0xde0bb0], ['3080', 0xec3caa, 0xec3c70], ['88', 0xed37aa, 0xed3770], ['5050', 0x662266, 0x66230c]]) {
  test(`XV-${id} OS: a sample (type 3) and an internal wave play under every group ID but 0`, { skip: XV.haveRom(id) ? false : NO }, () => {
    const c = XV.cpu(id); XV.helpers(c);
    assert.deepEqual([0, 1, 2, 3, 4].map((v) => c.call(type, [v], 1e5) | 0), [0, 1, 2, 3, 4]);
    for (const t of [0, 3]) assert.deepEqual([0, 1, 2, 3, 99].map((g) => c.call(group, [t, g], 1e5) | 0), [0, 1, 1, 1, 1], `type ${t}`);
  });
}

test('XV-5080 OS: its own Wave page writes group ID 1 with a sample, and shows a sample under any ID as the same group', { skip: XV.haveRom('5080') ? false : NO }, () => {
  const c = XV.cpu('5080'); XV.helpers(c);
  const [A, B] = [0x1300000, 0x1300040], page = (id) => { c.w32(A, 3); c.w32(A + 4, id); c.w32(A + 8, 77); c.call(0xe3d0fa, [A, B], 1e5); return [0, 2, 4].map((i) => c.r16(B + i) & 0xffff); };
  assert.deepEqual([1, 2, 99].map(page), Array(3).fill([20, 1, 77]));
  c.call(0xe3d1b0, [B, A], 1e5);
  assert.deepEqual([0, 4, 8].map((i) => c.r32(A + i)), [3, 1, 77]);
});
