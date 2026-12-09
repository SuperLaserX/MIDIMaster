// Builds js/devices/defs/dsi-tempest-beat-data.js from the Tempest's own Main OS 1.5.0.2 (Tempest_Main_1.5.0.2.syx):
// the texts its screens show for every value of a beat's, a note event's, a project's and a play list's settings, by
// running its own display routines in unicorn (tools/sequential/tempest_emu.py, mode call):
//   0x9D003FA0 (beat, sound, index, parameter)  the beat parameters 1-0x26 (the beat table 0x9D073290: 20-byte
//                                               records {max, default, name, short name, -}; the setter 0x9D000920)
//   0x9D001D6C (beat, step, sound, field)       a note event's 11 fields (the getter 0x9D04BC00)
//   0x9D003B88 (index, parameter)               the project parameters 1-0x12 (the project table 0x9D0730EC)
//   0x9D0048D8 (list, field, step)              a play list's End and its steps' bars
// with the names and ranges of the two tables, and the OS's own "Basic Beat" (its beat init 0x9D000010 and mixer init
// 0x9D031AA0) exported by its 5F sender 0x9D041474.
//
//   node tools/sequential/tempest_beat_extract.mjs [Tempest_Main_1.5.0.2.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unpackOs } from './check_dsi_tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/tempest/fw/Tempest_OS_1.5.0.2/Tempest_Main_1.5.0.2.syx');
const u = unpackOs(fs.readFileSync(SYX));
const str = (a) => { if (a < 0x9d000000 || a >= 0x9d080000) return ''; a -= 0x9d000000; let s = ''; for (let i = a; i < a + 40 && u[i]; i++) s += String.fromCharCode(u[i]); return s; };
const rec = (base, p) => { const o = base - 0x9d000000 + 20 * p; return { max: u.readUInt32LE(o), def: u.readUInt32LE(o + 4), name: str(u.readUInt32LE(o + 8)), short: str(u.readUInt32LE(o + 12)) }; };
const BEAT_TABLE = 0x9d073290, PROJ_TABLE = 0x9d0730ec;
const BEAT_DISPLAY = 0x9d003fa0, BEAT_SETTER = 0x9d000920, EVENT_DISPLAY = 0x9d001d6c, PROJ_DISPLAY = 0x9d003b88, LIST_DISPLAY = 0x9d0048d8;
const BEAT_5F = 0x9d041474;
const REC = 0xa0004a8c, PROJ = 0xa0009a5c, LISTS = 0xa000b25c, SEQ = 0xaa00;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-beat-'));
function run(mode, items) {
  fs.writeFileSync(path.join(tmp, 'in.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/tempest_emu.py'), SYX, mode, path.join(tmp, 'in.json'), path.join(tmp, 'out.json')], { maxBuffer: 1 << 28 });
  return JSON.parse(fs.readFileSync(path.join(tmp, 'out.json'), 'utf8'));
}
const clean = (t) => String(t ?? '').replace(/^~+/, '').trim();

// ------------------------------------------------------------------ beat parameters (the setter, then the display)
// 0 is the tempo (a float, shown by 0x9D003A9C), 0x1B the Beat Events rows, 0x1C the name characters, 0x27 the sound
// file reference: not shown by this routine; the per-sound ones (0x17-0x1A: index = mod path, 0x1D-0x26) on sound 0
const BEAT_IDS = [...Array.from({ length: 0x1a }, (_, i) => i + 1), ...Array.from({ length: 10 }, (_, i) => 0x1d + i)];
const beatItems = BEAT_IDS.map((p) => {
  const { max } = rec(BEAT_TABLE, p);
  const calls = [];
  for (let v = 0; v <= max; v++) calls.push([BEAT_SETTER, 0, 0, 0, p, v], [BEAT_DISPLAY, 0, 0, 0, p]);
  return { init: [0], calls };
});
const beatOut = run('call', beatItems);
const BEAT = {};
BEAT_IDS.forEach((p, i) => {
  const r = rec(BEAT_TABLE, p);
  const texts = beatOut[i].str.filter((_, k) => k % 2 === 1).map(clean);
  if (texts.some((t) => t.startsWith('!'))) throw new Error(`beat parameter ${p}: ${texts.find((t) => t.startsWith('!'))}`);
  BEAT[p] = { name: r.name, short: r.short, max: r.max, def: r.def, texts };
});
// the tempo: the beat's float as the display shows it (BPM x 10 = 300..2500)
const TEMPO_SAMPLES = [300, 301, 1200, 1205, 2499, 2500];
const tempoOut = run('call', TEMPO_SAMPLES.map((t10) => {
  const f = Buffer.alloc(4); f.writeFloatLE(t10 / 10);
  return { init: [0], poke: [[REC, f.readInt32LE(), 4]], calls: [[BEAT_DISPLAY, 0, 0, 0, 0]] };
}));
const TEMPO_TEXTS = Object.fromEntries(TEMPO_SAMPLES.map((t10, i) => [t10, clean(tempoOut[i].str[0])]));

