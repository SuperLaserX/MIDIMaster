// The VL element (Yamaha's "Current VL Parameter", Table 7 of the EX5 data list: 1387 bytes, 7-bit data,
// address = byte offset as am * 128 + al) as a parameter list, read from the data list text
// (re/ex5/docs/EX5_midi.txt, pdftotext of Yamaha's EX5/5R DATA LIST). Writes js/devices/defs/yamaha-vl-map.js.
//
//   node tools/yamaha/vl_table7.mjs
//
// The data list abbreviates repeated groups: "| | BREAKPOINT/OFFSET 2-6" repeats the lines from the last
// "BREAKPOINT 1" for 2..6, "| | PIPE/STRING LENGTH C#-2 - F#8" the per-key values between C-2 and G8.
// Each entry: [offset, size, kind, min, max, label, group, list]
//   kind 'u' unsigned (size 2: high byte x 128 + low), 's' signed (two's complement in 7 bits for one byte,
//   in 8 / 9 / 10 bits over two bytes), 'note' C-2..G8, 'ctl' controller number (off, 1-95, AT, VELOCITY, PB),
//   'list' named values (list), 'char' a name character, 'res' reserve.

import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const text = readFileSync(`${ROOT}re/ex5/docs/EX5_midi.txt`, 'latin1').split(/\r?\n/);
const start = text.findIndex((l) => l.startsWith('Current VL Parameter'));
const end = text.findIndex((l, i) => i > start && l.startsWith('< Table 8 >'));
const lines = text.slice(start + 3, end);

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KEEP = new Set(['EQ', 'HPF', 'LPF', 'BPF', 'BEF', 'EG', 'BC', 'PB', 'AT', 'NO.', 'C-2', 'G8']);
const title = (s) => s.split(' ').map((w) => (KEEP.has(w) ? w : w.replace(/[A-Z]+/g, (x) => x[0] + x.slice(1).toLowerCase()))).join(' ')
  .replace(/\bNO\./, 'No.').replace(/\(Min\)/, '(min)').replace(/\(Max\)/, '(max)').replace('Pipe/String', 'Pipe/String');

// raw rows: {off, size, data: [lo, hi] as strings, name, desc}
const rows = [];
let cur = null;
const re = /^(?:20 )?([0-9A-F]{2}) ([0-9A-F]{2}) ([12]) (reserve|([0-9A-F]{2}(?: [0-9A-F]{2})?) - ([0-9A-F]{2}(?: [0-9A-F]{2})?) (.*))$/;
for (const l of lines) {
  const s = l.trim();
  if (!s || /^\d+$/.test(s)) continue; // page numbers
  const m = re.exec(s);
  if (m) {
    cur = { off: parseInt(m[1], 16) * 128 + parseInt(m[2], 16), size: +m[3], reserve: m[4] === 'reserve', lo: m[5], hi: m[6], rest: m[7] || '' };
    rows.push(cur);
    continue;
  }
  if (s.startsWith('| |')) { rows.push({ repeat: s.slice(3).trim() }); continue; }
  if (cur) cur.rest += ` ${s}`; // a description continued on the next line
}

// split "NAME DESCRIPTION": the description is the value text (a range "0 - 127", "-64 - +63", "C-2 - G8",
// "32-127(ASCII)", or a list)
function split(rest) {
  const pats = [/^(.*?) (-?\d+ - \+?\d+)$/, /^(.*?) (C-2 - G8)$/, /^(.*?) (32-127\(ASCII\))$/, /^(.*?) (off - 95,AT, ?VELOCITY,PB)$/,
    /^(.*?) (BC,VOLUME|CENTER BASE, ?MINIMUM BASE|OFF\/ON|FIXED\/KEY TRACK|-\/\+|DRIVING POINT, ?FIXED,KEY TRACK|-12dB\/-6dB|SHUT OFF\/THRU|NORMAL,BREATH, ?FLOW,BEAT,SLIT,REED|LPF,BPF,HPF,BEF|DISABLE,ADSR,AR)$/];
  for (const p of pats) { const m = p.exec(rest.trim()); if (m) return [m[1], m[2]]; }
  return [rest.trim(), ''];
}
const hex7 = (s) => s.split(' ').reduce((v, x) => v * 128 + parseInt(x, 16), 0);

