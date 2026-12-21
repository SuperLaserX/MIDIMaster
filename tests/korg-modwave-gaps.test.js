// Korg modwave (row 71): the gaps closed from the saved data of 2026-12-16/17 (no unit): the multiplier intensities'
// texts, the routing intensities only the linkcheck's trees showed, Osc 2's FM / AM / Ring Mod, the unit's own Init
// Performance / Program (OS 2.2.1), a new filter type as the unit makes it from the old one, the Vector EG master's
// steps. The parts reading re/ (the unit's trees and backup, git-ignored) and tools/ skip without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as M from '../js/devices/defs/korg-modwave-model.js';
import * as PB from '../js/devices/defs/korg-modwave-pb.js';
import * as F from '../js/devices/defs/korg-modwave-files.js';
import * as V from '../js/devices/defs/korg-modwave-values.js';
import { DX } from '../js/devices/defs/korg-modwave-desc.js';
import { soundObject } from '../js/devices/defs/korg-modwave-perf.js';
import { INIT_PROGRAM } from '../js/devices/defs/korg-modwave-init.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = path.join(ROOT, 're/korg/modwave/live71');
const TOOL = path.join(ROOT, 'tools/korg/modwave_textcheck.mjs');
const LC = path.join(LIVE, 'linkcheck');
const BACKUP = path.join(LC, 'first.mwbackup');
const PERF = soundObject('perf');
const param = (o, key) => o.params.find((p) => p.key === key);
const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));

test('modwave gaps: a multiplier intensity shows as many decimals as tell one step from the next (the unit\'s texts)', () => {
  // EG Time (697 ... 894, 2^(u/100)), Portamento Time (884), LFO Frequency (130, 2^(u/1000)): the unit's own texts
  const cases = [[697, 11, 'x1.0792'], [697, 318, 'x9.063'], [697, 1406, 'x17079.8'], [697, -1406, 'x0.00005855'], [697, 0, 'x1.0000 (Off)'],
    [822, -100, 'x0.5000'], [884, 52, 'x1.4340'], [884, 1562, 'x50360.3'], [884, -1000, 'x0.0009766'], [130, 0, 'x1.00000 (Off)'],
    [130, 3891, 'x14.836'], [130, -9878, 'x0.00106274'], [130, 14966, 'x32004.8']];
  for (const [id, u, text] of cases) assert.equal(V.textOf(DX[id], u), text, `${id} ${DX[id].n} u ${u}`);
  for (const id of [130, 697, 822, 884, 892, 894]) assert.ok(!DX[id].approx, `${id}: exact now`);
  // stored in floats as the unit: 2^(u/k) of a float exponent, to the bit
  assert.equal(V.toStored(DX[884], 1562), 50360.3203125);
  assert.equal(V.fromStored(DX[884], 50360.3203125), 1562);
});

