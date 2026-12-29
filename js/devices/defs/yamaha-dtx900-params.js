// Yamaha DTX900: its objects (the kit, the trigger setup, the drum kit chain, the click set and the system settings) as bytes and as parameters
// (docs/devices/yamaha-dtx900.md). What the bytes are called: yamaha-dtx900-labels.js.
import { motifFormat, readValue, writeValue } from './yamaha-motif-format.js';
import { effectTypes } from './yamaha-motif-params.js';
import { noteText, about } from './yamaha-motif-show.js';
import * as MAP from './yamaha-dtx900-map.js';
import { LABELS, FORMATS, HIDDEN, SOURCES, INPUTS, inputOf, KIT_BANKS, songList, USER_SONGS, upTo, n3 } from './yamaha-dtx900-labels.js';
import * as E from './yamaha-dtx900-events.js';

export const KEYS = 82, FIRST_NOTE = 13, KITS = 50, NAME = 12, CHAIN_NAME = 8, noteOf = (k) => k + FIRST_NOTE;
export const F = motifFormat({
  model: [0x7f, 8], map: { blocks: MAP.BLOCKS, formats: FORMATS, UNUSED: {} }, labels: LABELS, nameLen: NAME,
  objects: {
    kit: { blocks: ['140000', '141000', '142000', '143000', '144000', [16, ['150000']], [KEYS, ['100000']], [47, ['110000']], [15, ['130000']], '160000'] },
    trigger: { blocks: ['200000', [15, ['210000']]] }, chain: { blocks: ['300000', [64, ['310000']]] }, click: { blocks: ['400000'] },
    system: { blocks: ['000000', '002000', '002100', '001000', '001100', [47, ['020000']]] },
  },
});
export const EVENTS_AT = F.blockAt('kit', '160000').at, keyAt = (k) => F.blockAt('kit', '100000', k).at, inputAt = (i) => F.blockAt('kit', '130000', i).at;

// ---------------------------------------------------------------- effects
export const effects = effectTypes(MAP);
for (const [slot, list] of Object.entries(MAP.EFFECTS)) for (const [code, x] of Object.entries(list)) {
  const [msb, lsb] = code.split('.').map(Number), t = effects[slot].types.get(msb << 8 | lsb); t.presets = x[4];
  if (slot === 'mef') effects.mef.options.find(([v]) => v === (msb << 8 | lsb))[1] = t.name;
}
const SLOT = { 142000: 'rev', 143000: 'cho', 144000: 'var', '002100': 'mef', '001000': 'ins', '001100': 'ins' }, FIRST = 4;
const EFFECT_NAMES = { 142000: 'Reverb', 143000: 'Chorus', 144000: 'Variation', '002100': 'Master effect', '001000': 'Insertion A', '001100': 'Insertion B' };
export const slotOf = (base) => SLOT[base];
/** The settings an effect type starts with, as the unit loads them when the type changes. */
export function startEffect(_effects, slot, d, at) {
  const t = effects[slot].types.get(readValue(d, at, 6));
  d[at + 2] = 0;
  if (t) for (let i = 0; i < 16; i++) writeValue(d, at + FIRST + 2 * i, 1, t.params.get(i)?.start ?? t.rest.get(i) ?? 0);
  return d;
}

