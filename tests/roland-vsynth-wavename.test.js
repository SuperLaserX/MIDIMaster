// V-Synth and V-Synth XT: renaming a wave (model 00 24, not in the manual; roland-vsynthxt.js), against the demo unit and the
// V-Synth's own OS (tools/roland/vsynth/unit.mjs). The disk is not modelled there: the wave table is filled by the OS's own routine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { WAVE_NAMES } from '../js/devices/defs/roland-vsynth.js';
import { waveNameMsg, fileRq1, readWaveNames, renameWaveActions } from '../js/devices/defs/roland-vsynthxt.js';

let tool = null;
try { tool = await import('../tools/roland/vsynth/unit.mjs'); } catch { /* tools/ is not here */ }
const skip = tool?.haveImage() ? false : 'the V-Synth image is not here';
const ctx = { deviceId: 0x10, entry: { id: 'roland-vsynth' } };
/** What the app gives an action; `unit(bytes)` answers. */
const apiOf = (unit, log = []) => ({ ctx, log, toast: (t, kind) => log.push(`${kind}: ${t}`), refresh() {}, send: (l) => l.forEach((m) => unit(Uint8Array.from(m))),
  g: { client: { request: async (m, { collect }) => { for (const r of unit(m) ?? []) collect({}, Uint8Array.from(r)); } } } });
const action = (list, label) => list.find((a) => a.label === label);

test('rename, read back, put back', async () => {
  const sim = def.simulate(), api = apiOf((b) => sim.handle(b)), list = def.objects.find((o) => o.actions?.some((a) => a.label === 'Rename a wave')).actions, rename = action(list, 'Rename a wave'), back = action(list, 'Put wave names back');
  WAVE_NAMES.clear();
  await rename.run({ ...api, form: async () => assert.fail('nothing to choose from') });
  await back.run(api);
  assert.deepEqual(api.log.splice(0), ['warn: Read the wave names first.', 'warn: No wave was renamed here.']);
  await readWaveNames(api, { into: WAVE_NAMES, last: 3 });
  const old = new Map(WAVE_NAMES);
  assert.equal(old.size, 3);
  for (const name of ['My wave', 'Another 16 chars']) { await rename.run({ ...api, form: async (_t, f, _b, note) => { assert.equal(f[0].options.length, 3); assert.match(note, /not in the manual/); return { n: '2', name }; } }); assert.equal(WAVE_NAMES.get(2), name); }
  for (const name of ['', 'Seventeen letters', 'caf\u00e9']) { await rename.run({ ...api, form: async () => ({ n: '2', name }) }); assert.match(api.log.at(-1), /^warn: Type/); }
  await readWaveNames(api, { into: WAVE_NAMES, last: 3 });
  assert.deepEqual([...WAVE_NAMES.values()], [old.get(1), 'Another 16 chars', old.get(3)]);
  await back.run(api);
  assert.equal(api.log.at(-1), 'good: The old name is back.');
  await readWaveNames(api, { into: WAVE_NAMES, last: 3 });
  assert.deepEqual(WAVE_NAMES, old);
  WAVE_NAMES.clear();
});

test('a unit that keeps another name gets the old one back', async () => {
  const sent = [], into = new Map([[1, 'Old']]), unit = (b) => { if (b[5] === 0x12) { sent.push(String.fromCharCode(...b.slice(11, 27)).trim()); return []; } const m = waveNameMsg(0x10, 1, 'Old'); return [m]; };
  const api = apiOf(unit);
  await renameWaveActions(into, 'V-Synth')[0].run({ ...api, form: async () => ({ n: '1', name: 'New' }) });
  assert.deepEqual([sent, into.get(1)], [['New', 'Old'], 'Old']);
  assert.match(api.log.at(-1), /^bad: /);
});

test('the V-Synth\'s own OS: the name of that wave and nothing else', { skip }, () => {
  const u = new tool.Unit(), m = u.m, COUNT = 0x8c441938, TABLE = 0x8ca82594, ENTER = 0x8c22fa50; // ENTER(n): the OS's own entry of wave n in the table of names
  for (const n of [1, 2, 3]) { m.call(ENTER, [n]); m.put(m.r32(TABLE + 8 * (n - 1)), Uint8Array.from(`Wave ${n}`.padEnd(16), (c) => c.charCodeAt(0))); }
  assert.equal(m.r16(COUNT), 3);
  const records = () => [1, 2, 3].map((n) => Buffer.from(m.bytes(m.r32(TABLE + 8 * (n - 1)), 0x210)).toString('latin1'));
  const names = () => [1, 2, 3].map((n) => { const [r] = u.send(fileRq1(0x10, 4, n, 0, 16)); return String.fromCharCode(...r.slice(11, 27)).trimEnd(); });
  const tell = (n, name) => { const was = records(), r = u.send(waveNameMsg(0x10, n, name)); assert.equal(r.length, 0); return records().map((x, i) => (x === was[i] ? '' : `${i + 1}${x.slice(16) === was[i].slice(16) ? '' : ' and more'}`)).join(''); };
  assert.equal(tell(2, 'New name 1234567'), '2');
  assert.deepEqual(names(), ['Wave 1', 'New name 1234567', 'Wave 3']);
  assert.equal(tell(2, 'Wave 2'), '2');
  assert.equal(tell(4, 'No such wave'), '');
  assert.deepEqual([names(), m.r16(COUNT)], [['Wave 1', 'Wave 2', 'Wave 3'], 3]);
  // the wrong sum is taken all the same: the editor reads every name back
  const bad = waveNameMsg(0x10, 2, 'Bad sum'); bad[bad.length - 2] ^= 1;
  u.send(bad);
  assert.equal(names()[1], 'Bad sum');
});
