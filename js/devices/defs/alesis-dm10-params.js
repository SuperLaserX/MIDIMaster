// The Alesis DM10 (OS 1.00): where every value of a kit and of the setup is, its text as the display writes it, and the
// NRPN that changes it. Places, ranges and texts are the unit's own, read by running its OS in an emulator
// (tools/alesis/emu/check_dm10.mjs compares them again); docs/devices/alesis-dm10.md.
//
// A live edit is one NRPN on any channel: CC 99 0, CC 98 number, CC 6 and 38 the value (7 bits each) counted from the
// lowest one. A pad's value needs its pad (118) and layer (122) chosen first.
import { fromBase64 } from '../../core/mainlib/format.js';
import * as D from './alesis-dm10-data.js';
import { KIT_FILE, NAME, getName, setName } from './alesis-dm10-memory.js';

const HEAD = 1 + NAME, INST = 28, INST_SIZE = 52, LAYER_SIZE = 16;
export const PADS = D.PADS.length, ACCOMP = PADS - 1;
/** The editor's kit: the unit's kit file, then its number (255: none) and the pad the Pad tab shows. */
export const SLOT = KIT_FILE, PAD = KIT_FILE + 1, KIT_OBJ = KIT_FILE + 2, NONE = 255;
export const padAt = (p) => HEAD + INST + INST_SIZE * p;
export const layerAt = (p, l) => padAt(p) + LAYER_SIZE * l;
export const pp2 = (v) => String(v).padStart(2, '0');
export const pp3 = (v) => String(v).padStart(3, '0');
const signed8 = (v) => (v << 24) >> 24;

// ---------------------------------------------------------------- messages
export const SELECT_PAD = 118, SELECT_LAYER = 122, SELECT_TRIGGER = 50, BUTTON = 126;
export const nrpn = (n, v) => [[0xb0, 99, 0], [0xb0, 98, n], [0xb0, 6, (v >> 7) & 0x7f], [0xb0, 38, v & 0x7f]];

