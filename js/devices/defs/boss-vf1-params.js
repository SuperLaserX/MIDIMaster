// Boss VF-1 effects processor: the settings of a patch and of the utility memory, as its OS 1.13 shows and takes them
// (docs/devices/boss-vf1.md). A patch is 194 bytes: algorithm, category, name, four assigns of 16 bytes, then from byte 82 the
// settings of its algorithm. In messages each byte goes as two halves, the high one first.

import { dt1, intToAddr } from '../../core/midi/roland.js';
import { programList } from '../generic/program-list.js';
import { TEXTS, SHOWN, BLOCKS, ALGORITHMS, PRESETS } from './boss-vf1-data.js';

export { PRESETS };
export const MODEL = [0x00, 0x23], SIZE = 194, NAME = 4, CHARS = 13, ASSIGN = 18, ASSIGNS = 4, SOUND = 82;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), list = (...t) => t.map((x, i) => [i, x]);
export const ONOFF = list('Off', 'On');
export const nibbles = (bytes) => Array.from(bytes).flatMap((v) => [v >> 4, v & 15]);
export const PLAYED = 0x20 << 14, UTILITY = 8 << 14;
/** Bytes into one of the VF-1's areas, from byte `offset` of it on. */
export const put = (ctx, area, offset, bytes) => dt1(MODEL, ctx?.deviceId ?? 0, intToAddr(area + 2 * offset, 3), nibbles(bytes));
/** One change of the patch being played, heard at once. */
export const change = (ctx, d, offset, size = 1) => put(ctx, PLAYED, offset, d.slice(offset, offset + size));

// ------------------------------------------------------------------ texts of values
const unpack = (runs) => runs.flatMap((r) => { if (!Array.isArray(r)) return [r]; const [from, step, n, digits, unit, plus] = r; return range(n).map((i) => { const v = from + step * i; return `${plus && v > 1e-9 ? '+' : ''}${(Math.abs(v) < 1e-9 ? 0 : v).toFixed(digits)}${unit}`; }); });
const texts = TEXTS.map(unpack), key = (t) => String(t).toLowerCase().replace(/[\s×x♩]/g, '');
/** A setting's values as a switch, a list or a knob: `min` the lowest stored value. */
function values(t, min) {
  const all = texts[t], long = TEXTS[t].some((r) => Array.isArray(r) && r[2] > 21) || (all.length > 21 && all.some((x) => /\d:\d/.test(x))) || (TEXTS[t].length === 1 && Array.isArray(TEXTS[t][0]) && all.length > 6);
  if (all.join() === 'OFF,ON') return { options: ONOFF, control: 'switch' };
  if (!long) return { options: all.map((x, i) => [min + i, x]), control: 'list' };
  const number = (x) => { const m = /[-+]?\d+(\.\d+)?/.exec(x); return m ? Number(m[0]) : NaN; }, plain = all.map((x) => (/^BPM|^[A-Z]+$/.test(x) ? NaN : number(x)));
  return {
    min, max: min + all.length - 1, format: (v) => all[v - min] ?? String(v), ...(all.length > 200 ? { control: 'number' } : {}),
    parse: (x) => { const k = key(x), i = all.findIndex((y) => key(y) === k); if (i >= 0) return min + i; const n = number(String(x)); if (!Number.isFinite(n)) return undefined; let best = -1; plain.forEach((y, j) => { if (Number.isFinite(y) && (best < 0 || Math.abs(y - n) < Math.abs(plain[best] - n))) best = j; }); return best < 0 ? undefined : min + best; },
  };
}
export const valueText = (r, v) => texts[r[5]][v - r[4]] ?? String(v);

