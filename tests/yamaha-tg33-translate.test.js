// Yamaha TG33 translators (js/devices/defs/yamaha-tg33-translate.js): every voice and multi of the user's unit comes
// back byte for byte; another instrument's sounds become valid TG33 voices and multis (each value one the TG33's
// pages offer), with the TG33's own follow-ups (a wave loads its settings) and what could not be kept reported.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import def, { VOICE, MULTI } from '../js/devices/defs/yamaha-tg33.js';
import * as B from '../js/devices/defs/yamaha-tg33-bulk.js';
import { WAVE_FM, FM_WAVES, AWM_WAVES } from '../js/devices/defs/yamaha-tg33-fw.js';
import { readVector, mixAt } from '../js/devices/defs/yamaha-tg33-vector-data.js';
import { readParam } from '../js/core/model/memmap.js';
import { patchFromObject, objectFromPatch, loadMode } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';

const backup = (name) => new URL(`../re/tg33/backup/tg33_${name}_2026-12-07.syx`, import.meta.url);
const HAVE = existsSync(backup('VC')) && existsSync(backup('MU'));
const syx = (name) => Array.from(readFileSync(backup(name)));
const voiceObj = def.objects.find((o) => o.key === 'voice');
const multiObj = def.objects.find((o) => o.key === 'multi');
const entry = getDevice('yamaha-tg33');

/** Every parameter holds a value its options or range allow. */
function assertValid(obj, d, what) {
  for (const p of obj.params) {
    if (p.readOnly || p.hidden && !p.vectorStep) continue;
    const v = readParam(d, p);
    if (p.options?.length) assert.ok(p.options.some(([x]) => x === v), `${what}: ${p.key} ${p.label} = ${v}`);
    else if (p.max !== undefined) assert.ok(v >= (p.min ?? 0) && v <= p.max, `${what}: ${p.key} ${p.label} = ${v}`);
  }
}

test('TG33 translators: registered, with the voice and the multi translated', () => {
  assert.ok(entry, 'in the registry');
  for (const o of [voiceObj, multiObj]) assert.ok(o.toCommon && o.fromCommon && o.setName, o.key);
});

test('TG33 translators: the 64 voices and 16 multis of the unit come back byte for byte', { skip: !HAVE && 'no backups in re/tg33' }, () => {
  const voices = B.decode(syx('VC')).voices;
  for (const [i, v] of voices.entries()) {
    const patch = patchFromObject(entry, def, voiceObj, v);
    assert.equal(patch.common.kind, 'patch');
    const back = voiceObj.fromCommon(patch.common, voiceObj.init());
    assert.deepEqual(Array.from(back.data), Array.from(v), `voice ${i + 1}`);
  }
  const multis = B.decode(syx('MU')).multis;
  for (const [i, m] of multis.entries()) {
    const back = multiObj.fromCommon(multiObj.toCommon(m), multiObj.init());
    assert.deepEqual(Array.from(back.data), Array.from(m), `multi ${i + 1}`);
  }
});

test('TG33 translators: the unit\'s voices read without their extra data give valid voices', { skip: !HAVE && 'no backups in re/tg33' }, () => {
  const voices = B.decode(syx('VC')).voices;
  for (const [i, v] of voices.entries()) {
    const c = voiceObj.toCommon(v);
    delete c.extra;
    const r = voiceObj.fromCommon(c, voiceObj.init());
    assertValid(voiceObj, r.data, `voice ${i + 1}`);
    // the elements and their waves stay
    assert.equal(r.data[0] & 1, v[0] & 1, `voice ${i + 1}: configuration`);
    for (const el of (v[0] & 1 ? [0, 1, 2, 3] : [0, 1])) {
      const at = (el >= 2 ? 0x54 : 0x1a) + (el & 1 ? 0x16 : 0);
      assert.equal(r.data[at], v[at], `voice ${i + 1}: element ${'ABCD'[el]} wave`);
    }
  }
});

/** A JP-8080 patch: SAW + SQUARE, sync, filter, an effect. */
async function jpPatch() {
  const jd = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const jo = jd.objects.find((o) => o.key === 'patch');
  const raw = jo.init();
  raw.set([...'BA Translate    '].map((c) => c.charCodeAt(0)));
  raw[0x1e] = 5; raw[0x21] = 0; raw[0x22] = 1; raw[0x23] = 37;
  raw[0x29] = 70; raw[0x2a] = 90; raw[0x2e] = 100;
  return patchFromObject(getDevice('roland-jp8080'), jd, jo, raw);
}

