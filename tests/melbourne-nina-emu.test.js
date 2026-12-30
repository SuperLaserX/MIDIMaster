// The Nina editor against the panel program of the unit itself (nina_ui, 3.3.0) in our emulator (tools/nina/nina_ui.py): the texts of the display, lists,
// controllers, Program Change, and the files that the editor writes, loaded and played. Made-up presets and patterns only. Skips without the unpacked
// system (re/nina, not in the repository) or the emulator. The first run starts the program twice: some minutes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def from '../js/devices/defs/melbourne-instruments-nina.js';
import * as D from '../js/devices/defs/melbourne-nina-data.js';
import * as X from '../js/devices/defs/melbourne-nina-protocol.js';
import * as S from '../js/devices/defs/melbourne-nina-sound.js';
import * as P from '../js/devices/defs/melbourne-nina-pattern.js';
import * as L from '../js/devices/defs/melbourne-nina-layers.js';

const DIR = fileURLToPath(process.env.MM_NINA ? new URL(process.env.MM_NINA) : new URL('../re/nina/', import.meta.url)), PY = process.env.MM_NINA_TOOL ?? fileURLToPath(new URL('../tools/nina/nina_ui.py', import.meta.url));
const there = ['fs/usr/bin/nina_ui', 'params.json', 'vt.json', 'lib'].every((f) => existsSync(`${DIR}/${f}`)) && existsSync(PY) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: there ? false : 'no unpacked system or emulator', timeout: 900000 }, utf = (b) => new TextDecoder().decode(b), f32 = Math.fround;
const ask = (mode, list) => new Promise((ok, no) => {
  const p = spawn('python', ['-I', PY, DIR], { stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', err = ''; p.stdout.on('data', (b) => { out += b; }); p.stderr.on('data', (b) => { err += b; });
  p.on('close', (c) => { if (c) no(new Error(err.slice(-1500))); else ok(JSON.parse(out).slice(1)); }); p.stdin.end(JSON.stringify([['mode', mode], ...list]));
});
const PATCH = (n) => `/udata/nina/presets/patches/001_BANK1/00${n}_P${n}.json`, PATTERN = '/udata/nina/presets/patterns/001_BANK1/001_P1.json', near = (a, b, d = 0.004) => Math.abs(a - b) <= d;

test('texts, lists, controllers, presets, the 16 steps, a layer setup', opt, async () => {
  const rows = [...D.STATE_ROWS, ...D.COMMON_ROWS, ...L.LAYER_ROWS, ...L.ZONE_ROWS, ...P.TRACK_ROWS, ...P.PATTERN_ROWS, ...D.SOURCES.flatMap(([s]) => [{ p: `~Mod_${s}:Morph`, shows: [-100, 100, ''] }, ...D.TARGETS.map(([t]) => ({ p: D.matrixPath(s, t), shows: [-100, 100, ''] }))])];
  const values = (r) => { const n = r.list?.length ?? r.count?.[1]; return r.bpm ? [10, 97.4, 120, 240] : r.sw ? [0, 0.5, 1] : n > 64 ? [0, 0.004, 0.31, 0.5, 0.77, 1] : n ? [...Array.from({ length: n }, (_, i) => f32(i / n)), ...Array.from({ length: n }, (_, i) => f32((i + 0.3) / n)), ...Array.from({ length: n }, (_, i) => f32((i + 0.7) / n)), 1] : [0, 0.0051, 0.1, 0.333, 0.5, 0.506, 0.62, 0.995, 1]; };
  const own = X.initPatch('OWN'); X.setValue(own, X.STATE_A, '~VCF_Cutoff', f32(0.3)); X.setValue(own, X.COMMON, '~VCF_Overdrive', 1); X.setWave(own, X.STATE_A, 'Inceptor'); X.setValue(own, X.STATE_A, '~Mod_LFO_1:Filter_Cutoff', f32(0.75));
  const seq = X.initPatch('SEQ'), steps = P.seqTexts(Array.from({ length: 16 }, (_, i) => X.seqStep(seq, i)), 6, [{ tick: 0, note: 60, gate: 12 }, { tick: 0, note: 64, gate: 12 }, { tick: 24, note: 62, gate: 36 }, { tick: 96, note: 65, gate: 12 }]).texts; steps.forEach((t, i) => X.setSeqStep(seq, i, t)); X.setValue(seq, X.COMMON, '/seq/num_steps', f32(5 / 16)); X.setValue(seq, X.COMMON, '/cmn/tempo_bpm', 120);
  const lay = L.initLayers(); Object.assign(L.layerOf(lay, 0), { bank_num: 2, patch_num: 5 }); Object.assign(L.layerOf(lay, 2), { bank_num: 5, patch_num: 127 });
  const cc = D.CONTROLLERS.filter((c) => c[3]), put = (n, d) => ['put', PATCH(n), utf(X.writePatch(d))];
  const q = [...rows.map((r) => ['texts', D.full(r.p), values(r)]), ...cc.map(([c]) => ['cc', c, 40, 0]), ['run', 1], ...cc.map(([, , , p]) => ['get', D.full(p)]),
    put(1, own), ['pc', 0, 0], ['get', D.full('~VCF_Cutoff')], ['get', D.full('~VCF_Overdrive')], ['get', D.full('~Mod_LFO_1:Filter_Cutoff')], ['get', D.full('~WT_Select')], ['pc', 126, 0], ['cc', 32, 3, 0], ['pc', 1, 0], ['cc', 0, 4, 0], ['pc', 2, 0],
    ['cc', 0, 0, 0], put(3, seq), ['pc', 2, 0], ['set', '/seq/run', 1], ['note', 62, 100], ['run', 3.3], ['note', 62, 0], ['put', '/udata/nina/presets/layers/000_ONE_LAYER.json', utf(L.writeLayers(lay))], ['layers']];
  const a = await ask(0, q), wrong = []; let i = 0;
  for (const r of rows) {
    const got = a[i++];
    values(r).forEach((v, k) => {
      const [text, tag] = got[k]; let mine, theirs = text;
      if (r.sw) mine = ['Off', 'On'][v === 1 ? 1 : 0]; else if (r.bpm) { mine = String(Math.floor(v)); if (tag !== 'BPM') wrong.push(r.p); } else if (r.count) mine = String(r.count[0] + S.placeOf(v, r.count[1]));
      else if (r.list) { mine = S.textOf(r, v); if (/^\d+, |semitones$/.test(mine)) mine = mine.split(/,? /)[0]; else if (/'$/.test(mine)) theirs = tag; else if (/^On: /.test(mine)) theirs = theirs.replace(':', ': '); if (/^(ON|OFF)$/.test(theirs)) theirs = theirs === 'ON' ? 'On' : 'Off'; if (mine === 'Omni') theirs = tag; } else mine = String(S.unitNumber(v, r.shows));
      if (mine !== theirs) wrong.push(`${r.p} ${v}: ${mine}, the unit ${text} ${tag}`);
    });
  }
  assert.deepEqual(wrong, []);
  i += cc.length + 1; for (const [c, , , p] of cc) { assert.ok(near(a[i++], 40 / 127, 1e-6), `CC ${c} ${p}`); }
  const at = (n) => a[i + n], loaded = (t) => [...t.matchAll(/Loaded Layer (\d) patch: \S*\/(\d+)_\w+\/(\d+)_/g)].map((m) => m.slice(1).map(Number)).sort((x, y) => x[0] - y[0]);
  assert.deepEqual(loaded(at(1))[0], [1, 1, 1]); assert.ok(near(at(2), 0.3, 1e-6)); assert.equal(at(3), 1); assert.equal(at(4), 0.75); assert.ok(near(at(5), 1 / 3, 1e-6), 'the wavetable goes by its name'); assert.deepEqual(loaded(at(6))[0], [1, 1, 127]); assert.deepEqual(loaded(at(8))[0], [1, 1, 2], 'controller 32 does nothing'); assert.deepEqual(loaded(at(10))[0], [1, 5, 3], 'bank by controller 0');
  assert.deepEqual(loaded(at(13))[0], [1, 1, 3]); const k = at(16).filter((x) => x[2] === 0), t0 = k[0][0]; // a step is a quarter at 120 BPM; the key is two above the first note of the steps
  const want = [[0, 1, 62], [0, 1, 66], [0.25, 0, 62], [0.25, 0, 66], [0.5, 1, 64], [1.25, 0, 64], [2, 1, 67], [2.25, 0, 67]]; assert.deepEqual(k.slice(0, want.length).map((x) => [x[1], x[3], x[1] && x[4]]), want.map((x) => [x[1], x[2], x[1] && 127])); want.forEach((w, n) => { if (n && w[0] > 0.3) assert.ok(near(k[n][0] - k[4][0], w[0] - 0.5, 0.02), `${k[n]} ${w}`); }); assert.ok(t0 < 0.6);
  const l = at(19); assert.doesNotMatch(l, /invalid|could not/); assert.deepEqual(loaded(l), [[1, 2, 5], [2, 1, 2], [3, 5, 127], [4, 1, 4]]); assert.ok(def.pages.length);
});

test('a pattern of the editor plays as it is drawn', opt, async () => {
  const j = P.initPattern(), note = (step, n, more = {}) => ({ part: 'x', tick: step * P.STEP, note: n, vel: 100, gate: P.GATE, ...more }), track = (t, n, events) => P.putEvents(j, t, { length: n * P.STEP, events }), bpm = (t, v) => { const d = P.presetOf(j, t); X.setValue(d, X.COMMON, '/cmn/tempo_bpm', v); P.setPreset(j, t, d); };
  [120, 90, 140, 200].forEach((v, t) => bpm(t, v)); const tick = 60 / 120 / P.PPQ, four = [0, 1, 2, 3].map((i) => note(i, 40 + i));
  track(0, 16, [note(0, 60), note(1, 61, { vel: 20, gate: 24 }), note(1, 65, { vel: 20, gate: 24 }), note(1, 54, { vel: 20, gate: 24 }), note(3, 63, { vel: 127, late: 512 }), note(4, 64, { late: -512 }), note(6, 66, { gate: 40 }), note(9, 69, { tie: 1 }), note(12, 70)]);
  track(1, 4, four); P.setLayer(j, 1, '/drm/track_play_mode', 1 / 4); track(2, 4, four); P.setLayer(j, 2, '/drm/track_play_mode', 2 / 4); P.setLayer(j, 2, '/drm/track_clk_divider', 0); track(3, 1, [note(0, 80, { chance: 5 })]); P.setLayer(j, 3, '/drm/track_clk_divider', f32(2 / 5));
  const [, log, tempo, , keys] = await ask(1, [['put', PATTERN, utf(P.writePattern(j))], ['pattern', 1, 1], ['get', '/cmn/tempo_bpm'], ['start'], ['run', 1.95]]);
  assert.match(log, /Loaded pattern/); assert.equal(tempo, 120, 'the tempo is that of track 1'); const start = keys[0][0], of = (t, on) => keys.filter((k) => k[1] === on && k[2] === t).map((k) => [Math.round((k[0] - start) / tick), k[3], Math.round(k[4])]);
  const close = (a, b, what) => { assert.equal(a.length, b.length, `${what}: ${JSON.stringify(a)}`); a.forEach((x, i) => { assert.ok(Math.abs(x[0] - b[i][0]) <= 1, `${what}: ${x} / ${b[i]}`); assert.deepEqual(x.slice(1, b[i].length), b[i].slice(1), what); }); }, by = (l) => l.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  close(by(of(0, 1)), by([[0, 60, 100], [24, 54, 20], [24, 61, 20], [24, 65, 20], [78, 63, 127], [90, 64, 100], [144, 66, 100], [216, 69, 100], [288, 70, 100]]), 'track 1');
  close(by(of(0, 0)), by([[12, 60], [48, 54], [48, 61], [48, 65], [90, 63], [102, 64], [184, 66], [300, 70]]), 'track 1 off'); // the tied note has no note off
  close(of(1, 1).slice(0, 6), [[24, 43], [48, 42], [72, 41], [96, 40], [120, 43], [144, 42]], 'backward: it starts a step later'); assert.deepEqual(of(2, 1).slice(0, 10).map((x) => x[1]), [40, 41, 42, 43, 43, 42, 41, 40, 40, 41], 'ping pong'); assert.ok(of(2, 1).slice(0, 10).every((x, i) => Math.abs(x[0] - 12 * i) <= 1), 'twice as fast'); close(of(3, 1), [[0, 80], [96, 80], [192, 80], [288, 80]], 'half as fast, 1 of 2');
});
