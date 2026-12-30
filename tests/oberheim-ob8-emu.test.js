// The OB-8 editor against the unit's own programs (B3, B5 and the later kit C2) in an emulator: each knob, button and light, what the
// editor sends and reads, splits and doubles, and the pauses the unit needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as D from '../js/devices/defs/oberheim-ob8-data.js';
import def, { _test as E } from '../js/devices/defs/oberheim-ob8.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const at = new URL('../tools/oberheim/ob8.mjs', import.meta.url), emu = existsSync(at) ? await import(at) : null, have = (v) => emu?.haveFirmware(v), skip = have('B5') && have('B3') ? false : 'the programs of the unit are not here';
const by = (k) => D.PARAMS.find((p) => p.key === k), set = (d, v) => { for (const [k, x] of Object.entries(v)) writeParam(d, by(k), x); return d; }, diff = (a, b) => Object.fromEntries(D.PARAMS.filter((p) => readParam(a, p) !== readParam(b, p)).map((p) => [p.key, readParam(b, p)]));
let seed = 7; const rnd = () => (seed = step(seed)) >> 16, random = (n) => Uint8Array.from({ length: n }, () => rnd() & 255);
const at0 = (n) => 0x800 + D.SIZE * n, mem = (u, n) => u.ram.slice(at0(n), at0(n + 1)), page2 = (u) => { u.ms(900); u.press('chord'); u.press('chord'); };
function unit(version = 'B5') { const u = new emu.OB8({ version }); u.ms(1500); u.press('grpa'); u.press('prg1'); return u; }
/** Program change on: PAGE 2 twice, A. */
const enable = (u) => { page2(u); u.press('grpa'); assert.ok(u.lit().includes('grpa')); u.press('chord'); return u; };
/** The plain sound as program A1, loaded; then what a change on the panel makes of it. */
const start = (u, d = D.initProgram()) => { u.ram.set(d, at0(0)); u.ram.set(d, at0(1)); u.press('grpa'); u.press('prg2'); u.press('prg1'); };
const stored = (u) => { u.press('write', 1800); assert.ok(u.lit().length); u.press('prg1'); return mem(u, 0); };
/** Send as the application does: with the pauses of the editor. */
const send = (u, msgs) => { for (const m of msgs) { u.send([...m], def.gapAfter(m)); } u.drain(100); };
const read = (u, n) => { u.take(); u.send(D.request(n)); u.drain(150); return D.parse(u.take()); };

const KNOBS = [
  ['k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8', 'k9', 'k10', 'k11', 'k12', 'k13', 'k14', 'k15', 'k16', 'k17', 'k18', 'volume'],
  ['k19', 'k20', 'k21', 'k22', 'k23', 'k24', 'k6', 'k7', 'k8', 'k9', 'k10', 'k11', 'k12', 'k13', 'k14', 'k25', 'k16', 'k17', 'k18', 'volume'],
];
test('every knob of the panel and of page 2 is the setting of the editor', { skip }, () => {
  const u = unit(); for (const [page, keys] of KNOBS.entries()) for (const [i, key] of keys.entries()) for (const v of [0, 63]) {
    u.pots[i] = 32; u.ms(100); start(u, set(D.initProgram(), { [key]: 30, wave1: 2, wave2: 1 })); const was = mem(u, 0); if (page) page2(u); u.pots[i] = 63 - v; u.ms(250); u.pots[i] = v; u.ms(350); if (page) u.press('chord');
    const got = diff(was, stored(u)); if (key === 'k10' && 'pw2' in got) delete got.pw2; assert.deepEqual(got, { [key]: v }, `page ${page + 1}, ${emu.POTS[i]}`);
  }
});

