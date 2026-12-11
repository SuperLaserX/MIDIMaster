// Roland MC-303 (queue row 56): the preset patterns from the data ROM through the OS's preset table. A synthetic ROM
// always; the unit's data ROM (re/roland/mc303/fw/data10.bin, not in git) against the owner's manual's Preset Pattern
// List when it is there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { _test as T } from '../js/devices/defs/roland-mc303.js';
import { PRESET_RECORDS, phraseRecord, openDataRom, presetRecord, phraseData, PTIF_SIZE } from '../js/devices/defs/roland-mc303-rom.js';
import { TONES, RHYTHM_SETS } from '../js/devices/defs/roland-mc303-lists.js';

// The manual's Preset Pattern List (pp. 94-95): tempo (BPM, printed with .0) and measures of A-01..C-33
const MANUAL = `147 8,142 4,142 4,142 4,142 4,142 8,142 4,136 4,160 4,145 8,146 4,143 4,141 4,142 8,149 4,147 4,154 8,140 8,139 8,131 4,
140 8,135 8,142 8,142 4,142 8,142 8,140 8,136 4,145 4,145 4,160 8,140 8,140 8,145 8,140 8,140 4,140 8,135 4,150 8,128 4,150 8,144 8,
147 8,168 8,185 8,160 4,140 4,145 4,135 4,140 4,119 8,141 8,131 8,130 8,153 8,131 8,122 8,115 8,120 8,133 8,130 4,121 4,121 4,123 4,
142 4,128 4,128 4,121 4,123 4,120 4,122 4,122 4,119 4,122 4,122 4,121 4,121 8,121 8,128 8,128 8,80 8,91 4,99 8,94 4,120 4,120 4,130 8,
108 8,109 8,108 8,101 8,116 8,175 4,165 4,180 8,180 4,180 4,180 4,180 4,175 4,185 4,190 8,164 8,168 8,158 8,168 8,176 8,158 8,158 8,
158 16,181 8,165 4,158 4,175 4,175 4,175 4,165 4,158 4,95 4,80 4,67 8,90 4,85 4,80 8,100 8,65 4,100 4,80 8,70 4,90 2,72 4,92 4,124 8`
  .split(',').map((x) => x.trim().split(' ').map(Number));
const ROM = fileURLToPath(new URL('../re/roland/mc303/fw/data10.bin', import.meta.url));

/** A small data ROM: the directory, preset A-01's record (its place from the OS's table) with one note. */
function fakeRom() {
  const b = new Uint8Array(0x4000);
  b.set([...'RolandMC-303N'].map((c) => c.charCodeAt(0)), 0);
  b.set([...'00-100-09'].map((c) => c.charCodeAt(0)), 0x10);
  const dir = [['PTBD', 0x3000], ['RPBD', 0x3200], ['PTIF', 0x100], ['RPSU', 0x3800], ['nPTN', 0x3ffa], ['nRPS', 0x3ffc]];
  b[0x20] = dir.length;
  dir.forEach(([tag, at], i) => { b.set([...tag].map((c) => c.charCodeAt(0)), 0x22 + i * 16); b.set([at & 255, at >> 8, 0, 0], 0x22 + i * 16 + 8); });
  b.set([133, 0, 213, 0], 0x3ffa);
  // RPS phrase E-01 (record 1): part 1, the tone 02-? at CC#0 40h, PC 24h; one note
  b.set([1, 2, 4, 0x40, 0x24, 0], 0x3800);
  b.set([0x00, 0x35, 0x00, 0x00], 0x3200);
  b.set([192, 48, 0, 0, 90, 64, 24, 0, 0, 0x8f, 0, 0, 0, 0, 0, 0], 0x3500);
  const r = PRESET_RECORDS[0] - 1;
  const rec = 0x100 + r * PTIF_SIZE;
  b.set([0, 4, 1, 0, 0xe0, 0x2e], rec); // beat 4, one measure, 120.00 BPM
  b.set([0x40, 0x00], rec + 24 + 7 * 20 + 18); // part R: the TR909 Set
  b.set([0x00, 0x32], rec + 24 + 0 * 20 + 18); // part 1: CC#0 0, PC 50 (a value off the Tone List)
  b.set([0x00, 0x34, 0x00, 0x00], 0x3000 + r * 4); // the event list at 3400h
  b.set([96, 36, 9, 0, 100, 64, 12, 0, 255, 0x80, 0, 0, 0, 0, 0, 0, 33, 0x80, 0, 0, 0, 0, 0, 0, 0, 0x8f, 0, 0, 0, 0, 0, 0], 0x3400);
  return b;
}

test('the OS\'s preset table: a permutation of the 133 records; the nine presets the unit loaded', () => {
  assert.deepEqual([...PRESET_RECORDS].sort((a, b) => a - b), Array.from({ length: 133 }, (_, i) => i + 1));
  // session 4: a variation of preset n loaded the part settings of data ROM record r
  for (const [n, r] of [[1, 7], [10, 16], [22, 0], [40, 110], [58, 56], [83, 29], [88, 57], [116, 67], [129, 121]]) assert.equal(PRESET_RECORDS[n] - 1, r, `preset ${n}`);
  assert.deepEqual([1, 133, 134, 211].map(phraseRecord), [1, 133, 136, 213], 'phrases skip RPBD records 134 and 135');
});

