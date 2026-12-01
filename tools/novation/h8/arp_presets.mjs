// SuperNova II arpeggiator preset patterns in the Rack OS 2.0 image (docs/devices/novation-supernova2.md,
// "Arpeggio patterns"). Two tables of 130-byte records (header, then 64 steps of note + gate/velocity byte):
//   mono 3B3EA, 117 records: Arp M 011-127 (record n - 11); header highest note, No of steps; notes 1-12 =
//        the n-th held note (Note ordering; past the notes held, Fill in On wraps round, Off stays on the last)
//   poly 4511A, 128 records: Arp P 000-127 (record n); header No of steps, 0; notes signed semitones
// Arp M 000-010 have no record: the arpeggiator works out UP, DOWN ... RANDOM3 from the held notes (16BC0).
// The OS's own routines: 16B90 (mono: bank M, or a user bank below 064), 18544 (bank, number -> record
// index; the user banks continue both tables: U/V/W mono 117 + n / 181 + n / 245 + n, poly 128 / 192 / 256
// + n - 64), the converters to the SysEx pattern layout 1D840 (mono: header bytes as they are, then per
// step the note and the gate/velocity byte as two nibbles) and 1D8B6 (poly: 0, steps, then note + 40h and
// the two nibbles). Checked in the emulated Rack OS 2.0 (arpeggiator run on M 011, M 020, P 038, P 127:
// reads at 3B3EA + 130 x (n - 11) / 4511A + 130 x n; output notes as above). The same tables are in the
// SuperNova II Keyboard OS 2.0, Nova II OS 2, SuperNova / Nova OS 4.1 and the OS 1.5 images.
//   node tools/novation/h8/arp_presets.mjs [M020 P038 ...]   list patterns (the image is not in git: re/sn2/work/rack20.bin)
//   node tools/novation/h8/arp_presets.mjs --js               write js/devices/defs/novation-supernova2-arp.js
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const RECORD = 130;
export const TABLES = { mono: { at: 0x3b3ea, count: 117, first: 11 }, poly: { at: 0x4511a, count: 128, first: 0 } };
export const BANK_MONO = 76; // Pattern bank values (program byte 240): 76 Mono, 77 Poly, 78-80 User U-W
export const BANK_POLY = 77;

/** The record of preset bank 76 (Arp M) / 77 (Arp P) and pattern number n: {kind, index} or null (M 000-010). */
export function presetRecord(bank, n) {
  const kind = bank === BANK_MONO ? 'mono' : bank === BANK_POLY ? 'poly' : null;
  if (!kind) return null;
  const t = TABLES[kind];
  const i = n - t.first;
  return i >= 0 && i < t.count ? { kind, index: i } : null;
}

/** The raw 130-byte record. */
export function presetBytes(image, kind, i) {
  const a = TABLES[kind].at + RECORD * i;
  return image.subarray(a, a + RECORD);
}

/** A record as the 194-byte SysEx pattern (the OS's converters 1D840 mono / 1D8B6 poly). */
export function recordToPattern(r, kind) {
  const out = new Uint8Array(194);
  if (kind === 'mono') { out[0] = r[0]; out[1] = r[1]; } else { out[0] = 0; out[1] = r[0]; }
  for (let s = 0; s < 64; s++) {
    out[2 + 3 * s] = kind === 'mono' ? r[2 + 2 * s] : (r[2 + 2 * s] + 0x40) & 0xff;
    const g = r[3 + 2 * s];
    out[3 + 3 * s] = g >> 4;
    out[4 + 3 * s] = g & 15;
  }
  return out;
}

function stepsText(p) {
  const steps = [];
  const poly = p[0] === 0 && p[1] > 0 && p.slice(2).some((v, k) => k % 3 === 0 && v >= 28);
  for (let s = 0; s < p[1]; s++) {
    const g = (p[3 + 3 * s] << 4) | p[4 + 3 * s];
    const n = poly ? p[2 + 3 * s] - 64 : p[2 + 3 * s];
    steps.push(g & 0x7f ? `${poly && n >= 0 ? '+' : ''}${n}/${g & 0x7f}${g & 0x80 ? 'g' : ''}` : g & 0x80 ? 'tie' : '.');
  }
  return steps.join(' ');
}

