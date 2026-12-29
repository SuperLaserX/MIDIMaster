// Synthstrom Deluge: the settings of a synth, a kit (its rows) and a song as the editor's controls. Which ones show follows the unit's menus.
import * as D from './synthstrom-deluge-data.js';
import * as F from './synthstrom-deluge-files.js';
import { voiceParams, voiceSections } from './yamaha-dx-voice.js';
import * as FW from './yamaha-dx7-fw.js';

const { VIEW, OPTIONS, LISTS } = D, { NONE } = F, range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;
const no = (list, name) => LISTS[list].findIndex(([x]) => x === name);
const FM = no('mode', 'fm'), RING = no('mode', 'ringmod'), POLY = no('poly', 'poly'), CHOKE = no('poly', 'choke'), SAMPLE = no('osc', 'sample'), WAVE = no('osc', 'wavetable'), DX = no('osc', 'dx7'), INPUTS = ['inLeft', 'inRight', 'inStereo'].map((n) => no('osc', n));
/** The types of Mod-FX that use a setting. */
const FX_OF = { modfxrate: LISTS.modfx.slice(1).map(([x]) => x), modfxdepth: ['chorus', 'StereoChorus', 'grainFX', 'phaser', 'TapeWarble', 'dimension'], modfxfb: ['flanger', 'phaser', 'grainFX', 'TapeWarble'], modfxoffset: ['chorus', 'StereoChorus', 'grainFX', 'TapeWarble', 'dimension'] };
const GRAIN = no('modfx', 'grainFX');
const e = (x) => Math.exp(x) - 1, x127 = (v) => v / 128;
/** What the compressor's knobs mean, by the formulas of the unit's display. */
const TEXT = {
  compattack: (v) => `${(0.5 + e(2 * x127(v)) * 10).toFixed(1)} ms`, comprelease: (v) => `${Math.round(50 + e(2 * x127(v)) * 50)} ms`, compratio: (v) => `${(1 / (1 - (0.5 + x127(v) / 2))).toFixed(1)} : 1`,
  comphpf: (v) => `${Math.round(e(1.5 * x127(v)) * 30)} Hz`, compblend: (v) => `${Math.round(v / 127 * 100)}%`,
};
/** Values that the menus show in percent. */
const PERCENT = new Set(['noteProbability', 'bassProbability', 'swapProbability', 'glideProbability', 'reverseProbability', 'chordProbability', 'ratchetProbability']);

/** The control of a setting: its range, list and texts. */
function shape(s) {
  if (s.key === 'rhythm') return { options: D.RHYTHMS.map((t, i) => [i, i ? `${i}: ${t}` : t]), control: 'list', view: VIEW[s.kind === 'x' ? 'u' : 'n'] };
  if (s.kind === 'e') return { options: s.list.map(([, t], i) => [i, t]), control: s.list.length === 2 ? 'switch' : 'list', view: VIEW.i };
  if (s.view === 'B') return { options: OPTIONS.B, control: 'switch', view: VIEW.i };
  if (s.view === 'drum') return { options: OPTIONS.channel.slice(1), control: 'list', view: VIEW.i };
  if (s.view === 'note') return { options: [[255, 'Off'], ...range(128).map((n) => [n, `${n} ${noteName(n)}`])], control: 'list', view: VIEW.i };
  if (OPTIONS[s.view]) return { options: OPTIONS[s.view], control: 'list', view: VIEW.i };
  const m = /^(-?\d+)\.\.(-?\d+)$/.exec(s.view); if (m) return { min: Number(m[1]), max: Number(m[2]), ...(Number(m[1]) < 0 ? { center: 0 } : {}), view: VIEW.i };
  const v = VIEW[s.view]; return { min: v.min, max: v.max, ...(v.center !== undefined ? { center: v.center } : {}), ...(v.format ? { format: v.format } : {}), view: v };
}
const SIGN = (v) => (v > 0 ? `+${v}` : String(v));

