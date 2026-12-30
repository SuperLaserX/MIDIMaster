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
/** 0 to n times 20 ms, then the note lengths. */
export const stepsOrNote = (n) => orNote(num(0, n, { step: 20, unit: 'ms' }), NOTES_LONG.toReversed());
export const LONG_TIME = stepsOrNote(90); // 0-1800 ms
export const BPM = { ...num(0, 210, { add: 40 }), ...WIDE };
export const HALF_MS = num(0, 80, { step: 0.5, unit: 'ms', digits: 1 }), SECONDS = num(0, 99, { step: 0.1, add: 0.1, unit: 's', digits: 1 });
export const LOW_CUT = list('55.0Hz', '110Hz', '165Hz', '200Hz', '280Hz', '340Hz', '400Hz', '500Hz', '630Hz', '800Hz');
export const HIGH_CUT = list('700Hz', '1.00kHz', '1.40kHz', '2.00kHz', '3.00kHz', '4.00kHz', '6.00kHz', '8.00kHz', '11.0kHz', 'Flat');
export const FREQ = list('100Hz', '125Hz', '160Hz', '200Hz', '250Hz', '315Hz', '400Hz', '500Hz', '630Hz', '800Hz', '1.00kHz', '1.25kHz', '1.60kHz', '2.00kHz', '2.50kHz', '3.15kHz', '4.00kHz', '5.00kHz', '6.30kHz', '8.00kHz', '10.0kHz');
export const Q = list('0.5', '1', '2', '4', '8', '16');
/** Attack of the guitar synth: Decay, then 0 to 100. */
export const ATTACK = { min: 0, max: 101, format: (v) => (v ? String(v - 1) : 'Decay'), parse: (t) => (/decay/i.test(t) ? 0 : Number.isFinite(number(t)) ? Math.max(1, Math.min(101, Math.round(number(t)) + 1)) : undefined) };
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
 * spec: { model, live (top address byte), sizes: [bytes of each block, or [its number in the addresses, bytes]], sections, effects, levels, chain, order, name, chars,
 *   targetsMore, controls, sources, triggers, start; more: rows that belong to no effect, as [{ key, tag, label, section }, row],
 *   recall: places where the unit takes the number of a quick setting to recall; they read 0 and are kept so,
 *   single: the live address takes one setting a message (else whole blocks), press: what a pedal switch does at first (default the tuner),
 *   limiters: types of a compressor with a Type that limit (default [1]) }
 * An effect: { key, name, label, section, on: place | null, kindAt, kinds: [[TAG, name]], texts: { TAG: the unit's own short name },
 *   share: { TAG: [kinds that work with its settings, its own first] }, tag, rows }; its number in the chain is
 * its index; prefixed: its kinds are those of another effect too, so its key goes before theirs. A row: [place, label, values, { tag, when: (g) => ..., group, help }]; g(key) is another setting's value. The key of a
 * setting is its tag and label ('hr_hr1_pitch'). A row with the tag of a kind shows with that kind only.
 */
export function gtPatch(spec) {
  const { sizes, effects, start } = spec;
  const bytes = sizes.map((x) => (Array.isArray(x) ? x[1] : x)), BLOCKS = sizes.map((x, i) => ({ index: Array.isArray(x) ? x[0] : i, size: bytes[i], offset: bytes.slice(0, i).reduce((a, b) => a + b, 0) })), SIZE = bytes.reduce((a, b) => a + b, 0);
  const block = (n) => BLOCKS.find((b) => b.index === n), at = (x) => block(x >> 8).offset + (x & 255);
  const placeOf = (o) => { const b = BLOCKS.findLast((x) => x.offset <= o); return b.index * 128 + o - b.offset; };
  /** One change, heard at once. */
  const change = (ctx, d, offset, size = 1) => dt1(spec.model, ctx?.deviceId ?? 0, intToAddr(spec.live * TOP + placeOf(offset)), Array.from(d.slice(offset, offset + size)));
  const CONTROL = spec.name + 1; // the blocks from here on are the pedals and assigns
  const units = () => (unitList ??= [...new Map([[CHAIN, PLACES], [NAME, CHARS], ...PARAMS.filter((p) => !/^chain|_group$/.test(p.key)).map((p) => [p.offset, p.size ?? 1])])].sort((a, b) => a[0] - b[0])); let unitList;
  /** What a stretch of the patch takes: one message, or one for each setting in it. */
  const changes = (ctx, d, offset, size) => (spec.single ? units().filter(([o]) => o >= offset && o < offset + size).map(([o, n]) => change(ctx, d, o, n)) : [change(ctx, d, offset, size)]);
  const several = (ctx, d, offset, size) => (spec.single ? changes : change)(ctx, d, offset, size);
  const blockMessage = (ctx, d, b) => changes(ctx, d, b.offset, b.size);
  /** The effects, block by block. A message that holds a target makes the unit put back what the setting of the target before had when
   *  it became one, so they follow every such message. */
  const effectMessages = (ctx, d) => BLOCKS.filter((b) => b.index < CONTROL).flatMap((b) => blockMessage(ctx, d, b));
  const controlMessages = (ctx, d) => BLOCKS.filter((b) => b.index >= CONTROL).flatMap((b) => blockMessage(ctx, d, b));
  const PARAMS = [], byKey = new Map(), add = (p) => { if (byKey.has(p.key)) throw new Error(`Two settings named ${p.key}`); PARAMS.push(p); byKey.set(p.key, p); return p; };
  const getter = (d) => (key) => readParam(d, byKey.get(key));
  const word = (o) => ({ size: 2, get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } });
  function row(e, [x, label, v, extra = {}]) {
    const { when, tag = e.tag, key = `${e.prefixed ? `${e.key}_` : ''}${tag.toLowerCase()}_${slug(label)}`, ...more } = extra, o = at(x), wide = v.wide, kind = e.kinds?.findIndex(([t]) => t === tag) ?? -1, kindKey = `${e.key}_kind`, shares = e.share?.[tag] ?? [kind];
    const p = { key, label, tag, ...(e.prefixed ? { targetTag: `${e.name} ${tag}` } : e.texts?.[tag] ? { targetTag: e.texts[tag] } : {}), section: e.section, group: e.label, offset: o, ...(wide ? word(o) : {}), ...values(v), ...more };
    const inner = p.dynamic, shown = kind >= 0 || when ? (d) => (kind < 0 || shares.includes(readParam(d, byKey.get(kindKey)))) && (!when || when(getter(d))) : null;
    if (shown) p.dynamic = (d, ctx) => (shown(d) ? inner?.(d, ctx) ?? {} : { hidden: true });
    p.send ??= (_v, ctx, d) => change(ctx, d, o, wide ? 2 : 1);
    return add(p);
  }

  // the chain
  const CHAIN = at(spec.chain * 256), PLACES = block(spec.chain).size, order = spec.order;
  /** The chain with every effect once; an unusable one becomes the factory's order. */
  const chainOf = (d) => { const c = Array.from(d.slice(CHAIN, CHAIN + PLACES)); return new Set(c).size === PLACES && c.every((x) => x < PLACES) ? c : [...order]; };
  range(PLACES).forEach((i) => add({
    key: `chain${i + 1}`, label: String(i + 1), section: 'patch', group: 'Effect Chain', offset: CHAIN + i, options: effects.map((e, n) => [n, `${e.name}: ${e.label}`]), control: 'list', relayout: true, generator: false,
    help: 'The effect at this place, from the input. The one that was here takes the other\'s place',
    get: (d) => chainOf(d)[i], set: (d, v) => { const c = chainOf(d), was = c[i], j = c.indexOf(v); if (j >= 0) { c[j] = was; c[i] = v; } d.set(c, CHAIN); },
    send: (_v, ctx, d) => change(ctx, d, CHAIN, PLACES), // whole: the unit goes back to its own order when it meets one effect twice
  }));
  for (const r of spec.levels) row({ key: 'mst', tag: 'MST', label: 'Levels', section: 'patch' }, r);
  for (const [e, r] of spec.more ?? []) row(e, r);
  effects.forEach((e) => {
    if (e.on != null) add({ key: `${e.key}_on`, label: 'Effect', tag: e.tag, targetTag: e.name, section: e.section, group: e.label, offset: at(e.on), options: ONOFF, control: 'switch', relayout: true, send: (_v, ctx, d) => change(ctx, d, at(e.on)) });
    if (e.kinds) add({ key: `${e.key}_kind`, label: 'FX Select', tag: e.tag, targetTag: e.name, section: e.section, group: e.label, offset: at(e.kindAt), options: list(...e.kinds.map(([t, n]) => `${e.texts?.[t] ?? t}: ${n}`)), control: 'list', relayout: true, send: (_v, ctx, d) => change(ctx, d, at(e.kindAt)) });
    for (const r of e.rows) row(e, r);
  });
  const isOn = (d, e) => e.on == null || d[at(e.on)] === 1;
  const kindOf = (d, e) => (e.kinds ? e.kinds[Math.min(e.kinds.length - 1, d[at(e.kindAt)])] : null);

  // what a pedal or assign can change, by the unit's own numbers: every setting in the order of the patch (`after`: [place, n], where the
  // unit numbers it elsewhere), then the unit's own functions
  const rank = (p) => (p.after ? at(p.after[0]) + p.after[1] / 9 : p.offset);
  const TARGETS = PARAMS.filter((p) => p.tag && !p.noTarget).sort((a, b) => rank(a) - rank(b)).map((p) => [`${p.targetTag ?? p.tag}: ${/_on$/.test(p.key) ? 'On/Off' : p.targetLabel ?? p.label}`, p.key]);
  TARGETS.push(...spec.targetsMore.map((t) => [].concat(t)).map(([t, texts]) => [t, null, texts])); // [name, setting, texts of a function of the unit]
  /** The values of a target: range and texts of the setting it changes. */
  const targetValues = (t) => { const p = byKey.get(TARGETS[t]?.[1]); if (!p) return { min: 0, max: 1, options: TARGETS[t]?.[2] ?? ONOFF }; return p.options ? { min: 0, max: p.options.length - 1, options: p.options, format: undefined, parse: undefined } : { min: p.min, max: p.max, format: p.format, parse: p.parse, options: undefined }; };
  const effectOf = (t) => (TARGETS[t][0].includes(':') ? TARGETS[t][0].split(':')[0] : 'Unit'), GROUPS = [...new Set(TARGETS.map((_, t) => effectOf(t)))], members = GROUPS.map((g) => TARGETS.map((_, t) => t).filter((t) => effectOf(t) === g));
  const last = TARGETS.length - 1, most = TARGETS.reduce((n, _, t) => Math.max(n, targetValues(t).max), 1800), MODE = list('Normal', 'Toggle');
  /** One pedal or assign: place of its switch, and of its target (target, Min, Max: two bytes each, then its own rows). */
  const CONTROLS = spec.controls.map(({ key, group, on, target, type }) => {
    const o = at(target), base = { section: 'control', group, generator: false }, T = word(o), targetOf = (d) => Math.min(last, T.get(d));
    const go = (_v, ctx, d) => [...changes(ctx, d, o, 6), ...effectMessages(ctx, d)], ends2 = (_v, ctx, d) => several(ctx, d, o + 2, 4); // a new target alone would reset Min and Max
    const setTarget = (d, t) => { if (targetOf(d) === t) return; T.set(d, t); const v = targetValues(t); word(o + 2).set(d, v.min); word(o + 4).set(d, v.max); };
    const ends = (d) => { const v = targetValues(targetOf(d)); return { ...v, control: v.options ? 'list' : undefined }; }, group1 = (d) => GROUPS.indexOf(effectOf(targetOf(d)));
    add({ ...base, key: `${key}_on`, label: 'On', offset: at(on), options: ONOFF, control: 'switch', relayout: true, send: (_v, ctx, d) => change(ctx, d, at(on)) });
    add({ ...base, key: `${key}_group`, label: 'Changes', offset: o, options: GROUPS.map((g, i) => [i, g]), control: 'list', relayout: true, get: group1, set: (d, g) => { if (group1(d) !== g) setTarget(d, members[g][0]); }, send: go });
    add({ ...base, key: `${key}_target`, label: 'Target', offset: o, size: 2, options: TARGETS.map((t, i) => [i, t[0]]), control: 'list', relayout: true, get: targetOf, set: setTarget, dynamic: (d) => ({ options: members[group1(d)].map((t) => [t, TARGETS[t][0].replace(/^.*?: /, '')]) }), send: go });
    add({ ...base, key: `${key}_min`, label: 'Min', offset: o + 2, ...word(o + 2), min: 0, max: most, help: 'The value when the control is at its lowest or off', dynamic: ends, send: ends2 });
    add({ ...base, key: `${key}_max`, label: 'Max', offset: o + 4, ...word(o + 4), min: 0, max: most, help: 'The value when the control is at its highest or on. Below Min: it works the other way round', dynamic: ends, send: ends2 });
    const more = (n, k, label, v, extra = {}) => add({ ...base, key: `${key}_${k}`, label, offset: o + n, ...values(v), send: (_v, ctx, d) => change(ctx, d, o + n), ...extra }), help = 'Normal: on while the pedal is pressed. Toggle: each press changes over';
    if (type === 'mode') more(6, 'mode', 'Mode', MODE, { help });
    if (type === 'assign') {
      const when = (n) => ({ dynamic: (d) => (d[o + 6] === n ? {} : { hidden: true }) }), internal = when(spec.internal), wave = when(spec.internal + 1);
      // the unit keeps Lo below Hi: both ends go together
      const travel = (n, other, limit) => ({ get: (d) => d[o + n], set: (d, v) => { d[o + n] = v; d[o + other] = limit(d[o + other], v); }, relayout: true, help: 'The part of the control\'s travel that is used', send: (_v, ctx, d) => several(ctx, d, o + 8, 2) });
      more(6, 'source', 'Source', spec.sources, spec.triggers ? { relayout: true, help: 'Internal PEDAL moves once from Min to Max when it is triggered, Wave PEDAL moves to and fro all the time' } : { help: 'The pedal or MIDI controller that moves it' }); more(7, 'mode', 'Mode', MODE, { help });
      more(8, 'lo', 'Act.Range Lo', num(0, 126), travel(8, 9, (hi, v) => Math.max(hi, v + 1))); more(9, 'hi', 'Act.Range Hi', num(1, 127), travel(9, 8, (lo, v) => Math.min(lo, v - 1)));
      if (spec.triggers) { more(10, 'trig', 'Trig', spec.triggers, { ...internal, help: 'What starts the internal pedal' }); more(11, 'time', 'Time', level, internal); more(12, 'curve', 'Curve', list('Linear', 'Slow Rise', 'Fast Rise'), internal); more(13, 'rate', 'Rate', level, wave); more(14, 'wave', 'Waveform', list('SAW', 'TRI', 'SIN'), wave); }
    }
    return { key, on: at(on), at: o, assign: type === 'assign', press: type === 'mode' };
  });

  const NAME = at(spec.name * 256), CHARS = block(spec.name).size, START = start, special = /^chain|_(group|target|min|max|lo|hi)$/, RECALL = (spec.recall ?? []).map(at);
  /** All effects off, plain settings (made here, not a factory sound). */
  function blank() {
    const d = new Uint8Array(SIZE); d.set(order, CHAIN); d.fill(32, NAME, NAME + CHARS); d.set(Array.from('INIT', (c) => c.charCodeAt(0)), NAME);
    for (const p of PARAMS) { if (p.section === 'control' || p.options) continue; if (p.format === gain.format) writeParam(d, p, 20); else if (p.format === tone.format || p.format === FINE.format) writeParam(d, p, 50); else if (/^HR\d (Pitch)$/.test(p.label)) writeParam(d, p, 24); else if (/Level$/.test(p.label) || p.key === 'fv_level') writeParam(d, p, 100); }
    for (const [k, v] of Object.entries(START)) writeParam(d, byKey.get(k), v);
    const foot = TARGETS.findIndex(([, k]) => k === 'fv_level'), tune = TARGETS.findIndex(([t]) => (spec.press ?? /^TUNER/).test(t));
    for (const c of CONTROLS) { const ctl = c.press, t = ctl ? tune : foot; word(c.at).set(d, t); word(c.at + 4).set(d, ctl ? 1 : 100); if (c.assign) d[c.at + 9] = 127; else d[c.on] = 1; if (ctl) d[c.at + 6] = 1; }
    return d;
  }
  /** Every value inside its range, every effect once in the chain. */
  function fit(src) {
    const d = Uint8Array.from({ length: SIZE }, (_, i) => src[i] ?? 0); d.set(chainOf(d), CHAIN);
    for (let i = NAME; i < NAME + CHARS; i++) if (d[i] < 0x20 || d[i] > 0x7f) d[i] = 32;
    for (const o of RECALL) d[o] = 0;
    for (const c of CONTROLS) { const T = word(c.at); if (T.get(d) > last) T.set(d, last); const { max } = targetValues(T.get(d)); for (const n of [2, 4]) if (word(c.at + n).get(d) > max) word(c.at + n).set(d, max); if (c.assign) { const o = c.at; d[o + 9] = Math.max(1, Math.min(127, d[o + 9])); d[o + 8] = Math.min(d[o + 8], d[o + 9] - 1); } }
    for (const p of PARAMS) { if (special.test(p.key)) continue; const v = readParam(d, p), w = clampParam({ ...p, dynamic: undefined }, v); if (w !== v) writeParam(d, p, w); }
    return d;
  }
  return { spec, MODEL: spec.model, BLOCKS, SIZE, at, change, changes, effectMessages, controlMessages, PARAMS, byKey, SECTIONS: spec.sections, EFFECTS: effects, CHAIN, PLACES, chainOf, isOn, kindOf, TARGETS, targetValues, CONTROLS, NAME, CHARS, blank, fit };
}

