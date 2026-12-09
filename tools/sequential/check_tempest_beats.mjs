// Checks the Tempest beat and project codec (js/devices/defs/dsi-tempest-beat.js) against its own Main OS 1.5.0.2, run
// in unicorn by tools/sequential/tempest_emu.py. The beat's and project's places in the PIC32's memory are the OS's
// own (its getter 0x9D0003C0 and setter 0x9D000920 for beats, 0x9D048844 / 0x9D048960 for projects, the event getters
// 0x9D04BC00 and the sound store 0x9D031F44), written down here independently of the codec's word tables:
//   beats, export: random beats (every setting anywhere in its range, random events and sounds) are put in the OS's
//     memory and sent by its 5F sender 0x9D041474; the editor reads each message back to the same beat (except where
//     the export changes it: it sends Decay where Peak Hold belongs, and stamps each sound's Format Version 3), and its
//     own message for that beat equals the OS's up to the oddly padded last group;
//   beats, import: the editor's messages for random beats go through the OS's import 0x9D041764 (5F and 5C); the OS
//     ends with the same beat except where its import changes it on purpose (Amount below 63 raised to 63; the sounds'
//     import fixes, as check_tempest.mjs);
//   the tempo: every BPM x 10 from 300 to 2500 through the import and back out through the export;
//   projects: random projects with play lists and 16 beats through the OS's 5E sender 0x9D042AA8 (read back by the
//     editor), and the editor's project messages through the OS's import 0x9D042F74 + 0x9D041764 (loaded whole); the
//     OS's own export through its own import, to show the play lists it shifts.
//
//   node tools/sequential/check_tempest_beats.mjs [count]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as B from '../../js/devices/defs/dsi-tempest-beat.js';
import * as S from '../../js/devices/defs/dsi-tempest-sound.js';
import { SOUND } from '../../js/devices/defs/dsi-tempest-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = path.join(ROOT, 're/sequential/tempest/fw/Tempest_OS_1.5.0.2/Tempest_Main_1.5.0.2.syx');
const COUNT = Number(process.argv[2] || 24);

