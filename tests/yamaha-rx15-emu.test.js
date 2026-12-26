// The Yamaha RX15 editor's recordings against the unit's own OS 1.0 (tools/yamaha/rx15_emu.mjs). Skipped without the program ROM
// in re/yamaha/r11/rx15 (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as F from '../js/devices/defs/yamaha-rx15-format.js';
import { readTape, tapeWav } from '../js/devices/defs/yamaha-rx-tape.js';
import { parseWav, writeWav, floatToInt16 } from '../js/core/wav.js';

const skip = !existsSync(new URL('../re/yamaha/r11/rx15/p.bin', import.meta.url)) && 'the RX15 program ROM is not here';
const YES = [0, 2], START = [2, 7], STOP = [0, 7], SONG = [1, 0], digit = (n) => [[3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6], [3, 7], [2, 0], [2, 1], [2, 2]][n];
/** Switched on with START and YES held: its settings as it was made (C247). */
async function unit() { const { Rx15 } = await import('../tools/yamaha/rx15_emu.mjs'), u = new Rx15().reset(); u.running = true; u.rows[0] = 0x84; u.ms(300); u.rows[0] = 0; for (let i = 0; i < 8 && !/SELECT/.test(u.text()); i++) u.ms(1000); return u.ms(1500); }
const deck = () => import('../tools/yamaha/rx_tape.mjs');
/** FUNCTION held + 1, then 3 (SAVE) or 4 (LOAD), YES, YES: at its keys, as a user does. The last YES starts the tape. */
function cassette(u, job) {
  u.rows[3] |= 1; u.ms(60); u.key(...digit(1)); u.rows[3] = 0; u.ms(60); assert.match(u.text(), /CASSETTE CONTROL/);
  u.key(...digit(job)); assert.match(u.text(), job === 3 ? /SAVE {2}TO TAPE/ : /LOAD {2}FROM TAPE/); u.key(...YES); assert.match(u.text(), /READY/); u.rows[0] = 4;
}
const load = async (u, m) => { const { run, player } = await deck(), w = parseWav(tapeWav(F.build(m), F.TAPE.marks)); cassette(u, 4); const d = player(u, w.channels[0], w.sampleRate); u.running = false; run(u, d, 200); u.rows[0] = 0; run(u, d, w.frames / w.sampleRate * 1000 + 1500); u.running = true; u.ms(300); };
const memory = (u) => Uint8Array.from({ length: F.TAPE.size }, (_, i) => u.cpu.read(0x78fe + i));

test('RX15 1.0: loads a recording made here from its panel, and plays the pattern as it was written', { skip, timeout: 120000 }, async () => {
  const u = await unit(), m = F.empty(), hit = (tick, pad, acc = false) => ({ tick, inst: F.PADS.indexOf(pad), acc });
  const hits = [hit(0, 'BD', true), hit(24, 'HHCL'), hit(48, 'SD'), hit(48, 'CLAP'), hit(72, 'RIM'), hit(72, 'SHAK'), hit(72, 'COWB'), ...F.PADS.filter((p) => !['HHCL'].includes(p)).map((p) => hit(96, p)), hit(170, 'TOM3')];
  m.patterns[0] = F.withHits({ ...F.emptyPattern(), bars: 1 }, hits); m.patterns[12] = F.withHits({ beats: 3, unit: 2, bars: 2, data: null }, [hit(100, 'CRSH')]);
  m.songs[0] = { rows: [{ pattern: 12 }, { pattern: 0 }] };
  await load(u, m); assert.deepEqual(memory(u), F.build(m)); assert.match(u.text(), /SELECT {2}PTN/);
  // the notes it sends while it plays, by the millisecond
  const n = u.cpu.tx.length, from = u.cpu.cycles; u.key(...START, 30); assert.match(u.text(), /PLAY/); u.ms(1990);
  const tx = u.cpu.tx.slice(n), at = [];
  for (let i = 0; i < tx.length; i++) if (tx[i][1] >> 4 === 9) { const b = []; let k = i + 1; for (; b.length < 2 && k < tx.length; k++) if (tx[k][1] < 0x80) b.push(tx[k][1]); if (b[1]) at.push([(tx[i][0] - from) / 1000, b[0]]); }
  assert.ok(at.length >= hits.length, `${at.length} notes`);
  const first = at[0][0], MS = 60000 / 48 / u.tempo(), got = at.slice(0, hits.length).map(([t, note]) => [Math.round((t - first) / MS), F.PADS[F.NOTES.indexOf(note)]]);
  const sorted = (l) => l.map(([t, p]) => `${t} ${p}`).sort(); // (notes of one time go out one after the other)
  assert.deepEqual(sorted(got.map(([t, p]) => [[0, 24, 48, 72, 96, 170].reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a)), p])), sorted(hits.map((h) => [h.tick, F.PADS[h.inst]])));
  assert.ok(got.every(([t]) => [0, 24, 48, 72, 96, 170].some((x) => t - x >= -1 && t - x < 12)), JSON.stringify(got));
  assert.match(u.text(), /PTN00/); u.key(...STOP);
});