// ------------------------------------------------------------------ quick settings
/**
 * Settings of one effect, pedal or assign that the unit keeps apart from the patches. kinds: [label, first place, bytes, presets,
 * places its kinds start at (or none): [place, bytes, the byte after it for each where they are not in a row (null: a byte the patch has not)], more], numbered as the unit numbers them. more: { page: its number in the addresses, users: how
 * many of the player's own, places: [[label, first place, [place, value] set with it]] when it fits in several, order: the place in the patch of each byte when the
 * unit has them in another order }. Here one is [kind, its bytes as a patch has them, name];
 * in a message each byte is two halves, and a wide value is a plain 16-bit number.
 */
export function gtQuick(P, { kinds, chars }) {
  const { at, blank, fit, PARAMS } = P, most = Math.max(...kinds.map((k) => k[2])), NAME = 1 + most, WHERE = NAME + chars, several = kinds.some((k) => k[5]?.places?.length > 1), SIZE = WHERE + (several ? 1 : 0);
  const QUICK = kinds.map(([label, first, size, presets, starts = null, more = {}], kind) => ({ kind, label, first: at(first), size, presets, page: more.page ?? kind, users: more.users ?? null, order: more.order ?? null, places: (more.places ?? [[label, first]]).map(([t, x, set]) => ({ label: t, first: at(x), set: set ? [at(set[0]), set[1]] : null })), starts: starts?.map(([x]) => at(x)) ?? null, lengths: starts?.map(([, n]) => n) ?? null, mixed: starts?.map(([, , o]) => o ?? null) ?? null, spans: starts?.map(([, n, o]) => (o ? Math.max(...o) + 1 : n)) ?? null }));
  const wide = new Set(PARAMS.filter((p) => p.size === 2 && !/_(group|min|max)$/.test(p.key)).map((p) => p.offset)); for (const c of P.CONTROLS) { wide.add(c.at); wide.add(c.at + 2); wide.add(c.at + 4); }
  /** Where in a patch byte i of a setting sits; -1: nowhere. */
  const spot = (q, i, branch) => (!i || !q.starts ? q.first + (q.order?.[i] ?? i) : i - 1 < q.lengths[branch] ? (q.mixed[branch] ? q.mixed[branch][i - 1] == null ? -1 : q.starts[branch] + q.mixed[branch][i - 1] : q.starts[branch] + i - 1) : -1);
  const branchOf = (q, first) => (q.starts ? Math.min(q.starts.length - 1, first) : 0), kindOf = (x) => QUICK[Math.min(QUICK.length - 1, x[0])];
  /** The place in the patch a setting goes to: chosen here, it is no part of the setting. */
  const placeOf = (x) => { const q = kindOf(x); return q.places[Math.min(q.places.length - 1, several ? x[WHERE] : 0)]; };
  const lay = (x, d, where = kindOf(x).places[0]) => { const q = kindOf(x), b = branchOf(q, x[1]), by = where.first - q.first; for (let i = 0; i < q.size; i++) { const o = spot(q, i, b); if (o >= 0) d[o + by] = x[1 + i]; } if (where.set) d[where.set[0]] = where.set[1]; return d; };
  const take = (d, kind, x = init(kind), where = QUICK[kind].places[0]) => { const q = QUICK[kind], b = branchOf(q, d[q.first]), by = where.first - q.first; x[0] = kind; for (let i = 0; i < most; i++) { const o = i < q.size ? spot(q, i, b) : -1; x[1 + i] = o >= 0 ? d[o + by] : 0; } return x; };
  function init(kind = 0) { const x = new Uint8Array(SIZE); x.fill(32, NAME, WHERE); x.set(Array.from('INIT', (c) => c.charCodeAt(0)), NAME); return take(blank(), kind, x); }
  const cleaned = (src) => { const x = Uint8Array.from({ length: SIZE }, (_, i) => src[i] ?? 0); x[0] = Math.min(QUICK.length - 1, x[0]); take(fit(lay(x, blank())), x[0], x); for (let i = NAME; i < WHERE; i++) if (x[i] < 0x20 || x[i] > 0x7f) x[i] = 32; if (several) x[WHERE] = Math.min(x[WHERE], kindOf(x).places.length - 1); return x; };
  const recode = (q, bytes, from, to) => { const out = [...bytes], b = branchOf(q, bytes[0]); for (let i = 0; i + 1 < q.size; i++) if (wide.has(spot(q, i, b))) { const v = bytes[i] * from + bytes[i + 1]; out[i] = Math.floor(v / to) & 255; out[i + 1] = v % to; i++; } return out; };
  const encode = (x) => { const q = kindOf(x); return recode(q, Array.from(x.slice(1, 1 + q.size)), 128, 256).flatMap((v) => [v >> 4, v & 15]); };
  const decode = (kind, halves) => recode(QUICK[kind], range(QUICK[kind].size).map((i) => (halves[2 * i] & 15) * 16 + (halves[2 * i + 1] & 15)), 256, 128);
  const inQuick = (q, p) => !/^chain/.test(p.key) && (q.starts ? p.offset === q.first || q.starts.some((o, i) => p.offset >= o && p.offset < o + q.spans[i]) : p.offset >= q.first && p.offset < q.first + q.size);
  const QUICK_PARAMS = [
    { key: 'q_kind', label: 'Setting of', section: 'all', group: 'Quick setting', offset: 0, options: QUICK.map((q) => [q.kind, q.label]), control: 'list', relayout: true, generator: false, get: (x) => x[0], set: (x, v) => { if (x[0] === v) return; const name = x.slice(NAME, WHERE); x.set(init(v)); x.set(name, NAME); } },
    ...(several ? [{ key: 'q_place', label: 'Goes to', section: 'all', group: 'Quick setting', offset: WHERE, options: list(...range(Math.max(...QUICK.map((q) => q.places.length))).map(String)), control: 'list', generator: false, help: 'Where Use in the patch puts it, and Take from the patch takes it from', dynamic: (x) => { const { places } = kindOf(x); return places.length > 1 ? { options: places.map((p, i) => [i, p.label]) } : { hidden: true }; } }] : []),
    ...QUICK.flatMap((q) => PARAMS.filter((p) => inQuick(q, p)).map((p) => {
      const whole = (x) => lay(x, blank()), { send, ...rest } = p;
      return {
        ...rest, key: `q_${p.key}`, section: 'all', group: /, voice \d$/.test(p.group) ? p.group : q.label, offset: 1, generator: false, relayout: !!(p.relayout || p.offset === q.first),
        get: (x) => readParam(x[0] === q.kind ? whole(x) : blank(), p), set: (x, v) => { if (x[0] !== q.kind) return; const d = whole(x); writeParam(d, p, v); take(d, q.kind, x); },
        dynamic: (x, ctx) => (x[0] === q.kind ? p.dynamic?.(whole(x), ctx) ?? {} : { hidden: true }),
      };
    })),
  ];
  return { QUICK, QUICK_SIZE: SIZE, QUICK_NAME: NAME, QUICK_CHARS: chars, QUICK_PARAMS, placeOf, layQuick: lay, takeQuick: take, initQuick: init, fitQuick: cleaned, encodeQuick: encode, decodeQuick: decode };
}

