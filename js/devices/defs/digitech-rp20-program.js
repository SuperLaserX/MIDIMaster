// DigiTech RP-20 (OS 1.50): the program as the editor's fixed-size object, and what each value means. See
// docs/devices/digitech-rp20.md.
//
// The unit's own record (42h) also carries tables for its sound processor, which only the unit can make. So the editor reads
// records but never makes one: it sends a program as the values of its modules, and the unit stores what it then plays.
//
// Modules of the unit: 0-6 the preamp, 7 the program (configuration, volume pedal), 8 up the effects of the configuration,
// then the output and the tone controls. Every value also has a row number, which the links use: 0-75 for the 76 values of the
// preamp, output and tone, then the effects one after another.
import { addTypes, describeModules, listOf, maxOf, minOf, neutral as neutralOf, choicesOf } from './digitech-studio-program.js';
import { TYPES, TIMES, MODULES, ALGORITHMS, PREAMP_PRESETS, PREAMPS } from './digitech-rp20-fw.js';

addTypes(TYPES);
export const NAME = 24, SLOTS = 4, VALUES = 40, LINKS = 16, OWN = 255, FREE = 255;
export const SLOT = 4 + VALUES;       // an effect of the object: algorithm, on, preset, values known, values
export const ROWS = 76, EFFECT = 16;  // modules in the object: 0-7 as the unit, OUT, TONE, then EFFECT + place
export const OUT = 8, TONE = 9;
export const AT = { config: 0, name: 1, whole: 1 + NAME, known: 2 + NAME, rows: 3 + NAME };
AT.fx = AT.rows + ROWS; AT.links = AT.fx + SLOT * SLOTS; AT.lfo = AT.links + 7 * LINKS; AT.dyn = AT.lfo + 6;
export const SIZE = AT.dyn + 12;
export const START = [0, 6, 9, 17, 31, 39, 53, 60, 65, 71, ROWS]; // first row of modules 0-9
const HIGHS = new Set(['89', 'e5', 'e8', 'ea', 'ec', 'ee', 'f0', 'f2', 'f4']);
export const MODS = describeModules(MODULES, TIMES, HIGHS);
export const ALG = ALGORITHMS.map((l) => l.map((i) => MODS[i]));
export const PLACE = ['Quarter', 'Half', 'Three-quarter', 'Full'];

// ------------------------------------------------------------------ configurations
// In the order of the unit's Config value: its number in a stored record, the sizes of the places, what feeds each one (a
// place, or the preamp: P both paths, T the tube path, D the distortion path) and what goes to the output.
const C = (rec, kind, sizes, from, out) => ({ rec, kind, sizes, from, out });
export const CONFIGS = [
  C(8, 'Single', [3], ['P'], [0]), C(9, 'Series', [2, 0], ['P', 0], [1]), C(10, 'Series', [0, 2], ['P', 0], [1]), C(4, 'Series', [1, 1], ['P', 0], [1]),
  C(14, 'Parallel', [1, 1], ['P', 'P'], [0, 1]), C(7, 'Split', [1, 1], ['T', 'D'], [0, 1]), C(1, 'Series', [0, 0, 1], ['P', 0, 1], [2]),
  C(2, 'Series', [1, 0, 0], ['P', 0, 1], [2]), C(3, 'Series', [0, 1, 0], ['P', 0, 1], [2]), C(5, 'Parallel, then series', [0, 0, 1], ['P', [0, 2], 'P'], [1]),
  C(11, 'Parallel', [0, 0, 1], ['P', 0, 'P'], [1, 2]), C(12, 'Split', [0, 0, 1], ['T', 0, 'D'], [1, 2]), C(0, 'Series', [0, 0, 0, 0], ['P', 0, 1, 2], [3]),
  C(13, 'Parallel', [0, 0, 0, 0], ['P', 0, 'P', 2], [1, 3]), C(6, 'Split', [0, 0, 0, 0], ['T', 0, 'D', 2], [1, 3]),
].map((c, v) => ({ ...c, v, order: c.rec === 5 ? [1, 2, 0] : c.sizes.map((_z, k) => k) })); // order: of the places in a record
export const configOfRecord = (n) => CONFIGS.findIndex((c) => c.rec === n);
const SHORT = ['1/4', '1/2', '3/4', 'full'];
CONFIGS.forEach((c) => {
  const nm = (i) => `${i + 1} (${SHORT[c.sizes[i]]})`, next = (i) => c.from.findIndex((f) => f === i), chain = (i) => { let t = nm(i); for (let n = next(i); n >= 0; n = next(n)) t += ` > ${nm(n)}`; return t; };
  const heads = c.from.map((f, i) => [f, i]).filter(([f]) => typeof f === 'string').map(([, i]) => i);
  c.name = `${c.kind}: ${c.rec === 5 ? `${heads.map(nm).join(' + ')} > ${nm(1)}` : heads.map(chain).join(c.kind === 'Split' ? ' | ' : ' + ')}`;
});

