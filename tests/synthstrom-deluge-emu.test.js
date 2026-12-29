// The Deluge editor against the unit's own program (community firmware c1.3.0), run from its image in an emulator (tools/synthstrom/unit.py): the
// panel, the MIDI input and the SD card. It stands in for a hardware check. DELUGE_ALL=1 adds the long runs (random kit, every controller).
// Skipped when the firmware, the tools or Python with Unicorn is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { _test as T } from '../js/devices/defs/synthstrom-deluge.js';
import * as D from '../js/devices/defs/synthstrom-deluge-data.js';
import * as F from '../js/devices/defs/synthstrom-deluge-files.js';
import * as C from '../js/devices/defs/synthstrom-deluge-card.js';
import * as P from '../js/devices/defs/synthstrom-deluge-params.js';
import * as Q from '../js/devices/defs/synthstrom-deluge-seq.js';
import * as S from '../js/devices/defs/synthstrom-deluge-song.js';
import { wavBytes } from '../js/core/sample/file.js';

const ZIP = 'Z:/firmwares/Synthstrom/Deluge/DelugeFirmware_v1.3.0.zip', TOOL = 'tools/synthstrom/unit.py';
const skip = existsSync(ZIP) && existsSync(TOOL) && spawnSync('python', ['-c', 'import unicorn']).status === 0 ? false : 'firmware or tools not present', long = skip || (process.env.DELUGE_ALL ? false : 'a long run: DELUGE_ALL=1');
const b64 = (b) => Buffer.from(b).toString('base64'), hex = (b) => Buffer.from(b).toString('hex'), from64 = (t) => Uint8Array.from(Buffer.from(t, 'base64'));
const wav = wavBytes({ channels: [Float32Array.from({ length: 40000 }, (_, i) => Math.sin(i / 20) / 2)], rate: 44100, bits: 16 });
/** A running unit with these files on its card: await unit(op, ...). */
async function start(files) {
  const p = spawn('python', ['-I', TOOL, '--lines'], { stdio: ['pipe', 'pipe', 'inherit'] }), wait = [];
  createInterface({ input: p.stdout }).on('line', (l) => wait.shift().ok(JSON.parse(l))); p.on('exit', (code) => { for (const w of wait.splice(0)) w.fail(new Error(`the emulator ended with ${code}`)); });
  p.stdin.write(`${JSON.stringify({ files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, b64(v)])) })}\n`);
  const unit = (...s) => new Promise((ok, fail) => { wait.push({ ok, fail }); p.stdin.write(`${JSON.stringify(s)}\n`); });
  unit.end = () => new Promise((r) => { p.on('exit', r); p.stdin.end(); }); await unit('run', 2500); return unit;
}
const cardOf = (unit) => C.unitCard(async (b, match) => { const r = Uint8Array.from(Buffer.from(await unit('reply', hex(b)), 'hex')); assert.ok(match(r), `answer to ${hex(b).slice(0, 60)}: ${hex(r).slice(0, 60)}`); return r; });
const FOLLOW = new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>\n<defaults>\n\t<cc_mappings>\n${D.FOLLOW.map(([k, cc]) => `\t\t<${k}>${cc}</${k}>\n`).join('')}\t</cc_mappings>\n\t<settings>\n\t\t<channels>\n\t\t\t<a>\n\t\t\t\t<channel>1</channel>\n\t\t\t</a>\n\t\t</channels>\n\t</settings>\n</defaults>\n`);
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const TABLES = [D.SOUND, D.DRUM, D.DRUM, D.KIT, D.SONG];
/** Random values for every setting of a block; `fix` stays. */
function shuffle(d, b, fix = {}) {
  for (const s of TABLES[F.blockKind(d, b)]) {
    const m = /^(-?\d+)\.\.(-?\d+)$/.exec(s.view), v = D.VIEW[s.view];
    F.put(d, b, s.key, s.key in fix ? fix[s.key] : s.kind === 'e' ? rnd(s.list.length) : m ? Number(m[1]) + rnd(Number(m[2]) - Number(m[1]) + 1) : D.OPTIONS[s.view] ? D.OPTIONS[s.view][rnd(D.OPTIONS[s.view].length)][0] : v?.max !== undefined ? v.to(v.min + rnd(v.max - v.min + 1)) : s.view === 'note' ? rnd(128) : rnd(4));
  }
}
const differ = (a, z, b, c = b) => TABLES[F.blockKind(a, b)].filter((s) => F.get(a, b, s.key) !== F.get(z, c, s.key)).map((s) => s.key);
const src = (n) => D.SOURCES.findIndex(([x]) => x === n), dst = (n) => D.PATCHED.findIndex(([x]) => x === n);

/** Tracks for MIDI and CV with a clip each, then: audio clips, the arranger with every kind of place, and a random lane for every `step`th setting. */
function dress(song, step) {
  const clip = (at) => `<instrumentClip clipName="M" inKeyMode="1" ${at} isPlaying="0" length="192" section="2"><noteRows><noteRow y="60" noteDataWithSplitProb="0x0000000000000030644014000000" /></noteRows></instrumentClip>`, track = (n, c) => `<${n} channel="${c}" defaultVelocity="64" isArmedForRecording="0" activeModFunction="0" colour="0" />`;
  let d = F.read(new TextEncoder().encode(F.text(song).replace('</instruments>', `${track('midi', 3)}${track('cvChannel', 1)}</instruments>`).replace('</sessionClips>', `${clip('midiChannel="3"')}${clip('cvChannel="1"')}</sessionClips>`)), 'S');
  d = S.newAudio(d, { file: 'SAMPLES/A.WAV', length: 384, frames: 40000 }); d = S.newAudio(d, { file: 'SAMPLES/A.WAV', length: 192, track: S.audioTracks(d)[0], frames: 40000 }); const audio = Q.clips(d).findLastIndex((c) => c.kind === 'audio') - 1;
  d = S.setAudio(d, audio, { startSamplePos: 1000, endSamplePos: 30000, reversed: 1, pitchSpeedIndependent: 0, transpose: -7, cents: 33, attack: 123456789, linearInterpolation: 1, priority: 2, clipName: 'Voc' }); d = S.setTrackValue(S.setTrackValue(d, audio, 'mode', 'Looper/FX'), audio, 'inputChannel', 'stereo');
  for (const e of S.EFFECTS) { const m = /^(\d+)\.\.(\d+)$/.exec(e.view), list = e.kind === 'e' ? e.list.map((_, i) => i) : D.OPTIONS[e.view]?.map(([v]) => v).filter((v) => e.view !== 'sync' || v < 9); if (list) d = S.setEffect(d, audio, e, list[rnd(list.length)]); else if (m) d = S.setEffect(d, audio, e, Number(m[1]) + rnd(Number(m[2]) - Number(m[1]) + 1)); }
  const lanes = (all) => Q.clips(d).flatMap((_c, i) => S.hosts(d, i).flatMap((h) => S.lanes(d, i, h.key).filter(all).map((l) => [i, h.key, l.id]))); let n = 0;
  for (const [i, host, id] of [...lanes(() => true), ...S.lanes(d, 'song').map((l) => ['song', '', l.id])]) if (n++ % step === 0) { const end = i === 'song' ? 2000 : S.laneLength(d, i, host), cable = id.startsWith('cable:'), v = () => (id === 'tempo' ? 6000 + rnd(12000) : (rnd(65536) - 32768) * (cable ? 32768 : 65536) + rnd(65536)); d = S.setLane(d, i, host, id, { now: v(), points: S.tidy([1, 2, 3].map(() => ({ at: rnd(end), value: v(), ramp: !!rnd(2) })), end) }); }
  // (whole tracks: two places of a clip, one of its own that goes on behind it, an empty one, one moved)
  for (const { index: t, places } of S.tracks(d)) { for (let i = places.length; i--;) d = S.removePlace(d, t, i); const [c] = S.clipsOf(d, t); d = S.addPlace(d, t, c, 96 * t, 500); d = S.addPlace(d, t, c, 4000); if (t % 2) { d = S.uniquePlace(d, t, 0); d = S.repeatPlace(d, t, 0); } else d = S.addPlace(d, t, null, 2000, 48); d = S.setPlace(d, t, 1, { at: 3000, len: 77 }); }
  d = S.doubleClip(d, 0); d = S.setTrack(S.setTrack(d, 1, 'isMutedInArrangement', true), 2, 'isSoloingInArrangement', true); return S.setSong(S.setRepeats(S.setRepeats(d, 0, 3), 2, -2), 'arrangementAutoScrollOn', 1);
}
/** What the unit's file says of all this, against ours. */
function sameSong(a, z) {
  assert.deepEqual(S.tracks(z), S.tracks(a)); assert.deepEqual(Q.clips(z), Q.clips(a)); assert.deepEqual(S.sections(z), S.sections(a)); assert.equal(S.songValue(z, 'arrangementAutoScrollOn'), S.songValue(a, 'arrangementAutoScrollOn')); let n = 0;
  for (const [i, c] of [...Q.clips(a).entries(), ['song', { kind: 'song' }]]) {
    for (const h of S.hosts(a, i)) for (const l of S.lanes(a, i, h.key)) if (l.points) { n++; assert.deepEqual(S.lane(z, i, h.key, l.id), S.lane(a, i, h.key, l.id), `${i} ${h.key} ${l.id}`); }
    if (c.kind !== 'audio') continue; assert.equal(S.audioFile(z, i), S.audioFile(a, i)); for (const [k, , , def] of S.AUDIO_FIELDS) assert.equal(S.audioValue(z, i, k, def), S.audioValue(a, i, k, def), `${i} ${k}`);
    for (const e of S.EFFECTS) assert.equal(S.effect(z, i, e), S.effect(a, i, e), e.key); for (const k of ['name', 'mode', 'inputChannel']) assert.equal(S.trackValue(z, i, k), S.trackValue(a, i, k));
  }
  return n;
}
/** Load the first song of the card and save it under the next name. */
async function throughUnit(unit) {
  await unit('press', 'load'); await unit('run', 500); await unit('press', 'load'); await unit('run', 5000); await unit('press', 'save'); await unit('run', 600); await unit('press', 'save'); await unit('run', 1500); await unit('press', 'save'); await unit('run', 4000);
  const saved = await unit('file', 'SONGS/T 2.XML'); assert.ok(saved, 'the unit loaded the song and saved it under the next name'); return F.read(from64(saved), 'S');
}

test('files over SysEx, a song edited here (notes, automation, arranger, audio clips) loaded and saved by the unit, wrong headers ignored', { skip, timeout: 110000 }, async () => {
  const files = T.demoFiles(); let song = F.read(files['SONGS/Demo Song.XML'], 'S'); const N = (tick, note, vel, gate, m = {}) => ({ part: 'x', tick, note, vel, gate, lift: 64, prob: 20, iter: 0, fill: 0, ...m });
  let p = Q.toPattern(song, 0); p.events = [N(0, 36, 100, 6), N(24, 36, 1, 3, { prob: 5, iter: 0x0401 }), N(24, 38, 127, 48, { fill: 2, lift: 9 }), N(90, 39, 77, 6, { prob: 135, iter: 1 })]; song = Q.fromPattern(song, 0, p);
  p = Q.toPattern(song, 1); p.length = 576; p.events = [N(0, 0, 90, 24), N(0, 64, 91, 24, { iter: 0x0520 }), N(24, 60, 92, 96, { fill: 1 }), N(300, 30, 50, 12, { iter: 2 }), N(47, 127, 50, 1)]; song = Q.fromPattern(song, 1, p);
  Q.setTempo(song, 97.3); F.put(song, 0, 'swing', 7); F.put(song, 0, 'scale', 0x5ad); F.put(song, 0, 'lpffreq', D.VIEW.u.to(17)); song = Q.setClip(Q.doubleClip(song, 1), 2, 'section', 5); song = S.setAudio(song, 3, { endSamplePos: 39000 }); song = dress(song, 9); const tempo = Q.tempoOf(song);
  const name = 'SYNTHS/a rather long name of a synth for the list of files.XML', small = Uint8Array.from({ length: 700 }, (_, i) => (i * 37) & 255), unit = await start({ [name]: files['SYNTHS/Demo Lead.XML'].subarray(0, 1100), 'KITS/K.XML': small, 'SONGS/T.XML': F.bytes(song), 'SAMPLES/A.WAV': wav, 'SAMPLES/LOOPS/Texture.WAV': wav });
  try {
    const card = await C.index(cardOf(unit)); assert.deepEqual(card.list, { synth: [name], kit: ['KITS/K.XML'], song: ['SONGS/T.XML'] });
    assert.deepEqual(await card.read(name), files['SYNTHS/Demo Lead.XML'].slice(0, 1100)); await C.save(card, 'kit', 'KITS/MINE', 'B', small.map((x) => x ^ 255)); assert.deepEqual(from64(await unit('file', 'KITS/MINE/B.XML')), small.map((x) => x ^ 255));
    for (const h of ['f000217b0204017b7df7', 'f000217a01040a7b7df7', 'f0002074010401f7']) assert.equal(await unit('reply', h, 200), '');
    const back = await throughUnit(unit); assert.ok(sameSong(song, back) > 25); for (const i of [0, 1, 2]) assert.deepEqual(Q.toPattern(back, i).events, Q.toPattern(song, i).events);
    assert.deepEqual(differ(song, back, 0).filter((k) => !['tickpart', 'rvroom', 'rvsync'].includes(k)), []); assert.ok(Math.abs(Q.tempoOf(back) - tempo) < 0.001);
  } finally { await unit.end(); }
});

test('every controller of the Live page moves its setting; a synth comes back the same', { skip: long, timeout: 110000 }, async () => {
  const KEYS = { portamento: 'porta', volumePostFX: 'volume', oscAPitch: 'osc1pitch', oscBPitch: 'osc2pitch', modulator1Pitch: 'mod1pitch', modulator2Pitch: 'mod2pitch', modFXFeedback: 'modfxfb', stutterRate: 'stutter', oscAVolume: 'osc1level', oscBVolume: 'osc2level', oscAPhaseWidth: 'osc1pw', oscBPhaseWidth: 'osc2pw', carrier1Feedback: 'osc1fb', carrier2Feedback: 'osc2fb', oscAWavetablePosition: 'osc1index', oscBWavetablePosition: 'osc2index', compressorThreshold: 'compthresh', noiseVolume: 'noise', sequenceLength: 'seqlen', delayFeedback: 'delayfb', modulator1Volume: 'mod1amount', modulator2Volume: 'mod2amount', modulator1Feedback: 'mod1fb', modulator2Feedback: 'mod2fb', compressorShape: 'sideshape', bitcrushAmount: 'bitcrush', sampleRateReduction: 'srr', lpfFrequency: 'lpffreq', lpfResonance: 'lpfres', hpfFrequency: 'hpffreq', hpfResonance: 'hpfres', reverbAmount: 'reverb' };
  const d = F.newSynth('T'), unit = await start({ 'SETTINGS/MIDIFollow.XML': FOLLOW, 'SYNTHS/T.XML': F.bytes(d) });
  try {
    await unit('press', 'synth'); await unit('run', 500); const plain = F.read(from64(await unit('saveas', 'synth', 'SYNTHS/T.XML')), 'T'); assert.deepEqual(differ(d, plain, 0), []);
    const value = (i) => (i * 37 + 11) % 128; for (const [i, [, cc]] of D.FOLLOW.entries()) await unit('send', hex([0xb0, cc, value(i)]), 30);
    const got = F.read(from64(await unit('saveas', 'synth', 'SYNTHS/T.XML')), 'T');
    for (const [i, [k]] of D.FOLLOW.entries()) {
      if (k === 'sidechainCompressorVolume') continue; // (kits and songs only: the test below)
      const key = KEYS[k] ?? (F.has(got, 0, k) ? k : k.toLowerCase()), v = value(i) - 64; assert.ok(F.has(got, 0, key), k);
      assert.equal(F.get(got, 0, key), /PhaseWidth|Threshold/.test(k) ? (v < 63 ? (v + 64) << 24 : 0x7fffffff) : v < 63 ? v << 25 : 0x7fffffff, k);
    }
  } finally { await unit.end(); }
});

test('automation of every setting: clips, kit rows, notes, audio clips and the song', { skip: long, timeout: 110000 }, async () => {
  const song = dress(S.setAudio(F.read(T.demoFiles()['SONGS/Demo Song.XML'], 'S'), 2, { endSamplePos: 39000 }), 1), unit = await start({ 'SONGS/T.XML': F.bytes(song), 'SAMPLES/A.WAV': wav, 'SAMPLES/LOOPS/Texture.WAV': wav });
  try { assert.ok(sameSong(song, await throughUnit(unit)) > 400); } finally { await unit.end(); }
});

test('controllers of a whole kit, with sidechain ducking', { skip: long, timeout: 110000 }, async () => {
  const d = F.newKit('T', ['A', 'B']), unit = await start({ 'SETTINGS/MIDIFollow.XML': FOLLOW, 'KITS/T.XML': F.bytes(d) });
  try {
    await unit('press', 'kit'); await unit('run', 800); await unit('press', 'affect'); await unit('run', 300);
    const KEYS = { sidechainCompressorVolume: 'sidevol', volumePostFX: 'volume', pan: 'pan', lpfFrequency: 'lpffreq', reverbAmount: 'reverb', delayFeedback: 'delayfb', modFXDepth: 'modfxdepth' }, value = (i) => (i * 37 + 11) % 127;
    for (const [i, k] of Object.keys(KEYS).entries()) await unit('send', hex([0xb0, D.FOLLOW.find(([n]) => n === k)[1], value(i)]), 30);
    const got = F.read(from64(await unit('saveas', 'kit', 'KITS/T.XML')), 'T'); for (const [i, k] of Object.keys(KEYS).entries()) assert.equal(F.get(got, 0, KEYS[k]), (value(i) - 64) << 25, k);
  } finally { await unit.end(); }
});

test('a random kit of every kind of row comes back the same', { skip: long, timeout: 110000 }, async () => {
  const osc = P.oscNo;
  let kit = F.newKit('T', ['A', 'B', 'C', 'D', 'E']); kit = F.editRows(kit, (l) => [...l, F.newRow('midi', 'MID'), F.newRow('gate', 'GAT')]);
  const fixes = [{ mode: 0, osc1type: osc('saw'), osc2type: osc('analogSquare') }, { mode: 0, osc1type: osc('sample'), osc2type: osc('sample') }, { mode: 1, osc1type: 0, osc2type: 0 }, { mode: 2, osc1type: osc('triangle'), osc2type: osc('sine') }, { mode: 0, osc1type: osc('dx7'), osc2type: osc('inStereo') }, {}, {}];
  shuffle(kit, 0); fixes.forEach((f, i) => shuffle(kit, i + 1, f)); for (const [b, o] of [[1, 1], [1, 2], [3, 1], [4, 1], [5, 1]]) kit = F.editRanges(kit, b, o, () => []);
  const file = { trans: 0, cents: 0, start: 0, end: 30000, loopStart: 0, loopEnd: 0, file: 'SAMPLES/A.WAV' }; kit = F.editRanges(kit, 2, 1, () => [{ ...file, top: 255, end: 39000 }]); kit = F.editRanges(kit, 2, 2, () => [{ ...file, top: 40, start: 10, end: 20000, loopStart: 100, loopEnd: 9000 }, { ...file, top: 255 }]); F.put(kit, 2, 'osc2trans', 0); F.put(kit, 2, 'osc2cents', 0);
  [['velocity', 'volume', F.NONE, 1, 900], ['lfo1', 'lpfFrequency', F.NONE, 0, -1234], ['aftertouch', 'lpfFrequency', src('lfo1'), 1, 777], ['lfo2', 'pan', F.NONE, 0, 5000]].forEach(([s, t, of, unipolar, a], i) => F.putCable(kit, 1, i, { source: src(s), target: dst(t), of, unipolar, amount: D.amountTo(a) }));
  F.putKnob(kit, 1, 4, { target: dst('lpfFrequency'), from: src('lfo1'), second: src('aftertouch') }); F.putLearned(kit, 1, 0, { channel: 4, cc: 21, relative: 1, target: dst('pan') }); const voice = F.dx(kit, 5); for (let i = 0; i < 144; i++) voice[i] = rnd(3);
  for (let b = 1; b <= 7; b++) for (const s of TABLES[F.blockKind(kit, b)]) if (s.view === 'sync' && F.get(kit, b, s.key) === 9) F.put(kit, b, s.key, 8); // (the unit's starting song ends at 8)
  for (const s of D.KIT) if (s.view === 'sync' && F.get(kit, 0, s.key) === 9) F.put(kit, 0, s.key, 8);
  const unit = await start({ 'KITS/T.XML': F.bytes(kit), 'SAMPLES/A.WAV': wav });
  try {
    await unit('press', 'kit'); await unit('run', 800); const saved = await unit('saveas', 'kit', 'KITS/T.XML'); assert.ok(saved); const back = F.read(from64(saved), 'T'), rows = Array.from({ length: F.rows(back) }, (_, i) => F.rowName(back, i + 1)); assert.equal(rows.length, 7);
    const params = new Map(T.kitParams.map((p) => [p.key, p]));
    for (let b = 1; b <= 7; b++) {
      const c = 1 + rows.indexOf(F.rowName(kit, b)); F.showRow(kit, b); assert.deepEqual(differ(kit, back, b, c).filter((k) => params.has(k) && !params.get(k).dynamic(kit)?.hidden), [], F.rowName(kit, b)); if (F.blockKind(kit, b)) continue;
      const cables = (d, x) => Array.from({ length: 8 }, (_, i) => JSON.stringify(F.cableAt(d, x, i))).filter((t) => t !== 'null').sort(); assert.deepEqual(cables(back, c), cables(kit, b)); for (let i = 0; i < 16; i++) assert.deepEqual(F.knobAt(back, c, i), F.knobAt(kit, b, i)); assert.deepEqual(F.learnedAt(back, c, 0)?.cc, F.learnedAt(kit, b, 0)?.cc);
      for (const o of [1, 2]) for (let r = 0; r < F.ranges(kit, b, o); r++) if (F.get(kit, b, `osc${o}type`) === P.SAMPLE && F.get(kit, b, 'mode') !== P.FM) for (const k of F.RANGE_KEYS) assert.equal(F.rangeGet(back, c, o, r, k), F.rangeGet(kit, b, o, r, k), `${o} ${r} ${k}`);
    }
    assert.deepEqual([...F.dx(back, 1 + rows.indexOf('E'))].slice(0, 145), [...F.dx(kit, 5)].slice(0, 145)); assert.deepEqual(differ(kit, back, 0), []);
  } finally { await unit.end(); }
});
