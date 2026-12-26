// Lexicon Reflex (1994 half-rack effects, eight algorithms): MIDI implementation from the v1.00 EPROM (64 KB, Z80), names and
// ranges from the User Guide. See docs/devices/lexicon-reflex.md.
//
// The Reflex speaks the LXP-1's messages (F0 06 02 ..., lexicon-lxp1.js), but its algorithms, ranges and links are its own. The unit
// shows each parameter as a number; the editor shows that number and, where the guide or the OS gives it, the real value.
// Parameter 40h loads by number, and the guide does not say so: 80h-8Fh the presets 1-16.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { charRange, changedAt } from '../generic/namefield.js';
import { fxGenerator } from './fx-generator.js';
import { blockChain } from './fx-blocks.js';
import * as L from './lexicon-lxp1.js';

const { SIZE, ALL_SIZE, WORDS, NAME_AT, NAME_LEN, SRC_AT, DEST_AT, SCALE_AT, PP, REQ, wordOf, setWord, nameOf, parse, isLxp, paramMessage, requestMessage, registerMessage, setupMessage, allMessage } = L;
export const UNIT = 'Reflex', REGISTERS = 128;
const NONE = 0x7f, range = (n) => Array.from({ length: n }, (_, i) => i), chOf = (ctx) => (ctx?.channel ?? 0) & 15, hexw = (w) => `${w.toString(16).toUpperCase().padStart(4, '0')}h`;
const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ------------------------------------------------------------------ algorithms
// An item: name, word, n = numbers the unit shows for 8000h-BFFFh (1 to n; `bi`: -n to -1 below 8000h; `max` past n), of(w) = the real value,
// start = the word of a new setup, top = the word of the last number where it is not a whole step. In APM order: knob positions 1-10 (0: no parameter there).
const at = (w) => (w - 0x8000) / 0x3fc0, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ms = (v) => `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`;
const percent = (w) => `${Math.round(clamp(at(w), 0, 1) * 100)}%`, feedback = (w) => `${Math.round(clamp(at(w), -1, 1) * 99)}%`;
const cut = (_w, i) => (i <= 1 ? '321 Hz' : i >= 16 ? '13.8 kHz' : ''); // (the guide gives the ends only)
const I = {
  level: ['Effects Level', 2, 128, { of: percent, start: 0xbfc0, help: 'The level of the effect, 0-100% (the FX LVL knob)' }],
  predelay: (w) => ['Predelay', w, 128, { of: (x) => ms((x - 0x8000) / 2 * 0.032), start: 0x8800, help: 'Up to 260 ms, from the samples the OS sets at 31.25 kHz (the guide says 246 ms)' }],
  cut: (w) => ['High Frequency Cutoff', w, 16, { of: cut, start: 0xb000, help: '321 Hz to 13.8 kHz' }],
  diffusion: (w) => ['Diffusion', w, 128, { of: (x) => '', start: 0xa000, help: 'How dense the early echoes are, 0-100' }],
  fb: (name, w, start = 0x8000) => [name, w, 128, { bi: true, of: feedback, start, help: '-99% to +99%' }],
  delay: (name, w) => [name, w, 128, { top: 0, of: (x) => ms((x - 0x8000) * 0.064), start: 0x8800, help: 'About 0 to 1000 ms' }],
  decay: ['Mid Reverb Decay', 0, 16, { start: 0xa000, help: '0.25 to 6.5 seconds, typical: the Size changes it too' }],
  bass: ['Bass Multiply', 3, 8, { bi: true, help: 'The decay of the low frequencies against the mid decay, 0.3 to 2.5 times' }],
  size: ['Size', 5, 64, { of: (w) => `${Math.floor((w - 0x8000) / 0x100) + 8} m`, start: 0xa000, help: '8-71 metres. Set it first: it changes the decay, and the unit mutes for a moment' }],
  rhythm: ['Echo Rhythm', 9, 16, { max: 14, of: (_w, i) => RHYTHM[i - 1] || '', start: 0xa400, help: 'The beat value of the echoes when a patch from Tempo drives the delay' }],
};
const RHYTHM = ['1/64', '1/32', '1/16 triplet', '1/16', '1/8 triplet', 'dotted 1/16', '1/8', '1/4 triplet', 'dotted 1/8', '1/4', '1/2 triplet', 'dotted 1/4', '1/2', 'whole note'];
const plate = [I.decay, I.predelay(1), I.level, I.bass, I.cut(4), I.size, I.fb('Predelay Feedback', 6), I.diffusion(7)];
const RAW = [
  [1, 'Hall', [...plate, ['Reflection Level', 8, 128, { of: percent, start: 0x9000, help: 'The level of the two early reflections, 0-100%' }], ['Reflection Delay', 9, 128, { of: (w) => ms(40 + at(w) * 128), help: '40-168 ms' }]],
    ['HF Cut', 'Diffusion', { label: 'Predelay', sub: 'with feedback' }, { label: 'Reflections', sub: 'delay, level' }, { label: 'Reverberator', sub: 'size, bass, decay' }, 'Effects Level']],
  [2, 'Plate', plate, ['HF Cut', 'Diffusion', { label: 'Predelay', sub: 'with feedback' }, { label: 'Reverberator', sub: 'size, bass, decay' }, 'Effects Level']],
  [3, 'Flanger', [['Negative Feedback', 0, 128, { of: percent, help: 'Sets both feedbacks at once, a little more on the left (the DECAY knob)' }], ['Flange Depth', 1, 128, { of: (w) => ms(0.25 + at(w) * 7.95), start: 0xa000, help: '0.25-8.2 ms' }], I.level, I.fb('Right Delay Feedback', 3), I.delay('Right Delay', 4),
    ['Shape', 5, 8, { help: 'The shape of the sweep, 1-8' }], I.fb('Left Delay Feedback', 6), I.delay('Left Delay', 7), ['Flange Rate', 8, 16, { start: 0x9000, help: '1-16, slow to fast' }]],
  [{ label: 'L Delay', sub: 'with feedback' }, { label: 'R Delay', sub: 'with feedback' }, { label: 'Flange L / R', sub: 'depth, shape, rate' }, 'Effects Level']],
  [4, 'Multi Taps', [I.fb('Feedback', 3, 0x9000), ['Group Delay', 1, 128, { start: 0xa000, help: 'All four delays together, 0-305 ms, finer at the low end (the DELAY knob)' }], I.level, 0, I.delay('Left Delay', 4), I.delay('Right Delay', 5), 0, I.cut(7), I.diffusion(8), I.rhythm],
    ['Delay 1', 'Delay 2', 'Delay 3', 'Delay 4', { label: 'Effects Level', sub: 'taps left, right' }, { label: 'Feedback', sub: 'HF cut, diffusion' }]],
  [5, 'Resonator', [['Resonance Feedback', 6, 32, { bi: true, start: 0xa000, help: '-99 to -87% and +87 to +99%, for the lowest resonator' }], ['Tuning', 9, 64, { bi: true, top: 0xbfc0, of: (w) => `${((w - 0x8000) / 0x800).toFixed(2)} semitones`, help: 'All 12 resonators, -8 to +7 semitones' }], I.level, ['Predelay', 3, 128, { help: '0-524 ms: spaces out the resonators, as a strum' }],
    ['Low Frequency Cutoff', 4, 128, { help: '19.5 Hz to 13.5 kHz' }], ['Shimmer', 5, 16, { start: 0x9800, help: 'The time between the detunings, 0-1200 ms' }], 0, ['Richness', 7, 16, { start: 0x9000, help: 'How much each resonator is detuned, 0-120 cents' }], ['Slope', 8, 32, { start: 0xa000, help: 'The timbre: -15 to +15' }]],
  ['LF Cut', 'Predelay', { label: 'Tuning', sub: '12 resonators' }, { label: 'Feedback', sub: 'resonance, slope' }, { label: 'Detune', sub: 'richness, shimmer' }, 'Effects Level']],
  [6, 'Inverse', [['Size', 0, 32, { of: (w) => `${Math.floor((w - 0x8000) / 0x200) + 1} m`, start: 0xa000, help: '1-32 metres: the length of the inverse effect' }], I.predelay(8), I.level, 0, I.cut(4), ['Slope', 5, 32, { start: 0xa000, help: 'How the reverb rises, 1-32' }], I.fb('Predelay Feedback', 6), I.diffusion(7)],
    ['HF Cut', 'Diffusion', { label: 'Predelay', sub: 'with feedback' }, { label: 'Inverse Room', sub: 'size, slope' }, 'Effects Level']],
  [7, 'Gate', [['Gate Time', 0, 32, { start: 0xa000, help: '150-390 ms' }], I.predelay(8), I.level, 0, I.cut(4), ['Slope', 5, 16, { start: 0xa000, help: 'How the reverb falls, 1-16' }], I.fb('Predelay Feedback', 6), I.diffusion(7)],
    ['HF Cut', 'Diffusion', { label: 'Predelay', sub: 'with feedback' }, { label: 'Gated Room', sub: 'gate time, slope' }, 'Effects Level']],
  [8, 'Chorus', [I.fb('Feedback', 6), ['Delay 1', 1, 64, { max: 120, of: (w) => ms((w - 0x8000) / 0x100 * 12.6), start: 0x8800, help: '0-1500 ms (the DELAY knob)' }], I.level, I.cut(3), I.delay('Delay 2 Spread', 4), I.delay('Delay 3 Spread', 5), 0, I.diffusion(7), ['Chorus Rate', 8, 16, { start: 0x9000, help: 'How much the delays move, 1-16' }], I.rhythm],
    [{ label: 'Delay 1', sub: 'with feedback' }, 'Delay 2 / 3', 'Chorus Rate', 'Diffusion', 'HF Cut', 'Effects Level']],
];
export const ALGS = RAW.map(([v, name, items, blocks]) => ({ v, name, blocks, items: items.flatMap((x, i) => (x ? [{ name: x[0], w: x[1], n: x[2], pos: i + 1, max: x[2], top: x[2] === 128 ? 0xbfc0 : 0, ...x[3] }] : [])) }));
export const algInfo = (d) => ALGS.find((a) => a.v === d[0]) || null;
const itemOf = (a, w) => ALGS.find((x) => x.v === a)?.items.find((it) => it.w === w) || null;
const itemNamed = (a, name) => ALGS.find((x) => x.v === a)?.items.find((it) => it.name === name) || null;
/** The number the unit shows for word w of an item. */
export const numberOf = (it, w) => (w >= 0x8000 ? Math.min(it.max, Math.floor((w - 0x8000) * it.n / 0x4000) + 1) : it.bi ? -Math.min(it.n, Math.ceil((0x8000 - w) * it.n / 0x4000)) : 1);
/** The word of number i, as the unit's own knob sets it. */
export const numberWord = (it, i) => (i === it.n && it.top ? it.top : 0x8000 + (i > 0 ? i - 1 : i) * (0x4000 / it.n));
const numbers = (it) => [...(it.bi ? range(it.n).map((k) => k - it.n) : []), ...range(it.max).map((k) => k + 1)];
/** "64 (126 ms)", as the unit's number and the real value. */
export function wordText(it, w) { const i = numberOf(it, w), t = it.of?.(w, i); return `${i > 0 && it.bi ? '+' : ''}${i}${t ? ` (${t})` : ''}`; }

