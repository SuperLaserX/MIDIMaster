// MiniFreak 5.0.1: a preset (3424 bytes) as the unit keeps it, and its settings: where each value stands, its number for a
// live change, and the unit's own words for it (arturia-minifreak-texts.js). Travels over its USB link only.

import { named } from '../../core/model/memmap.js';
import * as T from './arturia-minifreak-texts.js';
import { PRESET_BYTES as SIZE, SETTING_IDS } from './arturia-minifreak-protocol.js';

export const STEPS = 64;
export const AT = { number: 0, mark: 2, state: 3, check: 4, name: 8, designer: 0x16, category: 0x24, comment: 0x3b, values: 0x80 };
export const NAME = 13; // the bytes for it; the last one ends the text
// value groups: [first number, how many, place of number 0, bytes each]
const GROUPS = { 1: [1, 223, 0x080, 2], 2: [0, 31, 0x240, 2], 4: [0, 54, 0x27e, 2], 5: [0, 35, 0x2ea, 2], 6: [0, STEPS * 24, 0x330, 1], 8: [0, STEPS * 6, 0x930, 2], 3: [0, 132, 0xc30, 2] };
const [SYN, FX, SHP, CTRL, SEQ, STEP, AUTO] = [1, 2, 3, 4, 5, 6, 8].map((g) => g << 12);

const word = (d, o) => ((d[o] | (d[o + 1] << 8)) << 16) >> 16;
const put = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
/** Place of value `id` in a preset, or -1. */
export function placeOf(id) { const g = GROUPS[id >> 12], n = id & 0xfff; return g && n >= g[0] && n < g[0] + g[1] ? g[2] + n * g[3] : -1; }
export const valueOf = (d, id) => { const o = placeOf(id); return id >> 12 === 6 ? d[o] : word(d, o); };
export const putValue = (d, id, v) => { const o = placeOf(id); if (o < 0) return false; if (id >> 12 === 6) d[o] = v & 255; else put(d, o, v); return true; };
/** The values that differ: [[id, value]...], for live changes. */
export function differences(from, to) {
  const out = [];
  for (const [g, [first, count, base, size]] of Object.entries(GROUPS)) {
    for (let n = first; n < first + count; n++) { const o = base + n * size; if (from[o] !== to[o] || (size === 2 && from[o + 1] !== to[o + 1])) { const id = (Number(g) << 12) | n; out.push([id, valueOf(to, id)]); } }
  }
  return out;
}

const unrle = (s) => Uint8Array.from(s.split(' ').flatMap((x) => { const [b, n] = x.split('*'); return Array(Number(n ?? 1)).fill(parseInt(b, 16)); }));
/** A preset ready for the unit: its number, the mark of a filled place and the checksum. */
export function sealed(d, number = d[0] | (d[1] << 8)) {
  const x = Uint8Array.from(d);
  x[0] = number & 255; x[1] = number >> 8; x[2] = 0x17; x[3] = 0x41; x[4] = 0;
  x[4] = x.reduce((a, b) => a ^ b, 0x9f);
  return x;
}
export const checkOk = (d) => d.length === SIZE && d[2] === 0x17 && d.reduce((a, b) => a ^ b, 0x9f) === 0;
export const initPreset = () => sealed(unrle(T.INIT), 0);
/** A place nothing was stored in: the unit gives its starting preset for it. */
export const isEmpty = (d) => d[AT.state] !== 0x41;
/** The same sound: everything but the number, the filled mark and the checksum. */
export const sameSound = (a, b) => a?.length === b?.length && a.every((x, i) => x === b[i] || i < 2 || i === 3 || i === 4);
export const isPreset = (d) => d?.length === SIZE && d[2] === 0x17;