const BUTTONS = [
  { osc2fm: 's20', filterfm: 's21', unison: 's10', square: ['lfoWave', 2], sh: ['lfoWave', 4], osc1pwm: 's50', osc2pwm: 's51', osc1saw: ['wave1', 0], osc1pulse: ['wave1', 3], osc2saw: ['wave2', 0], osc2pulse: ['wave2', 3], track: ['s80', 0], osc1full: ['s81', 0], osc2full: ['s71', 0], fourpole: ['s60', 0], noise: 's61', osc1fm: 's110', sync: 's111', fenv: 's100', vca: 's101' },
  { osc2fm: 's210', filterfm: 's211', unison: ['glide', 1], square: ['retrig', 2], sh: ['retrig', 4], osc1pwm: 's240', osc2pwm: 's241', osc1saw: ['phase', 1], osc1pulse: ['phase', 2], osc2saw: 's220', osc2pulse: 's221', osc2half: ['glide', 2], osc2full: ['glide', 4], osc1fm: 's260', sync: 's90', fenv: 's91', vca: 's261', track: null, fourpole: null, noise: null, osc1full: null },
];
test('every button of the panel and of page 2 is the setting of the editor', { skip }, () => {
  const u = unit(), was = D.initProgram(); for (const [page, map] of BUTTONS.entries()) for (const [name, to] of Object.entries(map)) { start(u); if (page) page2(u); u.press(name); if (page) u.press('chord'); assert.deepEqual(diff(was, stored(u)), to === null ? {} : typeof to === 'string' ? { [to]: 1 } : { [to[0]]: to[1] }, `page ${page + 1}, ${name}`); }
  start(u); u.press('osc2half'); assert.deepEqual(diff(was, stored(u)), { s70: 1, s71: 0 });
  start(u, set(D.initProgram(), { s10: 1 })); page2(u); u.press('osc1full'); u.press('chord'); assert.equal(readParam(stored(u), by('s180')), 1, 'legato needs unison');
  start(u); page2(u); u.set('unison', true); u.ms(400); u.key(30, true); u.ms(200); u.key(30, false); u.ms(100); u.set('unison', false); u.ms(100); u.press('chord'); assert.equal(readParam(stored(u), by('k26')), 30, 'bend amount');
});

test('every choice and switch of the editor lights its own lights', { skip }, () => {
  const u = unit(), W = (a, b) => ['', a, b, `${a},${b}`], L3 = (a, b, c) => Array.from({ length: 8 }, (_, v) => [a, b, c].filter((_x, i) => (v >> i) & 1).join()), want = { lfoWave: L3('sine', 'square', 'sh'), wave1: W('osc1saw', 'osc1pulse'), wave2: W('osc2saw', 'osc2pulse'), glide: L3('unison', 'osc2half', 'osc2full'), phase: W('osc1saw', 'osc1pulse'), retrig: L3('sine', 'square', 'sh'), s70: ['', 'osc2half'], s180: ['', 'osc1full'] };
  const names = new Set(emu.LED.slice(0, 4).flat().filter((x) => !/auto|chord/.test(x))), first = (p) => (p.section === 'panel' ? 0 : 1); let n = 0;
  for (const p of D.PARAMS.filter((x) => x.options)) for (const [v] of p.options) {
    start(u, set(new Uint8Array(D.SIZE), { [p.key]: v })); if (first(p)) page2(u); const lit = u.lit().filter((x) => names.has(x)); if (first(p)) u.press('chord');
    const name = want[p.key] ? want[p.key][v] : v ? Object.entries(BUTTONS[first(p)]).find(([, t]) => t === p.key || t?.[0] === p.key)[0] : ''; assert.deepEqual(new Set(lit), new Set(name ? name.split(',') : []), `${p.key} ${v}`); n++;
  }
  assert.ok(n > 80);
  for (const i of [0, 5, 23, 119]) { u.press('grpa'); enable(u); send(u, [[0xc0, i]]); const lit = u.lit(), g = ['a', 'b', 'c', 'd'].filter((x) => lit.includes(`grp${x}`)).join('').toUpperCase(), b = lit.find((x) => /^prg\d/.test(x)).at(-1); assert.equal(g + b, D.programName(i)); page2(u); u.press('grpa'); u.press('chord'); }
});

