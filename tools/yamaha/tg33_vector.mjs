// How the TG33 turns a vector position into the element mix: its level-vector edit page (L.ED, vector ST 2) draws a
// meter beside each of A, B, C, D (LCD custom characters); this runs the page for every X / Y of step 1 and reads
// the meters (the filled rows of each glyph). The detune page (D.ED, ST 5) likewise.
//
//   node tools/yamaha/tg33_vector.mjs level|detune [step] > re/tg33/work/vector_level.json
import { PAGES, machine, touch, voiceRam, VOICE } from './tg33_texts.mjs';

const kind = process.argv[2] || 'level';
const page = PAGES.find((p) => p.group === 'vector' && p.st === (kind === 'level' ? 2 : 5));
const first = kind === 'level' ? 0x90 : 0x126;
const BS = String.fromCharCode(92);

function meters(x, y) {
  const ram = Uint8Array.from(voiceRam());
  ram[0] |= 1; // four elements
  ram[first + 1] = (ram[first + 1] & 0xc0) | x;
  ram[first + 2] = (ram[first + 2] & 0xc0) | y;
  const m = machine(ram);
  touch(m, page);
  ram.forEach((v, i) => m.poke(VOICE + i, v));
  for (const [a, v] of Object.entries({ 0x47f37: 0, ...page.set })) m.poke(Number(a), v);
  try { m.call(page.at, { br: 0xff }, { maxSteps: 200000 }); } catch { /* the page waits for input */ }
  const top = m.screen()[0];
  // the glyph after each element letter: its filled rows (a bar from the bottom)
  const out = {};
  // the meter after each element letter is a bar glyph whose code is its level (0-7; a space is 0): table 82A98h
  const meters = top.slice(top.indexOf('ED ') + 3);
  for (const el of 'ABCD') {
    const i = meters.indexOf(el);
    out[el] = meters.slice(i + 1).startsWith(BS) ? parseInt(meters[i + 2], 16) : 0;
  }
  return { top, screen: m.screen()[1], ...out };
}

const res = [];
for (let x = 0; x <= 62; x += 2) for (let y = 0; y <= 62; y += 2) res.push({ x: x - 31, y: y - 31, ...meters(x, y) });
process.stdout.write(JSON.stringify(res));