// ------------------------------------------------------------------ algorithms, blocks, what shows
export const CATEGORIES = list('E.GUITAR', 'A.GUITAR', 'BASS', 'KEYBOARD', 'VOCAL', 'GROOVE', 'REVERB', 'RSS', 'STUDIO', 'MASTER', 'OTHERS1', 'OTHERS2', 'OTHERS3');
const TITLES = {
  COMP: 'Compressor / Limiter', WAH: 'Wah', 'PREAMP/SP.SIM': 'Preamp / Speaker Simulator', '4BAND EQ': '4-Band Equalizer', EQ: 'Equalizer / Touch Wah', EQ1: 'Left: 4-Band Equalizer', EQ2: 'Right: 4-Band Equalizer', 'NS.SUPPRESSOR': 'Noise Suppressor', MOD: 'Modulation', SFX: 'Special Effects',
  DELAY: 'Delay', CHORUS: 'Chorus', REVERB: 'Reverb', MASTER: 'Master', OCTAVE: 'Octave', DISTORTION: 'Distortion', ACOUSTIC: 'Acoustic Processor', AFB: 'Anti-Feedback', '2x2 CHORUS': '2x2 Chorus', 'RING MODULATOR': 'Ring Modulator', 'PITCH SHIFTER': 'Pitch Shifter', 'STEREO CHORUS': 'Stereo Chorus',
  'TREMOLO/PAN': 'Tremolo / Pan', OVERDRIVE: 'Overdrive', ROTARY: 'Rotary Speaker', 'DE-ESSER': 'De-Esser', ENHANCER: 'Enhancer', VOCODER: 'Vocoder', VoiceTRANSFORMER: 'Voice Transformer', '3BAND ISOLATOR': '3-Band Isolator', 'STEREO DELAY': 'Stereo Delay', LOFI: 'Lo-Fi Box', GATE: 'Gate', 'RSS PROCESSOR': 'RSS Processor',
  FLANGER: 'Flanger', 'RSS PANNER': 'RSS Panner', 'MULTI TAP DELAY': 'Multi Tap Delay', 'TAPE ECHO 201': 'Tape Echo 201', 'SPACE CHORUS': 'Space Chorus', 'STEREO FLANGER': 'Stereo Flanger', 'STEREO PHASER': 'Stereo Phaser', 'ST.PITCH SHIFTER': 'Stereo Pitch Shifter Delay', '10bandGRAPHIC EQ': '10-Band Graphic Equalizer', 'HUM CANCELER': 'Hum Canceler', 'VOCAL CANCELER': 'Vocal Canceler',
  SpModelCONVERTER: 'Speaker Model', 'BASS CUT FLT': 'Bass Cut Filter', 'LOW FREQ TRIMMER': 'Low Frequency Trimmer', 'HighFREQ TRIMMER': 'High Frequency Trimmer', LIMITER: 'Limiter', 'MIC CONVERTER': 'Mic Converter', DISTANCE: 'Distance',
};
const titleOf = (head) => { const m = /^([LR])ch ?(.+)$/.exec(head); return m ? `${m[1] === 'L' ? 'Left' : 'Right'}: ${TITLES[m[2]] ?? m[2]}` : TITLES[head] ?? head; };
const KEEP = /^(EQ|BPM|RSS|FX|NS|PWM|FLT|HPF|FB|F|Q|L|R|C|S|M|XOVER)$/;
const LABELS = { 'ON/OFF': 'Effect', 'SELECT': 'Select', 'PROX.FX': 'Prox.Fx', 'AntiPHASE LowLEVEL': 'Anti-Phase Low Level', 'AntiPHASE MidLEVEL': 'Anti-Phase Mid Level', 'HighDAMP FREQUENCY': 'High Damp Frequency', 'RealtimeModify FLT': 'Realtime Modify FLT' };
/** The setting's name as the display has it, in small letters. */
const labelOf = (t) => LABELS[t] ?? t.replace(/[A-Za-z]+/g, (w) => (KEEP.test(w) || !/^[A-Z]+$/.test(w) ? w : w[0] + w.slice(1).toLowerCase())).replace(/ ?\[/, ' [');

/** Does a condition of the data (see SHOWN) hold for the block starting at `base`? */
export const holds = (t, base, d) => { if (!Array.isArray(t)) return !!t; const v = d[base + t[0]]; for (let i = 1; i < t.length; i++) if (v >= t[i][0] && v <= t[i][1]) return t[i].length > 2 ? holds(t[i][2], base, d) : true; return false; };
const places = (t, base, out) => { if (Array.isArray(t)) { out.add(base + t[0]); t.slice(1).forEach((r) => places(r[2], base, out)); } return out; };
const RECORDS = BLOCKS.map(([short, recs]) => [short, recs.map((x) => [...x.slice(0, 6), SHOWN[x[6]]])]);
/** The algorithms: name, blocks {name, title, base, recs, on}, targets, start, kinds. A setting: [name, heading, place, bytes, lowest, texts, shown]. */
export const ALGOS = ALGORITHMS.map(([name, blocks, targets, start, kinds], n) => ({
  n, name, targets, start, kinds: new Map(kinds),
  blocks: blocks.map(([k, base]) => { const [short, recs] = RECORDS[k]; return { name: short, title: n === 2 && short === 'COMP' ? 'Compressor / Defretter' : titleOf(recs[0][1]), base, recs, on: recs[0][0] === 'ON/OFF' && recs[0][6] === 1 ? base + recs[0][2] : -1 }; }),
}));
export const algorithm = (d) => ALGOS[d[1]] ?? ALGOS[0];
/** The two effects of an algorithm that can be moved: [byte with the place, block]. */
export const MOVED = { 0: [[111, 'PREAMP'], [128, 'MOD']], 1: [[111, 'PREAMP'], [128, 'SFX']], 2: [[107, 'PREAMP'], [142, 'MOD']] };
/** The blocks in the order of the signal, without the master level. */
export function chainOf(d) {
  const a = algorithm(d), all = a.blocks.filter((b) => b.name !== 'MASTER'), moved = MOVED[a.n]; if (!moved) return all;
  const out = all.filter((b) => !moved.some((m) => m[1] === b.name));
  for (const [o, name] of [...moved].sort((x, y) => d[x[0]] - d[y[0]])) out.splice(d[o], 0, all.find((b) => b.name === name));
  return out;
}
/** Where the two are after one of them, at x with the other at y, is put at v: [it, the other]. As the unit does it. */
function placed(bass, x, y, v) {
  if (v === x) return [x, y];
  if (!bass) { const rank = y - (x < y ? 1 : 0); return [v, v === y ? (y > 0 ? y - 1 : 1) : rank + (v <= rank ? 1 : 0)]; }
  // BASS MULTI: the other keeps its place unless it is taken, and nothing goes between COMP and OCTAVE
  if (x < 2 && y < 2 && v < 2) return [v, x];
  if (v === 1 && y > 0) v = 2; if (v === 2 && y === 0) v = 3;
  return [v, v === 0 ? (y === 0 ? 1 : Math.max(3, y)) : v === y ? (y < 8 ? y + 1 : 7) : y];
}
/** Put one of the two at a place: the other moves along. */
export function move(d, offset, to) {
  const m = MOVED[d[1]]; if (!m) return; const other = m.find(([o]) => o !== offset)[0]; [d[offset], d[other]] = placed(d[1] === 2, d[offset], d[other], to);
}
/** Changes, [byte, place], that lead to the two places wanted from any others. */
export function placeSteps(d) {
  const m = MOVED[d[1]]; if (!m) return []; const [[a], [b]] = m, seen = new Map([['5,8', []]]), list = [[5, 8]];
  for (const [x, y] of list) {
    const way = seen.get(`${x},${y}`); if (x === d[a] && y === d[b]) return [[b, 8], [a, 5], ...way];
    for (let v = 0; v < 18; v++) { const at = v % 9, [p, q] = v < 9 ? placed(d[1] === 2, x, y, at) : placed(d[1] === 2, y, x, at).reverse(), k = `${p},${q}`; if (!seen.has(k)) { seen.set(k, [...way, [v < 9 ? a : b, at]]); list.push([p, q]); } }
  }
  return [];
}

// ------------------------------------------------------------------ parameters
const params = [], add = (p) => { params.push(p); return p; };
const relays = (ctx, d, offsets) => { const out = []; let run = null; for (const o of [...new Set(offsets)].sort((a, b) => a - b)) { if (run && o === run[0] + run[1]) run[1]++; else out.push(run = [o, 1]); } return out.map(([o, n]) => change(ctx, d, o, n)); };
/** The setting of the time that a fine time (r) adds to. */
const coarseOf = (b, r) => (/FINE TIME/.test(r[0]) ? b.recs.find((x) => x[2] === r[2] - 1) : null);
/** A fine time does nothing, and the unit does not take it, while its time is a note length of the tempo. */
const idle = (b, r, d) => { const c = coarseOf(b, r); return !!c && /^BPM/.test(valueText(c, d[b.base + c[2]])); };
/** A microphone converter from MIN.CN goes to two kinds only: [value of INPUT, the OUTPUTs it has]. */
const MINI = 3, FROM_MINI = [0, 4], isMic = (b) => /:MIC$/.test(b.name);
/** The bytes of a block that are in use now. */
const used = (b, d) => b.recs.filter((r) => r[2] >= 0 && holds(r[6], b.base, d) && !idle(b, r, d)).flatMap((r) => range(r[3], b.base + r[2]));

add({ key: 'algorithm', label: 'Algorithm', section: 'patch', group: 'Algorithm', offset: 1, options: ALGOS.map((a) => [a.n, a.name]), control: 'list', relayout: true, generator: false, help: 'The effects of this patch. Another algorithm starts with its own settings', set: (d, v) => { if (d[1] !== v) start(d, v); }, send: (_v, ctx, d) => playMessages(d, ctx) });
add({ key: 'category', label: 'Category', section: 'patch', group: 'Algorithm', offset: 3, options: CATEGORIES, control: 'list', generator: false, help: 'Used by CATEGORY on the unit to look for patches', send: (_v, ctx, d) => change(ctx, d, 2, 2) });
for (const a of ALGOS) {
  const taken = new Map(), steer = a.blocks.reduce((s, b) => b.recs.reduce((t, r) => places(r[6], b.base, t), s), new Set());
  for (const b of a.blocks) for (const r of /EQ/.test(b.name) ? [...b.recs].sort((x, y) => x[2] - y[2]) : b.recs) { // the bands in a row
    const [name, head, place, size, min, text, shown] = r; if (place < 0 || !shown) continue;
    const o = b.base + place, twin = taken.get(o) ?? 0; taken.set(o, twin + 1);
    const p = { key: `a${a.n}_${o}${twin ? String.fromCharCode(97 + twin) : ''}`, label: labelOf(name), section: b.name === 'MASTER' ? 'patch' : 'fx', group: b.title, offset: o, ...values(text, min), rec: r, algo: a.n };
    if (size === 2) Object.assign(p, { size: 2, get: (d) => d[o] * 256 + d[o + 1], set: (d, v) => { d[o] = v >> 8; d[o + 1] = v & 255; } });
    const kinds = a.kinds.get(o), sub = /\((.+)\)/.exec(head)?.[1];
    if (kinds) {
      p.set = (d, v) => { if (d[o] === v) return; d[o] = v; for (const [at, x] of kinds[v] ?? []) d[at] = x; inside(b, d); fitAssigns(d); };
      p.send = (_v, ctx, d) => [change(ctx, d, o), ...relays(ctx, d, used(b, d).filter((x) => x > o && x !== MOVED[a.n]?.find((m) => m[1] === b.name)?.[0])), ...assignMessages(d, ctx)]; p.help = 'Another kind starts with its own settings';
    } else if (name === 'POSITION') { p.options = range(9).map((v) => [v, String(v + 1)]); p.control = 'list'; p.set = (d, v) => move(d, o, v); p.send = (_v, ctx, d) => change(ctx, d, o); p.help = 'The place in the order of the effects, from the input'; }
    else if (steer.has(o) && name !== 'ON/OFF') { // settings that come up with it: the unit may hold others than the editor
      const put1 = p.set ?? ((d, v) => { d[o] = v; }); p.set = (d, v) => { put1(d, v); inside(b, d); fitAssigns(d); };
      p.send = (_v, ctx, d) => [change(ctx, d, o, size), ...relays(ctx, d, used(b, d).filter((x) => x !== o && x !== b.on && !a.kinds.has(x) && !MOVED[a.n]?.some((m) => m[0] === x))), ...assignMessages(d, ctx)];
    } else p.send = (_v, ctx, d) => change(ctx, d, o, size);
    if (sub) p.kind = sub;
    const fine = b.recs.find((x) => coarseOf(b, x) === r); if (fine) { p.send = (_v, ctx, d) => change(ctx, d, o, 2); }
    if (isMic(b) && name === 'INPUT') { p.relayout = true; p.set = (d, v) => { d[o] = v; inside(b, d); }; p.send = (_v, ctx, d) => change(ctx, d, o, 2); }
    if (kinds || steer.has(o) || name === 'POSITION' || (name === 'ON/OFF')) p.relayout = true;
    if (name === 'MASTER BPM') p.help = 'The tempo for times and rates set to BPM. MIDI: from the MIDI clock. GLOBAL: the Global BPM of the Utility page';
    p.dynamic = (d) => (d[1] !== a.n || !holds(shown, b.base, d) || idle(b, r, d) ? { hidden: true } : isMic(b) && name === 'OUTPUT' && d[o - 1] === MINI ? { options: p.options.filter(([v]) => FROM_MINI.includes(v)) } : {});
    add(p);
  }
}

// ------------------------------------------------------------------ assigns
export const SOURCES = list('ExpPEDAL', 'CONTROL1', 'CONTROL2', ...[...range(31, 1), ...range(32, 64)].map((n) => `MIDI-${n}`));
const GLOBAL = [['GLOBAL', 'Tuner On/Off'], ['GLOBAL', 'Effects On/Off']], SWITCH = { min: 0, max: 1, options: ONOFF, control: 'list', format: undefined, parse: undefined };
const word = (d, o) => d[o] * 256 + d[o + 1], setWord = (d, o, v) => { d[o] = v >> 8; d[o + 1] = v & 255; };
const recOf = (a, t) => { const x = a.targets[t]; return x ? [a.blocks[x[0]], a.blocks[x[0]].recs[x[1]]] : null; };
/** Can an assign control target t now? Not a setting of a kind of effect that is not chosen. */
export const reachable = (d, t) => { const a = algorithm(d); if (t < 2) return true; const x = recOf(a, t); return !!x && holds(x[1][6], x[0].base, d); };
export const targetCount = (d) => algorithm(d).targets.length;
export const targetName = (d, t) => { const x = recOf(algorithm(d), t); return x ? [x[0].title + (/\((.+)\)/.test(x[1][1]) ? ` (${/\((.+)\)/.exec(x[1][1])[1]})` : ''), labelOf(x[1][0]).replace(/^Effect$/, 'On/Off')] : GLOBAL[t] ?? ['', String(t)]; };
/** The values of a target: those of the setting it changes. */
export function targetValues(d, t) { const x = recOf(algorithm(d), t); if (!x) return SWITCH; const v = values(x[1][5], x[1][4]); return v.options ? { min: v.options[0][0], max: v.options.at(-1)[0], format: undefined, parse: undefined, ...v, control: 'list' } : { options: undefined, control: undefined, ...v }; }
/** Every assign on a target that can be reached, its ends inside the target's values: what the unit would make of it. */
export function fitAssigns(d) {
  for (let n = 0; n < ASSIGNS; n++) {
    const o = ASSIGN + 16 * n, count = targetCount(d); let t = word(d, o + 4), moved = false;
    if (t >= count) { t = count - 1; moved = true; }
    if (!reachable(d, t)) { const up = range(count - t, t).find((x) => reachable(d, x)), down = range(t).findLast((x) => reachable(d, x)); t = up ?? down; moved = true; }
    const v = targetValues(d, t); setWord(d, o + 4, t);
    if (moved) { setWord(d, o, v.min); setWord(d, o + 2, v.max); } else for (const k of [0, 2]) setWord(d, o + k, Math.max(v.min, Math.min(v.max, word(d, o + k))));
    setWord(d, o + 6, Math.min(65, word(d, o + 6))); setWord(d, o + 8, Math.min(2, word(d, o + 8))); setWord(d, o + 14, word(d, o + 14) ? 1 : 0);
    const hi = Math.max(1, Math.min(127, word(d, o + 12))); setWord(d, o + 12, hi); setWord(d, o + 10, Math.min(hi - 1, word(d, o + 10)));
  }
  return d;
}
/** The targets first: with a new one the unit sets Min and Max itself. Then all of the four. */
export const assignMessages = (d, ctx, area = PLAYED) => [...range(ASSIGNS).map((n) => ASSIGN + 16 * n + 4), 0].map((o) => (o ? put(ctx, area, o, d.slice(o, o + 2)) : put(ctx, area, ASSIGN, d.slice(ASSIGN, ASSIGN + 64))));
const reach = (d) => range(targetCount(d)).filter((t) => reachable(d, t)), groupsOf = (d) => [...new Set(reach(d).map((t) => targetName(d, t)[0]))];
range(ASSIGNS).forEach((n) => {
  const o = ASSIGN + 16 * n, base = { section: 'assign', group: `Assign ${n + 1}`, generator: false }, W = (k) => ({ offset: o + k, size: 2, get: (d) => word(d, o + k), set: (d, v) => setWord(d, o + k, v), send: (_v, ctx, d) => change(ctx, d, o + k, 2) });
  const target = (d) => word(d, o + 4), aim = (d, t) => { if (target(d) === t) return; const v = targetValues(d, t); setWord(d, o + 4, t); setWord(d, o, v.min); setWord(d, o + 2, v.max); }, all = (_v, ctx, d) => [change(ctx, d, o + 4, 2), change(ctx, d, o, 16)];
  const ends = (d) => targetValues(d, target(d));
  add({ ...base, key: `as${n + 1}_on`, label: 'Assign', ...W(14), options: ONOFF, control: 'switch' });
  add({ ...base, key: `as${n + 1}_group`, label: 'Changes', offset: o + 4, size: 2, options: range(16).map((g) => [g, String(g + 1)]), control: 'list', relayout: true, get: (d) => groupsOf(d).indexOf(targetName(d, target(d))[0]), set: (d, g) => { const now = groupsOf(d); if (now[g] && now[g] !== targetName(d, target(d))[0]) aim(d, reach(d).find((t) => targetName(d, t)[0] === now[g])); }, send: all, dynamic: (d) => ({ options: groupsOf(d).map((g, i) => [i, g]) }) });
  add({ ...base, key: `as${n + 1}_target`, label: 'Target', offset: o + 4, size: 2, options: range(160).map((t) => [t, String(t)]), control: 'list', relayout: true, get: target, set: aim, send: all, dynamic: (d) => { const g = targetName(d, target(d))[0]; return { options: reach(d).filter((t) => targetName(d, t)[0] === g).map((t) => [t, targetName(d, t)[1]]) }; } });
  add({ ...base, key: `as${n + 1}_min`, label: 'Target Min', ...W(0), min: 0, max: 3000, help: 'The value when the control is at its lowest or off', dynamic: ends });
  add({ ...base, key: `as${n + 1}_max`, label: 'Target Max', ...W(2), min: 0, max: 3000, help: 'The value when the control is at its highest or on. Below Target Min: it works the other way round', dynamic: ends });
  add({ ...base, key: `as${n + 1}_source`, label: 'Source', ...W(6), options: SOURCES, control: 'list', help: 'ExpPEDAL: the expression pedal. CONTROL1, 2: foot switches, with Control 1 or 2 of the Utility page on ASSIGNABLE. MIDI-1 to MIDI-95: that controller' });
  add({ ...base, key: `as${n + 1}_mode`, label: 'Source Mode', ...W(8), options: list('NORMAL', 'TOGGLE', 'NRM(TAP)'), control: 'list', help: 'NORMAL: on while the switch is pressed. TOGGLE: each press changes over. NRM(TAP) is offered by the unit but not explained in its manual' });
  add({ ...base, key: `as${n + 1}_lo`, label: 'Source Min', ...W(10), min: 0, max: 126, help: 'The part of the control\'s travel that is used', dynamic: (d) => ({ max: word(d, o + 12) - 1 }) });
  add({ ...base, key: `as${n + 1}_hi`, label: 'Source Max', ...W(12), min: 1, max: 127, help: 'The part of the control\'s travel that is used', dynamic: (d) => ({ min: word(d, o + 10) + 1 }) });
});
export const PARAMS = params;
export const SECTIONS = [{ key: 'patch', label: 'Patch' }, { key: 'fx', label: 'Effects' }, { key: 'assign', label: 'Assigns' }];

// ------------------------------------------------------------------ whole patches
/** Put the unit's own start of an algorithm into the patch; name, category and what assigns can keep stay. */
export function start(d, n) { d[0] = 0; d[1] = n; d.fill(0, SOUND); d.set(ALGOS[n].start, SOUND); return fitAssigns(d); }
export function blank(n = 0) {
  const d = new Uint8Array(SIZE); d.fill(32, NAME, NAME + CHARS); d.set(Array.from('INIT', (c) => c.charCodeAt(0)), NAME); d[3] = [0, 0, 2, 1, 3, 3, 4, 4, 4, 5, 5, 6, 6, 6, 7, 7, 7, 7, 7][n] ?? 8;
  for (let i = 0; i < ASSIGNS; i++) { const o = ASSIGN + 16 * i; d[o + 3] = 100; d[o + 5] = 3; d[o + 13] = 127; }
  return start(d, n);
}
/** Which bytes of a patch mean something now. */
export const inUse = (d) => [1, 3, ...range(CHARS, NAME), ...range(16 * ASSIGNS, ASSIGN), ...algorithm(d).blocks.flatMap((b) => used(b, d))];
/** The settings of a block that show, inside their ranges. (The unit's own start of a kind of effect is not always.) */
function inside(b, d) {
  for (const r of b.recs) {
    if (r[2] < 0 || !holds(r[6], b.base, d)) continue; const o = b.base + r[2], v = r[3] === 2 ? word(d, o) : d[o], w = texts[r[5]].join() === 'OFF,ON' ? v & 1 /* the unit keeps other things in the rest */ : Math.max(r[4], Math.min(r[4] + texts[r[5]].length - 1, v));
    if (w !== v) { if (r[3] === 2) setWord(d, o, w); else d[o] = w; }
  }
  if (isMic(b) && d[b.base + 1] === MINI && !FROM_MINI.includes(d[b.base + 2])) d[b.base + 2] = FROM_MINI[1];
}
/** Every value inside its range, so that the unit takes the patch as it is. */
export function fit(src) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => src[i] ?? 0); d[0] = d[2] = d[NAME + CHARS] = 0; if (d[1] >= ALGOS.length) d[1] = 0; if (d[3] > 12) d[3] = 10;
  for (let i = NAME; i < NAME + CHARS; i++) if (d[i] < 0x20 || d[i] > 0x7d) d[i] = 32;
  const m = MOVED[d[1]];
  for (const b of algorithm(d).blocks) inside(b, d);
  if (m && !placeSteps(d).length) { const v = d[m[1][0]]; d[m[1][0]] = v === 8 ? 5 : 8; if (d[m[0][0]] === d[m[1][0]] || !placeSteps(d).length) d[m[0][0]] = 5; move(d, m[1][0], v); }
  return fitAssigns(d);
}
/** What the unit does not take right in one go: the places of the two effects that move, and the assigns, whose ends it sets with a new target. */
export const finish = (d, ctx, area = PLAYED) => [...placeSteps(d).map(([o, v]) => put(ctx, area, o, [v])), ...assignMessages(d, ctx, area)];
/** The patch being played, all of it, on every page of the unit: the algorithm first, then its settings (a kind of effect comes before
 *  its settings), the places of the two effects that move, the name and the assigns. */
