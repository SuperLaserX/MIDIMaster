// The patch, quick settings and system settings of the Boss GT-3 family of floor units, built from a description of one model
// (boss-gt3-params.js). These units share their operating system's design: a patch is a row of SysEx blocks, one byte a value and
// two 7-bit bytes, high first, for a wide one; every setting can be changed live by its place; a pedal or assign can move any of
// them, numbered in the order of the patch. A place is written 0xbbnn: block bb, byte nn.

import { dt1, intToAddr } from '../../core/midi/roland.js';
import { readParam, writeParam, clampParam } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';

export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
export const TOP = 2 ** 21, UNIT = 2 ** 14; // steps of the first and the second address byte

// ------------------------------------------------------------------ values and their texts
export const list = (...t) => t.map((x, i) => [i, x]);
export const ONOFF = list('Off', 'On');
export const number = (t) => { const m = /[-+]?\d+(\.\d+)?/.exec(String(t).replace(/\s+/g, '')); return m ? Number(m[0]) : NaN; };
/** A number with a unit: shown = stored * step + add. */
export const num = (min, max, { step = 1, add = 0, unit = '', plus = false, digits = 0 } = {}) => ({
  min, max,
  format: (v) => { const n = v * step + add; return `${plus && n > 0 ? '+' : ''}${n.toFixed(digits)}${unit}`; },
  parse: (t) => { const n = number(t); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round((n - add) / step))) : undefined; },
});
export const level = num(0, 100), level120 = num(0, 120), tone = num(0, 100, { add: -50, plus: true }), gain = num(0, 40, { add: -20, unit: 'dB', plus: true });
/** Lengths of the master tempo, longest first; T is a triplet, a dot half as long again. */
const NOTES_LONG = ['1/1', '1/2.', '1/1T', '1/2', '1/4.', '1/2T', '1/4', '1/8.', '1/4T', '1/8', '1/16.', '1/8T', '1/16'];
/** Each of them in quarter notes. */
export const BEATS = { '1/1': 4, '1/2.': 3, '1/1T': 8 / 3, '1/2': 2, '1/4.': 1.5, '1/2T': 4 / 3, '1/4': 1, '1/8.': 3 / 4, '1/4T': 2 / 3, '1/8': 1 / 2, '1/16.': 3 / 8, '1/8T': 1 / 3, '1/16': 1 / 4 };
/** A number, and above it note lengths of the master tempo. */
const orNote = (plain, notes, more = {}) => ({
  min: 0, max: plain.max + notes.length, note: (v) => notes[v - plain.max - 1] ?? null, plainMax: plain.max,
  format: (v) => (v > plain.max ? `BPM ${notes[v - plain.max - 1]}` : plain.format(v)),
  parse: (t) => { const m = /1\s*\/\s*\d+\s*[.T]?/i.exec(String(t)); if (!m) return plain.parse(t); const i = notes.indexOf(m[0].replace(/\s+/g, '').toUpperCase()); return i < 0 ? undefined : plain.max + 1 + i; }, ...more,
});
export const RATE = orNote(level, NOTES_LONG);
export const ms = (n) => num(0, n, { unit: 'ms' }), WIDE = { wide: true };
/** A time in ms, with the shortest `n` note lengths above it. */
export const msOrNote = (max, n) => orNote(ms(max), NOTES_LONG.toReversed().slice(0, n), WIDE);
export const LONG_TIME = orNote(num(0, 90, { step: 20, unit: 'ms' }), NOTES_LONG.toReversed()); // 0-1800 ms in steps of 20
export const BPM = { ...num(0, 210, { add: 40 }), ...WIDE };
export const HALF_MS = num(0, 80, { step: 0.5, unit: 'ms', digits: 1 }), SECONDS = num(0, 99, { step: 0.1, add: 0.1, unit: 's', digits: 1 });
export const LOW_CUT = list('55.0Hz', '110Hz', '165Hz', '200Hz', '280Hz', '340Hz', '400Hz', '500Hz', '630Hz', '800Hz');
export const HIGH_CUT = list('700Hz', '1.00kHz', '1.40kHz', '2.00kHz', '3.00kHz', '4.00kHz', '6.00kHz', '8.00kHz', '11.0kHz', 'Flat');
export const FREQ = list('100Hz', '125Hz', '160Hz', '200Hz', '250Hz', '315Hz', '400Hz', '500Hz', '630Hz', '800Hz', '1.00kHz', '1.25kHz', '1.60kHz', '2.00kHz', '2.50kHz', '3.15kHz', '4.00kHz', '5.00kHz', '6.30kHz', '8.00kHz', '10.0kHz');
export const Q = list('0.5', '1', '2', '4', '8', '16');
export const PITCH = num(0, 48, { add: -24, plus: true }), FINE = num(0, 100, { add: -50, plus: true });
const STEPS = ['2nd', '3rd', '4th', '5th', '6th', '7th'], HIGH = range(6, 9).map((n) => `${n}th`);
export const HARMONY = list('-2oct', ...HIGH.toReversed().map((s) => `-${s}`), '-1oct', ...STEPS.toReversed().map((s) => `-${s}`), 'Tonic', ...STEPS.map((s) => `+${s}`), '+1oct', ...HIGH.map((s) => `+${s}`), '+2oct', ...range(29, 1).map((n) => `Scale${n}`));
export const NOTES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const KEYS = list('C (Am)', 'D♭ (B♭m)', 'D (Bm)', 'E♭ (Cm)', 'E (C#m)', 'F (Dm)', 'F# (E♭m)', 'G (Em)', 'A♭ (Fm)', 'A (F#m)', 'B♭ (Gm)', 'B (G#m)');
const signed = (n) => (n > 0 ? `+${n}` : String(n));
/** The note `v - 24` semitones from note n, as the scales and phrases hold it. */
export const noteAt = (n, v) => `${NOTES[(((n + v - 24) % 12) + 12) % 12]} (${signed(v - 24)})`;
export const CC = (from) => [...range(31, 1), ...range(96 - from, from)].map((n) => `MIDI CC#${n}`);
export const EQ_ROWS = (x, more = {}) => [['Low EQ', gain], ['Lo-Mid f', FREQ], ['Lo-Mid Q', Q], ['Lo-Mid EQ', gain], ['Hi-Mid f', FREQ], ['Hi-Mid Q', Q], ['Hi-Mid EQ', gain], ['High EQ', gain], ['Level', gain]].map(([label, v], i) => [x + i, label, v, more]);
export const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const values = (v) => (Array.isArray(v) ? { options: v, control: v === ONOFF ? 'switch' : 'list' } : v);