// ------------------------------------------------------------------ the 76 fixed values
const count = (n, f) => Array.from({ length: n }, (_, v) => [v, f(v)]), PCT = count(101, (v) => (v ? `${v}%` : 'Off')), ONOFF = [[0, 'Off'], [1, 'On']];
const NUM1 = (n) => count(n, (v) => String(v + 1)), DB = count(25, (v) => `${v > 12 ? '+' : ''}${v - 12} dB`);
const PAN = count(199, (v) => (v === 99 ? 'Center' : v < 99 ? `L${99 - v}` : `R${v - 99}`));
const MAKEUP = count(80, (v) => (v ? `${v <= 15 ? 2 * v - 58 : v <= 47 ? v - 43 : 4 + (v - 47) / 2} dB` : 'Off')), THR = count(26, (v) => `${v <= 8 ? 2 * v - 36 : v - 28} dB`);
const RATIO = [1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10, 15].map((x, v) => [v, `${x.toFixed(1)} : 1`]); RATIO.push([21, 'Infinite']);
const texts = (l) => l.map((t, v) => [v, t]);
export const BANDS = ['80 Hz', '140 Hz', '250 Hz', '450 Hz', '800 Hz', '1.5 kHz', '2.5 kHz', '4.5 kHz', '8 kHz', '15 kHz'];
const amp = (types) => [['State', texts(['Off', 'Bypassed', 'On']), 2, 'Off: the path is silent. Bypassed: the signal passes without distortion'], ['Preset'], ['Type', texts(types), 0, 'The kind of distortion'], ['Gain', count(101, String), 30, 'How much distortion'],
  ['Level', PCT, 80, 'The level of this path'], ['Level sweep', NUM1(101), 100, 'How much of the level is left: 101 is all of it. A link to Level moves this value'], ['DSP level', PCT, 100, 'The level that goes into the effects'], ['DSP level sweep', NUM1(101), 100, 'How much of the DSP level is left: 101 is all of it. A link to DSP level moves this value']];
