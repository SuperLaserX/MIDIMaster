// The bytes of a Nord C1 and a Nord C2 program. C1: 112 bytes of bit fields, no name; C2: 32 name bytes, then 268 bytes. Where
// each field is and which controller moves it was found with the units' own programs (C1 1.12, C2 2.00) in an emulator:
// docs/devices/clavia-nordc.md.
import { getBits, setBits } from './clavia-nord-dump.js';
import * as S from './clavia-nord-sysex.js';

export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const COUNT = 126, C1 = 0x0c, C2 = 0x12;
/** The manuals; each has its own MIDI channel: the page's, and the next two. */
export const UPPER = 0, LOWER = 1, PEDAL = 2;
const ON = [0, 1, 2]; // the first three drawbars are out in an Init program

const make = (add) => { const o = {}; add((id, at, bits, max, def, cc = null, when = [], ch = UPPER) => { o[id] = { id, at, bits, max, def, cc, when, ch }; }); return o; };

/** C1. Models: 0 tonewheel, 1 Electric-V, 2 Electric-F. */
export const F1 = make((f) => {
  const T = ['organ', 0], V = ['organ', 1], E = ['organ', 2], VCC = [16, 17, 18, 19, 20, 23, 24];
  f('organ', 40, 2, 2, 0, 9); f('vibB', 42, 3, 5, 0, 84, [T]); f('vibFOn', 45, 1, 1, 0, 85, [E]); f('vibF', 46, 2, 3, 0, 84, [E]); f('vibVOn', 48, 1, 1, 0, 85, [V]);
  range(3).forEach((p) => f(`perc${p + 1}`, 49 + p, 1, 1, 0, 87, [['selBU', p]]));
  f('percSoft', 52, 1, 1, 0, 28); f('percFast', 53, 1, 1, 0, 27); f('percThird', 54, 1, 1, 0, 95); f('split', 55, 1, 1, 0, 117);
  for (const [k, sel, vib, b, v, e, ch] of [['U', 80, 86, 87, 195, 279, UPPER], ['L', 368, 374, 375, 483, 567, LOWER]]) {
    [['B', T], ['V', V], ['F', E]].forEach(([l, M], i) => f(`sel${l}${k}`, sel + 2 * i, 2, 2, 0, 3, [M], ch)); f(`vibBOn${k}`, vib, 1, 1, 0, 85, [T], ch);
    range(3).forEach((p) => {
      const at = (l) => [`sel${l}${k}`, p];
      range(9).forEach((i) => f(`b${k}${p + 1}${i + 1}`, b + 36 * p + 4 * i, 4, 8, ON.includes(i) ? 8 : 0, 16 + i, [T, at('B')], ch));
      range(7).forEach((i) => f(`v${k}${p + 1}${i + 1}`, v + 28 * p + 4 * i, 4, 8, [0, 1, 5, 6].includes(i) ? 8 : 0, VCC[i], [V, at('V')], ch));
      range(9).forEach((i) => f(`f${k}${p + 1}${i + 1}`, e + 9 * p + i, 1, 1, ON.includes(i) ? 1 : 0, 16 + i, [E, at('F')], ch));
    });
  }
  f('synth', 656, 1, 1, 0, 110, [T], PEDAL);
  range(2).forEach((i) => f(`bass${i + 1}`, 658 + 4 * i, 4, 8, i ? 0 : 8, 16 + i, [T, ['synth', 0]], PEDAL));
  ['syn1', 'syn2', 'pluck', 'release'].forEach((id, i) => f(id, 682 + 4 * i, 4, 8, i ? 0 : 8, 16 + i, i < 2 ? [['synthBass', 1]] : [], PEDAL)); // 18 and 19 always reach the synth bass
  f('unison', 760, 2, 2, 0, 109); f('speaker', 762, 2, 3, 0, 81); f('tempo', 764, 7, 127, 64, 77); f('fine', 771, 7, 127, 0); f('amount', 779, 7, 127, 64, 76); f('feedback', 786, 2, 3, 0, 78); f('delaySwell', 788, 1, 1, 0, 75); f('delayOn', 789, 1, 1, 0, 80);
  f('treble', 790, 7, 127, 64, 113); f('mid', 797, 7, 127, 64, 116); f('bass', 804, 7, 127, 64, 114); f('eqOn', 811, 1, 1, 0, 115); f('drive', 812, 7, 127, 0, 111); f('driveOn', 819, 1, 1, 0, 112);
  f('wet', 820, 7, 127, 64, 102); f('verb', 827, 3, 4, 0, 96); f('verbOn', 830, 1, 1, 0, 97);
});