// ------------------------------------------------------------------ the unit's texts for a value
const tables = T.TABLES.map(([first, starts, texts]) => ({ first, starts, texts }));
function runs(n) {
  const t = tables[n];
  if (t.list) return t.list;
  let words;
  if (typeof t.texts === 'string') words = t.texts.split('|'); else {
    const [a, step, dec, unit, count] = t.texts; const d = Math.abs(dec);
    words = Array.from({ length: count }, (_, i) => { const x = ((a + i * step) / 10 ** d).toFixed(d); return `${dec < 0 ? String(Number(x)) : x}${unit}`; });
  }
  let at = [];
  const even = /^(\d+):(\d+)$/.exec(t.starts);
  if (even) at = words.map((_, k) => (k ? Math.ceil((k * 32768 - Number(even[2])) / Number(even[1])) : t.first)); else {
    let v = t.first; at.push(v);
    for (const x of t.starts.split(' ')) { const [gap, times] = x.split('*').map((q) => parseInt(q, 36)); for (let i = 0; i < (times ?? 1); i++) at.push(v += gap); }
  }
  const twice = new Set(words).size < words.length; // a text on both sides of the middle (Raster's Start) gets its side
  t.list = words.map((x, i) => [at[i], i + 1 < words.length ? at[i + 1] - 1 : 32767, twice && words.indexOf(x) !== words.lastIndexOf(x) ? `${x} ${words.indexOf(x) === i ? 'left' : 'right'}` : x]);
  return t.list;
}
const find = (list, v) => { let a = 0, b = list.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (list[m][0] <= v) a = m; else b = m - 1; } return a; };
export const indexOf = (n, v) => find(runs(n), v);
export const textOf = (n, v) => (v < tables[n].first ? `-${runs(n)[find(runs(n), -v)][2]}` : runs(n)[find(runs(n), v)][2]);
/** The value the unit itself stores for choice i of n. */
const choice = (i, n) => Math.floor((i * 32767 + ((n - 1) >> 1)) / (n - 1));
const inside = (list, i) => { const v = choice(i, list.length); return v >= list[i][0] && v <= list[i][1] ? v : i === 0 ? Math.max(0, list[i][0]) : (list[i][0] + list[i][1] + 1) >> 1; };
const number = (s) => { const m = /([+-]?\d+(?:\.\d+)?)\s*(ms)?/i.exec(s); return m ? Number(m[1]) * (m[2] ? 0.001 : 1) : null; };
/** The value for a typed text: the same text, else the nearest number. */
export function valueFrom(n, typed) {
  const t = String(typed).trim().toLowerCase(); const list = runs(n);
  const i = list.findIndex((x) => x[2].toLowerCase() === t);
  if (i >= 0) return inside(list, i);
  const want = number(t);
  if (want === null) return null;
  const side = /right|wavefold/.exec(t)?.[0] ?? /left|soft/.exec(t)?.[0];
  let best = null;
  list.forEach((x, k) => { const v = number(x[2]); if (v === null || (side && !x[2].toLowerCase().includes(side))) return; const e = Math.abs(v - want); if (!best || e < best[0]) best = [e, k]; });
  return best && inside(list, best[1]);
}

// ------------------------------------------------------------------ builders
const LIST = 40; // so many texts or fewer: a list
const hex = (id) => id.toString(16).padStart(4, '0');
const base = (id, section, group, label, more) => ({ key: `p${hex(id)}`, id, offset: placeOf(id), size: 2, littleEndian: true, signed: true, min: 0, max: 32767, section, group, label, ...more });
/** A value whose name and texts follow others: shown(d) -> [label, table] or null (not used now). */
const follows = (id, section, group, label, shown, more = {}) => base(id, section, group, label, {
  knobScale: 'raw', control: 'knob', ...more,
  dynamic: (d, ctx) => {
    const s = shown(d, ctx);
    if (!s) return { hidden: true };
    const [name, n] = s; const list = runs(n); const v = valueOf(d, id);
    if (list.length <= LIST && tables[n].first >= 0) { const now = find(list, v); return { label: name || label, control: 'list', options: list.map((x, i) => [i === now ? v : inside(list, i), x[2]]) }; }
    return { label: name || label, format: (x) => textOf(n, x), parse: (t) => valueFrom(n, t) };
  },
});
const knob = (id, section, group, label, n, more) => base(id, section, group, label, { knobScale: 'raw', control: 'knob', min: tables[n].first, format: (v) => textOf(n, v), parse: (t) => valueFrom(n, t), ...more });
/** A list: the choice's number in the list, stored as the unit stores it. */
const list = (id, section, group, label, n, more) => {
  const r = runs(n); const o = placeOf(id);
  return base(id, section, group, label, { options: named(r.map((x) => x[2])), get: (d) => find(r, word(d, o)), set: (d, i) => { if (find(r, word(d, o)) !== i) put(d, o, inside(r, i)); }, ...more });
};
/** `texts` for choices the unit counts itself: floor((v * n + small) / 32768). */
const counted = (texts) => ({ of: (v) => Math.max(0, Math.min(texts.length - 1, Math.floor((v * texts.length + ((texts.length - 1) >> 1)) / 32768))), at: (i) => choice(i, texts.length) });
const words = (id, section, group, label, texts, more) => {
  const c = counted(texts); const o = placeOf(id);
  return base(id, section, group, label, { options: named(texts), get: (d) => c.of(word(d, o)), set: (d, i) => { if (c.of(word(d, o)) !== i) put(d, o, c.at(i)); }, ...more });
};
const ONOFF = ['Off', 'On'];
const steps = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const plus = (v) => (v > 0 ? `+${v}` : String(v));
/** A value of the Sound Edit menu, by the unit's own name. */
const menu = (id, section, group, label, more) => { const [name, n] = T.MENU[{ 1: 'syn', 2: 'fx', 3: 'shape', 4: 'ctrl' }[id >> 12]][id & 0xfff]; return runs(n).length <= LIST ? list(id, section, group, label ?? name, n, more) : knob(id, section, group, label ?? name, n, more); };
const one = (id, section, group, key, label, more) => { const [name, n] = T.ONE[key]; return runs(n).length <= LIST && tables[n].first >= 0 ? list(id, section, group, label ?? name, n, more) : knob(id, section, group, label ?? name, n, more); };