// ---------------------------------------------------------------- texts
const list = (t, from = 0) => t.map((x, i) => [from + i, x]);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${pp3(n)} ${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
const NOTES = Array.from({ length: 128 }, (_, n) => [n, noteText(n)]);
const n99 = { min: 0, max: 99, format: pp2 };
const range = (min, max, unit = '') => ({ min, max, off: -min, format: (v) => `${pp2(v)}${unit}` });
const ms = { min: 0, max: 999, format: (v) => `${pp2(v)}ms`, parse: (t) => parseInt(t, 10), size: 2 };
const percent = { min: 0, max: 99, format: (v) => `${v}%`, parse: (t) => parseInt(t, 10) };
const o = (texts, from = 0) => ({ options: list(texts, from), ...(from < 0 ? { off: -from } : {}) });
const h = (spec, help) => ({ ...spec, help });
/** The 1080 instruments by number, name and category. */
const CATEGORY = Array.from(D.INSTRUMENT_CATEGORY, (c) => c.charCodeAt(0) - 65);
export const categoryOf = (i) => D.CATEGORIES[CATEGORY[i]] ?? '';
export const instrumentText = (i) => (i < 0 ? 'NONE' : `${D.INSTRUMENTS[i] ?? '?'} (${categoryOf(i)})`);
const INSTRUMENT_OPTIONS = [[-1, 'NONE'], ...D.INSTRUMENTS.map((t, i) => [i, `${pp3(i)} ${t}`])];
const BY_CATEGORY = D.CATEGORIES.map((_, c) => INSTRUMENT_OPTIONS.filter(([i]) => i >= 0 && CATEGORY[i] === c));

// ---------------------------------------------------------------- what the unit loads with an instrument
const STARTS = fromBase64(D.LAYER_START), START_AT = [2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14];
/** Puts an instrument in a layer as the unit does: with its own level, pan, filter ... (NONE: the rest stays). */
export function loadInstrument(d, at, i) {
  d[at] = i & 255; d[at + 1] = (i >> 8) & 255;
  if (i < 0) return;
  const s = 12 * ((D.LAYER_START_OF.charCodeAt(2 * i) - 65) * 26 + D.LAYER_START_OF.charCodeAt(2 * i + 1) - 65);
  START_AT.forEach((to, k) => { d[at + to] = STARTS[s + k]; });
}
export const instrumentAt = (d, at) => ((d[at] | (d[at + 1] << 8)) << 16) >> 16;

// ---------------------------------------------------------------- rows: key, label, group, place, NRPN, spec
/** A layer's (from the layer's own first byte). */
export const LAYER_ROWS = [
  ['inst', 'Instrument', 'Instrument', 0, 60, { inst: true, off: 1 }],
  ['level', 'Level', 'Level', 2, 61, { min: 0, max: 99, format: (v) => (v ? pp2(v) : 'OFF'), parse: (t) => (/off/i.test(t) ? 0 : Number(t)) }],
  ['pan', 'Pan', 'Level', 3, 62, { min: -50, max: 50, off: 64, format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${pp2(Math.abs(v))}` : 'MID'), parse: (t) => { const m = /^\s*([lr]?)\s*(-?\d+)/i.exec(t); return m ? (/l/i.test(m[1]) ? -1 : 1) * Number(m[2]) : 0; } }],
  ['decay', 'Decay', 'Level', 4, 63, n99],
  ['attack', 'Attack', 'Level', 5, 64, h(n99, 'The unit has no page for it: only the editor changes it')],
  ['semi', 'Semitone', 'Tone', 7, 66, { ...range(-12, 12), format: (v) => `${v > 0 ? '+' : ''}${v}` }],
  ['fine', 'Fine Tune', 'Tone', 8, 67, range(-50, 50)],
  ['cutoff', 'Filter', 'Tone', 9, 68, n99],
  ['ftype', 'Type', 'Tone', 10, 69, h(o(['LOPASS', 'HIPASS']), 'The filter\'s type')],
  ['vdecay', 'Vel>Decay', 'Dynamics', 11, 70, h(range(-99, 99), 'Harder hits: a longer (+) or shorter (-) sound')],
  ['vfilter', 'Vel>Filtr', 'Dynamics', 13, 72, h(range(-99, 99), 'Harder hits open (+) or close (-) the filter')],
  ['vlevel', 'Vel>Level', 'Dynamics', 14, 73, h(n99, 'How much louder harder hits are')],
  ['vtune', 'Vel>Pitch', 'Dynamics', 12, 71, h(range(-99, 99), 'Harder hits raise (+) or lower (-) the pitch')],
].map(([key, label, group, at, no, spec]) => ({ key, label, group, at, nrpn: no, spec }));
/** Pads whose own note can be set; the others send the note they answer to. */
export const noteFree = (p) => p < 10 || (p >= 13 && p <= 20);
const isAccomp = (d) => d[PAD] === ACCOMP;
const EXTRA = (d) => d[padAt(d[PAD]) + 0x2b] > 0;
/** A pad's own (from its first byte). when(d): shown for the pad the Pad tab shows. */
export const PAD_ROWS = [
  ['rev', 'Reverb', 'Sends', 0x20, 30, h(n99, 'How much goes to the reverb')],
  ['fx', 'Effects', 'Sends', 0x21, 31, h(n99, 'How much goes to the effect')],
  ['eq', 'EQ/Comp', 'Sends', 0x22, 32, { ...o(['OFF', 'ON']), control: 'switch', help: 'Through the equalizer and compressor' }],
  ['out', 'Output', 'Playing', 0x23, 33, { ...o(['MAIN', 'AUX', 'AUX L', 'AUX R']), out: true, help: 'AUX L and AUX R (Accomp only) are not heard at once: Send changes stores them' }],
  ['prio', 'Priority', 'Playing', 0x24, 34, h(o(['LOW', 'MEDIUM', 'HIGH']), 'Which sounds stay when too many play at once')],
  ['mute', 'MuteGroup', 'Playing', 0x25, 35, h(o(['OFF', ...Array.from({ length: 9 }, (_, i) => pp2(i + 1))]), 'Pads of one group cut each other off')],
  ['play', 'Playback', 'Playing', 0x26, 36, h(o(['POLY', 'MONO']), 'MONO: a new hit cuts the last one off')],
  ['chan', 'MIDI Chan', 'MIDI out', 0x27, 37, h(o(Array.from({ length: 16 }, (_, i) => pp2(i + 1))), 'The channel this pad sends on. Incoming notes come on the drum channel (Setup page)')],
  ['note', 'MIDI Note', 'MIDI out', 0x28, 38, { options: NOTES, note: true }],
  ['gate', 'Gate Time', 'MIDI out', 0x29, 39, h(o(D.GATES, -1), 'How long the sent note is held')],
  ['off', 'Note Off', 'MIDI out', 0x2a, 40, h(o(['NOT SENT', 'SENT', 'ALTERNATE']), 'ALTERNATE: one hit starts the note, the next ends it')],
  ['chord', 'Mode', 'Chord', 0x2b, 41, h(o(['OFF', 'CHORD', 'ARPEGGIO']), 'CHORD sends up to six notes with a hit, ARPEGGIO one after the other')],
  ...[0, 1, 2, 3, 4].map((i) => [`note${i + 2}`, `Note #${i + 2}`, 'Chord', 0x2c + i, 42 + i, { options: [[-1, 'OFF'], ...NOTES], off: 1, chord: true }]),
].map(([key, label, group, at, no, spec]) => ({ key, label, group, at, nrpn: no, spec }));

const fxType = (d) => signed8(d[HEAD + 0x0a]);
const isMod = (d) => fxType(d) >= 0 && fxType(d) <= 8, two = (d) => fxType(d) === 14 || fxType(d) === 15;
/** The kit's own (from its header). start: what choosing a type puts in; label(d): the display's word for this type. */
export const KIT_ROWS = [
  ['level', 'Kit Level', 'Kit', 0x00, 0, n99],
  ['icon', 'Graphic', 'Kit', 0x01, 1, h(o(D.ICONS), 'The picture on the display')],
  ['chan', 'MIDI Chan', 'Program change', 0x02, 2, h(o(['OFF', ...Array.from({ length: 16 }, (_, i) => pp2(i + 1))], -1), 'A kit selected on the unit sends this program change')],
  ['prog', 'Program', 'Program change', 0x03, 3, n99, (d) => signed8(d[HEAD + 2]) >= 0],
  ['msb', 'Bank MSB', 'Program change', 0x04, 4, { options: [[-1, 'OFF'], ...Array.from({ length: 128 }, (_, i) => [i, pp2(i)])], off: 1 }, (d) => signed8(d[HEAD + 2]) >= 0],
  ['lsb', 'Bank LSB', 'Program change', 0x05, 5, { options: [[-1, 'OFF'], ...Array.from({ length: 128 }, (_, i) => [i, pp2(i)])], off: 1 }, (d) => signed8(d[HEAD + 2]) >= 0],
  ['rev.type', 'Type', 'Reverb', 0x06, 6, { ...o(D.REVERBS, -1), start: [0x07, D.REVERB_START, 0x09] }],
  ['rev.size', 'Size', 'Reverb', 0x07, 7, n99, (d) => signed8(d[HEAD + 6]) >= 0],
  ['rev.color', 'Color', 'Reverb', 0x08, 8, n99, (d) => signed8(d[HEAD + 6]) >= 0],
  ['rev.level', 'Level', 'Reverb', 0x09, 9, n99, (d) => signed8(d[HEAD + 6]) >= 0],
  ['fx.type', 'Type', 'Effect', 0x0a, 10, { ...o(D.EFFECTS, -1), start: [0x0b, D.EFFECT_START] }],
  ['fx.time0', 'Delay', 'Effect', 0x0c, 11, ms, (d) => fxType(d) >= 9, (d) => (two(d) ? 'Delay L' : 'Delay')],
  ['fx.time1', 'Delay R', 'Effect', 0x0e, 12, ms, two],
  ['fx.rate', 'Rate', 'Effect', 0x13, 24, n99, isMod],
  ['fx.depth', 'Depth', 'Effect', 0x12, 23, n99, isMod],
  ['fx.fb0', 'Feedback', 'Effect', 0x10, 21, percent, (d) => (fxType(d) >= 0 && fxType(d) <= 6) || fxType(d) >= 13, (d) => (fxType(d) === 14 ? 'FdBck L' : 'Feedback')],
  ['fx.fb1', 'FdBck R', 'Effect', 0x11, 22, percent, (d) => fxType(d) === 14],
  ['fx.damp', 'Damp', 'Effect', 0x14, 25, range(-99, 99), (d) => fxType(d) >= 13],
  ['fx.level', 'Level', 'Effect', 0x0b, 13, n99, (d) => fxType(d) >= 0],
  ['comp.type', 'Type', 'Compressor', 0x15, 14, { ...o(D.COMPRESSORS, -1), start: [0x16, D.COMPRESSOR_START] }],
  ['comp.ratio', 'Compress', 'Compressor', 0x16, 15, { min: 1, max: 30, format: pp2, off: 0 }, (d) => signed8(d[HEAD + 0x15]) >= 0],
  ['comp.level', 'Out Level', 'Compressor', 0x17, 16, range(-24, 24, 'dB'), (d) => signed8(d[HEAD + 0x15]) >= 0],
  ['eq.lfgain', 'LF Gain', 'Equalizer', 0x18, 19, range(-60, 12, 'dB')],
  ['eq.lffreq', 'LF Freq', 'Equalizer', 0x19, 17, o(D.FREQUENCIES)],
  ['eq.hfgain', 'HF Gain', 'Equalizer', 0x1a, 20, range(-60, 12, 'dB')],
  ['eq.hffreq', 'HF Freq', 'Equalizer', 0x1b, 18, o(D.FREQUENCIES)],
].map(([key, label, group, at, no, spec, when, says]) => ({ key, label, group, at: HEAD + at, nrpn: no, spec, when, says }));

const lowest = (s) => (s.inst ? -1 : s.options ? s.options[0][0] : s.min);
const bytesOf = (s) => (s.inst || s.size === 2 ? 2 : 1);
const getAt = (d, at, s) => (bytesOf(s) === 2 ? instrumentAt(d, at) : lowest(s) < 0 ? signed8(d[at]) : d[at]);
function putAt(d, at, s, v) {
  if (s.inst) { loadInstrument(d, at, v); return; }
  if (s.start && v >= 0) { const [to, rows, level] = s.start; (rows[v + 1] ?? []).forEach((b, i) => { d[HEAD + to + i] = b; }); if (level) d[HEAD + level] = 99; }
  if (s.start && v < 0 && s.start[1] === D.EFFECT_START) d.fill(0, HEAD + 0x0b, HEAD + 0x15);
  d[at] = v & 255; if (bytesOf(s) === 2) d[at + 1] = (v >> 8) & 255;
}
const wire = (s, v) => v + (s.off ?? 0);
const shapeOf = (s) => ({
  ...(s.inst ? { options: INSTRUMENT_OPTIONS } : s.options ? { options: s.options } : { min: s.min, max: s.max }),
  ...(s.control ? { control: s.control } : {}), ...(s.format ? { format: s.format } : {}), ...(s.parse ? { parse: s.parse } : {}), ...(s.help ? { help: s.help } : {}),
});
/** The messages for a pad's value: its pad, its layer, the value. (The unit takes no AUX L and AUX R this way.) */
export const padEdit = (p, layer, row, v) => (row.spec.out && v > 1 ? [] : [...nrpn(SELECT_PAD, p), ...(layer < 0 ? [] : nrpn(SELECT_LAYER, layer)), ...nrpn(row.nrpn, wire(row.spec, v))]);

/** live(d, ctx): whether the unit plays this kit, so that a change can be heard; edited(d, ctx): told of every change. */
export function kitParams({ live, edited }) {
  const sender = (make) => (v, ctx, d) => { edited(d, ctx); const m = live(d, ctx) ? make(v, d) : []; return m.length ? m : null; };
  const relayout = (s) => (s.inst || s.start ? { relayout: true } : {});
  const header = KIT_ROWS.map((r) => ({
    key: r.key, label: r.label, group: r.group, section: ['Kit', 'Program change'].includes(r.group) ? 'kit' : 'fx', offset: r.at, ...shapeOf(r.spec), ...relayout(r.spec),
    get: (d) => getAt(d, r.at, r.spec), set: (d, v) => putAt(d, r.at, r.spec, v),
    send: sender((v) => nrpn(r.nrpn, wire(r.spec, v))),
    ...(r.when || r.says ? { dynamic: (d) => ({ hidden: r.when ? !r.when(d) : false, ...(r.says ? { label: r.says(d) } : {}) }) } : {}),
    ...(r.key === 'chan' ? { relayout: true } : {}),
  }));
  // the Pad tab: the pad chosen there
  const pick = { key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: PAD, options: list(D.PADS), relayout: true, control: 'list', help: 'The pad the rest of this tab shows; it is selected on the DM10 too',
    send: (v, ctx, d) => (live(d, ctx) ? nrpn(SELECT_PAD, v) : null) };
  const cats = [0, 1].map((l) => ({
    key: `pad.${'ab'[l]}.cat`, label: 'Category', group: `Layer ${'AB'[l]}`, section: 'pad', offset: PAD, options: [[-1, 'NONE'], ...list(D.CATEGORIES)], control: 'list', relayout: true,
    help: 'Selecting one takes its first instrument',
    get: (d) => CATEGORY[instrumentAt(d, layerAt(d[PAD], l))] ?? -1, set: (d, v) => { if ((CATEGORY[instrumentAt(d, layerAt(d[PAD], l))] ?? -1) !== v) loadInstrument(d, layerAt(d[PAD], l), BY_CATEGORY[v]?.[0]?.[0] ?? -1); },
    send: sender((_v, d) => padEdit(d[PAD], l, LAYER_ROWS[0], instrumentAt(d, layerAt(d[PAD], l)))), sendKey: `pad.${'ab'[l]}.inst`,
  }));
  const layer = (l) => LAYER_ROWS.map((r) => {
    const at = (d) => layerAt(d[PAD], l) + r.at, group = `Layer ${'AB'[l]}`, none = (d) => instrumentAt(d, layerAt(d[PAD], l)) < 0;
    return { key: `pad.${'ab'[l]}.${r.key}`, label: r.label, group, section: 'pad', offset: PAD, ...shapeOf(r.spec), ...relayout(r.spec),
      get: (d) => getAt(d, at(d), r.spec), set: (d, v) => putAt(d, at(d), r.spec, v),
      send: sender((v, d) => padEdit(d[PAD], l, r, v)),
      dynamic: r.spec.inst ? (d) => { const c = CATEGORY[instrumentAt(d, at(d))]; return { options: c === undefined ? INSTRUMENT_OPTIONS : [[-1, 'NONE'], ...BY_CATEGORY[c]] }; } : (d) => ({ hidden: none(d) }) };
  });
  const own = PAD_ROWS.map((r) => {
    const at = (d) => padAt(d[PAD]) + r.at;
    return { key: `pad.${r.key}`, label: r.label, group: r.group, section: 'pad', offset: PAD, ...shapeOf(r.spec),
      get: (d) => (r.spec.note && !noteFree(d[PAD]) ? D.PAD_NOTES[d[PAD]] : getAt(d, at(d), r.spec)), set: (d, v) => { if (!r.spec.note || noteFree(d[PAD])) putAt(d, at(d), r.spec, v); },
      send: sender((v, d) => padEdit(d[PAD], -1, r, v)),
      ...(r.key === 'chord' ? { relayout: true } : {}),
      ...(r.spec.out ? { dynamic: (d) => ({ options: isAccomp(d) ? r.spec.options : r.spec.options.slice(0, 2) }) }
        : r.spec.note ? { dynamic: (d) => ({ readOnly: !noteFree(d[PAD]), help: noteFree(d[PAD]) ? 'The note this pad sends. It answers to its own fixed note' : 'This pad always sends its own note' }) }
          : r.spec.chord ? { dynamic: (d) => ({ hidden: !EXTRA(d) }) } : {}) };
  });
  // the Pads tab and the MIDI channels page: the same values, pad by pad
  const each = D.PADS.map((_, p) => {
    const one = (r, label, at, l = -1) => ({ key: `p${p}.${l < 0 ? '' : 'ab'[l]}${r.key}`, label, group: 'Pads', section: `pad${p}`, offset: at, ...shapeOf(r.spec), ...relayout(r.spec),
      get: (d) => getAt(d, at, r.spec), set: (d, v) => putAt(d, at, r.spec, v), send: sender((v) => padEdit(p, l, r, v)),
      ...(r.spec.out && p !== ACCOMP ? { options: r.spec.options.slice(0, 2) } : {}),
      ...(r.spec.note && !noteFree(p) ? { get: () => D.PAD_NOTES[p], set: () => {}, readOnly: true, help: 'This pad always sends its own note' } : {}) });
    const L = (key, label, l) => { const r = LAYER_ROWS.find((x) => x.key === key); return one(r, label, layerAt(p, l) + r.at, l); };
    const W = (key, label) => { const r = PAD_ROWS.find((x) => x.key === key); return one(r, label, padAt(p) + r.at); };
    return [L('inst', 'Instrument A', 0), L('level', 'Level A', 0), L('pan', 'Pan A', 0), L('semi', 'Semitone A', 0), L('inst', 'Instrument B', 1), L('level', 'Level B', 1),
      W('rev', 'Reverb'), W('fx', 'Effects'), W('out', 'Output'), W('mute', 'MuteGroup'), W('chan', 'Channel'), W('note', 'Note')];
  }).flat();
  return [...header, pick, ...cats, ...layer(0), ...layer(1), ...own, ...each];
}

/** The whole kit as live edits, in an order that keeps every value (types and instruments bring their own first). */
export function kitMessages(d) {
  const out = [];
  const rows = [...KIT_ROWS].sort((a, b) => (b.spec.start ? 1 : 0) - (a.spec.start ? 1 : 0));
  for (const r of rows) out.push(nrpn(r.nrpn, wire(r.spec, getAt(d, r.at, r.spec))));
  for (let p = 0; p < PADS; p++) {
    out.push(nrpn(SELECT_PAD, p));
    for (const r of PAD_ROWS) if (!r.spec.note || noteFree(p)) out.push(nrpn(r.nrpn, r.spec.out ? Math.min(1, d[padAt(p) + r.at]) : wire(r.spec, getAt(d, padAt(p) + r.at, r.spec))));
    for (const l of [0, 1]) {
      const at = layerAt(p, l), none = instrumentAt(d, at) < 0;
      out.push(nrpn(SELECT_LAYER, l));
      for (const r of LAYER_ROWS) if (!none || r.spec.inst) out.push(nrpn(r.nrpn, wire(r.spec, getAt(d, at + r.at, r.spec))));
    }
  }
  return out.flat();
}

// ---------------------------------------------------------------- a kit
export const kitObject = (file, slot = NONE, pad = 0) => { const d = new Uint8Array(KIT_OBJ); d.set(file.slice(0, KIT_FILE)); d[0] = 1; d[SLOT] = slot; d[PAD] = pad < PADS ? pad : 0; return d; };
export const kitFile = (d) => d.slice(0, KIT_FILE);
export const kitName = (d) => getName(d);
export const setKitName = (d, t) => setName(d, t);
const at = (name) => D.INSTRUMENTS.indexOf(name);
/** A kit of the editor's own: picks { pad: [instrument name, level, pan, semitones] }, everything else at plain values. */
export function makeKit(name, picks, { reverb = 10 } = {}) {
  const d = new Uint8Array(KIT_FILE); d[0] = 1; setName(d, name);
  d.set([80, 11, 255, 0, 255, 255], HEAD);
  const put = (key, v) => { const r = KIT_ROWS.find((x) => x.key === key); putAt(d, r.at, r.spec, v); };
  put('rev.type', reverb); put('fx.type', -1); put('comp.ratio', 1); put('comp.type', -1); put('eq.lffreq', 15); put('eq.hffreq', 60);
  D.PADS.forEach((pad, p) => {
    for (const l of [0, 1]) { const a = layerAt(p, l); d.set([255, 255, 80, 0, 99, 0, 0, 0, 0, 99, 0, 0, 0, 0, 90, 0], a); }
    d.set([20, 0, 0, 0, 1, 0, 0, 9, noteFree(p) ? D.PAD_NOTES[p] : 36, 11, 0, 0, 255, 255, 255, 255, 255], padAt(p) + 0x20);
    const x = picks[pad]; if (!x) return;
    const i = typeof x[0] === 'number' ? x[0] : at(x[0]);
    if (i < 0) return;
    loadInstrument(d, layerAt(p, 0), i);
    if (x[1] !== undefined) d[layerAt(p, 0) + 2] = x[1];
    if (x[2] !== undefined) d[layerAt(p, 0) + 3] = x[2] & 255;
    if (x[3] !== undefined) d[layerAt(p, 0) + 7] = x[3] & 255;
  });
  return d;
}

// ---------------------------------------------------------------- the setup (268 bytes)
const S = (key, label, section, group, place, spec, help) => ({ key, label, section, group, place, spec: help ? { ...spec, help } : spec });
const onOff = o(['OFF', 'ON']), sent = o(['NOT SENT', 'SENT']), channels = o(['OMNI', ...Array.from({ length: 16 }, (_, i) => pp2(i + 1))]);
const clicks = o(D.CLICKS.map((t, i) => `${pp2(i)} ${t}`)), metroOut = o(['MAIN', 'AUX', 'AUX L', 'AUX R']);
export const TRIGGER_AT = 0x50, TRIGGERS = D.TRIGGERS.length;
export const SETUP_ROWS = [
  S('drumCh', 'Drum Chan', 'midi', 'MIDI input', 0x04, channels, 'Notes for the pads and program changes come on this channel (Utility > MIDI)'),
  S('accCh', 'Acc Chan', 'midi', 'MIDI input', 0x08, channels, 'Notes for the accompaniment'),
  S('local', 'LocalCont', 'midi', 'MIDI input', 0x11, onOff, 'OFF: the pads only send MIDI, they do not play the DM10'),
  S('pcIn', 'Prog Chng', 'midi', 'MIDI external', 0x0f, o(['OFF', 'RECEIVE']), 'Program changes choose a kit: the editor needs it for Play'),
  S('clockIn', 'Clock In', 'midi', 'MIDI external', 0x0c, o(['OFF', 'RECEIVE']), 'Sequences follow MIDI clock'),
  S('pcOut', 'Prog Chng', 'midi', 'MIDI output', 0x10, sent, 'A kit chosen on the unit sends its program change'),
  S('clockOut', 'Clock Out', 'midi', 'MIDI output', 0x0d, sent),
  S('thru', 'MIDI Thru', 'midi', 'MIDI output', 0x0e, o(['OFF', 'ENABLED']), 'What comes in also goes out'),
  S('trigSens', 'Trig Sens', 'midi', 'Trigger output', 0x46, o(['LOW', 'MEDIUM', 'HIGH']), 'How sensitive all pads are'),
  S('hatCc', 'HiHat', 'midi', 'Trigger output', 0x12, { ...o(['NOTE ONLY', 'NOTE+CC#4']), bit: 0 }, 'What the hi-hat pedal sends'),
  S('splash', 'HH Splash', 'midi', 'Trigger output', 0x12, { ...sent, bit: 1 }),
  S('choke', 'Cym Choke', 'midi', 'Trigger output', 0x12, { ...sent, bit: 2 }),
  S('tempoMode', 'Tempo', 'general', 'General', 0x3c, o(['PATTERN', 'GLOBAL']), 'PATTERN: each sequence has its own tempo'),
  S('auxOut', 'Output', 'general', 'General', 0x42, o(['MAIN&AUX', 'MAIN>AUX']), 'Whether pads with output AUX play on the main outputs too'),
  S('accPitch', 'Acc Pitch', 'general', 'General', 0x100, o(D.PITCHES, -10), 'Tuning of the accompaniment'),
  S('contrast', 'Contrast', 'general', 'General', 0x16, n99, 'The display\'s contrast'),
  S('protect', 'WriteProt', 'general', 'General', 0x108, onOff, 'OFF lets the DM10 store kits and sequences (Utility > SYS > O/S > MEM)'),
  S('metroMode', 'Metronome', 'metro', 'Metronome', 0x2d, o(['REC ONLY', 'REC+PLAY', 'MANUAL']), 'When it sounds'),
  S('metroOut', 'OutAssign', 'metro', 'Metronome', 0x2e, metroOut),
  S('measLvl', 'MeasLvl', 'metro', 'Metronome', 0x2f, n99, 'Level of the first beat of a bar'),
  S('measSnd', 'MeasSnd', 'metro', 'Metronome', 0x34, clicks, 'Sound of the first beat of a bar'),
  S('beatLvl', 'BeatLvl', 'metro', 'Metronome', 0x30, n99), S('beatSnd', 'BeatSnd', 'metro', 'Metronome', 0x36, clicks),
  S('subDiv', 'SubDvsn', 'metro', 'Metronome', 0x32, o(D.QUANTIZE), 'Clicks between the beats'),
  S('subLvl', 'SubDLvl', 'metro', 'Metronome', 0x31, n99), S('subSnd', 'SubDSnd', 'metro', 'Metronome', 0x38, clicks),
  S('led', 'Tempo LED', 'metro', 'Tempo', 0x3d, o(['OFF', 'ON', 'PAT ONLY'])), S('tap', 'Tap Tempo', 'metro', 'Tempo', 0x3e, onOff),
  S('recTrack', 'Track', 'rec', 'Recording', 0x18, o(['DRUMS', 'ACCOMP'])), S('recType', 'Rec Type', 'rec', 'Recording', 0x19, o(['OVERDUB', 'RECORD', 'REC+OVRDB'])),
  S('quantize', 'Quantize', 'rec', 'Recording', 0x1a, { ...o(D.QUANTIZE), ticks: true }), S('swing', 'Swing', 'rec', 'Recording', 0x1b, o(['OFF', '54%', '58%', '62%'])),
  S('countMode', 'Count-in', 'rec', 'Count-in', 0x2a, o(['REC ONLY', 'REC+PLAY'])),
  S('countIn', 'Count-in beats', 'rec', 'Count-in', 0x28, o(['NOTE ON', 'OFF', ...Array.from({ length: 16 }, (_, i) => String(i + 1))], -1), 'NOTE ON: recording starts with the first hit'),
  S('countSnd', 'Count-in sound', 'rec', 'Count-in', 0x29, o(['AS METRO', 'SIMPLE'])),
  S('ride', 'Ride', 'trig', 'Hi-hat and ride', 0x45, { ...o(['2 ZONES', '3 ZONES']), live: 59 }),
  S('hatCurve', 'HiHat curve', 'trig', 'Hi-hat and ride', 0x47, o(D.PEDAL_CURVES), 'How the pedal opens the hi-hat'),
  S('hatOpen', 'Pedal open', 'trig', 'Hi-hat and ride', 0x48, { min: 0, max: 65535, size: 2, control: 'number' }, 'Measured by the CAL page of the hi-hat (Trigger button): better calibrate there'),
  S('hatClosed', 'Pedal closed', 'trig', 'Hi-hat and ride', 0x4a, { min: 0, max: 65535, size: 2, control: 'number' }, 'Measured by the CAL page of the hi-hat (Trigger button): better calibrate there'),
];
/** A trigger input's values: [key, label, byte, shift, bits, NRPN, spec]. */
export const TRIGGER_ROWS = [
  ['type', 'Type', 0, 0, 1, 51, o(['PIEZO', 'SWITCH'])],
  ['sens', 'Sensitvty', 0, 1, 7, 52, n99],
  ['func', 'Function', 1, 0, 4, 53, h(o(D.FUNCTIONS), 'What a hit does')],
  ['curve', 'VelCurve', 1, 4, 4, 58, h(o(D.CURVES, 1), 'How the strength of a hit becomes loudness')],
  ['xrcv', 'Xtalk Rcv', 2, 0, 3, 54, h({ min: 0, max: 7, format: pp2 }, 'How much this pad ignores hits on the others')],
  ['xsnd', 'Xtalk Snd', 2, 4, 3, 55, h({ min: 0, max: 7, format: pp2 }, 'How much this pad silences the others')],
  ['retrig', 'ReTrigger', 4, 0, 8, 56, h(n99, 'The least time between two hits')],
  ['thresh', 'Threshold', 5, 0, 8, 57, h({ min: 0, max: 127, format: pp2 }, 'Softer hits are not taken')],
];
const QUANTIZE_TICKS = [1, 96, 64, 48, 32, 24, 16, 12, 8, 6, 4];
export function setupParams({ edited, live }) {
  const plain = SETUP_ROWS.map((r) => {
    const s = r.spec;
    return { key: r.key, label: r.label, group: r.group, section: r.section, offset: r.place, ...shapeOf(s),
      ...(s.bit !== undefined ? { shift: s.bit, bits: 1 } : s.size === 2 ? { size: 2, littleEndian: true } : lowest(s) < 0 ? { signed: true } : {}),
      ...(s.ticks ? { get: (d) => d[r.place], set: (d, v) => { d[r.place] = v; d[0x20] = QUANTIZE_TICKS[v]; } } : {}),
      send: (v, ctx, d) => { edited(d, ctx); return s.live && live(ctx) ? nrpn(s.live, v) : null; } };
  });
  const trig = D.TRIGGERS.flatMap((name, t) => TRIGGER_ROWS.map(([key, label, byte, shift, bits, no, s]) => ({
    key: `t${t}.${key}`, label, group: 'Trigger inputs', section: 'trig', offset: TRIGGER_AT + 8 * t + byte, shift, bits, ...shapeOf(s), help: `${name}${s.help ? `: ${s.help[0].toLowerCase()}${s.help.slice(1)}` : ''}`,
    send: (v, ctx, d) => { edited(d, ctx); if (!live(ctx)) return null; d[0x44] = t; return [...nrpn(SELECT_TRIGGER, t), ...nrpn(no, v)]; }, sendKey: `t${t}.${key}`,
  })));
  return [...plain, ...trig];
}