const geq = [['Equalizer', ONOFF, 0, 'Ten bands after the distortion'], ['Preset'], ['Level', PCT, 100, 'The level after the equalizer'], ['Phase', texts(['Out', 'In']), 1, 'Out turns the signal over'], ...BANDS.map((b) => [b, DB, 12, `The level of the band at ${b}`])];
/** Modules 0-9: [name, [[label, list, neutral value, help]]]; "Preset" stands where the unit keeps the preset's number. */
export const PREAMP = [
  ['Compressor', [['Compressor', ONOFF, 0, 'Evens out the level'], ['Preset'], ['Threshold', THR, 8, 'Louder signals are turned down'], ['Ratio', RATIO, 5, 'How much louder signals are turned down'], ['Attack', texts(['Slow', 'Medium', 'Fast', 'Very fast']), 2, 'How soon it reacts'], ['Level', MAKEUP, 43, 'The level after the compressor']]],
  ['Wah and loop', [['Wah and loop', ONOFF, 0, 'Switches the wah and the external loop, a pedal connected to the loop jacks'], ['Wah pedal', NUM1(128), 63, 'The position of the wah: link it to the pedal'], ['Pedal curve', texts(['Toe heavy', 'Linear', 'Heel heavy']), 1, 'Where in its way the pedal does most']]],
  ['Tube distortion', amp(['Warm Clean', 'Bright Clean', 'Dirty Tube', 'Saturated Tube'])], ['Tube equalizer', geq],
  ['Distortion', amp(['Grunge', 'Fuzz', 'Overdrive', 'Heavy Sustain']).map((x, i) => (i ? x : [x[0], x[1], 0, x[3]]))], ['Distortion equalizer', geq],
  ['Noise gate', [['Noise gate', ONOFF, 0, 'Silences the noise between notes'], ['Preset'], ['Type', texts(['Silencer 1: before the distortions', 'Silencer 2: after the distortions']), 0, 'Where the gate is'], ['Threshold', count(92, (v) => `${v} dB`), 20, 'Below this level the gate closes'], ['Attenuation', NUM1(5), 2, 'How much the gate takes away'], ['Attack', NUM1(10), 0, 'How soon the gate opens'], ['Release', NUM1(10), 2, 'How soon the gate closes']]],
  ['Program', [['Configuration'], ['Volume pedal', PCT, 100, 'The position of the volume pedal: link it to the pedal'], ['Volume pedal place', texts(['Before the effects', 'After the effects', 'Morphing']), 1, 'Morphing: the pedal goes from the tube path to the distortion path'], ['-'], ['-']]],
  ['Output', [['Dry level', PCT, 0, 'The signal without effects; the wet level is the rest'], ['Wet level', PCT], ['Master level', PCT, 100, 'The level of the program'], ['Cabinet emulator', ONOFF, 0, 'The sound of a loudspeaker cabinet'], ['Cabinet', NUM1(10), 0, 'Which cabinet'], ['Cabinet place', texts(['Before the effects', 'After the effects']), 0, 'Where the cabinet emulator is']]],
  ['Tone', [['Bass', NUM1(24), 12, 'The low tones'], ['Middle', NUM1(24), 12, 'The middle tones'], ['Treble', NUM1(24), 12, 'The high tones'], ['Tube pan', PAN, 99, 'The place of the tube path between left and right'], ['Distortion pan', PAN, 99, 'The place of the distortion path between left and right']]],
].map(([name, list], m) => ({ m, name, rows: list.map(([label, l, start, help], p) => ({ m, p, row: START[m] + p, label, list: l || null, start: start ?? 0, help, preset: label === 'Preset' })) }));
export const ROW = PREAMP.flatMap((m) => m.rows);
const PRESETS = Object.fromEntries(Object.entries(PREAMP_PRESETS).map(([m, x]) => [m, x.names.split('|')]));
export const WHOLE = PREAMPS.names.split('|');
/** How many user presets a module keeps after its built-in ones. */
export const userPresets = (m) => (m === 3 || m === 5 ? 20 : 5);

// ------------------------------------------------------------------ the object
export const configOf = (d) => CONFIGS[d[AT.config]] || CONFIGS[0];
export const slotAt = (k) => AT.fx + SLOT * k;
export const moduleOf = (d, k) => { const c = configOf(d), z = c.sizes[k]; return z === undefined ? null : ALG[z][d[slotAt(k)]] || null; };
export const value = (d, k, p) => d[slotAt(k) + 1 + p]; // p: the parameter's number, 3 up
export const setValue = (d, k, p, v) => { d[slotAt(k) + 1 + p] = v; };
export const custom = (d, k) => d[slotAt(k) + 2] === OWN || !moduleOf(d, k)?.presets.length;
export const known = (d, k) => custom(d, k) || d[slotAt(k) + 3] === 1;
export const row = (d, r) => d[AT.rows + r];
export const setRow = (d, r, v) => { d[AT.rows + r] = v; };
export const preKnown = (d, m) => !((d[AT.known] >> m) & 1);
export const setPreKnown = (d, m, on) => { d[AT.known] = on ? d[AT.known] & ~(1 << m) : d[AT.known] | (1 << m); };
/** Preset names of preamp module m, or of effect module e: the built-in ones, then the user ones. */
export const prePresets = (m) => [...PRESETS[m], ...Array.from({ length: userPresets(m) }, (_, i) => `User ${i + 1}`)];
export const fxPresets = (e) => [...e.presets, ...Array.from({ length: 5 }, (_, i) => `User ${i + 1}`)];
export const hasPresets = (m) => !!PRESETS[m];
export const builtIn = (m) => PRESETS[m].length;