// ---------------------------------------------------------------- voices, kits
const USER = upTo(8, (i) => [120 << 8 | i, `USR-${'ABCDEFGH'[i]}`]), CATEGORY = ['kick1', 'kick2', 'snare1', 'snare2', 'snare3', 'tom1', 'tom2', 'cymbal', 'hihat', 'perc1', 'perc2', 'efct1', 'efct2'];
const DRUMS = CATEGORY.map((t, i) => [124 << 8 | i, t]), MELODIC = [[63 << 8, 'Preset (melodic)'], [0, 'GM']];
const BANKS = { key: [...DRUMS, ...USER], channel: [...MELODIC, ...KIT_BANKS.map((t, i) => [125 << 8 | i, `Kit ${t}`]), [127 << 8, 'Kit (GM)']] };
const lists = new Map();
/** The voices (or kits) of a bank: [[program, text]]. */
export function voiceList(bank) {
  if (!lists.has(bank)) {
    const msb = bank >> 8, names = MAP.VOICES[`${msb}.${bank & 255}`];
    lists.set(bank, names ? names.map((n, i) => [i, `${n3(i)} ${n}`]) : msb === 120 ? upTo(128, (i) => [i, i ? n3(i) : '000 no assign']) : msb === 125 ? upTo(KITS, (i) => [i, String(i + 1).padStart(2, '0')]) : upTo(128, (i) => [i, n3(i)]));
  }
  return lists.get(bank);
}
export const voiceName = (msb, lsb, no) => MAP.VOICES[`${msb}.${lsb}`]?.[no] ?? (msb === 120 && lsb < 8 ? `USR-${'ABCDEFGH'[lsb]} ${n3(no)}` : '');
const withNow = (list, v, text = n3(v)) => (list.some(([x]) => x === v) ? list : [...list, [v, text]]);

// ---------------------------------------------------------------- parameters
const DEFAULT_PLAYS = E.sourcesByNote(E.defaultEvents());
/** The keys of the kit as the unit writes them, with the pads that play them at the start. */
export const keyName = (k) => noteText(noteOf(k));
const view = {
  kit: ({ base, i }) => {
    if (base === '100000') return { key: `k${i}_`, section: () => `k${i}` };
    if (base === '110000') return { key: `s${i}_`, section: () => 'sources', group: () => SOURCES[i] };
    if (base === '130000') return { key: `i${i}_`, section: () => 'inputs', group: () => INPUTS[i] };
    if (base === '150000') return { key: `c${i}_`, section: () => 'channels', group: () => `Channel ${i + 1}` };
    return EFFECT_NAMES[base] ? { section: () => 'effects', group: (g) => g || EFFECT_NAMES[base] } : { section: () => 'common' };
  },
  trigger: ({ base, i }) => (base === '210000' ? { key: `t${i}_`, section: (g) => (g === HIDDEN ? 'hidden' : 'pads'), group: () => INPUTS[i] } : { section: () => 'pads' }),
  chain: ({ base, i }) => (base === '310000' ? { key: `x${i}_`, section: () => 'steps', group: () => `Step ${i + 1}`, label: (l) => (l === 'Value 0' ? 'Value 0 (not on the display)' : l) } : { section: () => 'steps' }),
  click: () => ({ section: (g) => (/^(Click|Measure)/.test(g) ? 'click' : /^(Groove|Rhythm)/.test(g) ? 'groove' : g === HIDDEN ? 'hidden' : 'sounds') }),
  system: ({ base, i }) => (base === '020000' ? { key: `f${i}_`, section: () => 'pads', group: () => SOURCES[i] } : EFFECT_NAMES[base] ? { section: () => (base === '002100' ? 'master' : 'aux'), group: (g) => g || EFFECT_NAMES[base] } : { section: (g) => (g === 'Master EQ' ? 'master' : g === 'AUX IN' ? 'aux' : g === 'MIDI' ? 'midi' : 'common') }),
};
const POWER = ['off', '5 minutes', '10 minutes', '15 minutes', '30 minutes', '60 minutes', '120 minutes'].map((t, i) => [i, t]), PAD_TYPES = MAP.PADS.map((p, i) => p && [i, p[1] ? `${p[0]} ${p[1]}` : p[0]]).filter(Boolean);
/** What a pad brings with it: these bytes of its input; the others keep their value. */
const PAD_SETS = upTo(24).filter((o) => ![2, 7, 10, 11, 12, 13, 21, 22, 23].includes(o));