test('a data ROM: its directory, preset A-01 through the table, as a pattern; swapped dumps; other files refused', () => {
  const rom = openDataRom(fakeRom());
  assert.equal(rom.version, '00-100-09');
  assert.ok(rom.mapped);
  const rec = presetRecord(rom, 0);
  assert.equal(rec.record, 6);
  assert.deepEqual([rec.beats, rec.measures, rec.tempo], [4, 1, 120]);
  assert.equal(rec.events.length, 32);
  const p = T.presetPattern(rom, 0);
  assert.equal(p.name, 'A-01 Goa Trance Pattern 1');
  assert.equal(p.tempo, 120);
  assert.equal(p.length, 384);
  assert.deepEqual(p.events, [{ part: 'R', tick: 0, note: 36, vel: 100, offVel: 64, gate: 12 }]);
  assert.equal(p.parts.find((x) => x.key === 'R').kit, 1);
  const raw = fakeRom();
  const swapped = Uint8Array.from(raw, (_, i) => raw[i ^ 1]);
  assert.deepEqual(presetRecord(openDataRom(swapped), 0).events, rec.events);
  assert.throws(() => openDataRom(new Uint8Array(0x1000)), /not an MC-303 data ROM/);
  // RPS phrase E-01: its one part with its tone, its note
  assert.equal(phraseData(rom, 0).part, '1');
  const ph = T.presetPhrase(rom, 0);
  assert.equal(ph.name, 'E-01 Goa Trance Drums Pattern');
  assert.deepEqual(ph.parts.map((x) => x.key), ['1']);
  assert.equal(ph.parts[0].sound.value, 0x4024);
  assert.deepEqual(ph.events, [{ part: '1', tick: 0, note: 48, vel: 90, offVel: 64, gate: 24 }]);
  assert.equal(ph.length, 192);
  // a ROM whose version does not begin "00": the OS reads record n for preset n
  const other = fakeRom(); other[0x11] = 0x31;
  assert.equal(presetRecord(openDataRom(other), 0).record, 0);
});

test('the Pattern page: user patterns and preset banks A-C (read only, from the data ROM the user opens once)', async () => {
  const P = def.groove.patterns;
  assert.deepEqual(P.banks.map(([b]) => b), ['U', 'A', 'B', 'C', 'E', 'F', 'G', 'H', 'i']);
  assert.deepEqual(P.banks.map(([b]) => P.count(b)), [50, 50, 50, 33, 50, 50, 50, 50, 11]);
  assert.equal(P.slotLabel('i', 10), 'i-11 Trip Hop Sound Effects');
  assert.match(P.note('E'), /RPS phrases/);
  assert.equal(P.slotLabel('B', 8), 'B-09 House Pattern 1');
  assert.equal(P.slotLabel('C', 32), 'C-33 Samba Pattern');
  assert.ok(P.writable('U') && !P.writable('A'));
  assert.match(P.note('A'), /data ROM/);
  let asked = 0;
  const api = { g: { grooveState: {}, objectData: {} }, confirm: async () => { asked++; return true; }, pickFiles: async () => [{ arrayBuffer: async () => fakeRom().buffer }] };
  const p = await P.read(api, 'A', 0);
  assert.equal(p.name, 'A-01 Goa Trance Pattern 1');
  assert.equal(asked, 1);
  await P.read(api, 'A', 0);
  assert.equal(asked, 1, 'opened once');
  // no sound module to put back after a preset read from the file
  let sent = 0;
  api.send = () => { sent++; };
  api.g.loadedKeys = new Set(['parts']);
  await def.groove.afterRead(api);
  assert.equal(sent, 0);
  // a song step with a preset pattern: its length and events from the data ROM
  assert.equal((await def.groove.songs.pattern(api, 0)).length, 384);
  assert.equal((await P.read(api, 'E', 0)).events.length, 1);
  await assert.rejects(P.read({ g: { grooveState: {} }, confirm: async () => false }, 'B', 0), /No data ROM/);
});

test('the unit\'s data ROM: every preset\'s tempo and measures as the manual lists them', { skip: !existsSync(ROM) && 'the data ROM is not in re/roland/mc303/fw' }, () => {
  const rom = openDataRom(readFileSync(ROM));
  assert.equal(rom.nPTN, 133);
  assert.equal(MANUAL.length, 133);
  MANUAL.forEach(([bpm, measures], n) => {
    const rec = presetRecord(rom, n);
    assert.equal(Math.round(rec.tempo), bpm, `preset ${n + 1} tempo`);
    assert.equal(rec.measures, measures, `preset ${n + 1} measures`);
    const p = T.presetPattern(rom, n);
    assert.equal(p.length, measures * 4 * 96, `preset ${n + 1} ends after its measures`);
    assert.ok(p.parts.find((x) => x.key === 'R').kit, `preset ${n + 1} part R plays a rhythm set`);
  });
  // the 211 RPS phrases: every note on the part their setup names, a tone of the Tone List (part R: a rhythm set)
  assert.equal(rom.nRPS - 2, 211);
  for (let n = 0; n < 211; n++) {
    const ph = phraseData(rom, n), m = T.presetPhrase(rom, n);
    assert.ok(m.events.length && m.events.every((e) => e.part === ph.part), `phrase ${n + 1}`);
    const [cc0, pc] = [ph.setup[3], ph.setup[4]];
    assert.ok(ph.part === 'R' ? RHYTHM_SETS.some((x) => x.pc === pc + 1) : TONES.some((t) => t.cc0 === cc0 && t.pc === pc + 1), `phrase ${n + 1} tone`);
  }
});