test('modwave gaps: routing intensities the trees did not describe, read from the unit (intread.mjs, 2026-12-21)', () => {
  // the linkcheck's trees (2026-12-17): unit value, stored value, the unit's text; first inferred from the destination
  // (+-(max - min), linear), then read from the unit: the same on every sample (all their conversions: the conv test)
  const seen = [[114, 68, 68, '+68'], [119, 100, 1, '1.00'], [132, -15, -15, '-15'], [132, 200, 200, '+200'], [151, 2, 2, '+2'],
    [153, -20, -20, '-20'], [244, 200, 200, '200'], [260, -4, -4, '-4'], [316, 0, 0, '0.0'], [328, 54, 54, '54:46'],
    [335, 972, 97.2, '+97.2'], [351, 500, 0.05, '0.0500'], [351, 450, 0.045, '0.0450'], [387, 580, 58, '58.0'], [449, 7300, 0.73, '0.7300'], [498, 2110, 2.11, '2.110']];
  for (const [id, u, stored, text] of seen) {
    const d = DX[id];
    assert.ok(d, `${id}: an entry`);
    assert.match(d.n, / Modulation Intensity$/);
    assert.equal(d.approx, undefined, `${id}: the unit's own`);
    assert.equal(d.max, DX[id - 1].max - DX[id - 1].min, `${id}: +-(max - min) of ${DX[id - 1].n}`);
    assert.ok(near(V.toStored(d, u), stored), `${id} u ${u}: stored ${V.toStored(d, u)}`);
    assert.equal(V.fromStored(d, Math.fround(stored)), u, `${id}: back from the stored float`);
    assert.equal(V.textOf(d, u), text, `${id} u ${u}`);
  }
  // the ones no sample showed (a switch, a phase, the dB destinations): the unit's entries now
  for (const [id, min, max, texts] of [[46, -1, 1, ['-1', '0', '1']], [287, -360, 360, ['-360', '0', '+360']], [324, -1000, 1000, ['-100.0', '0.0', '+100.0']], [389, -1120, 1120, ['-112.0', '0.0', '+112.0']]]) {
    const d = DX[id];
    assert.ok(d && !d.approx, `${id}: read`);
    assert.deepEqual([d.min, d.max, [min, 0, max].map((u) => V.textOf(d, u))], [min, max, texts], `${id} ${d.n}`);
  }
  // every modulatable destination has the unit's own intensity (its id + 1, the same name and range): none inferred
  assert.ok(!Object.values(DX).some((d) => d && !Array.isArray(d) && /^inferred/.test(String(d.approx || ''))), 'no inferred entry left');
});

test('modwave gaps: the routings\' intensities and Osc 2 Morph Types of the linkcheck\'s trees read as the unit shows them', { skip: !(fs.existsSync(LC) && fs.existsSync(TOOL)) && 'the linkcheck\'s trees (re/) or tools/ are not here' }, async () => {
  const { checkLinkcheck, summary } = await import(pathToFileURL(TOOL).href);
  const all = checkLinkcheck(LIVE);
  if (!all.length) return;
  const s = summary(all);
  const bad = all.flatMap(({ tag, result }) => result.bad.map((b) => `${tag} ${b.path}: unit ${b.unitU} "${b.unit}", editor ${b.u} "${b.ed}"`));
  assert.deepEqual(bad.filter((b) => /\|Intensity:|Morph Type:/.test(b) && !/Oscillator 1\|Morph Type/.test(b)), []);
  assert.ok(s.paired >= 33000 && s.textOk >= s.paired - 2 && s.uOk >= s.paired - 2, `linkcheck trees: ${s.paired} paired, ${s.paired - s.uOk} integers and ${s.paired - s.textOk} texts differ`);
  assert.equal(s.unitOk, s.paired, 'the unit paths');
});

test('modwave gaps: Osc 2 Morph Type FM / AM / Ring Mod are stored as 11 / 12 / 13 (not Mirror Stretch)', () => {
  for (const id of [695, 890]) {
    const d = DX[id];
    assert.deepEqual([11, 12, 13].map((u) => [V.textOf(d, u), V.toStored(d, u), V.fromStored(d, u)]), [['FM', 11, 11], ['AM', 12, 12], ['Ring Mod', 13, 13]], `${id}`);
    assert.deepEqual([6, 8, 10].map((u) => V.toStored(d, u)), [14, 15, 16], `${id}: the stretches`);
  }
  for (const key of ['LA.DW.Os2.MT.Va', 'LB.DW.Os2.MT.Va']) {
    const p = param(PERF, key);
    for (const [u, v] of [[11, 11], [12, 12], [13, 13], [6, 14]]) {
      const d = PERF.init();
      p.set(d, u);
      assert.equal(M.num(M.rawAt(M.model(d), p.meta.leaf.segs)), v, `${key} u ${u}: stored`);
      assert.equal(p.get(d), u, `${key} u ${u}: read back`);
    }
  }
});