// ---------------------------------------------------------------- when a setting counts
const sample = (d, b, n) => F.get(d, b, 'mode') !== FM && F.get(d, b, `osc${n}type`) === SAMPLE, wave = (d, b, n) => F.get(d, b, 'mode') !== FM && F.get(d, b, `osc${n}type`) === WAVE;
export const isDx = (d, b) => F.blockKind(d, b) === 0 && F.get(d, b, 'mode') !== FM && F.get(d, b, 'osc1type') === DX;
function shows(d, b, key) {
  if (key in FX_OF) return FX_OF[key].includes(LISTS.modfx[F.get(d, b, 'modfx')][0]);
  if (F.blockKind(d, b) > 2) return true;
  const g = (k) => F.get(d, b, k), o = /^osc([12])(.+)$/.exec(key);
  if (F.blockKind(d, b)) return key !== 'drumnote' || F.blockKind(d, b) === 1;
  const mode = g('mode'), fm = mode === FM;
  if (key === 'oscsync') return !fm && !sample(d, b, 1) && !sample(d, b, 2);
  if (o) {
    const n = Number(o[1]), t = fm ? -1 : g(`osc${n}type`), file = t === SAMPLE || t === WAVE, input = INPUTS.includes(t), many = file && F.ranges(d, b, n) > 1;
    return { type: !fm, level: mode !== RING, trans: !(t === SAMPLE && many) && !input, cents: !(t === SAMPLE && many) && !input, pw: !fm && t !== SAMPLE && !input, phase: t !== SAMPLE && !input, index: t === WAVE, pitch: !input, fb: fm || t === DX, loop: t === SAMPLE, rev: t === SAMPLE, ts: t === SAMPLE, speed: t === SAMPLE, lin: t === SAMPLE || input }[o[2]] ?? true;
  }
  if (/^mod[12](?!fx)/.test(key) || key === 'modto') return fm;
  if (key === 'noise') return !fm;
  if (key.startsWith('dx')) return isDx(d, b);
  if (key === 'voices') return g('poly') === POLY;
  return true;
}
const GRAIN_NAMES = { modfxoffset: 'Grain Density', modfxfb: 'Pitch Spread', modfxdepth: 'Grain Mix' }, STUTTER = ['4ths', '8ths', '16ths', '32nds', '64ths'], STUTTER_AT = [0, 12, 25, 37, 50];
/** The rate of a quantized stutter shows as the nearest note length. */
const stutterText = (v) => STUTTER[STUTTER_AT.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(STUTTER_AT[b] - v) ? i : b), 0)];
const named = (d, b, key) => (GRAIN_NAMES[key] && F.get(d, b, 'modfx') === GRAIN ? { label: GRAIN_NAMES[key] } : key === 'stutter' && F.get(d, b, 'stquant') ? { format: stutterText } : {});
const RELAYOUT = new Set(['stquant', 'mode', 'poly', 'osc1type', 'osc2type', 'modfx']);

/** WAV files of the open card, as files name them. */
let waves = [], frames = new Map();
export const setWaves = (list) => { waves = list.map((w) => w.path); frames = new Map(list.map((w) => [w.path.toLowerCase(), w.frames])); };
export const waveList = () => waves, framesOf = (file) => frames.get(String(file).toLowerCase()) ?? 0;
const fileList = (now) => [[0, 'No file'], ...(now && !waves.includes(now) ? [[waves.length + 1, now]] : []), ...waves.map((w, i) => [i + 1, w])];
/** Another file for a range: it plays whole, without the loop of the file before it. */
export function chooseFile(d, b, osc, r, file) {
  F.setFile(d, b, osc, r, file); F.rangePut(d, b, osc, r, 'start', 0); F.rangePut(d, b, osc, r, 'end', frames.get(file.toLowerCase()) || F.OPEN); F.rangePut(d, b, osc, r, 'loopStart', 0); F.rangePut(d, b, osc, r, 'loopEnd', 0);
}