function writeJs(image) {
  const hex = (r) => Buffer.from(r).toString('hex').replace(/(00)+$/, '');
  const recs = (kind) => Array.from({ length: TABLES[kind].count }, (_, i) => `  '${hex(presetBytes(image, kind, i))}',`).join('\n');
  const out = `// SuperNova II / Nova II arpeggiator preset patterns: the 130-byte records of the Rack OS 2.0 (the same in the
// Keyboard OS 2.0, Nova II OS 2 and SuperNova / Nova OS 4.1), written by tools/novation/h8/arp_presets.mjs --js
// (trailing zero bytes left off). Record: mono = highest note, No of steps, then 64 x (note 1-12 = the n-th held
// note, gate/velocity byte); poly = No of steps, 0, then 64 x (signed semitones, gate/velocity byte). The gate/
// velocity byte: bits 0-6 velocity, bit 7 Tie (velocity 0) / Glide. Names: the Supernova II Keyboard manual (OS 2.0),
// "Monophonic / Polyphonic preset patterns"; M 064-127 are printed two lines low there, M 074 as "Walking Up2" (its
// steps are the Dn2 ones). docs/devices/novation-supernova2.md, "Arpeggio patterns".

/** Arp M 000-127; 000-010 have no steps: the arpeggiator works them out from the held notes. */
export const MONO_NAMES = ${JSON.stringify(MONO_NAMES)};
export const POLY_NAMES = ${JSON.stringify(POLY_NAMES)};
/** Arp M 011-127 (record n - 11). */
export const MONO_RECORDS = [
${recs('mono')}
];
/** Arp P 000-127. */
export const POLY_RECORDS = [
${recs('poly')}
];
`;
  const file = join(ROOT, 'js/devices/defs/novation-supernova2-arp.js');
  writeFileSync(file, out.replace(/\n/g, '\r\n'));
  console.log('wrote', file);
}

// Names as the Supernova II Keyboard manual (OS 2.0) prints them (see the header of the generated file).
export const MONO_NAMES = ['UP', 'DOWN', 'UP & DOWN1', 'UP & DOWN2', 'PLAYED', 'WALKINGUP', 'WALKINGDOWN', 'WALKINGPLAYED', 'RANDOM1', 'RANDOM2', 'RANDOM3',
  'TB1', 'TB2', 'TB3', 'TB4', 'TB5', 'TB6', 'TB7', 'TB8', 'TRANCE1', 'TRANCE2', 'TB9', 'TB10 UP', 'TB11 DN', 'TB12 UP/DN', 'TRANCE BASS1', 'TRANCE BASS2',
  'TB13', 'TB14', 'TB15', 'TB16', 'TB17', 'TB18', "80'S 1", 'TB GLIDE1', 'TB19', 'TB GLIDE2', 'TB GLIDE3', 'TB20',
  'Muso 1 Accented', 'Muso 1 Slightly Accented', 'Trill Dn Accented', 'Trill Dn Slightly Accented', 'Trill Up Accented', 'Trill Up Slightly Accented',
  'Trill Dn/Up Accented', 'Trill Dn/Up Slightly Accented', 'Trill Up/Dn Accented', 'Trill Up/Dn Slightly Accented', 'Rave 1 Accented', 'Rave 1 Slightly Accented',
  'Rave 2 Accented', 'Rave 2 Slightly Accented', 'Shimmie Accented', 'Shimmie Slightly Accented', 'Running Up Accented', 'Running Up Slightly Accented',
  'Running Dn Accented', 'Running Dn Slightly Accented', "R'ning Up/Dn Accented", "R'ning Up/Dn Slightly Accented", "R'ning Dn/Up Accented",
  "R'ning Dn/Up Slightly Accented", '3/3 Up Accented', '3/3 Up Slightly Accented', '3/3 Dn Accented', '3/3 Dn Slightly Accented', '3/3 Up/Dn Accented',
  '3/3 Up/Dn Slightly Accented', '9/8 Pattern Accented', '9/8 Pattern Slightly Accented', 'Walking Up2 Accented', 'Walking Up2 Slightly Accented',
  'Walking Dn2 Accented', 'Walking Dn2 Slightly Accented', 'Walk Up/Dn2 Accented', 'Walk Up/Dn2 Slightly Accented', 'Walk Dn/Up2 Accented',
  'Walk Dn/Up2 Slightly Accented', 'Walk3 Up Accented', 'Walk3 Up Slightly Accented', 'Walk3 Dn Accented', 'Walk3 Dn Slightly Accented',
  'House 1 Accented', 'House 1 Slightly Accented', 'Walk Accented', 'Walk Slightly Accented', 'MUSO 2 Accented', 'MUSO 2 Slightly Accented',
  'Shuffle Accented', 'Shuffle Slightly Accented', "80's 2 Accented", "80's 2 Slightly Accented", "80's 3 Accented", "80's 3 Slightly Accented",
  "C52's Accented", "C52's Slightly Accented", "C52's Variation Accented", "C52's Variation Slightly Accented", 'Walking up 1 Accented',
  'Walking up 1 Slightly Accented', 'Walking Dn 1 Accented', 'Walking Dn 1 Slightly Accented', 'Walking Up/Dn Accented', 'Walking Up/Dn Slightly Accented',
  'Walking Dn/Up Accented', 'Walking Dn/Up Slightly Accented', 'Techno Accented', 'Techno Slightly Accented', 'Techno Accented', 'Techno Slightly Accented',
  'UPUPUPDN', 'UPUPDNUP', 'UPDNUPUP', 'DNUPUPUP', 'DNDNUPUP', 'DNDNDNUP', 'DNDNUPDN', 'DNUPDNDN', 'UPDNDNDN', 'UPDNDNUP', 'DNUPUPDN',
  'HARM UP1', 'HARM UP2', 'HARM UP3', 'HARM DN 1', 'HARM DN2', 'HARM DN3'];