/** C2. Models: 0 B3, 1 VX, 2 Farf, 3 pipe organ. The positions are those in the message, with its four head bytes. */
export const F2 = make((g) => {
  const f = (id, at, ...r) => g(id, at + 4, ...r), B = ['organ', 0], V = ['organ', 1], E = ['organ', 2], P = ['organ', 3];
  f('organ', 253, 2, 3, 0, 9); f('synth', 255, 1, 1, 0, 110, [B]); f('split', 257, 1, 1, 0, 117);
  f('vibB', 316, 3, 5, 0, 84, [B]); f('vibV', 725, 3, 5, 0, 84, [V]); f('vibF', 1109, 3, 5, 0, 84, [E]); f('trem', 1495, 3, 5, 0, 84, [P]); f('vibVOn', 728, 1, 1, 0, 85, [V]); f('vibFOn', 1112, 1, 1, 0, 85, [E]);
  const all = [['B', B, [348, 548], [380, 580], [56, 48], 4, [0, 1, 2]], ['V', V, [756, 932], [788, 964], [48, 48], 4, [0, 1, 7, 8]], ['F', E, [1140, 1316], [1172, 1348], [48, 48], 1, [0, 1, 2]]];
  ['U', 'L'].forEach((k, m) => {
    for (const [l, M, sel, bars, step, bits, on] of all) {
      f(`sel${l}${k}`, sel[m], 2, 2, 0, 3, [M], m);
      range(3).forEach((p) => range(9).forEach((i) => f(`${l.toLowerCase()}${k}${p + 1}${i + 1}`, bars[m] + step[m] * p + bits * i, bits, bits > 1 ? 8 : 1, on.includes(i) ? (bits > 1 ? 8 : 1) : 0, 16 + i, [M, [`sel${l}${k}`, p]], m)));
    }
    f(`vibBOn${k}`, [350, 550][m], 1, 1, 0, 85, [B], m);
  });
  range(3).forEach((p) => [['perc', 87], ['percSoft', 28], ['percFast', 27], ['percThird', 95]].forEach(([id, cc], i) => f(`${id}${p + 1}`, 428 + 56 * p + i, 1, 1, 0, cc, [B, ['selBU', p]])));
  f('selP', 1492, 3, 5, 0, 3, [P]);
  range(6).forEach((p) => {
    const w = [P, ['selP', p]], n = p + 1;
    range(9).forEach((i) => f(`pU${n}${i + 1}`, 1556 + 16 * p + i, 1, 1, [0, 1, 7, 8].includes(i) ? 1 : 0, 16 + i, w, UPPER)); f(`tremU${n}`, 1565 + 16 * p, 1, 1, 0, 85, w, UPPER);
    range(9).forEach((i) => f(`pL${n}${i + 1}`, 1684 + 16 * p + i, 1, 1, [0, 1, 7, 8].includes(i) ? 1 : 0, 16 + i, w, LOWER)); f(`tremL${n}`, 1693 + 16 * p, 1, 1, 0, 85, w, LOWER);
    f(`pedGr${n}`, 1780 + 16 * p, 1, 1, 0, 103, w); f(`swGr${n}`, 1781 + 16 * p, 2, 2, 0, 104, w); f(`swell${n}`, 1783 + 16 * p, 2, 2, 0, 105, w); f(`toPed${n}`, 1785 + 16 * p, 2, 2, 0, 106, w);
    f(`sub${n}`, 1924 + 8 * p, 2, 2, 1, 16, w, PEDAL); f(`gedackt${n}`, 1926 + 8 * p, 2, 1, 0, 17, w, PEDAL);
  });
  range(2).forEach((i) => f(`bass${i + 1}`, 1876 + 4 * i, 4, 8, i ? 0 : 8, 16 + i, [B, ['synth', 0]], PEDAL));
  ['syn1', 'syn2', 'pluck', 'release'].forEach((id, i) => f(id, 1972 + 4 * i, 4, 8, i ? 0 : 8, 16 + i, [['synthBass', 1]], PEDAL));
  f('tempo', 2004, 14, 16129, 8128, 77); f('feedback', 2027, 2, 3, 0, 78); f('delaySwell', 2029, 1, 1, 0, 75); f('amount', 2030, 7, 127, 64, 76); f('bass', 2037, 7, 127, 64, 114); f('mid', 2044, 7, 127, 64, 116); f('treble', 2051, 7, 127, 64, 113);
  f('drive', 2058, 7, 127, 0, 111); f('speaker', 2065, 3, 3, 0, 81); f('wet', 2068, 7, 127, 64, 102); f('verb', 2075, 3, 4, 0, 96); f('rotary', 2078, 3, 6, 0, 82); f('fixed1', 2081, 7, 127, 64); f('fixed2', 2088, 7, 127, 64);
  // each organ keeps its own effects on or off
  [B, V, E, P].forEach((M, n) => [['delayOn', 80], ['eqOn', 115], ['driveOn', 112], ['verbOn', 97]].forEach(([id, cc], i) => f(`${id}${'BVFP'[n]}`, 2148 + 64 * n + i, 1, 1, 0, cc, [M])));
});