test('TG33 translators: a JP-8080 patch becomes a TG33 voice of saws and squares, the filter reported', async () => {
  const jp = await jpPatch();
  assert.equal(loadMode(entry, def, voiceObj, jp), 'translate');
  const r = objectFromPatch(entry, def, voiceObj, jp);
  assertValid(voiceObj, r.data, 'JP-8080 → TG33');
  assert.equal(voiceObj.name(r.data), 'BA Trans');
  assert.equal(r.data[0] & 1, 0, 'two oscillators: A-B');
  assert.equal(AWM_WAVES[r.data[0x1a]], 'OSC:Saw 1', 'A: the AWM saw');
  assert.equal(FM_WAVES[r.data[0x30]], 'OSC 1:Square', 'B: the FM square');
  assert.ok(r.report.dropped.some((x) => /Filter/.test(x)), r.report.dropped.join('; '));
  assert.ok(r.report.dropped.some((x) => /sync/i.test(x)));
  // the FM wave brought its operators, as choosing it on the TG33 does
  // (the operators and their tone: bytes 10 on; the LFO, bytes 3-5, takes the JP-8080's)
  const loads = Object.entries(WAVE_FM[r.data[0x30]] || {}).filter(([rel]) => Number(rel) >= 10);
  assert.ok(loads.length > 10);
  for (const [rel, v] of loads) assert.equal(r.data[0x30 + Number(rel)], v, `B byte ${rel}`);
});

test('TG33 translators: the balance becomes the level vector\'s position, and back', () => {
  const c = voiceObj.toCommon(voiceObj.init());
  delete c.extra;
  for (const balance of [-1, 0, 1]) {
    const two = { ...c, osc: c.osc.slice(0, 2), mix: { balance } };
    const d = voiceObj.fromCommon(two, voiceObj.init()).data;
    const s = readVector(d, 'level').steps;
    assert.equal(s.length, 1);
    const m = mixAt(s[0].x, s[0].y);
    if (balance < 0) assert.ok(m.A > m.B); else if (balance > 0) assert.ok(m.B > m.A); else assert.equal(m.A, m.B);
    assert.equal(Math.sign(voiceObj.toCommon(d).mix.balance), Math.sign(balance));
  }
});

test('TG33 translators: an M1 combination sets the multi\'s parts by channel, the voices left to choose', async () => {
  const md = (await import('../js/devices/defs/korg-m1.js')).default;
  const mo = md.objects.find((o) => o.key === 'combination');
  const raw = mo.init();
  raw[10] = 4; // MULTI
  const combi = patchFromObject(getDevice('korg-m1'), md, mo, raw);
  const parts = combi.common.parts.map((p, t) => ({ ...p, on: true, channel: [0, 1, 1, 9, 3, 4, 5, 6][t], transpose: t - 2, level: 0.5 }));
  const r = multiObj.fromCommon({ ...combi.common, parts, extra: undefined }, multiObj.init());
  assertValid(multiObj, r.data, 'M1 → TG33 multi');
  const c = multiObj.toCommon(r.data);
  const on = c.parts.filter((p) => p.on);
  assert.equal(on.length, 8);
  assert.ok(c.parts[9].on && c.parts[9].transpose === 1, 'the part on channel 10 is part 10');
  assert.ok(r.report.approximated.some((x) => /another channel/.test(x)), 'the second part on channel 2 moved');
  assert.ok(r.report.approximated.some((x) => /voices left to choose/.test(x)));
  assert.ok(Math.abs(c.parts[0].level - 0.5) < 0.02);
});

test('TG33 multi: the MIDI channels page names parameters of each part', () => {
  const m = multiObj.multi;
  for (let i = 0; i < m.count; i++) for (const col of m.columns) for (const label of col.params) {
    assert.ok(MULTI.some((p) => p.section === m.section(i) && p.label === label && p.part === i), `part ${i + 1}: ${label}`);
  }
  assert.ok(VOICE.length > 400);
});
