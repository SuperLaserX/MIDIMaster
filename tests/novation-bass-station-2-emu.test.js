// Novation Bass Station II: the editor's messages in the unit's own system r554, run in an emulator of its processor
// (tools/novation/m3/bs2_emu.py, needs Python with unicorn). Skips without the image in re/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { M, PARAMS, initPatch, initGlobal, kindOf, decodePatch, decodeGlobal, patchName, applyControl, tuningMessages } from '../js/devices/defs/novation-bass-station-2.js';
import { defaultPatch } from '../js/devices/defs/novation-bass-station-2-data.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), EMU = path('tools/novation/m3/bs2_emu.py');
const skip = existsSync(EMU) && existsSync(path('re/other/pop/bs2/bs2.msb.bin')) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0 ? false : 'the system of the unit or its emulator is not here';
const run = (jobs) => { const r = spawnSync('python', ['-I', EMU, '--jobs'], { input: JSON.stringify(jobs), encoding: 'utf8', maxBuffer: 1 << 28 }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const flat = (m) => [].concat(...(Array.isArray(m[0]) ? m : [m]));
const ctx = (o = {}) => ({ channel: 0, deviceId: 0x7f, data: {}, loaded: new Set(), names: {}, ...o });
const [patch, global, tuning] = def.objects;
const same = (a, b, what = 'bytes') => assert.deepEqual([...a].map((x, i) => (x === b[i] ? null : `${i.toString(16)}: ${x} / ${b[i]}`)).filter(Boolean), [], what);
const value = (p, pass) => (p.options ? p.options[[p.options.length - 1, 0, p.options.length >> 1][pass]][0] : [p.max, p.min, (p.min + p.max) >> 1][pass]);

test('a patch: sent, held and asked for, over MIDI and USB', { skip }, () => {
  const d = patch.nameField.set(initPatch(), 'Emulator 1234567'); for (let i = 0; i < 112; i++) if (![5, 6].includes(i)) d[i] = (i * 37 + 5) & 255;
  const e = initPatch();
  const r = run([['midi', M.patch(d)], ['edit'], ['midi', M.askPatch()], ['usb', M.askPatch()], ['usb', M.patch(e)], ['edit'], ['midi', M.askGlobal()], ['settings'], ['midi', M.patch(e).slice(0, 121).concat(0xf7)], ['edit'], ['usb', [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]]);
  same(r[1], d); for (const x of [r[2], r[3]]) { assert.equal(kindOf(x), 0); same(decodePatch(x), d); }
  same(r[5], e); assert.equal(kindOf(r[6]), 4); same(decodeGlobal(r[6]), r[7].slice(0, 8)); same(r[7].slice(0, 8), initGlobal());
  same(r[9].slice(0, 98), e.slice(0, 98), 'a patch without a name');
  assert.deepEqual(r[10], [0xf0, 0x7e, 0, 6, 2, 0, 0x20, 0x29, 0x33, 0, 0, 0, 0, 6, 0, 5, 0xf7]);
});

test('every parameter: its highest, lowest and middle value arrive in its byte', { skip }, () => {
  const d = initPatch(), jobs = [['midi', M.patch(d)]], want = [];
  for (const pass of [0, 1, 2]) for (const p of PARAMS) { if (p.readOnly) continue; const v = value(p, pass); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); jobs.push([pass === 1 ? 'usb' : 'midi', flat(p.send(v, ctx(), d))], ['edit']); want.push([p, v, Uint8Array.from(d)]); }
  const r = run(jobs);
  want.forEach(([p, v, w], i) => same(r[2 + 2 * i], w, `${p.key} ${v}`));
  assert.ok(want.length === 98 * 3);
});

test('values out of range are limited as the simulator limits them', { skip }, () => {
  const jobs = [['midi', M.patch(initPatch())]], d = initPatch(), want = [];
  for (const c of [5, 7, 80, 81, 82, 83, 84, 70, 75, 88, 89, 106, 107, 108, 109, 110, 111, 116, 117, 118, 119, 112, 113, 26, 58, 27, 59, 16, 48]) for (const v of [0, 1, 2, 59, 64, 70, 100, 127]) { jobs.push(['midi', [0xb0, c, v]], ['edit']); applyControl(d, { c, v }); want.push([c, v, Uint8Array.from(d)]); }
  const r = run(jobs), off = [];
  want.forEach(([c, v, w], i) => { if (r[2 + 2 * i].some((x, k) => x !== w[k])) off.push(`${c}=${v}`); });
  assert.deepEqual(off, []);
});

test('what the knobs of the unit send changes the same bytes in the editor', { skip }, () => {
  const jobs = [['edit']], n = 98;
  for (const v of [2, 100, 65, 0]) for (let i = 0; i < n; i++) jobs.push(['panel', i, v], ['edit']);
  jobs.push(['settings']); for (const v of [20, -20, 1]) for (const i of [1, 3, 4]) jobs.push(['panel', i, v, true], ['settings']);
  const r = run(jobs), split = (b) => Array.from({ length: b.length / 3 }, (_, k) => b.slice(3 * k, 3 * k + 3));
  let d = Uint8Array.from(r[0]), g;
  for (let k = 1; k < 1 + 8 * n; k += 2) { assert.ok(r[k].length, 'it sends'); for (const m of split(r[k])) d = patch.receive(m, d, ctx()) ?? d; same(d, r[k + 1], `value ${(k - 1) / 2 % n}`); }
  const at = 1 + 8 * n; g = Uint8Array.from(r[at].slice(0, 8));
  for (let k = at + 1; k < r.length; k += 2) { for (const m of split(r[k])) g = global.receive(m, g, ctx()) ?? g; same(g, r[k + 1].slice(0, 8), `setting ${k - at}`); }
});

test('a store lands in its slot, is read back and selected; an empty memory; the neighbours stay', { skip }, () => {
  const d = patch.nameField.set(initPatch(), 'Stored'), e = patch.nameField.set(initPatch(), 'Other'); d[0x1f] = 33; e[0x1f] = 44;
  const r = run([['midi', M.store(20, e)], ['midi', patch.slots.store(0, 21, ctx(), d)], ['patch', 21], ['patch', 20], ['midi', M.askStored(21)], ['usb', M.askStored(21)], ['midi', flat(patch.slots.recall(0, 21, ctx()))], ['edit'], ['erased'], ['midi', M.askStored(90)], ['midi', [0xc0, 90]], ['edit'], ['restart'], ['midi', M.askStored(21)]]);
  same(r[2], d); same(r[3], e); for (const x of [r[4], r[5], r[13]]) { assert.equal(kindOf(x), 1); assert.equal(x[8], 21); same(decodePatch(x), d); } same(r[7], d);
  assert.ok(r[8].every((a) => a === 0x801b000 + 128 * 16), 'only the page of the patches'); assert.equal(kindOf(r[9]), 1); same(decodePatch(r[9]), defaultPatch()); same(r[11].slice(0, 112), defaultPatch().slice(0, 112)); assert.equal(patchName(decodePatch(r[9])), '');
});

test('every setting arrives and the calibration stays; a new channel counts at once; Local', { skip }, () => {
  const g = initGlobal(), jobs = [['settings']], want = [];
  for (const pass of [0, 1, 2]) for (const p of global.params) { if (p.readOnly || p.key === 'channel') continue; const v = value(p, pass); writeParam(g, p, v); jobs.push(['midi', flat(p.send(v, ctx(), g))], ['settings']); want.push(Uint8Array.from(g)); }
  const c = ctx({ data: { global: g }, loaded: new Set(['global']) }), at = jobs.length, cut = PARAMS.find((p) => p.offset === 0x20), chan = global.params[0];
  for (const v of [5, 16, 1]) { writeParam(g, chan, v); jobs.push(['midi', flat(chan.send(v, c, g))], ['settings'], ['midi', flat(cut.send(v + 20, c))], ['edit']); }
  for (const a of [0, 1]) global.actions[a].run({ ctx: c, send: (m) => jobs.push(['midi', flat(m)], ['mem', 0x20000000, 0x2f00]) });
  const r = run(jobs), cal = r[0].slice(8);
  want.forEach((w, i) => { same(r[2 + 2 * i].slice(0, 8), w); same(r[2 + 2 * i].slice(8), cal); });
  [5, 16, 1].forEach((v, i) => { assert.equal(r[at + 4 * i + 1][0], v); assert.equal(r[at + 4 * i + 3][0x20], v + 20); });
});

test('tuning tables: 128 keys in four messages, one key alone, kept in the memory', { skip }, () => {
  const d = tuning.actions.find((a) => a.label === 'Just (C)'), box = { data: tuning.init(), setData(x) { this.data = x; } };
  box.data[0] = 3; d.run(box);
  const t = box.data, unitOf = (k) => { const v = readParam(t, tuning.params[k + 1]), f = (v & 0x3fff) >> 6; return ((v >> 14) << 8) | (f > 18 ? f - 1 : f); }; // the unit's own rounding: 255 parts of a semitone
  const one = Uint8Array.from(t); writeParam(one, tuning.params[61], (61 << 14) + 64 * 10);
  const r = run([...tuningMessages(t).map((m) => ['midi', m]), ['tuning', 3], ['usb', flat(tuning.params[61].send(0, ctx(), one))], ['tuning', 3], ['tuning', 4], ['midi', M.keepTunings()], ['erased'], ['restart'], ['tuning', 3]]);
  assert.deepEqual(r[4], Array.from({ length: 128 }, (_, k) => unitOf(k)));
  assert.equal(r[6][60], (61 << 8) + 10); assert.equal(r[6][61], r[4][61]); assert.deepEqual(r[7].slice(0, 3), [0, 256, 512]);
  assert.ok(r[9].length && r[9].every((a) => a >= 0x8020000 && a < 0x8021000)); assert.deepEqual(r[11], r[6]);
});

test('the text at power on is stored and switched off', { skip }, () => {
  const r = run([['midi', M.greeting('HELLO YOU')], ['erased'], ['midi', M.greeting('')], ['erased'], ['midi', M.askPatch()]]);
  assert.equal(r[1].length, 1); assert.equal(r[3].length, 1); assert.ok(r[1][0] >= 0x8010800); assert.ok(r[1][0] < 0x801b000 || r[1][0] >= 0x801f000, 'not in the patches'); assert.equal(kindOf(r[4]), 0);
});

test('messages with a wrong header are ignored: nothing changes, nothing is answered', { skip }, () => {
  const other = initPatch(); other[0x1f] = 11;
  const jobs = [['edit'], ['settings'], ['mem', 0x801b000, 0x4000]], bad = [];
  for (const m of [M.patch(other), M.store(9, other), M.askPatch(), M.askStored(21), M.askGlobal()]) for (const at of [1, 2, 3, 4, 5, 6]) { const x = [...m]; x[at] = (x[at] ^ 0x15) & 127; bad.push([m[7], at]); jobs.push(['midi', x]); }
  jobs.push(['edit'], ['settings'], ['mem', 0x801b000, 0x4000]);
  const r = run(jobs), loud = bad.filter((_, i) => r[3 + i].length).map((x) => x.join(' at '));
  assert.deepEqual(loud, []); for (const i of [0, 1, 2]) assert.deepEqual(r.at(i - 3), r[i]);
});
