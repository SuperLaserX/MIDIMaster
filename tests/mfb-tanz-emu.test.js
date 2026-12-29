// The editor against the programs of the MFB Tanzmaus and Tanzbär Lite, run by tools/mfb/check_tanz.py. Skipped without the maker's update files or Python.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import maus, { _test as TM } from '../js/devices/defs/mfb-tanzmaus.js';
import lite, { _test as TL } from '../js/devices/defs/mfb-tanzbar-lite.js';
import * as D from '../js/devices/defs/mfb-tanz-data.js';

const tool = fileURLToPath(new URL('../tools/mfb/check_tanz.py', import.meta.url)), hex = (b) => Buffer.from(b).toString('hex');
const run = (name, steps) => { const r = spawnSync('python', [tool, name], { input: JSON.stringify(steps), encoding: 'utf8', timeout: 100000, maxBuffer: 1 << 26 }); if (r.error || r.status === 3) return null; assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
const ctx = { channel: 0, data: {} }, send = (m, t = 0) => ['send', hex(m), t], split = (s) => (s.match(/../g) ?? []).join(' ').split('f0').slice(1).map((x) => Uint8Array.from(Buffer.from(`f0${x.replaceAll(' ', '')}`, 'hex')));
const UNITS = [['tanzmaus', maus, TM, D.MODELS.maus, 0x20001d2c, [2, 0xb]], ['tanzbaer', lite, TL, D.MODELS.lite, 0x20001cc0, [2, 0x12]]];
const some = (M) => { const d = D.initPattern(M); for (const p of D.patternParams(M)) { const v = p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1); if (p.set) p.set(d, v); else d[p.offset] = v; } return d; };
// where the unit's A/D values stand: [sound, setting, byte offset]
const KNOBS = {
  tanzmaus: [['BD', 'attack', 0x1e], ['BD', 'decay', 8], ['BD', 'pitch', 2], ['BD', 'tune', 0xc], ['BD', 'noise', 6], ['BD', 'noiseDecay', 0x24], ['SD', 'tune', 0x26], ['SD', 'noise', 0xe], ['SD', 'noiseDecay', 0x1a], ['CP', 'decay', 0], ['CP', 'filter', 0x12], ['TT', 'decay', 0x10], ['TT', 'tune', 0x22], ['TT', 'pitch', 0x14], ['TT', 'attack', 0x20], ['SP1', 'decay', 0x2c], ['SP2', 'decay', 4]],
  tanzbaer: [['BD', 'decay', 0x1e], ['BD', 'tone', 2], ['BD', 'tune', 8], ['SD', 'tune', 0xc], ['SD', 'noise', 6], ['SD', 'decay', 0x24], ['CP', 'decay', 0xe], ['CP', 'filter', 0x1a], ['CP', 'attack', 0x26], ['TT', 'tune', 0], ['TT', 'decay', 0x12], ['CO', 'tune', 0], ['CB', 'decay', 0x20], ['CB', 'tune', 0x14], ['CL', 'decay', 0x10], ['CL', 'tune', 0x22], ['CY', 'decay', 0x2c], ['OH', 'decay', 0x28], ['HH', 'decay', 4]],
};

for (const [name, def, T, M, S, [chans, notes]] of UNITS) {
  test(`${M.name}: a pattern is stored byte for byte in its place, sent back by the panel, and not taken while it plays`, (t) => {
    const a = some(M), b = some(M), st = (n, d) => T.storeMessages(ctx, n, d).map((m) => send(m, (m[0] & 0xf0) === 0xc0 ? 1500 : m.length < 317 ? 500 : 0));
    const r = run(name, [['fast'], ...st(21, a), ['run', 1000], ['pattern', 21], ['pattern', 5], ['out'], ['run', 9000], ...[[0], [0, 16], [0], []].flatMap((k) => [['keys', k], ['run', 1500]]), ['run', 24000], ['out'], send([0xfa], 100), ...D.upTo(12).map(() => send([0xf8], 200)), ...st(5, b), ['run', 500], ['pattern', 5]]);
    if (!r) { t.skip('no firmware or no emulator here'); return; }
    assert.equal(r[0], hex(D.sealed(M, a, 5))); assert.notEqual(r[1], r[0]); const list = D.patternsIn(M, split(r[3])); assert.equal(list.length, 16); assert.equal(hex(list[5].bytes), r[0]); assert.deepEqual(list.map((x) => x.number), D.upTo(16)); assert.equal(hex(def.libraryItems(split(r[3]))[5].data), r[0]); assert.equal(r[4], r[1]);
  });
  test(`${M.name}: the knobs give a step the values of the editor; MIDI learn and the knobs' controllers`, (t) => {
    const steps = [], knob = (v) => D.upTo(24).map(() => Buffer.from([(v * 32) & 255, (v * 32) >> 8]).toString('hex')).join(''), values = [0, 1, 20, 63, 64, 90, 126, 127];
    for (const [k, v] of values.entries()) { steps.push(['knobs', knob(v)]); M.tracks.filter((x) => x.params.length).forEach((x) => steps.push(['steps', M.sounds.findIndex(([, i]) => i === x.index), k])); } steps.push(['current']);
    const tap = (...k) => [k.slice(0, 1), k, k.slice(0, 1), []].flatMap((x) => [['keys', x], ['run', 1000]]), learn = D.upTo(M.sounds.length).flatMap((i) => [send([0x90 | ((i + 3) & 15), 60 + i, 100], 300), send([0x80 | ((i + 3) & 15), 60 + i, 0], 300)]);
    const r = run(name, [['fast'], ...steps, ['run', 3000], ...tap(0, 23), ...tap(8), ...learn, ...tap(4), ['run', 1500], ['peek', S + chans, M.sounds.length], ['peek', S + notes, M.sounds.length]]); if (!r) { t.skip('no firmware or no emulator here'); return; }
    const d = Buffer.from(r[0], 'hex');
    for (const [key, q] of KNOBS[name]) { const x = M.tracks.find((y) => y.key === key), p = x.params.find((y) => y.key === q); values.forEach((v, k) => { const got = D.getParam(x, p, d, k), want = p.of(v); assert.ok((p.n === 64 ? p.raw(got) === p.raw(want) : Math.abs(got - want) <= (p.n > 1000 ? p.n / 100 : 1)), `${key} ${q} ${v}: ${got} ${want}`); }); }
    assert.equal(r[1], hex(D.upTo(M.sounds.length).map((i) => i + 3))); assert.equal(r[2], hex(D.upTo(M.sounds.length).map((i) => 60 + i)));
  });
}
test('Tanzmaus: a sample arrives in its pages', (t) => {
  const M = D.MODELS.maus, values = Uint16Array.from({ length: 700 }, (_, i) => (i * 37) & 4095), all = [...D.sampleMessages(M, 1, 6, values)], cut = [...all.slice(0, 1 + 4 * 11), all.at(-1)], first = D.samplePage(D.memoryOf(1, 6));
  const r = run('tanzmaus', [['fast'], ...cut.map((m) => send(m, 40)), ['run', 500], ['pages'], ...D.upTo(4).map((i) => ['page', first + i])]); if (!r) { t.skip('no firmware or no emulator here'); return; }
  assert.deepEqual(r[0], D.upTo(4).map((i) => first + i)); assert.deepEqual([...r[1], ...r[2], ...r[3]].slice(0, 700), [...values]); assert.ok([...r[3].slice(700 - 528), ...r[4]].every((x) => x === 2048));
});