export const get = (d, f) => getBits(d, f);
export const set = (d, f, v) => setBits(d, f, Math.max(0, Math.min(f.max, v)));
export const SPEEDS = [0, 5, 2, 6]; // the C2's rotary: slow, stop, fast, fast with Stop Mode on
/** Which bass the pedals play: the synth bass, but for the pipe organ and for the B3 / tonewheel with it off. */
const synthBass = (F, d) => { const m = get(d, F.organ); return m === 3 ? 0 : m === 0 ? get(d, F.synth) : 1; };
/** Whether the unit's panel (and so a controller) reaches the field in the state the program is in. */
export const reached = (F, d, f) => f.when.every(([id, v]) => (id === 'synthBass' ? synthBass(F, d) : get(d, F[id])) === v);

/** What the OS makes of a program that it takes: a value out of its range becomes the first one. */
export function clean(F, d) {
  for (const f of Object.values(F)) if (f.id.startsWith('fixed')) setBits(d, f, f.def); else if (f.id === 'rotary' ? !SPEEDS.includes(get(d, f)) : get(d, f) > f.max) setBits(d, f, f.id === 'rotary' && get(d, f) === 1 ? 5 : 0);
  return d;
}

/** The bytes, names and messages of a model. */
const seven = (l) => { const o = S.toSeven(l), rest = (l.length * 8) % 7; if (rest) o.push((l[l.length - 1] & ((1 << rest) - 1)) << (7 - rest)); return o; };
const fill = (F, d) => { for (const f of Object.values(F)) setBits(d, f, f.def); return d; };