const isOn = (d, id) => counted(ONOFF).of(valueOf(d, id)) === 1;
const pick = (d, id, n) => Math.max(0, Math.min(n - 1, Math.floor((valueOf(d, id) * n + ((n - 1) >> 1)) / 32768)));

// ------------------------------------------------------------------ oscillators and effects
const OSCS = [T.OSC1, T.OSC2].map((l) => l.map((x) => (x[0] === 'Dummy' ? null : x)));
export const oscOf = (d, k) => OSCS[k][pick(d, SYN + (k ? 13 : 3), OSCS[k].length)];
const oscillator = (k) => {
  const id = SYN + (k ? 10 : 0), g = `Osc ${k + 1}`, list_ = OSCS[k]; const real = list_.flatMap((x, i) => (x ? [[i, x[0]]] : []));
  const c = counted(list_); const o = placeOf(id + 3);
  const filter = (d) => k && /Filter|FM \/ RM|Destroy/.test(oscOf(d, 1)?.[0] ?? '');
  return [
    base(id + 3, 'sound', g, 'Type', { options: real, relayout: true, get: (d) => c.of(word(d, o)), set: (d, i) => { if (c.of(word(d, o)) !== i) put(d, o, c.at(i)); } }),
    words(id + 1, 'sound', g, 'Coarse', steps(97, (i) => `${plus(i - 48)} st`), { min: -32767, get: (d) => Math.trunc((word(d, placeOf(id + 1)) * 49) / 32768) + 48, set: (d, i) => { if (Math.trunc((word(d, placeOf(id + 1)) * 49) / 32768) + 48 !== i) put(d, placeOf(id + 1), Math.round(((i - 48) * 32767) / 48)); } }),
    base(id + 2, 'sound', g, 'Fine', { min: -50, max: 50, control: 'knob', format: (v) => `${plus(v)} cents`, signed: false, get: (d) => Math.trunc((word(d, placeOf(id + 2)) * 51) / 32768), set: (d, v) => { if (Math.trunc((word(d, placeOf(id + 2)) * 51) / 32768) !== v) put(d, placeOf(id + 2), Math.round((v * 32767) / 50)); } }),
    ...[0, 1, 2].map((i) => follows(id + 4 + i, 'sound', g, ['Wave', 'Timbre', 'Shape'][i], (d) => oscOf(d, k)?.[1 + i] ?? null)),
    knob(id + 10, 'sound', g, 'Volume', T.ONE.volume1[1], { dynamic: (d) => ({ label: filter(d) ? 'Dry/Wet' : 'Volume' }) }),
    menu(SYN + 189 + k, 'sound', g, 'Mod Quant'),
  ];
};
const ONCE = [[3], [4], [9], [11, 12]]; // reverb, delay, multi comp and the vocoders: one slot each
const fxType = (d, s) => pick(d, FX + 9 * s + 1, T.FX.length);
const effect = (s) => {
  const id = FX + 9 * s, g = `FX ${s + 1}`; const names = T.FX.map((x) => x[0]);
  const presetOf = (d) => { const p = T.FX[fxType(d, s)]; return p[1].length ? pick(d, id + 5, p[1].length) : 0; };
  return [
    words(id, 'fx', g, 'Effect', ONOFF),
    words(id + 1, 'fx', g, 'Type', names, {
      relayout: true, after: (d) => { put(d, placeOf(id + 5), 0); },
      dynamic: (d) => { const used = [0, 1, 2].filter((x) => x !== s).map((x) => fxType(d, x)); const gone = ONCE.filter((l) => used.some((t) => l.includes(t))).flat(); const now = fxType(d, s); return { options: names.flatMap((x, i) => (i !== now && gone.includes(i) ? [] : [[i, x]])) }; },
      help: 'Reverb, Delay, Multi Comp and the vocoders run in one slot only',
    }),
    base(id + 5, 'fx', g, 'Preset', {
      options: named(T.FX[0][1]), relayout: true, get: (d) => presetOf(d), set: (d, i) => { const n = T.FX[fxType(d, s)][1].length; if (n > 1 && presetOf(d) !== i) put(d, placeOf(id + 5), choice(i, n)); },
      dynamic: (d) => { const p = T.FX[fxType(d, s)][1]; return p.length ? { options: named(p) } : { hidden: true }; },
    }),
    ...[0, 1, 2].map((i) => follows(id + 2 + i, 'fx', g, ['Time', 'Intensity', 'Amount'][i], (d) => T.FX[fxType(d, s)][2][presetOf(d)]?.[i] ?? null)),
  ];
};