// ------------------------------------------------------------------ the patch
/**
 * spec: { model, live (top address byte), sizes: [bytes of each block], sections, effects, levels, chain, order, name, chars,
 *   targetsMore, controls, sources, triggers, start }
 * An effect: { key, name, label, section, on: place | null, kindAt, kinds: [[TAG, name]], tag, rows }; its number in the chain is
 * its index. A row: [place, label, values, { tag, when: (g) => ..., group, help }]; g(key) is another setting's value. The key of a
 * setting is its tag and label ('hr_hr1_pitch'). A row with the tag of a kind shows with that kind only.
 */
export function gtPatch(spec) {
  const { sizes, effects, start } = spec;
  const BLOCKS = sizes.map((size, index) => ({ index, size, offset: sizes.slice(0, index).reduce((a, b) => a + b, 0) })), SIZE = sizes.reduce((a, b) => a + b, 0);
  const at = (x) => BLOCKS[x >> 8].offset + (x & 255);
  const placeOf = (o) => { const b = BLOCKS.findLast((x) => x.offset <= o); return b.index * 128 + o - b.offset; };
  /** One change, heard at once. */
  const change = (ctx, d, offset, size = 1) => dt1(spec.model, ctx?.deviceId ?? 0, intToAddr(spec.live * TOP + placeOf(offset)), Array.from(d.slice(offset, offset + size)));
  const CONTROL = spec.name + 1; // the blocks from here on are the pedals and assigns
  const blockMessage = (ctx, d, b) => change(ctx, d, b.offset, b.size);
  /** The effects, block by block. A message that holds a target makes the unit put back what the setting of the target before had when
   *  it became one, so they follow every such message. */
  const effectMessages = (ctx, d) => BLOCKS.filter((b) => b.index < CONTROL).map((b) => blockMessage(ctx, d, b));
  const controlMessages = (ctx, d) => BLOCKS.filter((b) => b.index >= CONTROL).map((b) => blockMessage(ctx, d, b));
  const PARAMS = [], byKey = new Map(), add = (p) => { if (byKey.has(p.key)) throw new Error(`Two settings named ${p.key}`); PARAMS.push(p); byKey.set(p.key, p); return p; };
  const getter = (d) => (key) => readParam(d, byKey.get(key));
  const word = (o) => ({ size: 2, get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } });
  function row(e, [x, label, v, extra = {}]) {
    const { when, tag = e.tag, key = `${tag.toLowerCase()}_${slug(label)}`, ...more } = extra, o = at(x), wide = v.wide, kind = e.kinds?.findIndex(([t]) => t === tag) ?? -1, kindKey = `${e.key}_kind`;
    const p = { key, label, tag, section: e.section, group: e.label, offset: o, ...(wide ? word(o) : {}), ...values(v), ...more };
    const inner = p.dynamic, shown = kind >= 0 || when ? (d) => (kind < 0 || readParam(d, byKey.get(kindKey)) === kind) && (!when || when(getter(d))) : null;
    if (shown) p.dynamic = (d, ctx) => (shown(d) ? inner?.(d, ctx) ?? {} : { hidden: true });
    p.send ??= (_v, ctx, d) => change(ctx, d, o, wide ? 2 : 1);
    return add(p);
  }

  // the chain
  const CHAIN = at(spec.chain * 256), PLACES = sizes[spec.chain], order = spec.order;
  /** The chain with every effect once; an unusable one becomes the factory's order. */
  const chainOf = (d) => { const c = Array.from(d.slice(CHAIN, CHAIN + PLACES)); return new Set(c).size === PLACES && c.every((x) => x < PLACES) ? c : [...order]; };
  range(PLACES).forEach((i) => add({
    key: `chain${i + 1}`, label: String(i + 1), section: 'patch', group: 'Effect Chain', offset: CHAIN + i, options: effects.map((e, n) => [n, `${e.name}: ${e.label}`]), control: 'list', relayout: true, generator: false,
    help: 'The effect at this place, from the input. The one that was here takes the other\'s place',
    get: (d) => chainOf(d)[i], set: (d, v) => { const c = chainOf(d), was = c[i], j = c.indexOf(v); if (j >= 0) { c[j] = was; c[i] = v; } d.set(c, CHAIN); },
    send: (_v, ctx, d) => change(ctx, d, CHAIN, PLACES), // whole: the unit goes back to its own order when it meets one effect twice
  }));
  for (const r of spec.levels) row({ key: 'mst', tag: 'MST', label: 'Levels', section: 'patch' }, r);
  effects.forEach((e) => {
    if (e.on != null) add({ key: `${e.key}_on`, label: 'Effect', tag: e.tag, targetTag: e.name, section: e.section, group: e.label, offset: at(e.on), options: ONOFF, control: 'switch', relayout: true, send: (_v, ctx, d) => change(ctx, d, at(e.on)) });
    if (e.kinds) add({ key: `${e.key}_kind`, label: 'FX Select', tag: e.tag, targetTag: e.name, section: e.section, group: e.label, offset: at(e.kindAt), options: list(...e.kinds.map(([t, n]) => `${t}: ${n}`)), control: 'list', relayout: true, send: (_v, ctx, d) => change(ctx, d, at(e.kindAt)) });
    for (const r of e.rows) row(e, r);
  });
  const isOn = (d, e) => e.on == null || d[at(e.on)] === 1;
  const kindOf = (d, e) => (e.kinds ? e.kinds[Math.min(e.kinds.length - 1, d[at(e.kindAt)])] : null);

  // what a pedal or assign can change, by the unit's own numbers: every setting in the order of the patch, then the unit's own functions
  const TARGETS = PARAMS.filter((p) => p.tag && !p.noTarget).sort((a, b) => a.offset - b.offset).map((p) => [`${p.targetTag ?? p.tag}: ${/_on$/.test(p.key) ? 'On/Off' : p.targetLabel ?? p.label}`, p.key]);
  TARGETS.push(...spec.targetsMore.map((t) => [t, null]));
  /** The values of a target: range and texts of the setting it changes. */
  const targetValues = (t) => { const p = byKey.get(TARGETS[t]?.[1]); if (!p) return { min: 0, max: 1, options: ONOFF }; return p.options ? { min: 0, max: p.options.length - 1, options: p.options, format: undefined, parse: undefined } : { min: p.min, max: p.max, format: p.format, parse: p.parse, options: undefined }; };
  const effectOf = (t) => (TARGETS[t][0].includes(':') ? TARGETS[t][0].split(':')[0] : 'Unit'), GROUPS = [...new Set(TARGETS.map((_, t) => effectOf(t)))], members = GROUPS.map((g) => TARGETS.map((_, t) => t).filter((t) => effectOf(t) === g));
  const last = TARGETS.length - 1, MODE = list('Normal', 'Toggle');
  /** One pedal or assign: place of its switch, and of its target (target, Min, Max: two bytes each, then its own rows). */
  const CONTROLS = spec.controls.map(({ key, group, on, target, type }) => {
    const o = at(target), base = { section: 'control', group, generator: false }, T = word(o), targetOf = (d) => Math.min(last, T.get(d));
    const go = (_v, ctx, d) => [change(ctx, d, o, 6), ...effectMessages(ctx, d)], ends2 = (_v, ctx, d) => change(ctx, d, o + 2, 4); // a new target alone would reset Min and Max
    const setTarget = (d, t) => { if (targetOf(d) === t) return; T.set(d, t); const v = targetValues(t); word(o + 2).set(d, v.min); word(o + 4).set(d, v.max); };
    const ends = (d) => { const v = targetValues(targetOf(d)); return { ...v, control: v.options ? 'list' : undefined }; }, group1 = (d) => GROUPS.indexOf(effectOf(targetOf(d)));
    add({ ...base, key: `${key}_on`, label: 'On', offset: at(on), options: ONOFF, control: 'switch', relayout: true, send: (_v, ctx, d) => change(ctx, d, at(on)) });
    add({ ...base, key: `${key}_group`, label: 'Changes', offset: o, options: GROUPS.map((g, i) => [i, g]), control: 'list', relayout: true, get: group1, set: (d, g) => { if (group1(d) !== g) setTarget(d, members[g][0]); }, send: go });
    add({ ...base, key: `${key}_target`, label: 'Target', offset: o, size: 2, options: TARGETS.map((t, i) => [i, t[0]]), control: 'list', relayout: true, get: targetOf, set: setTarget, dynamic: (d) => ({ options: members[group1(d)].map((t) => [t, TARGETS[t][0].replace(/^.*?: /, '')]) }), send: go });
    add({ ...base, key: `${key}_min`, label: 'Min', offset: o + 2, ...word(o + 2), min: 0, max: 1800, help: 'The value when the control is at its lowest or off', dynamic: ends, send: ends2 });
    add({ ...base, key: `${key}_max`, label: 'Max', offset: o + 4, ...word(o + 4), min: 0, max: 1800, help: 'The value when the control is at its highest or on. Below Min: it works the other way round', dynamic: ends, send: ends2 });
    const more = (n, k, label, v, extra = {}) => add({ ...base, key: `${key}_${k}`, label, offset: o + n, ...values(v), send: (_v, ctx, d) => change(ctx, d, o + n), ...extra }), help = 'Normal: on while the pedal is pressed. Toggle: each press changes over';
    if (type === 'mode') more(6, 'mode', 'Mode', MODE, { help });
    if (type === 'assign') {
      const when = (n) => ({ dynamic: (d) => (d[o + 6] === n ? {} : { hidden: true }) }), internal = when(spec.internal), wave = when(spec.internal + 1);
      // the unit keeps Lo below Hi: both ends go together
      const travel = (n, other, limit) => ({ get: (d) => d[o + n], set: (d, v) => { d[o + n] = v; d[o + other] = limit(d[o + other], v); }, relayout: true, help: 'The part of the control\'s travel that is used', send: (_v, ctx, d) => change(ctx, d, o + 8, 2) });
      more(6, 'source', 'Source', spec.sources, { relayout: true, help: 'Internal PEDAL moves once from Min to Max when it is triggered, Wave PEDAL moves to and fro all the time' }); more(7, 'mode', 'Mode', MODE, { help });
      more(8, 'lo', 'Act.Range Lo', num(0, 126), travel(8, 9, (hi, v) => Math.max(hi, v + 1))); more(9, 'hi', 'Act.Range Hi', num(1, 127), travel(9, 8, (lo, v) => Math.min(lo, v - 1)));
      more(10, 'trig', 'Trig', spec.triggers, { ...internal, help: 'What starts the internal pedal' }); more(11, 'time', 'Time', level, internal); more(12, 'curve', 'Curve', list('Linear', 'Slow Rise', 'Fast Rise'), internal); more(13, 'rate', 'Rate', level, wave); more(14, 'wave', 'Waveform', list('SAW', 'TRI', 'SIN'), wave);
    }
    return { key, on: at(on), at: o, assign: type === 'assign' };
  });

  const NAME = at(spec.name * 256), CHARS = sizes[spec.name], START = start, special = /^chain|_(group|target|min|max|lo|hi)$/;
  /** All effects off, plain settings (made here, not a factory sound). */
  function blank() {
    const d = new Uint8Array(SIZE); d.set(order, CHAIN); d.fill(32, NAME, NAME + CHARS); d.set(Array.from('INIT', (c) => c.charCodeAt(0)), NAME);
    for (const p of PARAMS) { if (p.section === 'control' || p.options) continue; if (p.format === gain.format) writeParam(d, p, 20); else if (p.format === tone.format || p.format === FINE.format) writeParam(d, p, 50); else if (/^HR\d (Pitch)$/.test(p.label)) writeParam(d, p, 24); else if (/Level$/.test(p.label) || p.key === 'fv_level') writeParam(d, p, 100); }
    for (const [k, v] of Object.entries(START)) writeParam(d, byKey.get(k), v);
    const foot = TARGETS.findIndex(([, k]) => k === 'fv_level'), tune = TARGETS.findIndex(([t]) => /^TUNER/.test(t));
    for (const c of CONTROLS) { const ctl = c.key === 'ctl', t = ctl ? tune : foot; word(c.at).set(d, t); word(c.at + 4).set(d, ctl ? 1 : 100); if (c.assign) d[c.at + 9] = 127; else d[c.on] = 1; if (ctl) d[c.at + 6] = 1; }
    return d;
  }
  /** Every value inside its range, every effect once in the chain. */
  function fit(src) {
    const d = Uint8Array.from({ length: SIZE }, (_, i) => src[i] ?? 0); d.set(chainOf(d), CHAIN);
    for (let i = NAME; i < NAME + CHARS; i++) if (d[i] < 0x20 || d[i] > 0x7f) d[i] = 32;
    for (const c of CONTROLS) { const T = word(c.at); if (T.get(d) > last) T.set(d, last); const { max } = targetValues(T.get(d)); for (const n of [2, 4]) if (word(c.at + n).get(d) > max) word(c.at + n).set(d, max); if (c.assign) { const o = c.at; d[o + 9] = Math.max(1, Math.min(127, d[o + 9])); d[o + 8] = Math.min(d[o + 8], d[o + 9] - 1); } }
    for (const p of PARAMS) { if (special.test(p.key)) continue; const v = readParam(d, p), w = clampParam({ ...p, dynamic: undefined }, v); if (w !== v) writeParam(d, p, w); }
    return d;
  }
  return { spec, MODEL: spec.model, BLOCKS, SIZE, at, change, effectMessages, controlMessages, PARAMS, byKey, SECTIONS: spec.sections, EFFECTS: effects, CHAIN, PLACES, chainOf, isOn, kindOf, TARGETS, targetValues, CONTROLS, NAME, CHARS, blank, fit };
}