export const CHARS = range(95).map((i) => String.fromCharCode(32 + i)).join('');
export const FORMAT = 0x64, NAMED = 16;
const nameOf = (d) => { let s = ''; for (let i = 0; i < 32 && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
function withName(d, text) { const o = Uint8Array.from(d), t = String(text ?? '').normalize('NFD').replace(/[^ -~]/g, '').slice(0, NAMED); for (let i = 0; i < 32; i++) o[i] = i < t.length ? t.charCodeAt(i) : 0; return o; }
/** The category that the C2 gives a program by its organ. */
export const kindOf = (d) => [0x12, 0x14, 0x13, 0x1a][get(d, F2.organ)];
const body = (d, pre = []) => [kindOf(d), FORMAT, ...d.slice(0, 32), ...seven([...pre, ...d.slice(32)])];
export const DATA2 = {
  SIZE: 300, CHARS, nameOf, withName, init: (name = 'Init') => withName(fill(F2, new Uint8Array(300)), name),
  decode: (p) => clean(F2, Uint8Array.from([...p.name, ...(p.stored ? S.fromSeven(p.bits, 270).slice(2) : S.fromSeven(p.bits, 268))])),
  encodeEdit: (id, model, d) => S.message(id, model, S.SERVICE, S.EDIT, [0, 0, ...body(d)]),
  encodeStored: (id, model, n, d) => S.message(id, model, S.SERVICE, S.STORED, [0, n, ...body(d, [0, FORMAT])]),
};

/** C1: the older form, version 0: 112 bytes, the program's number in the fifth, no name; the display's words stand for it. */
const LEN1 = 137;
const what = (d) => { const m = get(d, F1.organ), p = get(d, F1[`sel${'BVF'[m]}U`]) + 1; const bars = (l, n) => range(n).map((i) => get(d, F1[`${l}U${p}${i + 1}`])).join(''); return m === 0 ? `Tonewheel ${bars('b', 9)}` : m === 1 ? `Electric-V ${bars('v', 7)}` : `Electric-F ${bars('f', 9)}`; };
const bare = (d, n) => { const o = Uint8Array.from(d); o.fill(0, 0, 5); if (n != null) o[4] = n; return o; };
const wrap1 = (msg, d, n) => S.message(0x7f, C1, S.SERVICE, msg, seven([...bare(d, n)]), 0);
export const DATA1 = {
  SIZE: 112, CHARS, nameOf: what, withName: (d) => Uint8Array.from(d), init: () => fill(F1, new Uint8Array(112)),
  decode: (p) => clean(F1, bare(p.bytes)),
  encodeEdit: (_id, _model, d) => wrap1(S.EDIT, d), encodeStored: (_id, _model, n, d) => wrap1(S.STORED, d, n),
};
export const WIRE1 = {
  parts: (m) => { if (m.length !== LEN1 || m[1] !== 0x33 || m[3] !== C1 || m[4] !== S.SERVICE || m[5] !== 0 || (m[6] !== S.EDIT && m[6] !== S.STORED)) return null; const bytes = S.fromSeven(Array.from(m).slice(7, -2), 112); return { stored: m[6] === S.STORED, number: bytes[4], bytes }; },
  askEdit: () => S.message(0x7f, C1, S.SERVICE, S.ASK_EDIT, [], 0), askStored: (n) => S.message(0x7f, C1, S.SERVICE, S.ASK_STORED, [0, 0, 0, n], 0),
};

// ---- controllers
/** [controller, channel offset] that moves a field in the state the program is in, or null. */
export const ccOf = (F, d, id) => { const f = F[id]; return f.cc != null && reached(F, d, f) ? [f.cc, f.ch] : null; };
export const toCc = (f, v) => (f.max === 16129 ? Math.round(v / 127) : Math.ceil((v * 127) / f.max));
export const fromCc = (f, v) => (f.max === 16129 ? v * 127 : Math.floor((v * (f.max + 1)) / 128));
/** The messages that set the C2's rotary speed: Stop Mode follows from the speed that goes first. */
export const speedCcs = (v) => (v === 2 ? [0, 127] : v === 6 ? [64, 127] : [v === 5 ? 64 : 0]);
/** Puts a controller into the program as the OS does; false when it means nothing. */
export function applyController(F, d, cc, v, ch = 0) {
  const f = Object.values(F).find((x) => x.cc === cc && (x.ch === ch || (ch === LOWER && /^vib[VF]On$/.test(x.id) && F === F1)) && reached(F, d, x));
  if (!f) return false;
  if (f.id === 'rotary') setBits(d, f, v < 43 ? 0 : v < 86 ? 5 : (get(d, f) & 4) | 2); else setBits(d, f, fromCc(f, v));
  if (f.id === 'tempo' && F.fine) setBits(d, F.fine, 0);
  return true;
}