let seed = 0x5eed;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return (((t ^ (t >>> 14)) >>> 0) % (n + 1)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-beats-'));
const run = (mode, data) => {
  fs.writeFileSync(path.join(tmp, 'in.json'), JSON.stringify(data));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/tempest_emu.py'), SYX, mode, path.join(tmp, 'in.json'), path.join(tmp, 'out.json')], { maxBuffer: 1 << 30 });
  return JSON.parse(fs.readFileSync(path.join(tmp, 'out.json'), 'utf8'));
};
const problems = [];
const say = (s) => problems.push(s);

// ------------------------------------------------------------------ the OS's memory places (the getter 0x9D0003C0)
const REC = { swing: 4, quantize: 5, beats: 6, noteValue: 7, seqLen: 8, scale: 0x28, root: 0x29, distortion: 0x2a, compression: 0x2b, beatVolume: 0x2c,
  attack: 0x2d, peakHold: 0x2e, decay: 0x2f, amount: 0x30, envTrigger: 0x31, delayTime: 0x32, delayRepeats: 0x33, beatRoll: 0x34 };
const SPB = [48, 24, 12, 6, 3]; // steps per beat for the Beat Value (0x9D076930 via 0x9D06B848)
const SOUND_MAX = new Map(SOUND.map(([p, , , , , max]) => [p, max]));

/** A random beat in the editor's layout, with every setting the OS keeps as it is (a length that fits 384 steps). */
function randomBeat(k) {
  let d = B.initBeat();
  if (k === 0) return d;
  const r8 = (max) => rnd(max);
  d[0] = 0; d[1] = 0;
  const tempo = 300 + rnd(2200); d[0] = tempo & 0xff; d[1] = tempo >> 8;
  const nv = 2 + rnd(2), bars = 1 + rnd(7);
  const beats = 2 + rnd(Math.max(0, Math.min(64, Math.floor(384 / (SPB[nv] * bars))) - 2));
  const set = (key, v) => { d[B.H[key]] = v; };
  set('swing', r8(12)); set('quantize', r8(7)); set('beats', beats); set('noteValue', nv); set('seqLen', bars - 1); set('scale', r8(35)); set('root', r8(120));
  set('distortion', r8(127)); set('compression', r8(255)); set('beatVolume', r8(127)); set('attack', r8(127)); set('peakHold', r8(127)); set('decay', r8(127));
  set('amount', 63 + r8(191)); set('delayTime', r8(11)); set('delayRepeats', r8(126)); set('beatRoll', r8(6)); set('envTrigger', r8(32));
  for (let i = 0; i < 20; i++) d[B.NAME_AT + i] = 33 + rnd(93);
  for (let i = 0; i < 8; i++) d[B.SHORT_AT + i] = 33 + rnd(93);
  for (let i = 0; i < 32; i++) d[B.ROWS_AT + i] = rnd(31);
  for (let s = 0; s < 8; s++) { const o = B.BFX_AT + 4 * s; d[o] = rnd(3); d[o + 1] = rnd(11); d[o + 2] = rnd(254); d[o + 3] = rnd(10); }
  for (let s = 0; s < 32; s++) {
    const o = B.PAD_AT + B.PAD_SIZE * s;
    d[o + B.P.voice] = rnd(6); d[o + B.P.mute] = rnd(1); d[o + B.P.solo] = rnd(1); d[o + B.P.volume] = rnd(127); d[o + B.P.pan] = rnd(127);
    d[o + B.P.delayOn] = rnd(1); d[o + B.P.delayAmount] = rnd(127); d[o + B.P.choke1] = rnd(32); d[o + B.P.choke2] = rnd(32); d[o + B.P.type] = rnd(30);
    for (let j = 0; j < 4; j++) { const f = o + 10 + 4 * j; d[f] = rnd(3); d[f + 1] = rnd(15); d[f + 2] = rnd(254); d[f + 3] = rnd(57); }
    const snd = S.initSound();
    for (const [p] of SOUND) snd[p] = rnd(SOUND_MAX.get(p));
    for (const p of [14, 20]) { const v = rnd(463); snd[p] = v & 0x7f; snd[p + 1] = v >> 7; }
    for (let i = 0; i < 20; i++) snd[127 + i] = 32 + rnd(94);
    d.set(snd, B.soundAt(s));
  }
  // events: up to 8 a step, one per sound and step, a few chunks' worth now and then
  const n = [0, 5, 60, 399, 400, 401, 850][k % 7] + rnd(3);
  const evs = [], used = new Set();
  while (evs.length < n) {
    const step = rnd(383), sound = rnd(31);
    if (used.has(`${step}:${sound}`) || evs.filter((e) => e.step === step).length >= 8) continue;
    used.add(`${step}:${sound}`);
    evs.push({ step, w: B.eventWords({ sound, tuning: rnd(120), timeShift: rnd(15), duration: 1 + rnd(254), velocity: rnd(127), spare1: rnd(1), fx1: rnd(127), fx2: rnd(127), grid32: rnd(1), reverse: rnd(1), fx3: rnd(127), fx4: rnd(127), spare3: rnd(3) }) });
  }
  return B.withEvents(d, evs);
}

/** The OS's memory for an editor beat (rec 0x294 bytes, mixer 0x180, events by step and lane, sounds). */
function toRam(d) {
  const rec = new Array(0x294).fill(0), mix = new Array(0x180).fill(0);
  const f = Buffer.alloc(4); f.writeFloatLE(B.tempoOf(d) / 10); for (let i = 0; i < 4; i++) rec[i] = f[i];
  for (const [k, at] of Object.entries(REC)) rec[at] = d[B.H[k]];
  for (let i = 0; i < 20; i++) rec[0x38 + i] = d[B.NAME_AT + i];
  for (let i = 0; i < 8; i++) rec[0x4c + i] = d[B.SHORT_AT + i];
  for (let i = 0; i < 32; i++) rec[0x54 + i] = d[B.ROWS_AT + i];
  const fxWord = (o, at) => { rec[at] = (d[o] & 7) | ((d[o + 1] & 15) << 3); rec[at + 1] = d[o + 2]; rec[at + 2] = d[o + 3]; };
  for (let s = 0; s < 8; s++) fxWord(B.BFX_AT + 4 * s, 0x74 + 4 * s);
  for (let s = 0; s < 32; s++) {
    const o = B.PAD_AT + B.PAD_SIZE * s;
    for (let j = 0; j < 4; j++) fxWord(o + 10 + 4 * j, 0x94 + 16 * s + 4 * j);
    mix[4 * s] = (d[o + B.P.mute] & 1) | ((d[o + B.P.solo] & 1) << 1) | ((d[o + B.P.delayOn] & 1) << 2);
    mix[4 * s + 1] = d[o + B.P.volume]; mix[4 * s + 2] = d[o + B.P.pan]; mix[4 * s + 3] = d[o + B.P.delayAmount];
    const r = 0x80 + 8 * s;
    mix[r] = d[o + B.P.voice]; mix[r + 1] = d[o + B.P.choke1]; mix[r + 2] = d[o + B.P.choke2]; mix[r + 3] = d[o + B.P.type]; mix[r + 4] = d[o + B.P.type];
    mix[r + 6] = 0xff; mix[r + 7] = 0xff;
  }
  // the values the OS derives from the time signature and length (its setter 0x9D000920, cases 3-5): 0x0C beats in
  // the beat, 0x10 steps a bar, 0x14 ticks a bar, 0x18 steps, 0x1C ticks, 0x20 steps a beat, 0x24 ticks a beat
  const nv = d[B.H.noteValue], spb = SPB[nv], beats = d[B.H.beats], bars = d[B.H.seqLen] + 1;
  const u32 = (at, v) => { for (let i = 0; i < 4; i++) rec[at + i] = (v >>> (8 * i)) & 0xff; };
  u32(0x0c, beats * bars); u32(0x10, beats * spb); u32(0x14, beats * spb * 8); u32(0x18, beats * spb * bars); u32(0x1c, beats * spb * bars * 8); u32(0x20, spb); u32(0x24, spb * 8);
  const lanes = new Map(), seq = [];
  for (const e of B.eventsOf(d)) { const l = lanes.get(e.step) || 0; lanes.set(e.step, l + 1); seq.push([e.step, l, ...e.w]); }
  const sounds = Array.from({ length: 32 }, (_, s) => Array.from(B.beatSound(d, s)));
  return { rec, mix, seq, sounds };
}
/** The editor's beat as the OS's memory holds it (the inverse of toRam); `ram` from tempest_emu.py. */
function fromRam(ram, base) {
  const d = Uint8Array.from(base.subarray(0, B.EVENTS_AT));
  const t = Math.round(Buffer.from(ram.rec.slice(0, 4)).readFloatLE(0) * 10);
  d[0] = t & 0xff; d[1] = t >> 8;
  for (const [k, at] of Object.entries(REC)) d[B.H[k]] = ram.rec[at];
  for (let i = 0; i < 20; i++) d[B.NAME_AT + i] = ram.rec[0x38 + i];
  for (let i = 0; i < 8; i++) d[B.SHORT_AT + i] = ram.rec[0x4c + i];
  for (let i = 0; i < 32; i++) d[B.ROWS_AT + i] = ram.rec[0x54 + i];
  const fxOf = (o, at) => { d[o] = ram.rec[at] & 7; d[o + 1] = (ram.rec[at] >> 3) & 15; d[o + 2] = ram.rec[at + 1]; d[o + 3] = ram.rec[at + 2]; };
  for (let s = 0; s < 8; s++) fxOf(B.BFX_AT + 4 * s, 0x74 + 4 * s);
  for (let s = 0; s < 32; s++) {
    const o = B.PAD_AT + B.PAD_SIZE * s, m = ram.mix[4 * s], r = 0x80 + 8 * s;
    for (let j = 0; j < 4; j++) fxOf(o + 10 + 4 * j, 0x94 + 16 * s + 4 * j);
    d[o + B.P.mute] = m & 1; d[o + B.P.solo] = (m >> 1) & 1; d[o + B.P.delayOn] = (m >> 2) & 1;
    d[o + B.P.volume] = ram.mix[4 * s + 1]; d[o + B.P.pan] = ram.mix[4 * s + 2]; d[o + B.P.delayAmount] = ram.mix[4 * s + 3];
    d[o + B.P.voice] = ram.mix[r]; d[o + B.P.choke1] = ram.mix[r + 1]; d[o + B.P.choke2] = ram.mix[r + 2]; d[o + B.P.type] = ram.mix[r + 3];
    d.set(Uint8Array.from(ram.sounds[s]), B.soundAt(s));
  }
  return B.withEvents(d, ram.seq.map(([step, , ...w]) => ({ step, w })));
}
const firstDiff = (a, b) => { const n = Math.max(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i; return -1; };
function where(i) {
  if (i < 2) return 'tempo';
  const h = Object.entries(B.H).find(([, at]) => at === i); if (h) return h[0];
  if (i < B.SHORT_AT) return `name ${i - B.NAME_AT}`; if (i < B.ROWS_AT) return `short name ${i - B.SHORT_AT}`; if (i < B.BFX_AT) return `row ${i - B.ROWS_AT}`;
  if (i < B.PAD_AT) return `beat fx ${(i - B.BFX_AT) >> 2}.${(i - B.BFX_AT) & 3}`;
  if (i < B.SOUNDS_AT) { const s = Math.floor((i - B.PAD_AT) / B.PAD_SIZE), f = (i - B.PAD_AT) % B.PAD_SIZE; return `sound ${s} ${f < 10 ? Object.keys(B.P)[f] : `fx ${(f - 10) >> 2}.${(f - 10) & 3}`}`; }
  if (i < B.EVENTS_AT) { const s = Math.floor((i - B.SOUNDS_AT) / 147); return `sound ${s} parameter ${(i - B.SOUNDS_AT) % 147}`; }
  return `events byte ${i - B.EVENTS_AT}`;
}
const diffText = (a, b) => { const i = firstDiff(a, b); return i < 0 ? '' : `${where(i)} (${a[i]} -> ${b[i]}; lengths ${a.length} / ${b.length})`; };
/** What the OS's import does to a sound on purpose (0x9D031C20; check_tempest.mjs): the editor's sound as it loads. */
function soundAsLoaded(snd) {
  const w = Uint8Array.from(snd);
  if (w[25] !== 2) w[25] = 0;
  if (w[124] < 3) { w[125] = 1; w[126] = 1; }
  if (w[124] < 2) { w[121] = 0; w[122] = 0; }
  return w;
}
const beatAsLoaded = (d) => {
  const w = Uint8Array.from(d);
  if (w[B.H.amount] < 63) w[B.H.amount] = 63;
  for (let s = 0; s < 32; s++) w.set(soundAsLoaded(B.beatSound(d, s)), B.soundAt(s));
  return w;
};
const beatAsExported = (d) => {
  const w = Uint8Array.from(d);
  w[B.H.peakHold] = w[B.H.decay];
  for (let s = 0; s < 32; s++) w[B.soundAt(s) + 124] = 3;
  return w;
};

// ------------------------------------------------------------------ beats
const beats = Array.from({ length: COUNT }, (_, k) => randomBeat(k));
let evTotal = 0;
const exported = run('beat-export', beats.map((d, k) => ({ beat: k & 15, pad: k % 3 === 2, ...toRam(d) })));
exported.forEach((msg, k) => {
  evTotal += B.eventCount(beats[k]);
  const raw = Uint8Array.from(msg);
  if (!B.isBeat(raw)) { say(`beat export ${k}: not a beat message (${msg.length} bytes)`); return; }
  let got;
  try { got = B.decodeBeat(raw); } catch (e) { say(`beat export ${k}: ${e.message}`); return; }
  const want = beatAsExported(beats[k]);
  const t = diffText(want, got);
  if (t) say(`beat export ${k}: the editor reads ${t}`);
  const mine = B.beatFrame(got, raw[3] === B.PAD_CMD ? raw[4] : null);
  const full = (n) => (raw[3] === B.PAD_CMD ? 5 : 4) + 8 * Math.floor((n - (raw[3] === B.PAD_CMD ? 6 : 5)) / 8); // up to the last group
  const cut = Math.min(full(mine.length), full(raw.length));
  const at = firstDiff(mine.slice(0, cut), Array.from(raw.slice(0, cut)));
  if (at >= 0 || Math.abs(mine.length - raw.length) > 7) say(`beat export ${k}: the editor's message differs from the OS's at byte ${at} (${mine.length} / ${raw.length} bytes)`);
});
const imported = run('beat-import', beats.map((d, k) => ({ msg: B.beatFrame(d, k % 3 === 2 ? k & 15 : null), beat: k & 15 })));
imported.forEach((r, k) => {
  if (r.error || r.ret !== 0) { say(`beat import ${k}: ${r.error || `returned ${r.ret}`}`); return; }
  if (r.over) say(`beat import ${k}: the OS read ${r.over} bytes past the message`);
  const got = fromRam(r, beats[k]);
  const t = diffText(beatAsLoaded(beats[k]), got);
  if (t) say(`beat import ${k}: the OS loads ${t}`);
});
// the Amount floor and Peak Hold, shown on one beat
const q = B.initBeat(); q[B.H.amount] = 10; q[B.H.peakHold] = 99; q[B.H.decay] = 5;
const [qi] = run('beat-import', [{ msg: B.beatFrame(q), beat: 0 }]);
const [qe] = run('beat-export', [{ beat: 0, ...toRam(q) }]);
const qd = B.decodeBeat(Uint8Array.from(qe));
const quirks = `Amount 10 loads as ${qi.rec[0x30]}; Peak Hold 99 loads as ${qi.rec[0x2e]}; a beat with Peak Hold 99 and Decay 5 exports Peak Hold ${qd[B.H.peakHold]}`;
if (qi.rec[0x30] !== 63 || qi.rec[0x2e] !== 99 || qd[B.H.peakHold] !== 5) say(`quirks not as described: ${quirks}`);

// ------------------------------------------------------------------ the tempo: 300-2500 in, out again
const tempos = Array.from({ length: 2201 }, (_, i) => 300 + i);
// the import's parameter step 0x9D03395C (beat, format, 1, 0, words after the format) and the export's 0x9D033430
// (beat, out), on the Basic Beat's words with each tempo
const ARR = 0xa001c000, OUT = 0xa001d000;
const baseWords = B.beatWords(B.initBeat()).slice(1);
const tempoCalls = [];
baseWords.forEach((w, i) => tempoCalls.push(['poke', ARR + 2 * i, w, 2]));
for (const t of tempos) tempoCalls.push(['poke', ARR, t >> 16, 2], ['poke', ARR + 2, t & 0xffff, 2], [0x9d03395c, 0, 10, 1, 0, ARR], [0x9d033430, 0, OUT], ['read', OUT + 2, 4]);
const [tempoRun] = run('call', [{ init: [0], calls: tempoCalls }]);
const backs = tempoRun.ret.filter((x) => Array.isArray(x)).map((b) => (((b[1] << 8) | b[0]) << 16) | ((b[3] << 8) | b[2]));
let tempoBad = 0;
backs.forEach((back, i) => { if (back !== tempos[i]) { tempoBad++; if (tempoBad < 6) say(`tempo ${tempos[i]} comes back as ${back}`); } });
if (backs.length !== tempos.length) say(`tempo check: ${backs.length} results`);

// ------------------------------------------------------------------ projects
const PROJ = { swing: 4, unused2: 5, playList: 6, beatQuantize: 8, quantize: 9, noteRecQuantize: 10, beatRoll: 0xc, distortion: 0x17, compression: 0x18,
  bpmSource: 0x19, swingSource: 0x1a, distortionSource: 0x1b, compressionSource: 0x1c, nextBeat: 0x1d };
const PMAX = { swing: 12, unused2: 1, playList: 3, beatQuantize: 6, quantize: 7, noteRecQuantize: 6, beatRoll: 6, distortion: 127, compression: 255, bpmSource: 2, swingSource: 2,
  distortionSource: 2, compressionSource: 2, nextBeat: 16 };
function randomProject(k) {
  let d = B.initProject().subarray(0, B.PROJECT_FIXED);
  d = Uint8Array.from(d);
  const t = 300 + rnd(2200); d[0] = t & 0xff; d[1] = t >> 8;
  for (const [key, max] of Object.entries(PMAX)) d[B.PJ[key]] = rnd(max);
  for (let i = 0; i < 16; i++) d[B.RESERVED_AT + i] = rnd(255);
  for (let i = 0; i < 20; i++) d[B.PNAME_AT + i] = 33 + rnd(93);
  for (let l = 0; l < 4; l++) {
    const o = B.LISTS_AT + B.LIST_SIZE * l;
    const n = [0, 1 + rnd(5), 100, rnd(99)][(l + k) % 4];
    for (let i = 0; i < 20; i++) d[o + 1 + i] = 33 + rnd(93);
    for (let s = 0; s < 100; s++) { d[o + 21 + 2 * s] = s < n ? 1 + rnd(15) : 0; d[o + 22 + 2 * s] = s < n ? rnd(99) : 0; }
    d[o] = n ? rnd(n) : 1;
    if (!n) { const nm = `Play List ${l + 1}`.padEnd(20); for (let i = 0; i < 20; i++) d[o + 1 + i] = nm.charCodeAt(i); }
  }
  return B.withBeats(d, Array.from({ length: 16 }, (_, b) => randomBeat(k * 16 + b + 1)));
}
function projToRam(d) {
  const proj = new Array(0x66).fill(0);
  const f = Buffer.alloc(4); f.writeFloatLE(B.tempoOf(d) / 10); for (let i = 0; i < 4; i++) proj[i] = f[i];
  for (const [k, at] of Object.entries(PROJ)) proj[at] = d[B.PJ[k]];
  for (let i = 0; i < 16; i++) proj[0x22 + i] = d[B.RESERVED_AT + i];
  for (let i = 0; i < 16; i++) { proj[0x32 + 2 * i] = 0xff; proj[0x33 + 2 * i] = 0xff; }
  for (let i = 0; i < 20; i++) proj[0x52 + i] = d[B.PNAME_AT + i];
  const lists = [];
  for (let l = 0; l < 5; l++) {
    const b = new Array(0x4dc).fill(0);
    if (l < 4) {
      const o = B.LISTS_AT + B.LIST_SIZE * l;
      b[8] = d[o];
      for (let i = 0; i < 20; i++) b[0x18 + i] = d[o + 1 + i];
      for (let s = 0; s < 100; s++) { b[0x2c + 12 * s] = d[o + 21 + 2 * s]; b[0x2d + 12 * s] = d[o + 22 + 2 * s]; }
    }
    lists.push(b);
  }
  return { proj, lists, beats: B.projectBeats(d).map((b) => (b ? toRam(b) : null)) };
}
/** The project as the OS's memory holds it after an import, in the editor's layout (End as the OS clamps it). */
function projFromRam(r) {
  const d = new Uint8Array(B.PROJECT_FIXED);
  const t = Math.round(Buffer.from(r.proj.slice(0, 4)).readFloatLE(0) * 10); d[0] = t & 0xff; d[1] = t >> 8;
  for (const [k, at] of Object.entries(PROJ)) d[B.PJ[k]] = r.proj[at];
  for (let i = 0; i < 16; i++) d[B.RESERVED_AT + i] = r.proj[0x22 + i];
  for (let i = 0; i < 20; i++) d[B.PNAME_AT + i] = r.proj[0x52 + i];
  for (let l = 0; l < 4; l++) {
    const o = B.LISTS_AT + B.LIST_SIZE * l, b = r.lists[l];
    d[o] = b[8];
    for (let i = 0; i < 20; i++) d[o + 1 + i] = b[0x18 + i];
    for (let s = 0; s < 100; s++) { d[o + 21 + 2 * s] = b[0x2c + 12 * s]; d[o + 22 + 2 * s] = b[0x2d + 12 * s]; }
  }
  return d;
}
/** What the project import does on purpose: Next Beat cleared (0x9D048A78), End kept within the steps (0x9D04FC50). */
function projectAsLoaded(d) {
  const w = Uint8Array.from(d.subarray(0, B.PROJECT_FIXED));
  w[B.PJ.nextBeat] = 0;
  for (let l = 0; l < 4; l++) { const o = B.LISTS_AT + B.LIST_SIZE * l, n = B.listSteps(w, l); if (w[o] > n) w[o] = n || 1; if (!n) w[o] = 1; }
  return w;
}
const splitMsgs = (bytes) => { const out = []; let cur = []; for (const x of bytes) { cur.push(x); if (x === 0xf7) { out.push(cur); cur = []; } } return out; };
const PCOUNT = Math.max(2, Math.round(COUNT / 6));
const projects = Array.from({ length: PCOUNT }, (_, k) => randomProject(k));
const pex = run('project-export', projects.map(projToRam));
const osMsgs = [];
pex.forEach((bytes, k) => {
  const msgs = splitMsgs(bytes).map((m) => Uint8Array.from(m));
  osMsgs.push(msgs);
  if (msgs.length !== 17) say(`project export ${k}: ${msgs.length} messages`);
  let got;
  try { got = B.decodeProject(msgs); } catch (e) { say(`project export ${k}: ${e.message}`); return; }
  const want = Uint8Array.from(projects[k].subarray(0, B.PROJECT_FIXED));
  const at = firstDiff(want, got.subarray(0, B.PROJECT_FIXED));
  if (at >= 0) say(`project export ${k}: the editor reads byte ${at} as ${got[at]}, not ${want[at]}`);
  B.projectBeats(got).forEach((b, n) => { const t = b ? diffText(beatAsExported(B.projectBeats(projects[k])[n]), b) : 'missing'; if (t) say(`project export ${k} beat ${n + 1}: ${t}`); });
  const mine = B.projectFrames(got, false)[0];
  const head = msgs[0];
  const cut = 4 + 8 * Math.floor((Math.min(mine.length, head.length) - 5) / 8);
  const a2 = firstDiff(mine.slice(0, cut), Array.from(head.slice(0, cut)));
  if (a2 >= 0 || Math.abs(mine.length - head.length) > 7) say(`project export ${k}: the editor's 5E (in the OS's layout) differs from the OS's at byte ${a2} (${mine.length} / ${head.length})`);
});
const pim = run('project-import', projects.map((d) => ({ msgs: B.projectFrames(d) })));
pim.forEach((r, k) => {
  if (r.error || r.ret.some((x) => x !== 0)) { say(`project import ${k}: ${r.error || r.ret.join(',')}`); return; }
  if (r.over) say(`project import ${k}: the OS read ${r.over} bytes past the messages`);
  const want = projectAsLoaded(projects[k]), got = projFromRam(r);
  const at = firstDiff(want, got);
  if (at >= 0) say(`project import ${k}: the OS loads byte ${at} as ${got[at]}, not ${want[at]}`);
  B.projectBeats(projects[k]).forEach((b, n) => { const t = diffText(beatAsLoaded(b), fromRam(r.beats[n], b)); if (t) say(`project import ${k} beat ${n + 1}: ${t}`); });
});
// the OS's own export into its own import: the play lists after the first one with steps arrive shifted
const own = run('project-import', osMsgs.map((msgs) => ({ msgs: msgs.map((m) => Array.from(m)) })));
let shifted = 0;
own.forEach((r, k) => {
  const want = projectAsLoaded(projects[k]), got = projFromRam(r);
  for (let l = 0; l < 4; l++) { const o = B.LISTS_AT + B.LIST_SIZE * l; if (firstDiff(want.subarray(o, o + B.LIST_SIZE), got.subarray(o, o + B.LIST_SIZE)) >= 0) shifted++; }
});

// ------------------------------------------------------------------ saved files (61 / 62 / 63)
const toWords = (bytes) => { const w = []; for (let i = 0; i < bytes.length; i += 2) w.push((bytes[i] << 8) | bytes[i + 1]); return w; };
const files = [
  ...beats.slice(0, Math.min(6, COUNT)).map((d, k) => ({ kind: 'beat', path: B.filePath('beat', B.FOLDERS.beat[k % 9], `Check beat ${k}`), data: d })),
  ...projects.slice(0, 2).map((d, k) => ({ kind: 'project', path: B.filePath('project', B.FOLDERS.project[k], `Check project ${k}`), data: d })),
  ...beats.slice(0, 4).map((d, k) => ({ kind: 'sound', path: B.filePath('sound', B.FOLDERS.sound[k], `Check sound ${k}`), data: B.beatSound(d, k + 3) })),
];
const fileWords = (f) => (f.kind === 'sound' ? toWords(S.encodeStream(f.data, 128)) : toWords(f.kind === 'beat' ? B.beatStream(f.data) : B.projectFileStream(f.data)));
const fex = run('file-export', files.map((f) => ({ kind: f.kind, path: f.path, words: fileWords(f) })));
fex.forEach((r, k) => {
  const f = files[k], raw = Uint8Array.from(r.sent);
  if (r.opened[0] !== f.path) say(`file export ${k}: the OS opened ${r.opened[0]}`);
  let got;
  try { got = B.decodeFile(raw); } catch (e) { say(`file export ${k} (${f.kind}): ${e.message}`); return; }
  if (got.kind !== f.kind || got.path !== f.path) say(`file export ${k}: read as ${got.kind} ${got.path}`);
  const want = f.kind === 'project' ? Uint8Array.from(f.data) : f.data;
  const at = firstDiff(want, got.data);
  if (at >= 0) say(`file export ${k} (${f.kind}): the editor reads byte ${at} as ${got.data[at]}, not ${want[at]}${f.kind === 'beat' ? ` (${where(at)})` : ''}`);
});
const fim = run('file-import', files.map((f) => ({ msg: B.fileFrame(f.kind, f.path, f.data) })));
fim.forEach((r, k) => {
  const f = files[k];
  if (r.error || r.ret.some((x) => x !== 0)) { say(`file import ${k} (${f.kind}): ${r.error || r.ret.join(',')}`); return; }
  if (r.opened[0] !== f.path) say(`file import ${k}: the OS wrote ${r.opened[0]}, not ${f.path}`);
  const want = fileWords(f);
  const at = firstDiff(want, r.written);
  if (at >= 0 || r.written.length !== want.length) say(`file import ${k} (${f.kind}): the OS writes word ${at} as ${r.written[at]}, not ${want[at]} (${r.written.length} / ${want.length} words)`);
  if (r.over) say(`file import ${k}: the OS read ${r.over} bytes past the message`);
});

fs.rmSync(tmp, { recursive: true, force: true });

console.log(`${COUNT} beats (${evTotal} events): exported by the OS and read by the editor, sent by the editor (5F / 5C) and loaded by the OS`);
console.log(`2201 tempos (30.0-250.0) through the OS's import and export: ${2201 - tempoBad} come back unchanged`);
console.log(`${PCOUNT} projects (16 beats each, play lists of 0-100 steps): exported by the OS and read by the editor, sent by the editor and loaded by the OS`);
console.log(`the OS's own project export loaded by its own import: ${shifted} of ${PCOUNT * 4} play lists arrive changed (its import reads a word more per list)`);
console.log(`import / export quirks: ${quirks}`);
console.log(`${files.length} saved files (${files.filter((f) => f.kind === 'beat').length} beats, ${files.filter((f) => f.kind === 'project').length} projects, ${files.filter((f) => f.kind === 'sound').length} sounds): sent by the OS's file export and read by the editor, sent by the editor and written by the OS's file import`);
if (problems.length) { console.log(problems.slice(0, 40).join('\n')); if (problems.length > 40) console.log(`... ${problems.length - 40} more`); process.exit(1); }
console.log('all as the OS');