// ------------------------------------------------------------------ system settings
/**
 * parts: [[four address bytes, bytes, what, more]]: one after the other in the object. what: 'set' (rows of the spec), 'manual', 'map'
 * (program map, banks of 128 words) or 'scales' (29 scales of 12 notes); more: { unit: bytes of each of several alike, 128 places
 * apart; follows: the unit sends it when the part before is asked for }. rows: [key, label, group, place 0xppnn, values, extra]
 * (values with `patch`: a patch, by its number).
 * sections: [{ key, label }] besides 'set', for rows with `section`. functions: what a pedal does in manual mode, by number (else the
 * effects and the tuner). keep: places of settings that the editor leaves as the unit has them.
 */
export function gtSystem(P, { parts, rows, start, manual, patches, sections = [], functions = null, keep = [] }) {
  const PARTS = parts.map(([a, size, what, more], i) => ({ unit: what === 'scales' ? 12 : size, ...more, addr: a[0] * TOP + a[1] * UNIT + a[2] * 128 + a[3], size, what, offset: parts.slice(0, i).reduce((n, x) => n + x[1], 0) })), SYSTEM_SIZE = parts.reduce((n, x) => n + x[1], 0);
  const at = (x) => PARTS[x >> 8].offset + (x & 255), part = (what) => PARTS.find((p) => p.what === what), M = part('map'), S = part('scales'), H = part('manual'), scales = S ? S.size / 12 : 0, banks = M ? M.size / 256 : 0, total = patches.values.length;
  const SYSTEM_PARAMS = rows.map(([key, label, group, x, v, extra = {}]) => ({ key, label, group, section: 'set', offset: at(x), ...values(v), ...(v.wide ? { size: 2, get: (d) => d[at(x)] * 128 + d[at(x) + 1], set: (d, n) => { d[at(x)] = n >> 7; d[at(x) + 1] = n & 127; } } : {}), ...(v.patch ? { ...programList(patches), control: 'list' } : {}), ...extra }));
  const does = functions ?? [...P.EFFECTS.slice(0, manual.length - 1).map((e) => `${e.name}: ${e.label}`), 'TU: Tuner'];
  if (H) range(H.size).forEach((i) => SYSTEM_PARAMS.push({ key: `manual${i + 1}`, label: i < H.size - 2 ? `Number pedal ${i + 1}` : i === H.size - 2 ? 'BANK down' : 'BANK up', group: 'Manual mode', section: 'set', offset: H.offset + i, options: list(...does), control: 'list' }));
  if (S) range(scales).forEach((s) => NOTES.forEach((t, n) => SYSTEM_PARAMS.push({ key: `scale${s + 1}_${n}`, label: t, group: `Scale${s + 1}`, section: `scale${Math.floor(s / 10)}`, offset: S.offset + 12 * s + n, options: range(49).map((v) => [v, noteAt(n, v)]), control: 'list', generator: false })));
  if (M) range(banks).forEach((b) => range(128).forEach((i) => { const o = M.offset + 256 * b + 2 * i; SYSTEM_PARAMS.push({ key: `map${b}_${i}`, label: `Program change ${i + 1}`, group: `Program changes ${i - (i % 16) + 1}-${i - (i % 16) + 16}`, section: `map${b}`, offset: o, size: 2, min: 0, max: total - 1, get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; }, ...programList(patches), control: 'list' }); }));
  const SYSTEM_SECTIONS = [{ key: 'set', label: 'Settings' }, ...sections, ...range(Math.ceil(scales / 10)).map((i) => ({ key: `scale${i}`, label: `Scales ${10 * i + 1}-${Math.min(scales, 10 * i + 10)}` })), ...range(banks).map((i) => ({ key: `map${i}`, label: `Program map, bank ${i}` }))];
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
  return { at, PARTS, SYSTEM_SIZE, KEEP: keep.map(at), SYSTEM_PARAMS, SYSTEM_SECTIONS, initSystem, fitSystem };
}