// ------------------------------------------------------------------ words the unit writes itself
// Flanger: Negative Feedback (word 0) sets both delay feedbacks when it changes, and when a setup loads over another Flanger setup (as in the
// LXP-1). The LXP-1's other links (its Delay 2, Chorus 2, Inverse, Gate and Delay 1) are not in the Reflex.
export const LINKS = { 3: L.LINKS[3] };
export function applyLinks(d, n) { for (const [t, f] of LINKS[d[0]]?.[n] || []) setWord(d, t, f(wordOf(d, n))); return d; }

/** A setup of our own: algorithm a, middle settings, no patches. */
export function startSetup(a, name = '') {
  const d = new Uint8Array(SIZE); d[0] = a;
  for (const n of range(WORDS)) setWord(d, n, itemOf(a, n)?.start ?? 0x8000);
  for (const n of Object.keys(LINKS[a] || {})) applyLinks(d, Number(n));
  for (const k of range(4)) { d[SRC_AT + k] = NONE; d[DEST_AT + k] = NONE; }
  if (name) L.setName(d, name, NAME_LEN);
  return d;
}
/** True for a setup the unit can run: a register that was never stored has another number there. */
export const isSetup = (d) => d?.length === SIZE && !!algInfo(d);
function good(d) { if (!isSetup(d)) throw new Error('This register is empty: it has no algorithm.'); return d; }

