// The TG33 OS's own edit pages, run in tools/yamaha/tg33_machine.mjs: which voice bytes each page shows, and
// the screen for every value of each (the value texts of the editor come from here, as the MS2000's came from
// tools/korg/ms2000_texts.mjs).
//
//   node tools/yamaha/tg33_texts.mjs pages OUT.json      every voice page: title, the bytes it reads, the screen
//   node tools/yamaha/tg33_texts.mjs sweep OUT.json      each byte a page reads, through 0-255: the screen per value
//
// Pages (the edit dispatcher at 08E646 / 08E6BE / 08E710, the multi one at 08E793): COMMON (7EF1 = ST 0-8),
// VECTOR (7EF2 = 0, 2, 3, 5), ELEMENT (7EF3 = 0-9 for each element 7EF9 = 0-3). The voice is the one backed
// up from the user's unit (re/tg33/backup/tg33_VE_2026-12-07.syx, as RAM: re/tg33/work_ram_ve.bin).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Tg33Machine } from './tg33_machine.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const VOICE = 0x47a12;
export const VOICE_SIZE = 0x1bc;
const SYSTEM = [0x10, 0xfc, 0x00, 0x01, 0x00, 0x00]; // 0x47A0C-0x47A11 as backed up

export const PAGES = [
  ...[0x98954, 0x98a75, 0x98b6b, 0x98cef, 0x98e41, 0x98ff2, 0x991fc, 0x994cb, 0x9a2c9].map((at, st) => ({ group: 'common', st, at, set: { 0x47ef1: st } })),
  ...[[0, 0x93996], [2, 0x93eb8], [3, 0x948ac], [5, 0x94b5a]].map(([st, at]) => ({ group: 'vector', st, at, set: { 0x47ef2: st } })),
  // element pages ST 0-9 (7-9: the LFO pages); each after a parameter change for that element (group 2: A / C at
  // pair offset 0, B / D at 16h), so the OS has set the element it edits
  ...[0, 1, 2, 3].flatMap((el) => [0x8a68b, 0x8ad26, 0x8b03b, 0x8b2c6, 0x8b644, 0x8b9da, 0x8bc8e, 0x8bfea, 0x8bfea, 0x8bfea].map((at, st) => ({
    group: 'element', el, st, at, set: { 0x47ef3: st, 0x47ef9: el },
    touch: { group: 2, st: 0, tone: el, addr: el & 1 ? 0x16 : 0x00, at: (el >= 2 ? 0x54 : 0x1a) + (el & 1 ? 0x16 : 0) },
  }))),
  // envelope pages (7F38 = 5, 7EF4 = ST 0-8, table 0873DE): after a group 3 change of the element's EG type byte
  ...[0, 1, 2, 3].flatMap((el) => [0x9cb38, 0x9ccd0, 0x9d0cc, 0x9d3e0, 0x9d9e1, 0x9df5d, 0x9e4d9, 0x9e7d5, 0x9eaa7].map((at, st) => ({
    group: 'envelope', el, st, at, set: { 0x47ef4: st, 0x47ef9: el },
    touch: { group: 3, st: 0, tone: el, addr: el & 1 ? 0x1e : 0x08, at: (el >= 2 ? 0x54 : 0x1a) + (el & 1 ? 0x1e : 0x08) },
  }))),
];

// multi pages (7F38 = 7, 7EF5 = ST 0-11, table 0873EE): ST 0-6 show part 7F30 (group 4 changes at 47D8A + 20h + 9 x
// part), ST 7-11 the multi's common bytes; system pages: the MIDI utility pages (7EF7 = 0-4) and the master pages
export const MULTI = 0x47d8a;
export const MULTI_SIZE = 0xb0;
export const SYSTEM_AT = 0x47a0c;
export const MULTI_PAGES = [0x9a86a, 0x9b0bc, 0x9b2f8, 0x9b4ae, 0x9b655, 0x9b881, 0x9b9ad, 0x9bbbe, 0x9bdb6, 0x9beb7, 0x9bfd6, 0x9c258].flatMap((at, st) =>
  (st <= 6 ? [0, 1] : [0]).map((part) => ({
    group: 'multi', st, part, at, area: 'multi', set: { 0x47ef5: st, 0x47f30: part, 0x47f38: 7 },
    touch: { group: 4, st, tone: part, addr: 0, at: st <= 6 ? 0x20 + 9 * part : 0, area: 'multi' },
  })));
export const SYSTEM_PAGES = [
  ...[0x9529c, 0x953a9, 0x95499, 0x95565, 0x956e5].map((at, st) => ({ group: 'midi', st, at, area: 'system', set: { 0x47ef7: st } })),
  ...[0x94efb, 0x94ff6, 0x950d0].map((at, st) => ({ group: 'master', st, at, area: 'system', set: {} })),
];
const AREAS = { voice: [VOICE, VOICE_SIZE], multi: [MULTI, MULTI_SIZE], system: [SYSTEM_AT, 6] };

export function multiRam() {
  const mu = readFileSync(`${ROOT}re/tg33/backup/tg33_MU_2026-12-07.syx`);
  return MULTI_RAM ??= unpackMulti(mu);
}
let MULTI_RAM = null;
function unpackMulti(mu) {
  // the first multi of the backed-up bank (yamaha-tg33-bulk.js does the same; kept local so this tool runs alone)
  const words = [0x0000, 0x0000, 0x6030, 0x80c0, 0x0301, 0x0c06, 0x3018, 0xc060, 0x0180, 0x0603, 0x180c];
  const out = new Uint8Array(MULTI_SIZE);
  let p = 16;
  for (let i = 0; i < MULTI_SIZE; i++) {
    if ((words[i >> 4] >> (i & 15)) & 1) { out[i] = ((mu[p] & 1) << 7) | (mu[p + 1] & 0x7f); p += 2; } else out[i] = mu[p++];
  }
  return out;
}