// ------------------------------------------------------------------ quick settings
/**
 * Settings of one effect, pedal or assign that the unit keeps apart from the patches. kinds: [label, first place, bytes, presets,
 * places its kinds start at (or none)], numbered as the unit numbers them. Here one is [kind, its bytes as a patch has them, name];
 * in a message each byte is two halves, and a wide value is a plain 16-bit number.
 */
export function gtQuick(P, { kinds, chars }) {
  const { at, blank, fit, PARAMS } = P, most = Math.max(...kinds.map((k) => k[2])), NAME = 1 + most, SIZE = NAME + chars;
  const QUICK = kinds.map(([label, first, size, presets, starts = null], kind) => ({ kind, label, first: at(first), size, presets, starts: starts?.map(([x]) => at(x)) ?? null, lengths: starts?.map(([, n]) => n) ?? null }));
  const wide = new Set(PARAMS.filter((p) => p.size === 2 && !/_(group|min|max)$/.test(p.key)).map((p) => p.offset)); for (const c of P.CONTROLS) { wide.add(c.at); wide.add(c.at + 2); wide.add(c.at + 4); }
  /** Where in a patch byte i of a setting sits; -1: nowhere. */
  const spot = (q, i, branch) => (!i || !q.starts ? q.first + i : i - 1 < q.lengths[branch] ? q.starts[branch] + i - 1 : -1);
  const branchOf = (q, first) => (q.starts ? Math.min(q.starts.length - 1, first) : 0), kindOf = (x) => QUICK[Math.min(QUICK.length - 1, x[0])];
  const lay = (x, d) => { const q = kindOf(x), b = branchOf(q, x[1]); for (let i = 0; i < q.size; i++) { const o = spot(q, i, b); if (o >= 0) d[o] = x[1 + i]; } return d; };
  const take = (d, kind, x = init(kind)) => { const q = QUICK[kind], b = branchOf(q, d[q.first]); x[0] = kind; for (let i = 0; i < most; i++) { const o = i < q.size ? spot(q, i, b) : -1; x[1 + i] = o >= 0 ? d[o] : 0; } return x; };
  function init(kind = 0) { const x = new Uint8Array(SIZE); x.fill(32, NAME); x.set(Array.from('INIT', (c) => c.charCodeAt(0)), NAME); return take(blank(), kind, x); }
  const cleaned = (src) => { const x = Uint8Array.from({ length: SIZE }, (_, i) => src[i] ?? 0); x[0] = Math.min(QUICK.length - 1, x[0]); take(fit(lay(x, blank())), x[0], x); for (let i = NAME; i < SIZE; i++) if (x[i] < 0x20 || x[i] > 0x7f) x[i] = 32; return x; };
  const recode = (q, bytes, from, to) => { const out = [...bytes], b = branchOf(q, bytes[0]); for (let i = 0; i + 1 < q.size; i++) if (wide.has(spot(q, i, b))) { const v = bytes[i] * from + bytes[i + 1]; out[i] = Math.floor(v / to) & 255; out[i + 1] = v % to; i++; } return out; };
  const encode = (x) => { const q = kindOf(x); return recode(q, Array.from(x.slice(1, 1 + q.size)), 128, 256).flatMap((v) => [v >> 4, v & 15]); };
  const decode = (kind, halves) => recode(QUICK[kind], range(QUICK[kind].size).map((i) => (halves[2 * i] & 15) * 16 + (halves[2 * i + 1] & 15)), 256, 128);
  const inQuick = (q, p) => !/^chain/.test(p.key) && (q.starts ? p.offset === q.first || q.starts.some((o, i) => p.offset >= o && p.offset < o + q.lengths[i]) : p.offset >= q.first && p.offset < q.first + q.size);
  const QUICK_PARAMS = [
    { key: 'q_kind', label: 'Setting of', section: 'all', group: 'Quick setting', offset: 0, options: QUICK.map((q) => [q.kind, q.label]), control: 'list', relayout: true, generator: false, get: (x) => x[0], set: (x, v) => { if (x[0] === v) return; const name = x.slice(NAME); x.set(init(v)); x.set(name, NAME); } },
    ...QUICK.flatMap((q) => PARAMS.filter((p) => inQuick(q, p)).map((p) => {
      const whole = (x) => lay(x, blank()), { send, ...rest } = p;
      return {
        ...rest, key: `q_${p.key}`, section: 'all', group: p.group.startsWith('Harmonist') ? p.group : q.label, offset: 1, generator: false, relayout: !!(p.relayout || p.offset === q.first),
        get: (x) => readParam(x[0] === q.kind ? whole(x) : blank(), p), set: (x, v) => { if (x[0] !== q.kind) return; const d = whole(x); writeParam(d, p, v); take(d, q.kind, x); },
        dynamic: (x, ctx) => (x[0] === q.kind ? p.dynamic?.(whole(x), ctx) ?? {} : { hidden: true }),
      };
    })),
  ];
  return { QUICK, QUICK_SIZE: SIZE, QUICK_NAME: NAME, QUICK_PARAMS, layQuick: lay, takeQuick: take, initQuick: init, fitQuick: cleaned, encodeQuick: encode, decodeQuick: decode };
}