export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(AT.name, AT.name + NAME)).map((c) => (c >= 0x20 && c < 0x7f ? c : 0x20))).trimEnd();
export const setName = (d, s) => { for (let i = 0; i < NAME; i++) { const c = String(s).charCodeAt(i); d[AT.name + i] = c >= 0x20 && c < 0x7f ? c : 0x20; } };
export function neutral(p, m) {
  if (p.t === '93') return 50; if (p.t === '98') return listOf('98').findIndex(([, t]) => t === '0'); if (p.t === '15~' || p.t === '8a' || p.t === '80') return 0;
  if (m.short === 'Thru Module') return 100; return neutralOf(p, m);
}
export const thru = (z) => ALG[z].findIndex((m) => m.short === 'Thru Module');
/** Give the effect at place k the algorithm a, with neutral values of its own (Thru: its preset Center, as in a new
 *  configuration of the unit). */
export function setAlgorithm(d, k, a) {
  const o = slotAt(k); d.fill(0, o, o + SLOT); d[o] = a; d[o + 1] = 1; d[o + 2] = a === thru(configOf(d).sizes[k]) ? 0 : OWN; d[o + 3] = 1; const m = moduleOf(d, k); if (m) for (const p of m.params) setValue(d, k, p.p, neutral(p, m));
  for (const x of linksOf(d)) if (x.module === EFFECT + k) clearLink(d, x.l);
}
/** Another configuration: the effects keep their algorithm where a place of their size is left, in order. */
export function setConfig(d, v) {
  const old = configOf(d), c = CONFIGS[v]; if (!c) return; const rest = old.sizes.map((z, k) => ({ z, k, bytes: d.slice(slotAt(k), slotAt(k) + SLOT) })), links = linksOf(d), to = new Map();
  d[AT.config] = v; d.fill(0, AT.fx, AT.links);
  const spare = []; c.sizes.forEach((z, k) => { const i = rest.findIndex((x) => x.z === z); if (i < 0) spare.push(k); else { const [x] = rest.splice(i, 1); d.set(x.bytes, slotAt(k)); to.set(x.k, k); } });
  for (const x of links) if (x.module >= EFFECT) { if (to.has(x.module - EFFECT)) setLink(d, x.l, { ...x, module: EFFECT + to.get(x.module - EFFECT) }); else clearLink(d, x.l); }
  for (const k of spare) setAlgorithm(d, k, thru(c.sizes[k]));
}
export const choices = (d, k, p) => choicesOf(p, (n) => value(d, k, n));

// ------------------------------------------------------------------ links
export const linksOf = (d) => Array.from({ length: LINKS }, (_, l) => { const o = AT.links + 7 * l; return { l, source: d[o], module: d[o + 1], param: d[o + 2], max: d[o + 3] << 8 | d[o + 4], min: d[o + 5] << 8 | d[o + 6] }; });
const SWITCH = 159; // footswitches 1-10 as on and off, then the same while held; a record has 1 in the last byte for the second
const heldSource = (s, mark) => (mark === 1 && s >= SWITCH && s < SWITCH + 10 ? s + 10 : s);
/** A footswitch works one way in every link: give the others of the same switch the way of link l. */
export function matchSwitch(d, l) { const s = linksOf(d)[l].source - SWITCH; if (s < 0 || s >= 20) return; for (const x of linksOf(d)) if (x.source - SWITCH === (s + 10) % 20) d[AT.links + 7 * x.l] = SWITCH + s; }
export const setLink = (d, l, x) => d.set([x.source, x.module, x.param, x.max >> 8, x.max & 255, x.min >> 8, x.min & 255], AT.links + 7 * l);
export const clearLink = (d, l) => { d.fill(0, AT.links + 7 * l, AT.links + 7 * l + 7); d[AT.links + 7 * l] = FREE; };
/** The first row of the effect at place k. */
export const firstRow = (d, k) => { let r = ROWS; for (const i of configOf(d).order) { if (i === k) break; r += 3 + (moduleOf(d, i)?.params.length ?? 0); } return r; };
export const rowOf = (d, x) => (x.module >= EFFECT ? firstRow(d, x.module - EFFECT) + x.param : START[x.module] + x.param);
export function placeOfRow(d, r) {
  if (r < ROWS) { const x = ROW[r]; return { module: x.m, param: x.p }; }
  const c = configOf(d); let o = ROWS; for (const k of c.order) { const n = 3 + (moduleOf(d, k)?.params.length ?? 0); if (r < o + n) return { module: EFFECT + k, param: r - o }; o += n; } return null;
}
/** What a link can move: [{module, param, p (of an effect), max, label}]. */
const SWEEP = / sweep$/; // a link to a level moves its sweep
export function targets(d) {
  const out = [];
  for (const m of PREAMP) for (const r of m.rows) if (r.list && !SWEEP.test(r.label)) out.push({ module: m.m, param: r.p, list: r.list, max: r.list.length - 1, label: r.p && m.m !== TONE && m.m !== OUT && m.m !== 7 ? `${m.name}: ${r.label}` : r.label });
  configOf(d).sizes.forEach((_z, k) => { const e = moduleOf(d, k); if (!e) return; out.push({ module: EFFECT + k, param: 0, list: ONOFF, max: 1, label: `${k + 1} ${e.name}: On/Off` }); for (const p of e.params) if (!p.hidden) out.push({ module: EFFECT + k, param: p.p, p, max: maxOf(p), label: `${k + 1} ${e.name}: ${p.label}` }); });
  return out;
}
/** A new reverb type takes the unit about 2 s. A source that never rests (LFO, input level) keeps it so busy that it loses
 *  messages, Store too: the editor does not offer that pair. */
