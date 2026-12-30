// The memory of the Roland VG-88: a patch and the system settings, their values and a patch to start from. The unit sends every byte of
// a patch as two half bytes; the editor keeps them joined (704 of them make 352 bytes). A value over 255 has its low byte first.
// docs/devices/roland-vg88.md
import { ROWS, TARGETS as RAW } from './roland-vg88-data.js';

const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), list = (...a) => a.flat().map((t, i) => [i, t]), signed = (v) => (v > 0 ? `+${v}` : `${v}`);
export const SIZE = 352, NAME = 332, CHARS = 8;
export const ONOFF = list('Off', 'On');

// ------------------------------------------------------------------ values
const NOTES = ['1/4', '1/3', '3/8', '1/2', '2/3', '3/4', '1.0', '4/3', '1.5', '2.0', '8/3', '3.0', '4.0'];
/** Beats of the notes of a time that follows the tempo, short ones first. */
export const BEATS = [1 / 4, 1 / 3, 3 / 8, 1 / 2, 2 / 3, 3 / 4, 1, 4 / 3, 1.5, 2, 8 / 3, 3, 4];
const beat = (i) => `${NOTES[i]} x BPM`;
/** A plain number up to `top`, then the notes; the longest beat is the fastest of a rate, so rates run the other way. `first` texts come before. */
const timed = (top, first, unit, text) => {
  const n = first.length, f = (v) => (v < n ? first[v] : v <= top + n ? `${v - n}${unit}` : text(v - top - n - 1));
  return { min: 0, max: top + n + 13, format: f, control: 'text', help: `Type 0 to ${top}, or a note such as ${beat(6)}`,
    parse: (t, now) => { const s = String(t).trim().toLowerCase(), all = range(top + n + 14); const hit = all.find((v) => (v < n || v > top + n) && f(v).toLowerCase().replace(/ /g, '') === s.replace(/\*/g, 'x').replace(/ /g, '')); if (hit !== undefined) return hit; const x = parseFloat(s); return Number.isFinite(x) && !/[x/]/.test(s) ? Math.max(0, Math.min(top, Math.round(x))) + n : now; } };
};
const rate = timed(100, [], '', (i) => beat(12 - i)), step = timed(100, ['Off'], '', (i) => beat(12 - i));
const FREQ = ['100 Hz', '125 Hz', '160 Hz', '200 Hz', '250 Hz', '315 Hz', '400 Hz', '500 Hz', '630 Hz', '800 Hz', '1.00 kHz', '1.25 kHz', '1.60 kHz', '2.00 kHz', '2.50 kHz', '3.15 kHz', '4.00 kHz', '5.00 kHz', '6.30 kHz', '8.00 kHz', '10.0 kHz'];
const CUT = ['55.0 Hz', '110 Hz', '165 Hz', '200 Hz', '280 Hz', '340 Hz', '400 Hz', '500 Hz', '630 Hz', '800 Hz'];
const HARM = ['-2oct', '-14th', '-13th', '-12th', '-11th', '-10th', '-9th', '-1oct', '-7th', '-6th', '-5th', '-4th', '-3rd', '-2nd', 'Tonic', '+2nd', '+3rd', '+4th', '+5th', '+6th', '+7th', '+1oct', '+9th', '+10th', '+11th', '+12th', '+13th', '+14th', '+2oct'];
const LISTS = {
  '@Pickup_Model': ['LP', 'CLA-ST', 'MOD-ST', 'TEL', 'P-90', 'LIPS', 'P.A.F.', 'RICK', 'CHET', 'S-S-H', 'VARI'], '@Pickup_Pickup': ['REAR', 'C+R', 'CENTER (F+R)', 'F+C', 'FRONT'], '@Pickup_Type': ['SINGLE', 'DOUBLE', 'PIEZO', 'ACOUSTIC'],
  '@Body_Type': ['FLAT', 'ROUND', 'f HOLE', 'METAL', 'BANJO'], '@EQ_Mid_f': FREQ, '@EQ_Mid_Q': ['0.5', '1', '2', '4', '8', '16'], '@Xover_f': FREQ.slice(0, 17), '@Low_Cut': CUT, '@Low_Cut_2': ['THRU', ...CUT],
  '@High_Cut': ['700 Hz', '1.00 kHz', '1.40 kHz', '2.00 kHz', '3.00 kHz', '4.00 kHz', '6.00 kHz', '8.00 kHz', '11.0 kHz', 'FLAT'], '@VariGT_Harm': HARM, '@HR_Harm': [...HARM, 'USER'],
};
const offset = (c, more) => ({ format: (v) => signed(v - c), parse: (t, now) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round(x) + c : now; }, bipolar: true, ...more });
const scaled = (show, back) => ({ format: show, parse: (t, now) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round(back(x)) : now; } });
const pair = (a, b) => ({ format: (v) => `${a} ${v} / ${b} ${100 - v}` });
export const pan = { format: (v) => (v === 50 ? 'Center' : v < 50 ? `L${50 - v}` : `R${v - 50}`), parse: (t, now) => { const s = String(t).trim().toUpperCase(), n = parseFloat(s.replace(/[LR]/g, '')); return /^C/.test(s) ? 50 : !Number.isFinite(n) ? now : /L/.test(s) ? 50 - n : /R/.test(s) ? 50 + n : 50 + n; } };
const KINDS = {
  n: {}, s50: offset(50), s24: offset(24), dB: { ...offset(20), unit: undefined, format: (v) => `${signed(v - 20)} dB` }, pan, '@pd': { ...scaled((v) => signed(((v - 2400) / 100).toFixed(2)), (x) => x * 100 + 2400), control: 'text', help: 'Semitones, -24 to +24' },
  half: scaled((v) => `${(v / 2).toFixed(1)} ms`, (x) => x * 2), ms: { unit: 'ms' }, revtime: scaled((v) => `${(v / 10).toFixed(1)} s`, (x) => x * 10), mic: { format: (v) => (v ? `${v} cm` : 'Center') }, tap: { format: (v) => (v ? `${v - 1} %` : 'Off') },
  '@Pickup_Position': scaled((v) => `${5 * v + 5} mm`, (x) => x / 5 - 1), '@Pickup_Angle': scaled((v) => signed(5 * v - 315), (x) => (x + 315) / 5), '@Rate': rate, '@RATE': rate, '@Step_Rate': step, '@PS_PreDly': timed(300, [], ' ms', beat), '@DD_DlyTime': timed(1800, [], ' ms', beat),
};
const kindOf = (v, group, lo, hi) => {
  if (LISTS[v]) return { options: list(LISTS[v]), control: 'list' };
  if (v.includes('|')) { const l = v.split('|'); return v === 'OFF|ON' ? { options: ONOFF, control: 'switch' } : { options: list(l), control: 'list' }; }
  const k = v === 'bal' ? (group === 'Mixer' ? pair('COSM guitar', 'Pickup') : pair('Mic', 'Direct')) : KINDS[v];
  return { min: lo, max: hi, ...k };
};