// ------------------------------------------------------------------ what the matrix, the macros and the sequencer can move
const SOURCES = ['CycEnv', 'Env', 'LFO 1', 'LFO 2', 'Velo/AT', 'Wheel', 'Keyb'];
const COLUMNS = ['Pitch', 'Wave', 'Timbre', 'Cutoff'];
const NAMES = {
  0x10c4: 'Pitch 1', 0x1003: 'Osc 1 Type', 0x1004: 'Osc 1 Wave', 0x1005: 'Osc 1 Timbre', 0x1006: 'Osc 1 Shape', 0x100a: 'Osc 1 Volume',
  0x10c5: 'Pitch 2', 0x100d: 'Osc 2 Type', 0x100e: 'Osc 2 Wave', 0x100f: 'Osc 2 Timbre', 0x1010: 'Osc 2 Shape', 0x1014: 'Osc 2 Volume',
  0x1015: 'Glide', 0x1018: 'Filter Type', 0x1019: 'Cutoff', 0x101a: 'Resonance', 0x101b: 'Filter Env Amt', 0x101c: 'VCA',
  0x101d: 'Attack', 0x101e: 'Decay', 0x101f: 'Sustain', 0x1020: 'Release',
  0x1026: 'CycEnv Mode', 0x1027: 'CycEnv Rise', 0x1028: 'CycEnv Fall', 0x1029: 'CycEnv Hold / Sustain', 0x102a: 'CycEnv Rise Curve', 0x102b: 'CycEnv Fall Curve', 0x10c9: 'CycEnv AM',
  0x102f: 'LFO1 Wave', 0x1030: 'LFO1 Rate', 0x1031: 'LFO1 Sync', 0x10c7: 'LFO1 AM', 0x1036: 'LFO2 Wave', 0x1037: 'LFO2 Rate', 0x1038: 'LFO2 Sync', 0x10c8: 'LFO2 AM',
  0x103d: 'Macro 1', 0x103e: 'Macro 2', 0x1052: 'Uni Spread', 0x10c0: 'Vib AM', 0x10ca: 'Vib Rate',
  ...Object.fromEntries([0, 1, 2].flatMap((s) => ['Time', 'Intensity', 'Amount'].map((x, i) => [FX + 9 * s + 2 + i, `FX ${s + 1} ${x}`]))),
};
const WHEELS = { 0x3000: 'Mod Wheel', 0x3001: 'Pitch Bend' };
const cellId = (row, col) => (col < 4 ? 0x60 + row * 4 + col : 0x7c + row * 9 + col - 4);
const CELLS = SOURCES.flatMap((_, r) => steps(13, (c) => [0x1000 | cellId(r, c), r, c]));
/** A stored destination in words: group << 12 | number (1 synth, 2 effects, 3 controls). */
export function targetName(code) {
  if (!code) return '-Empty-';
  const cell = CELLS.find((x) => x[0] === code);
  if (cell) return `${SOURCES[cell[1]]} > ${COLUMNS[cell[2]] ?? `Assign ${cell[2] - 3}`} amount`;
  const own = { 1: T.NAMES.syn, 2: T.NAMES.fx, 3: T.NAMES.ctrl }[code >> 12]?.[code & 0xfff];
  return NAMES[code] ?? WHEELS[code] ?? (own || `Parameter ${code.toString(16).toUpperCase()}`);
}
const ORDER = [0, ...Object.keys(NAMES).map(Number), ...CELLS.map((x) => x[0])];
const target = (id, section, group, label, codes = ORDER, more = {}) => {
  const o = placeOf(id); const all = codes.map((c) => [c, targetName(c)]);
  return base(id, section, group, label, {
    signed: false, max: 65535, options: all, relayout: true, generator: false, ...more,
    dynamic: (d) => { const v = word(d, o) & 0xffff; return codes.includes(v) ? {} : { options: [...all, [v, targetName(v)]] }; },
  });
};
const PITCH = new Set([0x10c4, 0x10c5]);
const round = (v, n, half) => Math.trunc((v * n + Math.sign(v) * half) / 32768);
/** An amount as the unit shows it: semitones on a pitch, else percent. */
export const amountText = (v, pitch) => (pitch ? `${plus(Number((round(v, 6001, 3000) / 100).toFixed(2)))} st` : `${plus(Number((round(v, 1001, 500) / 10).toFixed(1)))} %`);
const amountFrom = (t, pitch) => { const n = number(t); return n === null ? null : Math.max(-32767, Math.min(32767, Math.round((n * 32767) / (pitch ? 60 : 100)))); };
const amount = (id, section, group, label, pitchOf, more) => base(id, section, group, label, {
  min: -32767, control: 'knob', knobScale: 'raw', ...more,
  dynamic: (d) => { const p = pitchOf(d); return { ...(more?.name ? { label: more.name(d) } : {}), format: (v) => amountText(v, p), parse: (t) => amountFrom(t, p) }; },
});
const assignOf = (d, n) => valueOf(d, SYN + 0x57 + n) & 0xffff;
const matrix = CELLS.map(([id, r, c]) => amount(id, 'matrix', 'Matrix', `${SOURCES[r]} > ${COLUMNS[c] ?? `Assign ${c - 3}`}`, (d) => (c < 4 ? c === 0 : PITCH.has(assignOf(d, c - 4))), { name: (d) => `${SOURCES[r]} > ${COLUMNS[c] ?? (assignOf(d, c - 4) ? targetName(assignOf(d, c - 4)) : `Assign ${c - 3}`)}` }));
const macro = (k) => [
  knob(SYN + 61 + k, 'matrix', `Macro ${k + 1}`, 'Value', T.ONE.volume1[1]),
  ...steps(4, (i) => [target(SYN + 63 + 4 * k + i, 'matrix', `Macro ${k + 1}`, `Moves ${i + 1}`), amount(SYN + 71 + 4 * k + i, 'matrix', `Macro ${k + 1}`, `Amount ${i + 1}`, (d) => PITCH.has(valueOf(d, SYN + 63 + 4 * k + i) & 0xffff))]).flat(),
];

