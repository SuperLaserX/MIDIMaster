// Roland R-880 digital reverb, with a page for its controller, the GC-8: the editor from the programs of both units (see
// docs/devices/roland-r880.md). The R-880 has no program memory and cannot send its sound: programs live in the GC-8 (99
// inside, 99 on a card). This editor takes the GC-8's place and keeps the programs in the Head Library.
// Messages, the module connection and the algorithm rule: roland-r880-common.js.

import { emptyReport } from '../../core/mainlib/common.js';
import { readParam, formatParam } from '../../core/model/memmap.js';
import { eqGraph } from '../../core/ui/eqgraph.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { blockChain } from './fx-blocks.js';
import * as C from './roland-r880-common.js';

const { SEG, SIZE, NAME, MD1, MD2, IO, REVERB, PLATE, NLR, TANDEM, GATE_A, GATE_B, COMP } = C;
const FAMILY = 'roland-r880';
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const both = [1, 2];

// ------------------------------------------------------------------ texts
const tenths = (unit) => (v) => `${(v / 10).toFixed(1)} ${unit}`;
const pct = (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} %`;
const db = (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} dB`;
const hz = (v) => `${v} Hz`;
const secs = (v) => `${(v / 100).toFixed(2)} s`;
// The level a threshold stands for, as the GC-8 shows it for the values it sends; between them a straight line
const curve = (text) => text.split(' ').map((x) => x.split('=').map(Number));
const GATE_DB = curve('0=-34.5 2=-24.5 4=-20 6=-16 9=-12 13=-10 16=-8 17=-7 20=-6 22=-5 23=-4.5 24=-4 26=-3.5 28=-3 29=-2.5 31=-2 33=-1.5 35=-1 38=-0.5 40=0 43=0.5 45=1 47=1.5 50=2 53=2.5 56=3 59=3.5 63=4 66=4.5 70=5 74=5.5 79=6 83=6.5 87=7 94=7.5');
const COMP_DB = curve('4=-30 7=-25 11=-20 17=-15 21=-12 24=-10 29=-8 31=-7 34=-6 36=-5 38=-4.5 39=-4 41=-3.5 43=-3 44=-2.5 46=-2 48=-1.5 50=-1 52=-0.5 54=0 56=0.5 58=1 61=1.5 63=2 65=2.5 68=3 71=3.5 74=4 77=4.5 80=5 84=5.5 88=6');
function dbAt(table, v) {
  if (v < table[0][0]) return NaN;
  for (let i = 1; i < table.length; i++) { const [a, x] = table[i - 1], [b, y] = table[i]; if (v <= b) return x + (y - x) * (v - a) / (b - a); }
  return NaN;
}
const threshold = (table) => (v) => { const x = dbAt(table, v); return Number.isFinite(x) ? `${v} (${x.toFixed(1)} dB)` : String(v); };
const msOf = (k) => (v) => (v ? `${v} (${k / v < 10 ? (k / v).toFixed(1) : Math.round(k / v)} ms)` : '0');
const ratio = (v) => (v <= 100 ? `${(100 / v).toFixed(1)}:1` : `1:${(v / 100).toFixed(1)}`);

const SOURCE = { INA: 'Input A', INB: 'Input B', PD1: 'Early reflections 1 sum', PD2: 'Early reflections 2 sum' };
for (const i of range(1, 10)) SOURCE[`M${i}`] = `Mixer ${i}`;
for (const i of both) {
  Object.assign(SOURCE, { [`ER${i}.L`]: `Early reflections ${i} L`, [`ER${i}.R`]: `Early reflections ${i} R`, [`AP${i}`]: `Diffusor ${i}`, [`RV${i}.L`]: `Reverb ${i} L`, [`RV${i}.R`]: `Reverb ${i} R`, [`EQ${i}`]: `EQ ${i}`,
    [`CR${i}.1`]: `Chorus ${i} out 1`, [`CR${i}.2`]: `Chorus ${i} out 2`, [`DL${i}`]: `Delay ${i}` });
}
const sourceName = (d, input) => SOURCE[C.sourceOf(d, input)] || 'nothing';

// ------------------------------------------------------------------ the parameters
const params = [];
const hiddenIf = (...tests) => (d) => tests.some((t) => t(d));
const second = (n) => (d) => n === 2 && C.tandem(d); // Tandem: block 2 follows block 1
/** The names that the GC-8 shortens on its display: the whole name here, the short one in the help. */
const FULL = { PreDly: 'Pre delay', RevTm: 'Reverb time', EDnsty: 'Echo density', RDnsty: 'Release density', LowFrq: 'Low frequency', LowDmp: 'Low damping', HiFrq: 'High frequency', HiDmp: 'High damping', DlyTm: 'Delay time', FdBck: 'Feedback', RvTyp: 'Reverb type' };
const named = (p) => (FULL[p.label] ? { ...p, label: FULL[p.label], help: `${p.label} on the GC-8.${p.help ? ` ${p.help}` : ''}` } : p);
/** One value of the unit: a place in a segment, a number format and a range. */
function value(key, label, section, group, k, from, f, min, max, x = {}) {
  const { hide, ...rest } = x;
  params.push(named({ key, label, section, group, offset: SEG[k].at + from, size: C.FORMAT[f].n, min, max, get: (d) => C.get(d, k, from, f), set: (d, v) => C.set(d, k, from, f, v),
    wire: [[k, from, C.FORMAT[f].n]], ...(hide ? { dynamic: (d) => ({ hidden: hide(d) }) } : {}), ...rest }));
  return params.at(-1);
}
const param = (p) => { params.push(named({ offset: 0, size: 1, ...p })); return params.at(-1); };

// ---- Algorithm
const MODES = [[REVERB, 'Reverb'], [PLATE, 'Plate'], [NLR, 'NLR']];
const choice = (key, label, at, options, help, x = {}) => param({ key, label, section: 'alg', group: 'Algorithm', offset: at, options, help, all: true, ...x });
/** A block's mode changed: its own tables, then the connection. */
function newMode(d, n) {
  const at = SEG[51].at + (n - 1) * 3; if (C.modeOf(d, n) === NLR) d[at] = 0;
  C.startMode(d, n, C.modeOf(d, n), d[at] & 1);
}
choice('md1', 'Block 1', MD1, MODES, 'Reverb: rooms and halls. Plate: a plate reverb. NLR: a reverb with a gate envelope.', {
  get: (d) => d[MD1], set: (d, v) => { if (d[MD1] === v) return; d[MD1] = v; newMode(d, 1); C.algorithm(d); } });
choice('md2', 'Block 2', MD2, [...MODES, [TANDEM, 'Tandem']], 'Tandem: block 2 has the mode and the settings of block 1.', {
  get: (d) => d[MD2], set: (d, v) => { if (d[MD2] === v) return; d[MD2] = v; if (v === TANDEM) C.fitDiffusion(d, 1); else newMode(d, 2); C.algorithm(d); } });
choice('io', 'I/O', IO, [[0, '1-2'], [1, '1-4'], [2, '2-2'], [3, '2-4']], 'Inputs and outputs. With one input, A and B are mixed.', { get: (d) => d[IO], set: (d, v) => { if (d[IO] === v) return; d[IO] = v; C.algorithm(d); } });
for (const n of both) {
  choice(`dyn${n}`, `Dynamics ${n}`, SEG[70].at + n - 1, [[0, 'Off'], [GATE_A, 'Gate ModeA'], [GATE_B, 'Gate ModeB'], [COMP, 'Compressor']],
    `ModeA: the signal into the reverb opens the gate. ModeB: the reverb itself opens it. The compressor works on the signal of EQ ${n}.`,
    { group: 'Dynamics', get: (d) => C.dynOf(d, n), set: (d, v) => { if (C.dynOf(d, n) === v) return; d[SEG[70].at + n - 1] = v; C.algorithm(d); } });
}

