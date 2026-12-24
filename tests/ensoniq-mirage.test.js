// Ensoniq Mirage editor, OS 3.1 / 3.2 (js/devices/defs/ensoniq-mirage.js): its program changes and the demo unit. The checks against the
// Mirage's own OS: ensoniq-mirage-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as M from '../js/devices/defs/ensoniq-mirage.js';

const { B, panel } = def._test, P = Object.fromEntries(M.PARAMS.map((p) => [p.key, p])), ctx = { channel: 5 };
const data = (half, sound, program) => { const d = M.init(); d[B.half] = half; d[B.sound] = sound; d[B.program] = program; return d; };

test('Mirage: the program change chart of the manual', () => {
  // both halves: sound 1-3 with program 1 = 0-2, program 2 = 3-5 ...; select program 1-4 = 12-15; lower +16, upper +32
  assert.deepEqual([1, 2, 3].map((s) => M.loadNumber(M.BOTH, s, 1)), [0, 1, 2]);
  assert.deepEqual([1, 2, 3, 4].map((p) => M.loadNumber(M.BOTH, 3, p)), [2, 5, 8, 11]);
  assert.deepEqual([1, 2, 3, 4].map((p) => M.selectNumber(M.BOTH, p)), [12, 13, 14, 15]);
  assert.deepEqual([M.loadNumber(M.LOWER, 1, 1), M.selectNumber(M.LOWER, 4), M.loadNumber(M.UPPER, 1, 1), M.selectNumber(M.UPPER, 4)], [16, 31, 32, 47]);
  const seen = new Set();
  for (const half of [0, 1, 2]) for (const p of [1, 2, 3, 4]) {
    for (const s of [1, 2, 3]) { const n = M.loadNumber(half, s, p); seen.add(n); assert.deepEqual(M.meaning(n), { half, program: p, sound: s }); }
    const n = M.selectNumber(half, p); seen.add(n); assert.deepEqual(M.meaning(n), { half, program: p });
  }
  assert.equal(seen.size, 48, 'every number 0-47 once');
  assert.equal(M.meaning(48), null);
});

test('Mirage: messages of the page', () => {
  assert.deepEqual(panel.sendParam(P.program, 3, data(M.UPPER, 2, 3), ctx), [[0xc5, 46], [0xb5, 0x60, 0x7f]], 'the + message after it: [84] = 3 waits for it');
  assert.deepEqual(M.loadMsgs(data(M.LOWER, 2, 3), ctx), [[0xc5, 16 + 7], [0xb5, 0x60, 0x7f]]);
  assert.deepEqual(panel.sendParam(P.half, 1, data(M.LOWER, 2, 3), ctx), [], 'the half and the sound number send nothing');
  assert.deepEqual(panel.sendParam(P.sound, 2, data(M.LOWER, 2, 3), ctx), []);
  const d = M.init(); d[B.omni] = 0;
  assert.deepEqual(panel.sendParam(P.omni, 0, d, ctx), [[0xb5, 0x7c, 0]]);
  d[B.omni] = 1; assert.deepEqual(panel.sendParam(P.omni, 1, d, ctx), [[0xb5, 0x7d, 0]]);
  assert.equal(def.gapAfter(Uint8Array.from([0xc5, 12])), 0);
  assert.ok(def.gapAfter(Uint8Array.from([0xc5, 3])) > 0);
});

test('Mirage: Load sound sends the load, then holds the next message until the drive is done', async () => {
  const sim = M.simulate({ channel: 5, omni: false, func: 3 }), sent = [];
  const api = { data: data(M.UPPER, 3, 2), toast() {}, g: { ctx, client: { send: async (m, o) => { sent.push([[...m], o?.gapAfter || 0]); sim.handle([...m]); } } } };
  await panel.actions[0].run(api);
  assert.deepEqual(sent, [[[0xc5, 32 + 5], 0], [[0xb5, 0x60, 0x7f], M.loadMs(M.UPPER)]]);
  assert.deepEqual([sim.state.upper, sim.state.lower, sim.state.loads], [{ sound: 3, program: 2 }, { sound: 1, program: 1 }, 1]);
  assert.ok(M.loadMs(M.BOTH) > M.loadMs(M.LOWER));
});

test('Mirage: the demo unit', () => {
  const sim = M.simulate({ channel: 5, omni: false });
  sim.handle([0xc0, 13]); assert.equal(sim.state.lower.program, 1, 'another channel, omni off');
  sim.handle([0xc5, 13]); assert.deepEqual([sim.state.lower.program, sim.state.upper.program], [2, 2]);
  sim.handle([0xc5, 48]); sim.handle([0xf0, 0x0f, 0x01, 0x03, 0xf7]);
  assert.deepEqual(sim.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), [], 'no SysEx, no identity');
  sim.handle([0xb5, 0x7d, 0]); sim.handle([0xc0, 30]); assert.deepEqual([sim.state.omni, sim.state.lower.program, sim.state.upper.program], [true, 3, 2]);
  assert.equal(def.noSysex, true); assert.equal(def.identity, false);
});
