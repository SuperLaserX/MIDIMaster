// Korg volca keys, bass, beats and kick: the controllers of the lists, once each, "?", messages, translation.
import test from 'node:test';
import assert from 'node:assert/strict';
import keys from '../js/devices/defs/korg-volca-keys.js';
import bass from '../js/devices/defs/korg-volca-bass.js';
import beats from '../js/devices/defs/korg-volca-beats.js';
import kick from '../js/devices/defs/korg-volca-kick.js';
import { KEYS, BASS, BEATS, KICK } from '../js/devices/defs/korg-volca-cc.js';
import { readParam, formatParam } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

const run = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), byLabel = (rows) => Object.fromEntries(rows.map((r) => [`${r.group} ${r.label}`, r.cc]));
test('every controller of the lists, once', () => {
  assert.deepEqual(ccs(KEYS), [5, 11, ...run(40, 53)]); assert.deepEqual(ccs(BASS), [5, 11, ...run(40, 49)]); assert.deepEqual(ccs(BEATS), run(40, 59)); assert.deepEqual(ccs(KICK), run(40, 49));
  const a = byLabel(KEYS); assert.deepEqual([a['VCF Cutoff'], a['VCF EG intensity'], a['LFO Rate'], a['EG Attack'], a['Delay Feedback']], [44, 45, 46, 49, 53]);
  const b = byLabel(BEATS); assert.deepEqual([b['Levels Kick'], b['Levels Crash'], b['PCM speed Clap'], b['PCM speed Crash'], b['Stutter Time'], b['Decay Toms'], b['Decay Hat grain']], [40, 49, 50, 53, 54, 56, 59]);
  const c = byLabel(KICK); assert.deepEqual([c['Pulse Colour'], c['Amp EG Decay'], c['Output Drive'], c['Resonator Pitch'], c['Resonator Time'], c['Output Accent']], [40, 43, 44, 46, 48, 49]);
  const d = byLabel(BASS); assert.deepEqual([d['VCO Octave'], d['LFO Rate'], d['VCO Pitch 3'], d['EG Cutoff EG intensity'], d['Output Gate time']], [40, 41, 45, 48, 49]);
});
test('"?", messages, exact translation, generator', () => { for (const def of [keys, bass, beats, kick]) { checkPage(def.objects[0], { programs: false }); checkDemo(def); assert.ok(def.fromDocs); } });
test('volca keys: Voice and Octave have the ranges of the list', () => {
  const [o] = keys.objects, ctx = { channel: 0 }, shown = (key, v) => { const p = param(o, key), d = o.receive([0xb0, p.send(0, ctx, o.sendAll && o.init())?.[0]?.[1] ?? (key === 'voice' ? 40 : 41), v], o.init(), ctx); return formatParam(p, readParam(d, p)); };
  assert.deepEqual([0, 12, 13, 37, 38, 62, 63, 87, 88, 112, 113, 127].map((v) => shown('voice', v)), ['Poly', 'Poly', 'Unison', 'Unison', 'Octave', 'Octave', 'Fifth', 'Fifth', 'Unison ring', 'Unison ring', 'Poly ring', 'Poly ring']);
  assert.deepEqual([21, 22, 43, 44, 66, 88, 109, 110].map((v) => shown('octave', v)), ["32'", "16'", "16'", "8'", "4'", "2'", "2'", "1'"]);
});
test('translator: sounds and kits of other units', () => {
  const c = { model: 1, kind: 'patch', osc: [{ on: true, wave: 'saw', level: 1 }], filter: { cutoff: 0.5, envDepth: 0.4, env: { attack: 0.1, decay: 0.5, sustain: 0.2 } }, amp: { env: { attack: 0, decay: 0.25, sustain: 1 } }, lfo: [{ rate: 0.5 }] };
  const [o] = keys.objects, b = o.toCommon(o.fromCommon(c, o.init()).data); assert.ok(Math.abs(b.filter.cutoff - 0.5) < 0.01); assert.ok(Math.abs(b.amp.env.decay - 0.25) < 0.01); assert.equal(kick.objects[0].toCommon(kick.objects[0].init()).osc[0].wave, 'sine');
  const [k] = beats.objects, { data, report } = k.fromCommon({ model: 1, kind: 'rhythm', notes: [{ note: 36, level: 0.5 }, { note: 56, label: 'Cowbell', level: 1 }] }, k.init()); assert.ok(Math.abs(k.toCommon(data).notes[0].level - 0.5) < 0.01); assert.deepEqual(report.dropped, ['Cowbell (no such drum)']);
});
test('the midi.guide project is thanked where its list was used', () => { for (const def of [keys, bass, beats]) assert.match(def.credits.text, /midi\.guide/); assert.equal(kick.credits, undefined); });