test('RX15 1.0: a song with a repeat and a tempo change plays in the order the editor shows', { skip, timeout: 120000 }, async () => {
  const u = await unit(), m = F.empty(); for (const i of [1, 2, 3, 4]) m.patterns[i] = F.withHits({ ...F.emptyPattern(), beats: 1 }, [{ tick: 0, inst: i }]);
  const rows = [{ pattern: 1 }, { pattern: 2 }, { to: 2, times: 2 }, { tempo: 20 }, { pattern: 3 }, { to: 1, times: 1 }, { pattern: 4 }]; m.songs[0] = { rows };
  await load(u, m); u.key(...SONG); assert.match(u.text(), /SONG 00/);
  const n = u.cpu.tx.length; u.key(...START); u.ms(11000);
  const notes = [], b = u.cpu.tx.slice(n).map(([, x]) => x).filter((x) => x < 0xf8); for (let i = 0; i + 2 < b.length; i++) if (b[i] >> 4 === 9 && b[i + 2]) notes.push(F.NOTES.indexOf(b[i + 1]));
  assert.deepEqual(notes, F.playOrder(rows).map((i) => rows[i].pattern)); assert.match(u.text(), /SONG 00/);
});

test('RX15 1.0: a recording it saves from its panel is read here, with a pattern written at its own keys', { skip, timeout: 120000 }, async () => {
  const { run, recorder } = await deck(), u = await unit(); await load(u, F.empty());
  // STEP WRITE, START; TOM3 with ACCENT held; +1 (a rest); BD; HHCL with ACCENT held
  u.key(1, 2); u.key(...START); u.ms(60); u.rows[0] = 1 << 5; u.ms(60); u.key(5, 1); u.rows[0] = 0; u.ms(60); u.key(...YES); u.key(5, 2); u.rows[0] = 1 << 5; u.ms(60); u.key(5, 3); u.rows[0] = 0; u.ms(60); u.key(...STOP); u.ms(400);
  assert.match(u.text(), /SELECT {2}PTN/); cassette(u, 3); const d = recorder(u); u.running = false; run(u, d, 200); u.rows[0] = 0; run(u, d, 29000);
  const b = readTape(writeWav([floatToInt16(d.samples())], 44100), F.TAPE.size, 'RX15'); assert.deepEqual(b, memory(u));
  assert.deepEqual(F.hitsOf(F.parse(b).patterns[0]).map((h) => [h.tick, F.PADS[h.inst], h.acc]), [[0, 'TOM3', true], [24, 'BD', false], [36, 'HHCL', true]]);
});

test('RX15 1.0: it takes no SysEx; notes play its pads', { skip, timeout: 60000 }, async () => {
  const u = await unit(); await load(u, F.empty()); const was = memory(u); u.key(...STOP);
  assert.deepEqual(u.say([0xf0, 0x43, 0x20, 0x7e, 0xf7], 500), []); assert.deepEqual(memory(u), was);
});