export function dtxParams(key) {
  const out = [];
  for (const q of F.params(key, view[key])) {
    const { block: b, off, extra } = q, group = q.group || SOURCES[b.i], p = { ...q, group, section: q.section(LABELS[b.base][off.toString(16)][1]) }, own = (o) => b.at + o, slot = slotOf(b.base);
    if (extra.fx !== undefined) {
      const row = (d) => effects[slot].types.get(readValue(d, b.at, 6))?.params.get(extra.fx);
      out.push({ ...p, dynamic: (d) => { const r = row(d); return r ? { hidden: false, label: r.label, min: r.min, max: r.max, options: r.options?.filter(([v]) => v >= r.min && v <= r.max), format: r.format, parse: r.parse } : { hidden: true }; } });
      if (slot === 'mef' && extra.fx === 0) out.push({ // the one effect whose presets the unit loads over MIDI
        ...p, key: '002100_preset', label: 'Preset', offset: own(2), size: 1, pc: [0, 0x21, 2], min: 0, max: 6, type: 0, loads: 'master', options: upTo(7, (i) => [i, String(i + 1)]), get: (d) => d[own(2)], set: (d, v) => { d[own(2)] = v; },
        dynamic: (d) => ({ options: withNow((effects.mef.types.get(readValue(d, b.at, 6))?.presets ?? []).map((t, i) => [i, t]), d[own(2)], String(d[own(2)] + 1)) }), help: 'Loads its values on the unit; the page reads them again.',
      });
    } else if (slot && off === 0) out.push({ ...p, options: effects[slot].options, effectType: slot, set: (d, v) => { if (readValue(d, p.offset, 6) === v) return; writeValue(d, p.offset, 6, v); startEffect(null, slot, d, b.at); } });
    else if (extra.bank) {
      const list = BANKS[extra.bank], get = (d) => d[p.offset] << 8 | d[p.offset + 1];
      out.push({ ...p, size: 3, min: 0, max: 0x7f7f, options: list, both: 3, get, dynamic: (d) => ({ options: withNow(list, get(d), `Bank ${d[p.offset]} / ${d[p.offset + 1]}`) }),
        set: (d, v) => { if (get(d) === v) return; d[p.offset] = v >> 8; d[p.offset + 1] = v & 127; const l = voiceList(v); if (!l.some(([x]) => x === d[p.offset + 2])) d[p.offset + 2] = l.length > 1 && v >> 8 !== 125 ? 1 : 0; } });
    } else if (extra.voice) { const bank = b.base === '150000' ? 3 : off - 2, at = own(bank); out.push({ ...p, options: voiceList(124 << 8), dynamic: (d) => ({ options: withNow(voiceList(d[at] << 8 | d[at + 1]), d[p.offset]) }) }); }
    else if (extra.set) out.push({ ...p, options: MAP.VOICE_SETS[0].map((t, i) => [i, t]), loads: `input${b.i}`, dynamic: (d) => ({ options: withNow((MAP.VOICE_SETS[d[own(0)]] ?? []).map((t, i) => [i, `${n3(i)} ${t}`]), d[p.offset]) }), help: 'The unit puts its voices on the keys of this pad.' });
    else if (off === 0 && b.base === '130000') out.push({ ...p, loads: `input${b.i}` });
    else if (extra.song) { const bank = own(off - 1); out.push({ ...p, options: songList(0), dynamic: (d) => ({ options: withNow(songList(d[bank]), d[p.offset]), ...(b.base === '310000' ? { hidden: d[own(1)] !== 1 } : {}) }) }); }
    else if (extra.padType) out.push({ ...p, options: PAD_TYPES, get: (d) => d[p.offset], set: (d, v) => { const x = MAP.PADS[v]; if (!x || d[p.offset] === v) return; for (const o of PAD_SETS) d[own(o)] = x[2][o]; }, help: 'Loads the values the unit has for the pad.' });
    else if (b.base === '400000' && off >= 0x1c && off <= 0x1f) out.push({ ...p, options: p.options.slice(0, -1), dynamic: (d) => ({ options: withNow(p.options.slice(0, -1), d[p.offset], 'ALL') }) }); // the unit takes ALL for the first pad only
    else if (b.base === '400000' && off >= 0x20 && off <= 0x24) out.push({ ...p, dynamic: (d) => ({ max: d[p.offset + 5] - 1 }), help: 'Always before the late limit.' });
    else if (b.base === '400000' && off >= 0x25 && off <= 0x29) out.push({ ...p, dynamic: (d) => ({ min: d[p.offset - 5] + 1 }), help: 'Always after the early limit.' });
    else if (b.base === '210000' && (off === 3 || off === 5)) out.push({ ...p, dynamic: (d) => ({ max: d[p.offset + 1] - 1 }) }); // the lowest is always below the highest
    else if (b.base === '210000' && (off === 4 || off === 6)) out.push({ ...p, dynamic: (d) => ({ min: d[p.offset - 1] + 1 }) });
    else if (b.base === '002000' && off === 3) out.push({ ...p, get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; if (v && d[own(1)] < 10) d[own(1)] = 10; } });
    else if (b.base === '002000' && off === 1) out.push({ ...p, dynamic: (d) => ({ min: d[own(3)] ? 10 : 4 }) }); // as a peak it starts higher
    else if (extra.padSong) out.push({ ...p, help: `At most ${PAD_SONGS} pads of a kit: the unit does not turn on more.`, set: (d, v) => { const on = F.KIND.kit.blocks.filter((x) => x.base === '110000' && x.at !== b.at && d[x.at]).length; d[p.offset] = v && on < PAD_SONGS ? 1 : 0; }, get: (d) => d[p.offset] });
    else if (extra.power) out.push({ ...p, options: POWER });
    else if (extra.about) out.push({ ...p, format: about(extra.about).show, parse: about(extra.about).parse });
    else if (extra.control) out.push({ ...p, options: upTo(123, (i) => [i, `Ctl${n3(i)}`]), dynamic: (d) => ({ hidden: d[own(0)] !== 1 }) });
    else if (b.base === '141000' && off === 2) out.push({ ...p, dynamic: (d) => ({ hidden: d[own(0)] !== 1 }) });
    else if (b.base === '140000' && off === 0x18) out.push({ ...p, get: (d) => readValue(d, p.offset, 1), set: (d, v) => writeValue(d, p.offset, 1, v > 0 && v < 30 ? (v < 15 ? 0 : 30) : v), help: 'off, or 30 to 300' });
    else if (b.base === '310000' && STEP_USES[off]) out.push({ ...p, dynamic: (d) => ({ hidden: !STEP_USES[off].includes(d[own(1)]) }) });
    else if (b.base === '400000' && off === 0x15) out.push({ ...p, dynamic: (d) => ({ hidden: d[own(0x14)] !== 4 }) }); // only triplets swing
    else if (b.base === '110000' && off >= 1 && off <= 4) out.push({ ...p, dynamic: (d) => ({ hidden: !d[own(0)] }) });
    else out.push(p);
    if (b.base === '110000' && off === 0) out.push(noteParam(p, b.i));
  }
  return out;
}
/** PadSong can be on for this many sources of a kit; the unit turns more off. */
export const PAD_SONGS = 4;
const STEP_USES = { 2: [0], 3: [0], 4: [1], 6: [2], 8: [2], 9: [3] };
/** The note a source plays, from the stack and alternate list; a source with more or none shows how many. */
function noteParam(p, s) {
  const one = (d) => { const l = E.eventsOf(d.subarray(EVENTS_AT), s); return l.length === 1 ? l[0].note : -1; }, options = upTo(128, (n) => [n, noteText(n)]);
  return { ...p, key: `s${s}_note`, label: 'Note', min: -1, max: 127, options, events: true, lineStart: true, get: one, offset: EVENTS_AT + 4 * s, size: 4,
    set: (d, v) => { if (v < 0) return; const all = E.read(d.subarray(EVENTS_AT)); if (all[s].length !== 1) return; all[s][0].note = v; d.set(E.write(all), EVENTS_AT); },
    dynamic: (d) => { const l = E.eventsOf(d.subarray(EVENTS_AT), s); return l.length === 1 ? { options, readOnly: false } : { options: [[-1, l.length ? `${l.length} notes: Stack / alternate page` : 'none']], readOnly: true }; } };
}
/** The messages of one changed setting. */
export function sendParam(p, v, d, ctx) {
  const byte = (n) => F.change(ctx, [p.pc[0], p.pc[1], p.pc[2] + n], [d[p.offset + n]]);
  if (p.events) return F.bulk(ctx, [0x16, 0, 0], d.subarray(EVENTS_AT, EVENTS_AT + E.SIZE));
  if (p.pc[0] === 0x40 && (p.size || 1) > 1 && !p.both) return F.bulk(ctx, [0x40, 0, 0], d.subarray(F.blockAt('click', '400000', 0).at)); // the unit takes the tune of a click voice only with the whole block
  return p.both ? upTo(p.both, byte) : F.sendParam(p, v, d, ctx); // each byte of a pair alone: together the unit takes the first only
}