// ------------------------------------------------------------------ the settings of a patch
export const PARAMS = [], K = new Map();
const add = (p) => { PARAMS.push(p); K.set(p.key, p); return p; };
const word = (o) => ({ offset: o, size: 2, get: (d) => d[o] + 256 * d[o + 1], set: (d, v) => { d[o] = v & 255; d[o + 1] = v >> 8; } });
export const GT = 81, AMP = 85, MOD = 140, COMP = 108, WAH = 116;
const CUTS = [3, 4, 18, 19, 20, 21];
const TYPE_OF = { guitar: GT, mod: MOD, 'Compressor / limiter': COMP, Wah: WAH };
export const GUITARS = ROWS.find((r) => r[0] === '162')[8].split('|'), AMPS = ROWS.find((r) => r[0] === '170')[8].split('|'), MODS = ROWS.find((r) => r[0] === '280')[8].split('|');
/** First values of a setting when its type is chosen: plain, made here. */
const first = (r) => { const [, , lo, hi, , , , label, v] = r; return v === 'OFF|ON' || v.includes('|') ? 0 : { s50: 50, s24: 24, dB: 20, pan: 50, bal: 50, '@pd': 2400, '@Pickup_Position': 8, '@Pickup_Angle': 63, '@Pickup_Model': 1, '@VariGT_Harm': 14, '@HR_Harm': 16, '@EQ_Mid_f': /High/.test(label) ? 16 : 7, '@EQ_Mid_Q': 1, '@High_Cut': 9, '@Rate': 40, '@RATE': 40, '@DD_DlyTime': 400, revtime: 20, half: 8, '@Xover_f': 9, ms: 10, mic: 0, tap: 0 }[v] ?? (v !== 'n' ? Number(lo) : /[Ll]evel|Sustain|^Direct|^Tone|^Master|octave down/.test(label) ? Math.min(100, Number(hi)) : Math.min(50, Number(hi))); };
const FIRST = { '224,Threshold': 60, '408': 30, '410': 30, '366': 30, '370': 40, '402': 30, '404': 5 };
const rows = ROWS.map((r) => ({ o: Number(r[0]) / 2, wide: r[1] === '4', lo: Number(r[2]), hi: Number(r[3]), k: Number(r[4]), sect: r[5], group: r[6], label: r[7], v: r[8], first: FIRST[r[0]] ?? FIRST[`${r[0]},${r[7]}`] ?? first(r) }));
const store = (d, o, wide, v) => { d[o] = v & 255; if (wide) d[o + 1] = v >> 8; };
/** Choosing a type gives its own settings, which share their bytes with those of the other types, plain first values. */
const choose = (at, members) => ({ get: (d) => d[at], set: (d, v) => { if (d[at] === v) return; d[at] = v; for (const r of members) if (r.k === v) store(d, r.o, r.wide, r.first); } });
for (const r of rows) {
  const typeAt = TYPE_OF[r.sect] ?? TYPE_OF[r.group], when = r.k >= 0 ? (d) => d[typeAt] === r.k : r.label === 'Presence' ? (d) => !CUTS.includes(d[AMP]) : r.label === 'High cut' && r.o === 89 ? (d) => CUTS.includes(d[AMP]) : null;
  const type = [GT, MOD, COMP, WAH].includes(r.o) && r.k < 0, key = `${r.sect}${r.k >= 0 ? r.k : ''}_${r.o}${r.label === 'High cut' && r.o === 89 ? 'c' : ''}`;
  // `key` is the place in the patch: guitar0_12 = COSM guitar type 0, byte 12
  const p = { key, section: r.sect, group: r.group, label: r.label, offset: r.o, size: r.wide ? 2 : 1, ...(r.wide ? word(r.o) : {}), ...kindOf(r.v, r.group, r.lo, r.hi), default: r.first };
  if (type) Object.assign(p, choose(r.o, rows.filter((q) => q.k >= 0 && (TYPE_OF[q.sect] ?? TYPE_OF[q.group]) === r.o)), { relayout: true });
  if (r.o === AMP) p.relayout = true;
  if (when) p.dynamic = (d) => (when(d) ? {} : { hidden: true });
  if (/scale/.test(r.label)) { p.scale = [Number(r.label[6]), r.label.slice(14)]; }
  add(p); r.key = key;
}
/** The notes of the user scales are named for the key of C: with another key each name moves up with it (note 3 of the document). */
export const TONES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const KEY = 331;
for (const p of PARAMS) if (p.scale) { const on = p.dynamic, harm = p.scale[0] === 1 ? 145 : 162; p.help = 'Semitones that this voice adds when you play this note'; p.dynamic = (d) => (on(d).hidden || d[harm] !== 29 ? { hidden: true } : { label: `Voice ${p.scale[0]} at ${TONES[(TONES.indexOf(p.scale[1]) + d[KEY]) % 12]}` }); }
for (const o of [145, 162]) for (const p of PARAMS) if (p.offset === o && p.key.startsWith('mod0_')) { p.relayout = true; p.help = 'USER: your own scale, set below'; }