// expand the repeats
const out = [];
let lastName = '';
let control = ''; // the current "... CONTROL NO." source name
const groupStart = []; // indices into `out` of the current BREAKPOINT 1 group
function push(r, name, desc) {
  out.push({ off: r.off, size: r.size, reserve: r.reserve, lo: r.lo, hi: r.hi, name, desc, parent: lastName, control });
}
for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  if (r.repeat) {
    const rep = r.repeat;
    const keyed = /^(PIPE\/STRING LENGTH(?: DERIVATIVE)?) C#-2 - F#8$/.exec(rep);
    if (keyed) {
      // per-key values: the C-2 row, then C#-2..F#8 here, then the G8 row (next line)
      const first = out[out.length - 1];
      for (let k = 1; k <= 126; k++) out.push({ ...first, off: first.off + k * first.size, name: `${keyed[1]} ${NOTES[k % 12]}${Math.floor(k / 12) - 2}` });
      continue;
    }
    const m = /(\d+)(?:-(\d+))?$/.exec(rep);
    const from = +m[1], to = +(m[2] || m[1]);
    const group = out.slice(groupStart[0]);
    let off = group[group.length - 1].off + group[group.length - 1].size;
    for (let n = from; n <= to; n++) {
      for (const g of group) {
        out.push({ ...g, off, name: g.name.replace(/ 1$/, ` ${n}`) });
        off += g.size;
      }
    }
    continue;
  }
  const [name, desc] = r.reserve ? ['reserve', ''] : split(r.rest);
  if (/^(BREAKPOINT|OFFSET)/.test(name)) {
    if (/^BREAKPOINT 1$/.test(name)) groupStart.splice(0, 1, out.length);
    push(r, name, desc);
    continue;
  }
  if (/CONTROL NO\.$/.test(name)) control = name.replace(/ CONTROL NO\.$/, '');
  else if (!/^(DEPTH|CURVE|UPPER DEPTH|LOWER DEPTH|MODE)$/.test(name)) control = '';
  if (!/^(DEPTH|CURVE|UPPER DEPTH|LOWER DEPTH|MODE|Q|LEVEL)$/.test(name)) lastName = name;
  push(r, name, desc);
}

// the editor's cards: the data list's sections, by the parameter's name
const SECTIONS = [['ELEMENT NAME', 'Name'], ['PIPE/STRING LENGTH DERIVATIVE', 'Pipe/String Length Derivative (per key)'],
  ['PIPE/STRING LENGTH', 'Pipe/String Length (per key)'], ['BREATH NOISE', 'Breath Noise'], ['THROAT FORMANT', 'Throat Formant'],
  ['DRIVER OUTPUT', 'Outputs and tap'], ['PIPE/STRING OUTPUT', 'Outputs and tap'], ['TAP', 'Outputs and tap'], ['TOTAL AMPLITUDE', 'Outputs and tap'],
  ['PIPE/STRING', 'Pipe/String'], ['DRIVER', 'Driver'], ['CHILD REED', 'Reed'], ['PARENT REED', 'Reed'], ['PRESSURE SENS', 'Reed'],
  ['EMBOUCHURE', 'Embouchure'], ['BEAT', 'Beat'], ['EXCITATION', 'Excitation'], ['MODIFIER', 'Harmonic Enhancer'],
  ['HARMONIC ENHANCER', 'Harmonic Enhancer'], ['DYNAMIC FILTER', 'Dynamic Filter'], ['POST EQ', 'EQ'], ['EQ', 'EQ'],
  ['RESONATOR', 'Resonator'], ['PRESSURE EG', 'Pressure EG'], ['PITCH & EMBOUCHURE EG', 'Pitch & Embouchure EG'],
  ['VIBRATO', 'Vibrato'], ['GROWL', 'Growl'], ['AMPLITUDE & FILTER EG', 'Amplitude & Filter EG'], ['PITCH COMPENSATION', 'Pitch Compensation'],
  ['NOTE', 'Pitch and range'], ['RANDOM PITCH', 'Pitch and range'], ['CROSSFADE', 'Pitch and range'], ['INTERPOLATE', 'Pitch and range']];
function sectionOf(off, parent) {
  if (off >= 10 && off <= 60) return 'Controllers';
  return SECTIONS.find(([p]) => parent.startsWith(p))?.[1] ?? 'Pitch and range';
}

