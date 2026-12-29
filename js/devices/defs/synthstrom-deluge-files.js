// Synthstrom Deluge files <-> the block of bytes the editor works on. The block holds every setting as the file has it (a value between two
// steps of the unit's menus stays as it is), and behind them the file itself: saving changes the settings that were edited and leaves the rest.
//   0 'DLG1'  4 kind (0 synth, 1 kit, 2 song)  5 row shown  6, 7 sample range shown of oscillator 1, 2  8 blocks (u16)  12 where the text starts
//   16 its length  32 name (96)  128 where each block starts (u32), then the blocks: a kit or song first, then its sounds.
//   A block: 0 kind (0 sound, 1 MIDI row, 2 gate row, 3 kit, 4 song)  2, 4 ranges of oscillator 1, 2 (u16)  8 name (64)  72 settings (int32)
//   ... cables, gold knobs, learned controllers, DX7 patch, ranges.
import * as X from './synthstrom-deluge-xml.js';
import * as D from './synthstrom-deluge-data.js';
import { INIT_VOICE } from './yamaha-dx7-fw.js';
import { initVoice } from './yamaha-dx-voice.js';

const { SOUND, DRUM, KIT, SONG, CABLES, KNOBS, LEARNED, SOURCES, PATCHED, TARGETS } = D;
export const HEAD = 128, NAME = 96, ROW_NAME = 64, NONE = 255, KINDS = { sound: 0, midi: 1, gate: 2, kit: 3, song: 4 };
const TABLES = [SOUND, DRUM, DRUM, KIT, SONG], AT = TABLES.map((t) => new Map(t.map((s, i) => [s.key, i])));
export const spec = (kind, key) => TABLES[kind][AT[kind].get(key)];
const PATH = 200, RANGE = 28 + PATH, OPEN_END = 9999999, FIXED = SOUND.length * 4;
const CABLE_AT = 72 + FIXED, KNOB_AT = CABLE_AT + CABLES * 8, LEARN_AT = KNOB_AT + KNOBS * 4, DX_AT = LEARN_AT + LEARNED * 8, RANGE_AT = DX_AT + 156;
const enc = new TextEncoder(), dec = new TextDecoder();
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const textAt = (d, at, n) => { let e = at; while (e < at + n && d[e]) e++; return dec.decode(d.subarray(at, e)); };
/** Text into n bytes, never half a letter. */
function putText(d, at, n, text) { let t = [...X.clean(text)]; while (enc.encode(t.join('')).length > n) t = t.slice(0, -1); d.fill(0, at, at + n); d.set(enc.encode(t.join('')), at); }
const fit = (text, n) => { const b = new Uint8Array(n); putText(b, 0, n, text); return textAt(b, 0, n); };