// ---- the two blocks
const is = (n, ...modes) => (d) => modes.includes(C.modeOf(d, n));
const not = (f) => (d) => !f(d);
for (const n of both) {
  const s = `b${n}`, i = n - 1, two = second(n), K = (x) => `${x}${n}`;
  const rev = is(n, REVERB), plate = is(n, PLATE), nlr = is(n, NLR), tap = (d) => !!C.tapOf(d, n);
  const G = `Block ${n}`, T = `Block ${n} type`, S = `Block ${n} SubRev`, D = `Block ${n} damping`;
  const typeOf = (x) => ({ section: s, group: T, types: n, offset: SEG[51].at + i * 3, ...x });
  param(typeOf({ key: K('rv'), label: 'RvTyp', options: [[0, 'Stack'], [1, 'Tap']], help: 'Stack: twelve delays in a row. Tap: six delays with taps, and a release density.', get: (d) => C.tapOf(d, n),
    set: (d, v) => { const { type, size } = C.spaceOf(d, n), was = C.tapOf(d, n); if (was === v) return;
      if (C.modeOf(d, n) === PLATE) C.setPlate(d, n, v, C.plateOf(d, n));
      else { const m = (was ? C.SIZES_TAP : C.SIZES_STACK)[size], list = v ? C.SIZES_TAP : C.SIZES_STACK; C.setSpace(d, n, v, type, list.reduce((a, x, j) => (Math.abs(x - m) < Math.abs(list[a] - m) ? j : a), 0)); }
      C.fitDiffusion(d, n); },
    dynamic: (d) => ({ hidden: two(d) || nlr(d) }) }));
  const TYPES = ['Room', 'Hall', 'Garage'];
  param(typeOf({ key: K('type'), label: 'Type', options: TYPES.map((t, j) => [j, t]), help: 'Garage needs RvTyp Tap.', get: (d) => C.spaceOf(d, n).type,
    set: (d, v) => { const x = C.spaceOf(d, n); C.setSpace(d, n, x.tap, v, x.size); C.fitDiffusion(d, n); },
    dynamic: (d) => ({ hidden: two(d) || !rev(d), options: TYPES.slice(0, tap(d) ? 3 : 2).map((t, j) => [j, t]) }) }));
  const sizes = (list) => list.map((m, j) => [j, `${m} m`]);
  param(typeOf({ key: K('size'), label: 'Size', options: sizes(C.SIZES_STACK), get: (d) => C.spaceOf(d, n).size, set: (d, v) => { const x = C.spaceOf(d, n); C.setSpace(d, n, x.tap, x.type, v); C.fitDiffusion(d, n); },
    dynamic: (d) => ({ hidden: two(d) || !rev(d), options: sizes(tap(d) ? C.SIZES_TAP : C.SIZES_STACK) }) }));
  param(typeOf({ key: K('plate'), label: 'Type', options: range(0, 3).map((v) => [v, `Plate ${v + 1}`]), get: (d) => C.plateOf(d, n), set: (d, v) => { C.setPlate(d, n, C.tapOf(d, n), v); C.fitDiffusion(d, n); },
    dynamic: (d) => ({ hidden: two(d) || !plate(d) }) }));
  value(K('form'), 'Form', s, T, '31', i, 'byte', 0, 2, { options: [[0, '1 no panning'], [1, '2 left to right'], [2, '3 right to left']], hide: hiddenIf(two, not(nlr)) });

  // a value of the main reverb and its copy in SubRev move together as long as they are equal (the GC-8 always sends both alike)
  const pair = (key, label, group, k, from, step, f, min, max, x) => {
    const w = [[k, from, step + C.FORMAT[f].n]];
    return value(key, label, s, group, k, from, f, min, max, { ...x, wire: w, set: (d, v) => { const same = C.get(d, k, from, f) === C.get(d, k, from + step, f); C.set(d, k, from, f, v); if (same) C.set(d, k, from + step, f, v); } });
  };
  value(K('pd'), 'PreDly', s, G, '21', i * 6, 'ms', 0, 8000, { format: tenths('ms'), hide: two });
  pair(K('rt'), 'RevTm', G, '52', i * 4, 2, 'hundredth', 10, 9999, { format: secs, hide: hiddenIf(two, nlr), help: 'The time for a fall of 60 dB. Small sizes cannot hold long times.' });
  value(K('rel'), 'Release', s, G, '2b', i * 2, 'hundredth', 10, 9999, { format: secs, hide: hiddenIf(two, not(plate)), help: 'How long the plate itself rings.' });
  value(K('ed'), 'EDnsty', s, G, '42', i, 'byte', 0, 100, { hide: two, help: 'Density of the echoes. For short NLR envelopes, 25 to 50 is the usual range.' });
  pair(K('rd'), 'RDnsty', G, '54', i * 2, 1, 'byte', 0, 100, { hide: hiddenIf(two, nlr, not(tap)), help: 'Density of the release (Tap only).' });
  value(K('rl'), 'Level', s, G, '22', i * 4, 'tap', -100, 100, { unit: ' %', hide: two, help: 'Level into the reverb. Below 0: the phase is reversed.' });

  value(K('spd'), 'PreDly', s, S, '21', i * 6 + 3, 'ms', 0, 8000, { format: tenths('ms'), hide: hiddenIf(two, nlr) });
  value(K('sl'), 'Level', s, S, '22', i * 4 + 2, 'tap', -100, 100, { unit: ' %', hide: hiddenIf(two, nlr) });
  value(K('srt'), 'RevTm', s, S, '52', i * 4 + 2, 'hundredth', 10, 9999, { format: secs, hide: hiddenIf(two, nlr) });
  value(K('srd'), 'RDnsty', s, S, '54', i * 2 + 1, 'byte', 0, 100, { hide: hiddenIf(two, nlr, not(tap)) });
  const damp = (v) => (v / 100).toFixed(2);
  [['lf', 'LowFrq', 0, 'hz', 50, 4000, hz], ['ld', 'LowDmp', 3, 'byte', 5, 100, damp], ['hf', 'HiFrq', 4, 'hz', 4000, 20000, hz], ['hd', 'HiDmp', 7, 'byte', 5, 100, damp]].forEach(([k, label, at, f, lo, hi, format]) => {
    const help = label.endsWith('Dmp') ? 'Reverb time of this range as a part of the reverb time. 1.00: no damping.' : undefined;
    pair(K(k), label, D, '53', i * 16 + at, 8, f, lo, hi, { format, help, hide: hiddenIf(two, nlr) });
    value(K(`s${k}`), label, s, S, '53', i * 16 + at + 8, f, lo, hi, { format, help, hide: hiddenIf(two, nlr) });
  });

  const PF = `Block ${n} plate filters`, PL = `Block ${n} plate levels`, noPlate = hiddenIf(two, not(plate));
  value(K('pfl'), 'Low cutoff', s, PF, '2c', i * 9, 'hz', 20, 12000, { format: hz, hide: noPlate });
  value(K('pfm'), 'Middle cutoff', s, PF, '2c', i * 9 + 3, 'hz', 20, 12000, { format: hz, hide: noPlate });
  value(K('pfh'), 'High cutoff', s, PF, '2c', i * 9 + 6, 'hz', 1500, 20000, { format: hz, hide: noPlate });
  [['pvb', 'Bypass', 0], ['pvl', 'Low', 3], ['pve', 'Effect', 6]].forEach(([k, label, at]) => value(K(k), label, s, PL, '2d', i * 9 + at, 'level', -1000, 1000, { format: pct, hide: noPlate }));

  const NE = `Block ${n} envelope`, noNlr = hiddenIf(two, not(nlr)), fit = (d) => { C.fitNlr(d, n); C.fitDiffusion(d, n); };
  value(K('nt0'), 'T0', s, NE, '32', i * 15, 'ms', 0, 12000, { format: tenths('ms'), hide: noNlr, help: 'Time before the envelope starts. The GC-8 sends 0.' });
  for (const j of range(1, 4)) {
    const p = value(K(`nt${j}`) + '', `T${j}`, s, NE, '32', i * 15 + j * 3, 'ms', 0, 12000, { format: tenths('ms'), hide: noNlr, help: 'All times together: 1200 ms at most.' });
    if (j < 4) value(`${K(`nl${j}`)}`, `L${j}`, s, NE, '33', i * 6 + (j - 1) * 2, 'tenth', 0, 1000, { format: tenths('%'), hide: noNlr });
    p.envTime = n;
  }
  for (const p of params.filter((q) => q.section === s && q.group === NE && /^nt/.test(q.key))) { const { set: put } = p; p.set = (d, v) => { put(d, v); fit(d); }; p.types = n; }

  const F = `Block ${n} diffusion`;
  value(K('dd'), 'Delay', s, F, '23', i * 4, 'ms', 0, 1630, { format: tenths('ms'), help: 'Each type and size leaves room for its own longest delay.', dynamic: (d) => ({ hidden: two(d), max: C.diffusionMax(d, n) - (n === 1 && C.tandem(d) ? 50 : 0) }) });
  value(K('dl'), 'Level', s, F, '23', i * 4 + 3, 'byte', 0, 100, { unit: ' %', hide: two });

  // ---- early reflections (only in the Reverb mode)
  const e = `er${n}`, E = `Reflections ${n}`;
  value(K('eo'), 'Offset', e, E, '24', i * 3, 'ms', 0, 8000, { format: tenths('ms'), hide: not(rev), help: 'Moves all reflections later. In Tandem, block 2 keeps its own offset: it sets the two sides apart.' });
  for (const j of range(0, 19)) {
    const g = `${E}: ${j < 10 ? '1-10' : '11-20'}`;
    value(`e${n}t${j + 1}`, `T${j + 1}`, e, g, n === 1 ? '25' : '26', j * 3, 'ms', 0, 8000, { format: tenths('ms'), hide: hiddenIf(two, not(rev)) });
    value(`e${n}l${j + 1}`, `L${j + 1}`, e, g, n === 1 ? '27' : '28', j * 2, 'tap', -100, 100, { unit: ' %', hide: hiddenIf(two, not(rev)) });
  }

  // ---- EQ
  const Q = `EQ ${n}`, eq = (j) => String(10 + (n - 1) * 3 + j);
  [['l', 'Low', 20, 2000], ['m', 'Mid', 200, 8000], ['h', 'High', 1500, 20000]].forEach(([k, label, lo, hi], j) => {
    if (k !== 'm') value(`eq${n}${k}t`, `${label} Type`, 'eq', Q, eq(j), 7, 'byte', 0, 1, { options: [[0, 'Peakng'], [1, 'Shlvng']], hide: two });
    value(`eq${n}${k}f`, `${label} Freq`, 'eq', Q, eq(j), 1, 'hz', lo, hi, { format: hz, hide: two });
    value(`eq${n}${k}g`, `${label} Gain`, 'eq', Q, eq(j), 4, 'level', -120, 120, { format: db, hide: two });
    value(`eq${n}${k}q`, `${label} Q`, 'eq', Q, eq(j), 0, 'byte', 3, 99, { format: (v) => (v / 10).toFixed(1), hide: hiddenIf(two, (d) => k !== 'm' && C.get(d, eq(j), 7, 'byte') === 1) });
  });

  // ---- chorus, delay
  const CR = `Chorus ${n}`, DL = `Delay ${n}`;
  value(K('crr'), 'Rate', 'mod', CR, '60', i * 6, 'hundredth', 30, 1000, { format: (v) => `${(v / 100).toFixed(2)} Hz` });
  value(K('crd'), 'Depth', 'mod', CR, '60', i * 6 + 2, 'tenth', 0, 500, { format: (v) => (v / 10).toFixed(1) });
  value(K('crp'), 'PreDly', 'mod', CR, '60', i * 6 + 4, 'tenth', 1, 400, { format: tenths('ms') });
  value(K('dt'), 'DlyTm', 'mod', DL, '62', i * 9, 'ms', 0, 4000, { format: tenths('ms') });
  value(K('df'), 'FdBck', 'mod', DL, '62', i * 9 + 3, 'level', -1000, 1000, { format: pct, help: 'Below 0: every repeat has the opposite phase.' });
  value(K('dv'), 'Out', 'mod', DL, '62', i * 9 + 6, 'level', -1000, 1000, { format: pct });

  // ---- compressor, gate
  const comp = (d) => C.dynOf(d, n) === COMP, gate = (d) => [GATE_A, GATE_B].includes(C.dynOf(d, n)), ck = n === 1 ? '71' : '72', gk = n === 1 ? '73' : '74';
  const CM = `Compressor ${n}`, GT = `Gate ${n}`, SW = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
  value(K('cs'), 'Switch', 'dyn', CM, ck, 0, 'byte', 0, 1, { ...SW, hide: not(comp) });
  for (const j of range(1, 3)) {
    value(K(`ct${j}`), `Threshold ${j}`, 'dyn', CM, ck, j * 3, 'byte', 0, 100, { format: threshold(COMP_DB), hide: not(comp), help: 'Each threshold must be higher than the one before, and Limit the highest.' });
    value(K(`cr${j}`), `Ratio ${j}`, 'dyn', CM, ck, j * 3 - 2, 'hundredth', 3, 800, { format: ratio, hide: not(comp), help: `The ratio ${j < 3 ? `from threshold ${j} to threshold ${j + 1}` : 'from threshold 3 to Limit'}.` });
  }
  value(K('cl'), 'Limit', 'dyn', CM, ck, 10, 'byte', 0, 100, { format: threshold(COMP_DB), hide: not(comp) });
  value(K('ca'), 'Attack', 'dyn', CM, ck, 11, 'byte', 1, 100, { format: msOf(75), hide: not(comp) });
  value(K('ce'), 'Release', 'dyn', CM, ck, 12, 'byte', 1, 100, { format: msOf(1200), hide: not(comp) });
  value(K('gs'), 'Switch', 'dyn', GT, gk, 0, 'byte', 0, 1, { ...SW, hide: not(gate) });
  value(K('gt'), 'Threshold', 'dyn', GT, gk, 1, 'byte', 0, 100, { format: threshold(GATE_DB), hide: not(gate) });
  value(K('ga'), 'Attack', 'dyn', GT, gk, 2, 'byte', 1, 100, { format: msOf(75), hide: not(gate) });
  value(K('ge'), 'Release', 'dyn', GT, gk, 3, 'byte', 1, 100, { format: msOf(1200), hide: not(gate) });
}
value('crph', 'Phase', 'mod', 'Chorus', '61', 0, 'degree', 0, 360, { unit: '°', help: 'Between chorus 1 and chorus 2.' });