for (const version of ['B5', 'B3', 'C2']) test(`${version}: the whole memory goes out and comes back, bit for bit`, { skip: skip || !have(version) }, () => {
  const u = unit(version), all = random(126 * D.SIZE), one = (n) => all.slice(n * D.SIZE, (n + 1) * D.SIZE); send(u, [...Array.from({ length: D.COUNT }, (_, n) => D.message(n, one(n))), ...E.layers.sendAll.build(all.slice(D.COUNT * D.SIZE))]);
  assert.deepEqual(u.ram.slice(at0(0), at0(126)), all); assert.equal(u.overrun, 0);
  const got = []; for (const s of def.fullDump) { u.take(); u.send(s.bytes()); u.drain(60); const m = u.take(); assert.ok(s.accept(m), s.label); got.push(m); } const items = def.libraryItems(got); assert.equal(items.length, 121); for (const x of items.slice(0, 120)) assert.deepEqual(x.data, one(Number(x.key.slice(7)))); assert.deepEqual(items[120].data, all.slice(D.COUNT * D.SIZE));
});

test('damaged messages, other headers and MEMORY PROTECT change nothing', { skip }, () => {
  const u = unit(), before = u.ram.slice(0x800), m = D.message(4, random(D.SIZE)); for (const bad of [m.with(1, 0x41), m.with(2, 6), m.with(3, 2), [0xf0, 0x7e, 0, 6, 1, 0xf7], [0xc0, 4]]) { u.send(bad, 60); } u.drain(100); assert.deepEqual(u.ram.slice(0x800), before); assert.equal(u.take().length, 0);
  u.protect = true; send(u, [m]); assert.deepEqual(u.ram.slice(0x800), before); assert.deepEqual(read(u, 4).data, before.slice(4 * 27, 5 * 27)); u.protect = false; send(u, [m]); assert.deepEqual(read(u, 4).data, D.parse(m).data);
});

test('what the editor stores is what plays: only with program change on', { skip }, () => {
  const u = unit(), d = set(D.initProgram(), { s111: 1, k0: 9 }), working = () => u.lit().includes('sync'); send(u, E.play(3, d, { channel: 0 })); assert.deepEqual(mem(u, 3), d); assert.equal(working(), false, 'light A is off');
  enable(u); send(u, E.play(3, d, { channel: 0 })); assert.equal(working(), true); writeParam(d, by('s111'), 0); send(u, E.play(3, d, { channel: 0 })); assert.equal(working(), false, 'the same number again'); assert.ok(u.lit().includes('prg4'));
});

test('splits and doubles: the settings are what the unit loads', { skip }, () => {
  const u = unit(), l = D.initLayers(), P = (k) => D.LAYER_PARAMS.find((p) => p.key === k), put = (k, v) => writeParam(l, P(k), v);
  for (const [k, v] of Object.entries({ split0lo: 17, split0up: 99, split0key: 31, split0lt: 7, split0ut: 12, split0bal: 0, split0det: 63, split11lo: 5, double2lo: 40, double2up: 41, double2bal: 63, double11bal: 20 })) put(k, v); send(u, E.layers.sendAll.build(l));
  const load = (kind, b) => { u.set(kind, true); u.ms(80); u.press(b); u.set(kind, false); u.ms(300); }, now = () => [u.ram[0x2b2 + 0x24], u.ram[0x2db + 0x24]], levels = () => [u.cv.get(0x7841), u.cv.get(0x7941)], byte = (a) => u.ram[a - 0x4000];
  load('split', 'grpa'); assert.deepEqual(now(), [17, 99]); assert.equal(byte(0x40c6), 31); assert.ok(u.lit().includes('split')); assert.deepEqual(levels(), [63, 0], 'lower only');
  load('split', 'prg8'); assert.equal(now()[0], 5); assert.deepEqual(levels(), [63, 62], 'even: both nearly full');
  load('double', 'grpc'); assert.deepEqual(now(), [40, 41]); assert.deepEqual(levels(), [0, 63], 'upper only'); load('double', 'prg8'); assert.deepEqual(levels(), [63, 40]);
});

test('with 8 keys held the pauses keep the input memory of the unit from filling up', { skip }, () => {
  for (const version of ['B5', 'B3']) for (const mode of [null, 'split', 'double']) {
    const u = enable(unit(version)); if (mode) { u.press(mode); u.press('prg1'); } for (let k = 0; k < 8; k++) u.key(10 + 3 * k, true); u.ms(100); let most = 0; const want = [];
    for (let n = 0; n < 40; n++) { const d = random(D.SIZE); want.push(d); for (const m of E.play(n, d, { channel: 0 })) u.send([...m], def.gapAfter(m)); while (u.inq.length > 1) { u.run(3000); most = Math.max(most, (u.ram[0x4f4] - u.ram[0x4f2]) & 127); } }
    u.ms(400); want.forEach((d, n) => assert.deepEqual(mem(u, n), d, `${version} ${mode} ${n}`)); assert.ok(most < 90, `${version} ${mode}: ${most} of 128`);
  }
});