// ---------------------------------------------------------------- the block
export const kindOf = (d) => ['synth', 'kit', 'song'][d[4]];
export const blocks = (d) => view(d).getUint16(8, true);
const at = (d, b) => view(d).getUint32(HEAD + b * 4, true);
export const blockKind = (d, b) => d[at(d, b)];
export const nameOf = (d) => textAt(d, 32, NAME);
export const setName = (d, t) => { putText(d, 32, NAME, t); return d; };
export const rowName = (d, b) => textAt(d, at(d, b) + 8, ROW_NAME);
export const setRowName = (d, b, t) => { putText(d, at(d, b) + 8, ROW_NAME, t); return d; };
export const get = (d, b, key) => view(d).getInt32(at(d, b) + 72 + AT[blockKind(d, b)].get(key) * 4, true);
export const put = (d, b, key, v) => view(d).setInt32(at(d, b) + 72 + AT[blockKind(d, b)].get(key) * 4, v | 0, true);
export const has = (d, b, key) => AT[blockKind(d, b)].has(key);
/** The rows of a kit are blocks 1 and up. */
export const rows = (d) => blocks(d) - 1;
export const rowShown = (d) => 1 + Math.min(d[5], Math.max(0, rows(d) - 1));
export const showRow = (d, b) => { d[5] = b - 1; };
const cable = (d, b, i) => at(d, b) + CABLE_AT + i * 8;
/** { source, target, of (a source: this cable sets the depth of that one), unipolar, amount } or null. */
export function cableAt(d, b, i) { const c = cable(d, b, i); return d[c] === NONE ? null : { source: d[c], target: d[c + 1], of: d[c + 2], unipolar: d[c + 3], amount: view(d).getInt32(c + 4, true) }; }
export function putCable(d, b, i, x) { const c = cable(d, b, i); d.set([x?.source ?? NONE, x?.target ?? NONE, x?.of ?? NONE, x?.unipolar ?? 0], c); view(d).setInt32(c + 4, x?.amount ?? 0, true); }
const knob = (d, b, i) => at(d, b) + KNOB_AT + i * 4;
export const knobAt = (d, b, i) => { const k = knob(d, b, i); return { target: d[k], from: d[k + 1], second: d[k + 2] }; };
export const putKnob = (d, b, i, x) => { d.set([x.target, x.from ?? NONE, x.second ?? NONE, 0], knob(d, b, i)); };
const learned = (d, b, i) => at(d, b) + LEARN_AT + i * 8;
/** A controller learned for a setting: channel 0-15, 16 and 17 the MPE zones. index: the entry of the file it came from + 1. */
export const learnedAt = (d, b, i) => { const k = learned(d, b, i); return d[k] === NONE ? null : { channel: d[k], cc: d[k + 1], relative: d[k + 2], target: d[k + 3], from: d[k + 4], second: d[k + 5], index: d[k + 6] }; };
export const putLearned = (d, b, i, x) => { d.set(x ? [x.channel, x.cc, x.relative ?? 0, x.target, x.from ?? NONE, x.second ?? NONE, x.index ?? 0, 0] : [NONE, 0, 0, NONE, NONE, NONE, 0, 0], learned(d, b, i)); };
export const dxAt = (d, b) => at(d, b) + DX_AT;
export const dx = (d, b) => d.subarray(dxAt(d, b), dxAt(d, b) + 156);

export const ranges = (d, b, osc) => view(d).getUint16(at(d, b) + osc * 2, true);
const rangeAt = (d, b, osc, r) => at(d, b) + RANGE_AT + ((osc === 2 ? ranges(d, b, 1) : 0) + r) * RANGE;
export const RANGE_KEYS = ['top', 'trans', 'cents', 'start', 'end', 'loopStart', 'loopEnd'];
export const rangeGet = (d, b, osc, r, key) => view(d).getInt32(rangeAt(d, b, osc, r) + RANGE_KEYS.indexOf(key) * 4, true);
export const rangePut = (d, b, osc, r, key, v) => view(d).setInt32(rangeAt(d, b, osc, r) + RANGE_KEYS.indexOf(key) * 4, v | 0, true);
export const fileOf = (d, b, osc, r) => textAt(d, rangeAt(d, b, osc, r) + 28, PATH);
export const setFile = (d, b, osc, r, t) => putText(d, rangeAt(d, b, osc, r) + 28, PATH, t);
export const rangeShown = (d, b, osc) => Math.min(d[5 + osc], Math.max(0, ranges(d, b, osc) - 1));
export const tail = (d) => { const v = view(d), from = v.getUint32(12, true); return dec.decode(d.subarray(from, from + v.getUint32(16, true))); };