const RESTLESS = new Set([138, 139, 148, 149]);
export const tooSlow = (t, source) => RESTLESS.has(source) && t.module >= EFFECT && /^\d (Reverb|Stereo Reverb|SpringTank): Type$/.test(t.label);
export const targetsFor = (d, source) => targets(d).filter((t) => !tooSlow(t, source));
export const targetOf = (d, x) => targets(d).find((t) => t.module === x.module && t.param === x.param) || null;

// ------------------------------------------------------------------ a new program
export function make(config, name) {
  const d = new Uint8Array(SIZE); setName(d, name); d[AT.config] = config; d[AT.whole] = OWN;
  for (const r of ROW) setRow(d, r.row, r.preset ? OWN : r.start); setRow(d, START[7], config); fixWet(d);
  CONFIGS[config].sizes.forEach((z, k) => setAlgorithm(d, k, thru(z))); for (let l = 0; l < LINKS; l++) clearLink(d, l);
  d.set([0, 0, 44, 0, 0, 44], AT.lfo); d.set([0, 99, 0, 10, 0, 40, 0, 99, 0, 10, 0, 40], AT.dyn); return d;
}
export const fixWet = (d) => { setRow(d, START[OUT] + 1, 100 - Math.min(100, row(d, START[OUT]))); setRow(d, START[7], d[AT.config]); };

// ------------------------------------------------------------------ the unit's record
const PREP = [4, 2, 6, 12, 6, 12, 5];
/** Put the values of a preset into preamp module m (all after the preset's number). */
export const fillPre = (d, m, values) => { values.forEach((v, i) => setRow(d, START[m] + 2 + i, v)); setPreKnown(d, m, true); };
/** A whole preamp preset, 78 bytes: its name, then on and values of modules 0-6 and the two pans. */
export function fillWhole(d, b) {
  let o = 17; for (let m = 0; m < 7; m++) { const n = PREP[m] + (m === 1 ? 0 : 2); if (m === 1) { setRow(d, START[1], b[o]); setRow(d, START[1] + 2, b[o + 1]); } else for (let i = 0; i < n; i++) setRow(d, START[m] + i, b[o + i]); o += n; }
  setRow(d, START[TONE] + 3, b[o]); setRow(d, START[TONE] + 4, b[o + 1]); d[AT.whole] = OWN; d[AT.known] = 0; fixWet(d);
}
export const fillFx = (d, k, values) => { moduleOf(d, k).params.forEach((p, i) => setValue(d, k, p.p, values[i] ?? 0)); d[slotAt(k) + 3] = 1; };
/** The object of a record (after its length), or null when it is none. Own values and those of a user preset stand after the
 *  preset's number; a built-in preset is a number only. */