// ------------------------------------------------------------------ patch: level, tempo, key, chain
const MINORS = ['Am', 'Bbm', 'Bm', 'Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m'];
const level = { min: 0, max: 100, ...scaled((v) => `${2 * v}`, (x) => x / 2) }, tempo = { min: 40, max: 251, control: 'text', format: (v) => (v > 250 ? 'MIDI' : `${v}`), parse: (t, now) => (/midi/i.test(t) ? 251 : Number.isFinite(parseFloat(t)) ? Math.round(parseFloat(t)) : now), help: 'Type 40 to 250, or MIDI to follow the clock' }, keys = { options: TONES.map((t, i) => [i, `${t} (${MINORS[i]})`]), control: 'list' };
add({ key: 'level', section: 'patch', group: 'Patch', label: 'Level', offset: 330, default: 50, ...level });
add({ key: 'bpm', section: 'patch', group: 'Patch', label: 'Tempo (BPM)', ...word(328), default: 120, ...tempo });
add({ key: 'key', section: 'patch', group: 'Patch', label: 'Key', offset: KEY, default: 0, relayout: true, help: 'The key of the harmonist', ...keys });
export const EFFECTS = ['Compressor', 'Wah', 'COSM amp', 'EQ', 'Foot volume', 'Noise suppressor', 'Modulation', 'Delay', 'Chorus', 'Reverb'];
export const CHAIN = 342, PLACES = 10, FLAG = [100, 101, 84, 102, null, 107, 103, 104, 105, 106];
/** Every effect once: the places that repeat one take those that are missing. */
export const chainOf = (d) => { const seen = new Set(), c = Array.from(d.slice(CHAIN, CHAIN + PLACES), (e) => (e < PLACES && !seen.has(e) ? (seen.add(e), e) : -1)), left = range(PLACES).filter((e) => !seen.has(e)); return c.map((e) => (e < 0 ? left.shift() : e)); };
add({ key: 'mix', section: 'patch', group: 'Order of effects', label: 'Mixer after', offset: 341, default: 0, options: [[0, 'Input'], ...range(10, (i) => [i + 1, `Place ${i + 1}`])], control: 'list', help: 'Where the COSM guitar and the pickup sound come together (CHAIN MIX)' });
for (const n of range(PLACES)) add({ key: `chain${n + 1}`, section: 'patch', group: 'Order of effects', label: `Place ${n + 1}`, offset: CHAIN + n, default: n, options: list(EFFECTS), control: 'list', relayout: true, help: 'The effect that was here takes the other one\'s place', get: (d) => chainOf(d)[n], set: (d, e) => { const c = chainOf(d), m = c.indexOf(e); c[m] = c[n]; c[n] = e; d.set(c, CHAIN); } });

