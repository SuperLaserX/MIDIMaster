// The Prophet 2000 / 2002 OS's own value texts: every parameter of the panel matrix (66, the tables at D92C-DB7E in
// v4.3B) selected and set to each of its values through the OS's display routine (the main loop's call at 98F4:
// A = the value, X = its panel slot 5CFE + n, Y = the current sound, 5246 = 83h so the routine stores it), then the
// 7-segment display read from RAM (523C right digit, 523D left digit, 523E the sign / "1" column) and the RAM bytes the
// routine wrote (where each parameter lives: the current sound, preset or map record). Writes
// re/sequential/prophet2000/texts-<rom>.json; docs/devices/seq-prophet2000.md "Value texts".
//
//   node tools/sequential/p2k_texts.mjs [rom file] [out.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { Prophet2000 } from './p2k_emu.mjs';

const SEG = {
  0x3f: '0', 0x06: '1', 0x5b: '2', 0x4f: '3', 0x66: '4', 0x6d: '5', 0x7d: '6', 0x07: '7', 0x7f: '8', 0x67: '9', 0x6f: '9',
  0x77: 'A', 0x7c: 'b', 0x39: 'C', 0x58: 'c', 0x5e: 'd', 0x79: 'E', 0x71: 'F', 0x3d: 'G', 0x76: 'H', 0x74: 'h', 0x30: 'I',
  0x10: 'i', 0x0e: 'J', 0x1e: 'J', 0x38: 'L', 0x54: 'n', 0x37: 'M', 0x5c: 'o', 0x73: 'P', 0x50: 'r', 0x78: 't', 0x31: 'T',
  0x3e: 'U', 0x1c: 'u', 0x6e: 'y', 0x40: '-', 0x00: ' ', 0x08: '_', 0x48: '=', 0x46: '-1', // -1: the octave below C0 (A447)
};
const SIGN = { 0x00: '', 0x06: '1', 0x08: '-', 0x0e: '-1', 0x38: '+', 0x3e: '+1', 0x30: '+' };
/** The display as text: the sign / "1" column, then the two digits (a decimal point as "."). */
export function displayText([sg, l, r]) {
  const ch = (b) => (SEG[b & 0x7f] ?? `[${(b & 0x7f).toString(16)}]`) + (b & 0x80 ? '.' : '');
  return `${SIGN[sg] ?? `[${sg.toString(16)}]`}${ch(l)}${ch(r)}`.replace(/^ +/, '').replace(/ +$/, '') || ' ';
}

/** Find the parameter tables (three byte tables then the word tables) by their v4.3B contents' shape. */
export function findTables(rom) {
  // the EXECUTE table's entries for 0..2 and the display table: search the word table whose entries all point at ROM
  // routines and whose 66 * 2 bytes later another 66-entry table of 7-segment text pointers follows
  const w = (a) => (rom[a - 0x8000] << 8) | rom[a - 0x8000 + 1];
  for (let t = 0x9000; t < 0xf000; t++) {
    // byte tables: class, min, max; max of SOUND NUMBER = 10h, its min 1, RATE max 3, KEYBOARD MODE max 8
    if (rom[t - 0x8000 + 66] !== 0x01 || rom[t - 0x8000 + 132] !== 0x10) continue;
    if (rom[t - 0x8000 + 132 + 3] !== 0x03 || rom[t - 0x8000 + 132 + 21] !== 0x08 || rom[t - 0x8000 + 132 + 25] !== 0x08) continue;
    const words = t + 198;
    const disp = words + 132, text = disp + 132, exec = text + 132;
    if (w(disp) < 0x9000 || w(text) < 0x9000 || w(exec) < 0x9000) continue;
    return { cls: t, min: t + 66, max: t + 132, value: words, disp, text, exec };
  }
  return null;
}

export function captureTexts(rom, { words = 0x80000, pokes = [], only = null } = {}) {
  const T = findTables(rom);
  const b = (a) => rom[a - 0x8000];
  const w = (a) => (rom[a - 0x8000] << 8) | rom[a - 0x8000 + 1];
  const p = new Prophet2000(rom, { words });
  p.powerOn();
  for (const [a, v] of pokes) p.poke(a, v); // a context: 5264 = 1 map scaling (MAP NUMBER's EXECUTE), a sampled sound...
  const base = p.ram.slice();
  const cpu0 = { ...p.cpu };
  const out = [];
  for (let n = 0; n < 66; n++) {
    if (only && !only.includes(n)) continue;
    const lo = b(T.min + n), hi = b(T.max + n);
    const routine = w(T.disp + 2 * n);
    const values = [];
    for (let v = lo; v <= hi; v++) {
      p.ram.set(base);
      p.poke(0x5225, n);
      p.poke(0x5cfe + n, v);
      p.poke(0x5246, 0x83);
      const r = p.call(routine, { a: v, x: 0x5cfe + n, y: p.peek16(0x5220) }, 300000);
      const wrote = [];
      for (let a = 0x5000; a < 0x8000; a++) if (p.ram[a] !== base[a] && a !== 0x5246 && a !== 0x5225 && !(a >= 0x5100 && a < 0x5210)) wrote.push([a, p.ram[a]]);
      values.push({ v, text: displayText(p.display()), raw: p.display(), done: r.done, wrote });
    }
    out.push({ n, cls: b(T.cls + n), min: lo, max: hi, routine, valueSlot: w(T.value + 2 * n), text: w(T.text + 2 * n), exec: w(T.exec + 2 * n), values });
  }
  Object.assign(p.cpu, cpu0);
  return { tables: T, params: out, records: { sound: p.peek16(0x5220), preset: p.peek16(0x5247), map: p.peek16(0x524b) } };
}

if (process.argv[1]?.endsWith('p2k_texts.mjs')) {
  const file = process.argv[2] || 're/sequential/prophet2000/work/p2000_43b.bin';
  const ctx = process.argv[4] || '';
  // contexts: 'map' = map scaling (5264 = 1, MAP NUMBER's EXECUTE); 'sampled' = sound 1 sampled (SAMSTAT 31h, its
  // memory 0-07FFFF... short positions) so the sample, loop and map building parameters show their values
  const S = 0x534a;
  const pos = [[23, 0x000040], [26, 0x000100], [29, 0x000400], [32, 0x000500], [35, 0x000600], [38, 0x000700], [41, 0x0007ff]];
  const pokes = ctx === 'map' ? [[0x5264, 1]] : ctx === 'sampled' ? [[S + 44, 0x31], ...pos.flatMap(([o, a]) => [[S + o, a >> 16], [S + o + 1, (a >> 8) & 255], [S + o + 2, a & 255]])] : [];
  const res = captureTexts(readFileSync(file), { pokes });
  const outFile = process.argv[3] || `re/sequential/prophet2000/texts-${file.split(/[\\/]/).pop().replace(/\.bin$/i, '')}${ctx ? `-${ctx}` : ''}.json`;
  writeFileSync(outFile, JSON.stringify(res, null, 0));
  for (const q of res.params) {
    const texts = q.values.map((x) => x.text);
    const where = [...new Set(q.values.flatMap((x) => x.wrote.map(([a]) => a.toString(16))))].join(',');
    console.log(`${String(q.n).padStart(2)} ${q.min}-${q.max} [${where}] ${texts.length > 14 ? `${texts.slice(0, 6).join(' ')} ... ${texts.slice(-4).join(' ')}` : texts.join(' ')}`);
  }
  console.log('tables', Object.entries(res.tables).map(([k, v]) => `${k} ${v.toString(16)}`).join(' '), 'records', JSON.stringify(res.records));
}