// ------------------------------------------------------------------ messages
/** Loads preset i (0-15), found in the OS: the guide does not give it. */
export const presetMessage = (i, ch = 0) => paramMessage(0x40, 0x80 + (i & 15), ch);
/** The messages that make the unit's active setup d exactly: another algorithm first, so the Flanger keeps its feedbacks as sent. */
export const loadMessages = (d, ch = 0, back = false) => { good(d); return [...(LINKS[d[0]] ? [L.algMessage(1, ch)] : []), setupMessage(d, ch), ...(back ? [requestMessage(REQ.setup, null, ch)] : [])]; };
/**
 * The pause after a message, measured with the OS in an emulator: a register takes 1 s to reach the EEPROM and all 128 take 17 s. A second
 * register dump in that time makes the unit store all 128 again, does not answer meanwhile, and one can be lost: so the editor waits.
 */
export function gapAfter(bytes) {
  const m = parse(bytes); if (!m) return 0;
  if (m.kind === 'all') return 20000; if (m.kind === 'register' || m.kind === 'store') return 1300;
  if (m.kind === 'setup' || m.kind === 'load' || (m.kind === 'param' && (m.p === PP.alg || m.p === 0x40))) return 500;
  return 0;
}

// ------------------------------------------------------------------ parameters
function itemParam(a, it) {
  const opts = numbers(it).map((i) => { const w = numberWord(it, i); return [w, wordText(it, w)]; });
  // a word between the knob's steps (a preset, a patch editor, the Words table) is in the list with its hex value
  const withValue = (d) => { const w = wordOf(d, it.w); return opts.some(([x]) => x === w) ? opts : [...opts, [w, `${wordText(it, w)}, exact ${hexw(w)}`]].sort((x, y) => x[0] - y[0]); };
  const linked = a.v === 3 && (it.w === 3 || it.w === 6) ? ' Negative Feedback sets it too.' : '';
  return { key: `a${a.v}w${it.w}`, group: 'Parameters', label: it.name, offset: 1 + 2 * it.w, size: 2, littleEndian: true, options: opts, lxp: { pp: it.w },
    help: `${it.help || it.name}.${linked} On the unit: APM, knob position ${it.pos}.`, dynamic: (d) => ({ hidden: d[0] !== a.v, options: withValue(d) }) };
}