// ------------------------------------------------------------------ play: arpeggiator, sequencer, chord, scale
const DIV = runs(T.ONE.division[1]).map((x) => x[2]);
const ARP = ['Up', 'Down', 'UpDown', 'Random', 'Walk', 'Pattern', 'Order', 'Poly'];
const flag = (id, label, more) => words(id, 'play', 'Arpeggiator', label, ONOFF, more);
export const seqLength = (d) => pick(d, SEQ + 5, 64) + 1;
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
const play = [
  words(SEQ, 'play', 'Arp / Seq', 'Mode', ['Off', 'Arp', 'Seq', 'Arp + Seq'], { help: 'The unit\'s own buttons select Arp or Seq, never both' }),
  one(SEQ + 1, 'play', 'Arp / Seq', 'tempo', 'Tempo', { unit: 'BPM', format: (v) => `${textOf(T.ONE.tempo[1], v)} BPM` }),
  words(SEQ + 2, 'play', 'Arp / Seq', 'Time Div', DIV), base(SEQ + 3, 'play', 'Arp / Seq', 'Gate Length', { control: 'knob', knobScale: 'raw', format: (v) => `${1 + pick2(v, 99)} %`, parse: (t) => { const n = number(t); return n === null ? null : choice(Math.max(0, Math.min(98, Math.round(n) - 1)), 99); } }),
  one(SEQ + 4, 'play', 'Arp / Seq', 'swing', 'Swing'), knob(SEQ + 29, 'play', 'Arp / Seq', 'Spice', T.ONE.volume1[1]), knob(SEQ + 30, 'play', 'Arp / Seq', 'Dice', T.ONE.volume1[1], { generator: false, help: 'The random pattern that Spice brings in' }),
  words(SEQ + 22, 'play', 'Arpeggiator', 'Arp Mode', ARP), words(SEQ + 23, 'play', 'Arpeggiator', 'Octaves', ['1', '2', '3', '4']), words(SEQ + 24, 'play', 'Arpeggiator', 'Pattern Length', steps(64, (i) => String(i + 1)), { control: 'list' }),
  flag(SEQ + 25, 'Repeat'), flag(SEQ + 26, 'Ratchets'), flag(SEQ + 27, 'Rand Oct'), flag(SEQ + 28, 'Mutate'),
  menu(CTRL + 4, 'play', 'Scale', null, { relayout: true }), menu(CTRL + 5, 'play', 'Scale', null),
  ...NOTES.map((x, i) => words(CTRL + 6 + i, 'play', 'Scale', `User note ${x}`, ONOFF, { generator: false, dynamic: (d) => ({ hidden: indexOf(T.MENU.ctrl[4][1], valueOf(d, CTRL + 4)) !== 8 }) })),
  words(CTRL + 18, 'play', 'Chord', 'Chord', ONOFF), words(CTRL + 19, 'play', 'Chord', 'Notes', steps(7, (i) => String(i + 2)), { relayout: true }),
  ...steps(8, (i) => base(CTRL + 22 + i, 'play', 'Chord', `Note ${i + 2}`, { min: -60, max: 60, control: 'number', generator: false, signed: false, format: (v) => `${plus(v)} st`, get: (d) => semis(word(d, placeOf(CTRL + 22 + i))), set: (d, v) => { const o = placeOf(CTRL + 22 + i); if (semis(word(d, o)) !== v) put(d, o, Math.sign(v) * Math.max(0, Math.ceil((Math.abs(v) * 32768 - 63) / 127))); }, dynamic: (d) => ({ hidden: i > pick(d, CTRL + 19, 7) }) })),
  knob(CTRL + 20, 'play', 'Chord', 'Strum', T.ONE.volume1[1]), knob(CTRL + 21, 'play', 'Chord', 'Velocity > Notes', T.ONE.volume1[1]),
];
function semis(v) { return Math.trunc((v * 127 + Math.sign(v) * 63) / 32768); }
function pick2(v, n) { return Math.max(0, Math.min(n - 1, Math.floor((v * n + ((n - 1) >> 1)) / 32768))); }