// ------------------------------------------------------------------ system settings
/**
 * parts: [[four address bytes, bytes, what]]: one after the other in the object. what: 'set' (rows of the spec), 'manual', 'map'
 * (program map, banks of 128 words) or 'scales' (29 scales of 12 notes). rows: [key, label, group, place 0xppnn, values, extra].
 */
export function gtSystem(P, { parts, rows, start, manual, patches }) {
  const PARTS = parts.map(([a, size, what], i) => ({ addr: a[0] * TOP + a[1] * UNIT + a[2] * 128 + a[3], size, what, offset: parts.slice(0, i).reduce((n, x) => n + x[1], 0) })), SYSTEM_SIZE = parts.reduce((n, x) => n + x[1], 0);
  const at = (x) => PARTS[x >> 8].offset + (x & 255), part = (what) => PARTS.find((p) => p.what === what), M = part('map'), S = part('scales'), H = part('manual'), scales = S ? S.size / 12 : 0, banks = M ? M.size / 256 : 0, total = patches.values.length;
  const SYSTEM_PARAMS = rows.map(([key, label, group, x, v, extra = {}]) => ({ key, label, group, section: 'set', offset: at(x), ...values(v), ...extra }));
  const functions = [...P.EFFECTS.slice(0, manual.length - 1).map((e) => `${e.name}: ${e.label}`), 'TU: Tuner'];
  if (H) range(H.size).forEach((i) => SYSTEM_PARAMS.push({ key: `manual${i + 1}`, label: i < 4 ? `Number pedal ${i + 1}` : i === 4 ? 'BANK down' : 'BANK up', group: 'Manual mode', section: 'set', offset: H.offset + i, options: list(...functions), control: 'list' }));
  if (S) range(scales).forEach((s) => NOTES.forEach((t, n) => SYSTEM_PARAMS.push({ key: `scale${s + 1}_${n}`, label: t, group: `Scale${s + 1}`, section: `scale${Math.floor(s / 10)}`, offset: S.offset + 12 * s + n, options: range(49).map((v) => [v, noteAt(n, v)]), control: 'list', generator: false })));
  if (M) range(banks).forEach((b) => range(128).forEach((i) => { const o = M.offset + 256 * b + 2 * i; SYSTEM_PARAMS.push({ key: `map${b}_${i}`, label: `Program change ${i + 1}`, group: `Program changes ${i - (i % 16) + 1}-${i - (i % 16) + 16}`, section: `map${b}`, offset: o, size: 2, min: 0, max: total - 1, get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; }, ...programList(patches), control: 'list' }); }));
  const SYSTEM_SECTIONS = [{ key: 'set', label: 'Settings' }, ...range(Math.ceil(scales / 10)).map((i) => ({ key: `scale${i}`, label: `Scales ${10 * i + 1}-${Math.min(scales, 10 * i + 10)}` })), ...range(banks).map((i) => ({ key: `map${i}`, label: `Program map, bank ${i}` }))];
  const DIATONIC = [0, 2, 4, 5, 7, 9, 11], shift = (note, steps) => { const i = DIATONIC.findLastIndex((x) => x <= note), k = i + steps; return DIATONIC[((k % 7) + 7) % 7] + 12 * Math.floor(k / 7) - DIATONIC[i]; };
  /** Plain settings, the map one to one, and scales that go up in steps of C major (made here). */
  function initSystem() {
    const d = new Uint8Array(SYSTEM_SIZE); for (const p of SYSTEM_PARAMS) if (p.key in start) writeParam(d, p, start[p.key]);
    if (H) d.set(manual.slice(0, H.size), H.offset);
    range(banks).forEach((b) => range(128).forEach((i) => { const v = Math.min(total - 1, 100 * b + i); d.set([v >> 7, v & 127], M.offset + 256 * b + 2 * i); }));
    range(scales).forEach((s) => range(12).forEach((n) => { d[S.offset + 12 * s + n] = Math.max(0, Math.min(48, 24 + shift(n, s - 14))); }));
    return d;
  }
  const fitSystem = (src) => { const d = Uint8Array.from({ length: SYSTEM_SIZE }, (_, i) => src[i] ?? 0); for (const p of SYSTEM_PARAMS) { const v = readParam(d, p), w = p.options ? Math.max(p.options[0][0], Math.min(v, p.options.at(-1)[0])) : Math.max(p.min, Math.min(p.max, v)); if (w !== v) writeParam(d, p, w); } return d; };
  return { PARTS, SYSTEM_SIZE, SYSTEM_PARAMS, SYSTEM_SECTIONS, initSystem, fitSystem };
}

// ------------------------------------------------------------------ auto riff phrases
/** The user phrases of the auto riff: for each note played, up to 16 notes; 49 is a pause, 50 the end. */
export const PHRASE_SIZE = 192, REST = 49, END = 50;
export const PHRASE_PARAMS = NOTES.flatMap((t, n) => range(16).map((s) => ({ key: `n${n}_${s + 1}`, label: `Step ${s + 1}`, group: `Playing ${t}`, section: n < 6 ? 'low' : 'high', offset: 16 * n + s, options: [...range(49).map((v) => [v, noteAt(n, v)]), [REST, 'Pause'], [END, 'End']], control: 'list' })));
export const PHRASE_SECTIONS = [{ key: 'low', label: 'Playing C to F' }, { key: 'high', label: 'Playing G♭ to B' }];
export function initPhrase() { const d = new Uint8Array(PHRASE_SIZE).fill(24); for (let n = 0; n < 12; n++) d[16 * n + 4] = END; return d; }
export const fitPhrase = (src) => Uint8Array.from({ length: PHRASE_SIZE }, (_, i) => Math.min(END, src[i] ?? 24));