test('modwave gaps: stored sounds with an Osc 2 of FM / AM / Ring Mod read so', { skip: !fs.existsSync(BACKUP) && 'the unit\'s backup (re/) is not here' }, () => {
  const p = param(PERF, 'LA.DW.Os2.MT.Va');
  const seen = new Map();
  for (const x of F.itemsOf(new Uint8Array(fs.readFileSync(BACKUP)))) {
    const r = F.readItem(x.item);
    if (r?.type !== 'Performance') continue;
    const dw = PB.decode(PB.decode(r.data, 'Performance').track[0].instrument_track.Program.patch[0].data, 'DwxModel');
    const v = dw.oscillator2?.morph_type?.value ?? 0;
    if (v < 11 || v > 13 || seen.has(v)) continue;
    const d = M.pack('perf', r.data, r.info);
    seen.set(v, p.options.find((o) => o[0] === p.get(d))?.[1]);
  }
  assert.deepEqual(Object.fromEntries(seen), { 11: 'FM', 12: 'AM', 13: 'Ring Mod' });
});

test('modwave gaps: the starting sounds are the unit\'s Init Performance and Init Program (OS 2.2.1), not write-protected', () => {
  const info = (d) => PB.decode(M.unpack(d).info, 'ObjectInfo');
  const perf = M.initPerformance();
  assert.equal(info(perf).name, ' Init Performance');
  assert.ok(!info(perf).write_protected, 'a new performance is the user\'s');
  const prog = M.initProgram();
  assert.ok(!info(prog).write_protected, 'a new program is the user\'s');
  if (!INIT_PROGRAM) return; // made from the 1.1.3 updater's file: no Init Program of the unit's
  assert.equal(info(prog).name, ' Init Program');
  // OS 2.2.1's: the layers' sends at -Inf (1.1.3: -19 dB), the Init Program is its layer A
  const p = PB.decode(M.unpack(perf).msg, 'Performance');
  for (const t of p.track.slice(0, 2)) assert.equal(t.instrument_track.common.send[0].volume_db.value, -1000);
  assert.ok(Buffer.from(PB.encode(p.track[0].instrument_track.Program)).equals(Buffer.from(M.unpack(prog).msg)));
});

test('modwave gaps: a new filter type keeps the old one\'s settings of the same name, as the unit', () => {
  const segs = ['track', 0, 'instrument_track', 'Program', 'patch', 0, 'data<DwxModel>', 'filter'];
  const d = PERF.init();
  const member = () => { const w = M.messageAt(M.model(d), segs); const mem = M.memberOf(w); return [mem, w[mem]]; };
  const go = (mem) => { const m = M.model(d); M.setMember(m, segs, mem); M.commit(d, m); return member(); };
  const [m0, f0] = member();
  assert.equal(m0, 'polysix_filter');
  const common = Buffer.from(PB.encode(f0.common)).toString('hex');
  const gain = f0.internal_gain;
  // Polysix -> MS-20 LP: the common part and Internal Gain stay
  let [, f] = go('ms20_low_pass_filter');
  assert.equal(Buffer.from(PB.encode(f.common)).toString('hex'), common);
  assert.equal(f.internal_gain, gain);
  // -> 4-pole LP: no Resonance Bass / Type of the old type: left out (0)
  [, f] = go('four_pole_resonant_low_pass_filter');
  assert.equal(Buffer.from(PB.encode(f.common)).toString('hex'), common);
  assert.equal(f.resonance_bass, undefined);
  assert.equal(f.resonance_type, undefined);
  // -> Multi Filter: its own mode controls are the unit's new ones
  [, f] = go('two_pole_multi_filter');
  assert.ok(f.mode_crossfade_percent && f.mode_control?.length === 2);
  assert.equal(Buffer.from(PB.encode(f.common)).toString('hex'), common);
  // a value set before a type change stays (Fanta Bells' EG intensity was lost to the old defaults' common)
  param(PERF, 'LA.DW.Fi.TPMF.Co.FEM.Mo.In.FV').set(d, 1234);
  go('polysix_filter');
  assert.equal(param(PERF, 'LA.DW.Fi.PF.Co.FEM.Mo.In.FV').get(d), 1234);
});