// ---- mixers
const level = (key, label, group, k, from, x) => value(key, label, 'mix', group, k, from, 'level', -1000, 1000, { format: pct, ...x });
level('inaa', 'A analog', 'Inputs', '01', 0); level('inad', 'A digital', 'Inputs', '01', 3); level('inba', 'B analog', 'Inputs', '01', 6); level('inbd', 'B digital', 'Inputs', '01', 9);
const mixerInput = (input, label) => (d) => { const s = C.sourceOf(d, input); return s ? { label: `${label}: ${SOURCE[s]}`, hidden: false } : { hidden: true }; };
for (const i of range(1, 10)) {
  const g = `Mixer ${i}`, idle = (d) => !C.sourceOf(d, `M${i}.a`) && !C.sourceOf(d, `M${i}.b`);
  level(`m${i}a`, 'a', g, '03', (i - 1) * 9, { dynamic: mixerInput(`M${i}.a`, 'a') });
  level(`m${i}b`, 'b', g, '03', (i - 1) * 9 + 3, { dynamic: mixerInput(`M${i}.b`, 'b') });
  level(`m${i}o`, 'Out', g, '03', (i - 1) * 9 + 6, { hide: idle });
}
for (const i of range(1, 4)) {
  level(`o${i}a`, 'a', `Output ${i}`, '02', (i - 1) * 6, { dynamic: mixerInput(`O${i}.a`, 'a') });
  level(`o${i}b`, 'b', `Output ${i}`, '02', (i - 1) * 6 + 3, { dynamic: mixerInput(`O${i}.b`, 'b') });
}

// ---- connections
const sources = C.OUTPUTS.map((s, i) => [i, s ? SOURCE[s] : '-']);
const plug = (input, label, group) => param({ key: `in_${input.replace('.', '')}`, label, section: 'route', group, offset: C.inputAt(input), options: sources, control: 'list', connect: true });
for (const i of range(1, 10)) { plug(`M${i}.a`, `Mixer ${i} a`, 'To the mixers'); plug(`M${i}.b`, `Mixer ${i} b`, 'To the mixers'); }
for (const i of range(1, 4)) { plug(`O${i}.a`, `Output ${i} a`, 'To the outputs'); plug(`O${i}.b`, `Output ${i} b`, 'To the outputs'); }
for (const n of both) {
  const g = `To block ${n}`;
  plug(`EQ${n}`, `EQ ${n}`, g); plug(`ER${n}`, `Early reflections ${n}`, g); plug(`AP${n}`, `Diffusor ${n}`, g); plug(`RV${n}.a`, `Reverb ${n}`, g); plug(`RV${n}.b`, `SubRev ${n}`, g);
  plug(`CR${n}`, `Chorus ${n}`, 'To chorus, delay and dynamics'); plug(`DL${n}`, `Delay ${n}`, 'To chorus, delay and dynamics'); plug(`K${n}`, `Dynamics ${n} control`, 'To chorus, delay and dynamics');
}

// ------------------------------------------------------------------ messages
/** A new type or size: the old diffusion delay away first, as the new tables may have no room for it. */
function typeMessages(d, n, dev) {
  const at = (n - 1) * 4, x = C.linked(d), out = [];
  for (const m of n === 1 && C.tandem(d) ? both : [n]) out.push(C.dat([1, 0x23, (m - 1) * 4], C.seg(x, '23', (m - 1) * 4, 4).fill(0), dev));
  const add = (k, from, len) => { if (C.usesSegment(d, n, k)) out.push(...C.part(d, k, from, len, dev)); };
  add('51', (n - 1) * 3, 3); add('41', (n - 1) * 2, 2); add('2a', n - 1, 1); add('32', (n - 1) * 15, 15); add('23', at, 4); add('43', n - 1, 1); add('52', (n - 1) * 4, 4); add('54', (n - 1) * 2, 2);
  return out;
}
function sendParam(p, _v, d, ctx) {
  const dev = chOf(ctx);
  if (p.all) return C.whole(d, dev);
  if (p.connect) return C.connect(d, dev);
  if (p.types) return typeMessages(d, p.types, dev);
  return p.wire.flatMap(([k, from, n]) => C.part(d, k, from, n, dev));
}