/** The settings of a sound or MIDI / gate row. at(d): its block; -1: none (nothing shows). prefix: before keys and sections. */
export function soundParams(at, { prefix = '', drums = false } = {}) {
  const out = [], on = (d, k, fn) => { const b = at(d); return b >= 0 && k.includes(F.blockKind(d, b)) ? fn(b) : false; };
  const seen = new Set();
  const settings = (table, kinds) => { for (const s of table) {
    if (seen.has(s.key)) continue; seen.add(s.key);
    const drumToo = drums && kinds.includes(0) && D.DRUM.some((x) => x.key === s.key), all = drumToo ? [0, 1, 2] : kinds, { view, ...rest } = shape(s), own = (d, b) => shape(F.spec(F.blockKind(d, b), s.key)).view;
    if (s.key === 'poly' && !drums) rest.options = rest.options.filter(([v]) => v !== CHOKE);
    if (s.key === 'osc2type') rest.options = rest.options.filter(([v]) => v !== DX);
    out.push({
      offset: 0, ...rest, key: `${prefix}${s.key}`, label: s.label, group: s.group, section: `${prefix}${s.section}`, ...(s.help ? { help: s.help } : {}),
      ...(TEXT[s.key] ? { format: TEXT[s.key] } : PERCENT.has(s.key) ? { format: (v) => `${v * 2}%` } : /trans$|cents$/.test(s.key) ? { format: SIGN } : {}), ...(RELAYOUT.has(s.key) ? { relayout: true } : {}),
      get: (d) => on(d, all, (b) => own(d, b).from(F.get(d, b, s.key))) || 0,
      set: (d, v) => { on(d, all, (b) => F.put(d, b, s.key, own(d, b).to(v))); },
      dynamic: (d) => on(d, all, (b) => {
        if (!shows(d, b, s.key)) return { hidden: true };
        if (s.view === 'drum') return { options: F.blockKind(d, b) === 2 ? OPTIONS.cv : OPTIONS.channel.slice(1) };
        return named(d, b, s.key);
      }) || { hidden: true },
    });
  } };
  settings(D.SOUND, [0]); if (drums) settings(D.DRUM, [1, 2]);

  // files of the oscillators: the unit plays each up to its top note
  for (const osc of [1, 2]) {
    const has = (d, b) => (sample(d, b, osc) || wave(d, b, osc)) && F.ranges(d, b, osc) > 0, r = (d, b) => F.rangeShown(d, b, osc), group = `Oscillator ${osc} files`, base = { offset: 0, group, section: `${prefix}osc` };
    const only = (test) => (d) => on(d, [0], (b) => (has(d, b) && test(d, b) ? {} : { hidden: true })) || { hidden: true };
    out.push({ ...base, key: `${prefix}osc${osc}range`, label: 'File Shown', options: [[0, '1']], control: 'list', relayout: true, help: 'A sound with several files plays each up to its top note',
      get: (d) => on(d, [0], (b) => r(d, b)) || 0, set: (d, v) => { d[5 + osc] = v; },
      dynamic: (d) => on(d, [0], (b) => (has(d, b) && F.ranges(d, b, osc) > 1 ? { options: range(F.ranges(d, b, osc)).map((i) => [i, `${i + 1}: ${topText(d, b, osc, i)}`]) } : { hidden: true })) || { hidden: true } });
    out.push({ ...base, key: `${prefix}osc${osc}file`, label: 'File', options: [[0, 'No file']], control: 'list', relayout: true, help: 'A WAV file of the open card. The folder comes first',
      get: (d) => on(d, [0], (b) => { if (!F.ranges(d, b, osc)) return 0; const f = F.fileOf(d, b, osc, r(d, b)); return f ? (waves.includes(f) ? waves.indexOf(f) + 1 : waves.length + 1) : 0; }) || 0,
      set: (d, v) => { on(d, [0], (b) => { if (F.ranges(d, b, osc) && v <= waves.length) chooseFile(d, b, osc, r(d, b), v ? waves[v - 1] : ''); }); },
      dynamic: (d) => on(d, [0], (b) => (has(d, b) ? { options: fileList(F.fileOf(d, b, osc, r(d, b))) } : { hidden: true })) || { hidden: true } });
    const field = (key, label, more, test) => out.push({ ...base, key: `${prefix}osc${osc}${key}`, label, control: 'number', ...more, get: (d) => on(d, [0], (b) => (F.ranges(d, b, osc) ? F.rangeGet(d, b, osc, r(d, b), key) : 0)) || 0, set: (d, v) => { on(d, [0], (b) => { if (F.ranges(d, b, osc)) F.rangePut(d, b, osc, r(d, b), key, v); }); }, dynamic: only(test) });
    const many = (d, b) => F.ranges(d, b, osc) > 1, samples = (d, b) => sample(d, b, osc) && F.fileOf(d, b, osc, r(d, b)) !== '', big = { min: 0, max: 0x7fffffff };
    field('top', 'Top Note', { control: 'list', options: range(128).map((n) => [n, `${n} ${noteName(n)}`]), relayout: true, help: 'The file plays up to this note. The last one has none' }, (d, b) => many(d, b) && r(d, b) < F.ranges(d, b, osc) - 1);
    field('trans', 'File Transpose', { control: undefined, min: -96, max: 96, center: 0, format: SIGN, help: 'Semitones' }, (d, b) => many(d, b) && sample(d, b, osc)); out.at(-1).key = `${prefix}osc${osc}filetrans`;
    field('cents', 'File Cents', { control: undefined, min: -50, max: 50, center: 0, format: SIGN }, (d, b) => many(d, b) && sample(d, b, osc)); out.at(-1).key = `${prefix}osc${osc}filecents`;
    field('start', 'Start', { ...big, help: 'In sample frames' }, samples); field('end', 'End', { ...big, help: 'In sample frames. A number past the end: the whole file' }, samples);
    field('loopStart', 'Loop Start', { ...big, help: 'In sample frames. 0: none' }, samples); field('loopEnd', 'Loop End', { ...big, help: 'In sample frames. 0: none' }, samples);
  }

  // modulation cables. The places after the last one in use are hidden but for one
  const used = (d, b) => { let n = 0; for (let i = 0; i < D.CABLES; i++) if (F.cableAt(d, b, i)) n = i + 1; return n; };
  const SRC = [[NONE, 'None'], ...D.SOURCES.map(([, t], i) => [i, t])], TARGET = D.PATCHED.map(([, t], i) => [i, t]);
  for (let i = 0; i < D.CABLES; i++) {
    const base = { offset: 0, group: `Cable ${i + 1}`, section: `${prefix}mod` }, start = { source: NONE, target: 0, of: NONE, unipolar: 0, amount: 0 };
    const cell = (key, label, more, get, put, extra = () => ({})) => out.push({ ...base, key: `${prefix}c${i + 1}${key}`, label, ...more, get: (d) => on(d, [0], (b) => { const c = F.cableAt(d, b, i); return c ? get(c) : more.none ?? 0; }) || (more.none ?? 0), set: (d, v) => { on(d, [0], (b) => { const c = F.cableAt(d, b, i) ?? start, x = put({ ...c }, v, d, b); F.putCable(d, b, i, x.source === NONE ? null : x); }); }, dynamic: (d) => on(d, [0], (b) => (i > used(d, b) || (key !== 'src' && !F.cableAt(d, b, i)) ? { hidden: true } : extra(d, b, F.cableAt(d, b, i)))) || { hidden: true } });
    const reach = (c, t) => !D.WHOLE.has(D.PATCHED[t][0]) || D.FREE.has(D.SOURCES[c.source][0]);
    cell('src', 'Source', { options: SRC, control: 'list', relayout: true, none: NONE }, (c) => c.source, (c, v) => ({ ...c, source: v, amount: c.source === NONE ? D.amountTo(0) : c.amount, unipolar: c.source === NONE && v !== NONE && D.SOURCES[v][0] === 'aftertouch' ? 1 : c.unipolar, ...(v !== NONE && !reach({ source: v }, c.target) ? { target: 0 } : {}) }));
    cell('to', 'Destination', { options: TARGET, control: 'list', relayout: true }, (c) => c.target, (c, v) => ({ ...c, target: v, of: NONE }), (d, b, c) => ({ options: TARGET.filter(([t]) => t === c.target || reach(c, t)) }));
    cell('of', 'Depth of', { options: SRC, control: 'list', none: NONE, relayout: true, help: 'None: moves the destination. A source: sets how far that source moves it' }, (c) => c.of, (c, v) => ({ ...c, of: v }), (d, b, c) => {
      const others = new Set(range(D.CABLES).map((k) => (k === i ? null : F.cableAt(d, b, k))).filter((x) => x && x.of === NONE && x.target === c.target && x.source !== c.source).map((x) => x.source)); if (c.of !== NONE) others.add(c.of);
      return others.size ? { options: SRC.filter(([v]) => v === NONE || others.has(v)).map(([v, t]) => [v, v === NONE ? 'None' : `${t} > ${D.PATCHED[c.target][1]}`]) } : { hidden: true };
    });
    cell('amt', 'Amount', { min: -5000, max: 5000, center: 0, format: (v) => (v / 100).toFixed(2), parse: (t) => { const n = Number(String(t).replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : null; } }, (c) => D.amountFrom(c.amount), (c, v) => ({ ...c, amount: D.amountTo(v) }));
    cell('pol', 'Polarity', { options: [[0, 'Bipolar'], [1, 'Unipolar']], control: 'list' }, (c) => c.unipolar, (c, v) => ({ ...c, unipolar: v }), (d, b, c) => (['x', 'y'].includes(D.SOURCES[c.source][0]) ? { hidden: true } : {}));
  }
  // gold knobs: 8 pairs, chosen by the buttons beside them
  const TARGETS = D.TARGETS.map(([, t], i) => [i, t]), FROM = [[NONE, 'The setting itself'], ...D.SOURCES.map(([, t], i) => [i, `Depth of ${t}`])];
  for (let i = 0; i < D.KNOBS; i++) {
    const base = { offset: 0, group: `${(i >> 1) + 1}: ${D.KNOB_NAMES[i >> 1]}`, section: `${prefix}knobs`, control: 'list' }, which = i & 1 ? 'Upper' : 'Lower';
    const cell = (key, label, options, field, more) => out.push({ ...base, key: `${prefix}k${i + 1}${key}`, label, options, get: (d) => on(d, [0], (b) => F.knobAt(d, b, i)[field]) || 0, set: (d, v) => { on(d, [0], (b) => { F.putKnob(d, b, i, { ...F.knobAt(d, b, i), [field]: v }); }); }, ...more });
    cell('to', `${which} Knob`, TARGETS, 'target', { relayout: true, dynamic: (d) => (on(d, [0], () => ({})) || { hidden: true }) });
    cell('from', `${which} Changes`, FROM, 'from', { help: 'The setting, or how far a source moves it', dynamic: (d) => on(d, [0], (b) => (F.knobAt(d, b, i).target < D.PATCHED.length ? {} : { hidden: true })) || { hidden: true } });
  }
  // learned controllers
  const lused = (d, b) => { let n = 0; for (let i = 0; i < D.LEARNED; i++) if (F.learnedAt(d, b, i)) n = i + 1; return n; };
  for (let i = 0; i < D.LEARNED; i++) {
    const base = { offset: 0, group: `Learned CC ${i + 1}`, section: `${prefix}knobs` }, start = { channel: NONE, cc: 1, relative: 0, target: 1, from: NONE, second: NONE, index: 0 };
    const cell = (key, label, options, field, more = {}) => out.push({ ...base, key: `${prefix}l${i + 1}${key}`, label, options, control: 'list', get: (d) => on(d, [0], (b) => F.learnedAt(d, b, i)?.[field] ?? (field === 'channel' ? NONE : start[field])) || 0, set: (d, v) => { on(d, [0], (b) => { const x = { ...(F.learnedAt(d, b, i) ?? start), [field]: v }; F.putLearned(d, b, i, x.channel === NONE ? null : x); }); }, dynamic: (d) => on(d, [0], (b) => (i > lused(d, b) || (field !== 'channel' && !F.learnedAt(d, b, i)) ? { hidden: true } : more.extra?.(F.learnedAt(d, b, i)) ?? {})) || { hidden: true }, ...(field === 'channel' ? { relayout: true } : {}) });
    cell('ch', 'Channel', [[NONE, 'Off'], ...range(16).map((n) => [n, `Ch ${n + 1}`])], 'channel', { extra: (x) => (x && x.channel > 15 ? { options: [[NONE, 'Off'], ...range(16).map((n) => [n, `Ch ${n + 1}`]), [16, 'MPE lower'], [17, 'MPE upper']] } : {}) });
    cell('cc', 'Controller', range(120).map((n) => [n, `CC ${n}`]), 'cc'); cell('to', 'Changes', TARGETS, 'target'); cell('rel', 'Relative Knob', OPTIONS.B, 'relative');
  }
  // the DX7 voice of oscillator 1
  const fw = { OFFON: FW.OFF_ON.items.map((x) => x.text), OSC_MODES: ['Ratio', 'Fixed'], CURVES: ['Lin-', 'Exp-', 'Exp+', 'Lin+'], WAVES: ['Triangle', 'Saw Down', 'Saw Up', 'Square', 'Sine', 'S-Hold'], DETUNE: FW.DETUNE.items, NOTES: FW.NOTES.items, FIXED_FREQ: FW.FIXED_FREQ.items };
  for (const p of voiceParams({ fw, section: `${prefix}dx`, keyPrefix: `${prefix}dx_` })) {
    if (p.hidden || p.key.endsWith('_trnp')) continue; // (the unit has a name and a transpose of its own)
    const { offset, shift = 0, bits = 8, dynamic, ...rest } = p, mask = (1 << bits) - 1;
    out.push({ ...rest, group: rest.group === 'LFO' ? 'DX LFO' : rest.group, offset: 0, get: (d) => on(d, [0], (b) => (F.dx(d, b)[offset] >> shift) & mask) || 0, set: (d, v) => { on(d, [0], (b) => { const x = F.dx(d, b); x[offset] = (x[offset] & ~(mask << shift)) | ((v & mask) << shift); }); }, dynamic: (d) => (at(d) >= 0 && isDx(d, at(d)) ? dynamic?.(F.dx(d, at(d))) ?? {} : { hidden: true }) });
  }
  return out;
}
const topText = (d, b, osc, i) => { const f = F.fileOf(d, b, osc, i).replace(/^.*\//, ''), last = i === F.ranges(d, b, osc) - 1; return `${last ? 'to the top' : `to ${noteName(F.rangeGet(d, b, osc, i, 'top') & 127)}`}${f ? ` ${f}` : ''}`; };
export const soundSections = (prefix = '', first = 'Sound') => [
  { key: `${prefix}main`, label: first }, { key: `${prefix}osc`, label: 'Oscillators' }, { key: `${prefix}dxvoice`, label: 'DX7' }, ...voiceSections(`${prefix}dx`).slice(1), { key: `${prefix}filter`, label: 'Filters' },
  { key: `${prefix}env`, label: 'Envelopes' }, { key: `${prefix}lfo`, label: 'LFO' }, { key: `${prefix}mod`, label: 'Modulation' }, { key: `${prefix}arp`, label: 'Arpeggiator' }, { key: `${prefix}fx`, label: 'Effects' }, { key: `${prefix}knobs`, label: 'Knobs' }];
/** The settings of a kit or song as a whole (block 0). */
export function wholeParams(table, prefix = '') {
  return table.filter((s) => s.label && (s.view || s.kind === 'e')).map((s) => { const { view, ...rest } = shape(s); return { offset: 0, ...rest, key: `${prefix}${s.key}`, label: s.label, group: s.group, section: `${prefix}${s.section}`, ...(s.help ? { help: s.help } : {}), ...(TEXT[s.key] ? { format: TEXT[s.key] } : {}), ...(RELAYOUT.has(s.key) ? { relayout: true } : {}), get: (d) => view.from(F.get(d, 0, s.key)), set: (d, v) => { F.put(d, 0, s.key, view.to(v)); }, dynamic: (d) => (s.kind === 'm' && !D.OPTIONS.scale.some(([v]) => v === F.get(d, 0, s.key)) ? { options: [...D.OPTIONS.scale, [F.get(d, 0, s.key), 'Own scale']] } : shows(d, 0, s.key) ? named(d, 0, s.key) : { hidden: true }) }; });
}
export { noteName, shape, FX_OF, SAMPLE, WAVE, DX, FM };
export const oscNo = (name) => no('osc', name), modeNo = (name) => no('mode', name);