// ------------------------------------------------------------------ pedals and assigns
const SWITCHES = { min: 0, max: 1, options: ONOFF };
/** [the unit's name for it, card, setting, its values] */
export const TARGETS = RAW.map(([name, to]) => {
  if (/^\d+$/.test(to)) { const r = rows[Number(to)], kind = r.k < 0 ? '' : r.sect === 'guitar' ? `${GUITARS[r.k]}: ` : r.sect === 'mod' ? `${MODS[r.k]}: ` : ''; return { name, group: r.sect === 'guitar' ? 'COSM guitar' : r.group, text: r.sect === 'guitar' ? `${r.group}: ${r.label}` : `${kind}${r.label}`, param: K.get(r.key), row: r }; }
  return { name, group: 'Patch', text: { level: 'Level', bpm: 'Tempo (BPM)', key: 'Key', onoff: 'Tuner on' }[to], param: to === 'onoff' ? SWITCHES : K.get(to) };
});
/** The values of a target: range and texts of the setting that it changes. */
export const targetValues = (t) => { const p = TARGETS[t].param; return p.options ? { min: 0, max: p.options.length - 1, options: p.options, format: undefined, parse: undefined, control: 'list' } : { min: p.min, max: p.max, format: p.format, parse: p.parse, unit: p.unit, options: undefined, control: 'text' }; };
const GROUPS = [...new Set(TARGETS.map((t) => t.group))], members = GROUPS.map((g) => TARGETS.flatMap((t, i) => (t.group === g ? [i] : [])));
const NUMBERS = [...range(31, (i) => i + 1), ...range(32, (i) => i + 64)];
const SOURCES = list('EXP pedal', 'CTL pedal', 'SUB EXP', 'SUB CTL 1', 'SUB CTL 2', 'GK volume', 'GK S1/S2', NUMBERS.map((n) => `MIDI CC ${n}`)), MODE = (a) => list(a, 'Toggle');
function control(key, group, o, flag, rowsOf) {
  const base = { section: 'control', group, generator: false }, targetOf = (d) => Math.min(TARGETS.length - 1, word(o).get(d)), setTarget = (d, t) => { if (word(o).get(d) === t) return; word(o).set(d, t); const v = targetValues(t); word(o + 2).set(d, v.min); word(o + 4).set(d, v.max); };
  const at = (d) => GROUPS.indexOf(TARGETS[targetOf(d)].group);
  add({ ...base, key: `${key}_on`, label: 'On', offset: flag, options: ONOFF, control: 'switch', default: 0 });
  add({ ...base, key: `${key}_group`, label: 'Changes', offset: o, options: list(GROUPS), control: 'list', relayout: true, derived: true, get: at, set: (d, g) => { if (at(d) !== g) setTarget(d, members[g][0]); } });
  add({ ...base, key: `${key}_target`, label: 'Target', offset: o, size: 2, options: list(TARGETS.map((t) => t.text)), control: 'list', relayout: true, get: targetOf, set: setTarget, help: 'It works only while that effect or type is in use', dynamic: (d) => ({ options: members[at(d)].map((t) => [t, TARGETS[t].text]) }) });
  for (const [n, k, label, help] of [[2, 'min', 'Min', 'The value when the control is at its lowest or off'], [4, 'max', 'Max', 'The value when the control is at its highest or on']]) add({ ...base, key: `${key}_${k}`, label, ...word(o + n), min: 0, max: 4800, help, dynamic: (d) => targetValues(targetOf(d)) });
  for (const p of rowsOf) add({ ...base, ...p, key: `${key}_${p.key}` });
}
const mode = (o, a) => ({ key: 'mode', label: 'Mode', offset: o, options: MODE(a), control: 'list', help: `Toggle: each press changes over` });
control('exp', 'EXP pedal', 272, 316, []); control('ctl', 'CTL pedal', 278, 317, [mode(284, 'Normal')]); control('gkvol', 'GK volume', 286, 318, []); control('gks', 'GK S1/S2', 292, 319, [mode(298, 'Up and down')]);
for (const n of range(8)) {
  const o = 208 + 8 * n, lo = 300 + n, hi = 308 + n;
  control(`as${n + 1}`, `Assign ${n + 1}`, o, 320 + n, [
    { key: 'source', label: 'Source', offset: o + 6, options: SOURCES, control: 'list' }, mode(o + 7, 'Normal'),
    { key: 'lo', label: 'Range from', offset: lo, min: 0, max: 126, relayout: true, get: (d) => d[lo], set: (d, v) => { d[lo] = v; d[hi] = Math.max(d[hi], v + 1); }, help: 'The part of the control\'s travel that is used' },
    { key: 'hi', label: 'Range to', offset: hi, min: 1, max: 127, default: 127, relayout: true, get: (d) => d[hi], set: (d, v) => { d[hi] = v; d[lo] = Math.min(d[lo], v - 1); }, help: 'The part of the control\'s travel that is used' },
  ]);
}
export const SECTIONS = [{ key: 'patch', label: 'Patch' }, { key: 'guitar', label: 'COSM guitar' }, { key: 'amp', label: 'COSM amp' }, { key: 'fx', label: 'Tone effects' }, { key: 'mod', label: 'Modulation' }, { key: 'delay', label: 'Delay, chorus, reverb' }, { key: 'control', label: 'Pedals and assigns' }];

