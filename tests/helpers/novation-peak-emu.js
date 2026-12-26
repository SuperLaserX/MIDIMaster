// Novation Peak and Summit: the editors' messages in the units' own systems (Peak 2.0, Summit 2.3.2), run in an emulator of their
// processor (tools/novation/m3/peak_emu.py, needs Python with unicorn). Used by novation-peak-emu.test.js and novation-summit-emu.test.js. Skips without the images in re/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { def as peak, internals as P } from '../../js/devices/defs/novation-peak.js';
import { def as summit, internals as S } from '../../js/devices/defs/novation-summit.js';
import { convertPatch, partToFrame, frameToPart } from '../../js/devices/defs/novation-peak-common.js';
import { writeParam, readParam, formatParam } from '../../js/core/model/memmap.js';

const path = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url)), EMU = path('tools/novation/m3/peak_emu.py');
const skip = existsSync(EMU) && ['peak', 'summit'].every((x) => existsSync(path(`re/other/pop/${x}/${x}.msb.bin`))) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0 ? false : 'the systems of the units or their emulator are not here';
const UNITS = [['peak', peak, P], ['summit', summit, S]];
const run = (unit, jobs) => { const r = spawnSync('python', ['-I', EMU, '--jobs', unit], { input: JSON.stringify(jobs), encoding: 'utf8', maxBuffer: 1 << 28 }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const flat = (m) => Array.from([].concat(...(Array.isArray(m[0]) ? m : [m])));
const ctx = (o = {}) => ({ channel: 0, deviceId: 0, data: {}, loaded: new Set(), names: {}, ...o });
const same = (a, b, what = 'bytes') => { assert.equal(a.length, b.length, what); assert.deepEqual([...a].map((x, i) => (x === b[i] ? null : `${i.toString(16)}: ${x} / ${b[i]}`)).filter(Boolean), [], what); };
const value = (p, pass) => (p.options ? p.options[[p.options.length - 1, 0, p.options.length >> 1][pass]][0] : [p.max, p.min, (p.min + p.max) >> 1][pass]);
const sample = (I, seed) => { const d = I.initPatch(); for (const p of I.PARAMS) if (!p.readOnly) { const v = value(p, 0), lo = value(p, 1); writeParam(d, p, p.options ? p.options[(seed * 7 + p.offset) % p.options.length][0] : lo + ((seed * 31 + p.offset * 13) % (v - lo + 1))); } return d; };

export function cases(which) {
  const [unit, def, I] = UNITS.find(([x]) => x === which);
  const { M, kindOf, PARAMS } = I, [patch] = def.objects, tuning = def.objects.at(-1);
  const shows = (d) => { const o = Uint8Array.from(d); o[0xf9] = 0; o[0xfa] = 0; return o; };

  test(`${unit}: a patch and the settings, sent, held and asked for, over MIDI and USB; the identity`, { skip }, () => {
    const d = shows(patch.nameField.set(sample(I, 3), 'Emulator 1234567')), g = I.initGlobal(), e = I.initPatch(); g[0x0d] = 33;
    const r = run(unit, [['midi', M.patch(d), 60], ['midi', flat(patch.sendAll.build(d, ctx()).slice(1))], ['edit'], ['midi', M.askPatch()], ['usb', M.askPatch()], ['usb', M.patch(e)], ['edit'], ['midi', M.global(g)], ['settings'], ['midi', M.askGlobal()], ['wrote'], ['restart'], ['settings'], ['midi', [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]]);
    r.shift(); same(r[1], d); for (const x of [r[2], r[3]]) { assert.equal(kindOf(x), 0); same(I.patchOf(x), d); }
    same(r[5], e); same(r[7], g); assert.equal(kindOf(r[8]), 4); same(I.globalOf(r[8]), g); assert.deepEqual(r[9], [[0x300000, 512]]); same(r[11], g);
    assert.deepEqual(r[12].slice(5, 11), [0, 0x20, 0x29].concat(unit === 'peak' ? [0x7e, 0, 0] : [0x33, 1, 0]));
  });

  test(`${unit}: every parameter: its highest, lowest and middle value arrive in its byte`, { skip }, () => {
    const d = I.initPatch(), jobs = [['midi', M.patch(d), 60]], want = [];
    for (const pass of [0, 1, 2]) for (const p of PARAMS) { if (p.readOnly) continue; const v = value(p, pass); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); jobs.push([pass === 1 ? 'usb' : 'midi', flat(p.send(v, ctx(), d)), p.offset === 0xda ? 20 : 2], ['edit']); want.push([p, v, shows(d)]); }
    const r = run(unit, jobs);
    want.forEach(([p, v, w], i) => same(shows(r[2 + 2 * i]), w, `${p.key} ${v}`));
    assert.equal(want.length, 3 * I.ROWS.length);
  });

  test(`${unit}: what the unit sends when it is played changes the same bytes in the editor`, { skip }, () => {
    const jobs = [['midi', M.patch(I.initPatch()), 60], ['edit']], num = (a) => (a[0] === 'n' ? ((m, l) => 0x80 + 128 * m + l)(...a.slice(1).split('.').map(Number)) : Number(a.slice(1)));
    for (const [byte, , , , , type, a] of I.ROWS) { if (!a) continue; const p = PARAMS.find((x) => x.offset === byte); for (const v of [value(p, 0), value(p, 1)]) { if (type.fine) jobs.push(['panel', v >> 1, num(a)], ['panel', (v & 1) << 6, num(a) + 32]); else jobs.push(['panel', v, num(a)]); if (byte === 0xda) jobs.push(['idle']); jobs.push(['edit']); } }
    const r = run(unit, jobs); let d = Uint8Array.from(r[1]), n = 0;
    for (let k = 2; k < r.length; k++) { if (jobs[k][0] === 'idle') continue; if (jobs[k][0] === 'edit') { same(shows(d), shows(r[k]), `job ${JSON.stringify(jobs[k - 1])}`); n++; } else { assert.ok(r[k].length >= 3); for (let i = 0; i < r[k].length; i += 3) d = patch.receive(r[k].slice(i, i + 3), d, ctx()) ?? d; } }
    assert.ok(n > 400);
  });

  test(`${unit}: a store lands in its slot, is read back and selected; Protect; what a restart keeps`, { skip }, () => {
    const d = shows(patch.nameField.set(sample(I, 5), 'Stored')), e = shows(patch.nameField.set(sample(I, 6), 'Other')), off = I.initGlobal(), on = I.initGlobal(); on[0x0b] = 1;
    const at = ((3 - 1) * 128 + 20) * 512;
    const r = run(unit, [['midi', M.store(3, 20, e)], ['usb', patch.slots.store(3, 21, ctx(), d)], ['wrote'], ['patch', 3, 21], ['patch', 3, 20], ['midi', M.askStored(3, 21)], ['midi', flat(patch.slots.recall(3, 21, ctx()))], ['edit'], ['midi', M.global(on)], ['wrote'], ['midi', M.store(3, 21, e)], ['wrote'], ['patch', 3, 21], ['midi', M.global(off)], ['restart'], ['usb', M.askStored(3, 21)]]);
    assert.deepEqual(r[2], [[at, 512], [at + 512, 512]]); same(r[3], d); same(r[4], e);
    for (const x of [r[5], r[15]]) { assert.equal(kindOf(x), 1); assert.deepEqual(x.slice(12, 14), [3, 21]); same(I.patchOf(x), d); }
    const got = shows(r[7]); if (unit === 'summit') { assert.deepEqual([...got.slice(0x14, 0x16)], [3, 21]); got.set(d.slice(0x14, 0x16), 0x14); } same(got, d);
    assert.deepEqual(r[11], [], 'Protect on: nothing is written'); same(r[12], d);
  });

  test(`${unit}: user waves: five parts, the name, kept in the memory; the neighbour stays; the samples are the unit's`, { skip }, () => {
    const frames = [0, 1, 2, 3, 4].map((p) => Float32Array.from({ length: 256 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * (p + 1) * i) / 256) + 0.2 * Math.cos((2 * Math.PI * 9 * i) / 256) + (i < 100 ? 0.15 : -0.1))), all = I.waveMsgs({ name: 'TestWav', frames }, 4);
    const r = run(unit, [['midi', M.askWave(5, 0)], ...all.slice(0, 6).map((m) => ['midi', m]), ['wrote'], ['midi', all[6]], ['wrote'], ['restart'], ...[0, 1, 2, 3, 4].map((p) => ['midi', M.askWave(4, p)]), ['midi', M.askWaveName(4)], ['midi', M.askWave(5, 0)], ...[0, 1, 2, 3, 4].map((p) => ['wave', 4, p])]);
    assert.deepEqual(r[7], []); assert.equal(r[9].length, 11);
    for (const p of [0, 1, 2, 3, 4]) { same(r[11 + p].slice(14), all[p].slice(14), `part ${p}`); assert.deepEqual(frameToPart(partToFrame(r[11 + p].slice(16, -1))), r[11 + p].slice(16, -1)); }
    const [w] = I.wavesIn(r.slice(11, 17)); assert.equal(w.name, 'TestWav'); assert.equal(w.n, 4); same(r[17], r[0], 'user wave 6');
    [0, 1, 2, 3, 4].forEach((p) => { const f = partToFrame(all[p].slice(16, -1)), far = r[18 + p].map((x, i) => Math.abs(x - f[i] * 32768 * 0.99)); assert.ok(Math.max(...far) < 400, `part ${p}: ${Math.max(...far)}`); });
  });

  test(`${unit}: tuning tables: a whole table, one key, read back; the others stay`, { skip }, () => {
    const box = { data: tuning.init(), setData(x) { this.data = x; } }; box.data[0] = 7; tuning.actions.find((a) => a.label === 'Just (C)').run(box);
    const t = box.data, one = Uint8Array.from(t); writeParam(one, tuning.params[61], (61 << 14) + 64 * 11);
    const r = run(unit, [['midi', M.askTuning(6)], ['midi', tuning.sendAll.build(t)], ['midi', M.askTuning(7)], ['midi', flat(tuning.params[61].send(0, ctx(), one))], ['usb', M.askTuning(7)], ['midi', M.askTuning(6)], ['wrote']]);
    const keys = (raw) => tuning.params.slice(1).map((p) => readParam(tuning.decode(raw), p)), round = (d) => tuning.params.slice(1).map((p) => readParam(d, p) & ~0x3f);
    assert.ok(tuning.match(r[2])); assert.equal(tuning.decode(r[2])[0], 7); assert.deepEqual(keys(r[2]), round(t)); assert.deepEqual(keys(r[4]), round(one)); same(r[5], r[0]); assert.deepEqual(r[6], [], 'not kept at power off');
  });

  test(`${unit}: messages with a wrong header are ignored: nothing changes, nothing is answered`, { skip }, () => {
    const other = sample(I, 9), jobs = [['midi', M.patch(I.initPatch()), 60], ['edit'], ['settings'], ['patch', 1, 9]], bad = [];
    for (const m of [M.patch(other), M.store(1, 9, other), M.askPatch(), M.askStored(1, 9), M.askGlobal(), ...(unit === 'summit' ? [M.askMulti()] : [])]) for (const at of [1, 2, 3, 4, 5, 6, 7]) { const x = [...m]; x[at] = (x[at] ^ 0x15) & 127; bad.push([m[8], at]); jobs.push(['midi', x]); }
    jobs.push(['edit'], ['settings'], ['patch', 1, 9], ['wrote']);
    const r = run(unit, jobs), loud = bad.filter((_, i) => r[4 + i].length).map((x) => x.join(' at '));
    assert.deepEqual(loud, []); same(r.at(-4), r[1]); same(r.at(-3), r[2]); same(r.at(-2), r[3]); assert.deepEqual(r.at(-1), []);
  });

  test(`${unit}: the texts of the values are the unit's`, { skip }, () => {
    const file = path(`re/other/pop/${unit}/disp.json`); if (!existsSync(file)) return;
    const shown = JSON.parse(readFileSync(file, 'utf8')), T = unit === 'peak' ? { more: 51, wave: 52, src: 24, dst: 25, fxs: 26, fxd: 27, l3: 20, fix: 64, uni: 50 } : { more: 54, src: 24, dst: 25, fxs: 26, fxd: 27, l3: 19, fix: 67, uni: 53 };
    const p = (o) => PARAMS.find((x) => x.offset === o), text = (o, v) => formatParam(p(o), v).replace(/ (beats|st|ct|BPM)$/, '').trim(), all = (o, type, clean = (x) => x) => { const t = shown[type]; for (const [v, x] of Object.entries(t)) assert.equal(text(o, Number(v)).replace(/\.0$/, '').replace(/^[-+]0$/, '0'), clean(x.trim()).replace(/\.0$/, '').replace(/^[-+]0$/, '0'), `${o.toString(16)} ${v}`); };
    const beat = (x) => x.replace(/ beats$/, '');
    all(0x24, 1);
    all(0x35, 3); all(0x36, 4); all(0x31, 23); all(0xae, 19, beat); all(0xd1, 18, beat); all(0x15e, T.l3, beat); all(0x39, T.more, (x) => x.replace('*', '')); all(0x41, T.fix, (x) => x.replace(/ +-/, '-').replace(/ +(\d)/, '$1'));
    assert.equal(p(0xfc).options.length, Object.keys(shown[T.src]).length); assert.equal(p(0xff).options.length, Object.keys(shown[T.dst]).length); assert.equal(p(0x13c).options.length, Object.keys(shown[T.fxs]).length); assert.equal(p(0x13f).options.length, Object.keys(shown[T.fxd]).length);
  });
}

export const conversionCase = () => test('a patch goes from the Peak to the Summit and back as the systems convert it', { skip }, () => {
  // each system reads the other one's patch; the Summit then clears values that a Peak has had only since a later system
  const later = (d) => { const o = Uint8Array.from(d); o.fill(0, 0x17a, 0x188); o[0x7b] = 0; o[0xfa] = 0; o[0xf9] = 0; o.fill(0, 0x14, 0x16); o.fill(0, 0x18d, 0x19d); o.fill(0, 0x164, 0x165); return o; };
  for (const seed of [1, 2, 8]) {
    const p = sample(P, seed), s = sample(S, seed);
    s[0x80] %= 3; s[0xf2] %= 6;
    const [, a] = run('summit', [['midi', P.M.patch(p)], ['edit']]), [, b] = run('peak', [['midi', S.M.patch(s)], ['edit']]);
    same(later(convertPatch(p, true).data), later(a), 'to the Summit');
    const drop = (d) => { const o = later(d); o.fill(0, 0x165, 0x17a); o[0xf8] = 0; o.fill(0, 0x19d, 0x1a2); return o; };
    same(drop(convertPatch(s, false).data), drop(b), 'to the Peak');
  }
});

export const multiCase = () => test('summit: a multi, sent, held, stored, selected; every value of both parts on its channel', { skip }, () => {
  const { M, MULTI_PARAMS, kindOf } = S, multi = summit.objects[1], d = S.initMulti(), quiet = (x) => { const o = Uint8Array.from(x); for (const at of [0, 512]) { o[at + 0xf9] = 0; o[at + 0xfa] = 0; o[at + 0xed] = 60; o[at + 0xee] = 0; } return o; };
  d.set(sample(S, 4)); d.set(sample(S, 5), 512); d.set([64, 100, 1, 60, 0], 0x19d); d.set([65, 90, 0, 0, 0], 512 + 0x19d);
  const e = S.initMulti(), jobs = [['mode', 1], ['midi', M.multi(d)], ['midi', M.askMulti()], ['midi', M.storeMulti(2, 9, d)], ['wrote'], ['usb', M.askStoredMulti(2, 9)], ['midi', M.multi(e)], ['midi', [0xb0, 32, 2, 0xc0, 9]], ['midi', M.askMulti()], ['midi', M.multi(e), 60]], head = jobs.length, want = [];
  for (const pass of [0, 1]) for (const p of MULTI_PARAMS) { if (p.readOnly) continue; const v = value(p, pass); writeParam(e, p, v); jobs.push(['midi', flat(p.send(v, ctx(), e)), [0xda, 0x19f, 0x1a1].includes(p.offset % 512) ? 20 : 2], ['parts']); want.push([p, v, quiet(e)]); }
  const r = run('summit', jobs);
  assert.equal(kindOf(r[2]), 2); same(quiet(S.multiOf(r[2])), quiet(d)); assert.deepEqual(r[4], [[0x380000 + (128 + 9) * 1024, 1024]]); same(S.multiOf(r[5]), d); same(quiet(S.multiOf(r[8])), quiet(d));
  want.forEach(([p, v, w], i) => same(quiet(r[head + 1 + 2 * i]), w, `${p.key} ${v}`));
  assert.equal(want.length, 2 * (2 * S.ROWS.length + 7)); assert.ok(multi.slots);
});