export function decode(b) {
  const v = configOfRecord(b[0]), c = CONFIGS[v]; if (!c) return null; const e = Array.prototype.indexOf.call(b, 0, 1); if (e < 0 || e > 40) return null;
  const d = make(v, String.fromCharCode(...b.slice(1, e))); let i = e + 1; const A = b[i], B = b[i + 1], n = b[i + 2]; i += 3; if (n !== c.sizes.length + 1) return null;
  for (let q = 0; q < n - 1; q++) { const k = c.order[q], a = ALG[c.sizes[k]].findIndex((m) => m.id === b[i + q]); if (a < 0) return null; d[slotAt(k)] = a; d.fill(0, slotAt(k) + 4, slotAt(k) + SLOT); d[slotAt(k) + 1] = (B >> (3 + k)) & 1; } i += n;
  // the tables for the sound processor
  for (const w of [2, 2]) i += 1 + b[i] * w; { const k = b[i++]; i += 3 * k + Math.ceil(k / 4); } for (const w of [2, 2]) i += 1 + b[i] * w; i += 2 + (b[i] | (b[i + 1] << 8)); i++; i += 1 + 4 * b[i]; const f = b[i++]; if (f & 0x80) i++; i += 81 * (f & 15);
  const end = i + 1 + b[i]; i++; if (!(end <= b.length)) return null;
  const whole = b[i++], S = START, take = (r, k) => { for (let q = 0; q < k; q++) setRow(d, r + q, b[i++]); };
  if (whole < WHOLE.length) { // only what a whole preamp preset does not hold
    d[AT.whole] = whole; d[AT.known] = 0; take(S[1] + 1, 1); take(S[OUT], 1); take(S[OUT] + 2, 1); take(S[OUT] + 4, 2); take(S[TONE], 3); i++; take(S[7] + 1, 2);
  } else {
    for (let m = 0; m < 7; m++) if (m === 1) take(S[1] + 1, 2); else { const p = b[i++]; setRow(d, S[m] + 1, p); if (p === OWN || p >= builtIn(m)) take(S[m] + 2, PREP[m]); else { setPreKnown(d, m, false); for (let q = 0; q < PREP[m]; q++) setRow(d, S[m] + 2 + q, 0); } }
    i++; take(S[7] + 1, 2); i += 2; take(S[OUT], 1); take(S[OUT] + 2, 1); take(S[OUT] + 4, 2); take(S[TONE], 5);
    for (const [r, v] of [[S[0], A & 1], [S[1], (A >> 1) & 1], [S[2], (A >> 2) & 3], [S[3], (A >> 4) & 1], [S[4], (A >> 5) & 3], [S[5], (A >> 7) & 1], [S[6], B & 1]]) setRow(d, r, v);
  }
  setRow(d, S[OUT] + 3, (B >> 1) & 1); fixWet(d);
  for (const k of c.order) { const x = moduleOf(d, k), p = b[i++], full = p === OWN || p >= x.presets.length; d[slotAt(k) + 2] = p; d[slotAt(k) + 3] = full ? 1 : 0; if (full) { for (const q of x.params) setValue(d, k, q.p, b[i++]); } }
  if (i !== end) return null;
  const links = b[i++]; if (links > LINKS) return null;
  for (let l = 0; l < links; l++, i += 7) { const t = placeOfRow(d, b[i + 1]); if (t) setLink(d, l, { source: heldSource(b[i], b[i + 6]), ...t, max: b[i + 2] | (b[i + 3] << 8), min: b[i + 4] | (b[i + 5] << 8) }); }
  if (b[i++] !== 2) return null; for (let q = 0; q < 2; q++, i += 5) d.set([b[i] >> 7, b[i] & 127, b[i + 1]], AT.lfo + 3 * q);
  if (b[i++] !== 2) return null; for (let q = 0; q < 2; q++, i += 23) d.set([b[i] >> 7, b[i + 1], b[i + 2], b[i + 3], b[i + 4], b[i + 6]], AT.dyn + 6 * q);
  return i + 1 <= b.length ? d : null;
}
export { listOf, maxOf, minOf };