// ---------------------------------------------------------------- reading a file
const num = (s, raw) => {
  if (raw === undefined) return s.def;
  if (s.kind === 'e') { const i = s.list.findIndex(([x]) => x.toLowerCase() === raw.toLowerCase()); return i < 0 ? s.def : i; }
  if (s.kind === 'x' || /^0x/i.test(raw)) return parseInt(raw.slice(2, 10), 16) | 0; // (longer: the first value of an automation)
  const n = parseInt(raw, 10); return Number.isFinite(n) ? n | 0 : s.def;
};
const lookup = (list, raw) => { const i = raw === undefined ? -1 : list.findIndex(([x]) => x === raw); return i < 0 ? NONE : i; };
const hexNumber = (raw) => (raw === undefined ? 0 : /^0x/i.test(raw) ? parseInt(raw.slice(2, 10), 16) | 0 : parseInt(raw, 10) | 0);
const hex = (v) => `0x${(v >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
/** Names that older files have for a place of today. */
const OLDER = [[/^sidechain\//, 'compressor/'], [/^defaultParams\/arpeggiatorGate$/, 'arpeggiator/gate']];
function valueOf(n, s) {
  if (s.kind === 'm') { const l = X.child(n, s.at)?.children ?? []; return l.length ? l.reduce((a, c) => a | (1 << (Number(c.text) % 12)), 0) : s.def; } // the notes of the scale, one element each
  const v = X.get(n, s.at); if (v !== undefined) return num(s, v);
  if (s.key.startsWith('arp') && ['arpmode', 'arpnotes', 'arpoctmode'].includes(s.key) && X.get(n, 'arpeggiator/arpMode') === undefined) { // before c1.1: one mode
    const old = X.get(n, 'arpeggiator/mode'); if (old && old !== 'off') { const both = old === 'both', to = { arpmode: 'arp', arpnotes: old === 'random' ? 'random' : 'up', arpoctmode: both ? 'alt' : old === 'random' ? 'random' : old }; return num(s, to[s.key]); }
  }
  for (const [re, to] of OLDER) if (re.test(s.at)) { const o = X.get(n, s.at.replace(re, to)); if (o !== undefined && /^-?\d+$|^0x/i.test(o)) return num(s, o); }
  if (s.key === 'rvmodel') return 0; // a song from before the choice of models
  if (BARE.test(s.at) && (X.child(n, s.at.split('/')[0]) ?? (s.at.startsWith('side') && X.child(n, 'compressor')))) return 0; // the part is there, its sync is not: the unit takes "off"
  return s.def;
}
const BARE = /^(delay|sidechain|arpeggiator)\/sync(Level|Type)$/;
function readRanges(n, osc) {
  const o = X.child(n, `osc${osc}`), one = (r) => {
    const g = (k, d = 0) => { const v = X.get(r, k); return v === undefined ? d : parseInt(v, 10) | 0; };
    return { top: g('rangeTopNote', NONE), trans: g('transpose'), cents: g('cents'), start: g('zone/startSamplePos'), end: g('zone/endSamplePos', OPEN_END), loopStart: g('zone/startLoopPos'), loopEnd: g('zone/endLoopPos'), file: fit(X.get(r, 'fileName') ?? '', PATH) };
  };
  if (!o) return [];
  const list = X.child(o, 'sampleRanges') ?? X.child(o, 'wavetableRanges');
  if (list) return list.children.map(one);
  // a single sample keeps its pitch in the oscillator's own place
  return [{ ...one(o), top: NONE, trans: 0, cents: 0 }];
}
const readKnob = (k) => ({ target: lookup(TARGETS, X.get(k, 'controlsParam')), from: lookup(SOURCES, X.get(k, 'patchAmountFromSource')), second: lookup(SOURCES, X.get(k, 'patchAmountFromSecondSource')) });
const readLearned = (n) => (X.child(n, 'midiKnobs')?.children ?? []).slice(0, LEARNED).map((k, i) => { const zone = X.get(k, 'mpeZone'); return { channel: zone ? (zone === 'lower' ? 16 : 17) : Number(X.get(k, 'channel') ?? 0) & 15, cc: Number(X.get(k, 'ccNumber') ?? 0) & NONE, relative: Number(X.get(k, 'relative') ?? 0) ? 1 : 0, ...readKnob(k), index: i + 1 }; });
/** The cables: a cable that sets the depth of another stands inside it in the file. */
function readCables(n) {
  const out = [], params = X.child(n, 'defaultParams'), polar = (c, source) => { const p = X.get(c, 'polarity'); return p ? Number(p === 'unipolar') : Number(source === 'aftertouch'); };
  for (const c of X.child(params, 'patchCables')?.children ?? []) {
    const name = X.get(c, 'source'), source = lookup(SOURCES, name), target = lookup(PATCHED, X.get(c, 'destination')); if (source === NONE || target === NONE) continue;
    out.push({ source, target, of: NONE, unipolar: polar(c, name), amount: hexNumber(X.get(c, 'amount')) });
    for (const x of X.child(c, 'depthControlledBy')?.children ?? []) { const s = lookup(SOURCES, X.get(x, 'source')); if (s !== NONE) out.push({ source: s, target, of: source, unipolar: X.get(x, 'polarity') === 'unipolar' ? 1 : 0, amount: hexNumber(X.get(x, 'amount')) }); }
  }
  return out.slice(0, CABLES);
}
function readDx(n) { const t = X.get(n, 'osc1/dx7patch')?.replace(/^0x/i, '') ?? '', out = DX_INIT.slice(); for (let i = 0; i < 156 && i * 2 + 1 < t.length; i++) out[i] = parseInt(t.slice(i * 2, i * 2 + 2), 16); return out; }
const DX_INIT = (() => { const v = new Uint8Array(156); v.set(initVoice(INIT_VOICE.items).subarray(0, 155)); v[155] = 63; return v; })();
function readBlock(n, kind) {
  const b = { kind, name: kind <= 2 ? fit(X.get(n, 'name') ?? '', ROW_NAME) : '', values: TABLES[kind].map((s) => valueOf(n, s)), osc: [[], []] };
  if (kind === 0) {
    Object.assign(b, { osc: [readRanges(n, 1), readRanges(n, 2)], cables: readCables(n), learned: readLearned(n), dx: readDx(n) });
    b.knobs = D.KNOB_START.map(([t, f]) => ({ target: lookup(TARGETS, t), from: f ? lookup(SOURCES, f) : NONE, second: NONE }));
    (X.child(n, 'modKnobs')?.children ?? []).slice(0, KNOBS).forEach((k, i) => { b.knobs[i] = readKnob(k); });
    if (n.name === 'synth') b.kind = 0;
  }
  return b;
}
const ROW = { sound: 0, midiOutput: 1, gateOutput: 2 };
/** The parts of a file as blocks, each with its element. */
function parts(doc) {
  if (doc.name === 'song') return [[doc, KINDS.song]];
  if (doc.name === 'kit') return [[doc, KINDS.kit], ...(X.child(doc, 'soundSources')?.children ?? []).filter((c) => c.name in ROW).map((c) => [c, ROW[c.name]])];
  return [[doc, KINDS.sound]];
}
const checkAge = (doc) => {
  const old = (n) => n.name !== 'song' && !X.child(n, 'defaultParams') && (X.child(n, 'oscillatorA') || X.child(n, 'lpf') || X.child(n, 'fx') || [...n.children].some((c) => /^envelope\d$/.test(c.name)));
  if (old(doc) || (doc.name === 'kit' && (X.child(doc, 'soundSources')?.children ?? []).some((c) => c.name === 'sound' && old(c)))) throw new Error('This file comes from a very old Deluge program. Load it on the unit, save it there, then open it here.');
};
/** The block of a parsed file. */
export function fromTree(doc, name = '', text = null) {
  checkAge(doc);
  const list = parts(doc).map(([n, kind]) => readBlock(n, kind)), body = enc.encode(text ?? X.print(doc));
  const size = (b) => (b.kind === 0 ? RANGE_AT + (b.osc[0].length + b.osc[1].length) * RANGE : 72 + TABLES[b.kind].length * 4);
  let p = HEAD + list.length * 4; const starts = list.map((b) => { const s = p; p += size(b); return s; });
  const d = new Uint8Array(p + body.length), v = view(d);
  d.set(enc.encode('DLG1')); d[4] = { sound: 0, synth: 0, kit: 1, song: 2 }[doc.name]; v.setUint16(8, list.length, true); v.setUint32(12, p, true); v.setUint32(16, body.length, true); d.set(body, p);
  setName(d, name);
  list.forEach((b, i) => {
    const s = starts[i]; v.setUint32(HEAD + i * 4, s, true); d[s] = b.kind; v.setUint16(s + 2, b.osc[0].length, true); v.setUint16(s + 4, b.osc[1].length, true); putText(d, s + 8, ROW_NAME, b.name);
    b.values.forEach((x, k) => v.setInt32(s + 72 + k * 4, x, true));
    if (b.kind) return;
    for (let k = 0; k < CABLES; k++) putCable(d, i, k, b.cables[k]);
    b.knobs.forEach((x, k) => putKnob(d, i, k, x));
    for (let k = 0; k < LEARNED; k++) putLearned(d, i, k, b.learned[k]);
    d.set(b.dx, dxAt(d, i));
    b.osc.forEach((l, o) => l.forEach((r, k) => { for (const key of RANGE_KEYS) rangePut(d, i, o + 1, k, key, r[key]); setFile(d, i, o + 1, k, r.file); }));
  });
  return d;
}
export const read = (bytes, name = '', roots) => fromTree(X.parse(bytes, roots), name);
/** Is it a Deluge file: 'synth', 'kit', 'song' or null. */
export function sniff(bytes) { const m = /<(sound|synth|kit|song)[\s>]/.exec(dec.decode(bytes.subarray(0, 600))); return m && /<\?xml|firmwareVersion|<(sound|kit|song)/.test(dec.decode(bytes.subarray(0, 600))) ? (m[1] === 'sound' ? 'synth' : m[1]) : null; }

// ---------------------------------------------------------------- writing a file
const show = (s, v) => (s.kind === 'e' ? s.list[v]?.[0] ?? s.list[s.def][0] : s.kind === 'x' ? hex(v) : String(v));
/** A setting into the tree. The rest of an automation behind its first value stays. */
function write(n, s, v) {
  if (s.kind === 'm') { const c = listOf(n, s.at); c.children = Array.from({ length: 12 }, (_, i) => i).filter((i) => v >> i & 1).map((i) => X.node(s.at.slice(0, -1), {}, [], { text: String(i) })); return; }
  if (s.kind === 'x') { const old = X.get(n, s.at); if (old && old.length > 10) { X.set(n, s.at, hex(v) + old.slice(10)); return; } }
  X.set(n, s.at, show(s, v));
}
export const settingOf = valueOf, setSetting = write;
const listOf = (n, name) => { let c = X.child(n, name); if (!c) n.children.push(c = X.node(name)); return c; };
function writeCables(d, b, n) {
  const all = Array.from({ length: CABLES }, (_, i) => cableAt(d, b, i)).filter((c) => c && c.target !== NONE && c.amount), params = listOf(n, 'defaultParams');
  params.children = params.children.filter((c) => c.name !== 'patchCables');
  const seen = new Set(), one = (c, main) => X.node('patchCable', { source: SOURCES[c.source][0], ...(main ? { destination: PATCHED[c.target][0] } : {}), polarity: c.unipolar ? 'unipolar' : 'bipolar', amount: hex(c.amount) });
  const cables = all.filter((c) => c.of === NONE && !seen.has(`${c.source}>${c.target}`) && seen.add(`${c.source}>${c.target}`)).map((c) => {
    const x = one(c, true), depth = all.filter((y) => y.of === c.source && y.target === c.target);
    if (depth.length) x.children = [X.node('depthControlledBy', {}, depth.map((y) => one(y, false)))];
    return x;
  });
  if (cables.length) { const i = params.children.findIndex((c) => c.name === 'equalizer'); params.children.splice(i < 0 ? params.children.length : i, 0, X.node('patchCables', {}, cables)); }
}
const knobAttrs = (k) => ({ controlsParam: TARGETS[k.target][0], ...(k.from !== NONE ? { patchAmountFromSource: SOURCES[k.from][0] } : {}), ...(k.from !== NONE && k.second !== NONE ? { patchAmountFromSecondSource: SOURCES[k.second][0] } : {}) });
function writeKnobs(d, b, n, before) {
  const list = listOf(n, 'modKnobs');
  for (let i = 0; i < KNOBS; i++) { const k = knobAt(d, b, i), o = before?.(i); if (k.target === NONE || (o && o.target === k.target && o.from === k.from && o.second === k.second && list.children[i])) continue; while (list.children.length < i) { const [t, f] = D.KNOB_START[list.children.length]; list.children.push(X.node('modKnob', { controlsParam: t, ...(f ? { patchAmountFromSource: f } : {}) }, [], { flat: true })); } list.children[i] = X.node('modKnob', knobAttrs(k), [], { flat: true }); }
}
function writeLearned(d, b, n) {
  const old = X.child(n, 'midiKnobs'), rest = old?.children.slice(LEARNED) ?? [], list = [];
  for (let i = 0; i < LEARNED; i++) {
    const k = learnedAt(d, b, i); if (!k || k.target === NONE) { if (k?.index) list.push(old.children[k.index - 1]); continue; }
    const from = k.index ? old?.children[k.index - 1] : null;
    list.push(X.node('midiKnob', { ...(k.channel > 15 ? { mpeZone: k.channel === 16 ? 'lower' : 'upper' } : { channel: String(k.channel) }), ccNumber: String(k.cc), relative: String(k.relative), ...knobAttrs(k) }, from?.children.filter((c) => c.name === 'device') ?? [], { flat: new Set(['channel', 'mpeZone', 'ccNumber']) }));
  }
  const all = [...list, ...rest]; n.children = n.children.filter((c) => c.name !== 'midiKnobs'); if (all.length) n.children.push(X.node('midiKnobs', {}, all));
}
const rangeList = (d, b, osc) => Array.from({ length: ranges(d, b, osc) }, (_, r) => ({ ...Object.fromEntries(RANGE_KEYS.map((k) => [k, rangeGet(d, b, osc, r, k)])), file: fileOf(d, b, osc, r) }));
/** The files of an oscillator: one stands in the oscillator itself, more in a list. */
function putRanges(n, osc, list) {
  const o = listOf(n, `osc${osc}`), wave = X.get(o, 'type') === 'wavetable', many = list.length > 1;
  for (const k of ['fileName', 'zone', 'rangeTopNote']) X.remove(o, k);
  o.children = o.children.filter((c) => c.name !== 'sampleRanges' && c.name !== 'wavetableRanges');
  const fill = (x, r) => {
    X.set(x, 'fileName', r.file); if (wave) return x;
    if (many && r.trans) X.set(x, 'transpose', r.trans); if (many && r.cents) X.set(x, 'cents', r.cents);
    x.children.push(X.node('zone', { startSamplePos: String(r.start), endSamplePos: String(r.end), ...(r.loopStart ? { startLoopPos: String(r.loopStart) } : {}), ...(r.loopEnd ? { endLoopPos: String(r.loopEnd) } : {}) })); return x;
  };
  if (many) o.children.push(X.node(wave ? 'wavetableRanges' : 'sampleRanges', {}, list.map((r, i) => fill(X.node(wave ? 'wavetableRange' : 'sampleRange', i < list.length - 1 ? { rangeTopNote: String(r.top) } : {}), r))));
  else if (list[0]?.file) fill(o, list[0]);
}
const sameBytes = (a, from, b, other, n) => { for (let i = 0; i < n; i++) if (a[from + i] !== b[other + i]) return false; return true; };
/** The file as a tree, with every edit in it. */
export function tree(d) {
  const doc = X.parse(tail(d)), old = fromTree(doc), list = parts(doc);
  list.forEach(([n, kind], b) => {
    TABLES[kind].forEach((s) => { const v = get(d, b, s.key); if (v !== get(old, b, s.key)) write(n, s, v); });
    if (kind <= 2 && rowName(d, b) !== rowName(old, b)) X.set(n, 'name', rowName(d, b));
    if (kind) return;
    const p = at(d, b), q = at(old, b);
    if (!sameBytes(d, p + CABLE_AT, old, q + CABLE_AT, CABLES * 8)) writeCables(d, b, n);
    if (!sameBytes(d, p + KNOB_AT, old, q + KNOB_AT, KNOBS * 4)) writeKnobs(d, b, n, (i) => knobAt(old, b, i));
    if (!sameBytes(d, p + LEARN_AT, old, q + LEARN_AT, LEARNED * 8)) writeLearned(d, b, n);
    if (!sameBytes(d, p + DX_AT, old, q + DX_AT, 156)) X.set(n, 'osc1/dx7patch', Array.from(dx(d, b), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(''));
    for (const osc of [1, 2]) { const m = ranges(d, b, osc); if (m !== ranges(old, b, osc) || !sameBytes(d, rangeAt(d, b, osc, 0), old, rangeAt(old, b, osc, 0), m * RANGE)) putRanges(n, osc, rangeList(d, b, osc)); }
  });
  return doc;
}
export const text = (d) => X.print(tree(d));
export const bytes = (d) => X.bytesOf(text(d));
/** The block again after the file itself was changed: fn(doc) edits the tree. The name and what is shown stay. */
export function rework(d, fn) {
  const doc = tree(d); if (fn(doc) === false) return null;
  const n = fromTree(doc, nameOf(d)); n.set(d.subarray(5, 8), 5); if (kindOf(n) === 'kit' && rows(n)) n[5] = Math.min(n[5], rows(n) - 1); return n;
}
/** Every WAV file a synth, kit or song names. */
export function files(d) { const out = new Set(); (function walk(n) { for (const k of ['fileName', 'filePath']) { const f = X.get(n, k); if (f) out.add(f); } n.children.forEach(walk); })(tree(d)); return [...out]; }

// ---------------------------------------------------------------- new ones
const VERSION = { firmwareVersion: 'c1.3.0', earliestCompatibleFirmware: '4.1.0-alpha' };
export function plain(n, table, skip = () => false) { for (const s of table) if (!s.optional && !skip(s)) X.set(n, s.at, show(s, s.def)); return n; }
/** A new song from its bare text: every setting is written, as the unit reads a missing one in its own way. */
export const newSong = (text, name) => { const doc = X.parse(text); return fromTree(plain(doc, D.SONG, (s) => s.kind === 'm'), name); };
/** The elements of a new sound in the order the unit writes them. */
function plainSound(attrs) {
  const n = X.node('sound', attrs); for (const s of SOUND) if (!s.at.includes('/') && !s.optional) X.set(n, s.at, show(s, s.def));
  plain(n, SOUND); X.set(n, 'osc1/retrigPhase', -1);
  const set = (key, v) => X.set(n, spec(0, key).at, show(spec(0, key), v));
  set('osc1type', 1); set('osc2level', -0x80000000); set('lpffreq', 0x7fffffff); set('lpfres', -0x80000000);
  set('env1attack', D.VIEW.u.to(0)); set('env1decay', D.VIEW.u.to(20)); set('env1sustain', D.VIEW.u.to(50)); set('env1release', D.VIEW.u.to(0));
  return n;
}
const cableText = (source, destination, v) => X.node('patchCable', { source, destination, polarity: 'bipolar', amount: hex(D.amountTo(v)) });
export function newSynth(name = 'New Synth') {
  const n = plainSound(VERSION); listOf(n, 'defaultParams').children.unshift(X.node('patchCables', {}, [cableText('velocity', 'volume', 5000)])); // (before the envelopes: order does not matter)
  return fromTree(n, name);
}
export function newRow(kind, name) {
  if (kind !== 'sound') return plain(X.node(`${kind}Output`, { name, channel: '0', ...(kind === 'midi' ? { note: '60' } : {}) }), DRUM, (s) => ['drumch', 'drumnote'].includes(s.key));
  const n = plainSound({ name }); X.set(n, 'osc1/type', 'sample'); X.set(n, 'osc1/loopMode', 1); X.remove(n, 'osc1/transpose'); X.remove(n, 'osc1/cents'); X.remove(n, 'osc1/retrigPhase'); X.set(n, 'osc1/fileName', ''); listOf(n, 'osc1').children.push(X.node('zone', { startSamplePos: '0', endSamplePos: String(OPEN_END) }));
  return n;
}
export function newKit(name = 'New Kit', names = ['KICK', 'SNARE', 'HAT', 'OPEN HAT']) {
  const n = X.node('kit', VERSION); for (const s of KIT) if (!s.at.includes('/') && !s.optional) X.set(n, s.at, show(s, s.def));
  plain(n, KIT); n.children.push(X.node('soundSources', {}, names.map((x) => newRow('sound', x))), X.node('selectedDrumIndex', {}, [], { text: '0' }));
  return fromTree(n, name);
}
/** Kit rows: the unit draws the first one at the bottom. fn gets the list of elements. */
export const editRows = (d, fn) => rework(d, (doc) => { const s = listOf(doc, 'soundSources'), l = s.children.filter((c) => c.name in ROW), r = fn(l); if (r === false) return false; s.children = r ?? l; const i = X.child(doc, 'selectedDrumIndex'); if (i) i.text = '0'; return true; });
/** The files of an oscillator: fn gets and gives the list of { top, trans, cents, start, end, loopStart, loopEnd, file }. */
export function editRanges(d, b, osc, fn) { const l = rangeList(d, b, osc), out = fn(l) ?? l; return rework(d, (doc) => putRanges(parts(doc)[b][0], osc, out)); }
/** The end of a sample whose length is not known: the unit takes the whole file. */
export const OPEN = OPEN_END;