// ------------------------------------------------------------------ name, a plain patch
/** Codes 7E and 7F are arrows in the unit's own letters. */
const ARROWS = { 0x7e: '→', 0x7f: '←' };
export const nameOf = (d, at = NAME) => Array.from(d.slice(at, at + CHARS), (c) => ARROWS[c] ?? (c >= 32 && c < 126 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export function setName(d, text, at = NAME) { const t = [...String(text ?? '')], back = { '→': 0x7e, '←': 0x7f }; for (const i of range(CHARS)) { const c = i < t.length ? back[t[i]] ?? t[i].charCodeAt(0) : 32; d[at + i] = c >= 32 && c < 128 ? c : 32; } return d; }
export function blank() {
  const d = new Uint8Array(SIZE); for (const r of rows) if (r.k <= 0) store(d, r.o, r.wide, r.first);
  for (const p of PARAMS) if (p.section === 'patch' && !p.key.startsWith('chain')) store(d, p.offset, p.size === 2, p.default);
  d.set(range(PLACES), CHAIN); d[GT + 1] = 1; const foot = TARGETS.findIndex((t) => t.name === 'FX:FV LEVEL');
  for (const o of [272, 278, 286, 292, ...range(8, (n) => 208 + 8 * n)]) { store(d, o, true, foot); store(d, o + 4, true, 100); } for (const n of range(8)) d[308 + n] = 127;
  return setName(d, 'NEW');
}

// ------------------------------------------------------------------ the system settings
/** [address, bytes] of the blocks, one after the other in the editor's copy. */
export const BLOCKS = [[[0, 0, 0, 0], 1], [[1, 0, 0, 0], 2], [[2, 0, 0, 0], 8], [[3, 0, 0, 0], 2], [[4, 0, 0, 0], 1], [[5, 0, 0, 0], 144], [[6, 0, 0, 0], 8], [[7, 0, 0, 0], 1], [[9, 0, 0, 1], 15], [[9, 0, 2, 0], 768]];
const START = BLOCKS.map((_, i) => BLOCKS.slice(0, i).reduce((a, b) => a + b[1], 0)); export const SYSTEM_SIZE = 950;
export const SYSTEM = [], MAPS = START[9], DRIVER = START[5];
const sys = (block, o, key, section, group, label, kind, more) => SYSTEM.push({ key, section, group, label, offset: START[block] + o, ...(Array.isArray(kind) ? { options: kind, control: kind === ONOFF ? 'switch' : 'list' } : kind), ...more });
const num = (min, max, more) => ({ min, max, ...more }), dB = { min: 0, max: 40, ...KINDS.dB };
sys(4, 0, 'output', 'unit', 'Output', 'Connected to', list('Guitar amp, combo', 'Guitar amp, stack', 'Power amp input, combo', 'Power amp input, stack', 'Line / phones'), { default: 4 });
sys(2, 0, 'globalOn', 'unit', 'All patches', 'On', ONOFF); sys(2, 1, 'globalLow', 'unit', 'All patches', 'Low gain', dB, { default: 20 }); sys(2, 2, 'globalHigh', 'unit', 'All patches', 'High gain', dB, { default: 20 }); sys(2, 3, 'globalNs', 'unit', 'All patches', 'Noise suppressor', dB, { default: 20 }); sys(2, 4, 'globalReverb', 'unit', 'All patches', 'Reverb', num(0, 100, scaled((v) => `${2 * v} %`, (x) => x / 2)), { default: 50 });
sys(3, 0, 'pitch', 'unit', 'Tuner', 'Reference', num(0, 10, scaled((v) => `${435 + v} Hz`, (x) => x - 435)), { default: 5 }); sys(3, 1, 'mute', 'unit', 'Tuner', 'Mute', ONOFF);
sys(0, 0, 'contrast', 'unit', 'Display', 'Contrast', num(1, 16), { default: 8 }); sys(7, 0, 'dial', 'unit', 'Display', 'PATCH/VALUE dial', list('Patch number and value', 'Value only'));
sys(1, 0, 'downUp', 'pedals', 'GK pickup', 'DOWN/S1, UP/S2', list('Assignable', 'Master level', 'Pedal function', 'Patch select', 'Pickup select', 'Tuner / BPM')); sys(1, 1, 'synthVol', 'pedals', 'GK pickup', 'SYNTH VOL', list('Assignable', 'Pickup level', 'Mixer level', 'Master level'));
sys(6, 0, 'bankSw', 'pedals', 'Pedals', 'Bank switch', list('Wait for a number', 'Number 1', 'Same number')); sys(6, 1, 'bankMin', 'pedals', 'Pedals', 'Lowest bank', num(1, 65), { default: 1 }); sys(6, 2, 'bankMax', 'pedals', 'Pedals', 'Highest bank', num(1, 65), { default: 65 });
for (const n of [1, 2]) sys(6, 2 + n, `sub${n}`, 'pedals', 'Pedals', `SUB CTL ${n}`, list('Assignable', 'Tuner', 'Tempo (tap)', 'Pickup to front', 'Pickup to rear'));
sys(6, 5, 'hold', 'pedals', 'Pedals', 'Hold EXP and GK volume', ONOFF, { help: 'Keeps the values of the pedal and of GK volume when the patch changes' });
// the unit does not take a released value over the pressed one
const heel = START[6] + 6; sys(6, 6, 'heel', 'pedals', 'EXP pedal calibration', 'Released', num(0, 127), { relayout: true, get: (d) => d[heel], set: (d, v) => { d[heel] = v; d[heel + 1] = Math.max(d[heel + 1], v); } }); sys(6, 7, 'toe', 'pedals', 'EXP pedal calibration', 'Pressed', num(0, 127), { default: 127, relayout: true, get: (d) => d[heel + 1], set: (d, v) => { d[heel + 1] = v; d[heel] = Math.min(d[heel], v); } });
const CC = list('Off', NUMBERS.map((n) => `CC ${n}`));
sys(8, 0, 'channel', 'midi', 'MIDI', 'Channel', list(range(16, (i) => `${i + 1}`))); sys(8, 1, 'omni', 'midi', 'MIDI', 'Omni', ONOFF, { default: 1 }); sys(8, 2, 'pcOut', 'midi', 'MIDI', 'Send program change', ONOFF); sys(8, 3, 'pcMap', 'midi', 'MIDI', 'Program change picks', list('The patch of the same number (FIX)', 'By the program map (PROG)'));
for (const [i, t] of ['EXP pedal', 'CTL pedal', 'SUB CTL 1', 'SUB CTL 2'].entries()) sys(8, 4 + i, `cc${i}`, 'midi', 'Controllers sent', t, CC);
sys(5, 0, 'driver', 'driver', 'Guitar in use', 'Setting', list('A', 'B', 'C', 'D', 'E'));
export const DRIVERS = range(5, (n) => DRIVER + 4 + 28 * n);
for (const n of range(5)) {
  const o = 4 + 28 * n, L = 'ABCDE'[n], g = `Setting ${L}`, k = `drv${L}`, s = (at, key, label, kind, more) => sys(5, o + at, k + key, 'driver', g, label, kind, more);
  s(0, 'type', 'Pickup', list('GK-2A', 'GK-2', 'Piezo')); s(1, 'dir', 'Direction', list('Normal', 'Reverse')); s(2, 'scale', 'Scale', list(range(41, (i) => `${620 + i} mm`), 'ST', 'LP'), { default: 41 }); s(3, 'phase', 'Guitar pickup phase', list('Normal', 'Inverse')); s(4, 'pos', 'S1/S2 position', list('Normal', 'Reverse')); s(26, 'gk', 'GK connected', list('Auto', 'On', 'Off'), { help: 'Version 2 or later' });
  for (const i of range(6)) s(14 + i, `br${i + 1}`, `Bridge to pickup ${i + 1}`, num(0, 20, scaled((v) => `${v + 10} mm`, (x) => x - 10)), { default: 10 });
  for (const i of range(6)) s(20 + i, `sens${i + 1}`, `Sensitivity ${i + 1}`, num(0, 100), { default: 50 });
}
/** Number of a patch as the unit shows it: 0 = 1-1, 259 = 65-4. */
export const place = (n) => `${Math.floor(n / 4) + 1}-${(n % 4) + 1}`;
const ALL = range(260, (n) => [n, `${n < 100 ? 'User' : 'Preset'} ${place(n)}`]);
for (const b of range(3)) for (const i of range(128)) { const o = MAPS + 256 * b + 2 * i; SYSTEM.push({ key: `map${b}_${i + 1}`, section: 'map', group: `Bank ${b}`, label: `Program ${i + 1}`, offset: o, size: 2, options: ALL, control: 'list', default: Math.min(259, b * 100 + (i % 100)), get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } }); }
export const SYSTEM_SECTIONS = [{ key: 'unit', label: 'Unit' }, { key: 'driver', label: 'Guitar settings' }, { key: 'pedals', label: 'Pedals and GK' }, { key: 'midi', label: 'MIDI' }, { key: 'map', label: 'Program maps' }];
export function blankSystem() { const d = new Uint8Array(SYSTEM_SIZE); for (const p of SYSTEM) if (p.set) p.set(d, p.default ?? 0); else d[p.offset] = p.default ?? 0; for (const [n, at] of DRIVERS.entries()) setName(d, `Guitar ${'ABCDE'[n]}`, at + 5); return d; }