/** The pads of a new trigger setup: XP120 / 100, PCY155, PCY135, RHH135, KP125W. */
const START_PADS = [25, 26, 26, 26, 26, 8, 9, 9, 14, 24, 24, 9, 26, 26, 26];
/** An object at the unit's own start values. */
export function init(key) {
  const d = F.init(key);
  for (const b of F.KIND[key].blocks) if (slotOf(b.base)) startEffect(null, slotOf(b.base), d, b.at);
  if (key === 'kit') d.set(E.write(E.defaultEvents()), EVENTS_AT);
  if (key === 'trigger') START_PADS.forEach((type, i) => { const at = F.blockAt('trigger', '210000', i).at; for (const o of PAD_SETS) d[at + o] = MAP.PADS[type][2][o]; });
  return d;
}
/** An object as the unit keeps it: every value inside its range. */
export function keep(key, d) {
  F.inRange(key, d);
  for (const b of F.KIND[key].blocks) {
    const slot = slotOf(b.base);
    if (slot) {
      if (!effects[slot].types.has(readValue(d, b.at, 6))) { writeValue(d, b.at, 6, effects[slot].options[0][0]); startEffect(null, slot, d, b.at); }
      const t = effects[slot].types.get(readValue(d, b.at, 6));
      for (const [i, r] of t.params) { const at = b.at + FIRST + 2 * i; writeValue(d, at, 1, Math.max(r.min, Math.min(r.max, readValue(d, at, 1)))); }
    }
    if (b.base === '210000') { if (!MAP.PADS[d[b.at]]) d[b.at] = 1; for (const o of [3, 5]) if (d[b.at + o + 1] <= d[b.at + o]) d[b.at + o + 1] = d[b.at + o] + 1; }
  }
  if (key === 'system') { const at = F.blockAt('system', '002000', 0).at; if (d[at + 3] && d[at + 1] < 10) d[at + 1] = 10; }
  if (key === 'click') for (let at = 0x20; at < 0x25; at++) if (d[at] >= d[at + 5]) d[at] = d[at + 5] - 1;
  if (key === 'kit') {
    let on = 0;
    for (const b of F.KIND.kit.blocks) if (b.base === '110000') { if (d[b.at] && ++on > PAD_SONGS) d[b.at] = 0; if (d[b.at + 1] && d[b.at + 2] >= USER_SONGS) d[b.at + 2] = USER_SONGS - 1; }
  }
  if (key === 'kit') d.set(E.write(E.read(d.subarray(EVENTS_AT))), EVENTS_AT);
  return d;
}
/** The keys (0-81) the sources of an input play. */
export const keysOf = (d, input) => { const all = E.read(d.subarray(EVENTS_AT)); return [...new Set(all.flatMap((l, s) => (inputOf(s) === input ? l.map((e) => e.note - FIRST_NOTE) : [])))].filter((k) => k >= 0 && k < KEYS); };
/** What plays each key: Map key -> texts. */
export const playsOf = (d) => E.sourcesByNote(d ? E.read(d.subarray(EVENTS_AT)) : null) ?? DEFAULT_PLAYS;