test('modwave gaps: the Vector EG master\'s steps go no further than its End Step', () => {
  const d = PERF.init();
  const p = (k) => param(PERF, `VE.RSG.MC3.MSC.${k}.Va`);
  p('LSS').set(d, 1);
  assert.equal(p('LSS').get(d), 0, 'Loop Start Step 1 with End Step 0: the unit keeps 0');
  assert.equal(p('LSS').dynamic(d).max, 0);
  p('ES2').set(d, 3);
  p('LSS').set(d, 5);
  assert.equal(p('LSS').get(d), 3);
  assert.equal(p('LES').get(d), 3, 'the loop end follows');
  p('SS4').set(d, 9);
  assert.equal(p('SS4').get(d), 3);
  // End Step lowered under the others takes them down with it (the unit, live 2026-12-21: 2 / 8 / 3 / 5 -> End 3 gave
  // 2 / 3 / 3 / 3; sent raw past End Step 8, 12 / 10 / 9 were held at 8)
  const e = PERF.init();
  p('ES2').set(e, 8); p('SS4').set(e, 2); p('LSS').set(e, 3); p('LES').set(e, 5);
  assert.deepEqual(['SS4', 'ES2', 'LSS', 'LES'].map((k) => p(k).get(e)), [2, 8, 3, 5]);
  p('ES2').set(e, 3);
  assert.deepEqual(['SS4', 'ES2', 'LSS', 'LES'].map((k) => p(k).get(e)), [2, 3, 3, 3]);
  p('LES').set(e, 12);
  assert.equal(p('LES').get(e), 3, 'held at End Step');
});

test('modwave gaps: a whole buffer the unit loads with other Vector EG steps has them set again (stepFixes, editWhole)', async () => {
  const { stepFixes, editWhole } = await import('../js/devices/defs/korg-modwave-link.js');
  const p = (k) => param(PERF, `VE.RSG.MC3.MSC.${k}.Va`);
  const msg = (d) => Uint8Array.from(M.unpack(d).msg);
  const sent = msg(PERF.init());
  const stuckData = PERF.init();
  p('ES2').set(stuckData, 2); p('LES').set(stuckData, 2);
  const stuck = msg(stuckData);
  assert.deepEqual(stepFixes(sent, sent), []);
  const STEP = '|Current Performance|Object|Vector EG|Master Control|Sequence Control|';
  assert.deepEqual(stepFixes(sent, stuck), ['End Step', 'Loop End Step', 'Loop Start Step', 'Start Step'].map((n) => ({ path: STEP + n, value: { int_value: 0 } })));
  // on a writes session: the edit step, then each step set again, the last read back
  const calls = [];
  const writes = {
    async edit(perf) { calls.push(['edit', perf.length]); return { ok: true, step: 'edit', equal: false, buffer: stuck }; },
    async param(path, value, { buffer } = {}) { calls.push(['param', path.slice(STEP.length), value.int_value, !!buffer]); return buffer ? { ok: true, buffer: sent } : { ok: true }; },
  };
  const r = await editWhole(writes, sent);
  assert.deepEqual(calls, [['edit', sent.length], ['param', 'End Step', 0, false], ['param', 'Loop End Step', 0, false], ['param', 'Loop Start Step', 0, false], ['param', 'Start Step', 0, true]]);
  assert.deepEqual([r.fixed, r.equal], [4, true]);
  // a load that brings them: the edit step alone
  calls.length = 0;
  const same = { ...writes, async edit() { calls.push(['edit']); return { ok: true, equal: true, buffer: sent }; } };
  const r2 = await editWhole(same, sent);
  assert.deepEqual([calls.length, r2.fixed], [1, undefined]);
});