// ------------------------------------------------------------------ starting points: the editor's own programs
const readName = (d) => String.fromCharCode(...d.subarray(0, NAME)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const writeName = (d, s) => { for (let i = 0; i < NAME; i++) d[i] = s.charCodeAt(i) || 32; return d; };
const byKey = new Map(params.map((p) => [p.key, p]));
export const setValue = (d, key, v) => byKey.get(key).set ? byKey.get(key).set(d, v) : (d[byKey.get(key).offset] = v);
const setAll = (d, o) => { for (const [k, v] of Object.entries(o)) setValue(d, k, v); return d; };
/**
 * A pattern of early reflections: count of them between two times (ms), closer together towards the end, falling to
 * `last` % of `level`; `side` turns every other one's phase. Made by the editor: the GC-8's forms are its own.
 */
export function reflections(d, n, { count = 16, from = 5, to = 80, level: top = 30, last = 20, spread = 40, side = false } = {}) {
  for (let i = 0; i < 20; i++) {
    const x = count > 1 ? i / (count - 1) : 0, on = i < count, wobble = ((i * 7919 + n * 104729) % 97) / 97 - 0.5;
    const t = from + (to - from) * clamp(x ** 0.75 + (i && i < count - 1 ? wobble * spread / 100 / Math.max(1, count - 1) : 0), 0, 1);
    setValue(d, `e${n}t${i + 1}`, on ? Math.round(clamp(t, 0, 800) * 10) : 0);
    setValue(d, `e${n}l${i + 1}`, on ? Math.round(top * (1 - x * (1 - last / 100))) * (side && i % 2 ? -1 : 1) : 0);
  }
  return d;
}
export function initial(name = 'INIT HALL') {
  const d = writeName(new Uint8Array(SIZE), name);
  d[MD2] = TANDEM;
  for (const n of both) {
    C.startMode(d, n, REVERB, 0);
    setAll(d, { [`pd${n}`]: 200, [`rt${n}`]: 250, [`srt${n}`]: 250, [`rel${n}`]: 200, [`ed${n}`]: 30, [`rd${n}`]: 80, [`srd${n}`]: 80, [`rl${n}`]: 100, [`spd${n}`]: 450, [`sl${n}`]: 25, [`lf${n}`]: 200, [`ld${n}`]: 95, [`hf${n}`]: 6000, [`hd${n}`]: 60,
      [`slf${n}`]: 200, [`sld${n}`]: 95, [`shf${n}`]: 6000, [`shd${n}`]: 60, [`pfl${n}`]: 100, [`pfm${n}`]: 3000, [`pfh${n}`]: 9000, [`pvb${n}`]: 100, [`pvl${n}`]: 500, [`pve${n}`]: 400,
      [`eo${n}`]: n === 2 ? 180 : 0, [`nt1${n}`]: 0, [`crr${n}`]: 50, [`crd${n}`]: 80, [`crp${n}`]: 100, [`dt${n}`]: n === 1 ? 2500 : 3300, [`df${n}`]: 300, [`dv${n}`]: 1000,
      [`cs${n}`]: 1, [`cr1${n}`]: 100, [`cr2${n}`]: 83, [`cr3${n}`]: 50, [`ct1${n}`]: 17, [`ct2${n}`]: 31, [`ct3${n}`]: 46, [`cl${n}`]: 100, [`ca${n}`]: 15, [`ce${n}`]: 8, [`gs${n}`]: 1, [`gt${n}`]: 16, [`ga${n}`]: 50, [`ge${n}`]: 12 });
    C.put(d, '32', (n - 1) * 15, [0, 0, 0, 0, 0, 0, 0, 40, 0, 0, 60, 1, 0, 10, 0]); C.put(d, '33', (n - 1) * 6, [0, 60, 0, 100, 0, 80]);
    setAll(d, { [`eq${n}lt`]: 1, [`eq${n}lf`]: 200, [`eq${n}lq`]: 10, [`eq${n}mf`]: 1000, [`eq${n}mq`]: 10, [`eq${n}ht`]: 1, [`eq${n}hf`]: 6000, [`eq${n}hq`]: 10 });
    reflections(d, n);
  }
  for (const i of range(1, 10)) setAll(d, { [`m${i}a`]: i > 4 && i < 9 ? 700 : 500, [`m${i}b`]: i > 4 && i < 9 ? 700 : 500, [`m${i}o`]: 1000 });
  for (const i of range(1, 4)) setValue(d, `o${i}a`, 1000);
  setAll(d, { inaa: 1000, inba: 1000, crph: 90 });
  return C.algorithm(d);
}
const plateBoth = { md1: PLATE, md2: TANDEM };
export const STARTS = [
  ['Hall, 1 in 2 out', () => initial()],
  ['Small room', () => setAll(initial('SMALL ROOM'), { type1: 0, size1: 5, rt1: 80, srt1: 80, pd1: 50, hd1: 45, shd1: 45 })],
  ['Large tap hall', () => setAll(initial('LARGE TAP HALL'), { rv1: 1, size1: 9, rt1: 420, srt1: 420, pd1: 450, rd1: 90, srd1: 90 })],
  ['Garage', () => setAll(initial('GARAGE'), { rv1: 1, type1: 2, size1: 4, rt1: 160, srt1: 160, pd1: 120, hd1: 80, shd1: 80 })],
  ['Vocal plate', () => setAll(initial('VOCAL PLATE'), { ...plateBoth, pd1: 300, rt1: 180, srt1: 180, rel1: 180, hd1: 70, shd1: 70 })],
  ['Gated room for drums', () => setAll(initial('GATED ROOM'), { type1: 0, size1: 8, dyn1: GATE_A, dyn2: GATE_A, rt1: 250, srt1: 250, pd1: 30 })],
  ['NLR', () => setAll(initial('NON LINEAR'), { md1: NLR, pd1: 0 })],
  ['NLR reverse', () => setAll(initial('REVERSE'), { md1: NLR, pd1: 0, nl11: 10, nl21: 300, nl31: 1000, nt11: 0, nt21: 1500, nt31: 1500 })],
  ['Two halls: input A and B apart', () => setAll(initial('TWO HALLS'), { md2: REVERB, io: 3, size2: 6, rt2: 120, srt2: 120 })],
  ['Hall and plate', () => setAll(initial('HALL AND PLATE'), { md2: PLATE, io: 1, rt2: 150, srt2: 150, rel2: 150 })],
  ['Hall with chorus', () => insert(setAll(initial('CHORUS HALL'), { rt1: 350, srt1: 350 }), 'CR1', 'EQ1')],
  ['Delay into a hall', () => insert(insert(initial('DELAY HALL'), 'DL1', 'EQ1'), 'DL2', 'EQ2')],
];

// ------------------------------------------------------------------ modules in the signal path
/** Module CR1, CR2, DL1 or DL2 behind an output: everything that read the output then reads the module. */
export function insert(d, module, after) {
  const src = C.OUTPUTS.indexOf(after), out = (input) => C.OUTPUTS.indexOf(module[0] === 'C' ? `${module}.${/^(O2|O4|M3)/.test(input) ? 2 : 1}` : module);
  for (const input of C.INPUTS) if (input !== module && d[C.inputAt(input)] === src) d[C.inputAt(input)] = out(input);
  d[C.inputAt(module)] = src;
  return d;
}
/** The module out again: what read it reads what the module read. */
export function remove(d, module) {
  const src = d[C.inputAt(module)], outs = C.OUTPUTS.flatMap((x, i) => (x && (x === module || x.startsWith(`${module}.`)) ? [i] : []));
  for (const input of C.INPUTS) if (outs.includes(d[C.inputAt(input)])) d[C.inputAt(input)] = input === module ? 0 : src;
  d[C.inputAt(module)] = 0;
  return d;
}
const inUse = (d, module) => C.INPUTS.some((i) => i !== module && new RegExp(`^${module}(\\.|$)`).test(C.sourceOf(d, i) || ''));
const MODULES = [['CR1', 'Chorus 1'], ['CR2', 'Chorus 2'], ['DL1', 'Delay 1'], ['DL2', 'Delay 2']];

/** The way of the signal to output 1 or 2, module by module, from the input. */
export function path(d, output = 'O1') {
  const out = [], seen = new Set();
  let at = C.sourceOf(d, `${output}.a`) || C.sourceOf(d, `${output}.b`);
  const IN = { ER: (n) => [`ER${n}`], PD: (n) => [`ER${n}`], AP: (n) => [`AP${n}`], RV: (n) => [`RV${n}.a`], EQ: (n) => [`EQ${n}`], CR: (n) => [`CR${n}`], DL: (n) => [`DL${n}`] };
  while (at && !seen.has(at)) {
    seen.add(at); out.unshift(SOURCE[at].replace(/ (L|R|out \d|sum)$/, '').replace('Early reflections', 'Reflections'));
    const [, k, n] = /^([A-Z]+?)(\d+)/.exec(at) || [];
    // a mixer: the reverb is the longer way, it comes in at a or b
    const inputs = k === 'M' ? [`M${n}.a`, `M${n}.b`] : IN[k]?.(n) || [];
    const from = inputs.map((i) => C.sourceOf(d, i)).filter(Boolean);
    at = from.find((x) => /^(RV|CR|DL)/.test(x)) || from[0];
  }
  return out.filter((x, i) => x !== out[i - 1]);
}

// ------------------------------------------------------------------ translator
const modeName = (d, n) => ['Reverb', 'Plate', 'NLR'][C.modeOf(d, n)];
const kindOf = (d, n) => (C.modeOf(d, n) === REVERB ? ['Room', 'Hall', 'Garage'][C.spaceOf(d, n).type] : modeName(d, n));
const u = (x, max) => clamp(x / max, 0, 1);
const val = (d, key) => readParam(d, byKey.get(key));
const nameOf = (d) => readName(d).trim() || `${kindOf(d, 1)}${C.tandem(d) ? '' : ` + ${kindOf(d, 2)}`}`;
function reverbCommon(d, n) {
  if (C.modeOf(d, n) === NLR) { const ms = range(0, 4).reduce((a, j) => a + C.get(d, '32', (n - 1) * 15 + j * 3, 'ms'), 0) / 10; return { type: 'Non linear', gateMs: ms, preDelayMs: val(d, `pd${n}`) / 10, preDelay: u(val(d, `pd${n}`), 8000), level: u(Math.abs(val(d, `rl${n}`)), 100) }; }
  const s = val(d, `rt${n}`) / 100, reverb = C.modeOf(d, n) === REVERB, size = C.spaceOf(d, n);
  return { type: kindOf(d, n), seconds: s, time: u(s, 25), preDelayMs: val(d, `pd${n}`) / 10, preDelay: u(val(d, `pd${n}`), 1600), damping: val(d, `hd${n}`) / 100, level: u(Math.abs(val(d, `rl${n}`)), 100), ...(reverb ? { size: (size.tap ? C.SIZES_TAP : C.SIZES_STACK)[size.size] } : {}) };
}
function toCommon(d) {
  const fx = { reverb: reverbCommon(d, 1) };
  if (!C.tandem(d)) fx.reverb2 = reverbCommon(d, 2);
  const bands = [['l', 'LOW', 'lowshelf'], ['m', 'MID', 'peak'], ['h', 'HI', 'highshelf']].map(([k, name, shelf]) => ({ name, kind: k === 'm' || val(d, `eq1${k}t`) ? shelf : 'peak', hz: val(d, `eq1${k}f`), gain: val(d, `eq1${k}g`) / 10, q: val(d, `eq1${k}q`) / 10 }));
  if (bands.some((b) => b.gain)) fx.eq = { type: 'R-880 3-band EQ', bands };
  const cr = both.find((n) => inUse(d, `CR${n}`)), dl = both.find((n) => inUse(d, `DL${n}`));
  if (cr) fx.chorus = { type: 'Chorus', hz: val(d, `crr${cr}`) / 100, rate: u(val(d, `crr${cr}`), 1000), depth: u(val(d, `crd${cr}`), 500), level: 1 };
  if (dl) fx.delay = { type: 'Delay', ms: val(d, `dt${dl}`) / 10, time: u(val(d, `dt${dl}`), 10000), feedback: u(Math.abs(val(d, `df${dl}`)), 1000), level: u(Math.abs(val(d, `dv${dl}`)), 1000) };
  const co = both.find((n) => C.dynOf(d, n) === COMP);
  if (co) fx.compressor = { type: 'Compressor', ratio: 100 / val(d, `cr3${co}`), level: 1 };
  const data = d.slice(0, SIZE);
  return { model: 1, kind: 'effect', name: nameOf(d), effects: fx, extra: { family: FAMILY, model: 'R-880', data: Array.from(data), match: hashBytes(data.slice(NAME)) } };
}
const nearest = (list, x) => list.reduce((a, y, i) => (Math.abs(y - x) < Math.abs(list[a] - x) ? i : a), 0);
function reverbFrom(d, n, rv, r) {
  const t = String(rv.type || ''), s = Number.isFinite(rv.seconds) ? Math.abs(rv.seconds) : Number.isFinite(rv.time) ? rv.time * 25 : null;
  const pd = Number.isFinite(rv.preDelayMs) ? rv.preDelayMs : Number.isFinite(rv.preDelay) ? rv.preDelay * 160 : null;
  const md = /non ?lin|gate|inverse|reverse/i.test(t) ? NLR : /plate/i.test(t) ? PLATE : REVERB;
  setValue(d, `md${n}`, md);
  if (md === REVERB) {
    setValue(d, `type${n}`, /room|chamber|ambien|garage/i.test(t) ? 0 : 1);
    if (Number.isFinite(rv.size)) setValue(d, `size${n}`, nearest(C.SIZES_STACK, rv.size)); else setValue(d, `size${n}`, /room|chamber|ambien/i.test(t) ? 6 : 10);
  }
  if (md === NLR) { if (Number.isFinite(rv.gateMs)) { const ms = clamp(Math.round(rv.gateMs), 10, 1200); setAll(d, { [`nt1${n}`]: 0, [`nt2${n}`]: Math.round(ms * 2), [`nt3${n}`]: ms * 10 - Math.round(ms * 2), [`nt4${n}`]: 0 }); } } else if (s) setAll(d, { [`rt${n}`]: clamp(Math.round(s * 100), 10, 9999), [`srt${n}`]: clamp(Math.round(s * 100), 10, 9999) });
  if (pd !== null) setValue(d, `pd${n}`, clamp(Math.round(pd * 10), 0, 8000));
  if (Number.isFinite(rv.damping) && md !== NLR) setAll(d, { [`hd${n}`]: clamp(Math.round(rv.damping * 100), 5, 100), [`shd${n}`]: clamp(Math.round(rv.damping * 100), 5, 100) });
  r.approximated.push(`Reverb (${t || 'reverb'}) as ${kindOf(d, n)}: times and damping`);
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && x.data?.length === SIZE) { r.mapped.push('Program (exact, R-880)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const d = base?.length === SIZE ? Uint8Array.from(base) : initial(), fx = c?.effects || {};
  if (c?.name) writeName(d, String(c.name).replace(/[^\x20-\x7e]/g, ' ').slice(0, NAME));
  setValue(d, 'md2', TANDEM);
  if (fx.reverb && (fx.reverb.level ?? 1) > 0) reverbFrom(d, 1, fx.reverb, r); else r.dropped.push('No reverb in the source: the program keeps its reverb');
  if (fx.reverb2 && (fx.reverb2.level ?? 1) > 0) reverbFrom(d, 2, fx.reverb2, r);
  const bands = (fx.eq?.bands || []).filter((b) => b?.hz > 0 && Number.isFinite(b.gain));
  if (bands.length) {
    for (const n of both) for (const [k, name, hz0, lo, hi] of [['l', 'LOW', 300, 20, 2000], ['m', 'MID', 1000, 200, 8000], ['h', 'HI', 5000, 1500, 20000]]) {
      const b = bands.find((y) => String(y.name || '').toUpperCase() === name) || bands.reduce((a, y) => (Math.abs(Math.log(y.hz / hz0)) < Math.abs(Math.log(a.hz / hz0)) ? y : a));
      setAll(d, { [`eq${n}${k}f`]: clamp(Math.round(b.hz), lo, hi), [`eq${n}${k}g`]: clamp(Math.round(b.gain * 10), -120, 120), ...(Number.isFinite(b.q) ? { [`eq${n}${k}q`]: clamp(Math.round(b.q * 10), 3, 99) } : {}), ...(k !== 'm' && b.kind ? { [`eq${n}${k}t`]: b.kind === 'peak' ? 0 : 1 } : {}) });
    }
    r.approximated.push('EQ: each band from the source band of its name, else the nearest by frequency');
  }
  const cr = fx.chorus || fx.modulation;
  if (cr && (cr.level ?? 1) > 0) {
    insert(d, 'CR1', 'EQ1');
    if (Number.isFinite(cr.rate)) setValue(d, 'crr1', clamp(Math.round(cr.rate * 1000), 30, 1000)); if (Number.isFinite(cr.depth)) setValue(d, 'crd1', clamp(Math.round(cr.depth * 500), 0, 500));
    r.approximated.push('Chorus: in front of block 1, rate and depth');
  }
  if (fx.delay && (fx.delay.level ?? 1) > 0) {
    insert(d, 'DL1', cr && (cr.level ?? 1) > 0 ? 'CR1.1' : 'EQ1');
    const ms = Number.isFinite(fx.delay.ms) ? fx.delay.ms : Number.isFinite(fx.delay.time) ? fx.delay.time * 1000 : null;
    if (ms !== null) setValue(d, 'dt1', clamp(Math.round(ms * 10), 0, 4000)); if (Number.isFinite(fx.delay.feedback)) setValue(d, 'df1', clamp(Math.round(fx.delay.feedback * 1000), -1000, 1000));
    r.approximated.push('Delay: in front of block 1, 400 ms at most');
  }
  for (const k of Object.keys(fx)) if (!['reverb', 'reverb2', 'eq', 'chorus', 'modulation', 'delay'].includes(k)) r.dropped.push(`Effect ${k}`);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ pictures
const chainOf = (d) => { const a = path(d, 'O1'), b = path(d, 'O2'); return a.join() === b.join() ? [a] : [a, b]; };
function drawPath({ data }) {
  const box = document.createElement('div'); box.className = 'row'; box.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start';
  const chains = chainOf(data);
  chains.forEach((c, i) => { const f = document.createElement('figure'); f.style.margin = '0'; const t = document.createElement('figcaption'); t.className = 'hint'; t.textContent = chains.length > 1 ? `To output ${i + 1}` : 'To outputs 1 and 2'; f.append(t, blockChain(c, { perRow: 4 })); box.append(f); });
  return box;
}
const drawEq = (n) => ({ data, prev, set }) => {
  const get = (key) => { const p = byKey.get(key), v = readParam(data, p); return p ? { v, text: formatParam(p, v), min: p.min, max: p.max } : null; };
  const band = (k, label, shelf) => ({ type: shelf && val(data, `eq${n}${k}t`) ? shelf : 'peak', freq: `eq${n}${k}f`, gain: `eq${n}${k}g`, q: `eq${n}${k}q`, label });
  return eqGraph({ spec: { bands: [band('l', 'Low', 'lowshelf'), band('m', 'Mid'), band('h', 'High', 'highshelf')], range: 12 }, get, set, prev });
};
const SVG = 'http://www.w3.org/2000/svg';
const drawTaps = (n) => ({ data }) => {
  const W = 420, H = 90, svg = document.createElementNS(SVG, 'svg'), el = (tag, a, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); };
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Early reflections: level over time');
  const taps = range(1, 20).map((i) => [val(data, `e${n}t${i}`) / 10, val(data, `e${n}l${i}`)]).filter(([, l]) => l), last = Math.max(50, ...taps.map(([t]) => t)), step = [10, 20, 50, 100, 200].find((s) => last / s <= 8) || 200, end = Math.ceil(last / step) * step;
  const x = (t) => 8 + (W - 30) * t / end;
  el('line', { x1: 8, x2: W - 8, y1: 40, y2: 40, stroke: 'currentColor', 'stroke-opacity': 0.4 });
  for (let t = 0; t <= end; t += step) el('text', { x: x(t), y: H - 4, 'font-size': 10, fill: 'currentColor', 'text-anchor': t ? 'middle' : 'start' }, t ? String(t) : '0 ms');
  for (const [t, l] of taps) el('line', { x1: x(t), x2: x(t), y1: 40, y2: 40 - l * 0.35, stroke: 'var(--accent, currentColor)', 'stroke-width': 3 });
  return svg;
};

// ------------------------------------------------------------------ files
// A file starts with the editor's own message, F0 7D "R880" and the whole image: the name and the values the unit does not
// use now. No Roland unit takes a 7D message. The messages for the R-880 follow, so the file is good for any program that sends it.
const MARK = [0xf0, 0x7d, 0x52, 0x38, 0x38, 0x30];
const imageOf = (raw) => (raw?.length === SIZE + MARK.length + 1 && MARK.every((b, i) => raw[i] === b) ? Uint8Array.from(raw.slice(MARK.length, -1)) : null);
const toFile = (d) => [...MARK, ...Array.from(d.subarray(0, SIZE), (b) => b & 127), 0xf7];
function fromSyx(msgs) { return msgs.map(imageOf).find(Boolean) || C.apply(writeName(initial(), ''), msgs); }
function libraryItems(msgs) {
  const groups = []; let cur = [], hasConnection = false;
  const own = msgs.filter((raw) => { const m = C.parse(raw); return imageOf(raw) || (m && !m.gc8 && m.op === 0x42 && m.addr[0] > 0); });
  const flush = () => { if (hasConnection) groups.push(cur); cur = []; hasConnection = false; };
  own.forEach((raw) => {
    if (imageOf(raw)) { flush(); cur.push(raw); hasConnection = true; return; }
    const m = C.parse(raw);
    if (cur.length && imageOf(cur[0]) && !cur.slice(1).some((x) => C.parse(x).addr[0] === 2)) { cur.push(raw); return; }
    const mute = m.addr[0] === 1 && m.addr[1] < 4 && m.data.length > 8 && !m.data.some(Boolean);
    if (hasConnection && (m.addr[0] === 2 || mute)) flush();
    if (m.addr[0] === 2) hasConnection = true;
    cur.push(raw);
  });
  flush();
  return groups.map((g, i) => ({ key: String(i), label: `Program ${i + 1}`, object: 'program', data: fromSyx(g), msgs: g })).filter((x) => x.data).map((x) => ({ ...x, name: nameOf(x.data) }));
}

// ------------------------------------------------------------------ the program page
const order = (api, d, label) => { api.setData(d); api.send(C.whole(d, chOf(api.ctx))); api.toast(label, 'good', 3000); return true; };
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 3,
  init: () => initial(),
  params,
  nameField: { length: NAME, get: readName, set: writeName, label: 'Name', help: 'For the library. The R-880 stores no names' },
  sections: [{ key: 'alg', label: 'Algorithm' }, { key: 'b1', label: 'Block 1' }, { key: 'er1', label: 'Reflections 1' }, { key: 'b2', label: 'Block 2' }, { key: 'er2', label: 'Reflections 2' }, { key: 'eq', label: 'EQ' },
    { key: 'mod', label: 'Chorus, delay' }, { key: 'dyn', label: 'Gate, compressor' }, { key: 'mix', label: 'Mixers' }, { key: 'route', label: 'Connections' }],
  groupInfo: {
    Algorithm: { draw: drawPath, note: 'A new choice here makes new connections. It takes added modules out.' },
    ...Object.fromEntries(both.flatMap((n) => [[`EQ ${n}`, { draw: drawEq(n), wide: true }], [`Reflections ${n}`, { draw: drawTaps(n), wide: true }], [`Reflections ${n}: 1-10`, { wide: true, steps: false, envelope: false }], [`Reflections ${n}: 11-20`, { wide: true, steps: false, envelope: false }],
      [`Block ${n} type`, {}], [`Block ${n} SubRev`, { note: 'A second reverb beside the main one. Its times and damping follow the main ones while both are the same.' }],
      [`Block ${n} envelope`, { envelope: { times: [`nt1${n}`, `nt2${n}`, `nt3${n}`, `nt4${n}`], levels: [`nl1${n}`, `nl2${n}`, `nl3${n}`, 0], label: 'NLR envelope' } }],
      [`Gate ${n}`, { envelope: false }], [`Compressor ${n}`, { envelope: false }]])),
    'To the mixers': { note: 'Mixer 1 is mixer 0 on the GC-8, and so on.' },
  },
  layout: [{ group: 'Algorithm', wide: true }, { group: 'Dynamics' },
    ...both.flatMap((n) => [{ group: `Block ${n} type` }, { group: `Block ${n}` }, { group: `Block ${n} damping` }, { group: `Block ${n} SubRev` }, { group: `Block ${n} plate filters` }, { group: `Block ${n} plate levels` }, { group: `Block ${n} envelope` }, { group: `Block ${n} diffusion` },
      { group: `Reflections ${n}`, wide: true }, ...['1-10', '11-20'].map((x, j) => ({ group: `Reflections ${n}: ${x}`, wide: true, rows: [{ label: 'Time', keys: range(1, 10).map((i) => `e${n}t${i + j * 10}`) }, { label: 'Level', keys: range(1, 10).map((i) => `e${n}l${i + j * 10}`) }] }))]),
    { group: 'EQ 1', wide: true }, { group: 'EQ 2', wide: true }, { group: 'Chorus 1' }, { group: 'Chorus 2' }, { group: 'Chorus' }, { group: 'Delay 1' }, { group: 'Delay 2' }, { group: 'Gate 1' }, { group: 'Compressor 1' }, { group: 'Gate 2' }, { group: 'Compressor 2' },
    { group: 'Inputs' }, ...range(1, 10).map((i) => ({ group: `Mixer ${i}` })), ...range(1, 4).map((i) => ({ group: `Output ${i}` })), { group: 'To block 1', wide: true }, { group: 'To block 2', wide: true }, { group: 'To chorus, delay and dynamics', wide: true }, { group: 'To the mixers', wide: true }, { group: 'To the outputs', wide: true }],
  emptySection: (key) => (key === 'dyn' ? 'No gate or compressor: select one on the Algorithm tab.' : 'Nothing to set here with this algorithm.'),
  note: 'The R-880 cannot send its program: this page shows what the editor sent last. The R-880 stores no programs. Add the ones you want to keep to the Head Library.',
  name: nameOf, category: () => 'none', patchKinds: ['effect'],
  sendParam,
  sendAll: { label: 'Send', title: 'Send the whole program. The outputs are quiet for about 6 seconds', memory: false, build: (d, ctx) => C.whole(d, chOf(ctx)) },
  actions: [
    { label: 'New…', title: 'Start from one of the editor\'s own programs', sends: true, run: async (api) => {
      const pick = await api.form('New program', [{ key: 'n', label: 'Start from', type: 'select', value: '0', options: STARTS.map(([label], i) => ({ value: String(i), label })) }], 'Load and send');
      return pick ? order(api, STARTS[Number(pick.n)][1](), 'Program sent.') : false;
    } },
    { label: 'Add a module…', title: 'Put a chorus or a delay into the signal path', sends: false, run: async (api) => {
      const d = Uint8Array.from(api.data), free = MODULES.filter(([m]) => !inUse(d, m)), used = [...new Set(C.INPUTS.map((i) => C.sourceOf(d, i)).filter(Boolean))];
      if (!free.length) { api.toast('Both choruses and both delays are in use.', 'warn'); return false; }
      const pick = await api.form('Add a module', [{ key: 'm', label: 'Module', type: 'select', value: free[0][0], options: free.map(([value, label]) => ({ value, label })) },
        { key: 'a', label: 'Behind', type: 'select', value: used.includes('EQ1') ? 'EQ1' : used[0], options: used.map((s) => ({ value: s, label: SOURCE[s] })) }], 'Add');
      if (!pick) return false;
      insert(d, pick.m, pick.a); api.setData(d); api.send(C.connect(d, chOf(api.ctx))); return true;
    } },
    { label: 'Take a module out…', title: 'Take a chorus or a delay out of the signal path', sends: false, run: async (api) => {
      const d = Uint8Array.from(api.data), used = MODULES.filter(([m]) => inUse(d, m));
      if (!used.length) { api.toast('No chorus or delay is in the signal path.', 'warn'); return false; }
      const pick = await api.form('Take a module out', [{ key: 'm', label: 'Module', type: 'select', value: used[0][0], options: used.map(([value, label]) => ({ value, label })) }], 'Take out');
      if (!pick) return false;
      remove(d, pick.m); api.setData(d); api.send(C.connect(d, chOf(api.ctx))); return true;
    } },
    { label: 'Reflections…', title: 'Make a pattern of early reflections', sends: false, run: async (api) => {
      const d = Uint8Array.from(api.data), can = both.filter((n) => C.modeOf(d, n) === REVERB && !(n === 2 && C.tandem(d)));
      if (!can.length) { api.toast('Early reflections need a block in the Reverb mode.', 'warn'); return false; }
      const pick = await api.form('Early reflections', [{ key: 'n', label: 'Block', type: 'select', value: String(can[0]), options: can.map((n) => ({ value: String(n), label: `Block ${n}` })) },
        { key: 'count', label: 'Number (1-20)', type: 'number', value: 16, min: 1, max: 20 }, { key: 'from', label: 'First (ms)', type: 'number', value: 5, min: 0, max: 800 }, { key: 'to', label: 'Last (ms)', type: 'number', value: 80, min: 0, max: 800 },
        { key: 'level', label: 'Level of the first (%)', type: 'number', value: 30, min: 0, max: 100 }, { key: 'last', label: 'Level of the last (% of the first)', type: 'number', value: 20, min: 0, max: 100 }, { key: 'spread', label: 'Irregularity (%)', type: 'number', value: 40, min: 0, max: 100 }], 'Make');
      if (!pick) return false;
      const n = Number(pick.n), num = (k, lo, hi) => clamp(Math.round(Number(pick[k]) || 0), lo, hi), a = num('from', 0, 800);
      reflections(d, n, { count: num('count', 1, 20), from: a, to: Math.max(a, num('to', 0, 800)), level: num('level', 0, 100), last: num('last', 0, 100), spread: num('spread', 0, 100) });
      api.setData(d); const dev = chOf(api.ctx); api.send([...C.part(d, n === 1 ? '25' : '26', 0, 60, dev), ...C.part(d, n === 1 ? '27' : '28', 0, 40, dev)]); return true;
    } },
  ],
  toSyx: (d, ctx) => [...toFile(d), ...C.whole(d, chOf(ctx)).flat()],
  fromSyx,
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ the unit: what it can send
const U = { mute: 0, emphasis: 1, status: 2, meters: 4, version: 10, error: 17, size: 18 + 64 };
const READS = [[0x05, 1, U.mute], [0x0f, 1, U.emphasis], [0x10, 2, U.status], [0x07, 6, U.meters], [0x100, 7, U.version], [0x12, 65, U.error]];
const at = (a) => [0, a >> 7 & 127, a & 127];
const readAddr = (a) => (a >= 0x100 ? [0, 1, a - 0x100] : at(a));
const asText = (d, from, n) => Array.from(d.subarray(from, from + n), (b) => (b > 31 && b < 127 ? String.fromCharCode(b) : '')).join('').trim();
/** The text the unit left for its last refused message ('' when there is none). */
export const errorText = (d) => (d[U.error] ? asText(d, U.error + 1, Math.min(64, d[U.error])) : '');
const two = (v) => String(v).padStart(2, '0');
const readOnly = (key, label, offset, group, x) => ({ key, label, offset, group, readOnly: true, input: 'number', ...x });
const status = (key, label, byte, shift, bits, names, x) => ({ key, label, offset: U.status + byte, shift, bits, group: 'Digital input', readOnly: true, options: names.map((t, i) => [i, t]), ...x });
const unit = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit', size: U.size, cols: 4, mainlib: false,
  init: () => new Uint8Array(U.size),
  autoLoad: true,
  params: [
    { key: 'mute', label: 'Mute', offset: U.mute, group: 'Outputs', options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'Mutes the outputs.' },
    { key: 'emphasis', label: 'Emphasis', offset: U.emphasis, group: 'Outputs', options: [[0, 'Off'], [1, '50/15 µs']], help: 'For the outputs. A connected digital input sets it itself.' },
    readOnly('version', 'System', U.version, 'Program', { size: 1, format: () => '', dynamic: (d) => ({ format: () => `${d[U.version]}.${two(d[U.version + 1])}` }) }),
    readOnly('date', 'Made', U.version + 2, 'Program', { size: 1, format: () => '', dynamic: (d) => ({ format: () => (d[U.version + 3] ? `19${two(d[U.version + 2] % 100)}-${two(d[U.version + 3])}-${two(d[U.version + 4])} ${two(d[U.version + 5])}:${two(d[U.version + 6])}` : '-') }) }),
    readOnly('error', 'Last message', U.error, 'Program', { format: () => '', dynamic: (d) => ({ format: () => errorText(d) || 'No error' }), help: 'What the R-880 did not accept in the last message.' }),
    status('dch', 'Channels', 0, 0, 1, ['2', '4']), status('drate', 'Sampling rate', 0, 1, 1, ['44.1 kHz', '48 kHz']), status('daudio', 'Signal', 0, 2, 1, ['Not audio', 'Audio']), status('dlock', 'Clock', 0, 3, 1, ['Not locked', 'Locked']),
    status('dcat', 'Source', 1, 0, 3, ['General', 'CD', 'PCM', 'DAT', '4', '5', '6', '7']), status('dcopy', 'Copy', 1, 3, 1, ['Prohibited', 'Permitted']),
    ...['Input A', 'Input B', 'Output 1', 'Output 2', 'Output 3', 'Output 4'].map((label, i) => readOnly(`meter${i}`, label, U.meters + i, 'Levels when read', {})),
  ],
  note: 'These are the only values that the R-880 can send. Select Get from device to read them again.',
  async fetch(api) {
    const d = new Uint8Array(U.size), dev = chOf(api.ctx);
    for (const [a, n, to] of READS) {
      const addr = readAddr(a), own = (raw, op) => { const m = C.parse(raw); return m && !m.gc8 && m.op === op && (op !== 0x42 || String(m.addr) === String(addr)) ? m : null; };
      const data = await api.request(C.rqd(addr, n, dev), (raw) => !!own(raw, 0x42), (raw) => own(raw, 0x42).data);
      d.set(data.slice(0, n), to);
      await api.request(C.command(0x43, null, dev), (raw) => !!own(raw, 0x45), () => true); // our ACK, its end of data
      await api.send(C.command(0x43, null, dev));
    }
    return d;
  },
  sendParam: (p, v, _d, ctx) => C.dat(p.key === 'mute' ? [0, 0, 5] : [0, 0, 0x0f], [v], chOf(ctx)),
};

// ------------------------------------------------------------------ the GC-8: its program change table and its clock
const GC = { id: 256, clock: 257, size: 262 };
const gcDev = (d) => d[GC.id] & 31;
const MEMORY = [...range(0, 98).map((m) => [m, `Internal ${m + 1}`]), ...range(0, 98).map((m) => [128 + m, `Card ${m + 1}`])];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const gc = {
  key: 'gc8', page: 'GC-8', icon: '▤', label: 'GC-8 controller', size: GC.size, cols: 4, mainlib: false,
  init: () => { const d = new Uint8Array(GC.size); for (let i = 0; i < 128; i++) d[i * 2] = i % 99; d.set([0, 0, 0, 0, 0], GC.clock); return d; },
  params: [
    { key: 'gcid', label: 'Device ID', offset: GC.id, group: 'Connection', options: range(0, 31).map((v) => [v, String(v + 1)]), local: true, help: 'The device ID set on the GC-8. This setting stays in the editor.' },
    ...range(0, 127).map((i) => ({ key: `pc${i + 1}`, label: `Program ${i + 1}`, offset: i * 2, size: 2, group: `Program change ${i - i % 16 + 1}-${i - i % 16 + 16}`, control: 'list', options: MEMORY,
      get: (d) => d[i * 2] + (d[i * 2 + 1] & 1) * 128, set: (d, v) => { d[i * 2] = v & 127; d[i * 2 + 1] = v >> 7; }, help: 'The program that the GC-8 loads for this program change.' })),
    { key: 'year', label: 'Year', offset: GC.clock, group: 'Clock', options: range(0, 99).map((v) => [v, String(1988 + v)]), control: 'list' }, { key: 'month', label: 'Month', offset: GC.clock + 1, group: 'Clock', options: MONTHS.map((t, i) => [i, t]) },
    { key: 'day', label: 'Day', offset: GC.clock + 2, group: 'Clock', control: 'list', options: range(0, 30).map((v) => [v, String(v + 1)]) }, { key: 'hour', label: 'Hour', offset: GC.clock + 3, group: 'Clock', control: 'list', options: range(0, 23).map((v) => [v, two(v)]) },
    { key: 'minute', label: 'Minute', offset: GC.clock + 4, group: 'Clock', control: 'list', options: range(0, 59).map((v) => [v, two(v)]) },
  ],
  note: 'For a GC-8 on the same MIDI cable. The GC-8 sends nothing: this table starts as program 1 to memory 1, and so on. Every change goes to the GC-8 at once and stays there.',
  sendParam: (p, _v, d) => (p.local ? [] : p.offset >= GC.clock ? C.dt1([0, p.offset - GC.clock], [d[p.offset]], gcDev(d)) : C.dt1([p.offset >= 128 ? 2 : 1, p.offset & 127], [d[p.offset], d[p.offset + 1]], gcDev(d))),
  sendAll: { label: 'Send the table', title: 'Send the whole program change table to the GC-8', memory: true, build: (d) => [C.dt1([1, 0], Array.from(d.slice(0, 128)), gcDev(d)), C.dt1([2, 0], Array.from(d.slice(128, 256)), gcDev(d))] },
  actions: [{ label: 'Set the clock', title: 'Set the date and time of the GC-8 from this computer', sends: false, run: async (api) => {
    const t = new Date(), d = Uint8Array.from(api.data); d.set([clamp(t.getFullYear() - 1988, 0, 99), t.getMonth(), t.getDate() - 1, t.getHours(), t.getMinutes()], GC.clock);
    api.setData(d); api.send(C.dt1([0, 0], Array.from(d.slice(GC.clock, GC.clock + 5)), gcDev(d))); api.toast('Date and time sent.', 'good', 4000); return true;
  } }],
  toSyx: (d) => gc.sendAll.build(d).flat(),
  fromSyx: (msgs) => { let d = null; for (const raw of msgs) { const m = C.parse(raw); if (m?.gc8 && [1, 2].includes(m.addr[0]) && m.addr[1] + m.data.length <= 128) { d = d || gc.init(); d[GC.id] = m.dev & 31; d.set(m.data, (m.addr[0] - 1) * 128 + m.addr[1]); } } return d; },
};

// ------------------------------------------------------------------ demo mode: the units as their programs answer
export function simulate(o = {}) {
  const st = { channel: o.channel ?? 0, mem: new Map(), waiting: 0, table: gc.init(), clock: [0, 0, 0, 0, 0], error: '' };
  const put = (a, bytes) => bytes.forEach((b, i) => st.mem.set(a.slice(0, 2).join() + ',' + (a[2] + i), b));
  put([0, 0, 0x0c], [0]); put([0, 0, 5], [0]); put([0, 0, 7], [44, 41, 38, 36, 38, 35]); put([0, 0, 0x0f], [0, 0x0e, 8]); put([0, 0, 0x12], Array(65).fill(0)); put([0, 1, 0], [2, 0, 90, 4, 10, 12, 0, 5, ...'R-880'].map((x) => (typeof x === 'string' ? x.charCodeAt(0) : x)));
  return {
    state: st,
    handle(b) {
      const m = C.parse(b), echo = [Array.from(b)];
      if (m?.gc8) { if (m.addr[0] === 0) m.data.forEach((v, i) => { st.clock[m.addr[1] + i] = v; }); else if (m.addr[0] < 3) st.table.set(m.data, (m.addr[0] - 1) * 128 + m.addr[1]); return echo; }
      if (!m || (m.dev !== st.channel && m.dev !== 0x7f)) return echo;
      const say = (op, data) => C.command(op, data, m.dev);
      if (m.op === 0x42) { put(m.addr, m.data); return [...echo, say(0x43)]; }
      if (m.op === 0x41) { const n = m.data[1] * 128 + m.data[2]; st.waiting = 1; return [...echo, say(0x42, [...m.addr, ...range(0, n - 1).map((i) => st.mem.get(m.addr.slice(0, 2).join() + ',' + (m.addr[2] + i)) ?? 0)])]; }
      if (m.op === 0x43 && st.waiting) { st.waiting = 0; return [...echo, say(0x45)]; }
      return echo;
    },
  };
}

// ------------------------------------------------------------------ messages by name
const WHAT = { '01': 'input levels', '02': 'output mixers', '03': 'mixers', 21: 'pre-delay', 22: 'pre-delay levels', 23: 'diffusion', 24: 'early reflections offset', 25: 'early reflections 1, times', 26: 'early reflections 2, times', 27: 'early reflections 1, levels', 28: 'early reflections 2, levels',
  '2a': 'plate type', '2b': 'plate release', '2c': 'plate filters', '2d': 'plate levels', 31: 'NLR form', 32: 'NLR envelope times', 33: 'NLR envelope levels', 41: 'diffusor table', 42: 'density', 43: 'diffusor tone', 51: 'reverb type', 52: 'reverb time', 53: 'damping', 54: 'release density', 60: 'chorus', 61: 'chorus phase', 62: 'delay', 70: 'dynamics', 71: 'compressor 1', 72: 'compressor 2', 73: 'gate 1', 74: 'gate 2' };
function describe(raw) {
  if (imageOf(raw)) return 'R-880 program of this editor (name and settings)';
  const m = C.parse(raw);
  if (!m) return null;
  if (m.gc8) return m.addr[0] === 0 ? 'GC-8 clock' : `GC-8 program change table, from program ${(m.addr[0] - 1) * 64 + (m.addr[1] >> 1) + 1}`;
  if (m.op !== 0x42 && m.op !== 0x41) return `R-880 ${{ 0x40: 'wants to send', 0x43: 'acknowledge', 0x45: 'end of data', 0x4e: 'communication error', 0x4f: 'rejected' }[m.op] || 'message'}`;
  const [hi, mid] = m.addr, k = mid.toString(16).padStart(2, '0');
  const what = hi === 2 ? 'module connection' : hi === 3 ? 'block modes' : hi === 1 ? (mid >= 0x10 && mid <= 0x15 ? `EQ ${mid < 0x13 ? 1 : 2} ${['low', 'middle', 'high'][(mid - 0x10) % 3]}` : WHAT[k]) : hi === 0 ? { 0: 'unit status', 1: 'program version' }[mid] : null;
  return `R-880 ${m.op === 0x41 ? 'request for ' : ''}${what || 'data'}`;
}
const isOwn = (raw) => !!C.parse(raw) || !!imageOf(raw);

const def = {
  coverage: 'Edits the R-880\'s complete program: algorithm, module connections, reverbs, plates, NLR, reflections, EQ, chorus, delay, dynamics and mixers. Sets the GC-8\'s program change table and clock. The R-880 cannot send its program. Checked with both units\' own programs in emulators, not on hardware.',
  minGap: 20,
  keyboard: false,
  gapAfter: (raw) => C.pause(raw),
  isOwn,
  recognise: (raw) => !!C.parse(raw),
  describe,
  libraryItems,
  simulate,
  unitSetup: [
    { name: 'RRC/MIDI switch', value: 'MIDI', where: 'On the rear of the R-880.', need: 'a direct MIDI connection, without the GC-8.', required: true },
    { name: 'MIDI CH', value: 'The channel of the editor', where: 'Press MIDI CH SELECT on the R-880. The number shows beside it.', need: 'every message.', required: true },
  ],
  objects: [program, unit, gc],
  midiNotes: [
    'R-880: F0 41 <MIDI channel - 1, or 7F for any> 1B <op> <address, 3 bytes> <data> <sum> F7. 42 DAT sets data, 41 RQD asks for it, 43 ACK, 45 end of data. The unit sends an ACK for each DAT, and passes all MIDI on to MIDI OUT.',
    'It sends only the values at 00 00 05-12 and 00 01 00. Programs go to 01 xx yy (values), 02 00 00-5F (module connection) and 03 00 00-01 (the DSP programs of the two blocks). A message can keep it busy for up to 1.1 seconds; the editor waits.',
    'GC-8: F0 41 <device ID - 1> 1C 12 <address, 2 bytes> <data> <sum> F7. 00 00-04 clock, 01 00-7F and 02 00-7F the program change table (memory 0-98, then 0 internal or 1 card). It takes program changes on the MIDI channel of the R-880 and sends nothing.',
  ],
};
export default def;
export const _test = { params, program, unit, gc, sendParam, typeMessages, toCommon, fromCommon, libraryItems, describe, READS, U, GC, val, path, dbAt, GATE_DB, COMP_DB };