// ------------------------------------------------------------------ auto riff phrases
/** The user phrases of the auto riff: for each note played, up to 16 notes; 49 is a pause, 50 the end. */
export const PHRASE_SIZE = 192, REST = 49, END = 50;
export const PHRASE_PARAMS = NOTES.flatMap((t, n) => range(16).map((s) => ({ key: `n${n}_${s + 1}`, label: `Step ${s + 1}`, group: `Playing ${t}`, section: n < 6 ? 'low' : 'high', offset: 16 * n + s, options: [...range(49).map((v) => [v, noteAt(n, v)]), [REST, 'Pause'], [END, 'End']], control: 'list' })));
export const PHRASE_SECTIONS = [{ key: 'low', label: 'Playing C to F' }, { key: 'high', label: 'Playing G♭ to B' }];
export function initPhrase() { const d = new Uint8Array(PHRASE_SIZE).fill(24); for (let n = 0; n < 12; n++) d[16 * n + 4] = END; return d; }
export const fitPhrase = (src) => Uint8Array.from({ length: PHRASE_SIZE }, (_, i) => Math.min(END, src[i] ?? 24));
const demoPhrase = (i) => { const d = initPhrase(); for (let n = 0; n < 12; n++) [0, 4, 7, 12].forEach((x, s) => { d[16 * n + s] = 24 + (i % 2 ? [0, 3, 7, 10][s] : x); }); return d; };
/** What gtEditor needs to know of a phrase. */
export const PHRASES_OF_NOTES = {
  label: 'Auto riff phrase', size: PHRASE_SIZE, params: PHRASE_PARAMS, sections: PHRASE_SECTIONS, init: initPhrase, fit: fitPhrase, demo: demoPhrase, note: 'The phrases User1 to User10 of the auto riff. Open one below, then Store it.',
  groupInfo: Object.fromEntries(NOTES.map((t, n) => [`Playing ${t}`, { wide: true, steps: { lanes: { '': 'Semitones' }, zero: { '': 24 }, short: { '': [...range(49, -24).map((v) => (v > 0 ? `+${v}` : String(v))), 'Pause', 'End'] }, end: (d) => { const i = d.slice(16 * n, 16 * n + 16).indexOf(END); return i < 0 ? 16 : i + 1; } }, note: `The notes heard when ${t} is played, and how many semitones they are from it. Pause is silent; End ends the phrase.` }])),
};