// ------------------------------------------------------------------ note events (an event at step 0, lane 0)
// words: w0 = sound (bits 0-4), tuning (5-11), time shift (12-15); w1 = duration (0-7), velocity (8-14);
// w2 = FX1 (0-6), FX2 (7-13), triplet (14), reverse (15); w3 = FX3 (0-6), FX4 (7-13)
const FIELDS = [
  [0, 1, 8, 7], [1, 1, 0, 8], [2, 0, 5, 7], [3, 2, 0, 7], [4, 2, 7, 7], [5, 3, 0, 7], [6, 3, 7, 7], [7, 0, 12, 4], [8, 2, 15, 1], [9, 2, 14, 1], [10, 0, 0, 5],
];
const base = () => [0x0780 | (7 << 12), 0x6402, 0, 0]; // sound 0, tuning 60, time shift 7, duration 2, velocity 100
const eventItems = [];
for (const [f, w, bit, n] of FIELDS) {
  for (let v = 0; v < 1 << n; v++) {
    const ws = base();
    ws[w] = (ws[w] & ~(((1 << n) - 1) << bit)) | (v << bit);
    if (f === 1 && v === 0) continue; // duration 0 = no event
    const sound = ws[0] & 31;
    eventItems.push({ f, v, item: { init: [0], pmp: ws.map((x, k) => [SEQ + k, x]), calls: [[EVENT_DISPLAY, 0, 0, sound, f]] } });
  }
}
const eventOut = run('call', eventItems.map((e) => e.item));
const NOTE = FIELDS.map(([f]) => ({ field: f, name: f < 9 ? rec(BEAT_TABLE, 0x2e + f).name : '', short: f < 9 ? rec(BEAT_TABLE, 0x2e + f).short : '', texts: {} }));
eventItems.forEach((e, i) => { NOTE[e.f].texts[e.v] = clean(eventOut[i].str[0]); });

// ------------------------------------------------------------------ project parameters (poked, then the display)
const PROJ_AT = { 1: 4, 2: 5, 3: 6, 4: 7, 5: 8, 6: 9, 7: 10, 8: 11, 9: 12, 10: 0x16, 11: 0x17, 12: 0x18, 13: 0x19, 14: 0x1a, 15: 0x1b, 16: 0x1c };
const projIds = Object.keys(PROJ_AT).map(Number);
const projOut = run('call', projIds.flatMap((p) => {
  const { max } = rec(PROJ_TABLE, p);
  return Array.from({ length: max + 1 }, (_, v) => ({ poke: [[PROJ + PROJ_AT[p], v, 1]], calls: [[PROJ_DISPLAY, 0, p]] }));
}));
const PROJECT = {};
let k = 0;
for (const p of projIds) {
  const r = rec(PROJ_TABLE, p);
  PROJECT[p] = { name: r.name, short: r.short, max: r.max, def: r.def, at: PROJ_AT[p], texts: Array.from({ length: r.max + 1 }, () => clean(projOut[k++].str[0])) };
}
for (const p of [0, 17, 18, 19, 20]) { const r = rec(PROJ_TABLE, p); PROJECT[p] = { name: r.name, short: r.short, max: r.max, def: r.def }; }

// ------------------------------------------------------------------ play lists: End (with n steps present) and the bars
const endItems = [];
for (let end = 0; end <= 100; end++) {
  // 100 steps of beat 1, End = end
  const poke = [[LISTS + 8, end, 1]];
  for (let s = 0; s < 100; s++) poke.push([LISTS + 0x2c + 12 * s, 1, 1]);
  endItems.push({ poke, calls: [[LIST_DISPLAY, 0, 1, 0]] });
}
const barItems = Array.from({ length: 100 }, (_, bars) => ({ poke: [[LISTS + 0x2c, 1, 1], [LISTS + 0x2d, bars, 1]], calls: [[LIST_DISPLAY, 0, 3, 0]] }));
const endOut = run('call', endItems), barOut = run('call', barItems);
const PLAYLIST = { end: endOut.map((r) => clean(r.str[0])), bars: barOut.map((r) => clean(r.str[0])) };
// an empty list's End and the count clamp: End past the steps present
const clampOut = run('call', [3, 5].map((n) => {
  const poke = [[LISTS + 8, 9, 1]];
  for (let s = 0; s < n; s++) poke.push([LISTS + 0x2c + 12 * s, 1, 1]);
  return { poke, calls: [[LIST_DISPLAY, 0, 1, 0]] };
}));
PLAYLIST.clamped = clampOut.map((r) => clean(r.str[0]));

// ------------------------------------------------------------------ the Basic Beat as the OS exports it
const basic = run('call', [{ init: [0], calls: [[BEAT_5F, 0, 0]] }])[0].sent;
fs.rmSync(tmp, { recursive: true, force: true });

const out = `// Generated by tools/sequential/tempest_beat_extract.mjs from the Tempest Main OS 1.5.0.2: do not edit by hand.
// The texts the Tempest shows for each value, from its own display routines run in unicorn: BEAT (0x9D003FA0, by beat
// parameter number: the table 0x9D073290's name, short name, max, default and the texts for 0..max), NOTE (0x9D001D6C:
// a note event's 11 fields, texts by value), PROJECT (0x9D003B88: by project parameter number, with its byte in the
// project at 0xA0009A5C), PLAYLIST (0x9D0048D8: End with 100 steps for 0..100, the clamp with 3 and 5 steps, and a
// step's bars for 0..99), TEMPO_TEXTS (BPM x 10 -> text) and BASIC_BEAT (the OS's own Basic Beat, its 5F export).
export const BEAT = ${JSON.stringify(BEAT)};
export const NOTE = ${JSON.stringify(NOTE)};
export const PROJECT = ${JSON.stringify(PROJECT)};
export const PLAYLIST = ${JSON.stringify(PLAYLIST)};
export const TEMPO_TEXTS = ${JSON.stringify(TEMPO_TEXTS)};
export const BASIC_BEAT = '${Buffer.from(basic).toString('hex')}';
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/dsi-tempest-beat-data.js'), out);
console.log(Object.keys(BEAT).length, 'beat parameters,', NOTE.length, 'note fields,', Object.keys(PROJECT).length, 'project parameters, basic beat', basic.length, 'bytes');