export function playMessages(d, ctx) {
  return [change(ctx, d, 0, 2), change(ctx, d, SOUND, 56), change(ctx, d, SOUND + 56, 56), change(ctx, d, 2, 2 + CHARS), ...finish(d, ctx)];
}

// ------------------------------------------------------------------ utility
export const UTILITY_SIZE = 606, MAP = 0xbc / 2, OPEN = 0x24 / 2;
export const BANKS = [['PA', 'Preset A'], ['PB', 'Preset B'], ['UA', 'User A'], ['UB', 'User B']], PER_BANK = 101;
export const patchLabel = (bank, i) => `${BANKS[bank][0]}${i + 1}`;
/** Slot banks of the editor: the user patches first. */
const slotOf = (v) => [[2, 3, 0, 1][Math.floor(v / PER_BANK)], v % PER_BANK];
const PATCHES = { object: 'patch', values: range(4 * PER_BANK), label: (v) => patchLabel(Math.floor(v / PER_BANK), v % PER_BANK), slot: slotOf };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], CONTROL = list('EFFECTS ON/OFF', 'TUNER', 'NUMBER DOWN', 'NUMBER UP', 'ASSIGNABLE');
const sys = (k, label, group, nibble, v, extra = {}) => { const o = nibble / 2; return { key: k, label, group, section: 'set', offset: o, size: 2, get: (d) => word(d, o), set: (d, x) => setWord(d, o, x), send: (_v, ctx, d) => put(ctx, UTILITY, o, d.slice(o, o + 2)), ...(Array.isArray(v) ? { options: v, control: v === ONOFF ? 'switch' : 'list' } : v), ...extra }; };
const scaled = (min, max, step, plus, unit, zero = null) => ({ min, max, format: (v) => (v === 0 && zero ? zero : `${plus < 0 && v * step + plus > 0 ? '+' : ''}${v * step + plus}${unit}`), parse: (t) => { const m = /[-+]?\d+/.exec(String(t)); return zero && key(t) === key(zero) ? 0 : m ? Math.max(min, Math.min(max, Math.round((Number(m[0]) - plus) / step))) : undefined; } });
export const UTILITY_PARAMS = [
  sys('pitch', 'Tuner Pitch', 'Tuner', 0x00, range(11).map((i) => [i, `${435 + i} Hz`])), sys('tuner', 'Tuner Level', 'Tuner', 0x04, scaled(0, 100, 1, 0, '', 'MUTE'), { help: 'Volume of the sound while tuning' }),
  sys('contrast', 'Contrast', 'System', 0x08, range(16).map((i) => [i, String(i + 1)])), sys('off', 'Effects Off Mode', 'System', 0x0c, list('MUTE', 'DIRECT'), { help: 'What is heard with EFFECTS off' }), sys('hold', 'Assign Hold', 'System', 0x20, ONOFF, { help: 'On: controls keep their position when the patch changes' }),
  sys('numMin', 'Number U/D Min', 'System', 0x10, { min: 0, max: 403, ...programList(PATCHES) }, { help: 'The first patch that a foot switch for the number reaches' }), sys('numMax', 'Number U/D Max', 'System', 0x14, { min: 0, max: 403, ...programList(PATCHES) }, { help: 'The last patch that a foot switch for the number reaches' }),
  sys('ctl1', 'Control 1', 'System', 0x18, CONTROL, { help: 'What the first foot switch does' }), sys('ctl2', 'Control 2', 'System', 0x1c, CONTROL, { help: 'What the second foot switch does' }),
  sys('level', 'Out Level', 'Global', 0x9c, scaled(0, 100, 2, 0, '%'), { help: 'For every patch' }), sys('ns', 'NS Threshold', 'Global', 0xa0, scaled(0, 40, 1, -20, 'dB'), { help: 'Added to the noise suppressor of every patch' }), sys('reverb', 'Reverb Level', 'Global', 0xa4, scaled(0, 100, 2, 0, '%'), { help: 'Scales the reverb of every patch' }),
  sys('output', 'Output Select', 'Global', 0xa8, list('GUITAR AMP(COMBO)', 'GUITAR AMP(STACK)', 'POWER AMP(COMBO)', 'POWER AMP(STACK)', 'LINE'), { help: 'What the output goes to' }), sys('bpm', 'Global BPM', 'Global', 0xac, { min: 40, max: 251, format: (v) => (v === 251 ? 'MIDI' : String(v)), parse: (t) => (/midi/i.test(t) ? 251 : Number.isFinite(parseInt(t, 10)) ? Math.max(40, Math.min(250, parseInt(t, 10))) : undefined) }, { help: 'The tempo of patches with Master BPM on GLOBAL. MIDI: from the MIDI clock' }),
  sys('mix', 'Direct Mix', 'Global', 0xb0, list('OFF', 'PATCH'), { help: 'OFF: no direct sound from the reverb and delay algorithms, for the send and return of a mixer' }),
  sys('channel', 'MIDI Channel', 'MIDI', 0xb4, range(16).map((i) => [i, String(i + 1)]), { help: 'For program changes and controllers' }), sys('omni', 'Omni Mode', 'MIDI', 0xb8, ONOFF),
  ...range(5).flatMap((s) => NOTES.map((t, n) => { const o = OPEN + 12 * s + n; return { key: `scale${s + 1}_${n}`, label: t, group: `Scale #${s + 1}`, section: 'scales', offset: o, options: range(49).map((v) => { const m = n + v - 24; return [v, `${NOTES[((m % 12) + 12) % 12]} (${v > 24 ? '+' : ''}${v - 24})`]; }), control: 'list', generator: false, send: (_v, ctx, d) => put(ctx, UTILITY, o, d.slice(o, o + 1)) }; })),
  // no send: the unit takes the map only on MIDI BULK LOAD, and keeps it with the write request (Store program map)
  ...range(128).map((i) => { const o = MAP + 4 * i; return { key: `map_${i}`, label: `Program change ${i + 1}`, group: `Program changes ${i - (i % 16) + 1}-${i - (i % 16) + 16}`, section: 'map', offset: o, size: 4, min: 0, max: 403, get: (d) => PER_BANK * word(d, o) + word(d, o + 2), set: (d, v) => { setWord(d, o, Math.floor(v / PER_BANK)); setWord(d, o + 2, v % PER_BANK); }, ...programList(PATCHES), control: 'list' }; }),
];
export const UTILITY_SECTIONS = [{ key: 'set', label: 'Settings' }, { key: 'scales', label: 'Scales' }, { key: 'map', label: 'Program map' }];
const DIATONIC = [0, 2, 4, 5, 7, 9, 11];
/** Plain settings (made here): scales a third to a seventh above in C, program changes to the user patches. */
export function initUtility() {
  const d = new Uint8Array(UTILITY_SIZE), set = (k, v) => UTILITY_PARAMS.find((p) => p.key === k).set(d, v);
  for (const [k, v] of Object.entries({ pitch: 5, contrast: 9, off: 1, numMax: 403, ctl1: 4, ctl2: 4, level: 50, ns: 20, reverb: 50, output: 4, bpm: 120, mix: 1, omni: 1 })) set(k, v);
  range(5).forEach((s) => range(12).forEach((n) => { const i = DIATONIC.findLastIndex((x) => x <= n), k = i + s + 2; d[OPEN + 12 * s + n] = 24 + DIATONIC[k % 7] + 12 * Math.floor(k / 7) - DIATONIC[i]; }));
  range(128).forEach((i) => set(`map_${i}`, i < 101 ? 202 + i : 303 + i - 101));
  return d;
}
export function fitUtility(src) { const d = Uint8Array.from({ length: UTILITY_SIZE }, (_, i) => src[i] ?? 0); for (const p of UTILITY_PARAMS) { const lo = p.options ? p.options[0][0] : p.min, hi = p.options ? p.options.at(-1)[0] : p.max, v = p.get ? p.get(d) : d[p.offset], w = Math.max(lo, Math.min(hi, v)); if (w !== v) { if (p.set) p.set(d, w); else d[p.offset] = w; } } return d; }