// value kinds
const entries = out.map((x) => {
  let label = x.name;
  const parent = x.parent;
  let group = parent;
  // a breakpoint group after a (MIN) / (MAX) pair or after DECAY and DAMPING scales both: name it by their stem
  if (/^(BREAKPOINT|OFFSET)/.test(x.name)) label = `${title(parent.replace(/\s*\((MIN|MAX)\)$/, '').replace(/^PIPE\/STRING DAMPING$/, 'PIPE/STRING DECAY/DAMPING'))} ${title(x.name)}`;
  else if (x.control && /^(DEPTH|CURVE|UPPER DEPTH|LOWER DEPTH|MODE)$/.test(x.name)) { label = `${title(x.control)} ${title(x.name)}`; group = `${x.control} CONTROL`; }
  else if (/^(Q|LEVEL)$/.test(x.name)) label = `${title(parent)} ${x.name === 'Q' ? 'Q' : 'Level'}`;
  else label = title(x.name);
  if (/CONTROL NO\.$/.test(x.name)) group = `${x.control} CONTROL`;
  if (/^ELEMENT NAME/.test(x.name)) group = 'NAME';
  if (x.reserve) return [x.off, x.size, 'res', 0, 127, `Reserve (byte ${x.off})`, 'Reserve'];
  const d = x.desc;
  let kind = 'u', min, max, list;
  const lo = hex7(x.lo), hi = hex7(x.hi);
  if (/ASCII/.test(d)) { kind = 'char'; min = 32; max = 127; }
  else if (/^C-2 - G8$/.test(d)) { kind = 'note'; min = 0; max = 127; }
  else if (/^off - 95/.test(d)) { kind = 'ctl'; min = 0; max = hi; }
  else if (/^-?\d+ - \+?\d+$/.test(d)) {
    const [a, b] = d.split(' - ').map(Number);
    if (a < 0) {
      // two's complement: 7 bits in one byte; over two bytes as wide as the text's range (-127: 8, -256: 9, -512: 10)
      kind = 's';
      const bits = x.size === 1 ? 7 : Math.ceil(Math.log2(-a)) + 1;
      min = lo - 2 ** bits; max = hi; // the hex range (the text of AMPLITUDE CURVE is cut: "-16 - +1")
      if (min !== a || max !== b) console.log(`data list: ${x.name} hex ${x.lo}-${x.hi} = ${min}..${max}, text ${d}`);
    } else { min = a; max = b; }
    // the hex range is the field's; where the data list's decimal text disagrees (INTERPOLATE SPEED 00-32h '0 - 52'),
    // the larger range is kept (the unit clamps) and the mismatch is listed
    if (kind === 'u' && (a !== lo || b !== hi)) { console.log(`data list: ${x.name} hex ${x.lo}-${x.hi}, text ${d}`); min = Math.min(a, lo); max = Math.max(b, hi); }
  } else if (d) { kind = 'list'; list = d.split(/[,/]/).map((t) => t.trim()); min = 0; max = list.length - 1;
    if (d === '-/+') list = ['-', '+'];
  } else if (lo > hi) {
    // no text (cut by a page break, e.g. PIPE/STRING SHORT LENGTH OFFSET 1 "01 01 - 00 7F"): signed by its hex range
    kind = 's';
    const bits = x.size === 1 ? 7 : Math.floor(Math.log2(lo)) + 1;
    min = lo - 2 ** bits; max = hi;
  } else if (hi === 1) { kind = 'list'; list = ['off', 'on']; min = 0; max = 1; } // "EXTEND CONTROL" (no text in the data list)
  else { min = lo; max = hi; }
  const grp = sectionOf(x.off, parent);
  return list ? [x.off, x.size, kind, min, max, label, grp, list] : [x.off, x.size, kind, min, max, label, grp];
});

// checks: contiguous, 1387 bytes
let at = 0;
for (const e of entries) { if (e[0] !== at) throw new Error(`gap at ${at}: next ${e[0]} ${e[5]}`); at += e[1]; }
if (at !== 1387) throw new Error(`size ${at}`);

// the VL waves (the EX5's VL element "Number": 256 presets, 257-272 the user VL voices), from the data list's
// "VL Wave(Element)" list: their names live on the VL board, not in the main or TG ROM (checked)
const dl = readFileSync(`${ROOT}re/ex5/docs/EX5_DataList_E2.txt`, 'latin1').split(/\r?\n/);
const ws = dl.findIndex((l) => l.startsWith('VL Wave(Element)/'));
const VL_WAVES = [];
for (let i = ws; i < ws + 200; i++) {
  const m = /^\s*(\d+) (.*)$/.exec(dl[i] || '');
  if (!m || +m[1] > 70 || /Assign/.test(m[2])) continue;
  const n = +m[1];
  let rest = m[2];
  let cur = n;
  for (const k of [70, 140, 210, 0]) {
    const mm = k ? new RegExp(`(?:^|\\s)${n + k}\\s`).exec(rest) : null;
    const name = (mm ? rest.slice(0, mm.index) : rest.split(/\s{3,}/)[0]).trim();
    if (!VL_WAVES[cur - 1]) VL_WAVES[cur - 1] = name;
    if (!mm) break;
    rest = rest.slice(mm.index + mm[0].length);
    cur = n + k;
  }
}
if (VL_WAVES.length !== 272 || VL_WAVES.some((x) => !x)) throw new Error(`VL waves: ${VL_WAVES.length}`);

const J = (x) => JSON.stringify(x);
writeFileSync(`${ROOT}js/devices/defs/yamaha-vl-map.js`, `// Generated by tools/yamaha/vl_table7.mjs from Yamaha's EX5/5R data list, Table 7 "Current VL Parameter" (the VL
// element: 1387 bytes of 7-bit data, address = byte offset). Do not edit.
// [offset, size, kind, min, max, label, group, list]: kind 'u' unsigned, 's' signed (two's complement), 'note'
// C-2..G8, 'ctl' controller number (off, 1-95, AT, VELOCITY, PB), 'list', 'char' (name), 'res' reserve. Two-byte
// values are high x 128 + low.
export const VL_SIZE = ${at};
// the VL waves 1-272 (data list "VL Wave(Element)": 1-256 presets, 257-272 the user VL voices as shipped)
export const VL_WAVES = ${J(VL_WAVES)};
export const VL_MAP = [
${entries.map((e) => `  ${J(e)},`).join('\n')}
];
`);
console.log(`${entries.length} parameters, ${at} bytes`);