export const POLY_NAMES = ['Bass Trance 1', '303 Trance 1', '303 Trance 1v1', '303 Trance 2', 'Bass Trance 2', '303 Trance 3', '303 Trance 3v1', '303 Trance 4',
  '303 Trance 4v1', '303 Trance 5', 'UP DN Variation', '303 Trance 6', 'Minor UP DN', 'Bleep 1', 'Bleep 2', 'Bleep 3', 'Bleep 4', 'Bleep 4v1', 'Bleep 5',
  'Bleep 6', 'UP DN Runner', 'Bleep 7', 'Bleep 8', 'Bleep 9', '303 Trance 7', 'Bleep 10', 'Bleep 11', 'Bleep 12', '303 Trance 8', '303 Trance 9',
  '303 Trance 10', 'Bleep 13', '303 Trance 11', 'Bleep 14', '303 Trance 12', '303 Trance 12v1', '303 Trance 12v2', '303 Trance 12v3', 'Bass Trance 3',
  'Bass Trance 4', 'NAG1', 'NAG2', 'NAG3', 'NAG4', 'NAG5', 'NAG6', 'NAG7', 'NAG8', 'NAG9', 'DNDNDNUP', 'DNDNUPDN', 'DNDNUPDN2', 'DNDNUPUP', 'DNUPDNDN',
  'DNUPUPUP', 'UPDNDNDN', 'UPDNUPUP', 'UPUPDNDN', 'UPUPDNUP', 'UPUPUPDN', 'BASS1', 'BASS2', 'BASS3', 'BASS4', 'BASS5', 'BASS6', 'BASS7', 'BASS8', 'BASS9',
  'BASS10', 'BASS11', 'BASS12', 'BASS13', 'BASS14', 'BASS15', 'BASS16', 'BASS17', 'BASS18', 'BASS19', 'BASS20', 'TECHNO1', 'TECHNO2', 'TECHNO3', 'TECHNO4',
  'TECHNO5', 'TECHNO6', 'TECHNO7', 'TECHNO8', 'TECHNO9', 'TECHNO10', 'TECHNO11', 'TECHNO12', 'TECHNO13', 'TECHNO14', 'TECHNO15', 'TECHNO 16', 'TECHNO 17',
  'TECHNO 18', 'D-D-DAA', 'D-D-DAA2', 'DADADADA', 'DADADA2', 'OHH', 'CHH', 'BD', 'Bass lick', 'Octave Pulse', 'Kinetik 10', 'Kinetik 11', 'Kinetik 12',
  'Kinetik 13', 'Kinetik 14', 'Kinetik 15', 'Kinetik 16', 'Kinetik 17', 'Kinetik 18', 'Kinetik 19', 'Kinetik 20', 'Kinetik 21', 'Kinetik 22', 'Kinetik 23',
  'Kinetik 24', 'Kinetik 25', 'Kinetik 26', 'Kinetik 27', 'Kinetik 28', 'Kinetik 29', 'Kinetik 30'];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const image = readFileSync(join(ROOT, 're/sn2/work/rack20.bin'));
  if (MONO_NAMES.length !== 128 || POLY_NAMES.length !== 128) throw new Error(`names: ${MONO_NAMES.length} mono, ${POLY_NAMES.length} poly`);
  const args = process.argv.slice(2);
  if (args.includes('--js')) writeJs(image);
  else {
    const list = args.length ? args : [...Array.from({ length: 128 }, (_, n) => `M${n}`), ...Array.from({ length: 128 }, (_, n) => `P${n}`)];
    for (const a of list) {
      const bank = a[0].toUpperCase() === 'M' ? BANK_MONO : BANK_POLY;
      const n = Number(a.slice(1));
      const rec = presetRecord(bank, n);
      const name = (bank === BANK_MONO ? MONO_NAMES : POLY_NAMES)[n];
      const label = `${bank === BANK_MONO ? 'M' : 'P'}${String(n).padStart(3, '0')} ${name}`;
      if (!rec) { console.log(`${label}: worked out from the held notes (no record)`); continue; }
      const p = recordToPattern(presetBytes(image, rec.kind, rec.index), rec.kind);
      console.log(`${label} (${rec.kind} record ${rec.index}): ${p[1]} steps: ${stepsText(p)}`);
    }
  }
}
