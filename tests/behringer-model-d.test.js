// Behringer Model D: the messages, every setting, the demo unit, and all of it against the unit's own program 1.0.5 run in
// tools/behringer/modeld_emu.py (that part skips without the program or the emulator; both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import def, { _test as T } from '../js/devices/defs/behringer-model-d.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const obj = def.objects[0], P = (key) => T.rows.find((p) => p.key === key), O = (key) => P(key).offset;
const random = rng(31), pick = (l) => l[Math.floor(random() * l.length)];
const some = () => Uint8Array.from(T.rows, (p) => pick(p.options)[0]);
const set = (key, v) => obj.sendParam(P(key), v);

test('Model D: settings, texts, files, what is never sent', async () => {
  assert.equal(new Set(T.rows.map((p) => p.sub)).size, T.rows.length); eq(obj.layout.map((l) => l.group), [...new Set(T.rows.map((p) => p.group))]);
  for (const p of T.rows) for (const [v] of p.options) { const d = obj.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(p.help && !/undefined|NaN/.test(formatParam(p, v))); assert.deepEqual(T.settingIn(obj.sendParam(p, v)), [p, v]); }
  // the examples of Behringer's guide
  eq(set('channel', 12), [0xf0, 0, 0x20, 0x32, 0, 0x7f, 0x0a, 0, 0, 0x0c, 0xf7]); eq(set('multi', 1), [0xf0, 0, 0x20, 0x32, 0, 0x7f, 0x0a, 2, 0, 1, 0xf7]);
  assert.deepEqual([formatParam(P('zero'), 36), formatParam(P('transpose'), 0), formatParam(P('transpose'), 12), formatParam(P('priority'), 2)], ['C2', '-12 semitones', 'off', 'last']);
  assert.equal(P('bend').dynamic(obj.init()).readOnly, true); const own = obj.init(); own[O('bendOwn')] = 1; assert.equal(P('bend').dynamic(own).readOnly, false);
  const d = some(), file = obj.toSyx(d); eq(obj.fromSyx(file), d); assert.ok(file.every((m) => def.recognise(m) && def.describe(m) && !def.skipOnSend(m)));
  assert.equal(def.libraryItems([...file, [0xf0, 0x43, 0xf7]]).length, 1); eq(def.libraryItems(file)[0].data, d); assert.equal(def.libraryItems([T.ASK_VERSION]).length, 0); assert.ok(def.sendQuestion(file)); assert.equal(obj.fromSyx([T.ASK_VERSION]), null);
  for (const [c, s] of [[0x0b, 0], [0x0e, 0], [0x0f, 0], [0x10, 0], [0x70, 1], [0x70, 2], [0x70, 3], [0x70, 4], [0x70, 5], [0x72, 0x17], [0x73, 0x17], [0x7e, 0x5a]]) assert.ok(def.skipOnSend(T.message(c, s)), `${c} ${s}`);
  assert.equal(def.skipOnSend(T.ASK_VERSION), null); assert.equal(def.describe(set('priority', 1)), 'Model D note priority: high'); assert.equal(def.describe([0xf0, 0x43, 0xf7]), null);
  eq(obj.receive(set('zero', 40), obj.init()), Object.assign(obj.init(), { [O('zero')]: 40 })); assert.equal(obj.receive(set('zero', 36), obj.init()), null);
  assert.match(def.link({ input: 'UM-ONE', output: 'UM-ONE' }).can.join(), /^sysex,cc,notes$/); assert.ok(def.link({ input: 'MODEL D', output: 'MODEL D' }).can.includes('reply'));
  const sim = def.simulate(), said = []; await def.connectTasks[0].run({ toast: (t) => said.push(t), g: { client: { request: async (b, { match }) => { const r = Uint8Array.from(sim.handle(b)[0]); assert.ok(match(null, r)); return { raw: r }; } } } }); assert.match(said[0], /program 1\.0\.5/);
});