export function voiceRam() { return readFileSync(`${ROOT}re/tg33/work_ram_ve.bin`); }

/** A machine with the backed-up voice in the edit buffer, the system bytes, and the edit pointer at it. */
export function machine(ram = voiceRam()) {
  const m = new Tg33Machine();
  m.cpu.br = 0xff;
  SYSTEM.forEach((v, i) => m.poke(0x47a0c + i, v));
  ram.forEach((v, i) => m.poke(VOICE + i, v));
  multiRam().forEach((v, i) => m.poke(MULTI + i, v));
  // the voice being edited: EP:offset at 7EEA / 7EEC
  m.poke(0x47eea, 0x00); m.poke(0x47eeb, 0x04); m.poke(0x47eec, 0x7a); m.poke(0x47eed, 0x12);
  return m;
}

/**
 * Feed the OS's SysEx parser (08C54, after the F0) one message, as the MIDI input does: the parameter changes set the
 * edit state (which element, which page) exactly as on the unit.
 */
export function feed(m, bytes, { maxSteps = 3e6 } = {}) {
  bytes.forEach((b, i) => m.poke(0x50f21 + i, b));
  m.poke(0xff68, 0); m.poke(0xff69, bytes.length);
  m.call(0xb8c54, { br: 0xff }, { maxSteps });
}

/** A parameter change that rewrites one voice byte with its own value: sets the OS's edit state for that page. */
export function touch(m, page) {
  if (!page.touch) return;
  const { group, st, tone, addr } = page.touch;
  const v = m.peek((page.touch.area === 'multi' ? MULTI : VOICE) + page.touch.at);
  feed(m, [0x43, 0x10, 0x26, group, st, tone, addr >> 7, addr & 0x7f, 0x01, 0x7f, v >> 7, v & 0x7f, 0xf7]);
}

/** Draw a page (it then waits in its input loop: stopped after maxSteps). Returns {screen, reads}. */
export function draw(page, { ram, data, poke = {}, maxSteps = 150000 } = {}) {
  const m = machine(ram);
  const [from, size] = AREAS[page.area || 'voice'];
  touch(m, page);
  // a wave change loads the wave's defaults into the element (LFO...): the voice goes back as it was, only the OS's
  // edit state from the parameter change stays
  (ram || voiceRam()).forEach((v, i) => m.poke(VOICE + i, v));
  if (page.area === 'multi') (data || multiRam()).forEach((v, i) => m.poke(MULTI + i, v));
  if (page.area === 'system' && data) data.forEach((v, i) => m.poke(SYSTEM_AT + i, v));
  // 7F37: a parameter change asks the page shown to leave so the main loop redraws; the main loop clears it before
  // it calls the page again
  for (const [a, v] of Object.entries({ 0x47f37: 0, ...page.set, ...poke })) m.poke(Number(a), v);
  m.trace = { from, to: from + size, reads: new Set() };
  let error = null;
  try { m.call(page.at, { br: 0xff }, { maxSteps }); } catch (e) { if (!/no return/.test(e.message)) error = e.message; }
  return { screen: m.screen(), reads: [...m.trace.reads].sort((a, b) => a - b), error, skipped: [...m.skipped.keys()] };
}

const label = (p) => (p.el !== undefined ? `${p.group} ${'ABCD'[p.el]} ST ${p.st}` : p.part !== undefined ? `${p.group} part ${p.part + 1} ST ${p.st}` : `${p.group} ST ${p.st}`);

const ALL = () => [...PAGES, ...MULTI_PAGES, ...SYSTEM_PAGES];
const which = () => (process.argv[4] === 'multi' ? MULTI_PAGES : process.argv[4] === 'system' ? SYSTEM_PAGES : process.argv[4] === 'all' ? ALL() : PAGES);

function pages(out) {
  const res = which().map((p) => ({ ...p, label: label(p), ...draw(p) }));
  for (const r of res) console.log(r.label.padEnd(18), JSON.stringify(r.screen), 'reads', r.reads.map((x) => x.toString(16)).join(' '), r.error || '');
  writeFileSync(out, JSON.stringify(res, null, 1));
}

function sweep(out) {
  const res = [];
  for (const p of which()) {
    const area = p.area || 'voice';
    const base = area === 'voice' ? voiceRam() : area === 'multi' ? multiRam() : Uint8Array.from([0x10, 0xfc, 0x00, 0x01, 0x00, 0x00]);
    const first = draw(p);
    const bytes = {};
    for (const off of first.reads) {
      const vals = {};
      for (let v = 0; v < 256; v++) {
        const d = Uint8Array.from(base);
        d[off] = v;
        vals[v] = draw(p, area === 'voice' ? { ram: d } : { data: d }).screen;
      }
      bytes[off] = vals;
    }
    res.push({ ...p, label: label(p), screen: first.screen, reads: first.reads, bytes });
    console.log(label(p), first.reads.length, 'bytes swept');
  }
  writeFileSync(out, JSON.stringify(res));
}

const [cmd, out] = process.argv.slice(2);
if (cmd === 'pages') pages(out);
else if (cmd === 'sweep') sweep(out);