test('what the texts say of the LFO, the oscillators and the levels', { skip }, () => {
  const u = unit(); u.press('auto'); u.ms(4000); for (let k = 0; k < 9; k++) for (let i = 0; i < 16; i++) { u.ram[0x38e + 32 * k + 2 * i] = 0; u.ram[0x38f + 32 * k + 2 * i] = Math.min(127, 16 * k); } // a table of a tuned unit
  const pitch = (v, o = 0) => { const b = v < 4 ? 0x7800 : 0x7900, a = b + 0x10 + (v & 3) * 4 + 2 * o; return u.sh.get(a) + (u.sh.get(b + 0x49 + 2 * o) ?? 0) / 256; }, rec = (d, gets, n, dt, key = 24) => { start(u, d); u.key(key, true); u.ms(60); const r = Array.from({ length: n }, () => { u.ms(dt); return gets.map((g) => g()); }); u.key(key, false); u.ms(400); return r; };
  const lfo = (v) => set(D.initProgram(), { k15: 31, s110: 1, s20: 1, s10: 1, k12: 63, k11: 24, ...v }), corr = (r, a, b, lag) => { const n = r.length - lag, mean = (i) => r.reduce((t, x) => t + x[i], 0) / r.length, A = mean(a), B = mean(b); let s = 0; for (let i = 0; i < n; i++) s += (r[i][a] - A) * (r[i + lag][b] - B); return s / n; };
  const period = Math.round(100 / D.lfoHz(24)), lagOf = (r, a, b) => { let best = 0; for (let l = 1; l < period; l++) if (corr(r, a, b, l) > corr(r, a, b, best)) best = l; return (360 * best) / period; }, near = (x, want) => Math.abs(((x - want + 900) % 360) - 180) < 25, cycles = (r) => r.filter((x, i) => i && r[i - 1][0] < 66 && x[0] >= 66).length;
  assert.equal(cycles(rec(lfo({ phase: 0 }), [() => pitch(0)], 10 * period, 10)), 10, 'the rate as the editor shows it')
  for (const [p, deg] of [[0, 0], [1, 90], [2, 180], [3, 90]]) { const x = lagOf(rec(lfo({ phase: p }), [() => pitch(0), () => pitch(4)], 3 * period, 10), 0, 1); assert.ok(near(x, deg) || near(x, -deg), `phase ${p}: ${x}`); }
  assert.ok(near(lagOf(rec(lfo({ s90: 1 }), [() => pitch(0, 0), () => pitch(0, 1)], 3 * period, 10), 0, 1), 180), 'oscillator 1 inverted');
  const range = (r) => Math.max(...r.map((x) => x[0])) - Math.min(...r.map((x) => x[0])), fade = (v) => { const r = rec(lfo({ k11: 50, k23: 30, k21: 30, ...v }), [() => pitch(0)], 100, 97); return [range(r.slice(0, 18)), range(r.slice(40))]; }, [a0, a1] = fade({}), [b0, b1] = fade({ s210: 1 }); assert.ok(a0 < 0.1 && a1 > 5 && b0 > 5 && b1 < 0.1, `${[a0, a1, b0, b1]}`);
  assert.ok(rec(lfo({ s260: 1 }), [() => pitch(0)], 80, 10).every(([x]) => Number.isInteger(x)), 'quantized to semitones');
  const level = (v, a) => { rec(set(D.initProgram(), v), [], 20, 10); return u.cv.get(a); }; for (const v of [10, 55]) { assert.equal(level({ volume: v }, 0x7841), v); assert.equal(level({ wave1: 2, k10: v }, 0x7843), 30 + (v >> 1)); assert.equal(level({ wave2: 2, pw2: v }, 0x7845), 30 + (v >> 1)); }
});