const TOOL_AT = 'tools/behringer/modeld_check.py', ROOTS = ['', '../../../../'];
const find = (l) => l.flatMap((f) => ROOTS.map((r) => r + f)).find((f) => fs.existsSync(f));
const BIN = find(['re/other/ab/modeld/modeld.bin', 're/behringer/modeld/modeld.bin']), TOOL = find([TOOL_AT]);
const opt = { skip: !(BIN && TOOL && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0) };
function run(cases) {
  const r = spawnSync('python', ['-I', TOOL, BIN], { input: JSON.stringify(cases, (_k, v) => (v instanceof Uint8Array ? Array.from(v) : v)), maxBuffer: 1 << 28, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr?.slice(-1500)); return JSON.parse(r.stdout);
}
/** The unit's record as page data; what 1.0.5 does not have comes from d. */
const page = (r, d = obj.init()) => Object.assign(Uint8Array.from(d), Object.fromEntries(Object.entries({ channel: r[9], switches: r[2] >> 3 & 1, priority: r[1], multi: r[2] & 1, transpose: (r[5] << 24 >> 24) + 12, zero: r[6], curve: r[4], chain: r[2] >> 2 & 1, place: r[0] }).map(([k, v]) => [O(k), v])));

test('Model D 1.0.5: every value of every setting, at both sockets; kept without power', opt, () => {
  const all = T.rows.flatMap((p) => p.options.map(([v]) => [p, v])), sim = def.simulate(), sets = Array.from({ length: 12 }, some);
  const r = run([[['settings'], ['send', T.ASK_VERSION], ...all.flatMap(([p, v], i) => [['send', obj.sendParam(p, v), i & 1 ? 'din' : 'usb'], ['settings']])],
    sets.flatMap((d, i) => [['send', T.setAll(d).flat(), i & 1 ? 'din' : 'usb'], ['settings']]),
    [['send', T.setAll(sets[0]).flat()], ['wait', 600], ['restart'], ['settings']],
    // the channel switches: a move counts while they are in use
    [['send', set('channel', 5)], ['switches', 3], ['wait', 100], ['settings'], ['send', set('switches', 1)], ['switches', 6], ['wait', 100], ['settings']]]);
  eq(page(r[0].steps[0]), obj.init(), 'a new unit'); eq(r[0].steps[1][0], sim.handle(T.ASK_VERSION)[0]); assert.equal(T.versionIn(r[0].steps[1][0]), '1.0.5');
  all.forEach(([p, v], i) => { sim.handle(obj.sendParam(p, v)); eq(page(r[0].steps[2 * i + 3]), sim.state.d, `${p.key} ${v}`); });
  sets.forEach((d, i) => eq(page(r[1].steps[2 * i + 1], d), d)); eq(page(r[2].steps[3], sets[0]), sets[0], 'after a restart');
  assert.deepEqual([page(r[3].steps[3])[0], page(r[3].steps[7])[0]], [3, 3]);
});

test('Model D 1.0.5: what the settings do', opt, () => {
  const on = (...n) => n.map((x) => [0x90, x, 100]).flat(), off = (...n) => n.map((x) => [0x80, x, 0]).flat(), play = (...n) => [['send', on(...n)], ['pitch'], ['send', off(...n)]];
  const chord = [60, 67, 64], r = run([
    ...[0, 1, 2].map((v) => [['send', set('priority', v)], ...play(...chord)]),
    ...[0, 1, 2, 5].map((v) => [['send', [...set('chain', 1), ...set('place', v)]], ...play(...chord)]),
    [...play(60), ...play(72), ['send', set('transpose', 24)], ...play(60), ['send', [...set('transpose', 12), ...set('zero', 24)]], ...play(60)],
    ...[0, 1, 2].map((v) => [['send', set('curve', v)], ...[16, 64, 127].flatMap((x) => [['send', [0xb0, 1, x]], ['wheel']])]),
    [['send', set('channel', 1)], ['send', on(60)], ['pitch'], ['send', [0x91, 60, 9]], ['pitch'], ['send', [0xb1, 123, 0]], ['pitch']],
  ]);
  assert.deepEqual(r.slice(0, 3).map((c) => c.steps[2][0]), [60, 67, 64]); assert.deepEqual(r.slice(3, 7).map((c) => c.steps[2][0]), [60, 64, 67, 60]);
  const v = [1, 4, 8, 12].map((i) => r[7].steps[i][1]); assert.equal(v[1], v[2]); assert.equal(v[1], v[3]); assert.ok(v[1] > v[0]);
  const [soft, medium, hard] = r.slice(8, 11).map((c) => [2, 4, 6].map((i) => c.steps[i])); for (const i of [0, 1]) assert.ok(soft[i] < medium[i] && medium[i] < hard[i]); assert.deepEqual([soft[2], hard[2]], [medium[2], medium[2]]);
  assert.deepEqual([2, 4, 6].map((i) => r[11].steps[i][2]), [0, 1, 0]);
});

test('Model D 1.0.5: only its own whole messages; why the others are never sent', opt, () => {
  const ok = set('priority', 2), wrong = [1, 2, 3, 5].flatMap((i) => [ok, T.ASK_VERSION].map((m) => m.map((v, k) => (k === i ? v ^ 1 : v)))).concat([ok.slice(0, -1).concat(0x90), ok.slice(0, -2).concat(0xf7), [...ok.slice(0, -1), 1, 0xf7]]);
  const r = run([...wrong.map((m, i) => [['send', m, i & 1 ? 'din' : 'usb'], ['settings']]), [['send', T.setAll(some()).flat()], ['send', T.message(0x0b, 0)], ['settings']], [['send', T.message(0x0e, 0)]], [['send', T.message(0x10, 0)]]]);
  wrong.forEach((m, i) => { eq(page(r[i].steps[1]), obj.init(), `${m}`); assert.ok(r[i].steps[0].every((x) => x[6] !== T.CMD.ANSWER)); });
  eq(page(r.at(-3).steps[2]), obj.init(), 'defaults'); assert.deepEqual(r.at(-2).calibrated, [2]); assert.equal(r.at(-1).updater, true);
});
