// What the TG33 OS loads into an element when its wave or EG type changes (the editor copies it, so its data stays
// what the unit holds): each change run through the OS's parser (tools/yamaha/tg33_machine.mjs) on two different
// voices; the element bytes that end equal in both are the ones the OS sets, with the value it sets.
//
//   node tools/yamaha/tg33_defaults.mjs > re/tg33/work/defaults.json
import { machine, feed, VOICE, voiceRam } from './tg33_texts.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const init = readFileSync(`${ROOT}re/tg33/work/init_voice.bin`);
// three voices that differ in every byte (the third the first XOR 5Ah): a byte the OS sets cannot equal all three
const bases = [voiceRam(), init, Uint8Array.from(voiceRam(), (x) => x ^ 0x5a)];

// element A (AWM) at 1Ah, 22 bytes; element B (FM) at 30h, 36 bytes
const ELEMENTS = { awm: { tone: 0, at: 0x1a, size: 22, pair: 0x1a }, fm: { tone: 1, at: 0x30, size: 36, pair: 0x1a } };

function apply(base, msg) {
  const m = machine(base);
  feed(m, msg);
  return Array.from({ length: 444 }, (_, i) => m.peek(VOICE + i));
}
const pc = (group, st, tone, addr, keep, val) => [0x43, 0x10, 0x26, group, st, tone, addr >> 7, addr & 0x7f, keep >> 7, keep & 0x7f, val >> 7, val & 0x7f, 0xf7];

function sets(kind, msgFor) {
  const e = ELEMENTS[kind];
  const runs = bases.map((b) => apply(b, msgFor(b)));
  const out = {};
  // only the element's own bytes: the emulator also writes 14h (pitch bend range) on a wave change, which the unit does
  // not (checked live 2026-12-07: a wave change on the TG33 changed the wave and the LFO byte only)
  for (let i = e.at; i < e.at + e.size; i++) {
    if (runs.some((r) => r[i] !== runs[0][i])) continue; // follows what was there
    if (bases.every((b) => b[i] === runs[0][i])) continue;
    out[i - e.at] = runs[0][i];
  }
  return out;
}

const result = { awm: [], fm: [], egAwm: [], egFm: [] };
for (let w = 0; w < 128; w++) result.awm.push(sets('awm', () => pc(2, 0, 0, 0, 0, w)));
for (let w = 0; w < 256; w++) result.fm.push(sets('fm', () => pc(2, 0, 1, 0x16, 0, w)));
for (let t = 0; t < 8; t++) {
  result.egAwm.push(sets('awm', (b) => pc(3, 0, 0, 0x08, 0x8f, (t << 4) | (b[0x22] & 0x0f))));
  result.egFm.push(sets('fm', (b) => pc(3, 0, 1, 0x1e, 0x8f, (t << 4) | (b[0x38] & 0x0f))));
}
// EG type PRESET loads the wave's own envelope: for each wave, set the wave first (on all three voices), then PRESET
result.presetAwm = [];
result.presetFm = [];
for (let w = 0; w < 128; w++) {
  const pre = bases.map((b) => { const m = machine(b); feed(m, pc(2, 0, 0, 0, 0, w)); return Uint8Array.from({ length: 444 }, (_, i) => m.peek(VOICE + i)); });
  const runs = pre.map((b) => apply(b, pc(3, 0, 0, 0x08, 0x8f, (1 << 4) | (b[0x22] & 0x0f))));
  const out = {};
  for (let i = 0x1a; i < 0x1a + 22; i++) if (!runs.some((r) => r[i] !== runs[0][i])) out[i - 0x1a] = runs[0][i];
  result.presetAwm.push(out);
}
for (let w = 0; w < 256; w++) {
  const pre = bases.map((b) => { const m = machine(b); feed(m, pc(2, 0, 1, 0x16, 0, w)); return Uint8Array.from({ length: 444 }, (_, i) => m.peek(VOICE + i)); });
  const runs = pre.map((b) => apply(b, pc(3, 0, 1, 0x1e, 0x8f, (1 << 4) | (b[0x38] & 0x0f))));
  const out = {};
  for (let i = 0x30; i < 0x30 + 36; i++) if (!runs.some((r) => r[i] !== runs[0][i])) out[i - 0x30] = runs[0][i];
  result.presetFm.push(out);
}
process.stdout.write(JSON.stringify(result));