const wordParams = range(WORDS).map((n) => ({
  key: `w${n}`, group: 'Words (exact)', label: `Word ${n}`, offset: 1 + 2 * n, size: 2, littleEndian: true, min: 0, max: 0xffff, input: 'number', lxp: { pp: n }, help: `Parameter ${n}`,
  after: (d) => { applyLinks(d, n); },
  dynamic: (d) => { const it = itemOf(d[0], n); return { label: `Word ${n} (${it ? it.name : 'not used'})`, format: (w) => (it ? wordText(it, w) : hexw(w)) }; },
}));
const SOURCES = { 0x40: 'Last Note', 0x41: 'Velocity', 0x42: 'Aftertouch', 0x43: 'Pitch Bend', 0x44: 'Tempo (MIDI Clock)' };
const CC = { 1: 'Mod Wheel', 2: 'Breath', 4: 'Foot', 5: 'Portamento Time', 6: 'Data Entry', 7: 'Volume', 10: 'Pan', 11: 'Expression', 64: 'Damper', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft Pedal' };
const SRC_OPTIONS = [[NONE, 'None'], ...range(64).map((i) => { const c = i < 32 ? i : i + 32; return [i, `CC ${c}${CC[c] ? ` ${CC[c]}` : ''}`]; }), ...Object.entries(SOURCES).map(([v, t]) => [Number(v), t])];
const keep = (list, v) => (v === undefined || list.some(([x]) => x === v) ? list : [...list, [v, `None (${v})`]]);
const destOptions = (a, v) => keep([[NONE, 'None'], ...(ALGS.find((x) => x.v === a) || ALGS[0]).items.map((it) => [it.w, it.name])], v);
const scaleText = (v) => { const s = v < 128 ? v : v - 256; return `${s > 0 ? '+' : ''}${Math.round(s / 64 * 100)}%`; };
const patchParams = range(4).flatMap((k) => [
  { key: `src${k}`, group: `Patch ${k + 1}`, label: 'Source', offset: SRC_AT + k, options: SRC_OPTIONS, lxp: { pp: PP.patch + k }, help: 'The MIDI controller that moves the parameter', dynamic: (d) => ({ options: keep(SRC_OPTIONS, d[SRC_AT + k]) }) },
  { key: `dest${k}`, group: `Patch ${k + 1}`, label: 'Destination', offset: DEST_AT + k, options: destOptions(1), lxp: { pp: PP.patch + 4 + k }, help: 'The parameter of this algorithm that the source moves', dynamic: (d) => ({ options: destOptions(d[0], d[DEST_AT + k]) }) },
  { key: `scale${k}`, group: `Patch ${k + 1}`, label: 'Scale', offset: SCALE_AT + k, min: 0, max: 255, options: range(256).map((i) => { const v = (i + 128) & 255; return [v, scaleText(v)]; }), lxp: { pp: PP.patch + 8 + k }, help: 'How far the source moves it: +100% is the full range up, below 0 is down' },
]);
export const params = [
  { key: 'alg', group: 'Algorithm', label: 'Algorithm', offset: 0, options: ALGS.map((a) => [a.v, `A${a.v} ${a.name}`]), relayout: true, lxp: { pp: PP.alg }, help: 'The effect. The words keep their values, but each algorithm uses them its own way: select it on the Algorithms tab to start from middle settings.' },
  ...ALGS.flatMap((a) => a.items.map((it) => itemParam(a, it))), ...patchParams, ...wordParams,
  ...range(NAME_LEN).map((i) => ({ key: `name${i}`, group: 'Name', label: `Name ${i + 1}`, offset: NAME_AT + i, min: 0, max: 0x7f, kind: 'char', hidden: true, lxp: { pp: PP.name + i } })),
];
// the Flanger's two feedbacks follow Negative Feedback on the page as on the unit
for (const p of params) if (p.key === 'a3w0') p.after = (d) => { applyLinks(d, 0); };
const sendParam = (p, v, _d, ctx) => (p.lxp ? paramMessage(p.lxp.pp, v, chOf(ctx)) : null);
/** Setup d after a parameter message of the unit (a knob, an answer), or null. */
export function withParam(m, d) {
  if (m?.kind !== 'param' || !d) return null; const x = Uint8Array.from(d);
  if (m.p < WORDS) { setWord(x, m.p, m.v); if (m.form === 2) applyLinks(x, m.p); } else if (m.p >= PP.name && m.p < PP.name + NAME_LEN) x[NAME_AT + m.p - PP.name] = m.v & 0xff;
  else if (m.p >= PP.patch && m.p < PP.patch + 12) x[SRC_AT + m.p - PP.patch] = m.v & 0xff; else if (m.p === PP.alg) x[0] = m.v & 0xff; else return null;
  return x;
}

// ------------------------------------------------------------------ simulator
export const PRESETS = [['Large Hall', 1], ['Vocal Hall', 1], ['Piano Hall', 1], ['Music Club', 1], ['Guitar Stage', 1], ['Small Room', 1], ['Inverse', 6], ['Gate', 7], ['Rich Plate', 2], ['Drum Plate', 2], ['Vocal Plate', 2], ['Flanger', 3], ['Chorus', 8], ['Canyon', 8], ['Multi Taps', 4], ['Resonator', 5]];
function simulate() {
  const st = { setup: startSetup(1, 'DEMO HALL'), registers: range(REGISTERS).map((i) => startSetup(PRESETS[i % 16][1], `DEMO ${i + 1}`)), channel: 0 };
  const load = (d) => { if (!algInfo(d)) return; const same = d[0] === st.setup[0]; st.setup = Uint8Array.from(d); if (same) for (const n of Object.keys(LINKS[d[0]] || {})) applyLinks(st.setup, Number(n)); };
  const recall = (d) => { if (algInfo(d)) st.setup = Uint8Array.from(d); };
  const setP = (p, v) => {
    if (p === 0x40) { if (v >= 0x80 && v < 0x90) recall(startSetup(PRESETS[v - 0x80][1], `Preset${v - 0x7f}`)); else if (v < 0x80) recall(st.registers[v]); return; }
    const x = withParam({ kind: 'param', p, v, form: 2 }, st.setup); if (x) st.setup = x;
  };
  const getP = (p) => (p < WORDS ? wordOf(st.setup, p) : p >= 0x20 && p < 0x30 ? st.setup[NAME_AT + p - 0x20] : p >= 0x30 && p < 0x3c ? st.setup[SRC_AT + p - 0x30] : 0);
  return {
    state: st,
    handle(raw) {
      if ((raw[0] & 0xf0) === 0xc0) { recall(st.registers[raw[1] & 0x7f]); return []; }
      if (raw[0] !== 0xf0) return raw[0] < 0xf0 ? [] : null;
      const m = parse(raw), ch = m?.ch ?? 0, out = (x) => [Uint8Array.from(x)]; if (!m || m.ok === false) return [];
      if (m.kind === 'param') setP(m.p, m.v); else if (m.kind === 'setup') load(m.data); else if (m.kind === 'register') st.registers[m.n] = Uint8Array.from(m.data); else if (m.kind === 'store') st.registers[m.n] = st.setup.slice(); else if (m.kind === 'load') recall(st.registers[m.n]);
      else if (m.kind === 'all') st.registers = range(REGISTERS).map((i) => m.data.slice(i * SIZE, (i + 1) * SIZE));
      else if (m.kind === 'request') {
        if (m.req === REQ.setup) return out(setupMessage(st.setup, ch)); if (m.req === REQ.register) return out(registerMessage(m.arg, st.registers[m.arg & 127], ch)); if (m.req === REQ.param) return out(L.param2Message(m.arg, getP(m.arg), ch)); if (m.req === REQ.param16) return out(paramMessage(m.arg, getP(m.arg), ch));
        if (m.req === REQ.all) return out(allMessage(Uint8Array.from(st.registers.flatMap((r) => Array.from(r))), ch));
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ monitor, files
const algName = (d) => algInfo(d)?.name ?? 'empty', regName = (d) => (isSetup(d) ? nameOf(d) || algName(d) : '(empty)');
function describe(raw) {
  const m = parse(raw); if (!m) return isLxp(raw) ? 'Reflex / LXP-1 message' : null; const bad = m.ok === false ? ' (checksum error)' : '';
  if (m.kind === 'setup') return `Reflex active setup "${nameOf(m.data)}" (${algName(m.data)})${bad}`; if (m.kind === 'register') return `Reflex register ${m.n + 1} "${regName(m.data)}"${bad}`; if (m.kind === 'all') return `Reflex all 128 registers${bad}`;
  if (m.kind === 'store' || m.kind === 'load') return `Reflex ${m.kind} register ${m.n + 1}`; if (m.kind === 'request') return `Reflex request: ${{ 0x60: 'active setup', 0x61: `register ${(m.arg ?? 0) + 1}`, 0x62: `parameter ${m.arg}`, 0x65: `parameter ${m.arg}`, 0x64: 'all registers' }[m.req] || m.req.toString(16)}`;
  if (m.p === 0x40) return `Reflex load ${m.v >= 0x80 ? `preset ${m.v - 0x7f}` : `register ${m.v + 1}`}`;
  return `Reflex ${m.p < WORDS ? `word ${m.p} = ${hexw(m.v)}` : m.p === PP.alg ? `algorithm A${m.v}` : m.p >= 0x20 && m.p < 0x30 ? `name ${m.p - 0x1f} = ${m.v}` : m.p >= 0x30 && m.p < 0x3c ? `patch ${(m.p - 0x30) % 4 + 1} ${['source', 'destination', 'scale'][(m.p - 0x30) >> 2]} = ${m.v}` : `parameter ${m.p} = ${m.v}`}`;
}
function libraryItems(msgs) {
  const items = [], reg = (n, d, raw) => { if (isSetup(d)) items.push({ key: `r${n}`, label: `Register ${n + 1}`, name: nameOf(d), object: 'effect', data: d, msgs: [Uint8Array.from(raw)] }); };
  for (const raw of msgs) {
    const m = parse(raw);
    if (m?.kind === 'register' && m.ok) reg(m.n, m.data, raw); else if (m?.kind === 'all' && m.ok) for (const i of range(REGISTERS)) { const d = m.data.slice(i * SIZE, (i + 1) * SIZE); reg(i, d, registerMessage(i, d, m.ch)); }
    else if (m?.kind === 'setup' && m.ok) items.push({ key: `e${items.length}`, label: 'Active setup', name: nameOf(m.data), object: 'effect', data: m.data, msgs: [Uint8Array.from(raw)] });
    else if (m?.kind !== 'request') items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
  }
  return items;
}

// ------------------------------------------------------------------ Head Library translator
// Each algorithm becomes its effect in the common sound (reverb, delay, chorus, flanger as a chorus), with the exact bytes in extra. A setup of the
// LXP-1 loads as it is, as the unit itself takes it. Anything else picks an algorithm and sets what it has.
const FAMILY = 'lexicon-reflex', REVERB = { 1: 'Hall', 2: 'Plate', 6: 'Reverse', 7: 'Gate' };
const TIME = { 1: 'Mid Reverb Decay', 2: 'Mid Reverb Decay', 6: 'Size', 7: 'Gate Time', 4: 'Group Delay', 8: 'Delay 1' };
function frac(d, name) { const it = itemNamed(d[0], name); return it ? clamp((wordOf(d, it.w) - (it.bi ? 0x4000 : 0x8000)) / (numberWord(it, it.max) - (it.bi ? 0x4000 : 0x8000)), 0, 1) : undefined; }
function setFrac(d, name, f, r, what) {
  const it = itemNamed(d[0], name); if (!it || f == null || Number.isNaN(f)) return; const l = numbers(it);
  setWord(d, it.w, numberWord(it, l[Math.round(clamp(f, 0, 1) * (l.length - 1))])); r.approximated.push(what);
}
function toCommon(d) {
  const a = d[0], effects = {}, level = frac(d, 'Effects Level') ?? 1;
  if (REVERB[a]) { effects.reverb = { type: REVERB[a], time: frac(d, TIME[a]), preDelay: frac(d, 'Predelay'), level }; if (a < 3) effects.reverb.size = frac(d, 'Size'); }
  if (a === 4 || a === 8) effects.delay = { type: algName(d), time: frac(d, TIME[a]), feedback: frac(d, 'Feedback'), level };
  if (a === 3) effects.chorus = { type: 'Flanger', rate: frac(d, 'Flange Rate'), depth: frac(d, 'Flange Depth'), level }; if (a === 8) effects.chorus = { type: 'Chorus', rate: frac(d, 'Chorus Rate'), level };
  if (effects.chorus) effects.modulation = { ...effects.chorus };
  return { model: 1, kind: 'effect', effects, extra: { family: FAMILY, model: FAMILY, algorithm: algName(d), data: Array.from(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) } };
}
/** The algorithm for a set of effects, or 0. */
export function pickAlgorithm(fx) {
  const on = (e) => e && (e.level ?? 1) > 0, md = [fx.chorus, fx.modulation].find(on), t = String((fx.reverb || {}).type || '');
  if (md) return /FLANG/i.test(String(md.type || '')) ? 3 : 8; if (on(fx.reverb)) return /PLATE/i.test(t) ? 2 : /GATE/i.test(t) ? 7 : /INVERS|REVERSE/i.test(t) ? 6 : 1; return on(fx.delay) ? 8 : 0;
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra, fx = c?.effects || {};
  if ([FAMILY, 'lexicon-lxp1'].includes(x?.family) && x.data?.length === SIZE && isSetup(x.data)) { const d = Uint8Array.from(x.data, (b) => b & 0xff); if (x.family === FAMILY) r.mapped.push(`Setup (exact, ${algName(d)})`); else r.approximated.push(`LXP-1 setup, as the Reflex takes it (${algName(d)}): the delays and scales differ`); return { data: d, report: tidy(r) }; }
  const a = pickAlgorithm(fx); if (!a) { r.dropped.push('No effect in the source sound: the setup keeps its algorithm and settings'); return { data: Uint8Array.from(base || startSetup(1)), report: tidy(r) }; }
  const d = startSetup(a); r.approximated.push(`Algorithm ${algName(d)}, starting from middle settings`); const used = new Set();
  if (REVERB[a]) { used.add('reverb'); setFrac(d, TIME[a], fx.reverb.time, r, 'Reverb time'); setFrac(d, 'Predelay', fx.reverb.preDelay, r, 'Pre-delay'); if (a < 3) setFrac(d, 'Size', fx.reverb.size, r, 'Room size'); setFrac(d, 'Effects Level', fx.reverb.level, r, 'Effect level'); }
  else { const m = [fx.chorus, fx.modulation].find((e) => e && (e.level ?? 1) > 0), e = fx.delay; used.add('chorus').add('modulation');
    if (m) { setFrac(d, a === 3 ? 'Flange Rate' : 'Chorus Rate', m.rate, r, 'Modulation rate'); setFrac(d, 'Flange Depth', m.depth, r, 'Modulation depth'); }
    if (e && a === 8) { used.add('delay'); setFrac(d, 'Delay 1', e.time, r, 'Delay time'); setFrac(d, 'Feedback', e.feedback, r, 'Delay feedback'); } }
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`);
  if (base) d.set(base.slice(NAME_AT, NAME_AT + NAME_LEN), NAME_AT); if (c.name) L.setName(d, c.name, NAME_LEN);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ reading, storing, Put back
/** What this session knows: the backup made, and the messages that undo each store. */
export const unit = { saved: false, undo: [] };
async function ask(api, bytes, ok, timeout = 1500) {
  for (let k = 0; k < 2; k++) { try { const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => !!ok(parse(raw)), timeout }); return parse(r.raw ?? r).data; } catch (err) { if (err?.cancelled) throw err; } }
  throw new Error('The Reflex did not answer. Check the cables and the MIDI channel.');
}
export const readSetup = (api) => ask(api, requestMessage(REQ.setup, null, chOf(api.ctx)), (m) => m?.kind === 'setup' && m.ok);
export const readRegister = (api, n) => ask(api, requestMessage(REQ.register, n, chOf(api.ctx)), (m) => m?.kind === 'register' && m.ok && m.n === n);
const readAll = (api) => ask(api, requestMessage(REQ.all, null, chOf(api.ctx)), (m) => m?.kind === 'all' && m.ok, 16000);
/** Preset i: the unit loads it and sends it; then the sound from before goes back. */
export async function readPreset(api, i) {
  const ch = chOf(api.ctx), before = await readSetup(api); await api.g.client.send(presetMessage(i, ch));
  try { const d = await readSetup(api); if (d[0] !== PRESETS[i][1]) throw new Error(`Preset ${i + 1} did not load. Try again.`); return d; } finally { if (isSetup(before)) for (const m of loadMessages(before, ch)) await api.g.client.send(m); }
}
const writes = (msgs) => msgs.map((m) => parse(m)).flatMap((m) => (m?.kind === 'register' && m.ok ? [[m.n, m.data]] : m?.kind === 'store' ? [[m.n, null]] : m?.kind === 'all' && m.ok ? range(REGISTERS).map((n) => [n, m.data.slice(n * SIZE, (n + 1) * SIZE)]) : []));
/** Before a store: all registers once into the Branch Library, and what this store replaces for Put back. */
async function beforeWrite(api, msgs) {
  const w = writes(msgs); if (!w.length) return true; const ch = chOf(api.ctx), all = await readAll(api);
  if (!unit.saved) {
    if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: 'Backup of the registers before a store', bytes: Uint8Array.from(allMessage(all, ch)), kind: 'sysex', notes: `Reflex, ${new Date().toLocaleString()}: all 128 registers. Send it to put them back.` }); api.g.emit?.('library'); }
    unit.saved = true;
  }
  unit.undo.push(w.length > 16 ? [allMessage(all, ch)] : w.map(([n]) => registerMessage(n, all.slice(n * SIZE, (n + 1) * SIZE), ch))); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
/** After a store: read it back; what differs goes once more. */
async function afterSend(api, msgs) {
  const w = writes(msgs).filter(([, d]) => d), lost = [], unread = []; if (!w.length) return { lost, unread };
  try {
    const all = w.length > 16 ? await readAll(api) : null;
    for (const [n, d] of w) { if (equal(all ? all.slice(n * SIZE, (n + 1) * SIZE) : await readRegister(api, n), d)) continue; await api.g.client.send(registerMessage(n, d, chOf(api.ctx))); if (!equal(await readRegister(api, n), d)) lost.push(`Register ${n + 1}`); }
  } catch { unread.push('Registers'); }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); unit.undo.pop(); const { lost, unread } = await afterSend(api, last); if (lost.length || unread.length) api.toast(`Not put back: ${[...lost, ...unread].join(', ')}.`, 'warn', 10000); else api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
/** What a file replaces, as a question, or null. */
function sendQuestion(msgs) {
  const w = writes(msgs); if (!w.length) return null; if (w.length === REGISTERS) return 'Replace all 128 registers? The Reflex stores them for about 20 seconds: do not switch it off. Registers you cleared for the footswitch count as used again.';
  return `Replace ${w.length === 1 ? `register ${w[0][0] + 1}` : `${w.length} registers`} on the Reflex?`;
}
const findChannel = {
  label: 'Find the MIDI channel', title: 'Ask the Reflex on each channel and use the one it answers on', run: async (api) => {
    for (const ch of range(16)) {
      try { const r = await api.g.client.request(Uint8Array.from(requestMessage(REQ.setup, null, ch)), { match: (_m, raw) => parse(raw)?.kind === 'setup', timeout: 400 }); api.g.channel = ch; api.setData(parse(r.raw ?? r).data); api.toast(`The Reflex answers on MIDI channel ${ch + 1}. If it is set to 0, it takes all channels.`, 'good'); return; } catch (err) { if (err?.cancelled) throw err; }
    }
    api.toast('The Reflex answered on no channel.', 'warn');
  },
};

// ------------------------------------------------------------------ definition
const def = {
  coverage: 'Edits the active effect live (eight algorithms, four patches, the name) and the 128 registers, and reads the 16 presets. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI channel', value: 'The editor\'s channel, or 0 (all channels)', where: 'PARAMETER and REGISTER/PRESET together, knob position 12', need: 'everything: SysEx, program changes and controllers use it.', required: true, more: 'It is 0 on a new unit. Hold PARAMETER/LEARN while a MIDI message comes in, and the unit takes the channel of that message.' },
    { name: 'MIDI jumper', value: 'OUT', where: 'Inside the unit: the MIDI OUT/THRU jumper', need: 'reading the unit.', required: true, more: 'It is on OUT on a new unit. On THRU the Reflex takes edits but does not answer.' },
    { name: 'Program Change', value: '+', where: 'PARAMETER and REGISTER/PRESET together, knob position 11, then STORE', need: 'program changes from a keyboard. The editor itself does not use them.' },
  ],
  sysex: { manufacturer: [0x06], model: 0x02 }, minGap: 20, gapAfter, describe, recognise: isLxp, isOwn: isLxp, isRequest: L.isRequest, simulate, libraryItems, sendQuestion, beforeWrite, afterSend,
  requests: [{ label: 'All registers', bytes: (ctx) => requestMessage(REQ.all, null, chOf(ctx)), timeout: 16000 }, { label: 'Active setup', bytes: (ctx) => requestMessage(REQ.setup, null, chOf(ctx)) }],
  fullDump: [{ request: 'All registers', timeout: 16000, quiet: 1000, expect: 1, seconds: 11 }, { request: 'Active setup', timeout: 3000, quiet: 1000, expect: 1, seconds: 1 }],
  rewriteOnSend: (raw, ctx) => { const m = parse(raw); return m?.kind === 'setup' && m.ok && isSetup(m.data) ? loadMessages(m.data, chOf(ctx)) : null; },
  objects: [{
    key: 'effect', page: 'Effect', icon: '◆', label: 'Active effect', size: SIZE, init: () => startSetup(1, 'INIT'),
    request: (ctx) => requestMessage(REQ.setup, null, chOf(ctx)), match: (r) => parse(r)?.kind === 'setup', decode: (r) => parse(r).data,
    receive: (raw, d) => { const m = parse(raw); return withParam(m, d) || (m?.ok && m.kind === 'setup' && isSetup(m.data) ? m.data : null); },
    params, cols: 4, sendParam, name: nameOf, setName: (d, t) => L.setName(d, t, NAME_LEN), category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon,
    nameField: { length: NAME_LEN, get: nameOf, set: (d, t) => { L.setName(d, t, NAME_LEN); return d; }, chars: charRange(32, 126), group: 'Name', help: 'The Reflex keeps the name but cannot show it',
      send: (d, ctx, before) => changedAt(d, before, NAME_AT, NAME_LEN).map((i) => paramMessage(PP.name + i, d[NAME_AT + i], chOf(ctx))) },
    groupInfo: {
      Parameters: { note: 'Each number is the one the Reflex shows, with the real value where it is known.' },
      'Words (exact)': { table: true, wide: true, note: 'The ten 16-bit values of the setup (0 to 65535), for settings between the steps of the knob.' },
    },
    note: 'Each change goes to the unit at once. The first three parameters are the DECAY, DELAY and FX LVL settings on the front.',
    toSyx: (d, ctx) => setupMessage(d, chOf(ctx)), fromSyx: (msgs) => { const m = msgs.map((r) => parse(r)).find((q) => q?.ok && (q.kind === 'setup' || q.kind === 'register') && isSetup(q.data)); return m ? m.data : null; },
    sendAll: { label: 'Send', title: 'Send the whole effect to the unit. Its registers stay as they are.', memory: false, build: (d, ctx) => loadMessages(d, chOf(ctx), true) },
    generator: fxGenerator({ params, alg: 'alg', shorter: 'time' }), actions: [putBack, findChannel],
    galleries: [{ key: 'algorithms', page: 'Algorithms', icon: '▦', param: 'alg', note: 'The path of the sound in each algorithm.', label: (v) => `A${v} ${ALGS[v - 1].name}`, draw: ({ value }) => blockChain(ALGS[value - 1].blocks) }],
    slots: {
      label: 'Registers and presets', banks: [[0, 'Registers 1-128'], [1, 'Presets 1-16 (fixed)']], count: (b) => (b ? 16 : REGISTERS), slotLabel: (b, i) => `${b ? 'P' : 'R'}${i + 1}`,
      note: (b) => (b ? 'Edit reads the preset: the unit loads it for a moment, then your sound comes back. Play loads it.' : 'Edit reads the register, Store writes it, Play loads it. An empty register does not load.'),
      names: (b) => (b === 1 ? PRESETS.map(([n]) => n) : null), writable: (b) => b === 0, name: regName,
      recall: (b, i, ctx) => [b ? presetMessage(i, chOf(ctx)) : L.loadMessage(i, chOf(ctx))],
      play: async (api, b, i) => { api.send([b ? presetMessage(i, chOf(api.ctx)) : L.loadMessage(i, chOf(api.ctx))]); },
      fetch: async (api, b, i) => good(b === 1 ? await readPreset(api, i) : await readRegister(api, i)),
      scanBank: async (api, b, onName) => { if (b === 1) { PRESETS.forEach(([n], i) => onName(i, n)); return; } const all = await readAll(api); for (const i of range(REGISTERS)) onName(i, regName(all.slice(i * SIZE, (i + 1) * SIZE))); },
      store: (_b, i, ctx, d) => [registerMessage(i, good(d), chOf(ctx))], storeQuestion: (_b, i, _ctx, d) => `Store "${regName(d)}" in register ${i + 1}? It replaces that register.`,
      stored: async (api, _b, i, d) => equal(await readRegister(api, i), d),
    },
  }],
  midiNotes: [
    'The Reflex uses the LXP-1\'s SysEx: F0 06 02 <function, channel> ... F7.',
    'Program changes load registers 1-128. Parameter 40h with the value 80h-8Fh loads preset 1-16: it is not in the guide.',
    'A register takes about 1 s to store, all 128 about 17 s. A second register dump in that time makes the unit store all 128 again. It sends all registers in 11 s.',
    'After a wrong message the unit shows "Er 1" (checksum), "Er 2" (length) or "Er 3" (time). It keeps working.',
  ],
};
export default def;
export const _test = { simulate, toCommon, fromCommon, sendParam, describe, libraryItems, beforeWrite, afterSend, sendQuestion, putBack };