// ------------------------------------------------------------------ the sequence
const LANES = [0, 1, 2, 3];
const TARGETS = [...ORDER.slice(0, 2 + Object.keys(NAMES).length - 1), 0x3000, 0x3001];
const sequence = [
  words(SEQ + 5, 'seq', 'Sequence', 'Length', steps(64, (i) => String(i + 1)), { relayout: true, control: 'list' }),
  ...LANES.map((k) => target(SEQ + 6 + k, 'seq', 'Sequence', `Mod ${k + 1}`, TARGETS, { help: 'What this lane of the sequence moves' })),
  ...LANES.map((k) => menu2(SEQ + 14 + k, `Smooth Mod ${k + 1}`)),
];
function menu2(id, label) { return words(id, 'seq', 'Sequence', label, ONOFF); }
for (let s = 0; s < STEPS; s++) {
  const at = 24 * s;
  const byte = (k, group, label, more) => sequence.push({ key: `s${s}b${k}`, id: STEP + at + k, offset: placeOf(STEP + at + k), section: 'seq', group, label: `Step ${s + 1} ${label}`, generator: false, ...more });
  byte(19, 'Steps', 'On', { options: named(ONOFF), get: (d) => (d[placeOf(STEP + at + 19)] ? 1 : 0) });
  for (let n = 0; n < 6; n++) { const o = placeOf(STEP + at + n); byte(n, 'Steps', `Note ${n + 1}`, { min: -1, max: 127, format: (v) => (v < 0 ? '-' : noteName(v)), get: (d) => (d[o] & 0x80 ? -1 : d[o]), set: (d, v) => { d[o] = v < 0 ? 0x80 : v; } }); }
  for (let n = 0; n < 6; n++) byte(6 + n, 'Steps', `Velocity ${n + 1}`, { min: 0, max: 127 });
  for (let n = 0; n < 6; n++) byte(12 + n, 'Steps', `Length ${n + 1}`, { min: 0, max: 128, format: (v) => `${v / 2}` });
  LANES.forEach((k) => {
    const id = AUTO + 6 * s + k, o = placeOf(id), f = placeOf(AUTO + 6 * s + 4);
    // an offset recorded as 0 reads 1 here (a 32767th of the way): 0 means that the step has none
    sequence.push({ key: `s${s}m${k}`, id, offset: o, section: 'seq', group: 'Steps', label: `Step ${s + 1} Mod ${k + 1}`, min: -32767, max: 32767, generator: false, mod: k,
      get: (d) => ((d[f] >> k) & 1 ? word(d, o) || 1 : 0), set: (d, v) => { if (((d[f] >> k) & 1 ? word(d, o) || 1 : 0) === v) return; put(d, o, v); if (v) d[f] |= 1 << k; else d[f] &= ~(1 << k); }, format: (v) => modText(v) });
  });
}
function modText(v) { return v ? `${plus(Math.trunc(v / 327.67))} %` : '-'; }
const parseNote = (text) => {
  const t = String(text).trim();
  if (!t || t === '-' || t === '.') return -1;
  if (/^\d+$/.test(t)) return Math.min(127, Number(t));
  const m = /^([a-g])([#b]?)(-?\d)$/i.exec(t);
  if (!m) return null;
  const n = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 2);
  return n >= 0 && n < 128 ? n : null;
};
export const stepGrid = {
  wide: true,
  pattern: ({ data, params }) => {
    const by = new Map(params.map((q) => [q.key, q])); const lane = (key, more) => ({ kind: 'bar', steps: steps(STEPS, (s) => by.get(`s${s}${key}`)), ...more });
    const note = { min: -1, max: 127, zero: -1, input: 'note', octave: -2, parse: parseNote, show: (v) => (v < 0 ? '' : noteName(v)), hint: 'A note name or number; empty: none' };
    return {
      length: STEPS, end: seqLength(data),
      groups: [{ key: 'notes', label: 'Notes' }, { key: 'vel', label: 'Velocity', folded: true }, { key: 'len', label: 'Length', folded: true },
        ...LANES.map((k) => { const c = valueOf(data, SEQ + 6 + k) & 0xffff; return { key: `m${k}`, label: `Mod ${k + 1}`, title: targetName(c), folded: !c }; })],
      lanes: [lane('b19', { group: 'notes', label: 'On', min: 0, max: 1, zero: 0, height: 24, names: ['', '■'] }),
        ...steps(6, (n) => lane(`b${n}`, { group: 'notes', label: `Note ${n + 1}`, height: 36, ...note })), ...steps(6, (n) => lane(`b${6 + n}`, { group: 'vel', label: `Velocity ${n + 1}`, min: 0, max: 127, zero: 0, height: 36 })),
        ...steps(6, (n) => lane(`b${12 + n}`, { group: 'len', label: `Length ${n + 1}`, min: 0, max: 128, zero: 0, height: 36, show: (v) => String(v / 2), parse: (t) => { const x = Number(t); return Number.isFinite(x) ? Math.max(0, Math.min(128, Math.round(x * 2))) : null; }, hint: 'In steps' })),
        ...LANES.map((k) => lane(`m${k}`, { group: `m${k}`, label: 'Offset', min: -32767, max: 32767, zero: 0, show: (v) => (v ? String(Math.trunc(v / 327.67)) : ''), parse: percent(true), hint: 'Percent from the knob\'s own value; empty: nothing on this step' }))],
    };
  },
};
function percent(none) { return (t) => { const s = String(t).trim(); if (none && (!s || s === '-' || s === '.')) return 0; const n = Number(s.replace('%', '')); return s && Number.isFinite(n) ? Math.max(-32767, Math.min(32767, Math.round(n * 327.67))) || (none ? 1 : 0) : null; }; }

// ------------------------------------------------------------------ shapers
const STATES = ['Off', 'On', 'Tie'];
const SLOPES = runs(T.ONE.slope[1]).map((x) => x[2]);
const shaper = (k) => {
  const id = SHP + 65 * k, g = `Shaper ${k + 1}`; const cells = `${g} steps`;
  return [
    words(id + 64, 'shaper', g, 'Length', steps(16, (i) => String(i + 1)), { relayout: true }), menu(SHP + 130 + k, 'shaper', g, 'Rate', { help: 'One Step: the LFO rate is one step. All Steps: the LFO rate is the whole shape' }),
    ...steps(16, (i) => [words(id + i, 'shaper', cells, `Step ${i + 1} State`, STATES), words(id + 16 + i, 'shaper', cells, `Step ${i + 1} Slope`, SLOPES), knob(id + 32 + i, 'shaper', cells, `Step ${i + 1} Amp`, T.ONE.amp[1]),
      knob(id + 48 + i, 'shaper', cells, `Step ${i + 1} Curve`, T.ONE.curve[1], { dynamic: (d) => { const n = T.ONE[pick(d, id + 16 + i, 4) === 3 ? 'curveJoin' : 'curve'][1]; return { format: (v) => textOf(n, v), parse: (t) => valueFrom(n, t) }; } })]).flat(),
  ];
};
export const shaperGrid = (k) => ({
  wide: true,
  pattern: ({ data, params }) => {
    const id = SHP + 65 * k; const by = new Map(params.map((q) => [q.id, q])); const lane = (at, more) => ({ kind: 'bar', steps: steps(16, (i) => by.get(id + at + i)), ...more });
    const pc = { min: -32767, max: 32767, zero: 0, show: (v) => String(Math.trunc(v / 327.67)), parse: percent(false), hint: 'Percent' };
    return { length: 16, end: pick(data, id + 64, 16) + 1, lanes: [lane(0, { label: 'State', min: 0, max: 2, zero: 0, height: 28, names: STATES, hint: 'Off, On, Tie' }), lane(16, { label: 'Slope', min: 0, max: 3, zero: 0, height: 36, names: SLOPES }), lane(32, { label: 'Amp', ...pc }), lane(48, { label: 'Curve', ...pc })] };
  },
});

// ------------------------------------------------------------------ the preset
const lfo = (k) => {
  const id = SYN + 47 + 7 * k, g = `LFO ${k + 1}`;
  return [
    menu(id, 'sound', g, 'Wave'), words(id + 3, 'sound', g, 'Sync', ONOFF, { relayout: true }),
    knob(id + 1, 'sound', g, 'Rate', T.ONE.lfoRate[1], { dynamic: (d) => ({ hidden: isOn(d, id + 3) }) }), menu(id + 2, 'sound', g, 'Rate', { dynamic: (d) => ({ hidden: !isOn(d, id + 3) }) }),
    menu(id + 6, 'sound', g, 'Retrig'), menu(id + 4, 'sound', g, 'Sync Filter'),
  ];
};
const cycle = (i) => (d) => T.CYC[pick(d, SYN + 38, 3)][isOn(d, SYN + 45) ? 1 : 0][i];
const CYCLING = ['Rise', 'Fall', 'Hold', 'Rise Curve', 'Fall Curve'];
const S = 'sound';
const shownParams = [
  { key: 'category', offset: AT.category, section: S, group: 'Preset', label: 'Type', options: [[255, '-'], ...T.CATEGORIES.map((x, i) => [i, x])], generator: false },
  menu(FX + 27, S, 'Preset', 'Preset Volume'),
  ...oscillator(0), ...oscillator(1),
  one(SYN + 24, S, 'Filter', 'filter', 'Type'), one(SYN + 25, S, 'Filter', 'cutoff'), one(SYN + 26, S, 'Filter', 'reso', 'Resonance'), one(SYN + 27, S, 'Filter', 'envamt', 'Env Amt'), menu(SYN + 198, S, 'Filter'),
  one(SYN + 29, S, 'Envelope', 'attack'), one(SYN + 30, S, 'Envelope', 'decay'), one(SYN + 31, S, 'Envelope', 'sustain'), one(SYN + 32, S, 'Envelope', 'release'),
  ...[33, 34, 191, 80, 35, 36, 37].map((n) => menu(SYN + n, S, 'Envelope')),
  one(SYN + 38, S, 'Cycling Env', 'cycmode', 'Mode', { relayout: true }), menu(SYN + 45, S, 'Cycling Env', null, { relayout: true }), ...CYCLING.map((x, i) => follows(SYN + 39 + i, S, 'Cycling Env', x, cycle(i))), menu(SYN + 44, S, 'Cycling Env'), menu(SYN + 46, S, 'Cycling Env'),
  ...lfo(0), ...lfo(1),
  words(SYN + 79, S, 'Voices', 'Voicing', runs(T.ONE.voicing[1]).map((x) => x[2]), { relayout: true }), menu(SYN + 204, S, 'Voices', null, { dynamic: (d) => ({ hidden: pick(d, SYN + 79, 4) !== 1 }) }),
  ...[83, 82, 81, 84, 85, 205].map((n) => menu(SYN + n, S, 'Voices')),
  follows(SYN + 21, S, 'Keyboard', 'Glide', (d) => (indexOf(T.MENU.syn[22][1], valueOf(d, SYN + 22)) >= 4 ? T.ONE.glideSync : T.ONE.glide)), menu(SYN + 22, S, 'Keyboard', null, { relayout: true }),
  words(CTRL + 2, S, 'Keyboard', 'Octave', steps(7, (i) => plus(i - 3))), menu(SYN + 23, S, 'Keyboard'), menu(SYN + 203, S, 'Keyboard'), menu(SYN + 188, S, 'Keyboard'), menu(SYN + 86, S, 'Keyboard'), menu(SYN + 202, S, 'Keyboard'),
  ...effect(0), ...effect(1), ...effect(2), menu(FX + 8, 'fx', 'Routing'), menu(FX + 17, 'fx', 'Routing'),
  ...matrix, ...steps(9, (n) => target(SYN + 0x57 + n, 'matrix', 'Assign', `Assign ${n + 1}`, ORDER, { assign: n })), ...macro(0), ...macro(1),
  ...play, ...sequence, ...shaper(0), ...shaper(1),
];
// values no control of the unit shows: kept as they are, readable, never sent by a choice here
const have = new Set(shownParams.map((p) => p.id).filter((x) => x !== undefined));
const kept = [];
for (const [g, [first, count]] of Object.entries(GROUPS)) {
  if (g === '6' || g === '8') continue;
  const names = { 1: T.NAMES.syn, 2: T.NAMES.fx, 4: T.NAMES.ctrl }[g] ?? [];
  for (let n = first; n < first + count; n++) { const id = (Number(g) << 12) | n; if (!have.has(id)) kept.push(base(id, S, 'Not on the unit', names[n] || `Value ${hex(id)}`, { min: -32768, hidden: true, readOnly: true, generator: false })); }
}
const bytes = (at, n, group, label) => steps(n, (i) => ({ key: `${group}${i}`, offset: at + i, section: S, group: 'Texts', label: `${label} ${i + 1}`, min: 0, max: 255, hidden: true, generator: false }));
export const PRESET = [...shownParams, ...kept, ...bytes(AT.name, NAME, 'name', 'Name'), ...bytes(AT.designer, 13, 'by', 'Sound designer'), ...bytes(AT.comment, 17, 'note', 'Comment')];
export const SECTIONS = [{ key: 'sound', label: 'Sound' }, { key: 'fx', label: 'Effects' }, { key: 'matrix', label: 'Matrix' }, { key: 'play', label: 'Arp / Chord' }, { key: 'seq', label: 'Sequence' }, { key: 'shaper', label: 'Shapers' }];
const cellKey = (r, c) => `p${hex(0x1000 | cellId(r, c))}`;
export const LAYOUT = [
  ...['Preset', 'Osc 1', 'Osc 2', 'Filter', 'Envelope', 'Cycling Env', 'LFO 1', 'LFO 2', 'Voices', 'Keyboard', 'FX 1', 'FX 2', 'FX 3', 'Routing'].map((group) => ({ group })),
  { group: 'Matrix', wide: true, rows: SOURCES.map((s, r) => ({ label: s, keys: steps(13, (c) => cellKey(r, c)) })) }, { group: 'Assign' }, { group: 'Macro 1' }, { group: 'Macro 2' },
  { group: 'Arp / Seq' }, { group: 'Arpeggiator' }, { group: 'Chord' }, { group: 'Scale' }, { group: 'Sequence' }, { group: 'Steps', wide: true },
  { group: 'Shaper 1' }, { group: 'Shaper 1 steps', wide: true }, { group: 'Shaper 2' }, { group: 'Shaper 2 steps', wide: true },
];

// ------------------------------------------------------------------ settings: two bytes each, in the order of SETTING_IDS
export const SETTINGS_BYTES = SETTING_IDS.length * 2;
export const settingAt = (n) => { const i = SETTING_IDS.indexOf(n); return i < 0 ? -1 : 2 * i; };
export const SETTING_PARAMS = T.SETTINGS.flatMap(([page, items]) => items.map(([n, label, t]) => {
  const r = runs(t); const o = settingAt(n); const more = { key: `g${hex(n)}`, setting: n, offset: o, size: 2, littleEndian: true, signed: true, group: page, label };
  if (n === 17) return { ...more, min: tables[t].first, max: 32767, control: 'knob', knobScale: 'raw', format: (v) => textOf(t, v), parse: (x) => valueFrom(t, x) };
  return { ...more, options: named(r.map((x) => x[2])), get: (d) => find(r, word(d, o)), set: (d, i) => { if (find(r, word(d, o)) !== i) put(d, o, inside(r, i)); } };
}));
export const settingValue = (d, n) => word(d, settingAt(n));
export const putSetting = (d, n, v) => { const o = settingAt(n); if (o < 0) return false; put(d, o, v); return true; };
